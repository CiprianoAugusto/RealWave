'use strict';
const nav=require('../lib/genre-navigation.cjs');
const artistOf=item=>item.artist&&typeof item.artist==='object'?item.artist:item;
const tagsOf=item=>{
 const a=artistOf(item);
 return (a.genres?.length?a.genres:item.genres||[]).map(nav.styleKey);
};
const closeness=item=>Math.max(0,...Object.values(artistOf(item).referenceScores||item.referenceScores||{}));
function policy(profile){
 const {mix,referenceArtistIds}=profile.preferences;
 return {mix:mix||null,references:referenceArtistIds.length>0,automatic:nav.proportional(profile.taste)};
}
// Reorder only within the eligible pool. Use independent learned evidence for
// the automatic share, even if a reference has very strong similarity edges.
function select(items,plan,limit=items.length){
 const size=Math.min(items.length,limit);
 if(!size)return [];
 const automatic=plan?.automatic;
 const enabled=!!(plan?.mix?.length||plan?.references);
 const eligible=item=>artistOf(item).affinityEvidence?.accepted!==false&&item.automaticEligible!==false;
 if(!enabled)return nav.distribute(items.filter(eligible),automatic,size,false);
 const styles=new Set((plan.mix||[]).filter(r=>r.percent>0).map(r=>nav.styleKey(r.name)));
 const matches=item=>tagsOf(item).some(g=>styles.has(g));
 const refs=plan.references?items.filter(t=>closeness(t)>0).sort((a,b)=>closeness(b)-closeness(a)):[];
 const manual=styles.size?nav.distribute(items.filter(matches),plan.mix,size):[];
 const picked=new Set(),directed=[],learned=[];
 const reserve=Math.min(size-Math.floor(size*3/5),items.filter(eligible).length);
 let available=items.filter(eligible).length;
 const take=(list,n,source,out)=>{
   for(const item of list){
     if(n<=0)break;
     if(picked.has(item))continue;
     if(out===directed&&eligible(item)){
       if(available<=reserve)continue;
       available--;
     }
     picked.add(item);out.push({...item,recommendationSource:source});n--;
   }
 };
 const cap=Math.floor(size*3/5);
 const refCount=styles.size?Math.floor(cap/2):cap;
 take(refs,refCount,'reference',directed);
 take(manual,cap-directed.length,'subgenre',directed);
 take(refs,cap-directed.length,'reference',directed);
 // Manual controls never enter this ranking. Prefer other supported styles
 // and use a natural overlap only when the alternatives run out.
 const pool=items.filter(a=>!picked.has(a)&&eligible(a));
 const unselected=a=>!matches(a)&&(!plan.references||!closeness(a));
 const rank=list=>nav.distribute(list,automatic,list.length,false);
 take(rank(pool.filter(unselected)),size-directed.length,'listening',learned);
 take(rank(pool.filter(a=>!unselected(a))),size-directed.length-learned.length,'listening',learned);
 // Interleave the two sources so the first screen also includes exploration.
 if(directed.length>Math.floor(learned.length*1.5))directed.length=Math.floor(learned.length*1.5);
 const out=[],total=directed.length+learned.length;
 let d=0,l=0;
 while(out.length<total){
   const goal=Math.round((out.length+1)*directed.length/total);
   out.push(d<goal?directed[d++]:learned[l++]);
 }
 return out;
}
module.exports={policy,select};
