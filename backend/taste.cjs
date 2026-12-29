'use strict';
const {parse}=require('./database.cjs'),nav=require('../lib/genre-navigation.cjs');
const DAY=86400000,context=new Set(['experimental','instrumental','singer songwriter','composer','avant garde','indie','vocal','female vocalists','male vocalists','seen live']);
const canonicalCache=new Map(),familyCache=new Map(),vectorIndexes=new WeakMap();
const canonicalValue=nav.styleKey;
const canonical=g=>{if(canonicalCache.has(g))return canonicalCache.get(g);const value=canonicalValue(g);canonicalCache.set(g,value);return value;};
function familyValue(g){g=canonical(g);if(/\b(jazz|bebop|bop|swing)\b/.test(g)||g==='fusion')return 'jazz';if(/\b(metal|metalcore|deathcore|djent|grindcore)\b/.test(g))return 'metal';if(/\b(hip hop|rap|trap)\b/.test(g))return 'hip hop';if(/\b(soul|r b|funk|motown)\b/.test(g))return 'soul';if(/\b(pop|electropop)\b/.test(g))return 'pop';if(/\b(rock|grunge|shoegaze|post hardcore|emo|hardcore|punk)\b/.test(g))return 'rock';if(/\b(house|techno|electronic|electronica|idm|edm|dubstep|drum and bass|breakbeat|trance|ambient|downtempo|trip hop)\b/.test(g))return 'electronic';if(/\b(folk|americana)\b/.test(g))return 'folk';if(/\bcountry\b/.test(g))return 'country';if(/\b(classical|baroque|orchestral|chamber music)\b/.test(g))return 'classical';return g;}
function family(g){const key=canonical(g);if(familyCache.has(key))return familyCache.get(key);const value=familyValue(key);familyCache.set(key,value);return value;}
const parents=new Set(['pop','rock','metal','jazz','electronic','folk','soul','hip hop','r b','country','classical']);
function vector(rows){rows=rows.filter(g=>g.weight===undefined||g.weight>0);const out=new Map(),all=rows.map(g=>canonical(g.name_key||g.name)).filter(Boolean),specific=all.some(g=>!parents.has(g)&&!context.has(g));for(let i=0;i<rows.length;i++){const row=rows[i],g=canonical(row.name_key||row.name);if(!g)continue;let weight=(1+Math.log2(Math.max(1,row.sources||1))*.15)/Math.sqrt(1+i*.35);if(context.has(g))weight*=.025;else if(parents.has(g)&&specific)weight*=all.some(other=>!context.has(other)&&!parents.has(other)&&family(other)!==family(g))?.06:.24;out.set(g,Math.max(out.get(g)||0,weight));}return normalize(out);}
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
function profile(db,accountId,{library,artists,index,now=Date.now()}){
 const history=db.all('SELECT * FROM listening_events WHERE account_id=? AND listened_ms>=30000 AND started_at<=? ORDER BY started_at',accountId,now),recent=new Map(),lastPlayed=new Map(),events=[],caps=new Map(),sustained=new Map(),vectors=vectorIndexes.get(index)||new Map([...index].map(([id,rows])=>[id,vector(rows)]));vectorIndexes.set(index,vectors);
 for(const e of history){const ids=parse(e.artist_ids)||[];for(const id of ids)lastPlayed.set(id,Math.max(lastPlayed.get(id)||0,e.started_at));if(e.started_at<now-28*DAY)continue;const day=new Date(e.started_at).toLocaleDateString('en-CA'),capKey=day+'|'+e.track_id,used=caps.get(capKey)||0,seconds=Math.max(0,Math.min(e.listened_ms/1000,600-used));caps.set(capKey,used+seconds);if(!seconds)continue;for(const id of ids){if(!sustained.has(id))sustained.set(id,{seconds:0,tracks:new Set(),days:new Set()});const s=sustained.get(id);s.seconds+=seconds/Math.max(1,ids.length);s.tracks.add(e.track_id);s.days.add(day);}if(e.started_at>=now-7*DAY){events.push({...e,ids,day,seconds});for(const id of ids)recent.set(id,(recent.get(id)||0)+seconds/Math.max(1,ids.length));}}
 const followedIds=new Set(library.filter(a=>a.followed).map(a=>a.id)),eligibleHistory=[...sustained].filter(([id,s])=>followedIds.has(id)||s.tracks.size>=3&&s.days.size>=2&&s.seconds>=900),prior=aggregate([...followedIds].map(id=>[id,1]),vectors),listened=aggregate(eligibleHistory.map(([id,s])=>[id,Math.sqrt(s.seconds)]),vectors),listeningSeconds=eligibleHistory.reduce((n,[,s])=>n+s.seconds,0),listeningDays=new Set(eligibleHistory.flatMap(([,s])=>[...s.days])),listeningTracks=new Set(eligibleHistory.flatMap(([,s])=>[...s.tracks])),historyWeight=prior.size&&listened.size?Math.min(.3,listeningSeconds/28800*.3)*Math.min(1,listeningDays.size/4)*Math.min(1,listeningTracks.size/12):prior.size?0:listened.size?1:0,automatic=blend(prior,listened,historyWeight),preferences=require('./preferences.cjs').read(db,accountId);
 const listening=listeningMix(db,accountId,preferences,now,history,vectors);
 const mixSettings=listening.mixRows.length?listening.mixRows:null;
 const selected=new Map((mixSettings||[]).filter(r=>r.percent>0).map(r=>[r.name,r.percent/100]));
 const taste=automatic;
 const support=new Map(),familySupport=new Map();for(const id of followedIds){const seen=new Set();for(const [g,w] of vectors.get(id)||[]){if(w>=.10&&!context.has(g))support.set(g,(support.get(g)||0)+1);const f=family(g);if(!context.has(g))seen.add(f);}for(const f of seen)familySupport.set(f,(familySupport.get(f)||0)+1);}
 const sustainedFamilies=new Set();for(const [id,s] of eligibleHistory)if(s.tracks.size>=3&&s.days.size>=2&&s.seconds>=900&&(!prior.size||s.tracks.size>=5&&s.days.size>=3&&s.seconds>=1800))for(const [g,w] of vectors.get(id)||[])if(w>=.1&&!context.has(g))sustainedFamilies.add(family(g));
 const familyWeights=new Map();for(const [g,w] of taste)if(!context.has(g))familyWeights.set(family(g),(familyWeights.get(family(g))||0)+w);const familyMax=Math.max(0,...familyWeights.values()),peak=Math.max(0,...taste.values()),minimumSupport=Math.max(1,Math.ceil(followedIds.size*.003)),activeFamilies=new Set([...familyWeights].filter(([f,w])=>w>=Math.max(.025,familyMax*.12)&&((familySupport.get(f)||0)>=minimumSupport||sustainedFamilies.has(f))).map(([f])=>f));for(const g of selected.keys())if(!context.has(g))activeFamilies.add(family(g));
 const supported=new Set([...taste].filter(([g,w])=>!context.has(g)&&activeFamilies.has(family(g))&&(w>=peak*(parents.has(g)&&(familyWeights.get(family(g))||0)<.12?.25:.08)&&((support.get(g)||0)>=minimumSupport||eligibleHistory.some(([id,s])=>s.tracks.size>=3&&s.days.size>=2&&vectors.get(id)?.has(g))))).map(([g])=>g));
 for(const g of selected.keys())supported.add(g);
 // Generic genre labels cannot bridge an otherwise different artist into the profile.
 function evidence(id){const v=vectors.get(id)||new Map(),families=new Map();for(const [g,w] of v)if(!context.has(g))families.set(family(g),(families.get(family(g))||0)+w);const dominant=[...families].sort((a,b)=>b[1]-a[1])[0],matches=[...v].filter(([g])=>supported.has(g)),familyMatches=[...v].filter(([g])=>!context.has(g)&&!supported.has(g)&&supported.has(family(g))),coverage=matches.reduce((s,[,w])=>s+w,0)+familyMatches.reduce((s,[,w])=>s+w*.5,0),score=matches.reduce((s,[g,w])=>s+Math.sqrt(w)*(taste.get(g)||0),0)+familyMatches.reduce((s,[g,w])=>s+Math.sqrt(w)*(taste.get(family(g))||0)*.5,0);const exact=matches.reduce((best,[g,w])=>selected.has(g)?Math.max(best,Math.sqrt(w)):best,0);
 const accepted=exact>0||!!dominant&&activeFamilies.has(dominant[0])&&coverage>=.20&&score>0;
 return {accepted,score:accepted?score+exact*.25:0,coverage,dominantFamily:dominant?.[0],matchedGenres:matches.map(([g])=>g),reason:exact?'listening_style':!dominant?'missing_genres':!activeFamilies.has(dominant[0])?'peripheral_style':coverage<.20?'weak_overlap':'supported_taste'};}
 const totalSeconds=events.reduce((sum,e)=>sum+e.seconds,0),tracks=new Set(events.map(e=>e.track_id)),days=new Set(events.map(e=>e.day)),genreProof=new Map();for(const e of events)for(const id of e.ids)for(const [g,weight] of vectors.get(id)||[]){if(context.has(g)||weight<.04)continue;if(!genreProof.has(g))genreProof.set(g,{seconds:0,tracks:new Set(),artists:new Set(),days:new Set()});const p=genreProof.get(g);p.seconds+=e.seconds*weight/Math.max(1,e.ids.length);if(weight>=.1){p.tracks.add(e.track_id);p.artists.add(id);p.days.add(e.day);}}
 const ranked=[...genreProof].sort((a,b)=>b[1].seconds-a[1].seconds),top=ranked[0],proof=top?.[1],name=top?.[0],share=proof?proof.seconds/Math.max(1,totalSeconds):0,ready=!!proof&&totalSeconds>=1800&&proof.tracks.size>=8&&proof.artists.size>=3&&proof.days.size>=2&&share>=.25&&events.at(-1).started_at-events[0].started_at>=20*3600000;
 return {recent,lastPlayed,taste,vectors,evidence,supported,activeFamilies,preferences,mixSettings,historyAvailable:events.length>0,genreSignal:{ready,name,share,seconds:totalSeconds,tracks:tracks.size,activeDays:days.size,reason:ready?'consistent_weekly_history':'building_history'},weights:[...taste].filter(([g])=>supported.has(g)).sort((a,b)=>b[1]-a[1]).slice(0,18),diagnostics:{historyWeight,followedArtists:followedIds.size,activeFamilies:[...activeFamilies],familyWeights:Object.fromEntries(familyWeights),minimumSupport}};
}
module.exports={listeningMix,profile,vector,family,canonical,normalize,blend,context,parents};
