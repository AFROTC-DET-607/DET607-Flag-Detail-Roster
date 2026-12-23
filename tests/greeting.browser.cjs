const fs=require('fs'), assert=require('node:assert/strict'), {chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try {
  const p=await browser.newPage({timezoneId:'America/Los_Angeles'});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.route('**/*',r=>r.fulfill({contentType:'text/html',body:fs.readFileSync('index.html','utf8').replace(/<script[^]*?<\/script>|<link[^>]*>|<img[^>]*>/g,'')}));
  await p.goto('https://test.invalid/');
  await p.clock.install({time:new Date('2026-12-22T16:59:00Z')});
  await p.clock.pauseAt(new Date('2026-12-22T16:59:59Z'));
  await p.addScriptTag({content:fs.readFileSync('app.js','utf8')});
  await p.evaluate(()=>{window.det607CurrentProfile={full_name:'Test Cadet'};window.dispatchEvent(new Event('pageshow'))});
  const check=async text=>assert.equal(await p.locator('#page-title').textContent(),text);
  await check('Good morning, Test Cadet.');
  await p.clock.runFor(1000);
  await check('Good afternoon, Test Cadet.');
  await p.clock.fastForward(5*3600000);
  await check('Good evening, Test Cadet.');
  await p.clock.fastForward(59*60000);
  await check('Good evening, Test Cadet.');
  await p.evaluate(()=>showView('attendance'));
  await p.clock.fastForward(361*60000);
  await check('Attendance and accountability');
  assert.match(await p.locator('#today-label').textContent(),/Wednesday, December 23, 2026/);
  await p.evaluate(()=>showView('dashboard'));
  await check('Good morning, Test Cadet.');
  await p.clock.setSystemTime(new Date('2027-06-15T21:59:00Z'));
  await p.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await check('Good evening, Test Cadet.');
  assert.deepEqual(errors,[]);
  console.log('Eastern noon, 1700, 1759, midnight, daylight saving, return and page titles passed');
 }finally{await browser.close()}
})();
