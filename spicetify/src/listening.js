  // RealWave listening workspace. Native Spotify owns playback and audio preferences.
  let rwVisible=60,rwLetter='',rwMetrics=null,rwJournal=null,rwGraphData=null,rwGraphType='genres',rwGraphQuery='',rwGraphSelection=null,rwBigTab='tracks',rwBigAlbum=null,rwBigArtist=null,rwBigProfile=null,rwBigLyrics=null,rwBigAnalysis=null,rwBigKey='',rwPlayerAt=Date.now(),rwLastLyric=-1,rwQuality=null,rwGraphHoverTimer=null;
  const rwHiddenPlanItems=new Set();
  let rwLoadingMetrics=false,rwLoadingJournal=false,rwGraphLoading=false,rwInfinite=null,rwViewSignature='',rwGraphCleanup=null,rwSurpriseRows=[];
  const rwQualityLabels={0:rwText("Automatic"),1:rwText("Low"),2:'Normal',3:rwText("High"),4:rwText("Very high"),5:rwText("Lossless")};
  const rwLocal=(path,body)=>rwData.request(path,body?{method:'POST',body:{accountId:rwData.accountId,...body}}:{});
  const rwIdentity=a=>a.spotify_id||a.id||'';
  const rwListButton=(type,id,label=rwText("＋ Listen later"))=>btn('rwPlan',label,'secondary',`data-type="${type}" data-id="${E(id)}"`);
  const rwSpinner=()=>('<span class="rw-node-loading" aria-label="'+rwText("Loading")+'"></span>');
  const rwLoadMetrics=async(force=false)=>{if(!rwData?.accountId||rwLoadingMetrics||!force&&rwMetrics&&Date.now()-rwMetrics.fetchedAt<60000)return;rwLoadingMetrics=true;try{rwMetrics={...await rwLocal('/v1/metrics?accountId='+encodeURIComponent(rwData.accountId)),fetchedAt:Date.now()};rwPaintDashboard();}catch{}finally{rwLoadingMetrics=false;}};
  function rwDashboard(){const labels={week:rwText("Week"),month:rwText("Month"),year:rwText("Year")};return `<section class="rw-dashboard"><div class="section-head"><h2>${rwText("Your listening")}</h2><div class="tabs rw-period-tabs">${Object.entries(labels).map(([id,name])=>`<button data-action="rwMetricPeriod" data-id="${id}" class="${rwMetricPeriod===id?'active':''}">${name}</button>`).join('')}</div></div><div class="rw-metric-grid">${[['minutes',rwText("Minutes of music")],['tracks',rwText("Unique songs")],['genres',rwText("Styles explored")]].map(([key,label])=>`<div><strong>${rwMetrics?new Intl.NumberFormat(rwText.locale).format(rwMetrics.periods[rwMetricPeriod][key]):'—'}</strong><span>${label}</span></div>`).join('')}</div><div class="rw-dashboard-actions">${btn('rwListening',rwText("Lists and goals"),'secondary')}${btn('rwGraph',rwText("Explore graph"),'secondary')}${btn('rwSurprise',('✦ '+rwText("Surprise me")+''),'primary')}</div></section>`;}
  function rwPaintDashboard(){
    const node=$('#main .rw-dashboard');if(!node||page!=='discover')return;
    const template=realDocument.createElement('template');template.innerHTML=rwDashboard();
    const fresh=template.content.firstElementChild;
    for(const [i,el] of node.querySelectorAll('strong').entries()){
      const next=fresh.querySelectorAll('strong')[i]?.textContent;
      if(next!=null&&el.textContent!==next)el.textContent=next;
    }
    for(const button of node.querySelectorAll('[data-action=rwMetricPeriod]'))button.classList.toggle('active',button.dataset.id===rwMetricPeriod);
  }
  let rwMetricPeriod='week';
  function rwBanner(){const t=player?.item,a=rwFeed?.weeklyMix?.[0]||rwFeed?.outsideMainstream?.[0],id=a&&rwStore(a,'artist');return `<section class="rw-banner"><button class="rw-banner-now" data-action="rwExpand"><div><p class="eyebrow">${rwText("NOW PLAYING")}</p><h2>${E(t?.name||rwText("Up next"))}</h2><p>${E(t?.artists?.map(a=>a.name).join(', ')||rwText("Pick a song to start"))}</p></div><div class="rw-record ${player?.is_playing?'is-playing':''}"><div class="rw-record-label">${image(t?.album?.images?.[0]?.url)||'<span>≈</span>'}</div></div></button><button class="rw-banner-pick" data-action="${a?'rwArtist':'rwRefresh'}" ${a?`data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}"`:''}><p class="eyebrow">${rwText("NEW THIS WEEK")}</p>${a?image(a.image||a.images?.[0]?.url,a.name):'<span class="rw-banner-symbol">✦</span>'}<h3>${E(a?.name||rwText("Connecting your discoveries"))}</h3></button><button class="rw-banner-new" data-action="rwSurprise"><p class="eyebrow">${rwText("TRY SOMETHING NEW")}</p><span>↗</span><h3>${rwText("A playlist off your radar.")}</h3><p>${rwText("Surprise me")}</p></button></section>`+rwDashboard();}
  const rwDiscoverListening=discover;discover=function(){rwLoadMetrics();return rwDiscoverListening();};
  const rwPageRender=render;
  render=function(){
    const signature=[page,rwLibraryTab,selected,query,genre,sort,rwSort,rwArtistFilter,rwYear,rwLetter].join('|');if(signature!==rwViewSignature){rwViewSignature=signature;rwVisible=60;}
    rwInfinite?.disconnect();rwGraphCleanup?.();rwGraphCleanup=null;
    if(page==='listening'||page==='graph'){$('#crumb').textContent=page==='listening'?rwText("Listen Later"):rwText("Your music map");$('#main').innerHTML=page==='listening'?rwListeningPage():rwGraphPage();document.querySelectorAll('nav [data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));if(page==='graph')rwDrawGraph();}
    else rwPageRender();
    rwAttachInfinite();
  };
  const rwRowsBefore=rows;
  // Keep only nearby chunks mounted. Recycling a chunk never rebuilds the
  // search controls, the playlist header or rows the user is interacting with.
  const rwWindows=new Map();
  let rwWindowId=0;
  function rwWindow(list,paint,modal=false){
    const size=60;
    if(list.length<=size)return paint(list);
    const id=String(++rwWindowId),count=Math.ceil(list.length/size);
    const renderPart=n=>paint(list.slice(n*size,(n+1)*size));
    rwWindows.set(id,{modal,renderPart,size,length:list.length});
    let html='<div data-rw-window="'+id+'">';
    for(let n=0;n<count;n++)html+='<div data-rw-part="'+n+'">'+(n?'':renderPart(0))+'</div>';
    return html+'</div>';
  }
  function rwWindowObserver(host,scroll,modal){
    let disposed=false;
    const observer=new IntersectionObserver(entries=>{
      if(disposed)return;
      for(const {target:el,isIntersecting} of entries){
        if(!el.isConnected)continue;
        const def=rwWindows.get(el.parentElement.dataset.rwWindow);
        if(!def)continue;
        if(isIntersecting&&!el.childElementCount){
          el.innerHTML=def.renderPart(Number(el.dataset.rwPart));
          el.style.height='';
          rwDecorateGenreCards(el);
        }else if(!isIntersecting&&el.childElementCount&&!el.contains(root.activeElement)){
          const height=el.offsetHeight;
          if(height){el.style.height=height+'px';el.replaceChildren();}
        }
      }
    },{root:scroll,rootMargin:'750px 0px'});
    // A synchronous offsetHeight here forces Spotify to finish layout of
    // the entire new page before it can accept the next input.
    const initialSize=typeof ResizeObserver==='function'?new ResizeObserver(entries=>{
      for(const {target,contentRect} of entries){
        if(disposed||!target.isConnected||!target.childElementCount||!contentRect.height)continue;
        initialSize.unobserve(target);
        const container=target.parentElement,def=rwWindows.get(container.dataset.rwWindow);
        if(def)sizeParts(container,def,contentRect.height);
      }
    }):null;
    function sizeParts(container,def,estimate){
      for(const el of container.children){
        const remaining=def.length-Number(el.dataset.rwPart)*def.size;
        if(!el.childElementCount)el.style.height=Math.ceil(estimate*Math.min(1,remaining/def.size))+'px';
      }
    }
    const active=new Set();
    for(const container of host.querySelectorAll('[data-rw-window]')){
      const id=container.dataset.rwWindow,def=rwWindows.get(id);if(!def)continue;
      active.add(id);
      sizeParts(container,def,initialSize?3600:container.firstElementChild.offsetHeight||3600);
      initialSize?.observe(container.firstElementChild);
      for(const el of container.children)observer.observe(el);
    }
    for(const [id,def] of rwWindows)if(def.modal===modal&&!active.has(id))rwWindows.delete(id);
    return {disconnect(){disposed=true;initialSize?.disconnect();observer.disconnect();}};
  }
  rows=function(list,{modalMode=false}={}){
    if(!list.length)return rwEmpty(rwText("No tracks in this selection."));
    if(modalMode)modalTable=list;
    const likes=new Set(S.likedIds);
    return rwWindow(list,slice=>`<table class="track-table"><thead><tr><th></th><th>${rwText("TRACK / ARTIST")}</th><th>${rwText("ALBUM")}</th><th>${rwText("YEAR · TIME")}</th><th>${rwText("ACTIONS")}</th></tr></thead><tbody>${slice.map((t,i)=>`<tr><td><button data-action="playTrack" data-id="${E(t.id)}" title="${rwText("Play")}">▶</button></td><td><button class="track-name" data-action="track" data-id="${E(t.id)}">${image(t.image)||'<span class="small-art">♪</span>'}<span><b>${E(t.title||t.name)}</b><small>${E(t.artist||t.artist_name||'')}</small></span></button></td><td class="album-cell">${t.albumId?`<button data-action="album" data-id="${E(t.albumId)}">${E(t.album)}</button>`:E(t.album||'')}</td><td class="muted">${t.year||'—'} · ${fmt(t.duration||t.duration_ms)}</td><td><div class="row-actions">${btn('add','＋','','data-id="'+E(t.id)+'" title="'+rwText("Add to playlist")+'"')}${btn('enqueue','≡+','','data-id="'+E(t.id)+'" title="'+rwText("Add to queue")+'"')}${btn('saveTrack',likes.has(t.id)?'♥':'♡','','data-id="'+E(t.id)+'" title="'+rwText("Save song")+'"')}</div></td></tr>`).join('')}</tbody></table>`,modalMode);
  };
  function rwAttachInfinite(){rwInfinite?.disconnect();rwInfinite=rwWindowObserver($('#main'),$('.workspace'),false);}
  function rwAttachModalInfinite(){rwModalInfinite?.disconnect();rwModalInfinite=rwWindowObserver($('#modal'),$('#dialog'),true);}
  $('#dialog').addEventListener('close',()=>{
    if($('#dialog').open)return;
    rwModalInfinite?.disconnect();
    for(const [id,def] of rwWindows)if(def.modal)rwWindows.delete(id);
  });
  const rwDrawArtistListening=drawArtist;drawArtist=function(d,id){rwDrawArtistListening(d,id);$('#modal .toolbar')?.insertAdjacentHTML('beforeend',rwListButton('artist',id)+btn('rwEditGenres',rwText("Edit genres"),'subtle',`data-id="${E(id)}"`));};
  const rwDrawAlbumListening=drawAlbum;drawAlbum=function(d,id){rwDrawAlbumListening(d,id);$('#modal .toolbar')?.insertAdjacentHTML('beforeend',rwListButton('album',id));rwRegisterAlbum(d).catch(()=>{});rwAttachModalInfinite();};
  const rwDrawTrackListening=drawTrack;drawTrack=function(d,id){rwDrawTrackListening(d,id);$('#modal .notice')?.remove();$('#modal .toolbar')?.insertAdjacentHTML('beforeend',rwListButton('track',id,rwText("＋ Save pick")));};
  async function rwRegisterAlbum(d){if(!rwData?.accountId||!d?.album?.id||!d.tracks?.length)return;await rwLocal('/v1/listening/catalog',{album:d.album,tracks:d.tracks});}
  function rwListeningPage(){if(!rwJournal&&!rwLoadingJournal)rwFetchJournal();const j=rwJournal;return intro(rwText("Listen Later"),rwText("Save the records, artists and styles you want to explore."))+`<section class="rw-goals"><div class="section-head"><h2>${rwText("Your goals this week")}</h2>${btn('rwGoalSettings',rwText("Adjust goals"),'subtle')}</div><div class="rw-goal-grid">${(j?.goals||[]).map(g=>`<article class="panel"><span class="eyebrow">${E(g.unit)}</span><h3>${E(g.name)}</h3><strong>${Math.min(g.current,g.target)} <small>/ ${g.target}</small></strong><progress max="${g.target}" value="${g.current}"></progress>${g.suggestion?`<button data-action="rwPlanCandidate" data-id="${E(rwStore(g.suggestion,'artist'))}">${rwText("Explore")} ${E(g.suggestion.name)} ↗</button>`:(g.suggestions||[]).slice(0,8).map(a=>typeof a==='string'?`<button data-action="rwGenre" data-id="${E(a)}">${E(a)} ↗</button>`:`<button data-action="rwPlanCandidate" data-id="${E(rwStore(a,'artist'))}">${E(a.name)} ↗</button>`).join('')}</article>`).join('')||rwSpinner()}</div></section><div class="rw-list-grid">${[['artists',rwText("Artists to hear")],['albums',rwText("Albums to hear")],['recommendations',rwText("Recommendations")]].map(([key,title])=>`<section class="panel"><div class="section-head"><h2>${title}</h2>${btn('rwNewPlan','＋','subtle',`data-list="${key}" title="${rwText("Add")}"`)}</div>${(j?.items||[]).filter(i=>i.list===key).map(i=>`<article class="rw-plan-item ${i.status==='completed'?'completed':''}"><button data-action="rwOpenPlan" data-id="${E(i.item_id)}">${image(i.entity.image||i.entity.images?.[0]?.url)}<span><b>${E(i.entity.name)}</b><small>${E(i.entity.artist_name||i.entity.artists?.map(a=>a.name).join(', ')||'')}</small></span></button><select data-rw-item="${E(i.item_id)}" aria-label="${rwText("Status of")} ${E(i.entity.name)}">${[['planned',rwText("Want to listen")],['listening',rwText("Listening")],['completed',rwText("Completed")]].map(([v,label])=>`<option value="${v}" ${i.status===v?'selected':''}>${label}</option>`).join('')}</select></article>`).join('')||('<p class="muted">'+rwText("Add items from search, artist pages or album pages.")+'</p>')}</section>`).join('')}</div>`;}
  async function rwFetchJournal(){if(rwLoadingJournal||!rwData?.accountId)return;rwLoadingJournal=true;try{rwJournal=await rwLocal('/v1/listening?accountId='+encodeURIComponent(rwData.accountId));rwJournal.items=rwJournal.items.filter(i=>!rwHiddenPlanItems.has(i.item_id));if(page==='listening')render();}catch(e){toast(e.message);}finally{rwLoadingJournal=false;}}
  let rwGraphFailure='',rwGraphVersion=0;
  function rwGraphPage(){if(!rwGraphData&&!rwGraphLoading&&!rwGraphFailure)rwLoadGraph();return intro(rwText("Your music map"),rwText("Connections between styles and artists in your library."))+`<div class="toolbar"><div class="tabs"><button data-action="rwGraphType" data-id="genres" class="${rwGraphType==='genres'?'active':''}">${rwText("Genres and styles")}</button><button data-action="rwGraphType" data-id="artists" class="${rwGraphType==='artists'?'active':''}">${rwText("Followed artists")}</button></div><input type="search" id="rwGraphSearch" placeholder="${rwText("Find on map")}" value="${E(rwGraphQuery)}"><button data-action="rwGraphReset" class="subtle">${rwText("Center")}</button><button data-action="rwReloadGenres" class="secondary" ${rwGraphLoading?'disabled':''}>${rwText("Refresh map")}</button></div><div class="rw-graph-layout"><div class="rw-graph-stage"><canvas id="rwGraphCanvas" aria-label="${rwText("Interactive graph of")} ${rwGraphType==='artists'?rwText("followed artists"):rwText("genres and styles")}"></canvas><div class="rw-graph-count">${rwGraphData?.nodes.length||0} ${rwGraphType==='artists'?rwText("followed artists"):rwText("styles")} · ${rwText("drag to move · scroll to zoom")}</div></div><section class="rw-graph-detail" id="rwGraphDetail">${rwGraphFailure?'<p role="alert">'+E(rwGraphFailure)+'</p>'+btn('rwReloadGenres',rwText("Try again"),'secondary'):rwGraphLoading?rwSpinner():('<h3>'+rwText("Follow a connection.")+'</h3><p>'+rwText("Hover over a point to find artists.")+'</p>')}</section></div>`;}
  async function rwLoadGraph(){
    if(rwGraphLoading)return;
    rwGraphLoading=true;rwGraphFailure='';
    const version=rwGraphVersion;
    try{
      if(!rwData?.accountId)throw Error(rwText("Waiting for your library. Try refreshing the map shortly."));
      const data=await rwLocal('/v1/graph?accountId='+encodeURIComponent(rwData.accountId)+'&type=genres');
      if(version===rwGraphVersion)rwGraphData=data;
    }catch(e){rwGraphFailure=e.message||rwText("Unable to open the map.");}
    finally{rwGraphLoading=false;if(page==='graph'&&rwGraphType==='genres')setTimeout(render,0);}
  }
  const rwGenreCache=new Map();
  async function rwGraphDetail(node){const panel=$('#rwGraphDetail');if(!panel)return;rwGraphSelection=node.id;panel.innerHTML=`<h2>${E(node.name)}</h2>${rwSpinner()}`;if(rwGraphType==='artists'){const id=rwStore(node,'artist');panel.innerHTML=rwArtistCards([{...node,id:node.id,spotify_id:node.spotify_id}],1);return;}try{const name=node.name;const previous=rwGenreCache.get(name);let data=previous?.data;if(!data||Date.now()-previous.at>60000){data=await rwLocal('/v1/genre/artists?accountId='+encodeURIComponent(rwData.accountId)+'&name='+encodeURIComponent(name));rwGenreCache.set(name,{data,at:Date.now()});}if(rwGraphSelection!==node.id||!$('#rwGraphDetail'))return;panel.innerHTML=`<h2>${E(name)}</h2>`+[['followed',rwText("You follow")],['discover',rwText("Outside your follows")],['newcomers',rwText("Debuts this year")]].map(([key,label])=>`<h3>${label}</h3>${data[key].length?rwArtistCards(data[key],3):('<p class="muted">'+rwText("No verified matches yet.")+'</p>')}`).join('');}catch(e){if(rwGraphSelection===node.id)panel.innerHTML=`<h2>${E(node.name)}</h2><p>${E(e.message)}</p>`;}}
  function rwDrawGraph(){const canvas=$('#rwGraphCanvas'),data=rwGenreGraphView();if(!canvas||!data?.nodes.length)return;rwGraphCleanup?.();const stage=canvas.parentElement,rect=stage.getBoundingClientRect(),width=rect.width,height=Math.max(550,rect.height),dpr=Math.min(globalThis.devicePixelRatio||1,2),ctx=canvas.getContext('2d');canvas.width=width*dpr;canvas.height=height*dpr;canvas.style.height=height+'px';let scale=1,pan={x:0,y:0},drag=null,hover=null,raf=0;
    const groups=[...new Set(data.nodes.map(n=>n.group))].sort(),golden=2.3999632297,byId=new Map(),counts=new Map();
    const nodes=data.nodes.map((n,i)=>{const group=groups.indexOf(n.group),local=counts.get(n.group)||0;counts.set(n.group,local+1);const theta=group*golden,spacing=rwGenreMode==='broad'?115:42,gx=Math.cos(theta)*Math.sqrt(group+1)*spacing,gy=Math.sin(theta)*Math.sqrt(group+1)*spacing*.85,angle=local*golden,r=Math.sqrt(local)*(rwGenreMode==='broad'?32:13);const point={...n,x:gx+Math.cos(angle)*r,y:gy+Math.sin(angle)*r,r:rwGraphType==='artists'?3.5:Math.min(12,3+Math.log2(1+n.weight)),hue:75+(group*37)%130};byId.set(n.id,point);return point;});
    const bound=Math.max(200,...nodes.map(n=>Math.max(Math.abs(n.x),Math.abs(n.y))));const fit=Math.min(width,height)/(bound*2.3);scale=fit;
    const position=n=>({x:width/2+pan.x+n.x*scale,y:height/2+pan.y+n.y*scale});
    function draw(time=0){ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,width,height);ctx.lineWidth=.6;const neighbor=new Set([hover?.id]);if(hover)for(const e of data.edges)if(e.source===hover.id||e.target===hover.id){neighbor.add(e.source);neighbor.add(e.target);}for(const e of data.edges){const a=byId.get(e.source),b=byId.get(e.target);if(!a||!b)continue;const pa=position(a),pb=position(b);ctx.strokeStyle=hover&&(a.id===hover.id||b.id===hover.id)?'#b6e79385':'#7ca98513';ctx.beginPath();ctx.moveTo(pa.x,pa.y);ctx.lineTo(pb.x,pb.y);ctx.stroke();}for(const n of nodes){const p=position(n),match=!rwGraphQuery||n.name.toLowerCase().includes(rwGraphQuery.toLowerCase());ctx.globalAlpha=match?(!hover||neighbor.has(n.id)?1:.3):.1;ctx.fillStyle=`hsl(${n.hue} 48% 68%)`;ctx.beginPath();ctx.arc(p.x,p.y,Math.max(2,n.r*Math.min(scale,1.4)),0,Math.PI*2);ctx.fill();if(n===hover){ctx.strokeStyle='#d3f3a8';ctx.lineWidth=1;ctx.beginPath();ctx.arc(p.x,p.y,n.r*Math.min(scale,1.4)+6+Math.sin(time/180)*2,0,Math.PI*2);ctx.stroke();}if(n===hover||rwGraphQuery&&match||rwGraphType==='genres'&&(rwGenreMode==='broad'||n.weight>35)&&scale>=fit){ctx.font=n===hover?'600 14px sans-serif':'11px sans-serif';ctx.fillStyle='#dce7d7';ctx.fillText(n.name,p.x+n.r+7,p.y+4);}}ctx.globalAlpha=1;}
    const hit=e=>{const r=canvas.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;return nodes.find(n=>{const p=position(n);return Math.hypot(p.x-x,p.y-y)<Math.max(9,n.r*scale+4);});};
    canvas.onpointerdown=e=>{clearTimeout(rwGraphHoverTimer);drag={x:e.clientX,y:e.clientY,px:pan.x,py:pan.y,moved:false};canvas.setPointerCapture?.(e.pointerId);};canvas.onpointermove=e=>{if(drag){pan={x:drag.px+e.clientX-drag.x,y:drag.py+e.clientY-drag.y};drag.moved ||= Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>4;draw();return;}const next=hit(e);if(next===hover)return;hover=next;globalThis.cancelAnimationFrame(raf);clearTimeout(rwGraphHoverTimer);canvas.style.cursor=next?'pointer':'grab';draw();if(next)rwGraphHoverTimer=setTimeout(()=>rwGraphDetail(next),450);};canvas.onpointerup=e=>{if(drag&&!drag.moved){const n=hit(e);if(n?.kind==='family')rwToggleGenreGroup(n.name);else if(n)rwGraphDetail(n);}drag=null;};canvas.onpointercancel=canvas.onlostpointercapture=()=>{drag=null;};canvas.onpointerleave=()=>{clearTimeout(rwGraphHoverTimer);if(drag)return;hover=null;globalThis.cancelAnimationFrame(raf);draw();};canvas.onwheel=e=>{e.preventDefault();scale=Math.max(fit*.35,Math.min(fit*8,scale*Math.exp(-e.deltaY*.001)));draw();};draw();rwGraphCleanup=()=>{globalThis.cancelAnimationFrame(raf);clearTimeout(rwGraphHoverTimer);};
  }
  const rwBig=realDocument.createElement('dialog');rwBig.id='rwBigPlayer';rwBig.className='rw-big-player';shell.append(rwBig);
  // showModal() makes the whole Spotify document inert. Keep the interaction
  // boundary inside the full-screen RealWave host, including nested dialogs.
  const rwShade=realDocument.createElement('div'),rwDialogs=[],rwPanel=$('#dialog');
  rwShade.className='rw-dialog-shade';rwShade.hidden=true;shell.append(rwShade);
  const rwBackground=[...shell.querySelectorAll(':scope > aside,:scope > .workspace,:scope > footer')];
  function rwSyncDialogs(){
    const current=rwDialogs.at(-1)?.dialog;
    for(const el of rwBackground)el.inert=!!current;
    for(const el of [rwBig,rwPanel]){
      el.inert=el.open&&el!==current;
      el.style.zIndex=el===current?'2003':'2001';
    }
    rwShade.hidden=current!==rwPanel;
  }
  function rwShowDialog(dialog){
    if(!('inert' in dialog)){dialog.showModal();return;}
    const old=rwDialogs.findIndex(v=>v.dialog===dialog);
    const restore=old<0?root.activeElement:rwDialogs.splice(old,1)[0].restore;
    rwDialogs.push({dialog,restore});
    dialog.setAttribute('aria-modal','true');
    rwSyncDialogs();dialog.show();
  }
  rwShade.addEventListener('click',()=>{if(rwPanel.open)rwPanel.close();});
  for(const dialog of [rwPanel,rwBig])dialog.addEventListener('close',()=>{
    if(dialog.open)return;
    const index=rwDialogs.findIndex(v=>v.dialog===dialog);if(index<0)return;
    const [{restore}]=rwDialogs.splice(index,1);
    if(index<rwDialogs.length&&dialog.contains(rwDialogs[index].restore))rwDialogs[index].restore=restore;
    rwSyncDialogs();
    if(index===rwDialogs.length&&restore?.isConnected)restore.focus({preventScroll:true});
  });
  function rwDialogKeys(e){
    const dialog=rwDialogs.at(-1)?.dialog;
    if(!dialog?.open||e.defaultPrevented||e.isComposing||!shell.isConnected||shell.hidden)return;
    if(e.key==='Escape'){
      e.preventDefault();e.stopPropagation();
      if(!rwContext.hidden)rwContext.hidden=true;
      else if(dialog.dispatchEvent(new Event('cancel',{cancelable:true})))dialog.close();
    }else if(e.key==='Tab'){
      const controls=Array.from(dialog.querySelectorAll('button,input,a[href],textarea,select,[tabindex]'))
        .filter(el=>el.tabIndex>=0&&!el.disabled&&el.getClientRects().length);
      const first=controls[0],last=controls.at(-1);
      if(!dialog.contains(root.activeElement)||root.activeElement===(e.shiftKey?first:last)){
        e.preventDefault();(e.shiftKey?last:first)?.focus();
      }
    }
  }
  realDocument.addEventListener('keydown',rwDialogKeys,true);
  let rwPlaylistPage=null,rwBigContext='';
  const rwPlaylistOffset=p=>Math.floor((p.position??0)/100)*100;
  function rwRequestPlaylist(p,offset,focus=false){
    const request={id:p.id,offset,loading:true};
    rwPlaylistPage=request;
    call('playingPlaylistPage',{id:p.id,offset,focus}).then(data=>{
      if(request!==rwPlaylistPage||player?.playlist?.id!==p.id)return;
      Object.assign(request,data,{loading:false});
    }).catch(()=>{request.loading=false;request.error=true;}).finally(()=>{
      if(request===rwPlaylistPage&&rwBig.open&&player?.playlist?.id===p.id&&rwBigTab==='tracks')rwBigContent();
    });
  }
  function rwPlaylistContent(el,p){
    if(rwPlaylistPage?.id!==p.id)rwRequestPlaylist(p,rwPlaylistOffset(p),true);
    const current=rwPlaylistPage;
    if(el.rwPage===current&&el.rwLoaded&&!current.loading&&el.querySelector('.rw-playing-list'))return;
    const name=current.name||p.name||S.playlists?.find(i=>i.id===p.id)?.name||rwText('Playlist');
    const move=(offset,label)=>btn('rwPlaylistPage',label,'secondary','data-offset="'+offset+'"');
    const nav=[current.offset?move(Math.max(0,current.offset-100),rwText("Previous")):'',current.next!=null?move(current.next,rwText("Next")):''].join('');
    const rows=current.loading?rwSpinner():current.error?rwEmpty(rwText("Could not load this playlist."))+move(current.offset,rwText("Try again")):
      (current.tracks?.length?rwTrackRows(current.tracks):rwEmpty(rwText("No songs on this page.")))+(nav?'<div class="toolbar">'+nav+'</div>':'');
    el.innerHTML=`<section class="rw-playing-list"><h2>${E(name)}</h2>${rows}</section>`;
    el.rwPage=current;el.rwLoaded=!current.loading;
    el.querySelectorAll('[data-rw-track]').forEach((row,i)=>{
      const t=current.tracks[i],button=row.querySelector('[data-action=rwPlayTrack]');
      row.dataset.rwNumber=String(t.playlistPosition+1);
      row.dataset.rwUid=t.playlistUid;
      row.querySelector('.rw-row-number').textContent=row.dataset.rwNumber;
      if(button){button.dataset.id=t.spotify_id;button.dataset.rwPlaylist=p.id;button.dataset.rwUid=t.playlistUid;}
    });
    el.scrollTop=0;
    const active=[...el.querySelectorAll('[data-rw-track]')].find(row=>rwCurrentRow(row,player.item.id));
    if(active)active.scrollIntoView({block:'nearest'});
  }
  function rwCurrentRow(row,id){
    const t=rwEntities.get(row.dataset.rwTrack);
    if((t?.spotify_id||t?.id||row.dataset.rwTrack)!==id)return false;
    const p=player?.playlist;
    if(!p||!row.dataset.rwNumber)return true;
    const tracks=rwPlaylistPage?.tracks||[];
    if(p.uid&&tracks.some(t=>t.playlistUid===p.uid))return row.dataset.rwUid===p.uid;
    if(tracks.filter(t=>t.spotify_id===id).length===1)return true;
    return p.position==null||p.position===Number(row.dataset.rwNumber)-1;
  }
  rwBig.addEventListener('close',()=>{if(!rwBig.open){rwPlaylistPage=null;rwBigContext='';rwBigKey='';rwBigRequests=new Map();}});
  function rwBigShell(){const t=player?.item;if(!t)return rwEmpty(rwText("Select a song to open the player."));const artist=t.artists?.[0],a=rwBigAlbum?.album,genres=S.artists[artist?.id]?.genres||[],year=(a?.release_date||t.album?.release_date||'').slice(0,4);return `<button type="button" data-action="rwCloseBig" class="rw-big-close" aria-label="${rwText("Minimize player")}" title="${rwText("Minimize player (Esc)")}">⌄</button><div class="rw-big-layout"><section class="rw-big-cover-column"><div class="rw-big-heading"><button data-action="artist" data-id="${E(artist?.id||'')}"><h1>${E(t.artists?.map(a=>a.name).join(', '))}</h1></button><button data-action="album" data-id="${E(t.album?.id||'')}">${E(a?.name||t.album?.name)}${year?' · '+E(year):''}</button>${tags(genres.slice(0,6))}</div><div class="rw-tilt-cover">${image(t.album?.images?.[0]?.url||a?.images?.[0]?.url,t.album?.name)}<div class="rw-cover-shine"></div></div><div class="rw-big-track"><p class="eyebrow">${rwText("NOW PLAYING")}</p><h2>${E(t.name)}</h2></div></section><section class="rw-big-details"><div class="rw-big-tabs">${[['tracks',rwText(player?.playlist?"Playlist tracks":"Album tracks")],['lyrics',rwText("Lyrics")],['artist',rwText("About the artist")],['album',rwText("About the album")],['credits',rwText("Label and credits")]].map(([key,label])=>`<button data-action="rwBigTab" data-id="${key}" class="${rwBigTab===key?'active':''}">${label}</button>`).join('')}</div><div id="rwBigContent"></div></section></div><canvas id="rwSpectrum" aria-hidden="true"></canvas><div class="rw-big-transport"><button data-action="previous" aria-label="${rwText("Previous")}">❮</button><button data-action="togglePlay" class="rw-big-toggle" aria-label="${rwText("Play or pause")}">${player.is_playing?'Ⅱ':'▶'}</button><button data-action="next" aria-label="${rwText("Next")}">❯</button><span id="rwBigPosition">${fmt(player.progress_ms)}</span><input id="rwBigSeek" type="range" min="0" max="${t.duration_ms}" value="${player.progress_ms}" aria-label="${rwText("Track position")}"><span>${fmt(t.duration_ms)}</span><button data-action="rwStudio" title="${rwText("Audio studio")}">≋</button></div>`;}
  let rwAlbumInfo=null,rwModalInfinite=null;
  async function rwOpenBig(tab){if(tab)rwBigTab=tab;if(!player?.item){toast(rwText("Choose a song to start."));return;}rwBigContext=player.playlist?.id||'';rwPrepareTrack();rwBig.innerHTML=rwBigShell();if(!rwBig.open)rwShowDialog(rwBig);rwBigContent();rwTilt();rwStartSpectrum();await rwLoadBig();}
  let rwBigRequests=new Map();
  function rwPrepareTrack(){
    const id=player?.item?.id;
    if(id===rwBigKey)return;
    rwBigRequests=new Map();
    rwBigAlbum=rwBigArtist=rwBigProfile=rwBigLyrics=rwBigAnalysis=rwAlbumInfo=null;
    rwLastLyric=-1;
  }
  // Render the selected tab immediately. Do not wait for unrelated catalog
  // requests, and never allow a late response to replace the current track.
  async function rwLoadBig(){
    const t=player?.item;if(!t||!rwBig.open)return;
    rwPrepareTrack();rwBigKey=t.id;
    const pending=rwBigRequests,artist=t.artists?.[0]?.id,album=t.album?.id;
    const current=()=>pending===rwBigRequests&&rwBigKey===t.id&&player?.item?.id===t.id;
    function request(key,tabs,fetch,apply){
      if(pending.has(key))return;
      pending.set(key,true);
      Promise.resolve().then(fetch).then(result=>{
        if(!current())return;
        apply(result);
        if(!rwBig.open)return;
        if(key==='album')rwRefreshBigMetadata();
        if(tabs.includes(rwBigTab))rwBigContent();
      }).catch(()=>{
        if(!current())return;
        pending.delete(key);
        if(key==='lyrics')rwBigLyrics={available:false,lines:[]};
        if(rwBig.open&&tabs.includes(rwBigTab)){
          if(key==='album'&&rwBigTab==='tracks'&&!player.playlist){
            const el=$('#rwBigContent');if(el)el.innerHTML=rwEmpty(rwText("Album unavailable."));
          }else rwBigContent();
        }
      });
    }
    if(rwBigTab==='tracks'&&!player.playlist||['album','credits'].includes(rwBigTab)){
      if(album)request('album',['tracks','album','credits'],()=>call('album',{id:album}),d=>{
        rwBigAlbum=d;rwRegisterAlbum(d).catch(()=>{});
      });
    }
    if(rwBigTab==='lyrics')request('lyrics',['lyrics'],()=>call('lyrics',{id:t.id}),d=>{rwBigLyrics=d;});
    if(rwBigTab==='artist'&&artist){
      request('artist',['artist'],()=>call('artist',{id:artist}),d=>{rwBigArtist=d;});
      request('profile',['artist'],()=>rwData.profile(artist),d=>{rwBigProfile=d;});
    }
    if(album&&['album','credits'].includes(rwBigTab))request('info',['album','credits'],()=>rwLocal('/v1/album/info?artistId='+encodeURIComponent(artist||'')+'&name='+encodeURIComponent(t.album.name||'')+'&id='+encodeURIComponent(album)),d=>{rwAlbumInfo=d;});
    if(!pending.has('spectrum')&&!pending.has('analysis')){
      pending.set('spectrum',true);
      setTimeout(()=>{
        if(!current()||!rwBig.open)return;
        if(!player?.is_playing||document.hidden){pending.delete('spectrum');return;}
        if(!globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches)
          request('analysis',[],()=>call('audioAnalysis',{uri:t.uri}),d=>{rwBigAnalysis=d;});
      },800);
    }
  }
  function rwBigContent(){const el=$('#rwBigContent'),t=player?.item;if(!el||!t)return;const a=rwBigAlbum?.album;
    if(rwBigTab==='tracks'&&player.playlist){rwPlaylistContent(el,player.playlist);return;}
    if(rwBigTab==='tracks')el.innerHTML=rwBigAlbum?`<h2>${E(a.name)}</h2>${rwTrackRows(rwBigAlbum.tracks.map(x=>({...x,title:x.title||x.name,artist_name:x.artist||x.artists?.map(a=>a.name).join(', '),spotify_id:x.id})))}`:rwSpinner();
    if(rwBigTab==='lyrics'){el.innerHTML=rwBigLyrics?rwBigLyrics.available?`<div class="rw-lyrics ${rwBigLyrics.syncType==='LINE_SYNCED'?'synced':''}">${rwBigLyrics.lines.map((l,i)=>`<button data-action="rwLyricSeek" data-index="${i}" data-time="${l.startTimeMs}" ${rwBigLyrics.syncType!=='LINE_SYNCED'?'disabled':''}>${E(l.words)}</button>`).join('')}</div><p class="rw-lyric-credit">${E(rwBigLyrics.provider||'Spotify')}</p>`:rwEmpty(rwText("Lyrics unavailable for this track.")):rwSpinner();rwLastLyric=-1;rwSyncLyrics();}
    if(rwBigTab==='artist'){const bio=rwBigArtist?.artist?.biography||rwBigProfile?.description;el.innerHTML=`<h2>${E(t.artists?.[0]?.name)}</h2>${bio?`<p class="rw-long-text">${E(bio)}</p>`:rwEmpty(rwText("Biography unavailable."))}`;}
    if(rwBigTab==='album')el.innerHTML=`<h2>${E(a?.name||t.album.name)}</h2>${rwAlbumInfo?.description?`<p class="rw-long-text">${E(rwAlbumInfo.description)}</p>`:''}${metadata([[rwText("Artist"),t.artists?.map(a=>a.name).join(', ')],[rwText("Release"),a?.release_date],[rwText("Tracks"),a?.total_tracks],[rwText("Format"),a?.album_type],[rwText("Label"),a?.label]])}`;
    if(rwBigTab==='credits')el.innerHTML=`<h2>${rwText("Label and credits")}</h2>${metadata([[rwText("Label"),a?.label||rwAlbumInfo?.label],[rwText("Copyright"),rwCredits(a)],['UPC',a?.external_ids?.upc],[rwText("Production"),rwAlbumInfo?.producer],[rwText("Engineering"),rwAlbumInfo?.engineer]])}`;
  }
  function rwSyncLyrics(){if(!rwBig.open||rwBigTab!=='lyrics'||rwBigLyrics?.syncType!=='LINE_SYNCED')return;const progress=player?.progress_ms||0,lines=rwBigLyrics.lines;let index=-1;for(let i=0;i<lines.length;i++){if(lines[i].startTimeMs<=progress)index=i;else break;}if(index===rwLastLyric)return;rwLastLyric=index;rwBig.querySelectorAll('.rw-lyrics button').forEach((el,i)=>el.classList.toggle('active',i===index));if(index>=0)rwBig.querySelectorAll('.rw-lyrics button')[index]?.scrollIntoView({block:'center',behavior:globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});}
  function rwTilt(){const cover=$('.rw-tilt-cover');if(!cover)return;cover.onpointermove=e=>{if(globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches)return;const r=cover.getBoundingClientRect(),x=(e.clientX-r.left)/r.width,y=(e.clientY-r.top)/r.height;cover.style.setProperty('--rx',((.5-y)*7)+'deg');cover.style.setProperty('--ry',((x-.5)*7)+'deg');cover.style.setProperty('--mx',x*100+'%');cover.style.setProperty('--my',y*100+'%');cover.classList.add('hovered');};cover.onpointerleave=()=>{cover.style.setProperty('--rx','0deg');cover.style.setProperty('--ry','0deg');cover.classList.remove('hovered');};}
  let rwSpectrumFrame=0,rwSpectrumCleanup=null,rwSpectrumWake=null;
  function rwStartSpectrum(){} // Installed by precision.js before any player interaction.
  // Closing is local and immediate, even while metadata requests are pending.
  rwBig.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-action="rwCloseBig"]');
    if(!button)return;event.preventDefault();event.stopPropagation();rwBig.close();
    $('footer [data-action="rwExpand"]')?.focus({preventScroll:true});
  });
  rwBig.addEventListener('close',()=>{if(!rwBig.open)rwSpectrumCleanup?.();});rwBig.addEventListener('click',e=>{if(e.target===rwBig){const r=rwBig.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)rwBig.close();}});
  const rwPollBefore=poll;poll=async()=>{await rwPollBefore();rwPlayerAt=Date.now();const t=player?.item;if(!t)return;const nowKey=[t.id,t.artists?.map(a=>a.id).join(','),t.album?.images?.[0]?.url].join('|');if($('#now').dataset.rwNow!==nowKey){$('#now').dataset.rwNow=nowKey;$('#now').innerHTML=`<button class="now-art" data-action="rwExpand" title="${rwText("Open player")}">${image(t.album?.images?.[0]?.url)||'♪'}</button><div><button data-action="album" data-id="${E(t.album?.id||'')}"><b>${E(t.name)}</b></button><small>${t.artists.map(a=>`<button data-action="artist" data-id="${E(a.id)}">${E(a.name)}</button>`).join(', ')}</small></div>`;}const repeatButton=$('footer [data-action="repeat"]'),shuffleButton=$('footer [data-action="shuffle"]');repeatButton.classList.toggle('active',player.repeat_state!=='off');repeatButton.setAttribute('aria-pressed',String(player.repeat_state!=='off'));if(!repeatButton.dataset.rwIcon)repeatButton.textContent=player.repeat_state==='track'?'↻¹':'↻';repeatButton.title=player.repeat_state==='off'?rwText("Repeat off"):player.repeat_state==='track'?rwText("Repeat track"):rwText("Repeat album or playlist");shuffleButton.classList.toggle('active',!!player.shuffle_state);if(rwBig.open){const nextContext=player.playlist?.id||'',changed=rwBigContext!==nextContext;
    if(changed||rwBigKey!==t.id&&player.playlist?.position!=null&&rwPlaylistOffset(player.playlist)!==rwPlaylistPage?.offset)rwPlaylistPage=null;
    if(changed){rwBigContext=nextContext;rwBigKey='';}
    if(rwBigKey!==t.id){rwPrepareTrack();rwSwapBigTrack();rwBigContent();rwTilt();rwStartSpectrum();rwLoadBig();}
    else if(!rwFocus&&player.is_playing&&!document.hidden&&!rwBigRequests.has('spectrum'))rwLoadBig();
    if(!rwBig.querySelector('.rw-big-toggle').dataset.rwIcon)rwBig.querySelector('.rw-big-toggle').textContent=player.is_playing?'Ⅱ':'▶';$('#rwBigPosition').textContent=fmt(player.progress_ms);if(root.activeElement?.id!=='rwBigSeek')$('#rwBigSeek').value=player.progress_ms;rwSyncLyrics();rwSpectrumWake?.();}document.querySelectorAll('.rw-record').forEach(r=>r.classList.toggle('is-playing',!!player.is_playing));};
  async function rwPlanEntity(type,id,list){let entity;if(type==='artist'){const a=S.artists[id]||rwArtistViews.get(id)?.artist||rwEntities.get(id);entity={...a,id:rwSpotifyId(a)||id,spotify_id:rwSpotifyId(a)||id,type:'artist'};list ||= 'artists';}else if(type==='album'){const a=(await call('album',{id})).album;entity={...a,type:'album',spotify_id:id};list ||= 'albums';}else{const t=S.tracks[id]||rwEntities.get(id)||(player?.item?.id===id?player.item:null);entity={...t,name:t?.title||t?.name,id,spotify_id:id,type:'track'};list ||= 'recommendations';}if(!entity?.name)throw Error(rwText("Open the details before saving this item."));await rwLocal('/v1/listening/item',{list,entity});rwJournal=null;toast(rwText("Saved to your listening list."));if(page==='listening')rwFetchJournal();}
  async function rwSurprise(seed){const request=++detailRequest;modal(('<h2>'+rwText("Surprise me")+'</h2><p class="muted">'+rwText("Finding songs outside your library…")+'</p>')+rwSpinner());const model=await rwLocal('/v1/surprise',{seed}),artists=model.artists.slice(0,10),known=new Set(allTracks().map(t=>t.id)),knownIsrc=new Set(allTracks().map(t=>t.isrc).filter(Boolean)),knownArtists=new Set([...allTracks().flatMap(t=>(t.artists||[]).map(a=>a.id)),...Object.values(S.artists).filter(a=>a.followed).map(a=>a.id),...model.knownArtists.filter(id=>id.startsWith('spotify:')).map(id=>id.split(':').at(-1))]);rwSurpriseRows=[];const perArtist=new Map();for(const a of artists){if(request!==detailRequest||!$('#dialog').open)return;try{const id=await rwResolve(a,'artist');if(knownArtists.has(id))continue;const view=await call('artist',{id});for(const t of view.topTracks||[]){if(known.has(t.id)||t.isrc&&knownIsrc.has(t.isrc)||rwSurpriseRows.some(r=>r.id===t.id))continue;if((perArtist.get(id)||0)>=2)continue;rwSurpriseRows.push({...t,spotify_id:t.id,artist_name:t.artist||view.artist.name});perArtist.set(id,(perArtist.get(id)||0)+1);}}catch{}}if(request!==detailRequest||!$('#dialog').open)return;modal(`<h2>${rwText("Surprise me")}</h2>${rwSurpriseRows.length?`<p>${rwSurpriseRows.length} ${rwText("tracks outside your saved library")}${seed?(' · '+rwText("based on")+' ')+E(seed.name):''}.</p>${rwTrackRows(rwSurpriseRows)}<div class="toolbar">${btn('rwCreateSurprise',rwText("Create my playlist"),'primary')}</div>`:rwEmpty(model.seedPending?rwText("Checking the starting track’s style."):rwText("Still finding new artist connections."),rwText("Try again when metadata loads."))}<form id="rwSurpriseSeed"><label>${rwText("Start with a song")}<input name="q" placeholder="${rwText("Song title and artist")}" required></label><button class="secondary">${rwText("Choose starting song")}</button></form>`);}
  const rwHandleListening=handle;handle=async(action,b)=>{
    const id=b?.dataset.id;
    if(action==='playTrack'){localActive=false;localAudio.pause();const t=S.tracks[id]||modalTable.find(t=>t.id===id)||rwEntities.get(id)||(player?.item?.id===id?player.item:null),albumId=t?.albumId||t?.album?.id,context=page==='library'&&rwLibraryTab==='playlists'&&selected?'spotify:playlist:'+selected:rwDetail?.type==='album'?'spotify:album:'+rwDetail.id:albumId?'spotify:album:'+albumId:undefined;await call('play',{contextUri:context,uris:['spotify:track:'+id],trackUri:'spotify:track:'+id});await poll();return;}
    if(action==='rwPlaylistPage'){
      if(player?.playlist){rwRequestPlaylist(player.playlist,Number(b.dataset.offset));rwBigContent();}
      return;
    }
    if(action==='rwPlayTrack'&&b.dataset.rwPlaylist){
      const playlist=b.dataset.rwPlaylist;
      if(player?.playlist?.id!==playlist)return;
      await call('play',{contextUri:'spotify:playlist:'+playlist,trackUri:'spotify:track:'+id,playlistUid:b.dataset.rwUid});
      await poll();return;
    }
    if(action==='rwExpand'){await rwOpenBig(player?.playlist?'tracks':undefined);return;}
    if(action==='rwCloseBig'){rwBig.close();return;}
    if(action==='rwLyrics'){await rwOpenBig('lyrics');return;}
    if(action==='rwBigTab'){rwBigTab=id;rwBig.querySelectorAll('[data-action="rwBigTab"]').forEach(b=>b.classList.toggle('active',b.dataset.id===id));rwBigContent();rwLoadBig();return;}
    if(action==='rwLyricSeek'){if(rwBigLyrics?.syncType==='LINE_SYNCED')await call('seek',{ms:Number(b.dataset.time)});await poll();return;}
    if(action==='rwQuality'){const request=++detailRequest;modal(('<h2>'+rwText("Streaming quality")+'</h2>')+rwSpinner());rwQuality=await call('nativeQuality');if(request!==detailRequest||!$('#dialog').open)return;modal(`<h2>${rwText("Streaming quality")}</h2><form id="rwQualityForm" class="form"><label>${rwText("Quality")}<select name="quality">${(rwQuality.formats||[]).filter(f=>f?.supported).map(f=>`<option value="${f.quality}" ${f.quality===rwQuality.value?'selected':''}>${E(rwQualityLabels[f.quality]||(''+rwText("Format")+' ')+f.quality)}</option>`).join('')}</select></label><label class="rw-check"><input type="checkbox" name="auto" ${rwQuality.autoAdjust?'checked':''} ${rwQuality.autoAdjustSupported===false?'disabled':''}><span>${rwText("Adjust quality automatically")}</span></label><button class="primary">${rwText("Apply")}</button></form>`);return;}
    if(action==='queue'){const q=await call('queue');modal(`<h2>${rwText("Play queue")}</h2>${q.queue?.length?rwTrackRows(q.queue.map(t=>({...t,spotify_id:t.id,artist_name:t.artists?.map(a=>a.name).join(', ')}))):rwEmpty(rwText("The queue is empty.|779"))}`);return;}
    if(action==='rwListening'){nav('listening');return;}
    if(action==='rwGraph'){nav('graph');return;}
    if(action==='rwGraphType'){rwGraphType=id;rwGraphData=null;rwGraphQuery='';render();return;}
    if(action==='rwReloadGenres'){rwGenreCache.clear();await rwLoadGraph();return;}
    if(action==='rwGraphReset'){rwGraphCleanup?.();rwDrawGraph();return;}
    if(action==='rwMetricPeriod'){rwMetricPeriod=id;rwPaintDashboard();return;}
    if(action==='rwLetter'){rwLetter=rwLetter===id?'':id;render();return;}
    if(action==='rwPlan'){await rwPlanEntity(b.dataset.type,id);return;}
    if(action==='rwPlanCandidate'){const a=rwEntities.get(id),resolved=await rwResolve(a,'artist');await call('artist',{id:resolved});await load(false);await rwPlanEntity('artist',resolved);return;}
    if(action==='rwOpenPlan'){const item=rwJournal.items.find(i=>i.item_id===id),e=item.entity,entityId=e.spotify_id||e.id;if(e.type==='artist')await detailArtist(entityId);else if(e.type==='album')await detailAlbum(entityId);else await detail(entityId);return;}
    if(action==='rwNewPlan'){const list=b.dataset.list;modal(`<h2>${list==='albums'?rwText("Album"):list==='artists'?rwText("Artist"):rwText("Recommendation")} ${rwText("to hear")}</h2><form id="rwPlanSearch" data-list="${list}" class="form"><input type="search" name="q" required placeholder="${rwText("Search catalog")}">${list==='recommendations'?('<select name="type"><option value="track">'+rwText("Songs")+'</option><option value="album">'+rwText("Albums")+'</option><option value="artist">'+rwText("Artists")+'</option></select>'):''}<button class="primary">${rwText("Search")}</button></form><div id="rwPlanResults"></div>`);return;}
    if(action==='rwPlanSearchResult'){await rwPlanEntity(b.dataset.type,id,b.dataset.list);$('#dialog').close();await rwFetchJournal();return;}
    if(action==='rwEditGenres'){const a=await rwData.profile(id),name=a?.name||S.artists[id]?.name;modal(`<h2>${rwText("Genres for")} ${E(name)}</h2><form id="rwGenreEdit" class="form" data-id="${E(id)}"><label>${rwText("Comma-separated genres")}<input name="genres" value="${E((a?.genres||[]).map(g=>g.name).join(', '))}"></label><p class="muted">${rwText("Your choices stay attached to this artist. Original sources are preserved.")}</p><button class="primary">${rwText("Save my genres")}</button></form>`);return;}
    if(action==='rwGoalSettings'){if(!rwJournal)await rwFetchJournal();modal(`<h2>${rwText("Weekly goals")}</h2><p class="muted">${rwText("Set a goal to zero to pause it.")}</p><form id="rwGoalForm" class="form">${rwJournal.goals.map(g=>`<label>${E(g.name)}<input type="number" name="${g.kind}" min="0" max="50" value="${g.target}" required></label>`).join('')}<button class="primary">${rwText("Save goals")}</button></form>`);return;}
    if(action==='rwSurprise'){await rwSurprise();return;}
    if(action==='rwSeedChoice'){const seed=rwEntities.get(id);await rwSurprise({name:seed.name||seed.title,artists:seed.artists});return;}
    if(action==='rwCreateSurprise'){if(!rwSurpriseRows.length)return;const p=await call('createPlaylist',{name:(''+rwText("RealWave · Surprise me")+' · ')+new Date().toLocaleDateString(rwText.locale),description:rwText("Discoveries outside your RealWave library."),trackIds:rwSurpriseRows.map(t=>t.id)});$('#dialog').close();rwLibraryTab='playlists';nav('library',p.id);await load();toast(rwText("Playlist created."));return;}
    return rwHandleListening(action,b);
  };
  document.addEventListener('submit',safe(async e=>{
    if(e.target.id==='rwQualityForm'){
      e.preventDefault();const form=e.target;if(form.dataset.saving)return;
      const f=new FormData(form),button=form.querySelector('button');form.dataset.saving='true';
      const controls=[...form.querySelectorAll('input,select,button')],disabled=controls.map(c=>c.disabled);
      controls.forEach(c=>c.disabled=true);button.textContent=rwText("Applying…");form.setAttribute('aria-busy','true');
      try{
        await call('nativeSetQuality',{value:Number(f.get('quality'))});
        if(rwQuality.autoAdjustSupported!==false)await call('nativeAutoQuality',{enabled:f.get('auto')==='on'});
        if(form.isConnected){$('#dialog').close();toast(rwText("Spotify quality updated."));}
      }catch(error){toast(error.message);}finally{
        delete form.dataset.saving;form.removeAttribute('aria-busy');controls.forEach((c,i)=>c.disabled=disabled[i]);button.textContent=rwText("Apply");
      }
    }
    if(e.target.id==='rwGenreEdit'){e.preventDefault();const id=e.target.dataset.id,genres=String(new FormData(e.target).get('genres')).split(',').map(s=>s.trim()).filter(Boolean);await rwLocal('/v1/artist/genres',{artistId:id,genres});rwData.profiles.delete(id);rwData.lastOverlayAt=0;await rwData.refresh();await rwData.discover();await load(false);$('#dialog').close();await detailArtist(id);}
    if(e.target.id==='rwGoalForm'){e.preventDefault();const f=new FormData(e.target);for(const g of rwJournal.goals)await rwLocal('/v1/listening/goal',{kind:g.kind,target:Number(f.get(g.kind))});$('#dialog').close();await rwFetchJournal();}
    if(e.target.id==='rwPlanSearch'){e.preventDefault();await rwSearchListening(e.target);}
    if(e.target.id==='rwSurpriseSeed'){e.preventDefault();const r=await call('search',{q:new FormData(e.target).get('q'),type:'track'});$('#modal').innerHTML=`<h2>${rwText("Choose a starting song")}</h2>${r.items.slice(0,10).map(t=>{const id=rwStore(t,'track');return `<div class="list-row"><div class="list-info"><h3>${E(t.name||t.title)}</h3><p>${E(t.artist||'')}</p></div>${btn('rwSeedChoice',rwText("Use this song"),'secondary',`data-id="${E(id)}"`)}</div>`;}).join('')}`;}
  }));
  document.addEventListener('change',safe(async e=>{if(e.target.id==='rwBigSeek'){await call('seek',{ms:Number(e.target.value)});await poll();}if(e.target.dataset.rwItem){await rwLocal('/v1/listening/item',{itemId:e.target.dataset.rwItem,status:e.target.value});await rwFetchJournal();}}));
  document.addEventListener('input',e=>{if(e.target.id==='rwGraphSearch'){rwGraphQuery=e.target.value;rwGraphCleanup?.();rwDrawGraph();}});
  const rwNewNav=nav;nav=(next,id=null)=>{if(next==='listening')rwJournal=null;return rwNewNav(next,id);};

  setInterval(()=>{if(page==='discover'&&!document.hidden)rwLoadMetrics();},60000);
