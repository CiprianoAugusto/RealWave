'use strict';
// Evidence is reconstructed from the active account. No extra event stream,
// remote profile or model training is needed.
const {parse}=require('./database.cjs');
const {nativeId}=require('./identity.cjs');
const DAY=86400000;

function learn(db,account,{history,now,vectors,artists,identify,vector}){
 const start=now-90*DAY;
 const ids=new Map(),tags=new Map();
 for(const artist of artists){
   const id=identify(artist)||artist.id;
   ids.set(artist.id,id);
   const v=vectors.get(artist.id);
   if(v?.size&&(!tags.has(id)||artist.id==='spotify:'+id))tags.set(id,v);
 }
 const key=id=>ids.get(id)||nativeId(id)||nativeId(String(id||'').split(':').pop())||id;
 function artistsOf(e,type){
   const candidates=[...(Array.isArray(e.artistIds)?e.artistIds:[]),
     ...(Array.isArray(e.artists)?e.artists:[]).map(a=>a?.spotify_id||a?.id||(nativeId(a)?a:null)),
     e.artist_id,e.artistId,e.artist?.spotify_id,e.artist?.id];
   if(type==='track'&&!candidates.some(Boolean)&&e.id){
     for(const row of db.all('SELECT artist_id FROM track_artists WHERE track_id IN (?,?)',e.id,'spotify:'+(e.spotify_id||e.id)))candidates.push(row.artist_id);
   }
   if(type==='artist')candidates.push(e.spotify_id||e.id);
   return [...new Set(candidates.filter(Boolean).map(key))];
 }
 function styles(e,keys){
   const v=new Map();
   for(const id of keys)for(const [g,w] of tags.get(id)||[])v.set(g,(v.get(g)||0)+w);
   if(!v.size){
     const names=e.genres?.length?e.genres:e.artist?.genres||e.affinityEvidence?.matchedGenres||[];
     if(Array.isArray(names))return vector(names.map(g=>typeof g==='string'?{name:g}:g).filter(Boolean));
   }
   const total=[...v.values()].reduce((a,b)=>a+b,0)||1;
   return new Map([...v].map(([g,w])=>[g,w/total]));
 }
 // Credit the most recent eligible suggestion once per action, never every
 // copy in history. Deduplicate the same artist across sections in one day.
 const exposures=db.all("SELECT at,entity_type,payload FROM recommendation_exposures WHERE account_id=? AND at BETWEEN ? AND ? AND entity_type IN ('artist','album','track') ORDER BY at DESC LIMIT 6000",account,start,now);
 const byArtist=new Map(),byTrack=new Map(),rows=[],days=new Set();
 const add=(map,id,r)=>{if(!id)return;if(!map.has(id))map.set(id,[]);map.get(id).push(r);};
 for(const {at,entity_type:type,payload} of exposures){
   const e=parse(payload);if(!e)continue;
   const artists=artistsOf(e,type),track=type==='track'?key(e.spotify_id||e.id):null;
   const dedup=Math.floor(at/DAY)+'|'+(track?'track:'+track:artists.join('|')||e.id);
   if(days.has(dedup))continue;
   days.add(dedup);
   const v=styles(e,artists);if(!v.size)continue;
   const r={at,v};rows.push(r);
   for(const id of artists)add(byArtist,id,r);
   add(byTrack,track,r);
 }
 const recent=(list,at)=>list?.find(x=>x.at<at&&at-x.at<=21*DAY);
 function attribute(keys,at,action,track){
   const r=recent(byTrack.get(track),at)||keys.map(id=>recent(byArtist.get(id),at)).filter(Boolean).sort((a,b)=>b.at-a.at)[0];
   if(r)r[action]=true;
 }
 for(const e of history)if(e.started_at>=start&&e.started_at<=now&&e.listened_ms>=30000)
   attribute((parse(e.artist_ids)||[]).map(key),e.started_at,'played',key(e.track_id));
 const follows=db.all('SELECT artist_id,followed,at FROM followed_events WHERE account_id=? AND at BETWEEN ? AND ? ORDER BY at DESC,rowid DESC',account,start,now);
 const followed=new Set();
 for(const e of follows){
   const id=key(e.artist_id);if(followed.has(id))continue;
   followed.add(id);if(e.followed)attribute([id],e.at,'followed');
 }
 const wanted=new Map(),intents=new Set();
 // Edits and status changes of the same bookmark are not new saves.
 const later=db.all(`SELECT item_id,list,entity,at,status FROM listening_items
    WHERE account_id=? AND at<=? ORDER BY at,rowid`,account,now);
 const saved=new Map();
 for(const e of later){
   if(e.status==='archived'){saved.delete(e.item_id);continue;}
   saved.set(e.item_id,{...e,at:saved.get(e.item_id)?.at??e.at});
 }
 for(const row of saved.values()){
   if(row.at<start)continue;
   const e=parse(row.entity);if(!e)continue;
   const type=e._type||e.type||(row.list==='artists'?'artist':row.list==='albums'?'album':'track');
   const id=key(e.spotify_id||e.id),unique=type+':'+id;
   if(!id||intents.has(unique))continue;
   intents.add(unique);
   const ids=artistsOf(e,type),v=styles(e,ids);
   attribute(ids,row.at,'saved',type==='track'?id:null);
   const interest=(row.status==='completed'?.35:1)*2**(-(now-row.at)/(30*DAY));
   for(const [g,w] of v)wanted.set(g,(wanted.get(g)||0)+interest*w);
 }
 const counts=new Map(),stats={suggestions:rows.length,played:0,followed:0,saved:0,listenLater:intents.size};
 for(const r of rows){
   const decay=2**(-(now-r.at)/(35*DAY));
   for(const action of ['played','followed','saved'])if(r[action])stats[action]++;
   for(const [g,w] of r.v){
     const c=counts.get(g)||{offered:0,positive:0};
     // Give recent suggestions time. Absence of a play is not a dislike.
     if(now-r.at>=3*DAY||r.played||r.followed||r.saved)c.offered+=decay*w;
     c.positive+=decay*w*Math.min(1,(r.played?.55:0)+(r.followed?.9:0)+(r.saved?.45:0));
     counts.set(g,c);
   }
 }
 const weights=new Map();
 for(const g of new Set([...wanted.keys(),...counts.keys()])){
   const {positive=0,offered=0}=counts.get(g)||{};
   // Smooth sparse outcomes and bound the influence of prolific styles.
   const score=positive/(offered+4)+.18*Math.log1p(Math.min(8,wanted.get(g)||0));
   if(score>0)weights.set(g,score);
 }
 const confidence=stats.played+2*stats.followed+stats.saved+Math.min(8,intents.size);
 const influence=weights.size?Math.min(.25,.07*Math.sqrt(confidence)):0;
 return {weights,influence,stats:{...stats,influence,styles:counts.size}};
}
module.exports={learn};
