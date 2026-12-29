'use strict';
const {Worker}=require('node:worker_threads'),{randomUUID,createHash}=require('node:crypto'),path=require('node:path');
class GraphService {
  constructor(db,{file,compute,now=()=>Date.now(),timeout=60000}={}){
    this.db=db;this.file=file;this.compute=compute;this.now=now;this.timeout=timeout;this.jobs=new Map();this.pending=new Map();this.queue=[];this.running=false;
    db.db.exec(`CREATE TABLE IF NOT EXISTS graph_snapshots(id INTEGER PRIMARY KEY AUTOINCREMENT,account_id TEXT NOT NULL,cache_key TEXT NOT NULL,created_at INTEGER NOT NULL,payload TEXT NOT NULL);CREATE INDEX IF NOT EXISTS graph_snapshots_lookup ON graph_snapshots(account_id,cache_key,id DESC);`);
  }
  request(account,options={},force=false){
    if(!this.db.get('SELECT id FROM accounts WHERE id=?',account))throw Error('Biblioteca não encontrada.');
    const focus=String(options.focus||'').slice(0,200),a=focus?this.db.get('SELECT id FROM artists WHERE id=? OR spotify_id=? LIMIT 1',focus,focus):null;
    const opts={focus:a?.id||focus,limit:Math.max(1,Math.min(60,Number(options.limit)||20)),genre:String(options.genre||'').slice(0,100),country:String(options.country||'').slice(0,100),unheard:!!options.unheard};
    const links=this.db.get('SELECT MAX(rowid) n FROM similarities WHERE artist_id=?',opts.focus)?.n||0;
    const listens=opts.unheard?this.db.get('SELECT MAX(rowid) n FROM listening_events WHERE account_id=? AND listened_ms>=30000',account)?.n||0:0;
    const key=createHash('sha256').update(JSON.stringify([account,opts,this.db.libraryRevision(account),links,listens,'graph-v13'])).digest('hex');
    const old=this.db.get('SELECT * FROM graph_snapshots WHERE account_id=? AND cache_key=? ORDER BY id DESC LIMIT 1',account,key);
    if(old&&!force&&!this.pending.has(key)&&this.now()-old.created_at<6*3600000)return {...JSON.parse(old.payload),cached:true,cachedAt:old.created_at,pending:false};
    let id=this.pending.get(key);
    if(!id){
      if(this.queue.length>=8)throw Error('O mapa está preparando outras conexões. Tente novamente em instantes.');
      id=randomUUID();const job={id,key,account,opts,status:'pending',createdAt:this.now()};this.jobs.set(id,job);this.pending.set(key,id);this.queue.push(job);setImmediate(()=>this.tick());
    }
    return {...(old?JSON.parse(old.payload):{}),cached:!!old,cachedAt:old?.created_at||null,pending:true,jobId:id,stage:'Preparando conexões do artista…'};
  }
  status(account,id){const job=this.jobs.get(id);if(!job||job.account!==account)throw Error('Busca não encontrada. Reabra o mapa para retomar.');return {jobId:job.id,status:job.status,pending:['pending','running'].includes(job.status),stage:job.status==='pending'?'Aguardando a busca anterior…':'Relacionando gêneros, épocas e artistas…',...(job.result?{data:job.result}:{}),...(job.error?{error:job.error}:{})};}
  async tick(){
    if(this.running||!this.queue.length)return;this.running=true;const job=this.queue.shift();job.status='running';
    try{
      let result=this.compute?await this.compute(job.account,job.opts):await this.thread(job.account,job.opts);
      if(this.curator&&!require('./config.cjs').settings().activityPaused)result=this.curator.reviewGraph(job.account,result);
      this.db.run('INSERT INTO graph_snapshots(account_id,cache_key,created_at,payload) VALUES(?,?,?,?)',job.account,job.key,this.now(),JSON.stringify(result));
      job.status='complete';job.result={...result,cached:false,pending:false,cachedAt:this.now()};
    }catch{job.status='failed';job.error='A busca demorou mais que o esperado. Suas conexões foram mantidas; tente novamente.';}
    finally{this.pending.delete(job.key);this.running=false;for(const [id,j] of this.jobs)if(this.jobs.size>32&&['complete','failed'].includes(j.status)&&id!==job.id)this.jobs.delete(id);setImmediate(()=>this.tick());}
  }
  pause(){for(const worker of this.activeWorkers||[])if(worker.mode!=='graph')worker.terminate().catch(()=>{});}
  thread(account,options,mode='graph'){if(mode!=='graph'&&require('./config.cjs').settings().activityPaused)return Promise.reject(Error('Atividade do RealWave pausada.'));return new Promise((resolve,reject)=>{
    const worker=new Worker(path.join(__dirname,'graph-thread.cjs'),{workerData:{file:this.file,account,options,mode}});worker.mode=mode;let done=false;this.activeWorkers||=new Set();this.activeWorkers.add(worker);
    const finish=(error,value)=>{if(done)return;done=true;this.activeWorkers.delete(worker);clearTimeout(timer);worker.terminate().catch(()=>{});error?reject(error):resolve(value);};
    const timer=setTimeout(()=>finish(Error(mode==='recommendations'?'A renovação demorou mais que o esperado. Tente novamente.':'Tempo do mapa esgotado.')),this.timeout);timer.unref();
    worker.once('message',m=>m.ok?finish(null,m.value):finish(Error(mode==='recommendations'?'Não foi possível renovar a seleção. Tente novamente.':'Não foi possível calcular as conexões.')));worker.once('error',finish);worker.once('exit',()=>{if(!done)finish(Error('Graph interrupted'));});
  });}
}
module.exports={GraphService};
