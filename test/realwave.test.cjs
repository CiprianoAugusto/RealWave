'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const {Database}=require('../backend/database.cjs'),lib=require('../backend/library.cjs');
const {Worker}=require('../backend/worker.cjs'),{Providers}=require('../backend/providers.cjs');
const {Curator}=require('../backend/curator-v11.cjs'),{GraphService}=require('../backend/graph-service.cjs');
const {Service}=require('../lib/service.cjs'),{createBridge}=require('../spicetify/src/native.cjs');
const {rotate,rotation,DAY}=require('../backend/recommend.cjs');
const {remember,following}=require('../backend/curation.cjs');
const Client=require('node:vm').runInNewContext(require('node:fs').readFileSync(path.join(__dirname,'../spicetify/src/data-client.js'),'utf8')+'\nRealWaveDataClient',{Date,rwText:require('../lib/language.cjs'),RealWaveViewCache:{append:async()=>{}}});
const user={id:'a'},artist=n=>({id:String(n).padStart(22,'0'),name:'Artista '+n,followed:true});
function setup(t){
 const db=new Database(':memory:');t.after(()=>db.close());
 for(const id of ['a','b'])db.finishSync(db.startSync({user:{id},artists:[artist(1)]}).syncId);
 return db;
}
test('follow state, refollows and separate accounts',t=>{
 const db=setup(t),sync=artists=>lib.reconcile(db,{accountId:'a',artists,total:artists.length});
 const original=db.overlayRevision('a');
 assert.equal(sync([artist(2)]).changed,2);assert.notEqual(db.overlayRevision('a'),original);
 assert.equal(sync([artist(2)]).changed,0);
 assert.deepEqual(db.followedArtists('a').map(a=>a.name),[artist(2).name]);
 assert.equal(db.overlay('a')[artist(1).id].followed,false);
 assert.equal(db.overlay('b')[artist(1).id].followed,true);
 assert.throws(()=>sync([artist(2),artist(2)]));
 following(db,'a',artist(1),true);
 assert.equal(db.stats('a').followed,2);
 assert.equal(db.get('SELECT count(*) n FROM followed_events').n,3);
});
test('pending imports preserve the last complete version and can resume',t=>{
 const db=setup(t),snapshot={user,artists:[artist(3)],tracks:[],playlists:[{id:'p',name:'Lista'}]};
 const before=db.activeSync('a').id,session=lib.plan(db,snapshot);
 assert.equal(db.activeSync('a').id,before);
 assert.equal(lib.plan(db,snapshot).syncId,session.syncId);
 assert.throws(()=>lib.finish(db,session.syncId));
 db.importPlaylist(session.syncId,snapshot.playlists[0],[]);
 lib.finish(db,session.syncId);
 assert.equal(db.activeSync('a').id,session.syncId);
 assert.equal(db.followedArtists('a')[0].name,artist(3).name);
});
test('native pages reject partial data and account mismatches',async t=>{
 let partial=false,account='a';
 const calls=[],sp={Platform:{UserAPI:{getUser:()=>({id:account})},LibraryAPI:{
   getContentsPrimaryFilterId:()=>2,getContents:({offset})=>{
     calls.push(offset);return {offset,totalItemCount:3,items:(offset?(partial?[]:[4]):[2,3]).map(n=>({...artist(n),uri:'spotify:artist:'+artist(n).id}))};
   }
 }}};
 const bridge=createBridge(sp,{Service,seed:{user,artists:{[artist(1).id]:artist(1)}}});t.after(()=>bridge.destroy());
 const check=()=>bridge.call('readFollowed',{accountId:'a'});partial=true;assert.equal((await check()).ok,false);
 assert.equal(bridge.service.d.artists[artist(1).id].followed,true);
 partial=false;assert.equal((await check()).value.total,3);assert.deepEqual(calls,[0,2,0,2]);
 account='b';assert.equal((await check()).ok,false);
 assert.equal(bridge.service.d.artists[artist(1).id].followed,false);
});
test('library scans continue during an AI pause and coalesce concurrent calls',async()=>{
 let reads=0,scans=0;
 const client=new Client({}, {call:async()=>{reads++;return {ok:true,value:{}};}});
 Object.assign(client,{accountId:'a',status:{online:true,settings:{}},libraryStatus:{checkedAt:Date.now()},request:async()=>({}),sync:async()=>{scans++;}});
 await Promise.all([client.checkLibrary(),client.checkLibrary()]);assert.equal(reads,1);
 client.lastFollowCheck-=601000;await client.checkLibrary();assert.equal(reads,2);
 client.libraryStatus.checkedAt-=7*3600000;client.status.settings.activityPaused=true;
 await client.checkLibrary();assert.equal(scans,1);
 client.status.settings.activityPaused=false;await client.checkLibrary();assert.equal(scans,2);
});
test('local refresh and late review do not block the next cycle',t=>{
 const db=setup(t);let now=Date.now(),configured=false;
 const curator=new Curator(db,{status:()=>({configured,musicAccountId:'a',webSearch:false})},{now:()=>now,settings:()=>({cadenceDays:3})});
 curator.stop();
 const first=curator.feed('a');assert.equal(curator.feed('a').id,first.id);
 now+=1000;const manual=curator.feed('a',{force:true});assert.notEqual(first.id,manual.id);
 configured=true;now+=1000;const interim=curator.feed('a',{force:true});
 assert.ok(interim.curationPending);assert.notEqual(interim.id,manual.id);
 assert.equal(curator.feed('a').id,interim.id);
 const cycle=curator.activeCycle('a').id;
 now+=4*DAY;const next=curator.feed('a');assert.notEqual(next.id,interim.id);
 assert.equal(db.get('select count(*) n from curator_cycle_events where cycle_id=?',cycle).n,1);
 for(const t of db.all('SELECT id FROM curator_tasks WHERE cycle_id=?',curator.activeCycle('a').id))curator.event(t.id,'complete');
 curator.publishReady('a');const published=curator.feed('a');assert.equal(published.id,curator.publicationId('a'));
 configured=false;now+=4*DAY;assert.notEqual(curator.feed('a').id,published.id);
});
test('rotation favors fresh results without excluding scarce candidates',t=>{
 const db=setup(t),items=Array.from({length:40},(_,i)=>({...artist(i),spotify_id:artist(i).id})),now=Date.now();
 remember(db,'a','first','weeklyMix',items.slice(0,12),'artist',now-1000);
 const result=rotate(items,rotation(db,'a',now));
 assert.equal(result.length,40);assert.deepEqual(result.slice(0,12),items.slice(12,24));
 assert.deepEqual(rotate(items,rotation(db,'b',now)),items);
});
test('map queries are shared and invalidated on changes',async t=>{
 const db=setup(t);let calls=0;
 const graph=new GraphService(db,{compute:async()=>({nodes:[],count:++calls})});
 const a=graph.request('a');assert.equal(a.jobId,graph.request('a').jobId);
 await graph.tick();assert.equal(graph.status('a',a.jobId).status,'complete');
 assert.ok(graph.request('a').cached);assert.throws(()=>graph.status('b',a.jobId));
 following(db,'a',artist(2),true);assert.ok(graph.request('a').pending);
 await graph.tick();assert.equal(calls,2);
});
test('duplicate jobs retain rows and priorities',t=>{
 const db=setup(t),w=new Worker(db,{settings:()=>({})});
 for(const n of [1,2,3])db.run("INSERT INTO jobs(id,dedupe_key,source,kind,entity_id,payload,status,priority,run_after,created_at) VALUES(?,?,'listenbrainz','artist','a','{}','pending',?,0,0)",String(n),String(n),n);
 w.consolidate();db.enqueue('listenbrainz','artist','a',{},0);
 assert.equal(db.get('SELECT count(*) n FROM jobs').n,3);
 assert.equal(db.get("SELECT count(*) n FROM jobs WHERE status='pending'").n,1);
 assert.equal(db.get("SELECT priority FROM jobs WHERE status='pending'").priority,0);
});
test('a source outage pauses only its queue and preserves retry state',async t=>{
 const db=setup(t),now=Date.now(),p=new Providers(db,{now:()=>now,fetcher:async()=>({ok:false,status:403})});
 db.enqueue('musicbrainz','genre','jazz');
 await new Worker(db,p,{now:()=>now}).run(db.get("SELECT * FROM jobs WHERE source='musicbrainz'"));
 const job=db.get("SELECT * FROM jobs WHERE source='musicbrainz'");
 assert.equal(job.status,'retry');assert.equal(job.attempts,0);assert.equal(job.run_after,now+DAY);
 assert.equal(db.get("SELECT pause_until FROM provider_state WHERE source='musicbrainz'").pause_until,now+DAY);
});
test('retired sources keep records and make no requests',t=>{
 const db=setup(t);db.enqueue('old','artist','a');
 new Worker(db,{}).consolidate();
 assert.equal(db.get('SELECT status FROM jobs').status,'retired');
});
test('ListenBrainz checks audience and similarity IDs',async t=>{
 const db=setup(t),mbid='b7ffd2af-418f-4be2-bdd1-22f8b48613da',other='a74b1b7f-71a5-4011-9441-d0b5e4122711';
 const a=db.ensureArtist({...artist(1),mbid}),p=new Providers(db,{fetcher:async(url,opt)=>{
   assert.equal(opt.method,'POST');assert.match(opt.body,new RegExp(mbid));assert.ok(!opt.headers.Authorization);
   return {ok:true,json:async()=>url.host.startsWith('labs.')?[
    {reference_mbid:other,artist_mbid:mbid,name:'Incorreto',score:8},
    {reference_mbid:mbid,artist_mbid:other,name:'Destino',score:6}
   ]:[{artist_mbid:other,total_user_count:3},{artist_mbid:mbid,total_user_count:122,total_listen_count:456}]};
 }});
 await p.audience(a);await p.similar(a);
 assert.equal(db.get('SELECT listeners FROM artists WHERE id=?',a.id).listeners,122);
 assert.equal(db.get('SELECT count(*) n FROM similarities').n,1);
 assert.equal(db.get('SELECT target_id FROM similarities').target_id,'musicbrainz:'+other);
});
test('concurrent refreshes save only one selection',async t=>{
 const db=setup(t);let calls=0;
 const curator=new Curator(db,{status:()=>({configured:true,musicAccountId:'a'})},{
   settings:()=>({cadenceDays:3}),
   prepareRun:async(account,opts)=>{
     calls++;
     return require('../backend/recommend.cjs').generate(db,account,{...opts,force:true,persist:false});
   }
 });
 const [one,two]=await Promise.all([curator.prepare('a',true),curator.prepare('a',true)]);
 assert.equal(one.id,two.id);assert.equal(calls,1);
 const f=curator.feed('a',{force:true,prepared:one});curator.stop();
 assert.equal(f.id,one.id);assert.ok(f.curationPending);
 assert.equal(db.get('SELECT COUNT(*) n FROM recommendation_runs').n,1);
 assert.equal(db.get('SELECT COUNT(*) n FROM curator_cycles').n,1);
});
test('an older response cannot replace a newer manual refresh',async()=>{
 const client=new Client({},{});client.accountId='a';
 let finish;
 client.request=async path=>path.endsWith('/refresh')?{id:'nova'}:new Promise(resolve=>{finish=resolve;});
 const earlier=client.discover();await client.discover(true);
 finish({id:'anterior'});await earlier;
 assert.equal(client.feed.id,'nova');
});
test('history preserves origin and avoids duplicate entries',t=>{
 const db=setup(t),now=Date.now(),history=require('../backend/curation.cjs').history;
 for(const batch of ['ed1','ed1:patch'])remember(db,'a',batch,'weeklyMix',[artist(1),artist(2)],'artist',now);
 remember(db,'a','ed1','newArtists',[artist(1)],'artist',now);
 const page=history(db,'a',{limit:2});
 assert.equal(page.total,3);
 remember(db,'a','ed2','weeklyMix',[artist(3)],'artist',now+1);
 const next=history(db,'a',{through:page.through,offset:2});
 assert.equal(next.items.length,1);
 assert.ok(!page.items.some(a=>a.id===next.items[0].id));
 assert.equal(history(db,'a').total,4);
 assert.equal(db.get('select count(*) n from recommendation_exposures').n,6);
});
test('library batches are rebuilt and unchanged content reused',async()=>{
 const store=require('node:vm').runInNewContext(require('node:fs').readFileSync(path.join(__dirname,'../spicetify/src/storage.js'),'utf8')+'\nRealWaveStorage',{crypto,TextEncoder,rwText:require('../lib/language.cjs')});
 const sample={data:{artists:{},tracks:{},playlists:[],user},cache:[{key:'uma entrada',value:42}]};
 for(let i=0;i<600;i++)sample.data.artists[i]=artist(i);
 const parts=await store.blocks(sample);
 assert.deepEqual(structuredClone(store.restore(parts)),sample);
 sample.data.artists[100]=artist(900);
 const other=await store.blocks(sample);
 assert.equal(other.filter((p,i)=>p.id!==parts[i].id).length,1);
 assert.deepEqual(structuredClone(store.restore(other)),sample);
});
test('old profiles cannot alter Spotify follows at startup',()=>{
 const one=artist(1),two={...artist(2),followed:false};
 const restored={data:{user,artists:{[one.id]:one,[two.id]:two}},cache:[one,two].map(a=>({key:'GET /artists/'+a.id,value:{...a,images:[],followed:!a.followed},at:1,expires:2}))};
 const bridge=createBridge({Platform:{}},{Service,restored});
 assert.equal(bridge.service.d.artists[one.id].followed,true);
 assert.equal(bridge.service.d.artists[two.id].followed,false);
 bridge.destroy();
});

const nav=require('../lib/genre-navigation.cjs'),plan=require('../lib/listening-plan.cjs'),week=require('../backend/weekly-listening.cjs'),list=require('../backend/listening-library.cjs');
test('local periods handle month and year boundaries',t=>{
 const db=setup(t),heard=require('../backend/insights.cjs').heard,now=+new Date(2026,0,3,11);
 for(const [i,d] of [3,1,-3,-4].entries())db.history({accountId:'a',trackId:'t'+i,artists:[artist(1)],startedAt:+new Date(2026,0,d,9),listenedMs:60000});
 assert.equal(heard(db,'a','today',now).minutes,1);
 assert.equal(heard(db,'a','week',now).minutes,3);
 assert.equal(heard(db,'a','month',now).minutes,2);
});
const prefs=require('../backend/preferences.cjs');
const styles=['metalcore','nu metal','alternative metal','hardcore','jazz fusion','post hardcore','indie folk','rapcore','vocal jazz','conscious hip hop','heavy metal','progressive metal','neo soul','death metal','grindcore','alternative rock','deathcore','underground hip hop','j rock','electropop','indie pop'];
function tagArtist(db,n,tags){
 const a=db.ensureArtist(artist(n));
 db.run('INSERT INTO artist_overrides VALUES(?,?,?,?,?)','tag'+n,'a',a.id,JSON.stringify(tags),Date.now());
 return a.id;
}
function heardStyles(db,n=5){
 const now=Date.now();
 for(let i=0;i<n;i++){
   tagArtist(db,i+2,[styles[i]]);
   db.history({accountId:'a',trackId:'track'+i,artists:[artist(i+2)],startedAt:now-3600000,listenedMs:300000-10000*i});
 }
 return prefs.view(db,'a');
}
test('subgenre controls use real plays from the correct account',t=>{
 const db=setup(t);
 tagArtist(db,1,['synthpop','pop']);
 assert.deepEqual(prefs.view(db,'a').mixOptions,[]);
 assert.deepEqual(heardStyles(db,4).mixRows.map(r=>r.name),styles.slice(0,4));
 for(const [n,days,ms,tags] of [[51,95,600000,['samba']],[52,1,29000,['blues']],[53,2,600000,['pop','rock','instrumental']]]){
   tagArtist(db,n,tags);
   db.history({accountId:'a',trackId:'ignored'+n,artists:[artist(n)],startedAt:Date.now()-days*DAY,listenedMs:ms});
 }
 assert.deepEqual(prefs.view(db,'a').mixOptions,styles.slice(0,4));
 assert.deepEqual(prefs.view(db,'b').mixOptions,[]);
});
test('split credit, recency, per-track caps and legacy preferences',t=>{
 const db=setup(t),now=Date.now();
 tagArtist(db,10,['metal','metal alternativo']);tagArtist(db,11,['jazz fusion']);
 db.run('INSERT INTO taste_preferences VALUES(?,?,?,?)','old','a',JSON.stringify({genres:['synthpop'],mix:['Pop','Jazz','Metal','Rock','Folk'].map(name=>({name,percent:20}))}),now);
 assert.equal(prefs.read(db,'a').mix,undefined);
 for(let i=0;i<3;i++)db.history({accountId:'a',trackId:'loop',artists:[artist(10),artist(11)],startedAt:now-3600000,listenedMs:600000});
 db.history({accountId:'a',trackId:'old',artists:[artist(10)],startedAt:now-89*DAY,listenedMs:500000});
 db.history({accountId:'a',trackId:'recent',artists:[artist(11)],startedAt:now-2*DAY,listenedMs:200000});
 const state=prefs.view(db,'a');
 assert.deepEqual(state.mixOptions,['jazz fusion','alternative metal']);
 assert.deepEqual(state.listeningMinutes,{'alternative metal':13,'jazz fusion':8});
 assert.equal(db.get('SELECT COUNT(*) n FROM taste_preferences').n,1);
});
test('five distinct styles with proportional redistribution and exact rounding',()=>{
 const rows=nav.mixFor(styles.map(g=>[g,1]));
 assert.deepEqual(rows.map(r=>r.name),styles.slice(0,5));
 assert.deepEqual(nav.adjustMix(rows,1,40).map(r=>r.percent),[15,40,15,15,15]);
 assert.deepEqual(nav.adjustMix(nav.adjustMix(rows,1,100),1,40).map(r=>r.percent),[15,40,15,15,15]);
 let draft=rows;
 for(let n=0;n<=100;n++){draft=nav.adjustMix(draft,n%5,n);assert.ok(nav.validMix(draft));assert.equal(draft[n%5].percent,n);}
});
test('saved weights survive reference changes and guide selection',t=>{
 const db=setup(t),mix=nav.adjustMix(heardStyles(db).mixRows,2,40);
 assert.throws(()=>prefs.saveMix(db,'a',mix.slice(1),0));
 assert.throws(()=>prefs.saveMix(db,'a',[{name:'samba',percent:15},...mix.slice(1)],0));
 const saved=prefs.saveMix(db,'a',mix,0);prefs.save(db,'a',{revision:saved.revision,referenceArtistIds:[artist(1).id]});
 assert.deepEqual(prefs.read(db,'a').mix,mix);assert.equal(prefs.read(db,'b').mix,undefined);
 const pool=mix.flatMap(r=>Array.from({length:30},(_,i)=>({genres:[r.name],i}))),out=nav.distribute(pool,mix,20);
 assert.deepEqual(mix.map(r=>out.filter(a=>a.genres[0]===r.name).length),[3,3,8,3,3]);
 assert.equal(nav.distribute(pool,nav.adjustMix(mix,2,100),20).filter(a=>a.genres[0]!=='alternative metal').length,0);
 assert.equal(nav.distribute(pool.slice(0,2),mix,20).length,2);
});
test('profile stays independent of the current edition and refreshes manually',t=>{
 const db=setup(t),c=new Curator(db,{status:()=>({configured:true,musicAccountId:'a'})},{settings:()=>({})});c.stop();
 const id=c.queue('a','profile','','old',0);c.event(id,'complete');
 db.run('INSERT INTO curator_results VALUES(?,?,?,?,?,?)',id,'a','profile','',1,JSON.stringify({profile:'Texto salvo'}));
 db.run('INSERT INTO curator_cycle_events(cycle_id,at,reason) VALUES(?,?,?)','old',2,'expirou');
 assert.equal(c.profileTask('a'),null);assert.equal(c.status('a').profile.profile,'Texto salvo');
 const next=c.profileTask('a',true);assert.notEqual(next,id);assert.equal(c.profileTask('a',true),next);
 assert.equal(c.status('a').profile.profile,'Texto salvo');assert.equal(c.status('b').profile,null);
});
test('album classification handles ambiguous titles, languages and metadata',()=>{
 for(const name of ['Live','Live at the Apollo','Live in Rio','Live 1998','Concerto (Ao Vivo)','En Vivo','En directo','MTV Unplugged','In Concert','X - Live','Dal vivo'])assert.equal(plan.isLive({name}),true,name);
 for(const name of ['Live Forever','Live and Let Die','Long Live Rock','Olive','Alive'])assert.equal(plan.isLive({name}),false,name);
 assert.ok(plan.isLive({name:'Sol',secondary_types:'["Live"]'}));
});
test('filtering goals preserves catalog and progress',t=>{
 const db=setup(t),album=n=>({...artist(n),release_date:'2020',name:n===1?'Estúdio':'Show (Ao Vivo)',total_tracks:1,tracks:[{...artist(n+10),duration_ms:60000}]});
 lib.preferences(db,'a',{showLiveAlbums:true});lib.preferences(db,'a',{heardPeriod:'month'});
 const {id}=list.saveTarget(db,{accountId:'a',kind:'discography',entity:artist(1),albums:[album(1),album(2)]});
 assert.equal(list.detail(db,'a',id).albums,2);
 lib.preferences(db,'a',{showLiveAlbums:false});
 db.history({accountId:'a',trackId:artist(11).id,artists:[artist(1)],startedAt:Date.now(),listenedMs:60000});
 const target=list.detail(db,'a',id);assert.equal(target.albums,1);assert.equal(target.complete,true);
 assert.equal(list.library(db,'a').items.length,0);assert.equal(lib.preferences(db,'a').heardPeriod,'month');
 lib.preferences(db,'a',{showLiveAlbums:true});
 const restored=list.library(db,'a').items[0].target;assert.equal(restored.total,2);assert.equal(restored.current,1);
});
test('live releases can be added without losing the original week',t=>{
 const db=setup(t),albums=[1,2].map(n=>({...artist(n),release_date:'2021',name:n===1?'Estúdio':'Show (Ao Vivo)',total_tracks:1,tracks:[{...artist(n+10),duration_ms:60000}]}));
 const body={accountId:'a',kind:'discography',entity:artist(1),albums};
 const old=list.saveTarget(db,body),first=list.detail(db,'a',old.id);assert.equal(first.albums,1);
 lib.preferences(db,'a',{showLiveAlbums:true});assert.ok(list.detail(db,'a',old.id).needsCatalog);
 const next=list.saveTarget(db,{...body,itemId:old.itemId});
 assert.equal(list.detail(db,'a',next.id).albums,2);assert.equal(list.detail(db,'a',next.id).weekStart,first.weekStart);
 assert.equal(week.detail(db,'a',old.id).albums,1);
});

test('mix replenishes artists reserved for narrower sections',()=>{
 const pool=Array.from({length:40},(_,i)=>({...artist(i+1),followed:false,spotify_id:artist(i+1).id,genres:['rock']}));
 const sections=require('../backend/recommend.cjs').chooseSections({newArtists:pool.slice(0,12),outsideMainstream:pool.slice(0,24),weeklyMix:pool},null);
 const ids=Object.values(sections).flat().map(a=>a.spotify_id);
 assert.equal(ids.length,36);assert.equal(new Set(ids).size,36);
});
test('service persists a mix, refreshes and rejects stale revisions',async t=>{
 const db=setup(t),token='local-test',server=require('../backend/server.cjs').createServer({db,connection:{token},settings:()=>({cadenceDays:3})});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const req=(path,data)=>new Promise((resolve,reject)=>{
   const r=require('node:http').request({hostname:'127.0.0.1',port:server.address().port,path:'/v1/'+path+'?accountId=a',method:data?'POST':'GET',headers:{'X-RealWave-Token':token,'Content-Type':'application/json'}},res=>{
     let s='';res.on('data',chunk=>s+=chunk);res.on('end',()=>resolve({code:res.statusCode,value:JSON.parse(s)}));
   });r.on('error',reject);r.end(data?JSON.stringify({accountId:'a',...data}):undefined);
 });
 heardStyles(db,styles.length);
 const state=(await req('taste')).value;
 assert.deepEqual(state.mixOptions,styles.slice(0,20));
 const body={mix:nav.replaceGenre(nav.adjustMix(state.mixRows,2,40),1,'vocal jazz',state.mixOptions),revision:state.revision};
 const response=await req('taste/mix',body);assert.equal(response.code,200,response.value.error);
 assert.deepEqual((await req('taste')).value.mixRows,body.mix);
 assert.equal((await req('taste/mix',body)).code,400);
 assert.deepEqual(JSON.parse(db.get('SELECT payload FROM recommendation_runs').payload).mixSettings,body.mix);
 const revision=(await req('taste')).value.revision;
 const refs=Array.from({length:6},(_,i)=>artist(100+i));
 assert.equal((await req('taste',{revision,references:refs})).code,400);
 assert.equal(db.artist(refs[0].id),null);
 assert.equal((await req('taste',{revision,references:[refs[0],refs[0]]})).code,400);
 const saved=await req('taste',{revision,references:refs.slice(0,5)});
 assert.equal(saved.code,200,saved.value.error);assert.equal(saved.value.references.length,5);
 assert.deepEqual(saved.value.mix,body.mix);
 assert.equal((await req('taste',{revision,references:[]})).code,400);
 const a=artist(1),track={id:artist(99).id,name:'Faixa de teste'};
 assert.equal((await req('observe',{artist:{...a,_nativeVerified:true},topTracks:[track]})).code,200);
 assert.equal(db.get('SELECT popularity_rank FROM tracks WHERE spotify_id=?',track.id).popularity_rank,1);
});

test('short pauses preserve queue fairness',async t=>{
 const db=setup(t);let now=Date.now();
 const provider=new Providers(db,{now:()=>now,fetcher:async()=>({status:503,headers:{get:()=> '1'}})});
 const worker=new Worker(db,provider,{now:()=>now});
 db.enqueue('musicbrainz','genre','rock',{},1);db.enqueue('musicbrainz','genre','jazz',{},2);
 await worker.run(db.get("SELECT * FROM jobs WHERE entity_id='rock'"));
 const pause=db.get("SELECT pause_until FROM provider_state WHERE source='musicbrainz'").pause_until;
 assert.ok(pause>=now+2000);
 const failed=db.get("SELECT * FROM jobs WHERE entity_id='rock'");
 assert.equal(failed.attempts,0);assert.ok(failed.run_after>pause);
 now=pause+1;let next;
 worker.run=job=>{next=job.entity_id;};
 await worker.tick();assert.equal(next,'jazz');
});

test('playback queue contains tracks only from selected albums',async t=>{
 let queued=[];
 const bridge=createBridge({Platform:{PlayerAPI:{play:async ctx=>{queued=ctx.pages.flatMap(p=>p.items.map(i=>i.uri));}}}},{Service,seed:{user}});
 t.after(()=>bridge.destroy());
 const albums=[1,2].map(n=>({...artist(n),name:n===1?'Show (Live)':'Estúdio',release_date:'2020',total_tracks:1,tracks:[{...artist(n+10),duration_ms:60000}]}));
 for(const showLiveAlbums of [false,true]){
   const result=await bridge.call('playTarget',{targetId:'t',kind:'discography',albums,showLiveAlbums});
   assert.equal(result.ok,true,result.error);
   assert.equal(queued.length,showLiveAlbums?2:1);
   assert.equal(queued.includes('spotify:track:'+artist(11).id),showLiveAlbums);
 }
});

test('changing genres preserves weight and rejects duplicates',()=>{
 const weights=[...styles.map(g=>[g,1]),['metal alternativo',1]];
 const options=nav.mixOptions(weights);
 assert.equal(options[0],'alternative metal');assert.equal(options.length,20);
 assert.equal(options.length,new Set(options).size);assert.deepEqual(nav.mixOptions([]),[]);
 const rows=nav.adjustMix(nav.mixFor(weights),1,5),draft=nav.replaceGenre(rows,1,'vocal jazz',options);
 assert.equal(draft[1].percent,5);assert.equal(draft[1].name,'vocal jazz');
 assert.deepEqual(nav.mixFor([['electropop',100]],draft),draft);
 assert.equal(nav.replaceGenre(draft,1,'alternative metal',options),draft);
 assert.equal(nav.replaceGenre(draft,1,'Inválido',options),draft);
 assert.ok(nav.validMix(nav.adjustMix(draft,1,40)));
});
test('alternative metal reference occupies six in ten places while preserving other styles',t=>{
 const db=setup(t),state=heardStyles(db);
 const ref=tagArtist(db,61,['alternative metal','progressive metal']);
 const mix=nav.adjustMix(state.mixRows,2,60);
 const saved=prefs.saveMix(db,'a',mix,0);
 prefs.save(db,'a',{revision:saved.revision,referenceArtistIds:[ref]});
 const generic=[],close=[];
 for(let n=0;n<10;n++){
   generic.push(tagArtist(db,100+n,['alternative metal']));
   close.push(tagArtist(db,200+n,['metal alternativo','progressive metal']));
 }
 const model=require('../backend/recommend.cjs').buildModel(db,'a');
 assert.deepEqual(model.reference.references,[{name:'Artista 61',styles:['alternative metal']}]);
 assert.equal(model.reference.isReference(model.byId.get(ref)),true);
 const pool=[...generic,...close,...[2,3,5,6].map(n=>db.artist(artist(n).id).id)].map(id=>model.candidate(model.byId.get(id)));
 const picks=nav.distribute(pool,mix,10);
 assert.equal(picks.filter(a=>close.includes(a.id)).length,6);
 assert.equal(picks.filter(a=>generic.includes(a.id)).length,0);
 assert.equal(new Set(picks.map(a=>a.id)).size,10);
 assert.equal(picks.filter(a=>a.genres.includes('jazz fusion')).length,1);
 assert.deepEqual(nav.distribute(pool.map(artist=>({artist})),mix,10).map(a=>a.artist.id),picks.map(a=>a.id));
 const prior=model.taste;
 prefs.save(db,'a',{revision:prefs.read(db,'a').revision,referenceArtistIds:[]});
 assert.deepEqual(require('../backend/recommend.cjs').buildModel(db,'a').taste,prior);
});
test('multi-tag artists and identical names appear once',()=>{
 const mix=nav.adjustMix(nav.mixFor(styles.map(s=>[s,1])),2,60);
 const a={...artist(1),followed:false,spotify_id:artist(1).id,genres:['metalcore','alternative metal']};
 const b={...a,spotify_id:artist(2).id};
 assert.deepEqual(nav.distribute([a],mix,10),[a]);
 assert.equal(require('../backend/recommend.cjs').chooseSections({weeklyMix:[a,b]},mix).weeklyMix.length,1);
});
test('playlists reject duplicate tracks and stale instructions independently of the general cycle',t=>{
 const db=setup(t),R=require('../backend/curator-refinements.cjs');
 const c=new Curator(db,{status:()=>({configured:true,musicAccountId:'a',webSearch:false})},{settings:()=>({})});c.stop();
 const signature=pid=>require('../backend/playlist-intent.cjs').signature(db,'a',pid);
 const id=db.track({id:artist(82).id,source:'spotify',name:'Primeira',artist_name:'Um'});
 const other=db.track({id:artist(83).id,source:'spotify',name:'Segunda',artist_name:'Dois'});
 for(let i=0;i<14;i++)db.playlistHeader({id:'list'+i,name:'Lista '+i,owner:user},'a');
 const base=require('../backend/recommend.cjs').generate(db,'a');
 const local={playlist:{id:'list0'},tracks:[db.get('SELECT * FROM tracks WHERE id=?',other)],signature:signature('list0')};
 base.playlists=[local];
 const initial=c.feed('a',{prepared:base});
 assert.equal(initial.curationPending,true);assert.equal(initial.playlists[0].tracks[0].id,other);
 const revision=R.playlistRevision(db,'a');
 const publish=(pid,cycle,extra={})=>{
   const task=c.queue('a','playlist',pid,cycle);
   db.run('INSERT INTO curator_inputs VALUES(?,?)',task,JSON.stringify({candidates:[{id,genres:['jazz']}]}));
   const review={signature:signature(pid),reviewVersion:R.VERSION,picks:[{id},{id:other}],...extra};
   db.run('INSERT INTO curator_results VALUES(?,?,?,?,?,?)',task,'a','playlist',pid,Date.now(),JSON.stringify(review));
   c.event(task,'complete');
 };
 const cycle=c.activeCycle('a').id;
 for(let i=0;i<14;i++)publish('list'+i,cycle);
 assert.notEqual(R.playlistRevision(db,'a'),revision);
 const pending=c.feed('a');assert.equal(pending.id,initial.id);assert.equal(pending.playlists.length,14);
 assert.ok(pending.playlists.every(g=>g.reviewed&&g.tracks.length===1&&g.tracks[0].id===id));
 assert.equal(R.playlistGroups(db,'b').length,0);
 for(const task of db.all('SELECT id FROM curator_tasks WHERE cycle_id=?',cycle))c.event(task.id,'complete');
 c.publishReady('a');assert.equal(c.savedFeed('a').playlists.length,14);
 c.invalidate('a',undefined,base);assert.equal(c.feed('a').playlists.length,14);
 c.activity('a',{kind:'playlist_add',entityId:artist(82).id,contextId:'list1'});
 assert.equal(R.playlistGroups(db,'a',[],'list1').length,0);
 const brief=R.saveBrief(db,'a','list0','Apenas instrumentais');
 assert.equal(R.playlistGroups(db,'a',[local],'list0').length,0);
 publish('list0','other',{briefId:brief.id});
 assert.equal(R.playlistGroups(db,'a',[local],'list0').length,0);
 publish('list0','verified',{briefId:brief.id,evidenceVersion:'playlist-sources-1',independentlyReviewed:true});
 assert.equal(R.playlistGroups(db,'a',[],'list0').length,1);
 db.playlistHeader({id:'list0',name:'Outra ideia',owner:user},'a');
 assert.equal(R.playlistGroups(db,'a',[],'list0').length,0);
});

test('clean launch identifies account and imports nested tracks',async t=>{
 const id='A'.repeat(22),uri='spotify:track:'+id;
 let malformed=false,played,imported;
 const sp={Platform:{
   UserAPI:{getState:async()=>({currentUser:{username:'nova'}})},
   LibraryAPI:{getContents:()=>({totalCount:0,items:[]}),getTracks:()=>malformed?{}:
     {itemsV2:[{track:{uri,name:'Teste',artists:[]}}],totalCount:1}},
   RootlistAPI:{getContents:()=>({items:[]})},
   PlayerAPI:{play:ctx=>{played=ctx.uri;}}
 }};
 const bridge=createBridge(sp,{Service});t.after(()=>bridge.destroy());
 const client=new Client({},bridge);
 client.status={online:true,settings:{}};
 client.refresh=async()=>{};
 client.request=async(url,{body})=>{assert.equal(url,'/v1/library/check');imported=body.snapshot;return {complete:true,checkedAt:Date.now()};};
 await client.checkLibrary();
 assert.equal(client.accountId,'nova',client.scanProgress);
 assert.deepEqual(imported.likedIds,[id]);
 assert.equal((await bridge.call('play',{uris:[uri]})).ok,true);
 assert.equal(played,uri);
 malformed=true;
 assert.equal((await bridge.call('sync')).ok,false);
 assert.deepEqual(bridge.service.d.likedIds,[id]);
});

test('Spicetify selection by architecture and Spotify version',()=>{
 const {toolFor}=require('../installer/start.cjs');
 assert.equal(toolFor('darwin','x64','1.2.66.447').id,'2.40.11-darwin-amd64');
 assert.equal(toolFor('darwin','x64','1.3.14.3042').id,'2.46.7-darwin-amd64');
 assert.equal(toolFor('darwin','arm64','1.3.14.3042').id,'2.46.7-darwin-arm64');
 assert.equal(toolFor('win32','x64','1.3.14.3042').id,'2.46.7-windows-x64');
 assert.throws(()=>toolFor('win32','arm64','1.3.14.3042'));
});
test('distribution excludes the local profile',()=>{
 const {buildTemplate}=require('../installer/start.cjs'),code=buildTemplate();
 assert.ok(code.includes('const REALWAVE_DATA_CONNECTION=null;'));
 assert.deepEqual(JSON.parse(code.match(/const REALWAVE_SEED=(.+);/)[1]),{audit:[],operations:[],localTracks:[],_metadata:[]});
 assert.ok(!code.includes('/Users/'));
});

test('pausing AI still permits fresh searches, followed artist albums and playback',async t=>{
 const id=artist(1).id,album={uri:'spotify:album:'+artist(2).id,name:'Studio album'};
 const profile={uri:'spotify:artist:'+id,profile:{name:'Test artist'},discography:{albums:{totalCount:1,items:[album]}}};
 let played,queries=[];
 const sp={Platform:{LibraryAPI:{contains:async()=>[true]}},Player:{playUri:async uri=>{played=uri;}},
  GraphQL:{Definitions:{searchDesktop:'search',queryArtistOverview:'overview'},Request:async op=>{
   queries.push(op);
   return op==='search'?{searchV2:{artists:{items:[profile]}}}:{artistUnion:profile};
  }}};
 const bridge=createBridge(sp,{Service,seed:{user,artists:{[id]:artist(1)}}});t.after(()=>bridge.destroy());
 const call=async(action,args)=>{const r=await bridge.call(action,args);assert.equal(r.ok,true,r.error);return r.value;};
 await call('setActivity',{paused:true});
 await call('diagnose');
 assert.equal((await call('search',{q:'Test artist',type:'artist'})).items[0].id,id);
 const view=await call('artist',{id});assert.equal(view.artist.followed,true);
 assert.equal(view.albums[0].uri,album.uri);
 assert.equal((await call('discography',{id})).albums[0].uri,album.uri);
 await call('play',{contextUri:album.uri});
 assert.equal(played,album.uri);assert.deepEqual(queries,['search','overview']);
 assert.equal(bridge.service.d.realwaveActivityPaused,true);
});

const sourceFile=name=>require('node:fs').readFileSync(path.join(__dirname,'../spicetify/src',name),'utf8');
test('paused client allows manual settings and library access while suspending research',async()=>{
 const requests=[];
 const BrowserClient=require('node:vm').runInNewContext(sourceFile('data-client.js')+'\nRealWaveDataClient',{
  Date,rwText:x=>x,AbortSignal,fetch:async url=>{requests.push(url);return {ok:true,json:async()=>({})};}
 });
 const client=new BrowserClient({port:1,token:'test'},{});
 client.status={online:true,settings:{activityPaused:true}};
 for(const path of ['chatgpt/status','chatgpt/login','chatgpt/models','chatgpt/configure','artist','album/info','observe','history','library/following'])
  await client.request('/v1/'+path+'?accountId=a');
 for(const path of ['library/check','graph/expand','import/tracks','artists/pending','releases/pending','discover/refresh'])
  await client.request('/v1/'+path,{method:'POST'});
 for(const path of ['ai/curate','curator/retry','curator/profile'])
  await assert.rejects(client.request('/v1/'+path,{method:'POST'}),/paused/);
 assert.equal(requests.length,15);
});

test('a pause interrupts only AI generation',async()=>{
 const context={module:{},require:()=>x=>x,AbortController};
 require('node:vm').runInNewContext(require('node:fs').readFileSync(path.join(__dirname,'../backend/activity.cjs'),'utf8'),context);
 const activity=context.module.exports,settings={activityPaused:false};
 activity.install(()=>settings);
 const pending=activity.generate(signal=>new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason))));
 settings.activityPaused=true;activity.pause();
 await assert.rejects(pending,/paused/);
 await assert.rejects(activity.generate(()=>true),/paused/);
 settings.activityPaused=false;
 assert.equal(await activity.generate(()=>true),true);
});

test('model reload exposes failures, preserves saved model and retries explicitly',async()=>{
 const src=sourceFile('experience-v10.js'),block=src.slice(src.indexOf('  function rwModelPicker'),src.indexOf('  const rwSettingsV10'));
 let fail=true,urls=[];
 const ctx={rwText:s=>s,E:String,btn:()=>'',rwChatGPT:null,rwChatGPTAt:0,rwChatGPTModelsAt:0,rwChatGPTBusy:false,rwChatGPTQueued:'',
  rwData:{accountId:'a'},rwV10Disposed:false,rwAIAction:false,rwChatGPTPaint:()=>{},rwLocal:async url=>{
    if(url.includes('/status'))return {connected:true,musicAccountId:'a',model:'saved',models:[]};
    urls.push(url);if(fail)throw Error('catalog unavailable');return {models:[{id:'saved'},{id:'alternative'}]};
  }};
 const panel=sourceFile('experience-v11.js');
 const wrapper=panel.slice(panel.indexOf('  const rwLoadChatGPTV11='),panel.indexOf('  async function rwLoadCuratorSources'));
 Object.assign(ctx,{page:'settings',$:()=>null});
 require('node:vm').runInNewContext(block+'\n'+wrapper,ctx);
 await ctx.rwLoadChatGPT(true);await ctx.rwLoadChatGPT(true);
 const html=ctx.rwModelPicker(ctx.rwChatGPT);
 assert.match(html,/value="saved" selected/);assert.match(html,/catalog unavailable/);assert.doesNotMatch(html,/Automatic/);
 assert.equal(urls.length,1);fail=false;await ctx.rwLoadChatGPT(true,true);
 assert.match(urls.at(-1),/refresh=1/);assert.match(ctx.rwModelPicker(ctx.rwChatGPT),/value="alternative"/);
 assert.equal(ctx.rwChatGPT.modelsError,'');
});

test('editing other preferences never replaces a saved model during a catalog outage',async()=>{
 const {ChatGPTAccount}=require('../backend/chatgpt-account.cjs');
 let config={musicAccountId:'a',model:'saved',profile:{id:'test'},settings_version:0};
 const account=Object.create(ChatGPTAccount.prototype);
 Object.assign(account,{saved:()=>({config}),persist:value=>{config=value;},status:()=>config,models:async()=>{throw Error('offline');}});
 await account.configure('a',{webSearch:false,enabled:true,model:'saved'});
 assert.equal(config.model,'saved');assert.equal(config.enabled,true);
 await assert.rejects(account.configure('a',{model:'unknown'}),/offline/);
 account.models=async()=>[{id:'alternative'}];await account.configure('a',{model:'alternative'});
 assert.equal(config.model,'alternative');
});

test('a delayed playlist scan cannot block an interactive catalog request',async()=>{
 const {createTransport,MemoryCache}=require('../spicetify/src/native.cjs');
 const data={audit:[]},transport=createTransport({},{cache:new MemoryCache(),getData:()=>data,notify:()=>{}});
 const gate=Promise.withResolvers();
 const scan=transport.request('/me/tracks?rwSync=123',()=>gate.promise);
 await Promise.resolve();data.realwaveActivityPaused=true;
 let finished=false;
 const lookup=transport.request('/search?q=example',async()=>{finished=true;return {};});
 await new Promise(resolve=>setImmediate(resolve));
 const completedBeforeScan=finished;
 gate.resolve({});await Promise.all([scan,lookup]);
 assert.equal(completedBeforeScan,true);
 assert.equal(await transport.request('/me/tracks?rwSync=123&offset=200',async()=>42),42);
});

test('artist search keeps followed results on failure and ignores stale replies',async()=>{
 const src=sourceFile('product.js'),block=src.slice(src.indexOf('  catalog=function()'),src.indexOf('  nav=(next,id=null)'));
 const output={},form={},pending=[],artist={name:'Ártist Local',id:'a',followed:true};
 const ctx={S:{artists:{a:artist}},modal:()=>{},rwText:s=>s,E:String,safe:f=>f,
  $:s=>s==='#catalogForm'?form:output,FormData:class{constructor(form){this.get=k=>form[k];}},
  rwFollowed:a=>a.followed,rwSpotifyId:a=>a.id,rwArtistCards:items=>items.map(i=>i.name).join(','),
  call:()=>{const p=Promise.withResolvers();pending.push(p);return p.promise;},load:async()=>{}};
 require('node:vm').runInNewContext(block,ctx);ctx.catalog();
 const submit=q=>form.onsubmit({preventDefault(){},target:{q,type:'artist'}});
 const first=submit('artist');assert.match(output.innerHTML,/Ártist Local/);
 pending[0].reject(Error('unavailable'));await first;
 assert.match(output.innerHTML,/Ártist Local.*unavailable/);assert.doesNotMatch(output.innerHTML,/Searching/);
 const stale=submit('slow'),latest=submit('local');
 pending[2].resolve({items:[artist,{name:'Another',id:'b'}]});await latest;
 pending[1].reject(Error('late error'));await stale;
 assert.equal(output.innerHTML,'Ártist Local,Another');
});


test('a three-day edition replaces twelve essential albums before reusing old ones',t=>{
 const db=setup(t),r=require('../backend/renewal.cjs'),now=Date.now();
 const pool=Array.from({length:30},(_,i)=>({id:'local:'+i,spotify_id:artist(i+120).id,artist_id:'a'+i,name:'Album '+i,score:5,votes:40}));
 const model={library:[],members:new Set(),lastPlayed:new Map(),genres:new Map(),affinity:()=>1};
 const first=r.albums(db,'a',pool,model,now);
 remember(db,'a','one','worthy',first,'album',now);
 const next=r.albums(db,'a',pool,model,now+3*DAY);
 assert.equal(next.length,12);assert.ok(!next.some(a=>first.some(b=>b.id===a.id)));
 assert.equal(r.albums(db,'a',pool.slice(0,5),model,now+3*DAY).length,5);
 assert.deepEqual(r.albums(db,'b',pool,model,now+3*DAY),first);
});
test('AI pause keeps a local cycle, cadence changes reuse the original anchor and Radar has its own week',t=>{
 const db=setup(t),R=require('../backend/recommend.cjs'),radar=require('../backend/radar-carousel.cjs');
 let now=+new Date(2026,11,21,12),start=now,days=7;
 const curator=new Curator(db,{status:()=>({configured:true,musicAccountId:'a',webSearch:true})},{now:()=>now,settings:()=>({cadenceDays:days,activityPaused:true})});
 curator.stop();
 R.saveRun(db,{...R.generate(db,'a',{now,persist:false}),nextRefreshAt:now+7*DAY});
 const first=curator.feed('a'),week=radar.weekId(now);days=3;now+=2*DAY;
 assert.equal(curator.feed('a').id,first.id);assert.equal(curator.feed('a').nextRefreshAt,start+3*DAY);
 now+=DAY;assert.notEqual(curator.feed('a').id,first.id);
 assert.equal(radar.weekId(now),week);assert.notEqual(radar.weekId(now+4*DAY),week);
 assert.equal(db.get('SELECT COUNT(*) n FROM curator_tasks').n,0);
});

test('manager distinguishes an unsupported build, a verified legacy client and future builds',()=>{
 const {compatibility,compare,issue,fault}=require('../installer/manager.cjs');
 const mac={platform:'darwin',arch:'x64',osMajor:20,spotify:'1.2.66.447'};
 assert.equal(compatibility(mac),'legacy-ok');
 assert.equal(compatibility({...mac,spotify:'1.2.65.100'}),'unsupported');
 assert.equal(compatibility({...mac,spotify:'1.3.9.99'}),'legacy-os');
 assert.equal(compatibility({...mac,osMajor:24,arch:'arm64',spotify:'1.3.9.99'}),'reference');
 assert.equal(compatibility({platform:'win32',arch:'x64',osMajor:10,spotify:'1.3.14.3042'}),'unverified');
 assert.ok(compare('0.18.10','0.18.9')>0);
 const url=new URL(issue({...mac,status:'reference',token:'nonpublic',account:'personal@example.com',path:'/private/folder'},fault(Error('private failure detail'))));
 assert.equal(url.pathname,'/CiprianoAugusto/RealWave/issues/new');
 assert.ok(url.searchParams.get('body').includes(mac.spotify));
 assert.doesNotMatch(decodeURIComponent(url.href),/nonpublic|personal@example|private.failure|folder|example\.com/i);
});
test('spotlight gives new releases a turn before reusing a higher ranked previous pick',()=>{
 const albums=['old','a','b','c'].map(id=>({id,artist_id:id}));
 const db={all:()=>[],get:(_,id)=>({listeners:id==='old'?1000:10})};
 assert.deepEqual(require('../backend/insights.cjs').spotlight(db,albums,0,a=>a.id==='old').map(a=>a.id),['a','b','c']);
});

test('Spotify copyright structures produce readable strings or no row',()=>{
 const {albumObject}=require('../spicetify/src/native.cjs');
 assert.equal(albumObject({copyright:{unknown:{}}}).copyrights,undefined);
 assert.deepEqual(albumObject({copyright:{copyright:'Publisher',phonographicCopyright:'Recording'}}).copyrights,[{text:'Publisher'},{text:'Recording'}]);
 assert.deepEqual(albumObject({copyrights:[{text:'Credit'}],copyright:'Credit'}).copyrights,[{text:'Credit'}]);
});

test('cached album credits never stringify nested objects',()=>{
 const ui=require('node:fs').readFileSync(require.resolve('../ui/app.js'),'utf8');
 const credits=require('node:vm').runInNewContext(ui.slice(ui.indexOf('function rwCredits('),ui.indexOf('function metadata('))+';rwCredits');
 assert.equal(credits({copyrights:[{text:{unknown:'ignore'}},{text:{copyright:'Label'}},{text:'[object Object]'}]}),'Label');
});

test('live album detection handles alternate editions, metadata and track evidence',()=>{
 const {isLive,visibleAlbums}=require('../lib/listening-plan.cjs');
 const {albumObject}=require('../spicetify/src/native.cjs');
 for(const name of ['Live','Live Vol. II','Tokyo — LIVE!','Sessions [Live 1998]','Samba Ao Vivo','En directo','Live @ The Apollo','Banda_Live_II']){
   assert.ok(isLive({name}),name);
 }
 for(const name of ['Alive','Olive','Long Live Rock','Live Forever','We Live Here'])assert.ok(!isLive({name}),name);
 assert.ok(isLive({name:'One night',secondary_types:['Live']}));
 assert.ok(isLive({tracks:{items:['A (Live)','B (Live)','C (Live)','D'].map(name=>({name}))}}));
 const records=[{name:'Alive'},albumObject({uri:'spotify:album:'+artist(1).id,name:'At the theater',isLive:true})];
 assert.equal(visibleAlbums(records,false).length,1);
 assert.equal(visibleAlbums(records,true).length,2);
});

test('the player keeps the active playlist, duplicate track UID and pagination until the context changes',async t=>{
 const id=artist(900).id,ctx='spotify:playlist:'+id,uri='spotify:track:'+artist(10).id;
 const data={item:{uri,uid:'second',metadata:{title:'Song',album_title:'Record',album_uri:'spotify:album:'+artist(1).id}},context:{uri:ctx},index:{track:101}};
 let play;
 const sp={Player:{data,isPlaying:()=>true,playUri:(...args)=>{play=args;}},Platform:{PlaylistAPI:{
   getContents:(context,{offset,limit})=>{
     assert.equal(context,ctx);assert.equal(limit,100);assert.equal(offset,100);
     return {totalLength:103,items:['first','second'].map(uid=>({uid,track:{uri,name:'Song'}})).concat({track:{uri:'spotify:episode:'+id}})};
   },getMetadata:async()=>({name:'My list'})
 }}};
 const bridge=createBridge(sp,{Service,seed:{user}});t.after(()=>bridge.destroy());
 const state=(await bridge.call('player')).value;
 assert.equal(state.playlist.position,101);assert.equal(state.item.album.name,'Record');
 const page=await bridge.call('playingPlaylistPage',{id,offset:100});
 assert.ok(page.ok,page.error);assert.equal(page.value.name,'My list');assert.equal(page.value.next,null);
 assert.deepEqual(page.value.tracks.map(t=>[t.playlistPosition,t.playlistUid]),[[100,'first'],[101,'second']]);
 assert.ok((await bridge.call('play',{contextUri:ctx,trackUri:uri,playlistUid:'second'})).ok);
 assert.equal(play[0],ctx);assert.deepEqual(play[2].skipTo,{uri,uid:'second'});
 data.context.uri='spotify:user:someone:playlist:'+id;
 assert.equal((await bridge.call('player')).value.playlist.id,id);
 data.index={pageIndex:0,itemIndex:527};
 assert.equal((await bridge.call('player')).value.playlist.position,527);
 const calls=[];
 sp.Platform.PlaylistAPI.getContents=(_,options)=>{
   calls.push(options.offset);
   const items=Array.from({length:100},(_,i)=>({uri,name:'Song',uid:options.offset+i===499?'second':String(options.offset+i)}));
   return {items,totalLength:686};
 };
 const focused=await bridge.call('playingPlaylistPage',{id,offset:500,focus:true});
 assert.ok(focused.ok,focused.error);
 assert.equal(focused.value.offset,400);
 assert.equal(focused.value.tracks[99].playlistUid,'second');
 assert.equal((await bridge.call('playingPlaylistPage',{id,offset:500})).value.offset,500);
 assert.deepEqual(calls,[500,400,500]);
 data.context.uri=data.item.metadata.album_uri;
 assert.equal((await bridge.call('player')).value.playlist,null);
 assert.equal((await bridge.call('playingPlaylistPage',{id})).ok,false);
});

test('artist details use targeted reads and honor account-specific updates',t=>{
 const db=setup(t),id=artist(1).id,exp=require('../backend/experience.cjs');
 db.libraryArtists=db.genreIndex=()=>assert.fail('unexpected full library read');
 exp.saveGenres(db,{accountId:'a',artistId:id,genres:['Pagode']});
 assert.deepEqual(db.artist(id,'a').genres.map(g=>g.name),['pagode']);
 assert.equal(db.artist(id,'b').genreOverride,false);
 assert.equal(db.artist(id,'a').followed,true);
 following(db,'a',artist(1),false);
 assert.equal(db.artist(id,'a').followed,false);
 assert.equal(db.artist(id,'b').followed,true);
});
test('catalog skips duplicate views but retains new metadata and separate accounts',t=>{
 const db=setup(t),{catalog}=require('../backend/experience.cjs');
 const save=(accountId,name)=>catalog(db,{accountId,album:{id:'test'},tracks:[{id:'track',name}]});
 save('a','A');save('a','A');save('b','A');save('a','B');save('a','B');
 assert.equal(db.get('SELECT count(*) n FROM listening_catalog').n,3);
});
test('desktop changes batch notifications and defer derived state until it is used',async t=>{
 let updates=0,writes=0,reads=0;
 const bridge=createBridge({Platform:{}},{Service,seed:{user,likedIds:['saved'],localTracks:[{id:'local'}]},incremental:true,
   persist:async(snapshot,current)=>{assert.ok(current());assert.equal(snapshot.data.user.id,'a');writes++;}});
 t.after(()=>bridge.destroy());
 bridge.onEvent(e=>{if(e.type==='state')updates++;});
 const original=bridge.service.libraryIds.bind(bridge.service);
 bridge.service.libraryIds=()=>{reads++;return original();};
 bridge.service.checkpoint();bridge.service.checkpoint();
 await bridge.flush();assert.equal(updates,1);assert.equal(writes,1);
 const state=(await bridge.call('state')).value;
 assert.equal(reads,0);assert.deepEqual(state.libraryIds,['saved']);
 assert.equal(state.libraryIds,state.libraryIds);assert.equal(reads,1);
 assert.equal(state.tracks.local.id,'local');
});
function uiSource(name){return require('node:fs').readFileSync(path.join(__dirname,'../spicetify/src',name),'utf8');}
test('immutable storage writes only changed blocks and skips superseded revisions',async()=>{
 const storage=require('node:vm').runInNewContext(uiSource('storage.js')+'\nRealWaveStorage',{crypto:require('node:crypto').webcrypto,TextEncoder,setTimeout});
 const data={user,tracks:Object.fromEntries(Array.from({length:513},(_,i)=>[i,{id:i}]))};
 const saved=new Map(),store={getKey(key){const req={result:saved.has(key)?key:undefined};queueMicrotask(()=>req.onsuccess());return req;},
   add(block){assert.ok(!saved.has(block.id));saved.set(block.id,block);}};
 const initial=await storage.blocks({data},true);
 const first=storage.writeBlocks(store,initial);await Promise.resolve();
 assert.equal(saved.size,3);
 data.tracks[512].title='Updated';
 const second=storage.writeBlocks(store,await storage.blocks({data},true));await Promise.resolve();
 assert.equal(saved.size,4);
 assert.equal(storage.restore(first.map(id=>saved.get(id))).data.tracks[512].title,undefined);
 assert.equal(storage.restore(second.map(id=>saved.get(id))).data.tracks[512].title,'Updated');
 storage.open=()=>assert.fail('no transaction needed');
 await storage.append({data},()=>false);
 storage.savedIds=second;await storage.append({data});
});
test('concurrent requests for an artist share the same fetch until the revision changes',async()=>{
 const client=new Client(null,{});client.accountId='a';client.overlayRevision='1';
 let calls=0;client.request=async()=>({index:++calls});
 const [a,b]=await Promise.all([client.profile('one'),client.profile('one')]);
 assert.equal(a,b);assert.equal(calls,1);assert.equal(await client.profile('one'),a);
 client.overlayRevision='2';assert.notEqual(await client.profile('one'),a);assert.equal(calls,2);
});
test('playlist player defers other tabs, shares pending calls and ignores stale lyrics',async()=>{
 const src=uiSource('listening.js'),calls=[],pending={};
 const item=id=>({id,album:{id:'record'},artists:[{id:'artist'}]});
 const ctx={player:{item:item('one'),playlist:{id:'test'}},rwBig:{open:true},rwBigTab:'tracks',rwBigKey:'',
   rwBigContent(){},rwRefreshBigMetadata(){},rwRegisterAlbum:async()=>{},setTimeout(){},
   call(key,{id}){calls.push(key);return new Promise(resolve=>pending[id]=resolve);}};
 require('node:vm').runInNewContext(src.slice(src.indexOf('  let rwBigRequests='),src.indexOf('  function rwBigContent()')),ctx);
 await ctx.rwLoadBig();assert.deepEqual(calls,[]);
 ctx.rwBigTab='lyrics';await ctx.rwLoadBig();await ctx.rwLoadBig();assert.deepEqual(calls,['lyrics']);
 ctx.player.item=item('two');await ctx.rwLoadBig();pending.two('new');pending.one('old');
 await new Promise(resolve=>setImmediate(resolve));assert.equal(ctx.rwBigLyrics,'new');
 ctx.rwBigTab='tracks';ctx.player.playlist=null;await ctx.rwLoadBig();await ctx.rwLoadBig();
 assert.deepEqual(calls,['lyrics','lyrics','album']);
});
test('weekly reader runs once per edition and commits only from the service',async t=>{
 const db=setup(t),now=Date.now();let reads=0;
 const graphs={async read(account,mode,options){
   reads++;assert.equal(mode,'weekly-listening');
   const result=week.create(db,account,{...options,persist:false});
   assert.ok(!week.saved(db,account,result.edition));
   result.albums=[{id:'demo',name:'Studio recording'}];
   return result;
 }};
 const first=await week.loadSuggestions(db,'a',{graphs,now});
 assert.deepEqual(await week.loadSuggestions(db,'a',{graphs,now:now+1}),first);
 assert.equal(reads,1);assert.equal(first.albums.length,1);
});
test('long lists release off-screen rows and remount the correct final slice',()=>{
 const src=uiSource('listening.js'),grid={dataset:{rwWindow:'1'}},root={activeElement:null};
 let notify;const ctx={root,rwDecorateGenreCards(){},IntersectionObserver:class{
   constructor(fn){notify=fn;}observe(){}disconnect(){}
 }};
 require('node:vm').runInNewContext(src.slice(src.indexOf('  const rwWindows='),src.indexOf('  rows=function(list')),ctx);
 const list=Array.from({length:121},(_,i)=>i);
 const html=ctx.rwWindow(list,part=>'<b>'+part.join(',')+'</b>');
 assert.ok(html.includes(',59</b>'));assert.ok(!html.includes(',60,'));
 grid.children=[0,1,2].map(n=>({parentElement:grid,isConnected:true,dataset:{rwPart:String(n)},style:{},offsetHeight:1200,
   childElementCount:n===0?1:0,contains(node){return node===this;},replaceChildren(){this.childElementCount=0;}}));
 grid.firstElementChild=grid.children[0];
 const observer=ctx.rwWindowObserver({querySelectorAll:()=>[grid]},null,false);
 const [first,second,last]=grid.children;
 assert.equal(last.style.height,'20px');
 root.activeElement=first;notify([{target:first,isIntersecting:false}]);assert.equal(first.childElementCount,1);
 root.activeElement=null;notify([{target:first,isIntersecting:false},{target:last,isIntersecting:true}]);
 assert.equal(first.childElementCount,0);assert.equal(last.innerHTML,'<b>120</b>');
 observer.disconnect();notify([{target:second,isIntersecting:true}]);assert.equal(second.innerHTML,undefined);
});

test('catalog lookup accepts guest credits without accepting other recordings',()=>{
 const recordings=require('../backend/recordings.cjs');
 const source={name:'Example (feat. Guest A & Guest B)',artist_name:'Main Artist'};
 const native={id:artist(12).id,title:'Example',artist:'Main Artist, Guest A',artists:[{name:'Main Artist'},{name:'Guest A'}]};
 assert.equal(recordings.pick(source,[native]),native);
 for(const name of ['Example [ft. Guest A]','Example featuring Guest A','Example - feat. Guest A']){
   assert.equal(recordings.pick({...source,name},[native]),native);
 }
 for(const title of ['Example (Live)','Example - Remix','Example (feat. Other)','Example (feat. Guest A) - Acoustic']){
   assert.equal(recordings.pick(source,[{...native,title}]),null);
 }
 for(const other of [{artists:[{name:'Main Artist Duo'}]},{artists:[{name:'Main Artist'},{name:'Someone else'}]},
   {playable:false},{id:'not-spotify'},{is_playable:false},{restrictions:{reason:'market'}}]){
   assert.equal(recordings.pick(source,[{...native,...other}]),null);
 }
 assert.equal(recordings.pick(source,[native,{...native,id:artist(13).id}]),null);
 assert.equal(recordings.pick({...source,isrc:'one'},[{...native,isrc:'two'}]),null);
 assert.equal(recordings.pick({...source,duration_ms:190000},[{...native,duration:220000}]),null);
 assert.equal(recordings.pick({name:'안녕',artist_name:'하늘'},[{...native,title:'다른',artists:[{name:'하늘'}]}]),null);
 assert.equal(recordings.pick({name:'星',artist_name:'光'},[{...native,title:'星',artists:[{name:'月'}]}]),null);
 assert.equal(recordings.spotifyId({uri:'spotify:artist:'+artist(1).id}),'');
});
test('a saved playlist suggestion recovers artwork, duration and the playable ID from its artist',t=>{
 const db=setup(t),C=require('../backend/curation.cjs'),rec=require('../backend/recommend.cjs');
 const main=db.ensureArtist(artist(1));
 const original=db.track({source:'lastfm',name:'Example (feat. Guest)'},[main]);
 const raw=db.get('SELECT * FROM tracks WHERE id=?',original);
 C.remember(db,'a','batch','playlist:sample',[raw],'track');
 const trackId=artist(505).id;
 db.track({source:'spotify',id:trackId,name:'Example',duration_ms:170000,image:'https://example.invalid/test.jpg'},[main]);
 db.track({source:'spotify',id:artist(506).id,name:'Example - Live'},[main]);
 const resolved=C.withRecording(db,raw);
 assert.equal(resolved.id,raw.id);assert.equal(raw.spotify_id,null);
 assert.equal(resolved.spotify_id,trackId);
 assert.equal(resolved.image,'https://example.invalid/test.jpg');assert.equal(resolved.duration_ms,170000);
 assert.equal(C.historyTracks(db,'a').tracks[0].id,trackId);
 assert.equal(C.historyTracks(db,'b').tracks.length,0);
 assert.equal(rec.recordingKey(raw),rec.recordingKey({...raw,name:'Example'}));
 assert.notEqual(rec.recordingKey(raw),rec.recordingKey({...raw,name:'Example - Live'}));
 db.track({source:'spotify',id:artist(507).id,name:'Example'},[main]);
 assert.equal(C.withRecording(db,raw).spotify_id,null);
});
test('playback and metadata share search, fall back to plain text and keep the source ID',async()=>{
 const src=uiSource('product.js'),requests=[],native=artist(42).id;
 const ctx={RealWaveRecordings:require('../backend/recordings.cjs'),rwText:x=>x,
   async call(name,args){assert.equal(name,'search');requests.push(args.q);return {items:requests.length===1?[]:[{id:native,title:'Example',artist:'Main'}]};}};
 require('node:vm').runInNewContext(src.slice(src.indexOf('  const rwResolvingTracks='),src.indexOf('  const rwHandle=handle;')),ctx);
 const suggestion={id:'lastfm:example',name:'Example (feat. Guest)',artist_name:'Main'};
 const resolve=()=>ctx.rwResolve(suggestion,'track');
 assert.deepEqual(await Promise.all([resolve(),resolve()]),[native,native]);
 assert.equal(await resolve(),native);assert.equal(suggestion.id,'lastfm:example');
 assert.deepEqual(requests,['track:"Example" artist:"Main"','Main Example']);
 await assert.rejects(ctx.rwResolve({...suggestion,spotify_id:null,artist_name:'Other'},'track'),/No reliable match/);
});
