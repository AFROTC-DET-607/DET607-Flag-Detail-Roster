(()=>{
  const $=selector=>document.querySelector(selector);
  const state={profile:null};
  const reportLabels={roster:'Roster & invitations',inviteStatus:'Invitation follow-up',noShift:'Members without a shift',assignments:'Assignment and signup register',workload:'Member workload totals',openPositions:'Open position report',attendance:'Attendance & check-in',requests:'Coverage & swap requests',counseling:'Counseling summary',notes:'Assignment guidance notes'};
  reportLabels.progress='Progress by group';
  const columns={
    progress:['Group','Metric','From','Through','Current','Current %','Prior from','Prior through','Prior','Prior %','Change (pp)'],
    roster:['Name','Classification','Access level','Account status','Invitation sent','Email','Phone','Class level','Flight','School'],
    inviteStatus:['Name','Classification','Email','Phone','Invitation sent','Account status'],
    noShift:['Name','Classification','Class level','Flight','Email','Phone','Month-range shifts'],
    assignments:['Date','Day','Detail','Report time','Ceremony time','Position','Member','Classification','Class level','Flight','Assignment source','Assigned by','Assigned at'],
    workload:['Member','Classification','Class level','Flight','GMC shifts','POC lead shifts','Total shifts','Details in range'],
    openPositions:['Date','Day','Detail','Report time','Ceremony time','GMC assigned','GMC open','POC lead','POC open','Overall status','Attention note'],
    attendance:['Date','Day','Detail','Report time','Position','Member','Classification','Check-in time','Attendance status','Confirmed at','Confirmed by','Reviewer note'],
    requests:['Request type','Status','Date','Day','Detail','Position','Requester','Classification','Reason','Accepted by','Created at','Resolved at','Admin note'],
    counseling:['Member','Classification','Case status','Initiated by','Opened at','Closed at','Reviewed by'],
    notes:['Member','Classification','Month submitted','Assignment note','Last updated','Revision']
  };
  const dateOnly=value=>String(value||'').slice(0,10);
  const timeOnly=value=>String(value||'').slice(0,5).replace(':','');
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labelDate=value=>value?new Date(`${dateOnly(value)}T12:00:00`).toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'}):'';
  const isoToday=()=>window.det607PortalToday?.()||new Date().toISOString().slice(0,10);
  function defaultDates(){const today=isoToday(),[year,month]=today.split('-').map(Number);return {from:`${year}-${String(month).padStart(2,'0')}-01`,to:new Date(Date.UTC(year,month,0)).toISOString().slice(0,10)}}
  function isSuperAdmin(){return state.profile?.admin_level==='SUPER_ADMIN'}
  function showAccess(){const nav=$('#reports-nav'),view=$('#reports');if(nav)nav.hidden=!isSuperAdmin();if(!isSuperAdmin()&&view?.classList.contains('active-view'))window.showView?.('dashboard')}
  async function queryResult(query){const {data,error}=await query;if(error)throw error;return data||[]}
  Object.assign(reportLabels,{staffing:'Detail staffing',exceptions:'Blocks and attention notes',followUp:'Attendance follow-up',noShows:'No-shows and waivers'});
  for(const key of ['assignments','attendance','requests','openPositions'])columns[key].push('Semester');
  columns.inviteStatus.push('Missing fields');
  columns.counseling=['Date','Day','Semester','Detail','Member','Classification','Stage','Kind','Case status','Waived','Sent at','Signed at','Initiated by','Opened at','Closed at','Reviewed by'];
  columns.noShows=['Date','Day','Semester','Detail','Member','Classification','Stage','Case status','Signed at','Waived','Waived by','Waived at'];
  columns.staffing=[...columns.openPositions,'Positions filled','Upcoming vacancies','Blocked reason'];
  columns.exceptions=columns.staffing;
  columns.followUp=columns.attendance;
  const stamp = value => {
    if (!value) return '';
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(value)).map(p=>[p.type,p.value]));
    return parts.year+'-'+parts.month+'-'+parts.day+' '+parts.weekday+' '+parts.hour+parts.minute;
  };
  function selectOptions(){
    const from=$('#report-from').value,to=$('#report-to').value;
    if (!from || !to || from>to) throw new Error('Choose a valid report date range.');
    return {from,to,classification:$('#report-classification').value,account:$('#report-account-status').value,
      attendance:$('#report-attendance-status').value,request:$('#report-request-status').value,
      detail:$('#report-detail').value,stage:$('#report-stage').value};
  }
  function progressDates(filters){
    const offset=(date,days)=>new Date(Date.parse(date+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
    const yesterday=offset(isoToday(),-1), from=filters.from, to=filters.to<yesterday?filters.to:yesterday;
    if(to<from)return null;
    const previousEnd=offset(from,-1);
    const count=(Date.parse(to)-Date.parse(from))/86400000+1;
    if(from.endsWith('-01') && from.slice(0,7)===to.slice(0,7)){
      const prior=previousEnd.slice(0,7)+'-01';
      const end=offset(to,1).endsWith('-01')?previousEnd:offset(prior,count-1);
      return {from,to,prior,end:end>previousEnd?previousEnd:end};
    }
    return {from,to,prior:offset(from,-count),end:previousEnd};
  }
  const metrics=['Participation','Self-signup','Attendance','No-show','Reviewed'];
  function progressRows(data,filters,members){
    const dates=progressDates(filters);
    if(!dates)return [];
    const people=members.filter(p=>['GMC','POC'].includes(p.cadet_type));
    const groups=new Map();
    const push=(key,id)=>{if(!groups.has(key))groups.set(key,new Set());groups.get(key).add(id)};
    for(const p of people){
      push('All selected',p.id);
      push(p.cadet_type,p.id);
      push('Flight · '+(p.flight_name?.trim()||'Unassigned'),p.id);
      push(p.cadet_type+' · '+(p.class_level?'AS '+p.class_level:'Level unset'),p.id);
    }
    const att=new Map(data.attendance.map(r=>[r.assignment_id,r]));
    function period(from,to){
      const details=new Set(data.details.filter(d=>!d.blocked && d.detail_date>=from && d.detail_date<=to &&
        (!filters.detail||filters.detail===d.detail_type)).map(d=>d.id));
      const assignments=data.assignments.filter(a=>!a.removed_at && details.has(a.detail_id));
      return ids=>{
        const shifts=assignments.filter(a=>ids.has(a.cadet_id));
        const confirmed=shifts.map(a=>att.get(a.id)).filter(r=>r?.confirmed_at && ['ATTENDED','LATE','NO_SHOW','EXCUSED'].includes(r.status));
        const present=confirmed.filter(r=>['ATTENDED','LATE'].includes(r.status)).length;
        const absent=confirmed.filter(r=>r.status==='NO_SHOW').length;
        return [[new Set(shifts.map(a=>a.cadet_id)).size,details.size?ids.size:0],
          [shifts.filter(a=>a.source==='SELF').length,shifts.length],[present,present+absent],
          [absent,present+absent],[confirmed.length,shifts.length]];
      };
    }
    const current=period(dates.from,dates.to), prior=period(dates.prior,dates.end);
    const rate=([n,d])=>d?100*n/d:null;
    const round=x=>Math.round(x*10)/10;
    const ratio=([n,d])=>d?n+' / '+d:'—';
    return [...groups].sort(([a],[b])=>a.localeCompare(b)).flatMap(([Group,ids])=>{
      const before=prior(ids);
      return current(ids).map((values,i)=>{
        const a=rate(values),b=rate(before[i]);
        return {Group,Metric:metrics[i],From:dates.from,Through:dates.to,'Prior from':dates.prior,'Prior through':dates.end,
          Current:ratio(values),'Current %':a===null?'—':round(a),Prior:ratio(before[i]),'Prior %':b===null?'—':round(b),
          'Change (pp)':a===null||b===null?'—':round(a-b)};
      });
    });
  }
  const progressHelp='Completed days only. Both periods use current roster groups and the selected classification, account and detail filters. Participation counts members assigned at least once. Self-signup is the share of shifts selected personally. Attendance includes late arrivals. Attendance and no-show rates exclude excused and unconfirmed shifts. Reviewed shows the share confirmed, including excused. A dash means there is no denominator. Changes are in percentage points.';
  function showProgress(rows){
    const panel=$('#trend-preview');
    panel.hidden=false;
    if(!rows.length){panel.textContent='No completed days or eligible GMC and POC members in this selection.';return;}
    const first=rows[0];
    const groups=[...new Set(rows.map(row=>row.Group))];
    const cell=r=>{
      const value=r['Current %'],change=r['Change (pp)'];
      const delta=typeof change!=='number'?'No comparison':(change>0?'+':'')+change+' pp';
      const direction=r.Metric==='No-show'?-change:change;
      const color=r.Metric==='Self-signup'?'':direction>0?'gain':direction<0?'loss':'';
      return '<td><b>'+(value==='—'?value:value+'%')+'</b> <span class="'+color+'">'+delta+'</span><small>'+r.Current+' · prior '+r.Prior+'</small></td>';
    };
    panel.innerHTML='<h3>Progress by group</h3><p>'+labelDate(first.From)+' – '+labelDate(first.Through)+' compared with '+labelDate(first['Prior from'])+' – '+labelDate(first['Prior through'])+'</p>'+
      '<div class="trend-table" tabindex="0"><table><thead><tr><th>Group</th>'+metrics.map(m=>'<th>'+m+'</th>').join('')+'</tr></thead><tbody>'+
      groups.map(group=>'<tr><th scope="row">'+esc(group)+'</th>'+rows.filter(r=>r.Group===group).map(cell).join('')+'</tr>').join('')+
      '</tbody></table></div><details><summary>How percentages are calculated</summary><p>'+progressHelp+'</p></details>';
  }
  async function loadData(filters,selected){
    const client=window.det607Supabase;
    const needs=(...keys)=>keys.some(k=>selected.includes(k));
    async function read(table,fields,limit=q=>q) {
      const rows=[];
      for(let offset=0;;offset+=500){
        const page=await queryResult(limit(client.from(table).select(fields)).order('id').range(offset,offset+499));
        rows.push(...page);
        if(page.length<500)return rows;
      }
    }
    async function linked(table,fields,column,ids) {
      const rows=[];
      for(let i=0;i<ids.length;i+=80){
        const chunk=ids.slice(i,i+80);
        rows.push(...await read(table,fields,q=>q.in(column,chunk)));
      }
      return rows;
    }
    const needCases=needs('counseling','noShows');
    const lower=needs('progress')?progressDates(filters)?.prior||filters.from:filters.from;
    const needSchedule=needCases||needs('progress')||needs('noShift','assignments','workload','openPositions','attendance','requests','exceptions','staffing','followUp');
    const [profiles,allSchedules,cases,notes]=await Promise.all([
      read('profiles','id,full_name,email,phone,active,onboarding_complete,invited_at,cadet_type,admin_level,class_level,flight_name,school_code,other_school_name'),
      needSchedule?read('schedules','id,month,status',q=>q.eq('status','PUBLISHED').gte('month',lower.slice(0,7)+'-01').lte('month',filters.to)):[],
      needCases?read('counseling_cases','id,assignment_id,attendance_id,cadet_id,initiated_by,status,created_at,closed_at,reviewed_by,stage,semester_id,counseling_kind,signed_at,sent_at,no_show_count'):[],
      needs('notes')?queryResult(client.rpc('admin_get_all_member_availability')):[]
    ]);
    profiles.sort((a,b)=>a.full_name.localeCompare(b.full_name));
    const semesters=needSchedule?await queryResult(client.rpc('get_counseling_semesters')):[];
    const scheduleIds=allSchedules.map(d=>d.id);
    const details=scheduleIds.length?await read('details','id,schedule_id,detail_date,detail_type,report_time,ceremony_time,blocked,blocked_reason,attention_note',
      q=>q.in('schedule_id',scheduleIds).gte('detail_date',lower).lte('detail_date',filters.to)):[];
    details.sort((a,b)=>a.detail_date.localeCompare(b.detail_date)||a.ceremony_time.localeCompare(b.ceremony_time));
    const assignments=await linked('assignments','id,detail_id,cadet_id,position,source,assigned_by,assigned_at,removed_at','detail_id',details.map(d=>d.id));
    const ids=assignments.map(a=>a.id);
    const [attendance,requests]=await Promise.all([
      needs('progress','attendance','followUp','noShows','counseling')?linked('attendance','id,assignment_id,status,clocked_at,self_checked_in_at,confirmed_by,confirmed_at,note','assignment_id',ids):[],
      needs('requests')?linked('shift_requests','id,request_type,status,requester_id,source_assignment_id,accepted_by,reason,created_at,resolved_at,admin_note','source_assignment_id',ids):[]
    ]);
    const waivers=needCases?await linked('counseling_waivers','attendance_id,semester_id,granted_by,created_at','attendance_id',attendance.map(r=>r.id)):[];
    return {profiles,details,assignments,attendance,requests,cases,notes,semesters,waivers};
  }
  function buildSheets(data,filters,selected){
    const lookup=(rows,key='id')=>new Map(rows.map(r=>[r[key],r]));
    const people=lookup(data.profiles), byAssignment=lookup(data.assignments);
    const attendance=lookup(data.attendance,'assignment_id'), byAttendance=lookup(data.attendance);
    const waiver=lookup(data.waivers,'attendance_id'), terms=lookup(data.semesters);
    const termFor=date=>data.semesters.find(t=>date>=t.start_date && date<=t.end_date)?.label || 'Unassigned';
    const name=id=>people.get(id)?.full_name || '';
    const allowed=p=>p && (!filters.classification || p.cadet_type===filters.classification)
      && (filters.account==='ALL'||(filters.account==='ACTIVE'?p.active:!p.active));
    const members=data.profiles.filter(allowed);
    const details=data.details.filter(d=>d.detail_date>=filters.from && d.detail_date<=filters.to && (!filters.detail || d.detail_type===filters.detail));
    const byDetail=lookup(details);
    const active=data.assignments.filter(a=>!a.removed_at && byDetail.has(a.detail_id) && !byDetail.get(a.detail_id).blocked);
    const mine=active.filter(a=>allowed(people.get(a.cadet_id)));
    const result=[];
    const add=(key,rows)=>{if(selected.includes(key))result.push({name:reportLabels[key],key,columns:columns[key],rows})};
    const group=(rows,key)=>{
      const map=new Map();
      for(const row of rows){
        if(!map.has(row[key]))map.set(row[key],[]);
        map.get(row[key]).push(row);
      }
      return map;
    };
    const byMember=group(mine,'cadet_id'), staff=group(active,'detail_id');
    const identity=p=>({Member:p.full_name,Classification:p.cadet_type,'Class level':p.class_level||'',Flight:p.flight_name||''});
    const position=a=>a.position==='POC_LEAD'?'POC lead':'GMC';
    const event=d=>({Date:d.detail_date,Day:labelDate(d.detail_date),Detail:d.detail_type,Semester:termFor(d.detail_date),
      'Report time':timeOnly(d.report_time),'Ceremony time':timeOnly(d.ceremony_time)});
    const today=isoToday(),clock=overviewClock();
    const future=d=>upcomingDetail({date:d.detail_date,time:timeOnly(d.ceremony_time)},today,clock);
    const roster=members.map(p=>({...identity(p),Name:p.full_name,Email:p.email,Phone:p.phone,
      'Access level':p.admin_level==='SUPER_ADMIN'?'Super Admin':p.admin_level==='ADMIN'?'Admin':'User',
      'Account status':!p.active?'Inactive':p.onboarding_complete?'Active':'Pending setup',
      'Invitation sent':stamp(p.invited_at),School:p.school_code==='OTHER'?p.other_school_name:p.school_code,
      'Missing fields':[!p.phone?.trim() && 'Phone',!p.class_level && 'Class level',(!p.school_code || (p.school_code==='OTHER'&&!p.other_school_name?.trim())) && 'School'].filter(Boolean).join(', ')}));
    if(selected.includes('progress'))add('progress',progressRows(data,filters,members));
    add('roster',roster);
    add('inviteStatus',roster.filter(p=>p['Account status']==='Pending setup'));
    add('noShift',members.filter(p=>p.active && p.onboarding_complete && ['GMC','POC'].includes(p.cadet_type) && !byMember.has(p.id))
      .map(p=>({...identity(p),Name:p.full_name,Email:p.email,Phone:p.phone,'Month-range shifts':0})));
    add('assignments',mine.map(a=>({...event(byDetail.get(a.detail_id)),...identity(people.get(a.cadet_id)),Position:position(a),
      'Assignment source':a.source,'Assigned by':name(a.assigned_by),'Assigned at':stamp(a.assigned_at)})));
    add('workload',members.map(p=>{
      const shifts=byMember.get(p.id)||[];
      return {...identity(p),'GMC shifts':shifts.filter(a=>a.position==='CADET').length,'POC lead shifts':shifts.filter(a=>a.position==='POC_LEAD').length,
        'Total shifts':shifts.length,'Details in range':shifts.map(a=>byDetail.get(a.detail_id)).sort((a,b)=>a.detail_date.localeCompare(b.detail_date)||a.ceremony_time.localeCompare(b.ceremony_time)).map(d=>labelDate(d.detail_date)+' '+d.detail_type).join('; ')};
    }));
    const staffing=details.map(d=>{
      const team=staff.get(d.id)||[];
      const gmc=new Set(team.filter(a=>a.position==='CADET').map(a=>a.cadet_id)).size;
      const lead=team.find(a=>a.position==='POC_LEAD');
      const vacancies=d.blocked?0:Math.max(0,3-gmc)+Number(!lead);
      const upcoming=!d.blocked && future(d);
      return {...event(d),'GMC assigned':gmc,'GMC open':upcoming?Math.max(0,3-gmc):0,'POC lead':name(lead?.cadet_id),
        'POC open':upcoming?Number(!lead):0,'Overall status':d.blocked?'Blocked':!upcoming?'Past':vacancies?'Positions open':'Fully staffed',
        'Attention note':d.attention_note,'Blocked reason':d.blocked_reason,'Positions filled':team.length,'Upcoming vacancies':upcoming?vacancies:0};
    });
    add('staffing',staffing);
    add('exceptions',staffing.filter(r=>r['Overall status']==='Blocked'||r['Attention note']?.trim()));
    add('openPositions',staffing.filter(r=>r['Upcoming vacancies']>0 && (!filters.classification || r[filters.classification+' open']>0)));
    const attendanceRows=mine.map(a=>{
      const d=byDetail.get(a.detail_id),r=attendance.get(a.id);
      const check=r?.self_checked_in_at||r?.clocked_at;
      const status=r?.confirmed_at?r.status:check?'PENDING':future(d)?'SCHEDULED':'NOT CHECKED IN';
      return {...event(d),...identity(people.get(a.cadet_id)),Position:position(a),'Check-in time':stamp(check),'Attendance status':status,
        'Confirmed at':stamp(r?.confirmed_at),'Confirmed by':name(r?.confirmed_by),'Reviewer note':r?.note};
    }).filter(row=>filters.attendance==='ALL'||row['Attendance status']===filters.attendance);
    add('attendance',attendanceRows);
    add('followUp',attendanceRows.filter(r=>['PENDING','NOT CHECKED IN'].includes(r['Attendance status'])));
    const requestRows=[];
    for(const r of data.requests){
      const a=byAssignment.get(r.source_assignment_id),d=byDetail.get(a?.detail_id),p=people.get(r.requester_id);
      if(!d||!allowed(p))continue;
      const status=r.status==='OPEN' && (d.blocked||!future(d))?'EXPIRED':r.status;
      if(filters.request!=='ALL' && filters.request!==status)continue;
      requestRows.push({...event(d),...identity(p),'Request type':r.request_type,Status:status,Position:position(a),Requester:p.full_name,Reason:r.reason,
        'Accepted by':name(r.accepted_by),'Created at':stamp(r.created_at),'Resolved at':stamp(r.resolved_at),'Admin note':r.admin_note});
    }
    add('requests',requestRows);
    const stageMatches=c=>!filters.stage || String(c?.stage)===filters.stage;
    const caseRows=[];
    for(const c of data.cases){
      const p=people.get(c.cadet_id);
      const linked=c.assignment_id||byAttendance.get(c.attendance_id)?.assignment_id;
      const d=byDetail.get(byAssignment.get(linked)?.detail_id);
      if(!allowed(p)||!stageMatches(c)||(!d && (linked||c.attendance_id||filters.detail)))continue;
      const date=d?.detail_date||stamp(c.created_at).slice(0,10);
      if(date<filters.from||date>filters.to)continue;
      caseRows.push({...identity(p),Date:date,Day:labelDate(date),Detail:d?.detail_type||'Unlinked',Semester:terms.get(c.semester_id)?.label||termFor(date),
        Stage:c.stage,Kind:c.counseling_kind,'Case status':c.status,'Signed at':stamp(c.signed_at),'Sent at':stamp(c.sent_at),
        'Initiated by':name(c.initiated_by),'Opened at':stamp(c.created_at),'Closed at':stamp(c.closed_at),'Reviewed by':name(c.reviewed_by),
        Waived:waiver.has(c.attendance_id)?'Yes':'No'});
    }
    add('counseling',caseRows);
    const cases=lookup(data.cases.filter(c=>c.attendance_id && c.status!=='VOIDED'),'attendance_id');
    const missed=[];
    for(const a of mine){
      const att=attendance.get(a.id);
      if(!att?.confirmed_at||att.status!=='NO_SHOW')continue;
      const c=cases.get(att.id),w=waiver.get(att.id);
      if(!stageMatches(c))continue;
      missed.push({...event(byDetail.get(a.detail_id)),...identity(people.get(a.cadet_id)),Stage:c?.stage,'Case status':c?.status||'No active case',
        'Signed at':stamp(c?.signed_at),Waived:w?'Yes':'No','Waived by':name(w?.granted_by),'Waived at':stamp(w?.created_at)});
    }
    add('noShows',missed);
    add('notes',data.notes.filter(n=>allowed(people.get(n.member_id)) && n.note?.trim() &&
      n.month_start.slice(0,7)>=filters.from.slice(0,7) && n.month_start.slice(0,7)<=filters.to.slice(0,7))
      .map(n=>({...identity(people.get(n.member_id)),'Month submitted':n.month_start.slice(0,7),'Assignment note':n.note,'Last updated':stamp(n.updated_at),Revision:n.revision})));
    return result;
  }
  function exportWorkbook(sheets,filters){
    if(!window.XLSX)throw new Error('Excel export is unavailable because the workbook library did not load. Reload the page and try again.');
    const workbook=XLSX.utils.book_new(),meta=[['DET 607 · Flag Detail Management'],['Report period',labelDate(filters.from),labelDate(filters.to)],['Classification',filters.classification||'All'],['Account filter',filters.account],['Attendance status filter',filters.attendance],['Request status filter',filters.request],['Detail',filters.detail||'All'],['Counseling stage',filters.stage||'All'],['Generated (Eastern)',stamp(new Date())],['Scope','Roster is current. Staffing counts all members. Guidance notes use submission month. Times are Eastern.'],['Privacy','Counseling export contains summary fields only; no facts or resolution text.']];
    if(sheets.some(s=>s.key==='progress'))meta.push(['Progress',progressHelp]);
    const info=XLSX.utils.aoa_to_sheet(meta);
    info['!cols']=[{wch:30},{wch:39},{wch:35}];
    XLSX.utils.book_append_sheet(workbook,info,'Report Info');
    sheets.forEach(sheet=>{const table=[sheet.columns,...(sheet.rows.length?sheet.rows.map(row=>sheet.columns.map(column=>row[column]??'')):[sheet.columns.map((_,index)=>index===0?'No records match the selected filters.':'')])];const worksheet=XLSX.utils.aoa_to_sheet(table);worksheet['!autofilter']={ref:`A1:${XLSX.utils.encode_col(Math.max(0,sheet.columns.length-1))}${table.length}`};worksheet['!freeze']={xSplit:0,ySplit:1,topLeftCell:'A2',activePane:'bottomLeft',state:'frozen'};worksheet['!cols']=sheet.columns.map(column=>({wch:column==='Day'?34:column==='Details in range'?42:column.endsWith(' at')||['Check-in time','Invitation sent','Last updated'].includes(column)?24:Math.min(42,Math.max(14,column.length+2))}));XLSX.utils.book_append_sheet(workbook,worksheet,sheet.name.slice(0,31))});
    const file=`DET607_Reports_${filters.from}_to_${filters.to}.xlsx`;XLSX.writeFile(workbook,file);
  }
  let revision=0,timer;
  function refresh(download=false){
    clearTimeout(timer);
    const token=++revision;
    const preview=$('#report-preview'),result=$('#report-result'),button=$('#generate-reports');
    if(!preview)return;
    preview.replaceChildren();
    $('#trend-preview').hidden=true;
    result.textContent='';
    button.disabled=true;
    if(!isSuperAdmin()||!$('#reports').classList.contains('active-view'))return;
    $('#report-semester').disabled=!window.det607Period?.semester;
    result.textContent=download?'Preparing workbook…':'Refreshing counts…';
    timer=setTimeout(async()=>{
      try{
        const filters=selectOptions();
        const selected=Array.from(document.querySelectorAll('[data-report]:checked'),input=>input.value);
        if(!selected.length)throw new Error('Select at least one report.');
        const data=await loadData(filters,selected);
        if(token!==revision||!isSuperAdmin()||!$('#reports').classList.contains('active-view'))return;
        const sheets=buildSheets(data,filters,selected);
        for(const sheet of sheets){
          if(sheet.key==='progress')showProgress(sheet.rows);
          const row=document.createElement('li');
          row.textContent=sheet.name+' ('+sheet.rows.length+')';
          preview.append(row);
        }
        if(download)exportWorkbook(sheets,filters);
        result.textContent=(download?'Workbook generated':'Counts updated')+' at '+overviewClock()+' ET for '+labelDate(filters.from)+' through '+labelDate(filters.to)+'.';
      }catch(error){
        if(token===revision)result.textContent=error.message;
      }finally{
        if(token===revision)button.disabled=false;
      }
    },download?0:300);
  }
  function setDates(start,end){
    $('#report-from').value=start;
    $('#report-to').value=end;
    updateDateHints();
    refresh();
  }
  function enter(){
    state.profile=window.det607CurrentProfile;
    showAccess();
    refresh();
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const {from,to}=defaultDates();
    if(!$('#report-from').value)setDates(from,to);
    $('#reports').addEventListener('change',()=>refresh());
    $('#generate-reports').onclick=()=>refresh(true);
    $('#report-refresh').onclick=()=>refresh();
    $('#report-semester').onclick=()=>{
      const term=window.det607Period?.semester;
      if(term)setDates(term.start_date,term.end_date);
    };
    $('#report-period').onclick=()=>{
      const range=window.det607Period?.range;
      if(range)setDates(range.start,range.end);
      else {const dates=defaultDates();setDates(dates.from,dates.to)}
    };
    enter();
  });
  document.addEventListener('det607:profile',enter);
  document.addEventListener('det607:period',()=>refresh());
  window.det607LoadReports=enter;
})();
