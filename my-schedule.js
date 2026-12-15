// Use the authenticated member's assignment rows, never a display-name match.
function shiftSource(a) {
  if(a?.source==='COVERAGE' && a.assigned_by && a.assigned_by!==a.cadet_id) return 'Admin coverage';
  return ({ADMIN:'Admin assigned',SELF:'Self-selected',SWAP:'Swap',COVERAGE:'Coverage'})[a?.source] || 'On your schedule';
}
async function ownSources(id,ids){
  const sources=new Map();
  for(let i=0;i<ids.length;i+=80){
    const {data:rows,error}=await supabaseClient.from('assignments').select('detail_id,cadet_id,source,assigned_by')
      .eq('cadet_id',id).is('removed_at',null).in('detail_id',ids.slice(i,i+80));
    if(error)throw error;
    for(const row of rows)if(row.cadet_id===id)sources.set(row.detail_id,shiftSource(row));
  }
  return sources;
}
function myMonth(rows,id,key){
  return rows.filter(d=>id && !d.blocked && d.date.startsWith(key+'-') && (d.cadetIds.includes(id)||d.pocId===id))
    .sort((a,b)=>a.date.localeCompare(b.date)||a.report.localeCompare(b.report));
}
function scheduleCSV(rows){
  const csv=value=>{
    const text=String(value??'');
    return '"'+(/^[\s]*[=+@-]/.test(text)?"'":'')+text.replaceAll('"','""')+'"';
  };
  return '\uFEFF'+[['Date','Detail','Report ET','Ceremony ET','Position','Assignment','Attention'],
    ...rows.map(d=>[portalDate(d.date,'year'),d.type,d.report+' ET',d.time+' ET',d.position,d.origin,d.attentionNote])]
    .map(r=>r.map(csv).join(',')).join('\r\n');
}
function scheduleICS(rows){
  const escape=s=>String(s).replaceAll('\\','\\\\').replace(/\r\n?|\n/g,'\\n').replace(/[,;]/g,'\\$&');
  const stamp=date=>date.toISOString().replace(/[:\-]|\.\d{3}/g,'');
  const east=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',hourCycle:'h23',hour:'2-digit'});
  function utc(date,hhmm){
    const noon=new Date(date+'T12:00:00Z');
    const offset=12-Number(east.format(noon));
    noon.setUTCHours(Number(hhmm.slice(0,2))+offset,Number(hhmm.slice(2)));
    return stamp(noon);
  }
  const bytes=new TextEncoder();
  function fold(line){
    let result='',n=0;
    for(const c of line){
      const size=bytes.encode(c).length;
      if(n+size>75){result+='\r\n ';n=1;}
      result+=c;n+=size;
    }
    return result;
  }
  return ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//DET 607//Flag Detail//EN',
    ...rows.flatMap(d=>['BEGIN:VEVENT','UID:'+d.id+'@det607flagdetail.com','DTSTAMP:'+stamp(new Date()),
    'DTSTART:'+utc(d.date,d.report),'SUMMARY:DET 607 '+escape(d.type)+' — report at '+d.report+' ET',
    'LOCATION:Detachment Lounge','DESCRIPTION:'+escape([d.position,d.origin,'Ceremony '+d.time+' ET',d.attentionNote].filter(Boolean).join('\n')),
    'END:VEVENT']),'END:VCALENDAR',''].map(fold).join('\r\n');
}
function downloadSchedule(rows,key,format){
  const csv=format==='csv';
  const url=URL.createObjectURL(new Blob([csv?scheduleCSV(rows):scheduleICS(rows)],{type:(csv?'text/csv':'text/calendar')+';charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download='DET607-my-schedule-'+key+'.'+format;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}
document.querySelector('#my-month').onclick=async()=>{
  const id=window.det607CurrentProfile?.id,key=scheduleMonthValue();
  if(!id)return;
  modal('<div id="my-month-loading">Checking your schedule…</div>');
  const loading=document.querySelector('#my-month-loading');
  try{
    const {data:rows,error}=await supabaseClient.rpc('get_live_schedule_roster');
    if(error)throw error;
    const mine=myMonth(rosterDetails(rows),id,key);
    const sources=await ownSources(id,mine.map(d=>d.id));
    if(!loading.isConnected || window.det607CurrentProfile?.id!==id)return;
    for(const d of mine){
      if(!sources.has(d.id))throw Error();
      d.origin=sources.get(d.id);
      d.position=d.pocId===id?'POC lead':'GMC';
    }
    const label=new Date(key+'-01T12:00').toLocaleDateString('en-US',{month:'long',year:'numeric'});
    modal(`<p class="eyebrow">MY SCHEDULE · FULL MONTH</p><h2>${label}</h2>
      ${mine.length?`<p>${mine.length} assigned · Eastern time. Calendar events start at report time. Download again after changes.</p>
      <div class="my-files"><button class="primary" id="my-ics">Calendar (.ics)</button><button class="secondary" id="my-csv">Excel (.csv)</button></div>`:'<p>You have no assigned details this month.</p>'}
      ${mine.map(d=>`<article class="my-shift"><strong>${portalDate(d.date)} · ${d.type}</strong>
        <p>Report ${d.report} · Ceremony ${d.time}</p><span class="tag ${d.origin.startsWith('Admin')?'warn':''}">${d.origin}</span> · ${d.position}
        ${d.attentionNote?'<p><b>Attention</b> '+escapeRosterText(d.attentionNote)+'</p>':''}</article>`).join('')}
      <div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Close</button></div>`);
    if(mine.length)for(const format of ['ics','csv'])document.getElementById('my-'+format).onclick=()=>{
      if(window.det607CurrentProfile?.id===id)downloadSchedule(mine,key,format);
    };
  }catch{if(loading.isConnected)loading.textContent='Could not verify your assignments. Please close and try again.';}
};
