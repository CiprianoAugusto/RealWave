const rwText=require('../lib/language.cjs');
"use strict";
const {AsyncLocalStorage}=require('node:async_hooks');
const accountRequests=new AsyncLocalStorage();
// The scope follows only an explicit sign-in or account settings operation.
function interactiveAccount(fn){return accountRequests.run(true,fn);}
let installed=false;
const controllers=new Set();
function install(settings){
 if(installed)return;installed=true;
 const original=globalThis.fetch;
 globalThis.fetch=async function(input,options={}){
  if(accountRequests.getStore())return original(input,options);
  if(settings().activityPaused)throw Error(rwText("RealWave activity paused."));
  const controller=new AbortController();controllers.add(controller);
  const timer=setTimeout(()=>controllers.delete(controller),200000);timer.unref?.();
  try{return await original(input,{...options,signal:options.signal?AbortSignal.any([controller.signal,options.signal]):controller.signal});}
  catch(e){controllers.delete(controller);clearTimeout(timer);throw e;}
 };
}
function pause(){for(const c of controllers)c.abort(Error(rwText("RealWave activity paused.")));controllers.clear();}
module.exports={install,pause,interactiveAccount};
