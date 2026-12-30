'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {Database}=require('../backend/database.cjs'),R=require('../backend/recommend.cjs');
const prefs=require('../backend/preferences.cjs'),nav=require('../lib/genre-navigation.cjs');
const account='listener',user={id:account};
const artist=n=>({id:String(n).padStart(22,'0'),name:'Artist '+n});
const track=(i,n)=>({id:artist(1000+i).id,name:'Track '+i,artists:[artist(n)]});
function setup(t,snapshot={}){
 const db=new Database(':memory:');t.after(()=>db.close());
 const {syncId}=db.startSync({user,...snapshot});db.finishSync(syncId);
 const tag=(n,...genres)=>{
   const a=db.ensureArtist(artist(n));
   const raw=db.raw('musicbrainz',a.id,'artist','',{},100000);
   db.addGenres(a.id,genres,'musicbrainz',raw);
   return a.id;
 };
 return {db,tag};
}
const liked=Array.from({length:40},(_,i)=>track(i,1+i%2));
const snapshot={tracks:liked,likedIds:liked.map(t=>t.id)};
function listen(db,now){
 for(let i=0;i<120;i++)db.history({accountId:account,trackId:liked[i%40].id,
  artists:liked[i%40].artists,startedAt:now-Math.floor(i/30)*R.DAY-(i%30+1)*300000,listenedMs:300000});
}
test('likes alone create a balanced personal mix without ChatGPT or follows',t=>{
 const {db,tag}=setup(t,snapshot);
 tag(1,'pagode');tag(2,'K-pop');tag(3,'jazz');
 for(let i=10;i<24;i++)tag(i,'pagode');
 const k=tag(30,'kpop');
 const m=R.buildModel(db,account),run=R.generate(db,account);
 assert.equal(m.tasteProfile.seeds.get('spotify:'+artist(1).id).liked,20);
 assert.equal(m.taste.get('k pop'),.5);assert.equal(m.taste.get('pagode'),.5);
 assert.equal(run.weeklyMix.length,12);
 assert.ok(run.weeklyMix.some(a=>a.id===k));assert.ok(run.weeklyMix.every(a=>!a.genres.includes('jazz')));
 assert.ok(run.weeklyMix.every(a=>a.affinityEvidence.referenceArtist));
 assert.equal(R.buildModel(db,'other').taste.size,0);
});
test('sustained listening outweighs a single old follow, with or without likes',t=>{
 for(const base of [snapshot,{}]){
   const {db,tag}=setup(t,{...base,artists:[{...artist(3),followed:true}]});
   tag(1,'pagode');tag(2,'kpop');tag(3,'jazz');
   const k=tag(10,'K-pop'),p=tag(11,'pagode'),j=tag(12,'jazz'),now=Date.now();
   listen(db,now);
   const model=R.buildModel(db,account,now);
   assert.ok(model.affinity(k)>model.affinity(j)&&model.affinity(p)>model.affinity(j));
   assert.ok(model.tasteProfile.diagnostics.historyWeight>.7);
   assert.ok(model.taste.get('jazz')<=.15+1e-8);
 }
});
test('owned playlists and saved albums are seeds, external playlists are not',t=>{
 const {db,tag}=setup(t);
 const {syncId}=db.startSync({user,albums:[{id:artist(80).id,name:'First',artists:[artist(1)]}]});
 for(const i of [2,3])db.importPlaylist(syncId,{id:'p'+i,name:'List '+i,owner:i===2?user:{id:'someone'}},[track(i,i)]);
 db.finishSync(syncId);
 tag(1,'풍류');tag(2,'pagode');tag(3,'jazz');
 const p=tag(5,'pagode romântico'),unknown=tag(6,'풍류'),j=tag(7,'jazz');
 const model=R.buildModel(db,account);
 assert.ok(model.affinity(unknown)>0);assert.ok(model.affinity(p)>0);assert.equal(model.affinity(j),0);
 assert.equal(nav.normalize('풍류'),'풍류');
});
test('independent co-tags and artist links open new paths, a single crossover does not',t=>{
 const {db,tag}=setup(t,{artists:[{...artist(1),followed:true}]});
 const seed=tag(1,'style a'),related=tag(2,'style b'),rare=tag(3,'style c');
 for(let i=10;i<14;i++)tag(i,'style a','style b');
 tag(15,'style a','style c');
 const edge=tag(20,'style d'),raw=db.raw('listenbrainz',seed,'similar','',{},123);
 db.run('INSERT INTO similarities VALUES(?,?,?,?,?)',seed,edge,'listenbrainz',.94,raw);
 const m=R.buildModel(db,account);
 assert.equal(m.tasteProfile.evidence(edge).reason,'similar_artist');
 assert.equal(m.tasteProfile.evidence(related).reason,'related_style');
 assert.equal(m.affinity(rare),0);
});
test('one to five controls, exact rounding, and return to automatic preferences',t=>{
 const {db,tag}=setup(t,snapshot);tag(1,'pagode');tag(2,'kpop');listen(db,Date.now());
 for(let n=1;n<=5;n++){
  const rows=nav.mixFor(Array.from({length:n},(_,i)=>['style '+i,i+1]));
  assert.equal(rows.length,n);assert.ok(nav.validMix(nav.adjustMix(rows,0,63)));
 }
 const rows=prefs.view(db,account).mixRows;
 const saved=prefs.saveMix(db,account,nav.adjustMix(rows,0,80),0);
 assert.equal(R.buildModel(db,account).tasteProfile.mixSettings[0].percent,80);
 assert.equal(prefs.saveMix(db,account,null,saved.revision).mix,undefined);
 assert.equal(R.buildModel(db,account).tasteProfile.mixSettings[0].percent,50);
});
test('incremental imports refresh evidence without reviving old albums or likes',t=>{
 const {db,tag}=setup(t,snapshot);tag(1,'pagode');tag(2,'Kpop');
 const lib=require('../backend/library.cjs');
 for(const ids of [snapshot.likedIds,[liked[0].id]]){
  const plan=lib.plan(db,{user,tracks:liked,likedIds:ids,playlists:[]});
  db.finishSync(plan.syncId);
  assert.equal(R.buildModel(db,account).taste.size,ids.length===1?1:2);
 }
});
test('the portable extension loads in both locales without a private connection',()=>{
 const vm=require('node:vm'),source=require('../installer/start.cjs').buildTemplate();
 const marker='// Portable builds';
 assert.ok(source.includes(marker));
 for(const [language,tab,group] of [['pt-BR','Descobrir','Música brasileira'],['en-US','Discover','Brazilian music'],['ja-JP','Discover','Brazilian music']]){
   const context={navigator:{language},setInterval:()=>0,URL,TextEncoder,Intl};
   vm.runInNewContext(source.replace(marker,'globalThis.check={html:REALWAVE_HTML(),render:REALWAVE_HTML,nav:RealWaveGenres,connection:REALWAVE_DATA_CONNECTION,translate:rwText};'+marker),context);
   const {html,nav,connection,translate}=context.check;
   assert.ok(html.includes('>'+tab+'<'));
   assert.equal(nav.family('pagode'),group);
   assert.equal(connection,null);
   for(const [mode,caption] of [['pt','Descobrir'],['en','Discover'],['auto',tab]]){
     translate.select(mode);
     assert.ok(context.check.render().includes('>'+caption+'<'));
   }
   assert.equal(translate('Your discovery mix'),language==='pt-BR'?'Seu mix de descobertas':'Your discovery mix');
   assert.match(require('../backend/curator-prompts.cjs').instructions('review',language),new RegExp('in '+(language==='pt-BR'?'Brazilian Portuguese':'English')));
 }
});
test('local picks remain visible before AI review and returned IDs are restricted to eligible candidates',t=>{
 const {db,tag}=setup(t,snapshot);
 tag(1,'pagode');tag(2,'K-pop');const match=tag(3,'pagode');const stranger=tag(4,'jazz');
 const C=require('../backend/curator-v11.cjs');
 const curator=new C.Curator(db,{status:()=>({configured:false})},{settings:()=>({})});
 curator.stop();
 const feed=curator.feed(account);
 assert.equal(feed.weeklyMix[0].id,match);
 assert.equal(db.get('SELECT COUNT(*) n FROM curator_tasks').n,0);
 assert.throws(()=>curator.profileTask(account,true));
 const output=C.validate('weeklyMix',{picks:[{id:stranger},{id:match},{id:match}]},{candidates:feed.weeklyMix});
 assert.deepEqual(output.picks.map(p=>p.id),[match]);
});

test('the support dialog bundles both donation codes, works in both languages and restores focus',()=>{
 const vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
 const bundle=require('../installer/start.cjs').buildTemplate();
 const assets=JSON.parse(bundle.match(/const REALWAVE_DONATIONS=(.*);/)[1]);
 for(const [id,file,mime] of [['pix','livepix.svg','svg+xml'],['paypal','paypal.png','png']]){
   const bytes=fs.readFileSync(path.join(__dirname,'../spicetify/assets',file));
   assert.equal(assets[id],'data:image/'+mime+';base64,'+bytes.toString('base64'));
 }
 const view=bundle.slice(bundle.indexOf('function rwSupportBar()'),bundle.indexOf('settings=()=>{setTimeout(()=>{rwReadProfile();'));
 for(const [locale,title] of [['pt-BR','Ajude a manter o projeto'],['en-US','Help keep the project going']]){
   let closed,html='',focus=false;
   const attrs=new Map();
   const dialog={setAttribute:(k,v)=>attrs.set(k,v),removeAttribute:k=>attrs.delete(k),addEventListener:(k,fn)=>{if(k==='close')closed=fn;}};
   const ctx={$:()=>dialog,E:s=>s,rwText:require('../lib/language.cjs').forLocale(locale),REALWAVE_DONATIONS:assets,modal:value=>{html=value;}};
   vm.runInNewContext(view,ctx);
   const bar=ctx.rwSupportBar();
   assert.ok(bar.includes(title)&&bar.includes('data-action="rwDonate"'));
   assert.equal(bar.match(/<button/g).length,1);
   assert.ok(!bar.includes('<img'));
   ctx.rwDonate({isConnected:true,focus:()=>{focus=true;}});
   assert.ok(html.includes(title));
   assert.equal(attrs.get('aria-labelledby'),'rwDonateTitle');
   assert.equal(html.match(/<img /g).length,2);
   assert.ok(html.includes(assets.pix)&&html.includes(assets.paypal));
   assert.deepEqual([...html.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),['https://livepix.gg/augustocipriano','https://www.paypal.com/qrcodes/p2pqrc/LKWGQKFEC5P4W']);
   assert.doesNotMatch(html,/<iframe|<script|src="https?:/i);
   closed();
   assert.equal(attrs.size,0);
   assert.equal(focus,true);
 }
});

test('manual controls share one cap, with room for other supported styles',()=>{
 const {select}=require('../backend/selection.cjs');
 const make=(genre,n=12)=>Array.from({length:n},(_,i)=>({id:genre+i,genres:[genre]}));
 const mix=[{name:'pagode',percent:100}],sub=make('pagode'),ref=make('soul').map(a=>({...a,referenceScores:{soul:.8}})),other=make('k pop');
 const counts=picks=>['reference','subgenre','listening'].map(source=>picks.filter(a=>a.recommendationSource===source).length);
 const all=[...sub,...ref,...other];
 const both=select(all,{mix,references:true},10);
 assert.deepEqual(counts(both),[3,3,4]);
 assert.ok(both.filter(a=>a.recommendationSource==='listening').every(a=>a.genres.includes('k pop')));
 assert.deepEqual(counts(select(all,{mix},12)),[0,7,5]);
 assert.deepEqual(counts(select(all,{references:true},10)),[6,0,4]);
 assert.deepEqual(counts(select([...sub,...other],{mix,references:true},10)),[0,6,4]);
 assert.deepEqual(counts(select([sub[0],...other],{mix},10)),[0,1,9]);
 assert.deepEqual(select(all,{},10),all.slice(0,10));
 for(let size=1;size<=all.length;size++){
   const picks=select(all,{mix,references:true},size);
   assert.equal(picks.length,size);assert.equal(new Set(picks.map(a=>a.id)).size,size);
   assert.ok(picks.filter(a=>a.recommendationSource!=='listening').length<=size*.6);
 }
 const manualOnly=sub.map(a=>({...a,automaticEligible:false}));
 assert.equal(select(manualOnly,{mix},10).length,0);
 assert.deepEqual(counts(select([...manualOnly,other[0],other[1]],{mix},10)),[0,3,2]);
});

test('subgenre settings leave five of twelve discovery slots for listening',t=>{
 const {db,tag}=setup(t,snapshot);
 tag(1,'pagode');tag(2,'k-pop');
 for(let i=10;i<40;i++)tag(i,i<25?'pagode':'k-pop');
 db.run('INSERT INTO taste_preferences VALUES(?,?,?,?)','manual',account,JSON.stringify({referenceArtistIds:[],mixVersion:2,mix:[{name:'pagode',percent:100}]}),Date.now());
 const {weeklyMix}=R.generate(db,account);
 assert.equal(weeklyMix.length,12);
 assert.equal(weeklyMix.filter(a=>a.recommendationSource==='subgenre').length,7);
 assert.equal(weeklyMix.filter(a=>a.genres.some(g=>nav.styleKey(g)==='k pop')).length,5);
});

test('personal feedback credits only subsequent plays, follows and active saves on the same account',t=>{
 const {db,tag}=setup(t,snapshot),now=Date.now(),at=now-2*R.DAY;
 tag(1,'pagode');tag(2,'k-pop');const id=tag(3,'pagode');tag(4,'k-pop');
 const remember=require('../backend/curation.cjs').remember;
 const rec=n=>({...artist(n),spotify_id:artist(n).id});
 for(const section of ['weeklyMix','newArtists'])remember(db,account,'batch',section,[rec(3),rec(4)],'artist',at);
 const play=(n,when,ms,accountId=account)=>db.history({accountId,trackId:artist(100+n).id,artists:[artist(n)],startedAt:when,listenedMs:ms});
 play(3,at-1,60000);play(4,at+100,29999);play(4,at+200,60000,'other');
 const report=()=>R.buildModel(db,account,now).tasteProfile.diagnostics.feedback;
 assert.equal(report().played,0);
 play(3,at+100,30000);play(3,at+50000,60000);
 db.run('INSERT INTO followed_events VALUES(?,?,?,?,?)','follow',account,id,1,at+300);
 const save=(key,n,status='planned')=>db.run('INSERT INTO listening_items VALUES(?,?,?,?,?,?,?,?)',key,n,account,'recommendations',JSON.stringify({type:'track',id:artist(100+n).id,artistId:artist(n).id}),status,'',at+400);
 save('saved',3);save('edit',3);save('discarded',4);save('archived',4,'archived');
 const stats=report();
 assert.deepEqual([stats.suggestions,stats.played,stats.followed,stats.saved,stats.listenLater],[2,1,1,1,1]);
 assert.ok(stats.influence>0&&stats.influence<=.25);
 assert.equal(R.buildModel(db,'other',now).tasteProfile.diagnostics.feedback.suggestions,0);
 assert.equal(R.buildModel(db,account,now+91*R.DAY).tasteProfile.diagnostics.feedback.influence,0);
});

test('background taste reuse expires and invalidates on saves and changes of account',t=>{
 const {db,tag}=setup(t,snapshot);tag(1,'pagode');tag(2,'kpop');
 db.reuseModels=true;const now=Date.now(),model=R.buildModel(db,account,now);
 assert.equal(R.buildModel(db,account,now+100),model);
 db.run('INSERT INTO listening_items VALUES(?,?,?,?,?,?,?,?)','save',1,account,'recommendations',
    JSON.stringify({type:'track',id:artist(101).id,artistId:artist(1).id}),'planned','',now+200);
 const updated=R.buildModel(db,account,now+300);
 assert.notEqual(updated,model);
 assert.notEqual(R.buildModel(db,account,now+91000),updated);
 assert.equal(R.buildModel(db,'other',now+91001).taste.size,0);
});
