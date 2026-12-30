'use strict';
// Only generation uses this controller. Catalog, metadata, login and model
// listing never inherit a global network switch.
const rwText=require('../lib/language.cjs');
let settings=()=>({});
const controllers=new Set();
function install(read){settings=read;}
function paused(){return Error(rwText("AI curation is paused."));}
async function generate(fn){
 if(settings().activityPaused)throw paused();
 const controller=new AbortController();controllers.add(controller);
 try{
  const result=await fn(controller.signal);
  controller.signal.throwIfAborted();
  return result;
 }finally{controllers.delete(controller);}
}
function pause(){for(const c of controllers)c.abort(paused());}
module.exports={install,pause,generate};
