'use strict';
const rwText=require('../lib/language.cjs');

const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),{timingSafeEqual}=require('node:crypto');
require('./activity.cjs').install(require('./config.cjs').settings);
const {Database}=require('./database.cjs'),{Providers}=require('./providers.cjs'),{Worker}=require('./worker.cjs');
const {generate,present,buildModel,playlistRecommendations}=require('./recommend.cjs'),config=require('./config.cjs');
const experience=require('./experience.cjs'),curation=require('./curation.cjs'),library=require('./library.cjs'),insights=require('./insights.cjs');
const origins=new Set(['https://xpui.app.spotify.com','https://open.spotify.com','null']);
function createServer({db,connection,settings=config.settings,saveSettings=config.saveSettings,worker,providers,chatgpt,ai,graphs,openLogin,stopService}={}){
  if(!ai)require('./curator-v11.cjs').migrate(db);
  const journals=new Map(),recentAdditions=new Map();
  async function additions(account){
    const edition=require('./renewal.cjs').latest(db,account);
    const revision=db.libraryRevision(account)+'|'+edition?.id,prev=recentAdditions.get(account);
    if(prev?.revision===revision&&Date.now()-prev.at<300000)return prev.value;
    const curated=require('./curator-v11.cjs').publication(db,account);
    const seeds=curated?.additions?.artists?.length?insights.newFollowed(db,account):[];
    const key=rows=>rows.map(a=>a.id).sort().join('|');
    const value=curated?.createdAt>=edition?.created_at&&curated?.additions&&key(curated.additions.seeds||[])===key(seeds)&&curated.additions.artists?.length?curated.additions:graphs?.read?await graphs.read(account,'additions'):insights.additions(db,account);
    if(revision!==db.libraryRevision(account)+'|'+require('./renewal.cjs').latest(db,account)?.id)return {seeds:[],artists:[]};
    if(value?.artists&&edition)value.artists=require('./renewal.cjs').rotate(value.artists,require('./renewal.cjs').previous(db,account,'newAdditions',edition.created_at));
    recentAdditions.set(account,{revision,at:Date.now(),value});
    curation.remember(db,account,'additions:'+edition?.id+':'+key(value.seeds||seeds),'newAdditions',value.artists,'artist');
    return value;
  }
  async function refreshTaste(account,revision){
    const cadenceDays=settings().cadenceDays||4;
    let prepared;
    if(graphs?.thread)prepared=await graphs.thread(account,{now:Date.now(),cadenceDays},'recommendations');
    if(require('./preferences.cjs').read(db,account).revision!==revision)return;
    if(prepared)require('./recommend.cjs').saveRun(db,prepared);
    if(!ai?.invalidate(account,undefined,prepared)&&!prepared)generate(db,account,{force:true,cadenceDays});
  }
  async function discover(account,force=false){
    const prepared=await ai?.prepare?.(account,force);
    const feed=ai?.feed?ai.feed(account,{force,prepared}):present(db,generate(db,account,{cadenceDays:settings().cadenceDays||4,force}));
    const {artistCandidates,artistSections,releaseCandidates,worthyCandidates,...visible}=feed;
    // New-follow suggestions have their own endpoint. Do not hold all cards
    // behind the first large catalog read.
    if(graphs?.read){
      const last=recentAdditions.get(account);
      if(last?.revision===db.libraryRevision(account)+'|'+require('./renewal.cjs').latest(db,account)?.id)visible.additions=last.value;
      else visible.additionsPending=true;
    }else visible.additions=await additions(account);
    if(ai)visible.playlistRevision=require('./curator-refinements.cjs').playlistRevision(db,account);
    return curation.rememberFeed(db,visible);
  }
  const authenticate=value=>{const a=Buffer.from(value||''),b=Buffer.from(connection.token);return a.length===b.length&&timingSafeEqual(a,b);};
  return http.createServer(async(req,res)=>{
    const origin=req.headers.origin,host=(req.headers.host||'').split(':')[0];
    res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');
    const send=(status,value)=>{res.statusCode=status;res.end(JSON.stringify(value));};
    if(!['127.0.0.1','localhost'].includes(host)||origin&&!origins.has(origin)){send(403,{error:rwText("Origin denied.")});return;}
    if(origin){res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');}
    res.setHeader('Access-Control-Allow-Headers','Content-Type, X-RealWave-Token');res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
    if(req.method==='OPTIONS'){res.statusCode=204;res.end();return;}
    const url=new URL(req.url,'http://127.0.0.1'),p=url.pathname,accountId=url.searchParams.get('accountId');
    if(p==='/health'&&req.method==='GET'){send(200,{service:'realwave-data',version:require('../package.json').version});return;}
    if(p==='/auth/chatgpt/callback'&&req.method==='GET'&&chatgpt){
      res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'");
      try{await chatgpt.completeLogin(url.searchParams);res.end(('<!doctype html><meta charset="utf-8"><title>RealWave · ChatGPT</title><style>body{background:#101b17;color:#ecf8f1;font:20px system-ui;padding:10vh 12vw}h1{color:#70dda8}</style><h1>'+rwText("ChatGPT connected to RealWave")+'</h1><p>'+rwText("Return to Spotify. Curation will run in the background.")+'</p>'));chatgpt.initializeModel().then(()=>ai?.schedule()).catch(()=>chatgpt.fail(rwText("Account connected. Select an available model in Settings to enable curation.")));}
      catch{res.statusCode=400;res.end(('<!doctype html><meta charset="utf-8"><title>RealWave</title><h1>'+rwText("Connection failed")+'</h1><p>'+rwText("Return to RealWave settings and start sign-in again.")+'</p>'));}return;
    }
    if(!authenticate(req.headers['x-realwave-token'])){send(401,{error:rwText("Local connection unauthorized.")});return;}
    try{
      let body={};if(req.method==='POST'){
        if(!req.headers['content-type']?.startsWith('application/json')){send(415,{error:'Use JSON.'});return;}
        let size=0,chunks=[];for await(const chunk of req){size+=chunk.length;if(size>32*1024*1024){send(413,{error:rwText("Send the library in smaller batches.")});return;}chunks.push(chunk);}body=JSON.parse(Buffer.concat(chunks).toString()||'{}');
      }
      if(p==='/v1/service/stop'&&req.method==='POST'&&stopService&&!origin){send(200,{ok:true});setImmediate(stopService);return;}
      if(p==='/v1/language'&&['GET','POST'].includes(req.method)){
        const prefs=require('./language-setting.cjs');
        const language=req.method==='POST'?prefs.set(body.language):prefs.get();
        rwText.select(language);
        send(200,{language});return;
      }
      if(p==='/v1/chatgpt/status'&&req.method==='GET'&&chatgpt){const status=chatgpt.status();send(200,status.musicAccountId&&status.musicAccountId!==accountId?{connected:false,configured:false,error:rwText("This connection belongs to another library.")}:{...status,...(ai&&accountId?{curationState:ai.status(accountId)}:{})});return;}
      if(p==='/v1/chatgpt/login'&&req.method==='POST'&&chatgpt){const login=await chatgpt.beginLogin('http://127.0.0.1:'+connection.port+'/auth/chatgpt/callback',body.accountId);if(openLogin)await openLogin(login.url);send(200,{pending:true,expiresAt:login.expires_at});return;}
      if(p==='/v1/chatgpt/models'&&req.method==='GET'&&chatgpt){if(chatgpt.status().musicAccountId!==accountId)throw Error(rwText("Connect ChatGPT for this library."));send(200,{models:await chatgpt.models(url.searchParams.get('refresh')==='1')});return;}
      if(p==='/v1/chatgpt/configure'&&req.method==='POST'&&chatgpt){send(200,await chatgpt.configure(body.accountId,body));ai?.schedule();return;}
      if(req.method==='POST'&&['/v1/ai/curate','/v1/curator/retry','/v1/curator/profile'].includes(p)&&settings().activityPaused){
        send(409,{error:rwText("AI curation is paused.")});return;
      }
      if(p==='/v1/ai/curate'&&req.method==='POST'&&ai){send(202,ai.enqueue(body.accountId,true));return;}
      if(p==='/v1/ai/notes'&&req.method==='GET'&&ai){const c=require('./ai-curation.cjs').latest(db,accountId),id=url.searchParams.get('id'),artist=db.get('SELECT id FROM artists WHERE id=? OR spotify_id=? LIMIT 1',id,id),albums=new Set(db.all('SELECT id FROM albums WHERE id=? OR spotify_id=?',id,id).map(a=>a.id));send(200,{notes:c?.albumNotes?.filter(n=>albums.has(n.id))||[],picks:c?.picks?.filter(n=>n.id===artist?.id)||[]});return;}
      if(p==='/v1/graph/job'&&req.method==='GET'&&graphs){send(200,graphs.status(accountId,url.searchParams.get('id')));return;}
      if(p==='/v1/playlists/briefs'&&req.method==='GET'){send(200,{items:require('./curator-refinements.cjs').briefs(db,accountId)});return;}
      if(p==='/v1/playlists/briefs'&&req.method==='POST'){const R=require('./curator-refinements.cjs'),saved=R.saveBrief(db,body.accountId,body.playlistId,body.description),cycle=R.root(db,body.accountId)?.cycle_id;if(ai?.enabled(body.accountId)&&cycle)R.queuePlaylist(ai,body.accountId,saved.playlist_id,cycle);send(200,{brief:saved,queued:!!(ai?.enabled(body.accountId)&&cycle)});return;}
      if(p==='/v1/curator/profile'&&req.method==='GET'){send(200,{profile:require('./curator-v11.cjs').result(db,accountId,'profile')});return;}
      if(p==='/v1/curator/profile'&&req.method==='POST'&&ai){send(202,{id:ai.profileTask(body.accountId,true)});return;}
      if(p==='/v1/curator/status'&&req.method==='GET'&&ai){send(200,ai.status(accountId));return;}
      if(p==='/v1/curator/retry'&&req.method==='POST'&&ai){send(200,ai.retry(body.accountId));return;}
      if(p==='/v1/curator/sources'&&req.method==='GET'){send(200,{sources:require('./editorial-sources.cjs').sources.filter(s=>s.kind!=='metadata')});return;}
      if(p==='/v1/curator/catalog/pending'&&req.method==='GET'&&ai){send(200,{albums:ai.catalogPending(accountId)});return;}
      if(p==='/v1/curator/catalog/resolve'&&req.method==='POST'&&ai){send(200,ai.catalogResolved(body.accountId,body));return;}
      if(p==='/v1/curator/artist'&&req.method==='GET'){send(200,{study:require('./curator-v11.cjs').artistStudy(db,accountId,url.searchParams.get('id'))});return;}
      if(p==='/v1/curator/activity'&&req.method==='POST'&&ai){send(200,ai.activity(body.accountId,body));return;}
      if(p==='/v1/artwork'&&req.method==='GET'){const art=await require('./artwork.cjs').get(config.dataDir,url.searchParams.get('url'));res.setHeader('Content-Type',art.type);res.setHeader('Cache-Control','private, max-age=31536000, immutable');res.setHeader('X-RealWave-Cache',art.cached?'hit':'miss');res.end(art.bytes);return;}
      if(p==='/v1/status'&&req.method==='GET'){send(200,{online:true,radarRevision:accountId?require('./radar-carousel.cjs').revision(db,accountId,Date.now()):null,edition:accountId?require('./renewal.cjs').latest(db,accountId)?.id:null,dailyPublicationId:ai?.dailyPublicationId?.(accountId)||null,curatorPublicationId:ai?.publicationId?.(accountId)||null,playlistRevision:ai&&accountId?require('./curator-refinements.cjs').playlistRevision(db,accountId):null,settings:{showLiveAlbums:accountId?!!library.preferences(db,accountId).showLiveAlbums:false,activityPaused:!!settings().activityPaused,cadenceDays:settings().cadenceDays||4},...(accountId?(graphs?.read?await graphs.read(accountId,'stats'):db.stats(accountId)):{})});return;}
      if(p==='/v1/settings'&&req.method==='POST'){
        const result=saveSettings(body);
        if(body.activityPaused===true)require('./activity.cjs').pause();
        if(body.activityPaused===false||body.cadenceDays)setImmediate(()=>ai?.schedule());
        send(200,result);return;
      }
      if(p==='/v1/taste'&&req.method==='GET'){
        send(200,graphs?.thread?await graphs.thread(accountId,{},'taste'):require('./preferences.cjs').view(db,accountId));return;
      }
      if(p==='/v1/taste/mix'&&req.method==='POST'){
        const saved=require('./preferences.cjs').saveMix(db,body.accountId,body.mix,body.revision);
        await refreshTaste(body.accountId,saved.revision);
        send(200,saved);return;
      }
      if(p==='/v1/taste'&&req.method==='POST'){
        const prefs=require('./preferences.cjs'),saved=prefs.save(db,body.accountId,body,providers);
        await refreshTaste(body.accountId,saved.revision);
        send(200,prefs.settings(db,body.accountId));return;
      }
      if(p==='/v1/artists/pending'&&req.method==='GET'){const latest=db.get('SELECT payload FROM recommendation_runs WHERE account_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1',accountId);
        if(!latest){send(200,{artists:[]});return;}
        const f=JSON.parse(latest.payload),identify=require('./identity.cjs').index(db),now=Date.now(),blocked=new Set(db.all("SELECT artist_id FROM discovery_resolutions WHERE status IN ('ambiguous','not_found') AND at>?",now-86400000).map(r=>r.artist_id));send(200,{artists:(f.artistCandidates||[]).filter(a=>!identify(a)&&!blocked.has(a.id)).slice(0,20)});return;}
      if(p==='/v1/artists/resolve'&&req.method==='POST'){send(200,curation.seen(db,body.accountId,{section:'identity-verification',items:[],resolutions:body.resolutions}));return;}
      if(p==='/v1/recommendations/history/tracks'&&req.method==='GET'){send(200,curation.historyTracks(db,accountId));return;}
      if(p==='/v1/listening/suggestions'&&req.method==='GET'){await ai?.prepare?.(accountId);send(200,require('./history-complete.cjs').weekly(db,accountId,await require('./weekly-listening.cjs').loadSuggestions(db,accountId,{ai,graphs})));return;}
      if(p.startsWith('/v1/targets/')&&req.method==='GET'){send(200,require('./listening-library.cjs').detail(db,accountId,p.slice('/v1/targets/'.length)));return;}
      if(p==='/v1/targets'&&req.method==='GET'){send(200,{items:require('./listening-library.cjs').targets(db,accountId)});return;}
      if(p==='/v1/targets'&&req.method==='POST'){send(200,require('./listening-library.cjs').saveTarget(db,body));return;}
      if(p==='/v1/daily'&&req.method==='GET'){send(200,ai?.daily?ai.daily(accountId):require('./exploration.cjs').daily(db,accountId));return;}
      if(p==='/v1/graph/expand'&&req.method==='POST'){
        const focus=String(body.focus||''),artists=Array.isArray(body.artists)?body.artists.slice(0,50):[];
        let updated=false;

        if(artists.length)db.transaction(()=>{
          const a=db.get('SELECT id FROM artists WHERE id=? OR spotify_id=? LIMIT 1',focus,focus);
          if(!a)return;
          const raw=db.latestRaw('spotify',a.id,'similar');
          if(!raw||raw.expires_at<Date.now()){require('./exploration.cjs').spotifyLinks(db,{focus,artists});updated=true;}
        });
        send(202,{ok:true,queued:true,updated});
        setImmediate(()=>{try{db.transaction(()=>{const a=db.get('SELECT * FROM artists WHERE id=? OR spotify_id=? LIMIT 1',focus,focus);if(!a)return;providers?.queueArtist(a,1);for(const r of db.all('SELECT DISTINCT target_id FROM similarities WHERE artist_id=? LIMIT 40',a.id)){const t=db.get('SELECT * FROM artists WHERE id=?',r.target_id);if(t)providers?.queueArtist(t,2);}});worker?.tick();}catch{console.warn(rwText("Map updates will resume on the next request."));}});return;
      }
      if(p==='/v1/preferences'&&req.method==='GET'){send(200,library.preferences(db,accountId));return;}
      if(p==='/v1/preferences'&&req.method==='POST'){send(200,library.preferences(db,body.accountId,body.preferences));return;}
      if(p==='/v1/library/check'&&req.method==='POST'){send(200,library.plan(db,body.snapshot,body.options));return;}
      if(p==='/v1/library/status'&&req.method==='GET'){send(200,library.status(db,accountId));return;}
      if(p==='/v1/library/failed'&&req.method==='POST'){send(200,library.failed(db,body));return;}
      if(p==='/v1/library/finish'&&req.method==='POST'){const status=library.finish(db,body.syncId),sync=db.get('SELECT * FROM syncs WHERE id=?',body.syncId);send(200,status);setImmediate(()=>worker?.queueLibrary(sync.account_id));return;}
      if(p==='/v1/listening/summary'&&req.method==='GET'){const period=url.searchParams.get('period')||'week';
        send(200,graphs?.read?await graphs.read(accountId,'summary',{period}):insights.heard(db,accountId,period));return;}
      if(p==='/v1/additions'&&req.method==='GET'){send(200,await additions(accountId));return;}
      if(p==='/v1/releases/pending'&&req.method==='GET'){const limit=Number(url.searchParams.get('limit'))||24;
        send(200,{albums:graphs?.read?await graphs.read(accountId,'pending',{limit}):insights.pending(db,accountId,limit)});return;}
      if(p==='/v1/releases/resolve'&&req.method==='POST'){const result=insights.resolveRelease(db,body);if(body.state==='verified')db.enqueue('listenbrainz','albumAudience',body.albumId,{},0,86400000);send(200,result);return;}
      if(p==='/v1/releases'&&req.method==='GET'){
        const feed=ai?.feed?ai.feed(accountId):generate(db,accountId,{cadenceDays:settings().cadenceDays||4});
        const {id,newReleases,worthy,highlights,globalRadar}=feed;
        send(200,{id,newReleases,worthy,highlights,globalRadar});return;
      }
      if(p==='/v1/import/start'&&req.method==='POST'){send(200,db.startSync(body));return;}
      if(p==='/v1/import/tracks'&&req.method==='POST'){send(200,db.importTracks(body.syncId,body.tracks,body.likedIds));return;}
      if(p==='/v1/import/playlist'&&req.method==='POST'){const result=db.importPlaylist(body.syncId,body.playlist,body.tracks);send(200,result);return;}
      if(p==='/v1/import/finish'&&req.method==='POST'){const sync=db.finishSync(body.syncId,body.error);const queued=worker?.queueLibrary(sync.account_id);worker?.weekly();send(200,{sync,artists:queued});return;}
      if(p==='/v1/history'&&req.method==='POST'){db.history(body);const completedItemIds=require('./listening-library.cjs').completeReady(db,body.accountId,{trackId:body.trackId});send(200,{ok:true,completedItemIds});return;}
      if(p==='/v1/observe'&&req.method==='POST'){
        if(body.artist){const a=db.ensureArtist(body.artist);const old=db.latestRaw('spotify',a.id,'artist');if(!old||Date.now()-old.fetched_at>86400000){const r=db.raw('spotify',a.id,'artist','spotify:artist:'+a.spotify_id,body.artist,7*86400000);if(body.artist._nativeVerified===true)db.addGenres(a.id,body.artist.genres||[],'spotify',r,1);}if(typeof body.following==='boolean')curation.following(db,body.accountId,body.artist,body.following);if(body.artist.biography)db.run('UPDATE artists SET description=COALESCE(description,?) WHERE id=?',body.artist.biography,a.id);providers?.queueArtist(a,3);
          if(body.artist._nativeVerified===true&&a.spotify_id&&Array.isArray(body.topTracks)){
            for(const [index,track] of body.topTracks.slice(0,10).entries()){
              if(!require('./identity.cjs').nativeId(track?.id)||!track.name)continue;
              db.track({id:track.id,name:track.name,artist:a.name,album:track.album,albumId:track.albumId,image:track.image,duration_ms:track.duration_ms,source:'spotify',rank:index+1},[a]);
            }
          }
        }
        send(200,{ok:true});return;
      }
      if(p==='/v1/artist/genres'&&req.method==='POST'){const result=experience.saveGenres(db,body);send(200,result);
        const revision=require('./preferences.cjs').read(db,body.accountId).revision;
        setImmediate(()=>refreshTaste(body.accountId,revision).catch(()=>console.warn('Genre refresh pending.')));return;}
      if(p==='/v1/album/info'&&req.method==='GET'){send(200,experience.albumInfo(db,url.searchParams.get('artistId'),url.searchParams.get('id'),url.searchParams.get('name')));return;}
      if(p==='/v1/metrics'&&req.method==='GET'){send(200,graphs?.read?await graphs.read(accountId,'metrics'):{...experience.metrics(db,accountId),newFollowedThisWeek:insights.newFollowed(db,accountId).length});return;}
      if(p==='/v1/listening'&&req.method==='GET'){const key=JSON.stringify([db.get('SELECT MAX(rowid) n FROM listening_items WHERE account_id=?',accountId).n,db.get('SELECT MAX(rowid) n FROM listening_goals WHERE account_id=?',accountId).n,db.get('SELECT MAX(observed_at) n FROM listening_events WHERE account_id=?',accountId).n,experience.boundaries(Date.now()).week,library.preferences(db,accountId).showLiveAlbums]),old=journals.get(accountId);if(old?.key===key&&Date.now()-old.at<300000){send(200,old.value);return;}const value=graphs?.read?await graphs.read(accountId,'journal'):experience.journal(db,accountId);journals.set(accountId,{key,value,at:Date.now()});send(200,value);return;}
      if(p==='/v1/listening/library'&&req.method==='GET'){send(200,require('./listening-library.cjs').library(db,accountId));return;}
      if(p==='/v1/listening/position'&&req.method==='POST'){send(200,require('./listening-library.cjs').savePosition(db,body));return;}
      if(p==='/v1/listening/item'&&req.method==='POST'){
        if(!body.itemId&&(body.list==='albums'||body.entity?.type==='album')&&!library.preferences(db,body.accountId).showLiveAlbums&&require('../lib/listening-plan.cjs').isLive(body.entity))throw Error(rwText("Enable “Show live albums” on the artist page to include this record."));
        send(200,experience.saveItem(db,body));return;}
      if(p==='/v1/listening/goal'&&req.method==='POST'){send(200,experience.saveGoal(db,body));return;}
      if(p==='/v1/listening/catalog'&&req.method==='POST'){send(200,experience.catalog(db,body));return;}
      if(p==='/v1/graph/neighbors'&&req.method==='GET'){const options={focus:url.searchParams.get('focus'),limit:url.searchParams.get('limit'),genre:url.searchParams.get('genre'),country:url.searchParams.get('country'),unheard:url.searchParams.get('unheard')==='1'};send(200,graphs?graphs.request(accountId,options,url.searchParams.get('refresh')==='1'):require('./exploration.cjs').graph(db,accountId,options));return;}
      if(p==='/v1/graph'&&req.method==='GET'){send(200,experience.graph(db,accountId,url.searchParams.get('type')));return;}
      if(p==='/v1/genre/artists'&&req.method==='GET'){const name=url.searchParams.get('name')||'';if(!name||name.length>90)throw Error(rwText("Invalid genre."));const old=db.latestRaw('musicbrainz','genre:'+require('./database.cjs').norm(name),'genre');if(providers&&(!old||old.expires_at<Date.now()))db.enqueue('musicbrainz','genre',name,{},1,7*86400000);const result=experience.genreArtists(db,accountId,name);if(providers&&result.newcomers.length<3){db.enqueue('musicbrainz','debutCandidates',name,{},1,7*86400000);const raw=db.latestRaw('musicbrainz','genre:'+require('./database.cjs').norm(name),'debutCandidates');const candidates=(require('./database.cjs').parse(raw?.payload)?.['release-groups']||[]).flatMap(r=>(r['artist-credit']||[]).map(c=>c.artist).filter(Boolean)).slice(0,12);for(const candidate of candidates){const a=db.ensureArtist({name:candidate.name,mbid:candidate.id},'musicbrainz');providers.queueArtist(a,1);}}for(const kind of ['followed','discover','newcomers']){result[kind]=result[kind].map(a=>({...a,genres:db.genres(a.id,accountId).map(g=>g.name)}));curation.remember(db,accountId,'genre:'+name+':'+Math.floor(Date.now()/86400000),'genre:'+name,result[kind],'artist');}send(200,result);return;}
      if(p==='/v1/surprise'&&req.method==='POST'){for(const artist of body.seed?.artists||[])if(artist.id&&artist.name){const a=db.ensureArtist(artist);providers?.queueArtist(a,1);}const result=curation.surprise(db,body.accountId,body.seed);if(providers){for(const a of result.artists.slice(0,8))providers.queueArtist(a,1);if(result.warming)for(const g of generate(db,body.accountId).genres.slice(0,3))db.enqueue('musicbrainz','genre',g.name,{},1,7*86400000);}send(200,result);return;}
      if(p==='/v1/recommendations/history'&&req.method==='GET'){require('./history-complete.cjs').backfill(db,accountId);send(200,curation.history(db,accountId,{offset:Number(url.searchParams.get('offset'))||0,through:Number(url.searchParams.get('through'))||0}));return;}
      if(p==='/v1/recommendations/seen'&&req.method==='POST'){const result=curation.seen(db,body.accountId,body);for(const r of body.resolutions||[])if(r.status==='resolved'){const a=db.get('SELECT * FROM artists WHERE id=?',r.artistId);if(a)providers?.queueArtist(a,1);}send(200,result);return;}
      if(p==='/v1/recommendations/metadata'&&req.method==='POST'){send(200,curation.metadata(db,body.accountId,body));return;}
      if(p==='/v1/library/followed'&&req.method==='POST'){send(200,library.reconcile(db,body,providers));return;}
      if(p==='/v1/library/following'&&req.method==='POST'){db.transaction(()=>{for(const a of body.artists||[]){const saved=curation.following(db,body.accountId,a,a.followed);if(saved&&a.followed)providers?.queueArtist(saved,1);}});send(200,{ok:true});return;}
      if(p==='/v1/library/overlay'&&req.method==='GET'){send(200,graphs?.read?await graphs.read(accountId,'overlay'):{artists:db.overlay(accountId),revision:db.overlayRevision(accountId)});return;}
      if(p==='/v1/artist'&&req.method==='GET'){send(200,db.artist(url.searchParams.get('id'),accountId));return;}
      if(p==='/v1/discover'&&req.method==='GET'){send(200,await discover(accountId));return;}
      if(p==='/v1/discover/refresh'&&req.method==='POST'){send(200,await discover(body.accountId,true));return;}
      if(p==='/v1/playlist/recommendations'&&req.method==='GET'){
        const R=require('./curator-refinements.cjs'),playlist=R.owned(db,accountId,url.searchParams.get('id'));
        if(!playlist)throw Error(rwText("Choose a playlist you created."));
        const id=playlist.spotify_id||playlist.id,enabled=!!ai?.enabled(accountId);
        const select=groups=>R.playlistGroups(db,accountId,groups,id,{allowDescribed:!enabled})[0];
        let group=select([]);
        if(!group&&!R.brief(db,accountId,id)?.description&&(!enabled||!playlist.description)){
          const saved=db.get("SELECT json_extract(payload,'$.playlists') groups_json FROM recommendation_runs WHERE account_id=? ORDER BY created_at DESC,rowid DESC LIMIT 1",accountId);
          group=select(JSON.parse(saved?.groups_json||'[]'));
          if(!group){
            const extra=graphs?.thread?await graphs.thread(accountId,{id},'playlist'):playlistRecommendations(db,accountId,id,buildModel(db,accountId));
            if(extra)group=select([extra]);
          }
        }
        const result=group||{playlist:{id,name:playlist.name},tracks:[],pending:enabled&&R.playlistPending(db,accountId,id)};
        send(200,curation.rememberPlaylist(db,accountId,result));return;
      }
      send(404,{error:rwText("Resource not found.")});
    }catch(e){send(400,{error:e.message.slice(0,300)});}
  });
}
if(require.main===module){
  rwText.select(require('./language-setting.cjs').get());
  const connection=config.init(),db=new Database(path.join(config.dataDir,'realwave.sqlite'));
  const providers=new Providers(db,{settings:config.settings}),worker=new Worker(db,providers);
  const {GraphService}=require('./graph-service.cjs'),{ChatGPTAccount}=require('./chatgpt-account.cjs'),{Curator}=require('./curator-v11.cjs');
  const graphs=new GraphService(db,{file:path.join(config.dataDir,'realwave.sqlite')}),chatgpt=new ChatGPTAccount(db.db,path.join(config.dataDir,'private-chatgpt'));
  const ai=new Curator(db,chatgpt,{settings:config.settings,providers,prepareRun:(account,options)=>graphs.thread(account,options,'recommendations'),contextBuilder:(_db,account,options)=>graphs.thread(account,options,'curator-context')});graphs.curator=ai;
  const openLogin=url=>new Promise((resolve,reject)=>{if(new URL(url).origin!=='https://auth.openai.com')return reject(Error(rwText("Invalid sign-in address.")));
    const win=process.platform==='win32';
    const opener=win?path.join(process.env.SystemRoot,'System32','rundll32.exe'):'/usr/bin/open';
    require('node:child_process').execFile(opener,win?['url.dll,FileProtocolHandler',url]:[url],
      e=>e?reject(Error(rwText("Unable to open your default browser."))):resolve());});
  worker.prepareWeekly=account=>graphs.read(account,'weekly');
  const server=createServer({db,connection,worker,providers,graphs,chatgpt,ai,openLogin,stopService:()=>shutdown()});
  // Keep the personal clock running even with no ChatGPT account, or with AI paused.
  const renew=()=>{
    for(const {id} of db.all('SELECT id FROM accounts')){
      if(ai.enabled(id))continue;
      ai.prepare(id).then(()=>{if(!ai.stopped)require('./radar-carousel.cjs').ensure(ai,id);})
        .catch(()=>console.warn(rwText("Local refresh pending.")));
    }
    ai.schedule();
  };
  const aiTimer=setInterval(renew,60000);aiTimer.unref();
  server.listen(connection.port,'127.0.0.1',()=>{console.log((''+rwText("RealWave Data available on loopback port")+' ')+connection.port+'.');worker.start();worker.weekly();renew();});
  const timer=setInterval(()=>worker.weekly(),15*60000);timer.unref();
  const shutdown=()=>{worker.stop();ai.stop();graphs.close();clearInterval(timer);clearInterval(aiTimer);server.close(()=>{db.close();process.exit(0);});};process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
}
module.exports={createServer};
