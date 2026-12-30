'use strict';
const rwText=typeof RealWaveLanguage==='function'?RealWaveLanguage:require('../../lib/language.cjs');


// This adapter only calls the APIs already present in Spotify's desktop renderer.
// It never reads credentials, forwards tokens, or calls the public Web API.
const ListeningPlan = require('../../lib/listening-plan.cjs');
const installedQueries = {};
const DAY = 86400000;
const idOf = value => String(value?.id || value?.uri || (typeof value==='string'?value:'')).split(':').at(-1);
const uriOf = (value, type) => value?.uri || (value?.id ? `spotify:${type}:${value.id}` : '');
const itemsOf = value => Array.isArray(value) ? value : value?.items || value?.itemsV2 || [];
const unwrap = value => value?.item?.data || value?.item || value?.data || value;
const trackOf = row => unwrap(unwrap(row)?.track || row);
function libraryPage(page) {
  if(!Array.isArray(page)&&!Array.isArray(page?.items)&&!Array.isArray(page?.itemsV2))
    throw Error(rwText("Unrecognized library format. Previous data preserved."));
  return itemsOf(page);
}
const imagesOf = value => itemsOf(value?.sources || value?.items || value).map(x => ({url:String(x.url || x.uri || '').replace(/^spotify:image:/,'https://i.scdn.co/image/'), width:x.width, height:x.height})).filter(x => /^https:\/\//.test(x.url || ''));
// Match the desktop settings: decoder support alone does not imply account access.
async function nativeQualityFormats(q) {
  if (!q?.getFormats || !q.maxSupportedQuality?.getValue) throw Error(rwText("Spotify has yet to provide available quality options. Try again shortly."));
  const maximum = await q.maxSupportedQuality.getValue();
  const ceiling = ({0:3,1:4,2:5})[maximum];
  if (ceiling === undefined) throw Error(rwText("Unable to check Spotify’s quality limit."));
  return (await q.getFormats() || []).filter(f => f?.supported && Number.isInteger(f.quality) && f.quality >= 0 && f.quality <= ceiling);
}
async function confirmNativeSetting(setting, requested) {
  let actual;
  for (let attempt=0; attempt<5; attempt++) {
    if (attempt) await new Promise(resolve=>setTimeout(resolve,150));
    actual=await setting.getValue();
    if (actual===requested) return actual;
  }
  throw Error(rwText("Spotify kept the previous setting. Try again."));
}
function artistObject(value) {
  const a = unwrap(value) || {}, uri = uriOf(a, 'artist');
  const result = {id:idOf(a), uri, type:'artist', name:a.profile?.name || a.name || '', images:imagesOf(a.visuals?.avatarImage || a.images)};
  const genres = a.genres || a.profile?.genres;
  if (Array.isArray(genres)) result.genres = genres.map(x => typeof x === 'string' ? x : x.name).filter(Boolean);
  const bio = a.profile?.biography?.text || a.biography?.text;
  if (bio) result.biography = String(bio).replace(/<\/(?:p|div)>|<br\s*\/?>/gi,'\n\n').replace(/<[^>]*>/g, '').trim();
  return result;
}
function albumObject(value) {
  const a = unwrap(value) || {}, artists = itemsOf(a.artists).length ? itemsOf(a.artists) : a.artist ? [a.artist] : [];
  const rawDate = a.date?.isoString || a.release_date || a.releaseDate?.isoString || a.releaseDate || (a.date?.year ? String(a.date.year) : '');
  const result = {id:idOf(a), uri:uriOf(a,'album'), type:'album', name:a.name || '', artists:artists.map(artistObject), images:imagesOf(a.coverArt || a.images), release_date:typeof rawDate === 'string' ? rawDate.replace(/^(\d{4}-\d{2}-\d{2})T.*$/,'$1') : '', album_type:a.type?.toLowerCase?.() || a.album_type || 'album', total_tracks:a.tracksV2?.totalCount ?? a.tracks?.totalCount ?? a.total_tracks ?? a.totalTracks};
  if (ListeningPlan.isLive(a)) result.live=true;
  if (a.secondary_types||a.secondaryTypes) result.secondary_types=a.secondary_types||a.secondaryTypes;
  if (a.label) result.label = typeof a.label === 'string' ? a.label : a.label.name;
  const credits = [...itemsOf(a.copyrights),...itemsOf(a.copyright),a.copyright];
  const lines = credits.flatMap(c=>[typeof c==='string'?c:c?.text,c?.copyright,c?.phonographicCopyright])
    .filter(t=>typeof t==='string'&&t.trim());
  if(lines.length) result.copyrights = [...new Set(lines)].map(text=>({text}));
  if (a.external_ids) result.external_ids = a.external_ids;
  return result;
}
function trackObject(value, album) {
  const t = unwrap(value) || {}, m=t.metadata || {}, a = t.albumOfTrack || t.album || album || (m.album_uri?{uri:m.album_uri,name:m.album_title,images:[{url:m.image_url || m.image_large_url}]}:null);
  const artists = itemsOf(t.artists).length?itemsOf(t.artists):Object.keys(m).filter(k=>/^artist_name(?::\d+)?$/.test(k)).sort().map(k=>({name:m[k],uri:m[k.replace('artist_name','artist_uri')]}));
  const result = {id:idOf(t), uri:uriOf(t,'track'), type:'track', name:t.name || t.title || m.title || '', artists:artists.map(artistObject), album:a ? albumObject(a) : undefined, duration_ms:t.duration_ms ?? t.duration?.totalMilliseconds ?? t.duration?.milliseconds ?? Number(m.duration || 0), disc_number:t.discNumber ?? t.disc_number, track_number:t.trackNumber ?? t.track_number, explicit:t.contentRating?.label === 'EXPLICIT' || !!(t.isExplicit ?? t.explicit), is_playable:t.playability?.playable ?? t.isPlayable ?? t.is_playable ?? true};
  if (t.external_ids) result.external_ids = t.external_ids;
  return result;
}
function playlistObject(value, user) {
  const p = unwrap(value) || {}, owner = p.owner || {};
  return {id:idOf(p), uri:uriOf(p,'playlist'), name:p.name || '', description:p.description || '', images:imagesOf(p.images), owner:{id:owner.id || owner.username || idOf(owner.uri) || (p.isOwnedBySelf ? user?.id : ''), display_name:owner.displayName || owner.name || owner.display_name || ''}, collaborative:!!p.canAdd && !p.isOwnedBySelf, public:p.permissions ? !p.permissions.isPrivate : p.public, tracks:{total:p.totalLength ?? p.total_tracks ?? 0}, snapshot_id:p.revision || p.snapshot_id, changeHint:p.duration?.totalMilliseconds??p.duration?.milliseconds??p.duration??'', canAdd:p.canAdd ?? p.canAddTo, nativeOwned:!!p.isOwnedBySelf};
}
class MemoryCache {
  constructor(){this.entries=new Map();this.stats={hits:0,misses:0,writes:0};}
  get(key,{stale=false}={}){const e=this.entries.get(key);if(e&&(stale||e.expires>Date.now())){this.stats.hits++;return {found:true,...e};}this.stats.misses++;return {found:false};}
  put(key,value,ttl=DAY){this.entries.set(key,{key,value,at:Date.now(),expires:Date.now()+ttl});this.stats.writes++;return value;}
}
function createTransport(sp, {cache, getData, notify, now=Date.now}) {
  let retryAt=getData().nativeApiStatus?.retryAt || 0;
  const queues={catalog:Promise.resolve(),scan:Promise.resolve()};
  const pending=new Map(), artistResults=new Map();
  function need(object, name){if(typeof object?.[name]!=='function')throw Error(`${rwText("This Spotify version does not expose")} ${name}.`);return object[name].bind(object);}
  async function request(label, fn, ttl=7*DAY, force=false) {
    const key='native:'+label, cached=cache.get(key);
    if (!force && cached.found) return cached.value;
    // Library scans have a separate queue. Spotify playback and catalog reads are interactive.
    const scan=/^library\/|[?&]rw(?:Scan|Sync)=/.test(label);
    if (pending.has(key)) return pending.get(key);
    if (retryAt>now()) throw Object.assign(Error(rwText("Spotify paused requests. Your local library remains available.")),{status:429,retryAt});
    const lane=scan?'scan':'catalog';
    const work=queues[lane].then(async()=>{
      if(retryAt>now())throw Object.assign(Error(rwText("Spotify paused requests.")),{status:429,retryAt});
      try {
        // A native callback that never settles must not block the whole queue.
        let timer,result;
        try{result=await Promise.race([fn(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(rwText("Request timed out."))),25000);})]);}
        finally{clearTimeout(timer);}
        if(result?.error || result?.code>=400)throw Object.assign(Error(rwText("Spotify declined this request.")),{status:result.code || result.error?.status});
        getData().audit.push({time:now(),endpoint:label,status:200});
        if(!ttl||/[?&](rwSync|rwScan|refresh)=/.test(label))return result;
        return cache.put(key,result,ttl);
      }catch(e){
        const status=Number(e.status || e.statusCode || e.code)||0;
        if(status===429){const seconds=Number(e.retryAfter || e.headers?.['retry-after']);retryAt=now()+(seconds>0?seconds*1000:15*60000);getData().nativeApiStatus={retryAt,serverDeadlineKnown:seconds>0};notify({type:'progress',message:rwText("Spotify requests paused · local library available")});}
        getData().audit.push({time:now(),endpoint:label,status});
        throw Object.assign(Error(status===429?rwText("Spotify requested a pause."):`${rwText("Unable to load")} ${label.split('?')[0]}.`),{status,retryAt:status===429?retryAt:undefined});
      }
    });
    queues[lane]=work.catch(()=>{});pending.set(key,work);
    work.then(()=>pending.delete(key),()=>pending.delete(key));
    return work;
  }
  async function graphql(names, variables) {
    const definitions=sp.GraphQL?.Definitions;
    const name=names.find(n=>definitions?.[n]);
    // This query is present in the installed search route, which may not be loaded yet.
    // Its identifier comes from Spotify 1.2.66.447's own bundled JavaScript.
    const discographyBundled=sp.Platform?.version==='1.2.66.447'&&names.includes('queryArtistDiscographyAlbums')?{name:'queryArtistDiscographyAlbums',operation:'query',sha256Hash:'5e07d323febb57b4a56a42abbf781490e58764aa45feb6e3dc0591564fc56599'}:null;
    const bundled=sp.Platform?.version==='1.2.66.447' && names.includes('searchDesktop') ? {name:'searchDesktop',operation:'query',sha256Hash:'d9f785900f0710b31c07818d617f4f7600c1e21217e80f5b043d1e78d74e6026'} : null;
    const fallback=names.find(n=>installedQueries[n]);
    const definition=definitions?.[name] || (fallback && {name:fallback,operation:'query',sha256Hash:installedQueries[fallback]}) || discographyBundled || bundled;
    if(!definition)throw Error(rwText("This request is unavailable in your Spotify version."));
    const requestGraph=sp.GraphQL?.Request?need(sp.GraphQL,'Request'):need(sp.Platform,'GraphQLLoader');
    const result=await requestGraph(definition,variables);
    if(result?.errors?.length)throw Error(rwText("Spotify supplied no metadata."));
    return result?.data || result;
  }
  async function artist(id) {
    if(artistResults.has(id))return artistResults.get(id);
    const data=await graphql(['queryArtistOverview'],{uri:'spotify:artist:'+id,locale:rwText.locale});
    const a=data.artistUnion || data.artist;
    if(!a?.uri || !a.profile)throw Error(rwText("Artist profile unavailable."));
    artistResults.set(id,a);return a;
  }
  async function api(path, options={}) {
    const url=new URL(path,'https://realwave.local'), p=url.pathname, q=url.searchParams, method=options.method || 'GET', body=options.body || {}, platform=sp.Platform || {};
    if(p==='/me/player')return playerState();
    if(p==='/me/player/queue') {
      const list=[...(sp.Queue?.queued || []),...(sp.Queue?.nextTracks || [])];
      return {queue:list.map(x=>trackObject(x.contextTrack || x)).filter(x=>x.id)};
    }
    if(p==='/me/library'&&method==='PUT') {await need(platform.LibraryAPI,'add')({uris:q.get('uris').split(',')});return {ok:true};}
    if(p==='/me/playlists'&&method==='POST') {
      const permission=platform.PlaylistPermissionsAPI;
      need(permission,'setBasePermission');need(platform.PlaylistAPI,'getMetadata');
      const uri=await need(platform.RootlistAPI,'createPlaylist')(body.name);
      if(!/^spotify:playlist:[A-Za-z0-9]{22}$/.test(uri || ''))throw Error(rwText("Spotify did not confirm playlist creation."));
      // No public fallback: confirm privacy before any tracks are added.
      await permission.setBasePermission(uri,'BLOCKED');
      if(body.description)await need(platform.PlaylistAPI,'updateDetails')(uri,{description:body.description});
      const metadata=await platform.PlaylistAPI.getMetadata(uri);
      if(!metadata.permissions?.isPrivate)throw Error(rwText("Spotify created the playlist without confirming its privacy. No tracks were added."));
      return playlistObject(metadata,getData().user);
    }
    const playlistMatch=p.match(/^\/playlists\/([A-Za-z0-9]{22})(\/items)?$/);
    if(playlistMatch && method!=='GET') {
      const uri='spotify:playlist:'+playlistMatch[1], playlist=platform.PlaylistAPI;
      if(method==='POST'&&playlistMatch[2]){await need(playlist,'add')(uri,body.uris,{after:'end'});return {};}
      if(method==='PUT'&&!playlistMatch[2]){await need(playlist,'updateDetails')(uri,{name:body.name,description:body.description});return {};}
      throw Error(rwText("Reordering requires API validation for this Spotify version."));
    }
    if(method!=='GET')throw Error(rwText("Unsupported native operation."));
    return request(path,async()=>{
      const offset=Number(q.get('offset')||0),limit=Number(q.get('limit')||100);
      if(p==='/me') {
        const state=platform.UserAPI?.getUser ? await platform.UserAPI.getUser() : await platform.UserAPI?.getState?.();
        const u=state?.user || state?.currentUser || state || platform.initialUser || {username:platform.username};
        const id=u?.username || u?.id || idOf(u?.uri);
        if(!id)throw Error(rwText("Unable to identify the active Spotify account."));
        return {id,display_name:u.displayName || u.display_name || u.name || id};
      }
      if(p==='/me/tracks') {
        const r=await need(platform.LibraryAPI,'getTracks')({offset,limit});
        return paged(r,offset,limit,libraryPage(r).map(t=>{const item=trackOf(t);if(!item?.uri&&!item?.id)throw Error(rwText("Incomplete library track."));return {track:trackObject(item),added_at:t.addedAt};}),path);
      }
      if(p==='/me/playlists') {
        const r=await need(platform.RootlistAPI,'getContents')({offset,limit,flatten:true,decorateImagesAndOwner:true});
        return paged(r,offset,limit,libraryPage(r).map(unwrap).filter(x=>x?.type==='playlist'||x?.uri?.startsWith('spotify:playlist:')).map(x=>playlistObject(x,getData().user)),path);
      }
      if(playlistMatch) {
        const uri='spotify:playlist:'+playlistMatch[1];
        if(!playlistMatch[2])return playlistObject(await need(platform.PlaylistAPI,'getMetadata')(uri),getData().user);
        const r=await need(platform.PlaylistAPI,'getContents')(uri,{offset,limit});
        return paged(r,offset,limit,libraryPage(r).filter(t=>trackOf(t)?.uri?.startsWith('spotify:track:')).map(t=>({track:trackObject(trackOf(t)),added_at:t.addedAt,uid:t.uid})),path);
      }
      const artistMatch=p.match(/^\/artists\/([A-Za-z0-9]{22})(\/albums)?$/);
      if(artistMatch){const a=await artist(artistMatch[1]);if(!artistMatch[2])return artistObject(a);return {items:artistAlbums(a),next:null};}
      const albumMatch=p.match(/^\/albums\/([A-Za-z0-9]{22})(\/tracks)?$/);
      if(albumMatch){
        const data=await graphql(['getAlbum','queryAlbumTracks'],{uri:'spotify:album:'+albumMatch[1],offset,limit});
        const a=data.albumUnion || data.album;
        if(!a?.uri)throw Error(rwText("Album unavailable."));
        const tracks=a.tracksV2 || a.tracks, result=paged(tracks,offset,limit,itemsOf(tracks).map(x=>trackObject(x.track || x,a)),`/albums/${albumMatch[1]}/tracks?offset=${offset}&limit=${limit}`);
        return albumMatch[2]?result:{...albumObject(a),tracks:result};
      }
      if(p.startsWith('/tracks/')) {
        const data=await graphql(['getTrack','queryTrack'],{uri:'spotify:track:'+p.split('/')[2]});
        const t=data.trackUnion || data.track;
        if(!t?.uri)throw Error(rwText("Track unavailable."));
        return trackObject(t);
      }
      if(p==='/search') {
        const type=q.get('type') || 'track';
        const data=await graphql(['searchDesktop','searchTracks','searchModalResults'],{searchTerm:q.get('q'),offset,limit,numberOfTopResults:5,includeAudiobooks:false,includeAuthors:false,includeArtistHasConcertsField:false,includePreReleases:false});
        const result=data.searchV2 || data.search || data, section=result[type==='track'?'tracksV2':type==='artist'?'artists':'albumsV2'] || result[type+'s'] || {items:(result.topResultsV2?.itemsV2 || []).filter(x=>unwrap(x)?.__typename?.toLowerCase()===type),totalCount:0};
        if(!section)throw Error(rwText("Search returned the wrong item type."));
        const normalize=type==='track'?trackObject:type==='artist'?artistObject:albumObject;
        return {[type+'s']:{items:itemsOf(section).map(x=>normalize(unwrap(x))),total:section.totalCount || 0,offset,limit}};
      }
      throw Error(rwText("Native integration does not provide this feature."));
    },/^\/me\//.test(p)?60000:7*DAY,!!options.force);
  }
  function paged(r,offset,limit,items,path){
    const count=r?.totalLength ?? r?.totalItemCount ?? r?.totalCount ?? r?.total ?? offset+items.length;
    const received=itemsOf(r).length;
    if(!received&&offset<count)throw Error(rwText("Incomplete library page."));
    const url=new URL(path,'https://realwave.local');url.searchParams.set('offset',String(offset+received));
    return {items,total:count,offset,limit,next:offset+received<count?url.pathname+url.search:null};
  }
  function artistAlbums(a) {
    const releases=[];
    for(const name of ['albums','singles','compilations'])for(const group of itemsOf(a.discography?.[name])){
      const values=group.releases?itemsOf(group.releases):[group];releases.push(...values.map(x=>({...x,album_type:name==='singles'?'single':'album',realwaveCategory:name})));
    }
    return [...new Map(releases.map(x=>{const a={...albumObject(x),album_type:x.album_type,realwaveCategory:x.realwaveCategory};return [a.id,a];})).values()].filter(a=>a.id);
  }
  function playerState() {
    const p=sp.Player, d=p?.data, item=d?.item, m=item?.metadata || {};
    if(!item?.uri)return null;
    const artists=Object.keys(m).filter(k=>/^artist_name(?::\d+)?$/.test(k)).sort().map(k=>({name:m[k],uri:m[k.replace('artist_name','artist_uri')],id:idOf(m[k.replace('artist_name','artist_uri')])}));
    const image=m.image_xlarge_url || m.image_large_url || m.image_url || '';
    const uri=d.context?.uri||d.contextUri||d.context_uri||sp.Platform?.PlayerAPI?._state?.context?.uri;
    const playlistId=/^spotify:(?:user:[^:]+:)?playlist:([A-Za-z0-9]{22})$/.exec(uri||'')?.[1];
    const position=d.index?.track??d.index?.itemIndex??d.trackIndex;
    const playlist=playlistId?{id:playlistId,name:d.context?.metadata?.context_description||d.context?.metadata?.name||'',uid:item.uid||'',position:Number.isInteger(position)&&position>=0?position:null}:null;
    return {is_playing:!!p.isPlaying(),progress_ms:Math.max(0,p.getProgress?.()||0),shuffle_state:!!p.getShuffle?.(),repeat_state:['off','context','track'][p.getRepeat?.()||0]||'off',context_uri:uri,playlist,device:{id:'spotify-native',name:rwText("Spotify on this computer"),type:'Computer',is_active:true,volume_percent:Math.round((p.getVolume?.()??.7)*100)},item:{id:idOf(item.uri),uri:item.uri,name:m.title || m.name || '',duration_ms:p.getDuration?.()||0,artists,album:{id:idOf(m.album_uri),name:m.album_title || '',release_date:d.context?.metadata?.releaseDate||'',images:image?[{url:image.replace(/^spotify:image:/,'https://i.scdn.co/image/')}]:[]}}};
  }
  async function all(path){const out=[];let next=path;const seen=new Set();while(next){if(seen.has(next)||seen.size>=200)throw Error(rwText("Incomplete pages. Previously loaded data preserved."));seen.add(next);const r=await api(next);out.push(...(r.items||[]));next=r.next;}return out;}
  async function artistDiscography(id){return request('discography-albums-v1:'+id,async()=>{const a=await artist(id),initial=a.discography?.albums;let groups=itemsOf(initial),total=initial?.totalCount;if(total!==undefined&&groups.length===total)return {artist:artistObject(a),albums:artistAlbums({discography:{albums:{items:groups}}}),complete:true};groups=[];for(let offset=0;offset<5000;offset+=50){const result=await graphql(['queryArtistDiscographyAlbums'],{uri:'spotify:artist:'+id,offset,limit:50,order:'DATE_ASC'}),section=result.artistUnion?.discography?.albums;if(!section)throw Error(rwText("Discography unavailable."));const batch=itemsOf(section);total=section.totalCount??total;groups.push(...batch);if(total!==undefined?groups.length>=total:batch.length<50)return {artist:artistObject(a),albums:artistAlbums({discography:{albums:{items:groups}}}),complete:true};if(!batch.length)throw Error(rwText("Incomplete discography."));}throw Error(rwText("Discography exceeded the reading limit."));});}
  async function artistView(id){return request('artist-view-source-v3:'+id,async()=>{const a=await artist(id),releases=artistAlbums(a),spotifyArtist=artistObject(a);return {artist:{...spotifyArtist},spotifyArtist,albums:releases.filter(x=>x.realwaveCategory==='albums'),singles:releases.filter(x=>x.realwaveCategory==='singles'),topTracks:itemsOf(a.discography?.topTracks).map(x=>trackObject(x.track||x)).slice(0,3),recommendationTracks:itemsOf(a.discography?.topTracks).map(x=>trackObject(x.track||x)),similarArtists:itemsOf(a.relatedContent?.relatedArtists).map(artistObject).filter(x=>x.id),fetchedAt:now()};});}
  return {api,all,request,need,cache,artistView,artistDiscography,loadToken:()=>sp.Platform?.UserAPI ? {scope:''}:null,status:()=>({blocked:retryAt>now(),retryAt:retryAt || null}),playerState};
}

function createBridge(sp, {Service, seed={}, restored, persist=()=>{}, incremental=false, now=Date.now}={}) {
  const {_metadata:seedMetadata,...initial}=structuredClone(restored?.data || seed);
  let data={schema:2,tracks:{},likedIds:[],artists:{},albums:[],playlists:[],collections:[],folders:[],topArtists:[],topTracks:[],recent:[],audit:[],operations:[],...initial};
  const fillMissing=(value,known)=>{for(const [k,v] of Object.entries(known || {}))if((value[k]==null || value[k]==='' || k==='duration'&&value[k]===0) && v!=null && v!=='')value[k]=v;return value;};
  for(const [id,t] of Object.entries(data.tracks))fillMissing(t,seed.tracks?.[id]);
  for(const a of data.albums)fillMissing(a,seed.albums?.find(x=>x.id===a.id));
  const listeners=new Set(), cache=new MemoryCache();
  for(const e of restored?.cache || seed._metadata || [])cache.entries.set(e.key,e);
  function notify(event){for(const fn of listeners)fn(event);}
  let saving=Promise.resolve(),saveTimer=null,dirty=false;
  let generation=0;
  function scheduleSave(){
    dirty=true;generation++;
    if(saveTimer==null)saveTimer=setTimeout(flush,8000);
  }
  function flush(){
    if(saveTimer!=null){clearTimeout(saveTimer);saveTimer=null;}
    if(!dirty)return saving;
    dirty=false;
    saving=saving.then(async()=>{
      const revision=generation;
      const entries=[...cache.entries.values()].filter(e=>!e.key.startsWith('native:')||e.expires>now()&&!/[?&](rwSync|rwScan|refresh)=/.test(e.key));
      const snapshot={data,cache:entries};
      // The installed store encodes small immutable blocks. Custom persistence
      // callbacks still receive an independent snapshot as before.
      if(incremental)await persist(snapshot,()=>revision===generation);
      else await persist(structuredClone(snapshot));
    }).catch(()=>{
      dirty=true;
      notify({type:'error',message:rwText("Unable to save cache. Export a backup before closing.")});
    });
    return saving;
  }
  let notifyQueued=false;
  const store={notifiesState:true,get data(){return data;},save(){
    scheduleSave();
    if(!notifyQueued){
      notifyQueued=true;
      queueMicrotask(()=>{notifyQueued=false;notify({type:'state'});});
    }
  }};
  const transport=createTransport(sp,{cache,getData:()=>data,notify,now});
  const service=new Service(store,transport,notify);
  const merge=service.merge.bind(service);
  service.merge=(raw,album)=>{const known=data.tracks[idOf(raw)],id=merge(raw,album);if(id&&known)fillMissing(data.tracks[id],known);for(const a of raw.artists||[]){const artistId=idOf(a);if(artistId&&!data.artists[artistId])data.artists[artistId]={...a,id:artistId};}return id;};
  async function readLibrary(filter){
    const entries=[],seen=new Set();
    let total;
    for(let page=0;page<200;page++){
      const offset=entries.length;
      const result=await transport.request('library/'+(filter!=null?'followed':'contents')+'?offset='+offset,
        ()=>sp.Platform.LibraryAPI.getContents({...(filter!=null?{filters:[filter]}:{}),offset,limit:200}),0,true);
      const count=result?.totalLength??result?.totalItemCount??result?.totalCount??result?.total;
      const batch=libraryPage(result).map(unwrap);
      if(!Number.isInteger(count)||count<0||total!=null&&count!==total||offset+batch.length>count||
        (!batch.length&&offset<count)||result.offset!=null&&result.offset!==offset)break;
      total=count;
      for(const item of batch){
        if(filter!=null&&(!item?.uri?.startsWith('spotify:artist:')||seen.has(item.uri)))throw Error(rwText("Spotify returned a partial artist list."));
        seen.add(item?.uri);entries.push(item);
      }
      if(entries.length===total)return entries;
    }
    throw Error(rwText("Incomplete Spotify data. Previous library preserved."));
  }
  async function readFollowed(all){
    const filter=sp.Platform.LibraryAPI?.getContentsPrimaryFilterId?.('artist');
    const rows=filter==null?(all||await readLibrary()):await readLibrary(filter);
    const artists=rows.filter(x=>x?.uri?.startsWith('spotify:artist:')).map(artistObject);
    if(artists.some(a=>!a.name||!/^[a-zA-Z0-9]{22}$/.test(a.id))||new Set(artists.map(a=>a.id)).size!==artists.length)
      throw Error(rwText("Incomplete artist data. Previous library preserved."));
    const previous=Object.values(data.artists).filter(a=>a.followed).map(a=>a.id);
    if(!artists.length&&previous.length)throw Error(rwText("Spotify returned an empty list. Waiting to retry."));
    const ids=new Set(artists.map(a=>a.id));
    if(previous.length!==ids.size||previous.some(id=>!ids.has(id))){
      data.operations.push({at:now(),action:'followed-before-sync',artistIds:previous});
      for(const id of previous)if(!ids.has(id))data.artists[id].followed=false;
      for(const a of artists){
        const known=data.artists[a.id];
        if(!a.images.length&&known?.images?.length)a.images=known.images;
        data.artists[a.id]={...known,...a,followed:true};
      }
      service.checkpoint();
    }
    return artists;
  }
  service.sync=async()=>{
    if(service.syncing)throw Error(rwText("Sync in progress."));
    service.syncing=true;
    try {
      service.progress(rwText("Reading the Spotify library on this computer…"));
      const user=await transport.api('/me',{force:true});
      if(data.user?.id && data.user.id!==user.id)throw Error(rwText("This account differs from the imported library. Your data is safe. Switch back to the original account to continue."));
      data.user=user;
      const liked=await transport.all('/me/tracks?limit=200&rwSync='+now());
      const ids=liked.map(x=>service.merge(x.track)).filter(Boolean);
      // Keep the previous membership as a recoverable version, even on refresh.
      data.operations.push({at:now(),action:'native-library-before-sync',likedIds:data.likedIds});data.likedIds=ids;
      service.checkpoint();
      service.progress(rwText("Reading your playlists…"));
      const playlists=await transport.all('/me/playlists?limit=200&rwSync='+now());
      for(const p of playlists){
        const old=data.playlists.find(x=>x.id===p.id);
        const next={...old,...p,total:p.tracks.total,image:p.images?.[0]?.url,items:old?.items || [],loaded:!!old?.loaded,access:old?.loaded?'ok':'pending',native:true};
        if(old)Object.assign(old,next);else data.playlists.push(next);
      }
      service.checkpoint();
      if(sp.Platform.LibraryAPI?.getContents){
        service.progress(rwText("Reading artists and saved albums…"));
        const entries=await readLibrary();
        await readFollowed(entries);
        const albums=new Map(data.albums.map((a,i)=>[a.id,i]));
        for(const entry of entries){
          if(!entry?.uri?.startsWith('spotify:album:'))continue;
          const a=albumObject(entry),i=albums.get(a.id);
          if(i==null){albums.set(a.id,data.albums.length);data.albums.push(a);}
          else data.albums[i]=fillMissing({...data.albums[i],...a},data.albums[i]);
        }
      }else throw Error(rwText("Spotify library unavailable."));
      data.lastSync=now();service.checkpoint();service.progress(rwText("Library updated from Spotify Desktop."));return service.state();
    }finally{service.syncing=false;service.checkpoint();}
  };
  service.writable=p=>p.canAdd===true || p.nativeOwned || !!(p.owner?.id && p.owner.id===data.user?.id);
  service.addTracks=async({playlistId,trackIds=[],tracks=[]})=>{
    if(!Array.isArray(trackIds)||trackIds.some(id=>!(/^[A-Za-z0-9]{22}$/.test(id))))throw Error(rwText("Invalid song ID."));
    const playlist=await service.playlist(playlistId);if(!service.writable(playlist))throw Error(rwText("You cannot add songs to this playlist."));
    const existing=new Set(playlist.items.map(t=>t.id)),ids=[...new Set(trackIds)].filter(id=>!existing.has(id));
    for(let offset=0;offset<ids.length;offset+=100){const chunk=ids.slice(offset,offset+100);await transport.api('/playlists/'+playlist.id+'/items',{method:'POST',body:{uris:chunk.map(id=>'spotify:track:'+id)}});for(const id of chunk){const t=tracks.find(t=>t.id===id);if(t)service.merge({...t,id,uri:'spotify:track:'+id,name:t.name||t.title,artist:t.artist||t.artist_name,album:t.album&&typeof t.album==='object'?t.album:{id:t.albumId||t.album_spotify_id,name:typeof t.album==='string'?t.album:t.album_name,images:t.image?[{url:t.image}]:[]}});playlist.items.push({id,addedAt:new Date(now()).toISOString()});}playlist.total=playlist.items.length;service.checkpoint();}
    return {...playlist,added:ids.length,alreadyPresent:trackIds.length-ids.length};
  };

  const oldPeekArtist=service.peekArtist.bind(service);
  service.peekArtist=id=>{const view=cache.get('resource:artist-view-v5:'+id,{stale:true}).value||oldPeekArtist(id);return view?{...view,artist:{...view.artist,followed:data.artists[id]?.followed}}:view;};
  service.artist=async id=>{const view=await service.resource('resource:artist-view-v5:'+id,async()=>{const view=await transport.artistView(id);view.artist=service.rememberArtist(view.artist);view.topTracks=view.topTracks.map(t=>service.merge(t)).filter(Boolean).map(id=>data.tracks[id]);view.recommendationTracks=(view.recommendationTracks||view.topTracks).map(t=>{const id=service.merge(t);return data.tracks[id];}).filter(Boolean);service.checkpoint();return view;});let followed=data.artists[id]?.followed;
    if(sp.Platform.LibraryAPI?.contains){try{const values=await transport.request('following:'+id+':'+(data.lastSync||0),()=>sp.Platform.LibraryAPI.contains('spotify:artist:'+id),30000);if(typeof values?.[0]==='boolean'){followed=values[0];if(data.artists[id])data.artists[id].followed=followed;}}catch{}}
    return {...view,artist:{...view.artist,followed}};
  };
  service.details=async id=>{
    const cached=service.peekDetails(id);
    if(!cached)throw Error(rwText("Track metadata is still missing from your library."));
    const album=await service.album(cached.album.id);
    return {...cached,album:album.album,source:rwText("Spotify Desktop · cached metadata"),fetchedAt:new Date(now()).toISOString()};
  };
  service.playlist=async(id,refresh=false)=>{
    const p=data.playlists.find(x=>x.id===id);if(!p)throw Error(rwText("Playlist not found."));
    if(!p.loaded||refresh){
      const raw=await transport.api('/playlists/'+id,{force:refresh});
      const result=await transport.all('/playlists/'+id+'/items?limit=200'+(refresh?'&refresh='+now():''));
      const items=result.map(x=>({id:service.merge(x.track),uid:x.uid,addedAt:x.added_at})).filter(x=>x.id);
      Object.assign(p,{...raw,items,loaded:true,access:'ok',canAdd:raw.canAdd,nativeOwned:raw.nativeOwned,syncedAt:now()});service.checkpoint();
    }return p;
  };
  service.diagnose=async()=>{
    data.capabilities={checkedAt:now(),results:[[rwText("Native player"),!!(sp.Player?.playUri||sp.Platform?.PlayerAPI?.play)],[rwText("Library"),!!sp.Platform?.LibraryAPI?.getTracks],['Playlists',!!sp.Platform?.PlaylistAPI?.getContents],[rwText("Artist metadata"),!!sp.GraphQL?.Definitions?.queryArtistOverview],[rwText("Album metadata"),!!(sp.GraphQL?.Definitions?.getAlbum || sp.GraphQL?.Definitions?.queryAlbumTracks)]].map(([name,available])=>({name,status:available?200:0,detail:available?rwText("Integration available in Spotify Desktop"):rwText("Unavailable in this version")})),restricted:[]};service.checkpoint();return data.capabilities;
  };
  const repeat={off:0,context:1,track:2};
  async function call(action,args={}){
    try{
      const p=sp.Player;let value;
      switch(action){
        case 'readFollowed':{
          const user=await transport.api('/me',{force:true});
          if(!data.user?.id||user.id!==data.user.id||user.id!==args.accountId)throw Error(rwText("Spotify account changed. Reopen the matching library."));
          const artists=await readFollowed();
          value={accountId:user.id,artists,total:artists.length};break;
        }
        case 'setActivity':data.realwaveActivityPaused=!!args.paused;value={paused:data.realwaveActivityPaused};break;
        case 'player':value=transport.playerState();break;
        case 'playingPlaylistPage':{
          const state=transport.playerState(),id=state?.playlist?.id;
          if(!id||id!==args.id)throw Error(rwText('Playback context changed.'));
          const api=sp.Platform.PlaylistAPI,uri='spotify:playlist:'+id;
          let offset=Number.isSafeInteger(args.offset)&&args.offset>=0?args.offset:0;
          const limit=100,read=async start=>transport.need(api,'getContents')(uri,{offset:start,limit});
          const [page,meta]=await Promise.all([
            read(offset),
            state.playlist.name?null:Promise.resolve().then(()=>api.getMetadata(uri)).catch(()=>null)
          ]);
          let rows=libraryPage(page);
          const total=page.totalLength??page.totalItemCount??page.totalCount??page.total;
          // A shuffled index can be a few entries away from the actual row.
          // Only auto-locate on opening or song changes, never on manual paging.
          const uid=state.playlist.uid,hasCurrent=list=>list.some(row=>uid?
            (row.uid||trackOf(row)?.uid)===uid:trackOf(row)?.uri===state.item.uri);
          if(args.focus&&!hasCurrent(rows)){
            const starts=[offset-limit,offset+limit];
            if(state.playlist.position-offset>=limit/2)starts.reverse();
            for(const start of starts){
              if(start<0||start>=total||start>offset&&rows.length<limit)continue;
              if(transport.playerState()?.playlist?.id!==id)break;
              const nearby=await read(start).then(libraryPage).catch(()=>[]);
              if(hasCurrent(nearby)){rows=nearby;offset=start;break;}
            }
          }
          const tracks=rows.flatMap((row,n)=>{
            const item=trackOf(row);
            if(!/^spotify:track:[a-zA-Z0-9]{22}$/.test(item?.uri||''))return [];
            const t=trackObject(item);
            return [{...t,spotify_id:t.id,artist_name:t.artists.map(a=>a.name).join(', '),playlistUid:row.uid||item.uid||'',playlistPosition:offset+n}];
          });
          const end=offset+rows.length;
          value={id,name:state.playlist.name||meta?.name||data.playlists?.find(p=>p.id===id)?.name||rwText('Playlist'),tracks,offset,
            next:rows.length&&(Number.isFinite(total)?end<total:rows.length===limit)?end:null};
          break;
        }
        case 'discography':value=await transport.artistDiscography(args.id);scheduleSave();break;
        case 'scanPlaylist':{const p=data.playlists.find(p=>p.id===args.id);if(!p)throw Error(rwText("Playlist not found."));const result=await transport.all('/playlists/'+p.id+'/items?limit=200&rwScan='+(args.scanId||'current'));const tracks=result.map(x=>service.merge(x.track)).filter(Boolean).map(id=>data.tracks[id]);p.items=tracks.map(t=>({id:t.id}));p.loaded=true;p.access='ok';p.syncedAt=now();service.checkpoint();value={playlist:p,tracks};break;}
        case 'finishScan':service.checkpoint();await flush();value=true;break;
        case 'playTarget':{
          if(!/^[a-zA-Z0-9-]{1,80}$/.test(args.targetId||''))throw Error(rwText("Invalid weekly choice."));
          const albums=ListeningPlan.validate(ListeningPlan.visibleAlbums(args.albums,args.kind==='track'||args.showLiveAlbums!==false),{chronological:args.kind==='discography'}),uris=albums.flatMap(a=>a.tracks.map(t=>'spotify:track:'+t.id));
          const pages=[];for(let i=0;i<uris.length;i+=500)pages.push({items:uris.slice(i,i+500).map((uri,n)=>({uri,uid:'realwave-focus-'+(i+n)}))});
          const index=args.trackId?uris.indexOf('spotify:track:'+args.trackId):0;if(index<0)throw Error(rwText("Track outside this selection."));
          value=await transport.need(sp.Platform.PlayerAPI,'play')({uri:'spotify:app:realwave:focus:'+args.targetId,pages,metadata:{context_description:rwText("Weekly listening · RealWave")}},{featureIdentifier:'realwave',viewURI:'spotify:app:realwave'},{shuffle:false,repeat:0,skipTo:{index}});
          if(Number.isFinite(args.positionMs)&&args.positionMs>0){const uri=uris[index],duration=albums.flatMap(a=>a.tracks)[index],ms=Math.min(args.positionMs,(duration.duration_ms||duration.duration)-1000);let confirmed=false;for(let attempt=0;attempt<40;attempt++){const state=transport.playerState();if(state?.item?.uri===uri&&state.context_uri==='spotify:app:realwave:focus:'+args.targetId){confirmed=true;break;}await new Promise(resolve=>setTimeout(resolve,150));}if(confirmed&&ms>0){try{await transport.need(p,'seek')(Math.round(ms));}catch{confirmed=false;}}value={resumedAt:confirmed?Math.max(0,ms):0,positionConfirmed:confirmed};}break;
        }
        case 'playTracks':{
          const uris=[...new Set((args.uris||[]).filter(uri=>/^spotify:track:[A-Za-z0-9]{22}$/.test(uri)))];if(!uris.length)throw Error(rwText("No confirmed tracks to play."));
          const pages=[];for(let i=0;i<uris.length;i+=500)pages.push({items:uris.slice(i,i+500).map((uri,n)=>({uri,uid:'realwave-'+(i+n)}))});
          value=await transport.need(sp.Platform.PlayerAPI,'play')({uri:'spotify:app:realwave:history',pages,metadata:{context_description:rwText("Recommendation history · RealWave")}},{featureIdentifier:'realwave',viewURI:'spotify:app:realwave'},{shuffle:!!args.shuffle,repeat:0,...(!args.shuffle?{skipTo:{index:0}}:{})});break;
        }
        case 'play':{
          if(!args.contextUri&&!args.uris?.length){value=await transport.need(p,'play')();break;}
          const trackUri=args.trackUri||args.uris?.[0],known=trackUri&&data.tracks[idOf(trackUri)],albumId=args.albumId||known?.albumId||(trackUri&&trackUri===p?.data?.item?.uri?idOf(p.data.item.metadata?.album_uri):null);
          const contextUri=args.contextUri||(albumId?'spotify:album:'+albumId:trackUri);
          if(sp.Platform.PlayerAPI?.setRepeat)await sp.Platform.PlayerAPI.setRepeat(0);else if(p?.setRepeat)await p.setRepeat(0);
          const skipTo={uri:trackUri};
          if(contextUri?.startsWith('spotify:playlist:')&&args.playlistUid)skipTo.uid=args.playlistUid;
          const options=trackUri&&trackUri!==contextUri?{skipTo}:{};
          value=p?.playUri?await p.playUri(contextUri,{},options)
            :await transport.need(sp.Platform.PlayerAPI,'play')({uri:contextUri},{},options);break;
        }
        case 'nativeQuality':{
          const q=sp.Platform.SettingsAPI?.quality;
          if(!q?.streamingQuality?.getValue)throw Error(rwText("Streaming quality unavailable in this version."));
          value={value:await q.streamingQuality.getValue(),formats:await nativeQualityFormats(q),autoAdjust:await q.autoAdjustQuality?.getValue?.(),autoAdjustSupported:typeof q.autoAdjustQuality?.setValue==='function'};break;
        }
        case 'nativeSetQuality':{
          const q=sp.Platform.SettingsAPI?.quality,formats=await nativeQualityFormats(q);
          if(!formats.some(f=>f.quality===args.value))throw Error(rwText("This quality is unavailable in your Spotify session. Reopen settings to see available options."));
          await transport.need(q.streamingQuality,'setValue')(args.value);
          value={value:await confirmNativeSetting(q.streamingQuality,args.value)};break;
        }
        case 'nativeAutoQuality':{
          const setting=sp.Platform.SettingsAPI?.quality?.autoAdjustQuality;
          if(typeof setting?.setValue!=='function'){value={supported:false};break;}
          await setting.setValue(!!args.enabled);
          value={supported:true,value:await confirmNativeSetting(setting,!!args.enabled)};break;
        }
        case 'lyrics':{
          const id=args.id||idOf(p.data?.item);if(!/^[A-Za-z0-9]{22}$/.test(id))throw Error(rwText("Invalid track."));value=await transport.request('lyrics:'+id,async()=>{try{const r=await transport.need(sp.CosmosAsync,'get')('https://spclient.wg.spotify.com/color-lyrics/v2/track/'+id+'?format=json&vocalRemoval=false');return {available:!!r.lyrics,syncType:r.lyrics?.syncType,provider:r.lyrics?.provider,lines:(r.lyrics?.lines||[]).map(l=>({startTimeMs:Number(l.startTimeMs)||0,words:l.words}))};}catch(e){if(Number(e.status||e.statusCode)===429)throw e;return {available:false,lines:[]};}},3600000);break;
        }
        case 'audioAnalysis':{
          const uri=args.uri||p.data?.item?.uri;if(!/^spotify:track:[A-Za-z0-9]{22}$/.test(uri||''))throw Error(rwText("Invalid track."));value=await transport.request('analysis:'+uri,async()=>{try{const r=await transport.need(sp,'getAudioData')(uri);return {available:!!r?.segments?.length,segments:(r?.segments||[]).map(s=>({start:s.start,duration:s.duration,loudness:s.loudness_max,loudnessStart:s.loudness_start,loudnessEnd:s.loudness_end,peakTime:s.loudness_max_time,pitches:s.pitches})),beats:(r?.beats||[]).map(b=>({start:b.start,duration:b.duration}))};}catch(e){if(Number(e.status||e.statusCode)===429)throw e;return {available:false,segments:[]};}},DAY);break;
        }
        case 'pause':value=await transport.need(p,'pause')();break;
        case 'next':value=await transport.need(p,'next')();break;
        case 'previous':value=await transport.need(p,'back')();break;
        case 'seek':{const state=transport.playerState();if(!Number.isFinite(args.ms)||!state?.item)throw Error(rwText("Invalid playback position."));if(args.trackId&&args.trackId!==state.item.id)throw Error(rwText("The song changed during adjustment."));const ms=Math.max(0,Math.min(Math.round(args.ms),Math.max(0,state.item.duration_ms-1)));value=sp.Platform.PlayerAPI?.seekTo?await sp.Platform.PlayerAPI.seekTo(ms):await transport.need(p,'seek')(ms);break;}
        case 'volume':value=await transport.need(p,'setVolume')(Math.max(0,Math.min(1,args.value/100)));break;
        case 'shuffle':value=await transport.need(p,'setShuffle')(!!args.value);break;
        case 'repeat':value=await transport.need(p,'setRepeat')(repeat[args.value] ?? 0);break;
        case 'enqueue':value=await transport.need(sp,'addToQueue')([{uri:args.uri}]);break;
        case 'devices':value={devices:[{id:'spotify-native',name:rwText("Spotify on this computer"),type:'Computer',is_active:true}]};break;
        case 'transfer':if(args.id!=='spotify-native')throw Error(rwText("Choose another output in Spotify Connect."));value={ok:true};break;
        case 'reorder':throw Error(rwText("Reordering requires validation in this Spotify version."));
        case 'saveLibrary':value=await service.saveLibrary(args);if(args.uris?.[0]?.startsWith('spotify:artist:')){const a=data.artists[idOf(args.uris[0])];if(a)a.followed=true;cache.put('native:following:'+idOf(args.uris[0])+':'+(data.lastSync||0),[true],30000);service.checkpoint();}break;
        case 'nativeSettings':(sp.Platform.History.push||sp.Platform.History.replace).call(sp.Platform.History,'/preferences');value=true;break;
        case 'nativeAudio':{
          const eq=sp.Platform.EqualizerAPI;
          const supported=await transport.need(eq,'isSupported')();
          if(!supported){value={supported:false,filters:[]};break;}
          const filters=await transport.need(eq,'getFilters')();
          const enabled=await new Promise(resolve=>{let done=false,cancel;const finish=v=>{if(done)return;done=true;resolve(v);if(typeof cancel==='function')cancel();};cancel=eq.subscribeToEnabledState?.(v=>finish(!!v));if(done&&typeof cancel==='function')cancel();setTimeout(()=>finish(undefined),300);});
          value={supported,enabled,filters:filters.map(f=>({key:f.key,frequency:f.frequency,gain:f.gain,type:f.type}))};break;
        }
        case 'nativeEqEnabled':await transport.need(sp.Platform.EqualizerAPI,'setEnabledState')(!!args.enabled);value=true;break;
        case 'nativeEq':{
          const eq=sp.Platform.EqualizerAPI,filters=await transport.need(eq,'getFilters')();
          if(!filters.some(f=>f.key===args.key)||!Number.isFinite(args.gain)||Math.abs(args.gain)>12)throw Error(rwText("Invalid EQ band or gain."));
          await transport.need(eq,'setFilterGain')(args.key,args.gain);value=true;break;
        }
        case 'leaveSkin':(sp.Platform.History.push||sp.Platform.History.replace).call(sp.Platform.History,'/');value=true;break;
        default:value=await service.call(action,args);
      }
      return {ok:true,value};
    }catch(e){if(e.status===429)store.save();return {ok:false,error:e.message,status:e.status,reason:e.reason,retryAt:e.retryAt};}
  }
  const onPlayback=()=>notify({type:'playback',state:transport.playerState()});
  const events=['songchange','onplaypause','volumechange'];
  for(const name of events)sp.Player?.addEventListener?.(name,onPlayback);
  return {call,emit:notify,onEvent(fn){listeners.add(fn);return()=>listeners.delete(fn);},connect:async()=>({ok:true}),snapshot:()=>structuredClone({data,cache:[...cache.entries.values()]}),flush,destroy(){flush();for(const name of events)sp.Player?.removeEventListener?.(name,onPlayback);listeners.clear();},transport,service};
}
module.exports={createBridge,createTransport,MemoryCache,artistObject,albumObject,trackObject,playlistObject,idOf};
