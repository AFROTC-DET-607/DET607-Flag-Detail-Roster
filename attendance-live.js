// Live attendance workflow: self check-in creates a pending record; the
// designated reviewer confirms the final status.
(() => {
  const $ = selector => document.querySelector(selector);
  const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
  let profile = null;
  let rows = [];
  const isAdmin = () => ['ADMIN', 'SUPER_ADMIN'].includes(profile?.admin_level);
  const isPoc = () => profile?.cadet_type === 'POC';
  const isSuperAdmin = () => profile?.admin_level === 'SUPER_ADMIN';
  const displayStatus = value => ({ PENDING: 'Pending confirmation', ATTENDED: 'Attended', LATE: 'Late', NO_SHOW: 'No show', EXCUSED: 'Excused' })[value] || value;
  const militaryClock = value => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value)).replace(':', '');
  const detailLabel = row => `${new Date(`${row.detail_date}T12:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} · ${row.detail_type === 'REVEILLE' ? 'Reveille' : 'Retreat'}`;
  const toast = message => window.toast ? window.toast(message) : alert(message);
  const own = row => row.is_own === true || row.is_own === 'true' ||
    (row.is_own == null && !!profile?.id && row.cadet_id===profile.id);
  const day = () => window.det607PortalToday();
  const isFutureDetail = row => row.detail_date > day();
  // Evaluate report times in the detachment's time zone even on a traveling member's phone.
  function checkInOpensAt(row){
    const date=new Date(row.detail_date+'T12:00:00Z');
    const [hour,minute]=row.report_time.split(':').map(Number);
    date.setUTCHours(hour+12-Number(militaryClock(date).slice(0,2))-1,minute);
    return date.getTime();
  }
  const checkInIsOpen = row => Date.now() >= checkInOpensAt(row);
  const available = row => own(row) && !row.confirmed_at && !row.self_checked_in_at && checkInIsOpen(row);
  const dateET = time => new Date(time).toLocaleDateString('en-US',{timeZone:'America/New_York',weekday:'short',month:'short',day:'numeric',year:'numeric'});
  const checkButton = row => `<button type="button" class="primary" data-check-in="${row.assignment_id}">Check in</button>`;
  const key = row => row.detail_date+'-'+row.detail_type;
  function calendarActions(){
    const mine=new Map(rows.filter(own).map(row=>[key(row),row]));
    document.querySelectorAll('[data-own-attendance]').forEach(slot=>{
      const row=mine.get(slot.dataset.ownAttendance);
      if(!row)return;
      slot.innerHTML=available(row)?checkButton(row):`<small>${escapeHtml(row.confirmed_at?displayStatus(row.status):row.self_checked_in_at?'Awaiting confirmation':'Scheduled')}</small>`;
      const button=slot.querySelector('button');
      if(button)button.onclick=()=>checkIn(row.assignment_id);
    });
  }
  window.det607CalendarAttendance=calendarActions;

  function canConfirm(row) {
    // Administrative authority takes precedence over classification. A POC
    // who is also an Admin may confirm their own record; ordinary POCs may not.
    if (isAdmin()) return true;
    if (isPoc()) return row.cadet_id !== profile.id;
    return false;
  }
  function render() {
    const list = $('#attendance-list');
    if (!list || !profile) return;
    const heading = document.querySelector('#attendance-description');
    if (heading) heading.textContent = isSuperAdmin() ? 'Review and confirm any attendance record, including your own. Cadets can check in first; every final decision is recorded.' : isAdmin() ? 'Review and confirm any attendance record, including your own. Cadets can check in first; every final decision is recorded.' : isPoc() ? 'Review and confirm attendance for all other members. You can check in for your own detail; a Super Admin must confirm your attendance.' : 'Check in for your own assigned flag detail. A POC will confirm the final attendance record.';
    calendarActions();
    const inRange = row => window.det607Period.inRange(row.detail_date);
    const selected = rows.filter(inRange).sort((a,b)=>Number(available(b))-Number(available(a)));
    const earlier = rows.filter(row=>!inRange(row) && row.detail_date<day() &&
      (available(row) || (canConfirm(row) && row.self_checked_in_at && !row.confirmed_at)));
    const backlog=$('#attendance-backlog');
    backlog.hidden=!earlier.length;
    if(!selected.length && !earlier.length)backlog.open=false;

    const card = row => {
      const action = (available(row)?checkButton(row):'') + (canConfirm(row) && !isFutureDetail(row) ? `<button class="secondary" data-confirm-attendance="${row.assignment_id}">Confirm</button>` : '');
      const checkInNote = row.self_checked_in_at
        ? `Checked in ${dateET(row.self_checked_in_at)} · ${militaryClock(row.self_checked_in_at)} ET`
        : 'No check-in yet';
      const statusLabel = !row.confirmed_at && !row.self_checked_in_at && !checkInIsOpen(row)
        ? `Check-in opens ${militaryClock(checkInOpensAt(row))}`
        : isFutureDetail(row) && !row.confirmed_at
        ? 'Scheduled — not confirmable yet'
        : row.confirmed_at
        ? `Confirmed: ${displayStatus(row.status)}`
        : row.self_checked_in_at ? 'Awaiting confirmation' : 'Not checked in';
      const statusClass = row.self_checked_in_at || row.status !== 'PENDING' ? String(row.status).toLowerCase().replace('_','-') : 'not-checked-in';
      const rosterLabel = row.assignment_position === 'POC_LEAD'
        ? `${row.cadet_type} · POC lead`
        : row.cadet_type;
      return `<article class="attendance-item"><strong>${escapeHtml(detailLabel(row))}</strong><span>${escapeHtml(row.cadet_name)}<br><small class="muted">${escapeHtml(rosterLabel)}</small></span><span>${escapeHtml(checkInNote)}</span><span class="status ${statusClass}">${escapeHtml(statusLabel)}</span>${action?`<div class="attendance-actions">${action}</div>`:""}</article>`;
    };
    backlog.innerHTML='<summary>Earlier check-ins outside these dates ('+earlier.length+')</summary>'+earlier.map(card).join('');
    list.innerHTML=selected.length?selected.map(card).join(''):'<p class="muted">No attendance records in this date range.</p>';
    for(const list of [backlog,$('#attendance-list')]){
    list.querySelectorAll('[data-check-in]').forEach(button => button.onclick = () => checkIn(button.dataset.checkIn));
    list.querySelectorAll('[data-confirm-attendance]').forEach(button => button.onclick = () => confirmAttendance(button.dataset.confirmAttendance));
    }
  }
  let revision=0;
  async function load() {
    const ticket=++revision;
    const { data, error } = await window.det607Supabase.rpc('get_my_attendance_roster');
    if(ticket!==revision)return;
    if (error) { $('#attendance-list').innerHTML = `<p class="muted">Attendance could not load: ${escapeHtml(error.message)}</p>`; return; }
    const published=new Set(window.det607PublishedKeys());
    rows = (data || []).filter(row=>published.has(key(row)));
    render();
  }
  const saving=new Set();
  async function checkIn(assignmentId) {
    if(saving.has(assignmentId))return;
    saving.add(assignmentId);
    try {
      const {error}=await window.det607Supabase.rpc('check_in_to_my_detail',{target_assignment_id:assignmentId});
      toast(error?error.message:'Checked in. Awaiting attendance confirmation.');
      await load();
    } finally { saving.delete(assignmentId); }
  }
  function confirmAttendance(assignmentId) {
    const row = rows.find(item => item.assignment_id === assignmentId); if (!row) return;
    window.modal(`<p class="eyebrow">ATTENDANCE CONFIRMATION</p><h2>${escapeHtml(row.cadet_name)}</h2><p>${escapeHtml(detailLabel(row))}</p><div class="form-row"><label>Final status</label><select id="final-attendance-status"><option value="ATTENDED">Attended</option><option value="LATE">Late</option><option value="NO_SHOW">No show</option><option value="EXCUSED">Excused</option></select></div><div class="form-row"><label>Reviewer note (optional)</label><textarea id="final-attendance-note" placeholder="Objective attendance note"></textarea></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="save-final-attendance">Confirm attendance</button></div>`);
    $('#save-final-attendance').onclick = async () => {
      const button = $('#save-final-attendance'); button.disabled = true; button.textContent = 'Saving…';
      const finalStatus = $('#final-attendance-status').value;
      const { error } = await window.det607Supabase.rpc('confirm_detail_attendance', { target_assignment_id: assignmentId, new_status: finalStatus, new_note: $('#final-attendance-note').value.trim() || null });
      if (error) { button.disabled = false; button.textContent = 'Confirm attendance'; return toast(error.message); }
      window.close(); toast('Attendance confirmed.'); await load();
      if (finalStatus === 'NO_SHOW') {
        document.dispatchEvent(new CustomEvent('det607:no-show-confirmed', { detail: { assignmentId } }));
      }
    };
  }
  window.det607RefreshAttendance=()=>{if(profile)load()};
  document.addEventListener('det607:period', render);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden && profile && !document.querySelector('#app-shell').hidden)load()});
  setInterval(()=>{
    if(!profile||document.hidden||!rows.length)return;
    if(rows.some(row=>!row.confirmed_at&&!row.self_checked_in_at&&Math.abs(Date.now()-checkInOpensAt(row))<31000))render();
  },30000);
  document.addEventListener('det607:profile', event => {
    profile = event.detail.profile;
    rows=[];
    render();
    const recordButton = $('#record-attendance');
    if (recordButton) recordButton.hidden = true;
    window.renderAttendance = render;
    load();
  });
})();
