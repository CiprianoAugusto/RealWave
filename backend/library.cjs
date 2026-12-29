'use strict';
const rwText=require('../lib/language.cjs');

const {randomUUID,createHash}=require('node:crypto'),{parse,json,text}=require('./database.cjs');
const DAY=86400000;
const hash=x=>createHash('sha256').update(json(x)).digest('hex');
function migrate(db){db.db.exec(`
CREATE INDEX IF NOT EXISTS playlists_account_catalog ON playlists(account_id,spotify_id);
CREATE TABLE IF NOT EXISTS view_preferences(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,payload TEXT NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS view_preferences_account ON view_preferences(account_id,at);
CREATE TABLE IF NOT EXISTS library_checks(account_id TEXT PRIMARY KEY,signature TEXT,checked_at INTEGER NOT NULL,session_id TEXT,summary TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS playlist_checkpoints(account_id TEXT NOT NULL,playlist_id TEXT NOT NULL,signature TEXT,state TEXT NOT NULL,checked_at INTEGER NOT NULL,content_at INTEGER NOT NULL DEFAULT 0,next_retry INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,last_error TEXT,PRIMARY KEY(account_id,playlist_id));
CREATE TABLE IF NOT EXISTS incremental_sessions(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,signature TEXT NOT NULL,state TEXT NOT NULL,started_at INTEGER NOT NULL,finished_at INTEGER);
CREATE TABLE IF NOT EXISTS incremental_tasks(session_id TEXT NOT NULL,playlist_id TEXT NOT NULL,state TEXT NOT NULL,error TEXT,PRIMARY KEY(session_id,playlist_id));
CREATE TABLE IF NOT EXISTS followed_events(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,artist_id TEXT NOT NULL,followed INTEGER NOT NULL,at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS followed_events_account ON followed_events(account_id,at);
`);}
function playlistSignature(p){return hash([p.snapshot_id||p.snapshot||'',p.name||'',p.description||'',p.total??p.tracks?.total??0,p.changeHint||'',p.image||p.images?.[0]?.url||'',p.owner?.id||'']);}
function trackSignature(t){return hash([t.title||t.name,t.albumId||t.album_spotify_id||t.album?.id||'',text(t.album)||t.album_name||'',t.duration_ms||t.duration?.milliseconds||t.duration||0,t.image||t.album?.images?.[0]?.url||'']);}
function plan(db,snapshot,{retryUnavailable=false,deep=false,now=Date.now()}={}){
 const accountId=snapshot.user?.id;if(!accountId)throw Error(rwText("Spotify account unidentified."));
 const previous=db.activeSync(accountId),library=previous?db.followedArtists(accountId):[],oldFollow=new Set(library.filter(a=>a.followed).map(a=>a.spotify_id)),followed=(snapshot.artists||[]).filter(a=>a.followed),currentFollow=new Set(followed.map(a=>a.id));
 const tracks=snapshot.tracks||[],known=new Map(db.all("SELECT spotify_id,name,album_name,album_spotify_id,duration_ms,image FROM tracks WHERE id IN (SELECT 'spotify:'||value FROM json_each(?))",json(tracks.map(t=>t.id))).map(t=>[t.spotify_id,t])),changed=tracks.filter(t=>typeof (t.title||t.name)==='string'&&(t.title||t.name).trim()).filter(t=>!known.has(t.id)||trackSignature({...known.get(t.id),title:t.title||t.name,albumId:t.albumId||t.album_spotify_id||t.album?.id||known.get(t.id).album_spotify_id,album:text(t.album)||t.album_name||known.get(t.id).album_name,duration_ms:t.duration_ms||t.duration?.milliseconds||t.duration||known.get(t.id).duration_ms,image:t.image||t.album?.images?.[0]?.url||known.get(t.id).image})!==trackSignature(known.get(t.id))),playlists=snapshot.playlists||[],check=db.get('SELECT * FROM library_checks WHERE account_id=?',accountId);
 const signature=hash(['per-track-likes-v2',[...currentFollow].sort(),[...(snapshot.likedIds||[])].sort(),(snapshot.albums||[]).map(a=>a.id).sort(),playlists.map(p=>[p.id,playlistSignature(p)]).sort((a,b)=>a[0].localeCompare(b[0]))]);
 return db.transaction(()=>{
  for(const t of tracks.filter(t=>!String(t.title||t.name||'').trim())){const old=db.latestRaw('spotify',t.id,'unavailableLibraryTrack');if(!old||hash(parse(old.payload))!==hash(t))db.raw('spotify',t.id,'unavailableLibraryTrack','spotify:track:'+t.id,t,7*DAY,0);}
  for(const p of playlists){if(db.get('SELECT 1 n FROM playlist_checkpoints WHERE account_id=? AND playlist_id=?',accountId,p.id))continue;const saved=db.get('SELECT MAX(s.finished_at) at,COUNT(*) n FROM playlist_items i JOIN syncs s ON s.id=i.sync_id WHERE i.playlist_id=?',accountId+':'+p.id),ready=!!saved.n||p.loaded&&p.items?.length===0&&!!p.name,existed=!!db.get('SELECT 1 n FROM playlists WHERE account_id=? AND spotify_id=?',accountId,p.id);db.run('INSERT INTO playlist_checkpoints VALUES(?,?,?,?,?,?,?,?,?)',accountId,p.id,ready?playlistSignature(p):null,ready?'ready':existed?'unavailable':'pending',now,saved.at||0,ready||!existed?0:now+DAY,ready||!existed?0:1,ready||!existed?null:rwText("Spotify did not return this playlist on the last check."));}
  const pending=playlists.filter(p=>{const r=db.get('SELECT * FROM playlist_checkpoints WHERE account_id=? AND playlist_id=?',accountId,p.id);return r.state==='unavailable'?(retryUnavailable||r.next_retry<=now):r.signature!==playlistSignature(p)||deep||now-r.content_at>7*DAY;});
  for(const row of db.all("SELECT id FROM incremental_sessions WHERE account_id=? AND signature<>? AND state='running'",accountId,signature)){
   db.run("UPDATE incremental_sessions SET state='interrupted',finished_at=? WHERE id=?",now,row.id);
   db.run("UPDATE syncs SET state='interrupted',finished_at=? WHERE id=?",now,row.id);
  }
  const existing=db.get("SELECT * FROM incremental_sessions WHERE account_id=? AND signature=? AND state='running' ORDER BY started_at DESC LIMIT 1",accountId,signature),headerChanged=!check||check.signature!==signature||previous?.state!=='complete'||oldFollow.size!==currentFollow.size||[...oldFollow].some(id=>!currentFollow.has(id));
  if(!existing&&!headerChanged&&!changed.length&&!pending.length){const summary={unavailableTracks:tracks.filter(t=>!String(t.title||t.name||'').trim()).length,checkedAt:now,changed:false,importedTracks:0,changedPlaylists:0,unavailable:db.get("SELECT COUNT(*) n FROM playlist_checkpoints WHERE account_id=? AND state='unavailable'",accountId).n};db.run('UPDATE library_checks SET checked_at=?,summary=? WHERE account_id=?',now,json(summary),accountId);return {...summary,complete:true,trackIds:[],playlists:[]};}
  let syncId=existing?.id;
  if(!syncId){
   syncId=randomUUID();db.run('INSERT INTO accounts VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name',accountId,snapshot.user.display_name||accountId,now);db.run('INSERT INTO syncs(id,account_id,started_at,state,playlists_total) VALUES(?,?,?,?,?)',syncId,accountId,now,'scanning',pending.length);db.run('INSERT INTO incremental_sessions VALUES(?,?,?,?,?,?)',syncId,accountId,signature,'running',now,null);
   if(previous){db.run("INSERT INTO memberships SELECT account_id,artist_id,relation,context_id,?,? FROM memberships WHERE account_id=? AND sync_id=? AND relation='playlist' AND context_id IN (SELECT value FROM json_each(?))",syncId,now,accountId,previous.id,json(playlists.filter(p=>!pending.some(t=>t.id===p.id)).map(p=>p.id)));for(const p of playlists){if(pending.some(t=>t.id===p.id))continue;const old=db.get('SELECT i.sync_id FROM playlist_items i JOIN syncs s ON s.id=i.sync_id WHERE i.playlist_id=? ORDER BY s.started_at DESC LIMIT 1',accountId+':'+p.id);if(old)db.run('INSERT INTO playlist_items SELECT playlist_id,?,position,track_id FROM playlist_items WHERE playlist_id=? AND sync_id=?',syncId,accountId+':'+p.id,old.sync_id);}}
   for(const input of followed){const a=db.ensureArtist(input);db.membership(accountId,a.id,'followed','',syncId);if(previous&&!oldFollow.has(input.id))db.run('INSERT INTO followed_events VALUES(?,?,?,?,?)',randomUUID(),accountId,a.id,1,now);}
   if(previous)for(const a of library.filter(a=>a.followed&&!currentFollow.has(a.spotify_id)))db.run('INSERT INTO followed_events VALUES(?,?,?,?,?)',randomUUID(),accountId,a.id,0,now);
   for(const [relation,ids] of [['library',tracks.map(t=>t.id)],['liked',snapshot.likedIds||[]]])db.run('INSERT INTO memberships SELECT DISTINCT ?,ta.artist_id,?,CASE WHEN ?=\'liked\' THEN t.id ELSE \'\' END,?,? FROM tracks t JOIN track_artists ta ON ta.track_id=t.id WHERE t.spotify_id IN (SELECT value FROM json_each(?))',accountId,relation,relation,syncId,now,json(ids));
   for(const a of snapshot.albums||[]){const artist=a.artists?.[0]&&db.ensureArtist(a.artists[0]);if(artist)db.membership(accountId,artist.id,'album',a.id,syncId);db.album({spotify_id:a.id,artist_id:artist?.id,name:a.name,release_date:a.release_date,primary_type:a.album_type,image:a.images?.[0]?.url,label:a.label,source:'spotify'});}
   for(const p of playlists)db.playlistHeader(p,accountId);
   for(const p of pending)db.run('INSERT INTO incremental_tasks VALUES(?,?,?,?)',syncId,p.id,'pending',null);
  }
  if(existing)for(const p of pending)db.run("INSERT INTO incremental_tasks VALUES(?,?,'pending',NULL) ON CONFLICT(session_id,playlist_id) DO UPDATE SET state='pending',error=NULL WHERE incremental_tasks.state='unavailable'",syncId,p.id);
  const tasks=db.all("SELECT playlist_id FROM incremental_tasks WHERE session_id=? AND state='pending'",syncId).map(t=>playlists.find(p=>p.id===t.playlist_id)).filter(Boolean),summary={unavailableTracks:tracks.filter(t=>!String(t.title||t.name||'').trim()).length,checkedAt:now,changed:headerChanged||changed.length>0||pending.length>0,importedTracks:changed.length,changedPlaylists:tasks.length,unavailable:db.get("SELECT COUNT(*) n FROM playlist_checkpoints WHERE account_id=? AND state='unavailable'",accountId).n};db.run('INSERT INTO library_checks VALUES(?,?,?,?,?) ON CONFLICT(account_id) DO UPDATE SET signature=excluded.signature,checked_at=excluded.checked_at,session_id=excluded.session_id,summary=excluded.summary',accountId,signature,now,syncId,json(summary));return {...summary,syncId,resumed:!!existing,complete:false,trackIds:changed.map(t=>t.id),playlists:tasks};
 });
}
function imported(db,syncId,p){const s=db.get('SELECT * FROM incremental_sessions WHERE id=?',syncId);if(!s)return;const now=Date.now();db.run("UPDATE incremental_tasks SET state='complete',error=NULL WHERE session_id=? AND playlist_id=?",syncId,p.id);db.run("INSERT INTO playlist_checkpoints VALUES(?,?,?,'ready',?,?,0,0,NULL) ON CONFLICT(account_id,playlist_id) DO UPDATE SET signature=excluded.signature,state='ready',checked_at=excluded.checked_at,content_at=excluded.content_at,next_retry=0,attempts=0,last_error=NULL",s.account_id,p.id,playlistSignature(p),now,now);}
function failed(db,{syncId,playlistId,error}){const s=db.get('SELECT * FROM incremental_sessions WHERE id=?',syncId);if(!s)throw Error(rwText("Check not found."));db.transaction(()=>{const prior=db.get('SELECT i.sync_id FROM playlist_items i JOIN syncs s ON s.id=i.sync_id WHERE i.playlist_id=? AND i.sync_id<>? ORDER BY s.started_at DESC LIMIT 1',s.account_id+':'+playlistId,syncId);if(prior)db.run('INSERT INTO playlist_items SELECT playlist_id,?,position,track_id FROM playlist_items WHERE playlist_id=? AND sync_id=? ON CONFLICT DO NOTHING',syncId,s.account_id+':'+playlistId,prior.sync_id);db.run("UPDATE incremental_tasks SET state='unavailable',error=? WHERE session_id=? AND playlist_id=?",String(error||rwText("Playlist unavailable")).slice(0,300),syncId,playlistId);db.run("UPDATE playlist_checkpoints SET state='unavailable',attempts=attempts+1,last_error=?,checked_at=?,next_retry=? WHERE account_id=? AND playlist_id=?",String(error||rwText("Playlist unavailable")).slice(0,300),Date.now(),Date.now()+DAY,s.account_id,playlistId);});return {ok:true};}
function finish(db,syncId){const session=db.get('SELECT * FROM incremental_sessions WHERE id=?',syncId);if(!session)return db.finishSync(syncId);if(session.state!=='running')throw Error(rwText("Check closed. Refresh the library."));const pending=db.get("SELECT COUNT(*) n FROM incremental_tasks WHERE session_id=? AND state='pending'",syncId).n;if(pending)throw Error(rwText("Check still has pending playlists."));db.transaction(()=>{db.finishSync(syncId);db.run("UPDATE incremental_sessions SET state='complete',finished_at=? WHERE id=?",Date.now(),syncId);});return status(db,session.account_id);}
function status(db,accountId){const row=db.get('SELECT * FROM library_checks WHERE account_id=?',accountId);return {checkedAt:row?.checked_at||null,summary:parse(row?.summary)||{},session:row?.session_id?db.get('SELECT * FROM incremental_sessions WHERE id=?',row.session_id):null,playlists:db.all('SELECT playlist_id,state,checked_at,content_at,next_retry,last_error FROM playlist_checkpoints WHERE account_id=?',accountId),newFollowedThisWeek:require('./insights.cjs').newFollowed(db,accountId).length};}
function preferences(db,accountId,value){if(value){const allowed=['libraryTab','sort','artistFilter','year','letter','metricPeriod','heardPeriod','genre','genreMode','country'],clean={...preferences(db,accountId),...Object.fromEntries(allowed.filter(k=>typeof value[k]==='string'&&value[k].length<=100).map(k=>[k,value[k]]))};if(typeof value.showLiveAlbums==='boolean')clean.showLiveAlbums=value.showLiveAlbums;db.run('INSERT INTO view_preferences VALUES(?,?,?,?)',randomUUID(),accountId,json(clean),Date.now());return clean;}return parse(db.get('SELECT payload FROM view_preferences WHERE account_id=? ORDER BY rowid DESC LIMIT 1',accountId)?.payload)||{};}
function reconcile(db,{accountId,artists,total},providers){
 if(!db.activeSync(accountId))return {needsImport:true};
 const nativeId=require('./identity.cjs').nativeId;
 if(!Array.isArray(artists)||total!==artists.length||artists.some(a=>!nativeId(a?.id)||!a.name))throw Error(rwText("Incomplete artist list."));
 const current=new Map(artists.map(a=>[a.id,a]));
 if(current.size!==total)throw Error(rwText("Repeated artist page."));
 const previous=new Map(db.followedArtists(accountId).map(a=>[a.spotify_id,a]));
 const changes=[];
 for(const [id,a] of current)if(!previous.has(id))changes.push({...a,followed:true});
 for(const [id,a] of previous)if(id&&!current.has(id))changes.push({id,name:a.name,followed:false});
 if(changes.length)db.transaction(()=>{
  for(const a of changes){
   const saved=require('./curation.cjs').following(db,accountId,a,a.followed,!a.followed);
   if(a.followed)providers?.queueArtist(saved,1);
  }
 });
 return {changed:changes.length,total,checkedAt:Date.now()};
}
module.exports={reconcile,preferences,migrate,plan,imported,failed,finish,status,playlistSignature,trackSignature};
