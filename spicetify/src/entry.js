function render() { return Spicetify.React.createElement(RealWaveSkin); }

function RealWaveSkin() {
  const React=Spicetify.React, host=React.useRef(null);
  React.useEffect(()=>openRealWave(host.current),[]);
  const element=React.createElement('div',{ref:host,className:'realwave-skin-host'});
  return Spicetify.ReactDOM?.createPortal ? Spicetify.ReactDOM.createPortal(element,document.body) : element;
}

function openRealWave(host,onLeave) {
    let disposed=false,cleanup;
    host.lang=rwText.locale;
    const shadow=host.shadowRoot || host.attachShadow({mode:'open'});
    const style=document.createElement('style');style.textContent=REALWAVE_CSS;shadow.append(style);
    const shell=document.createElement('div');shell.className='realwave-shell';shell.innerHTML=REALWAVE_HTML();shell.inert=true;shell.setAttribute('aria-busy','true');shadow.append(shell);
    const loading=document.createElement('div');loading.className='rw-startup';loading.setAttribute('role','status');loading.textContent=rwText("Opening your library…");shadow.append(loading);
    let bridge,backend;
    (async()=>{
      if(REALWAVE_DATA_CONNECTION)try{
        const prefs=await new RealWaveDataClient(REALWAVE_DATA_CONNECTION,null).request('/v1/language',{timeout:2500});
        if(disposed)return;
        rwText.select(prefs.language);host.lang=rwText.locale;shell.innerHTML=REALWAVE_HTML();
      }catch{/* The interface also works when the local service is offline. */}
      let restored;
      try{restored=await RealWaveStorage.latest();}catch{shell.querySelector('#progress').textContent=rwText("Cache unavailable · export a backup before closing");}
      if(disposed)return;
      bridge=RealWaveNative.createBridge(Spicetify,{Service:RealWaveService,seed:REALWAVE_SEED,restored,incremental:true,persist:(s,current)=>RealWaveStorage.append(s,current)});
      if(onLeave){
        const call=bridge.call;
        bridge.call=async(action,args)=>{
          if(action==='leaveSkin'){onLeave();return {ok:true,value:true};}
          return call(action,args);
        };
      }
      backend=new RealWaveDataClient(REALWAVE_DATA_CONNECTION,bridge);bridge.backend=backend;
      backend.connect().catch(()=>{});
      bridge.export=async()=>{
        const blob=new Blob([JSON.stringify(bridge.snapshot(),null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');
        link.href=url;link.download='realwave-backup-'+new Date().toISOString().slice(0,10)+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),5000);
      };
      bridge.importAudio=()=>bridge.call('nativeSettings');
      cleanup=mountRealWave(shadow,shell,bridge);
      shell.inert=false;shell.removeAttribute('aria-busy');loading.remove();
      // Make the approved RealWave shell the active app, retaining Spotify's title bar.
      document.documentElement.classList.add('realwave-skin-active');
      await bridge.call('diagnose');
    })().catch(()=>{if(!disposed){loading.textContent=rwText("Unable to open RealWave.");const back=document.createElement('button');back.textContent=rwText("Back to Spotify");back.onclick=onLeave||(()=>Spicetify.Platform.History.push('/home'));loading.append(back);shell.querySelector('#main').textContent=rwText("Spotify integration failed to start. Return to the original interface and open RealWave again.");}});
    return()=>{disposed=true;cleanup?.();backend?.destroy();bridge?.destroy();document.documentElement.classList.remove('realwave-skin-active');};
}
