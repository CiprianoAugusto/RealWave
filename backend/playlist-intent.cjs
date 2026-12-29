'use strict';
const {createHash}=require('node:crypto'),{parse,norm}=require('./database.cjs'),editorial=require('./editorial-sources.cjs');
function signature(db,account,pid){const p=db.get('SELECT * FROM playlists WHERE account_id=? AND owner_id=? AND (id=? OR spotify_id=?)',account,account,pid,pid);if(!p)return null;const brief=require('./curator-refinements.cjs').brief(db,account,p.spotify_id||p.id),tracks=db.all('SELECT pi.track_id FROM playlist_items pi WHERE pi.playlist_id=? AND pi.sync_id=(SELECT pi2.sync_id FROM playlist_items pi2 JOIN syncs s ON s.id=pi2.sync_id WHERE pi2.playlist_id=? ORDER BY s.started_at DESC LIMIT 1) ORDER BY pi.position',p.id,p.id);return createHash('sha256').update(JSON.stringify([p.name,p.description,brief?.id,tracks.map(t=>t.track_id)])).digest('hex');}
function verify(input,review,output,citations){
 const proposals=new Set(review.picks.map(p=>p.id)),refs=new Map((citations||[]).filter(c=>/^https:\/\//.test(c.url||'')).map(c=>[editorial.canonical(c.url),{url:c.url,title:c.title||''}])),checks=new Map(),artists=new Set(),picks=[];
 for(const c of Array.isArray(output?.checks)?output.checks:[]){if(!proposals.has(c.id)||checks.has(c.id))continue;checks.set(c.id,c);}
 for(const p of review.picks){const c=checks.get(p.id),a=input.candidates.find(a=>a.id===p.id);if(!a||!c||c.fitsDescription!==true||c.fitsRepertoire!==true||c.confidence!=='high'||!Array.isArray(c.constraints)||!c.constraints.length||c.constraints.some(x=>x.met!==true||typeof x.reason!=='string'||x.reason.trim().length<12))continue;
 const sources=(c.sourceUrls||[]).map(url=>refs.get(editorial.canonical(url))).filter(Boolean);if((input.playlist?.curatorDescription||c.requiresEvidence===true)&&!sources.length)continue;const key=a.artistId||norm(a.artist);if(artists.has(key))continue;artists.add(key);picks.push({...p,reason:String(c.reason||p.reason).slice(0,350),intentChecks:c.constraints,sources});if(picks.length===3)break;
 }
 return {...review,picks,independentlyReviewed:true};
}
module.exports={signature,verify};
