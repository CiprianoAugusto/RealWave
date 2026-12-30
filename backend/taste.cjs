'use strict';
const {parse}=require('./database.cjs'),nav=require('../lib/genre-navigation.cjs');
const DAY=86400000,context=new Set(['experimental','instrumental','singer songwriter','composer','avant garde','indie','vocal','female vocalists','male vocalists','seen live']);
const canonicalCache=new Map(),vectorIndexes=new WeakMap();
const canonicalValue=nav.styleKey;
const canonical=g=>{if(canonicalCache.has(g))return canonicalCache.get(g);const value=canonicalValue(g);canonicalCache.set(g,value);return value;};
// Ranking uses canonical styles. The map's visual groups never gate recommendations.
const family=canonical;
const signals=require('./profile-signals.cjs');
// Only the optional subgenre controls omit generic parent labels.
const parents=new Set(['pop','rock','metal','jazz','electronic','folk','soul','hip hop','r b','country','classical']);
function vector(rows){
 const out=new Map();
 const valid=rows.filter(row=>row.weight===undefined||row.weight>0);
 const tags=valid.map(row=>canonical(row.name||row.name_key));
 for(const [i,row] of valid.entries()){
   const g=tags[i];if(!g||context.has(g)||descriptors.has(g))continue;
   const generic=tags.some(other=>other!==g&&(' '+other+' ').includes(' '+g+' '));
   const sources=1+Math.log2(Math.max(1,row.sources||1))*.15;
   const votes=1+Math.log2(Math.max(1,row.weight||1))*.2;
   const weight=sources*votes*(generic?.2:1);
   out.set(g,Math.max(out.get(g)||0,weight));
 }
 return normalize(out);
}
function normalize(values){const total=[...values.values()].reduce((s,v)=>s+v,0)||1;return new Map([...values].map(([g,v])=>[g,v/total]));}
function aggregate(values,vectors){const out=new Map();for(const [id,w] of values)for(const [g,v] of vectors.get(id)||[])out.set(g,(out.get(g)||0)+w*v);return normalize(out);}
function blend(a,b,w){const out=new Map([...a].map(([g,v])=>[g,v*(1-w)]));for(const [g,v] of b)out.set(g,(out.get(g)||0)+v*w);return normalize(out);}
const WINDOW_DAYS=90;
const descriptors=new Set(['progressive','alternative','modern','contemporary','acoustic','soundtrack','live','female fronted','unknown','other','misc','music']);
function listeningMix(db,accountId,preferences,now=Date.now(),history,vectors){
 const start=now-WINDOW_DAYS*DAY;
 const rows=history||db.all('SELECT track_id,artist_ids,started_at,listened_ms FROM listening_events WHERE account_id=? AND listened_ms>=30000 AND started_at BETWEEN ? AND ? ORDER BY started_at',accountId,start,now);
 const caps=new Map(),minutes=new Map(),plays=new Map(),weights=new Map();
 let lastListen=0;
 for(const e of rows){
   if(e.started_at<start||e.started_at>now||e.listened_ms<30000)continue;
   const ids=[...new Set(parse(e.artist_ids)||[])];
   if(!ids.length)continue;
   const key=new Date(e.started_at).toLocaleDateString('en-CA')+'|'+e.track_id,used=caps.get(key)||0;
   const seconds=Math.max(0,Math.min(e.listened_ms/1000,600-used));
   if(!seconds)continue;
   caps.set(key,used+seconds);lastListen=Math.max(lastListen,e.started_at);
   const recency=2**(-(now-e.started_at)/(45*DAY));
   for(const id of ids){
     const time=seconds/(60*ids.length);
     minutes.set(id,(minutes.get(id)||0)+time);
     plays.set(id,(plays.get(id)||0)+time*recency);
   }
 }
 // Settings and validation only need genres for artists that were heard.
 if(!vectors){
   const index=db.effectiveGenres(db.genreRows([...plays.keys()]),accountId);
   vectors=new Map([...index].map(([id,genres])=>[id,vector(genres)]));
 }
 const proof=new Map();
 for(const [id,weight] of plays){
   const tags=normalize(new Map([...(vectors.get(id)||[])].filter(([key])=>key.length<=90&&!parents.has(key)&&!context.has(key)&&!descriptors.has(key))));
   for(const [key,part] of tags){
     weights.set(key,(weights.get(key)||0)+part*weight);
     proof.set(key,(proof.get(key)||0)+part*minutes.get(id));
   }
 }
 const ranked=nav.mixOptions(weights),mixRows=nav.mixFor(weights,preferences.mix);
 const mixOptions=[...new Set([...ranked,...mixRows.map(r=>r.name)])];
 return {mixRows,mixOptions,windowDays:WINDOW_DAYS,lastListen,
   listeningMinutes:Object.fromEntries(ranked.map(key=>[key,Math.round(proof.get(key))]))};
}
function profile(db,accountId,{library,artists,index,now=Date.now(),identify=require("./identity.cjs").index(db)}){
 const history=db.all('SELECT * FROM listening_events WHERE account_id=? AND listened_ms>=30000 AND started_at<=? ORDER BY started_at',accountId,now),recent=new Map(),lastPlayed=new Map(),events=[],caps=new Map(),sustained=new Map(),vectors=vectorIndexes.get(index)||new Map([...index].map(([id,rows])=>[id,vector(rows)]));vectorIndexes.set(index,vectors);
 for(const e of history){const ids=[...new Set(parse(e.artist_ids)||[])];for(const id of ids)lastPlayed.set(id,Math.max(lastPlayed.get(id)||0,e.started_at));if(e.started_at<now-28*DAY)continue;const day=new Date(e.started_at).toLocaleDateString('en-CA'),capKey=day+'|'+e.track_id,used=caps.get(capKey)||0,seconds=Math.max(0,Math.min(e.listened_ms/1000,600-used));caps.set(capKey,used+seconds);if(!seconds)continue;for(const id of ids){if(!sustained.has(id))sustained.set(id,{decayed:0,seconds:0,tracks:new Set(),days:new Set()});const s=sustained.get(id);s.decayed+=seconds/ids.length*2**(-(now-e.started_at)/(14*DAY));s.seconds+=seconds/Math.max(1,ids.length);s.tracks.add(e.track_id);s.days.add(day);}if(e.started_at>=now-7*DAY){events.push({...e,ids,day,seconds});for(const id of ids)recent.set(id,(recent.get(id)||0)+seconds/Math.max(1,ids.length));}}
 const followedIds=new Set(library.filter(a=>a.followed).map(a=>a.id));
 const {seeds,historyWeight,taste:prior}=signals.signals(db,accountId,followedIds,sustained,vectors,aggregate,blend);
 const feedback=require('./feedback.cjs').learn(db,accountId,{history,now,vectors,artists,identify,vector});
 const taste=feedback.influence?blend(prior,normalize(feedback.weights),feedback.influence):prior;
 const preferences=require('./preferences.cjs').read(db,accountId);
 const manual=preferences.mix;
 const mixSettings=manual||nav.proportional(taste);
 const peak=Math.max(0,...taste.values());
 const supported=new Set([...taste].filter(([g,w])=>w>=peak*.02).map(([g])=>g));
 // The automatic model must not learn the slider settings as listening evidence.
 const activeFamilies=new Set(supported);
 const links=signals.neighbors(db,seeds);
 const related=signals.associations(vectors,supported,taste,context);
 const anchor=new Map();
 for(const [id,seed] of seeds)for(const [g,w] of vectors.get(id)||[]){
   const weight=seed.weight*w;
   if(weight>(anchor.get(g)?.weight||0))anchor.set(g,{id,weight});
 }
 const names=new Map(artists.map(a=>[a.id,a.name]));
 function evidence(id){
   const v=vectors.get(id)||new Map(),matches=[],edge=links.get(id);
   let score=0,coverage=0,dominantFamily,largest=0,best=0,from,reason='weak_overlap';
   for(const [g,w] of v){
     if(w>largest){dominantFamily=g;largest=w;}

     const direct=supported.has(g),pair=related.get(g);
     // A more specific style may share a full parent term, e.g. pagode romântico.
     const words=g.split(' ');
     const parent=!direct&&words.length>1?words.find(k=>k.length>3&&supported.has(k)&&!parents.has(k)):null;
     const via=direct?g:pair?.from||parent;
     if(!via)continue;
     const part=direct?(taste.get(g)||0):pair?.score||(taste.get(parent)||0)*.32;
     if(part<=0)continue;
     coverage+=w;matches.push(via);score+=part*Math.sqrt(w);
     if(part*w>best){best=part*w;from=anchor.get(via)?.id;reason=direct?'shared_style':pair?'related_style':'subgenre';}
   }
   if(coverage<.15){score=0;matches.length=0;from=undefined;}
   if(edge){
     if(score>0||edge.score>=.65){
       score+=edge.score*Math.max(.025,peak*.22);from=edge.seed;reason='similar_artist';
     }
   }
   const accepted=score>0;
   return {accepted,score,coverage,dominantFamily,matchedGenres:[...new Set(matches)],
     referenceArtist:names.get(from),reason:accepted?reason:v.size?'weak_overlap':'missing_genres'};
 }
 const totalSeconds=events.reduce((sum,e)=>sum+e.seconds,0),tracks=new Set(events.map(e=>e.track_id)),days=new Set(events.map(e=>e.day)),genreProof=new Map();for(const e of events)for(const id of e.ids)for(const [g,weight] of vectors.get(id)||[]){if(context.has(g)||weight<.04)continue;if(!genreProof.has(g))genreProof.set(g,{seconds:0,tracks:new Set(),artists:new Set(),days:new Set()});const p=genreProof.get(g);p.seconds+=e.seconds*weight/Math.max(1,e.ids.length);if(weight>=.1){p.tracks.add(e.track_id);p.artists.add(id);p.days.add(e.day);}}
 const ranked=[...genreProof].sort((a,b)=>b[1].seconds-a[1].seconds),top=ranked[0],proof=top?.[1],name=top?.[0],share=proof?proof.seconds/Math.max(1,totalSeconds):0,ready=!!proof&&totalSeconds>=1800&&proof.tracks.size>=8&&proof.artists.size>=3&&proof.days.size>=2&&share>=.25&&events.at(-1).started_at-events[0].started_at>=20*3600000;
 return {recent,lastPlayed,taste,vectors,evidence,supported,activeFamilies,preferences,seeds,mixSettings:mixSettings.length?mixSettings:null,historyAvailable:events.length>0,genreSignal:{ready,name,share,seconds:totalSeconds,tracks:tracks.size,activeDays:days.size,reason:ready?'consistent_weekly_history':'building_history'},weights:[...taste].filter(([g])=>supported.has(g)).sort((a,b)=>b[1]-a[1]).slice(0,18),diagnostics:{feedback:feedback.stats,historyWeight,followedArtists:followedIds.size,activeFamilies:[...activeFamilies],familyWeights:Object.fromEntries(taste),seedArtists:seeds.size,likedArtists:[...seeds.values()].filter(s=>s.liked).length,albumArtists:[...seeds.values()].filter(s=>s.album).length,playlistArtists:[...seeds.values()].filter(s=>s.playlist).length}};
}
module.exports={listeningMix,profile,vector,family,canonical,normalize,blend,context,parents};
