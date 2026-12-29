"use strict";
let installed=false;
const controllers=new Set();
function install(settings){
 if(installed)return;installed=true;
 const original=globalThis.fetch;
 globalThis.fetch=async function(input,options={}){
  if(settings().activityPaused)throw Error('Atividade do RealWave pausada.');
  const controller=new AbortController();controllers.add(controller);
  const timer=setTimeout(()=>controllers.delete(controller),200000);timer.unref?.();
  try{return await original(input,{...options,signal:options.signal?AbortSignal.any([controller.signal,options.signal]):controller.signal});}
  catch(e){controllers.delete(controller);clearTimeout(timer);throw e;}
 };
}
function pause(){for(const c of controllers)c.abort(Error('Atividade do RealWave pausada.'));controllers.clear();}
module.exports={install,pause};
