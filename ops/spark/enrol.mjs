// Setup only. The enrolment page must supply a fresh in-memory password session.
// Never render the care dashboard from here or persist the authenticator secret.
export async function enrolAuthenticator(auth,{multiFactor,TotpMultiFactorGenerator:totp,signOut}){
  const user=auth.currentUser;
  if(!user)throw Error('Sign in first');
  const dialog=document.createElement('dialog');
  let secret,timeout;
  function clear(){
    clearTimeout(timeout);
    dialog.replaceChildren();
    dialog.close();
    dialog.remove();
    secret=undefined;
  }
  try{
    await user.reload();
    const {claims}=await user.getIdTokenResult(true);
    const current=()=>auth.currentUser?.uid===user.uid;
    if(!current()||!user.emailVerified||claims.email_verified!==true||
       claims.firebase?.sign_in_provider!=='password')return 'verified-login-required';
    const account=multiFactor(user);
    if(account.enrolledFactors.length)return 'already-enrolled';
    secret=await totp.generateSecret(await account.getSession());
    const deadline=Math.min(Date.parse(secret.enrollmentCompletionDeadline),Date.now()+180000);
    if(!current()||!Number.isFinite(deadline)||deadline<=Date.now()||!secret.secretKey)return 'expired';
    dialog.setAttribute('aria-labelledby','setup-heading');
    dialog.style.cssText='width:min(90vw,24rem);box-sizing:border-box;border:0;border-top:6px solid #19756d;border-radius:12px;color:#214652;font:1rem/1.4 system-ui';
    dialog.innerHTML=`<form method="dialog">
      <h2 id="setup-heading">Set up your authenticator</h2>
      <p>In your authenticator app, add a time-based account called Care records. Enter the setup key privately. Never share it or take a screenshot.</p>
      <button type="button" id="reveal">Show setup key</button>
      <p id="key" hidden style="font:1.1rem monospace;overflow-wrap:anywhere"></p>
      <p>Return here and type the current code from your authenticator app.</p>
      <label>Six-digit code<input type="text" pattern="[0-9]{6}" maxlength="6" autocomplete="one-time-code" inputmode="numeric" required style="display:block;box-sizing:border-box;width:100%;font:1.25rem system-ui;padding:10px"></label>
      <p role="status"></p>
      <button style="width:100%;padding:12px;background:#12655e;color:white;border:0;border-radius:8px">Confirm setup</button>
      <button type="button" id="cancel">Cancel</button>
    </form>`;
    const form=dialog.querySelector('form');
    const [reveal,field,submit,cancel]=form.elements;
    const key=dialog.querySelector('#key');
    const hide=()=>{key.hidden=true;key.textContent='';reveal.textContent='Show setup key';};
    reveal.onclick=()=>{
      if(!key.hidden)return hide();
      if(!current()||Date.now()>=deadline)return;
      key.textContent=secret.secretKey;
      key.hidden=false;
      reveal.textContent='Hide setup key';
    };
    document.body.append(dialog);
    return await new Promise(resolve=>{
      let pending=false;
      const finish=result=>{
        window.removeEventListener('pagehide',leave);
        document.removeEventListener('visibilitychange',hide);
        hide();
        field.value='';
        resolve(result);
      };
      function leave(){if(!pending)finish('cancelled');}
      document.addEventListener('visibilitychange',hide);
      window.addEventListener('pagehide',leave);
      timeout=setTimeout(()=>{if(!pending)finish('expired');},deadline-Date.now());
      dialog.oncancel=e=>{e.preventDefault();leave();};
      cancel.onclick=leave;
      form.onsubmit=async e=>{
        e.preventDefault();
        if(pending||!/^\d{6}$/.test(field.value))return;
        if(!current()||Date.now()>=deadline)return finish('expired');
        pending=reveal.disabled=cancel.disabled=submit.disabled=field.disabled=true;
        hide();
        try{
          const assertion=totp.assertionForEnrollment(secret,field.value);
          field.value='';
          await account.enroll(assertion,'Care records');
          await user.reload();
          finish(current()&&multiFactor(user).enrolledFactors.some(f=>f.factorId===totp.FACTOR_ID)?'enrolled':'unconfirmed');
        }catch{finish('unconfirmed');}
      };
      dialog.showModal();
    });
  }finally{
    clear();
    await signOut(auth);
  }
}
