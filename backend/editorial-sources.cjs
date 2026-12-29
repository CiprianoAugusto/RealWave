'use strict';
const {norm}=require('./database.cjs');
// User-selected editorial ecosystem. Aggregators are research aids, not critics.
const rows=[
 ['All About Jazz','allaboutjazz.com','América do Norte'],['Metal Injection','metalinjection.net','América do Norte'],['BrooklynVegan','brooklynvegan.com','América do Norte'],
 ['Pitchfork','pitchfork.com','América do Norte'],['Stereogum','stereogum.com','América do Norte'],['NPR Music','npr.org','América do Norte'],['Bandcamp Daily','daily.bandcamp.com','Global'],['The FADER','thefader.com','América do Norte'],['Exclaim!','exclaim.ca','América do Norte'],
 ['Rolling Stone Brasil','rollingstone.com.br','Brasil'],['Tenho Mais Discos Que Amigos!','tenhomaisdiscosqueamigos.com','Brasil'],['Popload','popload.com.br','Brasil'],['Noize','noize.com.br','Brasil'],['Miojo Indie','musicainstantanea.com.br','Brasil'],['Scream & Yell','screamyell.com.br','Brasil'],
 ['Remezcla','remezcla.com','América Latina'],['Rolling Stone en Español','es.rollingstone.com','América Latina'],['Billboard Latin','billboard.com','América Latina'],['Marvin','marvin.com.mx','América Latina'],['Indie Hoy','indiehoy.com','América Latina'],['Revista Bloom','revistabloom.com.ar','América Latina'],['Rolling Stone Argentina','rollingstone.com.ar','América Latina'],
 ['The Guardian','theguardian.com','Europa'],['NME','nme.com','Europa'],['The Quietus','thequietus.com','Europa'],['The Line of Best Fit','thelineofbestfit.com','Europa'],['Resident Advisor','ra.co','Europa'],['MOJO','mojo4music.com','Europa'],['Uncut','uncut.co.uk','Europa'],['Les Inrockuptibles','lesinrocks.com','Europa'],['Tsugi','tsugi.fr','Europa'],['Rock & Folk','rocknfolk.com','Europa'],['MondoSonoro','mondosonoro.com','Europa'],['Rockdelux','rockdelux.com','Europa'],['Blitz','blitz.pt','Europa'],['Blitz','expresso.pt','Europa'],['Rimas e Batidas','rimasebatidas.pt','Europa'],
 ['Mikiki','mikiki.tokyo.jp','Ásia'],['IZM','izm.co.kr','Ásia'],['Rolling Stone Korea','rollingstone.co.kr','Ásia'],['Bandwagon','bandwagon.asia','Ásia'],['Rolling Stone India','rollingstoneindia.com','Ásia'],['Wild City','thewildcity.com','Ásia'],['The Indian Music Diaries','theindianmusicdiaries.com','Ásia'],
 ['GRAMMY','grammy.com','Global','award'],['Latin GRAMMY','latingrammy.com','América Latina','award'],['Album of the Year','albumoftheyear.org','Global','aggregator'],['Metacritic','metacritic.com','Global','aggregator'],
 ['MusicBrainz','musicbrainz.org','Global','metadata'],['ListenBrainz','listenbrainz.org','Global','metadata'],['TheAudioDB','theaudiodb.com','Global','metadata'],['AllMusic','allmusic.com','Global','metadata'],['Discogs','discogs.com','Global','metadata'],['Bandcamp','bandcamp.com','Global','metadata']
];
const sources=rows.map(([name,domain,region,kind='editorial'])=>({name,domain,region,kind,group:/rollingstone|rolling stone/i.test(name+domain)?'rolling-stone':domain==='nme.com'?'nme':['blitz.pt','expresso.pt'].includes(domain)?'blitz':domain}));
const identity=v=>String(v||'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function source(url){try{const u=new URL(url);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;const host=u.hostname.replace(/^www\./,'');const s=sources.find(s=>host===s.domain||host.endsWith('.'+s.domain));return s?{...s,...(host==='nme.com'&&/^\/en_asia(?:\/|$)/.test(u.pathname)?{name:'NME Asia',region:'Ásia'}:{}),url:u.href}:null;}catch{return null;}}
function article(url){const s=source(url);if(!s)return null;const u=new URL(s.url);if(u.pathname.replace(/\//g,'').length<5||/\/(?:search|tags?|category|genres?)\/?$/i.test(u.pathname)||u.searchParams.has('q'))return null;return s;}
function canonical(url){try{const u=new URL(url);u.hash='';for(const key of [...u.searchParams.keys()])if(/^utm_|^(fbclid|gclid)$/i.test(key))u.searchParams.delete(key);return u.href;}catch{return url;}}
function citations(value){return new Map((value||[]).flatMap(c=>{const s=article(c.url);return s?[[canonical(s.url),{...s,url:canonical(s.url),title:String(c.title||s.name).slice(0,240)}]]:[]}));}
function evidence(items,refs,{album,artist,now=Date.now(),global=false}={}){
 const out=[];for(const e of Array.isArray(items)?items:[]){const s=refs.get(canonical(e.url));if(!s||!['editorial','award'].includes(s.kind)||typeof e.summary!=='string'||e.summary.trim().length<20)continue;
  if(!identity(album)||!identity(artist)||identity(e.album)!==identity(album)||identity(e.artist)!==identity(artist))continue;
  const date=String(e.publishedAt||''),at=/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(date+'T12:00:00Z'):NaN;if(!Number.isFinite(at)||new Date(at).toISOString().slice(0,10)!==date||at>now+86400000||global&&at<now-370*86400000)continue;
  if(s.kind==='award'&&(e.verdict!=='winner'||!e.category||!/album|álbum|disco/i.test(e.category)))continue;
  if(s.kind==='editorial'&&!['positive_review','best_of','essential'].includes(e.verdict))continue;
  out.push({...s,summary:e.summary.trim().slice(0,550),publishedAt:date,verdict:e.verdict,category:typeof e.category==='string'?e.category.slice(0,180):null});
 }
 return [...new Map(out.map(s=>[s.url,s])).values()];
}
function qualifies(items,{global=false}={}){const critics=new Set(items.filter(e=>e.kind==='editorial').map(e=>e.group)),award=items.some(e=>e.kind==='award'&&e.verdict==='winner');return global?award||critics.size>=2:award||items.some(e=>e.verdict==='essential'||e.verdict==='best_of')||critics.size>=2;}
module.exports={sources,identity,source,article,canonical,citations,evidence,qualifies};
