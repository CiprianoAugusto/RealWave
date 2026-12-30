'use strict';
const rwText=require('../lib/language.cjs');

const {norm,parse,json}=require('./database.cjs');
const {randomUUID,createHash}=require('node:crypto');
const DAY=86400000,VERSION='realwave-graph-12';
const renewal=require('./renewal.cjs');
const selection=require('./selection.cjs');
const sum=a=>a.reduce((n,v)=>n+v,0);
const {split:recordingTitle}=require('./recordings.cjs');
const titleKey=t=>norm(/\b(?:feat(?:uring)?|ft)\b/i.test(t.name||'')?recordingTitle(t).base:t.name);
const recordingKey=t=>t.isrc || titleKey(t).replace(/\b(remastered?|remaster)\s*\d*/g,'').trim()+'|'+norm(t.artist_name);
function overlap(a,b){const aa=new Set(a||[]),bb=new Set(b||[]);if(!aa.size||!bb.size)return 0;return [...aa].filter(x=>bb.has(x)).length/Math.sqrt(aa.size*bb.size);}
function dateInWindow(value,from,to){if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return false;const t=Date.parse(value+'T00:00:00Z');return Number.isFinite(t)&&t>=from&&t<=to;}
function diverse(list,limit=12,key=x=>x.spotify_id||x.id){const out=[],seen=new Set();for(const item of list){const k=key(item);if(seen.has(k))continue;seen.add(k);out.push(item);if(out.length===limit)break;}return out;}
// Count editions, not card impressions. Restrict rotation to the best matched candidates.
const itemKey=a=>a.spotify_id?'spotify:'+a.spotify_id:a.id;
function rotation(db,account,now){
  const costs=new Map(),dates=new Map();
  for(const row of db.all(`SELECT section,entity_key,MAX(at) at FROM recommendation_exposures
    WHERE account_id=? AND at>? AND at<? AND section IN ('weeklyMix','rediscover','newArtists','outsideMainstream','newReleases','worthy')
    GROUP BY section,entity_key ORDER BY at DESC`,account,now-21*DAY,now)){
    if(!dates.has(row.section))dates.set(row.section,[]);
    const editions=dates.get(row.section);
    if(!editions.includes(row.at))editions.push(row.at);
    const penalty=[1,.55,.25][editions.indexOf(row.at)]||0;
    costs.set(row.entity_key,Math.max(penalty,costs.get(row.entity_key)||0));
  }
  return a=>costs.get(itemKey(a))||0;
}
function rotate(items,cost,window=60){
  const best=items.slice(0,window);
  return best.map((a,i)=>({a,rank:i+cost(a)*Math.min(30,window*.7)}))
    .sort((a,b)=>a.rank-b.rank).map(x=>x.a).concat(items.slice(window));
}
// Resolve verified aliases before looking up neighbors. An identical name alone
// is insufficient to merge two artists. All scores are scoped to a matching style.
function referenceModel(db,profile,artists,byId,identify){
  const ids=profile.preferences.referenceArtistIds;
  if(!ids.length)return {references:[],isReference:()=>false,scores:()=>undefined};
  const {family,context,parents}=require('./taste.cjs');
  const key=a=>identify(a)||a?.id;
  const groups=new Map();
  for(const id of ids){
    const a=byId.get(id)||db.get('SELECT id,name,spotify_id FROM artists WHERE id=?',id);
    if(a)groups.set(key(a),{name:a.name,ids:new Set([id]),styles:new Set(),neighbors:new Map()});
  }
  for(const a of artists)groups.get(key(a))?.ids.add(a.id);
  const styles=id=>[...profile.vectors.get(id)?.keys()||[]].filter(g=>!context.has(g));
  const references=[];
  for(const ref of groups.values()){
    for(const id of ref.ids)for(const g of styles(id))ref.styles.add(g);
    const keys=json([...ref.ids]);
    const links=db.all(`SELECT target_id id,weight FROM similarities WHERE artist_id IN (SELECT value FROM json_each(?))
      UNION ALL SELECT artist_id id,weight FROM similarities WHERE target_id IN (SELECT value FROM json_each(?))`,keys,keys);
    for(const row of links){
      const neighbor=key(byId.get(row.id))||row.id;
      ref.neighbors.set(neighbor,Math.max(ref.neighbors.get(neighbor)||0,Math.min(1,row.weight)));
    }
    // Two artists can also share close neighbors without a direct edge.
    ref.shared=new Map();
    const near=json([...new Set(links.sort((a,b)=>b.weight-a.weight).map(r=>r.id))].slice(0,20));
    const second=db.all('SELECT artist_id id,COUNT(DISTINCT target_id) n FROM similarities WHERE target_id IN (SELECT value FROM json_each(?)) GROUP BY artist_id HAVING COUNT(DISTINCT target_id)>=2',near);
    for(const row of second){
      const neighbor=key(byId.get(row.id))||row.id;
      ref.shared.set(neighbor,Math.max(ref.shared.get(neighbor)||0,row.n));
    }
    const selected=(profile.mixSettings||[]).filter(r=>r.percent>0&&ref.styles.has(r.name)).map(r=>r.name);
    ref.selected=new Set(ref.styles);
    references.push({name:ref.name,styles:selected});
  }
  const isReference=a=>groups.has(key(a)),cache=new Map();
  function scores(a){
    if(cache.has(a.id))return cache.get(a.id);
    const tags=styles(a.id),result={};
    for(const ref of groups.values()){
      const edge=ref.neighbors.get(key(a))||0;
      const shared=tags.filter(g=>ref.styles.has(g));
      for(const g of tags){
        if(!ref.selected.has(g)&&!edge)continue;
        // Similarity edges have priority. An overlap beyond the requested
        // subgenre distinguishes artists when the two are not directly linked.
        const overlap=shared.filter(s=>s!==g&&!parents.has(s)).length;
        const common=ref.shared.get(key(a))||0;
        const score=edge ? .8+.2*edge : Math.min(.79,overlap*.15+Math.min(4,common)*.16+(!parents.has(g)&&ref.styles.has(g)?.05:0));
        if(score>0)result[g]=Math.max(result[g]||0,score);
      }
    }
    const value=Object.keys(result).length?result:undefined;
    cache.set(a.id,value);return value;
  }
  return {references,isReference,scores};
}
// Only the serial, read-only catalog worker shares a short-lived model.
// Publishing a new edition always gets a fresh snapshot on its own worker.
function buildModel(db,accountId,now=Date.now()){
  if(!db.reuseModels)return computeModel(db,accountId,now);
  const revision=JSON.stringify([accountId,db.libraryRevision(accountId),
    require('./preferences.cjs').read(db,accountId).revision,
    db.get('SELECT MAX(rowid) n FROM listening_items WHERE account_id=?',accountId).n,
    db.get('SELECT MAX(rowid) n FROM listening_events WHERE account_id=? AND listened_ms>=30000',accountId).n,
    db.get('SELECT MAX(rowid) n FROM followed_events WHERE account_id=?',accountId).n,
    renewal.latest(db,accountId)?.id]);
  const cached=db.cachedModel;
  if(cached?.revision===revision&&now>=cached.at&&now-cached.at<90000)return cached.model;
  db.cachedModel=null;
  const model=computeModel(db,accountId,now);
  db.cachedModel={model,revision,at:now};
  return model;
}
function computeModel(db,accountId,now){
  const library=db.followedArtists(accountId),members=new Set(library.map(a=>a.id));
  const fields='a.id,a.name,a.name_key,a.spotify_id,a.mbid,a.country,a.image,a.listeners,a.debut_date,a.discography_complete,a.identity_confidence,a.updated_at';
  const rows=db.all(`SELECT ${fields} FROM artists a JOIN (SELECT DISTINCT artist_id FROM artist_genres WHERE kind='genre' UNION SELECT target_id FROM similarities UNION SELECT artist_id FROM similarities UNION SELECT artist_id FROM artist_overrides WHERE account_id=?) g ON g.artist_id=a.id`,accountId),byId=new Map([...rows,...library].map(a=>[a.id,a])),artists=[...byId.values()];
  const index=db.genreIndex(accountId),genres=new Map(artists.map(a=>[a.id,(index.get(a.id)||[]).map(g=>g.name_key)])),genreNames=new Map([...index.values()].flat().map(g=>[g.name_key,g.name]));
  const identify=require('./identity.cjs').index(db),tasteProfile=require('./taste.cjs').profile(db,accountId,{library,artists,index,now,identify}),{recent,lastPlayed,taste,historyAvailable,genreSignal,weights}=tasteProfile;if(genreSignal.name)genreSignal.name=genreNames.get(genreSignal.name)||genreSignal.name;
  const evidenceCache=new Map(),evidence=id=>{if(!evidenceCache.has(id))evidenceCache.set(id,tasteProfile.evidence(id));return evidenceCache.get(id);},affinity=id=>evidence(id).score,ready=id=>!!identify(byId.get(id));
  for(const [id,seed] of tasteProfile.seeds)if(seed.liked||seed.album||seed.playlist)members.add(id);
  const followed=new Set(library.map(a=>a.id)),followedNative=new Set([...members].map(id=>identify(byId.get(id))).filter(Boolean)),heardNative=new Set([...lastPlayed.keys()].map(id=>identify(byId.get(id))).filter(Boolean)),known=id=>members.has(id)||followedNative.has(identify(byId.get(id))),observed=id=>lastPlayed.has(id)||heardNative.has(identify(byId.get(id)));
  const reference=referenceModel(db,tasteProfile,artists,byId,identify);
  const policy=selection.policy(tasteProfile);
  const directed=new Set((policy.mix||[]).filter(r=>r.percent>0).map(r=>r.name));
  const eligible=id=>affinity(id)>0||[...tasteProfile.vectors.get(id)?.keys()||[]].some(g=>directed.has(g))||!!(policy.references&&byId.has(id)&&reference.scores(byId.get(id)));
  const candidate=a=>({...a,referenceScores:reference.scores(a),spotify_id:identify(a)||null,nativeVerified:!!identify(a),affinityEvidence:evidence(a.id),genres:(genres.get(a.id)||[]).map(g=>genreNames.get(g)||g),followed:known(a.id),known:known(a.id),followedReference:true});
  let trackArtists,popularTracks,resolutions;
  function resolvedTrack(id){
    if(!resolutions){
      resolutions=new Map();
      for(const row of db.all('SELECT source_id,payload FROM track_resolutions ORDER BY rowid'))resolutions.set(row.source_id,row.payload);
    }
    return resolutions.has(id)?parse(resolutions.get(id)):null;
  }
  return {library,members,artists,byId,genres,policy,eligible,resolvedTrack,reference,ready,identify,known,observed,tasteProfile,recent,lastPlayed,taste,weights,affinity,followed,historyAvailable,genreSignal,candidate,now,get trackArtists(){if(!trackArtists){trackArtists=new Map();for(const row of db.all('SELECT * FROM track_artists')){if(!trackArtists.has(row.track_id))trackArtists.set(row.track_id,[]);trackArtists.get(row.track_id).push(row.artist_id);}}return trackArtists;},get popularTracks(){return popularTracks||=db.all("SELECT * FROM tracks WHERE source='spotify' AND popularity_rank<=10 ORDER BY popularity_rank,updated_at DESC LIMIT 3000").concat(db.all("SELECT * FROM tracks WHERE source<>'spotify' AND (popularity_rank<=10 OR listeners>=1000) ORDER BY listeners DESC LIMIT 5000"));}};
}
function trackReference(track,model){
 if(!model.policy.references)return;
 const scores={};
 for(const id of track.artistIds||[]){
   const a=model.byId.get(id);
   if(a)for(const [g,v] of Object.entries(model.reference.scores(a)||{}))scores[g]=Math.max(scores[g]||0,v);
 }
 return scores;
}
function playlistRecommendations(db,accountId,playlistId,model,limit=8){
  const playlist=db.get('SELECT * FROM playlists WHERE account_id=? AND (spotify_id=? OR id=?)',accountId,playlistId,playlistId);if(!playlist||playlist.owner_id!==accountId)return null;
  const items=db.all(`SELECT t.* FROM playlist_items p JOIN tracks t ON t.id=p.track_id WHERE p.playlist_id=? AND p.sync_id=(SELECT p2.sync_id FROM playlist_items p2 JOIN syncs s ON s.id=p2.sync_id WHERE p2.playlist_id=? ORDER BY s.started_at DESC LIMIT 1) ORDER BY p.position`,playlist.id,playlist.id);
  const keys=new Set(items.flatMap(t=>[recordingKey(t),titleKey(t)+'|'+norm(t.artist_name)])),seedIds=new Set(items.map(t=>t.id)),artists=new Map(),genreWeights=new Map(),titleArtists=new Map();
  for(const t of items)for(const id of model.trackArtists.get(t.id)||[]){artists.set(id,(artists.get(id)||0)+1);for(const g of (model.genres.get(id)||[]).map(require('./taste.cjs').canonical))genreWeights.set(g,(genreWeights.get(g)||0)+1);if(!titleArtists.has(titleKey(t)))titleArtists.set(titleKey(t),new Set());titleArtists.get(titleKey(t)).add(id);}
  const topGenres=[...genreWeights.entries()].sort((a,b)=>b[1]-a[1]).slice(0,6).map(x=>x[0]);
  const brief=require('./curator-refinements.cjs').brief(db,accountId,playlist.spotify_id||playlist.id),hasIntent=!!(brief?.description||playlist.description),candidates=[];
  const contextTracks=hasIntent&&artists.size?db.all('SELECT DISTINCT t.* FROM tracks t JOIN track_artists a ON a.track_id=t.id WHERE a.artist_id IN ('+[...artists].map(()=>'?').join(',')+') ORDER BY t.listeners DESC,t.id LIMIT 3000',...[...artists.keys()]):[];
  const pool=[...new Map([...model.popularTracks,...contextTracks].map(t=>[t.id,t])).values()];
  for(const t of pool){
    if(seedIds.has(t.id)||keys.has(recordingKey(t))||keys.has(titleKey(t)+'|'+norm(t.artist_name)))continue;
    const ids=model.trackArtists.get(t.id)||[];if(ids.some(id=>titleArtists.get(titleKey(t))?.has(id)))continue;
    const personal=Math.min(1,Math.max(0,...ids.map(id=>model.affinity(id))));
    const gs=[...new Set(ids.flatMap(id=>model.genres.get(id)||[]).map(require('./taste.cjs').canonical))],style=overlap(topGenres,gs),familiar=ids.some(id=>artists.has(id));
    if((!style&&!familiar)||!hasIntent&&!ids.some(id=>model.affinity(id)>0))continue;
    const popularity=t.popularity_rank?1/Math.sqrt(t.popularity_rank):Math.min(1,Math.log1p(t.listeners||0)/16);
    const native=model.resolvedTrack(t.id);
    candidates.push({...t,...(native?{spotify_id:native.spotify_id,duration_ms:native.duration_ms,image:native.image,album_spotify_id:native.album_spotify_id,album_name:native.album_name}:{}),artistIds:ids,genres:gs,score:style*(hasIntent?.75:.65)+(familiar ? .2 : 0)+personal*.1+popularity*.05,evidence:{genres:gs.filter(g=>topGenres.includes(g)),sameArtist:familiar,popularityRank:t.popularity_rank,listeners:t.listeners,source:t.source,url:t.source_url}});
  }
  candidates.sort((a,b)=>b.score-a.score);
  const recent=renewal.previous(db,accountId,'playlist:'+(playlist.spotify_id||playlist.id),model?.editionAt||Date.now());
  candidates.sort((a,b)=>Number(recent(a))-Number(recent(b)));
  const picked=[],recordings=new Set(),perArtist=new Map();for(const t of candidates){if(recordings.has(recordingKey(t)))continue;const id=t.artistIds[0]||t.artist_name;if((perArtist.get(id)||0)>=(hasIntent&&limit>3?8:2))continue;perArtist.set(id,(perArtist.get(id)||0)+1);recordings.add(recordingKey(t));picked.push(t);if(picked.length===(model.policy.mix||model.policy.references?limit*6:limit))break;}
  return {playlist:{id:playlist.spotify_id||playlist.id,name:playlist.name,image:playlist.image},signature:require('./playlist-intent.cjs').signature(db,accountId,playlistId),genres:topGenres,tracks:model.policy.mix||model.policy.references?selection.select(picked.map(t=>({...t,referenceScores:trackReference(t,model)})),model.policy,limit):picked};
}
// Reserve artists for narrow sections first. The mix gets the next eligible
// candidates instead of losing cards later when the view hides duplicates.
function chooseSections(pools,mixSettings,reserved=[],policy={mix:mixSettings}){
  const seen=new Set(reserved.map(itemKey)),names=new Set(reserved.map(a=>norm(a.name)).filter(Boolean)),result={};
  for(const key of ['newArtists','outsideMainstream','rediscover','weeklyMix']){
    const pool=diverse((pools[key]||[]).filter(a=>a.spotify_id&&!seen.has(itemKey(a))&&(key!=='weeklyMix'||!a.followed)),Infinity);
    const distinct=diverse(pool.filter(a=>!names.has(norm(a.name))),Infinity,a=>norm(a.name)||itemKey(a));
    const rows=selection.select(distinct,policy,12);
    for(const a of rows)if(norm(a.name))names.add(norm(a.name));
    rows.forEach(a=>seen.add(itemKey(a)));result[key]=rows;
  }
  return result;
}
function generate(db,accountId,{now=Date.now(),cadenceDays=4,force=false,persist=true}={}){
  const previous=renewal.latest(db,accountId);
  if(previous&&previous.algorithm_version===VERSION&&!force&&renewal.expires(previous,cadenceDays)>now)
    return {...parse(db.get('SELECT payload FROM recommendation_runs WHERE id=?',previous.id).payload),nextRefreshAt:renewal.expires(previous,cadenceDays)};
  const revision=db.get('SELECT MAX(fetched_at) n FROM source_records').n||0;
  const preferenceState=require('./preferences.cjs').read(db,accountId),preferenceRevision=preferenceState.revision,referenceSignature=preferenceState.referenceArtistIds.map(id=>[id,db.genres(id,accountId).map(g=>[g.name_key,g.weight,g.sources])]);
  const followedSignature=createHash('sha256').update(db.followedArtists(accountId).map(a=>a.id).sort().join('|')+'|'+(db.get('SELECT MAX(rowid) n FROM artist_overrides WHERE account_id=?',accountId).n||0)).update('|preferences:'+preferenceRevision+'|references:'+JSON.stringify(referenceSignature)).digest('hex');
  const cost=rotation(db,accountId,now);
  const m=buildModel(db,accountId,now),curator=require('./ai-curation.cjs').latest(db,accountId,now),aiPicks=new Map((curator?.picks||[]).map(a=>[a.id,a.reason])),ranked=m.artists.filter(a=>m.eligible(a.id)&&!m.reference.isReference(a)).map(a=>({...m.candidate(a),affinity:m.affinity(a.id)*(aiPicks.has(a.id)?1.1:1),...(aiPicks.has(a.id)?{curatorReason:aiPicks.get(a.id)}:{})})).sort((a,b)=>b.affinity-a.affinity);
  const mixSettings=m.tasteProfile.mixSettings;
  // Keep both sources in longlists. The quota applies once at display size.
  const arrange=(items,limit=items.length)=>items.length<=limit?items:selection.select(items,m.policy,limit);
  const rediscover=arrange(rotate(ranked.filter(a=>m.followed.has(a.id)&&m.lastPlayed.has(a.id)&&m.lastPlayed.get(a.id)<=now-90*DAY),cost).map(a=>({...a,evidence:{type:'last_observed_listen',at:m.lastPlayed.get(a.id)}})));
  const fresh=rotate(ranked.filter(a=>!m.known(a.id)&&!m.observed(a.id)),cost,100);
  const mix=arrange(fresh.filter(a=>a.nativeVerified),120);
  const live=require('./weekly-listening.cjs').showLive(db,accountId);
  const latest=[];
  for(const album of db.all("SELECT * FROM albums WHERE primary_type='album' AND release_date>=? AND release_date<=? ORDER BY release_date DESC",new Date(now-31*DAY).toISOString().slice(0,7),new Date(now).toISOString().slice(0,10))){
    const a=m.byId.get(album.artist_id);if(!a||!m.eligible(a.id))continue;
    if((!live&&require('../lib/listening-plan.cjs').isLive(album))||(parse(album.secondary_types)||[]).some(x=>['Compilation','Remix'].includes(x)))continue;
    const dayPrecision=album.release_date.length===10,month=album.release_date.slice(0,7),currentMonth=new Date(now).toISOString().slice(0,7);
    if(dateInWindow(album.release_date,now-31*DAY,now)||album.release_date.length===7&&month===currentMonth)latest.push({...album,artist:m.candidate(a),thisWeek:dayPrecision&&dateInWindow(album.release_date,now-7*DAY,now)});
  }
  const newcomers=arrange(rotate(ranked.filter(a=>!m.known(a.id)&&!m.observed(a.id)&&a.discography_complete===1&&a.debut_date?.length===10&&a.debut_date<=new Date(now).toISOString().slice(0,10)&&a.debut_date.slice(0,4)===String(new Date(now).getUTCFullYear())),cost).map(a=>({...a,evidence:{type:'verified_debut',date:a.debut_date,source:'musicbrainz'}})),100);
  const measured=new Set(db.all("SELECT DISTINCT entity_id FROM source_records WHERE source='listenbrainz' AND kind='audience' AND json_extract(payload,'$.total_user_count') IS NOT NULL").map(r=>r.entity_id));
  const niche=arrange(rotate(ranked.filter(a=>!m.known(a.id)&&!m.observed(a.id)&&measured.has(a.id)&&a.listeners>0&&a.listeners<50000).sort((a,b)=>b.affinity-a.affinity||a.listeners-b.listeners),cost,100).map(a=>({...a,evidence:{type:'smaller_audience',listeners:a.listeners,source:'listenbrainz'}})),150);
  const acclaimedPool=db.all("SELECT * FROM albums WHERE ((source='audiodb' AND score>=8) OR (source<>'audiodb' AND score>=4)) AND votes>=5 ORDER BY score DESC,votes DESC").filter(a=>(live||!require('../lib/listening-plan.cjs').isLive(a))&&m.eligible(a.artist_id)&&!m.known(a.artist_id)&&!m.observed(a.artist_id)&&!m.reference.isReference(m.byId.get(a.artist_id))).map(a=>({...a,artist:m.candidate(m.byId.get(a.artist_id)),evidence:{type:'community_rating',score:a.score,scale:a.source==='audiodb'?10:5,votes:a.votes,source:a.source,url:a.source_url}}));
  m.rotationCost=cost;m.editionAt=now;
  const wasWorthy=renewal.previous(db,accountId,'worthy',now);
  const acclaimed=require('./discovery.cjs').diverseAlbums(acclaimedPool,{...m,rotationCost:a=>wasWorthy(a)?100:cost(a)},60);
  const playlists=[];for(const p of db.all('SELECT * FROM playlists WHERE account_id=? AND owner_id=? ORDER BY updated_at DESC LIMIT 30',accountId,accountId)){const rec=playlistRecommendations(db,accountId,p.spotify_id,m,6);if(rec?.tracks.length)playlists.push(rec);if(playlists.length>=4)break;}
  const releases=arrange(rotate(diverse(require('./insights.cjs').verified(db,diverse(latest,90,a=>norm(a.name)+'|'+a.artist_id)),90),cost)),worthy=renewal.albums(db,accountId,require('./insights.cjs').verified(db,acclaimedPool),m,now,mixSettings);
  const artistSections={weeklyMix:mix,rediscover,newArtists:newcomers,outsideMainstream:niche};
  for(const key of Object.keys(artistSections))
    artistSections[key]=renewal.rotate(artistSections[key],renewal.previous(db,accountId,key,now));
  const sections=chooseSections(artistSections,mixSettings,[],m.policy);
  const orderedReleases=selection.select(renewal.rotate(releases,renewal.previous(db,accountId,'newReleases',now)),m.policy,18);
  const result={id:randomUUID(),mixSettings,selectionPolicy:m.policy,referenceArtists:m.reference.references,followedSignature,version:VERSION,accountId,createdAt:now,nextRefreshAt:now+cadenceDays*DAY,revision,historyAvailable:m.historyAvailable,genreSignal:m.genreSignal,genres:m.weights.map(([name,weight])=>({name,weight})),artistSections,artistCandidates:arrange(diverse([...newcomers.filter(a=>!a.nativeVerified).slice(0,32),...niche.filter(a=>!a.nativeVerified).slice(0,32),...fresh.filter(a=>!a.nativeVerified)],mixSettings?1000:100),100),tasteDiagnostics:m.tasteProfile.diagnostics,...sections,newReleases:orderedReleases.slice(0,18),releaseCandidates:diverse(latest,90,a=>norm(a.name)+'|'+a.artist_id),worthy,worthyCandidates:acclaimed,highlights:require('./insights.cjs').spotlight(db,orderedReleases,now,renewal.previous(db,accountId,"highlights",now),m.policy),playlists,coverage:{libraryArtists:m.library.length,withGenres:m.library.filter(a=>m.genres.get(a.id)?.length).length,observedArtists:m.lastPlayed.size},limits:{history:rwText("Missing history cannot establish a 90-day gap."),newArtists:rwText("Debuts require a complete discography and confirmed date."),worthy:rwText("Community ratings are distinct from awards and reviews.")}};
  // Empty pools during initial enrichment should not be cached for days.
  if(!mix.length&&!newcomers.length&&!niche.length&&!rediscover.length&&!worthy.length&&!releases.length&&!playlists.length)
    result.nextRefreshAt=Math.min(result.nextRefreshAt,now+10*60000);
  if(persist)saveRun(db,result);
  return result;
}
function saveRun(db,result){
  db.run('INSERT INTO recommendation_runs VALUES(?,?,?,?,?,?)',result.id,result.accountId,result.version,result.createdAt,result.nextRefreshAt,json(result));
}
function present(db,feed){const result={...feed},identify=require('./identity.cjs').index(db),freeze=require('./exploration.cjs').freeze;for(const section of ['weeklyMix','rediscover','newArtists','outsideMainstream']){const initial=Array.isArray(feed[section])?feed[section]:diverse((feed.artistSections?.[section]||[]).filter(a=>identify(a)).map(a=>({...a,spotify_id:identify(a),nativeVerified:true})),12);result[section]=freeze(db,feed.accountId,feed.id,section,initial).map(a=>({...a,image:db.get('SELECT image FROM artists WHERE id=?',a.id)?.image||a.image}));}return result;}
module.exports={chooseSections,saveRun,rotate,rotation,present,generate,buildModel,playlistRecommendations,overlap,recordingKey,dateInWindow,diverse,VERSION,DAY};
