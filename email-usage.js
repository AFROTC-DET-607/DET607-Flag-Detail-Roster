(()=>{
  const el=id=>document.getElementById('mail-'+id);
  let revision=0;
  const allowed=()=>window.det607CurrentProfile?.admin_level==='SUPER_ADMIN';
  const fmt = value=>new Date(value).toLocaleString('en-US',{weekday:'short',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'America/New_York'})+' ET';
  async function health(seq){
    const line=el('health');
    try {
      const {data:h,error}=await window.det607Supabase.rpc('det_access_health');
      if(seq!==revision||!allowed())return;
      if(error || !h || typeof h.scheduler!=='boolean')throw Error();
      const issues=h.scheduler?[]:['Email scheduler overdue'];
      for(const [key,label] of Object.entries({permissions:'permission problems',mismatches:'account mismatches',unlinked:'unlinked logins',delayed:'account emails waiting over 10 minutes',failed:'failed or expired account emails in 24 hours'})){
        if(!Number.isInteger(h[key]))throw Error();
        if(h[key]) issues.push(h[key]+' '+label);
      }
      line.textContent=issues.length?issues.join(' · '):'Roster accounts, permissions and email queue checked. No issues detected.';
      line.style.color=issues.length?'#a12a23':'#17694e';
    }catch{
      if(seq===revision && allowed()){line.textContent='Account checks unavailable. Refresh to retry.';line.style.color='#a12a23';}
    }
  }
  async function load(){
    if(!allowed()) return;
    const seq=++revision;
    void health(seq);
    el('status').textContent='Checking email usage…';
    try {
      const {data:d,error}=await window.det607Supabase.rpc('det_email_usage');
      if(seq!==revision||!allowed())return;
      if(error||!d)throw Error();
      const left=Math.max(0,100-d.used);
      el('used').textContent=d.used+' / 100';
      el('left').textContent=left+' unallocated · '+Math.max(0,74-d.used)+' available for routine mail';
      el('sent').textContent=d.accepted;
      el('queued').textContent=d.queued;
      el('failed').textContent=d.failed;
      el('due').textContent=d.reminders+' reminders planned in the next 24 hours';
      el('meter').value=d.used;
      el('provider').textContent=d.checked ? 'Last Resend quota headers at '+fmt(d.checked)+' · '+d.provider+' daily · '+(d.monthly??'—')+' / 3,000 monthly. Provider readings can lag accepted sends.' : 'Waiting for today’s first Resend quota reading.';
      el('status').textContent=(d.paused?'Provider quota reached. Delivery paused. ':d.used>=95?'Daily reserve reached. Remaining mail will wait. ':d.used>=74?'Routine mail is waiting to protect priority delivery. ':'')+'Updated '+fmt(new Date())+' · Next reset '+fmt(Date.parse(d.day+'T00:00:00Z')+86400000);
      el('status').style.color=d.used>=74||d.paused?'#9b371d':'';
      el('rows').replaceChildren();
      for(const row of d.groups){
        const tr=document.createElement('tr');
        for(const value of [row.kind.replaceAll('_',' ').toLowerCase(),row.sent,row.waiting,row.errors,row.issue||'—']){
          const td=document.createElement('td');td.textContent=value;tr.append(td);
        }
        el('rows').append(tr);
      }
      el('empty').hidden=!!d.groups.length;
      el('body').hidden=false;
    }catch{
      if(seq===revision){el('body').hidden=true;el('status').textContent='Email usage unavailable. Refresh to retry.';}
    }
  }
  document.addEventListener('det607:profile',()=>{
    revision++;
    el('health').textContent='';
    el('nav').hidden=!allowed();
    el('body').hidden=true;
    el('rows').replaceChildren();
    if(allowed()&&el('nav').classList.contains('active')) load();
  });
  el('refresh').onclick=load;
  window.loadMailUsage=load;
  setInterval(()=>{if(!document.hidden&&el('nav').classList.contains('active'))load()},60000);
})();
