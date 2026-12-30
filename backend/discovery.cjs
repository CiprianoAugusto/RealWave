'use strict';
const rwText=require('../lib/language.cjs');

const {norm,parse}=require('./database.cjs');
const specificStyle=(g,styles)=>!styles.some(s=>s!==g&&(' '+s+' ').includes(' '+g+' '));
function diverseAlbums(albums,model,limit=12){
 const followedSpotify=new Set(model.library.filter(a=>a.followed).map(a=>a.spotify_id).filter(Boolean)),known=model.members,heard=model.lastPlayed,index=model.genres,seenArtists=new Set(),styles=new Map(),out=[],pool=albums.filter(a=>(model.eligible?model.eligible(a.artist_id):model.affinity(a.artist_id)>0)&&!(model.known?model.known(a.artist_id):known.has(a.artist_id))&&!(model.observed?model.observed(a.artist_id):heard.has(a.artist_id))&&!(a.nativeArtistIds||[]).some(id=>followedSpotify.has(id))).map(a=>{const genres=[...new Set(index.get(a.artist_id)||[])],specific=genres.filter(g=>specificStyle(g,genres)),style=specific[0]||genres[0]||'unknown',artist=a.nativeArtistIds?.[0]||a.artist?.spotify_id||a.artist_id;return {album:a,genres,style,artist,base:-(model.rotationCost?.(a)||0)*.55+((a.score||0)/(a.source==='audiodb'?10:5)*.45+model.affinity(a.artist_id)*.4+Math.min(1,Math.log1p(a.votes||0)/8)*.15)+(Number.isFinite(a.curatorScore)?Math.min(1,Math.max(0,a.curatorScore))*.12:0)+(require('./editorial-sources.cjs').qualifies(a.editorialEvidence||[])?(a.score?0:.34):0)};});
 // Compare each candidate with each winner once. Keeping the running maximum
 // yields the same diversity penalty without rebuilding every union on each pass.
 for(const c of pool){c.set=new Set(c.genres);c.overlap=0;}
 while(out.length<limit){
   let winner=null,best=-Infinity;
   for(const c of pool){
     if(seenArtists.has(c.artist))continue;
     const score=c.base-c.overlap*.65-(styles.get(c.style)||0)*.3;
     if(score>best){winner=c;best=score;}
   }
   if(!winner)break;
   seenArtists.add(winner.artist);styles.set(winner.style,(styles.get(winner.style)||0)+1);
   out.push({...winner.album,genres:winner.genres,selectionStyle:winner.style});
   for(const c of pool){
     if(seenArtists.has(c.artist)||c.overlap===1)continue;
     let common=0;for(const g of c.genres)if(winner.set.has(g))common++;
     if(common)c.overlap=Math.max(c.overlap,common/(winner.set.size+c.set.size-common));
   }
 }
 return out;
}
let countryLabels=null;
function countryName(raw){if(!raw)return '';if(!countryLabels){countryLabels=new Map();const en=new Intl.DisplayNames(['en'],{type:'region'}),pt=new Intl.DisplayNames([rwText.locale],{type:'region'});for(let a=65;a<=90;a++)for(let b=65;b<=90;b++){const code=String.fromCharCode(a,b),name=en.of(code);if(name===code||['ZZ','EU','UN','QO','EZ','XA','XB'].includes(code))continue;const label=pt.of(code);for(const key of [code,name,label])countryLabels.set(norm(key),label);}for(const [key,code] of Object.entries({uk:'GB',usa:'US','united states of america':'US',england:'GB',scotland:'GB',wales:'GB',brazil:'BR',brasil:'BR',russia:'RU','south korea':'KR'}))countryLabels.set(norm(key),pt.of(code));}return countryLabels.get(norm(raw))||'';}
function neighbors(db,accountId,{focus,genre='',country='',unheard=false}={},now=Date.now()){
 const followed=db.libraryArtists(accountId).filter(a=>a.followed),ids=new Set(followed.map(a=>a.id)),index=db.genreIndex(accountId),last=new Map();for(const e of db.all('SELECT artist_ids,started_at FROM listening_events WHERE account_id=? AND listened_ms>=30000 ORDER BY started_at',accountId))for(const id of parse(e.artist_ids)||[])last.set(id,e.started_at);
 const candidates=followed.map(a=>({...a,country:countryName(a.country),genres:(index.get(a.id)||[]).map(g=>g.name),lastPlayed:last.get(a.id)||null})),selected=candidates.find(a=>a.id===focus||a.spotify_id===focus)||candidates.find(a=>last.has(a.id))||candidates[0];if(!selected)return {focus:null,nodes:[],edges:[],artists:[],genres:[],countries:[]};
 const centralGenres=(index.get(selected.id)||[]).map(g=>g.name_key),links=new Map();for(const r of db.all('SELECT artist_id,target_id,MAX(weight) weight,GROUP_CONCAT(DISTINCT source) sources FROM similarities WHERE artist_id=? OR target_id=? GROUP BY artist_id,target_id',selected.id,selected.id)){const id=r.artist_id===selected.id?r.target_id:r.artist_id;if(ids.has(id))links.set(id,{weight:Math.max(links.get(id)?.weight||0,r.weight),sources:r.sources});}
 const matched=candidates.filter(a=>a.id!==selected.id&&(!genre||a.genres.some(g=>norm(g)===norm(genre)))&&(!country||a.country===country)&&(!unheard||!a.lastPlayed||now-a.lastPlayed>=90*86400000)).map(a=>{const gs=(index.get(a.id)||[]).map(g=>g.name_key),shared=gs.filter(g=>centralGenres.includes(g)),link=links.get(a.id),specific=shared.filter(g=>specificStyle(g,shared)),score=(link?.weight||0)*2+specific.length*.6+shared.length*.15;return {...a,sharedGenres:shared.map(g=>(index.get(a.id)||[]).find(x=>x.name_key===g)?.name||g),relation:link?'similarity':'genres',sources:link?.sources?.split(',')||[],score};}).filter(a=>a.sharedGenres.length||a.relation==='similarity').sort((a,b)=>b.score-a.score||a.name.localeCompare(b.name)).slice(0,16);
 return {focus:selected,nodes:[selected,...matched],edges:matched.map(a=>({source:selected.id,target:a.id,weight:a.score,sharedGenres:a.sharedGenres,relation:a.relation,sources:a.sources})),artists:candidates.map(({id,spotify_id,name,country,genres})=>({id,spotify_id,name,country,genres})),genres:[...new Set(candidates.flatMap(a=>a.genres))].sort(),countries:[...new Set(candidates.map(a=>a.country).filter(Boolean))].sort(),total:followed.length,explanation:rwText("Connections show artists you follow linked by shared genres or source similarity.")};
}
module.exports={diverseAlbums,neighbors,countryName};
