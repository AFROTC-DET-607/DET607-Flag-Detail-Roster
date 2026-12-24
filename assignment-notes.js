(() => {
  const $ = selector => document.querySelector(selector);
  const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[character]));
  const list = $('#assignment-notes-list');
  const search = $('#assignment-notes-search');
  const classification = $('#assignment-notes-classification');
  const nav = $('#assignment-notes-nav');
  let records = [];
  let request = 0;

  const monthLabel = value => {
    if (!value) return 'Month not recorded';
    const date = new Date(`${String(value).slice(0, 10)}T12:00:00Z`);
    return Number.isNaN(date.getTime()) ? 'Month not recorded' : new Intl.DateTimeFormat('en-US', {
      month: 'long', year: 'numeric', timeZone: 'UTC'
    }).format(date);
  };
  const submittedLabel = value => {
    if (!value) return '';
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'America/New_York'
    }).format(date);
  };

  function manage(record, deleting) {
    if (window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') return;
    const dialog = document.createElement('dialog');
    dialog.className = 'availability-dialog';
    dialog.id = 'manage-assignment-note';
    dialog.setAttribute('aria-labelledby','manage-note-title');
    dialog.innerHTML = `<form class="availability-dialog-card">
      <h2 id="manage-note-title">${deleting?'Delete':'Edit'} assignment note</h2>
      <p><strong>${escape(record.full_name)}</strong></p>
      ${deleting ? `<p class="assignment-note-text">${escape(record.note)}</p>
        <p>This removes the current note from scheduling guidance. Existing shifts stay assigned.</p>` :
        '<label class="availability-dialog-note">Current guidance<textarea required maxlength="300" rows="5"></textarea>Up to 300 characters. This correction does not use a member edit.</label>'}
      <p role="alert"></p><div class="note-actions">
      <button class="secondary" type="button">Cancel</button>
      <button class="primary" type="submit">${deleting?'Confirm deletion':'Save changes'}</button></div></form>`;
    document.body.append(dialog);
    const field = dialog.querySelector('textarea');
    if (field) field.value = record.note;
    const submit = dialog.querySelector('[type=submit]');
    const cancel = dialog.querySelector('[type=button]');
    cancel.onclick = () => dialog.close();
    dialog.oncancel = e => { if (submit.disabled) e.preventDefault(); };
    dialog.onclose = () => dialog.remove();
    dialog.querySelector('form').onsubmit = async event => {
      event.preventDefault();
      const feedback = dialog.querySelector('[role=alert]');
      if (submit.disabled) return;
      if (field && !field.value.trim()) { feedback.textContent='Enter a note or use Delete note.'; return; }
      submit.disabled = cancel.disabled = true;
      feedback.textContent = 'Saving…';
      try {
        const {error} = await window.det607Supabase.rpc('save_assignment_note', {
          target_member: record.member_id, expected_update: record.updated_at,
          note_text: deleting ? null : field.value.trim(), operation: deleting?'delete':'correct'
        });
        if (error) throw error;
      } catch (error) {
        feedback.textContent = error.message || 'Could not save. Refresh notes and try again.';
        submit.disabled = cancel.disabled = false;
        return;
      }
      dialog.close();
      $('#notes-result').textContent = record.full_name + (deleting?' · Note deleted.':' · Changes saved.');
      document.dispatchEvent(new CustomEvent('det607:note-updated',{detail:record.member_id}));
      await load();
    };
    dialog.showModal();
    (field || cancel).focus();
  }

  function render() {
    if (!list) return;
    const query = search?.value.trim().toLowerCase() || '';
    const type = classification?.value || '';
    const visible = records.filter(record => {
      const text = `${record.full_name || ''} ${record.cadet_type || ''} ${record.note || ''} ${monthLabel(record.month_start)}`.toLowerCase();
      return (!type || record.cadet_type === type) && (!query || text.includes(query));
    });
    if (!visible.length) {
      list.innerHTML = records.length
        ? '<p class="muted">No assignment notes match these filters.</p>'
        : '<p class="muted">No member assignment notes have been submitted.</p>';
      return;
    }
    list.innerHTML = visible.map((record,i) => `<article class="assignment-note-card">
      <div class="assignment-note-heading"><div><h3>${escape(record.full_name || 'Member')}</h3><p>${escape(record.cadet_type || 'Classification not set')}${record.admin_level && record.admin_level !== 'NONE' ? ` · ${escape(record.admin_level.replaceAll('_', ' '))}` : ''}</p></div><span class="tag">Current note</span></div>
      <p class="assignment-note-text">${escape(record.note || 'No note text was submitted.')}</p>
      <small>${record.active === false ? 'Inactive account' : 'Active account'}${submittedLabel(record.updated_at || record.submitted_at) ? ` · Last updated ${escape(submittedLabel(record.updated_at || record.submitted_at))}` : ''}</small>
      <p class="assignment-note-guidance">Guidance only. This note does not prevent the member from being assigned.</p>
      <div class="note-actions"><button class="secondary" data-edit="${i}">Edit note</button><button class="secondary" data-delete="${i}">Delete note</button></div>
    </article>`).join('');
    list.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>manage(visible[b.dataset.edit],false));
    list.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>manage(visible[b.dataset.delete],true));
  }

  async function load() {
    if (window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') {
      if (list) list.innerHTML = '<p class="muted">Assignment notes are available only to the Super Admin.</p>';
      return;
    }
    records = [];
    const currentRequest = ++request;
    if (list) list.innerHTML = '<p class="muted">Loading submitted assignment notes…</p>';
    const client = window.det607Supabase;
    if (!client) {
      if (list) list.innerHTML = '<p class="muted">Secure roster access is unavailable. Refresh and try again.</p>';
      return;
    }
    const { data, error } = await client.rpc('admin_get_all_member_availability');
    if (currentRequest !== request) return;
    if (error) {
      if (list) list.innerHTML = `<p class="muted">Could not load assignment notes: ${escape(error.message)}</p>`;
      return;
    }
    records = (data || []).filter(record => String(record.note || '').trim());
    records.sort((left, right) => String(right.updated_at || right.submitted_at || right.month_start || '').localeCompare(String(left.updated_at || left.submitted_at || left.month_start || '')) || String(left.full_name || '').localeCompare(String(right.full_name || '')));
    render();
  }

  window.det607LoadAssignmentNotes = load;
  search?.addEventListener('input', render);
  classification?.addEventListener('change', render);
  $('#refresh-assignment-notes')?.addEventListener('click', load);
  document.addEventListener('det607:profile', event => {
    const superAdmin = event.detail?.profile?.admin_level === 'SUPER_ADMIN';
    records=[]; ++request; list.replaceChildren(); $('#notes-result').textContent=''; $('#manage-assignment-note')?.close();
    if (nav) nav.hidden = !superAdmin;
    if (superAdmin && $('#assignment-notes')?.classList.contains('active-view')) load();
  });
  document.addEventListener('DOMContentLoaded', () => {
    const superAdmin = window.det607CurrentProfile?.admin_level === 'SUPER_ADMIN';
    if (nav) nav.hidden = !superAdmin;
  });
})();
