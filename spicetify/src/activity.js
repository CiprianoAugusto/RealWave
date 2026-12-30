
root.addEventListener('click',async event=>{
 const button=event.target.closest('[data-action="rwToggleActivity"]');if(!button)return;
 event.preventDefault();button.disabled=true;
 try{const activityPaused=!rwData.status.settings?.activityPaused;
 await rwData.setPaused(activityPaused);rwStatus=rwData.status;render();
 toast(activityPaused?rwText("Background updates paused. Search and playback are available."):rwText("Background updates resumed."));
 }catch(error){toast(error.message);button.disabled=false;}
});
