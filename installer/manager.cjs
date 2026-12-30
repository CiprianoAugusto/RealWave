'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {execFileSync}=require('node:child_process'),{randomUUID,createHash}=require('node:crypto');
const {join,dirname}=path,config=require('../backend/config.cjs'),version=require('../package.json').version;
const site='https://github.com/CiprianoAugusto/RealWave';
const platform=process.platform,arch=process.arch,win=platform==='win32',base=dirname(config.dataDir);
const preference=require('../backend/language-setting.cjs');
function compare(a,b){
 const x=a.split('.').map(Number),y=b.split('.').map(Number);
 for(let i=0;i<Math.max(x.length,y.length);i++)if((x[i]||0)!==(y[i]||0))return (x[i]||0)-(y[i]||0);
 return 0;
}
function compatibility({platform,arch,osMajor,spotify}){
 if(!((platform==='darwin'&&['arm64','x64'].includes(arch)&&osMajor>=20)||(platform==='win32'&&arch==='x64'&&osMajor>=10)))return 'system';
 if(!spotify)return 'missing';
 if(!/^\d+\.\d+\.\d+\.\d+$/.test(spotify))return 'unreadable';
 if(!spotify.startsWith('1.')||compare(spotify,'1.2.66.0')<0)return 'unsupported';
 if(platform==='darwin'&&osMajor===20&&(!spotify.startsWith('1.2.66.')||arch!=='x64'))return 'legacy-os';
 if(spotify==='1.2.66.447'&&platform==='darwin'&&arch==='x64')return 'legacy-ok';
 return compare(spotify,'1.3.10.0')<0?'reference':'unverified';
}
function inspect(api){
 const info={platform,arch,osMajor:parseInt(os.release(),10),spotify:'',installed:false,restore:false,legacy:false,changed:false};
 let place;
 try{place=api.locate();info.spotify=place.spotify;}
 catch(e){if(/version|versão/i.test(e.message))info.spotify='?';}
 const status=compatibility(info);info.status=status;
 info.blocked=['system','missing','unreadable','unsupported','legacy-os'].includes(status);
 if(!place)return info;
 const {apps,spotify,resources,prefs}=place;
 info.setup=!fs.existsSync(prefs);
 let entry;
 try{entry=api.marker(apps);}catch{info.status='modified';info.blocked=true;return info;}
 const stock=fs.existsSync(join(apps,'xpui.spa'));
 info.legacy=!entry&&fs.existsSync(join(apps,'xpui/spicetify-routes-realwave.js'));
 if(entry){
  const folder=/^[\w-]+$/.test(entry.backup||'')&&join(base,'Installations',entry.backup,'Original');
  info.restore=!!folder&&entry.spotify===spotify&&fs.existsSync(join(folder,'xpui.spa'));
  const ui=join(apps,'xpui/extensions/realwave.js');
  info.installed=entry.spotify===spotify&&entry.id?.startsWith(version+'-')&&fs.existsSync(ui)&&createHash('sha256').update(fs.readFileSync(ui)).digest('hex')===entry.digest;
  info.changed=!info.installed;
 }
 if(!info.blocked&&!stock&&!info.restore&&!info.legacy&&!info.installed){info.blocked=true;info.status='modified';}
 if(!info.blocked&&!info.installed&&!info.legacy)try{fs.accessSync(resources,fs.constants.W_OK);}catch{info.status='permission';info.blocked=true;}
 if(stock&&fs.existsSync(join(base,'Installations'))&&fs.readdirSync(join(base,'Installations')).length)info.changed=true;
 return info;
}
function issue(info,code=''){
 const safe=s=>/^[a-zA-Z0-9._-]{1,48}$/.test(s||'')?s:'unknown';
 const details=['RealWave '+version,'Spotify '+safe(info.spotify),safe(info.platform)+' '+Number(info.osMajor)+' / '+safe(info.arch),'Check '+safe(info.status),'Result '+safe(code||info.status),'Managed install '+!!info.installed].join('\n');
 const body='## System\n'+details+'\n\n## Steps to reproduce\n\n\n## Expected result\n\n\n## Actual result\n\n\nPlease remove personal data before posting.';
 return site+'/issues/new?'+new URLSearchParams({title:'[Compatibility] Spotify '+safe(info.spotify)+' / '+safe(info.platform),body});
}
function describe(i,pt){
 const t=(a,b)=>pt?b:a;
 const reasons={
  'system':t('Install the package for your operating system and processor.','Instale a edição correta para seu sistema e processador.'),
  'missing':t('Install Spotify Desktop and sign in. On Windows, use the direct installer from Spotify.','Instale o Spotify Desktop e entre na conta. No Windows, use o instalador direto do Spotify.'),
  'unreadable':t('Could not identify this Spotify build. Check the installation.','Não foi possível identificar esta versão do Spotify. Verifique a instalação.'),
  'unsupported':t('This Spotify version is outside the supported range.','Esta versão do Spotify está fora da faixa compatível.'),
  'legacy-os':t('On macOS 11 use Spotify 1.2.66 for Intel.','No macOS 11, use o Spotify 1.2.66 para Intel.'),
  'permission':t('RealWave needs permission to update Spotify in Applications.','O RealWave precisa de permissão para atualizar o Spotify em Aplicativos.'),
  'modified':t('No matching Spotify backup. Restore the original client first.','Não há cópia original compatível. Restaure o Spotify original antes de instalar.'),
  'unverified':t('Outside the verified range. We will test a copy before changing Spotify. Playback is unverified.','Fora da faixa validada. Vamos testar uma cópia antes de alterar o Spotify. A reprodução ainda não foi validada.')
 };
 const ready=i.installed||i.legacy;
 const heading=i.blocked?t('Setup needs attention','Verifique a instalação'):i.legacy?t('Earlier installation','Instalação anterior'):i.status==='unverified'?t('Version not verified','Versão não validada'):i.installed?t('Ready to listen','Tudo pronto para ouvir'):i.changed?t('Integration needs repair','A integração precisa de reparo'):t('Set up RealWave','Configurar o RealWave');
 const message=reasons[i.status]||(i.legacy?t('Existing customization preserved. Open Spotify or restore your original client before replacing it.','Personalização anterior preservada. Abra o Spotify ou restaure o original para substituir a integração.'):ready?t('Your library and preferences stay on this computer.','Sua biblioteca e preferências ficam neste computador.'):t('Sign in and quit Spotify. RealWave will keep a copy of its original interface.','Entre na conta e encerre o Spotify. O RealWave guardará uma cópia da interface original.'));
 return {heading,message,primary:i.blocked?t('Check again','Verificar novamente'):ready?t('Open Spotify','Abrir Spotify'):t('Install and open','Instalar e abrir'),action:i.blocked?'status':'launch'};
}
async function update(info){
 const response=await fetch('https://api.github.com/repos/CiprianoAugusto/RealWave/releases/latest',{headers:{'User-Agent':'RealWave/'+version},signal:AbortSignal.timeout(15000),redirect:'error'});
 if(!response.ok)throw Error('update');
 const release=await response.json(),v=release.tag_name?.replace(/^v/,'');
 if(!/^\d+\.\d+\.\d+$/.test(v||''))throw Error('update');
 if(compare(v,version)<=0)return null;
 const name=win?'RealWave-Setup-'+v+'.exe':'RealWave-Mac-'+(arch==='arm64'?'Apple-Silicon':'Intel')+'-'+v+'.dmg';
 return {version:v,url:release.assets?.some(a=>a.name===name)?site+'/releases/download/v'+v+'/'+name:site+'/releases/latest'};
}
function fault(error){
 const value=String(error?.code||'')+' '+String(error?.message||'');
 if(/EACCES|EPERM/.test(value))return 'permission';
 if(/previous|anterior|reinicie|restart your computer/i.test(value))return 'restart';
 if(/still running|aberto|execução|quit|encerre/i.test(value))return 'busy';
 if(/fetch|download|network|conexão|timed out|ENOTFOUND|update/i.test(value))return 'network';
 if(/verification failed|checksum|digest/i.test(value))return 'integrity';
 if(/spicetify|loader|xpui|catalog|search format/i.test(value))return 'incompatible';
 return 'setup';
}
async function run(api,command){
 let preferenceValue=preference.get();
 if(command.startsWith('lang-')){preferenceValue=preference.set(command.slice(5));command='status';}
 const pt=preferenceValue==='pt'||(preferenceValue==='auto'&&(process.env.RW_LOCALE||Intl.DateTimeFormat().resolvedOptions().locale).toLowerCase().startsWith('pt'));
 const t=(a,b)=>pt?b:a;
 let i=inspect(api),extra={};
 try{
  if(command==='updates'){
   const next=await update(i);
   extra=next?{heading:'RealWave '+next.version,message:t('A new release is available. Open the official download?','Nova versão disponível. Abrir o download oficial?'),url:next.url}:{message:t('RealWave is up to date.','O RealWave está atualizado.')};
  }else if(['launch','repair','restore','uninstall'].includes(command)){
   const removing=command==='uninstall',restoring=command==='restore'||removing;
   if(restoring&&i.legacy)throw Error('Restore your existing customization first');
   if(!restoring&&i.blocked)return output();
   if(!restoring&&command==='repair'&&i.legacy)throw Error('Legacy customization');
   if(restoring&&i.installed&&!i.restore)throw Error('Original backup unavailable');
   if(!restoring||i.restore){
    if((restoring||command==='repair'||!i.installed&&!i.legacy)&&api.running())throw Error('Spotify still running');
    await api.main({restore:restoring,repair:command==='repair',open:!removing});
    i=inspect(api);
   }
   if(removing){
    await stopManagedService();
    extra={removed:true};
   }else if(restoring)extra={message:t('Original interface restored. Library preserved.','Interface original restaurada. Biblioteca preservada.')};
  }
 }catch(e){
  const code=fault(e);
  const messages={
   busy:t('Quit Spotify completely, then try again.','Encerre o Spotify completamente e tente novamente.'),
   permission:t('Allow RealWave to update Spotify and try again.','Permita que o RealWave atualize o Spotify e tente de novo.'),
   network:t('Check your connection and try again.','Verifique a conexão e tente novamente.'),
   restart:t('Restart your computer to finish upgrading the previous service.','Reinicie o computador para atualizar o serviço anterior.'),
   incompatible:t('This interface failed the compatibility check. Spotify was preserved.','A interface falhou na verificação de compatibilidade. O Spotify foi preservado.'),
   integrity:t('Download verification failed. Installation stopped.','A verificação do download falhou. Instalação interrompida.')
  };
  extra={error:code,heading:t('Action incomplete','Ação não concluída'),message:messages[code]||t('Check the original installation. You can review a report before sharing it.','Verifique a instalação original. Você pode revisar o relatório antes de compartilhar.')};
 }
 function output(){
  console.log('RWUI '+JSON.stringify({...describe(i,pt),...extra,pt,preference:preferenceValue,version,spotify:i.spotify||'—',status:i.status,blocked:i.blocked,legacy:i.legacy,installed:i.installed,warning:i.status==='unverified'||i.legacy,restore:i.restore,repair:!i.blocked&&!i.legacy,report:issue(i,extra.error)}));
 }
 output();
}
async function stopManagedService(){
 const agent=join(os.homedir(),'Library/LaunchAgents/com.realwave.data.plist');
 if(!win&&fs.existsSync(agent)&&fs.readFileSync(agent,'utf8').includes('RealWave.app/Contents/Resources/')){
  const retained=join(base,'Installations','agent-'+randomUUID()+'.plist');
  fs.mkdirSync(dirname(retained),{recursive:true});
  execFileSync('/bin/launchctl',['bootout','gui/'+process.getuid(),agent]);
  fs.renameSync(agent,retained);return;
 }
 if(!fs.existsSync(join(config.dataDir,'connection.json')))return;
 const c=config.init();
 try{
  const reply=await fetch('http://127.0.0.1:'+c.port+'/v1/service/stop',{method:'POST',headers:{'Content-Type':'application/json','X-RealWave-Token':c.token},body:'{}',signal:AbortSignal.timeout(5000),redirect:'error'});
  if(!reply.ok)throw Error('restart your computer');
 }catch(e){if(e.cause?.code!=='ECONNREFUSED')throw e;}
}
module.exports={run,issue,compatibility,inspect,compare,describe,fault};
