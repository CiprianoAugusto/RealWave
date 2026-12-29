// Spotify and Spicetify initialise independently. Do not require optional APIs.
(()=>{
  const started=Date.now();
  const timer=setInterval(()=>{
    const sp=globalThis.Spicetify,history=sp?.Platform?.History;
    if(Date.now()-started>60000){clearInterval(timer);return;}
    if(!sp?.React?.createElement||!sp.Player||!history)return;
    const navigate=history.replace||history.push;
    if(typeof navigate!=='function')return;
    try{navigate.call(history,'/realwave');clearInterval(timer);}catch{/* History still mounting. */}
  },250);
})();
