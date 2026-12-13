const assert=require('node:assert/strict');
const src=require('node:fs').readFileSync('app.js','utf8');
const {scheduleCapacity,overviewMonth}=require('node:vm').runInNewContext(
  src.slice(src.indexOf('function openPositions'),src.indexOf('function toast'))+
  src.slice(src.indexOf('function scheduleCapacity'),src.indexOf('let overviewRange'))+
  '({scheduleCapacity,overviewMonth})');
const totals=[32,32,38,34,34,36,34,36,36,32,36,36];
for(const [i,total] of totals.entries()){
  const month='2027-'+String(i+1).padStart(2,'0');
  assert.equal(scheduleCapacity(overviewMonth(month+'-01'),[]).total,total);
}
const rows=[];
for(let i=1;i<=31;i++){
  const date='2026-12-'+String(i).padStart(2,'0');
  if([0,5,6].includes(new Date(date).getUTCDay()))continue;
  for(const type of ['Reveille','Retreat'])rows.push({date,type,time:type==='Retreat'?'1530':'0830',cadetIds:[]});
}
for(const d of [...rows.slice(0,5),...rows.slice(-4)])d.cadetIds=['a'];
const audit=()=>scheduleCapacity(overviewMonth('2026-12-01'),rows,'2026-12-13','1200');
assert.deepEqual({...audit()},{total:38,active:38,blocked:0,missing:0,extra:0,filled:9,gmcOpen:68,pocOpen:24});
rows.at(-1).blocked=true;
assert.equal(audit().active,37);
assert.equal(audit().filled,8);
assert.equal(audit().pocOpen,23);
rows[1]=rows[0];
assert.equal(audit().missing,1);
assert.equal(audit().extra,1);
assert.equal(scheduleCapacity({start:'2028-02-29',end:'2028-02-29'},[]).total,2);
