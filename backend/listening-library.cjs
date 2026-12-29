'use strict';
const rwText=require('../lib/language.cjs');

const {parse,json}=require('./database.cjs'),experience=require('./experience.cjs'),weekly=require('./weekly-listening.cjs'),plan=require('../lib/listening-plan.cjs');
function migrate(db){db.db.exec(`CREATE TABLE IF NOT EXISTS listening_target_links(account_id TEXT NOT NULL,item_id TEXT NOT NULL,target_id TEXT NOT NULL,at INTEGER NOT NULL,PRIMARY KEY(account_id,item_id,target_id));CREATE TABLE IF NOT EXISTS listening_positions(seq INTEGER PRIMARY KEY,account_id TEXT NOT NULL,target_id TEXT NOT NULL,track_id TEXT NOT NULL,album_id TEXT NOT NULL,position_ms INTEGER NOT NULL,context_uri TEXT,at INTEGER NOT NULL);CREATE INDEX IF NOT EXISTS listening_positions_target ON listening_positions(account_id,target_id,seq);`);}
const key=e=>e?.spotify_id||e?.id||e?.uri;
const type=i=>i.entity.type||i.entity._type||(i.list==='artists'?'artist':i.list==='albums'?'album':'track');
function link(db,account,itemId,targetId){db.run('INSERT INTO listening_target_links VALUES(?,?,?,?) ON CONFLICT DO NOTHING',account,itemId,targetId,Date.now());}
function adopt(db,account){for(const row of db.all("SELECT w.* FROM weekly_targets w WHERE account_id=? AND NOT EXISTS(SELECT 1 FROM listening_target_links l WHERE l.target_id=w.id AND l.account_id=w.account_id)",account)){const entity=parse(row.entity),kind=row.kind==='discography'?'artist':row.kind;const previous=experience.latestItems(db,account).find(i=>key(i.entity)===key(entity)&&type(i)===kind);const item=previous||experience.saveItem(db,{accountId:account,list:kind==='artist'?'artists':kind==='album'?'albums':'recommendations',entity:{...entity,type:kind}});link(db,account,item.item_id,row.id);}}
function itemTarget(db,account,itemId){return db.get('SELECT target_id FROM listening_target_links WHERE account_id=? AND item_id=? ORDER BY at DESC,rowid DESC LIMIT 1',account,itemId)?.target_id;}
function available(db,account){adopt(db,account);const show=weekly.showLive(db,account);return experience.latestItems(db,account).filter(i=>i.status!=='archived'&&(show||type(i)!=='album'||!plan.isLive(i.entity)));}
function active(db,account){return available(db,account).filter(i=>i.status!=='completed');}
function activeTarget(db,account,id){return available(db,account).find(i=>itemTarget(db,account,i.item_id)===id);}
function detail(db,account,id,options={}){const item=activeTarget(db,account,id);if(!item)throw Error(rwText("This item left Listen Later."));const value=weekly.detail(db,account,id,options),position=db.get('SELECT track_id,album_id,position_ms,at FROM listening_positions WHERE account_id=? AND target_id=? ORDER BY seq DESC LIMIT 1',account,id);return {...value,itemId:item.item_id,resume:position&&value.albumIds.includes(position.album_id)?{trackId:position.track_id,albumId:position.album_id,positionMs:position.position_ms,at:position.at}:null};}
// Completion is an append-only state transition. Catalogs, listens and bookmarks remain intact.
function completeReady(db,account,{trackId}={}){
 const completed=[];
 for(const item of active(db,account)){
  const targetId=itemTarget(db,account,item.item_id);if(!targetId)continue;
  if(trackId){const row=db.get('SELECT kind,albums FROM weekly_targets WHERE account_id=? AND id=?',account,targetId);if(!row||row.kind!=='genre'&&!(parse(row.albums)||[]).some(a=>a.tracks?.some(t=>t.id===trackId)))continue;}
  const progress=weekly.detail(db,account,targetId,{summary:true});
  // A reversible filter may finish the visible subset without finishing the original catalog.
  if(!progress.complete||progress.hiddenAlbums)continue;
  experience.saveItem(db,{accountId:account,itemId:item.item_id,status:'completed'});completed.push(item.item_id);
 }
 return completed;
}
function library(db,account){completeReady(db,account);return {showLiveAlbums:weekly.showLive(db,account),items:active(db,account).map(i=>{const targetId=itemTarget(db,account,i.item_id);return {...i,target:targetId?detail(db,account,targetId,{summary:true}):null};}).filter(i=>!i.target?.complete&&(!i.target?.hiddenAlbums||i.target.albums))};}
function targets(db,account){return library(db,account).items.map(i=>i.target).filter(Boolean);}
function saveTarget(db,body){const {accountId,kind}=body;let item=body.itemId?active(db,accountId).find(i=>i.item_id===body.itemId):null;if(body.itemId&&!item)throw Error(rwText("Item missing from Listen Later."));if(item){const id=itemTarget(db,accountId,item.item_id);if(id){
   const prior=weekly.detail(db,accountId,id,{summary:true});
   if(!prior.needsCatalog||kind!=='discography')return {id,itemId:item.item_id,existing:true};
   if(key(item.entity)!==key(body.entity)||prior.albumIds.some(old=>!body.albums.some(a=>a.id===old)))throw Error(rwText("Updated discography incomplete."));
   const full=weekly.prepare(db,body.entity,body.albums,kind),next=require('node:crypto').randomUUID();
   db.transaction(()=>{
     db.run('INSERT INTO weekly_targets VALUES(?,?,?,?,?,?,?)',next,accountId,prior.weekStart,kind,json({...prior.entity,deferredLive:false}),json(full),Date.now());
     link(db,accountId,item.item_id,next);
     db.run('INSERT INTO listening_positions(account_id,target_id,track_id,album_id,position_ms,context_uri,at) SELECT account_id,?,track_id,album_id,position_ms,context_uri,at FROM listening_positions WHERE account_id=? AND target_id=? ORDER BY seq DESC LIMIT 1',next,accountId,id);
   });
   return {id:next,itemId:item.item_id};
  }if(key(item.entity)!==key(body.entity))throw Error(rwText("Catalog does not match selection."));}
 const result=weekly.saveTarget(db,body);
 const entityType=kind==='discography'?'artist':kind;item||=experience.saveItem(db,{accountId,list:entityType==='artist'?'artists':entityType==='album'?'albums':'recommendations',entity:{...body.entity,type:entityType}});link(db,accountId,item.item_id,result.id);return {...result,itemId:item.item_id};}
function savePosition(db,{accountId,targetId,trackId,albumId,positionMs,contextUri,observedAt},now=Date.now()){
 if(!activeTarget(db,accountId,targetId))throw Error(rwText("Listening session not found."));
 const target=weekly.detail(db,accountId,targetId),album=target.catalog.find(a=>a.id===albumId&&a.tracks.some(t=>t.id===trackId));if(!album)throw Error(rwText("Track outside this session."));const track=album.tracks.find(t=>t.id===trackId),duration=track.duration_ms||track.duration;
 if(!Number.isFinite(positionMs)||positionMs<0||positionMs>duration+3000)throw Error(rwText("Invalid playback position."));const at=Number(observedAt);if(!Number.isFinite(at)||at>now+60000||at<now-86400000)throw Error(rwText("Invalid listening timestamp."));const last=db.get('SELECT at FROM listening_positions WHERE account_id=? AND target_id=? ORDER BY seq DESC LIMIT 1',accountId,targetId);if(last?.at>at)return {saved:false};db.run('INSERT INTO listening_positions(account_id,target_id,track_id,album_id,position_ms,context_uri,at) VALUES(?,?,?,?,?,?,?)',accountId,targetId,trackId,albumId,Math.min(duration,Math.round(positionMs)),String(contextUri||'').slice(0,240),at);return {saved:true};
}
module.exports={migrate,adopt,completeReady,library,targets,detail,saveTarget,savePosition,type,key};
