const assert = require('node:assert/strict');
const vm = require('node:vm');
const source = require('node:fs').readFileSync('live-auth.js','utf8');
const writes=[], notices=[], events=[];
let rejectOne=true;
const {saveRosterSlots,pendingRosterSlots}=vm.runInNewContext(
  source.slice(source.indexOf('function pendingRosterSlots'),source.indexOf('window.detailModal = async'))+
  '({saveRosterSlots,pendingRosterSlots})',{
    supabaseClient:{rpc:async(method,args)=>{
      const id=args.target_cadet_id || args.replacement_cadet_id;
      writes.push([method,id,args.current_cadet_id]);
      return {error:rejectOne && id==='b'?new Error('Position unavailable'):null};
    }},
    sendAssignmentNotification:async id=>{notices.push(id);if(id==='a')throw Error('Email unavailable')},
    deliverNotification:async payload=>notices.push(payload.recipientId),
    emailDetailDate:()=> 'Mon, Dec 14'
  });
const slot=(value,currentCadetId)=>({value,dataset:{currentCadetId}});
const rows=[slot('a'),slot('b'),slot('lead','old'),slot('unchanged','unchanged'),slot('')];
const save=()=>saveRosterSlots(rows,{id:'detail'},(row,state,message)=>events.push([row.value,state,message]),()=>{});
(async()=>{
  assert.equal(await save(),2);
  assert.deepEqual(writes.map(x=>x[1]),['a','b','lead']);
  assert.deepEqual(writes[2],['super_admin_replace_detail_assignment','lead','old']);
  assert.equal(rows[0].dataset.currentCadetId,'a');
  assert.equal(rows[2].dataset.currentCadetId,'lead');
  assert.equal(pendingRosterSlots(rows).length,1);
  assert.ok(events.some(([id,state])=>id==='a'&&state==='Email warning'));
  assert.ok(events.some(([id,state])=>id==='b'&&state==='Not saved'));
  rejectOne=false;
  assert.equal(await save(),1);
  assert.equal(await save(),0);
  assert.deepEqual(notices,['a','lead','old','b']);
  rows[0].value='replacement';
  assert.equal(await save(),1);
  assert.deepEqual(writes.at(-1),['super_admin_replace_detail_assignment','replacement','a']);
  console.log('Roster save, replacement, partial retry and email failure checks passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
