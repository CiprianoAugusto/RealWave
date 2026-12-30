'use strict';
const {parse,norm}=require('./database.cjs');
const DAY=86400000;
function latest(db,account){
 return db.get('SELECT id,created_at,expires_at,algorithm_version FROM recommendation_runs WHERE account_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1',account);
}
function anchor(db,account,now){return latest(db,account)?.created_at??now;}
function expires(row,days){
 // Only an empty library has a short bootstrap retry.
 return row.created_at+(row.expires_at-row.created_at<DAY?Math.max(1,row.expires_at-row.created_at):Number(days)*DAY);
}
function keys(a){
 const artist=a.artist?.name||a.artist_name||a.artist||'';
 return [a.spotify_id&&'spotify:'+a.spotify_id,a.id,a.name&&'name:'+norm(a.name)+'|'+norm(artist)].filter(Boolean);
}
// Compare both local IDs and resolved Spotify IDs, including alternate releases.
function previous(db,account,section,before){
 const rows=db.all(`SELECT entity_key,payload FROM recommendation_exposures
   WHERE account_id=? AND section=? AND at=(SELECT MAX(at) FROM recommendation_exposures
   WHERE account_id=? AND section=? AND at<?)`,account,section,account,section,before);
 const seen=new Set(rows.flatMap(r=>[r.entity_key,...keys(parse(r.payload)||{})]));
 return item=>keys(item).some(k=>seen.has(k));
}
function rotate(items,seen){
 const fresh=[],old=[];
 for(const a of items)(seen(a)?old:fresh).push(a);
 return fresh.concat(old);
}
function albums(db,account,items,model,before,mix){
 const seen=previous(db,account,'worthy',before),unique=new Map();
 if(!require('./weekly-listening.cjs').showLive(db,account))items=require('../lib/listening-plan.cjs').visibleAlbums(items,false);
 for(const item of items)if(!unique.has(item.spotify_id||item.id)){
   const a=model.byId?.get(item.artist_id);
   unique.set(item.spotify_id||item.id,a?{...item,artist:{...item.artist,...model.candidate(a)}}:item);
 }
 const diversify=require('./discovery.cjs').diverseAlbums,distribute=require('../lib/genre-navigation.cjs').distribute;
 const pool=[...unique.values()],fresh=diversify(pool.filter(a=>!seen(a)),model,mix?60:12);
 const ranked=fresh.length>=12?fresh:diversify(pool,{...model,rotationCost:a=>seen(a)?100:model.rotationCost?.(a)||0},mix?60:12);
 return require('./selection.cjs').select(ranked,model.policy||{mix},12);
}
module.exports={latest,anchor,expires,previous,rotate,albums};
