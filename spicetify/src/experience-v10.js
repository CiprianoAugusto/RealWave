  // Keep graph nodes on screen while an independently computed, persisted map loads.
  let rwGraphMessage='',rwGraphError=false,rwExpansion=null,rwChatGPT=null,rwChatGPTAt=0,rwChatGPTModelsAt=0,rwChatGPTBusy=false,rwChatGPTQueued="",rwAIAction=false,rwV10Disposed=false;
  const rwGraphMemory=new Map(),rwGraphViewKey=()=>[rwData?.accountId,rwMapFocus,rwGraphLimit,rwMapGenre,rwMapCountry,rwMapUnheard].join('|');
  function rwGraphProgress(){
    const scope=rwFullGraph?$('#modal'):$('#main'),status=scope?.querySelector('#rwGraphProgress'),button=scope?.querySelector('[data-action=rwGraphMore]');
    if(status){status.hidden=!rwGraphMessage;status.classList.toggle('has-error',rwGraphError);status.innerHTML=(rwGraphMessage?'<span class="'+(rwGraphError?'':'rw-node-loading')+'" aria-hidden="true"></span><span>'+E(rwGraphMessage)+'</span>':'')+(rwGraphError?btn('rwGraphRetry',rwText("Try again"),'secondary'):'');}
    if(button){button.disabled=rwNeighborsBusy||!!rwExpansion;button.textContent=button.disabled?rwText("Finding connections…"):rwGraphLimit>=60?rwText("Refresh connections"):rwText("Explore more");button.setAttribute('aria-busy',String(button.disabled));}
  }
  function rwGraphPaint(){if(rwV10Disposed)return;if(rwFullGraph&&$('#dialog').open)$('#modal').innerHTML=rwArtistMapPage();else if(page==='graph'&&rwGraphType==='artists')render();rwGraphProgress();}
  const rwArtistMapV10=rwArtistMapPage;rwArtistMapPage=()=>{const busy=rwNeighborsBusy;if(rwGraphError)rwNeighborsBusy=true;const html=rwArtistMapV10();rwNeighborsBusy=busy;return html.replace('</h1>','</h1><div id="rwGraphProgress" class="rw-graph-progress" role="status" aria-live="polite"'+(!rwGraphMessage?' hidden':'')+'><span>'+E(rwGraphMessage)+'</span></div>');};
  const rwDelay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  async function rwBounded(promise,ms){let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(rwText("The catalog took too long to respond. Your connections are still here."))),ms);})]);}finally{clearTimeout(timer);}}
  rwOpenMap=async(id,fullscreen=false)=>{
    ++rwNeighborRequest;rwExpansion=null;rwNeighborsBusy=false;rwFullGraph=fullscreen;rwGraphLimit=20;rwMapFocus=id;rwGraphType='artists';rwGraphMessage=rwText("Loading saved connections…");rwGraphError=false;
    const memory=rwGraphMemory.get(rwGraphViewKey());rwNeighborData=memory||null;
    if(fullscreen){modal(('<h2>'+rwText("Artist map")+'</h2>')+rwSpinner());$('#dialog').classList.add('rw-full-graph');rwGraphPaint();}else nav('graph');await rwLoadNeighbors();
  };
  rwLoadNeighbors=async({refresh=false}={})=>{
    if(!rwData?.accountId||rwV10Disposed)return;const key=rwGraphViewKey();if(rwNeighborsBusy&&rwNeighborKey===key)return;
    rwNeighborKey=key;const request=++rwNeighborRequest;rwNeighborsBusy=true;rwGraphError=false;rwGraphMessage=rwText("Connecting artists, genres and eras…");rwGraphProgress();
    const current=()=>!rwV10Disposed&&request===rwNeighborRequest;
    const paint=data=>{if(!current()||!Array.isArray(data?.nodes))return;rwNeighborData=data;rwMapFocus=data.focus?.id||rwMapFocus;rwGraphMemory.set(key,data);rwGraphMemory.set(rwGraphViewKey(),data);rwGraphPaint();};
    try{
      if(!rwNeighborData){const saved=await RealWaveViewCache.read(rwData.accountId,'graph-v10:'+key).catch(()=>null);if(saved)paint(saved);}
      if(!current())return;
      const q=new URLSearchParams({accountId:rwData.accountId,focus:rwMapFocus,limit:rwGraphLimit,genre:rwMapGenre,country:rwMapCountry,unheard:rwMapUnheard?'1':'0',refresh:refresh?'1':'0'});
      let data=await rwLocal('/v1/graph/neighbors?'+q);if(!current())return;paint(data);
      if(data.pending&&data.jobId){const job=data.jobId;let finished=false,pollFailures=0;
        for(let i=0;i<95&&current();i++){await rwDelay(800);if(!current())return;let status;try{status=await rwLocal('/v1/graph/job?'+new URLSearchParams({accountId:rwData.accountId,id:job}));}catch(e){if(!current())return;if(/timeout|timed out|aborted|fetch|network/i.test(e.message)&&pollFailures++<3){rwGraphMessage=rwText("Sources are busy. Your map is saved while the search continues.");rwGraphProgress();continue;}throw e;}if(!current())return;
          if(status.status==='failed')throw Error(status.error);if(status.status==='complete'){data=status.data;finished=true;break;}
          rwGraphMessage=status.stage||rwText("Finding new connections…");rwGraphProgress();
        }if(!current())return;if(!finished)throw Error(rwText("Search continues in the background. Try again to retrieve results."));
      }
      if(!current())return;rwNeighborsBusy=false;rwGraphMessage='';paint(data);rwGraphProgress();
      RealWaveViewCache.append(rwData.accountId,'graph-v10:'+key,data).catch(()=>{});
      if(data.focus?.id&&key!==rwGraphViewKey())RealWaveViewCache.append(rwData.accountId,'graph-v10:'+rwGraphViewKey(),data).catch(()=>{});
      // Native similar artists are refreshed at most weekly, not on every render.
      const focus=data.focus,sourceKey='graph-sources-v10:'+(focus?.id||'');
      if(!rwData.status.settings?.activityPaused&&focus?.spotify_id&&!rwGraphEnriched.has(focus.id)){rwGraphEnriched.add(focus.id);const source=await RealWaveViewCache.read(rwData.accountId,sourceKey).catch(()=>null);if(current()&&(!source||Date.now()-source.at>7*86400000))rwRefreshNativeLinks(focus).catch(()=>{});}
    }catch(e){if(current()){rwGraphError=true;rwGraphMessage=/timeout|timed out|aborted/i.test(e.message)?rwText("Search took longer than expected. Your connections are still available."):e.message;rwNeighborsBusy=false;rwGraphPaint();}}
    finally{if(current()){rwNeighborsBusy=false;rwGraphProgress();}}
  };
  let rwLastLibraryVersion;
  rwData.onChange(client=>{
    if(!client.libraryRevision||client.libraryRevision===rwLastLibraryVersion)return;
    rwLastLibraryVersion=client.libraryRevision;
    rwGraphVersion++;rwGraphFailure='';rwGraphData=null;rwGenreCache.clear();rwGraphMemory.clear();
    if(rwFullGraph||page==='graph'&&rwGraphType==='artists'){
      ++rwNeighborRequest;rwNeighborsBusy=false;rwLoadNeighbors();
    }else rwNeighborData=null;
    if(page==='graph'&&rwGraphType==='genres')rwLoadGraph();
  });
  const rwNativeLinkRequests=new Set();
  async function rwRefreshNativeLinks(focus){
    if(rwData.status.settings?.activityPaused||!focus?.spotify_id||rwNativeLinkRequests.has(focus.id)||rwV10Disposed)return;
    rwNativeLinkRequests.add(focus.id);
    try{const view=await rwBounded(call('artist',{id:focus.spotify_id}),15000);if(rwV10Disposed||!view.similarArtists?.length)return;
      const result=await rwLocal('/v1/graph/expand',{focus:focus.id,artists:view.similarArtists});
      if(result.updated&&rwMapFocus===focus.id&&(rwFullGraph||page==='graph'&&rwGraphType==='artists')){
        for(let i=0;i<75&&rwNeighborsBusy&&!rwV10Disposed;i++)await rwDelay(400);
        if(!rwV10Disposed&&rwMapFocus===focus.id&&!rwNeighborsBusy)await rwLoadNeighbors({refresh:true});
      }
      await RealWaveViewCache.append(rwData.accountId,'graph-sources-v10:'+focus.id,{at:Date.now()}).catch(()=>{});
    }catch{}finally{rwNativeLinkRequests.delete(focus.id);}
  }
  rwExpandGraph=async(more=true)=>{
    const focus=rwNeighborData?.focus;if(!focus?.id||rwExpansion||rwNeighborsBusy)return;
    const token={focus:focus.id,request:rwNeighborRequest};rwExpansion=token;rwGraphError=false;rwGraphMessage=rwText("Finding more artist connections…");rwGraphProgress();
    const active=()=>rwExpansion===token&&rwNeighborRequest===token.request&&rwMapFocus===focus.id&&!rwV10Disposed;
    try{
      // Expansion never waits for the native catalog: stored references are sufficient
      // to grow the map; complementary source reads finish independently.
      if(more)rwGraphLimit=Math.min(60,rwGraphLimit+20);rwExpansion=null;
      const loading=rwLoadNeighbors({refresh:true});
      if(!rwData.status.settings?.activityPaused)rwLocal('/v1/graph/expand',{focus:focus.id,artists:[]}).catch(()=>{});
      rwRefreshNativeLinks(focus).catch(()=>{});await loading;
    }catch(e){if(active()){rwGraphError=true;rwGraphMessage=/timeout|timed out|aborted/i.test(e.message)?rwText("The search is slow. Your map is still available."):e.message;rwGraphProgress();}}
    finally{if(rwExpansion===token)rwExpansion=null;rwGraphProgress();}
  };
  $('#dialog').addEventListener('close',()=>{if($('#dialog').open)return;++rwNeighborRequest;rwExpansion=null;rwNeighborsBusy=false;});

  // The only AI connection is the user's official Continue with ChatGPT login.
  function rwChatGPTPanel(){const c=rwChatGPT,j=c?.curationState?.jobs?.[0],running=j&&['queued','running'].includes(j.status),profile=c?.curationState?.curation;
    return `<section class="panel mt rw-chatgpt" id="rwChatGPT"><div class="section-head"><div><p class="eyebrow">${rwText("MUSIC CURATION")}</p><h2>${rwText("ChatGPT in RealWave")}</h2></div><span class="badge">${c?.configured?rwText("ACTIVE"):c?.connected?rwText("CONNECTED"):rwText("OPTIONAL")}</span></div><p class="muted">${rwText("Explore connections between artists you follow, your listening and your own playlists.")}</p><p class="muted compact">${rwText("Connecting may send this musical context to ChatGPT for background curation. Your plan limits apply. RealWave cannot read your chats.")}</p>${!c?.connected?`<div class="toolbar">${btn('rwChatGPTConnect',c?.pending?rwText("Continue in browser"):rwText("Continue with ChatGPT"),'rw-chatgpt-login',rwAIAction?'disabled':'')}</div>${c?.pending?('<p role="status">'+rwText("Finish authorization in Chrome. Your connection will appear here automatically.")+'</p>'):''}`:`<p class="compact">${E(c.email||rwText("ChatGPT account connected"))}</p><form id="rwChatGPTSettings" class="form">${rwModelPicker(c)}<label>${rwText("Daily curation limit")}<select name="dailyLimit">${[1,2,4,8,12].map(n=>`<option value="${n}" ${n===(c.dailyLimit||4)?'selected':''}>${n}</option>`).join('')}</select></label><label class="rw-check"><input type="checkbox" name="enabled" ${c.enabled?'checked':''}><span>${rwText("Automatic curation")}</span></label><label class="rw-check"><input type="checkbox" name="webSearch" ${c.webSearch?'checked':''}><span>${rwText("Search the web for reviews and context when available")}</span></label><div class="toolbar"><button class="secondary" ${rwAIAction?'disabled':''}>${rwText("Save")}</button>${btn('rwAICurate',running?rwText("Preparing suggestions…"):rwText("Start curation now"),'secondary',running||!c.configured||rwAIAction?'disabled':'')}${btn('rwChatGPTConnect',rwText("Reconnect"),'subtle',rwAIAction?'disabled':'')}</div></form><p class="muted compact">${c.curationState?.usedToday||0} de ${c.dailyLimit||4} ${rwText("requests in the last 24 hours. Curation follows your refresh interval.")}</p>`}${c?.error?`<p class="notice">${E(c.error)}</p>`:''}${j?.status==='failed'?`<p class="notice">${E(j.payload?.error||rwText("Curation could not finish. Try again."))}</p>`:running?('<p class="rw-ai-working" role="status"><span class="rw-node-loading"></span> '+rwText("Finding new musical connections… Keep listening while we work.")+'</p>'):''}${profile?.profile?`<details class="rw-ai-profile"><summary>${rwText("A curator’s take on your taste")}</summary><p>${E(profile.profile)}</p><p class="muted compact">${new Date(profile.createdAt).toLocaleDateString(rwText.locale)} · ${rwText("Curation helps rank artists that match your taste.")}</p></details>`:''}</section>`;
  }
  document.addEventListener('change',e=>{
    const form=e.target.closest?.('#rwCuratorConnection');if(form)form.dataset.dirty='true';
  });
  function rwChatGPTPaint(){
    const node=$('#rwChatGPT');if(page!=='settings'||!node)return;
    const template=realDocument.createElement('template');template.innerHTML=rwChatGPTPanel();
    const next=template.content.firstElementChild;
    const status=node.querySelector('#rwCuratorStatus'),fresh=next.querySelector('#rwCuratorStatus');
    if(status&&fresh&&!status.isEqualNode(fresh))status.replaceChildren(...fresh.cloneNode(true).childNodes);
    if(node.isEqualNode(next))return;
    if(node.querySelector('form[data-dirty]')||node.contains(root.activeElement)){
      // A refresh may finish while the user is editing other preferences.
      const picker=node.querySelector('#rwModelPicker'),updated=next.querySelector('#rwModelPicker');
      if(picker&&updated&&!picker.isEqualNode(updated)){
        const chosen=picker.querySelector('select').value,select=updated.querySelector('select');
        if(chosen&&[...select.options].some(o=>o.value===chosen))select.value=chosen;
        picker.replaceWith(updated);
      }
      return;
    }
    node.replaceWith(next);
  }
  function rwModelPicker(c){
    const options=[...(c.models||[])];
    const absent=c.model&&!options.some(m=>m.id===c.model);
    if(absent)options.unshift({id:c.model,name:c.model});
    const hint=c.modelsLoading?rwText("Loading models…"):c.modelsError||
      (absent&&c.models?.length?rwText("Your saved model is unavailable. Choose another model."):'');
    return `<div id="rwModelPicker"><label>${rwText("Model")}<select name="model" required>
      ${!c.model?'<option value="" disabled selected>'+rwText("Choose a model")+'</option>':''}
      ${options.map(m=>`<option value="${E(m.id)}" ${m.id===c.model?'selected':''}>${E(m.name||m.id)}</option>`).join('')}
      </select></label><div class="toolbar">${btn('rwRefreshModels',rwText("Reload models"),'subtle',c.modelsLoading?'disabled':'')}</div>
      <div class="muted compact" role="status">${E(hint)}</div></div>`;
  }
  async function rwLoadChatGPT(force=false,refreshModels=false){
    const account=rwData?.accountId;
    if(!account||rwV10Disposed||!force&&Date.now()-rwChatGPTAt<10000)return;
    if(rwChatGPTBusy){
      if(refreshModels||rwAIAction)rwChatGPTQueued=refreshModels?'models':rwChatGPTQueued||'status';
      return;
    }
    const current=()=>!rwV10Disposed&&account===rwData?.accountId;
    rwChatGPTBusy=true;
    try{
      const next=await rwLocal('/v1/chatgpt/status?accountId='+encodeURIComponent(account));
      if(!current())return;
      const same=rwChatGPT?.connected&&next.connected&&rwChatGPT.musicAccountId===next.musicAccountId&&rwChatGPT.email===next.email;
      if(same)next.modelsError=rwChatGPT.modelsError;
      const fetchModels=next.connected&&(refreshModels||!next.models?.length&&(!same||Date.now()-rwChatGPTModelsAt>60000));
      next.modelsLoading=fetchModels;
      rwChatGPT=next;rwChatGPTAt=Date.now();rwChatGPTPaint();
      if(fetchModels){
        try{
          const {models}=await rwLocal('/v1/chatgpt/models?accountId='+encodeURIComponent(account)+(refreshModels?'&refresh=1':''));
          if(!models?.length)throw Error(rwText("No models available for this ChatGPT account."));
          next.models=models;next.modelsError='';
        }catch(error){next.modelsError=rwText("Could not load models.")+' '+error.message;}
        rwChatGPTModelsAt=Date.now();next.modelsLoading=false;
        if(current())rwChatGPTPaint();
      }
    }catch{
      if(current()){
        const previous=rwChatGPT?.musicAccountId===account?rwChatGPT:{};
        rwChatGPT={...previous,statusUnavailable:true,error:rwText("Unable to check connection. Check the local service.")};
        rwChatGPTPaint();
      }
    }finally{
      rwChatGPTBusy=false;
      if(rwChatGPTQueued){const queued=rwChatGPTQueued;rwChatGPTQueued='';rwLoadChatGPT(true,queued==='models');}
    }
  }
  const rwSettingsV10=settings;settings=()=>{setTimeout(()=>rwLoadChatGPT().catch(()=>{}),0);return rwSettingsV10()+rwChatGPTPanel();};
  const rwHandleV10=handle;handle=async(action,b)=>{
    if(action==='rwRefreshModels'){await rwLoadChatGPT(true,true);return;}
    if(action==='rwGraphRetry'){rwGraphError=false;await rwLoadNeighbors({refresh:true});return;}
    if(action==='rwMapFocus'){rwExpansion=null;rwGraphMessage=rwText("Loading another artist…");rwGraphError=false;rwGraphProgress();}
    if(action==='rwChatGPTConnect'||action==='rwAICurate'){
      if(rwAIAction)return;rwAIAction=true;rwChatGPTPaint();try{await rwLocal(action==='rwChatGPTConnect'?'/v1/chatgpt/login':'/v1/ai/curate',{});if(action==='rwChatGPTConnect')toast(rwText("Finish signing in through Chrome to connect RealWave."));await rwLoadChatGPT(true);}finally{rwAIAction=false;rwChatGPTPaint();}return;
    }
    return rwHandleV10(action,b);
  };
  document.addEventListener('submit',safe(async e=>{if(e.target.id!=='rwChatGPTSettings')return;e.preventDefault();if(rwAIAction)return;const f=new FormData(e.target);rwAIAction=true;try{await rwLocal('/v1/chatgpt/configure',{...(f.get('model')?{model:f.get('model')}:{}),dailyLimit:Number(f.get('dailyLimit')),enabled:f.has('enabled'),webSearch:f.has('webSearch')});await rwLoadChatGPT(true);toast(rwText("Curation preferences saved."));}finally{rwAIAction=false;rwChatGPTPaint();}}));
  const rwV10Timer=setInterval(()=>{if(page==='settings'&&!document.hidden)rwLoadChatGPT(true).catch(()=>{});},4000);

  const rwCuratorNotes=new Map();
  async function rwShowCuratorNote(type,id){
    if(!rwData?.accountId)return;const key=rwData.accountId+'|'+type+'|'+id,old=rwCuratorNotes.get(key);
    try{const value=old&&Date.now()-old.at<300000?old.value:await rwLocal('/v1/ai/notes?'+new URLSearchParams({accountId:rwData.accountId,id}));rwCuratorNotes.set(key,{at:Date.now(),value});
      if(!$('#dialog').open||rwDetail?.type!==type||rwDetail?.id!==id||$('#rwCuratorNote'))return;
      const note=type==='album'?value.notes?.[0]:value.picks?.[0];if(!note)return;
      $('#modal').insertAdjacentHTML('beforeend',`<section class="panel mt" id="rwCuratorNote"><p class="eyebrow">${rwText("CURATED WITH CHATGPT")}</p><h3>${rwText("Another reason to listen")}</h3><p>${E(note.text||note.reason)}</p>${(note.sources||[]).map(s=>`<p class="muted compact"><a href="${E(s.url)}" target="_blank" rel="noreferrer">${E(s.title||new URL(s.url).hostname)}</a></p>`).join('')}</section>`);
    }catch{}
  }
  const rwArtistWithCurator=drawArtist;drawArtist=(d,id)=>{rwArtistWithCurator(d,id);rwShowCuratorNote('artist',id);};
  const rwAlbumWithCurator=drawAlbum;drawAlbum=(d,id)=>{rwAlbumWithCurator(d,id);rwShowCuratorNote('album',id);};
