'use strict';
const rwText=require('../lib/language.cjs');

const {randomUUID}=require('node:crypto'),{parse,json}=require('./database.cjs');
const VERSION='playlist-intent-verified-2';
function migrate(db){db.db.exec(`
 CREATE TABLE IF NOT EXISTS playlist_briefs(seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,account_id TEXT NOT NULL,playlist_id TEXT NOT NULL,description TEXT NOT NULL,at INTEGER NOT NULL);
 CREATE INDEX IF NOT EXISTS playlist_brief_latest ON playlist_briefs(account_id,playlist_id,seq DESC);
 CREATE TABLE IF NOT EXISTS curator_section_publications(id TEXT PRIMARY KEY,account_id TEXT NOT NULL,cycle_id TEXT NOT NULL,section TEXT NOT NULL,entity_id TEXT NOT NULL,created_at INTEGER NOT NULL,payload TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS curator_section_latest ON curator_section_publications(account_id,cycle_id,section,entity_id,created_at DESC);
 `);}
function owned(db,account,pid){return db.get('SELECT * FROM playlists WHERE account_id=? AND owner_id=? AND (id=? OR spotify_id=?)',account,account,pid,pid);}
function brief(db,account,pid){return db.get('SELECT * FROM playlist_briefs WHERE account_id=? AND playlist_id=? ORDER BY seq DESC LIMIT 1',account,pid)||null;}
function briefs(db,account){return db.all('SELECT b.* FROM playlist_briefs b WHERE b.account_id=? AND b.seq=(SELECT MAX(seq) FROM playlist_briefs WHERE account_id=b.account_id AND playlist_id=b.playlist_id) AND EXISTS(SELECT 1 FROM playlists p WHERE p.account_id=b.account_id AND p.owner_id=b.account_id AND (p.spotify_id=b.playlist_id OR p.id=b.playlist_id))',account);}
function saveBrief(db,account,pid,description,now=Date.now()){
 const p=owned(db,account,pid);if(!p)throw Error(rwText("Only playlists you created support instructions."));if(typeof description!=='string'||description.length>3000)throw Error(rwText("Enter up to 3,000 characters."));const id=p.spotify_id||p.id,value=description.trim(),old=brief(db,account,id);if(old?.description===value)return old;
 db.run('INSERT INTO playlist_briefs(id,account_id,playlist_id,description,at) VALUES(?,?,?,?,?)',randomUUID(),account,id,value,now);return brief(db,account,id);
}
function approved(items,review,limit=3){
 if(!review)return [];const accepted=new Set((review.picks||[]).map(p=>p.id)),eligible=items.filter(a=>accepted.has(a.id));return require('./curator-v11.cjs').blend(eligible,review,{limit});
}
function root(db,account){return db.get('SELECT p.* FROM curator_publications p WHERE account_id=? AND NOT EXISTS(SELECT 1 FROM curator_cycle_events e WHERE e.cycle_id=p.cycle_id) ORDER BY created_at DESC LIMIT 1',account);}
function revision(db,account,cycle){
 const s=db.get("SELECT MAX(rowid) n FROM curator_section_publications WHERE account_id=? AND cycle_id=? AND section<>'playlist'",account,cycle)?.n;
 return s?':section'+s:'';
}
function playlistRevision(db,account){
 const latest=db.get(`SELECT
   (SELECT MAX(rowid) FROM curator_results WHERE account_id=? AND kind='playlist') review,
   (SELECT MAX(seq) FROM playlist_briefs WHERE account_id=?) brief,
   (SELECT MAX(rowid) FROM curator_activity WHERE account_id=? AND kind='playlist_add') added`,account,account,account);
 return ['recordings-v2',latest.review,latest.brief,latest.added,db.activeSync(account)?.id].join(':');
}
// A playlist has its own review lifetime. Changing discovery weights or waiting
// for an unrelated section must not hide decisions about unchanged playlists.
function playlistGroups(db,account,local=[],only=null,{allowDescribed=false}={}){
 const lists=only?[owned(db,account,only)].filter(Boolean):db.all('SELECT * FROM playlists WHERE account_id=? AND owner_id=? ORDER BY updated_at DESC,id',account,account);
 const edition=require('./renewal.cjs').latest(db,account)?.created_at||0;
 const pref=require('./preferences.cjs').read(db,account);
 const policy={mix:pref.mix,references:!!pref.referenceArtistIds?.length};
 const fallback=new Map(local.map(group=>[group.playlist.id,group])),out=[];
 const {signature}=require('./playlist-intent.cjs'),{recordingKey}=require('./recommend.cjs');
 for(const p of lists){
   const pid=p.spotify_id||p.id,b=brief(db,account,pid),seed=fallback.get(pid);
   const row=db.get("SELECT task_id,payload FROM curator_results WHERE account_id=? AND kind='playlist' AND entity_id=? AND created_at>=? ORDER BY created_at DESC,rowid DESC LIMIT 1",account,pid,edition);
   if(!row&&!seed)continue;
   const review=parse(row?.payload),current=signature(db,account,pid);
   const matches=review?.reviewVersion===VERSION&&review.signature===current&&(review.briefId||'')===(b?.id||'')&&
     (!(p.description||b?.description)||review.independentlyReviewed)&&(!b?.description||review.evidenceVersion==='playlist-sources-1');
   let group;
   if(matches){
     // Use the IDs actually approved at review time. The ranking may since have changed.
     const input=parse(db.get('SELECT payload FROM curator_inputs WHERE task_id=?',row.task_id)?.payload);
     const candidates=new Map((input?.candidates||[]).map(c=>[c.id,c]));
     const items=[];
     for(const pick of review.picks||[]){
       const t=db.get('SELECT * FROM tracks WHERE id=?',pick.id);
       if(!t||!candidates.has(t.id))continue;
       const native=parse(db.get('SELECT payload FROM track_resolutions WHERE source_id=? ORDER BY rowid DESC LIMIT 1',t.id)?.payload);
       items.push({...t,...native,id:t.id,genres:candidates.get(t.id).genres||[],referenceScores:candidates.get(t.id).referenceScores,artistIds:db.all('SELECT artist_id FROM track_artists WHERE track_id=?',t.id).map(a=>a.artist_id)});
     }
     group={intent:review.intent,genres:[],tracks:require('./selection.cjs').select(approved(items,review,items.length),policy,3),reviewed:true,signature:current};
   }else if(seed&&!seed.reviewed&&!b?.description&&(!p.description||allowDescribed)&&(!seed.signature||seed.signature===current)){
     group={...seed,reviewed:false};
   }
   if(!group?.tracks?.length)continue;
   const used=new Set(db.all("SELECT entity_id FROM curator_activity WHERE account_id=? AND kind='playlist_add' AND context_id=?",account,pid).map(r=>r.entity_id));
   const tracks=group.tracks.map(t=>require('./curation.cjs').withRecording(db,t)).filter(t=>{
     const keys=[t.id,t.spotify_id,recordingKey(t)].filter(Boolean);
     if(keys.some(k=>used.has(k)))return false;
     keys.forEach(k=>used.add(k));return true;
   });
   if(tracks.length)out.push({...group,playlist:{id:pid,name:p.name,image:p.image},tracks});
 }
 return out;
}
function compose(db,account,feed){
 if(!feed)return feed;
 const cycle=feed.id,radar=parse(db.get("SELECT payload FROM curator_section_publications WHERE account_id=? AND cycle_id=? AND section='radar' AND entity_id='' ORDER BY rowid DESC LIMIT 1",account,cycle)?.payload);
 const out={...feed,id:cycle+revision(db,account,cycle),playlists:playlistGroups(db,account,(feed.playlists||[]).filter(g=>g.reviewed===false))};
 if(radar){out.globalRadar=radar.items;out.radarState=radar.items.length?'ready':'empty';}
 return out;
}
function playlistPending(db,account,pid){const row=db.get("SELECT e.status FROM curator_tasks t JOIN curator_events e ON e.seq=(SELECT MAX(seq) FROM curator_events WHERE task_id=t.id) WHERE t.account_id=? AND t.kind='playlist' AND t.entity_id=? ORDER BY t.rowid DESC LIMIT 1",account,pid);return !!row&&['queued','running','retry'].includes(row.status);}
function queuePlaylist(curator,account,pid,cycle){const db=curator.db,b=brief(db,account,pid),original=db.get("SELECT r.task_id,r.payload FROM curator_results r JOIN curator_tasks t ON t.id=r.task_id WHERE r.account_id=? AND r.kind='playlist' AND r.entity_id=? AND t.cycle_id=? ORDER BY r.created_at DESC LIMIT 1",account,pid,cycle),review=parse(original?.payload),signature=require('./playlist-intent.cjs').signature(db,account,pid);if((!b?.description||review?.evidenceVersion==='playlist-sources-1')&&review?.signature===signature&&review?.reviewVersion===VERSION&&(review.briefId||'')===(b?.id||''))return original.task_id;const id=curator.queue(account,'playlist',pid,null,20,[VERSION,cycle,b?.id||'',signature,b?.description?'playlist-sources-1':''].join(':'));for(const old of db.all("SELECT t.id FROM curator_tasks t JOIN curator_events e ON e.seq=(SELECT MAX(seq) FROM curator_events WHERE task_id=t.id) WHERE t.account_id=? AND t.kind='playlist' AND t.entity_id=? AND t.cycle_id IS NULL AND t.id<>? AND e.status IN ('queued','retry')",account,pid,id))curator.event(old.id,'cancelled',{reason:rwText("Newer instructions superseded this review.")});return id;}
function ensure(curator,account){const p=root(curator.db,account);if(!p||!curator.enabled(account))return;
 // Playlist repairs are separate from regional Radar research.
 for(const p2 of curator.db.all('SELECT id,spotify_id FROM playlists WHERE account_id=? AND owner_id=?',account,account))queuePlaylist(curator,account,p2.spotify_id||p2.id,p.cycle_id);
}
function publishPlaylist(curator,task,value,input){if(task.cycle_id||!input.publicationCycle)return;const db=curator.db,p=owned(db,task.account_id,task.entity_id);if(!p)return;const b=brief(db,task.account_id,task.entity_id);if((b?.id||'')!==(value.briefId||'')||value.signature!==require('./playlist-intent.cjs').signature(db,task.account_id,task.entity_id))return;
 const group=playlistGroups(db,task.account_id,[],task.entity_id)[0]||null;
 db.run('INSERT INTO curator_section_publications VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',task.id,task.account_id,input.publicationCycle,'playlist',task.entity_id,curator.now(),json({briefId:b?.id||'',signature:value.signature,group}));
 if(group?.tracks?.length)require('./curation.cjs').remember(db,task.account_id,task.id,'playlist:'+task.entity_id,group.tracks,'track',curator.now());
}
function publishRadar(curator,account){require('./radar-carousel.cjs').publish(curator,account);const db=curator.db,p=root(db,account);if(!p||parse(p.payload).globalRadar?.length||parse(p.payload).radarVersion===require('./radar-carousel.cjs').VERSION||require('./radar-carousel.cjs').tasks(db,account,p.cycle_id).length)return;const prior=db.get("SELECT * FROM curator_section_publications WHERE account_id=? AND cycle_id=? AND section='radar' ORDER BY rowid DESC LIMIT 1",account,p.cycle_id);if(parse(prior?.payload)?.items?.length)return;
 const task=db.get("SELECT t.*,e.status FROM curator_tasks t JOIN curator_events e ON e.seq=(SELECT MAX(seq) FROM curator_events WHERE task_id=t.id) WHERE t.account_id=? AND t.cycle_id=? AND t.kind='radar' AND t.entity_id IN ('awards','award-records') ORDER BY t.rowid DESC LIMIT 1",account,p.cycle_id);if(!task||task.status!=='complete'||prior?.id===task.id)return;
 const pending=db.get("SELECT COUNT(*) n FROM curator_album_leads l LEFT JOIN release_resolutions r ON r.album_id=l.album_id WHERE l.account_id=? AND l.cycle_id=? AND l.section='radar' AND r.album_id IS NULL",account,p.cycle_id).n;if(pending)return;
 const items=[],artists=new Set(),regions=new Map();for(const a of curator.leadAlbums(account,'radar',p.cycle_id)){const id=a.artist?.spotify_id||a.artist_id;if(artists.has(id)||(regions.get(a.region)||0)>=3)continue;artists.add(id);regions.set(a.region,(regions.get(a.region)||0)+1);items.push(a);if(items.length===6)break;}
 db.run('INSERT INTO curator_section_publications VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',task.id,account,p.cycle_id,'radar','',curator.now(),json({items}));require('./curation.cjs').remember(db,account,task.id,'globalRadar',items,'album',curator.now());
}
module.exports={VERSION,playlistGroups,playlistRevision,migrate,owned,brief,briefs,saveBrief,approved,root,revision,compose,queuePlaylist,playlistPending,ensure,publishPlaylist,publishRadar};
