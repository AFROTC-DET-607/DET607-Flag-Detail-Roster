const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync(require.resolve('../app.js'), 'utf8');
const { overviewMonth, overviewSummary } = vm.runInNewContext(
  source.slice(source.indexOf('function openPositions'), source.indexOf('function toast')) +
  source.slice(source.indexOf('function overviewMonth'), source.indexOf('let overviewRange')) +
  '({overviewMonth, overviewSummary})'
);
const today = '2026-12-12';
const range = overviewMonth(today);
assert.equal(range.start, '2026-12-01');
assert.equal(range.end, '2026-12-31');
assert.equal(overviewMonth('2028-02-12').end, '2028-02-29');
const admin = {id:'a', admin_level:'SUPER_ADMIN', cadet_type:'POC'};
const details = [];
for(let n=1;n<=31;n++){
  const date = '2026-12-'+String(n).padStart(2,'0');
  if (![1,2,3,4].includes(new Date(date).getUTCDay())) continue;
  for (const time of ['1530','0830']) details.push({date,time,id:date+time,cadetIds:[],cadets:['','','']});
}
for(const row of details.slice(-7)) row.pocId='b';
const summary = (profile,rows,dates=range) => overviewSummary(rows,profile,dates,today,'1200',
  [{status:'OPEN',detail_date:today},{status:'OPEN',detail_date:'2026-12-01'},{status:'APPROVED',detail_date:today},{status:'OPEN',detail_date:today,ceremony_time:'08:30'}],
  ['AWAITING_CADET_SIGNATURE','SIGNED_AWAITING_REVIEW','DISPUTED_AWAITING_REVIEW','COMPLETED'].map(status=>({status,date:today})));
const result = summary(admin,[...details,details[0],{...details[1],id:'blocked',blocked:true},{...details[0],id:'outside',date:'2027-01-01'}]);
assert.equal(result.visible.length,38);
assert.equal(result.capacity,152);
assert.equal(result.filled,7);
assert.equal(result.upcoming.length,24);
assert.equal(result.open,89);
assert.equal(result.personal.length,0);
assert.equal(result.upcoming[0].time,'0830');
assert.equal(result.pending.length,1);
assert.equal(result.reviews.length,2);
assert.equal(summary({...admin,id:'b',admin_level:'NONE'},details).upcoming.length,7);
assert.equal(summary(admin,details,{start:'2026-12-14',end:'2026-12-14'}).upcoming.length,2);
assert.equal(summary(admin,details.slice(0,2).map(d=>({...d,date:today}))).upcoming.length,1);
assert.equal(summary(admin,[]).capacity,0);
console.log('Overview range, capacity, vacancies, reviews, time, scope and deduplication passed');
