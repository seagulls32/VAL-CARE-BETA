// Called only after Firebase returns a pending second-factor challenge.
export function authenticatorPrompt(resolver, generator) {
  const factors=resolver.hints.filter(h=>h.factorId===generator.FACTOR_ID);
  if(factors.length!==1 || !factors[0].uid)throw Error('Authenticator unavailable');
  const dialog=document.createElement('dialog');
  dialog.setAttribute('aria-labelledby','challenge-title');
  dialog.style.cssText='width:min(22rem,86vw);box-sizing:border-box;border:0;border-top:6px solid #19756d;border-radius:14px;padding:20px;color:#214652;font:1rem/1.45 system-ui';
  dialog.innerHTML=`<form method="dialog">
    <h2 id="challenge-title" style="margin:0">Check your authenticator</h2>
    <p>Open your authenticator app, then return here and enter the current code. Keep it private.</p>
    <label>Six-digit code<input style="display:block;width:100%;box-sizing:border-box;font-size:1.35rem;letter-spacing:.2em;padding:10px" inputmode="numeric" autocomplete="one-time-code" required pattern="[0-9]{6}" maxlength="6" autofocus></label>
    <p role="status" aria-live="polite"></p>
    <button style="width:100%;padding:12px;background:#12655e;color:white;border:0;border-radius:8px">Verify code</button>
    <button type="button" style="width:100%;padding:12px;background:white;color:#214652;border:0">Cancel</button>
  </form>`;
  document.body.append(dialog);
  const form=dialog.querySelector('form'),[field,submit,cancel]=form.elements;
  const message=form.querySelector('[role=status]');
  return new Promise((resolve,reject)=>{
    let finished=false,busy=false;
    const deadline=Date.now()+120000;
    const timer=setTimeout(()=>{if(!busy)finish(false);},120000);
    function finish(ok){
      if(finished)return;
      finished=true;
      clearTimeout(timer);
      window.removeEventListener('pagehide',leave);
      form.reset();
      dialog.close();
      dialog.remove();
      if(ok)resolve();
      else reject(Error('Sign-in interrupted'));
    }
    function leave(){if(!busy)finish(false);}
    window.addEventListener('pagehide',leave);
    dialog.oncancel=e=>{e.preventDefault();leave();};
    cancel.onclick=leave;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy||finished)return;
      if(Date.now()>=deadline)return finish(false);
      if(!/^[0-9]{6}$/.test(field.value))return;
      busy=field.disabled=submit.disabled=cancel.disabled=true;
      message.textContent='Checking code…';
      try{
        const assertion=generator.assertionForSignIn(factors[0].uid,field.value);
        field.value='';
        await resolver.resolveSignIn(assertion);
        finish(true);
      }catch(error){
        field.value='';
        if(error.code!=='auth/invalid-verification-code'||Date.now()>=deadline)return finish(false);
        busy=field.disabled=submit.disabled=cancel.disabled=false;
        message.textContent='Code declined. Try the latest code from your app.';
        field.focus();
      }
    };
    dialog.showModal();
  });
}
