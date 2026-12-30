  // Product UI for the local RealWave catalog; Spotify remains the playback backend.
  const rwData=apiBridge.backend;
  let rwLibraryTab='artists',rwSort='name',rwArtistFilter='all',rwYear='',rwAlbumKind='all',rwAudioOpen=false,rwDetail=null,rwDetailHistory=[],rwStatus=rwData?.status||{online:false},rwFeed=rwData?.feed||null;
  const rwEntities=new Map(),rwArtistViews=new Map(),rwAlbumEvidence=new Map(),rwArtistEvidence=new Map();
  const rwStore=(entity,type)=>{const id=entity.id || entity.spotify_id || entity.mbid || type+':'+entity.name;rwEntities.set(id,{...entity,_type:type});return id;};
  const rwSpotifyId=a=>a.spotify_id || (/^[A-Za-z0-9]{22}$/.test(a.id||'')?a.id:'');
  let rwGenreOptionsCache;
  function rwGenres(){
    const c=rwGenreOptionsCache;
    if(c&&c.artists===S.artists&&c.overlay===rwData?.overlay&&c.country===rwCountry&&c.mode===rwGenreMode)return c.list;
    const list=[...new Set(Object.values(S.artists).filter(a=>rwFollowed(a)&&rwCountryMatchesArtist(a)).flatMap(a=>rwBrowseGenres(a.genres)))].sort(new Intl.Collator(rwText.locale).compare);
    rwGenreOptionsCache={artists:S.artists,overlay:rwData?.overlay,country:rwCountry,mode:rwGenreMode,list};
    return list;
  }
  const rwGenreOptions=()=>`<select id="genre" aria-label="${rwText("Genre")}"><option value="">${rwText("All genres")}</option>${rwGenres().map(g=>`<option value="${E(g)}" ${genre===g?'selected':''}>${E(g)}</option>`).join('')}</select>`;
  const rwEmpty=(title,text='')=>`<div class="empty"><h3>${E(title)}</h3>${E(text)}</div>`;
  const rwNumber=n=>new Intl.NumberFormat(rwText.locale,{notation:'compact',maximumFractionDigits:1}).format(n||0);
  function rwMergeGenres(){S.artists={...S.artists};for(const [id,meta] of Object.entries(rwData?.overlay||{}))if(S.artists[id]||meta.followed&&meta.name)S.artists[id]={id,name:meta.name,uri:`spotify:artist:${id}`,...S.artists[id],images:S.artists[id]?.images?.length?S.artists[id].images:meta.image?[{url:meta.image}]:[],genres:[...meta.genres],realwaveId:meta.id,mbid:meta.mbid,listeners:meta.listeners,country:meta.country,followed:meta.followed};}
  function rwAffinityReason(a){
    const e=a.affinityEvidence;
    if(a.curatorReason)return a.curatorReason;
    if(!e?.referenceArtist)return a.name;
    const suffix=e.matchedGenres?.length?' · '+e.matchedGenres.map(RealWaveGenres.styleLabel).join(', '):'';
    return (e.reason==='similar_artist'?(''+rwText("Artist similar to")+' '):(''+rwText("Affinity with")+' '))+e.referenceArtist+suffix;
  }
  function rwArtistCards(artists,limit=Infinity){return `<div class="grid rw-cards">${artists.slice(0,limit).map(a=>{const id=rwStore(a,'artist'),src=a.images?.[0]?.url||a.image;return `<button class="card" data-action="rwArtist" title="${E(rwAffinityReason(a))}" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}"><div class="art rw-artist-art">${image(src,a.name)||`<span>${E(a.name?.slice(0,1)||'◉')}</span>`}</div><h3>${E(a.name)}</h3></button>`;}).join('')}</div>`;}
  function rwAlbumCards(albums,limit=Infinity){return `<div class="grid rw-cards">${albums.slice(0,limit).map(a=>{const id=rwStore(a,'album'),src=a.images?.[0]?.url||a.image,artist=a.artist?.name||a.artists?.map(x=>x.name).join(', ')||a.artist_name||'';return `<button class="card" data-action="rwAlbum" data-id="${E(id)}" data-spotify-id="${E(rwSpotifyId(a))}" title="${E(artist?artist+' · '+a.name:a.name)}"><div class="art">${image(src,a.name)||'<div class="rw-mini-record"></div>'}</div><h3>${E(a.name)}${a.release_date?` <small>· ${E(a.release_date.slice(0,4))}</small>`:''}</h3></button>`;}).join('')}</div>`;}
  function rwTrackRows(tracks){return `<div class="rw-top-tracks">${tracks.map((t,i)=>{const id=rwStore(t,'track');return `<div class="list-row rw-track-row"><span class="rw-row-number">${i+1}</span><button data-action="rwPlayTrack" data-id="${E(id)}" class="rw-play" aria-label="${rwText("Play")} ${E(t.title||t.name)}">▶</button><div class="list-info"><button data-action="rwTrack" data-id="${E(id)}"><h3>${E(t.title||t.name)}</h3></button><p>${E(t.artist_name||t.artist||'')}</p></div><span class="muted">${fmt(t.duration_ms||t.duration)}</span></div>`;}).join('')}</div>`;}
  function rwSection(title,content,caption='',action=''){return `<section class="rw-section"><div class="section-head"><div><h2>${E(title)}</h2>${caption?`<p class="muted compact">${E(caption)}</p>`:''}</div>${action}</div>${content}</section>`;}
  function rwSourceEmpty(type){const jobs=rwStatus.jobs||[],pending=jobs.filter(j=>['pending','running','retry'].includes(j.status)).reduce((n,j)=>n+j.count,0);return rwEmpty(type,pending?rwText("Library details are loading in the background. Picks will appear as data arrives."):rwText("Use Sync RealWave Data in Settings to import your library and load more details."));}
  discover=function(){
    const f=rwFeed,topGenre=f?.genres?.[0]?.name;
    const mixTitle=f?.genreSignal?.ready?(''+rwText("You’ve been playing a lot of")+' ')+f.genreSignal.name:rwText("Explore your styles");
    const recordImage=player?.item?.album?.images?.[0]?.url;
    const hero=rwBanner();
    const search=`<form id="rwHomeSearch" class="toolbar rw-home-search"><input type="search" name="q" aria-label="${rwText("Search catalog")}" placeholder="${rwText("Find an artist, album or song")}" required><select name="type" aria-label="${rwText("Search type")}"><option value="artist">${rwText("Artists")}</option><option value="album">${rwText("Albums")}</option><option value="track">${rwText("Songs")}</option></select><button class="secondary" type="submit">${rwText("Search")}</button></form>`;
    let html=intro(rwText("Discover"),rwText("Your library and the music around it."))+search+hero;
    html+=rwSection(mixTitle,f?.weeklyMix?.length?rwArtistCards(f.weeklyMix):rwSourceEmpty(rwText("Connecting your styles")),rwText("Find and revisit artists through your library and regular listening."));
    html+=rwSection(rwText("New releases"),f?.newReleases?.length?rwAlbumCards(f.newReleases):rwSourceEmpty(rwText("New albums this week and month")),rwText("Recent albums in styles from your library."));
    html+=rwSection(rwText("Albums worth hearing"),f?.worthy?.length?rwAlbumCards(f.worthy):rwEmpty(rwText("Verified recommendations"),rwText("Albums with verifiable ratings and sources. Award claims require confirmation.")),rwText("Community ratings with sources in the details."));
    for(const group of f?.playlists||[])html+=rwSection(rwText("This belongs in “")+group.playlist.name+'”',rwTrackRows(group.tracks),group.genres.slice(0,3).join(' · '),btn('rwPlaylistSuggestions',rwText("View picks"),'secondary','data-id="'+E(group.playlist.id)+'"'));
    if(!f?.playlists?.length)html+=rwSection(rwText("This belongs in your playlist"),rwSourceEmpty(rwText("Tracks that fit your playlists")));
    html+=rwSection(rwText("New artists"),f?.newArtists?.length?rwArtistCards(f.newArtists):rwEmpty(rwText("First chapters of a new catalog"),rwText("Requires a debut album this year, verified discography and recorded listeners.")));
    html+=rwSection(rwText("Beyond the mainstream"),f?.outsideMainstream?.length?rwArtistCards(f.outsideMainstream):rwSourceEmpty(rwText("Lesser-known artists that fit your taste")));
    if(f?.rediscover?.length)html+=rwSection(rwText("It’s been a while"),rwArtistCards(f.rediscover),rwText("Last recorded play over three months ago."));
    return html;
  };
  function rwLibraryTools(extra=''){return `<div class="toolbar"><input type="search" id="query" value="${E(query)}" placeholder="${rwText("Filter your library")}" aria-label="${rwText("Filter library")}">${rwGenreOptions()}${extra}</div>`;}
  function rwArtistLibrary(){let artists=Object.values(S.artists).filter(a=>a.name);
    if(rwArtistFilter==='playlists'){
      const byId=new Map(artists.map(a=>[a.id,a]));
      for(const t of allTracks())for(const a of t.artists||[])if(a.name&&!byId.has(a.id))byId.set(a.id,a);
      artists=[...byId.values()];
    }
    if(rwArtistFilter!=='playlists')artists=artists.filter(rwFollowed);if(rwCountry)artists=artists.filter(rwCountryMatchesArtist);
    if(rwLetter)artists=artists.filter(a=>{const first=a.name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').charAt(0).toUpperCase();return rwLetter==='#'?!/[A-Z]/.test(first):first===rwLetter;});
    if(query)artists=artists.filter(a=>(a.name+' '+(a.genres||[]).join(' ')).toLowerCase().includes(query.toLowerCase()));if(genre)artists=artists.filter(a=>rwMatchesGenres(a.genres));if(rwArtistFilter==='followed')artists=artists.filter(a=>a.followed);if(rwArtistFilter==='playlists'){const ids=new Set(S.playlists.flatMap(p=>(p.items||[]).flatMap(x=>S.tracks[x.id]?.artists?.map(a=>a.id)||[])));artists=artists.filter(a=>ids.has(a.id));}
    const compare=new Intl.Collator(rwText.locale).compare;
    artists.sort((a,b)=>rwSort==='listeners'?(b.listeners||0)-(a.listeners||0):compare(a.name||'',b.name||''));
    return `<div class="rw-alphabet">${['#',...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map(letter=>`<button data-action="rwLetter" data-id="${letter}" class="${rwLetter===letter?'active':''}">${letter}</button>`).join('')}</div>`+rwLibraryTools(`<select id="rwArtistFilter"><option value="all">${rwText("Followed artists")}</option><option value="playlists" ${rwArtistFilter==='playlists'?'selected':''}>${rwText("Playlist artists")}</option></select><select id="rwSort"><option value="name">${rwText("Name")}</option><option value="listeners" ${rwSort==='listeners'?'selected':''}>${rwText("Listeners")}</option></select>`)+(artists.length?rwWindow(artists,items=>rwArtistCards(items)):`${rwEmpty(rwText("No artists in this selection"))}`);
  }
  function rwAlbumLibrary(){let albums=RealWaveListening.visibleAlbums(S.albums,rwShowLive()).filter(rwCountryMatchesAlbum).filter(a=>!query||(a.name+' '+a.artists?.map(x=>x.name).join(' ')).toLowerCase().includes(query.toLowerCase()));if(genre)albums=albums.filter(a=>a.artists?.some(x=>rwMatchesGenres(S.artists[x.id]?.genres)));if(rwYear)albums=albums.filter(a=>a.release_date?.startsWith(rwYear));albums.sort((a,b)=>rwSort==='date'?(b.release_date||'').localeCompare(a.release_date||''):(a.name||'').localeCompare(b.name||''));const years=[...new Set(S.albums.map(a=>a.release_date?.slice(0,4)).filter(Boolean))].sort().reverse();return rwLibraryTools(`<select id="rwYear"><option value="">${rwText("All years")}</option>${years.map(y=>`<option ${rwYear===y?'selected':''}>${E(y)}</option>`).join('')}</select><select id="rwSort"><option value="name">${rwText("Name")}</option><option value="date" ${rwSort==='date'?'selected':''}>${rwText("Release")}</option></select>`)+(albums.length?rwWindow(albums,items=>rwAlbumCards(items)):rwEmpty(rwText("No albums in this selection")));}
  function rwPlaylistLibrary(){const playlists=S.playlists.filter(p=>rwCountryMatchesPlaylist(p)&&p.name?.trim()&&(!query||p.name.toLowerCase().includes(query.toLowerCase()))&&(!genre||p.items?.some(x=>S.tracks[x.id]&&rwMatchesGenres(artistGenres(S.tracks[x.id])))));return rwLibraryTools(btn('newPlaylist',('+ '+rwText("Create playlist")+''),'primary'))+`<section class="panel">${playlists.map(p=>`<div class="list-row">${image(p.image)||'<div class="art-placeholder">☷</div>'}<div class="list-info"><button data-action="openPlaylist" data-id="${E(p.id)}"><h3>${E(p.name)}</h3></button><p>${p.items?.length||p.total||0} ${rwText("tracks")}</p></div>${p.owner?.id===S.user?.id?btn('rwPlaylistSuggestions',('✦ '+rwText("Suggestions")+''),'secondary','data-id="'+E(p.id)+'"'):''}</div>`).join('')||rwEmpty(rwText("No playlists in this selection"))}</section>`;}
  playlistDetail=function(){const p=S.playlists.find(x=>x.id===selected);if(!p)return rwPlaylistLibrary();const tracks=p.items.map(x=>S.tracks[x.id]).filter(Boolean);return `<div class="toolbar">${btn('backPlaylists','← Playlists','subtle')}</div>`+intro(p.name,p.description||'',tracks.length+(' '+rwText("tracks")+''))+`<div class="toolbar">${btn('playPlaylist',('▶ '+rwText("Play")+''),'primary')}${p.owner?.id===S.user?.id?btn('rwPlaylistSuggestions',('✦ '+rwText("This belongs in this playlist")+''),'secondary','data-id="'+E(p.id)+'"'):''}${btn('refreshPlaylist',('↻ '+rwText("Refresh")+''),'subtle')}</div>`+searchbar(rwGenreOptions())+rows(filterTracks(tracks));};
  library=function(){
    const tabs=[['artists',rwText("Artists")],['playlists','Playlists'],['albums',rwText("Albums")],['tracks',rwText("Songs")],['genres',rwText("Genres")]];
    let html=intro(rwText("Library"),rwText("Your music by artist, release, track and style."))+`<div class="tabs rw-library-tabs">${tabs.map(([id,name])=>`<button data-rw-library="${id}" class="${rwLibraryTab===id?'active':''}">${name}</button>`).join('')}</div>`;
    if(rwLibraryTab==='artists')return html+rwArtistLibrary();
    if(rwLibraryTab==='playlists')return html+(selected?playlistDetail():rwPlaylistLibrary());
    if(rwLibraryTab==='albums')return html+rwAlbumLibrary();
    if(rwLibraryTab==='tracks')return html+`<div class="toolbar"><select id="rwTracksScope"><option value="all">${rwText("All songs")}</option><option value="liked" ${filter==='liked'?'selected':''}>${rwText("Likes")}</option></select></div>`+searchbar(rwGenreOptions())+rows(filterTracks(filter==='liked'?S.likedIds.map(id=>S.tracks[id]).filter(Boolean):allTracks()));
    const counts=new Map();for(const a of Object.values(S.artists))if(rwFollowed(a)&&rwCountryMatchesArtist(a))for(const g of rwBrowseGenres(a.genres))counts.set(g,(counts.get(g)||0)+1);const genres=[...counts.keys()].sort((a,b)=>a.localeCompare(b,rwText.locale)).filter(g=>!query||g.toLowerCase().includes(query.toLowerCase()));return html+`<div class="toolbar"><input type="search" id="query" value="${E(query)}" placeholder="${rwText("Find a genre")}"></div>`+(genres.length?rwWindow(genres,slice=>`<div class="grid rw-genre-grid">${slice.map(g=>`<button class="rw-genre-card" data-action="rwGenre" data-id="${E(g)}"><span>◉</span><h3>${E(g)}</h3><small>${counts.get(g)} ${rwText("artists")}</small></button>`).join('')}</div>`):rwSourceEmpty(rwText("Your styles will appear here")));
  };
  const rwNativeNav=nav;
  add=function(id){modal(`<h2>${rwText("Add song to playlist")}</h2><div class="choose-list">${S.playlists.filter(p=>p.name?.trim()&&writable(p)).map(p=>`<div class="list-row"><div class="list-info"><b>${E(p.name)}</b></div>${btn('addRemote',rwText("Add +"),'secondary','data-id="'+E(p.id)+'" data-track="'+E(id)+'"')}</div>`).join('')||('<p class="muted">'+rwText("No editable playlists found in this sync.")+'</p>')}</div>`);};
  catalog=function(){modal(`<h2>${rwText("Find music")}</h2><form id="catalogForm" class="form"><div class="form-row"><label>${rwText("Search|1009")}<input name="q" required placeholder="${rwText("Artist, album or track")}"></label><label>${rwText("Type")}<select name="type"><option value="artist">${rwText("Artists")}</option><option value="album">${rwText("Albums")}</option><option value="track">${rwText("Songs")}</option></select></label></div><button class="primary">${rwText("Search")}</button></form><div id="catalogResults" class="mt"></div>`);
    let sequence=0;
    $('#catalogForm').onsubmit=safe(async e=>{
      e.preventDefault();
      const form=new FormData(e.target),type=form.get('type'),q=String(form.get('q')).trim();
      const output=$('#catalogResults'),request=++sequence;
      const active=()=>sequence===request&&output===$('#catalogResults');
      const key=name=>String(name||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
      const query=key(q);
      const followed=type==='artist'&&query?Object.values(S.artists||{}).filter(a=>rwFollowed(a)&&rwSpotifyId(a)&&key(a.name).includes(query))
        .sort((a,b)=>Number(key(b.name)===query)-Number(key(a.name)===query)).slice(0,20):[];
      const local=followed.length?rwArtistCards(followed):'';
      output.innerHTML=local+'<p role="status">'+rwText("Searching catalog…")+'</p>';
      try{
        const result=await call('search',{q,type});
        if(!active())return;
        const seen=new Set(followed.map(rwSpotifyId));
        const items=type==='artist'?[...followed,...result.items.filter(a=>!seen.has(rwSpotifyId(a)))]:result.items;
        output.innerHTML=items.length?(type==='artist'?rwArtistCards(items):type==='album'?rwAlbumCards(items):rwTrackRows(items)):rwEmpty(rwText("No matches"));
        load(false).catch(()=>{});
      }catch(error){
        if(active())output.innerHTML=local+'<p class="notice" role="alert">'+E(error.message)+' '+rwText("Try searching again.")+'</p>';
      }
    });
  };
  nav=(next,id=null)=>{if(next==='artists'||next==='playlists'){rwLibraryTab=next;rwNativeNav('library',id);}else if(next==='collections')rwNativeNav('library');else rwNativeNav(next,id);};
  const rwLoad=load;load=async(renderNow=true)=>{await rwLoad(false);rwMergeGenres();if(renderNow)render();const chip=document.querySelector('.connect');chip.textContent=S.user?.display_name||'RealWave Data';chip.dataset.action='rwSettings';};
  settings=function(){
    const status=rwStatus,jobs=status.jobs||[],pending=jobs.filter(x=>['pending','running','retry'].includes(x.status)).reduce((n,x)=>n+x.count,0),done=jobs.filter(x=>x.status==='complete').reduce((n,x)=>n+x.count,0);
    return intro('RealWave Data',rwText("Your music catalog, sources and history."))+`<div class="split"><section class="panel"><h2>${rwText("Sync library")}</h2><p class="muted">${rwText("Imports followed artists, songs, albums and playlists, including the artists on those playlists.")}</p><div class="toolbar">${btn('rwSyncData',rwData?.scan?rwText("Syncing…"):'↻ Sync RealWave Data','primary',rwData?.scan?'disabled':'')}${btn('rwRefresh',rwText("Refresh picks"))}</div><p class="rw-sync-progress">${E(rwData?.scanProgress||'')}</p><div class="stats"><div><b>${status.artists||0}</b><small>${rwText("Library artists")}</small></div><div><b>${status.enriched||0}</b><small>${rwText("With genres")}</small></div><div><b>${status.playlists||0}</b><small>${rwText("Imported playlists")}</small></div></div><p class="muted">${done} ${rwText("completed tasks")} · ${pending} ${rwText("pending")}</p>${status.sync?.state==='partial'?('<p class="notice">'+rwText("Spotify could not read some playlists. Available tracks and earlier records are safe.")+'</p>'):''}</section><section class="panel"><h2>${rwText("Sources and updates")}</h2><div class="rw-source-list"><p><b>MusicBrainz</b><span>${rwText("Identity, genres, discography and dates.")}</span></p><p><b>ListenBrainz</b><span>${rwText("Audience and similar artists.")}</span></p><p><b>TheAudioDB</b><span>${rwText("Biographies, styles, images and albums.")}</span></p></div><form id="rwDataSettings" class="form"><label>${rwText("Refresh recommendations")}<select name="cadenceDays">${[3,4,7].map(n=>`<option value="${n}" ${Number(status.settings?.cadenceDays||4)===n?'selected':''}>${rwText("Every")} ${n} ${rwText("days")}</option>`).join('')}</select></label><button class="secondary">${rwText("Save settings")}</button></form></section></div><section class="panel mt"><h2>${rwText("Your library and its sources")}</h2><p class="muted">${rwText("The first sync may take hours for large libraries. Background tasks respect source limits and resume after interruptions. Missing details remain unknown.")}</p><p class="muted">${rwText("RealWave records plays from now on. A three-month gap requires an observed date. Awards and reviews require independent evidence.")}</p><p class="muted">${status.ambiguous||0} ${rwText("artists with uncertain matches. Ambiguous names require additional evidence.")}</p>${!status.online?('<p class="notice">'+rwText("RealWave Data did not respond. Playback and your Spotify library remain available.")+'</p>'):''}</section>`;
  };
  function rwBackButton(){return rwDetailHistory.length?`<div class="toolbar">${btn('rwDetailBack','← '+({artist:rwText("Artist"),album:rwText("Album"),track:rwText("Track")}[rwDetailHistory.at(-1).type]||rwText("Back")),'subtle')}</div>`:'';}
  const rwDrawAlbum=drawAlbum;drawAlbum=(d,id)=>{rwDrawAlbum(d,id);const a=d.album,artist=a.artists?.[0];$('#modal').insertAdjacentHTML('afterbegin',rwBackButton()||(artist?.id?`<div class="toolbar">${btn('artist','← '+artist.name,'subtle','data-id="'+E(artist.id)+'"')}</div>`:''));const line=$('#modal .detail-head > div p:not(.eyebrow)');if(line&&a.artists?.length)line.innerHTML=a.artists.map(a=>`<button data-action="artist" data-id="${E(a.id)}">${E(a.name)}</button>`).join(' · ');const evidence=rwAlbumEvidence.get(id);if(evidence?.type==='community_rating')$('#modal').insertAdjacentHTML('beforeend',`<section class="notice"><b>${rwText("Why it’s worth hearing")}</b><p>${E(evidence.score)} de ${E(evidence.scale||5)} em ${E(evidence.votes)} ${rwText("community ratings.")} ${/^https:\/\//.test(evidence.url||'')?`<a href="${E(evidence.url)}" target="_blank" rel="noreferrer">${rwText("View source")} ${E(evidence.source)}</a>`:''}</p></section>`);};
  const rwDrawTrack=drawTrack;drawTrack=(d,id)=>{rwDrawTrack(d,id);$('#modal').insertAdjacentHTML('afterbegin',rwBackButton());};
  drawArtist=function(d,id){
    rwArtistViews.set(id,d);const a=d.artist,dbArtist=rwData?.profiles.get(id)?.value,genres=dbArtist?.genreOverride?(dbArtist.genres||[]).map(g=>g.name):[...new Set([...(S.artists[id]?.genres||a.genres||[]),...(dbArtist?.genres||[]).map(g=>g.name)])],top=d.topTracks?.length?d.topTracks:dbArtist?.topTracks||[],bio=a.biography||dbArtist?.description||'',albums=rwArtistAlbumSelection(d.albums||[],id),singles=d.singles?rwArtistAlbumSelection(d.singles,id):albums.filter(x=>['single','ep'].includes(x.album_type)),similar=d.similarArtists?.length?d.similarArtists:dbArtist?.similar||[];
    modal(rwBackButton()+`<div class="detail-head">${image(a.images?.[0]?.url)}<div><p class="eyebrow">${rwText("ARTIST · SPOTIFY")}</p><h2>${E(a.name)}</h2>${tags(genres)}</div></div><div class="toolbar">${btn('followArtist',a.followed===true?rwText("Following artist"):a.followed===false?rwText("Follow artist"):rwText("Checking your library…"),'secondary','data-id="'+E(id)+'" '+(a.followed===undefined?'disabled':''))}</div><h3 class="rw-modal-section-title">${rwText("Top tracks")}</h3>${top.length?rwTrackRows(top.slice(0,3)):('<p class="muted">'+rwText("Top tracks unavailable so far.")+'</p>')}${bio?`<section class="rw-biography"><p>${E(bio)}</p></section>`:''}<div class="section-head"><h3 class="rw-modal-section-title">${rwText("Albums")}</h3><label class="rw-live-switch"><input id="rwShowLive" type="checkbox" role="switch" ${rwShowLive()?'checked':''}><span>${rwText("Show live albums")}</span></label></div>${albums.length?rwAlbumCards(albums.filter(x=>!['single','ep'].includes(x.album_type))):('<p class="muted">'+rwText("No albums available here.")+'</p>')}<div class="section-head"><h3 class="rw-modal-section-title">${rwText("Singles and EPs")}</h3></div>${singles.length?rwAlbumCards(singles):('<p class="muted">'+rwText("No singles available here.")+'</p>')}<div class="section-head"><h3 class="rw-modal-section-title">${rwText("Similar artists")}</h3></div>${similar.length?rwArtistCards(similar,12):('<p class="muted">'+rwText("Connections appear as sources supply details.")+'</p>')}${dbArtist?.sources?.length?`<details class="rw-sources"><summary>${rwText("Sources")}</summary>${dbArtist.sources.filter(s=>['spotify','musicbrainz','audiodb','listenbrainz','chatgpt-web'].includes(s.source)&&/^https:\/\//.test(s.url)).map(s=>`<p><a href="${E(s.url)}" target="_blank" rel="noreferrer">${E(s.source)}</a> · ${new Date(s.fetchedAt).toLocaleDateString(rwText.locale)}</p>`).join('')}</details>`:''}`);
  };
  const rwOpenArtist=detailArtist,rwOpenAlbum=detailAlbum,rwOpenTrack=detail;
  async function rwOpen(type,id,push=true){if(!$('#dialog').open){rwDetail=null;rwDetailHistory=[];}if(push&&rwDetail&&(rwDetail.type!==type||rwDetail.id!==id))rwDetailHistory.push(rwDetail);rwDetail={type,id};const fn={artist:rwOpenArtist,album:rwOpenAlbum,track:rwOpenTrack}[type];const result=fn(id);if(type==='artist'&&rwData){const previous=rwData.profiles.get(id)?.value;rwData.profile(id).then(value=>{if(value!==previous&&rwDetail?.type==='artist'&&rwDetail.id===id&&$('#dialog').open&&rwArtistViews.has(id))drawArtist(rwArtistViews.get(id),id);}).catch(()=>{});}await result;if(type==='artist'&&rwArtistViews.has(id)){const view=rwArtistViews.get(id),artist=view.spotifyArtist?{...view.spotifyArtist,_nativeVerified:true}:{id,name:view.artist.name};rwData?.request('/v1/observe',{method:'POST',body:{artist,topTracks:(view.recommendationTracks||view.topTracks||[]).slice(0,10).map(t=>({id:t.id,name:t.name||t.title,album:t.album?.name||t.album,albumId:t.album?.id||t.albumId,image:t.image,duration_ms:t.duration_ms||t.duration})),accountId:rwData.accountId,following:typeof view.artist.followed==='boolean'?view.artist.followed:undefined}}).catch(()=>{});}return result;}
  detailArtist=id=>rwOpen('artist',id);detailAlbum=id=>rwOpen('album',id);detail=id=>rwOpen('track',id);
  const rwResolvingTracks=new Map();
  async function rwResolveTrack(entity){
    const direct=RealWaveRecordings.spotifyId(entity);
    if(direct)return direct;
    const queries=RealWaveRecordings.queries(entity);
    const key=JSON.stringify([entity.id,queries,entity.isrc,entity.duration_ms,entity.album_name]);
    if(rwResolvingTracks.has(key))return rwResolvingTracks.get(key);
    const pending=(async()=>{
      const candidates=[];
      for(const q of queries){
        const result=await call('search',{q,type:'track'});
        candidates.push(...(result?.items||[]));
        const match=RealWaveRecordings.pick(entity,candidates);
        if(!match)continue;
        const id=RealWaveRecordings.spotifyId(match);
        entity.spotify_id=id;
        return id;
      }
      throw Error(rwText("No reliable match. Try searching the catalog."));
    })();
    rwResolvingTracks.set(key,pending);
    try{return await pending;}finally{rwResolvingTracks.delete(key);}
  }
  async function rwResolve(entity,type){
    if(type==='track')return rwResolveTrack(entity);
    const direct=rwSpotifyId(entity);if(direct)return direct;const q=type==='artist'?entity.name:'album:"'+entity.name.replaceAll('"','')+'" artist:"'+(entity.artist?.name||entity.artist_name||entity.artists?.[0]?.name||'').replaceAll('"','')+'"';const response=await call('search',{q,type});const normalize=s=>String(s||'').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();const name=normalize(entity.name||entity.title),expectedArtist=normalize(entity.artist_name||entity.artist?.name||entity.artists?.[0]?.name||entity.artist||'');const found=response.items.filter(x=>normalize(x.name||x.title)===name&&(!expectedArtist||normalize(x.artist||x.artists?.map(a=>a.name).join(' ')||'').includes(expectedArtist)));if(type==='artist'&&found.length>1)throw Error(rwText("Several artists share this name. Choose one in search."));if(!found.length)throw Error(rwText("No reliable match. Try searching the catalog."));return found[0].id;}
  const rwHandle=handle;handle=async(action,b)=>{
    const id=b?.dataset.id;
    if(action==='rwSettings'){nav('settings');return;}
    if(action==='rwSyncData'){if(!rwData)throw Error(rwText("Local service not configured."));await rwData.sync();await load();toast(rwData.scanProgress);return;}
    if(action==='rwRefresh'){
      if(!rwData)throw Error(rwText("Local service not configured."));
      if(rwData.forcing)return;
      b.disabled=true;b.textContent=rwText("Refreshing suggestions…");
      const previous=rwFeed?.id;
      try{
        rwFeed=await rwData.discover(true);
        toast(rwFeed?.id===previous?rwText("This selection is still under review."):rwFeed?.curationPending?rwText("Local picks updated. The curator is reviewing them."):rwText("Suggestions updated."));
        render();
      }finally{b.disabled=false;b.textContent=rwText("Refresh suggestions now");}
      return;
    }
    if(action==='rwStudio'){const request=++detailRequest;rwAudioOpen=true;modal(studio());nativeAudio=await call('nativeAudio');if(request===detailRequest&&rwAudioOpen&&$('#dialog').open)modal(studio());return;}
    if(action==='rwGenre'){genre=rwGenreMode==='broad'?RealWaveGenres.family(id):id;rwLibraryTab='artists';selected=null;query='';offset=0;page='library';rwSavePreferences();render();return;}
    if(action==='rwArtist'){const a=rwEntities.get(id);const nativeId=b.dataset.spotifyId||await rwResolve(a,'artist');if(a.evidence)rwArtistEvidence.set(nativeId,a.evidence);await detailArtist(nativeId);return;}
    if(action==='rwAlbum'){const a=rwEntities.get(id);const nativeId=b.dataset.spotifyId||await rwResolve(a,'album');if(a.evidence)rwAlbumEvidence.set(nativeId,a.evidence);await detailAlbum(nativeId);return;}
    if(action==='rwTrack'||action==='rwPlayTrack'){const t=rwEntities.get(id),nativeId=await rwResolve(t,'track');if(action==='rwTrack')await detail(nativeId);else{await call('play',{uris:['spotify:track:'+nativeId],albumId:t.albumId||t.album?.id||t.album_spotify_id});await poll();}return;}
    if(action==='rwDetailBack'){const previous=rwDetailHistory.pop();if(previous)await rwOpen(previous.type,previous.id,false);return;}
    if(action==='rwPlaylistSuggestions'){const r=await rwData.request('/v1/playlist/recommendations?accountId='+encodeURIComponent(rwData.accountId)+'&id='+encodeURIComponent(id));modal(`<h2>${rwText("This belongs in “")}${E(r?.playlist.name||rwText("your playlist"))}”</h2>${r?.tracks.length?rwTrackRows(r.tracks):('<p class="muted">'+rwText("No popular tracks match the available metadata yet. Background updates will continue.")+'</p>')}`);return;}
    if(action==='close')rwAudioOpen=false;
    const result=await rwHandle(action,b);if(rwAudioOpen&&$('#dialog').open&&['nativeEqToggle','nativePreset'].includes(action))modal(studio());return result;
  };
  document.addEventListener('click',safe(async e=>{const tabButton=e.target.closest('[data-rw-library]');if(tabButton){rwLibraryTab=tabButton.dataset.rwLibrary;selected=null;query='';genre='';offset=0;render();}}));
  document.addEventListener('submit',safe(async e=>{
    if(e.target.id==='rwHomeSearch'){e.preventDefault();const data=new FormData(e.target);catalog();$('#catalogForm input[name="q"]').value=data.get('q');$('#catalogForm select[name="type"]').value=data.get('type');$('#catalogForm').requestSubmit();}
    if(e.target.id==='rwDataSettings'){e.preventDefault();const f=new FormData(e.target),body={cadenceDays:Number(f.get('cadenceDays'))};await rwData.request('/v1/settings',{method:'POST',body});await rwData.refresh();await rwData.discover();toast(rwText("Settings saved locally."));}
  }));
  document.addEventListener('change',e=>{if(e.target.id==='rwArtistFilter')rwArtistFilter=e.target.value;else if(e.target.id==='rwYear')rwYear=e.target.value;else if(e.target.id==='rwSort')rwSort=e.target.value;else if(e.target.id==='rwTracksScope')filter=e.target.value;else return;offset=0;render();});
  $('#dialog').addEventListener('click',e=>{if(e.target!==$('#dialog'))return;const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();});
  $('#dialog').addEventListener('close',()=>{if($('#dialog').open)return;rwAudioOpen=false;rwDetail=null;rwDetailHistory=[];detailRequest++;});
  let rwLastScan='',rwLastOverlay=null,rwEditionPaint=null;
  function rwPaintEdition(){
    if(rwEditionPaint)return;
    const paint=()=>{
      rwEditionPaint=null;
      if(page!=='discover')return;
      if(busy||$('#dialog').open||['INPUT','TEXTAREA','SELECT'].includes(root.activeElement?.tagName)){
        rwEditionPaint=setTimeout(paint,500);return;
      }
      rwAfterInteraction('edition',()=>{if(page==='discover')render();});
    };
    paint();
  }
  rwData?.onChange(client=>{const previous=rwFeed,overlayChanged=rwLastOverlay!==client.overlay,feedChanged=rwFeed?.id!==client.feed?.id||rwFeed?.radarRevision!==client.feed?.radarRevision,settingsChanged=rwStatus.settings?.activityPaused!==client.status.settings?.activityPaused;rwStatus=client.status;rwFeed=client.feed;
    if(feedChanged){rwReleaseData=client.feed;rwAdditions=client.feed?.additions;
      if(client.feed?.additionsPending){rwInsightAdditionsRevision=null;setTimeout(rwFetchInsights,0);}rwHighlightIndex=0;if(page==='discover')rwPaintEdition();}
    else if(page==='discover'&&previous!==rwFeed&&previous?.playlistRevision!==rwFeed?.playlistRevision){
      rwAfterInteraction('playlist-sections',()=>rwRefreshPlaylists(previous?.playlists));
    }
    const scanState=String(!!client.scan)+'|'+client.scanProgress;
    if(page==='settings'&&rwLastScan!==scanState){
      const line=$('.rw-sync-progress'),button=$('.rw-settings-grid [data-action=rwSyncData]');
      if(line)line.textContent=client.scanProgress||'';
      if(button){button.disabled=!!client.scan;button.textContent=client.scan?rwText("Checking…"):rwText("Check for updates");}
    }
    rwLastScan=scanState;if(rwLastOverlay!==client.overlay){rwLastOverlay=client.overlay;rwMergeGenres();}const focused=root.activeElement;if(!busy&&!$('#dialog').open&&!['INPUT','TEXTAREA','SELECT'].includes(focused?.tagName)&&(page==='settings'&&settingsChanged||page==='library'&&overlayChanged))render();const progress=$('#progress'),text=client.scan?client.scanProgress:'';if(progress.textContent!==text)progress.textContent=text;});
  page='discover';
