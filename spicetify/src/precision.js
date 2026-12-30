  // Precision fixes: metadata normalization, genuine playback evidence and recommendation memory.
  const rwHumanDate=value=>{const m=String(value||'').match(/^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/);return m?(m[3]?`${m[3]}/${m[2]}/${m[1]}`:m[2]?`${m[2]}/${m[1]}`:m[1]):String(value||'');};
  const rwMetadataPrecision=metadata;metadata=pairs=>rwMetadataPrecision(pairs.map(([label,value])=>[label,/lançamento|data/i.test(label)&&typeof value==='string'?rwHumanDate(value):value]));
  const rwGenreLabels=entity=>{let gs=entity?.genres||entity?.artist?.genres||[];if(!gs.length&&!entity?.genreOverride)gs=(entity?.artists||[]).flatMap(a=>S.artists[a.id]?.genres||rwData?.overlay?.[a.id]?.genres||[]);return [...new Set(gs.map(g=>typeof g==='string'?g:g.name).filter(Boolean))].slice(0,2);};
  const rwTagMarkup=entity=>{const gs=rwGenreLabels(entity);return gs.length?tags(gs):'';};
  const rwArtistCardsPrecision=rwArtistCards;rwArtistCards=(artists,limit=Infinity)=>rwArtistCardsPrecision(artists,limit).replace(/<\/h3><\/button>/g,'</h3></button>');
  // Append tags by using the same entity store as the card, without classifying a library view as a recommendation.
  function rwDecorateCards(){for(const card of document.querySelectorAll('[data-action="rwArtist"],[data-action="rwAlbum"]')){if(card.closest('.rw-week-card')||card.querySelector('.rw-rec-tags'))continue;const entity=rwEntities.get(card.dataset.id);if(!entity)continue;const html=rwTagMarkup(entity);if(html)card.insertAdjacentHTML('beforeend',`<div class="rw-rec-tags">${html}</div>`);}}
  let rwCarouselIndex=0,rwCarouselAt=Date.now();
  const rwBannerPrecision=rwBanner;rwBanner=()=>{let html=rwBannerPrecision().replace('class="rw-banner"','class="rw-banner rw-carousel" aria-roledescription="carrossel"');for(const [i,name] of ['now','pick','new'].entries())html=html.replace(`class="rw-banner-${name}"`,`class="rw-banner-${name} rw-slide ${i===rwCarouselIndex?'is-active':''}" data-rw-slide="${i}" aria-hidden="${i!==rwCarouselIndex}"`);return html.replace('</section>',`<div class="rw-carousel-controls"><button data-action="rwCarouselPrev" aria-label="${rwText("Previous banner")}">‹</button>${[0,1,2].map(i=>`<button data-action="rwCarouselDot" data-id="${i}" class="${i===rwCarouselIndex?'active':''}" aria-label="Banner ${i+1}" aria-current="${i===rwCarouselIndex}"></button>`).join('')}<button data-action="rwCarouselNext" aria-label="${rwText("Next banner")}">›</button></div></section>`);};
  function rwRotateBanner(index){const count=document.querySelectorAll('[data-rw-slide]').length||3;rwCarouselIndex=(index+count)%count;rwCarouselAt=Date.now();for(const slide of document.querySelectorAll('[data-rw-slide]')){const active=Number(slide.dataset.rwSlide)===rwCarouselIndex;slide.classList.toggle('is-active',active);slide.setAttribute('aria-hidden',String(!active));}for(const dot of document.querySelectorAll('[data-action="rwCarouselDot"]')){const active=Number(dot.dataset.id)===rwCarouselIndex;dot.classList.toggle('active',active);dot.setAttribute('aria-current',String(active));}}
  setInterval(()=>{if(page==='discover'&&!document.hidden&&Date.now()-rwCarouselAt>=10000&&!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches)rwRotateBanner(rwCarouselIndex+1);},250);
  const rwTrackMetadata=new Map(),rwPendingMetadata=new Set(),rwHydrationQueue=[];let rwHydrating=false,rwRecommendationObserver=null;
  const rwTrackKey=t=>t.spotify_id||t.id||`${t.name||t.title}|${t.artist_name||t.artist||''}`;
  rwTrackRows=function(tracks){
    if(!rwObserveRecommendationRows.scheduled){
      rwObserveRecommendationRows.scheduled=true;setTimeout(()=>{rwObserveRecommendationRows.scheduled=false;rwObserveRecommendationRows();},0);
    }
    return `<div class="rw-top-tracks">${tracks.map((raw,i)=>{const t={...raw,...rwTrackMetadata.get(rwTrackKey(raw)),id:raw.id},id=rwStore(t,'track'),duration=Number(t.duration_ms||t.duration)||0,cover=t.image||t.album?.images?.[0]?.url;return `<div class="list-row rw-track-row" data-rw-track="${E(id)}"><span class="rw-row-number">${i+1}</span><button data-action="rwPlayTrack" data-id="${E(id)}" class="rw-play" aria-label="${rwText("Play")} ${E(t.title||t.name)}">▶</button><div class="rw-rec-cover">${image(cover,t.album_name||t.album?.name||'')||'<span>♪</span>'}</div><div class="list-info"><button data-action="rwTrack" data-id="${E(id)}"><h3>${E(t.title||t.name)}</h3></button><p>${E(t.artist_name||t.artist||t.artists?.map(a=>a.name).join(', ')||'')}</p><div class="rw-rec-tags">${rwTagMarkup(t)}</div></div><span class="muted rw-rec-duration" title="${duration?rwText("Track duration"):rwText("Checking duration")}">${duration?fmt(duration):'—'}</span></div>`;}).join('')}</div>`;};
  function rwObserveRecommendationRows(){rwDecorateCards();if(!rwRecommendationObserver)rwRecommendationObserver=new IntersectionObserver(entries=>{for(const e of entries)if(e.isIntersecting){rwRecommendationObserver.unobserve(e.target);const t=rwEntities.get(e.target.dataset.rwTrack);if(t&&(!RealWaveRecordings.spotifyId(t)||!(t.duration_ms||t.duration)||!t.image&&!t.album?.images?.length))rwQueueMetadata(t);}});for(const row of document.querySelectorAll('[data-rw-track]'))rwRecommendationObserver.observe(row);}
  function rwQueueMetadata(t){const key=rwTrackKey(t);if(rwTrackMetadata.has(key)||rwPendingMetadata.has(key))return;rwPendingMetadata.add(key);rwHydrationQueue.push(t);rwHydrateNext();}
  async function rwHydrateNext(){if(rwHydrating||!rwHydrationQueue.length)return;if(rwBig.open){setTimeout(rwHydrateNext,1000);return;}rwHydrating=true;const t=rwHydrationQueue.shift(),key=rwTrackKey(t);try{const id=await rwResolve(t,'track');let track=S.tracks[id];if(!track){const peek=await call('peekDetails',{id});if(peek?.track)track={...peek.track,image:peek.album?.images?.[0]?.url,album:peek.album};}if(track){const value=await rwLocal('/v1/recommendations/metadata',{sourceId:t.id,track:{...track,id,spotify_id:id,name:track.title||track.name}});if(!value.genreOverride&&!value.genres?.length)value.genres=rwGenreLabels(t);rwTrackMetadata.set(key,value);const entity={...t,...value,id:t.id};rwEntities.set(t.id,entity);for(const row of document.querySelectorAll('[data-rw-track]'))if(row.dataset.rwTrack===t.id&&row.querySelector('.rw-rec-cover')){row.querySelector('.rw-rec-cover').innerHTML=image(value.image)||'<span>♪</span>';row.querySelector('.rw-rec-duration').textContent=value.duration_ms?fmt(value.duration_ms):'—';row.querySelector('.rw-rec-tags').innerHTML=rwTagMarkup(entity);}}}catch{}finally{rwHydrating=false;rwPendingMetadata.delete(key);if(rwHydrationQueue.length)setTimeout(rwHydrateNext,100);}}
  const rwLoadMetadataPrecision=load;load=(renderNow=true)=>rwLoadMetadataPrecision(renderNow&&!rwHydrating);
  const rwAlbumDatePrecision=drawAlbum;drawAlbum=(d,id)=>{rwAlbumDatePrecision(d,id);for(const p of document.querySelectorAll('#modal .detail-head p'))p.innerHTML=p.innerHTML.replace(/\b\d{4}-\d{2}-\d{2}(?:T[\d:.]+Z)?\b/g,rwHumanDate);};
  const rwArtistStatePrecision=drawArtist;drawArtist=(d,id)=>{const followed=typeof d.artist.followed==='boolean'?d.artist.followed:S.artists[id]?.followed;if(typeof followed==='boolean'&&S.artists[id])S.artists[id]={...S.artists[id],followed};rwArtistStatePrecision({...d,artist:{...d.artist,followed}},id);rwDecorateCards();const similar=d.similarArtists||[];if(similar.length&&rwData.accountId)rwLocal('/v1/recommendations/seen',{batchId:'related:'+id+':'+similar.map(a=>a.id).join(','),section:'related:'+id,items:similar.map(a=>({...a,_type:'artist',genres:rwGenreLabels(a)}))}).catch(()=>{});};
  const rwDiscoveryPrecision=discover;discover=()=>{const html=rwDiscoveryPrecision();setTimeout(rwObserveRecommendationRows,0);return html;};
  const rwListeningPrecision=rwListeningPage;rwListeningPage=()=>rwListeningPrecision().replace('<section class="rw-goals">',`<div class="toolbar">${btn('rwRecommendationHistory',rwText("Recommendation history"),'secondary')}</div><section class="rw-goals">`);
  const rwDashboardPrecision=rwDashboard;rwDashboard=()=>rwDashboardPrecision().replace('</div></section>',`${btn('rwRecommendationHistory',rwText("Recommendation history"),'secondary')}</div></section>`);
  let rwHistoryData={items:[],total:0},rwHistoryLoading=false,rwHistoryStarted=false;
  function rwHistoryPage(){if(!rwHistoryStarted)rwLoadHistory(true);return intro(rwText("Recommendation history"),rwText("Revisit your RealWave recommendations."))+`<div class="toolbar">${btn('rwListening',('← '+rwText("Listen Later")+''),'subtle')}</div><div class="rw-history-list">${rwHistoryData.items.map(item=>{const e={...item.entity,_type:item.entity_type},id=rwStore(e,item.entity_type),section=item.section.startsWith('playlist:')?rwText("For your playlist"):item.section==='surprise'?rwText("Surprise me"):item.section.startsWith('related:')?rwText("Similar artists"):({highlights:rwText("Highlights"),newAdditions:rwText("Recent additions"),weeklyMix:rwText("Discover"),newArtists:rwText("New artists"),newReleases:rwText("Releases"),worthy:rwText("Albums to explore"),outsideMainstream:rwText("Beyond the mainstream|956"),rediscover:rwText("Rediscover")}[item.section]||rwText("Discover")),action=item.entity_type==='track'?'rwTrack':item.entity_type==='album'?'rwAlbum':'rwArtist';return `<article class="rw-history-item"><div class="rw-history-image">${image(e.image||e.images?.[0]?.url)||'<span>♪</span>'}</div><div><small>${E(section)} · ${new Date(item.at).toLocaleDateString(rwText.locale)}</small><button data-action="${action}" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(e))}"><h3>${E(e.name||e.title)}</h3></button>${rwTagMarkup(e)}</div></article>`;}).join('')||(!rwHistoryLoading?rwEmpty(rwText("Your next recommendations will appear here.")):rwSpinner())}</div>${rwHistoryData.items.length<rwHistoryData.total?'<div id="rwHistoryMore">'+rwSpinner()+'</div>':''}`;}
  let rwHistoryObserver=null;
  async function rwLoadHistory(reset=false){if(rwHistoryLoading)return;rwHistoryStarted=true;rwHistoryLoading=true;try{const result=await rwLocal('/v1/recommendations/history?accountId='+encodeURIComponent(rwData.accountId)+'&offset='+(reset?0:rwHistoryData.items.length)+'&through='+(reset?0:rwHistoryData.through||0));rwHistoryData={through:result.through,items:reset?result.items:[...rwHistoryData.items,...result.items],total:result.total};if(page==='recommendations')render();}catch(e){toast(e.message);}finally{rwHistoryLoading=false;}}
  const rwRenderPrecision=render;render=()=>{rwHistoryObserver?.disconnect();if(page==='recommendations'){$('#crumb').textContent=rwText("Recommendation history");$('#main').innerHTML=rwHistoryPage();const more=$('#rwHistoryMore');if(more){rwHistoryObserver=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting)){rwHistoryObserver.disconnect();rwLoadHistory();}},{root:$('.workspace'),rootMargin:'300px'});rwHistoryObserver.observe(more);}}else rwRenderPrecision();setTimeout(rwObserveRecommendationRows,0);};
  rwSurprise=async function(seed){const request=++detailRequest;modal(('<h2>'+rwText("Surprise me")+'</h2><p id="rwSurpriseProgress">'+rwText("Finding a new selection…")+'</p>')+rwSpinner());const model=await rwLocal('/v1/surprise',{seed}),seen=new Set(model.seenTrackKeys||[]),avoid=new Set(model.avoidTrackKeys||[]),known=new Set(allTracks().map(t=>t.id)),knownIsrc=new Set(allTracks().map(t=>t.isrc).filter(Boolean)),knownArtists=new Set([...Object.values(S.artists).filter(a=>a.followed).map(a=>a.id),...(model.knownArtists||[]).filter(id=>id.startsWith('spotify:')).map(id=>id.split(':').at(-1))]),resolutions=[],fresh=[],previous=[],usedNativeArtists=new Set();
    const norm=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim(),trackKeys=t=>[t.id,t.spotify_id&&'spotify:'+t.spotify_id,t.uri,t.isrc&&'isrc:'+t.isrc,norm(t.title||t.name)+'|'+norm(t.artist_name||t.artist||t.artists?.map(a=>a.name).join(', ')||'')].filter(Boolean),seenThis=new Set();
    for(const a of (model.artists||[]).slice(0,28)){if(request!==detailRequest||!$('#dialog').open)return;if(fresh.length>=5)break;let nativeId;try{nativeId=await rwResolve(a,'artist');if(usedNativeArtists.has(nativeId))continue;if(knownArtists.has(nativeId)){resolutions.push({artistId:a.id,spotifyId:nativeId,status:'already_known'});continue;}const view=await call('artist',{id:nativeId});resolutions.push({artistId:a.id,spotifyId:nativeId,status:'resolved'});const tracks=(view.recommendationTracks?.length?view.recommendationTracks:view.topTracks||[]).map(t=>({...t,spotify_id:t.id,artist_name:t.artist||view.artist.name,genres:rwGenreLabels(a).length?rwGenreLabels(a):rwGenreLabels(t)}));
        // Randomize within the actual catalog; leave at most one track per artist in the selection.
        const randomized=tracks.map(t=>({t,r:crypto.getRandomValues(new Uint32Array(1))[0]})).sort((a,b)=>a.r-b.r);let count=0;for(const {t} of randomized){const ks=trackKeys(t);if(t.playable===false||known.has(t.id)||t.isrc&&knownIsrc.has(t.isrc)||ks.some(k=>avoid.has(k))||seenThis.has(t.id))continue;if(count>=1)break;seenThis.add(t.id);usedNativeArtists.add(nativeId);count++;if(ks.some(k=>seen.has(k)))previous.push(t);else fresh.push(t);}
        const progress=$('#rwSurpriseProgress');if(progress)progress.textContent=fresh.length+(' '+rwText("new tracks found…")+'');
      }catch(e){if(e.status===429||e.retryAt)break;resolutions.push({artistId:a.id,spotifyId:nativeId,status:/several artists|ambiguous|mais de um|ambígu/i.test(e.message)?'ambiguous':'not_found'});}}
    if(request!==detailRequest||!$('#dialog').open)return;rwSurpriseRows=[...fresh,...previous].slice(0,5);const batchId=model.batchId||crypto.randomUUID(),recorded=await rwLocal('/v1/recommendations/seen',{batchId,section:'surprise',items:rwSurpriseRows.map(t=>({...t,_type:'track'})),resolutions});if(recorded.items?.length)rwSurpriseRows=recorded.items;if(request!==detailRequest||!$('#dialog').open)return;
    modal(`<h2>${rwText("Surprise me")}</h2><p class="muted">${rwText("Five songs by different artists, matched to your taste and plays. Excludes your library and avoids recent picks.")}</p>${rwSurpriseRows.length?`<p>${rwSurpriseRows.length} ${rwText("tracks outside your library")}${seed?(' · '+rwText("based on")+' ')+E(seed.name):''}.</p>${rwTrackRows(rwSurpriseRows)}<div class="toolbar">${btn('rwCreateSurprise',rwText("Create my playlist"),'primary')}${btn('rwSurprise',rwText("Another selection"),'secondary')}</div>`:rwEmpty(model.seedPending?rwText("Checking the starting song’s styles."):rwText("Avoiding the previous selection."),rwText("Enriching new candidates. Try a different starting song."))}<form id="rwSurpriseSeed"><label>${rwText("Start with a song")}<input name="q" placeholder="${rwText("Song title and artist")}" required></label><button class="secondary">${rwText("Choose starting song")}</button></form>`);
    const refreshTags=async()=>{if(request!==detailRequest||!$('#dialog').open||rwSurpriseRows.every(t=>rwGenreLabels(t).length>=2))return;try{const value=await rwLocal('/v1/recommendations/seen',{batchId,section:'surprise',items:rwSurpriseRows});if(request!==detailRequest||!$('#dialog').open)return;rwSurpriseRows=value.items||rwSurpriseRows;for(const t of rwSurpriseRows){rwEntities.set(t.id,{...t,_type:'track'});for(const row of document.querySelectorAll('#modal [data-rw-track]'))if(row.dataset.rwTrack===t.id)row.querySelector('.rw-rec-tags').innerHTML=rwTagMarkup(t);}}catch{}};setTimeout(refreshTags,10000);setTimeout(refreshTags,30000);
  };
  rwStartSpectrum=function(){
    rwSpectrumCleanup?.();
    const canvas=$('#rwSpectrum');if(!canvas||!rwBig.open)return;
    const ctx=canvas.getContext('2d');if(!ctx)return;
    const motion=globalThis.matchMedia('(prefers-reduced-motion: reduce)'),doc=globalThis.document;
    const step=1000/30,points=48,dpr=Math.min(globalThis.devicePixelRatio||1,1.25);
    let width=0,height=0,last=0,phase=0,energy=.12,pulse=0,disposed=false,visible=true,dirty=true;
    const active=()=>rwBig.open&&canvas.isConnected&&!doc.hidden&&visible;
    const moving=()=>active()&&!!player?.is_playing&&!motion.matches;
    function draw(now){
      const dt=last?Math.min(.1,(now-last)/1000):1/30;last=now;dirty=false;
      const running=moving();
      const segments=rwBigKey===player?.item?.id?rwBigAnalysis?.segments||[]:[];
      const progress=((player?.progress_ms||0)+(running?Math.min(1300,Date.now()-rwPlayerAt):0))/1000;
      let lo=0,hi=segments.length-1;
      while(lo<hi){const mid=Math.ceil((lo+hi)/2);segments[mid].start<=progress?lo=mid:hi=mid-1;}
      const segment=segments[lo],local=segment?progress-segment.start:0;
      const hasAnalysis=!!segment&&local>=0&&local<=segment.duration;
      const clamp=value=>Math.max(0,Math.min(1,value));
      // Follow the segment's loudness envelope, not just its single peak value.
      const peak=segment?.loudness??-60,start=segment?.loudnessStart??peak;
      const end=segment?.loudnessEnd??segments[lo+1]?.loudnessStart??peak;
      const peakAt=Math.max(.001,segment?.peakTime??(segment?.duration||1)*.25);
      const db=local<=peakAt?start+(peak-start)*clamp(local/peakAt):peak+(end-peak)*clamp((local-peakAt)/Math.max(.001,(segment?.duration||1)-peakAt));
      const target=running?(hasAnalysis?Math.pow(clamp((db+48)/42),1.6):.12):.04;
      const onset=hasAnalysis?clamp((peak-start)/18)*Math.exp(-Math.abs(local-peakAt)*12):0;
      const beats=hasAnalysis?rwBigAnalysis?.beats||[]:[];
      let beatLo=0,beatHi=beats.length-1;
      while(beatLo<beatHi){const mid=Math.ceil((beatLo+beatHi)/2);beats[mid].start<=progress?beatLo=mid:beatHi=mid-1;}
      const beat=beats[beatLo],beatTime=beat?progress-beat.start:-1;
      const beatPulse=beatTime>=0&&beatTime<(beat?.duration||0)?Math.exp(-beatTime*14)*target*.45:0;
      const impulse=running?Math.max(onset*target,beatPulse):0;
      energy+=(target-energy)*(1-Math.exp(-dt*(target>energy?8:3)));
      pulse+=(impulse-pulse)*(1-Math.exp(-dt*(impulse>pulse?16:7)));
      if(running)phase+=dt*(.4+energy*2.6+pulse*1.2);
      ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);
      ctx.lineWidth=1.4;ctx.lineJoin='round';ctx.lineCap='round';
      for(let line=0;line<3;line++){
        ctx.strokeStyle=`rgba(168,218,139,${.26-line*.055})`;ctx.beginPath();
        for(let i=0;i<=points;i++){
          const x=i/points,envelope=Math.sin(Math.PI*x),offset=line*.8;
          const wave=Math.sin(x*Math.PI*3.2-phase+offset)*.65+Math.sin(x*Math.PI*6+phase*.65+offset)*.35+Math.sin(x*Math.PI*12-phase*2+offset)*pulse*.22;
          const y=height*.65+line*6+wave*envelope*height*(.025+energy*.3+pulse*.06);
          if(i===0)ctx.moveTo(0,y);else ctx.lineTo(x*width,y);
        }
        ctx.stroke();
      }
      canvas.title=segments.length?rwText("Waves based on track analysis"):rwText("Ambient waves");
    }
    function frame(now){
      rwSpectrumFrame=0;if(disposed||!active())return;
      if(width&&height&&(dirty||now-last>=step-.5))draw(now);
      if(moving())rwSpectrumFrame=globalThis.requestAnimationFrame(frame);
    }
    function wake(force=false){
      if(disposed)return;if(force===true)dirty=true;
      if(!active()){globalThis.cancelAnimationFrame(rwSpectrumFrame);rwSpectrumFrame=0;last=0;return;}
      if(!rwSpectrumFrame&&(moving()||dirty))rwSpectrumFrame=globalThis.requestAnimationFrame(frame);
    }
    const resize=new ResizeObserver(entries=>{
      const rect=entries[0].contentRect;width=rect.width;height=rect.height;
      canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);wake(true);
    });resize.observe(canvas);
    const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;wake(true);});observer.observe(canvas);
    const visibility=()=>wake(true);doc.addEventListener('visibilitychange',visibility);motion.addEventListener('change',visibility);
    rwSpectrumWake=wake;
    rwSpectrumCleanup=()=>{
      disposed=true;globalThis.cancelAnimationFrame(rwSpectrumFrame);rwSpectrumFrame=0;
      resize.disconnect();observer.disconnect();doc.removeEventListener('visibilitychange',visibility);motion.removeEventListener('change',visibility);
      rwSpectrumWake=null;rwSpectrumCleanup=null;
    };
    wake(true);
  };
  const rwHandlePrecision=handle;handle=async(action,b)=>{if(action==='rwCarouselPrev'){rwRotateBanner(rwCarouselIndex-1);return;}if(action==='rwCarouselNext'){rwRotateBanner(rwCarouselIndex+1);return;}if(action==='rwCarouselDot'){rwRotateBanner(Number(b.dataset.id));return;}if(action==='rwRecommendationHistory'){rwHistoryStarted=false;rwHistoryData={items:[],total:0};nav('recommendations');return;}
    if(action==='followArtist'){const result=await rwHandlePrecision(action,b),id=b.dataset.id,a=S.artists[id]||rwArtistViews.get(id)?.artist;if(a){a.followed=true;await rwLocal('/v1/library/following',{artists:[{id,name:a.name,followed:true}]});rwData.lastOverlayAt=0;await rwData.refresh();rwData.profiles.delete(id);rwGraphData=null;if(rwArtistViews.has(id))drawArtist({...rwArtistViews.get(id),artist:{...rwArtistViews.get(id).artist,followed:true}},id);}return result;}return rwHandlePrecision(action,b);};
  const rwPollCarousel=poll;poll=async()=>{await rwPollCarousel();const slide=$('.rw-banner-now'),t=player?.item;if(!slide||!t||slide.dataset.trackId===t.id)return;slide.dataset.trackId=t.id;const title=slide.querySelector('h2'),artists=slide.querySelector('p:not(.eyebrow)'),label=slide.querySelector('.rw-record-label');if(title)title.textContent=t.name;if(artists)artists.textContent=t.artists?.map(a=>a.name).join(', ')||'';if(label)label.innerHTML=image(t.album?.images?.[0]?.url)||'<span>≈</span>';};
