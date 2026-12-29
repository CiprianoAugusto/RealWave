'use strict';
// Evidence belongs to the active library only. A previous sync may still be
// serving the UI while a replacement is being assembled.
function libraryEvidence(db, account, followed) {
  const sync = db.activeSync(account);
  const seeds = new Map([...followed].map(id => [id, {followed: true, weight: 1}]));
  if (!sync) return seeds;
  const rows = db.all(`SELECT m.artist_id, m.relation, count(*) n
    FROM memberships m WHERE m.account_id=? AND m.sync_id=? AND (
      m.relation IN ('liked','album') OR (m.relation='playlist' AND EXISTS (
        SELECT 1 FROM playlists p WHERE p.account_id=m.account_id AND
        p.spotify_id=m.context_id AND p.owner_id=m.account_id)))
    GROUP BY m.artist_id,m.relation`, account, sync.id);
  for (const {artist_id:id, relation, n} of rows) {
    const seed = seeds.get(id) || {weight:0};
    seed[relation] = n;
    // Repeat choices count, but one very large collection must not dominate.
    seed.weight += {liked:1.25, album:1, playlist:.55}[relation] * Math.log2(1+Math.min(n,32));
    seeds.set(id,seed);
  }
  return seeds;
}

// A sustained change in listening can outweigh follows from years ago.
// Short sessions and repeated loops contribute much less evidence.
function signals(db, account, followed, history, vectors, aggregate, blend) {
  const seeds=libraryEvidence(db,account,followed);
  const eligible=[...history].filter(([id,s])=>seeds.has(id) ||
    (s.tracks.size>=2 && s.days.size>=2 && s.seconds>=360));
  const prior=aggregate([...seeds].map(([id,s])=>[id,s.weight]),vectors);
  const plays=eligible.filter(([id])=>vectors.get(id)?.size);
  const listened=aggregate(plays.map(([id,s])=>[id,Math.sqrt(s.decayed)]),vectors);
  const duration=plays.reduce((n,[,s])=>n+s.seconds,0);
  const days=new Set(plays.flatMap(([,s])=>[...s.days])).size;
  const tracks=new Set(plays.flatMap(([,s])=>[...s.tracks])).size;
  const confidence=Math.min(1,duration/18000)*Math.min(1,days/4)*Math.min(1,tracks/10);
  const historyWeight=!listened.size?0:!prior.size?1:.85*Math.sqrt(confidence);
  for(const [id,s] of eligible){
    const seed=seeds.get(id)||{weight:0};
    seed.recent=true;
    seed.weight=seed.weight*(1-historyWeight)+Math.sqrt(s.decayed/300);
    seeds.set(id,seed);
  }
  return {seeds,historyWeight,taste:blend(prior,listened,historyWeight)};
}

// Learn neighboring styles from repeated co-tags across independent artists.
// A single crossover or ubiquitous label cannot establish a new connection.
function associations(vectors,supported,taste,context) {
  const counts=new Map(),pairs=new Map();
  for(const v of vectors.values()){
    const tags=[...v].filter(([g,w])=>w>=.08&&!context.has(g)).map(([g])=>g).slice(0,10);
    for(const g of tags){
      counts.set(g,(counts.get(g)||0)+1);
      if(!supported.has(g))continue;
      for(const other of tags){
        if(supported.has(other))continue;
        if(!pairs.has(other))pairs.set(other,new Map());
        const group=pairs.get(other);
        group.set(g,(group.get(g)||0)+1);
      }
    }
  }
  const related=new Map();
  for(const [other,group] of pairs)for(const [g,n] of group){
    const strength=n/Math.sqrt(counts.get(other)*counts.get(g));
    if(n<3||strength<.35)continue;
    const score=(taste.get(g)||0)*strength*.35;
    if(score>(related.get(other)?.score||0))related.set(other,{from:g,score});
  }
  return related;
}

function neighbors(db,seeds){
  const result=new Map();
  if(!seeds.size)return result;
  const ids=JSON.stringify([...seeds.keys()]);
  const links=db.all(`SELECT artist_id seed,target_id id,weight FROM similarities
    WHERE artist_id IN (SELECT value FROM json_each(?))
    UNION ALL SELECT target_id seed,artist_id id,weight FROM similarities
    WHERE target_id IN (SELECT value FROM json_each(?))`,ids,ids);
  for(const {id,seed,weight} of links){
    const w=Math.min(1,weight);
    if(!Number.isFinite(w)||w<=0||id===seed)continue;
    const score=w*Math.min(1,Math.sqrt(seeds.get(seed).weight));
    if(score>(result.get(id)?.score||0))result.set(id,{seed,score});
  }
  return result;
}
module.exports={signals,associations,neighbors};
