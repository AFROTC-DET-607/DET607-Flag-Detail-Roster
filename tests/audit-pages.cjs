const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('audit-log.js','utf8');
const html=fs.readFileSync('index.html','utf8');
assert.equal(html.match(/class="audit-pages"/g).length,2);
const node=()=>({value:'',innerHTML:'',addEventListener(k,f){this[k]=f},insertAdjacentHTML(_,s){this.innerHTML+=s}});
const bars=[node(),node()], nodes={}, calls=[];
const window={det607CurrentProfile:{admin_level:'SUPER_ADMIN'},det607Supabase:{
  async rpc(name,arg){
    assert.equal(name,'det_audit_page');
    calls.push(arg);
    const total=arg.search_text?0:521;
    const rows=Array.from({length:Math.min(arg.page_size,total-arg.start_row)},(_,i)=>({
      created_at:'2026-12-13',summary:'<test>'+String(i+arg.start_row),action:'insert',entity_type:'profiles'
    }));
    return {data:{snapshot:'801',types:['profiles'],total,rows}};
  }
}};
const ctx=vm.createContext({window,document:{querySelector:id=>nodes[id]=node(),querySelectorAll:()=>bars,addEventListener(){}},clearTimeout,setTimeout});
vm.runInContext(source,ctx);
(async()=>{
  const size=nodes['#audit-size'],list=nodes['#audit-log-list'];
  const count=()=> (list.innerHTML.match(/<article/g)||[]).length;
  for(const n of [10,50,100]){
    size.value=String(n);
    await size.change();
    assert.equal(count(),n);
    assert.match(bars[0].innerHTML,/Next/);
    assert.equal(bars[0].innerHTML,bars[1].innerHTML);
  }
  await ctx.loadAuditLog(6,false);
  assert.equal(count(),21);
  assert.equal(calls.at(-1).snapshot_id,'801');
  assert.match(list.innerHTML,/&lt;test&gt;500/);
  size.value='all';await size.change();
  assert.equal(count(),521);
  assert.equal(bars[0].innerHTML,'');
  nodes['#audit-log-search'].value='none';await window.det607LoadAuditLog();
  assert.equal(count(),0);
  assert.match(list.innerHTML,/No audit/);
  window.det607CurrentProfile.admin_level='ADMIN';
  const before=calls.length;await window.det607LoadAuditLog();assert.equal(calls.length,before);
  console.log('Audit pagination and role tests passed');
})().catch(e=>{console.error(e);process.exitCode=1});
