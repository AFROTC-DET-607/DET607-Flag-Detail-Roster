const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = name => fs.readFileSync(require.resolve('../'+name+'.js'),'utf8');
const app = source('app');
const fall = {id:'fall',label:'Fall 2026',start_date:'2026-08-01',end_date:'2026-12-31',active:true};
const spring = {id:'spring',label:'Spring 2027',start_date:'2027-01-01',end_date:'2027-05-31',active:false};
const controls = {};
const el = id => controls[id] ||= {replaceChildren(){}};
let month, changes=0, records=[fall,spring];
const context = {
  window:{det607PortalToday:()=> '2026-12-12',det607Supabase:{rpc:async name=>{
    assert.equal(name,'get_counseling_semesters');
    return {data:records};
  }}},
  document:{getElementById:el,dispatchEvent:()=>changes++},
  Option:class {}, CustomEvent:class {}, resetOverview(){},toast(){},selectScheduleMonth(key){month=key;}
};
vm.runInNewContext(app.slice(app.indexOf('function overviewMonth'),app.indexOf('function overviewClock'))+source('period'),context);
const p=context.window.det607Period;
(async()=>{
  const profile={id:'member'};
  await p.load(profile);
  assert.equal(month,'2026-12');
  assert.equal(el('report-to').value,'2026-12-31');
  assert.equal(el('next-month').disabled,true);
  el('previous-month').onclick();
  assert.equal(month,'2026-11');
  assert.equal(el('report-to').value,'2026-11-30');
  await p.load(profile);
  assert.equal(month,'2026-11');
  el('view-semester').onchange({target:{value:'spring'}});
  assert.equal(p.active.id,'fall');
  assert.equal(month,'2027-01');
  p.changeMonth('2026-12');
  assert.equal(month,'2027-01');
  assert.equal(p.inRange('2026-12-31'),false);
  el('period-current').onclick();
  assert.equal(month,'2026-12');
  records=[{...fall,active:false},{...spring,active:true}];
  await p.load(profile);
  assert.equal(month,'2027-01');
  assert.equal(changes,5);
  records=[{...spring,id:'partial',start_date:'2027-01-12',end_date:'2027-05-14',active:true}];
  await p.load(profile);
  assert.equal(p.range.start,'2027-01-12');
  p.changeMonth('2027-05');
  assert.equal(p.range.end,'2027-05-14');
  assert.equal(p.inRange('2027-05-14'),true);
  assert.equal(p.inRange('2027-05-15'),false);
  assert.equal(context.periodDefault(fall,'2027-02-09'),'2026-12');
  console.log('Semester defaults, preview, retention, activation, month navigation and boundary tests passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
