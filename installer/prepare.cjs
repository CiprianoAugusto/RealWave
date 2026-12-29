'use strict';
const rwText=require('../lib/language.cjs');

const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {join}=path;
const read=file=>fs.readFileSync(file,'utf8');
const mkdir=dir=>fs.mkdirSync(dir,{recursive:true,mode:0o700});
function write(file,value){
  mkdir(path.dirname(file));
  fs.writeFileSync(file,value,{flag:'wx',mode:0o600});
}

// Only the backup/preprocess step runs. Spicetify never applies changes to the live Apps folder.
function profile(work,resources,version){
  const config=join(work,'profile'),state=join(work,'state'),prefs=join(work,'prefs');
  if(/[\r\n]/.test(resources+work)||!/^\d+(\.\d+){2,3}$/.test(version))throw Error(rwText("Invalid path or version."));
  mkdir(state);
  write(prefs,'app.last-launched-version="'+version+'"\n');
  write(join(config,'config-xpui.ini'),`[Setting]
spotify_path = ${resources}
prefs_path = ${prefs}
current_theme =
color_scheme =
inject_css = 0
replace_colors = 0
overwrite_assets = 0
inject_theme_js = 0
check_spicetify_update = 0
always_enable_devtools = 0
[Preprocesses]
disable_sentry = 0
disable_ui_logging = 0
remove_rtl_rule = 0
expose_apis = 1
[AdditionalOptions]
extensions =
custom_apps =
sidebar_config = 0
home_config = 0
experimental_features = 0
[Patch]
[Backup]
`);
  return {SPICETIFY_CONFIG:config,SPICETIFY_STATE:state,HOME:work,USERPROFILE:work};
}

function queries(xpui,core){
  const result={};
  // Prefer the main client definitions to smaller previews on lazy routes.
  for(const file of [...fs.readdirSync(xpui).filter(n=>n.endsWith('.js')).sort(),core]){
    const code=read(join(xpui,file));
    for(const [,key,id] of code.matchAll(/"(searchDesktop|queryArtistOverview|queryArtistDiscographyAlbums|getTrack|getAlbum|queryAlbumTracks)","query","([a-f0-9]{64})"/g))result[key]=id;
  }
  return result;
}
function assemble(work,cli,template,connection,output=join(work,'Ready')){
  const raw=join(work,'state','Raw'),xpui=join(raw,'xpui');
  const core=fs.existsSync(join(xpui,'xpui-modules.js'))?'xpui-modules.js':'xpui.js';
  const source=read(join(xpui,core)),html=read(join(xpui,'index.html'));
  if(!source.includes('Spicetify._platform=')||!html.includes('helper/spicetifyWrapper.js')||!html.includes('</body>'))
    throw Error(rwText("This version of Spicetify did not expose the required APIs. Spotify preserved."));
  new vm.Script(source,{filename:core});
  let page=html;
  if(core==='xpui-modules.js'){
    const script=/<script\b[^>]*src=["']\/?xpui-snapshot\.js["'][^>]*><\/script>/;
    if(!script.test(page))throw Error(rwText("Incompatible Spotify loader."));
    page=page.replace(script,'<script defer="defer" src="/xpui-modules.js"></script>$&');
  }
  page=page.replace('<!-- spicetify helpers -->',
    '<script>Spicetify.Config={check_spicetify_update:false,extensions:["realwave.js"],custom_apps:[],current_theme:"",color_scheme:""}</script>');
  const definitions=queries(xpui,core);
  const extension=template
    .replace('const installedQueries = {};','const installedQueries = '+JSON.stringify(definitions)+';')
    .replace('const REALWAVE_DATA_CONNECTION=null;',()=> 'const REALWAVE_DATA_CONNECTION='+JSON.stringify({port:connection.port,token:connection.token})+';');
  if(!extension.includes(JSON.stringify(connection.token)))throw Error(rwText("Interface connection failed."));
  new vm.Script(extension);
  const dest=join(output,'xpui'),entry=join(xpui,'index.html');
  fs.cpSync(raw,output,{recursive:true,filter:src=>src!==entry,force:false,errorOnExist:true});
  write(join(dest,'index.html'),page.replace('</body>','<script defer src="extensions/realwave.js"></script></body>'));
  write(join(dest,'extensions','realwave.js'),extension);
  write(join(dest,'helper','spicetifyWrapper.js'),read(join(cli,'jsHelper','spicetifyWrapper.js')));
  for(const css of ['colors.css','user.css'])if(!fs.existsSync(join(dest,css)))write(join(dest,css),'');
  return {output,definitions,core};
}
module.exports={profile,assemble,write,mkdir,read};
