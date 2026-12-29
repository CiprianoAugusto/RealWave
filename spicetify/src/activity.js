
root.addEventListener('click',async event=>{
 const button=event.target.closest('[data-action="rwToggleActivity"]');if(!button)return;
 event.preventDefault();button.disabled=true;
 try{const activityPaused=!rwData.status.settings?.activityPaused;
 await rwData.request('/v1/settings',{method:'POST',body:{activityPaused}});

 await rwData.refresh();rwStatus=rwData.status;render();
 toast(activityPaused?'RealWave pausado. Sua música continua.':'Atividade do RealWave retomada.');
 }catch(error){toast(error.message);button.disabled=false;}
});
