(()=>{
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const state={profile:null,month:'',record:null,team:[],teamError:'',currentMonth:'',draftSlots:[],message:''};
const monthStart=value=>`${value}-01`;
const isAdmin=()=>['ADMIN','SUPER_ADMIN'].includes(state.profile?.admin_level);
const monthLabel=value=>{const [y,m]=value.split('-').map(Number);return new Date(Date.UTC(y,m-1,1)).toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'})};
const shiftMonth=(value,delta)=>{const [y,m]=value.split('-').map(Number),d=new Date(Date.UTC(y,m-1+delta,1));return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}`};
const fullDate=value=>new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const dateOnly=value=>new Date(`${value}T12:00:00Z`).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric',timeZone:'UTC'});
const historyMonthLabel=value=>monthLabel(String(value).slice(0,7));
function slotsFor(record){
  if(Array.isArray(record?.unavailable_slots))return record.unavailable_slots.filter(x=>x&&x.date&&['Reveille','Retreat'].includes(x.detail));
  // Preserve the old whole-day selections as both details when reading legacy records.
  return (Array.isArray(record?.unavailable_dates)?record.unavailable_dates:[]).flatMap(date=>['Reveille','Retreat'].map(detail=>({date,detail})));
}
function ensureDialog(){
  if($('#availability-dialog'))return $('#availability-dialog');
  const dialog=document.createElement('dialog');dialog.id='availability-dialog';dialog.className='availability-dialog';dialog.setAttribute('aria-labelledby','availability-dialog-title');
  dialog.innerHTML=`<form class="availability-dialog-card" id="availability-form"><button class="availability-dialog-close" type="button" aria-label="Close">×</button><p class="eyebrow">AVAILABILITY GUIDANCE</p><h2 id="availability-dialog-title">Report a schedule conflict</h2><p class="availability-dialog-intro"><strong>Mark a detail you cannot attend.</strong> Select the date and whether it is Reveille or Retreat. This helps admins plan; it does not block an assignment.</p><div class="availability-entry-controls"><label for="availability-date">Date<input id="availability-date" type="date" required></label><label for="availability-detail">Detail<select id="availability-detail"><option>Reveille</option><option>Retreat</option></select></label><button class="secondary" id="add-availability-slot" type="button">Add detail</button></div><div class="availability-draft-list" id="availability-draft-list"></div><label class="availability-dialog-note" for="availability-note">Optional note for the admin<textarea id="availability-note" maxlength="300" placeholder="Add brief context if needed."></textarea><small>Maximum 300 characters. Avoid sensitive personal details.</small></label><div class="availability-dialog-footer"><span class="availability-dialog-status" id="availability-dialog-status" role="status"></span><div><button class="secondary" type="button" id="cancel-availability">Cancel</button><button class="primary" type="button" id="save-availability">Submit availability</button></div></div></form>`;
  document.body.append(dialog);
  dialog.querySelector('form').addEventListener('submit',e=>e.preventDefault());
  dialog.querySelector('.availability-dialog-close').addEventListener('click',()=>dialog.close());
  $('#cancel-availability').addEventListener('click',()=>dialog.close());
  $('#add-availability-slot').addEventListener('click',addSlot);
  $('#save-availability').addEventListener('click',save);
  $('#availability-draft-list').addEventListener('click',e=>{const button=e.target.closest('[data-remove-slot]');if(!button)return;state.draftSlots.splice(Number(button.dataset.removeSlot),1);renderDraftSlots()});
  dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close()});
  return dialog;
}
function renderDraftSlots(){
  const list=$('#availability-draft-list');if(!list)return;
  list.innerHTML=state.draftSlots.length?`<p class="availability-list-label">Details you cannot attend</p>${state.draftSlots.map((slot,index)=>`<div class="availability-draft-item"><span><strong>${esc(fullDate(slot.date))}</strong><small>${esc(slot.detail)}</small></span><button type="button" class="text-button" data-remove-slot="${index}" aria-label="Remove ${esc(slot.detail)} on ${esc(slot.date)}">Remove</button></div>`).join('')}`:'<p class="muted">No conflicts added yet. Add a date and detail above, or submit a note only.</p>';
}
function openEditor(){
  if(!state.profile||!window.det607Supabase)return;
  if(state.month<state.currentMonth)return;
  const record=state.record||{};state.draftSlots=slotsFor(record).map(slot=>({...slot}));
  const dialog=ensureDialog();$('#availability-note').value=record.note||'';
  $('#availability-dialog-status').textContent='';
  $('#save-availability').disabled=false;$('#save-availability').textContent=Number(record.revision||0)?'Save one update':'Submit availability';
  const today=window.det607PortalToday?.()||new Date().toISOString().slice(0,10),input=$('#availability-date');input.min=today;
  let firstDate=state.month===state.currentMonth&&today.slice(0,7)===state.month?today:`${state.month}-01`;
  const preferred=new Date(`${firstDate}T12:00:00Z`);while([0,6].includes(preferred.getUTCDay()))preferred.setUTCDate(preferred.getUTCDate()+1);
  input.value=preferred.toISOString().slice(0,10);
  renderDraftSlots();dialog.showModal();input.focus();
}
function addSlot(){
  const date=$('#availability-date').value,detail=$('#availability-detail').value;
  if(!date)return $('#availability-date').reportValidity();
  const today=window.det607PortalToday?.()||new Date().toISOString().slice(0,10);
  if(date.slice(0,7)!==state.month)return statusDialog(`Choose a date in ${monthLabel(state.month)}.`,true);
  if(date<today)return statusDialog('Choose today or a future date.',true);
  if([0,6].includes(new Date(`${date}T12:00:00`).getDay()))return statusDialog('Flag details are scheduled on weekdays. Choose Monday through Friday.',true);
  if(state.draftSlots.some(x=>x.date===date&&x.detail===detail))return statusDialog('That date and detail are already on your list.',true);
  state.draftSlots.push({date,detail});state.draftSlots.sort((a,b)=>a.date.localeCompare(b.date)||a.detail.localeCompare(b.detail));
  statusDialog('');renderDraftSlots();
}
function statusDialog(message,error=false){const el=$('#availability-dialog-status');if(el){el.textContent=message;el.classList.toggle('error',error)}}
function display(){
  const root=$('#availability-view-content');if(!root)return;
  const record=state.record||{},slots=slotsFor(record),revision=Number(record.revision||0),locked=revision>=2||state.month<state.currentMonth;
  const list=slots.length?slots.map(slot=>`<div class="availability-summary-item"><strong>${esc(fullDate(slot.date))}</strong><span>${esc(slot.detail)}</span></div>`).join(''):'<p class="muted">No unavailable details submitted for this month.</p>';
  const adminContent=state.teamError?`<p class="availability-error">All submitted availability could not be loaded: ${esc(state.teamError)}</p>`:state.team.length?state.team.map(person=>{const entries=slotsFor(person);return `<article class="availability-person"><div><strong>${esc(person.full_name)}</strong><small>${esc(person.cadet_type||'Member')}${person.admin_level&&person.admin_level!=='NONE'?' · '+esc(person.admin_level):''}${person.active===false?' · Inactive':''}</small><small>${esc(historyMonthLabel(person.month_start))}</small></div><div class="availability-person-dates">${entries.length?entries.map(slot=>`<span class="tag warn">${esc(dateOnly(slot.date))} · ${esc(slot.detail)}</span>`).join(''):'<span class="muted">No unavailable details listed</span>'}${person.note?`<p>${esc(person.note)}</p>`:''}</div><span class="availability-revision">${person.revision?`${person.revision}/2 submissions`:'Submitted'}</span></article>`}).join(''):'<p class="muted">No availability has been submitted yet.</p>';
  root.innerHTML=`<div class="availability-summary-card"><div class="availability-toolbar"><div><p class="eyebrow">${esc(monthLabel(state.month).toUpperCase())}</p><h3>Unavailable details</h3></div><div class="availability-month"><button type="button" data-availability-month="-1" aria-label="Previous month">‹</button><input id="availability-month" type="month" value="${state.month}" aria-label="Availability month"><button type="button" data-availability-month="1" aria-label="Next month">›</button></div></div><p class="availability-guidance"><strong>What you are marking:</strong> a Reveille or Retreat you expect you cannot attend. Unmarked details mean you have no conflict to report. Admins may still assign you if mission needs require it.</p><div class="availability-summary-list">${list}</div>${record.note?`<p class="availability-saved-note"><strong>Note for admin:</strong> ${esc(record.note)}</p>`:''}<div class="availability-summary-footer"><span class="availability-revision">${revision}/2 submissions this month</span><span class="availability-page-status" role="status">${esc(state.message)}</span><button type="button" class="primary" id="availability-page-action" ${locked?'disabled':''}>${locked?'Updates used or month closed':revision?'Make one update':'Add availability'}</button></div>${locked?`<small class="availability-locked-note">${state.month<state.currentMonth?'Past months are read-only.':'You have used your one update for this month. Contact an administrator if a correction is needed.'}</small>`:''}</div>${isAdmin()?`<section class="availability-admin"><div class="panel-title"><div><p class="eyebrow">ADMIN VIEW</p><h3>All submitted unavailability (${state.team.length})</h3><p class="muted">Every member submission across months, including specific Reveille or Retreat dates and notes. Use this as assignment guidance; it does not block placements.</p></div><button type="button" class="secondary" id="refresh-availability">Refresh</button></div><div class="availability-team">${adminContent}</div></section>`:''}`;
  $('#availability-month').addEventListener('change',e=>{if(e.target.value){state.month=e.target.value;state.message='';load()}});
  const pageAction=$('#availability-page-action');if(pageAction)pageAction.onclick=openEditor;
  $('#refresh-availability')?.addEventListener('click',load);
}
async function load(){
  if(!state.profile||!window.det607Supabase)return;
  const action=$('#set-availability');if(action)action.hidden=false;
  state.currentMonth=(window.det607PortalToday?.()||new Date().toISOString().slice(0,10)).slice(0,7);if(!state.month)state.month=state.currentMonth;
  const root=$('#availability-view-content');if(root)root.innerHTML='<p class="muted">Loading availability…</p>';
  const {data,error}=await window.det607Supabase.rpc('get_my_month_availability',{target_month:monthStart(state.month)});
  if(error){if(root)root.innerHTML=`<p class="availability-error">Availability could not be loaded: ${esc(error.message)}</p>`;return}
  state.record=Array.isArray(data)?data[0]:data;state.team=[];state.teamError='';
  if(isAdmin()){
    const result=await window.det607Supabase.rpc('admin_get_all_member_availability');
    state.team=result.error?[]:(result.data||[]);state.teamError=result.error?.message||'';
  }
  display();
}
async function save(){
  const button=$('#save-availability');if(!button)return;
  const note=$('#availability-note').value.trim();if(!state.draftSlots.length&&!note)return statusDialog('Add a Reveille/Retreat conflict or a note before submitting.',true);button.disabled=true;button.textContent='Saving…';statusDialog('');
  const {data,error}=await window.det607Supabase.rpc('save_my_month_availability',{target_month:monthStart(state.month),new_unavailable_slots:state.draftSlots,new_note:note||null});
  if(error){button.disabled=false;button.textContent=Number(state.record?.revision||0)?'Save one update':'Submit availability';return statusDialog(error.message,true)}
  state.record=Array.isArray(data)?data[0]:data;state.message='Availability saved. Admins can use it as guidance when assigning shifts.';ensureDialog().close();await load();
}
function openCurrentMonth(){state.month=state.currentMonth||((window.det607PortalToday?.()||new Date().toISOString().slice(0,10)).slice(0,7));load().then(openEditor)}
document.addEventListener('click',e=>{const button=e.target.closest('[data-availability-month]');if(button){state.month=shiftMonth(state.month,Number(button.dataset.availabilityMonth));state.message='';load()}});
document.addEventListener('det607:profile',e=>{state.profile=e.detail?.profile||window.det607CurrentProfile;if(state.profile){state.month=state.month||((window.det607PortalToday?.()||new Date().toISOString().slice(0,10)).slice(0,7));load()}});
document.addEventListener('DOMContentLoaded',()=>{
  state.profile=window.det607CurrentProfile;
  $('#set-availability')?.addEventListener('click',openCurrentMonth);
  if(state.profile)load();
});
})();
