// Public instructions only. Portal permissions and data access stay with each destination.
(() => {
  const nav = document.getElementById('resources-nav');
  const root = document.getElementById('resources');
  if (!nav || !root) return;
  const chapters = [
    ['Getting started', [
      ['Run the daily duty check','dashboard',false,
        'Start on Overview. Verify today’s date and check both Reveille and Retreat. Open each roster and read any Attention note before briefing the lead.',
        'Check Requests and Open details for gaps. Coordinate with the Super Admin for manual placement. Confirm changes on the roster before relying on email.',
        'After each ceremony, reconcile Attendance with the lead. Resolve unconfirmed entries and review any no-show drafts. Check Counseling for unsigned or outstanding cases.'],
      ['Understand access and classifications','roster',false,
        'In Cadet directory, check classification and access separately. GMC fills GMC slots. POC fills lead slots. Cadre does not self-select shifts.',
        'Admin can manage roster details, review requests and confirm attendance. Super Admin also manages access, publication, manual placement, waivers and reports.',
        'Use the lowest access needed. Have another authorized Super Admin handle changes to your own access. Never share a login.'],
      ['Read Overview and choose a month','dashboard',false,
        'Use the month arrows for routine work. Open Date options to change semester or apply a shorter range. Back to active returns to the active period.',
        'Check the displayed dates before comparing numbers. A detail is one ceremony. Each has three GMC positions and one POC position. Two active ceremonies give eight positions.',
        'Compare upcoming vacancies with future details only. Past details, blocked days and personal assignments have different totals.'],
      ['Set up the next semester','dashboard',true,
        'Expand Manage semesters and choose Add semester. Enter the name and inclusive start and end dates. Check the dates against adjacent terms before creating it.',
        'Creating a semester leaves the current one active. When the new term begins, select it and choose Activate semester. Check the month on Overview.',
        'Browsing another semester only changes your view. No-show stages use the semester of the missed detail.'],
      ['Update contacts and branding','dashboard',false,
        'Expand Important information and choose Edit information. Verify the duty contacts and instructions before saving.',
        'Only a Super Admin can use Update logo. Check the result on a phone and desktop.']
    ]],
    ['Accounts and access', [
      ['Invite a cadet or resolve a pending invite','roster',false,
        'Search by email first to avoid duplicates. Choose Invite cadet and verify the address, classification and access before sending.',
        'The cadet opens the latest invitation, sets a password and completes the profile. Refresh the directory and check for Active.',
        'If still pending, verify the address and profile completion. Use the three-dot menu to Resend invite if needed. Ask a Super Admin to check Email usage before sending again.'],
      ['Edit a profile or transfer duties','roster',false,
        'Find the member, open the three-dot menu and choose Edit details. Verify name, phone, school, class and flight. Choose Save account and reopen to check.',
        'For a leadership change, a Super Admin updates access separately from classification. Verify the replacement can sign in before removing outgoing privileges.',
        'Review future assignments before deactivation. Removing someone from the active roster and permanently deleting their account are different actions.'],
      ['Recover a password without email','roster',true,
        'For an active member with a completed profile, check photo ID in person. Open their three-dot menu and select Generate recovery code. Confirm the check and enter your own password.',
        'Give the 10 digits directly to the member. On the login page they choose Use recovery code, enter the roster email and code, then set their own password and sign in again.',
        'The code expires in 10 minutes, after five incorrect attempts or when replaced. Do not save or forward it. Super Admins must use Forgot password.'],
      ['Troubleshoot sign-in or password emails','roster',false,
        'Confirm the exact roster address, Active status and completed setup. Pending members should finish their invitation first.',
        'Use Forgot password on the sign-in page. Check spam and use the latest message. Never request a password or a screenshot of a reset link.',
        'If mail is delayed, ask a Super Admin to check the queue or assist with in-person recovery for an eligible member.']
    ]],
    ['Monthly operations', [
      ['Prepare a private draft and publish','schedule',true,
        'Choose Plan schedule at the top of the portal. Select the month and Open draft. Opening a new month saves a private draft. Cadets cannot sign up yet.',
        'Open each affected day. Block closures, verify report and ceremony times, and add instructions such as half-staff to the correct ceremony. Choose Save day after each change.',
        'Close draft to come back later. When ready, choose Review draft and reconcile active details, blocked dates, notes and positions with the unit calendar.',
        'Choose Publish schedule only when ready for signups. Verify Monthly schedule and Open details. Check Email usage separately because delivery can be queued.'],
      ['Correct a published month or reset it','schedule',true,
        'Select the intended month and day. For one correction use Block date, Unblock date, Edit times or Edit attention note as appropriate. Check for affected assignees and verify the result.',
        'Reset selected month can clear selections. For a full restart, export the assignment register first, confirm authorization and read the affected month in the warning.',
        'After a reset, verify the month before planning and publishing again. Never reset a month just to change your view.'],
      ['Record or review availability notes','assignment-notes',true,
        'A member chooses Report availability note or Update availability note and describes recurring conflicts, including the relevant day and ceremony. No calendar selection is needed.',
        'Notes carry forward until changed or deleted. Members can edit twice per calendar month. In Assignment notes, choose Edit note or Delete note and confirm. Super Admin corrections do not use a member edit. Read the member’s note before placement and clarify uncertain conflicts directly.',
        'These notes guide manual assignments. They do not block scheduling, change an existing duty or replace a coverage request.'],
      ['Fill vacancies and check assignment notes','open',true,
        'Check Assignment notes for conflicts. These are scheduling guidance. They do not automatically prevent assignment.',
        'Open the detail roster, choose a member for the matching position and read any displayed note. Check their workload and existing duty that day.',
        'Choose Assign selected. Verify the saved indication and reopen the roster before retrying. Confirm the vacancy count changed.'],
      ['Help a cadet select or download shifts','open',false,
        'Open details shows vacancies for the chosen period. Review the roster, report time and Attention instructions before selecting a shift.',
        'Check My schedule for confirmed duties, including assignments made by leadership. A full detail may disappear from the vacancies list.',
        'Choose Calendar (.ics) or Excel (.csv) in My schedule. Downloads are snapshots. Check the portal again after any changes.'],
      ['Handle coverage and swap requests','requests',false,
        'Coverage transfers one duty. A swap exchanges two duties. Request at least 24 hours ahead and check classification, same-day conflicts and the replacement shift.',
        'The original member remains responsible while a request is pending. Verify acceptance and the updated roster for each affected detail.',
        'Admins can review both groups. Only a Super Admin can assign coverage from the placement queue. Check outstanding requests after a change.']
    ]],
    ['Attendance and counseling', [
      ['Confirm attendance or enter a late no-show','attendance',false,
        'Find the original date, ceremony and member. Self check-in opens one hour before report time. A missing check-in alone does not establish an absence.',
        'Choose Confirm and record the verified outcome even if the member had no phone. A POC with User access cannot confirm their own attendance.',
        'For a no-show, verify the date and semester before reviewing the notice. If entering it later, select the month of the missed duty. Check for an existing case first.'],
      ['Review, edit and send a counseling notice','counseling',false,
        'Open the draft or use Generate no-show counseling for an existing absence. Use Open counseling case for other issues. Refer cases involving a POC to a Super Admin.',
        'Check the member, missed dates and unwaived absences for that semester. Stage 1 is a documented verbal warning. Stage 2 is the first written counseling. Stage 3 is the second written counseling and cadre referral.',
        'Edit the draft and verify the corrective actions. Review the final notice before choosing Send to cadet. For Stage 3 direct the cadet to the POC in charge or Wing Chief of Staff to see cadre.',
        'The cadet acknowledges receipt and may add an explanation. Follow up on unsigned notices and complete the review when appropriate.'],
      ['Grant a no-show waiver','counseling',true,
        'Open the case and verify the attendance record, semester and authorized reason. Correct an inaccurate attendance record separately.',
        'Choose Grant no-show waiver, document the reason and confirm. Check the unwaived count and review any later cases before issuing another notice.']
    ]],
    ['Reports and troubleshooting', [
      ['Generate Excel reports and monthly metrics','reports',true,
        'Choose Use schedule dates for the displayed range or Full semester for a term review. Verify dates, classification, account status and other filters.',
        'Expand Monthly metrics to review percentages. Select the reports needed, such as members without shifts, workload, open positions or attendance. Refresh counts and Generate Excel workbook.',
        'Compare identical dates and filters with Overview. Separate assignments from open positions and completed attendance. Store exports only in approved locations.'],
      ['Investigate missing email and reminders','email-usage',true,
        'Choose Refresh. Compare used or reserved, waiting, accepted and failed counts. Accepted means the provider accepted the message. Check spam and the roster address too.',
        'Routine mail pauses at 74 attempts to preserve capacity for urgent mail and reminders. Daily limits reset at midnight UTC. Cadets can still sign up.',
        'For 24-hour or 1-hour reminders verify the assignment and report time first. Check queue activity before resending anything.'],
      ['Trace a change or report a problem','audit',true,
        'Open Audit log, refresh and filter by activity or search for the member. Compare the actor, timestamp and action with the current roster or detail.',
        'For unresolved issues, record the page, date, time, role and exact error. Redact personal data. Never send credentials, recovery links or private counseling text.'],
      ['Transfer service ownership safely','dashboard',true,
        'Confirm incoming leadership has approved access to the detachment mailbox, GitHub repository, Cloudflare site and DNS, Supabase project and Resend sending domain.',
        'Verify separate logins, multi-factor authentication, recovery contacts and billing ownership with the outgoing lead. Portal access does not transfer these services.',
        'Verify a live sign-in and mail queue health before retiring old access. Review the audit log and document unresolved issues in the approved handover record.']
    ]]
  ];

  const tasks = [
    'Verify incoming access and recovery contacts.',
    'Confirm the active semester, next draft and blocked dates.',
    'Review roster changes, pending invites and duty contacts.',
    'Hand over vacancies, requests and unresolved attendance.',
    'Review unsigned counseling and outstanding actions privately.',
    'Check email health, reports and service ownership with the Super Admin.',
    'Verify the incoming login before retiring outgoing access.'
  ];
  const allowed = p => p?.active && ['ADMIN','SUPER_ADMIN'].includes(p.admin_level);
  document.addEventListener('det607:profile', ({detail}) => {
    const profile = detail.profile;
    root.replaceChildren();
    nav.hidden = !allowed(profile);
    if (nav.hidden) {
      if (root.classList.contains('active-view')) showView('dashboard');
      return;
    }
    const key = 'det607.handover.v1.' + profile.id;
    root.innerHTML = `
      <div class="rc-bar"><label>Find a guide<input type="search" placeholder="Search for drafts, invites, waivers…" /></label>
      <button class="secondary" data-print>Print matching guides / PDF</button></div>
      <details class="rc-list"><summary>Leadership handover <span></span></summary>
      <p>Check off each item with the incoming lead. Progress is saved on this browser for your account.</p>
      ${tasks.map(t => '<label><input type="checkbox"> '+t+'</label>').join('')}
      <button class="text-button" data-reset>Reset checklist</button></details>
      <p class="rc-count" role="status"></p>
      <div class="rc-grid">${chapters.map(([name, guides]) => `<section><h2>${name}</h2>
      ${guides.map(([title,page,restricted,...steps]) => `<details><summary>${title}${restricted?'<small>Super Admin</small>':''}</summary>
      <ol>${steps.map(s=>'<li>'+s+'</li>').join('')}</ol>
      ${!restricted || profile.admin_level==='SUPER_ADMIN' ? '<button class="text-button" data-go="'+page+'">Open '+document.querySelector('.nav[data-view="'+page+'"]').firstChild.textContent.trim()+' →</button>':''}
      </details>`).join('')}</section>`).join('')}</div>`;
    const boxes = [...root.querySelectorAll('[type=checkbox]')];
    const checklist = root.querySelector('.rc-list');
    function progress() {
      checklist.querySelector('span').textContent = boxes.filter(b=>b.checked).length+' / '+tasks.length;
      try {
        localStorage.setItem(key, JSON.stringify(boxes.map(b=>b.checked)));
      } catch { checklist.querySelector('p').textContent='Browser storage unavailable. Print a copy to keep your progress.'; }
    }
    try {
      const values=JSON.parse(localStorage.getItem(key)||'[]');
      boxes.forEach((b,i)=>b.checked=values[i]===true);
    } catch { /* Keep the checklist usable without storage. */ }
    progress();
    checklist.onchange=()=>progress();
    root.querySelector('[data-reset]').onclick=()=>{
      if(confirm('Clear your handover checklist on this browser?')){
        boxes.forEach(b=>b.checked=false);
        progress();
      }
    };
    root.querySelectorAll('[data-go]').forEach(button=>button.onclick=()=>{
      const target=document.querySelector('.nav[data-view="'+button.dataset.go+'"]');
      if(!target.hidden) target.click();
    });
    const search=root.querySelector('[type=search]');
    const entries=[...root.querySelectorAll('.rc-grid details')];
    search.oninput=()=>{
      const terms=search.value.toLowerCase().trim().split(/\s+/);
      let count=0;
      entries.forEach(entry=>{
        const text=(entry.parentElement.firstChild.textContent+' '+entry.textContent).toLowerCase();
        entry.hidden=!terms.every(t=>text.includes(t));
        if(!entry.hidden) count++;
      });
      root.querySelectorAll('.rc-grid section').forEach(s=>s.hidden=!s.querySelector('details:not([hidden])'));
      root.querySelector('.rc-count').textContent=count ? count+' of '+entries.length+' guides · Select a topic for steps.' : 'No matches. Try a shorter search or clear the search field.';
    };
    search.oninput();
    root.querySelector('[data-print]').onclick=()=>{
      const all=[checklist,...entries];
      const opened=all.map(e=>e.open);
      all.forEach(e=>e.open=true);
      document.body.classList.add('rc-print');
      try { window.print(); }
      finally {
        document.body.classList.remove('rc-print');
        all.forEach((e,i)=>e.open=opened[i]);
      }
    };
  });
})();
