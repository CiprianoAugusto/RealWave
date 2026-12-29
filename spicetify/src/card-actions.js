  const rwCardFollowing=new Set(),rwCardFollowPending=new Set(),rwCardPlaying=new Set();
  function rwCardArtist(entity,type){if(type==='artist')return entity;return entity.artist&&typeof entity.artist==='object'?entity.artist:entity.artists?.[0]||{id:entity.nativeArtistIds?.[0]||entity.artist_id,name:entity.artist_name};}
  function rwCardArtistId(a){return rwSpotifyId(a)||(/^spotify:[A-Za-z0-9]{22}$/.test(a?.id||'')?a.id.slice(8):'');}
  function rwCardFollowed(a){const id=rwCardArtistId(a);return id?(rwCardFollowing.has(id)||(rwData.overlay?.[id]?.followed??S.artists[id]?.followed??a.followed)===true):a?.followed===true;}
  function rwDiscoveryActions(html,type){
    const template=realDocument.createElement('template');template.innerHTML=html;
    for(const card of template.content.querySelectorAll('button.card')){
      const key=card.dataset.id,entity=rwEntities.get(key);if(!entity)continue;
      const artist=rwCardArtist(entity,type),followed=rwCardFollowed(artist),id=rwCardArtistId(artist),pending=rwCardFollowPending.has(id||key),wrapper=realDocument.createElement('article');wrapper.className='card rw-discovery-card';
      card.replaceWith(wrapper);wrapper.append(card);card.classList.add('rw-discovery-open');
      const attrs=`data-id="${E(key)}" data-kind="${type}"`,label=artist?.name?(''+rwText("Follow")+' ')+artist.name:rwText("Follow artist");
      wrapper.insertAdjacentHTML('beforeend',`<div class="rw-discovery-actions">${type==='album'?btn('rwCardPlay',rwIcon('play')+('<span>'+rwText("Play album")+'</span>'),'secondary',`${attrs} aria-label="${E((''+rwText("Play")+' ')+entity.name)}"`):''}${btn('rwCardFollow',RealWaveBrand.action(followed?'check':'plus')+'<span>'+(followed?rwText("Following|261"):pending?rwText("Following…"):rwText("Follow artist"))+'</span>','secondary',`${attrs} data-follow-artist="${E(id)}" aria-label="${E(followed?(''+rwText("You follow")+' ')+(artist?.name||rwText("this artist")):label)}" ${followed||pending?'disabled':''}`)}</div>`);
    }
    return template.innerHTML;
  }
  let rwCardOverlay=null;
  rwData.onChange(client=>{
    if(rwCardOverlay===client.overlay)return;
    rwCardOverlay=client.overlay;
    for(const id of rwCardFollowing)if(!rwCardFollowPending.has(id))rwCardFollowing.delete(id);
    rwPaintCardFollowing();
  });
  function rwPaintCardFollowing(){for(const b of document.querySelectorAll('[data-action=rwCardFollow]')){const e=rwEntities.get(b.dataset.id);if(!e)continue;const a=rwCardArtist(e,b.dataset.kind),id=rwCardArtistId(a),followed=rwCardFollowed(a),pending=rwCardFollowPending.has(id||b.dataset.id);b.disabled=followed||pending;b.dataset.followArtist=id;b.innerHTML=RealWaveBrand.action(followed?'check':'plus')+'<span>'+(followed?rwText("Following|260"):pending?rwText("Following…"):rwText("Follow artist"))+'</span>';b.setAttribute('aria-label',followed?(''+rwText("You follow")+' ')+(a.name||rwText("this artist")):(''+rwText("Follow")+' ')+(a.name||'artista'));}}
  const rwHandleCards=handle;handle=async(action,b)=>{
    if(action==='rwCardPlay'){
      const key=b.dataset.id;if(rwCardPlaying.has(key))return;const a=rwEntities.get(key);if(!a)throw Error(rwText("Reopen this selection."));rwCardPlaying.add(key);b.disabled=true;
      try{const id=await rwResolve(a,'album');await rwHandleCards('playAlbum',{dataset:{id}});}finally{rwCardPlaying.delete(key);b.disabled=false;}return;
    }
    if(action==='rwCardFollow'){
      const key=b.dataset.id,e=rwEntities.get(key);if(!e)throw Error(rwText("Reopen this selection."));let a=rwCardArtist(e,b.dataset.kind),id=rwCardArtistId(a),pending=id||key;if(rwCardFollowed(a)||rwCardFollowPending.has(pending))return;
      rwCardFollowPending.add(pending);rwPaintCardFollowing();
      try{
        if(!id&&b.dataset.kind==='album'){const albumId=await rwResolve(e,'album'),view=await call('album',{id:albumId});a=view.album?.artists?.[0];if(!a)throw Error(rwText("No artist is listed for this album yet."));e.artist=a;id=rwCardArtistId(a);}
        id||=await rwResolve(a,'artist');if(id!==pending){if(rwCardFollowPending.has(id)){id='';return;}rwCardFollowPending.add(id);}
        if(rwCardFollowing.has(id)||S.artists[id]?.followed===true)return;
        const view=await call('artist',{id});a={...a,...view.artist,id};if(a.followed!==true)await call('saveLibrary',{uris:['spotify:artist:'+id]});
        rwCardFollowing.add(id);S.artists[id]={...S.artists[id],...a,followed:true};if(b.dataset.kind==='album')e.artist={...a,followed:true};else Object.assign(e,{spotify_id:id,followed:true});
        if(rwArtistViews.has(id))rwArtistViews.get(id).artist.followed=true;rwData.profiles.delete(id);rwGraphData=null;
        rwPaintCardFollowing();
        try{await rwLocal('/v1/library/following',{artists:[{...a,followed:true}]});}catch{toast(rwText("Artist followed. The catalog will update on the next sync."));return;}
        rwData.lastOverlayAt=0;await rwData.refresh();toast((''+rwText("You now follow")+' ')+a.name+'.');
      }finally{rwCardFollowPending.delete(pending);if(id)rwCardFollowPending.delete(id);rwPaintCardFollowing();}return;
    }
    const result=await rwHandleCards(action,b);if(action==='followArtist')rwPaintCardFollowing();return result;
  };
