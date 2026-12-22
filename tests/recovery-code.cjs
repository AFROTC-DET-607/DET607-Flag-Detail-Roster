const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const token=id=>'header.'+Buffer.from(JSON.stringify({session_id:id})).toString('base64url')+'.signature';
let run,role='SUPER_ADMIN',saved=0,closed=0,digest=null,who='issuer';
const caller={auth:{getUser:async()=>({data:{user:{id:who,email:'admin@example.invalid'}}})},
 rpc:()=>({maybeSingle:async()=>({data:{active:true,admin_level:role}})})};
const proof={auth:{
 signInWithPassword:async({password})=>password==='correct'?{data:{user:{id:'issuer'},session:{access_token:token('fresh')}}}:{error:{}},
 signOut:async({scope})=>{assert.equal(scope,'local');closed++}
}};
const service={rpc:async(name,args)=>{
 if(name==='det_issue_code'){
  assert.equal(args.proof_id,'fresh');assert.equal(args.login_id,'live');assert.equal(args.actor,'issuer');
  assert.match(args.code_digest,/^[a-f0-9]{64}$/);digest=args.code_digest;return {data:true};
 }
 assert.equal(name,'det_claim_code');
 if(args.code_digest!==digest)return {data:null};
 digest=null;return {data:'member'};
},auth:{admin:{updateUserById:async(id,body)=>{assert.equal(id,'member');assert.equal(body.password,'test-only long password');saved++;return {}}}}};
const src=fs.readFileSync('supabase/functions/assisted-recovery/index.ts','utf8');
vm.runInNewContext(require('node:module').stripTypeScriptTypes(src.slice(src.indexOf('\n'))),{
 Response,TextEncoder,crypto,atob,Deno:{serve:f=>run=f,env:{get:k=>k}},
 createClient:(url,key,options)=>options.global?caller:key==='SUPABASE_ANON_KEY'?proof:service});
async function post(body,auth=true){
 const response=await run(new Request('https://example.invalid',{method:'POST',headers:auth?{authorization:'Bearer '+token('live')}:{},body:JSON.stringify(body)}));
 assert.equal(response.headers.get('cache-control'),'no-store');return response.json();
}
(async()=>{
 const issue={action:'issue',person:'member',verified:true,password:'correct'};
 assert.equal((await post(issue,false)).status,'denied');
 assert.equal((await post({...issue,verified:false})).status,'denied');
 assert.equal((await post({...issue,person:who})).status,'denied');
 role='ADMIN';assert.equal((await post(issue)).status,'denied');role='SUPER_ADMIN';
 assert.equal((await post({...issue,password:'bad'})).status,'reauth');
 const {code}=await post(issue);assert.match(code,/^\d{10}$/);assert.equal(closed,1);
 const redeem={action:'redeem',email:'member@example.invalid',code,password:'test-only long password',person:'wrong'};
 assert.equal((await post({...redeem,password:'short'},false)).status,'password');
 assert.equal((await post(redeem,false)).status,'saved');
 assert.equal((await post(redeem,false)).status,'invalid');assert.equal(saved,1);
 console.log('Identity check, admin reauthentication, no-cache, redemption and replay passed');
})().catch(e=>{console.error(e);process.exitCode=1});
