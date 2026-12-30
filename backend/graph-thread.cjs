'use strict';
const {parentPort,workerData}=require('node:worker_threads'),{DatabaseSync}=require('node:sqlite'),{Database}=require('./database.cjs');
const db=Object.create(Database.prototype);db.db=new DatabaseSync(workerData.file,{readOnly:true});db.statements=new Map();db.effectiveGenreCache=new Map();
function query({mode,account,options}){
  const insights=require('./insights.cjs'),rec=require('./recommend.cjs');
  switch(mode){
    case 'stats':return db.stats(account);
    case 'overlay':return {artists:db.overlay(account),revision:db.overlayRevision(account)};
    case 'metrics':return {...require('./experience.cjs').metrics(db,account),newFollowedThisWeek:insights.newFollowed(db,account).length};
    case 'summary':return insights.heard(db,account,options.period);
    case 'journal':return require('./experience.cjs').journal(db,account);
    case 'weekly-listening':return require('./weekly-listening.cjs').create(db,account,{...options,persist:false});
    case 'weekly':return require('./worker.cjs').weeklyPlan(db,account);
    case 'pending':return insights.pending(db,account,options.limit);
    case 'additions':return insights.additions(db,account);
    case 'recommendations':return rec.generate(db,account,{...options,force:true,persist:false});
    case 'playlist':return rec.playlistRecommendations(db,account,options.id,rec.buildModel(db,account));
    case 'taste':return require('./preferences.cjs').view(db,account);
    case 'curator-context':return require('./curator-v11.cjs').context(db,account,options);
    case 'curation':return require('./ai-curation.cjs').context(db,account);
    case 'graph':return require('./exploration.cjs').graph(db,account,options);
    default:throw Error('Unknown request');
  }
}
db.db.exec('PRAGMA busy_timeout=5000; PRAGMA query_only=ON');
db.reuseModels=workerData.lane==='catalog';
function read(request){
  try{
    db.db.exec('BEGIN');
    const value=query(request);
    db.db.exec('COMMIT');
    parentPort.postMessage({ok:true,value});
  }catch{
    if(db.db.isTransaction)db.db.exec('ROLLBACK');
    parentPort.postMessage({ok:false});
  }
}
if(workerData.lane)parentPort.on('message',read);
else{try{read(workerData);}finally{db.close();}}
