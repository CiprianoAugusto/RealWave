
root.addEventListener('click',async event=>{
 const button=event.target.closest('[data-action="rwToggleActivity"]');if(!button)return;
 event.preventDefault();button.disabled=true;
 try{const activityPaused=!rwData.status.settings?.activityPaused;
 await rwData.setPaused(activityPaused);rwStatus=rwData.status;render();
 toast(activityPaused?rwText("AI curation is paused."):rwText("AI curation is active."));
 }catch(error){toast(error.message);button.disabled=false;}
});
