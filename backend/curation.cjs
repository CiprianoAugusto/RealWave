'use strict';
const rwText=require('../lib/language.cjs');

const {randomUUID,createHash}=require('node:crypto'),{norm,parse,json}=require('./database.cjs');
const recordings=require('./recordings.cjs');
// Resolve old recommendation snapshots without changing their source ID,
// evidence or ranking. Only inspect tracks linked to the same artist.
function withRecording(db,t){
 if(!t?.id||recordings.spotifyId(t))return t;
 const rows=db.all(`SELECT DISTINCT candidate.* FROM track_artists original
   JOIN track_artists related ON related.artist_id=original.artist_id
   JOIN tracks candidate ON candidate.id=related.track_id
   WHERE original.track_id=? AND candidate.spotify_id IS NOT NULL
     AND candidate.id='spotify:'||candidate.spotify_id`,t.id);
 const resolved=recordings.pick(t,rows);
 if(!resolved)return t;
 const value={...t,spotify_id:resolved.spotify_id};
 for(const key of ['duration_ms','image','album_spotify_id','album_name','isrc'])
   if(resolved[key])value[key]=resolved[key];
 return value;
}
function migrate(db){db.db.exec(`
CREATE TABLE IF NOT EXISTS curation_backfill(account_id TEXT PRIMARY KEY,at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS following_observations(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,artist_id TEXT NOT NULL,followed INTEGER NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS following_account ON following_observations(account_id,artist_id,at);
CREATE TABLE IF NOT EXISTS recommendation_exposures(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,batch_id TEXT NOT NULL,section TEXT NOT NULL,entity_key TEXT NOT NULL,entity_type TEXT NOT NULL,payload TEXT NOT NULL,at INTEGER NOT NULL,UNIQUE(account_id,batch_id,section,entity_key));
CREATE INDEX IF NOT EXISTS exposure_history ON recommendation_exposures(account_id,at DESC,section,entity_type,entity_key);
CREATE INDEX IF NOT EXISTS exposure_account ON recommendation_exposures(account_id,section,at);
CREATE TABLE IF NOT EXISTS surprise_batches(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,seed TEXT,payload TEXT NOT NULL,at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS discovery_resolutions(artist_id TEXT PRIMARY KEY,spotify_id TEXT,status TEXT NOT NULL,at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS track_resolutions(id TEXT PRIMARY KEY,source_id TEXT NOT NULL,payload TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS track_resolution_source ON track_resolutions(source_id,at);
`);}
const canonical=t=>norm(t.name||t.title)+'|'+norm(t.artist_name||t.artist?.name||t.artist||t.artists?.map(a=>a.name).join(', ')||'');
const keys=t=>[t.spotify_id&&'spotify:'+t.spotify_id,t.uri,t.isrc&&'isrc:'+t.isrc,t.id,canonical(t)].filter(Boolean);
function following(db,accountId,artist,value,previous){
 if(!accountId||typeof value!=='boolean'||!artist?.id||!artist.name)return;
 const a=db.ensureArtist(artist),sync=db.activeSync(accountId);
 if(!sync)return a;
 const last=db.get('SELECT followed FROM following_observations WHERE account_id=? AND artist_id=? AND at>=? ORDER BY rowid DESC LIMIT 1',accountId,a.id,sync.started_at);
 const prior=previous??last?.followed??db.get("SELECT 1 n FROM memberships WHERE account_id=? AND artist_id=? AND sync_id=? AND relation='followed'",accountId,a.id,sync.id)?.n;
 if(!!prior===value)return a;
 const at=Date.now();
 db.run('INSERT INTO following_observations VALUES(?,?,?,?,?)',randomUUID(),accountId,a.id,+value,at);
 db.run('INSERT INTO followed_events VALUES(?,?,?,?,?)',randomUUID(),accountId,a.id,+value,at);
 // An observation made during an import also belongs to the pending version.
 if(value)for(const row of db.all("SELECT id FROM syncs WHERE account_id=? AND (id=? OR (state='scanning' AND started_at>=?))",accountId,sync.id,sync.started_at))db.membership(accountId,a.id,'followed','',row.id);
 return a;
}
function remember(db,accountId,batchId,section,items,type,at=Date.now()){if(!accountId||!Array.isArray(items))return;db.transaction(()=>{for(const item of items){if(!item?.name&&!item?.title)continue;const kind=item._type||type||item.type||'artist',key=item.spotify_id?'spotify:'+item.spotify_id:item.id||item.mbid||canonical(item);db.run('INSERT INTO recommendation_exposures VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',randomUUID(),accountId,batchId,section,String(key),kind,json(item),at);}});}
function rememberFeed(db,feed){
 const batch=feed.curatorVersion?feed.id.split(':')[0]:feed.id;
 for(const [section,type] of [['weeklyMix','artist'],['rediscover','artist'],['newArtists','artist'],['outsideMainstream','artist'],['newReleases','album'],['worthy','album'],['highlights','album'],['globalRadar','album']])if(section!=='globalRadar'||!feed.weeklyRadar)remember(db,feed.accountId,batch,section,feed[section],type,feed.createdAt);if(feed.additions?.artists)remember(db,feed.accountId,batch,'newAdditions',feed.additions.artists,'artist',feed.createdAt);for(const group of feed.playlists||[])remember(db,feed.accountId,batch,'playlist:'+group.playlist.id,group.tracks,'track',feed.createdAt);return feed;}
function rememberPlaylist(db,accountId,result){if(!result)return result;const batch=createHash('sha256').update(json(result.tracks.map(t=>[t.id,t.spotify_id,t.duration_ms]))).digest('hex').slice(0,24);remember(db,accountId,'playlist:'+batch,'playlist:'+result.playlist.id,result.tracks,'track');return result;}
function history(db,accountId,{offset=0,limit=60,through=0}={}){if(!db.get('SELECT account_id FROM curation_backfill WHERE account_id=?',accountId)){for(const r of db.all('SELECT payload FROM recommendation_runs WHERE account_id=? ORDER BY created_at',accountId)){const f=parse(r.payload);if(f)rememberFeed(db,f);}db.run('INSERT INTO curation_backfill VALUES(?,?) ON CONFLICT DO NOTHING',accountId,Date.now());}
 // A playlist edit may have republished the same cards with a new batch id.
 // Keep distinct origins and times. Freeze the page boundary as the user scrolls.
 const boundary=through>0?through:db.get('SELECT MAX(rowid) n FROM recommendation_exposures WHERE account_id=?',accountId).n||0;
 const groups='SELECT MAX(rowid) last_id,at FROM recommendation_exposures WHERE account_id=? AND rowid<=? GROUP BY at,section,entity_type,entity_key';
 const rows=db.all('SELECT e.* FROM ('+groups+' ORDER BY at DESC,last_id DESC LIMIT ? OFFSET ?) g JOIN recommendation_exposures e ON e.rowid=g.last_id ORDER BY g.at DESC,g.last_id DESC',accountId,boundary,Math.min(100,limit),Math.max(0,offset));
 return {through:boundary,items:rows.map(r=>({...r,entity:(()=>{const raw=parse(r.payload),e={...raw,genres:genresForEntity(db,accountId,{...raw,_type:r.entity_type})};if(r.entity_type!=='track')return e;const resolution=db.get('SELECT payload FROM track_resolutions WHERE source_id=? ORDER BY rowid DESC LIMIT 1',e.id);return resolution?{...e,...parse(resolution.payload),id:e.id}:withRecording(db,e);})(),payload:undefined})),total:db.get('SELECT COUNT(*) n FROM ('+groups+')',accountId,boundary).n};}
function genresForEntity(db,accountId,entity){const ids=new Set(entity.artistIds||[]),nativeIds=(entity.artists||[]).map(a=>a.spotify_id||a.id).filter(Boolean);if(entity._type==='artist'||entity.type==='artist'){if(entity.id)ids.add(entity.id);if(entity.spotify_id)nativeIds.push(entity.spotify_id);}if(entity.source_artist_id)ids.add(entity.source_artist_id);if(entity.artist?.id)ids.add(entity.artist.id);for(const id of nativeIds){const a=db.artistByIdentifier('spotify',id);if(a){const manual=db.get('SELECT genres FROM artist_overrides WHERE account_id=? AND artist_id=? ORDER BY rowid DESC LIMIT 1',accountId,a.id);if(manual)return (parse(manual.genres)||[]).slice(0,2);ids.add(a.id);}for(const r of db.all("SELECT artist_id FROM discovery_resolutions WHERE spotify_id=? AND status='resolved'",id))ids.add(r.artist_id);}for(const r of db.all('SELECT artist_id FROM track_artists WHERE track_id=?',entity.id||''))ids.add(r.artist_id);const index=db.genreIndex(accountId),values=[...ids].flatMap(id=>(index.get(id)||[]).map(g=>g.name));return [...new Set([...values,...(entity.genres||[]).map(g=>typeof g==='string'?g:g.name)].filter(Boolean))].slice(0,2);}
function seen(db,accountId,{section,batchId,items,resolutions=[]}){if(!section||!Array.isArray(items)||items.length>100||resolutions.length>100)throw Error(rwText("Invalid recommendation record."));for(const r of resolutions)if(r.artistId&&['resolved','already_known','ambiguous','not_found'].includes(r.status))db.run('INSERT INTO discovery_resolutions VALUES(?,?,?,?) ON CONFLICT(artist_id) DO UPDATE SET spotify_id=COALESCE(excluded.spotify_id,discovery_resolutions.spotify_id),status=excluded.status,at=excluded.at',r.artistId,r.spotifyId||null,r.status,Date.now());for(const r of resolutions){const native=r.nativeArtist;if(r.status==='resolved'&&native?.id===r.spotifyId&&typeof native.name==='string'&&norm(native.name)===db.get('SELECT name_key FROM artists WHERE id=?',r.artistId)?.name_key){const photo=require('./database.cjs').imageUrl(native.images?.[0]);if(photo){db.run('UPDATE artists SET image=? WHERE id=?',photo,r.artistId);}db.raw('spotify',r.artistId,'verified-identity','spotify:artist:'+r.spotifyId,{id:r.spotifyId,name:native.name,images:native.images||[]},7*86400000);}}const enriched=items.map(e=>({...e,genres:genresForEntity(db,accountId,e)}));remember(db,accountId,batchId||randomUUID(),section,enriched,section==='surprise'?'track':undefined);return {ok:true,items:enriched};}
function surprise(db,accountId,seed){const {buildModel}=require('./recommend.cjs'),m=buildModel(db,accountId),heard=new Set([...m.members,...m.lastPlayed.keys()]),knownSpotify=new Set([...heard].map(id=>m.byId.get(id)?.spotify_id).filter(Boolean)),seedIds=(seed?.artists||[]).map(a=>db.artist(a.id)?.id).filter(Boolean),seedGenres=new Set(seedIds.flatMap(id=>m.genres.get(id)||[]));const batchId=randomUUID();if(seed&&!seedGenres.size)return {batchId,artists:[],tracks:[],knownArtists:[...heard],warming:true,seedPending:true,seenTrackKeys:[],avoidTrackKeys:[]};
 const exposures=db.all("SELECT * FROM recommendation_exposures WHERE account_id=? AND entity_type='track' ORDER BY at DESC,rowid DESC",accountId),seenKeys=new Set(),avoidKeys=new Set(),recentBatches=[...new Set(exposures.filter(e=>e.section==='surprise').map(e=>e.batch_id))].slice(0,3),artistCounts=new Map();for(const e of exposures){const t=parse(e.payload);for(const key of keys(t)){seenKeys.add(key);if(recentBatches.includes(e.batch_id))avoidKeys.add(key);}for(const a of t.artists||[]){const id=a.id||a.spotify_id;if(id)artistCounts.set(id,(artistCounts.get(id)||0)+1);}}
 const resolutions=new Map(db.all('SELECT * FROM discovery_resolutions').map(r=>[r.artist_id,r])),aiPicks=new Set((require('./curator-v11.cjs').result(db,accountId,'surprise')?.picks||[]).map(a=>a.id)),score=a=>(seedGenres.size?(m.genres.get(a.id)||[]).filter(g=>seedGenres.has(g)).length:m.affinity(a.id))*(aiPicks.has(a.id)?1.2:1);
 const candidates=m.artists.map(a=>({...a,spotify_id:m.identify(a)||resolutions.get(a.id)?.spotify_id})).filter(a=>!heard.has(a.id)&&!knownSpotify.has(a.spotify_id)&&m.affinity(a.id)>0&&score(a)>0&&!(resolutions.get(a.id)?.status==='already_known')&&!(['ambiguous','not_found'].includes(resolutions.get(a.id)?.status)&&Date.now()-resolutions.get(a.id).at<86400000)).map(a=>{const quality=Math.max(.02,Math.sqrt(score(a)))/(1+(artistCounts.get(a.spotify_id)||0));const u=(parseInt(createHash('sha256').update(batchId+a.id).digest('hex').slice(0,12),16)+1)/0xffffffffffff;return {...m.candidate(a),spotify_id:a.spotify_id,choice:-Math.log(Math.min(.999999999,u))/quality};}).sort((a,b)=>a.choice-b.choice).slice(0,64);
 const result={targetTracks:5,maxPerArtist:1,explanation:seed?rwText("Artists and tracks outside the known library that match the starting song’s genres."):rwText("Weighted selection based on library genres and listening, favoring tracks you haven’t seen yet."),batchId,artists:candidates,tracks:[],seed:seed?.name||null,genres:[...seedGenres],knownArtists:[...heard],warming:!candidates.length,seenTrackKeys:[...seenKeys],avoidTrackKeys:[...avoidKeys]};db.run('INSERT INTO surprise_batches VALUES(?,?,?,?,?)',batchId,accountId,seed?json(seed):null,json({candidateIds:candidates.map(a=>a.id)}),Date.now());return result;
}
function metadata(db,accountId,{sourceId,track}){if(!sourceId||!track?.id||!track.name&&!track.title)throw Error(rwText("Invalid track metadata."));const native={...track,spotify_id:track.spotify_id||track.id,source:'spotify'};const artists=(track.artists||[]).filter(a=>a.id&&a.name).map(a=>db.ensureArtist(a));const canonicalId=db.track(native,artists);const value=db.get('SELECT * FROM tracks WHERE id=?',canonicalId);db.run('INSERT INTO track_resolutions VALUES(?,?,?,?)',randomUUID(),sourceId,json(value),Date.now());db.raw('spotify',sourceId,'track','spotify:track:'+value.spotify_id,track,7*86400000,1);if(db.get('SELECT id FROM tracks WHERE id=?',sourceId))db.run('UPDATE tracks SET spotify_id=?,album_name=COALESCE(?,album_name),album_spotify_id=COALESCE(?,album_spotify_id),duration_ms=COALESCE(?,duration_ms),image=COALESCE(?,image),isrc=COALESCE(?,isrc) WHERE id=?',value.spotify_id,value.album_name,value.album_spotify_id,value.duration_ms||null,value.image,value.isrc,sourceId);return {...value,genreOverride:artists.some(a=>!!db.get('SELECT id FROM artist_overrides WHERE account_id=? AND artist_id=? LIMIT 1',accountId,a.id)),genres:genresForEntity(db,accountId,{...value,id:sourceId,artists:native.artists})};}
function historyTracks(db,accountId){
 const rows=db.all("SELECT payload FROM recommendation_exposures WHERE account_id=? AND entity_type='track' ORDER BY at DESC,rowid DESC",accountId),unique=new Map(),unavailable=new Set(),resolutionCache=new Map();
 for(const row of rows){const raw=parse(row.payload);if(!raw)continue;let t=raw;
   if(!recordings.spotifyId(raw)&&raw.id){
     if(!resolutionCache.has(raw.id)){
       const row=db.get('SELECT payload FROM track_resolutions WHERE source_id=? ORDER BY rowid DESC LIMIT 1',raw.id);
       resolutionCache.set(raw.id,row?{...raw,...parse(row.payload)}:withRecording(db,raw));
     }
     t=resolutionCache.get(raw.id);
   }
   const id=recordings.spotifyId(t);if(!id){unavailable.add(canonical(t));continue;}const key=t.isrc||id;if(!unique.has(key))unique.set(key,{id,spotify_id:id,name:t.title||t.name,artist_name:t.artist_name||t.artist,duration_ms:t.duration_ms||t.duration,image:t.image,uri:'spotify:track:'+id});}
 return {tracks:[...unique.values()],total:unique.size,unavailable:unavailable.size};
}
module.exports={withRecording,historyTracks,migrate,following,remember,rememberFeed,rememberPlaylist,history,seen,surprise,metadata,keys,canonical,genresForEntity};
