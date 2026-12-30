'use strict';
const fs=require('node:fs'),path=require('node:path');
const {dataDir}=require('./config.cjs');
const modes=['pt','en','auto'];
function get(){
 if(!fs.existsSync(dataDir))return 'auto';
 const last=fs.readdirSync(dataDir).filter(n=>/^language-\d{16}-[a-f0-9-]+\.txt$/.test(n)).sort().at(-1);
 const value=last&&fs.readFileSync(path.join(dataDir,last),'utf8');
 return modes.includes(value)?value:'auto';
}
function set(value){
 if(!modes.includes(value))throw Error('Unknown language');
 if(value===get())return value;
 fs.mkdirSync(dataDir,{recursive:true,mode:0o700});
 fs.writeFileSync(path.join(dataDir,'language-'+String(Date.now()).padStart(16,'0')+'-'+require('node:crypto').randomUUID()+'.txt'),value,{flag:'wx',mode:0o600});return value;
}
module.exports={get,set};
