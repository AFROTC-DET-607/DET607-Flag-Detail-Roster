// The active semester is shared. Browsing another period is local to this tab.
function periodBounds(term, key) {
  const full = overviewMonth(key + '-01');
  const start = term && term.start_date > full.start ? term.start_date : full.start;
  const end = term && term.end_date < full.end ? term.end_date : full.end;
  return start <= end ? {start,end} : null;
}
function periodDefault(term,today) {
  if (!term) return today.slice(0,7);
  return (today < term.start_date ? term.start_date : today > term.end_date ? term.end_date : today).slice(0,7);
}
function adjacentMonth(key, offset) {
  const [y,m] = key.split('-').map(Number);
  return new Date(Date.UTC(y,m-1+offset,1)).toISOString().slice(0,7);
}

const portalPeriod = (() => {
  const el = id => document.getElementById(id);
  let terms = [], active, viewed, key, bounds, owner, failed = false;
  let revision = 0;
  const inRange = date => !bounds || (date >= bounds.start && date <= bounds.end);
  const label = date => portalDate(date,'year');
  function options(open) {
    el('period-options').hidden = !open;
    el('period-toggle').setAttribute('aria-expanded',String(open));
    if (open && bounds) {
      el('overview-start').value = bounds.start;
      el('overview-end').value = bounds.end;
      el('overview-end').setCustomValidity('');
      updateDateHints();
    }
  }
  el('period-toggle').onclick = () => options(el('period-options').hidden);
  el('period-options').onkeydown = event => {
    if (event.key === 'Escape') { options(false); el('period-toggle').focus(); }
  };
  function showPage(id) {
    options(false);
    el('operations-period').hidden = !['dashboard','schedule','open','requests','attendance','reports'].includes(id);
  }
  function choose(term, next, selection) {
    const limits = periodBounds(term,next);
    if (!limits) return;
    const range = selection || limits;
    if (!range.start || !range.end || range.start < limits.start || range.end > limits.end || range.start > range.end) {
      return toast('Choose a valid date range within this month.');
    }
    const changed = !bounds || bounds.start !== range.start || bounds.end !== range.end || viewed?.id !== term?.id;
    viewed = term;
    key = next;
    bounds = range;
    el('view-semester').value = term?.id || '';
    const current = window.det607PortalToday().slice(0,7);
    const custom = range.start !== limits.start || range.end !== limits.end;
    const full = overviewMonth(key+'-01');
    const semester = failed ? 'Semester unavailable' : term ? term.label+(term.active ? '' : ' · Preview') :
      active ? 'All months' : 'No active semester';
    el('period-summary').textContent = semester + (range.start !== full.start || range.end !== full.end
      ? ' · '+label(range.start)+' – '+label(range.end) : '');
    el('overview-reset').hidden = !custom;
    el('period-today').hidden = key === current;
    el('period-current').hidden = !active || active.id === term?.id;
    const first = term?.start_date.slice(0,7) || '';
    const last = term?.end_date.slice(0,7) || '';
    for (const id of ['period-month','schedule-month','open-month']) {
      const picker = el(id);
      picker.min = first;
      picker.max = last;
      picker.value = key;
    }
    el('previous-month').disabled = key === first;
    el('next-month').disabled = key === last;
    for (const id of ['overview-start','overview-end']) {
      el(id).min = limits.start;
      el(id).max = limits.end;
    }
    el('overview-start').value = range.start;
    el('overview-end').value = range.end;
    el('overview-end').setCustomValidity('');
    if (!changed) { updateDateHints(); return; }
    el('report-from').value = range.start;
    el('report-to').value = range.end;
    selectScheduleMonth(key);
    resetOverview();
    document.dispatchEvent(new CustomEvent('det607:period'));
  }
  function changeMonth(next) {
    options(false);
    if (!/^\d{4}-(0[1-9]|1[012])$/.test(next) || !periodBounds(viewed,next)) {
      choose(viewed,key,bounds);
      return toast('Choose a month in the displayed semester or switch semesters.');
    }
    choose(viewed,next);
  }
  function goActive() { choose(active, periodDefault(active,window.det607PortalToday())); }
  function setTerms(rows, profile, unavailable=false) {
    const previous = active;
    if (unavailable && owner === profile.id && terms.length) {
      el('period-summary').textContent = 'Semester refresh failed. Showing the last loaded period.';
      return;
    }
    failed = unavailable;
    terms = rows;
    active = terms.find(t => t.active);
    const picker = el('view-semester');
    picker.replaceChildren(...terms.map(t => new Option(t.label+(t.active ? ' (active)' : ''),t.id)),new Option('Browse by month',''));
    const selected = terms.find(t => t.id === viewed?.id);
    if (!key || owner !== profile.id || active?.id !== previous?.id || (viewed && !selected) || !periodBounds(selected,key)) {
      owner = profile.id;
      goActive();
    } else {
      const limits = periodBounds(selected,key);
      choose(selected,key,bounds.start >= limits.start && bounds.end <= limits.end ? bounds : limits);
    }
  }
  async function load(profile) {
    const ticket = ++revision;
    let rows,error;
    try {
      ({data:rows,error} = await window.det607Supabase.rpc('get_counseling_semesters'));
      if (error || !rows?.length) {
        const fallback = await window.det607Supabase.from('counseling_semesters')
          .select('id,label,start_date,end_date,active').order('start_date',{ascending:false});
        if (fallback.error && error) throw error;
        rows = fallback.data || rows || [];
      }
      if (ticket !== revision) return terms;
    } catch (error) {
      if (ticket === revision) setTerms([],profile,true);
      throw error;
    }
    setTerms(rows,profile);
    return terms;
  }
  el('view-semester').onchange = event => {
    const t = terms.find(item => item.id === event.target.value);
    choose(t,periodDefault(t,window.det607PortalToday()));
  };
  for (const id of ['period-month','schedule-month','open-month']) {
    el(id).onchange = event => changeMonth(event.target.value);
  }
  el('previous-month').onclick = () => changeMonth(adjacentMonth(key,-1));
  el('next-month').onclick = () => changeMonth(adjacentMonth(key,1));
  el('period-current').onclick = () => { goActive(); options(false); };
  el('overview-reset').onclick = () => { choose(viewed,key); options(false); };
  el('period-today').onclick = () => {
    const current = window.det607PortalToday().slice(0,7);
    choose(active && periodBounds(active,current) ? active : terms.find(t => periodBounds(t,current)),current);
    options(false);
  };
  const form = el('overview-range');
  const endInput = el('overview-end');
  form.oninput = () => endInput.setCustomValidity('');
  form.onsubmit = event => {
    event.preventDefault();
    const start = el('overview-start').value, end = endInput.value;
    if (start > end) {
      endInput.setCustomValidity('End date must be on or after the start date.');
      return endInput.reportValidity();
    }
    choose(viewed,key,{start,end});
    if (bounds.start === start && bounds.end === end) { options(false); el('period-toggle').focus(); }
  };
  return {load,showPage,inRange,changeMonth,get range(){return bounds},get terms(){return terms},
    get semester(){return viewed},get active(){return active},get failed(){return failed}};
})();
window.det607Period = portalPeriod;
