class RealWaveDataClient {
  constructor(connection,bridge){this.connection=connection;this.bridge=bridge;this.status={online:false};this.overlay={};this.feed=null;this.listeners=new Set();this.profiles=new Map();this.scan=null;this.scanProgress='';this.lastOverlayAt=0;this.lastFeedAt=0;this.currentListen=null;this.listenOutbox=new Map();this.listenSessions=new Map();this.listenWriting=false;this.completedListeningItems=new Set();this.listenPersist=Promise.resolve();this.destroyed=false;}
  async request(path,{method='GET',body,timeout=20000}={}){
    const route=path.split('?')[0];
    if(this.status.settings?.activityPaused&&method==='POST'&&['/v1/ai/curate','/v1/curator/retry','/v1/curator/profile'].includes(route))
      throw Error(rwText("AI curation is paused."));
    if(['/v1/chatgpt/status','/v1/library/overlay','/v1/status'].includes(route))timeout=Math.max(timeout,45000);
    if(['/v1/chatgpt/models','/v1/chatgpt/login','/v1/chatgpt/configure'].includes(route))timeout=Math.max(timeout,90000);
    if(['/v1/listening','/v1/listening/suggestions','/v1/additions','/v1/releases/pending'].includes(route))timeout=Math.max(timeout,150000);
    if(!this.connection)throw Error(rwText("RealWave Data is not installed yet."));
    try{
      const response=await fetch('http://127.0.0.1:'+this.connection.port+path,{method,headers:{'Content-Type':'application/json','X-RealWave-Token':this.connection.token},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(timeout)});
      const data=await response.json();if(!response.ok)throw Error(data.error||rwText("The local RealWave service failed."));return data;
    }catch(error){
      if(error.name==='TimeoutError')throw Error(rwText("The local service took too long. Please try again."));
      throw error;
    }
  }
  onChange(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
  changed(){for(const fn of this.listeners)fn(this);}
  async connect(){
    this.accountId=(await this.bridge.call('state')).value.user?.id;
    // Read the pause setting before computing library statistics on a cold database.
    const revision=this.activityRevision;
    const ready=this.request('/v1/status').then(async status=>{
      if(this.destroyed||revision!==this.activityRevision)return;
      await this.applyStatus(status);this.changed();
    }).catch(()=>{});
    try{const cached=await RealWaveViewCache.read(this.accountId,'feed-v10');if(cached){this.feed=cached;this.changed();}}catch{}
    try{const saved=await RealWaveViewCache.read(this.accountId,'overlay-v8');if(saved){this.overlay=saved.artists;this.overlayRevision=saved.revision;this.changed();}}catch{}
    const saved=await RealWaveViewCache.read(this.accountId,'listening-outbox-v1').catch(()=>null);for(const e of saved?.events||[])if(e.accountId===this.accountId){this.listenOutbox.set(e.id,e);this.listenSessions.set(e.id,e);}this.drainListens();
    this.unsubscribe=this.bridge.onEvent(e=>{if(e.type==='playback')this.observe(e.state);if(e.type==='progress'&&this.scan&&this.scanStage==='native'){this.scanProgress=e.message;this.changed();}});
    this.listenTimer=setInterval(async()=>{try{const state=await this.bridge.call('player');if(state.ok)this.observe(state.value);this.drainListens();}catch{}},5000);
    await ready;if(this.destroyed)return;
    await this.refresh();if(this.accountId)try{this.libraryStatus=await this.request('/v1/library/status?accountId='+encodeURIComponent(this.accountId));}catch{}this.changed();this.timer=setInterval(()=>this.refresh().catch(()=>{}),30000);
    this.onFocus=()=>{if(!globalThis.document?.hidden)this.checkLibrary(true);};
    globalThis.addEventListener?.('focus',this.onFocus);
    this.autoCheckTimer=setTimeout(()=>this.checkLibrary(),12000);
    this.libraryTimer=setInterval(()=>this.checkLibrary(),60000);
  }
  async checkLibrary(focus=false){
    const now=Date.now();
    if(this.destroyed||this.scan||this.checking||!this.status.online||now<this.retryLibraryAt)return;
    this.checking=true;
    try{
      // A clean distribution has no imported account. Sync first to identify it.
      if(!this.accountId){await this.sync();this.libraryFailures=0;return;}
      if(!this.lastFollowCheck||now-this.lastFollowCheck>=(focus?120000:600000)){
        const read=await this.bridge.call('readFollowed',{accountId:this.accountId});
        if(!read.ok)throw Object.assign(Error(read.error),{retryAt:read.retryAt});
        if(this.destroyed||this.scan)return;
        const result=await this.request('/v1/library/followed',{method:'POST',body:read.value});
        this.lastFollowCheck=now;
        if(result.changed){this.lastOverlayAt=0;await this.refresh();}
      }
      if(this.destroyed||this.scan)return;
      if(!this.libraryStatus||this.libraryStatus.session?.state==='running'||now-this.libraryStatus.checkedAt>=6*3600000)
        await this.sync();
      this.libraryFailures=0;
    }catch(e){
      this.libraryFailures=(this.libraryFailures||0)+1;
      this.retryLibraryAt=e.retryAt||Date.now()+Math.min(900000,30000*2**Math.min(5,this.libraryFailures));
      this.scanProgress=e.message;this.changed();
    }finally{this.checking=false;}
  }
  async setPaused(activityPaused){
    const saved=await this.request('/v1/settings',{method:'POST',body:{activityPaused}});
    this.activityRevision=(this.activityRevision||0)+1;
    await this.applyStatus({...this.status,settings:{...this.status.settings,...saved}});
    this.changed();
    await this.refresh();
  }
  async applyStatus(status){
    const renewed=this.status.settings?.activityPaused!==status.settings?.activityPaused||this.status.settings?.cadenceDays!==status.settings?.cadenceDays;
    this.status=status;
    await this.bridge.call('setActivity',{paused:!!status.settings?.activityPaused});
    if(renewed)this.lastFeedAt=0;
  }
  async refresh(){
    if(this.destroyed)return;if(this.refreshing){this.refreshAgain=true;return;}this.refreshing=true;
    try{
      const revision=this.activityRevision;
      const status=await this.request('/v1/status?accountId='+encodeURIComponent(this.accountId||''),{timeout:45000});
      if(this.activityRevision!==revision)return;
      await this.applyStatus(status);
      if(this.accountId&&(!this.lastOverlayAt||status.libraryRevision!==this.libraryRevision||status.revision!==this.overlayRevision&&Date.now()-this.lastOverlayAt>=180000)){
        const response=await this.request('/v1/library/overlay?accountId='+encodeURIComponent(this.accountId));this.libraryRevision=status.libraryRevision;this.lastOverlayAt=Date.now();if(this.overlayRevision!==response.revision){this.overlay=response.artists;this.overlayRevision=response.revision;RealWaveViewCache.append(this.accountId,'overlay-v8',response).catch(()=>{});}
      }
      if(this.accountId&&(!this.feed||!this.lastFeedAt||status.curatorPublicationId!==this.lastPublication||status.radarRevision!==this.feed.radarRevision||status.edition!==this.lastEdition||status.playlistRevision&&status.playlistRevision!==this.feed.playlistRevision||Date.now()>=(this.feed.nextRefreshAt||Infinity)&&Date.now()-this.lastFeedAt>=60000))await this.discover();
      this.changed();
    }catch(e){this.status={...this.status,online:false,error:e.message};this.changed();}
    finally{this.refreshing=false;if(this.refreshAgain){this.refreshAgain=false;this.refresh();}}
  }
  async discover(force=false){
    if(!this.accountId||this.destroyed)return;
    if(this.discovery&&(!force||this.forcing))return this.discovery;
    const request=async()=>{
      const feed=await this.request(force?'/v1/discover/refresh':'/v1/discover?accountId='+encodeURIComponent(this.accountId),force?{method:'POST',body:{accountId:this.accountId},timeout:150000}:{timeout:150000});
      if(this.destroyed||this.discovery!==work)return this.feed;
      if(feed.id!==this.feed?.id||feed.radarRevision!==this.feed?.radarRevision||feed.nextRefreshAt!==this.feed?.nextRefreshAt||feed.playlistRevision!==this.feed?.playlistRevision)
        RealWaveViewCache.append(this.accountId,'feed-v10',feed).catch(()=>{});
      this.feed=feed;this.lastEdition=this.status.edition;this.lastPublication=this.status.curatorPublicationId;this.lastFeedAt=Date.now();this.changed();return feed;
    };
    const work=request();this.discovery=work;this.forcing=force;
    try{return await work;}finally{if(this.discovery===work){this.discovery=null;this.forcing=false;}}
  }
  profile(id){
    this.pendingProfiles??=new Map();
    const key=JSON.stringify([this.accountId,this.overlayRevision,id]);
    if(this.pendingProfiles.has(key))return this.pendingProfiles.get(key);
    const task=this.loadProfile(id,this.accountId,this.overlayRevision).finally(()=>this.pendingProfiles.delete(key));
    this.pendingProfiles.set(key,task);return task;
  }
  async loadProfile(id,account,revision){let previous=this.profiles.get(id);if(!previous){try{previous=await RealWaveViewCache.read(account,'artist:'+id);if(previous&&this.accountId===account&&!this.profiles.has(id))this.profiles.set(id,previous);}catch{}}if(previous&&previous.revision===revision&&Date.now()-previous.at<86400000)return previous.value;try{const value=await this.request('/v1/artist?id='+encodeURIComponent(id)+'&accountId='+encodeURIComponent(account));if(account!==this.accountId||revision!==this.overlayRevision)return value;const saved={value,at:Date.now(),revision};this.profiles.set(id,saved);RealWaveViewCache.append(account,'artist:'+id,saved).catch(()=>{});return value;}catch(e){if(previous)return previous.value;throw e;}}
  async sync(options={}){
    if(this.scan)return this.scan;
    this.scan=(async()=>{
      this.scanStage='native';this.scanProgress=rwText("Checking for library changes…");this.changed();
      const synced=await this.bridge.call('sync');if(!synced.ok)throw Object.assign(Error(synced.error),{retryAt:synced.retryAt});
      if(this.destroyed)throw Error(rwText("RealWave closed."));
      this.scanStage='import';this.scanProgress=rwText("Comparing saved data…");this.changed();const state=synced.value;this.accountId=state.user.id;
      const tracks=(state.libraryIds||state.likedIds).map(id=>state.tracks[id]).filter(Boolean),artists=Object.values(state.artists).filter(a=>a.followed);
      const plan=await this.request('/v1/library/check',{method:'POST',timeout:120000,body:{snapshot:{user:state.user,artists,albums:state.albums,likedIds:state.likedIds,tracks,playlists:state.playlists},options}});
      this.lastFollowCheck=Date.now();
      if(plan.complete){this.libraryStatus={...this.libraryStatus,checkedAt:plan.checkedAt,summary:plan};this.scanProgress=rwText("Library up to date. No changes found.");await this.refresh();return plan;}
      const changed=new Set(plan.trackIds),batchTracks=tracks.filter(t=>changed.has(t.id)),liked=new Set(state.likedIds||[]);
      for(let offset=0;offset<batchTracks.length;offset+=400){const batch=batchTracks.slice(offset,offset+400);this.scanProgress=(''+rwText("Saving song changes")+' · ')+Math.min(offset+batch.length,batchTracks.length)+' de '+batchTracks.length;this.changed();await this.request('/v1/import/tracks',{method:'POST',timeout:60000,body:{syncId:plan.syncId,tracks:batch,likedIds:batch.filter(t=>liked.has(t.id)).map(t=>t.id)}});}
      for(const [i,p] of plan.playlists.entries()){
        if(this.destroyed)throw Error(rwText("Check interrupted. Pending tasks will resume."));
        this.scanProgress=(plan.resumed?rwText("Resuming"):rwText("Updating"))+' playlist '+(i+1)+' de '+plan.playlists.length+' · '+(p.name||rwText("Playlist unavailable"));this.changed();
        const response=await this.bridge.call('scanPlaylist',{id:p.id,scanId:plan.syncId});
        if(!response.ok){
          if(response.status===429)throw Object.assign(Error(response.error),{retryAt:response.retryAt});
          await this.request('/v1/library/failed',{method:'POST',body:{syncId:plan.syncId,playlistId:p.id,error:response.error}});continue;}
        await this.request('/v1/import/playlist',{method:'POST',timeout:60000,body:{syncId:plan.syncId,...response.value}});
      }
      await this.bridge.call('finishScan');this.scanProgress=rwText("Finishing changes…");this.changed();
      this.libraryStatus=await this.request('/v1/library/finish',{method:'POST',timeout:120000,body:{syncId:plan.syncId}});
      const unavailable=this.libraryStatus.playlists?.filter(p=>p.state==='unavailable').length||0;this.scanProgress=rwText("Library saved and up to date.")+(unavailable?' '+unavailable+(' '+rwText("playlists unavailable on Spotify. The others are complete.")+''):'');
      this.lastOverlayAt=0;await this.refresh();if(this.feed&&!this.feed.curationPending&&!this.feed.weeklyMix?.length)await this.discover(true);return this.libraryStatus;
    })();try{return await this.scan;}finally{this.scan=null;this.scanStage=null;this.changed();}
  }
  persistListens(){const account=this.accountId,value={events:[...this.listenOutbox.values()]};this.listenPersist=this.listenPersist.catch(()=>{}).then(()=>RealWaveViewCache.append(account,'listening-outbox-v1',value));return this.listenPersist;}
  queueListen(event){
    const minimum=Math.max(1000,Math.min(10000,(event.track?.duration_ms||12500)*.8));
    if(!event.accountId||event.listenedMs<minimum)return;
    const value={...event,source:'realwave',confidence:'observed'};this.listenSessions.set(value.id,value);this.listenOutbox.set(value.id,value);event.queuedMs=event.listenedMs;this.persistListens().then(()=>this.drainListens()).catch(()=>{});
  }
  async drainListens(){if(this.listenWriting||!this.listenOutbox.size)return;this.listenWriting=true;try{for(const [id,value] of this.listenOutbox){try{const result=await this.request('/v1/history',{method:'POST',body:value});if(result.completedItemIds?.length){for(const itemId of result.completedItemIds)this.completedListeningItems.add(itemId);this.changed();}if(this.listenOutbox.get(id)===value){this.listenOutbox.delete(id);await this.persistListens();}}catch{break;}}}finally{this.listenWriting=false;}}
  observe(state){
    const now=Date.now(),t=state?.item;
    if(!t?.id||!t.uri?.startsWith('spotify:track:')){this.flushListen();return;}
    if(this.currentListen?.trackId!==t.id||this.currentListen.accountId!==this.accountId){
      const previous=this.currentListen,elapsed=previous?now-previous.lastAt:0,tail=previous?(previous.track?.duration_ms||0)-previous.lastProgress:0;
      const natural=previous?.accountId===this.accountId&&previous.playing&&state.is_playing&&elapsed>0&&elapsed<=90000&&tail>=0&&state.progress_ms>=0&&state.progress_ms<10000&&Math.abs(elapsed-tail-state.progress_ms)<3000;
      if(natural)previous.listenedMs+=Math.min(tail,elapsed);this.flushListen();
      const head=natural?Math.min(state.progress_ms,Math.max(0,elapsed-tail)):0;
      this.currentListen={id:crypto.randomUUID(),accountId:this.accountId,trackId:t.id,track:t,artists:t.artists,startedAt:now-head,listenedMs:head,lastProgress:state.progress_ms,lastAt:now,playing:state.is_playing};return;
    }
    const event=this.currentListen,elapsed=now-event.lastAt,progress=state.progress_ms-event.lastProgress;
    // Background timers can be delayed. Credit only matching wall-clock and playback advancement.
    if(event.playing&&elapsed>0&&elapsed<=90000&&progress>0&&Math.abs(progress-elapsed)<5000)event.listenedMs+=Math.min(elapsed,progress);
    if(progress!==0||state.is_playing!==event.playing||elapsed>90000){event.lastProgress=state.progress_ms;event.lastAt=now;}
    const paused=event.playing&&!state.is_playing;event.playing=state.is_playing;this.listenSessions.set(event.id,event);
    if(paused||event.listenedMs-(event.queuedMs||0)>=10000)this.queueListen(event);
  }
  flushListen(){const e=this.currentListen;if(e&&e.listenedMs>(e.queuedMs||0))this.queueListen(e);this.currentListen=null;}
  destroy(){this.destroyed=true;this.flushListen();clearTimeout(this.autoCheckTimer);clearInterval(this.libraryTimer);globalThis.removeEventListener?.('focus',this.onFocus);clearInterval(this.timer);clearInterval(this.listenTimer);this.unsubscribe?.();this.listeners.clear();}
}
