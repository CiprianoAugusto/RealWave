'use strict';
const rwText=require('../lib/language.cjs');

const {parse,json}=require('./database.cjs'),E=require('./editorial-sources.cjs');
const VERSION='radar-editorial-3',TARGET=12;
// Every region is researched before a cycle can be published, even if the first
// region alone finds twelve records. Saved jobs prevent per-visit research.
const BATCHES=[
 {id:'brazil',region:'Brazil',focus:"Explore diverse Brazilian artists and local scenes across genres and beyond past award winners."},
 {id:'latin',region:'Latin America',focus:"Explore Spanish-speaking Latin America, including Mexico, Argentina, the Caribbean and other local scenes across genres."},
 {id:'asia',region:'Asia',focus:"Explore Japan, Korea, Southeast Asia, India and South Asia. Use local languages and look for artists from those regions."},
 {id:'europe',region:'Europe',focus:"Explore local scenes in the UK, Ireland, France, Spain and Portugal. Vary countries and publications."},
 {id:'north-america',region:'North America',focus:"Explore US and Canadian album reviews across independent and niche scenes. Include Bandcamp Daily."}
];
const VERIFY={id:'verify-pages',region:null,focus:"Reopen exact researchLeads review pages. Verify title, artist, musical assessment and date on each page. Return up to nine confirmed albums from varied outlets. Avoid generic searches. One substantial review suffices."};
const CROSSCHECK={id:'crosscheck',region:null,focus:"Fill gaps in regions, styles and sources. Confirm independent second reviews for regional leads. Find alternatives for inaccessible sources."};
function batch(entity){if(entity.startsWith(VERSION+':page:'))return {id:'page',region:null,focus:rwText("Individual review check")};return [...BATCHES,CROSSCHECK,VERIFY].find(b=>entity===VERSION+':'+b.id);}
function tasks(db,account,cycle){return db.all("SELECT t.*,e.status FROM curator_tasks t JOIN curator_events e ON e.seq=(SELECT MAX(seq) FROM curator_events WHERE task_id=t.id) WHERE t.account_id=? AND t.cycle_id=? AND t.kind='radar' AND t.entity_id LIKE ? ORDER BY t.rowid",account,cycle,VERSION+':%');}
function current(db,account,p){const patch=db.get("SELECT payload FROM curator_section_publications WHERE account_id=? AND cycle_id=? AND section='radar' ORDER BY rowid DESC LIMIT 1",account,p.cycle_id);return (patch?parse(patch.payload)?.items:parse(p.payload)?.globalRadar)||[];}
function pending(db,account,cycle){return db.get("SELECT COUNT(*) n FROM curator_album_leads l LEFT JOIN release_resolutions r ON r.album_id=l.album_id WHERE l.account_id=? AND l.cycle_id=? AND l.section='radar' AND r.album_id IS NULL",account,cycle).n;}
const terminal=t=>['complete','failed','expired','cancelled'].includes(t.status);
function queueCycle(curator,account,cycle){for(const old of curator.db.all("SELECT t.id,t.entity_id FROM curator_tasks t JOIN curator_events e ON e.seq=(SELECT MAX(seq) FROM curator_events WHERE task_id=t.id) WHERE t.account_id=? AND t.cycle_id=? AND t.kind='radar' AND e.status IN ('queued','retry')",account,cycle))if(!batch(old.entity_id))curator.event(old.id,'expired',{reason:rwText("Earlier research retained. New regional curation available.")});for(const b of BATCHES)curator.queue(account,'radar',VERSION+':'+b.id,cycle,5,VERSION);}
function critics(a){return (a.editorialEvidence||[]).filter(e=>e.kind==='editorial');}
function select(existing,candidates){
 const unique=new Map();for(const a of [...candidates,...existing]){const id=a.spotify_id||a.id,old=unique.get(id);if(id&&(!old||critics(a).length>critics(old).length))unique.set(id,a);}
 const pool=[...unique.values()],out=[],artists=new Set(),families=new Map(),regions=new Map(),sources=new Map();
 const groups=a=>[...new Set(critics(a).map(e=>e.group||e.domain))].filter(Boolean),family=a=>require('./taste.cjs').family(a.genres?.[0]||''),artist=a=>a.artist?.spotify_id||a.artist_id||a.artist?.name;
 const eligible=a=>!artists.has(artist(a))&&(!family(a)||(families.get(family(a))||0)<4)&&(!a.region||a.region==='Global'||(regions.get(a.region)||0)<4)&&groups(a).every(g=>(sources.get(g)||0)<4);
 const add=a=>{out.push(a);artists.add(artist(a));families.set(family(a),(families.get(family(a))||0)+1);regions.set(a.region,(regions.get(a.region)||0)+1);for(const g of groups(a))sources.set(g,(sources.get(g)||0)+1);};
 const editorial=pool.filter(a=>groups(a).length>=1);
 while(out.length<TARGET){const choices=editorial.filter(a=>!out.includes(a)&&eligible(a));if(!choices.length)break;const score=a=>(regions.get(a.region)?0:12)+groups(a).reduce((n,g)=>n+(!sources.has(g)?5:0),0)-(families.get(family(a))||0)*2;choices.sort((a,b)=>score(b)-score(a));add(choices[0]);}
 // Awards are a small complement, never a replacement for missing criticism.
 const awardSlots=Math.min(2,Math.floor(out.length/4),TARGET-out.length);let awards=0;for(const a of pool){if(awards>=awardSlots)break;if(groups(a).length>=1||!a.editorialEvidence?.some(e=>e.kind==='award'&&e.verdict==='winner')||!eligible(a))continue;add(a);awards++;}
 return out;
}
function enrich(db,account,cycle,items,now=Date.now()){
 const key=a=>E.identity(a.title)+'|'+E.identity(a.artist),reviews=new Map();
 for(const row of db.all("SELECT r.payload FROM curator_results r JOIN curator_tasks t ON t.id=r.task_id WHERE r.account_id=? AND r.kind='radar' AND t.cycle_id=? ORDER BY r.created_at",account,cycle))for(const a of parse(row.payload)?.albums||[]){const k=key(a),old=reviews.get(k),evidence=[...new Map([...(old?.evidence||[]),...(a.evidence||[])].filter(e=>Date.parse(e.publishedAt)>=now-370*86400000).map(e=>[e.url,e])).values()];reviews.set(k,{...a,evidence});}
 const originals=new Map(db.all("SELECT album_id,payload FROM curator_album_leads WHERE account_id=? AND section='radar'",account).map(r=>[r.album_id,parse(r.payload)]));
 return items.map(a=>{const raw=originals.get(a.id),review=raw&&reviews.get(key(raw));if(!review||!review.evidence.some(e=>e.kind==='editorial'))return a;const evidence=review.evidence.filter(e=>e.kind==='editorial');return {...a,editorialEvidence:evidence,curatorHeadline:review.headline||a.curatorHeadline,curatorReason:review.reason||a.curatorReason,genres:review.genres?.length?review.genres:a.genres,region:evidence[0].region||a.region};});
}
function pageEntity(a){return VERSION+':page:'+require('node:crypto').createHash('sha256').update(E.identity(a.title)+'|'+E.identity(a.artist)).digest('hex').slice(0,16);}
function missedPages(db,account,cycle){const confirmed=new Set(db.all("SELECT r.payload FROM curator_results r JOIN curator_tasks t ON t.id=r.task_id WHERE r.account_id=? AND r.kind='radar' AND t.cycle_id=?",account,cycle).flatMap(r=>(parse(r.payload)?.albums||[]).filter(a=>a.evidence?.some(e=>e.kind==='editorial')).map(a=>E.identity(a.title)+'|'+E.identity(a.artist)))),leads=new Map();for(const row of db.all("SELECT a.payload,r.payload result FROM curator_attempts a JOIN curator_tasks t ON t.id=a.task_id LEFT JOIN curator_results r ON r.task_id=t.id WHERE t.account_id=? AND t.cycle_id=? AND t.entity_id LIKE ? AND t.entity_id<>? ORDER BY a.seq DESC",account,cycle,VERSION+':%',VERSION+':verify-pages')){try{const output=require('./curator-v11.cjs').parseOutput(parse(row.payload).text),accepted=new Set((parse(row.result)?.albums||[]).map(a=>E.identity(a.title)+'|'+E.identity(a.artist)));for(const a of output.albums||[]){const key=E.identity(a.title)+'|'+E.identity(a.artist);if(accepted.has(key)||confirmed.has(key))continue;const evidence=(a.evidence||[]).filter(e=>E.article(e.url)?.kind==='editorial');if(evidence.length)leads.set(key,{title:a.title,artist:a.artist,evidence,unverified:true});}}catch{}}return [...leads.values()].slice(0,12);}
function done(db,account,p){return parse(p.payload)?.radarVersion===VERSION||!!db.get("SELECT 1 FROM curator_section_publications WHERE account_id=? AND cycle_id=? AND section='radar' AND json_extract(payload,'$.version')=? AND json_extract(payload,'$.evidenceVersion')='open-pages-2'",account,p.cycle_id,VERSION);}
function finishResearch(curator,account,cycle){const jobs=tasks(curator.db,account,cycle);if(!BATCHES.every(b=>jobs.some(t=>t.entity_id===VERSION+':'+b.id))||jobs.some(t=>!terminal(t))||pending(curator.db,account,cycle))return false;if(missedPages(curator.db,account,cycle).length&&!jobs.some(t=>t.entity_id===VERSION+':verify-pages')){curator.queue(account,'radar',VERSION+':verify-pages',cycle,5,VERSION);return false;}const items=select([],curator.leadAlbums(account,'radar',cycle));if(items.length<TARGET){const proofs=jobs.filter(t=>t.entity_id.startsWith(VERSION+':page:')),remaining=missedPages(curator.db,account,cycle).filter(a=>!proofs.some(t=>t.entity_id===pageEntity(a)));let added=0;for(const a of remaining.slice(0,Math.min(8-proofs.length,TARGET-items.length+1))){curator.queue(account,'radar',pageEntity(a),cycle,5,VERSION);added++;}if(added)return false;}if(items.length<TARGET&&!jobs.some(t=>t.entity_id===VERSION+':crosscheck')){curator.queue(account,'radar',VERSION+':crosscheck',cycle,5,VERSION);return false;}return true;}
// Every listener has one editorial edition per local Monday-to-Sunday week.
function week(now){return require('./experience.cjs').boundaries(now).week;}
function weekId(now){return 'global-week:'+week(now);}
function snapshot(db,account){
 const row=db.get("SELECT id,created_at,payload FROM curator_section_publications WHERE account_id=? AND section IN ('radar-week','radar') ORDER BY created_at DESC,rowid DESC LIMIT 1",account);
 if(row?.id.startsWith(VERSION+':week:'))return {id:row.id,at:row.created_at,items:parse(row.payload).items};
 const prior=db.get("SELECT cycle_id,created_at,payload FROM curator_publications WHERE account_id=? AND json_array_length(payload,'$.globalRadar')>0 ORDER BY created_at DESC LIMIT 1",account);
 if(prior&&(!row||prior.created_at>row.created_at))return {id:prior.cycle_id,at:prior.created_at,items:parse(prior.payload).globalRadar};
 return row?{id:row.id,at:row.created_at,items:parse(row.payload).items||[]}:{id:'',at:0,items:[]};
}
function revision(db,account,now){
 const id=db.get("SELECT id FROM curator_section_publications WHERE account_id=? AND section='radar-week' ORDER BY created_at DESC LIMIT 1",account)?.id;
 return weekId(now)+'|'+(id||'');
}
function publish(curator,account){
 const now=curator.now(),cycle=weekId(now),db=curator.db,previous=snapshot(db,account);
 if(previous.at>=week(now))return previous;
 const canResearch=curator.enabled(account)&&curator.account.status().webSearch;
 if(canResearch&&!finishResearch(curator,account,cycle))return previous;
 if(!canResearch&&!previous.items.length)return previous;
 const candidates=curator.leadAlbums(account,'radar',cycle),oldIds=new Set(previous.items.map(a=>a.spotify_id||a.id));
 const fresh=candidates.filter(a=>!oldIds.has(a.spotify_id||a.id));
 if(!fresh.length&&!canResearch)return previous;
 const items=select(previous.items,[...fresh,...candidates.filter(a=>oldIds.has(a.spotify_id||a.id))]);
 if(!items.length)return previous;
 const id=VERSION+':week:'+account+':'+cycle;
 db.run('INSERT INTO curator_section_publications VALUES(?,?,?,?,?,?,?) ON CONFLICT DO NOTHING',id,account,cycle,'radar-week','',now,json({items,version:VERSION}));
 require('./curation.cjs').remember(db,account,id,'globalRadar',items,'album',now);
 return {id,at:now,items};
}
function ensure(curator,account){
 const now=curator.now(),old=snapshot(curator.db,account);
 if(old.at>=week(now))return old;
 if(curator.enabled(account)&&curator.account.status().webSearch)queueCycle(curator,account,weekId(now));
 return publish(curator,account);
}
function context(db,account,cycle,entity,now){const b=batch(entity);if(!b)return null;if(b.id==='page'){const lead=missedPages(db,account,cycle).find(a=>pageEntity(a)===entity);if(!lead)throw Error(rwText("Review already confirmed or unavailable."));return {kind:'radar',editorialOnly:true,singlePage:true,today:new Date(now).toISOString().slice(0,10),profile:null,sources:E.sources.filter(s=>s.kind==='editorial'),researchLeads:[lead],researchPages:[{url:lead.evidence[0].url}],researchInstruction:"Only open the researchPages URL. Verify this album and artist. Return at most one album with the review date and assessment. Return an empty albums array if unconfirmed. Avoid other searches and sources."};}const leads=db.all("SELECT payload FROM curator_album_leads WHERE account_id=? AND cycle_id=? AND section='radar'",account,cycle).map(r=>parse(r.payload)),editorial=E.sources.filter(s=>s.kind==='editorial'),local=editorial.filter(s=>s.region===b.region||b.id==='north-america'&&s.domain==='daily.bandcamp.com');
 const researchLeads=[];if(b.id==='crosscheck')for(const row of db.all("SELECT a.payload FROM curator_attempts a JOIN curator_tasks t ON t.id=a.task_id WHERE t.account_id=? AND t.cycle_id=? AND t.entity_id LIKE ? ORDER BY a.seq DESC",account,cycle,VERSION+':%')){try{const raw=parse(row.payload),output=require('./curator-v11.cjs').parseOutput(raw.text),refs=E.citations(raw.citations);for(const a of output.albums||[]){const evidence=(a.evidence||[]).filter(e=>E.article(e.url)?.kind==='editorial');if(evidence.length)researchLeads.push({title:a.title,artist:a.artist,evidence,unverified:true});}}catch{}}
 if(b.id==='verify-pages')researchLeads.push(...missedPages(db,account,cycle));
 const researchPages=[];for(const row of db.all("SELECT a.payload FROM curator_attempts a JOIN curator_tasks t ON t.id=a.task_id WHERE t.account_id=? AND t.cycle_id=? AND t.entity_id LIKE ? ORDER BY a.seq DESC",account,cycle,b.id==='crosscheck'?'radar-editorial-%':'radar-editorial-%:'+b.id)){for(const c of parse(row.payload)?.citations||[]){const source=E.article(c.url);if(source?.kind==='editorial'&&!researchPages.some(p=>p.url===source.url)&&(/critica|resenha|reviews|melhores|mejores|best-|discos|albums|album/i.test(source.url)))researchPages.push({name:source.name,url:source.url});}}
 return {kind:'radar',editorialOnly:true,editorialStandard:'substantive-review',researchPages:b.id==='verify-pages'?researchLeads.flatMap(a=>a.evidence.map(e=>({url:e.url}))):researchPages.slice(0,24),today:new Date(now).toISOString().slice(0,10),profile:null,sources:editorial,researchSources:local.length?local:editorial,researchLeads:researchLeads.slice(0,24),exposureHistory:[],excludedAlbums:leads.filter(a=>a.evidence?.some(e=>e.kind==='editorial')).map(a=>({title:a.title,artist:a.artist})),researchInstruction:`${b.focus} Encontre de 4 a 6 álbuns com recepção crítica documentada nos últimos 370 dias, consultando pelo menos três publicações da lista researchSources. Descubra nos veículos regionais e cruze com outra publicação independente, regional ou internacional. Não exija validação dos EUA ou Reino Unido. Priorize títulos diferentes de excludedAlbums. Uma resenha substancial positiva ou seleção editorial explícita de álbum confirma uma indicação; procure uma segunda fonte independente quando disponível, sem excluir cenas de nicho por falta de cobertura adicional; premiação, charts, fama e número de ouvintes não substituem essa confirmação nesta pesquisa. O Radar busca boa música do mundo e não se limita ao gosto da biblioteca. Busque mais de um estilo e não concentre tudo no primeiro site que responder.`};}
module.exports={week,weekId,revision,snapshot,VERSION,TARGET,BATCHES,batch,tasks,current,select,publish,ensure,context,queueCycle,finishResearch,enrich,missedPages};
