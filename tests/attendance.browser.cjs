const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
 const page=await browser.newPage({viewport:{width:393,height:850},timezoneId:'America/Los_Angeles'});
 page.setDefaultTimeout(4000);
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const read=f=>fs.readFileSync(f,'utf8');
 const html=read('index.html').match(/<section id="attendance"[^]*?<\/section>/)[0].replace('class="view"','class="view active-view"');
 await page.setContent('<style>'+read('styles.css').replace(/^@import[^\n]*/,'')+read('schedule-tools.css')+'</style><main><div id="calendar"></div>'+html+'</main>');
 await page.addScriptTag({content:`
 const profile={id:'me',cadet_type:'GMC',admin_level:'NONE'};
 const rows=['2026-12-08','2026-11-03','2026-12-14','2026-12-15','2026-12-07'].map((detail_date,i)=>({
 detail_date,assignment_id:String(i),detail_type:'REVEILLE',report_time:'08:25:00',cadet_name:'Example',cadet_id:'me',cadet_type:'GMC',is_own:true,status:i===4?'ATTENDED':'PENDING',confirmed_at:i===4?'2026-12-07':null}));
 window.det607PortalToday=()=> '2026-12-14';
 window.det607Period={inRange:d=>d.startsWith('2026-12')};
 window.det607PublishedKeys=()=>rows.map(r=>r.detail_date+'-REVEILLE');
 window.toast=()=>{};
 Date.now=()=>Date.parse('2026-12-14T12:24:00Z');
 window.det607Supabase={rpc:async(name,args)=>{
 if(name==='get_my_attendance_roster')return {data:rows};
 if(name==='check_in_to_my_detail')rows[+args.target_assignment_id].self_checked_in_at='2026-12-14T12:24:00Z';
 return {};
 }};
 const announce=()=>document.dispatchEvent(new CustomEvent('det607:profile',{detail:{profile}}));
 `+read('attendance-live.js')+';announce();'});
 assert.deepEqual(errors,[]);
 const live=read('live-auth.js');
 await page.addScriptTag({content:`
 const year=2026,month=11, data={blocked:{},details:[{id:'a',date:'2026-12-08',type:'Reveille',report:'0825',time:'0830',cadetIds:['me'],cadets:['Example','','']}]};
 window.det607CurrentProfile=profile;
 const easternDateKey=()=> '2026-12-14',isPastScheduleDate=d=>d<easternDateKey(),renderMonthlyWorkloadReport=()=>{},escapeRosterText=s=>s;
 document.body.insertAdjacentHTML('beforeend','<span id="month-title"></span>');
 `+live.slice(live.indexOf('function renderCalendar()'),live.indexOf('function renderOpen()'))+';renderCalendar();'});
 assert.deepEqual(errors,[]);
 assert.equal(await page.locator('#attendance-list [data-check-in]').count(),1);
 assert(await page.isVisible('#attendance-list [data-check-in="0"]'));
 await page.click('#attendance-backlog summary');
 assert(await page.isVisible('[data-check-in="1"]'));
 await page.click('#calendar [data-check-in="0"]');
 assert.match(await page.innerText('#attendance-list'),/Awaiting confirmation/);
 assert.equal(await page.locator('[data-check-in="0"]').count(),0);
 await page.evaluate(()=>{Date.now=()=>Date.parse('2026-12-14T12:25:00Z');window.renderAttendance()});
 assert(await page.isVisible('[data-check-in="2"]'));
 assert.equal(await page.locator('[data-check-in="3"], [data-check-in="4"]').count(),0);
 await page.evaluate(()=>{profile.cadet_type='POC';rows[0].is_own=false;rows[0].cadet_id='other';announce()});
 assert(await page.isVisible('[data-confirm-attendance="0"]'));
 assert.deepEqual(errors,[]);
 console.log('Late check-in, prior month, Eastern opening time, confirmation and mobile controls passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
