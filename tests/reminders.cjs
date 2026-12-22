const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const worker=fs.readFileSync('supabase/functions/detail-reminders/index.ts','utf8');
const src=require('node:module').stripTypeScriptTypes(worker.slice(worker.indexOf('function message')));
const browser=fs.readFileSync('live-auth.js','utf8');
assert.doesNotMatch(browser,/scheduleAssignmentReminder/);
let handle,failed=true,eligible=false;
const jobs=[24,1].map(hours_before=>({id:'id'+hours_before,hours_before,kind:'DETAIL_REMINDER',email:'mock@example.org',detail_type:'REVEILLE',report_time:'08:25:00',ceremony_time:'08:30:00',detail_date:'2027-02-01'}));
const results=[],sent=[];
vm.runInNewContext(src,{
  Deno:{serve:fn=>handle=fn,env:{get:()=> 'test'}},Response,AbortSignal,setTimeout:fn=>fn(),
  createClient:()=>({auth:{admin:{generateLink:async()=>({data:{properties:{hashed_token:'fixture'},user:{id:'member'}}})}},rpc:async(name,args)=>{
    if(name==='claim_detail_reminders')return args.ticket.startsWith('0')?{error:{code:'denied'}}:{data:{mode:'send',jobs}};
    if(name==='det_reset_allowed')return {data:eligible};
    if(name==='det_issue_setup')return {data:'c'.repeat(64)};
    assert.equal(name,'complete_det_mail');results.push(args);return {};
  }}),
  fetch:async(url,args)=>{sent.push(args);return {ok:!failed,status:429,json:async()=>({})}}
});
(async()=>{
 const run=ticket=>handle({method:'POST',json:async()=>({ticket})});
 assert.equal((await run('0'.repeat(36))).status,403);
 assert.equal(sent.length,0);
 await run('1'.repeat(36));
 assert.equal(results[0].failure,'provider 429');
 failed=false;
 await run('2'.repeat(36));
 assert.equal(results[2].failure,null);
 assert.equal(sent[0].headers['Idempotency-Key'],sent[2].headers['Idempotency-Key']);
 assert.notEqual(sent[0].headers['Idempotency-Key'],sent[1].headers['Idempotency-Key']);
 assert.match(JSON.parse(sent[0].body).subject,/24-hour.*Monday, February 1, 2027/);
 assert.match(JSON.parse(sent[1].body).subject,/One-hour/);
 jobs.splice(0,jobs.length,{id:'invite',kind:'INVITE',email:'test@example.invalid',html:'<a href="DET607_SECURE_LINK">Setup</a>'});
 await run('3'.repeat(36));
 assert.match(JSON.parse(sent[4].body).html,/#setup=c{64}.*seven days/);
 jobs.splice(0,jobs.length,{id:'reset',kind:'PASSWORD_RESET',member:'member',email:'test@example.invalid',html:'<a href="DET607_SECURE_LINK">Reset</a>'});
 await run('4'.repeat(36));
 assert.equal(sent.length,5);
 eligible=true;
 await run('5'.repeat(36));
 assert.match(JSON.parse(sent[5].body).html,/type=recovery.*token_hash=fixture/);
 console.log('Reminder worker authorization, retry, deduplication and date tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
