'use strict';
const rwText=require('../lib/language.cjs');

const {DatabaseSync}=require('node:sqlite');
const {randomUUID,createHash}=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const norm=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim().normalize('NFC');
const json=v=>JSON.stringify(v ?? null),parse=s=>{try{return JSON.parse(s);}catch{return null;}};
const idOf=v=>String(v?.id||v?.uri||(typeof v==='string'?v:'')).split(':').at(-1);
const stamp=()=>Date.now();
const text=v=>typeof v==='string'?v:typeof v==='number'&&Number.isFinite(v)?String(v):v&&typeof v==='object'?text(v.name||v.url||v.uri):null;
const imageUrl=v=>{const s=text(v&&typeof v==='object'?v.url||v.uri:v);return s?s.replace(/^spotify:image:/,'https://i.scdn.co/image/'):null;};
class Database {
  constructor(file){
    if(file!==':memory:')fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
    this.db=new DatabaseSync(file);this.statements=new Map();this.effectiveGenreCache=new Map();
    this.db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS migrations(version INTEGER PRIMARY KEY,applied_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,name TEXT,created_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS artists(id TEXT PRIMARY KEY,name TEXT NOT NULL,name_key TEXT NOT NULL,spotify_id TEXT,mbid TEXT,type TEXT,country TEXT,begin_date TEXT,end_date TEXT,description TEXT,image TEXT,listeners INTEGER,playcount INTEGER,debut_date TEXT,discography_complete INTEGER NOT NULL DEFAULT 0,identity_confidence REAL NOT NULL DEFAULT 0,updated_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS artists_name ON artists(name_key);
      CREATE TABLE IF NOT EXISTS genre_taxonomy(name_key TEXT PRIMARY KEY,name TEXT NOT NULL,source TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS identifiers(source TEXT NOT NULL,value TEXT NOT NULL,artist_id TEXT NOT NULL REFERENCES artists(id),confidence REAL NOT NULL,observed_at INTEGER NOT NULL,PRIMARY KEY(source,value));
      CREATE TABLE IF NOT EXISTS syncs(id TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES accounts(id),started_at INTEGER NOT NULL,finished_at INTEGER,state TEXT NOT NULL,playlists_total INTEGER DEFAULT 0,playlists_done INTEGER DEFAULT 0,error TEXT);
      CREATE TABLE IF NOT EXISTS memberships(account_id TEXT NOT NULL,artist_id TEXT NOT NULL REFERENCES artists(id),relation TEXT NOT NULL,context_id TEXT NOT NULL DEFAULT '',sync_id TEXT NOT NULL REFERENCES syncs(id),observed_at INTEGER NOT NULL,PRIMARY KEY(account_id,artist_id,relation,context_id,sync_id));
      CREATE INDEX IF NOT EXISTS membership_catalog ON memberships(account_id,sync_id,relation,artist_id);
      CREATE INDEX IF NOT EXISTS artists_spotify ON artists(spotify_id);
      CREATE INDEX IF NOT EXISTS membership_lookup ON memberships(account_id,artist_id);
      CREATE INDEX IF NOT EXISTS membership_sync ON memberships(account_id,sync_id,artist_id);
      CREATE TABLE IF NOT EXISTS albums(id TEXT PRIMARY KEY,artist_id TEXT REFERENCES artists(id),spotify_id TEXT,mbid TEXT,name TEXT NOT NULL,name_key TEXT NOT NULL,release_date TEXT,release_precision TEXT,primary_type TEXT,secondary_types TEXT NOT NULL DEFAULT '[]',image TEXT,label TEXT,score REAL,votes INTEGER,source TEXT NOT NULL,source_url TEXT,verified_debut INTEGER DEFAULT 0,updated_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS albums_artist ON albums(artist_id,release_date);
      CREATE TABLE IF NOT EXISTS album_tags(album_id TEXT NOT NULL REFERENCES albums(id),name TEXT NOT NULL,name_key TEXT NOT NULL,source TEXT NOT NULL,raw_id TEXT NOT NULL REFERENCES source_records(id),PRIMARY KEY(album_id,name_key,raw_id));
      CREATE TABLE IF NOT EXISTS tracks(id TEXT PRIMARY KEY,spotify_id TEXT,name TEXT NOT NULL,name_key TEXT NOT NULL,artist_name TEXT,album_name TEXT,album_spotify_id TEXT,release_year INTEGER,duration_ms INTEGER,isrc TEXT,image TEXT,listeners INTEGER,playcount INTEGER,popularity_rank INTEGER,source TEXT NOT NULL,source_url TEXT,updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS track_artists(track_id TEXT NOT NULL REFERENCES tracks(id),artist_id TEXT NOT NULL REFERENCES artists(id),PRIMARY KEY(track_id,artist_id));
      CREATE TABLE IF NOT EXISTS playlists(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,name TEXT NOT NULL,description TEXT,image TEXT,spotify_id TEXT,owner_id TEXT,updated_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS playlist_items(playlist_id TEXT NOT NULL REFERENCES playlists(id),sync_id TEXT NOT NULL REFERENCES syncs(id),position INTEGER NOT NULL,track_id TEXT NOT NULL REFERENCES tracks(id),PRIMARY KEY(playlist_id,sync_id,position));
      CREATE INDEX IF NOT EXISTS track_artist_lookup ON track_artists(artist_id,track_id);
      CREATE INDEX IF NOT EXISTS playlist_tracks ON playlist_items(playlist_id,track_id);
      CREATE TABLE IF NOT EXISTS source_records(id TEXT PRIMARY KEY,source TEXT NOT NULL,entity_id TEXT NOT NULL,kind TEXT NOT NULL,url TEXT NOT NULL,payload TEXT NOT NULL,bytes INTEGER NOT NULL,content_hash TEXT NOT NULL,confidence REAL NOT NULL,fetched_at INTEGER NOT NULL,expires_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS source_capacity ON source_records(source,expires_at,bytes);
      CREATE INDEX IF NOT EXISTS membership_seed ON memberships(artist_id);
      CREATE INDEX IF NOT EXISTS source_lookup ON source_records(source,entity_id,kind,fetched_at);
      CREATE INDEX IF NOT EXISTS source_time ON source_records(fetched_at);
      CREATE INDEX IF NOT EXISTS source_entity ON source_records(entity_id,source,kind,fetched_at);
      CREATE TABLE IF NOT EXISTS artist_genres(artist_id TEXT NOT NULL REFERENCES artists(id),name TEXT NOT NULL,name_key TEXT NOT NULL,kind TEXT NOT NULL,source TEXT NOT NULL,weight REAL NOT NULL,raw_id TEXT NOT NULL REFERENCES source_records(id),confidence REAL NOT NULL,PRIMARY KEY(artist_id,name_key,raw_id));
      CREATE TABLE IF NOT EXISTS similarities(artist_id TEXT NOT NULL REFERENCES artists(id),target_id TEXT NOT NULL REFERENCES artists(id),source TEXT NOT NULL,weight REAL NOT NULL,raw_id TEXT NOT NULL REFERENCES source_records(id),PRIMARY KEY(artist_id,target_id,raw_id));
      CREATE INDEX IF NOT EXISTS similarities_target ON similarities(target_id,artist_id);
      CREATE TABLE IF NOT EXISTS artist_links(artist_id TEXT NOT NULL,relation TEXT NOT NULL,target TEXT NOT NULL,details TEXT NOT NULL,raw_id TEXT NOT NULL REFERENCES source_records(id),PRIMARY KEY(artist_id,relation,target,raw_id));
      CREATE TABLE IF NOT EXISTS identity_candidates(id TEXT PRIMARY KEY,artist_id TEXT NOT NULL,source TEXT NOT NULL,candidates TEXT NOT NULL,reason TEXT NOT NULL,observed_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS listening_events(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,track_id TEXT NOT NULL,artist_ids TEXT NOT NULL,started_at INTEGER NOT NULL,listened_ms INTEGER NOT NULL,source TEXT NOT NULL,confidence TEXT NOT NULL,observed_at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS listens_account ON listening_events(account_id,started_at);
      CREATE TABLE IF NOT EXISTS listening_observations(event_id TEXT NOT NULL,listened_ms INTEGER NOT NULL,observed_at INTEGER NOT NULL,PRIMARY KEY(event_id,listened_ms));
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,dedupe_key TEXT NOT NULL UNIQUE,source TEXT NOT NULL,kind TEXT NOT NULL,entity_id TEXT NOT NULL,payload TEXT NOT NULL,status TEXT NOT NULL,priority INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,run_after INTEGER NOT NULL,created_at INTEGER NOT NULL,finished_at INTEGER,last_error TEXT);
      CREATE INDEX IF NOT EXISTS jobs_open ON jobs(source,kind,entity_id,payload) WHERE status IN ('pending','running','retry','waiting_key');
      CREATE INDEX IF NOT EXISTS jobs_order ON jobs(source,priority,created_at) WHERE status IN ('pending','retry') AND attempts<6;
      CREATE INDEX IF NOT EXISTS jobs_ready ON jobs(source,status,run_after,priority);
      CREATE TABLE IF NOT EXISTS job_events(id TEXT PRIMARY KEY,job_id TEXT NOT NULL,event TEXT NOT NULL,details TEXT,at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS provider_state(source TEXT PRIMARY KEY,pause_until INTEGER NOT NULL DEFAULT 0,last_started INTEGER NOT NULL DEFAULT 0,last_success INTEGER,last_error TEXT,state TEXT NOT NULL DEFAULT 'ready');
      CREATE TABLE IF NOT EXISTS recommendation_runs(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,algorithm_version TEXT NOT NULL,created_at INTEGER NOT NULL,expires_at INTEGER NOT NULL,payload TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS runs_account ON recommendation_runs(account_id,created_at);
      INSERT INTO migrations(version,applied_at) VALUES(1,${stamp()}) ON CONFLICT(version) DO NOTHING;
    `);
    if(!this.get('SELECT version FROM migrations WHERE version=2'))this.transaction(()=>{this.run("UPDATE artist_genres SET kind='unverified_tag' WHERE source='spotify' AND raw_id IN (SELECT id FROM source_records WHERE source='spotify' AND COALESCE(json_extract(payload,'$._nativeVerified'),0)<>1)");this.run('INSERT INTO migrations VALUES(2,?)',stamp());});
    require('./preferences.cjs').migrate(this);require('./exploration.cjs').migrate(this);require('./listening-library.cjs').migrate(this);require('./experience.cjs').migrate(this);require('./curation.cjs').migrate(this);require('./library.cjs').migrate(this);require('./insights.cjs').migrate(this);
  }
  effectiveGenres(index,accountId){if(!accountId)return index;const revision=this.get('SELECT MAX(rowid) n FROM artist_overrides WHERE account_id=?',accountId).n||0,old=this.effectiveGenreCache.get(accountId);if(old?.index===index&&old.revision===revision)return old.result;const result=new Map(index);for(const r of this.all('SELECT o.* FROM artist_overrides o WHERE account_id=? AND rowid=(SELECT MAX(rowid) FROM artist_overrides n WHERE n.account_id=o.account_id AND n.artist_id=o.artist_id)',accountId))result.set(r.artist_id,(parse(r.genres)||[]).map(name=>({artist_id:r.artist_id,name,name_key:norm(name),weight:1,sources:1,manual:true})));this.effectiveGenreCache.set(accountId,{index,revision,result});return result;}
  statement(sql){if(!this.statements.has(sql))this.statements.set(sql,this.db.prepare(sql));return this.statements.get(sql);}
  run(sql,...args){return this.statement(sql).run(...args);}
  get(sql,...args){return this.statement(sql).get(...args);}
  all(sql,...args){return this.statement(sql).all(...args);}
  transaction(fn){this.db.exec('BEGIN IMMEDIATE');try{const value=fn();this.db.exec('COMMIT');return value;}catch(e){this.db.exec('ROLLBACK');throw e;}}
  artistByIdentifier(source,value){return this.get('SELECT a.* FROM artists a JOIN identifiers i ON i.artist_id=a.id WHERE i.source=? AND i.value=?',source,String(value));}
  ensureArtist(input={},source='spotify'){
    const spotifyId=input.spotify_id || (source==='spotify'?idOf(input):null),mbid=input.mbid || null;
    let old=(spotifyId&&this.artistByIdentifier('spotify',spotifyId)) || (mbid&&this.artistByIdentifier('musicbrainz',mbid));
    const externalId=input.external_id;
    if(!old&&externalId)old=this.artistByIdentifier(source,externalId);
    const id=old?.id || (spotifyId?'spotify:'+spotifyId:mbid?'musicbrainz:'+mbid:source+':'+createHash('sha256').update(norm(input.name)+'|'+(externalId||'')).digest('hex').slice(0,24));
    if(!input.name&&!old)throw Error(rwText("Missing artist name."));
    const name=input.name||old.name,image=imageUrl(input.images?.[0]) || imageUrl(input.image) || old?.image || null;
    this.run(`INSERT INTO artists(id,name,name_key,spotify_id,mbid,image,updated_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,name_key=excluded.name_key,spotify_id=COALESCE(artists.spotify_id,excluded.spotify_id),mbid=COALESCE(artists.mbid,excluded.mbid),image=COALESCE(excluded.image,artists.image),updated_at=excluded.updated_at`,id,name,norm(name),spotifyId||null,mbid,image,stamp());
    if(spotifyId)this.identifier(id,'spotify',spotifyId,1);
    if(mbid)this.identifier(id,'musicbrainz',mbid,input.confidence || old?.identity_confidence || .85);
    if(externalId)this.identifier(id,source,externalId,input.confidence || .8);
    return this.get('SELECT * FROM artists WHERE id=?',id);
  }
  identifier(artistId,source,value,confidence){
    const previous=this.artistByIdentifier(source,value);
    if(previous&&previous.id!==artistId){this.identityIssue(artistId,source,[{id:previous.id,value}],rwText("Identifier already assigned. No automatic merge."));return false;}
    this.run('INSERT INTO identifiers(source,value,artist_id,confidence,observed_at) VALUES(?,?,?,?,?) ON CONFLICT(source,value) DO UPDATE SET confidence=MAX(identifiers.confidence,excluded.confidence),observed_at=excluded.observed_at',source,String(value),artistId,confidence,stamp());return true;
  }
  identityIssue(artistId,source,candidates,reason){this.run('INSERT INTO identity_candidates VALUES(?,?,?,?,?,?)',randomUUID(),artistId,source,json(candidates),reason,stamp());}
  raw(source,entityId,kind,url,payload,ttl,confidence=1){
    if(kind==='artist'||kind==='genre')this.genreCache=null;
    const id=randomUUID(),text=json(payload),now=stamp();
    this.run('INSERT INTO source_records VALUES(?,?,?,?,?,?,?,?,?,?,?)',id,source,entityId,kind,url,text,Buffer.byteLength(text),createHash('sha256').update(text).digest('hex'),confidence,now,now+ttl);return id;
  }
  latestRaw(source,entityId,kind){return this.get('SELECT * FROM source_records WHERE source=? AND entity_id=? AND kind=? ORDER BY fetched_at DESC,rowid DESC LIMIT 1',source,entityId,kind);}
  genreIndex(accountId){const revision=this.get('SELECT MAX(rowid) n FROM artist_genres').n||0;if(this.genreCache?.revision===revision)return this.effectiveGenres(this.genreCache.map,accountId);
    const map=this.genreRows();this.genreCache={revision,map};return this.effectiveGenres(map,accountId);
  }
  genreRows(ids){
    const rows=this.all(`SELECT g.artist_id,g.name,g.name_key,MAX(g.weight*g.confidence) weight,COUNT(DISTINCT g.source) sources FROM artist_genres g JOIN source_records r ON r.id=g.raw_id WHERE ${ids?'g.artist_id IN (SELECT value FROM json_each(?)) AND ':''}g.kind='genre' AND r.id=(SELECT r2.id FROM source_records r2 WHERE r2.source=r.source AND r2.entity_id=r.entity_id AND r2.kind=r.kind ORDER BY r2.fetched_at DESC,r2.rowid DESC LIMIT 1) GROUP BY g.artist_id,g.name_key ORDER BY sources DESC,weight DESC,g.name`,...(ids?[json(ids)]:[])),map=new Map();
    for(const r of rows){if(!map.has(r.artist_id))map.set(r.artist_id,[]);map.get(r.artist_id).push(r);}
    return map;
  }
  genres(artistId,accountId){return this.genreIndex(accountId).get(artistId)||[];}
  addGenres(artistId,values,source,rawId,confidence=.85,kind='genre'){
    this.genreCache=null;
    for(const item of values || []){const name=typeof item==='string'?item:item.name,key=norm(name);if(!key||key.length>90)continue;this.run('INSERT INTO artist_genres VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(artist_id,name_key,raw_id) DO NOTHING',artistId,String(name).toLowerCase(),key,kind,source,Number(item.count || item.weight || 1),rawId,confidence);}
  }
  album(input){
    input={...input,name:text(input.name),release_date:text(input.release_date)?.replace(/^(\d{4}-\d{2}-\d{2})T.*$/,'$1'),image:imageUrl(input.image),label:text(input.label)};
    const id=input.id || (input.spotify_id?'spotify:'+input.spotify_id:input.mbid?'musicbrainz:'+input.mbid:input.source+':'+createHash('sha256').update(input.artist_id+'|'+norm(input.name)).digest('hex').slice(0,24));
    const known=this.get('SELECT * FROM albums WHERE id=?',id);
    this.run(`INSERT INTO albums(id,artist_id,spotify_id,mbid,name,name_key,release_date,release_precision,primary_type,secondary_types,image,label,score,votes,source,source_url,verified_debut,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET spotify_id=COALESCE(excluded.spotify_id,albums.spotify_id),mbid=COALESCE(excluded.mbid,albums.mbid),release_date=COALESCE(excluded.release_date,albums.release_date),image=COALESCE(excluded.image,albums.image),label=COALESCE(excluded.label,albums.label),score=COALESCE(excluded.score,albums.score),votes=COALESCE(excluded.votes,albums.votes),updated_at=excluded.updated_at`,id,input.artist_id||known?.artist_id||null,input.spotify_id||null,input.mbid||null,input.name,norm(input.name),input.release_date||null,input.release_date?.length===10?'day':input.release_date?.length===7?'month':'year',input.primary_type||'album',json(input.secondary_types||[]),input.image||null,input.label||null,input.score??null,input.votes??null,input.source,input.source_url||null,input.verified_debut?1:0,stamp());return id;
  }
  track(input,artists=[]){
    const rawAlbum=input.album;input={...input,album:text(rawAlbum),album_name:text(input.album_name),albumId:input.albumId||input.album_spotify_id||(rawAlbum&&typeof rawAlbum==='object'?rawAlbum.id:null),artist:text(input.artist)||input.artists?.map(a=>text(a.name)).filter(Boolean).join(', '),image:imageUrl(input.image)||imageUrl(rawAlbum?.images?.[0]),duration:typeof input.duration==='number'?input.duration:input.duration?.totalMilliseconds||input.duration?.milliseconds||input.duration_ms||null};
    const spotifyId=input.spotify_id || (input.source==='spotify'?idOf(input):null),name=input.title || input.name;
    if(!name)return null;
    const id=spotifyId?'spotify:'+spotifyId:input.id || input.source+':'+createHash('sha256').update(norm(input.artist || input.artist_name)+'|'+norm(name)).digest('hex').slice(0,24);
    const previous=this.get('SELECT * FROM tracks WHERE id=?',id);
    this.run(`INSERT INTO tracks(id,spotify_id,name,name_key,artist_name,album_name,album_spotify_id,release_year,duration_ms,isrc,image,listeners,playcount,popularity_rank,source,source_url,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,artist_name=COALESCE(excluded.artist_name,tracks.artist_name),album_name=COALESCE(excluded.album_name,tracks.album_name),album_spotify_id=COALESCE(excluded.album_spotify_id,tracks.album_spotify_id),release_year=COALESCE(excluded.release_year,tracks.release_year),duration_ms=COALESCE(excluded.duration_ms,tracks.duration_ms),isrc=COALESCE(excluded.isrc,tracks.isrc),image=COALESCE(excluded.image,tracks.image),listeners=COALESCE(excluded.listeners,tracks.listeners),playcount=COALESCE(excluded.playcount,tracks.playcount),popularity_rank=COALESCE(excluded.popularity_rank,tracks.popularity_rank),updated_at=excluded.updated_at`,id,spotifyId||null,name,norm(name),input.artist || input.artist_name || artists.map(a=>a.name).join(', ') || previous?.artist_name || null,input.album || input.album_name || null,input.albumId||input.album_spotify_id||null,input.year||null,input.duration||input.duration_ms||null,input.isrc||null,input.image||null,input.listeners??null,input.playcount??null,input.rank??null,input.source || 'spotify',input.source_url||null,stamp());
    for(const a of artists){const artist=a.id?.includes(':')?a:this.ensureArtist(a,input.source==='spotify'?'spotify':input.source);this.run('INSERT INTO track_artists VALUES(?,?) ON CONFLICT DO NOTHING',id,artist.id);}
    return id;
  }
  startSync(snapshot){
    const user=snapshot.user;if(!user?.id)throw Error(rwText("Spotify account unidentified."));
    return this.transaction(()=>{
      const now=stamp(),syncId=randomUUID();this.run("UPDATE syncs SET state='interrupted',finished_at=?,error='New sync started. Previous data preserved.' WHERE account_id=? AND state='scanning'",now,user.id);this.run('INSERT INTO accounts VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name',user.id,user.display_name||user.id,now);
      this.run('INSERT INTO syncs(id,account_id,started_at,state,playlists_total) VALUES(?,?,?,?,?)',syncId,user.id,now,'scanning',snapshot.playlists?.length||0);
      const artists=Array.isArray(snapshot.artists)?snapshot.artists:Object.values(snapshot.artists||{});
      for(const input of artists){const a=this.ensureArtist(input);if(input.followed)this.membership(user.id,a.id,'followed','',syncId);}
      for(const t of snapshot.tracks || [])this.importTrack(t,user.id,syncId,snapshot.likedIds?.includes(t.id)?'liked':'library');
      for(const a of snapshot.albums || []){const artist=a.artists?.[0]&&this.ensureArtist(a.artists[0]);if(artist)this.membership(user.id,artist.id,'album',a.id,syncId);this.album({spotify_id:a.id,artist_id:artist?.id,name:a.name,release_date:a.release_date,primary_type:a.album_type,image:a.images?.[0]?.url,label:a.label,source:'spotify'});}
      for(const p of snapshot.playlists || [])this.playlistHeader(p,user.id);
      return {syncId,accountId:user.id};
    });
  }
  membership(accountId,artistId,relation,context,syncId){this.run('INSERT INTO memberships VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING',accountId,artistId,relation,context||'',syncId,stamp());}
  importTracks(syncId,tracks,likedIds=[]){
    const sync=this.get('SELECT * FROM syncs WHERE id=?',syncId);if(!sync||sync.state!=='scanning')throw Error(rwText("Sync is not open."));
    if(!Array.isArray(tracks)||tracks.length>500)throw Error(rwText("Invalid track batch."));
    const liked=new Set(likedIds);
    return this.transaction(()=>{for(const t of tracks)this.importTrack(t,sync.account_id,syncId,liked.has(t.id)?'liked':'library');return {tracks:tracks.length};});
  }
  importTrack(t,accountId,syncId,relation,context=''){
    const artists=(t.artists||[]).filter(a=>a.id&&a.name).map(a=>this.ensureArtist(a));
    const id=this.track({...t,source:'spotify'},artists);
    for(const a of artists)this.membership(accountId,a.id,relation,relation==='liked'?id:context,syncId);return id;
  }
  playlistHeader(p,accountId){p={...p,name:text(p.name)||'',description:text(p.description)||'',image:imageUrl(p.image)||imageUrl(p.images?.[0])};const id=accountId+':'+p.id;this.run('INSERT INTO playlists VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,description=excluded.description,image=excluded.image,owner_id=COALESCE(excluded.owner_id,playlists.owner_id),updated_at=excluded.updated_at',id,accountId,p.name,p.description||'',p.image||p.images?.[0]?.url||null,p.id,p.owner?.id||null,stamp());return id;}
  importPlaylist(syncId,p,tracks){
    const sync=this.get('SELECT * FROM syncs WHERE id=?',syncId);if(!sync||sync.state!=='scanning')throw Error(rwText("Sync is not open."));
    return this.transaction(()=>{const id=this.playlistHeader(p,sync.account_id);
      tracks.forEach((t,position)=>{const track=this.importTrack(t,sync.account_id,syncId,'playlist',p.id);if(track)this.run('INSERT INTO playlist_items VALUES(?,?,?,?) ON CONFLICT DO NOTHING',id,syncId,position,track);});
      require('./library.cjs').imported(this,syncId,p);this.run('UPDATE syncs SET playlists_done=playlists_done+1 WHERE id=?',syncId);return {tracks:tracks.length};});
  }
  finishSync(syncId,error){this.run('UPDATE syncs SET state=?,finished_at=?,error=? WHERE id=?',error?'partial':'complete',stamp(),error||null,syncId);return this.get('SELECT * FROM syncs WHERE id=?',syncId);}
  activeSync(accountId){
    // Serve the last complete import until the pending playlists have been checked.
    return this.get("SELECT * FROM syncs WHERE account_id=? ORDER BY (state='complete') DESC,started_at DESC,rowid DESC LIMIT 1",accountId);
  }
  libraryRevision(accountId){
    const sync=this.activeSync(accountId);
    return [sync?.id,sync?.state,this.get('SELECT MAX(rowid) n FROM following_observations WHERE account_id=?',accountId).n,
      this.get('SELECT MAX(rowid) n FROM artist_overrides WHERE account_id=?',accountId).n].join(':');
  }
  overlayRevision(accountId){
    return this.libraryRevision(accountId)+':'+(this.get('SELECT MAX(fetched_at) n FROM source_records').n||0);
  }
  libraryArtists(accountId){
    const sync=this.activeSync(accountId);if(!sync)return [];
    return this.all(`SELECT a.*,COALESCE((SELECT f.followed FROM following_observations f
      WHERE f.account_id=? AND f.artist_id=a.id AND f.at>=? ORDER BY f.rowid DESC LIMIT 1),m.followed) followed
      FROM (SELECT artist_id,MAX(relation='followed') followed FROM memberships WHERE account_id=? AND sync_id=? GROUP BY artist_id) m
      JOIN artists a ON a.id=m.artist_id ORDER BY a.name COLLATE NOCASE`,accountId,sync.started_at,accountId,sync.id);
  }
  followedArtists(accountId){
    const sync=this.activeSync(accountId);if(!sync)return [];
    return this.all(`SELECT a.id,a.name,a.name_key,a.spotify_id,a.mbid,a.country,a.image,a.listeners,a.debut_date,a.discography_complete,a.identity_confidence,a.updated_at,1 followed
      FROM memberships m JOIN artists a ON m.artist_id=a.id
      WHERE m.account_id=? AND m.sync_id=? AND m.relation='followed' AND m.context_id=''
      AND COALESCE((SELECT f.followed FROM following_observations f WHERE f.account_id=m.account_id AND f.artist_id=m.artist_id AND f.at>=? ORDER BY f.rowid DESC LIMIT 1),1)=1
      ORDER BY a.name COLLATE NOCASE`,accountId,sync.id,sync.started_at);
  }
  overlay(accountId){const index=this.genreIndex(accountId),manual=new Set(this.all('SELECT DISTINCT artist_id FROM artist_overrides WHERE account_id=?',accountId).map(r=>r.artist_id));return Object.fromEntries(this.libraryArtists(accountId).filter(a=>a.spotify_id).map(a=>[a.spotify_id,{id:a.id,name:a.name,mbid:a.mbid,image:a.image,genres:(index.get(a.id)||[]).map(g=>g.name),genreOverride:manual.has(a.id),listeners:a.listeners,country:require('./discovery.cjs').countryName(a.country),followed:!!a.followed}]));}
  followsArtist(account,id){
    const sync=this.activeSync(account);
    if(!sync)return false;
    const row=this.get(`SELECT COALESCE((SELECT f.followed FROM following_observations f
        WHERE f.account_id=? AND f.artist_id=? AND f.at>=? ORDER BY f.rowid DESC LIMIT 1),
        MAX(relation='followed')) AS followed
      FROM memberships INDEXED BY membership_sync
      WHERE account_id=? AND sync_id=? AND artist_id=? GROUP BY artist_id`,
      account,id,sync.started_at,account,sync.id,id);
    return !!row?.followed;
  }
  artist(id,accountId){
    const a=this.get('SELECT * FROM artists WHERE id=?',id)||
      this.get('SELECT * FROM artists WHERE spotify_id=? LIMIT 1',id)||
      this.get('SELECT * FROM artists WHERE mbid=? LIMIT 1',id);
    if(!a)return null;
    const override=accountId&&this.get('SELECT genres FROM artist_overrides WHERE account_id=? AND artist_id=? ORDER BY rowid DESC LIMIT 1',accountId,a.id);
    const genres=override?(parse(override.genres)||[]).map(name=>({artist_id:a.id,name,name_key:norm(name),weight:1,sources:1,manual:true})):
      (this.genreRows([a.id]).get(a.id)||[]);
    return {...a,followed:accountId?this.followsArtist(accountId,a.id):undefined,genres,genreOverride:!!override,identifiers:this.all('SELECT source,value,confidence FROM identifiers WHERE artist_id=?',a.id),sources:this.all('SELECT source,kind,url,confidence,MAX(fetched_at) fetchedAt FROM source_records WHERE entity_id=? GROUP BY source,kind',a.id),similar:this.all('SELECT a.*,MAX(s.weight) similarity FROM similarities s JOIN artists a ON a.id=s.target_id WHERE s.artist_id=? GROUP BY a.id ORDER BY similarity DESC LIMIT 20',a.id),albums:this.all('SELECT * FROM albums WHERE artist_id=? ORDER BY release_date DESC',a.id),topTracks:this.all('SELECT t.* FROM tracks t JOIN track_artists ta ON ta.track_id=t.id WHERE ta.artist_id=? AND t.popularity_rank IS NOT NULL ORDER BY t.popularity_rank LIMIT 3',a.id)};}
  enqueue(source,kind,entityId,payload={},priority=10,period=30*86400000){
    if(['listenbrainz','labs'].includes(source)){
      const pending=this.get("SELECT id,priority FROM jobs WHERE source=? AND kind=? AND entity_id=? AND payload=? AND status IN ('pending','running','retry','waiting_key') LIMIT 1",source,kind,entityId,json(payload));
      if(pending){
        if(priority<pending.priority)this.run('UPDATE jobs SET priority=? WHERE id=?',priority,pending.id);
        return;
      }
    }
    const bucket=Math.floor(stamp()/period),key=[source,kind,entityId,bucket,payload.offset??''].join('|'),id=randomUUID();this.run('INSERT INTO jobs(id,dedupe_key,source,kind,entity_id,payload,status,priority,run_after,created_at) VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(dedupe_key) DO UPDATE SET priority=MIN(jobs.priority,excluded.priority) WHERE jobs.priority>excluded.priority AND jobs.status IN (\'pending\',\'retry\',\'waiting_key\')',id,key,source,kind,entityId,json(payload),'pending',priority,stamp(),stamp());}
  logJob(id,event,details){this.run('INSERT INTO job_events VALUES(?,?,?,?,?)',randomUUID(),id,event,details||null,stamp());}
  history(event){
    if(!event.accountId||!event.trackId||!Number.isFinite(event.listenedMs)||event.listenedMs<1000||event.listenedMs>24*3600000||event.startedAt>stamp()+60000)throw Error(rwText("Invalid listening event."));
    const artists=(event.artists||[]).filter(a=>a.id&&a.name).map(a=>this.ensureArtist(a));
    if(event.track?.name)this.track({...event.track,id:event.trackId,title:event.track.name,album:event.track.album?.name,albumId:event.track.album?.id,duration:event.track.duration_ms,source:'spotify'},artists);
    const id=event.id||randomUUID();this.run('INSERT INTO listening_observations VALUES(?,?,?) ON CONFLICT DO NOTHING',id,Math.round(event.listenedMs),stamp());
    this.run('INSERT INTO listening_events VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET listened_ms=MAX(listening_events.listened_ms,excluded.listened_ms),observed_at=excluded.observed_at',id,event.accountId,event.trackId,json(artists.map(a=>a.id)),event.startedAt,Math.round(event.listenedMs),event.source||'realwave',event.confidence||'observed',stamp());
  }
  stats(accountId){
    const sync=this.activeSync(accountId),key=this.libraryRevision(accountId);
    this.summaryCache??=new Map();
    let summary=this.summaryCache.get(accountId);
    if(!summary||summary.key!==key||stamp()-summary.at>120000){
      const members=this.all('SELECT DISTINCT artist_id FROM memberships WHERE account_id=? AND sync_id=?',accountId,sync?.id||'');
      const index=this.genreIndex(accountId);
      summary={key,at:stamp(),artists:members.length,followed:this.followedArtists(accountId).length,enriched:members.filter(a=>index.has(a.artist_id)&&index.get(a.artist_id).length).length};
      this.summaryCache.set(accountId,summary);
    }
    return {artists:summary.artists,followed:summary.followed,enriched:summary.enriched,playlists:this.get('SELECT COUNT(*) n FROM playlists WHERE account_id=?',accountId).n,albums:this.get('SELECT COUNT(*) n FROM albums').n,tracks:this.get('SELECT COUNT(*) n FROM tracks').n,listens:this.get('SELECT COUNT(*) n FROM listening_events WHERE account_id=?',accountId).n,jobs:this.all("SELECT source,status,COUNT(*) count FROM jobs WHERE source IN ('musicbrainz','audiodb','listenbrainz','labs') GROUP BY source,status"),providers:this.all("SELECT * FROM provider_state WHERE source IN ('musicbrainz','audiodb','listenbrainz','labs')"),sync,libraryRevision:this.libraryRevision(accountId),revision:this.overlayRevision(accountId),ambiguous:this.get('SELECT COUNT(DISTINCT artist_id) n FROM identity_candidates').n};}
  close(){this.db.close();}
}
module.exports={Database,norm,json,parse,idOf,text,imageUrl};
