const seed={details:[
 {id:1,date:'2026-09-21',type:'Reveille',report:'08:25',time:'08:30',cadets:['Jordan Lee','Amaya Carter',''],poc:'Cadet Capt. D. Brooks',status:'open'},
 {id:2,date:'2026-09-21',type:'Retreat',report:'16:25',time:'16:30',cadets:['Noah Williams','Kai Martinez','Sophia Patel'],poc:'Cadet 2d Lt. R. Allen',status:'ready'},
 {id:3,date:'2026-09-22',type:'Reveille',report:'08:25',time:'08:30',cadets:['Maya Johnson','', ''],poc:'Cadet Capt. D. Brooks',status:'open'},
 {id:4,date:'2026-09-22',type:'Retreat',report:'16:25',time:'16:30',cadets:['Jordan Lee','Amaya Carter','Noah Williams'],poc:'',status:'open'},
 {id:5,date:'2026-09-23',type:'Reveille',report:'08:25',time:'08:30',cadets:['Sophia Patel','Kai Martinez','Maya Johnson'],poc:'Cadet 2d Lt. R. Allen',status:'ready'},
 {id:6,date:'2026-09-23',type:'Retreat',report:'16:25',time:'16:30',cadets:['','', ''],poc:'Cadet Capt. D. Brooks',status:'open'},
 {id:7,date:'2026-09-24',type:'Reveille',report:'08:25',time:'08:30',cadets:['Noah Williams','Jordan Lee','Amaya Carter'],poc:'Cadet Capt. D. Brooks',status:'ready'},
 {id:8,date:'2026-09-24',type:'Retreat',report:'15:55',time:'16:00',cadets:['Maya Johnson','Sophia Patel',''],poc:'Cadet 2d Lt. R. Allen',status:'open'},
 {id:9,date:'2026-09-25',type:'Reveille',report:'08:25',time:'08:30',cadets:['','', ''],poc:'',status:'open'},
 {id:10,date:'2026-09-25',type:'Retreat',report:'16:25',time:'16:30',cadets:['Kai Martinez','Noah Williams','Jordan Lee'],poc:'Cadet Capt. D. Brooks',status:'ready'}],blocked:{'2026-09-28':'Holiday'},
 requests:[{id:1,type:'Coverage',cadet:'Jordan Lee',detail:'Tue, Sep 22 · Retreat',reason:'Academic commitment',status:'Awaiting volunteer'},{id:2,type:'Swap',cadet:'Amaya Carter',detail:'Thu, Sep 24 · Retreat',reason:'Medical appointment',status:'Awaiting approval'}],
 attendance:[{detail:'Mon, Sep 21 · Reveille',cadet:'Jordan Lee',role:'Cadet',time:'08:24',status:'attended'},{detail:'Mon, Sep 21 · Reveille',cadet:'Amaya Carter',role:'Cadet',time:'08:25',status:'attended'},{detail:'Mon, Sep 21 · Reveille',cadet:'Cadet Capt. D. Brooks',role:'POC lead',time:'08:22',status:'attended'},{detail:'Fri, Sep 18 · Retreat',cadet:'Cadet 2d Lt. R. Allen',role:'POC lead',time:'—',status:'no-show'}],
 cases:[{id:1,cadet:'Cadet 2d Lt. R. Allen',detail:'Fri, Sep 18 · Retreat',initiator:'Maj. A. Reynolds',status:'Supervisor review',poc:true,facts:'POC lead did not report for assigned retreat detail. Cadet coverage was present.'}]};
 // Production starts empty; only the authenticated Supabase session can populate the roster.
let data=window.det607Data={details:[],blocked:{},requests:[],attendance:[],cases:[]},month=new Date().getMonth(),year=new Date().getFullYear();
 const $=s=>document.querySelector(s), $$=s=>[...document.querySelectorAll(s)], save=()=>{};
 const fmtDate=s=>portalDate(s), initials=n=>n? n.split(' ').filter(x=>!['Cadet','Capt.','2d','Lt.'].includes(x)).map(x=>x[0]).slice(-2).join(''):'+';
 function openPositions(d) {
   const gmcs = new Set((d.cadetIds || d.cadets).filter(Boolean)).size;
   return Math.max(0, 3 - gmcs) + (d.pocId || d.poc ? 0 : 1);
 } function toast(t){let x=$('#toast');x.textContent=t;x.classList.add('show');setTimeout(()=>x.classList.remove('show'),3200)}

window.det607DashboardGreeting = () => {
  const clock = overviewClock();
  const greeting = clock < '1200' ? 'Good morning' : clock < '1700' ? 'Good afternoon' : 'Good evening';
  return greeting + ', ' + (window.det607CurrentProfile?.full_name || 'Cadet') + '.';
};
const headerDate = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/New_York', weekday:'long', month:'long', day:'numeric', year:'numeric'
});
let lastHeaderDay;
function refreshPortalHeader() {
  const day = headerDate.format(new Date());
  const changed = lastHeaderDay && lastHeaderDay !== day;
  lastHeaderDay = day;
  const label = day + ' · DET 607 operations';
  if ($('#today-label').textContent !== label) $('#today-label').textContent = label;
  if (!window.det607CurrentProfile) return;
  if ($('#dashboard').classList.contains('active-view')) {
    const greeting = window.det607DashboardGreeting();
    if ($('#page-title').textContent !== greeting) $('#page-title').textContent = greeting;
  }
  if (changed) renderDashboard();
}
function followPortalClock() {
  refreshPortalHeader();
  setTimeout(followPortalClock, 60000 - Date.now() % 60000);
}
window.addEventListener('pageshow', refreshPortalHeader);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshPortalHeader();
});
document.addEventListener('det607:profile', refreshPortalHeader);
function showView(id){$$('.view').forEach(x=>x.classList.toggle('active-view',x.id===id));$$('.nav').forEach(x=>x.classList.toggle('active',x.dataset.view===id));$('#page-title').textContent=id==='dashboard'?window.det607DashboardGreeting():({resources:'Resource Center',schedule:'Operations schedule',open:'Open flag detail positions',attendance:'Attendance and accountability',requests:'Coverage and swaps',counseling:'Counseling case queue',roster:'Cadet directory','email-usage':'Email usage',audit:'Organization audit log','assignment-notes':'Member assignment notes',reports:'DET 607 reports'})[id]||'DET 607 Flag Detail Management';if(id==='requests')window.loadCoverageRequests?.();if(id==='audit')window.det607LoadAuditLog?.();if(id==='assignment-notes')window.det607LoadAssignmentNotes?.();if(id==='reports')window.det607LoadReports?.();}
 function people(d){return [...d.cadets.map(n=>`<span class="tiny-avatar ${n?'':'empty'}">${initials(n)}</span>`),`<span class="tiny-avatar poc ${d.poc?'':'empty'}">${initials(d.poc)||'P'}</span>`].join('')}
 window.det607PortalToday=()=>{const parts=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).filter(part=>part.type!=='literal').map(part=>[part.type,part.value]));return `${parts.year}-${parts.month}-${parts.day}`};function dashboardDate(date){return new Date(`${date}T12:00`).toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})}
 function renderCalendar(){let days=['Mon','Tue','Wed','Thu','Fri'];let first=new Date(year,month,1),last=new Date(year,month+1,0);let cells=days.map(d=>`<div class="day-head">${d}</div>`).join('');for(let n=1;n<=last.getDate();n++){let date=new Date(year,month,n);if(date.getDay()===0||date.getDay()===6)continue;let iso=date.toISOString().slice(0,10),details=data.details.filter(d=>d.date===iso),block=data.blocked[iso];cells+=`<div class="cal-day ${iso==='2026-09-21'?'today':''} ${block?'blocked-day':''}"><div class="cal-date">${n}</div>${block?`<p class="blocked-note">${block}</p>`:details.map(d=>`<div class="mini-detail ${d.status==='ready'?'ready-card':''}" onclick="detailModal(${d.id})"><strong>${d.type} · ${d.time}</strong>${openPositions(d)?openPositions(d)+' open':'Ready'}</div>`).join('')||'<p class="blocked-note">No detail</p>'}</div>`}$('#calendar').innerHTML=cells;$('#month-title').textContent=new Date(year,month,1).toLocaleDateString('en-US',{month:'long',year:'numeric'});}
 function renderOpen(){let d=data.details.filter(x=>openPositions(x));$('#open-details').innerHTML=d.map(x=>`<article class="detail-card"><div class="date-pill">${fmtDate(x.date)}<small>${x.type}</small></div><div class="card-main"><h3>Report ${x.report} · Ceremony ${x.time}</h3><p>${x.cadets.filter(Boolean).length}/3 cadets · ${x.poc?'POC lead assigned':'POC lead needed'}</p><div class="tags">${x.cadets.filter(y=>!y).length?`<span class="tag warn">${x.cadets.filter(y=>!y).length} cadet position(s)</span>`:''}${!x.poc?'<span class="tag danger">1 POC lead position</span>':''}</div></div><div class="card-actions"><button class="secondary" onclick="detailModal(${x.id})">Details</button><button class="primary" onclick="signup(${x.id})">Self-assign</button></div></article>`).join('')||'<p class="muted">All details are fully staffed.</p>'}
 function renderAttendance(){ $('#attendance-list').innerHTML=data.attendance.map(a=>`<div class="attendance-item"><strong>${a.detail}</strong><span>${a.cadet}<br><small class="muted">${a.role}</small></span><span>${a.time==='—'?'Not recorded':'Clocked '+a.time}</span><span class="status ${a.status}">${a.status.replace('-',' ')}</span><button class="secondary" onclick="attendanceModal('${a.cadet}')">Update</button></div>`).join('')}
 function renderRequests(){ $('#request-list').innerHTML=data.requests.map(r=>`<article class="request-card"><div class="date-pill">${r.type}<small>${r.status}</small></div><div class="card-main"><h3>${r.cadet} · ${r.detail}</h3><p>“${r.reason}”</p><div class="tags"><span class="tag warn">Conflict check required</span></div></div><div class="card-actions"><button class="secondary" onclick="toast('Eligible cadets have been notified by email.')">Notify eligible</button><button class="primary" onclick="approveRequest(${r.id})">Approve coverage</button></div></article>`).join('')||'<p class="muted">No requests awaiting review.</p>'}
 function renderCases(){ $('#case-list').innerHTML=data.cases.map(c=>`<article class="case-card"><div class="date-pill">CASE ${c.id}<small>${c.status}</small></div><div class="card-main"><h3>${c.cadet} · ${c.detail}</h3><p>${c.facts}</p><div class="tags">${c.poc?'<span class="tag danger">POC escalation</span>':''}<span class="tag">Initiated by ${c.initiator}</span></div></div><div class="card-actions"><button class="secondary" onclick="caseModal(${c.id})">Review case</button></div></article>`).join('')||'<p class="muted">No open counseling cases.</p>'}
 function render(){renderDashboard();renderCalendar();renderOpen();renderAttendance();if(!window.loadCoverageRequests)renderRequests();renderCases();refreshPortalHeader();save()}
 function modal(html){$('#modal-content').innerHTML=html;$('#modal').classList.add('show')}function close(){ $('#modal').classList.remove('show')}
 window.detailModal=id=>{let d=data.details.find(x=>x.id===id);modal(`<p class="eyebrow">${fmtDate(d.date).toUpperCase()} · ${d.type.toUpperCase()}</p><h2>${d.type} flag detail</h2><p>Report at ${d.report}; ceremony at ${d.time}. Three cadets and one POC lead are required.</p><div class="form-row"><label>Cadet roster</label><div>${d.cadets.map((x,i)=>`<div class="detail-row" style="margin-bottom:6px"><span class="tiny-avatar ${x?'':'empty'}">${initials(x)}</span><span>${x||'Open cadet position '+(i+1)}</span></div>`).join('')}</div></div><div class="form-row"><label>POC lead</label><div class="detail-row"><span class="tiny-avatar poc ${d.poc?'':'empty'}">${initials(d.poc)||'P'}</span><span>${d.poc||'Open POC lead position'}</span></div></div><div class="modal-actions"><button class="secondary" onclick="editDetail(${id})">Edit times</button><button class="primary" onclick="signup(${id})">Assign / sign up</button></div>`)};
 window.signup=id=>{let d=data.details.find(x=>x.id===id),position=d.cadets.findIndex(x=>!x)>=0?'cadet':'poc';modal(`<p class="eyebrow">ASSIGNMENT CHECK</p><h2>Fill an open position</h2><p>This demonstrates server-side eligibility and overlap validation. The selected cadet will receive an assignment email after saving.</p><div class="form-row"><label>Cadet</label><select id="cadet-select"><option>Cadet Alex Morgan (GMC)</option><option>Cadet Taylor Reed (GMC)</option><option>Cadet Capt. D. Brooks (POC)</option></select></div><div class="form-row"><label>Position</label><select id="position-select"><option value="cadet" ${position==='cadet'?'selected':''}>Cadet position</option><option value="poc" ${position==='poc'?'selected':''}>POC lead position</option></select></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" onclick="confirmSignup(${id})">Validate & assign</button></div>`)};
 window.confirmSignup=id=>{let d=data.details.find(x=>x.id===id),name=$('#cadet-select').value.replace(/ \(.*\)/,''),pos=$('#position-select').value,conflict=data.details.find(x=>x.id!==id&&x.date===d.date&&x.type===d.type&&[...x.cadets,x.poc].includes(name));if(conflict)return toast(`${name} already has ${conflict.type} on ${fmtDate(conflict.date)}. Assignment blocked.`);if(pos==='poc'&&!name.includes('Capt.'))return toast('Only a POC may fill the POC lead position.');if(pos==='cadet'){let n=d.cadets.findIndex(x=>!x);if(n<0)return toast('No cadet position is open.');d.cadets[n]=name}else{if(d.poc)return toast('The POC lead position is already filled.');d.poc=name}d.status=openPositions(d)?'open':'ready';close();render();toast(`${name} assigned. Assignment email queued.`)};

// Use the same Eastern calendar range for the cards and their drill-downs.
function scheduleCapacity(range, details, today, clock) {
  const expected = new Set();
  const day = new Date(range.start+'T00:00:00Z');
  for (; day.toISOString().slice(0,10)<=range.end; day.setUTCDate(day.getUTCDate()+1)) {
    if (![1,2,3,4].includes(day.getUTCDay())) continue;
    for (const type of ['Reveille','Retreat']) expected.add(day.toISOString().slice(0,10)+type);
  }
  const total = expected.size;
  let blocked=0, extra=0, gmcOpen=0, pocOpen=0, filled=0, active=0;
  for (const d of details) {
    if (d.date<range.start || d.date>range.end) continue;
    if (!expected.delete(d.date+d.type)) { extra++; continue; }
    if (d.blocked) { blocked++; continue; }
    active++;
    const vacant = openPositions(d);
    filled += 4-vacant;
    if (upcomingDetail(d,today,clock)) {
      const lead = Number(!d.pocId && !d.poc);
      pocOpen += lead;
      gmcOpen += vacant-lead;
    }
  }
  return {total,active,blocked,missing:expected.size,extra,filled,gmcOpen,pocOpen};
}

function overviewMonth(today) {
  const [y, m] = today.split('-').map(Number);
  return { start: today.slice(0,7) + '-01', end: new Date(Date.UTC(y, m, 0)).toISOString().slice(0,10) };
}

// Date-only labels stay on the scheduled day across time zones.
function portalDate(value, style='short') {
  if (!value) return '';
  const date = new Date(value+'T12:00:00Z');
  if (Number.isNaN(date.getTime())) return '';
  const options = style==='weekday' ? {weekday:'short'} :
    style==='month' ? {month:'short'} :
    {weekday:'short',month:'short',day:'numeric',year:style==='year'?'numeric':undefined};
  return date.toLocaleDateString('en-US',{...options,timeZone:'UTC'});
}
function updateDateHints() {
  document.querySelectorAll('input[type="date"]').forEach(input=>{
    const label=input.closest('label') || input.previousElementSibling;
    if (!label || label.tagName!=='LABEL') return;
    let hint=label.querySelector('.day-hint');
    if (!hint) {
      hint=document.createElement('span');
      hint.className='day-hint';
      const caption=document.createElement('span');
      caption.append(label.firstChild,hint);
      label.prepend(caption);
    }
    hint.textContent=input.value?' ('+portalDate(input.value,'weekday')+')':'';
  });
}
function overviewClock() {
  return new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date()).replace(':','');
}
function upcomingDetail(d,today,clock) {
  return d.date > today || (d.date === today && d.time.replace(':','') >= clock);
}

function currentRequest(r,today,clock) {
  const time = String(r.ceremony_time || '23:59').slice(0,5).replace(':','');
  return r.status === 'OPEN' && (r.detail_date > today || (r.detail_date === today && time >= clock));
}

function overviewSummary(details, profile, range, today, clock, requests, cases) {
  const admin = ['ADMIN','SUPER_ADMIN'].includes(String(profile.admin_level || profile.role || '').trim().toUpperCase().replace(/[\s-]+/g,'_'));
  const inside = date => date >= range.start && date <= range.end;
  const mine = d => !!profile.id && (d.cadetIds?.includes(profile.id) || d.pocId === profile.id);
  const all = [...new Map(details.filter(d => !d.blocked && inside(d.date)).map(d => [d.id,d])).values()]
    .sort((a,b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  const visible = admin ? all : all.filter(mine);
  const future = d => upcomingDetail(d,today,clock);
  const upcoming = visible.filter(future);
  const slots = d => admin ? openPositions(d) : profile.cadet_type === 'POC' ? Number(!d.poc)
    : profile.cadet_type === 'GMC' ? d.cadets.filter(n => !n).length : 0;
  const vacancies = all.filter(d => future(d) && slots(d) && (admin || !mine(d)));
  const open = vacancies.reduce((n,d) => n + slots(d),0);
  const capacity = all.length * 4;
  const filled = capacity - all.reduce((n,d) => n + openPositions(d),0);
  const pending = requests.filter(r => inside(r.detail_date) && currentRequest(r,today,clock));
  const reviews = cases.filter(c => inside(c.date) && ['SIGNED_AWAITING_REVIEW','DISPUTED_AWAITING_REVIEW'].includes(c.status));
  return {admin, visible, upcoming, personal: upcoming.filter(mine), todayRows: visible.filter(d => d.date === today),
    vacancies, open, slots, capacity, filled, pending, reviews};
}

let overviewRange;
document.addEventListener('input',event=>{
  if(event.target.type==='date') updateDateHints();
});
function resetOverview() {
  overviewRange = window.det607Period?.range || overviewMonth(window.det607PortalToday());
  $('#overview-start').value = overviewRange.start;
  $('#overview-end').value = overviewRange.end;
  $('#overview-end').setCustomValidity('');
  updateDateHints();
  renderDashboard();
}
function overviewDialog(title, rows, action) {
  modal(`<p class="eyebrow">OVERVIEW</p><h2>${title}</h2><p class="muted">${portalDate(overviewRange.start,'year')} through ${portalDate(overviewRange.end,'year')}</p>
    <div class="overview-list">${rows.map((row,i) => `<button class="secondary" type="button" data-overview-row="${i}">${escapeRosterText(row)}</button>`).join('') || '<p>No matching records.</p>'}</div>
    <div class="modal-actions"><button type="button" class="secondary" data-dismiss-portal-modal>Close</button></div>`);
  $$('#modal-content [data-overview-row]').forEach((button,i) => button.onclick = () => {
    dismissPortalModal();
    action(i);
  });
}

function renderDashboard() {
  const profile = window.det607CurrentProfile || {};
  const today = window.det607PortalToday();
  if (!overviewRange) return resetOverview();
  const clock = overviewClock();
  const requests = window.det607OverviewRequests;
  const cases = window.det607OverviewCases;
  const s = overviewSummary(data.details, profile, overviewRange, today, clock, requests || [], cases || []);
  const {admin, visible, upcoming, personal, todayRows, vacancies, open, capacity, filled, pending, reviews} = s;
  // The sidebar always follows the schedule picker, independent of custom Overview dates.
  const scheduleKey = typeof scheduleMonthValue === 'function' ? scheduleMonthValue() : today.slice(0,7);
  $('#open-count').textContent = data.details.filter(d => !d.blocked && d.date.startsWith(scheduleKey) && (!window.det607Period || window.det607Period.inRange(d.date)) && upcomingDetail(d,today,clock))
    .reduce((total,d) => total + openPositions(d),0);
  const showDetails = (title, list, vacanciesOnly = false) => overviewDialog(title, list.map(d =>
    `${portalDate(d.date,'year')} · ${d.type} · Report ${d.report} · Ceremony ${d.time}${d.origin?" · "+d.origin:""}${window.det607PendingLabel?.(d)?" · "+window.det607PendingLabel(d):""} · ${vacanciesOnly ? s.slots(d) : openPositions(d)} open`), i => window.detailModal(list[i].id));
  const showUpcoming = () => showDetails('Upcoming flag details (' + upcoming.length + ')', upcoming);
  const cards = $$('.metrics article');
  function card(index,label,value,caption,link,action) {
    const el = cards[index], a = el.querySelector('a');
    el.querySelector('span').textContent = label;
    el.querySelector('strong').textContent = value;
    el.querySelector('small').textContent = caption;
    a.removeAttribute('data-view-target');
    a.hidden = !action;
    a.textContent = action ? link + ' →' : '';
    a.href = '#dashboard';
    a.onclick = event => { event.preventDefault(); action?.(); };
  }
  const counts = admin ? scheduleCapacity(overviewRange,data.details,today,clock) : null;
  $('.notice strong').textContent = admin ? 'Organization flag-detail status' : 'Your flag-detail schedule';
  $('.notice p').textContent = `${portalDate(overviewRange.start,'year')} through ${portalDate(overviewRange.end,'year')} · ${visible.length} ${admin ? 'published' : 'assigned'} details · ${personal.length} upcoming for you`;
  const notice = $('.notice button');
  notice.textContent = 'My upcoming details →';
  notice.onclick = () => showDetails('My upcoming details',personal);
  const viewAll = () => showDetails(admin ? 'Published details' : 'My flag details',visible);
  const meter = $('#coverage-meter');
  meter.parentElement.hidden = !admin;
  if (admin) {
    const pct = capacity ? Math.round(100 * filled / capacity) : 0;
    meter.style.width = pct + '%';
    card(0,'Organization coverage',capacity ? pct + '%' : '—',filled + ' of ' + capacity + ' filled · ' + (visible.length*3) + ' GMC + ' + visible.length + ' POC slots','View published details',viewAll);
    card(2,'Upcoming details',upcoming.length,todayRows.length + ' scheduled today in range','View all upcoming',showUpcoming);
    const actions = [...pending.map(r => ({label:portalDate(r.detail_date,'year')+' · '+r.kind+' · '+r.requester_name, run:() => showView('requests')})),
      ...reviews.map(c => ({label:portalDate(c.date,'year')+' · Counseling · '+c.name, run:c.open}))];
    const ready = Array.isArray(requests) && Array.isArray(cases);
    card(3,'Actions requiring review',ready ? actions.length : '—',ready ?
      pending.length + ' open request' + (pending.length === 1 ? '' : 's') + ' · ' + reviews.length + ' signed case' + (reviews.length === 1 ? '' : 's') + ' awaiting review' :
      requests === null || cases === null ? 'Review data unavailable. Refresh to retry.' : 'Loading reviews…',
      'Review actions',ready && actions.length ? () => overviewDialog('Actions requiring review',actions.map(a=>a.label),i=>actions[i].run()) : null);
  } else {
    const next = upcoming[0];
    const eligible = pending.filter(r => r.requester_id !== profile.id && r.can_accept).length;
    const waiting = pending.filter(r => r.requester_id === profile.id).length;
    card(0,'My flag details',visible.length,'Assigned in this range','View details',viewAll);
    card(1,'Coverage & swaps',requests ? eligible : '—',requests ? waiting + ' of yours waiting' : 'Requests unavailable','View requests',()=>showView('requests'));
    card(2,'Next flag detail',next?.type || '—',next ? dashboardDate(next.date)+' · Report '+next.report : 'No upcoming assignment','View all upcoming',showUpcoming);
  }
  card(admin ? 1 : 3,admin ? 'Open positions' : 'Open '+(profile.cadet_type || '')+' positions',open,
    (admin ? counts.gmcOpen+' GMC + '+counts.pocOpen+' POC · ' : '') + vacancies.length+' upcoming details with openings','View vacancies',()=>showDetails('Open positions ('+open+')',vacancies,true));
  $('#today-title').textContent = new Date(today+'T12:00').toLocaleDateString('en-US',{weekday:'long',month:'long',day:'numeric'});
  $('#today-details').innerHTML = todayRows.map((d,i)=>`<div class="detail-row"><span class="detail-type">${d.type}</span>${window.det607PendingBadge?.(d)||""}<span>Report ${d.report} · Ceremony ${d.time}</span><div class="detail-people">${people(d)}</div><button type="button" class="secondary" data-today-row="${i}">View detail</button></div>`).join('') ||
    '<p class="muted">'+(today < overviewRange.start || today > overviewRange.end ? 'Today is outside the selected dates.' : 'No details scheduled today.')+'</p>';
  $$('[data-today-row]').forEach((button,i)=>button.onclick=()=>window.detailModal(todayRows[i].id));
  $('#view-all-upcoming').onclick = showUpcoming;
  $('#upcoming').innerHTML = upcoming.slice(0,4).map(d=>`<div class="timeline-item"><div class="date-box">${portalDate(d.date,'weekday')}<small>${Number(d.date.slice(-2))} ${portalDate(d.date,'month')}</small></div><div><strong>${d.type} · ${d.time}</strong><p>Report ${d.report} · ${openPositions(d)} positions open</p>${window.det607PendingBadge?.(d)||""}</div></div>`).join('') || '<p class="muted">No upcoming details in this range.</p>';
}
window.det607RenderOrganizationDashboard = window.det607RefreshCadetDashboard = renderDashboard;
const det607ShowView = showView;
showView = function showPortalView(id) {
  if(id==='resources' && (!window.det607CurrentProfile?.active || !['ADMIN','SUPER_ADMIN'].includes(window.det607CurrentProfile.admin_level))) return;
  if(id==='email-usage' && window.det607CurrentProfile?.admin_level!=='SUPER_ADMIN') return;
  det607ShowView(id);
  if(id==='email-usage') window.loadMailUsage?.();
  window.det607Period?.showPage(id);
  if(id==='attendance')window.det607RefreshAttendance?.();
  if (id === 'dashboard') {
    resetOverview();
    window.loadCoverageRequests?.();
    window.det607ReloadCases?.();
  }
  if (id === 'schedule' || id === 'open') window.det607RefreshSelectedMonth?.();
};
document.addEventListener('det607:profile', () => {
  window.det607OverviewRequests = window.det607OverviewCases = undefined;
});
 window.editDetail=id=>{let d=data.details.find(x=>x.id===id);modal(`<p class="eyebrow">TIME CHANGE</p><h2>Update detail time</h2><p>Every assigned cadet and the POC lead will receive the changed time by email.</p><div class="form-row"><label>Report time</label><input id="report" type="time" value="${d.report}"></div><div class="form-row"><label>Ceremony time</label><input id="time" type="time" value="${d.time}"></div><div class="modal-actions"><button class="primary" onclick="saveTime(${id})">Save & notify</button></div>`)};
 window.saveTime=id=>{let d=data.details.find(x=>x.id===id);d.report=$('#report').value;d.time=$('#time').value;close();render();toast('Time updated. Assignee email notifications queued.')};
 window.attendanceModal=cadet=>modal(`<p class="eyebrow">ATTENDANCE RECORD</p><h2>${cadet}</h2><div class="form-row"><label>Attendance status</label><select id="attendance-status"><option value="attended">Attended</option><option value="late">Late</option><option value="no-show">Did not attend / no-show</option><option value="excused">Excused</option></select></div><div class="form-row"><label>POC note</label><textarea id="attendance-note" placeholder="Facts only; include any action taken."></textarea></div><div class="modal-actions"><button class="primary" onclick="saveAttendance('${cadet}')">Save record</button></div>`);
 window.saveAttendance=cadet=>{let a=data.attendance.find(x=>x.cadet===cadet),s=$('#attendance-status').value;a.status=s;a.time=s==='no-show'?'—':'08:25';if(s==='no-show'){data.cases.push({id:Date.now(),cadet,detail:a.detail,initiator:'Cadet Capt. D. Brooks',status:'Pending review',poc:cadet.includes('Capt.')||cadet.includes('Lt.'),facts:$('#attendance-note').value||'No-show reported by POC.'})}close();render();toast(s==='no-show'?'No-show recorded and counseling case opened.':'Attendance record saved.')};
 window.approveRequest=id=>{data.requests=data.requests.filter(x=>x.id!==id);render();toast('Coverage approved after conflict check. All affected cadets were notified.')};
 window.caseModal=id=>{let c=data.cases.find(x=>x.id===id);modal(`<p class="eyebrow">COUNSELING CASE</p><h2>${c.cadet}</h2><p>${c.facts}</p><div class="form-row"><label>Supervisor action</label><textarea id="resolution" placeholder="Record counseling outcome or next action."></textarea></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Keep open</button><button class="primary" onclick="closeCase(${id})">Record & close</button></div>`)};window.closeCase=id=>{data.cases=data.cases.filter(x=>x.id!==id);close();render();toast('Counseling outcome recorded. Case closed and audit entry saved.')};
 $('#close-modal').onclick=close;$('#modal').onclick=e=>{if(e.target===$('#modal'))close()};$$('.nav').forEach(b=>b.onclick=()=>showView(b.dataset.view));$$('[data-view-target]').forEach(b=>b.onclick=()=>showView(b.dataset.viewTarget));
 $('#show-notifications').onclick=()=>modal('<p class="eyebrow">NOTIFICATION LOG</p><h2>Recent email events</h2><p>08:00 · September schedule published to active cadets</p><p>08:02 · Jordan Lee assigned to Reveille · confirmation queued</p><p>08:03 · POC no-show escalation sent to Super Admin</p>');$('#block-date').onclick=()=>modal('<p class="eyebrow">AVAILABILITY</p><h2>Block a date</h2><div class="form-row"><label>Date</label><input id="block-input" type="date" value="2026-09-29"></div><div class="form-row"><label>Reason</label><input id="block-reason" value="Holiday"></div><div class="modal-actions"><button class="primary" onclick="saveBlock()">Block date</button></div>');window.saveBlock=()=>{data.blocked[$('#block-input').value]=$('#block-reason').value;close();render();toast('Date blocked. No flag details will be available.')};$('#edit-times').onclick=()=>modal('<p class="eyebrow">MONTH DEFAULTS</p><h2>Default detail times</h2><p>Individual detail exceptions remain unchanged.</p><div class="form-row"><label>Reveille ceremony</label><input type="time" value="08:30"></div><div class="form-row"><label>Retreat ceremony</label><input type="time" value="16:30"></div><div class="modal-actions"><button class="primary" onclick="close();toast(\'Monthly defaults saved.\')">Save defaults</button></div>');$('#create-detail').onclick=()=>toast('Select an existing weekday date to add a time exception.');$('#assign-cadet').onclick=()=>signup(data.details.find(d=>openPositions(d)).id);$('#record-attendance').onclick=()=>attendanceModal('Jordan Lee');$('#new-case').onclick=()=>modal('<p class="eyebrow">NEW COUNSELING CASE</p><h2>Initiate counseling</h2><p>Use this for a documented attendance or accountability issue. POC cases will be elevated to the Super Admin automatically.</p><div class="form-row"><label>Cadet</label><input id="case-cadet" placeholder="Cadet name"></div><div class="form-row"><label>Detail / date</label><input id="case-detail" placeholder="e.g., Tue, Sep 22 · Retreat"></div><div class="form-row"><label>Facts</label><textarea id="case-facts" placeholder="Record objective facts and follow-up needed."></textarea></div><div class="modal-actions"><button class="primary" onclick="saveNewCase()">Open case</button></div>');window.saveNewCase=()=>{let cadet=$('#case-cadet').value.trim(),detail=$('#case-detail').value.trim(),facts=$('#case-facts').value.trim();if(!cadet||!detail||!facts)return toast('Cadet, detail, and facts are required.');data.cases.push({id:Date.now(),cadet,detail,initiator:'Maj. A. Reynolds',status:'Pending review',poc:cadet.includes('Capt.')||cadet.includes('Lt.'),facts});close();render();toast('Counseling case opened. Review notifications queued.')};$('#previous-month').onclick=()=>{month--;if(month<0){month=11;year--}renderCalendar()};$('#next-month').onclick=()=>{month++;if(month>11){month=0;year++}renderCalendar()};$('#reset').onclick=()=>{localStorage.removeItem('det607-demo');data=structuredClone(seed);month=8;year=2026;render();toast('Demo data restored.')};render();
followPortalClock();
