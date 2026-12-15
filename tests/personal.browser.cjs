const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage();
 page.setDefaultTimeout(4500);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const read=f=>fs.readFileSync(f,'utf8');
 const html=read('index.html').replace(/<script[^]*?<\/script>/g,'').replace(/<link[^>]*>/g,'').replace(/<img[^>]*>/g,'');
 await page.setContent(html);
 for(const file of ['styles.css','friday-schedule.css','workload-report.css','reports.css','schedule-tools.css']){
   if(fs.existsSync(file))await page.addStyleTag({content:read(file).replace(/^@import[^\n]*/,'')});
 }
 const live=read('live-auth.js'),app=read('app.js');
 const cut=(src,a,b)=>src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)));
 await page.addScriptTag({content:cut(app,'function openPositions','function toast')+cut(app,'function portalDate','function updateDateHints')+
 cut(live,'function detailLabel','function dismissPortalModal')+cut(live,'function weekdayDetailDate','const notificationEventLabels')+
 cut(live,'function detailIsSelectedByProfile','async function monthlyShiftCounts')+cut(live,'function rosterDetails','async function loadLiveRoster')+`
 function modal(html){document.querySelector('#modal-content').innerHTML=html;document.querySelector('#modal').classList.add('show')}
 function easternDateKey(){return '2026-12-14'} function overviewClock(){return '0700'} function upcomingDetail(){return true}
 function renderDashboard(){} function scheduleMonthValue(){return '2026-12'}
 window.det607Period={inRange:()=>true};window.det607CurrentProfile={id:'me',full_name:'Test'};
 const rows=[0,1,2,3].map(i=>({detail_id:'id'+i,detail_date:'2026-12-1'+(5+i),detail_type:i===1?'RETREAT':'REVEILLE',report_time:'08:25',ceremony_time:'08:30',cadet_ids:i===2?['other']:i===3?['me','a','b']:['me'],cadet_names:i===3?['Test','A','B']:['Test'],poc_name:i===3?'C':'',attention_note:i===0?'Half-staff':''}));
 const supabaseClient={rpc:async()=>({data:rows}),from:()=>({select(){return this},eq(){return this},is(){return this},in:async()=>({data:rows.map((r,i)=>({detail_id:r.detail_id,cadet_id:i===2?'other':'me',source:i===0?'ADMIN':'SELF'}))})})};
 const data={details:rosterDetails(rows)};
 data.details[0].origin='Admin assigned';data.details[1].origin='Self-selected';
 document.querySelector('#session-loading').hidden=true;document.querySelector('#app-shell').hidden=false;
 document.querySelector('#auth-screen').hidden=true;document.querySelector('#dashboard').classList.remove('active-view');
 document.querySelector('#open').classList.add('active-view');
 for(const id of ['assign-cadet','block-date'])document.getElementById(id).hidden=true;
 document.querySelector('#page-title').textContent='Open flag detail positions';
 renderOpen();
 `+read('my-schedule.js')});
 assert.deepEqual(errors,[]);
 for(const width of [320,375,393,430,768,1250]){
   await page.setViewportSize({width,height:845});
   const overflow=await page.evaluate(()=>[...document.querySelectorAll('#open-details,#open-details article,#open-details button,.card-main,.card-actions')].filter(n=>n.getBoundingClientRect().right>innerWidth+1 || n.scrollWidth>n.clientWidth+2).map(n=>n.className));
   assert.deepEqual(overflow,[],width+' '+overflow);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,'page overflow at '+width);
 }
 assert.equal(await page.locator('#open-details article').count(),3);
 assert.match(await page.innerText('#open-details'),/Admin assigned/);
 await page.setViewportSize({width:393,height:845});
 const green=page.locator('#open-details .selected-shift-button');
 assert.deepEqual(await green.allTextContents(),['Assigned shift','Selected shift']);
 assert.equal(new Set(await green.evaluateAll(els=>els.map(e=>getComputedStyle(e).backgroundColor))).size,1);
 await page.click('#my-month');
 await page.waitForSelector('#my-ics');
 assert.equal(await page.locator('.my-shift').count(),3);
 for(const ext of ['ics','csv']){
   const [file]=await Promise.all([page.waitForEvent('download'),page.click('#my-'+ext)]);
   const text=read(await file.path());
   assert.match(text,/Admin assigned/);assert.match(text,/Self-selected/);assert.match(text,/Half-staff/);
   if(ext==='ics'){
     assert.equal(text.match(/BEGIN:VEVENT/g).length,3);
     assert.match(text,/20261215T132500Z/);assert.doesNotMatch(text,/UID:id2@/);assert.match(text,/UID:id3@/);
   }else assert.equal(text.trim().split('\r\n').length,4);
 }
 assert.deepEqual(errors,[]);
 console.log('Phone and desktop layouts, personal calendar and CSV downloads passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
