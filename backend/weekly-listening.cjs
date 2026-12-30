'use strict';
const rwText=require('../lib/language.cjs');

const {randomUUID}=require('node:crypto'),{parse,json,norm}=require('./database.cjs'),{boundaries}=require('./experience.cjs'),plan=require('../lib/listening-plan.cjs'),navigation=require('../lib/genre-navigation.cjs');
const DAY=86400000,SECTION='weekly-listening-v1';
const showLive=(db,account)=>require('./library.cjs').preferences(db,account).showLiveAlbums===true;
function includeLiveMetadata(db,entity,albums){
 const artist=db.get('SELECT id FROM artists WHERE spotify_id=?',entity.spotify_id||entity.id);
 if(!artist)return albums;
 const known=db.all("SELECT name,secondary_types FROM albums WHERE artist_id=? AND primary_type='album' AND source='musicbrainz'",artist.id);
 const live=new Set(known.filter(plan.isLive).map(a=>plan.titleKey(a.name)));
 return albums.map(a=>live.has(plan.titleKey(a.name))?{...a,live:true}:a);
}
function saved(db,account,week=boundaries(Date.now()).week){return parse(db.get('SELECT payload FROM discovery_frozen WHERE account_id=? AND run_id=? AND section=?',account,String(week),SECTION)?.payload);}
function create(db,account,{feed=null,now=Date.now(),persist=true}={}){
 const week=boundaries(now).week,run=require('./renewal.cjs').latest(db,account);
 const edition=run?.created_at??week,old=saved(db,account,edition);if(old)return old;
 if(feed&&feed.createdAt<edition)feed=null;
 const m=require('./recommend.cjs').buildModel(db,account,now);
 const shape=a=>({...a,spotify_id:a.spotify_id||m.identify(a),genres:a.genres||m.genres.get(a.id)||[]});
 const hash=id=>{let h=2166136261;for(const c of account+'|'+edition+'|'+id)h=Math.imul(h^c.charCodeAt(0),16777619);return (h>>>0)/4294967296;},familyCount=new Map(),discographies=[];
 const followed=m.library.filter(a=>a.followed&&(m.genres.get(a.id)||[]).length&&m.affinity(a.id)>0&&(!m.lastPlayed.get(a.id)||m.lastPlayed.get(a.id)<week)).sort((a,b)=>(hash(b.id)*.6+Math.min(1,m.affinity(b.id))*.4)-(hash(a.id)*.6+Math.min(1,m.affinity(a.id))*.4));
 for(const source of followed){const a=shape(m.candidate(source)),family=navigation.styleKey(a.genres[0]);if(!plan.nativeId(a.spotify_id)||(familyCount.get(family)||0)>=2)continue;familyCount.set(family,(familyCount.get(family)||0)+1);discographies.push({...a,key:'artist:'+a.spotify_id,kind:'discography',reason:(''+rwText("You follow")+' ')+a.name+rwText(". Listen in release order and follow the connections between different periods.")});if(discographies.length>=48)break;}

 const base=feed||parse(db.get('SELECT payload FROM recommendation_runs WHERE account_id=? ORDER BY created_at DESC LIMIT 1',account)?.payload)||{};
 let pool=[...(base.worthy||[]),...(base.newReleases||[]),...(base.highlights||[])];
 if(pool.length<8)pool.push(...require('./insights.cjs').verified(db,db.all("SELECT * FROM albums WHERE primary_type='album' AND spotify_id IS NOT NULL ORDER BY release_date DESC LIMIT 600").filter(a=>m.affinity(a.artist_id)>0)));
 const seen=new Set(),families=new Map(),albums=[];
 for(const a of pool){const id=a.spotify_id||a.id;if(!plan.nativeId(id)||seen.has(id))continue;const artist=a.artist||m.byId.get(a.artist_id),genres=a.genres?.length?a.genres:artist?.genres||m.genres.get(a.artist_id)||[],family=navigation.styleKey(genres[0]);if((families.get(family)||0)>=3)continue;seen.add(id);families.set(family,(families.get(family)||0)+1);albums.push({...a,spotify_id:id,artist,artist_name:a.artist_name||artist?.name||a.artists?.map(a=>a.name).join(', ')||'',genres,key:'album:'+id,kind:'album',reason:a.aiReason||a.reason||(''+rwText("Take time to hear an entire album and explore")+' ')+(genres.slice(0,2).join(' e ')||rwText("new sides of your music"))+rwText(", paying attention to how the tracks connect.")});if(albums.length>=48)break;}
 const recent=new Map();for(const e of db.all('SELECT artist_ids,listened_ms FROM listening_events WHERE account_id=? AND started_at>=?',account,now-28*DAY))for(const id of parse(e.artist_ids)||[])for(const g of m.genres.get(id)||[])recent.set(norm(g),(recent.get(norm(g))||0)+e.listened_ms);
 const candidates=new Map();for(const a of m.library.filter(a=>a.followed))for(const genre of m.genres.get(a.id)||[]){if(require('./taste.cjs').context.has(norm(genre)))continue;let item=candidates.get(norm(genre));if(!item){item={name:genre,artists:[],recentMs:recent.get(norm(genre))||0};candidates.set(norm(genre),item);}if(plan.nativeId(m.identify(a)))item.artists.push(shape(m.candidate(a)));}
 const genreFamilies=new Set(),genres=[];
 for(const g of [...candidates.values()].filter(g=>g.artists.length>=2).sort((a,b)=>a.recentMs-b.recentMs||b.artists.length-a.artists.length)){const family=navigation.styleKey(g.name);if(genreFamilies.has(family))continue;genreFamilies.add(family);genres.push({...g,artists:g.artists.slice(0,3),key:'genre:'+norm(g.name),kind:'genre',reason:g.recentMs?rwText("A style from artists you follow that you’ve heard less often lately."):rwText("A style among artists you follow with no plays recorded in the last four weeks.")});if(genres.length>=36)break;}
 const pick=(items,limit)=>m.policy.mix||m.policy.references?require('./selection.cjs').select(items,m.policy,limit):items.slice(0,limit);
 const value={weekStart:week,edition,createdAt:now,discographies:pick(discographies,8),
   albums:pick(plan.visibleAlbums(albums,showLive(db,account)),8),
   genres:pick(genres.map(g=>({...g,genres:[g.name],referenceScores:{[g.name]:Math.max(0,...g.artists.flatMap(a=>Object.values(a.referenceScores||{})))}})),6)};
 if(persist)freeze(db,account,value);
 return value;
}
function freeze(db,account,value){
 if(value.discographies.length||value.albums.length||value.genres.length)
   db.run('INSERT INTO discovery_frozen VALUES(?,?,?,?) ON CONFLICT DO NOTHING',account,String(value.edition),SECTION,json(value));
}
// Only the service commits the first complete selection for this edition.
// The user can still navigate while the read worker ranks the candidates.
async function loadSuggestions(db,account,{ai,graphs,now=Date.now()}={}){
 if(!graphs?.read)return suggestions(db,account,{ai,now});
 const current=()=>require('./renewal.cjs').latest(db,account)?.created_at??boundaries(now).week;
 for(let attempt=0;attempt<2;attempt++){
   const edition=current(),cached=saved(db,account,edition);
   if(cached)return suggestions(db,account,{ai,now,raw:cached});
   const source=ai?.savedFeed?.(account);
   const feed=source&&{createdAt:source.createdAt,worthy:source.worthy,newReleases:source.newReleases,highlights:source.highlights};
   const result=await graphs.read(account,'weekly-listening',{feed,now});
   if(result.edition!==current())continue;
   freeze(db,account,result);
   return suggestions(db,account,{ai,now,raw:saved(db,account,result.edition)||result});
 }
 throw Error(rwText("Refresh timed out. Try again."));
}
function suggestions(db,account,{ai,now=Date.now(),raw=create(db,account,{feed:ai?.savedFeed?.(account),now})}={}){const value={...raw,albums:plan.visibleAlbums(raw.albums,showLive(db,account))},items=[...value.discographies,...value.albums,...value.genres];if(ai?.enabled(account)&&items.length)ai.queue(account,'weeklyPlan',String(value.edition??value.weekStart),null,6,SECTION);const review=require('./curator-v11.cjs').result(db,account,'weeklyPlan',String(value.edition??value.weekStart)),reasons=new Map((review?.picks||[]).map(p=>[p.id,p.reason]));return {...value,...Object.fromEntries(['discographies','albums','genres'].map(k=>[k,value[k].map(a=>({...a,reason:reasons.get(a.key)||a.reason,curated:!!reasons.get(a.key)}))])),curationPending:!!ai?.enabled(account)&&!review};}
function prepare(db,entity,albums,kind){const artist=kind==='discography'?db.get('SELECT id FROM artists WHERE spotify_id=?',entity.spotify_id||entity.id):null,known=artist?db.all("SELECT name,release_date FROM albums WHERE artist_id=? AND primary_type='album' AND mbid IS NOT NULL",artist.id):[];return plan.validate(albums.map(a=>{const matches=known.filter(k=>plan.titleKey(k.name)===plan.titleKey(a.name)&&/^\d{4}/.test(k.release_date||'')).sort((x,y)=>x.release_date.localeCompare(y.release_date)),original=matches[0]?.release_date;return {...a,...(original&&original<a.release_date?{chronology_date:original,chronology_source:'MusicBrainz'}:{})};}),{chronological:kind==='discography'});}
function saveTarget(db,{accountId,kind,entity,albums},now=Date.now()){
 if(!db.get('SELECT id FROM accounts WHERE id=?',accountId)||!['discography','album','genre','track'].includes(kind)||!entity?.name)throw Error(rwText("Invalid goal."));
 const live=showLive(db,accountId);
 if(kind==='discography')albums=includeLiveMetadata(db,entity,albums);
 if(['discography','album'].includes(kind)&&!live&&!plan.visibleAlbums(albums,false).length)throw Error(rwText("No studio albums available. Enable “Show live albums” on the artist page."));
 if(kind==='discography'&&!live){
   const selected=plan.visibleAlbums(albums,false);
   entity={...entity,deferredLive:!!entity.deferredLive||albums.length!==selected.length};albums=selected;
 }
 const catalog=kind==='genre'?[]:prepare(db,entity,albums,kind),week=boundaries(now).week,key=entity.spotify_id||entity.id||norm(entity.name);
 const old=db.all('SELECT id,entity FROM weekly_targets WHERE account_id=? AND week=? AND kind=?',accountId,week,kind).find(r=>{const e=parse(r.entity);return (e.spotify_id||e.id||norm(e.name))===key});if(old&&!(live&&parse(old.entity)?.deferredLive))return {id:old.id,existing:true};
 const id=randomUUID();db.run('INSERT INTO weekly_targets VALUES(?,?,?,?,?,?,?)',id,accountId,week,kind,json(entity),json(catalog),now);return {id};
}
function detail(db,account,id,{summary=false,now=Date.now()}={}){
 const row=db.get('SELECT * FROM weekly_targets WHERE account_id=? AND id=?',account,id);if(!row)throw Error(rwText("Weekly choice not found."));
 const entity=parse(row.entity),full=parse(row.albums)||[],show=showLive(db,account);
 const all=row.kind==='discography'?includeLiveMetadata(db,entity,full):full;
 const albums=plan.orderAlbums(plan.visibleAlbums(all,show||row.kind==='track')),ids=new Set(albums.flatMap(a=>(a.tracks||[]).map(t=>t.id))),heard={},sessions={};
 const events=db.all('SELECT * FROM listening_events WHERE account_id=? AND started_at>=? AND started_at<=?',account,row.week,now);
 for(const e of events)if(ids.has(e.track_id)){heard[e.track_id]=(heard[e.track_id]||0)+e.listened_ms;sessions[e.id]=e.listened_ms;}
 let progress=plan.progress(albums,heard);
 if(row.kind==='genre'){const index=db.genreIndex(account),minutes=events.filter(e=>(parse(e.artist_ids)||[]).some(id=>(index.get(id)||[]).some(g=>norm(g.name)===norm(entity.name)))).reduce((s,e)=>s+e.listened_ms,0)/60000;progress={...progress,total:30,current:Math.min(30,Math.floor(minutes)),percent:Math.min(100,Math.round(minutes/30*100)),complete:minutes>=30};}
 return {id:row.id,hiddenAlbums:full.length-albums.length+(entity.deferredLive?1:0),needsCatalog:!!(show&&entity.deferredLive),showLiveAlbums:show,weekStart:row.week,kind:row.kind,entity,...progress,...(show&&entity.deferredLive?{complete:false}:{}),albumIds:albums.map(a=>a.id),...(!summary?{catalog:albums,heard,sessions}:{})};
}
function targets(db,account,now=Date.now()){return db.all('SELECT id FROM weekly_targets WHERE account_id=? AND week=? ORDER BY at',account,boundaries(now).week).map(r=>detail(db,account,r.id,{summary:true,now}));}
module.exports={showLive,includeLiveMetadata,saved,create,suggestions,loadSuggestions,prepare,saveTarget,detail,targets};
