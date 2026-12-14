const fs=require('fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage();
 page.setDefaultTimeout(3500);
 page.on('pageerror',e=>console.log(e.message));
 const read=f=>fs.readFileSync(f,'utf8'), app=read('app.js'),live=read('live-auth.js');
 await page.setContent('<style>'+read('styles.css').replace(/^@import[^\n]*/,'')+read('month-planner.css')+'</style><button id="publish">Plan schedule</button>');
 await page.addScriptTag({content:app.slice(app.indexOf('function portalDate'),app.indexOf('function updateDateHints'))+live.slice(live.indexOf('function escapeRosterText'),live.indexOf('const notificationEventLabels'))+`
 window.det607CurrentProfile={admin_level:'SUPER_ADMIN'};
 function scheduleMonthValue(){return '2027-01'}
 window.called=[];
 const rows=['REVEILLE','RETREAT'].map(detail_type=>({detail_type,detail_date:'2027-01-04',report_time:'08:25:00',ceremony_time:'08:30:00'}));
 window.det607Supabase={rpc:async(name,{op,changes})=>{
   called.push(op);
   if(op==='save')for(const r of rows){r.blocked=changes.blocked;r.blocked_reason=changes.reason;r.attention_note=changes[r.detail_type].note}
   return {data:op==='list'?[{month:'2027-01-01',label:'Spring 2027',status:'DRAFT'}]:{month:'2027-01-01',rows}};
 }};
 `+read('month-planner.js')});
 for(const width of [1200,393]){
   await page.setViewportSize({width,height:760});
   const check=async()=>assert.equal(await page.locator('.plan-body').evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
   await page.click('#publish');await page.click('#plan-open');await check();
   await page.click('.plan-day');await check();await page.check('#plan-block');await page.fill('#plan-reason','Holiday');await page.click('[form="plan-form"]');
   await page.waitForSelector('.plan-block');
   await page.click('.plan-day');await page.uncheck('#plan-block');await page.fill('#REVEILLE-note','Half-staff');await page.click('[form="plan-form"]');
   await page.waitForSelector('.plan-slot b');
   await page.click('#plan-review');await check();assert.match(await page.innerText('.plan-body'),/Half-staff/);
   await page.click('#plan-publish'); // Browser dismisses the confirmation by default.
   await page.click('#plan-close');
 }
 assert(! (await page.evaluate(()=>called)).includes('publish'));
 console.log('Desktop and phone draft editing, review and cancellation passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
