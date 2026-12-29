'use strict';
const {parse,json,norm}=require('./database.cjs'),E=require('./editorial-sources.cjs');
const KIND='dailyResearch',REVISION='release-anniversaries-2';
const dayKey=now=>new Date(now).toLocaleDateString('en-CA');
const clean=(s,n=500)=>typeof s==='string'?s.trim().slice(0,n):'';
function migrate(db){db.db.exec(`CREATE TABLE IF NOT EXISTS curator_daily_editions(account_id TEXT NOT NULL,day TEXT NOT NULL,revision TEXT NOT NULL,task_id TEXT NOT NULL,created_at INTEGER NOT NULL,payload TEXT NOT NULL,PRIMARY KEY(account_id,day,revision));`);}
function validDate(value){return /^\d{4}-\d{2}-\d{2}$/.test(value||'')&&Number.isFinite(Date.parse(value))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
function validate(output,input,citations){
 const refs=E.citations(citations),day=input.entity,albums=[],seen=new Set();
 for(const a of Array.isArray(output?.albums)?output.albums:[]){
  const title=clean(a.title,240),artist=clean(a.artist,180),date=a.releaseDate,key=E.identity(title)+'|'+E.identity(artist);
  if(!title||!artist||seen.has(key)||!validDate(date)||date.slice(5)!==day.slice(5)||date.slice(0,4)>=day.slice(0,4))continue;
  const evidence=[];
  for(const e of Array.isArray(a.evidence)?a.evidence:[]){
   const source=refs.get(E.canonical(e.url));
   if(!source||E.identity(e.album)!==E.identity(title)||E.identity(e.artist)!==E.identity(artist)||e.releaseDate!==date||!['original','original-territorial'].includes(e.releaseKind)||clean(e.summary).length<20)continue;
   if(e.releaseKind==='original-territorial'&&!clean(e.country))continue;
   evidence.push({...source,releaseDate:date,releaseKind:e.releaseKind,country:clean(e.country,90)||null,summary:clean(e.summary)});
  }
  if(!evidence.length)continue;seen.add(key);
  albums.push({title,artist,releaseDate:date,evidence:[...new Map(evidence.map(e=>[e.url,e])).values()].slice(0,3),genres:(a.genres||[]).filter(g=>typeof g==='string').slice(0,8).map(g=>clean(g,80)),reason:clean(a.reason),rank:albums.length});
  if(albums.length===9)break;
 }
 return {day,albums};
}
function researchContext(db,account,input,model){
 const {genres,genreSupport,countries,preferences,previousProfile}=input.profile;
 return {kind:KIND,entity:input.entity,today:input.today,researchVersion:REVISION,section:'Aniversários de lançamento',researchDate:input.entity,profile:{genres,genreSupport:genreSupport.slice(0,30),countries:countries.slice(0,12),preferences,previousProfile},
  followedArtistNames:model.library.map(a=>a.name),
  // These are search leads, not verified release-date claims.
  libraryLeads:db.all("SELECT a.name,a.release_date,r.name artist FROM albums a JOIN artists r ON r.id=a.artist_id WHERE a.primary_type='album' AND length(a.release_date)=10 AND substr(a.release_date,6)=? AND a.release_date<?",input.entity.slice(5),input.entity).filter(a=>model.library.some(r=>r.name===a.artist)).slice(0,60),
  researchInstruction:'Pesquise álbuns lançados no mesmo dia e mês de researchDate, em anos anteriores. A lista completa de artistas seguidos ajuda a encontrar aniversários que o retrato resumido não inclui. Misture redescoberta de favoritos com descobertas próximas, sem exigir artistas desconhecidos. Verifique lançamentos originais por território; a data de uma reedição digital não substitui a data histórica.'};
}
function queue(curator,account){return curator.queue(account,KIND,dayKey(curator.now()),null,2,REVISION);}
function saved(db,account,day){return parse(db.get('SELECT payload FROM curator_daily_editions WHERE account_id=? AND day=? AND revision=?',account,day,REVISION)?.payload);}
function publicationId(db,account,now){return db.get('SELECT task_id FROM curator_daily_editions WHERE account_id=? AND day=? AND revision=?',account,dayKey(now),REVISION)?.task_id||null;}
function affinity(model,album,lead){
 const known=model.known(album.artist_id),existing=model.affinity(album.artist_id);
 if(existing>0)return existing+(known?.15:0);
 // Followed artists without metadata may still be valid anniversaries. Known
 // peripheral styles keep the same exclusion rules as the other algorithms.
 const indexed=model.genres.get(album.artist_id)||[];
 if(indexed.length)return 0;
 if(known)return .15;
 const T=require('./taste.cjs'),gs=lead.genres.map(T.canonical),families=new Map();for(const g of gs)families.set(T.family(g),(families.get(T.family(g))||0)+1);
 const dominant=[...families].sort((a,b)=>b[1]-a[1])[0]?.[0];if(!model.tasteProfile.activeFamilies.has(dominant))return 0;
 const matches=gs.filter(g=>model.tasteProfile.supported.has(g));if(matches.length/Math.max(1,gs.length)<.2)return 0;
 return matches.reduce((n,g)=>n+(model.taste.get(g)||0),0)/Math.sqrt(gs.length);
}
function publish(curator,account){
 const db=curator.db,day=dayKey(curator.now()),old=saved(db,account,day);if(old)return old;
 const row=db.get("SELECT r.*,t.id FROM curator_results r JOIN curator_tasks t ON t.id=r.task_id JOIN curator_inputs i ON i.task_id=t.id WHERE r.account_id=? AND r.kind=? AND r.entity_id=? AND json_extract(i.payload,'$.researchVersion')=? ORDER BY r.created_at DESC LIMIT 1",account,KIND,day,REVISION);if(!row)return null;
 const leads=db.all('SELECT l.album_id,l.payload,r.state,a.artist_id FROM curator_album_leads l JOIN albums a ON a.id=l.album_id LEFT JOIN release_resolutions r ON r.album_id=l.album_id WHERE l.account_id=? AND l.cycle_id=? AND l.section=?',account,row.task_id,'daily:'+day);
 // A catalog outage must not permanently freeze an incomplete day. The single
 // web research is already saved; native confirmations resume without new AI.
 if(leads.some(l=>!l.state))return null;
 const model=require('./recommend.cjs').buildModel(db,account,curator.now()),choices=[];
 for(const l of leads){if(l.state!=='verified')continue;const lead=parse(l.payload),album=db.get('SELECT * FROM albums WHERE id=?',l.album_id),score=affinity(model,album,lead);if(!score)continue;
  const native=require('./insights.cjs').verified(db,[album])[0];if(!native)continue;
  choices.push({album:require('./curator-v11.cjs').albumData(db,account,{...native,editionReleaseDate:native.release_date,release_date:lead.releaseDate,anniversaryDate:lead.releaseDate,anniversaryCountry:lead.evidence[0].country,releaseEvidence:lead.evidence,genres:lead.genres,years:Number(day.slice(0,4))-Number(lead.releaseDate.slice(0,4)),curatorReason:lead.reason}),localScore:score,rank:lead.rank});
 }
 const max=Math.max(.001,...choices.map(c=>c.localScore));choices.sort((a,b)=>(b.localScore/max*.7+(1-b.rank/9)*.3)-(a.localScore/max*.7+(1-a.rank/9)*.3));
 const artists=new Set(),albums=new Set(),items=[];
 for(const c of choices){const a=c.album,key=a.artist?.spotify_id||a.artist_id;if(artists.has(key)||albums.has(a.spotify_id))continue;artists.add(key);albums.add(a.spotify_id);items.push(a);if(items.length===3)break;}
 const value={day,id:row.task_id,items,pending:[],researchedAt:row.created_at,source:'daily-web-research'};
 require('./curation.cjs').remember(db,account,'daily:'+day,'daily',items,'album',curator.now());
 db.run('INSERT INTO curator_daily_editions VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',account,day,REVISION,row.task_id,curator.now(),json(value));
 return value;
}
module.exports={KIND,REVISION,dayKey,migrate,validate,researchContext,queue,saved,publicationId,publish,affinity};
