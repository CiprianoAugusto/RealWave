// Portable builds use an extension so that Spotify can change its React router.
let host,dispose;
function leave(){
  if(!host)return;
  try{dispose?.();}finally{host.remove();host=null;dispose=null;}
}
function toggle(){
  if(host){leave();return;}
  host=document.createElement('div');
  host.className='realwave-skin-host';
  document.body.append(host);
  try{dispose=openRealWave(host,leave);}catch(error){leave();console.error('RealWave',error);}
}
const readySince=Date.now();
const ready=setInterval(()=>{
  const sp=globalThis.Spicetify;
  if(!document.body||!sp?.Platform?.LibraryAPI||!(sp.Platform.UserAPI||sp.Platform.username)||!sp.Player||!sp.Platform.PlayerAPI){
    if(Date.now()-readySince>90000){
      clearInterval(ready);
      sp?.showNotification?.('RealWave não encontrou as APIs do Spotify. Abra Iniciar RealWave para verificar a instalação.',true);
    }
    return;
  }
  clearInterval(ready);
  // Some clients publish the registry before the wrapper discovers Webpack modules.
  if(!('origin' in sp.Player))Object.defineProperty(sp.Player,'origin',{configurable:true,enumerable:true,get:()=>sp.Platform.PlayerAPI});
  document.addEventListener('keydown',event=>{
    if(event.altKey&&event.shiftKey&&event.code==='KeyW'&&!event.repeat){event.preventDefault();toggle();}
  });
  toggle();
  try{new sp.Menu.Item('RealWave',false,toggle).register();}catch{/* Atalho disponível mesmo sem Menu. */}
},350);
