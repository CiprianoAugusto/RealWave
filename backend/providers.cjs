'use strict';
const rwText=require('../lib/language.cjs');

const {norm,parse,json}=require('./database.cjs');
const DAY=86400000;
const root={musicbrainz:'https://musicbrainz.org/ws/2/',listenbrainz:'https://api.listenbrainz.org/1/',labs:'https://labs.api.listenbrainz.org/',audiodb:'https://www.theaudiodb.com/api/v1/json/123/'};
const waits={musicbrainz:1600,listenbrainz:1250,labs:2000,audiodb:2200};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
function exactArtist(candidates,name){const exact=candidates.filter(a=>norm(a.name||a.strArtist)===norm(name));return exact.length===1?exact[0]:null;}
function spotifyMatch(artist,id){return (artist.relations||[]).some(r=>{try{const u=new URL(r.url?.resource);return u.hostname==='open.spotify.com'&&u.pathname.replace(/\/$/,'')==='/artist/'+id;}catch{return false;}});}
function retryAfter(value,now=Date.now()){if(!value)return 60000;if(/^\d+$/.test(value))return Number(value)*1000;const t=Date.parse(value);return Number.isFinite(t)?Math.max(1000,t-now):60000;}
class Providers {
  constructor(db,{settings=()=>({}),fetcher=fetch,now=Date.now}={}){this.db=db;this.settings=settings;this.fetcher=fetcher;this.now=now;this.chains=new Map();this.throttles=new Map();}
  async request(source,path,params={},payload){
    const previous=this.chains.get(source)||Promise.resolve();
    const promise=previous.catch(()=>{}).then(async()=>{
      const state=this.db.get('SELECT * FROM provider_state WHERE source=?',source),now=this.now();
      if(state?.pause_until>now)throw Object.assign(Error(rwText("Source paused.")),{retryAt:state.pause_until,status:429});
      const delay=(state?.last_started||0)+waits[source]-now;if(delay>0)await sleep(delay);
      if(this.settings().activityPaused)throw Object.assign(Error(rwText("RealWave activity paused.")),{retryAt:this.now()+60000});
      const url=new URL(path,root[source]);
      url.search=new URLSearchParams({...params,...(source==='musicbrainz'?{fmt:'json'}:{})});
      this.db.run('INSERT INTO provider_state(source,last_started) VALUES(?,?) ON CONFLICT(source) DO UPDATE SET last_started=excluded.last_started',source,this.now());
      try{
        const response=await this.fetcher(url,{...(payload?{method:'POST',body:JSON.stringify(payload)}:{}),headers:{...(payload?{'Content-Type':'application/json'}:{}),'User-Agent':'RealWave/0.13 (personal desktop music library; local-first)','Accept':'application/json'},signal:AbortSignal.timeout(20000)});
        if(response.status===429||response.status===503){
          const strikes=Math.min(7,(this.throttles.get(source)||0)+1);
          this.throttles.set(source,strikes);
          const at=this.now()+Math.max(retryAfter(response.headers.get('retry-after')),2000*2**(strikes-1));
          const message=(''+rwText("Source requested a pause (HTTP")+' ')+response.status+').';
          this.pause(source,at,message);
          // Respect the global pause, then give another entity a turn.
          throw Object.assign(Error(message),{status:response.status,retryAt:at+120000});
        }
        this.throttles.delete(source);
        if([401,403].includes(response.status)){
          const retryAt=this.now()+DAY,message=(''+rwText("Public access unavailable (HTTP")+' ')+response.status+').';
          this.pause(source,retryAt,message);throw Object.assign(Error(message),{retryAt,status:response.status});
        }
        if(!response.ok)throw Object.assign(Error((''+rwText("Source returned HTTP")+' ')+response.status),{status:response.status});
        const body=await response.json();
        this.db.run("UPDATE provider_state SET last_success=?,last_error=NULL,state='ready' WHERE source=?",this.now(),source);return body;
      }catch(e){if(!e.retryAt)this.db.run('UPDATE provider_state SET last_error=?,state=? WHERE source=?',e.message.slice(0,250),'error',source);throw e;}
    });
    this.chains.set(source,promise);return promise;
  }
  pause(source,until,message){this.db.run("INSERT INTO provider_state(source,pause_until,last_error,state) VALUES(?,?,?,'paused') ON CONFLICT(source) DO UPDATE SET pause_until=excluded.pause_until,last_error=excluded.last_error,state='paused'",source,until,message);}
  queueArtist(artist,priority=10){
    for(const source of ['musicbrainz','audiodb']){
      const r=this.db.get("SELECT expires_at FROM source_records WHERE source=? AND entity_id=? AND kind='artist' ORDER BY fetched_at DESC,rowid DESC LIMIT 1",source,artist.id);if(!r||r.expires_at<this.now())this.db.enqueue(source,'artist',artist.id,{},priority,30*DAY);
    }
    if(artist.mbid)this.queueAudience(artist,priority);
    if(artist.mbid)this.db.enqueue('musicbrainz','releases',artist.id,{offset:0},priority+5,7*DAY);
  }
  async execute(job){
    const a=this.db.get('SELECT * FROM artists WHERE id=?',job.entity_id),payload=parse(job.payload)||{};
    if(job.source==='listenbrainz'&&job.kind==='audienceBatch'){
      const artists=this.db.all('SELECT id,mbid FROM artists WHERE id IN (SELECT value FROM json_each(?)) AND mbid IS NOT NULL',json(payload.ids));
      return this.audienceBatch(artists);
    }
    if(job.kind==='albumAudience'){
      const album=this.db.get('SELECT * FROM albums WHERE id=?',job.entity_id);
      if(!album?.mbid||album.source!=='musicbrainz')return;
      const rows=await this.request('listenbrainz','popularity/release-group',{},{release_group_mbids:[album.mbid]});
      const data=rows.find(x=>x.release_group_mbid===album.mbid);
      if(!Number.isSafeInteger(data?.total_user_count)||data.total_user_count<0)return;
      this.db.raw('listenbrainz',album.id,'albumAudience','https://musicbrainz.org/release-group/'+album.mbid,data,DAY);
      this.db.run('INSERT INTO album_audience VALUES(?,?,?,?,?,?)',require('node:crypto').randomUUID(),album.id,'listenbrainz',data.total_user_count,data.total_listen_count||0,this.now());return;
    }
    if(job.kind==='taxonomy'){
      const offset=payload.offset||0,r=await this.request('musicbrainz','genre/all',{offset,limit:100});
      this.db.raw('musicbrainz','taxonomy','genres:'+offset,'https://musicbrainz.org/genres',r,30*DAY);
      for(const g of r.genres||[])this.db.run('INSERT INTO genre_taxonomy VALUES(?,?,?) ON CONFLICT DO NOTHING',norm(g.name),g.name,'musicbrainz');
      if(offset+(r.genres?.length||0)<Number(r['genre-count']||0))this.db.enqueue('musicbrainz','taxonomy','genres',{offset:offset+100},0,30*DAY);return;
    }
    if(job.kind==='newArtists'||job.kind==='debutCandidates'){
      const year=new Date(this.now()).getUTCFullYear(),genre=job.entity_id;
      const query='primarytype:album AND tag:"'+genre.replace(/["\\]/g,' ')+'" AND firstreleasedate:['+year+'-01-01 TO '+new Date(this.now()).toISOString().slice(0,10)+']';
      const result=await this.request('musicbrainz','release-group',{query,limit:50});
      this.db.raw('musicbrainz','genre:'+norm(genre),'debutCandidates','https://musicbrainz.org/search?type=release_group&query='+encodeURIComponent(query),result,7*DAY,.8);
      const candidates=new Map();for(const release of result['release-groups']||[])for(const credit of release['artist-credit']||[])if(credit.artist?.id)candidates.set(credit.artist.id,credit.artist);
      for(const candidate of candidates.values()){const target=this.db.ensureArtist({name:candidate.name,mbid:candidate.id,confidence:.85},'musicbrainz');this.queueArtist(target,job.priority<=1?1:40);}return;
    }
    if(job.kind==='genreReleases'){
      const genre=job.entity_id,from=new Date(this.now()-31*DAY).toISOString().slice(0,10),to=new Date(this.now()).toISOString().slice(0,10);
      const query='primarytype:album AND tag:"'+genre.replace(/["\\]/g,' ')+'" AND firstreleasedate:['+from+' TO '+to+']';
      const result=await this.request('musicbrainz','release-group',{query,limit:50});
      const raw=this.db.raw('musicbrainz','genre:'+norm(genre),'recentAlbums','https://musicbrainz.org/search?type=release_group&query='+encodeURIComponent(query),result,7*DAY,.85);
      for(const r of result['release-groups']||[]){const credit=r['artist-credit']?.find(c=>c.artist?.id);if(!credit)continue;const artist=this.db.ensureArtist({name:credit.artist.name,mbid:credit.artist.id,confidence:.85},'musicbrainz');const album=this.db.album({artist_id:artist.id,mbid:r.id,name:r.title,release_date:r['first-release-date'],primary_type:r['primary-type']?.toLowerCase()||'album',secondary_types:r['secondary-types'],source:'musicbrainz',source_url:'https://musicbrainz.org/release-group/'+r.id});this.db.run('INSERT INTO album_tags VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',album,genre,norm(genre),'musicbrainz',raw);}
      return;
    }
    if(job.kind==='genre')return this.genre(job.entity_id);
    if(!a)throw Error(rwText("Artist missing from database."));
    if(job.source==='musicbrainz'&&job.kind==='artist')return this.musicbrainz(a);
    if(job.source==='musicbrainz'&&job.kind==='releases')return this.releases(a,payload.offset||0);
    if(job.source==='audiodb')return this.audiodb(a);
    if(job.source==='listenbrainz')return this.audience(a);
    if(job.source==='labs')return this.similar(a);
  }
  async musicbrainz(a){
    let id=a.mbid,confidence=a.identity_confidence||0,search;
    if(!id&&a.spotify_id){
      try{const linked=await this.request('musicbrainz','url',{resource:'https://open.spotify.com/artist/'+a.spotify_id,inc:'artist-rels'});const candidates=(linked.relations||[]).filter(r=>r.artist?.id);const ids=[...new Set(candidates.map(r=>r.artist.id))];if(ids.length===1){id=ids[0];confidence=1;}}
      catch(e){if(e.status!==404)throw e;}
    }
    if(!id){
      search=await this.request('musicbrainz','artist',{query:'artist:"'+a.name.replace(/["\\]/g,' ')+'"',limit:5});
      const candidates=search.artists||[],candidate=exactArtist(candidates,a.name);
      if(!candidate){this.db.identityIssue(a.id,'musicbrainz',candidates.map(c=>({mbid:c.id,name:c.name,disambiguation:c.disambiguation,score:c.score})),candidates.length?rwText("Ambiguous name. No automatic match."):rwText("Artist not found."));this.db.raw('musicbrainz',a.id,'artist','https://musicbrainz.org/search?type=artist&query='+encodeURIComponent(a.name),{unresolved:true,candidates:search.artists||[]},7*DAY,0);return;}
      id=candidate.id;confidence=.85;
    }
    const artist=await this.request('musicbrainz','artist/'+id,{inc:'aliases+genres+tags+url-rels+artist-rels'});
    const spotifyUrls=(artist.relations||[]).map(r=>r.url?.resource).filter(u=>u?.includes('open.spotify.com/artist/'));
    if(a.spotify_id&&spotifyUrls.length&&!spotifyMatch(artist,a.spotify_id)){
      this.db.identityIssue(a.id,'musicbrainz',[{mbid:id,name:artist.name,spotifyUrls}],rwText("Source Spotify ID mismatch."));return;
    }
    if(a.spotify_id&&spotifyMatch(artist,a.spotify_id))confidence=1;
    if(!this.db.identifier(a.id,'musicbrainz',id,confidence))return;
    const raw=this.db.raw('musicbrainz',a.id,'artist','https://musicbrainz.org/artist/'+id,artist,30*DAY,confidence);
    this.db.run('UPDATE artists SET mbid=?,type=?,country=?,begin_date=?,end_date=?,identity_confidence=?,updated_at=? WHERE id=?',id,artist.type||null,artist.country||artist.area?.name||null,artist['life-span']?.begin||null,artist['life-span']?.end||null,confidence,this.now(),a.id);
    this.queueAudience({...a,mbid:id},20);
    this.db.addGenres(a.id,artist.genres,'musicbrainz',raw,confidence);
    this.db.addGenres(a.id,artist.tags,'musicbrainz',raw,confidence,'tag');
    for(const r of artist.relations||[]){const target=r.url?.resource || r.artist?.id;if(target)this.db.run('INSERT INTO artist_links VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',a.id,r.type,target,json(r),raw);}
    const liked=this.db.get("SELECT 1 n FROM memberships WHERE artist_id=? AND relation='liked' LIMIT 1",a.id);
    this.db.enqueue('musicbrainz','releases',a.id,{offset:0},liked?4:25,7*DAY);
  }
  async releases(a,offset){
    if(!a.mbid)return;
    const response=await this.request('musicbrainz','release-group',{artist:a.mbid,type:'album|single|ep',inc:'genres+ratings','release-group-status':'website-default',limit:100,offset});
    this.db.raw('musicbrainz',a.id,'releases:'+offset,'https://musicbrainz.org/artist/'+a.mbid+'/releases',response,7*DAY,a.identity_confidence);
    for(const r of response['release-groups']||[]){const rating=r.rating||{};this.db.album({artist_id:a.id,mbid:r.id,name:r.title,release_date:r['first-release-date'],primary_type:r['primary-type']?.toLowerCase(),secondary_types:r['secondary-types'],score:rating.value==null?null:Number(rating.value),votes:Number(rating['votes-count']||0),source:'musicbrainz',source_url:'https://musicbrainz.org/release-group/'+r.id});}
    const count=Number(response['release-group-count']||0),next=offset+(response['release-groups']?.length||0);
    if(next<count&&next>offset)this.db.enqueue('musicbrainz','releases',a.id,{offset:next},30,7*DAY);
    else{
      const albums=this.db.all("SELECT * FROM albums WHERE artist_id=? AND source='musicbrainz' AND primary_type='album'",a.id).filter(x=>!(parse(x.secondary_types)||[]).some(t=>['Compilation','Live','Remix','DJ-mix','Interview','Audiobook'].includes(t)));
      const dated=albums.filter(x=>/^\d{4}/.test(x.release_date||''));
      const complete=albums.length>0&&dated.length===albums.length;
      const debut=dated.map(x=>x.release_date).sort()[0]||null;
      this.db.run('UPDATE artists SET discography_complete=?,debut_date=?,updated_at=? WHERE id=?',complete?1:0,debut,this.now(),a.id);
      if(complete&&debut)this.db.run('UPDATE albums SET verified_debut=1 WHERE artist_id=? AND release_date=? AND primary_type=?',a.id,debut,'album');
    }
  }
  async audiodb(a){
    const response=await this.request('audiodb',a.mbid?'artist-mb.php':'search.php',a.mbid?{i:a.mbid}:{s:a.name});
    const list=response.artists||[],artist=a.mbid?list.find(x=>x.strMusicBrainzID===a.mbid):exactArtist(list,a.name);
    if(!artist){this.db.raw('audiodb',a.id,'artist','https://www.theaudiodb.com/',{unresolved:true},7*DAY,0);return;}
    if(a.mbid&&artist.strMusicBrainzID&&a.mbid!==artist.strMusicBrainzID)return;
    const confidence=a.mbid&&a.mbid===artist.strMusicBrainzID?1:.85;
    const raw=this.db.raw('audiodb',a.id,'artist','https://www.theaudiodb.com/artist/'+artist.idArtist,artist,30*DAY,confidence);
    this.db.identifier(a.id,'audiodb',artist.idArtist,confidence);
    if(artist.strMusicBrainzID&&!a.mbid&&this.db.identifier(a.id,'musicbrainz',artist.strMusicBrainzID,confidence)){this.db.run('UPDATE artists SET mbid=?,identity_confidence=? WHERE id=?',artist.strMusicBrainzID,confidence,a.id);this.db.enqueue('musicbrainz','artist',a.id,{},5,7*DAY);}
    this.db.addGenres(a.id,[artist.strGenre].filter(Boolean),'audiodb',raw,confidence);
    this.db.addGenres(a.id,[artist.strStyle].filter(Boolean),'audiodb',raw,confidence,'style');
    this.db.run('UPDATE artists SET description=COALESCE(?,description),country=COALESCE(?,country),image=COALESCE(image,?),updated_at=? WHERE id=?',artist.strBiographyPT||artist.strBiographyEN||null,artist.strCountry||null,artist.strArtistThumb||null,this.now(),a.id);
    const albums=await this.request('audiodb','album.php',{i:artist.idArtist});
    this.db.raw('audiodb',a.id,'albums','https://www.theaudiodb.com/artist/'+artist.idArtist,albums,7*DAY,confidence);
    for(const r of albums.album||[])this.db.album({artist_id:a.id,mbid:r.strMusicBrainzID||undefined,id:r.strMusicBrainzID?'musicbrainz:'+r.strMusicBrainzID:'audiodb:'+r.idAlbum,name:r.strAlbum,release_date:r.intYearReleased?String(r.intYearReleased):null,primary_type:r.strReleaseFormat?.toLowerCase()||'album',image:r.strAlbumThumb,label:r.strLabel,score:r.intScore==null?null:Number(r.intScore)/2,votes:r.intScoreVotes==null?null:Number(r.intScoreVotes),source:'audiodb',source_url:'https://www.theaudiodb.com/album/'+r.idAlbum});
  }
  queueAudience(a,priority=20){
    if(!a.mbid)return;
    this.db.enqueue('listenbrainz','artist',a.id,{},priority,7*DAY);
    if(priority<=20&&this.db.get("SELECT 1 n FROM memberships WHERE artist_id=? AND relation IN ('followed','liked','album','playlist') LIMIT 1",a.id))
      this.db.enqueue('labs','similar',a.id,{},priority,14*DAY);
  }
  async audience(a){return this.audienceBatch([a]);}
  async audienceBatch(artists){
    const ids=new Map(artists.filter(a=>a.mbid).map(a=>[a.mbid,a.id]));
    if(!ids.size)return;
    const rows=await this.request('listenbrainz','popularity/artist',{},{artist_mbids:[...ids.keys()]});
    if(!Array.isArray(rows))throw Error(rwText("Invalid audience response."));
    this.db.transaction(()=>{
      for(const data of rows){
        const id=ids.get(data.artist_mbid);if(!id)continue;
        this.db.raw('listenbrainz',id,'audience','https://listenbrainz.org/artist/'+data.artist_mbid+'/',data,7*DAY);
        if(Number.isSafeInteger(data.total_user_count)&&data.total_user_count>=0)
          this.db.run('UPDATE artists SET listeners=?,playcount=?,updated_at=? WHERE id=?',data.total_user_count,data.total_listen_count||0,this.now(),id);
      }
    });
  }
  async similar(a){
    if(!a.mbid)return;
    const algorithm='session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';
    const rows=await this.request('labs','similar-artists/json',{},[{artist_mbids:[a.mbid],algorithm}]);
    const matches=rows.filter(r=>r.reference_mbid===a.mbid&&r.artist_mbid!==a.mbid&&r.name&&/^[a-f0-9-]{36}$/i.test(r.artist_mbid)&&r.score>0).sort((x,y)=>y.score-x.score).slice(0,20);
    this.db.transaction(()=>{
      const raw=this.db.raw('listenbrainz',a.id,'similar','https://listenbrainz.org/artist/'+a.mbid+'/',matches,14*DAY);
      for(const [i,c] of matches.entries()){
        const target=this.db.artistByIdentifier('musicbrainz',c.artist_mbid)||this.db.ensureArtist({name:c.name,mbid:c.artist_mbid},'musicbrainz');
        if(target.id===a.id)continue;
        this.db.run('INSERT INTO similarities VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING',a.id,target.id,'listenbrainz',c.score/matches[0].score,raw);
        if(i<2&&!this.db.latestRaw('musicbrainz',target.id,'artist'))this.db.enqueue('musicbrainz','artist',target.id,{},45,30*DAY);
      }
    });
  }
  async genre(name){
    const query='tag:"'+name.replace(/["\\]/g,' ')+'"',result=await this.request('musicbrainz','artist',{query,limit:40});
    const raw=this.db.raw('musicbrainz','genre:'+norm(name),'genre','https://musicbrainz.org/search?type=artist&query='+encodeURIComponent(query),result,7*DAY,.8);
    for(const c of result.artists||[]){
      const tag=c.tags?.find(t=>require('./taste.cjs').canonical(t.name)===require('./taste.cjs').canonical(name));
      if(!tag||!c.name||!c.id)continue;
      const a=this.db.artistByIdentifier('musicbrainz',c.id)||this.db.ensureArtist({name:c.name,mbid:c.id},'musicbrainz');
      this.db.addGenres(a.id,[tag],'musicbrainz',raw,.75);
      this.db.enqueue('listenbrainz','artist',a.id,{},25,7*DAY);
    }
  }
}
module.exports={Providers,exactArtist,spotifyMatch,retryAfter,waits,DAY};
