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
  function rwCuratorProfile(){const c=rwChatGPT?.curationState,p=rwProfileAccount===rwData?.accountId?rwFixedProfile:null,name=S.user?.display_name||S.user?.name||'Você';return `<section class="rw-curator-profile" id="rwCuratorProfile"><div class="rw-profile-heading"><div><p class="eyebrow">SEU OLHAR MUSICAL</p><h2>${E(name)} como curador</h2><p class="muted">Como você aprecia e ouve música.</p></div><div class="toolbar">${btn('rwUpdateProfile',rwProfileBusy||c?.profilePending?'Atualizando…':'Atualizar','secondary',rwProfileBusy||c?.profilePending?'disabled':'')}</div><div class="rw-profile-record" aria-hidden="true"><div class="rw-mini-record"></div></div></div><p class="rw-profile-description">${E(p?.profile||'Seu perfil fica salvo aqui após a primeira análise do curador.')}</p>${p?.dimensions?.length?`<div class="rw-profile-dimensions">${p.dimensions.map(d=>`<div><h3>${E(d.name)}</h3><p>${E(d.description)}</p></div>`).join('')}</div>`:''}${p?.currentDirection?`<div class="rw-profile-moment"><span>Seu momento de escuta</span><p>${E(p.currentDirection)}</p></div>`:''}${p?.discoveryDirections?.length?`<div class="rw-profile-directions">${p.discoveryDirections.map(d=>`<span>${E(d)}</span>`).join('')}</div>`:''}</section>`;}
  rwChatGPTPanel=()=>{const c=rwChatGPT,s=c?.curationState,cycle=s?.cycle;return `<section class="panel rw-settings-card rw-settings-connection" id="rwChatGPT"><p class="eyebrow">CURADORIA COM IA</p><div class="section-head"><h2>Seu curador musical</h2><span class="badge">${c?.configured?'CONECTADO':c?.connected?'PAUSADO':'OPCIONAL'}</span></div><p>Na renovação das sugestões, o ChatGPT revisa cada seleção junto com os algoritmos do RealWave: afinidade, descobertas, variedade e o que você já conhece.</p>${!c?.connected?`<div class="toolbar">${btn('rwChatGPTConnect',c?.pending?'Continuar login no navegador':'Continuar com ChatGPT','rw-chatgpt-login',rwAIAction?'disabled':'')}</div>${c?.pending?'<p role="status">Conclua a autorização no Chrome. Sua conexão aparecerá aqui.</p>':''}`:`<p class="muted compact">${E(c.email||'Conta ChatGPT conectada')}</p><form id="rwCuratorConnection" class="form"><label>Modelo<select name="model"><option value="">Automático · modelo leve</option>${(c.models||[]).map(m=>`<option value="${E(m.id)}" ${m.id===c.model?'selected':''}>${E(m.name)}</option>`).join('')}</select></label><label class="rw-check"><input type="checkbox" name="enabled" ${c.enabled?'checked':''}><span>Curadoria em segundo plano</span></label><label class="rw-check"><input type="checkbox" name="webSearch" ${c.webSearch?'checked':''}><span>Pesquisar artistas, discos e crítica especializada</span></label><div class="toolbar"><button class="secondary" ${rwAIAction?'disabled':''}>Salvar</button>${btn('rwChatGPTConnect','Reconectar','subtle',rwAIAction?'disabled':'')}</div></form>`}<div id="rwCuratorStatus">${cycle&&!cycle.published?`<div class="rw-curator-progress" role="status"><span class="rw-node-loading"></span><div><b>Preparando a próxima seleção</b><p>${cycle.reviewed} de ${cycle.total} curadorias revisadas${s?.current?' · '+E(s.current.artist||s.current.label):''}</p></div></div>`:c?.configured?'<p class="muted compact">O curador acompanha a renovação que você escolher. Não há cota diária de curadorias no RealWave; valem os limites do seu plano ChatGPT.</p>':''}${s?.jobs?.find(j=>j.status==='retry')?`<p class="notice">${E(s.jobs.find(j=>j.status==='retry').payload?.error||'A pesquisa será retomada automaticamente.')}</p>`:''}${c?.error?`<p class="notice">${E(c.error)}</p>`:''}${s?.failed?btn('rwCuratorRetry','Retomar pesquisas pendentes','secondary'):''}</div></section>`;};
  function rwCuratorLibraryCard(){const st=rwData?.libraryStatus,unavailable=(st?.playlists||[]).filter(p=>p.state==='unavailable');return `<section class="panel rw-settings-card"><p class="eyebrow">ACERVO</p><h2>Sua biblioteca, sempre por perto</h2><p>Artistas, playlists, capas e informações ficam guardados neste computador. A verificação procura apenas o que mudou.</p><div class="rw-settings-stats"><div><b>${rwNumber(rwStatus.followed||Object.values(S.artists||{}).filter(a=>a.followed).length)}</b><span>Artistas seguidos</span></div><div><b>${rwNumber(rwStatus.playlists||S.playlists?.length)}</b><span>Playlists</span></div></div><div class="toolbar">${btn('rwSyncData',rwData?.scan?'Verificando…':'Verificar novidades','primary',rwData?.scan?'disabled':'')}${btn('export','Exportar backup','subtle')}</div><p class="rw-sync-progress" role="status">${E(rwData?.scanProgress||'')}</p>${unavailable.length?btn('rwRetryUnavailable','Retomar '+unavailable.length+' playlists pendentes','secondary'):''}<p class="muted compact">${st?.checkedAt?'Última verificação: '+new Date(st.checkedAt).toLocaleString('pt-BR'):''}</p></section>`;}
  function rwSourceNotice(){
    const source=rwStatus.providers?.find(p=>p.pause_until>Date.now()&&p.last_error);
    if(!source?.last_error||source.state==='ready')return '';
    const next=source.pause_until>Date.now()?' Nova tentativa em '+new Date(source.pause_until).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+'.':'';
    return '<p class="notice" role="status">'+E((source.source==='labs'?'ListenBrainz Labs':source.source)+' · '+source.last_error+next)+' As outras fontes continuam independentes.</p>';
  }
  function rwCuratorDataCard(){const studies=rwChatGPT?.curationState?.studies,jobs=rwStatus.jobs||[],pending=jobs.filter(j=>['pending','retry','running'].includes(j.status)).reduce((n,j)=>n+j.count,0);return `<section class="panel rw-settings-card" id="rwCuratorData"><p class="eyebrow">INFORMAÇÃO MUSICAL</p><h2>Um acervo com profundidade</h2><p>MusicBrainz, ListenBrainz, TheAudioDB e o curador reúnem biografias, estilos, discografias e contexto para os seus discos.</p>${studies?`<div class="rw-study-progress"><b>${rwNumber(studies.done)} de ${rwNumber(studies.total)}</b><span>artistas estudados pelo curador</span><progress max="${Math.max(1,studies.total)}" value="${studies.done}"></progress></div>`:''}<p class="muted compact">O estudo inicial pode levar tempo. Depois, os perfis são reutilizados e o curador volta ao artista quando identifica um álbum novo. Você pode continuar ouvindo.</p>${pending?`<p class="muted compact">${rwNumber(pending)} consultas às fontes em andamento ou na fila.</p>`:''}<details class="rw-editorial-directory"><summary>Fontes de descoberta e crítica</summary><p>O Radar global cruza resenhas, seleções editoriais e premiações oficiais de diferentes regiões.</p><div id="rwEditorialSources">${(rwCuratorSources||[]).filter(s=>s.kind!=='metadata').map(s=>`<span>${E(s.name)}</span>`).join('')||'Consultando as referências musicais…'}</div></details></section>`;}
  let rwMixDraft=null,rwMixDrag=null,rwMixSaving=false;
  function rwMixPanel(){
    const rows=rwMixDraft||rwTaste?.mixRows,options=rwTaste?.mixOptions||[],minutes=rwTaste?.listeningMinutes||{};
    const ready=rows?.length===5,label=RealWaveGenres.styleLabel;
    return `<section class="panel rw-settings-card rw-mix"><p class="eyebrow">DISTRIBUIÇÃO POR SUBGÊNERO</p>
      <div class="section-head"><h2>Indicar mais</h2>${ready?'<span class="badge">100%</span>':''}</div>
      <p>Até 20 subgêneros da sua escuta nos últimos 90 dias. O tempo ouvido recentemente tem mais peso.</p>
      ${ready?`<form class="form" id="rwMixForm">${rows.map((row,i)=>`<div class="rw-mix-row">
        <div class="rw-mix-name"><select data-mix-genre="${i}" aria-label="Subgênero ${i+1} de 5" ${rwMixSaving?'disabled':''}>
          ${options.map(name=>`<option value="${E(name)}" ${name===row.name?'selected':rows.some(r=>r.name===name)?'disabled':''}>${E(label(name))} · ${minutes[name]===undefined?'salvo':minutes[name]===0?'&lt;1 min':minutes[name]+' min'}</option>`).join('')}
        </select><output for="rwMix${i}">${row.percent}%</output></div>
        <input id="rwMix${i}" aria-label="Percentual de ${E(label(row.name))}" data-mix="${i}" type="range" min="0" max="100" step="1" value="${row.percent}" aria-valuetext="${row.percent}%" ${rwMixSaving?'disabled':''}>
      </div>`).join('')}
      <div class="toolbar"><button type="submit" class="primary" ${rwMixSaving?'disabled':''}>${rwMixSaving?'Salvando…':'Salvar distribuição'}</button>${btn('rwMixReset','Equilibrar','subtle',rwMixSaving?'disabled':'')}</div></form>
      <p class="muted compact">Os minutos são estimados pelos estilos de cada artista. Troque um subgênero pelo nome. Os cinco controles dividem 100% das indicações disponíveis.</p>`:rwTaste?`<p class="muted">Identificamos ${options.length} de 5 subgêneros necessários. Escutas de pelo menos 30 segundos ajudam a completar a lista.</p>`:rwSpinner()}</section>`;
  }
  function rwPaintMix(namesChanged=false){
    for(const el of root.querySelectorAll('#rwMixForm [data-mix]')){
      const {name,percent}=rwMixDraft[Number(el.dataset.mix)],row=el.closest('.rw-mix-row');
      if(namesChanged){
        const select=row.querySelector('select');select.value=name;
        for(const option of select.options)option.disabled=option.value!==name&&rwMixDraft.some(r=>r.name===option.value);
        el.setAttribute('aria-label','Percentual de '+RealWaveGenres.styleLabel(name));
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
    if(rwTasteSaving){toast('Aguarde o fim da atualização das referências.');return;}
    rwMixSaving=true;const mix=rwMixDraft||rwTaste.mixRows;
    for(const el of e.target.querySelectorAll('button,input,select'))el.disabled=true;e.target.querySelector('.primary').textContent='Salvando…';
    try{
      const saved=await rwLocal('/v1/taste/mix',{mix,revision:rwTaste.revision});
      rwTaste={...rwTaste,...saved,mixRows:mix};rwMixDraft=null;rwReleaseData=null;
      toast(rwReferencesChanged()?'Distribuição salva. Salve também as mudanças nas referências.':'Distribuição salva. Atualizando suas indicações.');
      await rwData.discover();await rwFetchInsights();
    }finally{
      rwMixSaving=false;
      const form=$('#rwMixForm');
      if(form){for(const el of form.querySelectorAll('button,input,select'))el.disabled=false;form.querySelector('.primary').textContent='Salvar distribuição';}
    }
  }));
  const rwProfileHandle=handle;handle=async(action,b)=>{
    if(action==='rwMixReset'){rwMixDraft=(rwMixDraft||rwTaste.mixRows).map(r=>({...r,percent:20}));rwMixDrag=null;rwPaintMix();return;}
    if(action==='rwUpdateProfile'){
      if(rwProfileBusy)return;rwProfileBusy=true;b.disabled=true;
      try{await rwLocal('/v1/curator/profile',{});toast('Atualização solicitada. O texto atual continua disponível.');}
      finally{rwProfileBusy=false;b.disabled=false;await rwLoadChatGPT(true);}
      return;
    }
    return rwProfileHandle(action,b);
  };
  settings=()=>{setTimeout(()=>{rwReadProfile();rwLoadChatGPT().catch(()=>{});rwLoadCuratorSources();},0);return intro('Configurações','Seu repertório, seu ritmo de descoberta.')+`<div class="rw-settings-grid">${rwCuratorProfile()}<section class="panel rw-settings-card"><p class="eyebrow">ATIVIDADE DO REALWAVE</p><h2>${rwStatus.settings?.activityPaused?'Descobertas em pausa':'Descobertas ativas'}</h2><p>Pause buscas, sincronização, enriquecimento e curadoria por IA. Sua música continua tocando e o acervo salvo fica disponível.</p><button type="button" class="secondary" data-action="rwToggleActivity">${rwStatus.settings?.activityPaused?'Retomar atividade':'Pausar atividade'}</button><div class="rw-live-pref"><h3>Discografias e metas</h3><label class="rw-live-switch"><input id="rwLivePreference" type="checkbox" role="switch" ${rwShowLive()?'checked':''}><span>Ver álbuns ao vivo</span></label><p class="muted compact">Vale também para as fichas de artistas, a lista Para ouvir e os álbuns da semana.</p></div></section><section class="panel rw-settings-card rw-settings-renewal"><p class="eyebrow">DESCOBERTAS</p><h2>O ritmo das sugestões</h2><p>O RealWave renova a seleção local e mostra a revisão do curador assim que ela estiver pronta.</p>${rwEditionLabel()}<form id="rwDataSettings" class="form"><label>Renovar sugestões<select name="cadenceDays">${(Number(rwStatus.settings?.cadenceDays)===4?[1,3,4,5,7]:[1,3,5,7]).map(n=>`<option value="${n}" ${n===Number(rwStatus.settings?.cadenceDays||7)?'selected':''}>${n===1?'Diariamente':n===7?'Semanalmente':'A cada '+n+' dias'}</option>`).join('')}</select></label>${rwSourceNotice()}<div class="toolbar"><button class="secondary">Salvar ritmo</button>${btn('rwRefresh','Renovar sugestões agora','subtle')}</div></form><p class="muted compact">As sugestões do dia acompanham o calendário. Sua escuta recente pode mudar ao longo do dia.</p></section>${rwChatGPTPanel()}${rwMixPanel()}<div class="rw-settings-taste">${rwTastePanel()}</div>${rwCuratorLibraryCard()}${rwCuratorDataCard()}</div>`;};
  const rwLoadChatGPTV11=rwLoadChatGPT;rwLoadChatGPT=async(force=false)=>{const account=rwData?.accountId;await rwLoadChatGPTV11(force);if(page==='settings'){
    const value=rwChatGPT?.curationState?.profile;
    if(value?.profile&&account===rwData?.accountId&&(!rwFixedProfile||value.createdAt>rwFixedProfile.createdAt)){
      rwAcceptProfile(account,value);RealWaveViewCache.append(account,'fixed-profile',value).catch(()=>{});
    }
    const update=$('[data-action=rwUpdateProfile]');if(update){
      const pending=!!(rwProfileBusy||rwChatGPT?.curationState?.profilePending),label=pending?'Atualizando…':'Atualizar';
      if(update.disabled!==pending)update.disabled=pending;
      if(update.textContent!==label)update.textContent=label;
    }
    let study=$('.rw-study-progress');if(!study&&rwChatGPT?.curationState?.studies){const card=$('#rwCuratorData');if(card)card.outerHTML=rwCuratorDataCard();study=$('.rw-study-progress');}if(study&&rwChatGPT?.curationState?.studies){const s=rwChatGPT.curationState.studies;const count=study.querySelector('b'),progress=study.querySelector('progress'),label=rwNumber(s.done)+' de '+rwNumber(s.total);
      if(count.textContent!==label)count.textContent=label;
      if(progress.max!==Math.max(1,s.total))progress.max=Math.max(1,s.total);
      if(progress.value!==s.done)progress.value=s.done;}}};
  async function rwLoadCuratorSources(){if(rwCuratorSources||!rwData?.accountId)return;try{rwCuratorSources=(await rwLocal('/v1/curator/sources')).sources||[];const target=$('#rwEditorialSources');if(target)target.innerHTML=rwCuratorSources.map(s=>`<span>${E(s.name)}</span>`).join('');}catch{}}
  document.addEventListener('submit',safe(async e=>{if(e.target.id!=='rwCuratorConnection')return;e.preventDefault();if(rwAIAction)return;const f=new FormData(e.target);rwAIAction=true;try{await rwLocal('/v1/chatgpt/configure',{model:String(f.get('model')),enabled:f.has('enabled'),webSearch:f.has('webSearch')});delete e.target.dataset.dirty;await rwLoadChatGPT(true);toast('Preferências do curador salvas.');}finally{rwAIAction=false;rwChatGPTPaint();}}));

  function rwAlbumArtist(a){return a.artist_name||a.artist?.name||a.artists?.map(x=>x.name).join(', ')||S.albums?.find(x=>x.id===rwSpotifyId(a))?.artists?.map(x=>x.name).join(', ')||'';}
  function rwAlbumGenres(a){const ids=[a.artist?.spotify_id,a.artist?.id,...(a.nativeArtistIds||[]),...(a.artists||[]).map(x=>x.id)].filter(Boolean);const gs=[...(a.genres||[]),...(a.artist?.genres||[]),...ids.flatMap(id=>rwData?.overlay?.[id]?.genres||S.artists?.[id]?.genres||[])].map(g=>typeof g==='string'?g:g?.name).filter(Boolean);return [...new Set(gs)].slice(0,2);}
  function rwAlbumTags(a){const genres=rwAlbumGenres(a);return `<div class="rw-rec-tags rw-album-tags">${genres.length?tags(genres):''}</div>`;}
  rwAlbumCards=(albums,limit=Infinity)=>`<div class="grid rw-cards rw-album-grid">${albums.slice(0,limit).map(raw=>{const a={...raw,genres:rwAlbumGenres(raw)},id=rwStore(a,'album'),artist=rwAlbumArtist(a);return `<button class="card rw-album-card" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}" title="${E(artist+' · '+a.name)}"><div class="art">${image(a.image||a.images?.[0]?.url,a.name)||'<div class="rw-mini-record"></div>'}</div><h3>${E(a.name)}${a.release_date?` <small>· ${E(a.release_date.slice(0,4))}</small>`:''}</h3><p class="rw-album-artist">${E(artist)}</p>${rwAlbumTags(a)}</button>`;}).join('')}</div>`;
  const rwNewsSaving=new Set();
  function rwNewsSaved(id){return rwJournal?.items?.some(i=>i.list==='albums'&&i.status!=='archived'&&rwSpotifyId(i.entity)===id);}
  function rwNewsActions(a,id){const albumId=rwSpotifyId(a),artistId=rwSpotifyId(a.artist||a.artists?.[0]||{})||a.nativeArtistIds?.[0],saved=rwNewsSaved(albumId),busy=rwNewsSaving.has(albumId);if(!albumId)return '';return `<div class="rw-news-actions">${btn('rwNewsLater',RealWaveBrand.action(saved?'check':'plus')+'<span>'+(saved?'Na sua lista':busy?'Salvando…':'Ouvir depois')+'</span>','secondary',`data-id="${E(id)}" data-album-id="${E(albumId)}" aria-label="${E('Guardar '+a.name+' para ouvir depois')}" ${saved||busy?'disabled':''}`)}${artistId?btn('rwContextDiscography',rwIcon('play')+'<span>Ouvir discografia</span>','secondary',`data-id="${E(artistId)}" title="${E('Ouvir a discografia de '+rwAlbumArtist(a))}"`):''}</div>`;}
  async function rwNewsLater(b){const a=rwEntities.get(b.dataset.id),id=rwSpotifyId(a||{});if(!a||!id||rwNewsSaving.has(id)||rwNewsSaved(id))return;rwNewsSaving.add(id);b.disabled=true;b.setAttribute('aria-busy','true');b.innerHTML=RealWaveBrand.action('plus')+'<span>Salvando…</span>';try{const item=await rwLocal('/v1/listening/item',{list:'albums',entity:{...a,id,spotify_id:id,type:'album',artists:a.artists||[a.artist].filter(Boolean)}});if(!item?.item_id)throw Error('Não foi possível confirmar o álbum na sua lista.');if(rwJournal){rwJournal.items=[item,...rwJournal.items.filter(i=>i.item_id!==item.item_id)];RealWaveViewCache.append(rwData.accountId,'journal-v9',rwJournal).catch(()=>{});}for(const button of document.querySelectorAll('[data-action=rwNewsLater]'))if(button.dataset.albumId===id){button.innerHTML=RealWaveBrand.action('check')+'<span>Na sua lista</span>';button.disabled=true;button.removeAttribute('aria-busy');}rwFetchJournal().catch(()=>{});toast('Álbum guardado em Para ouvir.');}catch(e){b.disabled=false;b.innerHTML=RealWaveBrand.action('plus')+'<span>Ouvir depois</span>';throw e;}finally{rwNewsSaving.delete(id);b.removeAttribute('aria-busy');}}
  function rwNewsCarousel(albums,{kind='highlight',index=0}={}){if(!albums.length)return '';index%=Math.min(3,albums.length);return `<div class="rw-news-carousel" data-news-kind="${kind}" aria-roledescription="carrossel">${albums.slice(0,3).map((raw,i)=>{const a={...raw,genres:rwAlbumGenres(raw)},id=rwStore(a,'album'),daily=kind==='daily',evidence=(daily?a.releaseEvidence:a.editorialEvidence)||[],headline=daily?'Neste dia, há '+a.years+' '+(a.years===1?'ano':'anos'):a.curatorHeadline||'Um disco para ouvir com atenção',text=daily?a.curatorReason||'O calendário convida a redescobrir este álbum.':evidence.length?a.curatorReason:a.audience?.source==='listenbrainz'&&a.audience.growth>0?'Este lançamento ganhou '+rwNumber(a.audience.growth)+' ouvintes entre as medições do ListenBrainz.':a.curatorReason||'Um lançamento entre os estilos que atravessam o seu repertório.';return `<article class="rw-news-slide ${i===index?'active':''}" data-news-index="${i}" aria-hidden="${i!==index}"><button class="rw-news-cover" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}">${image(a.image||a.images?.[0]?.url,a.name)||'<div class="rw-mini-record"></div>'}</button><div class="rw-news-copy"><p class="eyebrow">${daily?'SUGESTÃO DO DIA':evidence.length?'EM DESTAQUE NA CRÍTICA':'DESTAQUE DO SEU REPERTÓRIO'}</p><h3>${E(headline)}</h3><button class="rw-news-title" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}"><b>${E(a.name)}</b><span>${E(rwAlbumArtist(a))}</span></button>${rwAlbumTags(a)}<p>${E(text)}</p>${daily&&a.anniversaryDate?`<p class="rw-anniversary-date">Lançamento original em ${E(a.anniversaryDate.split('-').reverse().join('/'))}${a.anniversaryCountry?' · '+E(a.anniversaryCountry):''}</p>`:''}${rwNewsActions(a,id)}${!daily&&evidence.length?`<div class="rw-news-sources">${evidence.slice(0,2).map(s=>`<a href="${E(s.url)}" target="_blank" rel="noreferrer">${E(s.name)}</a>`).join(' · ')}</div>`:''}</div></article>`;}).join('')}<div class="rw-news-controls">${albums.slice(0,3).map((_,i)=>btn('rwNewsSelect',String(i+1),i===index?'active':'',`data-kind="${kind}" data-index="${i}" aria-label="${kind==='daily'?'Sugestão do dia':'Destaque'} ${i+1}" aria-current="${i===index}"`)).join('')}</div></div>`;}
  rwHighlights=()=>{const albums=rwReleaseData?.highlights||rwFeed?.highlights||[];return albums.length?rwNewsCarousel(albums,{kind:'highlight',index:rwHighlightIndex}):rwEmpty('Os próximos destaques estão a caminho');};
  function rwRadar(){const albums=rwReleaseData?.globalRadar||rwFeed?.globalRadar||[];return rwSection('Radar global',albums.length?`<div class="rw-radar-carousel" role="region" aria-label="Radar global" aria-roledescription="carrossel"><div class="rw-radar-controls"><span class="rw-radar-count" aria-live="polite">${albums.length} discos</span>${btn('rwRadarMove','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14 6-6 6 6 6"/></svg>','secondary','data-direction="-1" aria-label="Álbuns anteriores"')}${btn('rwRadarMove','<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m10 6 6 6-6 6"/></svg>','secondary','data-direction="1" aria-label="Próximos álbuns"')}</div><div class="rw-radar-grid" tabindex="0" aria-label="Discos do Radar global; use as setas para navegar">${albums.map(a=>{const id=rwStore(a,'album');return `<article class="rw-radar-card"><button data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}" class="rw-radar-cover">${image(a.image||a.images?.[0]?.url,a.name)||'<div class="rw-mini-record"></div>'}</button><div><p class="eyebrow">${E(a.region||'PELO MUNDO')}</p><h3>${E(a.curatorHeadline||a.name)}</h3><button class="rw-news-title" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}"><b>${E(a.name)}</b><span>${E(rwAlbumArtist(a))}</span></button>${rwAlbumTags(a)}<p>${E(a.curatorReason||'')}</p><div class="rw-news-sources">${(a.editorialEvidence||[]).slice(0,3).map(e=>`<a href="${E(e.url)}" target="_blank" rel="noreferrer">${E(e.name)}${e.verdict==='winner'?' · premiação':''}</a>`).join(' · ')}</div></div></article>`;}).join('')}</div></div>`:rwEmpty('A próxima escuta pode vir de qualquer lugar',rwFeed?.radarState==='empty'?'Nenhum disco reuniu as confirmações necessárias nesta seleção.':'Reunindo discos com boas referências na crítica especializada.'),'Discos celebrados pela crítica, inclusive além dos seus estilos habituais.');}
  function rwEditionLabel(){return '<p class="muted compact" id="rwEdition" role="status">'+E(rwEditionText())+'</p>';}
  function rwEditionText(){
    const f=rwFeed,when=t=>new Date(t).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'});
    const state=rwStatus.settings?.activityPaused?'Atualizações pausadas':!rwStatus.online?(rwStatus.error?'Sem conexão com o serviço local':'Consultando o serviço local…'):f?.curationPending?'Curadoria em andamento':f?.nextRefreshAt>Date.now()?'Próxima renovação em '+when(f.nextRefreshAt):'Aguardando renovação';
    return (f?.createdAt?'Seleção de '+when(f.createdAt)+' · ':'')+state;
  }
  function rwDailySection(){
    return rwDailyData?.items?.length?rwSection('Sugestões do dia',rwNewsCarousel(rwDailyData.items,{kind:'daily',index:rwDailyIndex}),'Discos que encontraram o mundo nesta data.'):'';
  }
  function rwHomeArtists(){
    const f=rwFeed||{};
    let html='';
    const shown=new Set([...(f.newArtists||[]),...(f.outsideMainstream||[]),...(f.rediscover||[]),...(rwAdditions?.artists||[])].map(a=>a.spotify_id||a.id));
    const mix=(f.weeklyMix||[]).filter(a=>!shown.has(a.spotify_id||a.id)&&!rwData.overlay?.[a.spotify_id]?.followed);
    if(mix.length)html+=rwSection('Seu mix de descobertas',rwDiscoveryActions(rwArtistCards(mix),'artist'),'Artistas que combinam com os estilos que você acompanha.');
    html+=rwSection('Baseado em novas adições',rwAdditions?.artists?.length?rwArtistCards(rwAdditions.artists):rwEmpty('Novos caminhos começam com os artistas que você segue'),'Conexões a partir das suas descobertas recentes.');
    return html;
  }
  function rwPlaylistSection(group){
    const id=E(group.playlist.id);
    return rwSection('Isso deveria estar em “'+group.playlist.name+'”',rwTrackRows(group.tracks),group.intent||'Sugestão baseada nas faixas da playlist.',btn('rwPlaylistSuggestions','Ver seleção','secondary',`data-id="${id}"`));
  }
  function rwEmptyPlaylists(){
    return rwSection('Sugestões para suas playlists',rwEmpty(rwFeed?.curationPending?'O curador está revisando suas playlists':'Ainda não há faixas compatíveis','Na Biblioteca, abra Playlists para descrever o que deseja ouvir em cada lista.'));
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
  discover=()=>{rwLoadMetrics();if(!rwHeard&&!rwInsightsLoading)setTimeout(rwFetchInsights,0);const f=rwFeed||{},releases=rwReleaseData||f;let html=intro('Descobrir','Sua música, novos caminhos.')+rwEditionLabel()+`<form id="rwHomeSearch" class="toolbar rw-home-search"><input type="search" name="q" aria-label="Buscar no catálogo" placeholder="Encontre um artista, álbum ou música" required><select name="type"><option value="artist">Artistas</option><option value="album">Álbuns</option><option value="track">Músicas</option></select><button class="secondary">Buscar</button></form>`+rwBanner();
    html+=`<div id="rwDailySection">${rwDailySection()}</div><section class="rw-section" id="rwHeardSection">${rwHeardMarkup()}</section><div id="rwHomeArtists">${rwHomeArtists()}</div>`;
    html+=rwSection('Destaques',rwHighlights(),'Três lançamentos para ouvir de perto.');
    html+=rwSection('Novos lançamentos',releases.newReleases?.length?rwDiscoveryActions(rwAlbumCards(releases.newReleases),'album'):rwEmpty('Os próximos lançamentos estão a caminho'));
    html+=rwSection('Para ouvir pelo menos uma vez na vida',releases.worthy?.length?rwDiscoveryActions(rwAlbumCards(releases.worthy),'album'):rwEmpty('Procurando discos que ficam com você'),'Obras marcantes dos estilos que atravessam o seu gosto, por artistas que você ainda não segue.');
    html+=rwRadar();
    html+=`<div id="rwPlaylistSections">${rwPlaylistSections()}</div>`;
    html+=rwSection('Novos artistas',f.newArtists?.length?rwDiscoveryActions(rwArtistCards(f.newArtists),'artist'):rwEmpty('Novas vozes a caminho'),'Os gêneros que você ama por artistas que nunca ouviu.');
    html+=rwSection('Que tal sair do mainstream?',f.outsideMainstream?.length?rwDiscoveryActions(rwArtistCards(f.outsideMainstream),'artist'):rwEmpty('Procurando artistas fora do radar'),'Artistas que provavelmente você não conhece, mas deveria conhecer.');
    if(f.rediscover?.length)html+=rwSection('Faz tempo que você não ouve',rwArtistCards(f.rediscover));return html;
  };
  function rwNewsSelect(kind,index){const car=$(`.rw-news-carousel[data-news-kind="${kind}"]`);if(!car)return;const count=car.querySelectorAll('[data-news-index]').length,indexed=(index+count)%count;for(const slide of car.querySelectorAll('[data-news-index]')){const active=Number(slide.dataset.newsIndex)===indexed;slide.classList.toggle('active',active);slide.setAttribute('aria-hidden',String(!active));}for(const button of car.querySelectorAll('[data-action=rwNewsSelect]')){const active=Number(button.dataset.index)===indexed;button.classList.toggle('active',active);button.setAttribute('aria-current',String(active));}if(kind==='daily')rwDailyIndex=indexed;else rwHighlightIndex=indexed;rwDailyAt=Date.now();}
  async function rwCheckCuratorCatalog(){if(rwV11Disposed||rwCuratorCatalogBusy||!rwData?.accountId||document.hidden)return;rwCuratorCatalogBusy=true;try{const {albums=[]}=await rwLocal('/v1/curator/catalog/pending?accountId='+encodeURIComponent(rwData.accountId));for(const a of albums.slice(0,8)){if(rwV11Disposed)break;try{const album=await rwVerifyRelease(a);await rwLocal('/v1/curator/catalog/resolve',{albumId:a.id,state:'verified',album});}catch(e){if(e.status===429||/timeout|timed out|aborted/i.test(e.message))break;await rwLocal('/v1/curator/catalog/resolve',{albumId:a.id,state:'unavailable',reason:e.message});}}if(albums.length){await rwData.discover();await rwFetchInsights();await rwDaily();}}catch{}finally{rwCuratorCatalogBusy=false;}}
  const rwAddSuggestedV11=rwAddSuggested;rwAddSuggested=async b=>{const track=rwEntities.get(b.dataset.id),playlist=b.dataset.playlist;await rwAddSuggestedV11(b);if(b.classList.contains('is-added')&&track)rwLocal('/v1/curator/activity',{kind:'playlist_add',entityId:rwSpotifyId(track)||track.id,contextId:playlist,entity:track}).catch(()=>{});};
  const rwHandleV11=handle;handle=async(action,b)=>{if(action==='rwNewsLater'){await rwNewsLater(b);return;}if(action==='rwNewsSelect'){rwNewsSelect(b.dataset.kind,Number(b.dataset.index));return;}if(action==='rwCuratorRetry'){await rwLocal('/v1/curator/retry',{});await rwLoadChatGPT(true);toast('As pesquisas pendentes serão retomadas.');return;}const value=await rwHandleV11(action,b);if(['saveAlbum','saveTrack'].includes(action))rwLocal('/v1/curator/activity',{kind:action==='saveAlbum'?'album_save':'track_save',entityId:b.dataset.id,entity:action==='saveAlbum'?S.albums?.find(a=>a.id===b.dataset.id):S.tracks?.[b.dataset.id]}).catch(()=>{});return value;};
  async function rwStudyForArtist(id){const key=rwData.accountId+'|'+id,old=rwCuratorStudyCache.get(key);if(old&&Date.now()-old.at<3600000)return old.study;const value=await rwLocal('/v1/curator/artist?'+new URLSearchParams({accountId:rwData.accountId,id}));rwCuratorStudyCache.set(key,{at:Date.now(),study:value.study});return value.study;}
  async function rwShowStudy(id,albumId=null){try{const study=await rwStudyForArtist(id);if(!study?.identified||!$('#dialog').open||$('#rwMusicalStudy'))return;if(albumId?rwDetail?.type!=='album'||rwDetail.id!==albumId:rwDetail?.type!=='artist'||rwDetail.id!==id)return;let text=study.biography,sources=study.sources||[],extra=study.styleNotes;if(albumId){const album=study.albums?.find(a=>a.spotify_id===albumId||a.id===albumId||a.id==='spotify:'+albumId);if(!album)return;text=album.description;sources=album.sources;extra=[album.label?'Gravadora: '+album.label:'',album.credits?.map(c=>c.name+' · '+c.role).join(' / ')].filter(Boolean).join(' · ');}if(!text)return;$('#modal').insertAdjacentHTML('beforeend',`<section id="rwMusicalStudy" class="panel mt"><p class="eyebrow">UM OLHAR SOBRE ${albumId?'O DISCO':'O ARTISTA'}</p><p>${E(text)}</p>${extra?`<p>${E(extra)}</p>`:''}<div class="rw-news-sources">${sources.slice(0,4).map(s=>`<a href="${E(s.url)}" target="_blank" rel="noreferrer">${E(s.name||s.title)}</a>`).join(' · ')}</div></section>`);}catch{}}
  const rwDrawArtistV11=drawArtist;drawArtist=(d,id)=>{rwDrawArtistV11(d,id);rwShowStudy(id);};const rwDrawAlbumV11=drawAlbum;drawAlbum=(d,id)=>{rwDrawAlbumV11(d,id);if(d.album?.artists?.[0]?.id)rwShowStudy(d.album.artists[0].id,id);};
  const rwV11Ticker=setInterval(()=>{if(page==='discover'&&!document.hidden&&!$('.rw-news-carousel:hover,.rw-news-carousel:focus-within')&&Date.now()-rwDailyAt>=10000&&!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches){rwNewsSelect('daily',rwDailyIndex+1);rwNewsSelect('highlight',rwHighlightIndex+1);}},1000);
  const rwV11CatalogTimer=setInterval(()=>rwCheckCuratorCatalog(),45000);setTimeout(()=>rwCheckCuratorCatalog(),10000);
  rwData?.onChange(client=>{
    const change=client.feed&&client.feed.id!==rwCuratorVersionSeen;
    if(change){
      rwCuratorVersionSeen=client.feed.id;
      rwReleaseData=client.feed;rwAdditions=client.feed.additions;
      rwHighlightIndex=0;
    }
    if(!client.status.settings?.activityPaused&&client.status.dailyPublicationId&&client.status.dailyPublicationId!==rwDailyVersionSeen){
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
  function rwRadarUpdate(track){const cards=[...track.querySelectorAll('.rw-radar-card')],left=track.getBoundingClientRect().left,right=left+track.clientWidth,visible=cards.map((c,i)=>({i,b:c.getBoundingClientRect()})).filter(v=>v.b.right>left+12&&v.b.left<right-12),car=track.closest('.rw-radar-carousel');if(!car)return;const count=car.querySelector('.rw-radar-count');if(visible.length)count.textContent=(visible[0].i+1)+'–'+(visible.at(-1).i+1)+' de '+cards.length+' discos';car.querySelector('[data-direction="-1"]').disabled=track.scrollLeft<2;car.querySelector('[data-direction="1"]').disabled=track.scrollLeft>=track.scrollWidth-track.clientWidth-2;rwRadarPosition=track.scrollLeft;}
  function rwRadarMove(direction){const track=$('.rw-radar-grid');if(!track)return;const card=track.querySelector('.rw-radar-card'),step=(card?.getBoundingClientRect().width||track.clientWidth)+20;track.scrollBy({left:direction*step,behavior:globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
  const rwRadarHandle=handle;handle=async(action,b)=>{if(action==='rwRadarMove'){rwRadarMove(Number(b.dataset.direction));return;}return rwRadarHandle(action,b);};
  document.addEventListener('scroll',e=>{if(e.target.matches?.('.rw-radar-grid'))rwRadarUpdate(e.target);},true);
  document.addEventListener('keydown',e=>{if(!e.target.matches?.('.rw-radar-grid'))return;if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){e.preventDefault();if(e.key==='Home'||e.key==='End')e.target.scrollTo({left:e.key==='Home'?0:e.target.scrollWidth,behavior:'instant'});else rwRadarMove(e.key==='ArrowLeft'?-1:1);}});
  const rwRadarRender=render;render=(...args)=>{const value=rwRadarRender(...args);queueMicrotask(()=>{const track=$('.rw-radar-grid');if(track){track.scrollLeft=rwRadarPosition;rwRadarUpdate(track);}});return value;};
  const rwRadarResize=new ResizeObserver(()=>{const track=$('.rw-radar-grid');if(track)rwRadarUpdate(track);});rwRadarResize.observe(root.host);
