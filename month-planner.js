// Drafts stay out of the live roster, attendance and signup data.
(() => {
  const dialog = document.createElement('dialog');
  dialog.id = 'month-planner';
  dialog.setAttribute('aria-labelledby','plan-heading');
  document.body.append(dialog);
  const el = id => dialog.querySelector('#'+id);
  const esc = escapeRosterText;
  const label = month => new Date(month+'T12:00').toLocaleDateString('en-US',{month:'long',year:'numeric'});
  const clock = t => t.slice(0,5).replace(':','');
  const title = kind => kind==='REVEILLE'?'Reveille':'Retreat';
  let plan, months, busy=false, dirty=false;
  function dismiss(){
    if(busy || (dirty && !confirm('Discard unsaved changes to this day?'))) return;
    dirty=false;
    dialog.close();
    dialog.replaceChildren();
    plan=null;
  }
  dialog.oncancel = event => { event.preventDefault(); dismiss(); };
  function screen(heading,body,actions){
    dirty=false;
    dialog.innerHTML=`<div class="plan-title"><div><p class="eyebrow">SUPER ADMIN · SCHEDULE PLANNER</p>
      <h2 id="plan-heading" tabindex="-1">${esc(heading)}</h2></div>
      <button type="button" class="secondary" id="plan-close" aria-label="Close planner">×</button></div>
      <div class="plan-body">${body}</div>
      <div class="plan-footer"><span role="alert" id="plan-status"></span>${actions}</div>`;
    el('plan-close').onclick=dismiss;
    el('plan-heading').focus();
  }
  async function run(task){
    if(busy)return;
    busy=true;
    dialog.setAttribute('aria-busy','true');
    el('plan-status').textContent='Working…';
    try { await task(); }
    catch(e){ el('plan-status').textContent=e.message||'Could not load the schedule. Try again.'; }
    finally { busy=false; dialog.removeAttribute('aria-busy'); }
  }
  async function rpc(op, target, changes){
    const {data,error}=await window.det607Supabase.rpc('det_month_plan',{
      op, target:target||null, revision:plan?.revision||null, changes:changes||null
    });
    if(error) throw error;
    return data;
  }
  function chooseMonth(){
    const available=months.filter(m=>m.status!=='PUBLISHED');
    const chosen=available.find(m=>m.month===scheduleMonthValue()+'-01')||available[0];
    screen('Plan a month',`<p>Prepare Monday–Thursday details in private. Cadets can sign up only after you publish.</p>
      ${chosen?`<label>Schedule month<select id="plan-month">${months.map(m=>
        `<option value="${m.month}" ${m===chosen?'selected':''} ${m.status==='PUBLISHED'?'disabled':''}>${label(m.month)} · ${esc(m.label)} · ${m.status==='NEW'?'New':m.status==='DRAFT'?'Draft':'Published'}</option>`).join('')}</select></label>
      <p class="muted">Opening a new month creates a saved draft. Existing drafts keep your changes.</p>`:
      '<p>No unpublished full months are available. Add the next semester under Overview → Manage semesters.</p>'}`,
      `<button class="secondary" id="plan-exit">Close</button>${chosen?'<button class="primary" id="plan-open">Open draft</button>':''}`);
    el('plan-exit').onclick=dismiss;
    if(chosen) el('plan-open').onclick=()=>run(async()=>{
      plan=await rpc('open',el('plan-month').value);
      calendar();
    });
  }
  function calendar(saved=''){
    const days=[...new Set(plan.rows.map(r=>r.detail_date))];
    const active=plan.rows.filter(r=>!r.blocked);
    const blocked=days.filter(date=>plan.rows.some(r=>r.detail_date===date&&r.blocked));
    const notes=active.filter(r=>r.attention_note);
    const cells=days.map((date,i)=>{
      const rows=plan.rows.filter(r=>r.detail_date===date);
      const block=rows.find(r=>r.blocked);
      return `<button class="plan-day" data-day="${date}" ${i===0?'style="grid-column-start:'+new Date(date+'T12:00').getDay()+'"':''}>
        <strong>${portalDate(date,'short')}</strong>
        ${block?`<span class="plan-block">Blocked · ${esc(block.blocked_reason||'Closed')}</span>`:
        rows.map(r=>`<span class="plan-slot ${r.detail_type}">${title(r.detail_type)} · ${clock(r.report_time)} / ${clock(r.ceremony_time)}
        ${r.attention_note?`<b>! ${esc(r.attention_note)}</b>`:''}</span>`).join('')}</button>`;
    }).join('');
    screen(label(plan.month)+' · Draft',`<p class="plan-info"><strong>Private draft</strong> · ${active.length} details · ${active.length*3} GMC + ${active.length} POC positions · ${blocked.length} blocked dates · ${notes.length} notes</p>
      <p>Select a day to block it, change times or add notes. Times show report / ceremony (ET).</p>
      <div class="plan-grid">${cells}</div>`,
      '<button class="secondary" id="plan-switch">Change month</button><button class="secondary" id="plan-exit">Close draft</button><button class="primary" id="plan-review">Review draft</button>');
    el('plan-switch').onclick=chooseMonth;
    el('plan-exit').onclick=dismiss;
    dialog.querySelectorAll('[data-day]').forEach(button=>button.onclick=()=>edit(button.dataset.day));
    if(saved){
      el('plan-status').textContent=portalDate(saved,'short')+' saved';
      dialog.querySelector('[data-day="'+saved+'"]').focus();
    }
    el('plan-review').onclick=()=>{
      screen('Review '+label(plan.month),`<p><strong>${active.length} active details · ${active.length*4} positions</strong> (${active.length*3} GMC, ${active.length} POC)</p>
        <h3>Blocked dates (${blocked.length})</h3>${blocked.map(date=>`<p>${portalDate(date,'short')} · ${esc(plan.rows.find(r=>r.detail_date===date&&r.blocked).blocked_reason||'Closed')}</p>`).join('')}
        <h3>Attention notes (${notes.length})</h3>${notes.map(r=>`<p>${portalDate(r.detail_date,'short')} · ${title(r.detail_type)} — ${esc(r.attention_note)}</p>`).join('')}
        <p class="plan-info">Publishing opens eligible shifts immediately and queues notification emails for active members.</p>`,
        '<button class="secondary" id="plan-back">Back to draft</button><button class="primary" id="plan-publish">Publish schedule</button>');
      el('plan-back').onclick=()=>calendar();
      el('plan-publish').onclick=()=>{
        if(!confirm('Publish '+label(plan.month)+' now, open signups and queue emails?'))return;
        run(async()=>{
          const month=plan.month;
          await rpc('publish',month);
          screen(label(month)+' published','<p>Signups are open. Check Email usage for delivery progress.</p>','<button class="primary" id="plan-done">Done</button>');
          el('plan-done').onclick=dismiss;
          try {
            const {data:{session}}=await window.det607Supabase.auth.getSession();
            await applySession(session);
            const p=window.det607Period;
            const t=p.terms.find(t=>t.start_date<=month && t.end_date>=month);
            if(t){
              const picker=document.getElementById('view-semester');
              picker.value=t.id;
              picker.dispatchEvent(new Event('change'));
            }
            p.changeMonth(month.slice(0,7));
            showView('schedule');
          }catch{el('plan-status').textContent='Published. Refresh to view the schedule.';}
        });
      };
    };
  }
  function edit(date){
    const rows=plan.rows.filter(r=>r.detail_date===date);
    const block=rows.find(r=>r.blocked);
    screen(portalDate(date,'year'),`<form id="plan-form">
      <label class="plan-check"><input type="checkbox" id="plan-block" ${block?'checked':''}> Block both details for this day</label>
      <label id="plan-reason-label">Reason visible after publication<input id="plan-reason" maxlength="250" required value="${esc(block?.blocked_reason||'')}"></label>
      <div id="plan-shifts">${rows.map(r=>`<fieldset><legend>${title(r.detail_type)}</legend>
        <div class="plan-times">${['report','ceremony'].map(k=>`<label>${k==='report'?'Report':'Ceremony'} (HHMM)<input id="${r.detail_type}-${k}" required inputmode="numeric" maxlength="4" pattern="([01][0-9]|2[0-3])[0-5][0-9]" value="${clock(r[k+'_time'])}"></label>`).join('')}</div>
        <label>Attention note (optional)<textarea id="${r.detail_type}-note" maxlength="500" placeholder="Example: Half-staff today">${esc(r.attention_note||'')}</textarea></label></fieldset>`).join('')}</div></form>`,
      '<button class="secondary" id="plan-back">Cancel</button><button type="submit" form="plan-form" class="primary">Save day</button>');

    const toggle=()=>{
      el('plan-reason-label').hidden=el('plan-reason').disabled=!el('plan-block').checked;
      el('plan-shifts').hidden=el('plan-block').checked;
      el('plan-shifts').querySelectorAll('fieldset').forEach(f=>f.disabled=el('plan-block').checked);
    };
    toggle();
    el('plan-block').onchange=toggle;
    el('plan-form').oninput=()=>{dirty=true};
    el('plan-back').onclick=()=>{if(!busy)calendar()};
    el('plan-form').onsubmit=event=>{
      event.preventDefault();
      const changes={date,blocked:el('plan-block').checked,reason:el('plan-reason').value};
      for(const r of rows){
        const kind=r.detail_type;
        changes[kind]=Object.fromEntries(['report','ceremony','note'].map(k=>[k,el(kind+'-'+k).value.trim()]));
      }
      run(async()=>{plan=await rpc('save',plan.month,changes); calendar(date);});
    };
  }
  function start(){
    if(window.det607CurrentProfile?.admin_level!=='SUPER_ADMIN') return;
    screen('Plan a month','','');
    dialog.showModal();
    run(async()=>{months=await rpc('list');chooseMonth()});
  }
  document.getElementById('publish').onclick=start;
})();
