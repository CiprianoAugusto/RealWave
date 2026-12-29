'use strict';
const rwText=require('../lib/language.cjs');

const {parse}=require('./database.cjs');
const eligible=new Set(['weeklyPlan','weeklyMix','rediscover','newArtists','outsideMainstream','newReleases','worthy','highlights','additions','surprise','graph','daily','dailyResearch','radar','essentials','playlist']);
function empty(kind,value){return eligible.has(kind)&&(Array.isArray(value?.picks)&&!value.picks.length||Array.isArray(value?.albums)&&!value.albums.length);}
function feedback(db,task){const rows=db.all("SELECT payload FROM curator_events WHERE task_id=? AND json_extract(payload,'$.emptyResult')=1 ORDER BY seq",task.id);return rows.length?{attempt:rows.length+1,previous:rows.map(r=>parse(r.payload)),instruction:"No picks passed. Reassess candidates and criteria. Try other permitted sources, searches, decades and scenes. Keep all requirements and never invent evidence or accept a mismatch to fill a slot."}:null;}
function defer(curator,task,value){if(!empty(task.kind,value))return false;const previous=feedback(curator.db,task),attempt=previous?.attempt||1;curator.event(task.id,attempt<3?'retry':'failed',{emptyResult:true,attempt,error:attempt<3?rwText("No picks passed validation. Retry scheduled."):rwText("No approved picks after three attempts. Compatible previous picks retained."),rejectedIds:value.rejectedIds||[]},attempt<3?curator.now()+[15000,60000][attempt-1]:0);return true;}
module.exports={empty,feedback,defer};
