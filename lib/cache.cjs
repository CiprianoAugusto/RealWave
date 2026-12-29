const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const DAY=86400000;
function ttlFor(endpoint){const p=endpoint.split('?')[0];if(/^\/(artists|albums|tracks)\//.test(p))return 7*DAY;if(p==='/search')return DAY;if(p==='/me')return DAY;if(/^\/me\/top\//.test(p))return 6*3600000;if(p==='/me/player')return 3000;if(p==='/me/player/devices')return 30000;if(p==='/me/player/queue')return 5000;if(p==='/me/player/recently-played')return 120000;if(/^\/playlists\/.+\/items$/.test(p))return 7*DAY;if(p.startsWith('/playlists/'))return 60000;if(['/me/tracks','/me/albums','/me/following','/me/playlists'].includes(p))return 60000;return 30000;}
class Cache{
 constructor(dir,{now=Date.now}={}){this.dir=dir;this.now=now;this.entries=new Map();this.sequence=0;this.stats={hits:0,misses:0,writes:0};if(dir){fs.mkdirSync(dir,{recursive:true,mode:0o700});for(const file of fs.readdirSync(dir).filter(f=>f.endsWith('.json')).sort()){try{const e=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));this.entries.set(e.key,e);}catch{}}}}
 get(key,{stale=false}={}){const e=this.entries.get(key);if(e&&(stale||e.expires>this.now())){this.stats.hits++;return {found:true,value:e.value,at:e.at,expires:e.expires};}this.stats.misses++;return {found:false};}
 put(key,value,ttl=DAY,{persist=true}={}){const e={key,value,at:this.now(),expires:this.now()+ttl};this.entries.set(key,e);if(this.dir&&persist){const hash=createHash('sha256').update(key).digest('hex').slice(0,20),file=String(e.at).padStart(16,'0')+'-'+String(this.sequence++).padStart(6,'0')+'-'+hash+'.json';fs.writeFileSync(path.join(this.dir,file),JSON.stringify(e),{flag:'wx',mode:0o600});}this.stats.writes++;return value;}
 expire(prefix){for(const [key,e] of this.entries)if(key.startsWith(prefix))e.expires=0;}
}
module.exports={Cache,ttlFor,DAY};
