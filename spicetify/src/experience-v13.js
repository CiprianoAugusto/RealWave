  // Browsing modes organize tags without changing musical taste or source metadata.
  let rwGenreMode='broad',rwExpandedGenres=new Set(),rwGenreHierarchyCache=null,rwSelectedGenreGroup=null;
  const rwBrowseGenres=genres=>RealWaveGenres.values(genres,rwGenreMode);
  const rwMatchesGenres=genres=>RealWaveGenres.matches(genres,genre,rwGenreMode);
  function rwGenreModeButtons(){return `<div class="rw-genre-modes" role="group" aria-label="${rwText("Genre details")}">${[['broad',rwText("Broad")],['expert',rwText("Detailed")]].map(([mode,label])=>`<button type="button" data-action="rwGenreMode" data-id="${mode}" aria-pressed="${rwGenreMode===mode}" class="${rwGenreMode===mode?'active':''}">${label}</button>`).join('')}</div>`;}
  const rwLibraryV13=library;library=()=>rwLibraryV13().replace('<div class="tabs rw-library-tabs">',rwGenreModeButtons()+'<div class="tabs rw-library-tabs">');
  function rwGenreHierarchy(){
    if(rwGenreHierarchyCache?.source===rwGraphData&&rwGenreHierarchyCache?.artists===S.artists)return rwGenreHierarchyCache.value;
    const artists=Object.values(S.artists).filter(rwFollowed);
    const value=RealWaveGenres.hierarchy(rwGraphData?.nodes||[],artists);
    rwGenreHierarchyCache={source:rwGraphData,artists:S.artists,value};return value;
  }
  function rwGenreGraphView(){
    if(rwGraphType!=='genres'||rwGenreMode==='expert')return rwGraphData;
    const h=rwGenreHierarchy(),nodes=h.groups.map(g=>({...g})),edges=[...h.edges];
    for(const group of h.groups)if(rwExpandedGenres.has(group.name))for(const child of group.children){nodes.push(child);edges.push({source:group.id,target:child.id,weight:1});}
    return {type:'genres',nodes,edges};
  }
  function rwToggleGenreGroup(name){rwExpandedGenres.has(name)?rwExpandedGenres.delete(name):rwExpandedGenres.add(name);rwSelectedGenreGroup=name;render();}
  const rwGraphPageV13=rwGraphPage;rwGraphPage=()=>{
    let html=rwGraphPageV13();if(rwGraphType!=='genres')return html;
    html=html.replace('<div class="rw-graph-layout">',rwGenreModeButtons()+'<div class="rw-graph-layout">');
    if(rwGenreMode==='broad'){
      const groups=rwGenreHierarchy().groups;
      html=html.replace(/<div class="rw-graph-count">[\s\S]*?<\/div>/,`<div class="rw-graph-count">${groups.length} ${rwText("genres · click to expand subgenres")}</div>`);
      html+=`<div class="rw-genre-branches" aria-label="${rwText("Expand genres")}">${groups.map(g=>`<button type="button" data-action="rwGenreExpand" data-id="${E(g.name)}" aria-expanded="${rwExpandedGenres.has(g.name)}">${E(g.name)} <span>${rwExpandedGenres.has(g.name)?'−':'+'}</span></button>`).join('')}</div>`;
    }
    return html;
  };
  const rwGraphDetailV13=rwGraphDetail;rwGraphDetail=async node=>{
    if(node.kind!=='family'){rwSelectedGenreGroup=null;return rwGraphDetailV13(node);}
    rwSelectedGenreGroup=node.name;
    rwGraphSelection=node.id;const panel=$('#rwGraphDetail');if(!panel)return;
    const artists=Object.values(S.artists).filter(a=>rwFollowed(a)&&RealWaveGenres.matches(a.genres,node.name,'broad'));
    panel.innerHTML=`<h2>${E(node.name)}</h2><p>${artists.length} ${rwText("followed artists")} · ${node.children.length} ${rwText("styles in your library")}</p><div class="toolbar">${btn('rwGenreExpand',rwExpandedGenres.has(node.name)?rwText("Collapse subgenres"):rwText("Expand subgenres"),'secondary',`data-id="${E(node.name)}"`)}${btn('rwBrowseGenre',rwText("View artists in library"),'subtle',`data-id="${E(node.name)}"`)}</div><div class="rw-subgenre-list">${node.children.map(n=>btn('rwGenreInspect',E(n.name),'subtle',`data-id="${E(n.id)}"`)).join('')}</div>${rwArtistCards(artists,6)}`;
  };
  // Do not replace actionable nodes halfway through a pointer click.
  const rwRenderV13=render;render=()=>rwAfterInteraction('render',()=>{rwRenderV13();if(page==='graph'&&rwGraphType==='genres'&&rwGenreMode==='broad'&&rwSelectedGenreGroup){const group=rwGenreHierarchy().groups.find(g=>g.name===rwSelectedGenreGroup);if(group)rwGraphDetail(group);}});
  const rwChatGPTPaintV13=rwChatGPTPaint;rwChatGPTPaint=()=>rwAfterInteraction('chatgpt',rwChatGPTPaintV13);
  const rwGraphPaintV13=rwGraphPaint;rwGraphPaint=()=>rwAfterInteraction('graph',rwGraphPaintV13);
  const rwNavV13=nav;nav=(...args)=>{++detailRequest;return rwNavV13(...args);};
  const rwPendingButtons=new WeakSet();
  const rwDialogActions=new Set(['rwSettings','rwStudio','rwQuality','queue','rwPlaylistSuggestions','rwArtist','rwAlbum','rwTrack','artist','album','track','rwNewPlan','rwPlanPreview','rwPlanSearchBack','rwEditGenres','rwGoalSettings','rwChooseTarget','rwEditPlan','rwNowGraph','rwSurprise','catalog','rwPlaylistBrief','rwExpand','rwLyrics']);
  const rwHandleV13=handle;handle=async(action,b)=>{
    if(rwDialogActions.has(action))++detailRequest;
    if(action==='rwSettings'){++detailRequest;$('#dialog').close();if(rwBig.open)rwBig.close();nav('settings');return;}
    if(action==='rwGenreMode'){
      const next=b.dataset.id==='expert'?'expert':'broad';if(next===rwGenreMode)return;
      if(genre)genre=next==='broad'?RealWaveGenres.family(genre):'';
      rwGenreMode=next;rwSelectedGenreGroup=null;rwVisible=60;rwGraphSelection=null;rwSavePreferences();render();return;
    }
    if(action==='rwGenreExpand'){rwToggleGenreGroup(b.dataset.id);return;}
    if(action==='rwGenreInspect'){
      const node=rwGraphData?.nodes.find(n=>n.id===b.dataset.id);if(node){rwSelectedGenreGroup=null;await rwGraphDetailV13(node);}return;
    }
    if(action==='rwBrowseGenre'){rwLibraryTab='artists';genre=b.dataset.id;query='';rwLetter='';selected=null;page='library';rwSavePreferences();render();return;}
    if(action==='rwPlanSearchBack'){rwRestorePlanSearch();return;}
    if(action==='rwPlanPreview'){
      rwPlanSearchSnapshot={html:$('#modal').innerHTML,q:$('#rwPlanSearch')?.elements.q.value||'',type:$('#rwPlanSearch')?.elements.type?.value||'',scroll:$('#dialog').scrollTop};
      const type=b.dataset.type,id=b.dataset.id;
      const preview=type==='artist'?detailArtist(id):type==='album'?detailAlbum(id):detail(id),version=detailRequest;await preview;
      if(version!==detailRequest)return;
      if($('#dialog').open&&!$('#modal [data-action=rwPlanSearchBack]'))$('#modal').insertAdjacentHTML('afterbegin',btn('rwPlanSearchBack',('← '+rwText("Back to search")+''),'subtle'));
      return;
    }
    const button=b instanceof globalThis.HTMLElement?b:null;
    if(button&&rwPendingButtons.has(button))return;
    if(button){rwPendingButtons.add(button);button.setAttribute('aria-busy','true');}
    try{return await rwHandleV13(action,b);}finally{if(button){rwPendingButtons.delete(button);button.removeAttribute('aria-busy');}}
  };
  let rwPlanSearchSnapshot=null,rwPlanSearchSequence=0;
  function rwRestorePlanSearch(){const snapshot=rwPlanSearchSnapshot;if(!snapshot)return;modal(snapshot.html);const form=$('#rwPlanSearch');if(form){form.elements.q.value=snapshot.q;if(form.elements.type)form.elements.type.value=snapshot.type;}$('#dialog').scrollTop=snapshot.scroll;}
  async function rwSearchListening(form){
    const f=new FormData(form),type=f.get('type')||{artists:'artist',albums:'album',recommendations:'track'}[form.dataset.list],q=String(f.get('q')||'').trim();if(!q)return;
    const request=++rwPlanSearchSequence,panel=$('#rwPlanResults'),button=form.querySelector('button');
    button.disabled=true;button.textContent=rwText("Searching…");panel.innerHTML=rwSpinner();
    try{
      const results=await call('search',{q,type});
      if(request!==rwPlanSearchSequence||!form.isConnected||!$('#dialog').open)return;
      panel.innerHTML=results.items.slice(0,15).map(a=>{
        const id=rwStore(a,type),src=a.image||a.images?.[0]?.url||a.album?.images?.[0]?.url;
        const artist=typeof a.artist==='string'?a.artist:a.artist?.name||a.artists?.map(x=>x.name).join(', ')||'';
        return `<div class="rw-plan-search-row"><button type="button" class="rw-plan-preview" data-action="rwPlanPreview" data-type="${type}" data-id="${E(id)}">${image(src,a.name||a.title)}<span><b>${E(a.name||a.title)}</b>${artist?`<small>${E(artist)}</small>`:''}</span></button>${btn('rwPlanSearchResult',rwText("Save|504"),'secondary',`data-type="${type}" data-id="${E(id)}" data-list="${E(form.dataset.list)}"`)}</div>`;
      }).join('')||rwEmpty(rwText("No results."));
      await load(false);
    }catch(error){if(form.isConnected){panel.innerHTML=rwEmpty(rwText("Search is unavailable right now."),error.message);}}
    finally{if(form.isConnected){button.disabled=false;button.textContent=rwText("Search");}}
  }
  $('#dialog').addEventListener('close',()=>{if(!$('#dialog').open){++rwPlanSearchSequence;++detailRequest;rwAudioOpen=false;}});
