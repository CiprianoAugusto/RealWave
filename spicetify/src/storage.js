const RealWaveStorage = {
  async open() {
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('realwave-spotify-skin-v1',1);
      req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('snapshots'))req.result.createObjectStore('snapshots',{keyPath:'id'});};
      req.onerror=()=>reject(req.error);req.onsuccess=()=>resolve(req.result);
    });
  },
  // Versions refer to immutable blocks. Both prefixes sort before the original
  // numeric snapshots, so older readers still see their last complete export.
  async blocks({data,cache=[]},incremental=false){
    const {tracks={},artists={},playlists=[],...info}=data;
    const parts=[],encoder=new TextEncoder();let slice=Date.now();
    async function add(kind,value){
      if(incremental&&Date.now()-slice>=5){
        if(globalThis.scheduler?.yield)await globalThis.scheduler.yield();
        else await new Promise(resolve=>globalThis.setTimeout(resolve,0));
        slice=Date.now();
      }
      const encoded=JSON.stringify(value),bytes=encoder.encode(encoded);
      const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
      const id='!block:'+kind+':'+Array.from(hash,n=>n.toString(16).padStart(2,'0')).join('');
      // Hold immutable bytes, not live references, while IndexedDB is busy.
      // Only a new block has to be materialized and saved.
      parts.push(incremental?{id,kind,encoded}:{id,kind,value});
    }
    await add('info',info);
    for(const [kind,source,size] of [['tracks',tracks,512],['artists',artists,512],['playlists',playlists,8],['cache',cache,256]]){
      const dict=kind==='tracks'||kind==='artists',list=dict?Object.keys(source):source;
      for(let start=0;start<list.length;start+=size){
        const block=list.slice(start,start+size);
        await add(kind,dict?block.map(key=>[key,source[key]]):block);
      }
    }
    return parts;
  },
  restore(parts){
    const data={tracks:{},artists:{},playlists:[]},cache=[];
    for(const part of parts){
      if(!part)throw Error(rwText("Incomplete library version."));
      const {kind,value}=part;
      if(kind==='info')Object.assign(data,value);
      else if(kind==='cache')cache.push(...value);
      else if(kind==='playlists')data.playlists.push(...value);
      else if(kind==='artists'||kind==='tracks')Object.assign(data[kind],Object.fromEntries(value));
      else throw Error(rwText("Unknown library block."));
    }
    return {data,cache};
  },
  readBlocks(tx,store,ids,resolve,reject){
    const reads=ids.map(id=>store.get(id));
    tx.oncomplete=()=>{
      try{resolve(this.restore(reads.map(read=>read.result)));}
      catch(error){reject(error);}
    };
  },
  writeBlocks(store,parts){
    for(const part of new Map(parts.map(p=>[p.id,p])).values()){
      const exists=store.getKey(part.id);
      exists.onsuccess=()=>{if(exists.result===undefined)store.add(part.encoded===undefined?part:{id:part.id,kind:part.kind,value:JSON.parse(part.encoded)});};
    }
    return parts.map(p=>p.id);
  },
  async latest(){
    const db=await this.open();
    try{return await new Promise((resolve,reject)=>{
      const tx=db.transaction('snapshots','readonly'),store=tx.objectStore('snapshots');
      const legacy=store.openKeyCursor(IDBKeyRange.lowerBound('0'),'prev');
      const newest=store.openCursor(IDBKeyRange.bound('!version:','!version:\uffff'),'prev');
      tx.onabort=()=>reject(tx.error);
      newest.onsuccess=()=>{
        const version=newest.result?.value,previous=legacy.result?.key;
        if(!version||previous&&previous>version.stamp){
          if(!previous){resolve(undefined);return;}
          const old=store.get(previous);old.onsuccess=()=>resolve(old.result?.snapshot);return;
        }
        this.readBlocks(tx,store,version.ids,resolve,reject);
      };
    });}finally{db.close();}
  },
  async append(snapshot,current=()=>true){
    const stamp=String(Date.now()).padStart(16,'0')+'-'+crypto.randomUUID();
    const parts=await this.blocks(snapshot,true);
    // Writes that happened during a yield have already scheduled another
    // flush. Do not publish a mixture of two revisions.
    if(!current())return;
    const ids=parts.map(p=>p.id);
    if(this.savedIds?.length===ids.length&&ids.every((id,i)=>id===this.savedIds[i]))return;
    const db=await this.open();
    try{await new Promise((resolve,reject)=>{
      const tx=db.transaction('snapshots','readwrite'),store=tx.objectStore('snapshots');
      // The new version and any new blocks commit in the same transaction.
      store.add({id:'!version:'+stamp,stamp,ids:this.writeBlocks(store,parts)});
      tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });this.savedIds=ids;}finally{db.close();}
  }
};
// Small append-only display snapshots, separate from the native library history.
const RealWaveViewCache={
 async open(){return new Promise((resolve,reject)=>{const q=indexedDB.open('realwave-display-cache-v1',1);q.onupgradeneeded=()=>{if(!q.result.objectStoreNames.contains('views'))q.result.createObjectStore('views',{keyPath:'id'});};q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});},
 async read(account,section){
   if(!account)return null;
   const db=await this.open(),prefix=account+'|'+section+'|';
   try{return await new Promise((resolve,reject)=>{
     const tx=db.transaction('views','readonly'),store=tx.objectStore('views');
     const q=store.openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'),'prev');
     tx.onabort=()=>reject(tx.error);
     q.onsuccess=()=>{
       const row=q.result?.value;
       if(row?.ids)RealWaveStorage.readBlocks(tx,store,row.ids,v=>resolve({revision:v.data.revision,artists:v.data.artists}),reject);
       else resolve(row?.value||null);
     };
   });}finally{db.close();}
 },
 async append(account,section,value){
   if(!account||!value)return;
   const id=account+'|'+section+'|'+String(Date.now()).padStart(16,'0')+'-'+crypto.randomUUID();
   const parts=section==='overlay-v8'?await RealWaveStorage.blocks({data:value}):null;
   const db=await this.open();
   try{await new Promise((resolve,reject)=>{
     const tx=db.transaction('views','readwrite'),store=tx.objectStore('views');
     store.add(parts?{id,ids:RealWaveStorage.writeBlocks(store,parts)}:{id,value});
     tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
   });}finally{db.close();}
 }
};
// Public artwork bytes survive renderer restarts; existing entries are retained.
const RealWaveArtworkCache={
 pending:null,
 open(){if(!this.pending)this.pending=new Promise((resolve,reject)=>{const r=indexedDB.open('realwave-artwork-v1',1);r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains('images'))r.result.createObjectStore('images',{keyPath:'url'});};r.onsuccess=()=>resolve(r.result);r.onerror=()=>{this.pending=null;reject(r.error);};});return this.pending;},
 async read(url){const db=await this.open();return new Promise((resolve,reject)=>{const r=db.transaction('images','readonly').objectStore('images').get(url);r.onsuccess=()=>resolve(r.result?.blob||null);r.onerror=()=>reject(r.error);});},
 async remember(url,blob){const db=await this.open();return new Promise((resolve,reject)=>{const tx=db.transaction('images','readwrite'),store=tx.objectStore('images'),r=store.getKey(url);r.onsuccess=()=>{if(r.result===undefined)store.add({url,blob,at:Date.now()});};tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);});}
};
