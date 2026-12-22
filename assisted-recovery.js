(()=>{
 const el=id=>document.getElementById(id);
 const invoke=async body=>{
  try{
   const {data,error}=await window.det607Supabase.functions.invoke('assisted-recovery',{body});
   if(!error&&data)return data;
  }catch{}
  return {status:'unavailable'};
 };
 const password=(label,id,auto)=>`<label>${label}<span class="password-field"><input id="${id}" type="password" autocomplete="${auto}" required><button type="button" class="password-toggle" data-password-toggle="${id}" aria-pressed="false">Show</button></span></label>`;
 window.det607IssueCode=member=>{
  const dialog=el('modal'),content=el('modal-content');
  content.innerHTML=`<p class="eyebrow">ACCOUNT RECOVERY</p><h2>Verify identity</h2>
    <p id="verify-member"></p><p>Check the member’s photo ID in person. Give the code directly to them. A new code replaces the previous one.</p>
    <form id="issue-form" class="auth-form"><label><input type="checkbox" id="verified-member" required style="width:auto;min-height:0"> I verified this member’s photo ID in person.</label>
    ${password('Your Super Admin password','issuer-password','current-password')}
    <p role="alert" id="issue-feedback"></p><button class="primary" type="submit">Generate one-time code</button></form>
    <div class="modal-actions"><button class="secondary" data-dismiss-portal-modal>Close</button></div>`;
  el('verify-member').textContent=member.full_name+' · '+member.email;
  dialog.classList.add('show');
  dialog.querySelector('.modal').scrollTop=0;
  const form=el('issue-form');
  let timer;
  function clear(){
   clearTimeout(timer);
   observer.disconnect();
   form.replaceChildren();
   window.removeEventListener('pagehide',clear);
  }
  const observer=new MutationObserver(()=>{if(!dialog.classList.contains('show')||!form.isConnected)clear()});
  observer.observe(dialog,{attributes:true,attributeFilter:['class']});
  observer.observe(content,{childList:true});
  window.addEventListener('pagehide',clear);
  form.onsubmit=async e=>{
   e.preventDefault();
   const btn=form.querySelector('[type=submit]');
   if(btn.disabled)return;
   btn.disabled=true;
   const body={action:'issue',verified:el('verified-member').checked,person:member.id,password:el('issuer-password').value};
   el('issuer-password').value='';
   el('issue-feedback').textContent='Verifying…';
   const result=await invoke(body);
   if(!form.isConnected||!dialog.classList.contains('show')||!form.contains(btn))return;
   if(result.status==='issued'){
    form.innerHTML='<p role="status">One-time code</p><strong style="font: bold 26px monospace;letter-spacing:2px"></strong><p>Valid for 10 minutes and five attempts. Closing hides this code. The member should choose Use recovery code at sign-in.</p>';
    form.querySelector('strong').textContent=result.code.slice(0,5)+' '+result.code.slice(5);
    timer=setTimeout(()=>{form.textContent='Code hidden for privacy.'},60000);
    return;
   }
   btn.disabled=false;
   el('issue-feedback').textContent=result.status==='reauth'?'Could not verify your password. Check it or try again later.':result.status==='denied'?'Check account eligibility or wait before requesting another code. Limit of three per member each hour.':'Recovery unavailable. Use Forgot password or try again later.';
  };
 };
 const open=el('use-code');
 open.onclick=()=>{
  const login=el('sign-in-form'),panel=el('code-panel');
  login.hidden=true;
  login.style.display='none';
  el('auth-message').textContent='';
  el('auth-password').value='';
  panel.hidden=false;
  panel.innerHTML=`<form class="auth-form" id="redeem-code"><h2>Use recovery code</h2>
   <p>Enter the 10-digit code from your Super Admin. It expires in 10 minutes after issue. Five incorrect attempts invalidate it.</p>
   <label>Roster email<input id="code-email" type="email" autocomplete="username" required></label>
   <label>One-time code<input id="member-code" autocomplete="one-time-code" inputmode="numeric" maxlength="11" required></label>
   ${password('New password (12 characters minimum)','code-pass','new-password')}
   ${password('Confirm new password','code-confirm','new-password')}
   <p id="redeem-feedback" role="alert"></p><button type="submit" class="primary">Save password and sign out all devices</button>
   <button type="button" class="secondary" id="cancel-code">Back to sign in</button></form>`;
  el('code-email').value=el('auth-email').value;
  el('member-code').focus();
  const back=()=>{panel.replaceChildren();panel.hidden=true;login.hidden=false;login.style.display='';el('auth-email').focus()};
  el('cancel-code').onclick=back;
  const form=el('redeem-code');
  form.onsubmit=async e=>{
   e.preventDefault();
   const email=el('code-email').value.trim(),code=el('member-code').value.replace(/\s/g,''),password=el('code-pass').value;
   const feedback=el('redeem-feedback'),btn=form.querySelector('[type=submit]');
   if(btn.disabled)return;
   if(!/^\d{10}$/.test(code))return feedback.textContent='Enter all 10 digits.';
   if(password!==el('code-confirm').value||password.trim().length<12||new TextEncoder().encode(password).length>72)
    return feedback.textContent='Use matching passwords with at least 12 characters and no more than 72 bytes.';
   btn.disabled=true;el('cancel-code').disabled=true;
   feedback.textContent='Saving…';
   const result=await invoke({action:'redeem',email,code,password});
   if(!form.isConnected)return;
   if(result.status==='saved'){
    back();el('auth-email').value=email;
    authStatus('Password saved. Sign in with your new password.','success');return;
   }
   btn.disabled=false;el('cancel-code').disabled=false;
   el('member-code').value='';
   feedback.textContent=result.status==='invalid'?'Code invalid or expired. Check the email and code, or request a new one.':'Could not confirm the change. Try signing in or use Forgot password.';
  };
 };
})();
