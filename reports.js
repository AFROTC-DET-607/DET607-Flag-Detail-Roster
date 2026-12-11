(()=>{
  const $=selector=>document.querySelector(selector);
  const state={profile:null,loading:false};
  const reportLabels={roster:'Roster & invitations',inviteStatus:'Invitation follow-up',noShift:'Members without a shift',assignments:'Assignment / sign-up register',workload:'Member workload totals',openPositions:'Open position report',attendance:'Attendance & check-in',requests:'Coverage & swap requests',counseling:'Counseling summary',notes:'Assignment guidance notes'};
  const columns={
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
  const timeOnly=value=>String(value||'').slice(0,5);
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labelDate=value=>value?new Date(`${dateOnly(value)}T12:00:00`).toLocaleDateString('en-US',{weekday:'long',year:'numeric',month:'long',day:'numeric'}):'';
  const isoToday=()=>window.det607PortalToday?.()||new Date().toISOString().slice(0,10);
  function defaultDates(){const today=isoToday(),[year,month]=today.split('-').map(Number);return {from:`${year}-${String(month).padStart(2,'0')}-01`,to:new Date(Date.UTC(year,month,0)).toISOString().slice(0,10)}}
  function isSuperAdmin(){return state.profile?.admin_level==='SUPER_ADMIN'}
  function showAccess(){const nav=$('#reports-nav'),view=$('#reports');if(nav)nav.hidden=!isSuperAdmin();if(!isSuperAdmin()&&view?.classList.contains('active-view'))window.showView?.('dashboard')}
  async function queryResult(query){const {data,error}=await query;if(error)throw error;return data||[]}
  function selectOptions(){const from=$('#report-from')?.value,to=$('#report-to')?.value;if(!from||!to||from>to)throw new Error('Choose a valid start and end date.');return {from,to,start:`${from}T00:00:00`,end:`${to}T23:59:59.999`,classification:$('#report-classification').value,account:$('#report-account-status').value,attendance:$('#report-attendance-status').value,request:$('#report-request-status').value}}
  async function loadData(filters){
    const client=window.det607Supabase;if(!client)throw new Error('The secure roster connection is not ready. Sign in again and retry.');
    const profilesPromise=queryResult(client.from('profiles').select('id,full_name,email,phone,active,onboarding_complete,invited_at,cadet_type,admin_level,class_level,flight_name,school_code,other_school_name').order('full_name'));
    const schedulesPromise=queryResult(client.from('schedules').select('id,month,status,published_at'));
    const [profiles,allSchedules]=await Promise.all([profilesPromise,schedulesPromise]);
    const scheduleMap=new Map(allSchedules.map(item=>[item.id,item]));
    const publishedIds=allSchedules.filter(item=>String(item.status).toUpperCase()==='PUBLISHED'&&String(item.month).slice(0,7)<=filters.to.slice(0,7)&&String(item.month).slice(0,7)>=filters.from.slice(0,7)).map(item=>item.id);
    const details=publishedIds.length?await queryResult(client.from('details').select('id,schedule_id,detail_date,detail_type,report_time,ceremony_time,blocked,blocked_reason,attention_note').in('schedule_id',publishedIds).gte('detail_date',filters.from).lte('detail_date',filters.to).order('detail_date').order('ceremony_time')):[];
    const detailMap=new Map(details.map(item=>[item.id,item]));
    const detailIds=details.map(item=>item.id);
    const assignments=detailIds.length?await queryResult(client.from('assignments').select('id,detail_id,cadet_id,position,source,assigned_by,assigned_at,removed_at').in('detail_id',detailIds)):[];
    const assignmentIds=assignments.map(item=>item.id);
    const [attendance,requests,cases,notes]=await Promise.all([
      assignmentIds.length?queryResult(client.from('attendance').select('assignment_id,status,clocked_at,self_checked_in_at,confirmed_by,confirmed_at,note').in('assignment_id',assignmentIds)):Promise.resolve([]),
      assignmentIds.length?queryResult(client.from('shift_requests').select('id,request_type,status,requester_id,source_assignment_id,accepted_by,reason,created_at,resolved_at,admin_note').in('source_assignment_id',assignmentIds)):Promise.resolve([]),
      queryResult(client.from('counseling_cases').select('id,cadet_id,initiated_by,status,created_at,closed_at,reviewed_by').gte('created_at',filters.start).lte('created_at',filters.end).order('created_at')),
      client.rpc('admin_get_all_member_availability').then(result=>{if(result.error)throw result.error;return result.data||[]})
    ]);
    return {profiles,details,assignments,attendance,requests,cases,notes,scheduleMap};
  }
  function buildSheets(data,filters,selected){
    const profileById=new Map(data.profiles.map(person=>[person.id,person]));
    const assignmentById=new Map(data.assignments.map(item=>[item.id,item]));
    const attendanceByAssignment=new Map(data.attendance.map(item=>[item.assignment_id,item]));
    const detailById=new Map(data.details.map(item=>[item.id,item]));
    const typeAllowed=person=>!filters.classification||person?.cadet_type===filters.classification;
    const activeAllowed=person=>filters.account==='ALL'||(filters.account==='ACTIVE'?person.active:!person.active);
    const activeAssignments=data.assignments.filter(item=>!item.removed_at&&profileById.has(item.cadet_id)&&!detailById.get(item.detail_id)?.blocked);
    const assignmentsByCadet=new Map();for(const item of activeAssignments){assignmentsByCadet.set(item.cadet_id,(assignmentsByCadet.get(item.cadet_id)||[]).concat(item))}
    const result=[];
    const add=(key,rows)=>{if(selected.includes(key))result.push({name:reportLabels[key],key,rows,columns:columns[key]})};
    add('roster',data.profiles.filter(typeAllowed).filter(activeAllowed).map(person=>({
      'Name':person.full_name,'Classification':person.cadet_type,'Access level':person.admin_level==='SUPER_ADMIN'?'Super Admin':person.admin_level==='ADMIN'?'Admin':'User','Account status':!person.active?'Inactive':person.onboarding_complete?'Active · setup complete':'Pending invitation setup','Invitation sent':person.invited_at||'','Email':person.email,'Phone':person.phone||'','Class level':person.class_level||'','Flight':person.flight_name||'','School':person.school_code==='OTHER'?(person.other_school_name||'Other'):person.school_code||''
    })));
    add('inviteStatus',data.profiles.filter(person=>person.active&&person.onboarding_complete===false&&typeAllowed(person)).map(person=>({'Name':person.full_name,'Classification':person.cadet_type,'Email':person.email,'Phone':person.phone||'','Invitation sent':person.invited_at||'','Account status':'Pending invitation setup'})));
    const filteredProfiles=data.profiles.filter(person=>person.active&&['GMC','POC'].includes(person.cadet_type)&&typeAllowed(person));
    add('noShift',filteredProfiles.filter(person=>(assignmentsByCadet.get(person.id)||[]).length===0).map(person=>({'Name':person.full_name,'Classification':person.cadet_type,'Class level':person.class_level||'','Flight':person.flight_name||'','Email':person.email,'Phone':person.phone||'','Month-range shifts':0})));
    const assignmentRows=activeAssignments.filter(item=>typeAllowed(profileById.get(item.cadet_id))).map(item=>{const detail=detailById.get(item.detail_id),person=profileById.get(item.cadet_id),assigner=profileById.get(item.assigned_by);return {'Date':dateOnly(detail?.detail_date),'Day':labelDate(detail?.detail_date),'Detail':detail?.detail_type,'Report time':timeOnly(detail?.report_time),'Ceremony time':timeOnly(detail?.ceremony_time),'Position':item.position==='POC_LEAD'?'POC lead':'GMC','Member':person?.full_name,'Classification':person?.cadet_type,'Class level':person?.class_level||'','Flight':person?.flight_name||'','Assignment source':item.source,'Assigned by':assigner?.full_name||'','Assigned at':item.assigned_at||''}});
    add('assignments',assignmentRows);
    add('workload',data.profiles.filter(person=>person.active&&typeAllowed(person)).map(person=>{const memberAssignments=assignmentsByCadet.get(person.id)||[],gmc=memberAssignments.filter(item=>item.position==='CADET').length,poc=memberAssignments.filter(item=>item.position==='POC_LEAD').length;return {'Member':person.full_name,'Classification':person.cadet_type,'Class level':person.class_level||'','Flight':person.flight_name||'','GMC shifts':gmc,'POC lead shifts':poc,'Total shifts':memberAssignments.length,'Details in range':memberAssignments.map(item=>{const detail=detailById.get(item.detail_id);return `${dateOnly(detail?.detail_date)} ${detail?.detail_type}`}).join('; ')}}));
    const openRows=[];
    for(const detail of data.details){const assigned=activeAssignments.filter(item=>item.detail_id===detail.id),gmcCount=assigned.filter(item=>item.position==='CADET').length,pocCount=assigned.some(item=>item.position==='POC_LEAD');const gmcOpen=Math.max(0,3-gmcCount),pocOpen=pocCount?0:1;if(detail.blocked){if(!filters.classification||filters.classification==='GMC'||filters.classification==='POC')openRows.push({'Date':dateOnly(detail.detail_date),'Day':labelDate(detail.detail_date),'Detail':detail.detail_type,'Report time':timeOnly(detail.report_time),'Ceremony time':timeOnly(detail.ceremony_time),'GMC assigned':gmcCount,'GMC open':0,'POC lead':pocCount?'Assigned':'Not assigned','POC open':0,'Overall status':`Blocked · ${detail.blocked_reason||'No reason entered'}`,'Attention note':detail.attention_note||''});continue}if(!filters.classification||filters.classification==='GMC')openRows.push({'Date':dateOnly(detail.detail_date),'Day':labelDate(detail.detail_date),'Detail':detail.detail_type,'Report time':timeOnly(detail.report_time),'Ceremony time':timeOnly(detail.ceremony_time),'GMC assigned':gmcCount,'GMC open':gmcOpen,'POC lead':pocCount?'Assigned':'Not assigned','POC open':pocOpen,'Overall status':gmcOpen+pocOpen?'Positions open':'Fully staffed','Attention note':detail.attention_note||''});else if(filters.classification==='POC')openRows.push({'Date':dateOnly(detail.detail_date),'Day':labelDate(detail.detail_date),'Detail':detail.detail_type,'Report time':timeOnly(detail.report_time),'Ceremony time':timeOnly(detail.ceremony_time),'GMC assigned':gmcCount,'GMC open':0,'POC lead':pocCount?'Assigned':'Not assigned','POC open':pocOpen,'Overall status':pocOpen?'Positions open':'Fully staffed','Attention note':detail.attention_note||''})}
    add('openPositions',openRows);
    add('attendance',activeAssignments.filter(item=>typeAllowed(profileById.get(item.cadet_id))).map(item=>{const detail=detailById.get(item.detail_id),person=profileById.get(item.cadet_id),record=attendanceByAssignment.get(item.id),confirmer=profileById.get(record?.confirmed_by);const status=record?.confirmed_at?record.status:record?.self_checked_in_at?'PENDING':'NOT CHECKED IN';const checkin=record?.self_checked_in_at||record?.clocked_at||'';return {'Date':dateOnly(detail?.detail_date),'Day':labelDate(detail?.detail_date),'Detail':detail?.detail_type,'Report time':timeOnly(detail?.report_time),'Position':item.position==='POC_LEAD'?'POC lead':'GMC','Member':person?.full_name,'Classification':person?.cadet_type,'Check-in time':checkin,'Attendance status':status,'Confirmed at':record?.confirmed_at||'','Confirmed by':confirmer?.full_name||'','Reviewer note':record?.note||''}}).filter(row=>filters.attendance==='ALL'||row['Attendance status']===filters.attendance));
    const requestRows=data.requests.filter(item=>{const person=profileById.get(item.requester_id);return typeAllowed(person)&&(filters.request==='ALL'||item.status===filters.request)}).map(item=>{const assignment=assignmentById.get(item.source_assignment_id),detail=detailById.get(assignment?.detail_id),person=profileById.get(item.requester_id),accepted=profileById.get(item.accepted_by);return {'Request type':item.request_type,'Status':item.status,'Date':dateOnly(detail?.detail_date),'Day':labelDate(detail?.detail_date),'Detail':detail?.detail_type,'Position':assignment?.position==='POC_LEAD'?'POC lead':'GMC','Requester':person?.full_name,'Classification':person?.cadet_type,'Reason':item.reason,'Accepted by':accepted?.full_name||'','Created at':item.created_at,'Resolved at':item.resolved_at||'','Admin note':item.admin_note||''}});
    add('requests',requestRows);
    add('counseling',data.cases.map(item=>{const person=profileById.get(item.cadet_id),initiator=profileById.get(item.initiated_by),reviewer=profileById.get(item.reviewed_by);return {person,item,initiator,reviewer}}).filter(x=>typeAllowed(x.person)).map(({person,item,initiator,reviewer})=>({'Member':person?.full_name,'Classification':person?.cadet_type,'Case status':item.status,'Initiated by':initiator?.full_name||'','Opened at':item.created_at,'Closed at':item.closed_at||'','Reviewed by':reviewer?.full_name||''})));
    add('notes',data.notes.filter(item=>typeAllowed({cadet_type:item.cadet_type})).map(item=>({'Member':item.full_name,'Classification':item.cadet_type,'Month submitted':String(item.month_start||'').slice(0,7),'Assignment note':item.note||'','Last updated':item.updated_at||'','Revision':item.revision})));
    return result;
  }
  function exportWorkbook(sheets,filters){
    if(!window.XLSX)throw new Error('Excel export is unavailable because the workbook library did not load. Reload the page and try again.');
    const workbook=XLSX.utils.book_new(),meta=[['DET 607 · Flag Detail Management'],['Report period',filters.from,filters.to],['Classification',filters.classification||'All'],['Account filter',filters.account],['Attendance status filter',filters.attendance],['Request status filter',filters.request],['Generated',new Date().toISOString()],['Privacy','Counseling export contains summary fields only; no facts or resolution text.']];
    XLSX.utils.book_append_sheet(workbook,XLSX.utils.aoa_to_sheet(meta),'Report Info');
    sheets.forEach(sheet=>{const table=[sheet.columns,...(sheet.rows.length?sheet.rows.map(row=>sheet.columns.map(column=>row[column]??'')):[sheet.columns.map((_,index)=>index===0?'No records match the selected filters.':'')])];const worksheet=XLSX.utils.aoa_to_sheet(table);worksheet['!autofilter']={ref:`A1:${XLSX.utils.encode_col(Math.max(0,sheet.columns.length-1))}${table.length}`};worksheet['!freeze']={xSplit:0,ySplit:1,topLeftCell:'A2',activePane:'bottomLeft',state:'frozen'};worksheet['!cols']=sheet.columns.map(column=>({wch:Math.min(42,Math.max(14,column.length+2))}));XLSX.utils.book_append_sheet(workbook,worksheet,sheet.name.slice(0,31))});
    const file=`DET607_Reports_${filters.from}_to_${filters.to}.xlsx`;XLSX.writeFile(workbook,file);
  }
  async function generate(){
    if(!isSuperAdmin())return;
    if(state.loading)return;
    state.loading=true;const button=$('#generate-reports');button.disabled=true;button.textContent='Building workbook…';$('#report-result').textContent='Loading selected report data…';
    try{const filters=selectOptions(),selected=[...document.querySelectorAll('[data-report]:checked')].map(input=>input.value);if(!selected.length)throw new Error('Select at least one report.');const data=await loadData(filters),sheets=buildSheets(data,filters,selected);if(!sheets.length)throw new Error('No reports were selected.');exportWorkbook(sheets,filters);$('#report-result').textContent=`Workbook ready: ${sheets.map(sheet=>`${sheet.name} (${sheet.rows.length})`).join(' · ')}. Records with no matches are identified on their sheet.`}
    catch(error){$('#report-result').textContent=`Could not generate reports: ${error.message}`}
    finally{state.loading=false;button.disabled=false;button.textContent='Generate Excel workbook'}
  }
  function init(){const {from,to}=defaultDates();if($('#report-from')&&!$('#report-from').value){$('#report-from').value=from;$('#report-to').value=to}$('#generate-reports')?.addEventListener('click',generate);}
  document.addEventListener('det607:profile',event=>{state.profile=event.detail?.profile||window.det607CurrentProfile;showAccess()});
  document.addEventListener('DOMContentLoaded',()=>{state.profile=window.det607CurrentProfile;init();showAccess()});
  window.det607LoadReports=()=>{state.profile=window.det607CurrentProfile;showAccess()};
})();
