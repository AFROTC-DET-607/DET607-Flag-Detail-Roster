// Live counseling workflow. This replaces the old in-memory counseling demo once a user is signed in.
(() => {
  const state = { profile: null, cases: [], assignments: [], semesters: [], activeSemester: null, loading: false };
  const $ = selector => document.querySelector(selector);
  const escapeHtml = value => String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
  function noticeMarkup(item) {
    return '<div class="counseling-template" style="overflow-wrap:anywhere">' + escapeHtml(item.drafted_text || item.facts) + '</div>';
  }

  const isStaff = () => {
    const profile = state.profile;
    return profile && (profile.cadet_type === 'POC' || ['ADMIN', 'SUPER_ADMIN'].includes(profile.admin_level));
  };
  const canReview = () => ['ADMIN', 'SUPER_ADMIN'].includes(state.profile?.admin_level);
  const isSuperAdmin = () => state.profile?.admin_level === 'SUPER_ADMIN';
  const formatStatus = value => ({
    AWAITING_CADET_SIGNATURE: 'Awaiting your signature',
    SIGNED_AWAITING_REVIEW: 'Signed — awaiting review',
    DISPUTED_AWAITING_REVIEW: 'Signed — disputed',
    COMPLETED: 'Completed',
    VOIDED: 'Voided',
    DRAFT: 'Draft'
  })[value] || String(value || 'DRAFT').replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, letter => letter.toUpperCase());
  const assignmentLabel = assignment => assignment ? `${portalDate(assignment.detail_date,'year')} · ${assignment.detail_type === 'REVEILLE' ? 'Reveille' : 'Retreat'}` : 'Assignment unavailable';
  const assignmentFor = id => state.assignments.find(item => item.id === id);
  const cadetName = caseItem => assignmentFor(caseItem.assignment_id)?.profiles?.full_name || 'Cadet';
  const counselingEmail = caseItem => ({
    subject: 'DET 607 Counseling Awaiting Your Signature',
    html: `<h2>Counseling awaiting your signature</h2><p>You have a counseling record that requires your attention and signature.</p><p>Please sign in to DET 607 Flag Detail Management to review and sign it.</p><p><a href="https://det607flagdetail.com/?counseling=${encodeURIComponent(caseItem.id)}">Review and sign counseling</a></p><p>This email does not include counseling details to protect your privacy.</p>`
  });
  function showToast(message) { window.toast ? window.toast(message) : alert(message); }
  function openModal(html) { $('#modal-content').innerHTML = html; $('#modal').classList.add('show'); $('#modal-content').scrollTop = 0; $('#modal-content').parentElement.scrollTop = 0; }
  function closeModal() { $('#modal').classList.remove('show'); }

  async function notificationFailure(error, data) {
    if (data?.error) return data.error;
    try {
      const response = error?.context?.clone ? error.context.clone() : error?.context;
      const body = await response?.json?.();
      if (body?.error) return body.error;
    } catch (_) {
      // The provider response may not be JSON; keep the safe fallback below.
    }
    return error?.message || 'Email service did not confirm delivery.';
  }

  async function sendSignatureEmail(caseItem) {
    const message = counselingEmail(caseItem);
    const { data, error } = await window.det607Supabase.functions.invoke('send-notification', {
      body: {
        recipientId: caseItem.cadet_id,
        subject: message.subject,
        html: message.html,
        eventType: 'COUNSELING_SIGNATURE_REQUEST',
        entityType: 'counseling_case',
        entityId: caseItem.id
      }
    });
    if (error) throw new Error(await notificationFailure(error, data));
    if (!data?.ok) throw new Error(data?.error || 'Email service did not confirm delivery.');
    const { error: sentAtError } = await window.det607Supabase.rpc('mark_counseling_email_sent', { target_case_id: caseItem.id });
    if (sentAtError) throw sentAtError;
  }

  async function loadAssignments() {
    const { data, error } = await window.det607Supabase.rpc('get_counseling_assignments');
    if (error) throw error;
    state.assignments = (data || []).map(item => ({
      id: item.assignment_id, cadet_id: item.cadet_id, position: item.assignment_position,
      profiles: { full_name: item.full_name, cadet_type: item.cadet_type },
      detail_date: item.detail_date, detail_type: item.detail_type
    }));
  }

  async function loadSemesters(refresh = true) {
    if (!window.det607Supabase || !state.profile) return;
    if (refresh) await window.det607Period.load(state.profile);
    state.semesters = window.det607Period.terms;
    state.activeSemester = state.semesters.find(item => item.active) || null;
    const panel = $('#counseling-semester-admin');
    if (panel) panel.hidden = !isSuperAdmin();
    const select = $('#active-counseling-semester');
    if (window.det607Period.failed) {
      $('#active-semester-summary').textContent = 'Semester settings unavailable. Refresh to retry.';
      select.replaceChildren();
      return;
    }
    if (select) {
      select.innerHTML = state.semesters.length
        ? state.semesters.map(item => `<option value="${item.id}" ${item.active ? 'selected' : ''}>${escapeHtml(item.label)} · ${portalDate(item.start_date,'year')} to ${portalDate(item.end_date,'year')}${item.active ? ' (active)' : ''}</option>`).join('')
        : '<option value="">No semester configured</option>';
    }
    const summary = $('#active-semester-summary');
    if (summary) summary.textContent = state.activeSemester
      ? `Active for DET 607 · ${state.activeSemester.label} · ${portalDate(state.activeSemester.start_date,'year')} to ${portalDate(state.activeSemester.end_date,'year')}`
      : 'Set up and activate a semester before generating progressive no-show counseling.';
  }

  async function loadCases() {
    if (!state.profile || !window.det607Supabase) return;
    state.loadFailed = false;
    state.loading = true;
    renderCases();
    try {
      await loadSemesters(false);
      await loadAssignments();
      const { data, error } = await window.det607Supabase
        .from('counseling_cases')
        .select('id,attendance_id,assignment_id,cadet_id,initiated_by,status,facts,reason,incident_description,expected_standards,corrective_action,drafted_text,sent_at,cadet_explanation,cadet_dispute,acknowledged,signed_name,signed_at,supervisor_remarks,void_reason,created_at,semester_id,stage,no_show_count,counseling_kind')
        .order('created_at', { ascending: false });
      if (error) throw error;
      state.cases = (data || []).filter(item => item.status !== 'DRAFT' || (isStaff() && item.cadet_id !== state.profile.id));
    } catch (error) {
      state.loadFailed = true;
      state.cases = [];
      $('#case-list').innerHTML = `<p class="muted">Counseling records could not load: ${escapeHtml(error.message)}</p>`;
    } finally {
      state.loading = false;
      renderCases();
      openCounselingFromLink();
    }
  }

  function openCounselingFromLink() {
    const params = new URLSearchParams(window.location.search);
    const caseId = params.get('counseling');
    if (!caseId || !state.cases.some(item => item.id === caseId)) return;
    window.showView?.('counseling');
    params.delete('counseling');
    const query = params.toString();
    window.history.replaceState({}, document.title, `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
    openCase(caseId);
  }

  function renderCases() {
    const list = $('#case-list');
    if (!list || !state.profile) return;
    const count = $('#case-count');
    if (count) count.textContent = String(state.cases.length);
    window.det607OverviewCases = state.loading ? undefined : state.loadFailed ? null :
      state.cases.map(item => ({
        date: assignmentFor(item.assignment_id)?.detail_date || easternDateKey(new Date(item.created_at)),
        status: item.status, name: cadetName(item), open: () => openCase(item.id)
      }));
    window.det607RenderOrganizationDashboard?.();
    if (state.loadFailed) return;
    const newCase = $('#new-case');
    if (newCase) newCase.hidden = !isStaff();
    const generatedCase = $('#generate-no-show-case');
    if (generatedCase) generatedCase.hidden = !isStaff();
    if (state.loading) { list.innerHTML = '<p class="muted">Loading counseling records…</p>'; return; }
    if (!state.cases.length) { list.innerHTML = '<p class="muted">No counseling records are available for your account.</p>'; return; }
    list.innerHTML = state.cases.map(item => {
      const assignment = assignmentFor(item.assignment_id);
      const tags = [item.stage ? 'Stage ' + item.stage : '', item.reason, item.cadet_dispute ? 'Disputed' : '', item.signed_at ? 'Cadet signed' : ''].filter(Boolean);
      return `<article class="case-card"><div class="date-pill">CASE<small>${escapeHtml(formatStatus(item.status))}</small></div><div class="card-main"><h3>${escapeHtml(cadetName(item))} · ${escapeHtml(assignmentLabel(assignment))}</h3><p>${item.stage ? 'Open to read the Stage ' + item.stage + ' counseling notice.' : item.counseling_kind === 'MANUAL_NOTICE' ? 'Open to read the counseling notice.' : escapeHtml(item.facts)}</p><div class="tags">${tags.map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join('')}</div></div><div class="card-actions"><button class="secondary" data-live-case="${item.id}">Open</button></div></article>`;
    }).join('');
    list.querySelectorAll('[data-live-case]').forEach(button => button.addEventListener('click', () => openCase(button.dataset.liveCase)));
  }

  function newCaseForm() {
    if (!isStaff()) return showToast('Only POCs, admins, and super admins can initiate counseling.');
    const pocOnly = state.profile?.cadet_type === 'POC' && !['ADMIN', 'SUPER_ADMIN'].includes(state.profile?.admin_level);
    const eligibleAssignments = state.assignments.filter(assignment => {
      if (assignment.cadet_id === state.profile.id) return false;
      if (pocOnly && assignment.profiles?.cadet_type !== 'GMC') return false;
      if (assignment.profiles?.cadet_type === 'POC' && !isSuperAdmin()) return false;
      return true;
    });
    const options = eligibleAssignments.map(assignment => `<option value="${assignment.id}">${escapeHtml(assignment.profiles?.full_name || 'Cadet')} — ${escapeHtml(assignmentLabel(assignment))}</option>`).join('');
    if (!options) return showToast('There are no active assignments available for counseling.');
    openModal(`<p class="eyebrow">COUNSELING</p><h2>Initiate counseling</h2><p>Choose an actual flag-detail assignment. Start with objective facts; the cadet will be able to review and sign after you send it.</p><div class="form-row"><label>Assigned cadet and detail</label><select id="counseling-assignment">${options}</select></div><div class="form-row"><label>Reason</label><input id="counseling-reason" placeholder="e.g., Attendance accountability"></div><div class="form-row"><label>Objective facts</label><textarea id="counseling-facts" placeholder="What happened, when, and any follow-up already taken."></textarea></div><div class="form-row"><label>Expected standard</label><textarea id="counseling-standard" placeholder="Expected reporting, attendance, or accountability standard."></textarea></div><div class="form-row"><label>Corrective action</label><textarea id="counseling-action" placeholder="Required corrective action or follow-up."></textarea></div><div class="modal-actions"><button class="secondary" id="save-counseling-draft">Save draft</button><button class="primary" id="send-counseling">Review notice</button></div>`);
    $('#counseling-assignment').onchange = () => {
      const selected = assignmentFor($('#counseling-assignment').value);
      if (selected?.profiles?.cadet_type === 'POC') {
        $('#counseling-reason').value = 'POC leadership accountability';
        $('#counseling-standard').value = 'POC leadership requires dependable execution of assigned duties, timely communication, and personal accountability for the standard expected of the cadets they lead.';
        $('#counseling-action').value = 'Meet with the Wing Chief of Staff for corrective guidance, document the corrective steps, and demonstrate reliable performance on all remaining leadership duties.';
      }
    };
    $('#save-counseling-draft').onclick = () => saveNewCase(false);
    $('#send-counseling').onclick = () => saveNewCase(true);
  }

  async function noShowCounselingForm() {
    if (!isStaff()) return showToast('Only POCs and administrators can generate counseling.');
    if (!state.activeSemester) return showToast('The Super Admin must create and activate the current semester first.');
    const { data, error } = await window.det607Supabase.from('attendance')
      .select('assignment_id').eq('status', 'NO_SHOW').not('confirmed_at', 'is', null);
    if (error) return showToast(`Confirmed no-shows could not load: ${error.message}`);
    const ids = new Set((data || []).map(item => item.assignment_id));
    const pocOnly = state.profile?.cadet_type === 'POC' && !canReview();
    const options = state.assignments.filter(item => ids.has(item.id)
      && item.detail_date >= state.activeSemester.start_date && item.detail_date <= state.activeSemester.end_date
      && (!pocOnly || item.profiles?.cadet_type === 'GMC')
      && (item.profiles?.cadet_type !== 'POC' || isSuperAdmin()))
      .map(item => `<option value="${item.id}">${escapeHtml(item.profiles?.full_name || 'Member')} — ${escapeHtml(assignmentLabel(item))}</option>`).join('');
    if (!options) return showToast(`No eligible confirmed no-shows were found in ${state.activeSemester.label}.`);
    openModal(`<p class="eyebrow">${escapeHtml(state.activeSemester.label.toUpperCase())}</p><h2>Generate no-show counseling</h2><p>The system counts confirmed, unwaived no-shows inside the active semester and selects the matching stage. POC recipients require Super Admin approval.</p><div class="form-row"><label>Confirmed no-show</label><select id="no-show-assignment">${options}</select></div><div class="modal-actions"><button class="secondary" id="cancel-no-show">Cancel</button><button class="primary" id="create-no-show-counseling">Preview counseling</button></div>`);
    $('#cancel-no-show').onclick = closeModal;
    $('#create-no-show-counseling').onclick = async () => {
      const button = $('#create-no-show-counseling'); button.disabled = true; button.textContent = 'Loading preview…';
      await generateNoShowCounseling($('#no-show-assignment').value);
    };
  }

  function previewNotice(item, submit, back) {
    const assignment = assignmentFor(item.assignment_id);
    const semester = state.semesters.find(t => t.id === item.semester_id);
    const title = item.stage ? 'Stage ' + item.stage + ' · ' + (semester?.label || 'No-show') : 'Manual counseling';
    openModal(`<div class="notice-toolbar"><button type="button" class="secondary" data-dismiss-portal-modal>Close</button></div>
      <p class="eyebrow">${escapeHtml(title)}</p><h2>Review before sending</h2>
      <p><strong>${escapeHtml(cadetName(item))}</strong> · ${escapeHtml(assignmentLabel(assignment))}</p>
      <p>${escapeHtml(item.reason || '')}</p>
      <p class="muted">Edit the notice below. The cadet will see this wording only after you send it. Closing discards unsent edits.</p>
      <div class="form-row"><label for="notice-editor">Counseling notice</label>
      <textarea id="notice-editor" maxlength="16000" style="width:100%;min-height:36vh;line-height:1.55;resize:vertical"></textarea></div>
      <p id="notice-error" role="alert"></p>
      <div class="modal-actions"><button type="button" class="secondary" id="cancel-notice">${back ? 'Back' : 'Cancel'}</button>
      <button type="button" class="primary" id="issue-notice">Send to cadet</button></div>`);
    const editor = $('#notice-editor'), button = $('#issue-notice'), cancel = $('#cancel-notice'), message = $('#notice-error');
    editor.value = item.drafted_text;
    cancel.onclick = back || closeModal;
    button.onclick = async () => {
      const text = editor.value;
      if (button.disabled) return;
      if (!text.trim() || text.length > 16000) return message.textContent = 'Enter a notice of up to 16,000 characters.';
      if (!confirm('Send this exact notice to ' + cadetName(item) + ' for acknowledgment?')) return;
      button.disabled = cancel.disabled = editor.readOnly = true;
      button.textContent = 'Sending…';
      let created;
      try {
        const {data,error} = await submit(text);
        if (error) throw error;
        created = Array.isArray(data) ? data[0] : data;
        if (!created?.id || created.status !== 'AWAITING_CADET_SIGNATURE' || created.drafted_text !== text)
          throw new Error('The saved notice could not be verified. Refresh the case list before retrying.');
      } catch (error) {
        message.textContent = error.message;
        button.disabled = cancel.disabled = editor.readOnly = false;
        button.textContent = 'Send to cadet';
        return;
      }
      if ($('#issue-notice') === button) closeModal();
      try {
        await sendSignatureEmail(created);
        showToast('Counseling sent for acknowledgment.');
      } catch (error) {
        showToast('Notice saved and awaiting signature. Check email delivery before resending. ' + error.message);
      }
      await loadCases();
    };
  }

  async function generateNoShowCounseling(assignmentId) {
    const request = {target_assignment_id: assignmentId};
    const { data, error } = await window.det607Supabase.rpc('review_no_show_counseling', request);
    const button = $('#create-no-show-counseling');
    if (button) { button.disabled = false; button.textContent = 'Preview counseling'; }
    if (error) return showToast(error.message);
    const item = Array.isArray(data) ? data[0] : data;
    if (!item) return showToast('No notice was returned. Refresh and retry.');
    if (item.status !== 'DRAFT') {
      await loadCases();
      openCase(item.id);
      return showToast('This case already exists. No new notice was sent.');
    }
    previewNotice(item, text => window.det607Supabase.rpc('review_no_show_counseling', {
      ...request, reviewed_notice: text, expected_draft: item.id || null,
      expected_template: [item.semester_id,item.no_show_count,item.drafted_text].join(':')
    }));
  }

  function createSemesterForm() {
    if (!isSuperAdmin()) return;
    openModal(`<p class="eyebrow">SUPER ADMIN · WING CHIEF OF STAFF</p><h2>Add semester</h2><p>Save a future semester without changing the active one. Choose Activate semester on Overview when ready.</p><div class="form-row"><label>Semester name</label><input id="semester-label" placeholder="Spring 2027" maxlength="80"></div><div class="form-row"><label>Start date</label><input id="semester-start" type="date"></div><div class="form-row"><label>End date</label><input id="semester-end" type="date"></div><div class="modal-actions"><button class="secondary" id="cancel-semester">Cancel</button><button class="primary" id="save-semester">Create semester</button></div>`);
    updateDateHints();
    $('#cancel-semester').onclick = closeModal;
    $('#save-semester').onclick = async () => {
      if (window.det607Period.failed) return showToast('Refresh semester settings before creating a semester.');
      const start = $('#semester-start').value, end = $('#semester-end').value;
      if ($('#semester-label').value.trim().length < 3 || !start || !end || end < start) return showToast('Enter a name and valid semester dates.');
      if (state.semesters.some(t => start <= t.end_date && end >= t.start_date)) return showToast('Those dates overlap an existing semester.');
      const button = $('#save-semester'); button.disabled = true; button.textContent = 'Saving…';
      const { data, error } = await window.det607Supabase.rpc('create_counseling_semester', {
        new_label: $('#semester-label').value.trim(), new_start_date: $('#semester-start').value, new_end_date: $('#semester-end').value
      });
      if (error) { button.disabled = false; button.textContent = 'Create semester'; return showToast(error.message); }
      const semesterId = data;
      closeModal();
      try {
        await loadSemesters();
        if (!state.semesters.some(item => item.id === semesterId)) {
          throw new Error('The new semester was created, but it could not be read back. Refresh and verify your account access before retrying.');
        }
      } catch (reloadError) {
        return showToast(`Semester saved, but the list did not refresh: ${reloadError.message}`);
      }
      $('#active-counseling-semester').value = semesterId;
      showToast('Semester saved. Activate it when ready.');
    };
  }

  async function activateSemester() {
    if (!isSuperAdmin()) return;
    const target = $('#active-counseling-semester')?.value;
    if (!target) return showToast('Create a semester first.');
    const term = state.semesters.find(t => t.id === target);
    if (!term || term.active) return showToast('Choose a different semester to activate.');
    if (!confirm(`Activate ${term.label} (${portalDate(term.start_date,'year')} to ${portalDate(term.end_date,'year')}) for all DET 607 members? This updates the default month and keeps existing schedules, attendance and counseling history.`)) return;
    const { error } = await window.det607Supabase.rpc('set_active_counseling_semester', { target_semester_id: target });
    if (error) return showToast(error.message);
    try {
      await loadSemesters();
      if (!state.semesters.some(item => item.id === target && item.active)) {
        throw new Error('The selected semester did not appear as active after saving.');
      }
      showToast('Active semester updated for DET 607.');
    } catch (reloadError) {
      showToast(`Semester change may have saved, but the list did not refresh: ${reloadError.message}`);
    }
  }

  async function saveNewCase(send) {
    const assignment = assignmentFor($('#counseling-assignment').value);
    const facts = $('#counseling-facts').value.trim();
    if (!assignment || !facts) return showToast('Select an assignment and enter objective facts.');
    if (state.profile?.cadet_type === 'POC' && !['ADMIN', 'SUPER_ADMIN'].includes(state.profile?.admin_level) && assignment.profiles?.cadet_type !== 'GMC') return showToast('POCs may initiate counseling only for GMC cadets.');
    const payload = {
      assignment_id: assignment.id, cadet_id: assignment.cadet_id, initiated_by: state.profile.id,
      counselor_id: state.profile.id, facts, reason: $('#counseling-reason').value.trim() || null,
      expected_standards: $('#counseling-standard').value.trim() || null,
      corrective_action: $('#counseling-action').value.trim() || null,
      drafted_text: facts, status: send ? 'AWAITING_CADET_SIGNATURE' : 'DRAFT', sent_at: null
    };
    const insert = values => window.det607Supabase.from('counseling_cases').insert(values).select().single();
    if (send) {
      const form = $('#modal-content');
      const fields = Array.from(form.childNodes);
      const notice = [facts, payload.expected_standards && 'Expected standard: ' + payload.expected_standards,
        payload.corrective_action && 'Corrective action: ' + payload.corrective_action].filter(Boolean).join('\n\n');
      return previewNotice({...payload,drafted_text:notice}, text => insert({
        ...payload, facts:text, drafted_text:text, expected_standards:null, corrective_action:null,
        counseling_kind:'MANUAL_NOTICE'
      }), () => form.replaceChildren(...fields));
    }
    const {error} = await insert(payload);
    if (error) return showToast(error.message);
    closeModal();
    showToast('Counseling draft saved.');
    await loadCases();
  }

  function openCase(id) {
    const item = state.cases.find(caseItem => caseItem.id === id);
    if (!item) return;
    const assignment = assignmentFor(item.assignment_id);
    const isCadet = item.cadet_id === state.profile.id;
    const canSign = isCadet && item.status === 'AWAITING_CADET_SIGNATURE';
    const review = canReview() && ['SIGNED_AWAITING_REVIEW', 'DISPUTED_AWAITING_REVIEW'].includes(item.status);
    const canResend = isStaff() && item.status === 'AWAITING_CADET_SIGNATURE'
      && (canReview() || item.initiated_by === state.profile.id);
    const canManageDraft = state.profile?.admin_level === 'SUPER_ADMIN' && item.status === 'DRAFT';
    const semester = state.semesters.find(value => value.id === item.semester_id);
    if (item.stage && item.status === 'DRAFT') return generateNoShowCounseling(item.assignment_id);
    const stageInfo = item.stage ? `<p><strong>${item.counseling_kind === 'POC_LEADERSHIP' ? 'Leadership counseling' : `Stage ${item.stage} · ${item.no_show_count} unwaived no-show(s)`}</strong>${semester ? ` · ${escapeHtml(semester.label)}` : ''}</p>${noticeMarkup(item)}` : item.counseling_kind === 'MANUAL_NOTICE' ? noticeMarkup(item) : '';
    const extraFields = stageInfo ? '' : `<p><strong>Facts:</strong><br>${escapeHtml(item.facts)}</p><p><strong>Expected standard:</strong><br>${escapeHtml(item.expected_standards || 'Not specified')}</p><p><strong>Corrective action:</strong><br>${escapeHtml(item.corrective_action || 'Not specified')}</p>`;
    const closeButton = '<button type="button" class="secondary" data-dismiss-portal-modal>Close</button>';
    const details = `<div class="notice-toolbar">${closeButton}</div><p class="eyebrow">${escapeHtml(formatStatus(item.status))}</p><h2>${escapeHtml(cadetName(item))}</h2><p><strong>Assignment:</strong> ${escapeHtml(assignmentLabel(assignment))}</p><p><strong>Reason:</strong> ${escapeHtml(item.reason || 'Not specified')}</p>${stageInfo}${extraFields}`;
    if (canSign) {
      openModal(`${details}<div class="form-row"><label for="cadet-explanation">Your explanation (optional)</label><textarea maxlength="5000" id="cadet-explanation" placeholder="Add any context you want included in the record."></textarea></div><div class="form-row"><label><input id="cadet-acknowledge" type="checkbox" required> My signature acknowledges receipt of this notice.</label></div><div class="modal-actions">${closeButton}<button class="primary" id="sign-counseling">Sign and submit</button></div>`);
      $('#sign-counseling').onclick = () => signCase(item.id);
    } else if (review) {
      openModal(`${details}<p><strong>Cadet explanation:</strong><br>${escapeHtml(item.cadet_explanation || 'None submitted')}</p><p><strong>Response:</strong><br>${escapeHtml(item.cadet_dispute ? 'Disputed' : 'Receipt acknowledged')}</p><div class="form-row"><label>Supervisor remarks</label><textarea id="supervisor-remarks" placeholder="Outcome or follow-up."></textarea></div><div class="modal-actions">${isSuperAdmin() && item.stage && item.attendance_id ? '<button class="secondary" id="waive-no-show">Grant no-show waiver</button>' : ''}<button class="secondary" id="void-counseling">Void record</button><button class="primary" id="complete-counseling">Complete review</button></div>`);
      $('#complete-counseling').onclick = () => reviewCase(item.id, 'COMPLETED');
      $('#void-counseling').onclick = () => reviewCase(item.id, 'VOIDED');
      const waive = $('#waive-no-show');
      if (waive) waive.onclick = () => waiveNoShow(item);
    } else {
      openModal(`${details}${item.cadet_explanation ? `<p><strong>Cadet explanation:</strong><br>${escapeHtml(item.cadet_explanation)}</p>` : ''}<div class="modal-actions">${canManageDraft ? '<button class="danger" id="delete-counseling-draft">Delete draft</button><button class="secondary" id="edit-counseling-draft">Edit draft</button><button class="primary" id="send-counseling-draft">Review notice</button>' : ''}${canResend ? '<button class="secondary" id="resend-counseling-email">Resend email</button>' : ''}${isSuperAdmin() && item.stage && item.attendance_id ? '<button class="secondary" id="waive-no-show">Grant no-show waiver</button>' : ''}${closeButton}</div>`);
      const editDraft = $('#edit-counseling-draft');
      if (editDraft) editDraft.onclick = () => editDraftCase(item);
      const sendDraft = $('#send-counseling-draft');
      if (sendDraft) sendDraft.onclick = () => sendDraftCase(item);
      const deleteDraft = $('#delete-counseling-draft');
      if (deleteDraft) deleteDraft.onclick = () => deleteDraftCase(item);
      const resend = $('#resend-counseling-email');
      if (resend) resend.onclick = async () => {
        resend.disabled = true;
        resend.textContent = 'Sending…';
        try {
          await sendSignatureEmail(item);
          showToast('Counseling email sent to the cadet for signature.');
          closeModal();
          await loadCases();
        } catch (error) {
          resend.disabled = false;
          resend.textContent = 'Resend email';
          showToast(`Counseling email was not sent: ${error.message}`);
        }
      };
      const waive = $('#waive-no-show');
      if (waive) waive.onclick = () => waiveNoShow(item);
    }
  }

  async function waiveNoShow(item) {
    const button = $('#waive-no-show');
    const reason = prompt('Enter the reason for waiving this no-show from future stage counts:');
    if (!reason?.trim()) return;
    if (button) { button.disabled = true; button.textContent = 'Saving…'; }
    const { error } = await window.det607Supabase.rpc('grant_no_show_waiver', { target_attendance_id: item.attendance_id, waiver_reason: reason.trim() });
    if (error) { if (button) { button.disabled = false; button.textContent = 'Grant no-show waiver'; } return showToast(error.message); }
    showToast('No-show waived from future semester stage counts. Existing counseling remains in the record.');
    closeModal(); await loadCases();
  }

  function editDraftCase(item) {
    openModal(`<p class="eyebrow">DRAFT COUNSELING</p><h2>Edit counseling draft</h2><p>Only a Super Admin can edit a draft before it is sent to the cadet.</p><div class="form-row"><label>Reason</label><input id="draft-reason" value="${escapeHtml(item.reason || '')}"></div><div class="form-row"><label>Objective facts</label><textarea id="draft-facts">${escapeHtml(item.facts || '')}</textarea></div><div class="form-row"><label>Expected standard</label><textarea id="draft-standard">${escapeHtml(item.expected_standards || '')}</textarea></div><div class="form-row"><label>Corrective action</label><textarea id="draft-action">${escapeHtml(item.corrective_action || '')}</textarea></div><div class="modal-actions"><button class="secondary" onclick="document.querySelector('#modal').classList.remove('show')">Cancel</button><button class="primary" id="save-counseling-draft-edit">Save draft</button></div>`);
    $('#save-counseling-draft-edit').onclick = async () => {
      const facts = $('#draft-facts').value.trim();
      if (!facts) return showToast('Objective facts are required.');
      const button = $('#save-counseling-draft-edit');
      button.disabled = true; button.textContent = 'Saving…';
      const { error } = await window.det607Supabase.rpc('super_admin_update_counseling_draft', {
        target_case_id: item.id,
        new_reason: $('#draft-reason').value.trim() || null,
        new_facts: facts,
        new_expected_standards: $('#draft-standard').value.trim() || null,
        new_corrective_action: $('#draft-action').value.trim() || null
      });
      if (error) { button.disabled = false; button.textContent = 'Save draft'; return showToast(error.message); }
      closeModal(); await loadCases(); showToast('Counseling draft updated.');
    };
  }

  function sendDraftCase(item) {
    const text = [item.facts, item.expected_standards && 'Expected standard: ' + item.expected_standards,
      item.corrective_action && 'Corrective action: ' + item.corrective_action].filter(Boolean).join('\n\n');
    previewNotice({...item,drafted_text:text}, reviewed_body => window.det607Supabase.rpc('issue_manual_draft',{
      target_id:item.id,previous_body:JSON.stringify([item.facts,item.expected_standards,item.corrective_action,item.reason]),reviewed_body
    }), () => openCase(item.id));
  }

  async function deleteDraftCase(item) {
    if (!confirm(`Delete the counseling draft for ${cadetName(item)}? This cannot be undone.`)) return;
    const { error } = await window.det607Supabase.rpc('super_admin_delete_counseling_draft', { target_case_id: item.id });
    if (error) return showToast(error.message);
    closeModal(); await loadCases(); showToast('Counseling draft deleted.');
  }

  async function signCase(id) {
    const explanation = $('#cadet-explanation').value.trim();

    if (!$('#cadet-acknowledge').checked) return showToast('Acknowledge receipt before signing.');
    const typedName = state.profile?.full_name?.trim();
    if (!typedName) return showToast('Add your name to your profile before signing.');
    const { error } = await window.det607Supabase.rpc('sign_my_counseling', { case_id: id, explanation, dispute: null, typed_name: typedName });
    if (error) return showToast(error.message);
    closeModal(); showToast('Counseling acknowledgment submitted for supervisor review.'); await loadCases();
  }

  async function reviewCase(id, status) {
    const remarks = $('#supervisor-remarks').value.trim();
    const values = status === 'VOIDED' ? { status, void_reason: remarks || 'Voided by supervisor', reviewed_by: state.profile.id, closed_at: new Date().toISOString() } : { status, supervisor_remarks: remarks || null, reviewed_by: state.profile.id, closed_at: new Date().toISOString() };
    const { error } = await window.det607Supabase.from('counseling_cases').update(values).eq('id', id);
    if (error) return showToast(error.message);
    closeModal(); showToast(status === 'COMPLETED' ? 'Counseling review completed.' : 'Counseling record voided.'); await loadCases();
  }

  document.addEventListener('det607:profile', event => {
    state.profile = event.detail.profile;
    const semesterPanel = $("#counseling-semester-admin");
    if (semesterPanel) semesterPanel.hidden = !isSuperAdmin();
    $('#new-case').onclick = newCaseForm;
    $('#generate-no-show-case').onclick = noShowCounselingForm;
    $('#create-counseling-semester').onclick = createSemesterForm;
    $('#activate-counseling-semester').onclick = activateSemester;
    window.renderCases = renderCases;
    window.det607ReloadCases = async () => {
      try { await loadSemesters(); } catch { showToast('Could not refresh semester settings.'); }
      await loadCases();
    };
    loadCases();
  });
  document.addEventListener('det607:no-show-confirmed', event => {
    generateNoShowCounseling(event.detail.assignmentId).catch(error => showToast(`Counseling could not be generated: ${error.message}`));
  });
})();
