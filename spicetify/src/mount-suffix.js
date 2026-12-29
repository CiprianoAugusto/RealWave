  settings=function(){return intro('Conta e recursos','RealWave dentro do Spotify. A reprodução usa o player instalado neste computador.')+`<div class="split"><section class="panel"><h2>${E(S.user?.display_name || 'Spotify')}</h2><span class="badge">PLAYER NATIVO</span><p class="muted compact">Sua sessão e o áudio são gerenciados pelo próprio Spotify. A biblioteca do RealWave fica neste computador, com versões locais preservadas.</p><div class="toolbar">${btn('sync','↻ Atualizar biblioteca','primary')}${btn('export','Exportar backup')}${btn('leaveSkin','Interface original')}</div><div class="stats"><div><b>${S.likedIds.length}</b><small>Curtidas</small></div><div><b>${S.albums.length}</b><small>Álbuns salvos</small></div><div><b>${S.playlists.length}</b><small>Playlists</small></div></div></section><section class="panel"><h2>Reprodução pelo Spotify</h2><p class="muted compact">Play, pausa, fila, volume e navegação controlam o player nativo. Qualidade de áudio, normalização e equalização disponíveis são definidas nas configurações do Spotify.</p>${btn('nativeSettings','Configurações de áudio')}<p class="muted compact">Metadados novos são consultados ao abrir o item. Os dados já disponíveis são exibidos imediatamente. Gêneros só aparecem quando fornecidos pelo Spotify.</p></section></div>`+(S.capabilities?`<section class="panel mt"><h2>Integração encontrada</h2><table class="audit"><tbody>${S.capabilities.results.map(r=>`<tr><td>${E(r.name)}</td><td>${E(r.detail)}</td></tr>`).join('')}</tbody></table></section>`:'');};
  let nativeAudio=null,nativeAudioLoading=false;
  const nativePresets={Referência:[0,0,0,0,0,0],Quente:[3,2,0,0,-1,-2],Vozes:[-2,-1,0,3,3,-1],Noturno:[2,0,-1,0,1,-3]};
  studio=function(){
    if(!nativeAudio&&!nativeAudioLoading){nativeAudioLoading=true;call('nativeAudio').then(value=>{nativeAudio=value;if(page==='studio')render();}).catch(e=>toast(e.message)).finally(()=>{nativeAudioLoading=false;});}
    return intro('Estúdio de áudio','Equalização no próprio mecanismo de reprodução, controlada pelo RealWave.')+`<section class="panel"><h2>Equalizador nativo</h2>${nativeAudio?.supported?`<div class="toolbar">${Object.keys(nativePresets).map(name=>btn('nativePreset',name,'secondary','data-preset="'+name+'"')).join('')}${btn('nativeEqToggle',nativeAudio.enabled?'Desativar equalizador':'Ativar equalizador')}</div><div class="equalizer">${nativeAudio.filters.map((f,i)=>`<label><output id="nativeEqValue${i}">${Number(f.gain.toFixed(1))} dB</output><input type="range" min="-12" max="12" step=".5" value="${f.gain}" data-native-eq="${i}" aria-label="${f.frequency} Hertz"><span>${f.frequency>=1000?f.frequency/1000+'k':f.frequency} Hz</span></label>`).join('')}</div><p class="muted compact">Ajustes aplicados diretamente ao equalizador do player. ${nativeAudio.enabled?'Equalizador ativado.':'Ative o equalizador para ouvir os ajustes.'}</p>`:nativeAudio?'<p class="notice">O player instalado não disponibiliza equalização nesta máquina.</p>':'<p class="muted compact">Lendo os controles de áudio do player…</p>'}</section>`;
  };
  const baseHandle=handle;
  handle=async(action,b)=>{
    if(action==='nativeSettings'){nav('studio');return;}
    if(action==='nativeEqToggle'){nativeAudio.enabled=!nativeAudio.enabled;await call('nativeEqEnabled',{enabled:nativeAudio.enabled});render();return;}
    if(action==='nativePreset'){const gains=nativePresets[b.dataset.preset];for(let i=0;i<nativeAudio.filters.length;i++){await call('nativeEq',{key:nativeAudio.filters[i].key,gain:gains[i]||0});nativeAudio.filters[i].gain=gains[i]||0;}await call('nativeEqEnabled',{enabled:true});nativeAudio.enabled=true;render();return;}
    if(['connect','leaveSkin'].includes(action)){if(action==='connect'){toast('A sessão do Spotify já está sendo usada.');return;}return call(action);}
    return baseHandle(action,b);
  };
  const baseDrawArtist=drawArtist;
  drawArtist=(d,id)=>{baseDrawArtist(d,id);if(d.artist.biography){const section=document.createElement('section');section.className='panel mt';const title=document.createElement('h3');title.textContent='Sobre o artista';const text=document.createElement('p');text.className='muted compact';text.textContent=d.artist.biography;section.append(title,text);$('#modal').append(section);}};
  const baseLoad=load;
  load=async(renderNow=true)=>{await baseLoad(renderNow);$('#connection').textContent='● Player nativo Spotify';document.querySelector('.connect').textContent='Spotify neste computador';};
  document.addEventListener('keydown',e=>{if(e.target.id==='query'&&e.key==='Enter'&&e.target.value.trim()){e.preventDefault();const value=e.target.value;catalog();$('#catalogForm input[name="q"]').value=value;$('#catalogForm').requestSubmit();}});
  document.addEventListener('input',e=>{if(e.target.dataset.nativeEq!=null)$('#nativeEqValue'+e.target.dataset.nativeEq).textContent=e.target.value+' dB';});
  document.addEventListener('change',safe(async e=>{if(e.target.dataset.nativeEq!=null){const i=Number(e.target.dataset.nativeEq),gain=Number(e.target.value);await call('nativeEq',{key:nativeAudio.filters[i].key,gain});nativeAudio.filters[i].gain=gain;}}));
  // These updates read memory only; they never poll a network player endpoint.
  setInterval(()=>{if(!document.hidden&&!busy&&!localActive)poll();},1000);
  return ()=>{
    for(const id of timers)globalThis.clearTimeout(id);
    for(const id of intervals)globalThis.clearInterval(id);
    for(const [type,fn,opts] of listeners)root.removeEventListener(type,fn,opts);
    localAudio.pause();localContext?.close();
    if($('#dialog').open)$('#dialog').close();
  };
}
