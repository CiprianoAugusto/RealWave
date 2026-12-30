  // Account-scoped profile and controls share the existing settings grid.
  let rwHighlightIndex=0,rwDailyIndex=0,rwDailyAt=Date.now(),rwCuratorCatalogBusy=false,rwCuratorSources=null,rwCuratorVersionSeen='',rwDailyVersionSeen='',rwCuratorStudyCache=new Map(),rwV11Disposed=false;
  let rwFixedProfile=null,rwProfileAccount='',rwProfileLoading=false,rwProfileBusy=false;
  function rwAcceptProfile(account,value){
    if(!account||rwData?.accountId!==account||!value?.profile)return;
    if(rwProfileAccount===account&&rwFixedProfile&&rwFixedProfile.createdAt>=value.createdAt)return;
    rwProfileAccount=account;rwFixedProfile=value;
    const node=$('#rwCuratorProfile');if(node)node.outerHTML=rwCuratorProfile();
  }
  async function rwReadProfile(){
    const account=rwData?.accountId;if(!account||rwProfileLoading||rwProfileAccount===account&&rwFixedProfile)return;
    rwProfileLoading=true;
    try{
      const cached=await RealWaveViewCache.read(account,'fixed-profile').catch(()=>null);
      rwAcceptProfile(account,cached);
      const value=(await rwLocal('/v1/curator/profile?accountId='+encodeURIComponent(account))).profile;
      rwAcceptProfile(account,value);
      if(value?.profile&&value.createdAt!==cached?.createdAt)await RealWaveViewCache.append(account,'fixed-profile',value);
    }catch{}finally{rwProfileLoading=false;}
  }
  function rwCuratorProfile(){const c=rwChatGPT?.curationState,p=rwProfileAccount===rwData?.accountId?rwFixedProfile:null,name=S.user?.display_name||S.user?.name||rwText("You");return `<section class="rw-curator-profile" id="rwCuratorProfile"><div class="rw-profile-heading"><div><p class="eyebrow">${rwText("YOUR MUSICAL PERSPECTIVE")}</p><h2>${E(name)} ${rwText("as a curator")}</h2><p class="muted">${rwText("How you listen to music.")}</p></div><div class="toolbar">${btn('rwUpdateProfile',rwProfileBusy||c?.profilePending?rwText("Updating…"):rwText("Refresh"),'secondary',rwProfileBusy||c?.profilePending?'disabled':'')}</div><div class="rw-profile-record" aria-hidden="true"><div class="rw-mini-record"></div></div></div><p class="rw-profile-description">${E(p?.profile||rwText("Connect ChatGPT in Settings to generate your listening profile."))}</p>${p?.dimensions?.length?`<div class="rw-profile-dimensions">${p.dimensions.map(d=>`<div><h3>${E(d.name)}</h3><p>${E(d.description)}</p></div>`).join('')}</div>`:''}${p?.currentDirection?`<div class="rw-profile-moment"><span>${rwText("Your current listening")}</span><p>${E(p.currentDirection)}</p></div>`:''}${p?.discoveryDirections?.length?`<div class="rw-profile-directions">${p.discoveryDirections.map(d=>`<span>${E(d)}</span>`).join('')}</div>`:''}</section>`;}
  rwChatGPTPanel=()=>{const c=rwChatGPT,s=c?.curationState,cycle=s?.cycle;return `<section class="panel rw-settings-card rw-settings-connection" id="rwChatGPT"><p class="eyebrow">${rwText("AI CURATION")}</p><div class="section-head"><h2>${rwText("Your music curator")}</h2><span class="badge">${!c||c.statusUnavailable?rwText("Checking connection…"):c.connected?rwText("CONNECTED"):rwText("OPTIONAL")}</span></div><p>${rwText("Your mix, map and history work without ChatGPT. Connect your account for profile and artist analysis, explanations and a second look at recommendations. Playlists with custom instructions require this review.")}</p><p>${rwText("Enable web search for new Global Radar selections, editorial sources and verification of playlist requests. Relevant music data is sent to ChatGPT during curation.")}</p>${!c||c.statusUnavailable&&!c.connected?`<p role="status">${rwText("Checking connection…")}</p>`:!c.connected?`<div class="toolbar">${btn('rwChatGPTConnect',c?.pending?rwText("Continue in browser"):rwText("Continue with ChatGPT"),'rw-chatgpt-login',rwAIAction?'disabled':'')}</div>${c?.pending?('<p role="status">'+rwText("Finish authorization in Chrome. Your connection will appear here.")+'</p>'):''}`:`<p class="muted compact">${E(c.email||rwText("ChatGPT account connected"))}</p><form id="rwCuratorConnection" class="form">${rwModelPicker(c)}<label class="rw-check"><input type="checkbox" name="enabled" ${c.enabled?'checked':''}><span>${rwText("Background curation")}</span></label><label class="rw-check"><input type="checkbox" name="webSearch" ${c.webSearch?'checked':''}><span>${rwText("Research artists, albums and reviews")}</span></label><div class="toolbar"><button class="secondary" ${rwAIAction?'disabled':''}>${rwText("Save")}</button>${btn('rwChatGPTConnect',rwText("Reconnect"),'subtle',rwAIAction?'disabled':'')}</div></form>`}<div id="rwCuratorStatus">${cycle&&!cycle.published?`<div class="rw-curator-progress" role="status"><span class="rw-node-loading"></span><div><b>${rwText("Preparing your next selection")}</b><p>${cycle.reviewed} ${rwText('of')} ${cycle.total} ${rwText("selections reviewed")}${s?.current?' · '+E(s.current.artist||s.current.label):''}</p></div></div>`:c?.configured?('<p class="muted compact">'+rwText("Curation follows your refresh schedule. Your ChatGPT plan limits apply.")+'</p>'):''}${s?.jobs?.find(j=>j.status==='retry')?`<p class="notice">${E(s.jobs.find(j=>j.status==='retry').payload?.error||rwText("Research will resume automatically."))}</p>`:''}${c?.error?`<p class="notice">${E(c.error)}</p>`:''}${s?.failed?btn('rwCuratorRetry',rwText("Resume pending research"),'secondary'):''}</div></section>`;};
  function rwCuratorLibraryCard(){const st=rwData?.libraryStatus,unavailable=(st?.playlists||[]).filter(p=>p.state==='unavailable');return `<section class="panel rw-settings-card"><p class="eyebrow">${rwText("LIBRARY")}</p><h2>${rwText("Your library, close at hand")}</h2><p>${rwText("Artists, playlists, artwork and details stay on this computer. Sync checks for changes.")}</p><div class="rw-settings-stats"><div><b>${rwNumber(rwStatus.followed||Object.values(S.artists||{}).filter(a=>a.followed).length)}</b><span>${rwText("Followed artists")}</span></div><div><b>${rwNumber(rwStatus.playlists||S.playlists?.length)}</b><span>Playlists</span></div></div><div class="toolbar">${btn('rwSyncData',rwData?.scan?rwText("Checking…"):rwText("Check for updates"),'primary',rwData?.scan?'disabled':'')}${btn('export',rwText("Export backup"),'subtle')}</div><p class="rw-sync-progress" role="status">${E(rwData?.scanProgress||'')}</p>${unavailable.length?btn('rwRetryUnavailable',(''+rwText("Resume")+' ')+unavailable.length+(' '+rwText("pending playlists")+''),'secondary'):''}<p class="muted compact">${st?.checkedAt?(''+rwText("Last check")+' ')+new Date(st.checkedAt).toLocaleString(rwText.locale):''}</p></section>`;}
  function rwSourceNotice(){
    const source=rwStatus.providers?.find(p=>p.pause_until>Date.now()&&p.last_error);
    if(!source?.last_error||source.state==='ready')return '';
    const next=source.pause_until>Date.now()?(' '+rwText("Retry in")+' ')+new Date(source.pause_until).toLocaleString(rwText.locale,{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+'.':'';
    return '<p class="notice" role="status">'+E((source.source==='labs'?'ListenBrainz Labs':source.source)+' · '+source.last_error+next)+(' '+rwText("Other sources keep working independently.")+'</p>');
  }
  function rwCuratorDataCard(){const studies=rwChatGPT?.curationState?.studies,jobs=rwStatus.jobs||[],pending=jobs.filter(j=>['pending','retry','running'].includes(j.status)).reduce((n,j)=>n+j.count,0);return `<section class="panel rw-settings-card" id="rwCuratorData"><p class="eyebrow">${rwText("MUSIC INFORMATION")}</p><h2>${rwText("Inside your collection")}</h2><p>${rwText("MusicBrainz, ListenBrainz, TheAudioDB and the curator supply biographies, styles, discographies and album details.")}</p>${studies?`<div class="rw-study-progress"><b>${rwNumber(studies.done)} ${rwText('of')} ${rwNumber(studies.total)}</b><span>${rwText("artists researched by the curator")}</span><progress max="${Math.max(1,studies.total)}" value="${studies.done}"></progress></div>`:''}<p class="muted compact">${rwText("Initial research may take time. Profiles are reused and revisited when a new album appears. You can keep listening.")}</p>${pending?`<p class="muted compact">${rwNumber(pending)} ${rwText("source requests running or queued.")}</p>`:''}<details class="rw-editorial-directory"><summary>${rwText("Discovery and review sources")}</summary><p>${rwText("Global Radar compares reviews, editorial selections and official awards from different regions.")}</p><div id="rwEditorialSources">${(rwCuratorSources||[]).filter(s=>s.kind!=='metadata').map(s=>`<span>${E(s.name)}</span>`).join('')||rwText("Checking music sources…")}</div></details></section>`;}
  let rwMixDraft=null,rwMixDrag=null,rwMixSaving=false;
  function rwMixPanel(){
    const rows=rwMixDraft||rwTaste?.mixRows,options=rwTaste?.mixOptions||[],minutes=rwTaste?.listeningMinutes||{};
    const ready=rows?.length>0,label=RealWaveGenres.styleLabel;
    return `<section class="panel rw-settings-card rw-mix"><p class="eyebrow">${rwText("SUBGENRE MIX")}</p>
      <div class="section-head"><h2>${rwText("Recommend more")}</h2>${ready?'<span class="badge">100%</span>':''}</div>
      <p>${rwText("Up to 20 subgenres from the past 90 days. Recent listening carries more weight.")}</p>
      ${ready?`<form class="form" id="rwMixForm">${rows.map((row,i)=>`<div class="rw-mix-row">
        <div class="rw-mix-name"><select data-mix-genre="${i}" aria-label="${rwText.portuguese?'Subgênero':'Subgenre'} ${i+1} ${rwText('of')} ${rows.length}" ${rwMixSaving?'disabled':''}>
          ${options.map(name=>`<option value="${E(name)}" ${name===row.name?'selected':rows.some(r=>r.name===name)?'disabled':''}>${E(label(name))} · ${minutes[name]===undefined?rwText("saved"):minutes[name]===0?'&lt;1 min':minutes[name]+' min'}</option>`).join('')}
        </select><output for="rwMix${i}">${row.percent}%</output></div>
        <input id="rwMix${i}" aria-label="${rwText('Percentage for')} ${E(label(row.name))}" data-mix="${i}" type="range" min="0" max="100" step="1" value="${row.percent}" aria-valuetext="${row.percent}%" ${rwMixSaving?'disabled':''}>
      </div>`).join('')}
      <div class="toolbar"><button type="submit" class="primary" ${rwMixSaving?'disabled':''}>${rwMixSaving?rwText("Saving…"):rwText("Save mix")}</button>${btn('rwMixReset',rwText("Balance"),'subtle',rwMixSaving?'disabled':'')}${rwTaste?.mix?btn('rwMixAuto',rwText("Return to automatic"),'subtle',rwMixSaving?'disabled':''):''}</div></form>
      <p class="muted compact">${rwText("Minutes are estimates. The sliders split the subgenre share. Without reference artists, this can guide up to 60% of picks. At least 40% comes from your listening, follows and Listen Later.")}</p>`:rwTaste?`<p class="muted">${rwText("Your library shapes the automatic mix. Listen for at least 30 seconds per track to unlock controls when subgenre data is available.")}</p>`:rwSpinner()}</section>`;
  }
  function rwPaintMix(namesChanged=false){
    for(const el of root.querySelectorAll('#rwMixForm [data-mix]')){
      const {name,percent}=rwMixDraft[Number(el.dataset.mix)],row=el.closest('.rw-mix-row');
      if(namesChanged){
        const select=row.querySelector('select');select.value=name;
        for(const option of select.options)option.disabled=option.value!==name&&rwMixDraft.some(r=>r.name===option.value);
        el.setAttribute('aria-label',(''+rwText("Percentage for")+' ')+RealWaveGenres.styleLabel(name));
      }
      el.value=percent;el.setAttribute('aria-valuetext',percent+'%');row.querySelector('output').textContent=percent+'%';
    }
  }
  document.addEventListener('input',e=>{
    const el=e.target;if(!el.matches?.('#rwMixForm [data-mix]'))return;
    if(rwMixDrag?.el!==el)rwMixDrag={el,rows:rwMixDraft||rwTaste.mixRows};
    rwMixDraft=RealWaveGenres.adjustMix(rwMixDrag.rows,Number(el.dataset.mix),Number(el.value));rwPaintMix();
  });
  document.addEventListener('change',e=>{
    const el=e.target;
    if(el===rwMixDrag?.el)rwMixDrag=null;
    if(!el.matches?.('#rwMixForm [data-mix-genre]')||rwMixSaving||!rwTaste)return;
    rwMixDrag=null;
    rwMixDraft=RealWaveGenres.replaceGenre(rwMixDraft||rwTaste.mixRows,Number(el.dataset.mixGenre),el.value,rwTaste.mixOptions);
    rwPaintMix(true);
  });
  document.addEventListener('submit',safe(async e=>{
    if(e.target.id!=='rwMixForm')return;
    e.preventDefault();if(rwMixSaving||!rwTaste)return;
    if(rwTasteSaving){toast(rwText("Wait for artist references to finish updating."));return;}
    rwMixSaving=true;const mix=rwMixDraft||rwTaste.mixRows;
    for(const el of e.target.querySelectorAll('button,input,select'))el.disabled=true;e.target.querySelector('.primary').textContent=rwText("Saving…");
    try{
      const saved=await rwLocal('/v1/taste/mix',{mix,revision:rwTaste.revision});
      rwTaste={...rwTaste,...saved,mixRows:mix};rwMixDraft=null;rwReleaseData=null;
      toast(rwReferencesChanged()?rwText("Mix saved. Save the changes to your references too."):rwText("Mix saved. Updating recommendations."));
      await rwData.discover();await rwFetchInsights();
    }finally{
      rwMixSaving=false;
      const form=$('#rwMixForm');
      if(form){for(const el of form.querySelectorAll('button,input,select'))el.disabled=false;form.querySelector('.primary').textContent=rwText("Save mix");}
    }
  }));
  const rwProfileHandle=handle;handle=async(action,b)=>{
    if(action==='rwMixAuto'&&!rwMixSaving){
      rwMixSaving=true;
      try{
        await rwLocal('/v1/taste/mix',{mix:null,revision:rwTaste.revision});
        rwTaste=await rwLocal('/v1/taste?accountId='+encodeURIComponent(rwData.accountId));
        rwMixDraft=rwMixDrag=rwReleaseData=null;
        await rwData.discover();await rwFetchInsights();
      }finally{rwMixSaving=false;const panel=$('.rw-mix');if(panel)panel.outerHTML=rwMixPanel();}
      return;
    }
    if(action==='rwMixReset'){rwMixDraft=RealWaveGenres.proportional((rwMixDraft||rwTaste.mixRows).map(r=>[r.name,1]));rwMixDrag=null;rwPaintMix();return;}
    if(action==='rwUpdateProfile'){
      if(rwProfileBusy)return;rwProfileBusy=true;b.disabled=true;
      try{await rwLocal('/v1/curator/profile',{});toast(rwText("Update requested. Your current profile remains available."));}
      finally{rwProfileBusy=false;b.disabled=false;await rwLoadChatGPT(true);}
      return;
    }
    return rwProfileHandle(action,b);
  };
  function rwSupportBar(){
    return `<div class="rw-support-bar"><button type="button" class="rw-support-button" data-action="rwDonate" aria-haspopup="dialog" aria-controls="dialog">
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M20.6 5.4a5.35 5.35 0 0 0-7.6 0l-1 1-1-1a5.37 5.37 0 0 0-7.6 7.6L12 21l8.6-8a5.35 5.35 0 0 0 0-7.6Z"/></svg>
      ${rwText("Help keep the project going")}</button></div>`;
  }
  function rwDonate(opener){
    const dialog=$('#dialog');
    if(dialog.open)return;
    const method=(id,name,url,alt)=>`<a class="rw-donate-method" href="${url}" rel="noopener noreferrer" target="_blank" aria-label="${E(rwText("Donate with"))} ${name}">
      <img width="222" height="222" src="${REALWAVE_DONATIONS[id]}" alt="${E(alt)}">
      <span>${name}<svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12 12 4M4 4h8v8"/></svg></span>
    </a>`;
    dialog.setAttribute('aria-labelledby','rwDonateTitle');
    dialog.setAttribute('aria-describedby','rwDonateHint');
    dialog.addEventListener('close',()=>{
      dialog.removeAttribute('aria-labelledby');
      dialog.removeAttribute('aria-describedby');
      if(!dialog.open&&opener?.isConnected)opener.focus({preventScroll:true});
    },{once:true});
    modal(`<section class="rw-donate">
      <h2 id="rwDonateTitle">${rwText("Help keep the project going")}</h2>
      <p id="rwDonateHint">${rwText("Scan a QR code or choose a payment method to donate.")}</p>
      <div class="rw-donate-methods">
        ${method('pix','Pix · LivePix','https://livepix.gg/augustocipriano',rwText("Pix donation QR code via LivePix"))}
        ${method('paypal','PayPal','https://www.paypal.com/qrcodes/p2pqrc/LKWGQKFEC5P4W',rwText("PayPal donation QR code"))}
      </div>
    </section>`);
  }
  settings=()=>{setTimeout(()=>{rwReadProfile();rwLoadChatGPT().catch(()=>{});rwLoadCuratorSources();},0);return intro(rwText("Settings"),rwText("Set the pace for new music."))+`<div class="rw-settings-grid">${rwCuratorProfile()}<section class="panel rw-settings-card"><p class="eyebrow">${rwText("ARTIFICIAL INTELLIGENCE")}</p><h2>${rwStatus.settings?.activityPaused?rwText("AI curation is paused."):rwText("AI curation is active.")}</h2><p>${rwText("Only ChatGPT research and curation are paused. Sync, metadata, recommendations and playback continue. Your schedule applies to all suggestions except Global Radar, which renews on Mondays.")}</p><button type="button" class="secondary" data-action="rwToggleActivity">${rwStatus.settings?.activityPaused?rwText("Resume AI"):rwText("Pause AI")}</button><label class="form">${rwText("Language")}<select id="rwLanguage">${[['auto',rwText('Automatic|language')],['pt','Português (Brasil)'],['en','English']].map(([v,l])=>'<option value="'+v+'" '+(rwText.preference===v?'selected':'')+'>'+l+'</option>').join('')}</select></label><div class="rw-live-pref"><h3>${rwText("Discographies and goals")}</h3><label class="rw-live-switch"><input id="rwLivePreference" type="checkbox" role="switch" ${rwShowLive()?'checked':''}><span>${rwText("Show live albums")}</span></label><p class="muted compact">${rwText("Also applies to artist pages, Listen Later and weekly albums.")}</p></div></section><section class="panel rw-settings-card rw-settings-renewal"><p class="eyebrow">${rwText("DISCOVERIES")}</p><h2>${rwText("How often to refresh")}</h2><p>${rwText("RealWave refreshes local suggestions and shows the curator’s review when ready.")}</p>${rwEditionLabel()}<form id="rwDataSettings" class="form"><label>${rwText("Refresh suggestions")}<select name="cadenceDays">${[1,3,4,5,7].map(n=>`<option value="${n}" ${n===Number(rwStatus.settings?.cadenceDays||4)?'selected':''}>${n===1?rwText("Daily"):n===7?rwText("Weekly"):(''+rwText("Every")+' ')+n+(' '+rwText("days")+'')}</option>`).join('')}</select></label>${rwSourceNotice()}<div class="toolbar"><button class="secondary">${rwText("Save schedule")}</button>${btn('rwRefresh',rwText("Refresh suggestions now"),'subtle')}</div></form><p class="muted compact">${rwText("Daily picks follow the calendar. Your recent listening can change throughout the day.")}</p></section>${rwChatGPTPanel()}${rwMixPanel()}<div class="rw-settings-taste">${rwTastePanel()}</div>${rwCuratorLibraryCard()}${rwCuratorDataCard()}${rwSupportBar()}</div>`;};
  const rwLoadChatGPTV11=rwLoadChatGPT;rwLoadChatGPT=async(...args)=>{const account=rwData?.accountId;await rwLoadChatGPTV11(...args);if(page==='settings'){
    const value=rwChatGPT?.curationState?.profile;
    if(value?.profile&&account===rwData?.accountId&&(!rwFixedProfile||value.createdAt>rwFixedProfile.createdAt)){
      rwAcceptProfile(account,value);RealWaveViewCache.append(account,'fixed-profile',value).catch(()=>{});
    }
    const update=$('[data-action=rwUpdateProfile]');if(update){
      const pending=!!(rwProfileBusy||rwChatGPT?.curationState?.profilePending),label=pending?rwText("Updating…"):rwText("Refresh");
      if(update.disabled!==pending)update.disabled=pending;
      if(update.textContent!==label)update.textContent=label;
    }
    let study=$('.rw-study-progress');if(!study&&rwChatGPT?.curationState?.studies){const card=$('#rwCuratorData');if(card)card.outerHTML=rwCuratorDataCard();study=$('.rw-study-progress');}if(study&&rwChatGPT?.curationState?.studies){const s=rwChatGPT.curationState.studies;const count=study.querySelector('b'),progress=study.querySelector('progress'),label=rwNumber(s.done)+' '+rwText('of')+' '+rwNumber(s.total);
      if(count.textContent!==label)count.textContent=label;
      if(progress.max!==Math.max(1,s.total))progress.max=Math.max(1,s.total);
      if(progress.value!==s.done)progress.value=s.done;}}};
  async function rwLoadCuratorSources(){if(rwCuratorSources||!rwData?.accountId)return;try{rwCuratorSources=(await rwLocal('/v1/curator/sources')).sources||[];const target=$('#rwEditorialSources');if(target)target.innerHTML=rwCuratorSources.map(s=>`<span>${E(s.name)}</span>`).join('');}catch{}}
  document.addEventListener('submit',safe(async e=>{if(e.target.id!=='rwCuratorConnection')return;e.preventDefault();if(rwAIAction)return;const f=new FormData(e.target);rwAIAction=true;try{await rwLocal('/v1/chatgpt/configure',{...(f.get('model')?{model:f.get('model')}:{}),enabled:f.has('enabled'),webSearch:f.has('webSearch')});delete e.target.dataset.dirty;await rwLoadChatGPT(true);toast(rwText("Curator preferences saved."));}finally{rwAIAction=false;rwChatGPTPaint();}}));

  function rwAlbumArtist(a){return a.artist_name||a.artist?.name||a.artists?.map(x=>x.name).join(', ')||S.albums?.find(x=>x.id===rwSpotifyId(a))?.artists?.map(x=>x.name).join(', ')||'';}
  function rwAlbumGenres(a){const ids=[a.artist?.spotify_id,a.artist?.id,...(a.nativeArtistIds||[]),...(a.artists||[]).map(x=>x.id)].filter(Boolean);const gs=[...(a.genres||[]),...(a.artist?.genres||[]),...ids.flatMap(id=>rwData?.overlay?.[id]?.genres||S.artists?.[id]?.genres||[])].map(g=>typeof g==='string'?g:g?.name).filter(Boolean);return [...new Set(gs)].slice(0,2);}
  function rwAlbumTags(a){const genres=rwAlbumGenres(a);return `<div class="rw-rec-tags rw-album-tags">${genres.length?tags(genres):''}</div>`;}
  rwAlbumCards=(albums,limit=Infinity)=>`<div class="grid rw-cards rw-album-grid">${RealWaveListening.visibleAlbums(albums,rwShowLive()).slice(0,limit).map(raw=>{const a={...raw,genres:rwAlbumGenres(raw)},id=rwStore(a,'album'),artist=rwAlbumArtist(a);return `<button class="card rw-album-card" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}" title="${E(artist+' · '+a.name)}"><div class="art">${image(a.image||a.images?.[0]?.url,a.name)||'<div class="rw-mini-record"></div>'}</div><h3>${E(a.name)}${a.release_date?` <small>· ${E(a.release_date.slice(0,4))}</small>`:''}</h3><p class="rw-album-artist">${E(artist)}</p>${rwAlbumTags(a)}</button>`;}).join('')}</div>`;
  const rwNewsSaving=new Set();
  function rwNewsSaved(id){return rwJournal?.items?.some(i=>i.list==='albums'&&i.status!=='archived'&&rwSpotifyId(i.entity)===id);}
  function rwNewsActions(a,id){const albumId=rwSpotifyId(a),artistId=rwSpotifyId(a.artist||a.artists?.[0]||{})||a.nativeArtistIds?.[0],saved=rwNewsSaved(albumId),busy=rwNewsSaving.has(albumId);if(!albumId)return '';return `<div class="rw-news-actions">${btn('rwNewsLater',RealWaveBrand.action(saved?'check':'plus')+'<span>'+(saved?rwText("On your list"):busy?rwText("Saving…"):rwText("Listen later"))+'</span>','secondary',`data-id="${E(id)}" data-album-id="${E(albumId)}" aria-label="${E((''+rwText("Save|400")+' ')+a.name+(' '+rwText("to listen later")+''))}" ${saved||busy?'disabled':''}`)}${artistId?btn('rwContextDiscography',rwIcon('play')+('<span>'+rwText("Play discography")+'</span>'),'secondary',`data-id="${E(artistId)}" title="${E((''+rwText("Play the discography of")+' ')+rwAlbumArtist(a))}"`):''}</div>`;}
  async function rwNewsLater(b){const a=rwEntities.get(b.dataset.id),id=rwSpotifyId(a||{});if(!a||!id||rwNewsSaving.has(id)||rwNewsSaved(id))return;rwNewsSaving.add(id);b.disabled=true;b.setAttribute('aria-busy','true');b.innerHTML=RealWaveBrand.action('plus')+('<span>'+rwText("Saving…")+'</span>');try{const item=await rwLocal('/v1/listening/item',{list:'albums',entity:{...a,id,spotify_id:id,type:'album',artists:a.artists||[a.artist].filter(Boolean)}});if(!item?.item_id)throw Error(rwText("Could not confirm the album on your list."));if(rwJournal){rwJournal.items=[item,...rwJournal.items.filter(i=>i.item_id!==item.item_id)];RealWaveViewCache.append(rwData.accountId,'journal-v9',rwJournal).catch(()=>{});}for(const button of document.querySelectorAll('[data-action=rwNewsLater]'))if(button.dataset.albumId===id){button.innerHTML=RealWaveBrand.action('check')+('<span>'+rwText("On your list")+'</span>');button.disabled=true;button.removeAttribute('aria-busy');}rwFetchJournal().catch(()=>{});toast(rwText("Album saved to Listen Later."));}catch(e){b.disabled=false;b.innerHTML=RealWaveBrand.action('plus')+('<span>'+rwText("Listen later")+'</span>');throw e;}finally{rwNewsSaving.delete(id);b.removeAttribute('aria-busy');}}
  function rwNewsCarousel(albums,{kind='highlight',index=0}={}){if(!albums.length)return '';index%=Math.min(3,albums.length);return `<div class="rw-news-carousel" data-news-kind="${kind}" aria-roledescription="carrossel">${albums.slice(0,3).map((raw,i)=>{const a={...raw,genres:rwAlbumGenres(raw)},id=rwStore(a,'album'),daily=kind==='daily',evidence=(daily?a.releaseEvidence:a.editorialEvidence)||[],headline=daily?(''+rwText("On this day,")+' ')+a.years+' '+(a.years===1?rwText("year"):'anos'):a.curatorHeadline||rwText("An album worth your time"),text=daily?a.curatorReason||rwText("Revisit this album on its anniversary."):evidence.length?a.curatorReason:a.audience?.source==='listenbrainz'&&a.audience.growth>0?(''+rwText("This release gained")+' ')+rwNumber(a.audience.growth)+(' '+rwText("listeners between ListenBrainz measurements.")+''):a.curatorReason||rwText("A release that fits your listening habits.");return `<article class="rw-news-slide ${i===index?'active':''}" data-news-index="${i}" aria-hidden="${i!==index}"><button class="rw-news-cover" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}">${image(a.image||a.images?.[0]?.url,a.name)||'<div class="rw-mini-record"></div>'}</button><div class="rw-news-copy"><p class="eyebrow">${daily?rwText("DAILY PICK"):evidence.length?rwText("CRITICS’ PICK"):rwText("PICKED FOR YOU")}</p><h3>${E(headline)}</h3><button class="rw-news-title" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}"><b>${E(a.name)}</b><span>${E(rwAlbumArtist(a))}</span></button>${rwAlbumTags(a)}<p>${E(text)}</p>${daily&&a.anniversaryDate?`<p class="rw-anniversary-date">${rwText("Originally released on")} ${E(a.anniversaryDate.split('-').reverse().join('/'))}${a.anniversaryCountry?' · '+E(a.anniversaryCountry):''}</p>`:''}${rwNewsActions(a,id)}${!daily&&evidence.length?`<div class="rw-news-sources">${evidence.slice(0,2).map(s=>`<a href="${E(s.url)}" target="_blank" rel="noreferrer">${E(s.name)}</a>`).join(' · ')}</div>`:''}</div></article>`;}).join('')}<div class="rw-news-controls">${albums.slice(0,3).map((_,i)=>btn('rwNewsSelect',String(i+1),i===index?'active':'',`data-kind="${kind}" data-index="${i}" aria-label="${kind==='daily'?rwText("Daily pick"):rwText("Highlight")} ${i+1}" aria-current="${i===index}"`)).join('')}</div></div>`;}
  rwHighlights=()=>{const albums=rwReleaseData?.highlights||rwFeed?.highlights||[];return albums.length?rwNewsCarousel(albums,{kind:'highlight',index:rwHighlightIndex}):rwEmpty(rwText("More highlights are coming"));};
  function rwRadar(){const albums=rwReleaseData?.globalRadar||rwFeed?.globalRadar||[];return rwSection(rwText("Global Radar"),albums.length?`<div class="rw-radar-carousel" role="region" aria-label="${rwText("Global Radar")}" aria-roledescription="carrossel"><div class="rw-radar-controls"><span class="rw-radar-count" aria-live="polite">${albums.length} ${rwText("albums")}</span>${btn('rwRadarMove','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>','secondary','data-direction="-1" aria-label="'+rwText("Previous albums")+'"')}${btn('rwRadarMove','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>','secondary','data-direction="1" aria-label="'+rwText("Next albums")+'"')}</div><div class="rw-radar-grid" tabindex="0" aria-label="${rwText("Global Radar albums · use the arrows to browse")}">${albums.map(a=>{const id=rwStore(a,'album');return `<article class="rw-radar-card"><button data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}" class="rw-radar-cover">${image(a.image||a.images?.[0]?.url,a.name)||'<div class="rw-mini-record"></div>'}</button><div><p class="eyebrow">${E(a.region||rwText("AROUND THE WORLD"))}</p><h3>${E(a.curatorHeadline||a.name)}</h3><button class="rw-news-title" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}"><b>${E(a.name)}</b><span>${E(rwAlbumArtist(a))}</span></button>${rwAlbumTags(a)}<p>${E(a.curatorReason||'')}</p><div class="rw-news-sources">${(a.editorialEvidence||[]).slice(0,3).map(e=>`<a href="${E(e.url)}" target="_blank" rel="noreferrer">${E(e.name)}${e.verdict==='winner'?(' · '+rwText("award")+''):''}</a>`).join(' · ')}</div></div></article>`;}).join('')}</div></div>`:rwEmpty(rwText("Your next listen could come from anywhere"),!rwChatGPT?.configured||!rwChatGPT?.webSearch?rwText("Connect ChatGPT and enable web search for new editorial picks."):rwFeed?.radarState==='empty'?rwText("No albums had enough verified sources for this selection."):rwText("Gathering albums with strong reviews.")),rwText("Critically acclaimed albums from around the world, including styles beyond your usual picks."));}
  function rwEditionLabel(){return '<p class="muted compact" id="rwEdition" role="status">'+E(rwEditionText())+'</p>';}
  function rwEditionText(){
    const f=rwFeed,when=t=>new Date(t).toLocaleString(rwText.locale,{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
    const state=!rwStatus.online?(rwStatus.error?rwText("Local service unavailable"):rwText("Checking local service…")):f?.curationPending?rwText("Curation in progress"):f?.nextRefreshAt>Date.now()?(''+rwText("Next refresh on")+' ')+when(f.nextRefreshAt):rwText("Waiting for refresh");
    return (f?.createdAt?(''+rwText("Selection from")+' ')+when(f.createdAt)+' · ':'')+state;
  }
  function rwDailySection(){
    return rwDailyData?.items?.length?rwSection(rwText("Release anniversaries"),rwNewsCarousel(rwDailyData.items,{kind:'daily',index:rwDailyIndex}),rwText("Selected for this edition.")):'';
  }
  function rwHomeArtists(){
    const f=rwFeed||{};
    let html='';
    const shown=new Set([...(f.newArtists||[]),...(f.outsideMainstream||[]),...(f.rediscover||[]),...(rwAdditions?.artists||[])].map(a=>a.spotify_id||a.id));
    const mix=(f.weeklyMix||[]).filter(a=>!shown.has(a.spotify_id||a.id)&&!rwData.overlay?.[a.spotify_id]?.followed);
    if(mix.length)html+=rwSection(rwText("Your discovery mix"),rwDiscoveryActions(rwArtistCards(mix),'artist'),rwText("Artists that match the styles you enjoy."));
    html+=rwSection(rwText("Recent additions"),rwAdditions?.artists?.length?rwArtistCards(rwAdditions.artists):rwEmpty(rwText("Follow artists to find new connections")),rwText("Connections to your recent discoveries."));
    return html;
  }
  function rwPlaylistSection(group){
    const id=E(group.playlist.id);
    return rwSection(rwText("This belongs in “")+group.playlist.name+'”',rwTrackRows(group.tracks),group.intent||rwText("Suggested from tracks on your playlist."),btn('rwPlaylistSuggestions',rwText("View picks"),'secondary',`data-id="${id}"`));
  }
  function rwEmptyPlaylists(){
    return rwSection(rwText("Playlist suggestions"),rwEmpty(rwFeed?.curationPending?rwText("The curator is reviewing your playlists"):rwText("No matching tracks yet"),rwText("Open Playlists in your Library to describe what you want to hear.")));
  }
  function rwPlaylistSections(){
    const groups=rwFeed?.playlists||[];
    return groups.length?groups.map(rwPlaylistSection).join(''):rwEmptyPlaylists();
  }
  function rwRefreshPlaylists(previous){
    const holder=$('#rwPlaylistSections');if(!holder||page!=='discover')return;
    const groups=rwFeed?.playlists||[];
    if(!groups.length){holder.innerHTML=rwEmptyPlaylists();return;}
    const saved=new Map((previous||[]).map(g=>[g.playlist.id,g]));
    const sections=new Map([...holder.children].map(el=>[el.querySelector('[data-action=rwPlaylistSuggestions]')?.dataset.id,el]));
    const keep=new Set(groups.map(g=>g.playlist.id));
    for(const [id,node] of sections)if(!keep.has(id))node.remove();
    for(const [i,g] of groups.entries()){
      const id=g.playlist.id,prev=sections.get(id);
      if(prev&&JSON.stringify(saved.get(id))===JSON.stringify(g))continue;
      if(prev)prev.outerHTML=rwPlaylistSection(g);
      else if(holder.children[i])holder.children[i].insertAdjacentHTML('beforebegin',rwPlaylistSection(g));
      else holder.insertAdjacentHTML('beforeend',rwPlaylistSection(g));
    }
    rwPlaylistShortcuts();
  }
  discover=()=>{rwLoadMetrics();if(!rwHeard&&!rwInsightsLoading)setTimeout(rwFetchInsights,0);const f=rwFeed||{},releases=rwReleaseData||f;let html=intro(rwText("Discover"),rwText("Where will your music take you?"))+rwEditionLabel()+`<form id="rwHomeSearch" class="toolbar rw-home-search"><input type="search" name="q" aria-label="${rwText("Search catalog")}" placeholder="${rwText("Find an artist, album or song")}" required><select name="type"><option value="artist">${rwText("Artists")}</option><option value="album">${rwText("Albums")}</option><option value="track">${rwText("Songs")}</option></select><button class="secondary">${rwText("Search")}</button></form>`+rwBanner();
    html+=`<div id="rwDailySection">${rwDailySection()}</div><section class="rw-section" id="rwHeardSection">${rwHeardMarkup()}</section><div id="rwHomeArtists">${rwHomeArtists()}</div>`;
    html+=rwSection(rwText("Highlights"),rwHighlights(),rwText("Three releases to spend time with."));
    html+=rwSection(rwText("New releases"),releases.newReleases?.length?rwDiscoveryActions(rwAlbumCards(releases.newReleases),'album'):rwEmpty(rwText("More releases are coming")));
    html+=rwSection(rwText("Albums to hear at least once"),releases.worthy?.length?rwDiscoveryActions(rwAlbumCards(releases.worthy),'album'):rwEmpty(rwText("Looking for records that stick with you")),rwText("Standout albums in your favorite styles by artists you don’t follow yet."));
    html+=rwRadar();
    html+=`<div id="rwPlaylistSections">${rwPlaylistSections()}</div>`;
    html+=rwSection(rwText("New artists"),f.newArtists?.length?rwDiscoveryActions(rwArtistCards(f.newArtists),'artist'):rwEmpty(rwText("New voices on the way")),rwText("Your favorite genres from artists you may have missed."));
    html+=rwSection(rwText("Beyond the mainstream"),f.outsideMainstream?.length?rwDiscoveryActions(rwArtistCards(f.outsideMainstream),'artist'):rwEmpty(rwText("Looking for under-the-radar artists")),rwText("Less familiar artists worth getting to know."));
    if(f.rediscover?.length)html+=rwSection(rwText("It’s been a while"),rwArtistCards(f.rediscover));return html;
  };
  function rwNewsSelect(kind,index){const car=$(`.rw-news-carousel[data-news-kind="${kind}"]`);if(!car)return;const count=car.querySelectorAll('[data-news-index]').length,indexed=(index+count)%count;for(const slide of car.querySelectorAll('[data-news-index]')){const active=Number(slide.dataset.newsIndex)===indexed;slide.classList.toggle('active',active);slide.setAttribute('aria-hidden',String(!active));}for(const button of car.querySelectorAll('[data-action=rwNewsSelect]')){const active=Number(button.dataset.index)===indexed;button.classList.toggle('active',active);button.setAttribute('aria-current',String(active));}if(kind==='daily')rwDailyIndex=indexed;else rwHighlightIndex=indexed;rwDailyAt=Date.now();}
  async function rwCheckCuratorCatalog(){if(rwV11Disposed||rwCuratorCatalogBusy||!rwData?.accountId||document.hidden)return;rwCuratorCatalogBusy=true;try{const {albums=[]}=await rwLocal('/v1/curator/catalog/pending?accountId='+encodeURIComponent(rwData.accountId));for(const a of albums.slice(0,8)){if(rwV11Disposed)break;try{const album=await rwVerifyRelease(a);await rwLocal('/v1/curator/catalog/resolve',{albumId:a.id,state:'verified',album});}catch(e){if(e.status===429||/timeout|timed out|aborted/i.test(e.message))break;await rwLocal('/v1/curator/catalog/resolve',{albumId:a.id,state:'unavailable',reason:e.message});}}if(albums.length){await rwData.discover();await rwFetchInsights();await rwDaily();}}catch{}finally{rwCuratorCatalogBusy=false;}}
  const rwAddSuggestedV11=rwAddSuggested;rwAddSuggested=async b=>{const track=rwEntities.get(b.dataset.id),playlist=b.dataset.playlist;await rwAddSuggestedV11(b);if(b.classList.contains('is-added')&&track)rwLocal('/v1/curator/activity',{kind:'playlist_add',entityId:rwSpotifyId(track)||track.id,contextId:playlist,entity:track}).catch(()=>{});};
  const rwHandleV11=handle;handle=async(action,b)=>{if(action==='rwDonate')return rwDonate(b);if(action==='rwNewsLater'){await rwNewsLater(b);return;}if(action==='rwNewsSelect'){rwNewsSelect(b.dataset.kind,Number(b.dataset.index));return;}if(action==='rwCuratorRetry'){await rwLocal('/v1/curator/retry',{});await rwLoadChatGPT(true);toast(rwText("Pending searches will resume."));return;}const value=await rwHandleV11(action,b);if(['saveAlbum','saveTrack'].includes(action))rwLocal('/v1/curator/activity',{kind:action==='saveAlbum'?'album_save':'track_save',entityId:b.dataset.id,entity:action==='saveAlbum'?S.albums?.find(a=>a.id===b.dataset.id):S.tracks?.[b.dataset.id]}).catch(()=>{});return value;};
  async function rwStudyForArtist(id){const key=rwData.accountId+'|'+id,old=rwCuratorStudyCache.get(key);if(old&&Date.now()-old.at<3600000)return old.study;const value=await rwLocal('/v1/curator/artist?'+new URLSearchParams({accountId:rwData.accountId,id}));rwCuratorStudyCache.set(key,{at:Date.now(),study:value.study});return value.study;}
  async function rwShowStudy(id,albumId=null){try{const study=await rwStudyForArtist(id);if(!study?.identified||!$('#dialog').open||$('#rwMusicalStudy'))return;if(albumId?rwDetail?.type!=='album'||rwDetail.id!==albumId:rwDetail?.type!=='artist'||rwDetail.id!==id)return;let text=study.biography,sources=study.sources||[],extra=study.styleNotes;if(albumId){const album=study.albums?.find(a=>a.spotify_id===albumId||a.id===albumId||a.id==='spotify:'+albumId);if(!album)return;text=album.description;sources=album.sources;extra=[album.label?(''+rwText("Label|330")+' ')+album.label:'',album.credits?.map(c=>c.name+' · '+c.role).join(' / ')].filter(Boolean).join(' · ');}if(!text)return;$('#modal').insertAdjacentHTML('beforeend',`<section id="rwMusicalStudy" class="panel mt"><p class="eyebrow">${rwText("A CLOSER LOOK AT")} ${albumId?rwText("THE ALBUM"):rwText("THE ARTIST")}</p><p>${E(text)}</p>${extra?`<p>${E(extra)}</p>`:''}<div class="rw-news-sources">${sources.slice(0,4).map(s=>`<a href="${E(s.url)}" target="_blank" rel="noreferrer">${E(s.name||s.title)}</a>`).join(' · ')}</div></section>`);}catch{}}
  const rwDrawArtistV11=drawArtist;drawArtist=(d,id)=>{rwDrawArtistV11(d,id);rwShowStudy(id);};const rwDrawAlbumV11=drawAlbum;drawAlbum=(d,id)=>{rwDrawAlbumV11(d,id);if(d.album?.artists?.[0]?.id)rwShowStudy(d.album.artists[0].id,id);};
  const rwV11Ticker=setInterval(()=>{if(page==='discover'&&!document.hidden&&!$('.rw-news-carousel:hover,.rw-news-carousel:focus-within')&&Date.now()-rwDailyAt>=10000&&!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches){rwNewsSelect('daily',rwDailyIndex+1);rwNewsSelect('highlight',rwHighlightIndex+1);}},1000);
  const rwV11CatalogTimer=setInterval(()=>rwCheckCuratorCatalog(),45000);setTimeout(()=>rwCheckCuratorCatalog(),10000);
  rwData?.onChange(client=>{
    const change=client.feed&&client.feed.id!==rwCuratorVersionSeen;
    if(change){
      rwCuratorVersionSeen=client.feed.id;
      rwWeeklyAt=0;if(page==='listening')rwLoadWeekly();
      rwDaily().catch(()=>{});
      rwReleaseData=client.feed;rwAdditions=client.feed.additions;
      rwHighlightIndex=0;
    }
    if(client.status.dailyPublicationId&&client.status.dailyPublicationId!==rwDailyVersionSeen){
      rwDailyVersionSeen=client.status.dailyPublicationId;rwDaily();
    }
    const edition=$('#rwEdition');
    if(edition){const label=rwEditionText();if(edition.textContent!==label)edition.textContent=label;}
  });
  let rwAlbumOverlaySeen=null;
  function rwRefreshAlbumLabels(){for(const card of document.querySelectorAll('.rw-album-card,.rw-news-slide,.rw-radar-card')){const target=card.matches('[data-action=rwAlbum]')?card:card.querySelector('[data-action=rwAlbum]'),a=rwEntities.get(target?.dataset.id);if(!a)continue;const tagsNode=card.querySelector('.rw-album-tags'),markup=tags(rwAlbumGenres(a));if(tagsNode&&tagsNode.innerHTML!==markup)tagsNode.innerHTML=markup;const artist=card.querySelector('.rw-album-artist'),name=rwAlbumArtist(a);if(artist&&artist.textContent!==name)artist.textContent=name;}}
  rwData?.onChange(client=>{if(client.overlay!==rwAlbumOverlaySeen){rwAlbumOverlaySeen=client.overlay;rwRefreshAlbumLabels();}});

  // Horizontal editorial cards: preserve position across background renders.
  let rwRadarPosition=0;
  function rwRadarUpdate(track){const cards=[...track.querySelectorAll('.rw-radar-card')],left=track.getBoundingClientRect().left,right=left+track.clientWidth,visible=cards.map((c,i)=>({i,b:c.getBoundingClientRect()})).filter(v=>v.b.right>left+12&&v.b.left<right-12),car=track.closest('.rw-radar-carousel');if(!car)return;const count=car.querySelector('.rw-radar-count');if(visible.length)count.textContent=(visible[0].i+1)+'–'+(visible.at(-1).i+1)+' de '+cards.length+(' '+rwText("albums")+'');car.querySelector('[data-direction="-1"]').disabled=track.scrollLeft<2;car.querySelector('[data-direction="1"]').disabled=track.scrollLeft>=track.scrollWidth-track.clientWidth-2;rwRadarPosition=track.scrollLeft;}
  function rwRadarMove(direction){const track=$('.rw-radar-grid');if(!track)return;const card=track.querySelector('.rw-radar-card'),step=(card?.getBoundingClientRect().width||track.clientWidth)+20;track.scrollBy({left:direction*step,behavior:globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
  const rwRadarHandle=handle;handle=async(action,b)=>{if(action==='rwRadarMove'){rwRadarMove(Number(b.dataset.direction));return;}return rwRadarHandle(action,b);};
  document.addEventListener('scroll',e=>{if(e.target.matches?.('.rw-radar-grid'))rwRadarUpdate(e.target);},true);
  document.addEventListener('keydown',e=>{if(!e.target.matches?.('.rw-radar-grid'))return;if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();if(e.key==='Home'||e.key==='End')e.target.scrollTo({left:e.key==='Home'?0:e.target.scrollWidth,behavior:'instant'});else rwRadarMove(e.key==='ArrowLeft'?-1:1);}});
  const rwRadarRender=render;render=(...args)=>{const value=rwRadarRender(...args);queueMicrotask(()=>{const track=$('.rw-radar-grid');if(track){track.scrollLeft=rwRadarPosition;rwRadarUpdate(track);}});return value;};
  const rwRadarResize=new ResizeObserver(()=>{const track=$('.rw-radar-grid');if(track)rwRadarUpdate(track);});rwRadarResize.observe(root.host);

  document.addEventListener('change',safe(async e=>{
    if(e.target.id!=='rwLanguage')return;
    const result=await rwLocal('/v1/language',{language:e.target.value});
    rwText.preference=result.language;
    toast(rwText("Open Spotify again to apply the language."));
  }));
