'use strict';
const fs=require('node:fs'),path=require('node:path');
const project=path.resolve(__dirname,'../..');
const read=p=>fs.readFileSync(path.join(project,p),'utf8');
const assets=new Map(),write=(name,content)=>assets.set(name,content);
// Distributions must never resolve private library files or a developer connection.
const portable=process.argv.includes('--distribution');
const seed={audit:[],operations:[],localTracks:[],_metadata:[]};
const dataConnection=null;
const native=read('spicetify/src/native.cjs').replace("require('../../lib/listening-plan.cjs')",'RealWaveListening');
const model=read('lib/model.cjs');
const service=read('lib/service.cjs').split('\n').slice(2).join('\n');
const brand=require('../src/brand.cjs'),brandIcon=brand.logo();
let html=read('ui/index.html').match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g,'');
html=html.replace('RealWave Desktop · 0.2','RealWave · Spotify Skin').replace('<button data-page="settings">','<button data-action="leaveSkin">← Interface original</button><button data-page="settings">');
html=html.replace(/<nav>[\s\S]*?<\/nav>/,'<nav><button data-page="discover">✦ <span>Descobrir</span></button><button data-page="library">▤ <span>Biblioteca</span></button></nav>');
html=html.replace(/<div class="side-caption">[\s\S]*?<div id="sideCollections"><\/div>/,'<div id="sideCollections" hidden></div>');
html=html.replace('data-action="connect" class="connect"','data-action="rwSettings" class="connect" aria-label="Perfil e configurações"');
html=html.replace('⚙ Conta e recursos','⚙ Configurações').replace('RealWave · Spotify Skin','RealWave · '+require('../../package.json').version);
html=html.replace('data-action="sync" class="subtle">↻ Sincronizar','data-action="rwSyncData" class="subtle">↻ Sync RealWave Data');
html=html.replace('<div class="brand"><span>≈</span>', '<div class="brand"><span>'+brandIcon+'</span>');
html=html.replace('</nav>','<button data-page="listening">◷ <span>Para ouvir</span></button><button data-page="graph">⌘ <span>Mapa da música</span></button><button data-page="recommendations">◴ <span>Histórico de indicações</span></button></nav>');
html=html.replace(/<div class="output">[\s\S]*?<\/div><\/footer>/,'<div class="output"><button data-action="rwStudio" title="Estúdio de áudio / equalizador" aria-label="Estúdio de áudio">≋</button><button data-action="queue" title="Fila de músicas" aria-label="Fila de músicas">☷</button><button data-action="rwQuality" title="Qualidade do streaming" aria-label="Qualidade do streaming">◈</button><input id="volume" aria-label="Volume" type="range" min="0" max="100" value="70"><button data-action="rwLyrics" title="Letra" aria-label="Letra">♫</button><button data-action="rwExpand" title="Abrir player grande" aria-label="Abrir player grande">⤢</button><button id="deviceName" hidden data-action="devices"></button></div></footer>');
// Keep the status node for the renderer, outside the visible sidebar footer.
html=html.replace(/<div class="aside-bottom">[\s\S]*?<\/small><\/div>/,'<div class="aside-bottom"><button data-action="leaveSkin">← Interface original</button></div>');
html=html.replace('</aside>','</aside><span id="connection" hidden aria-hidden="true"></span>');
let css=read('ui/style.css').replace(':root',':host').replace(/\bbody\{/g,'.realwave-shell{');
css+='\n:host{display:block}.realwave-shell{position:fixed;inset:0;z-index:2147483000;overflow:hidden;background:var(--bg)}.realwave-shell aside{position:absolute}.realwave-shell footer{position:absolute}.workspace{height:calc(100% - 94px);overflow:auto;padding-bottom:30px}header{position:sticky;top:0;background:var(--bg);z-index:3}.aside-bottom{gap:11px}dialog{z-index:2000}button.track-name:hover b{color:var(--green)}@media(max-width:800px){aside{width:175px;padding:20px 10px}.workspace{margin-left:175px}.grid{grid-template-columns:repeat(2,minmax(0,1fr))}header{padding:0 20px}.header-actions{gap:8px}#progress{max-width:130px}.metadata{grid-template-columns:1fr 1fr}.output #deviceName{max-width:90px}}';
css+='\n'+read('spicetify/src/product.css')+'\n'+read('spicetify/src/listening.css')+'\n'+read('spicetify/src/precision.css')+'\n'+read('spicetify/src/experience-v6.css')+'\n'+read('spicetify/src/experience-v7.css')+'\n'+read('spicetify/src/experience-v8.css')+'\n'+read('spicetify/src/experience-v9.css')+'\n'+read('spicetify/src/experience-v10.css')+'\n'+read('spicetify/src/experience-v11.css')+'\n'+read('spicetify/src/experience-v12.css');
css+='\n'+read('spicetify/src/experience-v13.css');
css+='\n'+brand.styles()+'\n'+read('spicetify/src/experience-v14.css')+'\n'+read('spicetify/src/experience-v15.css')+'\n'+read('spicetify/src/experience-v16.css')+'\n'+read('spicetify/src/card-actions.css');
let ui=read('ui/app.js').replace("$('#seek').value=player.progress_ms;","if(!rwSeekHeld('seek'))$('#seek').value=player.progress_ms;").replaceAll('settings:rwText("Account and features")','settings:rwText("Settings")');
ui=ui.replace('`<button class="${cls}" data-action=', '`<button type="button" class="${cls}" data-action=');
ui=ui.replace("$('#togglePlay').textContent=player.is_playing?'Ⅱ':'▶';","if(!$('#togglePlay').dataset.rwIcon)$('#togglePlay').textContent=player.is_playing?'Ⅱ':'▶';");
ui=ui.replace("$('#now').innerHTML=","if(false)$('#now').innerHTML=");
ui=ui.replace('const image=(src,alt=', 'let image=(src,alt=');
ui=ui.replace("if(e.type==='state')safe(()=>load(!busy&&!$('#dialog').open))();","if(e.type==='state')safe(()=>load(false))();");
ui=ui.replaceAll('rwText("Filter by track, artist or album")','rwText("Filter library · Enter to search the catalog")');
ui=ui.replace('function rows(list,{reorder=false,modalMode=false}={}){','function rows(list,{reorder=false,modalMode=false}={}){reorder=false;');
ui=ui.replace('Spotify Web API · cache local','Spotify instalado · cache local').replace('A Web API não entrega uma ficha completa de produtores, músicos de sessão ou instrumentos. Esses créditos não foram inventados nem transformados em campos para preencher.','Os campos exibidos vieram dos metadados recebidos. Créditos ausentes não foram inventados.');
const terms=require('../../lib/language.cjs').shell;
const englishHtml=Object.entries(terms).sort((a,b)=>b[0].length-a[0].length)
 .reduce((s,[pt,en])=>s.replaceAll(pt,en),html);
const code=[
  '"use strict";',
  'const RealWaveLanguage=(()=>{const module={exports:{}};'+read('lib/language.cjs')+';return module.exports;})();',
  'const rwText=RealWaveLanguage;',
  'const RealWaveListening=(()=>{const module={exports:{}};'+read('lib/listening-plan.cjs')+';return module.exports;})();',
  'const RealWaveGenres=(()=>{const module={exports:{}};'+read('lib/genre-navigation.cjs')+';return module.exports;})();',
  'const RealWaveBrand=(()=>{const module={exports:{}};'+read('spicetify/src/brand.cjs')+';return module.exports;})();',
  '// RealWave Spotify Skin. Generated from the approved desktop UI. No eval or remote scripts.',
  'const RealWaveNative=(()=>{const module={exports:{}};'+native+';return module.exports;})();',
  'const RealWaveRecordings=(()=>{const module={exports:{}};'+read('backend/recordings.cjs')+';return module.exports;})();',
  'const RealWaveModel=(()=>{const module={exports:{}};'+model+';return module.exports;})();',
  'const RealWaveService=(()=>{const Cache=RealWaveNative.MemoryCache,DAY=86400000,randomUUID=()=>crypto.randomUUID();const {track,profile,rank,key}=RealWaveModel;const module={exports:{}};'+service+';return module.exports.Service;})();',
  'const REALWAVE_DONATIONS='+JSON.stringify({
    pix:'data:image/svg+xml;base64,'+fs.readFileSync(path.join(project,'spicetify/assets/livepix.svg')).toString('base64'),
    paypal:'data:image/png;base64,'+fs.readFileSync(path.join(project,'spicetify/assets/paypal.png')).toString('base64')
  })+';',
  'const REALWAVE_HTML=()=>rwText.portuguese?'+JSON.stringify(html)+':'+JSON.stringify(englishHtml)+';',
  'const REALWAVE_CSS='+JSON.stringify(css)+';',
  'const REALWAVE_SEED='+JSON.stringify(seed)+';',
  'const REALWAVE_DATA_CONNECTION='+JSON.stringify(dataConnection)+';',
  read('spicetify/src/data-client.js'),read('spicetify/src/storage.js'),read('spicetify/src/mount-prefix.js'),ui,read('spicetify/src/mount-suffix.js').replace('  return ()=>{',read('spicetify/src/product.js')+'\n'+read('spicetify/src/listening.js').replace("if(root.activeElement?.id!=='rwBigSeek')","if(!rwSeekHeld('rwBigSeek'))")+'\n'+read('spicetify/src/precision.js')+'\n'+read('spicetify/src/experience-v6.js')+'\n'+read('spicetify/src/experience-v7.js')+'\n'+read('spicetify/src/experience-v8.js')+'\n'+read('spicetify/src/experience-v9.js')+'\n'+read('spicetify/src/experience-v10.js')+'\n'+read('spicetify/src/experience-v11.js')+'\n'+read('spicetify/src/experience-v12.js')+'\n'+read('spicetify/src/experience-v13.js')+'\n'+read('spicetify/src/experience-v14.js')+'\n'+read('spicetify/src/experience-v15.js')+'\n'+read('spicetify/src/experience-v16.js')+'\n'+read('spicetify/src/card-actions.js')+'\n'+read('spicetify/src/activity.js')+'\n  return ()=>{\n    rwListeningDispose();clearInterval(rwWeeklyTimer);rwInteractionCleanup();rwRadarResize.disconnect();rwV11Disposed=true;clearInterval(rwV11Ticker);clearInterval(rwV11CatalogTimer);\n    rwV10Disposed=true;clearInterval(rwV10Timer);++rwNeighborRequest;\n    rwRecommendationObserver?.disconnect();rwHistoryObserver?.disconnect();rwInfinite?.disconnect();rwModalInfinite?.disconnect();rwGraphCleanup?.();rwSpectrumCleanup?.();globalThis.cancelAnimationFrame(rwSpectrumFrame);if(rwBig.open)rwBig.close();rwArtworkObserver?.disconnect();rwImageMutation?.disconnect();'),read('spicetify/src/entry.js')
].join('\n');
const icon=brandIcon;
write('index.js',code);
write('manifest.json',JSON.stringify({name:'RealWave',icon,'active-icon':icon,subfiles:[],subfiles_extension:[]},null,2));
write('launch.js',read('spicetify/src/launch.js'));
write('style.css','/* Native chrome is hidden only while RealWave is mounted as a body portal. */\nhtml.realwave-skin-active .Root,html.realwave-skin-active .Root__globalNav,html.realwave-skin-active .Root__top-container,html.realwave-skin-active .Root__now-playing-bar{visibility:hidden;pointer-events:none}\n');
// Validate in memory. Running the build twice with unchanged inputs should
// not create another dated copy of the same library and interface.
new (require('node:vm').Script)(code,{filename:'realwave/index.js'});
if(portable){
  const extension='(()=>{\n'+code+'\n'+read('spicetify/src/extension.js')+'\n})();';
  new (require('node:vm').Script)(extension);
  process.stdout.write(extension);
  return;
}
console.log('RealWave interface validated in memory.');
