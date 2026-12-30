'use strict';
const rwText=typeof RealWaveLanguage==='function'?RealWaveLanguage:require('./language.cjs');

// Navigation groups only. Original tags and recommendation weights stay untouched.
const normalize=value=>String(value?.name||value||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim().normalize('NFC');
const rules=[
 ['Jazz',/\b(jazz|bebop|bop|swing)\b|^fusion$|^jazzfusion$/],
 ['Metal',/\b(metal|metalcore|deathcore|djent|grindcore|thrash|deathmetal|blackmetal)\b/],
 ['Hip-hop',/\b(hip hop|hiphop|rap|trap|boom bap|grime|drill)\b/],
 [rwText("Brazilian music"),/\b(mpb|samba|bossa nova|bossa|pagode|forro|axe|tropicalia|tropicalismo|choro|sertanejo|brazilian|brasileira|brasileiro|baile funk|funk carioca|manguebeat|maracatu|frevo|piseiro|carimbo)\b/],
 ['Blues',/\b(blues)\b/],
 [rwText("Reggae and ska"),/\b(reggae|ska|rocksteady|dub|dancehall)\b/],
 [rwText("Soul, funk and R&B"),/\b(soul|funk|r b|rnb|rhythm and blues|motown|disco)\b/],
 ['Rock',/\b(rock|grunge|shoegaze|post hardcore|emo|hardcore|punk|rockabilly|psychobilly|aor|britpop)\b/],
 ['Pop',/\b(pop|synthpop|electropop|kpop|jpop)\b/],
 [rwText("Electronic"),/\b(house|techno|electronic|electronica|eletronica|idm|edm|dubstep|drum and bass|drum n bass|dnb|breakbeat|trance|ambient|downtempo|trip hop|synthwave|vaporwave|garage|jungle)\b/],
 ['Country',/\b(country|bluegrass|honky tonk)\b/],
 ['Folk',/\b(folk|americana|singer songwriter|celtic)\b/],
 [rwText("Classical"),/\b(classical|classica|baroque|barroca|orchestral|orquestral|chamber|opera|symphony|symphonic|choral|early music)\b/],
 [rwText("Latin music"),/\b(latin|latina|latino|salsa|merengue|bachata|tango|reggaeton|cumbia|bolero|flamenco|mariachi|ranchera)\b/],
 [rwText("Soundtracks"),/\b(soundtrack|score|video game music|trilha sonora)\b/],
 [rwText("World music"),/\b(world|afrobeat|afropop|african|indian|raga|raaga|qawwali|arabic|fado|klezmer|balkan|ethnic)\b/],
 [rwText("Gospel and spiritual"),/\b(gospel|worship|christian|spiritual|religious)\b/]
];
const labels=[...rules.map(([label])=>label),rwText("Other styles")];
const labelKeys=new Map(labels.map(label=>[normalize(label),label])),families=new Map();
function family(value){
 const key=normalize(value),cached=families.get(key);
 if(cached)return cached;
 const label=labelKeys.get(key)||({'new jack swing':rwText("Soul, funk and R&B"),'rhythm and blues':rwText("Soul, funk and R&B"),'rhythm blues':rwText("Soul, funk and R&B")}[key])||rules.find(([,pattern])=>pattern.test(key))?.[0]||rwText("Other styles");
 if(families.size>=4096)families.clear();
 families.set(key,label);
 return label;
}
function values(tags,mode='broad'){return [...new Set((tags||[]).map(g=>typeof g==='string'?g:g.name).filter(Boolean).map(g=>mode==='expert'?g:family(g)))];}
function matches(tags,selection,mode='broad'){return !selection||values(tags,mode).some(g=>normalize(g)===normalize(selection));}
function hierarchy(nodes,artists){
 const groups=new Map();
 for(const node of nodes){const name=family(node.name);if(!groups.has(name))groups.set(name,{id:'family:'+normalize(name),name,kind:'family',group:name,weight:0,children:[]});groups.get(name).children.push({...node,group:name});}
 const links=new Map();
 for(const artist of artists){const names=values(artist.genres).filter(g=>groups.has(g));for(const name of names)groups.get(name).weight++;for(let i=0;i<names.length;i++)for(let j=i+1;j<names.length;j++){const key=[groups.get(names[i]).id,groups.get(names[j]).id].sort().join('|');links.set(key,(links.get(key)||0)+1);}}
 return {groups:[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')),edges:[...links].map(([key,weight])=>{const [source,target]=key.split('|');return {source,target,weight};})};
}
// Allocate whole points with largest remainders. A drag always uses its starting
// proportions so rounding cannot accumulate across individual pointer events.
function adjustMix(rows,index,value){
 if(rows.length===1)return [{...rows[0],percent:100}];
 const fixed=Math.max(0,Math.min(100,Math.round(Number(value))));
 const others=rows.map((r,i)=>({i,weight:r.percent})).filter(x=>x.i!==index);
 const total=others.reduce((n,r)=>n+r.weight,0);
 const out=rows.map(r=>({...r}));out[index].percent=fixed;
 let left=100-fixed;
 for(const r of others){
   const exact=(100-fixed)*(total?r.weight/total:1/others.length);
   out[r.i].percent=Math.floor(exact);r.fraction=exact-Math.floor(exact);left-=out[r.i].percent;
 }
 for(const r of others.sort((a,b)=>b.fraction-a.fraction).slice(0,left))out[r.i].percent++;
 return out;
}
// Keep the original style, only unify spellings. The broader family() belongs to navigation.
const aliases=new Map(Object.entries({
 kpop:'k pop',jpop:'j pop',hiphop:'hip hop',rap:'hip hop',synthpop:'synth pop',rnb:'r b','rhythm and blues':'r b',electronica:'electronic',
 'alt metal':'alternative metal','metal alternativo':'alternative metal','rock alternativo':'alternative rock',
 'alt rock':'alternative rock','metal core':'metalcore',numetal:'nu metal',
 'prog metal':'progressive metal','metal progressivo':'progressive metal',
 'prog rock':'progressive rock','rock progressivo':'progressive rock','jazzfusion':'jazz fusion','posthardcore':'post hardcore'
}));
function styleKey(value){const key=normalize(value);return aliases.get(key)||key;}
function styleLabel(key){
 if(key==='k pop'||key==='j pop')return key[0].toUpperCase()+'-pop';
 const localized={'alternative metal':rwText("Alternative metal"),'alternative rock':rwText("Alternative rock"),
   'progressive metal':rwText("Progressive metal"),'progressive rock':rwText("Progressive rock"),'vocal jazz':rwText("Vocal jazz")};
 if(Object.hasOwn(localized,key))return localized[key];
 const text=key.replace(/\bhip hop\b/g,'hip-hop').replace(/^post /,'post-').replace(/\br b\b/g,'R&B');
 return text.charAt(0).toUpperCase()+text.slice(1);
}
function mixOptions(weights){
 const scores=new Map();
 for(const [genre,weight] of weights){
   const key=styleKey(genre);
   if(key&&weight>0)scores.set(key,(scores.get(key)||0)+weight);
 }
 return [...scores].sort((a,b)=>b[1]-a[1]).slice(0,20).map(([name])=>name);
}
function mixFor(weights,saved){
 if(validMix(saved))return saved.map(({name,percent})=>({name,percent}));
 const options=mixOptions(weights);
 return proportional(weights,5);
}
// Percentages are presentation units. Aggregate aliases before rounding.
function proportional(weights,limit=100){
 const totals=new Map();
 for(const [name,n] of weights){
   const key=styleKey(name);
   if(key&&key.length<=90&&Number.isFinite(n)&&n>0)totals.set(key,(totals.get(key)||0)+n);
 }
 const sorted=[...totals].sort((a,b)=>b[1]-a[1]).slice(0,limit);
 const total=sorted.reduce((s,r)=>s+r[1],0);
 const rows=sorted.map(([name,v])=>({name,percent:Math.floor(v*100/total),fraction:v*100/total%1}));
 const left=100-rows.reduce((n,r)=>n+r.percent,0);
 for(const r of [...rows].sort((a,b)=>b.fraction-a.fraction).slice(0,left))r.percent++;
 return rows.filter(r=>r.percent).map(({name,percent})=>({name,percent}));
}
function replaceGenre(rows,index,name,options){
 if(!Number.isInteger(index)||index<0||index>=rows.length||!options?.includes(name))return rows;
 const next=rows.map((r,i)=>i===index?{...r,name}:r);
 return validMix(next)?next:rows;
}
function validMix(rows,options){
 return Array.isArray(rows)&&rows.length>=1&&rows.length<=5&&
 rows.every(r=>r&&typeof r.name==='string'&&r.name.length<=90&&styleKey(r.name)&&(!options||options.includes(r.name))&&Number.isInteger(r.percent)&&r.percent>=0&&r.percent<=100)&&
 new Set(rows.map(r=>styleKey(r.name))).size===rows.length&&rows.reduce((n,r)=>n+r.percent,0)===100;
}
// An artist may fit several styles. Count each pick once, in the most
// underrepresented slot. Preserve rotation within each level of similarity.
function distribute(items,mix,limit=items.length,useReferences=true){
 if(!validMix(mix)&&!(mix?.length>5&&mix.length<=100&&mix.every(r=>r?.name&&r.percent>0)&&mix.reduce((s,r)=>s+r.percent,0)===100))return items.slice(0,limit);
 const pools=new Map(mix.map(r=>[styleKey(r.name),{percent:r.percent,items:[],used:0,cursor:0}]));
 const other=[],selected=new Set(),out=[];
 for(const item of items){
   const artist=item.artist||item;
   const tags=[...new Set((artist.genres?.length?artist.genres:item.genres||[]).map(styleKey))];
   const matches=tags.filter(key=>pools.has(key));
   if(!matches.length)for(const g of artist.affinityEvidence?.matchedGenres||[])if(pools.has(g))matches.push(g);
   if(!matches.length)other.push(item);
   for(const key of matches){
     const pool=pools.get(key);
     if(!pool.percent)continue;
     // Avoid using the largest style's crossovers to fill every other slot.
     const proximity=useReferences?(artist.referenceScores?.[key]||0)*10:0;
     const specificity=(matches.length===1?2:0)+(tags[0]===key?1:0);
     pool.items.push({item,tier:proximity*4+specificity});
   }
 }
 for(const pool of pools.values())pool.items.sort((a,b)=>b.tier-a.tier);
 while(out.length<limit){
   let best,deficit=-Infinity;
   for(const pool of pools.values()){
     while(pool.cursor<pool.items.length&&selected.has(pool.items[pool.cursor].item))pool.cursor++;
     if(pool.cursor>=pool.items.length)continue;
     const score=(out.length+1)*pool.percent-100*pool.used;
     if(score>deficit){best=pool;deficit=score;}
   }
   if(!best)break;
   const item=best.items[best.cursor++].item;
   best.used++;selected.add(item);out.push(item);
 }
 return out.concat(other.slice(0,limit-out.length));
}
module.exports={proportional,styleKey,styleLabel,adjustMix,mixOptions,replaceGenre,mixFor,validMix,distribute,normalize,family,values,matches,hierarchy,labels};
