const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const ts=require('node:module').stripTypeScriptTypes;
const secret='c'.repeat(64), email='test@example.invalid';
let handle, saved=false, attempts=0, result;
const mock={
  rpc:async (name,args)=>{
    assert.equal(name,'det_setup_access');
    if(saved || args.secret!==secret) return {data:null};
    return {data:{id:'cadet',email}};
  },
  auth:{admin:{updateUserById:async(id,body)=>{
    assert.equal(id,'cadet');assert.equal(body.email_confirm,true);
    attempts++; saved=true;return {};
  }}}
};
vm.runInNewContext(ts(fs.readFileSync('supabase/functions/accept-invite/index.ts','utf8').split('\n').slice(1).join('\n')),{
  Response,TextEncoder,Deno:{serve:fn=>handle=fn,env:{get:()=>''}},createClient:()=>mock
});
const post=async body=>(await handle(new Request('https://example.invalid',{method:'POST',body:JSON.stringify(body)}))).json();
const form={closest:()=>({querySelector:()=>({})}),insertAdjacentHTML(){},querySelector:()=>({})};
const client={functions:{invoke:async (_,args)=>({data:await post(args.body)})},
  auth:{signInWithPassword:async args=>({data:{session:args.email}})}};
const src=fs.readFileSync('live-auth.js','utf8');
const open=vm.runInNewContext(src.slice(src.indexOf('async function openSetupLink'),src.indexOf('async function restorePortalSession'))+';openSetupLink',{
  supabaseClient:client,authScreen:{},appShell:{},authForm:form,authStatus(){},showSetup(){},
  document:{querySelector:()=>({value:'a test password'})},location:{},history:{replaceState(){}},
  sessionStorage:{removeItem(){}},applySession:s=>{result=s}
});
(async()=>{
  assert.equal((await post({secret:'bad'})).status,'invalid');
  assert.equal((await post({secret,password:'short'})).status,'password');
  await open(secret);await open(secret);assert.equal(attempts,0);
  await form.onsubmit({preventDefault(){}});
  assert.equal(result,email);assert.equal(attempts,1);
  assert.equal((await post({secret,password:'cannot change it'})).status,'invalid');
  assert.equal(attempts,1);
  console.log('Invitation preview, password creation, sign-in and replay tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
