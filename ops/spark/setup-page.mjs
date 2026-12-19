import {enrolAuthenticator} from './enrol.mjs';
import {projectId} from './rehearsal.mjs';

export function setupPage(){
  return `<!doctype html><html lang="en-GB"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src http://127.0.0.1:9099; form-action 'none'; base-uri 'none'">
<title>Practice · Authenticator setup</title>
<style>
body{background:#edf3f5;color:#214652;font:1rem/1.5 system-ui;padding:4vw}
main{max-width:25rem;margin:auto;border-top:6px solid #19756d;border-radius:12px;background:white;padding:20px}
h1{font-size:1.4rem}input,button{box-sizing:border-box;display:block;margin:8px 0 16px;padding:12px;width:100%;font:inherit;border-radius:8px;border:1px solid #456}
button{background:#12655e;color:white;border:none}dialog::backdrop{background:#102732aa}
</style>
<main><strong>Care records · Practice</strong><h1>Set up an authenticator</h1>
<p>Local test only. Use a fictional account. Keep recovery arrangements ready before starting.</p>
<form hidden method="post">
<label>Practice email<input type="email" required autocomplete="off"></label>
<label>Practice password<input type="password" required autocomplete="off"></label>
<button>Start setup</button></form><p role="status" id="progress">Checking site…</p></main>
<script type="module">
import {initializeApp} from './firebase-app.js';
import {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword,
multiFactor,TotpMultiFactorGenerator,signOut} from './firebase-auth.js';
${enrolAuthenticator.toString()}
if(location.hostname!=='127.0.0.1')throw Error('Local rehearsal only');
const auth=initializeAuth(initializeApp({projectId:'${projectId}',apiKey:'demo-key'}),{persistence:inMemoryPersistence});
connectAuthEmulator(auth,'http://127.0.0.1:9099');
const progress=document.querySelector('#progress'),form=document.querySelector('form');
const messages={
  'verified-login-required':'Verify your email first.',
  'already-enrolled':'A factor already exists. No changes made.',
  'expired':'Setup expired. Start again.',
  'cancelled':'Setup cancelled.',
  'enrolled':'Authenticator enrolled. Check it with a fresh sign-in.',
  'unconfirmed':'Setup unconfirmed. Check your sign-in before trying again.'
};
form.onsubmit=async event=>{
  event.preventDefault();
  if(form.hidden)return;
  form.hidden=true;
  progress.textContent='Checking account…';
  try{
    const login=signInWithEmailAndPassword(auth,form.elements[0].value.trim(),form.elements[1].value);
    form.reset();
    await login;
    const result=await enrolAuthenticator(auth,{multiFactor,TotpMultiFactorGenerator,signOut});
    progress.textContent=messages[result];
  }catch{
    progress.textContent='Could not complete setup. Close this tab.';
  }finally{form.reset();await signOut(auth);}
};
form.hidden=false;
progress.textContent='';
</script></html>`;
}
