(()=>{
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state={profile:null,month:'',record:null,currentMonth:''};
const monthStart=value=>`${value}-01`;
const monthLabel=value=>{const [y,m]=value.split('-').map(Number);return new Date(Date.UTC(y,m-1,1)).toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})};
function ensureDialog(){
  if($('#availability-dialog'))return $('#availability-dialog');
  const dialog=document.createElement('dialog');dialog.id='availability-dialog';dialog.className='availability-dialog';dialog.setAttribute('aria-labelledby','availability-dialog-title');
  dialog.innerHTML=`<form class="availability-dialog-card" id="availability-form"><button class="availability-dialog-close" type="button" aria-label="Close">×</button><p class="eyebrow">ASSIGNMENT GUIDANCE</p><h2 id="availability-dialog-title">Report unavailability</h2><p class="availability-dialog-intro">Use this note to share when you may be unavailable for a potential manual assignment. Include helpful dates or time ranges. This is guidance only; you may still be assigned if needed.</p><p class="availability-note-period" id="availability-note-period"></p><label class="availability-dialog-note" for="availability-note">When are you generally unavailable?<textarea id="availability-note" maxlength="300" required placeholder="Example: Tuesday and Thursday mornings; unavailable Oct 12–16."></textarea><small>Maximum 300 characters. Avoid sensitive personal details. Your note stays active until edited or deleted. You can change it twice per month.</small></label><div class="availability-dialog-footer"><span class="availability-dialog-status" id="availability-dialog-status" role="status"></span><div><button class="secondary" type="button" id="cancel-availability">Cancel</button><button class="primary" type="button" id="save-availability">Submit note</button></div></div></form>`;
  document.body.append(dialog);
  dialog.querySelector('form').addEventListener('submit',e=>e.preventDefault());
  dialog.querySelector('.availability-dialog-close').addEventListener('click',()=>dialog.close());
  $('#cancel-availability').addEventListener('click',()=>dialog.close());
  $('#save-availability').addEventListener('click',save);
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
  return dialog;
}
function openEditor(){
  if(!state.profile||!window.det607Supabase)return;
  const record=state.record||{};
  const dialog=ensureDialog();$('#availability-note').value=record.note||'';$('#availability-note-period').textContent=`${monthLabel(record.month_start.slice(0,7))} · ${record.remaining} of 2 edits left${record.note?'':' · Initial submission is free'}`;
  $('#availability-dialog-status').textContent='';
  $('#save-availability').disabled=!!record.note && !record.remaining; if(record.note&&!record.remaining)statusDialog('Contact a Super Admin for corrections until next month.',true);$('#save-availability').textContent=Number(record.revision||0)?'Save note':'Submit note';
  dialog.showModal();$('#availability-note').focus();
}
function statusDialog(message,error=false){const el=$('#availability-dialog-status');if(el){el.textContent=message;el.classList.toggle('error',error)}}
async function load(){
  if(!state.profile||!window.det607Supabase)return;
  state.month=(window.det607PortalToday?.()||new Date().toISOString().slice(0,10)).slice(0,7);state.currentMonth=state.month;
  const action=$('#set-availability');if(action){action.hidden=false;action.textContent=Number(state.record?.revision||0)?'Update availability note':'Report availability note';}
  const {data,error}=await window.det607Supabase.rpc('get_my_month_availability',{target_month:monthStart(state.month)});
  if(error){window.det607Toast?.(error.message);return false}
  state.record=Array.isArray(data)?data[0]:data;
  if(action)action.textContent=state.record?.note?'Update availability note':'Report availability note';return true;
}
async function save(){
  const button=$('#save-availability');if(!button)return;
  const note=$('#availability-note').value.trim();if(!note)return statusDialog('Add a short note explaining when you may be unavailable.',true);button.disabled=true;button.textContent='Saving…';statusDialog('');
  const {data,error}=await window.det607Supabase.rpc('save_assignment_note',{target_member:state.profile.id,expected_update:state.record.updated_at,note_text:note,operation:'save'});
  if(error){button.disabled=false;button.textContent=Number(state.record?.revision||0)?'Save note':'Submit note';return statusDialog(error.message,true)}
  ensureDialog().close();if($('#assignment-notes')?.classList.contains('active-view'))window.det607LoadAssignmentNotes?.();await load();window.det607Toast?.('Availability note saved.');
}
document.addEventListener('det607:note-updated',e=>{if(e.detail===state.profile?.id)load()});
function openCurrentMonth(){load().then(ok=>{if(ok)openEditor()})}
document.addEventListener('det607:profile',e=>{state.profile=e.detail?.profile||window.det607CurrentProfile;if(state.profile){state.month=state.month||((window.det607PortalToday?.()||new Date().toISOString().slice(0,10)).slice(0,7));load()}});
document.addEventListener('DOMContentLoaded',()=>{
  state.profile=window.det607CurrentProfile;
  $('#set-availability')?.addEventListener('click',openCurrentMonth);
  if(state.profile)load();
});
})();
