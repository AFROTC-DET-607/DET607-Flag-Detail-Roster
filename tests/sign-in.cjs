const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync('live-auth.js','utf8');
let handler,result,status,session;
const button={},input={value:'test@example.invalid'};
const context={document:{querySelector:()=>input},$:()=>input,authForm:{addEventListener:(_,f)=>handler=f,querySelector:()=>button},
 authStatus:m=>status=m,applySession:s=>session=s,supabaseClient:{auth:{signInWithPassword:async()=>{if(!result)throw Error();return result}}}};
const start=src.indexOf("authForm.addEventListener('submit'");
vm.runInNewContext(src.slice(start,src.indexOf("document.addEventListener('click'",start)),context);
(async()=>{
 const run=()=>handler({preventDefault(){}});
 await run();assert.equal(button.disabled,false);assert.match(status,/connection/);
 result={error:{message:'Invalid login credentials'}};
 await run();assert.equal(button.disabled,false);assert.equal(session,undefined);
 result={data:{session:'signed-in'}};
 await run();assert.equal(session,'signed-in');
 console.log('Connection retry, failed sign-in and successful sign-in passed');
})().catch(e=>{console.error(e);process.exitCode=1});
