const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const id='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',other='bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb';
const target={id:other,active:true,onboarding_complete:true,email:'other@example.invalid',full_name:'Example'};
let actor,mail=[],updates=[],allowed=true,fail=false;
const caller={
 auth:{getUser:async()=>({data:{user:{id}}})},
 from(table){
  const q={select(){return q},eq(){return q},neq(){q.duplicate=true;return q},async maybeSingle(){
    if(table==='counseling_cases')return {data:{cadet_id:other,initiated_by:id,status:'AWAITING_CADET_SIGNATURE'}};
    assert.equal(table,'profiles');return {data:q.duplicate?null:target};
  }};return q;
 },
 rpc(name,args){
  if(name==='get_my_profile')return {maybeSingle:async()=>({data:actor})};
  if(name==='super_admin_update_cadet_email')return fail?{error:{message:'fixture'}}:{data:args.new_email};
  assert.equal(name,'det_request_notice');
  return {data:allowed?{id:other,requester_id:args.event_action==='CREATED'?id:other,accepted_by:id,
   detail_date:'2030-01-03',report_time:'08:25',ceremony_time:'08:30',status:args.event_action==='CREATED'?'OPEN':'ACCEPTED'}:null};
 }
};
// Service has no direct reads on roster or operational tables.
const service={auth:{admin:{async updateUserById(_,body){updates.push(body.email);return {}}}},
 async rpc(name,args){
  if(name==='request_mail_candidates')return {data:[{id:other}]};
  if(name==='det_reset_allowed')return {data:allowed};
  assert.equal(name,'queue_det_mail');mail.push(args);return {};
 }};
async function run(slug,body){
 const src=fs.readFileSync('supabase/functions/'+slug+'/index.ts','utf8');
 let handler;
 vm.runInNewContext(require('node:module').stripTypeScriptTypes(src.slice(src.indexOf('\n'))),{
  Response,console,createClient:(_,key,options)=>options?caller:service,
  Deno:{env:{get:k=>k==='SUPABASE_SECRET_KEYS'?'{}':k},serve:fn=>handler=fn}});
 return (await handler(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer fixture'},body:JSON.stringify(body)}))).status;
}
(async()=>{
 const reset='admin-password-reset',change='admin-update-cadet-email',notice='request-notification';
 const body={cadetId:other,email:'updated@example.invalid'};
 actor={active:true,admin_level:'NONE',cadet_type:'GMC'};
 assert.equal(await run(reset,body),403);assert.equal(await run(change,body),403);
 actor.admin_level='SUPER_ADMIN';
 allowed=false;assert.equal(await run(reset,body),409);
 assert.equal(await run(notice,{requestId:id,action:'RESOLVED'}),403);
 assert.equal(mail.length,0);
 allowed=true;assert.equal(await run(reset,body),200);
 assert.equal(mail[0].kind_in,'PASSWORD_RESET');
 assert.equal(await run(change,body),200);
 fail=true;assert.equal(await run(change,body),500);
 assert.deepEqual(updates,[body.email,body.email,target.email]);
 actor.admin_level='NONE';
 for(const action of ['CREATED','RESOLVED'])assert.equal(await run(notice,{requestId:other,action}),200);
 assert.equal(mail.length,4);
 actor.cadet_type='POC';
 assert.equal(await run('send-notification',{recipientId:other,eventType:'COUNSELING_SIGNATURE_REQUEST',entityType:'counseling_case',entityId:id,subject:'test',html:'fixture'}),200);
 assert.equal(mail.length,5);
 console.log('Reset, email update and rollback, peer notifications and counseling passed');
})().catch(e=>{console.error(e);process.exitCode=1});
