const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  page.setDefaultTimeout(3500);
  const read=f=>fs.readFileSync(f,'utf8');
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:read('index.html').replace(/<script[^]*?<\/script>|<link[^>]*>|<img[^>]*>/g,'')}));
  await page.goto('https://test.invalid/');
  for(const f of ['styles.css','resources.css'])await page.addStyleTag({content:read(f).replace(/^@import[^\n]*/,'')});
  for(const f of ['app.js','resources.js'])await page.addScriptTag({content:read(f)});
  const role=admin_level=>page.evaluate(level=>{
    for(const id of ['session-loading','auth-screen'])document.getElementById(id).hidden=true;
    document.getElementById('app-shell').hidden=false;
    const profile=window.det607CurrentProfile={id:level,admin_level:level,active:true};
    document.dispatchEvent(new CustomEvent('det607:profile',{detail:{profile}}));
    document.querySelector('#resources-nav').click();
  },admin_level);
  await role('USER');
  assert(await page.locator('#resources-nav').isHidden());
  assert.equal(await page.locator('#resources details').count(),0);
  await role('ADMIN');
  assert.deepEqual(errors,[]);
  const search=page.locator('#resources input[type=search]');
  await search.fill('waiver');
  assert(await page.locator('#resources summary').filter({hasText:'Grant a no-show waiver'}).isVisible());
  assert.equal(await page.locator('[data-go=reports]').count(),0);
  await search.fill('');
  await page.locator('.rc-list summary').click();
  await page.locator('.rc-list input').first().check();
  await role('ADMIN');
  assert(await page.locator('.rc-list input').first().isChecked());
  await role('SUPER_ADMIN');
  assert(!await page.locator('.rc-list input').first().isChecked());
  assert(await page.locator('[data-go=reports]').count());
  await page.emulateMedia({media:'print'});
  await page.evaluate(()=>{window.print=()=>{window.printOK=!document.querySelector('#mobile-sidebar').getClientRects().length && !document.querySelector('#roster').getClientRects().length && document.querySelectorAll('.rc-grid details[open]').length>=18}});
  await page.evaluate(()=>document.querySelector('[data-print]').click());
  assert(await page.evaluate(()=>window.printOK));
  await page.emulateMedia({media:'screen'});
  for(const width of [360,1280]){
    await page.setViewportSize({width,height:820});
    assert(await page.evaluate(()=>{const r=document.querySelector('#resources');return r.clientWidth>0 && r.scrollWidth<=r.clientWidth && r.getBoundingClientRect().right<=innerWidth+1}));
  }
  await page.locator('.rc-grid summary').filter({hasText:'Confirm attendance'}).click();
  await page.locator('[data-go=attendance]').click();
  assert(await page.locator('#attendance').isVisible());
  assert.deepEqual(errors,[]);
  console.log('Resource Center access, search, checklist isolation, print, responsive layout and navigation passed.');
 }finally{await browser.close()}
})();
