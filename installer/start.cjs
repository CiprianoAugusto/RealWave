'use strict';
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
  if(major!==1||minor<2||minor===2&&patch<66)throw Error('Versão do Spotify fora da faixa verificada.');
  const legacy=system==='darwin'&&arch==='x64'&&minor===2&&patch===66;
  const release=legacy?'2.40.11':'2.46.7';
  const id=release+'-'+(system==='win32'?'windows-x64':'darwin-'+(arch==='x64'?'amd64':arch));
  if(!cliHashes[id]||system==='win32'&&arch!=='x64')throw Error('Arquitetura incompatível.');
  return {id,release,digest:cliHashes[id]};
}
function locate(){
  const place=win?join(process.env.APPDATA,'Spotify'):
    ['/Applications/Spotify.app',join(home,'Applications/Spotify.app')].find(p=>exists(join(p,'Contents/MacOS/Spotify')));
  if(!place||win&&!exists(join(place,'Spotify.exe')))
    throw Error('Instale o Spotify para desktop pelo site spotify.com/download/other/ e entre na sua conta. No Windows use o instalador direto, fora da Microsoft Store.');
  const resources=win?place:join(place,'Contents/Resources'),apps=join(resources,'Apps');
  const prefs=win?join(place,'prefs'):join(home,'Library/Application Support/Spotify/prefs');
  const raw=win?execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
    "(Get-Item -LiteralPath (Join-Path $env:APPDATA 'Spotify\\Spotify.exe')).VersionInfo.ProductVersion"]):
    execFileSync('/usr/libexec/PlistBuddy',['-c','Print :CFBundleShortVersionString',join(place,'Contents/Info.plist')]);
  const spotify=String(raw).trim().match(/^\d+\.\d+\.\d+\.\d+/)?.[0];
  if(!spotify)throw Error('Não foi possível identificar a versão do Spotify.');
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
  console.log('Encerre o Spotify completamente pelo menu Sair. A instalação continuará assim que ele fechar.');
  for(let i=0;i<180;i++){await sleep(1000);if(!running())return;}
  throw Error('Spotify ainda está aberto. Encerre-o e execute Iniciar RealWave de novo.');
}
async function getCli(work,tool){
  const file='spicetify-'+tool.id+(win?'.zip':'.tar.gz'),archive=join(work,file),cli=join(work,'cli');
  console.log('Baixando e verificando Spicetify '+tool.release+'…');
  const response=await fetch('https://github.com/spicetify/cli/releases/download/v'+tool.release+'/'+file,{signal:AbortSignal.timeout(120000)});
  if(!response.ok)throw Error('Falha ao baixar o Spicetify (HTTP '+response.status+').');
  const bytes=Buffer.from(await response.arrayBuffer());
  if(sha(bytes)!==tool.digest)throw Error('O pacote Spicetify não corresponde à versão verificada.');
  write(archive,bytes);mkdir(cli);
  const tar=win?join(process.env.SystemRoot,'System32/tar.exe'):'/usr/bin/tar';
  execFileSync(tar,['-xf',archive,'-C',cli]);
  return cli;
}
function buildTemplate(){
  return development?execFileSync(process.execPath,[join(root,'spicetify/scripts/build.cjs'),'--distribution'],{encoding:'utf8',maxBuffer:8000000}):read(join(root,'realwave.js'));
}
function installFiles(template){
  const files=['package.json','installer/start.cjs','installer/prepare.cjs','lib/genre-navigation.cjs','lib/listening-plan.cjs',
    win?'Iniciar RealWave.cmd':'Iniciar RealWave.command',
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
  for(const [name,bytes] of payload)if(!fs.readFileSync(join(dir,name)).equals(bytes))throw Error('Instalação local incompleta: '+name);
  return {dir,id};
}
async function online(connection){
  const url='http://127.0.0.1:'+connection.port;
  let health;
  try{health=await fetch(url+'/health',{signal:AbortSignal.timeout(2000),redirect:'error'});}
  catch(e){if(e.cause?.code==='ECONNREFUSED')return false;throw e;}
  if((await health.json()).service!=='realwave-data')throw Error('Porta do RealWave ocupada.');
  const status=await fetch(url+'/v1/status',{headers:{'X-RealWave-Token':connection.token},signal:AbortSignal.timeout(8000),redirect:'error'});
  if(!status.ok||!(await status.json()).online)throw Error('O serviço local não reconheceu esta instalação.');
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
  throw Error('RealWave Data não iniciou. Consulte '+log);
}
function activate(apps,next,previous){
  if(exists(previous)||!exists(next))throw Error('Não foi possível preservar a interface anterior.');
  fs.renameSync(apps,previous);
  try{fs.renameSync(next,apps);}
  catch(e){fs.renameSync(previous,apps);throw e;}
}
function marker(apps){
  const file=join(apps,'xpui','realwave-install.json');
  return exists(file)?JSON.parse(read(file)):null;
}
async function main(){
  if(!['win32','darwin'].includes(process.platform))throw Error('Plataforma incompatível.');
  const {apps,resources,spotify,place,prefs}=locate();
  const installed=marker(apps),legacy=exists(join(apps,'xpui/spicetify-routes-realwave.js'));
  const backups=join(base,'Installations');
  const original=installed&&/^[\w-]+$/.test(installed.backup)?join(backups,installed.backup,'Original'):null;
  console.log('RealWave '+version+' · Spotify '+spotify+' · '+process.arch);
  if(process.argv.includes('--restore')){
    if(!original||installed.spotify!==spotify||!exists(join(original,'xpui.spa')))throw Error('Não há cópia original desta versão gerenciada pelo instalador.');
    await waitClosed();
    activate(apps,original,join(backups,'RealWave-'+crypto.randomUUID()));
    console.log('Interface original restaurada. Dados preservados.');
    return openSpotify(place);
  }
  if(legacy&&!installed){
    if(!exists(join(config.dataDir,'connection.json')))throw Error('RealWave anterior sem conexão local. A instalação foi preservada.');
    const connection=config.init();
    if(!await online(connection))await startService(installFiles(buildTemplate()).dir,connection);
    return openSpotify(place);
  }
  if(!exists(prefs)){
    openSpotify(place);
    console.log('Entre no Spotify e encerre-o pelo menu Sair para continuar.');
    for(let i=0;i<180&&!exists(prefs);i++)await sleep(1000);
    if(!exists(prefs))throw Error('Conclua o login no Spotify e abra Iniciar RealWave novamente.');
  }
  const template=buildTemplate(),app=installFiles(template),connection=config.init();
  const extension=join(apps,'xpui/extensions/realwave.js');
  if(installed?.id===app.id&&installed.spotify===spotify&&exists(extension)&&
    installed.digest===sha(fs.readFileSync(extension))&&read(extension).includes(JSON.stringify(connection.token))){
    await startService(app.dir,connection);return openSpotify(place);
  }
  const stock=exists(join(apps,'xpui.spa'))?apps:original;
  if(!stock||!exists(join(stock,'xpui.spa'))||stock!==apps&&installed.spotify!==spotify)
    throw Error('A interface original do Spotify está indisponível. Preserve as personalizações e restaure o Spotify antes de instalar.');
  if(!win&&Number(os.release().split('.')[0])<21&&!spotify.startsWith('1.2.66.'))
    throw Error('No macOS 11 use o Spotify 1.2.66 já instalado.');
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
  console.log('Preparando a interface numa cópia isolada. Isso pode levar alguns minutos…');
  execFileSync(join(cli,win?'spicetify.exe':'spicetify'),['backup'],{cwd:work,env,stdio:'inherit',timeout:300000,windowsHide:true});
  const {output,definitions}=assemble(setup,cli,template,connection);
  if(!definitions.searchDesktop&&!spotify.startsWith('1.2.66.'))throw Error('Formato da busca não reconhecido. Spotify preservado.');
  const record={id:app.id,spotify,backup:stock===apps?name:installed.backup,digest:sha(fs.readFileSync(join(output,'xpui/extensions/realwave.js')))};
  write(join(output,'xpui/realwave-install.json'),JSON.stringify(record));
  await startService(app.dir,connection);
  if(running()||locate().spotify!==spotify||stock===apps&&sha(fs.readFileSync(join(stock,'xpui.spa')))!==sha(fs.readFileSync(join(input,'Apps/xpui.spa'))))
    throw Error('Spotify aberto ou atualizado durante a instalação. Feche-o e tente novamente.');
  activate(apps,output,join(work,stock===apps?'Original':'Previous'));
  // Retain the original interface. Only the per-run staging folder goes to Trash.
  try{
    if(win){
      execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
        "$ErrorActionPreference='Stop'; $bin=(New-Object -ComObject Shell.Application).Namespace(10); $bin.MoveHere($env:RW_SETUP, 4)"],
        {env:{...process.env,RW_SETUP:setup},windowsHide:true});
    }else fs.renameSync(setup,join(home,'.Trash','RealWave-Setup-'+name));
    if(!exists(setup))console.log('Temporários enviados à Lixeira: '+setup);
    else console.log('Confira os temporários em '+setup);
  }catch{console.log('Temporários preservados em '+setup);}
  console.log('Instalação concluída. Interface anterior preservada em '+work);
  openSpotify(place);
}
if(require.main===module)main().catch(error=>{
  console.error(error.message);
  if(['EPERM','EACCES'].includes(error.code)&&!win)console.error('Confira a permissão do Terminal em Privacidade e Segurança → Gestão de Apps.');
  process.exitCode=1;
});
module.exports={toolFor,activate,marker,installFiles,startService,online,buildTemplate,getCli};
