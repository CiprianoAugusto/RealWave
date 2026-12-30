  // Preference calibration, persistent artwork and a fixed-now / rotating-discovery bento.
  const rwCardsV7=rwArtistCards;rwArtistCards=(artists,limit=Infinity)=>rwCardsV7(artists.filter(a=>/^[A-Za-z0-9]{22}$/.test(rwSpotifyId(a))),limit);
  rwBanner=function(){const t=player?.item,slides=rwBannerSlides().filter(s=>s.kind!=='now');rwCarouselIndex%=Math.max(1,slides.length);return `<section class="rw-bento"><button class="rw-banner-now rw-now-card" data-action="rwExpand" data-track-id="${E(t?.id||'')}" aria-label="${rwText("Expand player")}"><p class="eyebrow">${rwText("NOW PLAYING")}</p><div class="rw-record ${player?.is_playing?'is-playing':''}"><div class="rw-record-label">${image(t?.album?.images?.[0]?.url)}</div></div><h2>${E(t?.name||rwText("Up next"))}</h2><p class="rw-now-artists">${E(t?.artists?.map(a=>a.name).join(', ')||rwText("Choose a song"))}</p></button><div class="rw-banner rw-banner-v6 rw-carousel rw-features" aria-roledescription="carrossel" aria-label="${rwText("Discoveries")}">${slides.map((s,i)=>`<button class="rw-slide rw-banner-feature ${i===rwCarouselIndex?'is-active':''}" data-rw-slide="${i}" aria-hidden="${i!==rwCarouselIndex}" data-action="${s.action}" ${s.id?`data-id="${E(s.id)}" data-spotify-id="${E(s.spotifyId)}"`:''}><div class="rw-banner-copy"><p class="eyebrow">${E(s.label)}</p><h2>${E(s.title)}</h2><p>${E(s.subtitle)}</p></div>${s.image?`<div class="rw-banner-art">${image(s.image,s.title)}</div>`:`<div class="rw-banner-orbit">${rwIcon('shuffle')}</div>`}</button>`).join('')}<div class="rw-carousel-controls"><button data-action="rwCarouselPrev" aria-label="${rwText("Previous banner")}">‹</button>${slides.map((_,i)=>`<button data-action="rwCarouselDot" data-id="${i}" class="${i===rwCarouselIndex?'active':''}" aria-label="Banner ${i+1}" aria-current="${i===rwCarouselIndex}"></button>`).join('')}<button data-action="rwCarouselNext" aria-label="${rwText("Next banner")}">›</button></div></div></section>`+rwDashboard();};
  const rwPollV8=poll;poll=async()=>{await rwPollV8();const card=$('.rw-now-card'),record=card?.querySelector('.rw-record');if(record)record.classList.toggle('is-playing',!!player?.is_playing);};
  const rwArtworkQueue=[];let rwArtworkActive=0;
  function rwArtworkPump(){while(rwArtworkActive<4&&rwArtworkQueue.length){const {url,resolve,reject}=rwArtworkQueue.shift();rwArtworkActive++;(async()=>{let blob;try{blob=await RealWaveArtworkCache.read(url);}catch{}if(!blob){let response;for(let attempt=0;attempt<2;attempt++){try{response=await fetch('http://127.0.0.1:'+rwData.connection.port+'/v1/artwork?url='+encodeURIComponent(url),{headers:{'X-RealWave-Token':rwData.connection.token},cache:'force-cache',signal:AbortSignal.timeout(10000)});if(!response.ok||!response.headers.get('Content-Type')?.startsWith('image/'))throw Error(rwText("Image unavailable"));break;}catch(e){if(attempt===1)throw e;}}blob=await response.blob();if(!blob.size)throw Error(rwText("Empty image"));RealWaveArtworkCache.remember(url,blob).catch(()=>{});}return globalThis.URL.createObjectURL(blob);})().then(resolve,reject).finally(()=>{rwArtworkActive--;rwArtworkPump();});}}
  rwArtworkImage=async img=>{const url=img.dataset.rwArtwork;if(!url||!img.isConnected||img.dataset.rwArtLoading)return;img.dataset.rwArtLoading='1';try{let ready=rwArtworkUrls.get(url);if(!ready){let work=rwArtworkPending.get(url);if(!work){work=new Promise((resolve,reject)=>{rwArtworkQueue.push({url,resolve,reject});rwArtworkPump();});rwArtworkPending.set(url,work);work.then(value=>rwArtworkUrls.set(url,value)).finally(()=>rwArtworkPending.delete(url)).catch(()=>{});}ready=await work;}if(img.isConnected){img.src=ready;img.classList.remove('rw-placeholder-art');delete img.dataset.rwArtwork;}}catch{if(img.isConnected){img.addEventListener('error',()=>{img.src=rwFallbackArt;img.classList.add('rw-placeholder-art');},{once:true});img.src=url;delete img.dataset.rwArtwork;}}finally{delete img.dataset.rwArtLoading;}};
  let rwTaste=null,rwTasteLoading=false,rwTasteDraft=[],rwTasteSearching=false,rwTasteSaving=false,rwTasteLoadedAt=0;
  function rwReferencesChanged(){
    const keys=artists=>artists.map(a=>rwSpotifyId(a)||a.id).join('|');
    return keys(rwTasteDraft)!==keys(rwTaste?.references||[]);
  }
  async function rwLoadTaste(){
    if(rwTasteLoading||!rwData?.accountId||rwTasteSaving||rwMixSaving)return;
    const account=rwData.accountId;
    rwTasteLoading=true;
    try{
      const data=await rwLocal('/v1/taste?accountId='+encodeURIComponent(account));
      if(account!==rwData.accountId||rwTasteSaving||rwMixSaving||rwMixDraft||rwReferencesChanged())return;
      rwTaste=data;rwTasteLoadedAt=Date.now();rwTasteDraft=[...(data.references||[])];
      rwAfterInteraction('taste',()=>{
        if(page!=='settings')return;
        const mix=$('.rw-mix'),taste=$('.rw-settings-taste');
        if(mix&&!rwMixDraft)mix.outerHTML=rwMixPanel();
        if(taste&&!$('#rwTasteForm'))taste.innerHTML=rwTastePanel();
      });
    }catch(e){toast(e.message);}finally{rwTasteLoading=false;}
  }
  function rwTasteReferences(){
    return rwTasteDraft.map((a,i)=>`<span class="rw-reference">${image(a.image||a.images?.[0]?.url,a.name)}<span>${E(a.name)}</span><button type="button" data-action="rwTasteRemove" data-id="${i}" aria-label="${rwText("Remove reference")} ${E(a.name)} ${rwText("from references")}">×</button></span>`).join('')||('<p class="muted compact">'+rwText("Without references, your listening and subgenre mix guide recommendations.")+'</p>');
  }
  function rwPaintReferences(){
    if(!$('#rwTasteForm'))return;
    $('#rwTasteReferences').innerHTML=rwTasteReferences();
    $('#rwTasteCount').textContent=rwTasteDraft.length+(' '+rwText("of 5")+'');
    for(const el of $('#rwTasteForm').querySelectorAll('button,input')){
      el.disabled=rwTasteSaving||(rwTasteDraft.length>=5&&el.matches('#rwTasteQuery,[data-action=rwTasteSearch]'));
    }
  }
  function rwTastePanel(){
    if(!rwTasteLoading&&(!rwTaste||Date.now()-rwTasteLoadedAt>300000&&!rwMixDraft&&!rwReferencesChanged()))setTimeout(rwLoadTaste,0);
    const disabled=rwTasteSaving||rwTasteDraft.length>=5?'disabled':'';
    return `<section class="panel rw-settings-card">
      <p class="eyebrow">${rwText("MUSIC PREFERENCES")}</p>
      <div class="section-head"><h2>${rwText("Your discovery preferences")}</h2><span class="badge" id="rwTasteCount" aria-live="polite">${rwTasteDraft.length} ${rwText("of 5")}</span></div>
      <p>${rwText("Choose up to five reference artists. RealWave favors artists similar to your choices within each relevant subgenre while keeping the percentages you set.")}</p>
      ${!rwTaste?rwSpinner():`<form id="rwTasteForm" class="form">
        <div class="rw-taste-fields">
          <div><label for="rwTasteQuery">${rwText("Find artist")}</label>
            <div class="rw-reference-search"><input type="search" id="rwTasteQuery" placeholder="${rwText("Artist or band name")}" ${disabled}><button type="button" class="secondary" data-action="rwTasteSearch" ${disabled}>${rwText("Search")}</button></div>
            <div id="rwTasteResults" aria-live="polite"></div>
          </div>
          <div><span class="muted">${rwText("Your references")}</span><div id="rwTasteReferences" class="rw-references">${rwTasteReferences()}</div></div>
        </div>
        <div class="toolbar"><button class="primary" ${rwTasteSaving?'disabled':''}>${rwTasteSaving?rwText("Saving…"):rwText("Save references")}</button></div>
      </form>`}</section>`;
  }
  const rwSettingsV8=settings;settings=()=>rwSettingsV8()+rwTastePanel();
  let rwArtistsChecking=false;
  async function rwVerifyArtists(){if(rwArtistsChecking||rwData?.status.settings?.activityPaused||!rwData?.accountId||!rwStatus.online)return;rwArtistsChecking=true;try{const data=await rwLocal('/v1/artists/pending?accountId='+encodeURIComponent(rwData.accountId)),resolutions=[];for(const a of data.artists||[]){if(document.hidden||rwData.status.settings?.activityPaused)break;try{const id=await rwResolve(a,'artist'),view=await call('artist',{id});if(!view.artist?.name)throw Error(rwText("Details unavailable"));resolutions.push({artistId:a.id,spotifyId:id,status:'resolved',nativeArtist:{id,name:view.artist.name,images:view.artist.images||[]}});}catch(e){if(e.status===429||e.retryAt)break;resolutions.push({artistId:a.id,status:/several artists|ambiguous|mais de um|ambígu/i.test(e.message)?'ambiguous':'not_found'});}}if(resolutions.length){await rwLocal('/v1/artists/resolve',{resolutions});await rwData.discover();}}catch{}finally{rwArtistsChecking=false;}}
  const rwHistoryV8=rwHistoryPage;rwHistoryPage=()=>rwHistoryV8().replace('<div class="toolbar">',`<div class="toolbar rw-history-toolbar">${btn('rwHistoryPlay',rwIcon('play')+(' '+rwText("Play songs")+''),'primary')}${btn('rwHistoryShuffle',rwIcon('shuffle')+(' '+rwText("Shuffle")+''),'secondary')}`);
  let rwHistoryPlaying=false;
  async function rwPlayHistory(shuffle){if(rwHistoryPlaying)return;rwHistoryPlaying=true;const buttons=[...document.querySelectorAll('[data-action=rwHistoryPlay],[data-action=rwHistoryShuffle]')];buttons.forEach(b=>b.disabled=true);try{const data=await rwLocal('/v1/recommendations/history/tracks?accountId='+encodeURIComponent(rwData.accountId)),tracks=data.tracks||[];if(!tracks.length)throw Error(rwText("No confirmed tracks in history yet."));await call('playTracks',{uris:tracks.map(t=>'spotify:track:'+t.spotify_id),shuffle});toast(tracks.length+(' '+rwText("songs from history")+'')+(shuffle?(' '+rwText("in shuffle mode.")+''):'.'));await poll();}finally{rwHistoryPlaying=false;buttons.forEach(b=>b.disabled=false);}}
  const rwHandleV8=handle;handle=async(action,b)=>{
    if(action==='rwHistoryPlay'||action==='rwHistoryShuffle'){await rwPlayHistory(action==='rwHistoryShuffle');return;}
    if(action==='rwTasteRemove'){
      if(!rwTasteSaving){rwTasteDraft.splice(Number(b.dataset.id),1);rwPaintReferences();}
      return;
    }
    if(action==='rwTasteSearch'){
      if(rwTasteSearching||rwTasteSaving||rwTasteDraft.length>=5)return;
      const query=$('#rwTasteQuery'),results=$('#rwTasteResults'),q=query.value.trim();
      if(!q){query.focus();return;}
      rwTasteSearching=true;b.disabled=true;b.textContent=rwText("Searching…");
      try{
        const r=await call('search',{q,type:'artist'});
        if(query.value.trim()!==q||!results.isConnected)return;
        results.innerHTML=(r.items||[]).filter(a=>rwSpotifyId(a)&&!rwTasteDraft.some(x=>rwSpotifyId(x)===rwSpotifyId(a))).slice(0,6).map(a=>`<button type="button" data-action="rwTasteReference" data-id="${E(rwStore(a,'artist'))}">${image(a.images?.[0]?.url,a.name)}<span>${E(a.name)}</span><span>＋</span></button>`).join('')||('<p>'+rwText("No new references found.")+'</p>');
      }finally{rwTasteSearching=false;b.disabled=rwTasteSaving||rwTasteDraft.length>=5;b.textContent=rwText("Search");}
      return;
    }
    if(action==='rwTasteReference'){
      const a=rwEntities.get(b.dataset.id),id=a&&rwSpotifyId(a);
      if(!id||rwTasteSaving)return;
      if(rwTasteDraft.length>=5)throw Error(rwText("Choose up to five artists."));
      if(!rwTasteDraft.some(x=>rwSpotifyId(x)===id))rwTasteDraft.push({...a,spotify_id:id});
      rwPaintReferences();$('#rwTasteResults').innerHTML='';$('#rwTasteQuery').value='';return;
    }
    return rwHandleV8(action,b);
  };
  async function rwSaveTaste(){
    if(rwTasteSaving||!rwTaste)return;
    if(rwMixSaving){toast(rwText("Wait for the mix update to finish."));return;}
    rwTasteSaving=true;rwPaintReferences();
    const button=$('#rwTasteForm .primary');
    if(button)button.textContent=rwText("Saving…");
    try{
      const saved=await rwLocal('/v1/taste',{revision:rwTaste.revision,
        referenceArtistIds:rwTasteDraft.filter(a=>!rwSpotifyId(a)).map(a=>a.id),
        references:rwTasteDraft.filter(a=>rwSpotifyId(a)).map(a=>({id:rwSpotifyId(a),name:a.name,images:a.images||a.image&&[{url:a.image}]||[]}))});
      rwTaste={...rwTaste,...saved};rwTasteDraft=[...saved.references];rwReleaseData=null;
      toast(rwMixDraft?rwText("References saved. Save the mix changes too."):rwText("References saved. Updating recommendations."));
      await rwData.discover();await rwFetchInsights();
    }finally{
      rwTasteSaving=false;rwPaintReferences();
      const save=$('#rwTasteForm .primary');if(save)save.textContent=rwText("Save references");
    }
  }
  document.addEventListener('submit',safe(async e=>{if(e.target.id!=='rwTasteForm')return;e.preventDefault();await rwSaveTaste();}));
  document.addEventListener('keydown',e=>{if(e.target.id==='rwTasteQuery'&&e.key==='Enter'){e.preventDefault();$('#rwTasteQuery').parentElement.querySelector('button').click();}});
  setTimeout(rwVerifyArtists,5000);setInterval(()=>{if(page==='discover'&&!document.hidden)rwVerifyArtists();},10*60000);
