'use strict';
const rwText=typeof RealWaveLanguage==='function'?RealWaveLanguage:require('./language.cjs');

const nativeId=id=>/^[A-Za-z0-9]{22}$/.test(id||'');
const titleKey=name=>String(name||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s*[([][^)\]]*(?:deluxe|remaster|anniversary|expanded|bonus|special edition|re[- ]?edition|reissue)[^)\]]*[)\]]/g,'').replace(/\s*[-–:]\s*(?:\d{4}\s+)?(?:remaster|deluxe|expanded|anniversary).*$/,'').replace(/[^a-z0-9]+/g,' ').trim();
const date=a=>a.chronology_date||a.original_release_date||a.release_date||'';
const editionPenalty=a=>/deluxe|remaster|anniversary|expanded|bonus|re[- ]?edition|reissue/i.test(a.name||'')?1:0;
function isLive(album){
 if(!album)return false;
 if([album.live,album.isLive,album.is_live].some(v=>v===true||v===1||v==='true'))return true;
 const normalize=v=>String(v||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[\u2010-\u2015_\u2212]/g,'-').replace(/\s+/g,' ').trim();
 const types=[album.secondary_types,album.secondaryTypes,album['secondary-types'],album.album_type,album.release_type,album.albumType,album.version,album.release_group?.['secondary-types']];
 if(/\b(live|ao vivo|en vivo|in concert|unplugged)\b/.test(normalize(JSON.stringify(types))))return true;
 const title=normalize(album.name||album.title),words=title.replace(/[-./,:!()[\]{}+@]+/g,' ').replace(/\s+/g,' ').trim();
 if(/\b(ao vivo|en vivo|en directo|en concert|dal vivo|in concerto|in concert|recorded live|unplugged|concert recording|konzertmitschnitt|live (?:at|from|in|on|im|aus|sessions?|recordings?|concert|tour|album|version|acoustic|performance[s]?|sets?|studio|vol|volume|show|festival|broadcast|edition|tracks?|dvd|ep|band|music hall|[0-9]+))\b/.test(words)||/ライブ|ライヴ|现场专辑|現場專輯/.test(title))return true;
 // Treat a separate Live label as a recording type, but preserve ordinary
 // verb phrases. Album flags and track evidence can still supersede them.
 if(/\blive\b/.test(title)){
   const verb=/\b(i|we|they|to|long|let|will|can|must|you|us|who|people|gonna|wanna|still|don t|doesn t|how) live\b|\blive (forever|and let|your|my|our|their|it up|for|fast|to|today|again|here|like|without|with|while|every|a little)\b/.test(words);
   if(!verb||/[(\[]\s*live\b|\blive[!,:]|\blive\b.*\b(19|20)\d{2}\b/.test(title))return true;
 }
 const tracks=album.tracks?.items||album.tracksV2?.items||album.tracks;
 return Array.isArray(tracks)&&tracks.length>=3&&tracks.filter(row=>{
   const t=row?.track||row;
   return t&&isLive({name:t.title||t.name,live:t.live||t.isLive});
 }).length>=tracks.length*.75;
}
function visibleAlbums(albums,showLive){return showLive?albums:albums.filter(a=>!isLive(a));}
function chooseAlbums(albums){const groups=new Map();for(const a of albums){if(!nativeId(a.id))continue;const key=titleKey(a.name),old=groups.get(key);if(!old||editionPenalty(a)<editionPenalty(old)||editionPenalty(a)===editionPenalty(old)&&date(a)<date(old))groups.set(key,a);}return orderAlbums([...groups.values()]);}
function orderAlbums(albums){return [...albums].sort((a,b)=>date(a).localeCompare(date(b))||String(a.name).localeCompare(String(b.name))||String(a.id).localeCompare(String(b.id))).map(a=>({...a,tracks:(a.tracks||[]).map((t,i)=>({...t,_position:i})).sort((a,b)=>(a.disc_number||a.disc||1)-(b.disc_number||b.disc||1)||(a.track_number||a.number||a._position+1)-(b.track_number||b.number||b._position+1)).map(({_position,...t})=>t)}));}
function validate(albums,{chronological=true}={}){if(!Array.isArray(albums)||!albums.length||albums.length>500)throw Error(rwText("No complete catalog available."));for(const a of albums){if(!nativeId(a.id)||!a.tracks?.length||a.total_tracks!==a.tracks.length)throw Error((''+rwText("Missing tracks from")+' ')+(a.name||rwText("an album"))+rwText(". Try loading again."));if(chronological&&!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(date(a)))throw Error((''+rwText("Missing release date for")+' ')+a.name+(' '+rwText("to order the discography.")+''));for(const t of a.tracks){if(!nativeId(t.id)||!Number.isFinite(t.duration_ms||t.duration)||(t.duration_ms||t.duration)<=0)throw Error(rwText("A track has incomplete metadata."));if(t.playable===false||t.is_playable===false)throw Error((''+rwText("Track|1067")+' ')+(t.title||t.name||'')+(' '+rwText("is unavailable on this account.")+''));}}return orderAlbums(albums);}
function progress(albums,heard={}){const unique=new Map(albums.flatMap(a=>a.tracks||[]).map(t=>[t.id,t])),trackProgress={};let durationMs=0,listenedMs=0,steps=0,current=0;for(const [id,t] of unique){const duration=t.duration_ms||t.duration||0,heardMs=Math.max(0,Math.min(duration,Number(heard[id])||0)),complete=duration>0&&heardMs>=duration*.8;trackProgress[id]={durationMs:duration,listenedMs:heardMs,complete};durationMs+=duration;listenedMs+=heardMs;steps+=duration?Math.min(1,heardMs/(duration*.8)):0;if(complete)current++;}const albumProgress=albums.map(a=>({id:a.id,name:a.name,total:a.tracks?.length||0,current:(a.tracks||[]).filter(t=>trackProgress[t.id]?.complete).length,complete:!!a.tracks?.length&&a.tracks.every(t=>trackProgress[t.id]?.complete)}));return {total:unique.size,current,complete:unique.size>0&&current===unique.size,percent:unique.size?Math.round(steps/unique.size*100):0,durationMs,listenedMs,albums:albums.length,completedAlbums:albumProgress.filter(a=>a.complete).length,albumProgress,trackProgress};}
module.exports={isLive,visibleAlbums,nativeId,titleKey,date,chooseAlbums,orderAlbums,validate,progress};
