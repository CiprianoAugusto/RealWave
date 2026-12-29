'use strict';
const {parentPort,workerData}=require('node:worker_threads'),{DatabaseSync}=require('node:sqlite'),{Database}=require('./database.cjs');
const db=Object.create(Database.prototype);db.db=new DatabaseSync(workerData.file,{readOnly:true});db.statements=new Map();db.effectiveGenreCache=new Map();
try{db.db.exec('PRAGMA busy_timeout=5000; BEGIN');const value=workerData.mode==='recommendations'
  ?require('./recommend.cjs').generate(db,workerData.account,{...workerData.options,force:true,persist:false})
  :workerData.mode==='playlist'?require('./recommend.cjs').playlistRecommendations(db,workerData.account,workerData.options.id,require('./recommend.cjs').buildModel(db,workerData.account))
  :workerData.mode==='taste'?require('./preferences.cjs').view(db,workerData.account):workerData.mode==='curator-context'?require('./curator-v11.cjs').context(db,workerData.account,workerData.options):workerData.mode==='curation'?require('./ai-curation.cjs').context(db,workerData.account):require('./exploration.cjs').graph(db,workerData.account,workerData.options);db.db.exec('COMMIT');parentPort.postMessage({ok:true,value});}catch{parentPort.postMessage({ok:false});}finally{db.close();}
