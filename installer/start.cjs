'use strict';
const rwText=require('../lib/language.cjs');

const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {execFileSync,spawn}=require('node:child_process');
const {join,dirname}=path,{profile,assemble,read,write,mkdir}=require('./prepare.cjs');
const root=dirname(__dirname),win=process.platform==='win32',home=os.homedir();
const config=require('../backend/config.cjs'),base=dirname(config.dataDir);
const exists=fs.existsSync,sha=data=>crypto.createHash('sha256').update(data).digest('hex');
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const version=require('../package.json').version;
const development=exists(join(root,'spicetify/scripts/build.cjs'));
const cliHashes={
  '2.40.11-darwin-amd64':'33cedbdbe9f80120c1f8b30e472d7bfd2ad05020aee7b5e8c642caef7d0b650f',
  '2.46.7-darwin-amd64':'8b2556ae0deedbf24f862f5de37a42dc522b5cd87b95a48bc73bed0b90984336',
  '2.46.7-darwin-arm64':'02a1ed41a18d4c858b82edf005ef478610274c9d356be728d6c9ee4a3b6f3838',
  '2.46.7-windows-x64':'c5a723d31eae529ba13f6922a7a027124238c7f3da7edd182a73eab03c447e9e'
};
function toolFor(system,arch,spotify){
  const [major,minor,patch]=spotify.split('.').map(Number);
  if(major!==1||minor<2||minor===2&&patch<66)throw Error(rwText("Spotify version outside the tested range."));
  const legacy=system==='darwin'&&arch==='x64'&&minor===2&&patch===66;
  const release=legacy?'2.40.11':'2.46.7';
  const id=release+'-'+(system==='win32'?'windows-x64':'darwin-'+(arch==='x64'?'amd64':arch));
  if(!cliHashes[id]||system==='win32'&&arch!=='x64')throw Error(rwText("Unsupported architecture."));
  return {id,release,digest:cliHashes[id]};
}
function locate(){
  const place=win?join(process.env.APPDATA,'Spotify'):
    ['/Applications/Spotify.app',join(home,'Applications/Spotify.app')].find(p=>exists(join(p,'Contents/MacOS/Spotify')));
  if(!place||win&&!exists(join(place,'Spotify.exe')))
    throw Error(rwText("Install Spotify Desktop from spotify.com/download/other/ and sign in. On Windows use the direct installer outside the Microsoft Store."));
  const resources=win?place:join(place,'Contents/Resources'),apps=join(resources,'Apps');
  const prefs=win?join(place,'prefs'):join(home,'Library/Application Support/Spotify/prefs');
  const raw=win?execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "(Get-Item -LiteralPath (Join-Path $env:APPDATA 'Spotify\\Spotify.exe')).VersionInfo.ProductVersion"]):
    execFileSync('/usr/libexec/PlistBuddy',['-c','Print :CFBundleShortVersionString',join(place,'Contents/Info.plist')]);
  const spotify=String(raw).trim().match(/^\d+\.\d+\.\d+\.\d+/)?.[0];
  if(!spotify)throw Error(rwText("Unable to identify the Spotify version."));
  return {place,resources,apps,prefs,spotify};
}
function openSpotify(place){
  if(!win)return execFileSync('/usr/bin/open',[place]);
  const child=spawn(join(place,'Spotify.exe'),[],{detached:true,stdio:'ignore',cwd:place});
  child.unref();
}
function running(){
  if(win)return /"Spotify\.exe"/i.test(String(execFileSync('tasklist.exe',['/FI','IMAGENAME eq Spotify.exe','/FO','CSV','/NH'])));
  try{execFileSync('/usr/bin/pgrep',['-x','Spotify']);return true;}catch(e){if(e.status===1)return false;throw e;}
}
async function waitClosed(){
  if(!running())return;
  console.log(rwText("Use Quit to close Spotify completely. Installation will continue once it closes."));
  for(let i=0;i<180;i++){await sleep(1000);if(!running())return;}
  throw Error(rwText("Spotify is still running. Quit and run Start RealWave again."));
}
async function getCli(work,tool){
  const file='spicetify-'+tool.id+(win?'.zip':'.tar.gz'),archive=join(work,file),cli=join(work,'cli');
  console.log((''+rwText("Downloading and verifying Spicetify")+' ')+tool.release+'…');
  const response=await fetch('https://github.com/spicetify/cli/releases/download/v'+tool.release+'/'+file,{signal:AbortSignal.timeout(120000)});
  if(!response.ok)throw Error((''+rwText("Spicetify download failed (HTTP")+' ')+response.status+').');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(sha(bytes)!==tool.digest)throw Error(rwText("Spicetify package verification failed."));
  write(archive,bytes);mkdir(cli);
  const tar=win?join(process.env.SystemRoot,'System32/tar.exe'):'/usr/bin/tar';
  execFileSync(tar,['-xf',archive,'-C',cli]);
  return cli;
}
function buildTemplate(){
  return development?execFileSync(process.execPath,[join(root,'spicetify/scripts/build.cjs'),'--distribution'],{encoding:'utf8',maxBuffer:8000000}):read(join(root,'realwave.js'));
}
function installFiles(template){
  const files=['package.json','installer/start.cjs','installer/prepare.cjs','installer/manager.cjs','lib/language.cjs','lib/genre-navigation.cjs','lib/listening-plan.cjs',
    (exists(join(root,win?'Start RealWave.cmd':'Start RealWave.command'))?'Start':'Iniciar')+(win?' RealWave.cmd':' RealWave.command'),
    ...fs.readdirSync(join(root,'backend')).filter(n=>/^[\w-]+\.cjs$/.test(n)&&n!=='recover-listens.cjs').sort().map(n=>'backend/'+n)];
  const payload=new Map(files.map(file=>[file,fs.readFileSync(join(root,file))]));
  payload.set('realwave.js',Buffer.from(template));
  const id=version+'-'+sha([...payload.values()].map(sha).join('')).slice(0,16);
  const dir=join(base,'Versions',id);
  if(!exists(dir)){
    mkdir(dirname(dir));
    const staged=fs.mkdtempSync(join(dirname(dir),'.install-'));
    for(const [name,bytes] of payload){
      write(join(staged,name),bytes);
      if(name.endsWith('.command'))fs.chmodSync(join(staged,name),0o700);
    }
    fs.renameSync(staged,dir);
  }
  for(const [name,bytes] of payload)if(!fs.readFileSync(join(dir,name)).equals(bytes))throw Error((''+rwText("Incomplete local installation")+' ')+name);
  return {dir,id};
}
async function online(connection){
  const url='http://127.0.0.1:'+connection.port;
  let health;
  try{health=await fetch(url+'/health',{signal:AbortSignal.timeout(2000),redirect:'error'});}
  catch(e){if(e.cause?.code==='ECONNREFUSED')return false;throw e;}
  const healthInfo=await health.json();
  if(healthInfo.service!=='realwave-data')throw Error(rwText("RealWave port already in use."));
  const status=await fetch(url+'/v1/status',{headers:{'X-RealWave-Token':connection.token},signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!status.ok||!(await status.json()).online)throw Error(rwText("Local service did not recognize this installation."));
  if(healthInfo.version!==version)throw Error(rwText.portuguese
    ?'Uma versão anterior do RealWave Data está em execução. Reinicie o computador e abra o novo pacote.'
    :'An older RealWave Data service is running. Restart your computer and open the new package.');
  return true;
}
async function startService(dir,connection){
  if(await online(connection))return;
  const log=join(config.dataDir,'service.log'),fd=fs.openSync(log,'a',0o600);
  const child=spawn(process.execPath,[join(dir,'backend/server.cjs')],{cwd:dir,detached:true,windowsHide:true,stdio:['ignore',fd,fd]});
  fs.closeSync(fd);child.unref();
  for(let i=0;i<80;i++){
    await sleep(250);
    if(await online(connection))return;
    if(child.exitCode!=null)break;
  }
  throw Error((''+rwText("RealWave Data failed to start. See")+' ')+log);
}
function activate(apps,next,previous){
  if(exists(previous)||!exists(next))throw Error(rwText("Could not preserve the previous interface."));
  fs.renameSync(apps,previous);
  try{fs.renameSync(next,apps);}
  catch(e){fs.renameSync(previous,apps);throw e;}
}
function marker(apps){
  const file=join(apps,'xpui','realwave-install.json');
  return exists(file)?JSON.parse(read(file)):null;
}
async function main({restore=false,repair=false,open=true}={}){
  if(!['win32','darwin'].includes(process.platform))throw Error(rwText("Unsupported platform."));
  const {apps,resources,spotify,place,prefs}=locate();
  const installed=marker(apps),legacy=exists(join(apps,'xpui/spicetify-routes-realwave.js'));
  const backups=join(base,'Installations');
  const original=installed&&/^[\w-]+$/.test(installed.backup)?join(backups,installed.backup,'Original'):null;
  console.log('RealWave '+version+' · Spotify '+spotify+' · '+process.arch);
  if(restore||process.argv.includes('--restore')){
    if(!original||installed.spotify!==spotify||!exists(join(original,'xpui.spa')))throw Error(rwText("The installer has no matching original backup for this version."));
    await waitClosed();
    activate(apps,original,join(backups,'RealWave-'+crypto.randomUUID()));
    console.log(rwText("Original interface restored. Data preserved."));
    if(open)openSpotify(place);return;
  }
  if(legacy&&!installed){
    if(!exists(join(config.dataDir,'connection.json')))throw Error(rwText("Previous RealWave has no local connection. Installation preserved."));
    const connection=config.init();
    if(!await online(connection))await startService(installFiles(buildTemplate()).dir,connection);
    return openSpotify(place);
  }
  if(!exists(prefs)){
    openSpotify(place);
    console.log(rwText("Sign in to Spotify and quit the app to continue."));
    for(let i=0;i<180&&!exists(prefs);i++)await sleep(1000);
    if(!exists(prefs))throw Error(rwText("Finish signing in to Spotify and run Start RealWave again."));
  }
  const template=buildTemplate(),app=installFiles(template),connection=config.init();
  await online(connection); // Detect a previous service before installing any interface files.
  const extension=join(apps,'xpui/extensions/realwave.js');
  if(!repair&&installed?.id===app.id&&installed.spotify===spotify&&exists(extension)&&
    installed.digest===sha(fs.readFileSync(extension))&&read(extension).includes(JSON.stringify(connection.token))){
    await startService(app.dir,connection);return openSpotify(place);
  }
  const stock=exists(join(apps,'xpui.spa'))?apps:original;
  if(!stock||!exists(join(stock,'xpui.spa'))||stock!==apps&&installed.spotify!==spotify)
    throw Error(rwText("Original Spotify interface unavailable. Preserve customizations and restore Spotify before installing."));
  if(!win&&Number(os.release().split('.')[0])<21&&!spotify.startsWith('1.2.66.'))
    throw Error(rwText("On macOS 11 use the existing Spotify 1.2.66 installation."));
  await waitClosed();
  fs.accessSync(resources,fs.constants.W_OK);
  const tool=toolFor(process.platform,process.arch,spotify);
  const name=new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomUUID(),work=join(backups,name);
  mkdir(work);
  const setup=join(work,'Setup');
  mkdir(setup);
  const cli=await getCli(setup,tool);
  const input=join(setup,'Contents','Resources');
  mkdir(join(input,'Apps'));
  for(const file of ['xpui.spa','login.spa'])if(exists(join(stock,file)))fs.copyFileSync(join(stock,file),join(input,'Apps',file),fs.constants.COPYFILE_EXCL);
  const framework='Frameworks/Chromium Embedded Framework.framework/Resources';
  const binary=win?(exists(join(resources,'spotify.dll'))?'spotify.dll':'Spotify.exe'):'../MacOS/Spotify';
  const copy=file=>{mkdir(dirname(join(input,file)));fs.copyFileSync(join(resources,file),join(input,file),fs.constants.COPYFILE_EXCL);};
  copy(binary);
  const folder=win?'.':'../'+framework;
  for(const file of fs.readdirSync(join(resources,folder)))if(/^v8_context_snapshot.*\.bin$/.test(file))copy(join(folder,file));
  const env={...process.env,...profile(setup,input,spotify)};
  console.log(rwText("Preparing the interface in an isolated copy. This may take several minutes…"));
  execFileSync(join(cli,win?'spicetify.exe':'spicetify'),['backup'],{cwd:work,env,stdio:'inherit',timeout:300000,windowsHide:true});
  const {output,definitions}=assemble(setup,cli,template,connection);
  if(!definitions.searchDesktop&&!spotify.startsWith('1.2.66.'))throw Error(rwText("Unrecognized search format. Spotify preserved."));
  const record={id:app.id,spotify,backup:stock===apps?name:installed.backup,digest:sha(fs.readFileSync(join(output,'xpui/extensions/realwave.js')))};
  write(join(output,'xpui/realwave-install.json'),JSON.stringify(record));
  await startService(app.dir,connection);
  if(running()||locate().spotify!==spotify||stock===apps&&sha(fs.readFileSync(join(stock,'xpui.spa')))!==sha(fs.readFileSync(join(input,'Apps/xpui.spa'))))
    throw Error(rwText("Spotify opened or updated during installation. Quit and try again."));
  activate(apps,output,join(work,stock===apps?'Original':'Previous'));
  // Retain the original interface. Only the per-run staging folder goes to Trash.
  try{
    if(win){
      execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
        "$ErrorActionPreference='Stop'; $bin=(New-Object -ComObject Shell.Application).Namespace(10); $bin.MoveHere($env:RW_SETUP, 4)"],
        {env:{...process.env,RW_SETUP:setup},windowsHide:true});
    }else fs.renameSync(setup,join(home,'.Trash','RealWave-Setup-'+name));
    if(!exists(setup))console.log((''+rwText("Temporary files moved to Trash")+' ')+setup);
    else console.log((''+rwText("Check temporary files in")+' ')+setup);
  }catch{console.log((''+rwText("Temporary files preserved in")+' ')+setup);}
  console.log((''+rwText("Installation complete. Previous interface preserved in")+' ')+work);
  openSpotify(place);
}
if(require.main===module)(process.argv.includes('--manager')?require('./manager.cjs').run({main,locate,marker,running},process.env.REALWAVE_ACTION||'status'):main()).catch(error=>{
  console.error(error.message);
  if(['EPERM','EACCES'].includes(error.code)&&!win)console.error(rwText("Check Terminal permissions under Privacy & Security → App Management."));
  process.exitCode=1;
});
module.exports={main,locate,marker,running,toolFor,activate,installFiles,startService,online,buildTemplate,getCli};
