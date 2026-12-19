'use strict';
const form = document.querySelector('form');
const [email, password, button] = form.elements;
const message = document.querySelector('[role=status]');
const options = {cache:'no-store', credentials:'omit', redirect:'error'};
async function prepare() {
  if (!/^https:\/\/care-records-live--signin-[a-z0-9-]+\.web\.app$/.test(location.origin)) return;
  const response = await fetch('/__/firebase/init.json', options);
  if (!response.ok) return;
  const {apiKey, projectId} = await response.json();
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(apiKey));
  const hash = Array.from(new Uint8Array(digest), byte=>byte.toString(16).padStart(2,'0')).join('');
  if (projectId !== 'care-records-live' ||
      hash !== 'cc62e6e57f630f3bda82e1bfb4f9f057ae96c8ac58d867e2326f220c637f2c70') return;
  // Password managers can submit immediately after filling the fields.
  form.onsubmit = event => event.preventDefault();
  form.onclick = async event => {
    const action = event.target.closest('button');
    if (!action || action.disabled || form.hidden || !form.reportValidity()) return;
    if (button.disabled) return;
    const verify = action.id === 'verify';
    const change = action.id === 'change';
    const newEmail = document.querySelector('#destination').value.trim().toLowerCase();
    if (change) {
      if (!/^[a-z0-9.]+@gmail\.com$/.test(newEmail) ||
          newEmail !== document.querySelector('#repeat').value.trim().toLowerCase() ||
          newEmail === email.value.trim().toLowerCase()) {
        message.textContent = 'Enter the same new Gmail address twice.';
        return;
      }
      if (!confirm('Send the care login change link to '+newEmail+'? Only continue if you own this inbox.')) return;
    }
    button.disabled = true;
    message.textContent = 'Checking…';
    try {
      const body = JSON.stringify({email:email.value.trim(),password:password.value,returnSecureToken:true});
      form.reset();
      form.hidden = true;
      const result = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key='+encodeURIComponent(apiKey), {
        ...options, method:'POST', headers:{'Content-Type':'application/json'}, body,
        signal:AbortSignal.timeout(20000)
      });
      if (!result.ok) throw Error();
      const {idToken} = await result.json();
      if (!idToken) throw Error();
      if (verify || change) {
        message.textContent = 'Requesting your verification email…';
        try {
          const sent = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key='+encodeURIComponent(apiKey), {
            ...options, method:'POST', headers:{'Content-Type':'application/json'},
            body:JSON.stringify(change ? {requestType:'VERIFY_AND_CHANGE_EMAIL',idToken,newEmail} : {requestType:'VERIFY_EMAIL',idToken}),
            signal:AbortSignal.timeout(20000)
          });
          if (!sent.ok) throw Error();
          message.textContent = change ? 'Change requested. Open the latest link in Gmail to confirm your new login. Keep the link private.' : 'Verification email requested. Close this tab and check your inbox and spam folder. Keep the link private.';
        } catch {
          message.textContent = 'Sign-in successful. Email request unconfirmed. Check your inbox before trying again.';
        }
        return;
      }
      message.textContent = 'Sign-in successful. No session saved. Close this tab.';
    } catch {
      message.textContent = 'Sign-in could not be confirmed. Close this tab and report the result without sharing your password.';
    }
  };
  window.addEventListener('pagehide',()=>form.reset());
  message.textContent = '';
  form.hidden = false;
  return true;
}
prepare().catch(()=>false).then(ok=>{
  if (!ok) message.textContent = 'Site check failed. Close this tab.';
});
