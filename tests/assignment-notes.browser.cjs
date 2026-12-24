const fs=require('fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(3500);
  const read=f=>fs.readFileSync(f,'utf8');
  await p.setContent(read('index.html').replace(/<script[^]*?<\/script>|<link[^>]*>|<img[^>]*>/g,''));
  for(const f of ['styles.css','availability.css'])await p.addStyleTag({content:read(f).replace(/^@import[^\n]*/,'')});
  await p.evaluate(()=>{
    const profile=window.det607CurrentProfile={admin_level:'SUPER_ADMIN',id:'boss',active:true};
    for(const id of ['session-loading','auth-screen'])document.getElementById(id).hidden=true;
    document.querySelector('#app-shell').hidden=false;
    document.querySelector('#dashboard').classList.remove('active-view');
    document.querySelector('#assignment-notes').classList.add('active-view');
    let rows=[{member_id:'person',full_name:'Test Member',month_start:'2026-01-01',note:'Wednesday',updated_at:'stamp'}];
    window.calls=[];
    window.det607Supabase={rpc:async(name,args)=>{
      if(name==='get_my_month_availability')return {data:{note:'Tuesday',remaining:0,month_start:'2026-12-01'}};
      if(name==='admin_get_all_member_availability')return {data:rows};
      window.calls.push(args);
      if(args.operation==='delete')rows=[];
      else rows[0].note=args.note_text;
      return {};
    }};
  });
  for(const f of ['availability.js','assignment-notes.js'])await p.addScriptTag({content:read(f)});
  await p.evaluate(()=>{document.dispatchEvent(new Event('DOMContentLoaded'));document.dispatchEvent(new CustomEvent('det607:profile',{detail:{profile:window.det607CurrentProfile}}))});
  await p.click('[data-edit]');
  await p.fill('#manage-assignment-note textarea','Friday');
  await p.click('#manage-assignment-note [type=submit]');
  assert.equal(await p.textContent('.assignment-note-text'),'Friday');
  await p.click('[data-delete]');
  await p.click('#manage-assignment-note [type=button]');
  assert.equal(await p.evaluate(()=>calls.length),1);
  await p.click('[data-delete]');
  await p.click('#manage-assignment-note [type=submit]');
  assert.equal(await p.locator('[data-delete]').count(),0);
  assert.deepEqual(await p.evaluate(()=>calls.map(c=>[c.target_member,c.operation])),[['person','correct'],['person','delete']]);
  await p.evaluate(()=>document.getElementById('set-availability').click());
  await p.waitForSelector('#availability-dialog[open]');
  assert(await p.isDisabled('#save-availability'));
  assert.equal(await p.inputValue('#availability-note'),'Tuesday');
  assert.deepEqual(errors,[]);
  console.log('Mobile edit, cancel, delete, existing note and monthly limit passed');
 }finally{await browser.close()}
})();
