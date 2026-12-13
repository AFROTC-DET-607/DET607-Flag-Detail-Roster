const assert = require('node:assert/strict');
const fs = require('node:fs');
const src = fs.readFileSync('counseling.js','utf8');
const sql = fs.readFileSync('supabase/migrations/0066_review_counseling.sql','utf8');
const notice = sql.split('$notice$')[1].replaceAll('\r\n','\n');
assert.match(notice,/Accountability Rule/);
assert.match(notice,/24 hours/);
assert.doesNotMatch(notice,/make up this missed shift/i);
const elements = {};
const el = selector => elements[selector] ||= {classList:{add(){},remove(){}},parentElement:{}};
const calls = [];
const draft = {id:null,stage:1,semester_id:'term',no_show_count:1,assignment_id:'a',
  cadet_id:'recipient',status:'DRAFT',drafted_text:notice,counseling_kind:'FLAG_DETAIL_NO_SHOW'};
let saved;
const client = {rpc:async (name,args)=>{
  calls.push(name);
  if(name==='sign_my_counseling'){
    assert.equal(args.explanation,'');
    assert.equal(args.dispute,null);
    return {};
  }
  assert.equal(name,'review_no_show_counseling');
  if(!args.reviewed_notice)return {data:draft};
  assert.equal(args.expected_template,'term:1:'+notice);
  saved={...draft,id:'case',status:'AWAITING_CADET_SIGNATURE',drafted_text:args.reviewed_notice};
  return {data:saved};
}};
const {state,generateNoShowCounseling,openCase}=require('node:vm').runInNewContext(
  src.slice(src.indexOf('  const state'),src.indexOf("  document.addEventListener('det607:profile'"))+
  '\nloadCases=async()=>{};sendSignatureEmail=async()=>calls.push("email");({state,generateNoShowCounseling,openCase})',
  {calls,portalDate:()=> 'Tue, Dec 8, 2026',document:{querySelector:el},window:{det607Supabase:client,toast(){}},confirm:()=>true});
const html=()=>el('#modal-content').innerHTML;
(async()=>{
  state.assignments=[{id:'a',detail_date:'2026-12-08',detail_type:'RETREAT',profiles:{full_name:'Example'}}];
  state.profile={id:'admin',admin_level:'SUPER_ADMIN'};
  await generateNoShowCounseling('a');
  assert.match(html(),/Review before sending/);
  assert.equal(el('#notice-editor').value,notice);
  el('#cancel-notice').onclick();
  assert.deepEqual(calls,['review_no_show_counseling']);
  await generateNoShowCounseling('a');
  const edited=notice.replace('Review the monthly','Check the monthly')+'\nAdmin edit <test>';
  el('#notice-editor').value=edited;
  await el('#issue-notice').onclick();
  assert.deepEqual(calls.slice(2),['review_no_show_counseling','email']);
  assert.equal(saved.drafted_text,edited);
  state.cases=[saved];
  openCase('case');
  const panel=()=>html().match(/<div class="counseling-template"[^>]*>(.*?)<\/div>/s)[1];
  const admin=panel();
  assert.match(admin,/Admin edit &lt;test&gt;/);
  state.profile={id:'recipient',full_name:'Example',cadet_type:'GMC'};
  openCase('case');
  assert.equal(panel(),admin);
  assert.equal(html().match(/Accountability Rule/g).length,1);
  assert.equal(html().match(/type="checkbox"/g).length,1);
  assert.equal(html().match(/<textarea/g).length,1);
  assert.match(html(),/My signature acknowledges receipt of this notice/);
  assert.match(html(),/Your explanation \(optional\)/);
  assert.doesNotMatch(html(),/disagree|i accept|dispute|original signed|supervisor remarks/i);
  el('#cadet-explanation').value='';
  await el('#sign-counseling').onclick();
  assert.equal(calls.at(-1),'email');
  el('#cadet-acknowledge').checked=true;
  await el('#sign-counseling').onclick();
  assert.equal(calls.at(-1),'sign_my_counseling');
  console.log('Preview, cancellation, edited notice, delivery order and cadet acknowledgment passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
