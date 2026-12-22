const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(3000);
  const read=f=>fs.readFileSync(f,'utf8');
  await page.setContent(read('index.html').replace(/<script[^]*?<\/script>|<link[^>]*>|<img[^>]*>/g,''));
  await page.addStyleTag({content:read('styles.css').replace(/^@import[^\n]*/,'')});
  await page.evaluate(()=>{
   document.getElementById('session-loading').hidden=true;
   window.authStatus=s=>document.getElementById('auth-message').textContent=s;
   window.det607Supabase={functions:{invoke:async(_,args)=>{
    window.last=args.body;
    return {data:args.body.action==='issue'?{status:'issued',code:'0012345678'}:{status:'saved'}};
   }}};
  });
  await page.addScriptTag({content:read('assisted-recovery.js')});
  await page.click('#use-code');await page.click('#cancel-code');
  assert(await page.isVisible('#forgot-password'));await page.click('#use-code');
  await page.fill('#code-email','test@example.invalid');await page.fill('#member-code','00123 45678');
  await page.fill('#code-pass','long test fixture');await page.fill('#code-confirm','different');
  await page.click('#redeem-code [type=submit]');assert.equal(await page.evaluate(()=>window.last),undefined);
  await page.fill('#code-confirm','long test fixture');await page.click('#redeem-code [type=submit]');
  assert.equal(await page.evaluate(()=>window.last.code),'0012345678');
  assert(await page.isVisible('#forgot-password'));
  await page.evaluate(()=>{document.getElementById('auth-screen').hidden=true;document.getElementById('app-shell').hidden=false;
   window.det607IssueCode({id:'member',full_name:'Test',email:'test@example.invalid'})});
  await page.fill('#issuer-password','fixture');await page.click('#issue-form [type=submit]');
  assert.equal(await page.evaluate(()=>window.last.action),'redeem');
  await page.check('#verified-member');await page.click('#issue-form [type=submit]');
  assert.equal(await page.textContent('#issue-form strong'),'00123 45678');
  await page.evaluate(()=>document.getElementById('modal').classList.remove('show'));
  assert(!(await page.textContent('#modal-content')).includes('00123'));
  console.log('Phone issue, close, matching passwords, leading zeroes and Forgot password passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
