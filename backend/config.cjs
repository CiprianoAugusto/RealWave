'use strict';
const rwText=require('../lib/language.cjs');

const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{randomBytes,randomUUID}=require('node:crypto');
const dataDir=process.env.REALWAVE_DATA_DIR || path.join(process.platform==='win32'
  ? process.env.LOCALAPPDATA || path.join(os.homedir(),'AppData','Local')
  : path.join(os.homedir(),'Library','Application Support'),'RealWave','Data');
function init(){fs.mkdirSync(dataDir,{recursive:true,mode:0o700});const file=path.join(dataDir,'connection.json');if(!fs.existsSync(file))fs.writeFileSync(file,JSON.stringify({port:4389,token:randomBytes(32).toString('base64url')}),{flag:'wx',mode:0o600});return JSON.parse(fs.readFileSync(file,'utf8'));}
function settings(){const files=fs.readdirSync(dataDir).filter(n=>/^settings-.*\.json$/.test(n)).sort();const v=files.length?JSON.parse(fs.readFileSync(path.join(dataDir,files.at(-1)),'utf8')):{};
 return {cadenceDays:Number(v.cadenceDays)||4,activityPaused:!!v.activityPaused};
}
function saveSettings(value){const previous=settings(),next={cadenceDays:Number(value.cadenceDays??previous.cadenceDays),activityPaused:typeof value.activityPaused==='boolean'?value.activityPaused:previous.activityPaused};if(![1,3,4,5,7].includes(Number(next.cadenceDays)))throw Error(rwText("Choose 1, 3, 4, 5 or 7 days."));fs.writeFileSync(path.join(dataDir,'settings-'+String(Date.now()).padStart(16,'0')+'-'+randomUUID()+'.json'),JSON.stringify(next),{flag:'wx',mode:0o600});return {activityPaused:!!next.activityPaused,cadenceDays:next.cadenceDays};}
module.exports={dataDir,init,settings,saveSettings};
