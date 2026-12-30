'use strict';
// Shared by the local catalog and the Spotify search adapter. Credits can
// move between the title and artist fields. Recording versions cannot.
const normalize=s=>String(s||'').normalize('NFKD').replace(/\p{M}/gu,'')
  .toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
const title=t=>String(t.name||t.title||'').trim();
const artist=t=>String(t.artist?.name||t.artists?.[0]?.name||t.artist_name||t.artist||'').trim();
const album=t=>normalize(t.album_name||t.album?.name||(typeof t.album==='string'?t.album:''));
const isrc=t=>String(t.isrc||t.external_ids?.isrc||'').toUpperCase();
function spotifyId(t){
  for(const v of [t?.spotify_id,t?.id,t?.uri]){
    const id=typeof v==='string'&&v.match(/^(?:spotify:(?:track:)?)?([A-Za-z0-9]{22})$/);
    if(id)return id[1];
  }
  return '';
}
function split(t){
  const name=title(t);
  const m=name.match(/^(.+?)\s*(?:\((?:feat(?:uring)?|ft)\.?\s+([^()]+)\)|\[(?:feat(?:uring)?|ft)\.?\s+([^\[\]]+)\]|\s+(?:[-–—]\s*)?(?:feat(?:uring)?|ft)\.?\s+(.+))$/iu);
  const credit=m&&(m[2]||m[3]||m[4]);
  if(!credit||/[\[\]()]|\s[-–—]\s|\b(?:live|remix|remaster(?:ed)?|edit|version|demo|acoustic|instrumental|cover|karaoke)\b/i.test(credit))
    return {base:name,credit:''};
  return {base:m[1].trim(),credit:normalize(credit)};
}
function pick(source,items){
  const by=normalize(artist(source)),s=split(source),base=normalize(s.base);
  if(!by||!base)return null;
  const full=normalize(title(source)),code=isrc(source),duration=Number(source.duration_ms||source.duration);
  let best=null,score=-1,tie=false;
  for(const item of items||[]){
    const id=spotifyId(item);
    if(!id||item.playable===false||item.is_playable===false||item.restrictions)continue;
    const c=split(item);
    if(normalize(c.base)!==base||normalize(artist(item))!==by)continue;
    if(s.credit&&c.credit&&s.credit!==c.credit)continue;
    if(s.credit&&!c.credit&&item.artists?.length>1&&!item.artists.slice(1).some(a=>{
      const guest=normalize(a.name);
      return guest&&(' '+s.credit+' ').includes(' '+guest+' ');
    }))continue;
    const other=isrc(item),ms=Number(item.duration_ms||item.duration);
    if(code&&other&&code!==other)continue;
    if(duration&&ms&&Math.abs(ms-duration)>4000)continue;
    const sameAlbum=!!album(source)&&album(source)===album(item);
    const sameCode=!!code&&code===other;
    if(!sameCode&&album(source)&&album(item)&&!sameAlbum)continue;
    const value=(sameCode?16:0)+(sameAlbum?8:0)+(normalize(title(item))===full?4:0)+(duration&&ms?1:0);
    if(value>score){score=value;best=item;tie=false;}
    else if(value===score&&id!==spotifyId(best)&&!(other&&other===isrc(best)))tie=true;
  }
  return tie?null:best;
}
function queries(t){
  const name=split(t).base.replaceAll('"','').trim(),by=artist(t).replaceAll('"','').trim();
  if(!normalize(name)||!normalize(by))return [];
  return ['track:"'+name+'" artist:"'+by+'"',by+' '+name];
}
module.exports={spotifyId,split,pick,queries};

