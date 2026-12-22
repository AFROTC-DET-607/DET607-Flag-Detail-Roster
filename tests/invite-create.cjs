const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=require('node:module').stripTypeScriptTypes(fs.readFileSync('supabase/functions/invite-cadet/index.ts','utf8').split('\n').slice(1).join('\n'));
let handle,level,existing,created=0,queued=0;
const caller={
 auth:{getUser:async()=>({data:{user:{id:'actor'}}})},
 from:t=>{assert.equal(t,'profiles');return {select:()=>({eq:()=>({maybeSingle:async()=>({data:existing})})})}},
 rpc:(name,args)=>{
   if(name==='get_my_profile')return {maybeSingle:async()=>({data:{active:true,admin_level:level}})};
   assert.equal(name,'admin_create_invited_cadet_profile');
   assert.equal(args.target_id,'cadet');return {};
 }
};
const service={
 auth:{admin:{generateLink:async()=>{created++;return {data:{user:{id:'cadet'}}}}}},
 rpc:async(name,args)=>{assert.equal(name,'queue_det_mail');assert.equal(args.person,'cadet');queued++;return {}}
};
vm.runInNewContext(src,{Response,console,Deno:{serve:fn=>handle=fn,env:{get:k=>k==='SUPABASE_SECRET_KEYS'?'{}':k}},
 createClient:(url,key,opts)=>opts?caller:service});
const run=async()=> (await handle(new Request('https://example.invalid',{method:'POST',headers:{Authorization:'Bearer test'},body:JSON.stringify({fullName:'Test',email:'test@example.invalid',cadetType:'GMC'})}))).status;
(async()=>{
 level='NONE';assert.equal(await run(),403);
 level='ADMIN';assert.equal(await run(),200);
 existing={id:'cadet',active:true,onboarding_complete:false};
 level='SUPER_ADMIN';assert.equal(await run(),200);
 existing.onboarding_complete=true;assert.equal(await run(),409);
 existing.active=false;existing.onboarding_complete=false;assert.equal(await run(),409);
 assert.equal(created,1);assert.equal(queued,2);
 console.log('New invite, resend, non-admin, completed and inactive account checks passed');
})().catch(e=>{console.error(e);process.exitCode=1});
