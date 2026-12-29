'use strict';
const rwText=require('../lib/language.cjs');

const {parse}=require('./database.cjs');
const {DAY}=require('./providers.cjs');
class Worker {
  constructor(db,providers,{now=Date.now,onChange=()=>{}}={}){this.db=db;this.providers=providers;this.now=now;this.onChange=onChange;this.busy=new Set();this.stopped=false;}
  consolidate(){
    this.db.transaction(()=>{
      this.db.run("UPDATE jobs SET status='pending',attempts=MAX(0,attempts-1) WHERE status='running'");
      this.db.run("UPDATE jobs SET status='retired',finished_at=? WHERE source NOT IN ('musicbrainz','audiodb','listenbrainz','labs') AND status IN ('pending','running','waiting_key','retry')",this.now());
      // Keep each historical row. A single request can satisfy identical pending jobs.
      this.db.run(`WITH ranked AS (
        SELECT id,row_number() OVER(PARTITION BY source,kind,entity_id,payload ORDER BY priority,created_at,id) position
        FROM jobs WHERE status='pending'
      ) UPDATE jobs SET status='coalesced',finished_at=? WHERE id IN (SELECT id FROM ranked WHERE position>1)`,this.now());
    });
  }
  start(){this.consolidate();for(const job of this.db.all("SELECT id FROM jobs WHERE status='error' AND last_error IN ('Fonte pediu uma pausa.','Fonte em pausa.','Source paused.')")){this.db.logJob(job.id,'resumed',rwText("Source pause respected. The task can resume."));this.db.run("UPDATE jobs SET status='retry',attempts=0 WHERE id=?",job.id);}this.timer=setInterval(()=>this.tick(),1000);this.timer.unref?.();this.tick();}
  async tick(){if(this.stopped||this.providers.settings().activityPaused)return;for(const source of ['musicbrainz','audiodb','listenbrainz','labs']){if(this.busy.has(source))continue;const state=this.db.get('SELECT * FROM provider_state WHERE source=?',source);if(state?.pause_until>this.now())continue;const job=this.db.get("SELECT * FROM jobs INDEXED BY jobs_order WHERE source=? AND status IN ('pending','retry') AND attempts<6 AND run_after<=? ORDER BY priority,created_at LIMIT 1",source,this.now());if(job)this.run(job);}}
  async run(job){
    this.busy.add(job.source);this.db.run("UPDATE jobs SET status='running',attempts=attempts+1 WHERE id=?",job.id);this.db.logJob(job.id,'started');
    try{await this.providers.execute(job);this.db.run("UPDATE jobs SET status='complete',finished_at=?,last_error=NULL WHERE id=?",this.now(),job.id);this.db.logJob(job.id,'complete');this.onChange();}
    catch(e){const deferred=this.providers.settings().activityPaused||e.waitingKey||!!e.retryAt,attempts=deferred?job.attempts:job.attempts+1,status=e.waitingKey?'waiting_key':deferred?'retry':attempts>=6?'error':'retry',retryAt=e.retryAt || this.now()+Math.min(DAY,30000*2**attempts);this.db.run('UPDATE jobs SET status=?,attempts=?,run_after=?,last_error=? WHERE id=?',status,attempts,retryAt,e.message.slice(0,240),job.id);this.db.logJob(job.id,status,e.message.slice(0,240));}
    finally{this.busy.delete(job.source);}
  }
  queueLibrary(accountId){return this.db.transaction(()=>{
    this.db.enqueue('musicbrainz','taxonomy','genres',{offset:0},0,30*DAY);
    const artists=this.db.libraryArtists(accountId);
    const liked=new Set(this.db.all("SELECT artist_id FROM memberships WHERE account_id=? AND sync_id=? AND relation='liked'",accountId,this.db.activeSync(accountId)?.id||'').map(a=>a.artist_id));
    for(const a of artists)this.providers.queueArtist(a,a.followed?1:liked.has(a.id)?10:20);
    return artists.length;});
  }
  weekly(){if(this.providers.settings().activityPaused||this.nextWeekly>this.now())return;
    this.nextWeekly=this.now()+6*3600000;return this.db.transaction(()=>{
    for(const account of this.db.all('SELECT id FROM accounts')){
      const artists=this.db.followedArtists(account.id);
      for(const a of this.db.all("SELECT a.id FROM albums a JOIN release_resolutions r ON r.album_id=a.id WHERE r.state='verified' AND a.mbid IS NOT NULL AND a.source='musicbrainz' AND a.release_date>=? AND a.release_date<=? ORDER BY a.release_date DESC LIMIT 24",new Date(this.now()-31*DAY).toISOString().slice(0,10),new Date(this.now()).toISOString().slice(0,10)))this.db.enqueue('listenbrainz','albumAudience',a.id,{},4,DAY);
      for(const a of artists){if(a.mbid)this.db.enqueue('musicbrainz','releases',a.id,{offset:0},35,7*DAY);this.providers.queueAudience(a,10);}
      const model=require('./recommend.cjs').buildModel(this.db,account.id,this.now()),genres=new Map(model.weights);
      // A listen can come from outside the library. Give missing metadata a
      // bounded place in the existing queue, with the same source limits.
      for(const [id] of [...model.tasteProfile.seeds].sort((a,b)=>b[1].weight-a[1].weight).slice(0,100)){
        const candidate=model.byId.get(id);
        if(candidate?.mbid&&!model.followed.has(id))this.providers.queueAudience(candidate,12);
      }
      const missing=[...model.lastPlayed].filter(([id,at])=>at>=this.now()-90*DAY&&!model.genres.get(id)?.length)
        .sort((a,b)=>b[1]-a[1]);
      for(const [id] of missing.slice(0,60)){
        const artist=this.db.get('SELECT * FROM artists WHERE id=?',id);
        if(artist)this.providers.queueArtist(artist,3);
      }
      for(const row of model.tasteProfile.mixSettings||[])if(row.percent)genres.set(row.name,row.percent/100);
      // Check promising discoveries in small batches, independently of library refresh.
      const prospects=model.artists.filter(a=>a.mbid&&!model.known(a.id)&&!model.observed(a.id)&&model.ready(a.id)&&model.affinity(a.id)>0)
        .sort((a,b)=>model.affinity(b.id)-model.affinity(a.id)).slice(0,400);
      for(let i=0;i<prospects.length;i+=25){
        const ids=prospects.slice(i,i+25).map(a=>a.id);
        this.db.enqueue('listenbrainz','audienceBatch',account.id+':'+i,{ids},3,7*DAY);
      }
      for(const [i,[genre]] of [...genres.entries()].sort((a,b)=>b[1]-a[1]).entries()){this.db.enqueue('musicbrainz','genre',genre,{},i<8?15:60,7*DAY);this.db.enqueue('musicbrainz','genreReleases',genre,{},i<8?6:60,7*DAY);if(i<12)this.db.enqueue('musicbrainz','debutCandidates',genre,{},8,7*DAY);}
    }
  });}
  stop(){this.stopped=true;clearInterval(this.timer);}
}
module.exports={Worker};
