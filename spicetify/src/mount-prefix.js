function mountRealWave(root,shell,apiBridge) {
  const realDocument=globalThis.document,timers=new Set(),intervals=new Set(),listeners=[];
  const document={querySelector:s=>root.querySelector(s),querySelectorAll:s=>root.querySelectorAll(s),createElement:s=>realDocument.createElement(s),get hidden(){return realDocument.hidden;},addEventListener(type,fn,opts){const listener=event=>{const target=event.target,currentTarget=event.currentTarget,path=event.composedPath();const stable=new Proxy(event,{get(object,key){if(key==='target')return target;if(key==='currentTarget')return currentTarget;if(key==='composedPath')return()=>path;const value=Reflect.get(object,key,object);return typeof value==='function'?value.bind(object):value;}});return fn(stable);};root.addEventListener(type,listener,opts);listeners.push([type,listener,opts]);}};
  const window={realwave:apiBridge,scrollTo:()=>root.querySelector('.workspace').scrollTo(0,0)};
  const setTimeout=(fn,ms)=>{const id=globalThis.setTimeout(()=>{timers.delete(id);fn();},ms);timers.add(id);return id;};
  const clearTimeout=id=>{globalThis.clearTimeout(id);timers.delete(id);};
  const setInterval=(fn,ms)=>{const id=globalThis.setInterval(fn,ms);intervals.add(id);return id;};
  // Preserve pointer targets until the browser has dispatched their click.
  let rwPointerHeld=false,rwClickUntil=0,rwInteractionTimer=null;
  const rwDeferredPaints=new Map();
  const rwInteractionBlocked=()=>rwPointerHeld||Date.now()<rwClickUntil;
  function rwAfterInteraction(key,paint){
    if(!rwInteractionBlocked()){paint();return;}
    rwDeferredPaints.set(key,paint);rwSchedulePaints();
  }
  function rwSchedulePaints(){
    if(rwInteractionTimer)return;
    rwInteractionTimer=setTimeout(()=>{rwInteractionTimer=null;if(rwInteractionBlocked()){rwSchedulePaints();return;}const paints=[...rwDeferredPaints.values()];rwDeferredPaints.clear();for(const paint of paints)paint();},50);
  }
  const rwPointerBegin=()=>{rwPointerHeld=true;};
  const rwPointerEnd=()=>{rwPointerHeld=false;rwClickUntil=Date.now()+40;if(rwDeferredPaints.size)rwSchedulePaints();};
  root.addEventListener('pointerdown',rwPointerBegin,{capture:true});
  realDocument.addEventListener('pointerup',rwPointerEnd,{capture:true});
  realDocument.addEventListener('pointercancel',rwPointerEnd,{capture:true});
  globalThis.addEventListener('blur',rwPointerEnd);
  const rwInteractionCleanup=()=>{globalThis.removeEventListener('blur',rwPointerEnd);root.removeEventListener('pointerdown',rwPointerBegin,true);realDocument.removeEventListener('pointerup',rwPointerEnd,true);realDocument.removeEventListener('pointercancel',rwPointerEnd,true);clearTimeout(rwInteractionTimer);rwDeferredPaints.clear();};
