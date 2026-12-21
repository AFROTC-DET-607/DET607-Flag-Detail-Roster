const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 for(const cls of ['GMC','POC']){
 const page=await browser.newPage({viewport:{width:390,height:844}});
 page.setDefaultTimeout(3000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const read=f=>fs.readFileSync(f,'utf8');
 await page.setContent(read('index.html').replace(/<script[^]*?<\/script>/g,'').replace(/<link[^>]*>|<img[^>]*>/g,''));
 await page.addStyleTag({content:read('styles.css').replace(/^@import[^\n]*/,'')});
 await page.evaluate(cls=>{
  const requests=document.querySelector('#requests'),dialog=document.querySelector('#modal');
  document.body.replaceChildren(requests,dialog);
  requests.classList.add('active-view');
  window.modal=html=>{document.querySelector('#modal-content').innerHTML=html;dialog.classList.add('show')};
  window.dismissPortalModal=()=>dialog.classList.remove('show');
  window.det607CurrentProfile={id:'me',cadet_type:cls,admin_level:'NONE'};
  window.det607Period={inRange:()=>true};
  window.det607PortalToday=()=> '2098-01-01';
  window.overviewClock=()=> '0700';
  window.currentRequest=()=>true;
  window.toast=()=>{};
  window.calls=[]; window.mine=['coverage','swap'];
  const row={detail_date:'2098-01-06',detail_type:'REVEILLE',report_time:'08:25',ceremony_time:'08:30',assignment_id:'own',status:'OPEN',requester_id:'another',requester_type:cls,can_accept:true,id:'other'};
  window.det607Supabase={rpc:async(name,args)=>{
    calls.push(name);
    if(name.endsWith('_requests'))return {data:mine.some(k=>name.includes(k))?[row,{...row,id:'mine',requester_id:'me',can_accept:false}]:[row]};
    if(name.startsWith('get_my'))return {data:[{...row,detail_date:'2098-01-07'}]};
    return {data:'id'};
  },functions:{invoke:async()=>({error:'offline'})},auth:{getSession:async()=>({data:{session:null}})}};
 },cls);
 await page.addScriptTag({content:read('coverage.js')});
 await page.evaluate(()=>{
   const d={date:'2098-01-06',type:'Reveille',cadetIds:['me']};
   const badge=document.createElement('div');
   badge.id='example';
   badge.innerHTML=det607PendingBadge(d)+det607PendingBadge({...d,type:'Retreat'});
   document.body.append(badge);
 });
 const mark=page.locator('#example [data-pending-shift]');
 assert.equal(await mark.first().textContent(),'Coverage and swap pending');
 assert.equal(await mark.last().textContent(),'');
 for(const kind of ['coverage','swap']){
 await page.click('#new-'+kind+'-request');
 await page.fill('#'+kind+'-reason','Test');
 await page.click('#save-'+kind+'-request');
 await page.click('[data-'+kind+'-cancel]');
 assert(!await page.evaluate(k=>calls.includes('cancel_'+k+'_request'),kind));
 await page.evaluate(k=>window.mine=mine.filter(x=>x!==k),kind);
 await page.click('#confirm-coverage-cancel');
 assert.equal(await mark.first().textContent(),kind==='coverage'?'Swap pending':'');
 await page.click('[data-'+kind+'-accept]');
 await page.click(kind==='swap'?'#confirm-swap':'#confirm-coverage-accept');
 await page.waitForSelector('#modal.show',{state:'detached'});
 for(const action of ['create','cancel','accept'])assert((await page.evaluate(()=>calls)).includes(action+'_'+kind+'_request'));
 }
 assert.deepEqual(errors,[]);
 await page.close();
 console.log(cls+' mobile request, cancel and accept passed');
 }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
