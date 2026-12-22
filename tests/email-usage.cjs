const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync('index.html','utf8');
const nodes={}, events={};
const node=()=>({classList:{contains:()=>false},append(){},replaceChildren(){}});
for(const [,key] of html.matchAll(/id="mail-([^"]+)"/g))nodes['mail-'+key]=node();
let calls=0;
const window={det607CurrentProfile:{admin_level:'NONE'},det607Supabase:{rpc:async function(name){
  if(name==='det_access_health')return {data:{scheduler:true,permissions:0,mismatches:0,unlinked:0,delayed:1,failed:0}};
  assert.equal(name,'det_email_usage');calls++;
  return {data:{used:74,queued:122,accepted:71,failed:2,day:'2026-12-13',groups:[{kind:'SCHEDULE_PUBLISHED',waiting:90,sent:0,errors:0}],reminders:16}};
}}};
nodes['mail-status'].style={};nodes['mail-health'].style={};
vm.runInNewContext(fs.readFileSync('email-usage.js','utf8'),{window,document:{
  getElementById:id=>nodes[id],addEventListener:(event,cb)=>events[event]=cb,createElement:node},setInterval(){}});
(async()=>{
  for(const role of ['NONE','ADMIN','SUPER_ADMIN']){
    window.det607CurrentProfile.admin_level=role;
    events['det607:profile']();
    assert.equal(nodes['mail-nav'].hidden,role!=='SUPER_ADMIN');
    await window.loadMailUsage();
  }
  assert.equal(calls,1);assert.match(nodes['mail-health'].textContent,/1 account emails waiting/);
  assert.equal(nodes['mail-used'].textContent,'74 / 100');
  assert.equal(nodes['mail-queued'].textContent,122);
  assert.match(nodes['mail-left'].textContent,/0 available for routine/);
  assert.equal(nodes['mail-body'].hidden,false);
  window.det607CurrentProfile.admin_level='NONE';
  events['det607:profile']();
  assert.equal(nodes['mail-body'].hidden,true);
  for(const slug of ['invite-cadet','send-notification','admin-password-reset','request-notification']){
    const src=fs.readFileSync('supabase/functions/'+slug+'/index.ts','utf8');
    assert.ok(src.includes('queue_det_mail')&&!src.includes('api.resend.com'));
  }
})().catch(e=>{console.error(e);process.exitCode=1});
