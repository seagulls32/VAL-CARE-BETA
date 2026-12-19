import {initializeApp} from './firebase-app.js';
import {initializeAuth,inMemoryPersistence,signInWithEmailAndPassword,
  multiFactor,TotpMultiFactorGenerator,signOut,getMultiFactorResolver,sendEmailVerification,sendPasswordResetEmail} from './firebase-auth.js';
import {enrolAuthenticator} from './enrol.js';
import {authenticatorPrompt} from './challenge.js';

const progress=document.querySelector('#progress'),form=document.querySelector('form');
const again=document.querySelector('#again');
again.onclick=()=>location.reload();
const messages={
  'verified-login-required':'Verify your care account email first.',
  'already-enrolled':'An authenticator is already registered. No changes made.',
  'expired':'Setup expired. Start again.',
  'cancelled':'Setup cancelled.',
  'enrolled':'Authenticator enrolled. Start a fresh sign-in and use the next code to check it.',
  'unconfirmed':'Setup unconfirmed. Check two-step sign-in before trying setup again.'
};
async function prepare(){
  if(!/^https:\/\/care-records-live--factor-[a-z0-9-]+\.web\.app$/.test(location.origin))throw Error();
  const response=await fetch('/__/firebase/init.json',{cache:'no-store',redirect:'error',credentials:'omit'});
  if(!response.ok)throw Error();
  const {apiKey,projectId}=await response.json();
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(apiKey));
  const hash=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
  if(projectId!=='care-records-live'||hash!=='cc62e6e57f630f3bda82e1bfb4f9f057ae96c8ac58d867e2326f220c637f2c70')throw Error();
  const auth=initializeAuth(initializeApp({apiKey,projectId}),{persistence:inMemoryPersistence});
  const email=form.querySelector('input[type=email]'),password=form.querySelector('input[type=password]');
  // Password managers can submit immediately after filling the fields.
  form.onsubmit = event => event.preventDefault();
  form.onclick = async event => {
    const action = event.target.closest('button');
    if (!action || action.disabled || form.hidden) return;
    if(action.id==='passwordLink'){
      if(!email.reportValidity()||!confirm('Request a private password link for this care account?'))return;
      const address=email.value.trim();
      form.reset();
      form.hidden=true;
      progress.textContent='Requesting a password link…';
      try{
        await sendPasswordResetEmail(auth,address);
        progress.textContent='If the account exists, check your inbox and spam folder. Use the newest link privately, then return here to sign in.';
      }catch{
        progress.textContent='Request unconfirmed. Check your inbox before trying again.';
      }
      again.hidden=false;
      return;
    }
    if(!form.reportValidity())return;
    const setup=action.id==='start';
    form.hidden=true;
    progress.textContent='Checking your sign-in…';
    try{
      try{
        const login=signInWithEmailAndPassword(auth,email.value.trim(),password.value);
        form.reset();
        await login;
      }catch(error){
        if(error.code!=='auth/multi-factor-auth-required')throw error;
        const resolver=getMultiFactorResolver(auth,error);
        const factor=resolver.hints.find(h=>h.factorId===TotpMultiFactorGenerator.FACTOR_ID);
        await authenticatorPrompt(resolver,TotpMultiFactorGenerator);
        const {claims}=await auth.currentUser.getIdTokenResult();
        if(claims.email_verified!==true||claims.firebase?.sign_in_provider!=='password'||
          claims.firebase?.sign_in_second_factor!=='totp'||!factor?.uid||
          claims.firebase.second_factor_identifier!==factor.uid){
          progress.textContent='Sign-in details did not match the access requirements. Contact the administrator. Keep your authenticator entry.';
          return;
        }
        progress.textContent='Two-step sign-in confirmed. Close this tab.';
        return;
      }
      if(!auth.currentUser?.emailVerified){
        if(action.id!=='verify'){
          progress.textContent='Start a fresh sign-in and choose Verify email first.';
          return;
        }
        await sendEmailVerification(auth.currentUser);
        progress.textContent='Check your inbox and spam folder. Open the latest verification link privately, then return here and start a fresh sign-in for step 2.';
        return;
      }
      if(action.id==='verify'){
        progress.textContent='Email already verified. Start a fresh sign-in for step 2.';
        return;
      }
      if(!setup){
        progress.textContent='Password accepted. Two-step sign-in was not confirmed. Choose Set up authenticator on a fresh sign-in.';
        return;
      }
      progress.textContent='Follow the setup instructions.';
      const result=await enrolAuthenticator(auth,{multiFactor,TotpMultiFactorGenerator,signOut});
      progress.textContent=messages[result];
    }catch{
      progress.textContent='Sign-in or setup could not be confirmed. Check your details and connection.';
    }finally{
      form.reset();
      try{await signOut(auth);again.hidden=false;}
      catch{progress.textContent='Sign-out unconfirmed. Close this tab.';}
    }
  };
  window.addEventListener('pagehide',()=>form.reset());
  form.hidden=false;
  progress.textContent='';
}
prepare().catch(()=>{progress.textContent='Site check failed. Close this tab.';});
