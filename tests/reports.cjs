const assert=require('node:assert/strict');
const fs=require('node:fs'), vm=require('node:vm');
const code=fs.readFileSync('reports.js','utf8');
const app=fs.readFileSync('app.js','utf8');
const {buildSheets,reportLabels,exportWorkbook}=vm.runInNewContext(
  app.slice(app.indexOf('function upcomingDetail'),app.indexOf('function currentRequest'))+
  code.slice(code.indexOf('const $'),code.indexOf('  let revision='))+
  '({buildSheets,reportLabels,exportWorkbook})',
  {window:{det607PortalToday:()=> '2026-12-12'},overviewClock:()=> '1200'});
const filters={from:'2026-12-01',to:'2026-12-31',account:'ACTIVE',attendance:'ALL',request:'ALL'};
const detail={detail_type:'REVEILLE',ceremony_time:'08:30',report_time:'08:25'};
const data={
 profiles:[{id:1,active:true,onboarding_complete:true,cadet_type:'GMC',full_name:'Test'}],
 details:[{...detail,id:1,detail_date:'2026-12-08'},{...detail,id:2,detail_date:'2026-12-14',attention_note:'Note'},
 {...detail,id:3,detail_date:'2026-12-15',blocked:true}],
 assignments:[{id:1,detail_id:1,cadet_id:1,position:'CADET'},{id:2,detail_id:2,cadet_id:1,position:'CADET'},
 {id:3,detail_id:2,cadet_id:1,removed_at:'2026-12-02'}],
 attendance:[{id:4,assignment_id:1,status:'NO_SHOW',confirmed_at:'2027-01-04'}],
 cases:[{assignment_id:1,attendance_id:4,cadet_id:1,stage:2,created_at:'2027-01-04'}],
 waivers:[{attendance_id:4,granted_by:1}],semesters:[{start_date:'2026-08-01',end_date:'2026-12-31',label:'Fall 2026'}],
 requests:[{requester_id:1,source_assignment_id:1,status:'OPEN'}],notes:[]
};
function rows(extra={}){
 const sheets=buildSheets(data,{...filters,...extra},Object.keys(reportLabels));
 assert.equal(sheets.length,15);
 for(const s of sheets){
   assert.ok(s.name.length<=31&&!/[\\/:?*\[\]]/.test(s.name));
   for(const row of s.rows)for(const c of s.columns)assert.ok(c in row,s.name+' missing '+c);
 }
 return Object.fromEntries(sheets.map(s=>[s.key,s.rows]));
}
const r=rows();
assert.equal(r.openPositions.length,1);
assert.equal(r.openPositions[0]['GMC open'],2);
assert.equal(r.staffing[1]['Upcoming vacancies'],3);
assert.equal(r.exceptions.length,2);
assert.equal(r.workload[0]['Total shifts'],2);
assert.equal(r.noShows[0].Waived,'Yes');
assert.equal(r.counseling[0].Day,'Tuesday, December 8, 2026');
assert.equal(r.noShows[0].Day,'Tuesday, December 8, 2026');
assert.match(r.workload[0]['Details in range'],/Monday, December 14, 2026/);
assert.equal(r.counseling[0].Date,'2026-12-08');
assert.equal(r.counseling[0].Semester,'Fall 2026');
assert.equal(r.requests[0].Status,'EXPIRED');
assert.equal(rows({stage:'1'}).noShows.length,0);
assert.equal(rows({detail:'RETREAT'}).counseling.length,0);
assert.equal(r.followUp.length,0);
data.attendance=[];
assert.equal(rows().followUp.length,1);
console.log('Report checks passed');
// Compare completed days only, with no previous assignments leaking into standard reports.
data.profiles[0].flight_name='Alpha';
data.profiles[0].class_level=100;
data.profiles.push({id:2,active:true,cadet_type:'POC',full_name:'Test 2',flight_name:'Alpha',class_level:300});
data.details.push({...detail,id:4,detail_date:'2026-11-01'});
data.assignments[0].source='ADMIN';
data.assignments.push({id:5,detail_id:4,cadet_id:1,position:'CADET',source:'SELF'},
 {id:6,detail_id:1,cadet_id:2,position:'POC_LEAD',source:'SELF'});
data.attendance=[{assignment_id:5,status:'NO_SHOW',confirmed_at:'2026-11-01'},
 {assignment_id:1,status:'LATE',confirmed_at:'2026-12-08'},{assignment_id:6,status:'PENDING'}];
const report=rows();
assert.equal(report.assignments.length,3);
const progress=(group,metric)=>report.progress.find(r=>r.Group===group&&r.Metric===metric);
assert.equal(progress('Flight · Alpha','Attendance')['Change (pp)'],100);
assert.equal(progress('All selected','Reviewed')['Current %'],50);
assert.equal(progress('GMC · AS 100','Self-signup')['Change (pp)'],-100);
assert.equal(progress('POC','Attendance')['Current %'],'—');
assert.equal(progress('All selected','Participation').Through,'2026-12-11');
assert.equal(progress('All selected','Participation')['Prior through'],'2026-11-11');
assert.equal(rows({classification:'GMC'}).progress.some(r=>r.Group==='POC'),false);
assert.equal(rows({from:'2026-12-20'}).progress.length,0);
console.log('Progress rates, group filters, partial periods and missing denominators passed');
