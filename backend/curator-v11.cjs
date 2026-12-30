'use strict';
const rwText=require('../lib/language.cjs');

const {randomUUID,createHash}=require('node:crypto'),{parse,norm,json}=require('./database.cjs'),editorial=require('./editorial-sources.cjs');
const renewal=require('./renewal.cjs'),radar=require('./radar-carousel.cjs');
const DAY=86400000,VERSION='curator-v11',clean=(v,n=600)=>typeof v==='string'?v.trim().slice(0,n):'',hash=v=>createHash('sha256').update(json(v)).digest('hex');
const labels={weeklyPlan:rwText("Weekly listening"),dailyResearch:rwText("Release anniversary research"),graph:rwText("Music map connections"),profile:rwText("Your music profile"),weeklyMix:rwText("Discovery paths"),rediscover:rwText("Listen again"),newArtists:rwText("New artists"),outsideMainstream:rwText("Beyond the mainstream|1248"),newReleases:rwText("New releases"),worthy:rwText("Albums to hear at least once"),highlights:rwText("Highlights"),additions:rwText("New additions"),surprise:rwText("Surprise me"),daily:rwText("Daily picks"),radar:rwText("Global Radar"),essentials:rwText("Essential album research"),artist:rwText("Artist study")};
function migrate(db){db.db.exec(`
 CREATE TABLE IF NOT EXISTS curator_cycles(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,base_run_id TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS curator_cycle_account ON curator_cycles(account_id,created_at DESC);
 CREATE TABLE IF NOT EXISTS curator_cycle_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,cycle_id TEXT NOT NULL,at INTEGER NOT NULL,reason TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS curator_pauses(seq INTEGER PRIMARY KEY AUTOINCREMENT,account_id TEXT NOT NULL,until_at INTEGER NOT NULL,reason TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS curator_tasks(id TEXT PRIMARY KEY,task_key TEXT NOT NULL UNIQUE,account_id TEXT NOT NULL,cycle_id TEXT,kind TEXT NOT NULL,entity_id TEXT NOT NULL,priority INTEGER NOT NULL,created_at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS curator_tasks_entity ON curator_tasks(account_id,kind,entity_id);
 CREATE TABLE IF NOT EXISTS curator_events(seq INTEGER PRIMARY KEY AUTOINCREMENT,task_id TEXT NOT NULL,status TEXT NOT NULL,at INTEGER NOT NULL,retry_at INTEGER NOT NULL DEFAULT 0,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS curator_event_latest ON curator_events(task_id,seq DESC);
 CREATE TABLE IF NOT EXISTS curator_attempts(seq INTEGER PRIMARY KEY AUTOINCREMENT,task_id TEXT NOT NULL,at INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS curator_inputs(task_id TEXT PRIMARY KEY,payload TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS curator_results(task_id TEXT PRIMARY KEY,account_id TEXT NOT NULL,kind TEXT NOT NULL,entity_id TEXT NOT NULL,created_at INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS curator_result_account ON curator_results(account_id,kind,entity_id,created_at DESC);
 CREATE TABLE IF NOT EXISTS curator_publications(cycle_id TEXT PRIMARY KEY,account_id TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS curator_publication_account ON curator_publications(account_id,created_at DESC);
 CREATE TABLE IF NOT EXISTS curator_artist_studies(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,artist_id TEXT NOT NULL,catalog_date TEXT NOT NULL,created_at INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS curator_study_artist ON curator_artist_studies(account_id,artist_id,created_at DESC);
 CREATE TABLE IF NOT EXISTS curator_album_leads(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,cycle_id TEXT NOT NULL,section TEXT NOT NULL,album_id TEXT NOT NULL,created_at INTEGER NOT NULL,payload TEXT NOT NULL,UNIQUE(account_id,cycle_id,section,album_id));
 CREATE INDEX IF NOT EXISTS curator_lead_account ON curator_album_leads(account_id,section,created_at DESC);
 CREATE TABLE IF NOT EXISTS curator_activity(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,kind TEXT NOT NULL,entity_id TEXT NOT NULL,context_id TEXT NOT NULL,at INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS curator_activity_account ON curator_activity(account_id,at DESC);
 `);require('./daily-research.cjs').migrate(db);require('./curator-refinements.cjs').migrate(db);}
function has(db){return !!db.get("SELECT name FROM sqlite_master WHERE type='table' AND name='curator_tasks'");}
function result(db,account,kind,entity=''){if(!has(db))return null;const r=kind==='profile'?db.get("SELECT payload,created_at FROM curator_results WHERE account_id=? AND kind='profile' AND length(trim(json_extract(payload,'$.profile')))>0 ORDER BY created_at DESC,rowid DESC LIMIT 1",account):db.get('SELECT payload,created_at FROM curator_results WHERE account_id=? AND kind=? AND entity_id=? AND NOT EXISTS(SELECT 1 FROM curator_tasks t JOIN curator_cycle_events e ON e.cycle_id=t.cycle_id WHERE t.id=curator_results.task_id) ORDER BY created_at DESC LIMIT 1',account,kind,entity);return r?{...parse(r.payload),createdAt:r.created_at}:null;}
function publication(db,account){if(!has(db))return null;const r=db.get('SELECT payload FROM curator_publications WHERE account_id=? AND NOT EXISTS(SELECT 1 FROM curator_cycle_events e WHERE e.cycle_id=curator_publications.cycle_id) ORDER BY created_at DESC LIMIT 1',account);return parse(r?.payload);}
function artistStudy(db,account,id){if(!has(db))return null;const a=db.get('SELECT id FROM artists WHERE id=? OR spotify_id=? LIMIT 1',id,id);if(!a)return null;const r=db.get('SELECT payload,created_at,catalog_date FROM curator_artist_studies WHERE account_id=? AND artist_id=? ORDER BY created_at DESC LIMIT 1',account,a.id);if(!r)return null;const value=parse(r.payload);return {...value,albums:(value.albums||[]).map(a=>({...a,spotify_id:db.get('SELECT spotify_id FROM albums WHERE id=?',a.id)?.spotify_id||db.get("SELECT spotify_id FROM release_resolutions WHERE album_id=? AND state='verified'",a.id)?.spotify_id})),createdAt:r.created_at,catalogDate:r.catalog_date};}
function recent(db,account,now=Date.now()){
 const following=db.all('SELECT a.id,a.name,a.country,f.at FROM followed_events f JOIN artists a ON a.id=f.artist_id WHERE f.account_id=? AND f.followed=1 AND f.at>=? ORDER BY f.at DESC LIMIT 40',account,now-7*DAY);
 const activity=has(db)?db.all('SELECT kind,entity_id,context_id,at,payload FROM curator_activity WHERE account_id=? AND at>=? ORDER BY at DESC LIMIT 60',account,now-7*DAY).map(a=>({...a,payload:parse(a.payload)})):[];
 return {followedThisWeek:following,additions:activity};
}
function profileContext(db,account,m,now=Date.now()){
 const shape=a=>({id:a.id,name:a.name,genres:(m.genres.get(a.id)||[]).slice(0,7),country:a.country,firstAlbum:a.debut_date,followed:m.known(a.id)}),families=new Map(),countries=new Map();
 for(const a of m.library){countries.set(a.country||'unknown',(countries.get(a.country||'unknown')||0)+1);for(const g of (m.genres.get(a.id)||[]).slice(0,4)){if(!families.has(g))families.set(g,[]);families.get(g).push(a);}}
 const selected=new Map(),ordered=[...families].sort((a,b)=>b[1].length-a[1].length),offset=Math.floor(now/(7*DAY));
 const heard=[...m.recent].sort((a,b)=>b[1]-a[1]).map(([id,seconds])=>({a:m.byId.get(id),seconds})).filter(v=>v.a);for(const v of heard.slice(0,45))selected.set(v.a.id,v.a);
 for(let turn=0;turn<18&&selected.size<240;turn++)for(const [,items] of ordered){const a=items[(turn+offset)%items.length];if(a)selected.set(a.id,a);if(selected.size>=240)break;}
 const studied=has(db)?db.all("SELECT a.name,s.payload FROM curator_artist_studies s JOIN artists a ON a.id=s.artist_id WHERE s.account_id=? AND s.rowid=(SELECT MAX(rowid) FROM curator_artist_studies WHERE account_id=s.account_id AND artist_id=s.artist_id) ORDER BY s.created_at DESC LIMIT 35",account).map(r=>({name:r.name,styleNotes:parse(r.payload)?.styleNotes})):[];
 return {genres:m.weights.slice(0,60).map(([name,weight])=>({name,weight})),genreSupport:ordered.slice(0,60).map(([genre,items])=>({genre,artists:items.length})),countries:[...countries].sort((a,b)=>b[1]-a[1]).map(([country,artists])=>({country,artists})),followed:[...selected.values()].map(shape),listened:heard.slice(0,45).map(v=>({...shape(v.a),seconds:v.seconds})),coverage:{followedTotal:m.library.length,followedIncluded:selected.size,studied:studied.length},studiedStyles:studied,preferences:require('./preferences.cjs').read(db,account),recent:recent(db,account,now),previousProfile:result(db,account,'profile')?.profile||require('./ai-curation.cjs').latest(db,account)?.profile||null};
}
function playlistContext(db,account,pid,m){
 const p=db.get('SELECT * FROM playlists WHERE account_id=? AND owner_id=? AND (id=? OR spotify_id=?)',account,account,pid,pid);if(!p)return null;
 const allTracks=db.all(`SELECT t.id,t.name,t.artist_name,t.album_name,t.release_year,pi.position FROM playlist_items pi JOIN tracks t ON t.id=pi.track_id WHERE pi.playlist_id=? AND pi.sync_id=(SELECT pi2.sync_id FROM playlist_items pi2 JOIN syncs s ON s.id=pi2.sync_id WHERE pi2.playlist_id=? ORDER BY s.started_at DESC LIMIT 1) ORDER BY pi.position`,p.id,p.id);
 const tracks=allTracks.length<=160?allTracks:Array.from({length:160},(_,i)=>allTracks[Math.round(i*(allTracks.length-1)/159)]),brief=require('./curator-refinements.cjs').brief(db,account,p.spotify_id||p.id);
 return {id:p.spotify_id||p.id,name:p.name,description:p.description||'',brief,curatorDescription:brief?.description||'',tracks,totalTracks:allTracks.length,signature:hash([p.name,p.description,brief?.id,allTracks.map(t=>t.id)]),previousIntent:result(db,account,'playlist',p.spotify_id||p.id)?.intent||null};
}
function dailyPool(db,account,m,day){const albums=db.all("SELECT * FROM albums WHERE length(release_date)=10 AND substr(release_date,6)=? AND release_date<?",day.slice(5),day).filter(a=>m.affinity(a.artist_id)>0).map(a=>({...a,artist:m.candidate(m.byId.get(a.artist_id))}));return require('./insights.cjs').verified(db,albums).filter(a=>a.release_date?.slice(5)===day.slice(5)&&a.release_date<day).map(a=>({...a,years:Number(day.slice(0,4))-Number(a.release_date.slice(0,4))})).slice(0,30);}
function context(db,account,{kind='profile',entity='',cycleId='',now=Date.now()}={}){
 if(kind==='radar'&&require('./radar-carousel.cjs').batch(entity))return require('./radar-carousel.cjs').context(db,account,cycleId,entity,now);
 if(kind==='artist'){
  const a=db.get('SELECT * FROM artists WHERE id=?',entity);if(!a)throw Error(rwText("Artist not found."));
  const manual=parse(db.get('SELECT genres FROM artist_overrides WHERE account_id=? AND artist_id=? ORDER BY rowid DESC LIMIT 1',account,a.id)?.genres),genres=manual||db.all("SELECT name FROM artist_genres WHERE artist_id=? AND kind='genre' GROUP BY name ORDER BY MAX(weight*confidence) DESC LIMIT 12",a.id).map(g=>g.name);
  const albums=db.all('SELECT id,name,release_date,primary_type,label FROM albums WHERE artist_id=? ORDER BY release_date DESC LIMIT 35',a.id),ids=db.all('SELECT source,value FROM identifiers WHERE artist_id=?',a.id);
  return {kind,artist:{id:a.id,name:a.name,spotify_id:a.spotify_id,mbid:a.mbid,country:a.country,genres,biography:a.description,identifiers:ids},albums,previous:artistStudy(db,account,entity),catalogDate:albums.find(a=>a.release_date&&a.release_date<=new Date(now).toISOString().slice(0,10))?.release_date||'',sources:editorial.sources};
 }
 const m=require('./recommend.cjs').buildModel(db,account,now),cycle=parse(db.get('SELECT payload FROM curator_cycles WHERE id=? AND account_id=?',cycleId,account)?.payload),input={kind,entity,today:new Date(now).toLocaleDateString('en-CA'),profile:kind==='radar'?null:kind==='playlist'?{genres:m.weights.map(([name,weight])=>({name,weight})),previousProfile:result(db,account,'profile')?.profile}:profileContext(db,account,m,now),sources:editorial.sources};
 if((cycle?.selectionPolicy||cycle?.mixSettings)&&['weeklyMix','rediscover','newArtists','outsideMainstream','newReleases','worthy','highlights'].includes(kind)){
   input.requestedGenrePercentages=cycle.selectionPolicy?.mix||[];
   input.automaticTaste=cycle.selectionPolicy?.automatic||[];input.personalizationLimit=0.6;
   input.referenceArtists=cycle.referenceArtists||[];
 }
 const exposures=db.all('SELECT section,entity_key,payload,at FROM recommendation_exposures WHERE account_id=? AND at>=? ORDER BY at DESC LIMIT 160',account,now-60*DAY);input.exposureHistory=exposures.map(e=>({section:e.section,id:e.entity_key,name:parse(e.payload)?.name,artist:parse(e.payload)?.artist?.name||parse(e.payload)?.artist_name,at:e.at}));
 if(kind==='weeklyPlan'){const w=require('./weekly-listening.cjs').saved(db,account,Number(entity));if(!w)throw Error(rwText("Weekly suggestions are not ready yet."));return {...input,section:labels.weeklyPlan,candidates:[...w.discographies,...w.albums,...w.genres].map(a=>({id:a.key,name:a.name,kind:a.kind,artist:a.artist_name,genres:a.genres,reason:a.reason,artists:a.artists?.map(a=>a.name)}))};}
 if(kind==='dailyResearch')return require('./daily-research.cjs').researchContext(db,account,input,m);
 if(kind==='profile'){input.playlists=db.all('SELECT name,description,spotify_id FROM playlists WHERE account_id=? AND owner_id=? ORDER BY updated_at DESC',account,account).slice(0,60).map(p=>({name:p.name,description:p.description,previousIntent:result(db,account,'playlist',p.spotify_id)?.intent}));return input;}
 if(['radar','essentials'].includes(kind)){if(kind==='radar'&&['awards','award-records'].includes(entity)){const year=Number(input.today.slice(0,4));input.exposureHistory=[];input.awardSources=[`https://www.grammy.com/news/${year}-grammys-nominations-full-winners-nominees-list/`,...['best-jazz-vocal-album','best-global-music-album','best-alternative-music-album','best-rock-album','album-of-the-year'].map(category=>`https://www.grammy.com/awards/categories/${category}/${year}/`),'https://www.latingrammy.com/pt/awards/'];input.researchInstruction='Use official Grammy and Latin Grammy pages to verify up to three recent winners in album categories across different scenes. Check title, artist, category, award date and explicit winner status. Cite the official page. Exclude nominations and song, artist or career awards.';return input;}if(kind==='radar'){const previous=db.get("SELECT a.payload FROM curator_attempts a JOIN curator_tasks t ON t.id=a.task_id WHERE t.account_id=? AND t.kind='radar' AND t.cycle_id=? ORDER BY a.seq DESC LIMIT 1",account,cycleId);if(previous){try{const raw=parse(previous.payload),out=parseOutput(raw.text),refs=editorial.citations(raw.citations);input.researchLeads=(out.albums||[]).filter(a=>editorial.evidence(a.evidence,refs,{album:a.title,artist:a.artist,now,global:true}).length).slice(0,9);input.researchInstruction="Each album has one source. Find a second independent positive review or verify an official album award win. Reopen and cite the original source too. Discard unconfirmed leads.";}catch{}}}return input;}
 let candidates=[];
 if(kind==='playlist'){const p=playlistContext(db,account,entity,m);if(!p)throw Error(rwText("Playlist belongs to another user.|1242"));input.playlist=p;input.playlistReviewVersion=require('./curator-refinements.cjs').VERSION;input.publicationCycle=require('./curator-refinements.cjs').root(db,account)?.cycle_id||null;input.exposureHistory=[];candidates=require('./recommend.cjs').playlistRecommendations(db,account,entity,m,80)?.tracks||[];}
 else if(kind==='graph'){const graph=parse(db.get("SELECT payload FROM graph_snapshots WHERE account_id=? AND json_extract(payload,'$.focus.id')=? ORDER BY id DESC LIMIT 1",account,entity)?.payload);input.focus=graph?.focus;candidates=(graph?.nodes||[]).filter(a=>a.id!==graph?.focus?.id);}
 else if(kind==='daily')candidates=dailyPool(db,account,m,entity);
 else if(kind==='additions')candidates=require('./insights.cjs').additions(db,account,now).artists;
 else if(kind==='surprise')candidates=m.artists.filter(a=>!m.known(a.id)&&!m.observed(a.id)&&m.affinity(a.id)>0&&m.ready(a.id)).sort((a,b)=>m.affinity(b.id)-m.affinity(a.id)).slice(0,80).map(m.candidate);
 else candidates=cycle?.artistSections?.[kind]||cycle?.[kind]||[];
 if(kind==='worthy')candidates=cycle?.worthyCandidates||cycle?.worthy||[];
 if(kind==='newReleases')candidates=cycle?.releaseCandidates||cycle?.newReleases||[];
 input.candidates=candidates.slice(0,80).map(a=>({id:a.id,name:a.name,referenceScores:kind==='playlist'||input.referenceArtists?.length?(a.artist||a).referenceScores:undefined,artist:a.artist?.name||a.artist_name,artistId:a.artist_id,album:a.album_name,releaseYear:a.release_year,durationMs:a.duration_ms,genres:a.genres||a.artist?.genres||m.genres.get(a.artist_id||a.id)||[],releaseDate:a.release_date,listeners:a.listeners,evidence:a.evidence,audience:a.audience,alreadyFollowed:a.artist_id?m.known(a.artist_id):m.known(a.id)}));input.section=labels[kind]||kind;return input;
}
function parseOutput(text){const s=String(text).trim().replace(/^```(?:json)?\s*/,'');if(s[0]!=='{')throw Error('Expected JSON object');let depth=0,quoted=false,escape=false;for(let i=0;i<s.length;i++){const c=s[i];if(quoted){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quoted=false;continue;}if(c==='"')quoted=true;else if(c==='{')depth++;else if(c==='}'&&--depth===0)return JSON.parse(s.slice(0,i+1));}throw Error('Incomplete JSON');}
function validate(kind,output,input,rawCitations=[],now=Date.now()){
 if(!output||typeof output!=='object'||Array.isArray(output))throw Error(rwText("Invalid curation."));const refs=editorial.citations(rawCitations);
 if(kind==='dailyResearch')return require('./daily-research.cjs').validate(output,input,rawCitations);
 if(kind==='profile'){
  const known=new Set([...(input.profile.followed||[]),...(input.profile.listened||[])].map(a=>a.id)),profile=clean(output.profile,1400);if(profile.length<30)throw Error(rwText("Incomplete music profile."));
  return {profile,currentDirection:clean(output.currentDirection,350),dimensions:(output.dimensions||[]).filter(d=>d&&clean(d.name)&&Array.isArray(d.referenceIds)&&d.referenceIds.some(id=>known.has(id))).slice(0,8).map(d=>({name:clean(d.name,80),description:clean(d.description,250),referenceIds:d.referenceIds.filter(id=>known.has(id)).slice(0,8)})),discoveryDirections:(output.discoveryDirections||[]).filter(d=>typeof d==='string').slice(0,6).map(d=>clean(d,160)),coverage:input.profile.coverage};
 }
 if(kind==='artist'){
  if(output.identified!==true)return {identified:false,artistId:input.artist.id,reason:rwText("Sources could not confirm identity.")};
  if(output.artistId!==input.artist.id||editorial.identity(output.artistName)!==editorial.identity(input.artist.name))throw Error(rwText("Study identity unconfirmed."));
  const sources=(output.sourceUrls||[]).map(u=>refs.get(editorial.canonical(u))).filter(Boolean);if(!sources.length)throw Error(rwText("Study lacks consulted sources."));
  const allowed=new Set(input.albums.map(a=>a.id)),albums=(output.albums||[]).filter(a=>allowed.has(a.id)&&(a.sourceUrls||[]).some(u=>refs.has(editorial.canonical(u)))).slice(0,8).map(a=>({id:a.id,description:clean(a.description,700),label:clean(a.label,160)||null,credits:(a.credits||[]).filter(c=>c&&refs.has(editorial.canonical(c.sourceUrl))&&clean(c.name)&&clean(c.role)).slice(0,15).map(c=>({name:clean(c.name,160),role:clean(c.role,100),source:refs.get(editorial.canonical(c.sourceUrl))})),sources:(a.sourceUrls||[]).map(u=>refs.get(editorial.canonical(u))).filter(Boolean).slice(0,5)}));
  return {identified:true,artistId:input.artist.id,biography:clean(output.biography,1600),styleNotes:clean(output.styleNotes,600),genres:(output.genres||[]).filter(g=>typeof g==='string').slice(0,12).map(g=>clean(g,80)),sources:sources.slice(0,8),albums};
 }
 if(['radar','essentials'].includes(kind)){
  const albums=[],seen=new Set();for(const a of Array.isArray(output.albums)?output.albums:[]){const title=clean(a.title,240),artist=clean(a.artist,180),key=norm(title)+'|'+norm(artist);if(!title||!artist||seen.has(key))continue;
   const evidence=editorial.evidence(a.evidence,refs,{album:title,artist,now,global:kind==='radar'}).filter(e=>!input.editorialOnly||e.kind==='editorial');if(input.editorialOnly? !evidence.some(e=>e.kind==='editorial') : !editorial.qualifies(evidence,{global:kind==='radar'}))continue;seen.add(key);
   albums.push({title,artist,headline:clean(a.headline,100),reason:clean(a.reason,500),genres:(a.genres||[]).filter(g=>typeof g==='string').slice(0,6).map(g=>clean(g,80)),region:evidence.find(e=>e.region!=='Global')?.region||'Global',releaseDate:/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(a.releaseDate||'')?a.releaseDate:null,evidence});if(albums.length>=9)break;
  }return {albums};
 }
 const allowed=new Map((input.candidates||[]).map(a=>[a.id,a])),seen=new Set(),picks=[];for(const p of Array.isArray(output.picks)?output.picks:[]){const a=allowed.get(p.id);if(!a||seen.has(p.id))continue;seen.add(p.id);const evidence=editorial.evidence(p.evidence,refs,{album:a.name,artist:a.artist,now});picks.push({id:p.id,reason:clean(p.reason,350),headline:evidence.length?clean(p.headline,100):'',evidence});if(picks.length>=(kind==='playlist'?3:24))break;}
 return {summary:clean(output.summary,550),intent:kind==='playlist'?clean(output.intent,900):null,picks,signature:input.playlist?.signature||null,briefId:input.playlist?.brief?.id||'',reviewVersion:input.playlistReviewVersion||null};
}
function blend(items,review,{limit=12,seen=new Map()}={}){
 const picks=new Map((review?.picks||[]).map((p,i)=>[p.id,{...p,rank:i}]));
 items=require('./recommend.cjs').diverse(items,Infinity);
 return items.map((a,i)=>{const p=picks.get(a.id),old=seen.get(a.spotify_id?'spotify:'+a.spotify_id:a.id)||0,base=1-i/Math.max(1,items.length),ai=p?1-p.rank/Math.max(1,picks.size):0;return {item:{...a,...(p?{curatorReason:p.reason,curatorHeadline:p.headline,editorialEvidence:p.evidence,curatorScore:ai}:{} )},score:base*.7+ai*.3-Math.min(.18,old*.045),i};}).sort((a,b)=>b.score-a.score||a.i-b.i).slice(0,limit).map(v=>v.item);
}
function albumData(db,account,a){const artist=a.artist||db.get('SELECT id,name,spotify_id,image FROM artists WHERE id=?',a.artist_id),manual=artist&&db.get('SELECT genres FROM artist_overrides WHERE account_id=? AND artist_id=? ORDER BY rowid DESC LIMIT 1',account,artist.id),genres=manual?parse(manual.genres):[...new Set([...(a.genres||[]),...(artist?.genres||[]),(a.artist_id?db.genres(a.artist_id,account).map(g=>g.name):[])].flat().filter(Boolean))];return {...a,artist,artist_name:artist?.name||a.artist_name||a.artists?.map(v=>v.name).join(', ')||'',genres:(genres||[]).slice(0,4)};}
function latestTaskEvents(db,account){return db.all('SELECT t.*,e.status,e.at,e.retry_at,e.payload FROM curator_tasks t JOIN curator_events e ON e.seq=(SELECT MAX(seq) FROM curator_events WHERE task_id=t.id) WHERE t.account_id=? ORDER BY t.created_at,t.rowid',account);}
class Curator {
 constructor(db,account,{settings,providers,prepareRun,contextBuilder=context,now=()=>Date.now()}={}){
  this.prepareRun=prepareRun;this.preparing=new Map();
  this.db=db;this.account=account;this.settings=settings;this.providers=providers;this.contextBuilder=contextBuilder;this.now=now;this.busy=false;this.lastScan=0;migrate(db);
  for(const a of db.all('SELECT id FROM accounts'))for(const t of latestTaskEvents(db,a.id).filter(t=>t.status==='running'))this.event(t.id,'retry',{error:rwText("Research interrupted. Resuming from last checkpoint.")},this.now()+60000);
 }
 event(id,status,payload={},retryAt=0){this.db.run('INSERT INTO curator_events(task_id,status,at,retry_at,payload) VALUES(?,?,?,?,?)',id,status,this.now(),retryAt,json(payload));}
 queue(account,kind,entity='',cycle=null,priority=20,signature=''){
  const key=hash([VERSION,account,kind,entity,cycle||signature,...(cycle&&signature?[signature]:[])]),old=this.db.get('SELECT id FROM curator_tasks WHERE task_key=?',key);if(old)return old.id;
  const id=randomUUID();this.db.run('INSERT INTO curator_tasks VALUES(?,?,?,?,?,?,?,?)',id,key,account,cycle,kind,entity,priority,this.now());this.event(id,'queued');return id;
 }
 reviewGraph(account,graph){if(!graph?.focus?.id||!this.enabled(account))return graph;const id=graph.focus.id,previous=result(this.db,account,'graph',id),neighbors=(graph.nodes||[]).filter(a=>a.id!==id);this.queue(account,'graph',id,null,45,String(renewal.anchor(this.db,account,this.now())));return {...graph,nodes:[graph.focus,...blend(neighbors,previous,{limit:60})]};}
 publicationId(account){
  const id=this.db.get('SELECT cycle_id FROM curator_publications p WHERE account_id=? AND NOT EXISTS(SELECT 1 FROM curator_cycle_events e WHERE e.cycle_id=p.cycle_id) ORDER BY created_at DESC LIMIT 1',account)?.cycle_id;
  return id?id+require('./curator-refinements.cjs').revision(this.db,account,id):null;
 }
 enabled(account){const s=this.account.status();return !this.settings?.().activityPaused&&s.configured&&s.musicAccountId===account;}
 savedFeed(account){const f=publication(this.db,account);return f?{...require('./curator-refinements.cjs').compose(this.db,account,f),nextRefreshAt:f.createdAt+(Number(this.settings?.().cadenceDays)||4)*DAY}:null;}
 activeCycle(account){
  return this.db.get('SELECT c.id,c.created_at,c.base_run_id FROM curator_cycles c LEFT JOIN curator_publications p ON p.cycle_id=c.id WHERE c.account_id=? AND p.cycle_id IS NULL AND NOT EXISTS(SELECT 1 FROM curator_cycle_events e WHERE e.cycle_id=c.id) ORDER BY c.created_at DESC LIMIT 1',account);
 }
 async prepare(account,force=false){
  if(!this.prepareRun||this.stopped)return;
  if(this.preparing.has(account))return this.preparing.get(account);
  const now=this.now(),cadenceDays=Number(this.settings?.().cadenceDays)||4;
  const latest=()=>renewal.latest(this.db,account),before=latest(),rec=require('./recommend.cjs');
  if(!force&&before?.algorithm_version===rec.VERSION&&renewal.expires(before,cadenceDays)>now)return;
  const job=this.prepareRun(account,{now,cadenceDays}).then(result=>{
    if(this.stopped)return;
    if(latest()?.id!==before?.id)return;
    rec.saveRun(this.db,result);
    return result;
  });
  this.preparing.set(account,job);
  try{return await job;}finally{this.preparing.delete(account);}
 }
 feed(account,{force=false,prepared}={}){
  const now=this.now(),cadenceDays=Number(this.settings?.().cadenceDays)||4,enabled=this.enabled(account);
  if(enabled)this.ensureCycle(account,force,prepared);
  const pending=enabled&&this.activeCycle(account),saved=!pending&&this.savedFeed(account);
  const current=renewal.latest(this.db,account),edition=radar.ensure(this,account);
  const showLive=require('./weekly-listening.cjs').showLive(this.db,account);
  const visible=items=>Array.isArray(items)?require('../lib/listening-plan.cjs').visibleAlbums(items,showLive):items;
  const decorate=feed=>({...feed,newReleases:visible(feed.newReleases),worthy:visible(feed.worthy),highlights:visible(feed.highlights),globalRadar:visible(edition.items),radarRevision:radar.revision(this.db,account,now),radarAt:edition.at,weeklyRadar:true});
  if(!force&&!pending&&saved?.version===require('./recommend.cjs').VERSION&&saved.nextRefreshAt>now&&(!current||saved.createdAt>=current.created_at))return decorate(saved);
  const rec=require('./recommend.cjs');
  // Local recommendations remain available while an external review is pending.
  const run=pending?parse(this.db.get('SELECT payload FROM curator_cycles WHERE id=?',pending.id).payload):prepared||rec.generate(this.db,account,{now,cadenceDays,force:force&&!enabled});
  const feed=rec.present(this.db,run);
  if(pending)feed.nextRefreshAt=feed.createdAt+cadenceDays*DAY;
  if(pending)feed.curationPending=true;
  feed.playlists=require('./curator-refinements.cjs').playlistGroups(this.db,account,feed.playlists,null,{allowDescribed:!enabled});
  return decorate(feed);
 }
 ensureCycle(account,force=false,prepared){
  if(!this.enabled(account))return null;
  const active=this.activeCycle(account),now=this.now(),cadenceDays=Number(this.settings?.().cadenceDays)||4;
  if(active){
    const newest=renewal.latest(this.db,account);
    if(!force&&newest?.id===active.base_run_id&&newest.algorithm_version===require('./recommend.cjs').VERSION&&now<active.created_at+cadenceDays*DAY)return active.id;
    this.db.transaction(()=>{
      this.db.run('INSERT INTO curator_cycle_events(cycle_id,at,reason) VALUES(?,?,?)',active.id,now,rwText("Selection expired before review."));
      for(const t of latestTaskEvents(this.db,account))if(t.cycle_id===active.id&&['queued','retry','running'].includes(t.status))this.event(t.id,'expired');
    });
  }
  const published=this.db.get('SELECT cycle_id,created_at FROM curator_publications p WHERE account_id=? AND NOT EXISTS(SELECT 1 FROM curator_cycle_events e WHERE e.cycle_id=p.cycle_id) ORDER BY created_at DESC LIMIT 1',account);
  const prior=published&&this.db.get('SELECT base_run_id,created_at FROM curator_cycles WHERE id=?',published.cycle_id);
  const recent=renewal.latest(this.db,account);
  if(prior&&!force&&prior.base_run_id===recent?.id&&recent.algorithm_version===require('./recommend.cjs').VERSION&&prior.created_at+cadenceDays*DAY>now)return published.cycle_id;
  const latest=this.db.get('SELECT id,created_at FROM recommendation_runs WHERE account_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1',account);
  const used=latest&&this.db.get('SELECT id FROM curator_cycles WHERE account_id=? AND base_run_id=?',account,latest.id);
  const base=prepared||require('./recommend.cjs').generate(this.db,account,{now,cadenceDays,force:force||!!used||!!(published&&latest?.created_at<=published.created_at)});
  const id=randomUUID();this.db.run('INSERT INTO curator_cycles VALUES(?,?,?,?,?,?)',id,account,base.id,base.createdAt,base.nextRefreshAt,json(base));
  this.profileTask(account);
  for(const [i,k] of ['weeklyMix','rediscover','newArtists','outsideMainstream','newReleases','worthy','highlights','additions','surprise'].entries())this.queue(account,k,'',id,10+i);
  if(this.account.status().webSearch)this.queue(account,'essentials','',id,4);
  for(const p of this.db.all('SELECT id,spotify_id FROM playlists WHERE account_id=? AND owner_id=? ORDER BY updated_at DESC',account,account))this.queue(account,'playlist',p.spotify_id||p.id,id,30);
  setImmediate(()=>this.tick().catch(()=>{}));return id;
 }
 enqueue(account,manual=false){if(!this.enabled(account))throw Error(rwText("Connect and enable ChatGPT for this library."));return {id:this.ensureCycle(account,manual),pending:true};}
 profileTask(account,manual=false){
  const current=result(this.db,account,'profile');
  if(!manual&&current?.profile)return null;
  if(!this.enabled(account)||this.settings?.().activityPaused){
    if(manual)throw Error(rwText("Resume RealWave and connect ChatGPT to update your profile."));
    return null;
  }
  const pending=latestTaskEvents(this.db,account).find(t=>t.kind==='profile'&&['queued','retry','running'].includes(t.status));
  if(pending)return pending.id;
  const task=this.queue(account,'profile','',null,0,manual?randomUUID():'initial');
  if(manual)setImmediate(()=>this.tick().catch(()=>{}));
  return task;
 }
 status(account){
  const tasks=latestTaskEvents(this.db,account),cycle=this.db.get('SELECT * FROM curator_cycles WHERE account_id=? ORDER BY created_at DESC LIMIT 1',account),current=cycle?tasks.filter(t=>t.cycle_id===cycle.id):[],active=tasks.find(t=>t.status==='running'),profile=result(this.db,account,'profile')||require('./ai-curation.cjs').latest(this.db,account),studies=this.db.get('SELECT COUNT(DISTINCT artist_id) n FROM curator_artist_studies WHERE account_id=?',account).n,followed=this.db.followedArtists(account).length;
  return {profile,profilePending:tasks.some(t=>t.kind==='profile'&&['queued','retry','running'].includes(t.status)),curation:profile,jobs:tasks.filter(t=>['queued','running','retry','failed'].includes(t.status)).sort((a,b)=>a.priority-b.priority).slice(0,8).map(t=>({id:t.id,status:t.status,kind:t.kind,label:t.kind==='playlist'?rwText("Playlist curation"):labels[t.kind]||t.kind,payload:parse(t.payload)})),cycle:cycle?{id:cycle.id,reviewed:current.filter(t=>['complete','failed'].includes(t.status)).length,total:current.length,published:!!this.db.get('SELECT 1 n FROM curator_publications WHERE cycle_id=?',cycle.id),nextRefreshAt:cycle.expires_at}:null,current:active?{kind:active.kind,label:labels[active.kind]||rwText("Your playlist"),artist:active.kind==='artist'?this.db.get('SELECT name FROM artists WHERE id=?',active.entity_id)?.name:null}:null,studies:{done:studies,total:followed},pending:tasks.filter(t=>['queued','retry'].includes(t.status)).length,failed:tasks.filter(t=>t.status==='failed').length,researchEnabled:this.account.status().webSearch===true,sourceCount:editorial.sources.filter(s=>s.kind==='editorial').length};
 }
 invalidate(account,reason=rwText("Music preferences updated"),prepared){
  for(const c of this.db.all('SELECT id FROM curator_cycles WHERE account_id=? AND NOT EXISTS(SELECT 1 FROM curator_cycle_events e WHERE e.cycle_id=curator_cycles.id)',account)){
   this.db.run('INSERT INTO curator_cycle_events(cycle_id,at,reason) VALUES(?,?,?)',c.id,this.now(),reason);
   for(const t of latestTaskEvents(this.db,account).filter(t=>t.cycle_id===c.id&&['queued','retry','running'].includes(t.status)))this.event(t.id,'cancelled',{reason});
  }
  return this.ensureCycle(account,true,prepared);
 }
 async schedule(){
  if(this.settings?.().activityPaused)return;
  const s=this.account.status();if(!s.configured||!s.musicAccountId)return;const account=s.musicAccountId;
  try{
   const prepared=await this.prepare(account);
   if(this.stopped||this.settings?.().activityPaused)return;
   this.profileTask(account);this.ensureCycle(account,false,prepared);require('./curator-refinements.cjs').ensure(this,account);require('./radar-carousel.cjs').ensure(this,account);require('./daily-research.cjs').queue(this,account);
   if(this.now()-this.lastScan>15*60000){this.lastScan=this.now();this.queueStudies(account);}
   this.publishReady(account);this.tick().catch(()=>{});
  }catch(error){console.warn(rwText("Unable to schedule curation"),error.name,error.code||'');}
 }
 queueStudies(account){
  // Persistent queue; completed artists are studied again only for a newer album.
  const today=new Date(this.now()).toISOString().slice(0,10),followed=this.db.followedArtists(account);
  this.db.transaction(()=>{for(const a of followed){const old=this.db.get('SELECT created_at,catalog_date,payload FROM curator_artist_studies WHERE account_id=? AND artist_id=? ORDER BY created_at DESC LIMIT 1',account,a.id),latest=this.db.get("SELECT id,release_date FROM albums WHERE artist_id=? AND primary_type='album' AND release_date<=? ORDER BY release_date DESC,updated_at DESC LIMIT 1",a.id,today),previous=parse(old?.payload);
    if(!old||latest&&!(previous?.catalogIds||[]).includes(latest.id)&&latest.release_date>=new Date(previous?.profileStudiedAt||old.created_at).toISOString().slice(0,10)&&latest.release_date>=(old.catalog_date||''))this.queue(account,'artist',a.id,null,100,old?'album:'+latest.id+':'+latest.release_date:'initial');
    if(previous?.identified)this.queueAlbumStudies(account,a.id,previous);
  }});
 }
 queueAlbumStudies(account,artistId,study){
  const attempted=new Set([...(study.attemptedAlbumIds||[]),...(study.albums||[]).map(a=>a.id)]),today=new Date(this.now()).toISOString().slice(0,10),unique=new Map();
  for(const row of this.db.all("SELECT i.payload FROM curator_tasks t JOIN curator_inputs i ON i.task_id=t.id WHERE t.account_id=? AND t.kind='artist' AND t.entity_id=?",account,artistId)){const input=parse(row.payload);if(input?.studyMode==='albums')for(const a of input.albums||[])attempted.add(a.id);}
  for(const a of this.db.all("SELECT id,name,release_date,primary_type,label FROM albums WHERE artist_id=? AND primary_type='album' AND (release_date IS NULL OR release_date<=?) ORDER BY release_date DESC",artistId,today))if(!unique.has(norm(a.name)))unique.set(norm(a.name),a);
  const remaining=[...unique.values()].filter(a=>!attempted.has(a.id));if(!remaining.length)return;
  let base;for(let i=0;i<remaining.length;i+=8){const albums=remaining.slice(i,i+8),id=this.queue(account,'artist',artistId,null,110,'album-context:'+hash(albums.map(a=>a.id).sort()));if(this.db.get('SELECT 1 n FROM curator_inputs WHERE task_id=?',id))continue;base||=context(this.db,account,{kind:'artist',entity:artistId,now:this.now()});this.db.run('INSERT INTO curator_inputs VALUES(?,?) ON CONFLICT DO NOTHING',id,json({...base,studyMode:'albums',albums,previous:study}));}
 }
 retry(account){for(const t of latestTaskEvents(this.db,account).filter(t=>t.kind!=='profile'&&['failed','retry'].includes(t.status)))this.event(t.id,'queued',{manualRetry:true});setImmediate(()=>this.tick().catch(()=>{}));return {ok:true};}
 async tick(){
  if(this.busy||this.stopped||this.settings?.().activityPaused)return;const state=this.account.status();if(!state.configured||!state.musicAccountId)return;
  const account=state.musicAccountId;if(this.db.get('SELECT until_at FROM curator_pauses WHERE account_id=? ORDER BY seq DESC LIMIT 1',account)?.until_at>this.now())return;for(const old of latestTaskEvents(this.db,account).filter(t=>(t.kind==='radar'&&t.cycle_id!==radar.weekId(this.now())||t.kind==='dailyResearch'&&t.entity_id!==require('./daily-research.cjs').dayKey(renewal.anchor(this.db,account,this.now()))||t.kind==='playlist'&&!t.cycle_id&&t.created_at<(require('./curator-refinements.cjs').root(this.db,account)?.created_at||0))&&['queued','retry'].includes(t.status)))this.event(old.id,'expired',{reason:rwText("Previous review kept without new research.")});const task=latestTaskEvents(this.db,account).filter(t=>['queued','retry'].includes(t.status)&&t.retry_at<=this.now()&&(state.webSearch||!['artist','radar','essentials','dailyResearch'].includes(t.kind))).sort((a,b)=>a.priority-b.priority||a.created_at-b.created_at)[0];if(!task){this.publishReady(account);return;}
  if(task.kind==='profile'&&task.cycle_id&&result(this.db,account,'profile')?.profile){this.event(task.id,'cancelled');return;}
  this.busy=true;this.event(task.id,'running');
  try{
   let input=parse(this.db.get('SELECT payload FROM curator_inputs WHERE task_id=?',task.id)?.payload);if(!input){input=await this.contextBuilder(this.db,account,{kind:task.kind,entity:task.entity_id,cycleId:task.cycle_id,now:this.now()});this.db.run('INSERT INTO curator_inputs VALUES(?,?) ON CONFLICT DO NOTHING',task.id,json(input));}
   const retryFeedback=require('./curator-retry.cjs').feedback(this.db,task);if(retryFeedback)input={...input,retryFeedback};
   let value;
   if(task.kind!=='playlist'&&Array.isArray(input.candidates)&&!input.candidates.length)value={summary:rwText("No confirmed candidates for this selection yet."),picks:[],intent:task.kind==='playlist'?'':null};
   else{
    const family=task.kind==='radar'&&require('./radar-carousel.cjs').batch(task.entity_id)?'radarEditorial':task.kind==='radar'&&(['awards','award-records'].includes(task.entity_id)||require('./radar-carousel.cjs').batch(task.entity_id)?.awards)?'radarAwards':task.kind==='playlist'?'playlist':task.kind==='dailyResearch'?'dailyResearch':task.kind==='weeklyPlan'?'weeklyPlan':task.kind==='profile'?'profile':task.kind==='artist'?'artist':['radar','essentials'].includes(task.kind)?'research':'review',search=state.webSearch&&['radar','essentials','artist','worthy','highlights','dailyResearch'].includes(task.kind)||state.webSearch&&task.kind==='playlist'&&!!(input.playlist?.curatorDescription||input.playlist?.description),domains=editorial.sources.filter(s=>family==='radarEditorial'?['editorial','aggregator'].includes(s.kind):family==='radarAwards'?s.kind==='award':['artist','dailyResearch'].includes(family)||s.kind!=='metadata').map(s=>s.domain);
    const response=await this.account.generate(require('./curator-prompts.cjs').instructions(family),input,{webSearch:search,domains:task.kind==='playlist'?[]:domains});this.db.run('INSERT INTO curator_attempts(task_id,at,payload) VALUES(?,?,?)',task.id,this.now(),json({text:response.text,citations:response.citations,usage:response.usage}));let output;try{output=parseOutput(response.text);}catch{throw Error(rwText("Curator response invalid."));}
    value=validate(task.kind,output,input,response.citations,this.now());
    if(task.kind==='playlist'&&(input.playlist?.curatorDescription||input.playlist?.description)&&value.picks.length){
     const proposed=value.picks.map(p=>p.id),verificationInput={playlist:input.playlist,candidates:input.candidates.filter(a=>proposed.includes(a.id)),retryFeedback,task:"Assess tracks independently against the description and repertoire without assuming approval."};
     const verification=await this.account.generate(require('./curator-prompts.cjs').instructions('playlistVerify'),verificationInput,{webSearch:state.webSearch,domains:[]});
     this.db.run('INSERT INTO curator_attempts(task_id,at,payload) VALUES(?,?,?)',task.id,this.now(),json({stage:'playlist-verification',text:verification.text,citations:verification.citations,usage:verification.usage}));
     value=require('./playlist-intent.cjs').verify(input,value,parseOutput(verification.text),verification.citations);value.evidenceVersion='playlist-sources-1';value.rejectedIds=proposed.filter(id=>!value.picks.some(p=>p.id===id));
    }
   }
   if(task.cycle_id&&this.db.get('SELECT 1 n FROM curator_cycle_events WHERE cycle_id=?',task.cycle_id))return;
   const after=this.account.status();if(!after.configured||after.musicAccountId!==account||after.settings_version!==state.settings_version)throw Error(rwText("Connection preferences changed during curation."));
   if(input.candidates?.length!==0&&require('./curator-retry.cjs').defer(this,task,value)){this.publishReady(account);return;}
   if(task.kind==='dailyResearch')this.storeLeads(task,value.albums);
   this.db.run('INSERT INTO curator_results VALUES(?,?,?,?,?,?) ON CONFLICT(task_id) DO NOTHING',task.id,account,task.kind,task.entity_id,this.now(),json(value));
   if(task.kind==='artist'){
    const previous=artistStudy(this.db,account,task.entity_id),merged={...(previous||{}),...(value.identified?value:previous?.identified?{}:value),profileStudiedAt:input.studyMode==='albums'?(previous?.profileStudiedAt||previous?.createdAt||this.now()):this.now(),biography:value.biography||previous?.biography,styleNotes:value.styleNotes||previous?.styleNotes,albums:[...new Map([...(previous?.albums||[]),...(value.albums||[])].map(a=>[a.id,a])).values()],catalogIds:[...new Set([...(previous?.catalogIds||[]),...input.albums.filter(a=>(a.release_date||'')<=new Date(this.now()).toISOString().slice(0,10)).map(a=>a.id)])],attemptedAlbumIds:[...new Set([...(previous?.attemptedAlbumIds||[]),...(input.studyMode==='albums'?input.albums.map(a=>a.id):(value.albums||[]).map(a=>a.id))])]};this.db.run('INSERT INTO curator_artist_studies VALUES(?,?,?,?,?,?)',randomUUID(),account,task.entity_id,input.catalogDate||previous?.catalogDate||'',this.now(),json(merged));if(merged.identified&&input.studyMode!=='albums')this.queueAlbumStudies(account,task.entity_id,merged);
    if(value.identified)this.db.raw('chatgpt-web',task.entity_id,'curated-profile',value.sources[0].url,value,36500*DAY,.65);
   }
   if(['radar','essentials'].includes(task.kind))this.storeLeads(task,value.albums);
   if(task.kind==='radar'&&!/^radar-(editorial|carousel)-/.test(task.entity_id)&&!require('./radar-carousel.cjs').batch(task.entity_id)&&!['awards','award-records'].includes(task.entity_id)&&value.albums.length<3){if(task.entity_id==='crosscheck'||!input.researchLeads?.length&&this.db.get("SELECT 1 FROM curator_tasks WHERE account_id=? AND cycle_id=? AND kind='radar' AND id<>?",account,task.cycle_id,task.id))this.queue(account,'radar','awards',task.cycle_id,4,'awards-2');else this.queue(account,'radar','crosscheck',task.cycle_id,4,'crosscheck-2');}
   this.event(task.id,'complete',{label:labels[task.kind]||'Playlist',count:value.picks?.length??value.albums?.length??1,model:state.model});
   if(task.kind==='playlist')require('./curator-refinements.cjs').publishPlaylist(this,task,value,input);
   this.publishReady(account);radar.publish(this,account);if(task.kind==='dailyResearch')require('./daily-research.cjs').publish(this,account);
  }catch(e){if(this.settings?.().activityPaused){this.event(task.id,'retry',{},this.now());return;}const attempts=this.db.get("SELECT count(*) n FROM curator_events WHERE task_id=? AND status='running'",task.id).n,message=clean(e.message,220),limited=/limite|429|plano.*indispon|usage|quota/i.test(message),wait=limited?6*3600000:Math.min(6*3600000,60000*2**attempts);if(limited)this.db.run('INSERT INTO curator_pauses(account_id,until_at,reason) VALUES(?,?,?)',account,this.now()+wait,message);this.event(task.id,attempts>=4&&!limited?'failed':'retry',{error:message},this.now()+wait);}
  finally{this.busy=false;if(this.stopped)return;this.nextTimer=setTimeout(()=>this.tick().catch(()=>{}),task.kind==='artist'?30000:1500);this.nextTimer.unref?.();}
 }
 storeLeads(task,albums){
  this.db.transaction(()=>{for(const lead of albums||[]){const existing=this.db.all('SELECT * FROM artists WHERE name_key=?',norm(lead.artist)),native=[...new Map(existing.filter(a=>a.spotify_id&&editorial.identity(a.name)===editorial.identity(lead.artist)).map(a=>[a.spotify_id,a])).values()],artist=native.length===1?native[0]:this.db.ensureArtist({name:lead.artist},'curator-research');
    const same=this.db.get('SELECT id FROM albums WHERE artist_id=? AND name_key=? LIMIT 1',artist.id,norm(lead.title)),albumId=same?.id||this.db.album({artist_id:artist.id,name:lead.title,release_date:lead.releaseDate,primary_type:'album',source:'chatgpt-editorial',source_url:lead.evidence[0].url});
    this.db.run('INSERT INTO curator_album_leads VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',randomUUID(),task.account_id,task.cycle_id||task.id,task.kind==='dailyResearch'?'daily:'+task.entity_id:task.kind==='essentials'?'worthy':'radar',albumId,this.now(),json(lead));this.providers?.queueArtist(artist,8);
  }});
 }
 leadAlbums(account,section,cycleId){
  const rows=this.db.all('SELECT l.*,a.artist_id FROM curator_album_leads l JOIN albums a ON a.id=l.album_id WHERE l.account_id=? AND l.section=? AND (l.cycle_id=? OR l.created_at>?) ORDER BY l.created_at DESC',account,section,cycleId,this.now()-90*DAY),items=[];
  for(const row of rows){const a=this.db.get('SELECT * FROM albums WHERE id=?',row.album_id),lead=parse(row.payload),verified=require('./insights.cjs').verified(this.db,[{...a,artist:this.db.get('SELECT * FROM artists WHERE id=?',a.artist_id)}])[0];if(verified&&(section!=='radar'||lead.evidence.some(e=>Date.parse(e.publishedAt)>this.now()-370*DAY)))items.push(albumData(this.db,account,{...verified,genres:lead.genres,curatorHeadline:lead.headline,curatorReason:lead.reason,editorialEvidence:lead.evidence,region:lead.region}));}
  return section==='radar'?require('./radar-carousel.cjs').enrich(this.db,account,cycleId,items,this.now()):items;
 }
 catalogPending(account){
  return this.db.all("SELECT DISTINCT a.* FROM curator_album_leads l JOIN albums a ON a.id=l.album_id LEFT JOIN release_resolutions r ON r.album_id=a.id WHERE l.account_id=? AND (r.album_id IS NULL OR r.state<>'verified' AND r.next_retry<=?) ORDER BY l.created_at DESC LIMIT 24",account,this.now()).map(a=>({...a,artist:this.db.get('SELECT id,name,spotify_id FROM artists WHERE id=?',a.artist_id)}));
 }
 catalogResolved(account,body){
  if(!this.db.get('SELECT 1 n FROM curator_album_leads WHERE account_id=? AND album_id=?',account,body.albumId))throw Error(rwText("Album outside this library’s research."));
  const value=require('./insights.cjs').resolveRelease(this.db,body,this.now());
  if(body.state==='verified'){
   const album=this.db.get('SELECT * FROM albums WHERE id=?',body.albumId),artist=this.db.get('SELECT * FROM artists WHERE id=?',album.artist_id),native=body.album.artists.find(a=>norm(a.name)===artist.name_key);
   if(native?.id){const canonical=this.db.ensureArtist(native);this.db.run('UPDATE albums SET artist_id=?,spotify_id=?,image=? WHERE id=?',canonical.id,body.album.id,body.album.images[0].url,album.id);this.providers?.queueArtist(canonical,2);}
  }
  this.publishReady(account);radar.publish(this,account);require('./daily-research.cjs').publish(this,account);return value;
 }
 publishReady(account){
  const cycle=this.activeCycle(account);if(!cycle)return;
  const tasks=latestTaskEvents(this.db,account).filter(t=>t.cycle_id===cycle.id),research=this.account.status().webSearch,required=tasks.filter(t=>research||!['radar','essentials'].includes(t.kind));if(required.some(t=>!['complete','failed','expired','cancelled'].includes(t.status)))return;
  const pending=this.db.get("SELECT COUNT(*) n FROM curator_album_leads l LEFT JOIN release_resolutions r ON r.album_id=l.album_id WHERE l.account_id=? AND l.cycle_id=? AND r.album_id IS NULL",account,cycle.id).n;
  // Do not hold all music for an unavailable native catalog. Late confirmations
  // are retained as research for the next renewal, never inserted into a frozen feed.
  if(pending&&this.now()-Math.max(...tasks.map(t=>t.at))<10*60000)return;
  if(!this.enabled(account)||cycle.created_at+(Number(this.settings?.().cadenceDays)||4)*DAY<=this.now())return;
  const base=parse(this.db.get('SELECT payload FROM curator_cycles WHERE id=?',cycle.id).payload),seen=new Map(this.db.all('SELECT entity_key,COUNT(*) n FROM recommendation_exposures WHERE account_id=? AND at>? AND at<? GROUP BY entity_key',account,this.now()-45*DAY,base.createdAt).map(r=>[r.entity_key,r.n])),reviews=new Map(tasks.map(t=>[t.kind+':'+t.entity_id,parse(this.db.get('SELECT payload FROM curator_results WHERE task_id=?',t.id)?.payload)])),get=k=>reviews.get(k+':'),feed={...base,id:cycle.id,createdAt:base.createdAt,nextRefreshAt:base.createdAt+(Number(this.settings?.().cadenceDays)||4)*DAY,curatorVersion:VERSION,curatorProfile:result(this.db,account,'profile')?.profile};
  const model=require('./recommend.cjs').buildModel(this.db,account,this.now());
  const select=(items,review,limit)=>require('./selection.cjs').select(blend(items,review,{limit:items.length,seen}),model.policy,limit);
  model.rotationCost=require('./recommend.cjs').rotation(this.db,account,base.createdAt);
  const pools={};
  for(const k of ['weeklyMix','rediscover','newArtists','outsideMainstream'])pools[k]=blend((base.artistSections?.[k]||base[k]||[]).filter(a=>model.ready(a.id)&&model.eligible(a.id)&&(k==='rediscover'?model.known(a.id):k==='weeklyMix'&&a.followed?model.known(a.id):!model.known(a.id)&&!model.observed(a.id))).map(a=>({...a,spotify_id:model.identify(a),nativeVerified:true})),get(k),{limit:Infinity,seen});
  feed.newReleases=select(require('./recommend.cjs').rotate(require('./insights.cjs').verified(this.db,base.releaseCandidates||base.newReleases||[]),model.rotationCost),get('newReleases'),18).map(a=>albumData(this.db,account,a));
  const leadWorthy=this.leadAlbums(account,'worthy',cycle.id).filter(a=>model.affinity(a.artist_id)>0&&!model.known(a.artist_id)&&!model.observed(a.artist_id)),original=require('./insights.cjs').verified(this.db,base.worthyCandidates||base.worthy||[]);
  const worthy=blend([...new Map([...original,...leadWorthy].map(a=>[a.id,a])).values()],get('worthy'),{limit:48,seen});feed.worthy=renewal.albums(this.db,account,worthy,model,base.createdAt,base.mixSettings).map(a=>albumData(this.db,account,a));
  feed.highlights=blend(require('./insights.cjs').spotlight(this.db,feed.newReleases,base.createdAt,renewal.previous(this.db,account,'highlights',base.createdAt),model.policy),get('highlights'),{limit:3}).map(a=>albumData(this.db,account,a));
  const additions=require('./insights.cjs').additions(this.db,account,this.now());feed.additions={...additions,artists:blend(additions.artists,get('additions'),{limit:12,seen})};
  for(const key of Object.keys(pools))pools[key]=renewal.rotate(pools[key],renewal.previous(this.db,account,key,base.createdAt));
  for(const key of ['newReleases','highlights'])feed[key]=renewal.rotate(feed[key],renewal.previous(this.db,account,key,base.createdAt));
  Object.assign(feed,require('./recommend.cjs').chooseSections(pools,base.mixSettings,feed.additions.artists,model.policy));
  feed.playlists=require('./curator-refinements.cjs').playlistGroups(this.db,account,base.playlists);
  feed.weeklyRadar=true;
  require('./curation.cjs').rememberFeed(this.db,feed);
  this.db.run('INSERT INTO curator_publications VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',cycle.id,account,this.now(),feed.nextRefreshAt,json(feed));
 }
 dailyPublicationId(account){return require('./daily-research.cjs').publicationId(this.db,account,renewal.anchor(this.db,account,this.now()));}
 daily(account){
  const D=require('./daily-research.cjs'),start=renewal.anchor(this.db,account,this.now()),day=D.dayKey(start),cached=D.saved(this.db,account,day);if(cached)return cached;
  if(this.enabled(account)&&this.account.status().webSearch){D.queue(this,account);const saved=D.saved(this.db,account,day)||D.publish(this,account);if(saved)return saved;}
  const base=require('./exploration.cjs').daily(this.db,account,new Date(start));
  return {...base,items:base.items.map(a=>albumData(this.db,account,a))};
 }
 activity(account,{kind,entityId,contextId='',entity}){
  if(!['playlist_add','album_save','track_save','artist_follow'].includes(kind)||typeof entityId!=='string'||entityId.length>200)throw Error(rwText("Invalid addition."));
  if(kind==='playlist_add'&&!this.db.get('SELECT id FROM playlists WHERE account_id=? AND owner_id=? AND (id=? OR spotify_id=?)',account,account,contextId,contextId))throw Error(rwText("Playlist belongs to another user."));
  const prior=this.db.get('SELECT at FROM curator_activity WHERE account_id=? AND kind=? AND entity_id=? AND context_id=? ORDER BY at DESC LIMIT 1',account,kind,entityId,contextId);if(prior&&this.now()-prior.at<60000)return {ok:true};
  this.db.run('INSERT INTO curator_activity VALUES(?,?,?,?,?,?,?)',randomUUID(),account,kind,entityId,contextId,this.now(),json({name:clean(entity?.name,200),artists:(entity?.artists||[]).slice(0,10).map(a=>({id:clean(a.id,120),name:clean(a.name,160)}))}));return {ok:true};
 }
 stop(){this.stopped=true;clearTimeout(this.nextTimer);}
}
module.exports={Curator,migrate,context,validate,parseOutput,blend,publication,result,artistStudy,albumData,profileContext,playlistContext,dailyPool,labels,VERSION};
