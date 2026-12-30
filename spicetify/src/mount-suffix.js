  settings=function(){return intro(rwText("Account and features"),rwText("RealWave runs inside Spotify. Playback uses your installed player."))+`<div class="split"><section class="panel"><h2>${E(S.user?.display_name || 'Spotify')}</h2><span class="badge">${rwText("NATIVE PLAYER")}</span><p class="muted compact">${rwText("Spotify manages your session and audio. RealWave keeps your library and previous versions on this computer.")}</p><div class="toolbar">${btn('sync',('↻ '+rwText("Update library")+''),'primary')}${btn('export',rwText("Export backup"))}${btn('leaveSkin',rwText("Original interface"))}</div><div class="stats"><div><b>${S.likedIds.length}</b><small>${rwText("Likes")}</small></div><div><b>${S.albums.length}</b><small>${rwText("Saved albums")}</small></div><div><b>${S.playlists.length}</b><small>Playlists</small></div></div></section><section class="panel"><h2>${rwText("Playback through Spotify")}</h2><p class="muted compact">${rwText("Playback, queue, volume and navigation control the installed player. Adjust audio quality, normalization and available EQ options in Spotify settings.")}</p>${btn('nativeSettings',rwText("Audio settings"))}<p class="muted compact">${rwText("Saved details appear immediately. Opening an item checks for new metadata. Spotify supplies available genres.")}</p></section></div>`+(S.capabilities?`<section class="panel mt"><h2>${rwText("Integration available")}</h2><table class="audit"><tbody>${S.capabilities.results.map(r=>`<tr><td>${E(r.name)}</td><td>${E(r.detail)}</td></tr>`).join('')}</tbody></table></section>`:'');};
  let nativeAudio=null,nativeAudioLoading=false;
  const nativePresets={Referência:[0,0,0,0,0,0],Quente:[3,2,0,0,-1,-2],Vozes:[-2,-1,0,3,3,-1],Noturno:[2,0,-1,0,1,-3]};
  studio=function(){
    if(!nativeAudio&&!nativeAudioLoading){nativeAudioLoading=true;call('nativeAudio').then(value=>{nativeAudio=value;if(page==='studio')render();}).catch(e=>toast(e.message)).finally(()=>{nativeAudioLoading=false;});}
    return intro(rwText("Audio studio"),rwText("RealWave controls the player’s built-in equalizer."))+`<section class="panel"><h2>${rwText("Native equalizer")}</h2>${nativeAudio?.supported?`<div class="toolbar">${Object.keys(nativePresets).map(name=>btn('nativePreset',name,'secondary','data-preset="'+name+'"')).join('')}${btn('nativeEqToggle',nativeAudio.enabled?rwText("Disable equalizer"):rwText("Enable equalizer"))}</div><div class="equalizer">${nativeAudio.filters.map((f,i)=>`<label><output id="nativeEqValue${i}">${Number(f.gain.toFixed(1))} dB</output><input type="range" min="-12" max="12" step=".5" value="${f.gain}" data-native-eq="${i}" aria-label="${f.frequency} Hertz"><span>${f.frequency>=1000?f.frequency/1000+'k':f.frequency} Hz</span></label>`).join('')}</div><p class="muted compact">${rwText("Changes apply directly to the player’s equalizer.")} ${nativeAudio.enabled?rwText("Equalizer enabled."):rwText("Enable EQ to hear the changes.")}</p>`:nativeAudio?('<p class="notice">'+rwText("Your installed player has no equalizer available on this device.")+'</p>'):('<p class="muted compact">'+rwText("Reading player audio controls…")+'</p>')}</section>`;
  };
  const baseHandle=handle;
  handle=async(action,b)=>{
    if(action==='nativeSettings'){nav('studio');return;}
    if(action==='nativeEqToggle'){nativeAudio.enabled=!nativeAudio.enabled;await call('nativeEqEnabled',{enabled:nativeAudio.enabled});render();return;}
    if(action==='nativePreset'){const gains=nativePresets[b.dataset.preset];for(let i=0;i<nativeAudio.filters.length;i++){await call('nativeEq',{key:nativeAudio.filters[i].key,gain:gains[i]||0});nativeAudio.filters[i].gain=gains[i]||0;}await call('nativeEqEnabled',{enabled:true});nativeAudio.enabled=true;render();return;}
    if(['connect','leaveSkin'].includes(action)){if(action==='connect'){toast(rwText("Your Spotify session is already in use."));return;}return call(action);}
    return baseHandle(action,b);
  };
  const baseDrawArtist=drawArtist;
  drawArtist=(d,id)=>{baseDrawArtist(d,id);if(d.artist.biography){const section=document.createElement('section');section.className='panel mt';const title=document.createElement('h3');title.textContent=rwText("About the artist");const text=document.createElement('p');text.className='muted compact';text.textContent=d.artist.biography;section.append(title,text);$('#modal').append(section);}};
  const baseLoad=load;
  load=async(renderNow=true)=>{await baseLoad(renderNow);$('#connection').textContent=rwText("● Native Spotify player");document.querySelector('.connect').textContent=rwText("Spotify on this computer");};
  document.addEventListener('keydown',e=>{if(e.target.id==='query'&&e.key==='Enter'&&e.target.value.trim()){e.preventDefault();const value=e.target.value;catalog();$('#catalogForm input[name="q"]').value=value;$('#catalogForm').requestSubmit();}});
  document.addEventListener('input',e=>{if(e.target.dataset.nativeEq!=null)$('#nativeEqValue'+e.target.dataset.nativeEq).textContent=e.target.value+' dB';});
  document.addEventListener('change',safe(async e=>{if(e.target.dataset.nativeEq!=null){const i=Number(e.target.dataset.nativeEq),gain=Number(e.target.value);await call('nativeEq',{key:nativeAudio.filters[i].key,gain});nativeAudio.filters[i].gain=gain;}}));
  // These updates read memory only; they never poll a network player endpoint.
  setInterval(()=>{if(!document.hidden&&!busy&&!localActive)poll();},1000);
  return ()=>{
    for(const id of timers)globalThis.clearTimeout(id);
    for(const id of intervals)globalThis.clearInterval(id);
    for(const [type,fn,opts] of listeners)root.removeEventListener(type,fn,opts);
    realDocument.removeEventListener('keydown',rwDialogKeys,true);
    rwArtworkDisposed=true;
    for(const url of rwArtworkUrls.values())globalThis.URL.revokeObjectURL(url);
    rwArtworkUrls.clear();
    localAudio.pause();localContext?.close();
    if($('#dialog').open)$('#dialog').close();
  };
}
