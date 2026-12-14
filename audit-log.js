// Super Admin-only organization audit trail. The database RPC independently
// enforces this restriction; hidden navigation is only a UI convenience.
const auditNav = document.querySelector('#audit-nav');
const auditList = document.querySelector('#audit-log-list');
const auditSearch = document.querySelector('#audit-log-search');
const auditType = document.querySelector('#audit-log-type');

const auditLabel = value => String(value || '').replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
const auditEscape = value => String(value ?? '').replace(/[&<>'"]/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[character]));
const auditWhen = value => new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value));
function auditCard(event) { return `<article class="audit-event"><div class="audit-event-top"><span class="tag ${event.action === 'delete' ? 'danger' : event.action === 'insert' ? 'warn' : ''}">${auditEscape(auditLabel(event.action))}</span><time>${auditEscape(auditWhen(event.created_at))}</time></div><h3>${auditEscape(auditLabel(event.entity_type))}</h3><p>${auditEscape(event.summary)}</p><small>${event.actor_name ? `By ${auditEscape(event.actor_name)}${event.actor_email ? ` · ${auditEscape(event.actor_email)}` : ''}` : 'System action'}</small></article>`; }

const auditSize = document.querySelector('#audit-size');
const auditCount = document.querySelector('#audit-count');
const auditBars = document.querySelectorAll('.audit-pages');
let auditRevision = 0, auditSnapshot = null, auditTimer;

function auditPagination(page, pages) {
  const button = (n, label) => `<button type="button" data-page="${n}" ${n===page?'aria-current="page"':n<1||n>pages?'disabled':''}>${label}</button>`;
  const first = Math.max(1, Math.min(page-2, pages-4));
  const buttons = [button(page-1,'Previous')];
  if(first>1) buttons.push(button(1,'1'),first>2?'…':'');
  for(let n=first;n<=Math.min(pages,first+4);n++) buttons.push(button(n,n));
  if(first+4<pages) buttons.push(first+5<pages?'…':'',button(pages,pages));
  buttons.push(button(page+1,'Next'));
  for(const bar of auditBars) bar.innerHTML = pages>1 ? buttons.join('') : '';
}

async function loadAuditLog(page=1, fresh=true) {
  clearTimeout(auditTimer);
  const revision = ++auditRevision;
  if(window.det607CurrentProfile?.admin_level !== 'SUPER_ADMIN') return;
  if(fresh) auditSnapshot=null;
  const all = auditSize.value==='all';
  const size = all ? 250 : Number(auditSize.value);
  const start = (page-1)*size;
  const args = { page_size:size, search_text:auditSearch.value.trim(), activity:auditType.value };
  auditPagination(1,1);
  auditCount.textContent='Loading audit history…';
  auditList.innerHTML='';
  let loaded=0;
  try {
    do {
      const {data,error}=await window.det607Supabase.rpc('det_audit_page',{
        ...args, start_row:start+loaded, snapshot_id:auditSnapshot
      });
      if(revision!==auditRevision || window.det607CurrentProfile?.admin_level!=='SUPER_ADMIN') return;
      if(error || !data) throw Error();
      auditSnapshot=data.snapshot;
      if(!loaded){
        auditType.innerHTML='<option value="">All activity</option>'+data.types.map(type=>
          `<option value="${auditEscape(type)}">${auditEscape(auditLabel(type))}</option>`).join('');
        auditType.value=args.activity;
      }
      if(!data.total){
        auditCount.textContent='0 entries';
        auditList.innerHTML='<p class="muted">No audit events match the selected filters.</p>';
        return;
      }
      if(!data.rows.length) throw Error();
      auditList.insertAdjacentHTML('beforeend',data.rows.map(auditCard).join(''));
      loaded+=data.rows.length;
      auditCount.textContent=`Showing ${start+1}–${start+loaded} of ${data.total} entries`;
      if(!all || loaded>=data.total){
        auditPagination(page,all?1:Math.ceil(data.total/size));
        return;
      }
    } while(all);
  } catch {
    if(revision===auditRevision) auditCount.textContent='Could not load the full selection. Select Refresh log to retry.';
  }
}
window.det607LoadAuditLog=()=>loadAuditLog();
for(const bar of auditBars) bar.addEventListener('click',event=>{
  const button=event.target.closest('button[data-page]');
  if(!button || button.disabled || button.hasAttribute('aria-current')) return;
  auditCount.scrollIntoView({block:'center'});
  auditCount.focus({preventScroll:true});
  loadAuditLog(Number(button.dataset.page),false);
});
auditSearch.addEventListener('input',()=>{
  clearTimeout(auditTimer);
  auditRevision++;
  auditPagination(1,1);
  auditTimer=setTimeout(()=>loadAuditLog(),300);
});
auditType.addEventListener('change',()=>loadAuditLog());
auditSize.addEventListener('change',()=>loadAuditLog());
document.querySelector('#refresh-audit-log').addEventListener('click',()=>loadAuditLog());
document.addEventListener('det607:profile',event=>{
  auditNav.hidden=event.detail.profile?.admin_level!=='SUPER_ADMIN';
  if(auditNav.hidden){
    ++auditRevision;
    auditList.innerHTML='';
    auditCount.textContent='';
    auditPagination(1,1);
  } else if(document.querySelector('#audit').classList.contains('active-view')) loadAuditLog();
});
