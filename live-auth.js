// Connect the static interface to the hosted Supabase project.
const authScreen = document.querySelector('#auth-screen');
const appShell = document.querySelector('#app-shell');
const authMessage = document.querySelector('#auth-message');
const authForm = document.querySelector('#sign-in-form');
const supabaseClient = window.DET607_SUPABASE && window.supabase
  ? window.supabase.createClient(window.DET607_SUPABASE.url, window.DET607_SUPABASE.publishableKey)
  : null;
window.det607Supabase = supabaseClient;
const invitationMode = () => {
  const query = new URLSearchParams(location.search);
  const hash = new URLSearchParams(location.hash.slice(1));
  // An administrator can resend an invite to an existing Auth user. Supabase
  // issues that link as a recovery token, but it is still an invitation in
  // this portal and must continue to password setup and profile onboarding.
  if (query.get('invite') === '1') return 'invite';
  // A password-recovery link can use either a hash token or the PKCE `code`
  // flow. Keep an explicit query marker on the redirect so it can never be
  // mistaken for a new-cadet invitation after Supabase exchanges the code.
  if (query.get('recovery') === '1' || hash.get('type') === 'recovery' || query.get('type') === 'recovery' || sessionStorage.getItem('det607-password-recovery') === '1') return 'recovery';
  return hash.get('type') || query.get('type') || (query.has('code') || query.has('invite') ? 'invite' : null);
};
const inviteOnboardingKey = 'det607-invite-onboarding';
const isInviteOnboarding = () => sessionStorage.getItem(inviteOnboardingKey) === '1';

function showSetup(email, mode = 'invite') {
  authScreen.hidden = false;
  appShell.hidden = true;
  const recovering = mode === 'recovery';
  const safeEmail = escapeRosterText(email);
  authForm.innerHTML = `<p class="eyebrow">${recovering ? 'PASSWORD RECOVERY' : 'DET 607 INVITATION'}</p><h2>${recovering ? 'Set a new password' : 'Create your password'}</h2><p class="muted">${recovering ? `Choose a new password for ${safeEmail}.` : `Set a password for ${safeEmail}.`}</p><label>Email<input value="${safeEmail}" readonly></label><label>New password<span class="password-field"><input id="setup-password" type="password" autocomplete="new-password" required minlength="12"><button class="password-toggle" type="button" data-password-toggle="setup-password" aria-label="Show new password" aria-pressed="false">Show</button></span></label><label>Confirm new password<span class="password-field"><input id="setup-confirm" type="password" autocomplete="new-password" required minlength="12"><button class="password-toggle" type="button" data-password-toggle="setup-confirm" aria-label="Show confirm password" aria-pressed="false">Show</button></span></label><button type="submit">${recovering ? 'Save new password' : 'Create account'}</button>`;
  authForm.onsubmit = async event => {
    event.preventDefault();
    const password = document.querySelector('#setup-password').value;
    const confirm = document.querySelector('#setup-confirm').value;
    if (password.length < 12 || password !== confirm) return authStatus('Use matching passwords with at least 12 characters.', 'error');
    const { error } = await supabaseClient.auth.updateUser({ password });
    if (error) return authStatus(error.message, 'error');
    if (recovering) sessionStorage.removeItem('det607-password-recovery');
    else sessionStorage.setItem(inviteOnboardingKey, '1');
    history.replaceState({}, document.title, location.pathname);
    const { data: { session } } = await supabaseClient.auth.getSession();
    applySession(session);
  };
}

function showOnboarding(profile,email,session){authScreen.hidden=false;appShell.hidden=true;authForm.innerHTML=`<p class="eyebrow">CADET ONBOARDING</p><h2>Complete your profile</h2><p class="muted">Add your roster information before using the flag-detail portal.</p><label>Email<input value="${escapeRosterText(email)}" readonly></label><label>Phone number<input id="onboard-phone" type="tel" inputmode="numeric" autocomplete="tel" placeholder="555-555-5555" required></label><small>Enter a 10-digit U.S. phone number.</small><label>Class level<select id="onboard-level" required><option value="">Select level</option>${[100,150,200,250,300,400,500,600].map(x=>`<option value="${x}">${x}</option>`).join('')}</select></label><label>School<select id="onboard-school" required><option value="">Select school</option><option value="FSU">FSU — Fayetteville State University</option><option value="UNCP">UNCP — University of North Carolina at Pembroke</option><option value="MU">MU — Methodist University</option><option value="FTCC">FTCC — Fayetteville Technical Community College</option><option value="CU">CU — Campbell University</option><option value="OTHER">Other</option></select></label><label id="onboard-other-wrap" hidden>Other school name<input id="onboard-other"></label><button class="primary" type="submit">Complete profile</button>`;const school=document.querySelector('#onboard-school');school.onchange=()=>document.querySelector('#onboard-other-wrap').hidden=school.value!=='OTHER';authForm.onsubmit=async e=>{e.preventDefault();const button=authForm.querySelector('button[type="submit"]'),phone=document.querySelector('#onboard-phone').value.trim(),digits=phone.replace(/\D/g,'').replace(/^1(?=\d{10}$)/,''),schoolCode=school.value,other=document.querySelector('#onboard-other').value.trim();if(digits.length!==10)return authStatus('Enter a valid 10-digit U.S. phone number.','error');if(schoolCode==='OTHER'&&!other)return authStatus('Enter your school name.','error');button.disabled=true;button.textContent='Saving profile…';authStatus('Saving your details…');const {error}=await supabaseClient.rpc('update_my_profile_details',{new_phone:digits,new_class_level:Number(document.querySelector('#onboard-level').value),new_flight_name:null,new_school_code:schoolCode,new_other_school_name:other||null});if(error){button.disabled=false;button.textContent='Complete profile';return authStatus(error.message,'error')}const done=await supabaseClient.rpc('complete_my_onboarding');if(done.error){button.disabled=false;button.textContent='Complete profile';return authStatus(done.error.message,'error')}authStatus('Profile saved. Opening Flag Detail Management…','success');sessionStorage.removeItem(inviteOnboardingKey);await new Promise(resolve=>setTimeout(resolve,700));await applySession(session)}}

function applyRoleAccess(profile){
  const staff=['ADMIN','SUPER_ADMIN'].includes(profile?.admin_level),superAdmin=profile?.admin_level==='SUPER_ADMIN';
  const setHidden=(selector,hidden)=>{const element=document.querySelector(selector);if(element)element.hidden=hidden;};
  // The HTML and JavaScript can be refreshed independently by the CDN. Treat
  // optional controls as optional so a stale/mixed asset cannot abort sign-in
  // and make the entire roster appear to have disappeared.
  setHidden('#publish',!superAdmin);
  setHidden('#assign-cadet',!superAdmin);
  setHidden('#block-date',!superAdmin);
  setHidden('#update-logo',!superAdmin);
  setHidden('#reset-month-schedule',!superAdmin);
  setHidden('#reports-nav',!superAdmin);
  const editTimes=document.querySelector('#edit-times');
  if(editTimes?.parentElement)editTimes.parentElement.hidden=!staff;
  setHidden('[data-view="attendance"]',false);
  setHidden('[data-view="counseling"]',false);
  setHidden('#record-attendance',true);
  setHidden('#new-case',!staff);
  setHidden('#counseling-poc-note',profile?.cadet_type!=='POC');
  setHidden('#edit-important-contact',!staff);
  setHidden('#monthly-workload-report',!staff);
}

const defaultPortalLogo = 'assets/det607-logo.png';
function applyPortalLogo(logoUrl) {
  const source = logoUrl || defaultPortalLogo;
  document.querySelectorAll('[data-portal-logo]').forEach(image => {
    image.onerror = () => { image.onerror = null; image.src = defaultPortalLogo; };
    image.src = source;
  });
}

async function loadImportantInformation(){const {data:settings,error}=await supabaseClient.rpc('get_portal_important_information_content');if(error)return;const setting=Array.isArray(settings)?settings[0]:settings;if(!setting)return;applyPortalLogo(setting.logo_url);[['#important-reveille-title','reveille_title'],['#important-reveille-message','reveille_message'],['#important-retreat-title','retreat_title'],['#important-retreat-message','retreat_message'],['#important-dress-message','dress_message'],['#important-coverage-message','coverage_message'],['#important-missed-message','missed_message'],['#important-note','note_message'],['#important-contact-name','contact_name']].forEach(([selector,key])=>{if(setting[key])document.querySelector(selector).textContent=setting[key];});const email=document.querySelector('#important-contact-email');email.textContent=setting.contact_email;email.href=`mailto:${setting.contact_email}`;const discord=document.querySelector('#important-contact-discord');discord.textContent=setting.contact_discord?` or on Discord (${setting.contact_discord})`:'';}

function openPortalLogoEditor() {
  if (window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') return toast('Only the Super Admin can update the portal logo.');
  modal(`<p class="eyebrow">PORTAL BRANDING</p><h2>Update DET 607 logo</h2><p class="muted">Choose a PNG, JPEG, or WebP image up to 2 MB. The logo updates on the sign-in page, desktop sidebar, and mobile header.</p><div class="form-row"><label>Logo image<input id="portal-logo-file" type="file" accept="image/png,image/jpeg,image/webp"></label></div><div class="modal-actions"><button class="secondary" id="restore-default-logo" type="button">Use default logo</button><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="save-portal-logo" type="button">Upload logo</button></div>`);
  const save = document.querySelector('#save-portal-logo');
  document.querySelector('#restore-default-logo').onclick = async () => {
    const button = document.querySelector('#restore-default-logo'); button.disabled = true; button.textContent = 'Restoring…';
    const { error } = await supabaseClient.rpc('super_admin_update_portal_logo', { new_logo_url: null });
    if (error) { button.disabled = false; button.textContent = 'Use default logo'; return toast(error.message); }
    applyPortalLogo(null); close(); toast('Default DET 607 logo restored.');
  };
  save.onclick = async () => {
    const file = document.querySelector('#portal-logo-file').files?.[0];
    if (!file) return toast('Choose a logo image first.');
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 2 * 1024 * 1024) return toast('Use a PNG, JPEG, or WebP image no larger than 2 MB.');
    const extension = file.type === 'image/png' ? 'png' : file.type === 'image/jpeg' ? 'jpg' : 'webp';
    const path = `det607-logo.${extension}`;
    save.disabled = true; save.textContent = 'Uploading…';
    const { error: uploadError } = await supabaseClient.storage.from('portal-branding').upload(path, file, { upsert: true, contentType: file.type, cacheControl: '3600' });
    if (uploadError) { save.disabled = false; save.textContent = 'Upload logo'; return toast(uploadError.message); }
    const { data: publicUrl } = supabaseClient.storage.from('portal-branding').getPublicUrl(path);
    const logoUrl = `${publicUrl.publicUrl}?v=${Date.now()}`;
    const { error } = await supabaseClient.rpc('super_admin_update_portal_logo', { new_logo_url: logoUrl });
    if (error) { save.disabled = false; save.textContent = 'Upload logo'; return toast(error.message); }
    applyPortalLogo(logoUrl); close(); toast('DET 607 logo updated for the portal.');
  };
}

function openImportantContactEditor(){if(!['ADMIN','SUPER_ADMIN'].includes(window.det607CurrentProfile?.admin_level))return toast('Administrator access is required.');const value=selector=>document.querySelector(selector).textContent,discord=value('#important-contact-discord').replace(/^ or on Discord \(|\)$/g,'');const field=(id,label,contents,area=false,optional=false)=>`<div class="form-row"><label>${label}${optional?' <span class="muted">(optional)</span>':''}</label>${area?`<textarea id="${id}" rows="3">${escapeRosterText(contents)}</textarea>`:`<input id="${id}" value="${escapeRosterText(contents)}">`}</div>`;modal(`<p class="eyebrow">ADMIN SETTINGS</p><h2>Cadet information</h2><p class="muted">This announcement is visible to every cadet throughout the portal.</p>${field('important-reveille-title-input','Reveille heading',value('#important-reveille-title'))}${field('important-reveille-message-input','Reveille instruction',value('#important-reveille-message'),true)}${field('important-retreat-title-input','Retreat heading',value('#important-retreat-title'))}${field('important-retreat-message-input','Retreat instruction',value('#important-retreat-message'),true)}${field('important-dress-message-input','Dress and appearance instruction',value('#important-dress-message'),true)}${field('important-coverage-message-input','Coverage responsibility instruction',value('#important-coverage-message'),true)}${field('important-missed-message-input','Missed-details instruction',value('#important-missed-message'),true)}${field('important-note-input','Schedule exception note',value('#important-note'),true)}<hr>${field('important-contact-name-input','Contact name',value('#important-contact-name'))}<div class="form-row"><label>Contact email</label><input id="important-contact-email-input" type="email" value="${escapeRosterText(value('#important-contact-email'))}"></div>${field('important-contact-discord-input','Discord handle',discord,false,true)}<div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="save-important-contact">Save information</button></div>`);document.querySelector('#save-important-contact').onclick=async()=>{const button=document.querySelector('#save-important-contact');button.disabled=true;button.textContent='Saving…';const input=id=>document.querySelector(`#${id}`).value.trim();const {error}=await supabaseClient.rpc('admin_update_portal_important_information',{new_contact_name:input('important-contact-name-input'),new_contact_email:input('important-contact-email-input'),new_contact_discord:input('important-contact-discord-input')||null,new_reveille_title:input('important-reveille-title-input'),new_reveille_message:input('important-reveille-message-input'),new_retreat_title:input('important-retreat-title-input'),new_retreat_message:input('important-retreat-message-input'),new_dress_message:input('important-dress-message-input'),new_coverage_message:input('important-coverage-message-input'),new_missed_message:input('important-missed-message-input'),new_note_message:input('important-note-input')});if(error){button.disabled=false;button.textContent='Save information';return toast(error.message);}await loadImportantInformation();close();toast('Cadet information updated for all cadets.');};}

function authStatus(message, type = '') {
  authMessage.textContent = message;
  authMessage.className = `auth-message ${type}`;
}
function detailLabel(type) { return type === 'REVEILLE' ? 'Reveille' : 'Retreat'; }
const militaryTime = value => String(value || '').slice(0, 5).replace(':', '');

// Do not rely on the page's generic `close()` function: browsers already use
// that name for window.close(), which can leave a modal open on mobile. This
// delegated handler also works for modal content that is rendered dynamically.
function dismissPortalModal() {
  document.querySelector('#modal')?.classList.remove('show');
}
document.addEventListener('click', event => {
  if (event.target.closest('#close-modal, [data-dismiss-portal-modal]')) {
    event.preventDefault();
    dismissPortalModal();
  }
});

// Dates are stored as YYYY-MM-DD. Noon avoids a timezone shift when a cadet
// opens the schedule from a different device or time zone.
function weekdayDetailDate(date) {
  return new Date(`${date}T12:00`).toLocaleDateString('en-US', {
    weekday: 'short', month: 'short', day: 'numeric'
  });
}

function emailDetailDate(date) {
  return new Date(`${date}T12:00`).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'
  });
}

async function scheduleAssignmentReminder(recipientId, detail, hoursBefore, label) {
  const reportAt = new Date(`${detail.date}T${detail.reportInput || detail.report}:00`);
  const reminderAt = new Date(reportAt.getTime() - hoursBefore * 60 * 60 * 1000);
  const now = new Date();
  // Resend supports scheduled transactional email up to 30 days ahead. A
  // reminder already due, or farther out than that, is deliberately skipped.
  if (reminderAt <= now || reminderAt.getTime() - now.getTime() > 30 * 24 * 60 * 60 * 1000) return;
  await deliverNotification({
    recipientId, eventType: 'DETAIL_REMINDER', entityType: 'DETAIL', entityId: detail.id,
    scheduledAt: reminderAt.toISOString(),
    subject: `${label} reminder: DET 607 Flag Detail — ${detail.type}, ${emailDetailDate(detail.date)}`,
    html: `<h2>Flag detail reminder</h2><p>This is your <strong>${label.toLowerCase()} reminder</strong> for <strong>${detail.type}</strong> on <strong>${emailDetailDate(detail.date)}</strong>.</p><p>Report at <strong>${detail.report}</strong>; ceremony is at <strong>${detail.time}</strong>.</p><p>Please arrange coverage promptly if you cannot attend.</p>`
  });
}

async function scheduleAssignmentReminders(recipientId, detail) {
  const results = await Promise.allSettled([
    scheduleAssignmentReminder(recipientId, detail, 24, '24-hour'),
    scheduleAssignmentReminder(recipientId, detail, 1, 'One-hour')
  ]);
  results.filter(result => result.status === 'rejected').forEach(result => console.error('A flag-detail reminder could not be scheduled.', result.reason));
}

async function sendAssignmentNotification(recipientId, detail, action = 'assigned') {
  const actionPhrase = action === 'placed' ? 'placed on' : 'assigned to';
  await deliverNotification({
    recipientId, eventType: 'ADMIN_ASSIGNMENT', entityType: 'DETAIL', entityId: detail.id,
    subject: `DET 607 Flag Detail assignment — ${detail.type}, ${emailDetailDate(detail.date)}`,
    html: `<h2>DET 607 Flag Detail assignment</h2><p>You were ${actionPhrase} <strong>${detail.type}</strong> on <strong>${emailDetailDate(detail.date)}</strong>.</p><p>Report at ${detail.report}; ceremony at ${detail.time}.</p>`
  });
  await scheduleAssignmentReminders(recipientId, detail);
}

function escapeRosterText(value) {
  return String(value || '').replace(/[&<>'"]/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char]));
}

const notificationEventLabels = {
  ADMIN_ASSIGNMENT: 'Flag detail assignment', ASSIGNMENT_CONFIRMATION: 'Shift confirmation',
  ASSIGNMENT_UPDATED: 'Flag detail assignment updated', DETAIL_BLOCKED: 'Flag detail cancelled',
  DETAIL_REMINDER: 'Flag detail reminder', DETAIL_TIME_UPDATED: 'Flag detail time updated',
  SCHEDULE_PUBLISHED: 'Schedule published', COUNSELING_CREATED: 'Counseling notice',
  COUNSELING_RESEND: 'Counseling notice resent', COUNSELING_SIGNATURE_REQUEST: 'Counseling signature request', REQUEST_CREATED: 'Coverage or swap request opened',
  REQUEST_RESOLVED: 'Coverage or swap request updated', NEW_CADET_INVITATION: 'Roster invitation'
};

function formatNotificationDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Time unavailable';
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
}

function notificationDeliveryStatus(notification) {
  const scheduled = new Date(notification.scheduled_for || notification.created_at);
  if (!notification.delivered_at && !Number.isNaN(scheduled.getTime()) && scheduled > new Date()) return 'Scheduled reminder';
  return notification.delivered_at ? 'Accepted for delivery' : 'Pending delivery';
}

async function refreshNotificationIndicator() {
  const indicator = document.querySelector('#notification-dot');
  if (!indicator) return;
  indicator.hidden = true;
  if (!supabaseClient || !window.det607CurrentProfile) return;
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).getTime();
  const { data: notifications, error } = await supabaseClient.rpc('get_my_notification_log');
  const count = (notifications || []).filter(notification => new Date(notification.created_at).getTime() >= since).length;
  if (!error && count) {
    indicator.hidden = false;
    document.querySelector('#show-notifications')?.setAttribute('aria-label', `Notifications — ${count} event${count === 1 ? '' : 's'} in the last 30 days`);
  }
}

async function openLiveNotificationLog() {
  if (!supabaseClient || !window.det607CurrentProfile) return toast('Sign in to view your notification log.');
  const trigger = document.querySelector('#show-notifications');
  if (trigger) trigger.disabled = true;
  modal('<p class="eyebrow">NOTIFICATION LOG</p><h2>Your notification activity</h2><p>Loading the latest events for your account…</p>');
  const { data: notifications, error } = await supabaseClient.rpc('get_my_notification_log');
  if (trigger) trigger.disabled = false;
  if (error) return modal(`<p class="eyebrow">NOTIFICATION LOG</p><h2>Your notification activity</h2><p>Could not load your notifications: ${escapeRosterText(error.message)}</p><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Close</button></div>`);
  const entries = (notifications || []).map(notification => {
    const title = notificationEventLabels[notification.event_type] || notification.event_type.replace(/_/g, ' ');
    const status = notificationDeliveryStatus(notification);
    const statusClass = status === 'Accepted for delivery' ? 'success' : status === 'Scheduled reminder' ? 'warn' : 'danger';
    return `<article class="notification-log-entry"><div><strong>${escapeRosterText(title)}</strong><span>${escapeRosterText(formatNotificationDate(notification.created_at))}</span></div><span class="tag ${statusClass}">${escapeRosterText(status)}</span></article>`;
  }).join('');
  modal(`<p class="eyebrow">NOTIFICATION LOG</p><h2>Your notification activity</h2><p class="muted">Showing the 50 newest email or reminder events for your account.</p><div class="notification-log-list">${entries || '<p class="muted">No notification events have been recorded for your account yet.</p>'}</div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Close</button></div>`);
}

function bindLiveNotificationLog() {
  const notificationButton = document.querySelector('#show-notifications');
  if (notificationButton) notificationButton.onclick = openLiveNotificationLog;
}

// app.js contains legacy demo wiring. Bind once now and again after every
// script has loaded so the live portal cannot fall back to sample events.
bindLiveNotificationLog();
window.addEventListener('load', bindLiveNotificationLog);

// The legacy interface also registers a demo notification click handler. Use
// the capture phase so that handler can never run first, including when a
// cached legacy script loads after the live portal code.
document.addEventListener('click', event => {
  if (!event.target.closest('#show-notifications')) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  void openLiveNotificationLog();
}, true);

function easternDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(date);
  const value = type => parts.find(part => part.type === type)?.value;
  return `${value('year')}-${value('month')}-${value('day')}`;
}

function isPastScheduleDate(detailDate) {
  return String(detailDate || '') < easternDateKey();
}

function setPortalToday(){const date=new Date();document.querySelector('#today-label').textContent=`${new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'long',month:'long',day:'numeric',year:'numeric'}).format(date)} · DET 607 operations`;}

// Replace the demo calendar renderer with a live monthly roster view. Staff can
// see each confirmed cadet and every remaining GMC/POC position at a glance.
function renderCalendar() {
  const first = new Date(year, month, 1);
  const last = new Date(year, month + 1, 0);
  const cells = ['Mon', 'Tue', 'Wed', 'Thu'].map(day => `<div class="day-head">${day}</div>`);
  const selectedMonth = `${year}-${String(month + 1).padStart(2, '0')}`;
  const todayKey = easternDateKey();
  const canBlock = window.det607CurrentProfile?.admin_level === 'SUPER_ADMIN';
  const monthDetails = data.details.filter(detail => window.det607Period.inRange(detail.date));
  const firstOperationalDate = new Date(year, month, 1);
  while (firstOperationalDate.getDay() === 0 || firstOperationalDate.getDay() === 5 || firstOperationalDate.getDay() === 6) firstOperationalDate.setDate(firstOperationalDate.getDate() + 1);
  // The visual calendar starts on Monday, so pad only the weekday columns
  // before the first operational day. This keeps a date under its real day.
  const leadingDays = (firstOperationalDate.getDay() + 6) % 7;
  for (let index = 0; index < leadingDays; index += 1) cells.push('<div class="cal-day calendar-padding" aria-hidden="true"></div>');

  for (let day = 1; day <= last.getDate(); day += 1) {
    const date = new Date(year, month, day);
    if (date.getDay() === 0 || date.getDay() === 5 || date.getDay() === 6) continue;
    const iso = `${selectedMonth}-${String(day).padStart(2, '0')}`;
    const weekday = date.toLocaleDateString('en-US', { weekday: 'long' });
    if (!window.det607Period.inRange(iso)) {
      cells.push(`<div class="cal-day past-day"><div class="cal-date"><span class="mobile-weekday">${weekday}</span><span>${day}</span></div><small>Outside date range</small></div>`);
      continue;
    }
    const details = monthDetails.filter(detail => detail.date === iso);
    // Treat a date as unavailable when either of its two detail records is
    // blocked. This deliberately does not rely only on the cached date map,
    // so a block is reflected even while the calendar is refreshing.
    const blockedDetail = details.find(detail => detail.blocked === true || detail.blocked === 'true' || detail.status === 'blocked');
    const isBlocked = Boolean(blockedDetail) || Boolean(data.blocked[iso]);
    const blockedReason = blockedDetail?.blockedReason || data.blocked[iso] || 'Unavailable';
    const isPast = isPastScheduleDate(iso);
    const detailCards = details.map(detail => {
      const remainingGmc = detail.cadets.filter(name => !name).length;
      const pocStatus = detail.poc ? 'POC assigned' : 'POC open';
      const typeClass = detail.type === 'Reveille' ? 'reveille-detail' : 'retreat-detail';
      const managementLabel = isPast && canBlock ? '<span class="super-admin-manage-detail">Manage roster</span>' : '';
      const attentionLabel = detail.attentionNote ? `<span class="detail-attention-marker" title="${escapeRosterText(detail.attentionNote)}"><b>!</b> Attention</span>` : '';
      return `<button type="button" class="mini-detail ${typeClass} ${detail.status === 'ready' ? 'ready-card' : ''} ${isPast && canBlock ? 'super-admin-past-detail' : ''}" onclick="detailModal('${detail.id}')" aria-label="${isPast && canBlock ? 'Manage past ' : 'View '}${escapeRosterText(detail.type)} flag detail"><strong>${escapeRosterText(detail.type)} · ${escapeRosterText(detail.time)}</strong><span>${remainingGmc} GMC open · ${pocStatus}</span>${attentionLabel}${managementLabel}</button>`;
    }).join('');
    const unavailable = isBlocked || isPast;
    const unavailableLabel = isPast ? 'Past date' : 'Unavailable';
    const unavailableReason = isPast ? 'Sign-up closed' : blockedReason;
    const pastAdminContent = `${detailCards || '<p class="blocked-note">No detail</p>'}<p class="blocked-note"><strong>Past date</strong><span>Roster and time management are enabled for the Super Admin. Select a detail above.</span></p>`;
    cells.push(`<div class="cal-day ${iso === todayKey ? 'today' : ''} ${isBlocked ? 'blocked-day' : ''} ${isPast ? 'past-day' : ''}"><div class="cal-date"><span class="mobile-weekday">${weekday}</span><span>${day}</span></div>${unavailable ? (isPast && canBlock && !isBlocked ? pastAdminContent : `<p class="blocked-note"><strong>${unavailableLabel}</strong><span>${escapeRosterText(unavailableReason)}</span></p>${isBlocked && canBlock ? `<button class="text-button block-calendar-date" onclick="unblockScheduleDate('${iso}')">Unblock date</button>` : ''}`) : `${detailCards || '<p class="blocked-note">No detail</p>'}${canBlock ? `<button class="text-button block-calendar-date" onclick="blockScheduleDate('${iso}')">Block date</button>` : ''}`}</div>`);
  }

  document.querySelector('#calendar').innerHTML = cells.join('');
  document.querySelector('#month-title').textContent = first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  renderMonthlyWorkloadReport();

  const summary = document.querySelector('#monthly-roster-summary');
  if (!summary) return;
  if (!monthDetails.length) {
    summary.innerHTML = '<p class="muted">No published details in this date range. Choose Full month to see the entire month.</p>';
    return;
  }
  const renderedBlockedDates = new Set();
  summary.innerHTML = monthDetails.map(detail => {
    if (detail.blocked) {
      if (renderedBlockedDates.has(detail.date)) return '';
      renderedBlockedDates.add(detail.date);
      const unblock = window.det607CurrentProfile?.admin_level === 'SUPER_ADMIN' ? `<button class="secondary" onclick="unblockScheduleDate('${detail.date}')">Unblock date</button>` : '';
      return `<article class="monthly-roster-card blocked-roster-card"><div><p class="eyebrow">${escapeRosterText(fmtDate(detail.date))}</p><h3>Flag detail unavailable</h3><p><strong>Reason:</strong> ${escapeRosterText(detail.blockedReason || 'Unavailable')}</p></div><div class="roster-slot-status"><span class="tag danger">Blocked</span>${unblock}</div></article>`;
    }
    const namedCadets = detail.cadets.filter(Boolean);
    const openGmc = detail.cadets.filter(name => !name).length;
    const cadetText = namedCadets.length ? namedCadets.map(escapeRosterText).join(', ') : 'No GMC cadets assigned';
    const pocText = detail.poc ? escapeRosterText(detail.poc) : 'Open POC lead position';
    const typeClass = detail.type === 'Reveille' ? 'reveille-roster' : 'retreat-roster';
    return `<article class="monthly-roster-card ${typeClass} ${detail.blocked ? 'blocked-roster-card' : ''}"><div><p class="eyebrow">${escapeRosterText(fmtDate(detail.date))} · ${escapeRosterText(detail.type)}</p><h3>Report ${escapeRosterText(detail.report)} · Ceremony ${escapeRosterText(detail.time)}</h3><p><strong>GMC (${namedCadets.length}/3):</strong> ${cadetText}</p><p><strong>POC lead:</strong> ${pocText}</p></div><div class="roster-slot-status">${detail.blocked ? '<span class="tag danger">Blocked</span>' : `<span class="tag ${openGmc || !detail.poc ? 'warn' : ''}">${openGmc} GMC open · ${detail.poc ? 'POC filled' : '1 POC open'}</span>`}<button class="secondary" onclick="detailModal('${detail.id}')">View roster</button></div></article>`;
  }).join('');
}

function detailIsSelectedByProfile(detail, profile = window.det607CurrentProfile) {
  if (!profile) return false;
  const profileName = String(profile.full_name || '').trim().toLocaleLowerCase();
  const matchingName = name => String(name || '').trim().toLocaleLowerCase() === profileName;
  return detail.cadetIds.includes(profile.id)
    || detail.pocId === profile.id
    // The roster ID is authoritative. The name fallback keeps a recently
    // re-invited cadet's existing shift visible while their session refreshes.
    || (!!profileName && (detail.cadets.some(matchingName) || matchingName(detail.poc)));
}

// Open Details is intentionally a concise sign-up board, not a duplicate roster.
// It contains only active vacancies; the full assignment list belongs on Monthly Schedule.
function renderOpen() {
  const board = document.querySelector('#open-details');
  renderDashboard();
  const selectedMonth = scheduleMonthValue();
  const monthLabel = new Date(`${selectedMonth}-01T12:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  const publishedForMonth = data.details.filter(detail => window.det607Period.inRange(detail.date));
  const today = easternDateKey(), clock = overviewClock();
  const vacancies = publishedForMonth.filter(detail => !detail.blocked && upcomingDetail(detail,today,clock) && openPositions(detail));
  if (!publishedForMonth.length) {
    board.innerHTML = `<p class="muted">No published details in the selected dates for ${escapeRosterText(monthLabel)}.</p>`;
    return;
  }
  if (!vacancies.length) {
    board.innerHTML = `<p class="muted">There are no open positions in the ${escapeRosterText(monthLabel)} schedule.</p>`;
    return;
  }
  board.innerHTML = vacancies.map(detail => {
    const profile = window.det607CurrentProfile;
    const alreadySelected = detailIsSelectedByProfile(detail, profile);
    const openGmc = detail.cadets.filter(name => !name).length;
    const openPoc = detail.poc ? 0 : 1;
    const typeClass = detail.type === 'Reveille' ? 'reveille-open' : 'retreat-open';
    const date = new Date(`${detail.date}T12:00`);
    const dayNumber = date.getDate();
    const weekday = date.toLocaleDateString('en-US', { weekday: 'short' });
    const monthName = date.toLocaleDateString('en-US', { month: 'short' });
    return `<article class="detail-card ${typeClass} ${alreadySelected ? 'selected-open-detail' : ''}"><div class="date-pill">${dayNumber}<small>${escapeRosterText(weekday)} · ${escapeRosterText(monthName)} · ${escapeRosterText(detail.type)}</small></div><div class="card-main"><h3>${escapeRosterText(weekdayDetailDate(detail.date))} · ${escapeRosterText(detail.type)}</h3><p>Report ${escapeRosterText(detail.report)} · Ceremony ${escapeRosterText(detail.time)}</p><p>${openGmc ? `${openGmc} GMC ${openGmc === 1 ? 'slot' : 'slots'} open` : 'GMC slots filled'}${openPoc ? ' · 1 POC lead slot open' : ' · POC lead filled'}</p><div class="tags">${detail.attentionNote ? `<button type="button" class="tag detail-attention-card-tag" title="${escapeRosterText(detail.attentionNote)}" aria-label="View special instruction for ${escapeRosterText(detail.type)} on ${escapeRosterText(weekdayDetailDate(detail.date))}" onclick="detailModal('${detail.id}')"><b>!</b> View attention</button>` : ''}${alreadySelected ? '<span class="tag selected-shift-tag">Already on your schedule</span>' : ''}${openGmc ? `<span class="tag warn">${openGmc} GMC open</span>` : ''}${openPoc ? '<span class="tag danger">1 POC open</span>' : ''}</div></div><div class="card-actions"><button class="secondary" onclick="detailModal('${detail.id}')">View roster</button><button class="primary ${alreadySelected ? 'selected-shift-button' : ''}" onclick="signup('${detail.id}')">${alreadySelected ? 'Selected shift' : 'Select shift'}</button></div></article>`;
  }).join('');
}

async function monthlyShiftCounts(detailDate) {
  const targetMonth = `${detailDate.slice(0, 7)}-01`;
  const { data: counts, error } = await supabaseClient.rpc('get_monthly_shift_counts', { target_month: targetMonth });
  if (error) throw error;
  return new Map((counts || []).map(item => [item.cadet_id, Number(item.shift_count) || 0]));
}

let workloadReportKey = '';
let monthlyWorkloadCadets = [];
async function renderMonthlyWorkloadReport() {
  const panel = document.querySelector('#monthly-workload-report');
  const content = document.querySelector('#monthly-workload-content');
  const isAdmin = ['ADMIN', 'SUPER_ADMIN'].includes(window.det607CurrentProfile?.admin_level);
  if (!panel || !content) return;
  panel.hidden = !isAdmin;
  if (!isAdmin) return;
  const targetMonth = `${year}-${String(month + 1).padStart(2, '0')}-01`;
  const key = `${window.det607Period.range?.start}:${window.det607Period.range?.end}:${targetMonth}:${window.det607CurrentProfile.id}`;
  workloadReportKey = key;
  content.innerHTML = '<p class="muted">Loading staffing report…</p>';
  const profilesResult = await supabaseClient.from('profiles').select('id,full_name,cadet_type,class_level').eq('active', true).order('full_name');
  if (workloadReportKey !== key) return;
  if (profilesResult.error) {
    content.textContent = 'The staffing report could not load: ' + profilesResult.error.message;
    return;
  }
  const counts = new Map();
  for (const d of data.details) {
    if (d.blocked || !window.det607Period.inRange(d.date)) continue;
    for (const id of new Set([...d.cadetIds,d.pocId].filter(Boolean))) counts.set(id,(counts.get(id) || 0)+1);
  }
  const cadets = (profilesResult.data || []).map(cadet => ({ ...cadet, count: counts.get(cadet.id) || 0 }))
    .sort((left, right) => left.count - right.count || left.full_name.localeCompare(right.full_name));
  monthlyWorkloadCadets = cadets;
  const zeroShiftCadets = cadets.filter(cadet => cadet.count === 0);
  const assignedCadets = cadets.length - zeroShiftCadets.length;
  const monthName = new Date(`${targetMonth}T12:00`).toLocaleDateString('en-US', { month: 'long' });
  const cadetButton = cadet => `<button class="workload-cadet-button" data-workload-cadet="${cadet.id}" title="Choose ${escapeRosterText(cadet.full_name)} for an open shift">${escapeRosterText(cadet.full_name)} <b>(${cadet.count})</b></button>`;
  content.innerHTML = `<div class="workload-metrics compact-workload-metrics"><div><strong>${cadets.length}</strong><span>Active</span></div><div><strong>${assignedCadets}</strong><span>Assigned</span></div><div><strong>${zeroShiftCadets.length}</strong><span>Need a shift</span></div></div><div class="zero-shift-list compact-zero-list"><strong>Needs placement in ${escapeRosterText(monthName)}</strong><div class="workload-cadet-chips">${zeroShiftCadets.length ? zeroShiftCadets.map(cadetButton).join('') : '<span class="muted">Every active cadet has a shift.</span>'}</div></div><details class="workload-details"><summary>View all cadet workload totals</summary><table class="workload-table"><thead><tr><th>Cadet</th><th>Classification</th><th>Class level</th><th>Monthly shifts</th></tr></thead><tbody>${cadets.map(cadet => `<tr><td><button class="workload-name-button" data-workload-cadet="${cadet.id}">${escapeRosterText(cadet.full_name)}</button></td><td>${escapeRosterText(cadet.cadet_type || 'Not set')}</td><td>${escapeRosterText(cadet.class_level || 'Not set')}</td><td><span class="workload-count ${cadet.count === 0 ? 'zero' : ''}">${cadet.count}</span></td></tr>`).join('')}</tbody></table></details>`;
  content.querySelectorAll('[data-workload-cadet]').forEach(button => button.onclick = () => assignCadetFromWorkload(button.dataset.workloadCadet));
}


function bindAssignmentNoteReview({ container, button, getAssignments }) {
  let requestId = 0, loading = false, failed = false, busy = false;
  const currentAssignments = () => {
    const seen = new Set();
    return (getAssignments() || []).filter(item => item?.id && !seen.has(item.id) && seen.add(item.id));
  };
  const canSubmit = () => !loading && !failed && !busy && currentAssignments().length > 0 && [...container.querySelectorAll('[data-assignment-note-ack]')].every(input => input.checked);
  const updateButton = () => { button.disabled = !canSubmit(); };
  const refresh = async () => {
    const currentRequest = ++requestId, assignments = currentAssignments();
    failed = false; loading = assignments.length > 0;
    container.innerHTML = assignments.length ? '<p class="muted">Checking submitted assignment notes…</p>' : '<p class="muted">Select a member above to check for an assignment note.</p>';
    updateButton();
    if (!assignments.length) return;
    try {
      const { data, error } = await supabaseClient.rpc('admin_get_all_member_availability');
      if (error) throw error;
      if (currentRequest !== requestId) return;
      const latestNotes = new Map();
      for (const record of data || []) {
        if (!String(record.note || '').trim()) continue;
        const existing = latestNotes.get(record.member_id);
        const recordDate = `${record.month_start || ''}:${record.updated_at || ''}`;
        const existingDate = existing ? `${existing.month_start || ''}:${existing.updated_at || ''}` : '';
        if (!existing || recordDate > existingDate) latestNotes.set(record.member_id, record);
      }
      container.innerHTML = assignments.map(member => {
        const record = latestNotes.get(member.id);
        if (!record) return `<div class="placement-availability"><strong>${escapeRosterText(member.name)}</strong><p>No availability note is on file.</p><small>Notes are guidance only and do not restrict placement.</small></div>`;
        const submitted = record.month_start ? new Date(`${record.month_start}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }) : 'an earlier month';
        return `<div class="placement-availability has-note"><strong>Availability note · ${escapeRosterText(member.name)} · ${escapeRosterText(submitted)}</strong><p>${escapeRosterText(record.note)}</p><small>Guidance only. You may still assign this member after reviewing the note.</small></div><label class="placement-note-ack"><input type="checkbox" data-assignment-note-ack="${escapeRosterText(member.id)}"> I have read and considered this note before placement.</label>`;
      }).join('');
      loading = false; updateButton();
    } catch (error) {
      if (currentRequest !== requestId) return;
      failed = true; loading = false;
      container.innerHTML = `<div class="placement-availability error">Could not load assignment notes: ${escapeRosterText(error.message)}. Refresh the page and try again before assigning.</div>`;
      updateButton();
    }
  };
  container.addEventListener('change', updateButton);
  return { refresh, canSubmit, setBusy(value) { busy = value; updateButton(); } };
}

async function assignCadetFromWorkload(cadetId) {
  if (window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') return toast('Only the Super Admin can place cadets into a shift.');
  const cadet = monthlyWorkloadCadets.find(item => item.id === cadetId);
  if (!cadet) return toast('Cadet information is no longer available. Refresh and try again.');

  const compatibleDetails = data.details.filter(detail => window.det607Period.inRange(detail.date) && !detail.blocked && (cadet.cadet_type === 'POC' ? !detail.poc : detail.cadets.some(name => !name)));
  if (!compatibleDetails.length) return toast(`There are no open ${cadet.cadet_type === 'POC' ? 'POC' : 'GMC'} positions for ${cadet.full_name} in this month.`);
  modal(`<p class="eyebrow">QUICK PLACEMENT</p><h2>${escapeRosterText(cadet.full_name)}</h2><p>${escapeRosterText(cadet.cadet_type)} · ${cadet.count} shift${cadet.count === 1 ? '' : 's'} in this month. Choose an eligible open flag detail.</p><div class="form-row"><label>Open shift</label><select id="workload-placement-detail">${compatibleDetails.map(detail => `<option value="${detail.id}">${escapeRosterText(weekdayDetailDate(detail.date))} · ${escapeRosterText(detail.type)} · report ${escapeRosterText(detail.report)}</option>`).join('')}</select></div><div id="workload-placement-note-review" class="assignment-note-review"></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="save-workload-placement" disabled>Assign shift</button></div>`);
  const button = document.querySelector('#save-workload-placement');
  const noteReview = bindAssignmentNoteReview({ container: document.querySelector('#workload-placement-note-review'), button, getAssignments: () => [{ id: cadet.id, name: cadet.full_name }] });
  noteReview.refresh();
  button.onclick = async () => {
    if (!noteReview.canSubmit()) return toast('Review and acknowledge any availability note before assigning.');
    const detailId = document.querySelector('#workload-placement-detail').value;
    const detail = data.details.find(item => item.id === detailId);
    await savePlacement(button, noteReview, cadet, detail, 'super_admin_assign_detail');
  };
}

async function deliverNotification(payload) {
  const { data: result, error } = await supabaseClient.functions.invoke('send-notification', { body: payload });
  if (error) throw error;
  if (!result?.ok) throw new Error(result?.error || 'Notification could not be sent');
  return result;
}

async function refreshAfterAssignment() {
  const { data: { session } } = await supabaseClient.auth.getSession();
  workloadReportKey = '';
  await applySession(session);
}

// Single-member placement dialogs keep a receipt until the admin closes it.
async function savePlacement(button, review, cadet, detail, rpc, action) {
  const panel = button.closest('#modal-content');
  const controls = [...panel.querySelectorAll('select')];
  const disabled = controls.map(control=>control.disabled);
  const status = panel.querySelector('.placement-result') || document.createElement('p');
  status.className = 'placement-result';
  status.setAttribute('role','status');
  button.parentElement.before(status);
  status.textContent = 'Saving assignment...';
  review.setBusy(true);
  controls.forEach(control => { control.disabled = true; });
  try {
    const { error } = await supabaseClient.rpc(rpc, {target_detail_id:detail.id, target_cadet_id:cadet.id});
    if (error) throw error;
  } catch (error) {
    status.textContent = 'Not saved: ' + error.message;
    controls.forEach((control,i) => { control.disabled = disabled[i]; });
    review.setBusy(false);
    return;
  }
  const notification = sendAssignmentNotification(cadet.id, detail, action);
  if (button.isConnected && document.querySelector('#modal').classList.contains('show')) {
    modal('<div class="placement-result" role="status"><h2>Assignment saved</h2><p></p><small>Sending notification...</small></div><div class="modal-actions"><button type="button" class="primary" data-dismiss-portal-modal>Close</button></div>');
    const receipt = panel.querySelector('.placement-result');
    receipt.querySelector('p').textContent = cadet.full_name + ' - ' + weekdayDetailDate(detail.date) + ' - ' + detail.type + ' - Report ' + detail.report;
    const message = receipt.querySelector('small');
    notification.then(() => { message.textContent = ''; },
      () => { message.textContent = 'Saved, but email delivery could not be confirmed.'; });
  } else {
    notification.catch(() => toast('Saved. Email delivery could not be confirmed.'));
  }
  await refreshAfterAssignment();
}

function pendingRosterSlots(slots) {
  return slots.filter(slot => slot.value && slot.value !== slot.dataset.currentCadetId);
}

async function saveRosterSlots(slots, detail, onStatus, onSaved) {
  // Capture the choices before awaiting. A successful row becomes the baseline for retries.
  const changes = pendingRosterSlots(slots).map(slot => ({
    slot, member:slot.value, previous:slot.dataset.currentCadetId
  }));
  let saved = 0;
  for (const {slot, member, previous} of changes) {
    onStatus(slot,'Saving');
    try {
      const {error} = previous
        ? await supabaseClient.rpc('super_admin_replace_detail_assignment', {target_detail_id:detail.id,current_cadet_id:previous,replacement_cadet_id:member})
        : await supabaseClient.rpc('admin_assign_detail', {target_detail_id:detail.id,target_cadet_id:member});
      if (error) throw error;
    } catch (error) {
      onStatus(slot,'Not saved',error.message);
      continue;
    }
    saved++;
    slot.dataset.currentCadetId = member;
    onStatus(slot,'Saved');
    onSaved(member,previous);
    const notices = [sendAssignmentNotification(member,detail)];
    if (previous) notices.push(deliverNotification({recipientId:previous,eventType:'ASSIGNMENT_UPDATED',entityType:'DETAIL',entityId:detail.id,
      subject:'DET 607 Flag Detail assignment updated - '+detail.type+', '+emailDetailDate(detail.date),
      html:'<p>You are no longer assigned to '+detail.type+' on <strong>'+emailDetailDate(detail.date)+'</strong>.</p>'}));
    Promise.allSettled(notices).then(results=>{
      if (results.some(result=>result.status==='rejected')) onStatus(slot,'Email warning',member);
    });
  }
  return saved;
}

window.detailModal = async id => {
  const detail = data.details.find(item => String(item.id) === String(id));
  if (!detail) return toast('This flag detail is no longer available.');
  const superAdmin = window.det607CurrentProfile?.admin_level === 'SUPER_ADMIN';
  if (detail.blocked) {
    const unblock = window.det607CurrentProfile?.admin_level === 'SUPER_ADMIN' ? `<button class="primary" onclick="unblockScheduleDate('${detail.date}')">Unblock date</button>` : '<button class="secondary" data-dismiss-portal-modal>Close</button>';
    return modal(`<p class="eyebrow">${fmtDate(detail.date)}</p><h2>Flag detail unavailable</h2><p>This date is blocked and cannot be selected by cadets or POCs.</p><div class="form-row"><label>Reason</label><p>${escapeRosterText(detail.blockedReason || 'Unavailable')}</p></div><div class="modal-actions">${unblock}</div>`);
  }
  if (isPastScheduleDate(detail.date) && !superAdmin) {
    const gmcRoster = detail.cadets.filter(Boolean).map(name => `<div class="detail-row roster-slot"><span>${escapeRosterText(name)}</span></div>`).join('') || '<p class="muted">No GMC cadets were assigned.</p>';
    const pocRoster = detail.poc ? `<div class="detail-row roster-slot"><span>${escapeRosterText(detail.poc)}</span></div>` : '<p class="muted">No POC lead was assigned.</p>';
    return modal(`<p class="eyebrow">${weekdayDetailDate(detail.date)} · ${detail.type}</p><h2>Past flag detail</h2><p>This date has passed. Sign-up and assignment changes are closed.</p><div class="form-row"><label>GMC roster</label>${gmcRoster}</div><div class="form-row"><label>POC lead</label>${pocRoster}</div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Close</button></div>`);
  }
  const staff = ['ADMIN', 'SUPER_ADMIN'].includes(window.det607CurrentProfile?.admin_level);
  let gmcs = [], pocs = [], shiftCounts = new Map();
  if (staff) {
    const { data: cadets, error } = await supabaseClient.from('profiles').select('id,full_name,cadet_type').eq('active', true).order('full_name');
    if (error) return toast(error.message);
    gmcs = (cadets || []).filter(cadet => cadet.cadet_type === 'GMC');
    pocs = (cadets || []).filter(cadet => cadet.cadet_type === 'POC');
    try { shiftCounts = await monthlyShiftCounts(detail.date); }
    catch (countError) { return toast(`Could not load monthly shift counts: ${countError.message}`); }
  }
  const options = (cadets, label, selectedId = '', currentName = '') => `<option value="">${label}</option>${selectedId && !cadets.some(c=>c.id===selectedId) ? `<option value="${selectedId}" selected>${escapeRosterText(currentName)}</option>` : ''}${cadets.map(cadet => `<option value="${cadet.id}" ${cadet.id === selectedId ? 'selected' : ''}>${escapeRosterText(cadet.full_name)} (${shiftCounts.get(cadet.id) || 0})</option>`).join('')}`;
  const roster = detail.cadets.map((name, index) => {
    if (!name) return staff ? `<select class="detail-row roster-slot inline-assignment" data-position="GMC"><option value="">Open GMC position ${index + 1}</option>${options(gmcs, 'Select GMC cadet').replace(/^<option[^>]*>.*?<\/option>/, '')}</select>` : `<div class="detail-row roster-slot open-slot"><span>Open GMC position ${index + 1}</span></div>`;
    if (superAdmin && detail.cadetIds?.[index]) return `<select class="detail-row roster-slot inline-replacement" data-current-cadet-id="${detail.cadetIds[index]}">${options(gmcs, 'Select GMC cadet', detail.cadetIds[index], name)}</select>`;
    return `<div class="detail-row roster-slot"><span>${escapeRosterText(name)}</span></div>`;
  }).join('');
  const poc = detail.poc ? (superAdmin && detail.pocId ? `<select class="detail-row roster-slot inline-replacement" data-current-cadet-id="${detail.pocId}">${options(pocs, 'Select POC cadet', detail.pocId, detail.poc)}</select>` : `<div class="detail-row roster-slot"><span>${escapeRosterText(detail.poc)}</span></div>`) : staff ? `<select class="detail-row roster-slot inline-assignment" data-position="POC"><option value="">Open POC lead position</option>${options(pocs, 'Select POC cadet').replace(/^<option[^>]*>.*?<\/option>/, '')}</select>` : `<div class="detail-row roster-slot open-slot"><span>Open POC lead position</span></div>`;
  modal(`<p class="eyebrow">${weekdayDetailDate(detail.date)} · ${detail.type}</p><h2>${detail.type} flag detail</h2><p>Report ${detail.report}; ceremony ${detail.time}.</p><div class="form-row"><label id="roster-total">GMC roster (${detail.cadets.filter(Boolean).length}/3)</label>${roster}</div><div class="form-row"><label>POC lead</label>${poc}</div>${staff ? '<div class="roster-result" role="status" hidden></div><div id="detail-assignment-note-review" class="assignment-note-review"></div>' : ''}<div class="modal-actions">${staff ? '<button class="secondary" id="detail-edit-times">Edit times</button><button class="primary" id="save-staff-assignments" disabled>Assign selected</button>' : '<button class="primary" id="detail-signup">Select shift</button>'}</div>`);
  const detailDialog = document.querySelector('#modal-content');
  const reportLine = detailDialog?.querySelector('h2')?.nextElementSibling;
  if (detail.attentionNote && reportLine) {
    const alert = document.createElement('div');
    alert.className = 'detail-attention';
    alert.innerHTML = `<strong>Attention</strong><span>${escapeRosterText(detail.attentionNote)}</span>`;
    reportLine.insertAdjacentElement('afterend', alert);
  }
  if (superAdmin) {
    const actions = detailDialog?.querySelector('.modal-actions');
    const noteButton = document.createElement('button');
    noteButton.type = 'button'; noteButton.className = 'secondary';
    noteButton.textContent = detail.attentionNote ? 'Edit attention note' : 'Add attention note';
    noteButton.onclick = () => openDetailAttentionEditor(detail);
    actions?.prepend(noteButton);
  }
  if (!staff) document.querySelector('#detail-signup').onclick = () => signup(detail.id);
  if (staff) {
    document.querySelector('#detail-edit-times').onclick = () => openDetailTimeEditor(detail);
    const saveButton = document.querySelector('#save-staff-assignments');
    const rosterCandidates = new Map([...gmcs, ...pocs].map(cadet => [cadet.id, cadet]));
    const slots = [...detailDialog.querySelectorAll('.inline-assignment, .inline-replacement')];
    const result = detailDialog.querySelector('.roster-result');
    const total = detailDialog.querySelector('#roster-total');
    const initialCount = detail.cadets.filter(Boolean).length;
    for (const row of detailDialog.querySelectorAll('div.roster-slot:not(.open-slot)')) {
      const badge = document.createElement('span');
      badge.className = 'roster-state';
      badge.dataset.state = badge.textContent = 'Saved';
      row.append(badge);
    }
    const badges = new Map();
    const warnings = new Set();
    const name = id => rosterCandidates.get(id)?.full_name || 'Selected member';
    const status = (slot, label, message) => {
      if (label === 'Email warning') {
        if (slot.dataset.currentCadetId !== message) return;
        warnings.add(message);
        if (slot.value !== message) return;
        label = 'Saved';
        message = '';
      }
      const {badge,info} = badges.get(slot);
      badge.textContent = label;
      badge.dataset.state = label;
      info.textContent = message || (label==='Saved' && warnings.has(slot.value) ? 'Saved. Email delivery could not be confirmed.' : '');
      info.hidden = !info.textContent;
    };
    const review = bindAssignmentNoteReview({
      container: detailDialog.querySelector('#detail-assignment-note-review'), button:saveButton,
      getAssignments: () => pendingRosterSlots(slots).map(slot=>({id:slot.value,name:name(slot.value)}))
    });
    const fixed = superAdmin ? [] : [...(detail.cadetIds || []),detail.pocId];
    const updateOptions = () => {
      const reserved = new Set([...fixed,...slots.flatMap(slot=>[slot.value,slot.dataset.currentCadetId])].filter(Boolean));
      for (const slot of slots) {
        for (const option of slot.options) {
          if (!option.value) continue;
          option.disabled = reserved.has(option.value) && option.value!==slot.dataset.currentCadetId && option.value!==slot.value;
          if (rosterCandidates.has(option.value)) option.textContent = name(option.value)+' ('+(shiftCounts.get(option.value)||0)+')';
        }
      }
    };
    for (const slot of slots) {
      const row = document.createElement('div'), badge = document.createElement('span'), info = document.createElement('small');
      row.className = 'roster-choice';
      badge.className = 'roster-state';
      badge.setAttribute('role','status');
      info.className = 'roster-feedback';
      slot.before(row);
      row.append(slot,badge,info);
      badges.set(slot,{badge,info});
      slot.setAttribute('aria-label',slot.options[0].textContent);

      const display = () => status(slot,!slot.value?'Open':slot.value===slot.dataset.currentCadetId?'Saved':'Unsaved');
      display();
      slot.onchange = () => {
        if (!slot.value && slot.dataset.currentCadetId) slot.value = slot.dataset.currentCadetId;
        result.hidden = true;
        display();
        updateOptions();
        review.refresh();
      };
    }
    updateOptions();
    review.refresh();
    saveButton.onclick = async () => {
      if (!review.canSubmit()) return;
      review.setBusy(true);
      saveButton.textContent = 'Saving...';
      slots.forEach(slot=>{ slot.disabled = true; });
      const editors = [...detailDialog.querySelectorAll('.modal-actions .secondary')];
      editors.forEach(button=>{ button.disabled = true; });
      result.hidden = false;
      result.textContent = 'Saving selected assignments...';
      try {
        const saved = await saveRosterSlots(slots,detail,status,(member,previous)=>{
          shiftCounts.set(member,(shiftCounts.get(member)||0)+1);
          if (previous) shiftCounts.set(previous,Math.max(0,(shiftCounts.get(previous)||0)-1));
          const count = slots.filter(s=>s.dataset.position==='GMC' && s.dataset.currentCadetId).length;
          total.textContent = 'GMC roster ('+(initialCount+count)+'/3)';
          updateOptions();
        });
        const remaining = pendingRosterSlots(slots).length;
        result.textContent = saved+' assignment'+(saved===1?'':'s')+' saved. '+(remaining?remaining+' not saved. Check the marked rows above.':'You can continue assigning or close this roster.');
        if (saved) await refreshAfterAssignment();
      } catch (error) {
        result.textContent += ' Refresh the page to verify the roster. '+error.message;
      } finally {
        slots.forEach(slot=>{ slot.disabled = !superAdmin && !!slot.dataset.currentCadetId; });
        editors.forEach(button=>{ button.disabled = false; });
        saveButton.textContent = 'Assign selected';
        review.refresh();
        review.setBusy(false);
      }
    };
  }
};

async function openAdminPlacement(detail, requestedPosition = null) {
  const { data: cadets, error } = await supabaseClient.from('profiles').select('id,full_name,cadet_type').eq('active', true).order('full_name');
  if (error) return toast(error.message);
  const openGmc = detail.cadets.filter(name => !name).length;
  const openPoc = !detail.poc;
  const gmcs = (cadets || []).filter(cadet => cadet.cadet_type === 'GMC');
  const pocs = (cadets || []).filter(cadet => cadet.cadet_type === 'POC');
  const choices = requestedPosition ? `<option value="${requestedPosition}">${requestedPosition === 'POC' ? 'POC lead position' : 'GMC position'}</option>` : [openGmc ? '<option value="GMC">GMC position</option>' : '', openPoc ? '<option value="POC">POC lead position</option>' : ''].join('');
  if (!choices) return toast('This flag detail is fully staffed.');
  const cadetOptions = type => (type === 'POC' ? pocs : gmcs).map(cadet => `<option value="${cadet.id}">${escapeRosterText(cadet.full_name)}</option>`).join('') || '<option value="">No eligible cadets available</option>';
  const initialPosition = requestedPosition || (openGmc ? 'GMC' : 'POC');
  modal(`<p class="eyebrow">STAFF ASSIGNMENT</p><h2>Assign cadet</h2><p>Only eligible cadets are listed for this position.</p><div class="form-row"><label>Open position</label><select id="staff-position" ${requestedPosition ? 'disabled' : ''}>${choices}</select></div><div class="form-row"><label>Eligible cadet</label><select id="staff-cadet">${cadetOptions(initialPosition)}</select></div><div id="staff-assignment-note-review" class="assignment-note-review"></div><div class="modal-actions"><button class="secondary" id="cancel-staff-assignment">Cancel</button><button class="primary" id="save-staff-assignment" disabled>Assign</button></div>`);
  document.querySelector('#cancel-staff-assignment').onclick = close;
  const staffCadetSelect = document.querySelector('#staff-cadet');
  const staffAssignButton = document.querySelector('#save-staff-assignment');
  const assignmentReview = bindAssignmentNoteReview({ container: document.querySelector('#staff-assignment-note-review'), button: staffAssignButton, getAssignments: () => { const candidate = cadets.find(item => item.id === staffCadetSelect.value); return candidate ? [{ id: candidate.id, name: candidate.full_name }] : []; } });
  assignmentReview.refresh();
  document.querySelector('#staff-position').onchange = event => { staffCadetSelect.innerHTML = cadetOptions(event.target.value); assignmentReview.refresh(); };
  staffCadetSelect.addEventListener('change', () => assignmentReview.refresh());
  staffAssignButton.onclick = async () => {
    if (!assignmentReview.canSubmit()) return toast('Review and acknowledge any availability note before assigning.');
    const cadetId = staffCadetSelect.value;
    if (!cadetId) return toast('There is no eligible cadet available for this position.');
    const cadet = cadets.find(item => item.id === cadetId);
    await savePlacement(staffAssignButton, assignmentReview, cadet, detail, 'admin_assign_detail');
  };
}

function openDetailAttentionEditor(detail) {
  if (window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') return toast('Only the Super Admin can update a detail attention note.');
  modal(`<p class="eyebrow">DETAIL ATTENTION</p><h2>${escapeRosterText(detail.type)} · ${escapeRosterText(weekdayDetailDate(detail.date))}</h2><p>Add a short instruction that every cadet can see for this specific flag detail. Example: “Half-staff today. Do not raise the flag to full staff.”</p><div class="form-row"><label>Cadet-visible attention note</label><textarea id="detail-attention-note" rows="4" maxlength="500" placeholder="Half-staff today…">${escapeRosterText(detail.attentionNote || '')}</textarea><small>Leave blank and save to remove the note.</small></div><div class="modal-actions"><button class="secondary" id="cancel-detail-attention">Cancel</button><button class="primary" id="save-detail-attention">Save note</button></div>`);
  document.querySelector('#cancel-detail-attention').onclick = close;
  document.querySelector('#save-detail-attention').onclick = async () => {
    const button = document.querySelector('#save-detail-attention');
    const note = document.querySelector('#detail-attention-note').value.trim();
    button.disabled = true; button.textContent = 'Saving…';
    const { data: recipients, error } = await supabaseClient.rpc('super_admin_update_detail_attention_note', { target_detail_id: detail.id, new_attention_note: note });
    if (error) { button.disabled = false; button.textContent = 'Save note'; return toast(error.message); }
    if (note) {
      for (const recipientId of recipients || []) await deliverNotification({
        recipientId, eventType: 'DETAIL_ATTENTION_UPDATED', entityType: 'DETAIL', entityId: detail.id,
        subject: `Attention — ${detail.type}, ${emailDetailDate(detail.date)}`,
        html: `<p><strong>Attention for your assigned ${detail.type} on ${emailDetailDate(detail.date)}:</strong></p><p>${escapeRosterText(note)}</p>`
      });
    }
    close();
    const { data: { session } } = await supabaseClient.auth.getSession();
    await applySession(session);
    await detailModal(detail.id);
    toast(note ? 'Detail attention note saved.' : 'Detail attention note removed.');
  };
}

function openDetailTimeEditor(detail) {
  modal(`<p class="eyebrow">DETAIL TIME UPDATE</p><h2>Update ${detail.type} times</h2><div class="form-row"><label>Report time</label><input id="staff-report-time" type="time" value="${detail.reportInput || detail.report}"></div><div class="form-row"><label>Ceremony time</label><input id="staff-ceremony-time" type="time" value="${detail.timeInput || detail.time}"></div><div class="modal-actions"><button class="secondary" id="cancel-detail-times">Cancel</button><button class="primary" id="save-detail-times">Save changes</button></div>`);
  document.querySelector('#cancel-detail-times').onclick = close;
  document.querySelector('#save-detail-times').onclick = async () => {
    const report = document.querySelector('#staff-report-time').value, ceremony = document.querySelector('#staff-ceremony-time').value;
    const { data: recipients, error } = await supabaseClient.rpc('admin_update_detail_times', { target_detail_id: detail.id, new_report_time: report, new_ceremony_time: ceremony });
    if (error) return toast(error.message);
    for (const recipientId of recipients || []) await supabaseClient.functions.invoke('send-notification', { body: { recipientId, eventType: 'DETAIL_TIME_UPDATED', entityType: 'DETAIL', entityId: detail.id, subject: `DET 607 Flag Detail time updated — ${detail.type}, ${emailDetailDate(detail.date)}`, html: `<p>Your ${detail.type} on <strong>${emailDetailDate(detail.date)}</strong> now reports at ${militaryTime(report)}; ceremony is ${militaryTime(ceremony)}.</p>` } });
    close(); const { data: { session } } = await supabaseClient.auth.getSession(); await applySession(session); toast('Detail time updated.');
  };
}

async function loadLiveRoster(profile, email) {
  const { data: details, error: detailError } = await supabaseClient.rpc('get_live_schedule_roster');
  if (detailError) throw detailError;
  const rosterRows = Array.isArray(details) && details.length === 1 && Array.isArray(details[0]?.get_live_schedule_roster)
    ? details[0].get_live_schedule_roster
    : (Array.isArray(details?.get_live_schedule_roster) ? details.get_live_schedule_roster : (details || []));
  const uniqueRows = [...new Map(rosterRows.map(row => [row.detail_id, row])).values()];
  const mapped = uniqueRows.map(detail => {
    const assignedCadets = detail.cadet_names || [];
    const assignedCadetIds = detail.cadet_ids || [];
    return {
    id: detail.detail_id, date: detail.detail_date, type: detailLabel(detail.detail_type),
    report: militaryTime(detail.report_time), time: militaryTime(detail.ceremony_time), reportInput: String(detail.report_time).slice(0, 5), timeInput: String(detail.ceremony_time).slice(0, 5),
    cadets: [...assignedCadets, ...Array(Math.max(0, 3 - assignedCadets.length)).fill('')],
    cadetIds: [...assignedCadetIds, ...Array(Math.max(0, 3 - assignedCadetIds.length)).fill('')],
    poc: detail.poc_name || '', pocId: detail.poc_id || '',
    status: detail.blocked === true || detail.blocked === 'true' ? 'blocked' : 'open',
    blocked: detail.blocked === true || detail.blocked === 'true',
    blockedReason: detail.blocked_reason,
    attentionNote: detail.attention_note || ''
  }});
  data = { details: mapped, blocked: Object.fromEntries(mapped.filter(d => d.blocked).map(d => [d.date, d.blockedReason || 'Unavailable'])), requests: [], attendance: [], cases: [] };
  const displayName = profile.full_name || 'Cadet';
  const initials = displayName.split(/\s+/).filter(Boolean).map(name => name[0]).join('').slice(0, 2).toUpperCase();
  const classification = profile.cadet_type || (profile.role === 'POC' ? 'POC' : 'GMC');
  const access = profile.admin_level === 'SUPER_ADMIN' ? ' · Super Admin' : profile.admin_level === 'ADMIN' ? ' · Admin' : ' · User';
  const profileRole = `${classification}${access}`;
  document.querySelector('.user-card strong').textContent = displayName;
  document.querySelector('.user-card small').textContent = profileRole;
  document.querySelector('.avatar').textContent = initials || 'CD';
  document.querySelector('#profile-name').textContent = displayName;
  document.querySelector('#profile-email').textContent = email || '';
  document.querySelector('#profile-role').textContent = profileRole;
  window.det607CurrentProfile=profile;
  applyRoleAccess(profile);
  try { await window.det607Period.load(profile); }
  catch { toast('Semester unavailable. Using calendar months until the next refresh.'); }
  await loadImportantInformation(); await refreshNotificationIndicator(); document.dispatchEvent(new CustomEvent('det607:profile', { detail: { profile, email } }));
  document.querySelector('#page-title').textContent = window.det607DashboardGreeting
    ? window.det607DashboardGreeting()
    : `Welcome, ${displayName}.`;
  // Every fresh portal visit starts on the current local month. A choice made
  // during this visit remains visible while live data refreshes after edits.
  const selectedMonthKey = window.det607SelectedScheduleMonth || easternDateKey().slice(0, 7);
  const visibleMonth = new Date(`${selectedMonthKey}-01T12:00`);
  month = visibleMonth.getMonth(); year = visibleMonth.getFullYear(); render(); setPortalToday(); syncScheduleMonthPicker(); window.det607RenderOrganizationDashboard?.();
}

async function applySession(session) {
  if (!session) { authScreen.hidden = false; appShell.hidden = true; return; }
  const authAction = invitationMode();
  if (authAction === 'invite') return showSetup(session.user?.email || '', 'invite');
  if (authAction === 'recovery') return showSetup(session.user?.email || '', 'recovery');
  authStatus('Checking roster access…');
  const { data: profile, error } = await supabaseClient.rpc('get_my_profile').maybeSingle();
  if (error) {
    authStatus(`Sign-in succeeded, but roster access could not be checked: ${error.message}`, 'error');
    return;
  }
  if (!profile || !profile.active) {
    await supabaseClient.auth.signOut();
    authStatus('This account is not yet on the active DET 607 roster. Ask the roster administrator to create or activate it.', 'error');
    return;
  }
  // The legacy get_my_profile RPC omits onboarding_complete.
  const membership = await supabaseClient.from('profiles').select('onboarding_complete')
    .eq('id', session.user.id).single();
  if (membership.error) return authStatus('Could not check invitation status. Refresh to retry.', 'error');
  if (!membership.data.onboarding_complete) {
    const detailsComplete = Boolean(profile.class_level && profile.phone?.trim() && profile.school_code
      && (profile.school_code !== 'OTHER' || profile.other_school_name?.trim()));
    if (!detailsComplete) return showOnboarding(profile, session.user.email || '', session);
    // Repair a returning member whose details were saved before setup finished.
    const completion = await supabaseClient.rpc('complete_my_onboarding');
    if (completion.error) return authStatus(completion.error.message, 'error');
  }
  sessionStorage.removeItem(inviteOnboardingKey);
  try { await loadLiveRoster(profile, session.user?.email); authScreen.hidden = true; appShell.hidden = false; }
  catch (loadError) {
    // Keep a validly authenticated member out of the sign-in loop when an
    // optional roster read or page control fails. The session remains intact;
    // give them a retry path and make the load failure explicit.
    authScreen.hidden = false;
    appShell.hidden = true;
    authStatus(`You are signed in, but roster data could not load: ${loadError.message}`, 'error');
    authForm.innerHTML = '<p class="eyebrow">SIGNED IN · DATA LOAD ISSUE</p><p class="muted">Your account is still signed in. Retry the roster load; your saved schedule and semester records remain on the server.</p><div class="modal-actions"><button class="secondary" id="retry-roster-load" type="button">Retry loading</button><button class="secondary" id="refresh-portal" type="button">Refresh portal</button><button class="secondary" id="sign-out-after-load-error" type="button">Sign out</button></div>';
    document.querySelector('#retry-roster-load').onclick = () => applySession(session);
    document.querySelector('#refresh-portal').onclick = () => window.location.reload();
    document.querySelector('#sign-out-after-load-error').onclick = async () => { await supabaseClient.auth.signOut(); window.location.reload(); };
  }
}

authForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (!supabaseClient) return authStatus('The secure connection is unavailable. Refresh and try again.', 'error');
  if (!document.querySelector('#auth-email')) return;
  const button = authForm.querySelector('button[type="submit"]'); button.disabled = true; authStatus('Signing in…');
  const { data, error } = await supabaseClient.auth.signInWithPassword({ email: $('#auth-email').value.trim(), password: $('#auth-password').value });
  button.disabled = false;
  if (error) {
    const message = /invalid login credentials|invalid email or password/i.test(error.message)
      ? 'Email or password is incorrect.'
      : error.message;
    return authStatus(message, 'error');
  }
  if (data.session) await applySession(data.session);
});

document.addEventListener('click', async event => {
  const passwordToggle = event.target.closest('[data-password-toggle]');
  if (passwordToggle) {
    const input = document.querySelector(`#${passwordToggle.dataset.passwordToggle}`);
    if (!input) return;
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    passwordToggle.textContent = showing ? 'Show' : 'Hide';
    passwordToggle.setAttribute('aria-pressed', String(!showing));
    passwordToggle.setAttribute('aria-label', `${showing ? 'Show' : 'Hide'} password`);
    return;
  }
  const recoveryButton = event.target.closest('#forgot-password');
  if (!recoveryButton) return;
  if (!supabaseClient) return authStatus('The secure connection is unavailable. Refresh and try again.', 'error');
  const email = document.querySelector('#auth-email')?.value.trim();
  if (!email) return authStatus('Enter your roster email address, then select Forgot password.', 'error');
  recoveryButton.disabled = true;
  authStatus('Sending password recovery email…');
  const { error } = await supabaseClient.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/?recovery=1` });
  recoveryButton.disabled = false;
  if (error) return authStatus(error.message, 'error');
  authStatus('If this email is registered, a password recovery link has been sent. Open that link to set a new password.', 'success');
});
async function restorePortalSession() {
  if (!supabaseClient) return authStatus('The secure connection is unavailable. Refresh and try again.', 'error');
  const inviteQuery = new URLSearchParams(location.search);
  const inviteHash = new URLSearchParams(location.hash.slice(1));
  const inviteCode = inviteQuery.get('code') || inviteHash.get('code');
  const tokenHash = inviteQuery.get('token_hash') || inviteHash.get('token_hash');
  const tokenType = inviteQuery.get('type') || inviteHash.get('type');
  // Most links arrive as a PKCE code, but some email clients preserve the
  // direct token form. Support both instead of dropping a new cadet at the
  // standard sign-in page without a password.
  const sessionRequest = inviteCode
    ? supabaseClient.auth.exchangeCodeForSession(inviteCode)
    : tokenHash && ['invite', 'recovery'].includes(tokenType || '')
      ? supabaseClient.auth.verifyOtp({ type: tokenType, token_hash: tokenHash })
      : supabaseClient.auth.getSession();
  supabaseClient.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY') sessionStorage.setItem('det607-password-recovery', '1');
    // The explicit session request already handles the initial session.
    if (event === 'INITIAL_SESSION') return;
    window.setTimeout(() => applySession(session), 0);
  });
  const { data, error } = await sessionRequest;
  if (error) return authStatus(error.message, 'error');
  await applySession(data.session);
}

restorePortalSession()
  .catch(() => authStatus('Could not restore your session. Refresh to try again.', 'error'))
  .finally(() => { document.querySelector('#session-loading').hidden = true; });


const profileMenu = document.querySelector('#profile-menu');
const profilePopover = document.querySelector('#profile-popover');
const signOutButton = document.querySelector('#sign-out');
const manageProfileButton = document.querySelector('#manage-profile');
document.querySelector('#edit-important-contact')?.addEventListener('click', openImportantContactEditor);
document.querySelector('#update-logo')?.addEventListener('click', openPortalLogoEditor);
document.querySelector('#important-information-toggle')?.addEventListener('click', () => {
  const content = document.querySelector('#important-information-content');
  const toggle = document.querySelector('#important-information-toggle');
  const opening = content.hidden;
  content.hidden = !opening;
  toggle.setAttribute('aria-expanded', String(opening));
  toggle.querySelector('b').textContent = opening ? 'Hide details ▴' : 'View details ▾';
});
profileMenu?.addEventListener('click', () => {
  if (!profilePopover) return;
  const opening = profilePopover.hidden;
  profilePopover.hidden = !opening;
  profileMenu.setAttribute('aria-expanded', String(opening));
});
function openOwnProfile() {
  const profile = window.det607CurrentProfile;
  if (!profile) return toast('Your profile is still loading. Try again in a moment.');
  if (!profileMenu || !profilePopover) return toast('Profile controls are unavailable. Refresh the portal and try again.');
  const levels = [100, 150, 200, 250, 300, 400, 500, 600];
  const flights = ['Alpha Flight', 'Bravo Flight', 'Charlie Flight', 'Delta Flight', 'Echo Flight', 'Foxtrot Flight', 'Golf Flight', 'POC Flight'];
  const schools = [['FSU', 'FSU — Fayetteville State University'], ['UNCP', 'UNCP — University of North Carolina at Pembroke'], ['MU', 'MU — Methodist University'], ['FTCC', 'FTCC — Fayetteville Technical Community College'], ['CU', 'CU — Campbell University'], ['OTHER', 'Other']];
  const selectOptions = (items, selected, label) => `<option value="">${label}</option>${items.map(item => { const [value, text] = Array.isArray(item) ? item : [item, item]; return `<option value="${value}" ${value === selected ? 'selected' : ''}>${text}</option>`; }).join('')}`;
  profilePopover.hidden = true;
  profileMenu.setAttribute('aria-expanded', 'false');
  modal(`<p class="eyebrow">MY ROSTER PROFILE</p><h2>${escapeRosterText(profile.full_name || 'Cadet')}</h2><p>Keep your contact and academic details current. Your cadet classification and administrator access are managed separately.</p><div class="form-row"><label>Email address</label><input value="${escapeRosterText(document.querySelector('#profile-email').textContent)}" readonly></div><div class="form-row"><label>Phone number</label><input id="my-profile-phone" type="tel" value="${escapeRosterText(profile.phone || '')}" placeholder="Phone number"></div><div class="form-row"><label>Class level</label><select id="my-profile-level">${selectOptions(levels, profile.class_level, 'Select level')}</select></div><div class="form-row"><label>Flight</label><select id="my-profile-flight">${selectOptions(flights, profile.flight_name, 'Flight not set')}</select></div><div class="form-row"><label>School</label><select id="my-profile-school">${selectOptions(schools, profile.school_code, 'Select school')}</select></div><div class="form-row" id="my-profile-other-wrap" ${profile.school_code === 'OTHER' ? '' : 'hidden'}><label>Other school name</label><input id="my-profile-other-school" value="${escapeRosterText(profile.other_school_name || '')}"></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="save-my-profile">Save profile</button></div>`);
  const school = document.querySelector('#my-profile-school');
  school.onchange = () => { document.querySelector('#my-profile-other-wrap').hidden = school.value !== 'OTHER'; };
  document.querySelector('#save-my-profile').onclick = async () => {
    const level = Number(document.querySelector('#my-profile-level').value) || null;
    const schoolCode = school.value || null;
    const otherSchool = document.querySelector('#my-profile-other-school')?.value.trim() || null;
    if (schoolCode === 'OTHER' && !otherSchool) return toast('Enter the name of your school.');
    const button = document.querySelector('#save-my-profile');
    button.disabled = true; button.textContent = 'Saving…';
    const { error } = await supabaseClient.rpc('update_my_profile_details', {
      new_phone: document.querySelector('#my-profile-phone').value.trim(),
      new_class_level: level,
      new_flight_name: document.querySelector('#my-profile-flight').value || null,
      new_school_code: schoolCode,
      new_other_school_name: otherSchool
    });
    if (error) { button.disabled = false; button.textContent = 'Save profile'; return toast(error.message); }
    close();
    const { data: { session } } = await supabaseClient.auth.getSession();
    await applySession(session);
    toast('Your profile was updated.');
  };
}
manageProfileButton?.addEventListener('click', openOwnProfile);
signOutButton?.addEventListener('click', async () => {
  signOutButton.disabled = true;
  await supabaseClient.auth.signOut();
  if (profilePopover) profilePopover.hidden = true;
  profileMenu?.setAttribute('aria-expanded', 'false');
  authStatus('You have been signed out.', 'success');
  signOutButton.disabled = false;
});

async function sendOwnAssignmentEmail(profile, detail) {
  const role = profile.cadet_type === 'POC' ? 'POC lead' : 'Cadet';
  await deliverNotification({
    recipientId: profile.id,
    eventType: 'ASSIGNMENT_CONFIRMATION', entityType: 'DETAIL', entityId: detail.id,
    subject: `DET 607 Flag Detail confirmed — ${detail.type}, ${emailDetailDate(detail.date)}`,
    html: `<h2>Your DET 607 Flag Detail is confirmed</h2><p>You selected and confirmed the <strong>${role}</strong> position for <strong>${detail.type}</strong> on <strong>${emailDetailDate(detail.date)}</strong>.</p><p>Report: ${detail.report}. Ceremony: ${detail.time}.</p>`
  });
  await scheduleAssignmentReminders(profile.id, detail);
}

window.signup = async detailId => {
  const profile = window.det607CurrentProfile;
  const detail = data.details.find(item => item.id === detailId);
  if (!profile || !detail) return typeof toast === 'function' && toast('This detail is no longer available. Refresh and try again.');
  if (detail.blocked) return toast(`This flag detail is unavailable: ${detail.blockedReason || 'Blocked date'}.`);
  if (isPastScheduleDate(detail.date)) return toast('This flag detail is in the past and can no longer be selected.');
  const isPoc = profile.cadet_type === 'POC';
  const slotLabel = isPoc ? 'POC lead' : 'Cadet';
  const alreadySelected = detailIsSelectedByProfile(detail, profile);
  let currentMonthCount = 0;
  try { currentMonthCount = (await monthlyShiftCounts(detail.date)).get(profile.id) || 0; }
  catch (countError) { return toast(`Could not load your monthly shift count: ${countError.message}`); }
  if (alreadySelected) {
    const selectedRole = detail.pocId === profile.id ? 'POC lead' : 'GMC cadet';
    modal(`<p class="eyebrow">SELECTED FLAG DETAIL</p><h2>${detail.type} · ${weekdayDetailDate(detail.date)}</h2><p><strong>This flag detail is already on your schedule.</strong> You are assigned as the ${selectedRole}.</p><p>Report at ${detail.report}; ceremony at ${detail.time}.</p><p><strong>Your shifts this month: (${currentMonthCount})</strong></p><p class="muted"><strong>Accountability:</strong> This is your assigned duty. Report to the Detachment Lounge on time. If a conflict arises, submit a coverage or swap request no later than 24 hours before report time. Failure to report without approved coverage may result in counseling.</p><div class="modal-actions"><button type="button" class="primary" data-dismiss-portal-modal>Close</button></div>`);
    return;
  }
  if (isPoc && detail.poc) return toast('The POC lead position for this detail has already been claimed.');
  if (!isPoc && !detail.cadets.some(name => !name)) return toast('All three GMC cadet positions for this detail have been claimed.');
  modal(`<p class="eyebrow">CONFIRM FLAG DETAIL</p><h2>${detail.type} · ${weekdayDetailDate(detail.date)}</h2><p>You are claiming the <strong>${slotLabel}</strong> position. Report at ${detail.report}; ceremony at ${detail.time}.</p><p><strong>Your shifts this month: (${currentMonthCount})</strong></p><p class="muted"><strong>Accountability:</strong> This is your assigned duty. Coverage or swaps must be requested at least 24 hours before report time. Failure to report without approved coverage may result in counseling.</p><p>This is first come, first served. Once confirmed, it becomes part of your schedule.</p><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="confirm-detail-claim">Yes, confirm this shift</button></div>`);
  document.querySelector('#confirm-detail-claim').onclick = async () => {
    const button = document.querySelector('#confirm-detail-claim');
    button.disabled = true; button.textContent = 'Confirming…';
    const { error } = await supabaseClient.rpc('claim_open_detail', { target_detail_id: detailId });
    if (error) { button.disabled = false; button.textContent = 'Yes, confirm this shift'; return toast(error.message.includes('assignments_detail_id_cadet_id_key') ? 'This shift was previously removed. Refresh once and select it again.' : error.message); }
    try { await sendOwnAssignmentEmail(profile, detail); }
    catch (notificationError) { toast(`Shift confirmed, but the email could not be sent: ${notificationError.message}`); }
    close();
    const { data: { session } } = await supabaseClient.auth.getSession();
    await applySession(session);
    toast('Flag detail confirmed and added to your schedule.');
  };
};

function monthKeyFromSelection(value) {
  return value && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : null;
}

function scheduleMonthValue() {
  return `${year}-${String(month + 1).padStart(2, '0')}`;
}

function syncScheduleMonthPicker() {
  ['#schedule-month', '#open-month'].forEach(selector => {
    const picker = document.querySelector(selector);
    if (picker) picker.value = scheduleMonthValue();
  });
}

function selectScheduleMonth(value) {
  const monthKey = monthKeyFromSelection(value);
  if (!monthKey) return;
  const selected = new Date(`${monthKey}T12:00`);
  year = selected.getFullYear();
  month = selected.getMonth();
  window.det607SelectedScheduleMonth = scheduleMonthValue();
  renderCalendar();
  renderOpen();
  syncScheduleMonthPicker();
}

async function publishSelectedMonth(monthKey) {
  const selected = new Date(`${monthKey}T12:00`);
  const publishLabel = selected.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  if (!confirm(`Publish the ${publishLabel} schedule? Monday through Thursday Reveille and Retreat details will be created. Active cadets will be notified and eligible cadets can claim open slots.`)) return;
  const { data, error } = await supabaseClient.rpc('publish_month_schedule', { target_month: monthKey });
  if (error) return toast(error.message);
  const published = Array.isArray(data) ? data[0] : data;
  // Reveal the month template immediately. Notification delivery must never
  // delay the newly published Reveille and Retreat details from appearing.
  const { data: { session } } = await supabaseClient.auth.getSession();
  await applySession(session);
  toast(`Schedule published. The ${publishLabel} template is ready for sign-up; notification delivery is starting.`);
  void (async () => {
    const recipients = published?.recipient_ids || [];
    const batchSize = 50;
    let queued = 0;
    for (const [index, recipientId] of recipients.entries()) {
      try {
        const batchNumber = Math.floor(index / batchSize);
        let scheduledAt;
        if (batchNumber > 0) {
          const scheduled = new Date();
          scheduled.setDate(scheduled.getDate() + batchNumber);
          scheduled.setHours(10, 0, 0, 0);
          if (scheduled <= new Date()) scheduled.setDate(scheduled.getDate() + 1);
          scheduledAt = scheduled.toISOString();
        }
        await deliverNotification({
          recipientId, eventType: 'SCHEDULE_PUBLISHED', entityType: 'SCHEDULE', entityId: published.schedule_id,
          ...(scheduledAt ? { scheduledAt } : {}),
          subject: `DET 607 ${publishLabel} Flag Detail schedule is open`,
          html: `<h2>${publishLabel} Flag Detail schedule is open</h2><p>The <strong>${publishLabel}</strong> DET 607 flag-detail schedule is now published and available in the portal.</p><p>Eligible GMC and POC positions are <strong>first come, first served</strong>. Sign in to review Reveille and Retreat details and claim an eligible open position.</p><p>Once confirmed, the shift becomes part of your schedule.</p>`
        });
        queued += 1;
      } catch (notificationError) {
        console.error('Could not send a schedule publication email.', notificationError);
      }
    }
    console.info(`Schedule publication notifications queued: ${queued} of ${recipients.length}.`);
  })();
}

function publishCurrentMonth() {
  const current = scheduleMonthValue();
  const term = window.det607Period.semester;
  if (!term || window.det607Period.failed) return toast('Select a semester before publishing.');
  modal(`<p class="eyebrow">SCHEDULE PUBLICATION</p><h2>Choose a month to publish</h2><p>Publishing creates Reveille and Retreat Monday through Thursday in the displayed semester. Each detail has three GMC slots and one POC lead slot.</p><div class="form-row"><label for="publish-month">Schedule month</label><input id="publish-month" type="month" value="${current}" min="${term.start_date.slice(0,7)}" max="${term.end_date.slice(0,7)}"></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="confirm-publish-month">Continue</button></div>`);
  document.querySelector('#confirm-publish-month').onclick = () => {
    const monthKey = monthKeyFromSelection(document.querySelector('#publish-month').value);
    if (!monthKey) return toast('Select a schedule month.');
    const period = window.det607Period;
    const key = monthKey.slice(0,7);
    const term = period.semester;
    if (!term || !periodBounds(term,key)) return toast('Choose a month in the semester displayed on Overview.');
    if (key < easternDateKey().slice(0,7)) return toast('Choose the current month or a future month.');
    const range = periodBounds(term,key), full = overviewMonth(monthKey);
    if (range.start !== full.start || range.end !== full.end) return toast('Publication creates a full month. This month extends outside the semester.');
    close();
    window.det607Period.changeMonth(monthKey.slice(0, 7));
    publishSelectedMonth(monthKey);
  };
}

document.querySelector('#publish').onclick = publishCurrentMonth;
function resetSelectedMonthSchedule() {
  const monthKey = scheduleMonthValue();
  const full = overviewMonth(monthKey+'-01'), range = window.det607Period.range;
  if (!range || range.start !== full.start || range.end !== full.end) return toast('Reset affects the entire month. Choose Full month in Browse by month to review all dates first.');
  const monthLabel = new Date(`${monthKey}-01T12:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  modal(`<p class="eyebrow">SUPER ADMIN RESET</p><h2>Reset ${escapeRosterText(monthLabel)}?</h2><p>This clears every GMC and POC assignment for this month, cancels month-specific scheduled notifications, and returns the schedule to draft. Blocked dates and time exceptions are kept. You can publish the month again afterwards.</p><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary danger-action" id="confirm-month-reset">Reset month</button></div>`);
  document.querySelector('#confirm-month-reset').onclick = async () => {
    const button = document.querySelector('#confirm-month-reset');
    button.disabled = true;
    button.textContent = 'Resetting…';
    const { data, error } = await supabaseClient.rpc('super_admin_reset_month_schedule', { target_month: `${monthKey}-01` });
    if (error) { button.disabled = false; button.textContent = 'Reset month'; return toast(error.message); }
    close();
    const { data: { session } } = await supabaseClient.auth.getSession();
    await applySession(session);
    const result = Array.isArray(data) ? data[0] : data;
    toast(`${monthLabel} reset. ${result?.removed_assignments || 0} assignment${result?.removed_assignments === 1 ? '' : 's'} cleared; publish when ready.`);
  };
}
document.querySelector('#reset-month-schedule').onclick = resetSelectedMonthSchedule;
syncScheduleMonthPicker();
window.det607RefreshSelectedMonth = () => {
  renderCalendar();
  renderOpen();
  syncScheduleMonthPicker();
  window.det607RenderOrganizationDashboard?.();
};

async function openSuperAdminPlacement() {
  const profile = window.det607CurrentProfile;
  if (profile?.admin_level !== 'SUPER_ADMIN') return toast('Only the Super Admin can place cadets into open positions.');
  const openDetails = data.details.filter(detail => window.det607Period.inRange(detail.date) && !detail.blocked && (detail.cadets.some(name => !name) || !detail.poc));
  if (!openDetails.length) return toast('There are no unfilled positions in the published schedule.');
  const { data: cadets, error } = await supabaseClient.from('profiles').select('id,full_name,cadet_type,active').eq('active', true).order('full_name');
  if (error) return toast(error.message);
  const eligibleCadets = (cadets || []).filter(cadet => ['GMC', 'POC'].includes(cadet.cadet_type));
  if (!eligibleCadets.length) return toast('No eligible GMC or POC accounts are available for manual placement.');
  modal(`<p class="eyebrow">SUPER ADMIN PLACEMENT</p><h2>Place cadet in an open position</h2><p>GMC cadets fill GMC slots; POCs fill POC lead slots. Review the selected member’s assignment note before placing them.</p><div class="form-row"><label>Flag detail</label><select id="placement-detail">${openDetails.map(detail => `<option value="${detail.id}">${weekdayDetailDate(detail.date)} · ${detail.type} · ${detail.report}</option>`).join('')}</select></div><div class="form-row"><label>Cadet</label><select id="placement-cadet">${eligibleCadets.map(cadet => `<option value="${cadet.id}">${escapeRosterText(cadet.full_name)} (${escapeRosterText(cadet.cadet_type)})</option>`).join('')}</select></div><div id="placement-note-review" class="assignment-note-review"></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="place-cadet" disabled>Place cadet</button></div>`);
  const placementButton = document.querySelector('#place-cadet');
  const noteReview = bindAssignmentNoteReview({ container: document.querySelector('#placement-note-review'), button: placementButton, getAssignments: () => { const cadet = eligibleCadets.find(item => item.id === document.querySelector('#placement-cadet').value); return cadet ? [{ id: cadet.id, name: cadet.full_name }] : []; } });
  document.querySelector('#placement-cadet').addEventListener('change', () => noteReview.refresh());
  noteReview.refresh();
  placementButton.onclick = async () => {
    if (!noteReview.canSubmit()) return toast('Review and acknowledge any availability note before placing this cadet.');
    const detailId = document.querySelector('#placement-detail').value;
    const cadetId = document.querySelector('#placement-cadet').value;
    const cadet = eligibleCadets.find(item => item.id === cadetId);
    const detail = data.details.find(item => item.id === detailId);
    await savePlacement(placementButton, noteReview, cadet, detail, 'super_admin_assign_detail', 'placed');
  };
}

document.querySelector('#assign-cadet').onclick = openSuperAdminPlacement;

// On phones, navigation stays in a familiar slide-out drawer instead of
// taking up the top of the portal as a horizontal list.
const mobileMenuToggle = document.querySelector('#mobile-menu-toggle');
const mobileMenuBackdrop = document.querySelector('#mobile-nav-backdrop');
const setMobileMenuOpen = open => {
  document.body.classList.toggle('mobile-nav-open', open);
  mobileMenuToggle?.setAttribute('aria-expanded', String(open));
};
mobileMenuToggle?.addEventListener('click', () => setMobileMenuOpen(!document.body.classList.contains('mobile-nav-open')));
mobileMenuBackdrop?.addEventListener('click', () => setMobileMenuOpen(false));
document.querySelectorAll('.sidebar .nav').forEach(button => button.addEventListener('click', () => setMobileMenuOpen(false)));
document.addEventListener('keydown', event => { if (event.key === 'Escape') setMobileMenuOpen(false); });

async function openScheduleException(){
  if(!['ADMIN','SUPER_ADMIN'].includes(window.det607CurrentProfile?.admin_level))return toast('Administrator access is required.');
  const details=data.details.filter(detail=>window.det607Period.inRange(detail.date)&&!detail.blocked);
  if(!details.length)return toast('Publish this month first, then select the weekday detail that needs a time exception.');
  modal(`<p class="eyebrow">SCHEDULE EXCEPTION</p><h2>Edit a selected flag-detail date</h2><p>Choose the exact weekday and detail. This changes only that shift; the standard monthly times remain unchanged.</p><div class="form-row"><label>Scheduled detail</label><select id="exception-detail">${details.map(detail=>`<option value="${detail.id}">${fmtDate(detail.date)} · ${detail.type} · report ${detail.report}</option>`).join('')}</select></div><div class="form-row"><label>Report time</label><input id="exception-report" type="time" value="${details[0].reportInput || details[0].report}"></div><div class="form-row"><label>Ceremony time</label><input id="exception-ceremony" type="time" value="${details[0].timeInput || details[0].time}"></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="save-exception">Save exception</button></div>`);
  const picker=document.querySelector('#exception-detail');
  picker.onchange=()=>{const detail=details.find(item=>item.id===picker.value);document.querySelector('#exception-report').value=detail.reportInput || detail.report;document.querySelector('#exception-ceremony').value=detail.timeInput || detail.time;};
  document.querySelector('#save-exception').onclick=async()=>{const detail=details.find(item=>item.id===picker.value),report=document.querySelector('#exception-report').value,ceremony=document.querySelector('#exception-ceremony').value;if(!report||!ceremony)return toast('Enter both the report and ceremony times.');const button=document.querySelector('#save-exception');button.disabled=true;button.textContent='Saving…';const {data:recipients,error}=await supabaseClient.rpc('admin_update_detail_times',{target_detail_id:detail.id,new_report_time:report,new_ceremony_time:ceremony});if(error){button.disabled=false;button.textContent='Save exception';return toast(error.message);}for(const recipientId of recipients||[])await deliverNotification({recipientId,eventType:'DETAIL_TIME_UPDATED',entityType:'DETAIL',entityId:detail.id,subject:`DET 607 Flag Detail time updated — ${detail.type}, ${emailDetailDate(detail.date)}`,html:`<p>Your ${detail.type} on <strong>${emailDetailDate(detail.date)}</strong> now reports at ${militaryTime(report)}; ceremony is ${militaryTime(ceremony)}.</p>`});close();const {data:{session}}=await supabaseClient.auth.getSession();await applySession(session);toast('Time exception saved.');};
}

document.querySelector('#create-detail').onclick = openScheduleException;

async function blockScheduleDate(initialDate = '') {
  if (window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') return toast('Only the Super Admin can block a schedule date.');
  const selectedMonth = scheduleMonthValue(), firstDay = `${selectedMonth}-01`, lastDay = new Date(year, month + 1, 0).getDate();
  const available = data.details.filter(detail => window.det607Period.inRange(detail.date) && !detail.blocked).map(detail => detail.date);
  const fallback = available.find(date => new Date(`${date}T12:00`) >= new Date(new Date().setHours(0,0,0,0))) || available[0] || `${selectedMonth}-${String(Math.min(1 + ((8 - new Date(`${firstDay}T12:00`).getDay()) % 7), lastDay)).padStart(2, '0')}`;
  modal(`<p class="eyebrow">SCHEDULE AVAILABILITY</p><h2>Block a date</h2><p>Choose a weekday in ${new Date(`${firstDay}T12:00`).toLocaleDateString('en-US',{month:'long',year:'numeric'})}. The reason will be displayed to cadets, and this date cannot be selected for a flag detail.</p><div class="form-row"><label>Date</label><input id="block-input" type="date" min="${firstDay}" max="${selectedMonth}-${String(lastDay).padStart(2, '0')}" value="${initialDate || fallback}"></div><div class="form-row"><label>Reason</label><input id="block-reason" placeholder="Holiday, closure, training event, or other reason" required></div><div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Cancel</button><button class="primary" id="confirm-block-date">Confirm block</button></div>`);
  updateDateHints();
  document.querySelector('#confirm-block-date').onclick = async () => {
    const date = document.querySelector('#block-input').value;
    const reason = document.querySelector('#block-reason').value.trim();
    if (!window.det607Period.inRange(date)) return toast('Choose a date within the displayed month.');
    if (!date || !reason) return toast('Enter both a date and reason.');
    const button = document.querySelector('#confirm-block-date'); button.disabled = true; button.textContent = 'Blocking…';
    const day = new Date(`${date}T12:00`).getDay();
    if (day === 0 || day === 5 || day === 6) { button.disabled = false; button.textContent = 'Confirm block'; return toast('Flag detail is scheduled Monday through Thursday only.'); }
    // Update the portal at once. The server confirmation is handled in the
    // background; if it fails, this small local change is safely reversed.
    const previousDetails = data.details.filter(detail => detail.date === date).map(detail => ({ detail, blocked: detail.blocked, blockedReason: detail.blockedReason, status: detail.status }));
    const previousBlockedReason = data.blocked[date];
    data.details.forEach(detail => {
      if (detail.date === date) {
        detail.blocked = true;
        detail.blockedReason = reason;
        detail.status = 'blocked';
      }
    });
    data.blocked[date] = reason;
    close();
    renderCalendar();
    renderOpen();
    toast('Blocking date… the schedule has been updated.');
    void (async () => {
      const { data: response, error } = await supabaseClient.rpc('super_admin_block_schedule_date', { target_date: date, block_reason: reason });
      if (error) {
        previousDetails.forEach(({ detail, blocked, blockedReason, status }) => {
          detail.blocked = blocked;
          detail.blockedReason = blockedReason;
          detail.status = status;
        });
        if (previousBlockedReason === undefined) delete data.blocked[date];
        else data.blocked[date] = previousBlockedReason;
        renderCalendar();
        renderOpen();
        return toast(`Date could not be blocked: ${error.message}`);
      }
      const result = Array.isArray(response) ? response[0] : response;
      toast(`Date blocked. ${result?.removed_assignments || 0} assignment${result?.removed_assignments === 1 ? '' : 's'} removed.`);
      for (const recipientId of result?.recipient_ids || []) {
        try {
          await deliverNotification({ recipientId, eventType: 'DETAIL_BLOCKED', entityType: 'DATE', entityId: result.event_id, subject: `DET 607 Flag Detail cancelled — ${emailDetailDate(date)}`, html: `<h2>Flag detail cancelled</h2><p>Your Reveille or Retreat assignment on <strong>${emailDetailDate(date)}</strong> has been removed.</p><p><strong>Reason:</strong> ${escapeRosterText(reason)}</p><p>Sign in to review the published schedule and select another eligible open position if needed.</p>` });
        } catch (notificationError) {
          console.error('Could not send a block cancellation email.', notificationError);
        }
      }
      try {
        const { data: { session } } = await supabaseClient.auth.getSession();
        await applySession(session);
      } catch (reloadError) {
        console.error('Could not reload the roster after blocking a date.', reloadError);
      }
    })();
  };
}

window.unblockScheduleDate = async date => {
  if (window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') return toast('Only the Super Admin can unblock a schedule date.');
  if (!confirm(`Unblock ${fmtDate(date)}? Cadets and POCs will be able to select any open positions on this date again.`)) return;
  const { error } = await supabaseClient.rpc('super_admin_unblock_schedule_date', { target_date: date });
  if (error) return toast(error.message);
  close();
  // Reset the local calendar immediately so the former gray blocked card cannot
  // linger while the fresh roster is loading. The server still enforces that
  // only a published, unblocked detail can be claimed.
  data.details.forEach(detail => {
    if (detail.date === date) {
      detail.blocked = false;
      detail.blockedReason = null;
      detail.status = 'open';
    }
  });
  delete data.blocked[date];
  renderCalendar();
  renderOpen();
  try {
    const { data: { session } } = await supabaseClient.auth.getSession();
    await applySession(session);
  } catch (reloadError) {
    console.error('Could not reload the roster after unblocking a date.', reloadError);
  }
  toast('Date unblocked. Reveille and Retreat are open for eligible cadets to sign up again.');
};

document.querySelector('#block-date').onclick = blockScheduleDate;
