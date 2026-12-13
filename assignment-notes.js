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
    list.innerHTML = visible.map(record => `<article class="assignment-note-card">
      <div class="assignment-note-heading"><div><h3>${escape(record.full_name || 'Member')}</h3><p>${escape(record.cadet_type || 'Classification not set')}${record.admin_level && record.admin_level !== 'NONE' ? ` · ${escape(record.admin_level.replaceAll('_', ' '))}` : ''}</p></div><span class="tag">${escape(monthLabel(record.month_start))}</span></div>
      <p class="assignment-note-text">${escape(record.note || 'No note text was submitted.')}</p>
      <small>${record.active === false ? 'Inactive account' : 'Active account'}${record.revision ? ` · Update ${escape(record.revision)}` : ''}${submittedLabel(record.updated_at || record.submitted_at) ? ` · Last updated ${escape(submittedLabel(record.updated_at || record.submitted_at))}` : ''}</small>
      <p class="assignment-note-guidance">Guidance only. This note does not prevent the member from being assigned.</p>
    </article>`).join('');
  }

  async function load() {
    if (window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') {
      if (list) list.innerHTML = '<p class="muted">Assignment notes are available only to the Super Admin.</p>';
      return;
    }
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
    if (nav) nav.hidden = !superAdmin;
    if (superAdmin && $('#assignment-notes')?.classList.contains('active-view')) load();
  });
  document.addEventListener('DOMContentLoaded', () => {
    const superAdmin = window.det607CurrentProfile?.admin_level === 'SUPER_ADMIN';
    if (nav) nav.hidden = !superAdmin;
  });
})();
