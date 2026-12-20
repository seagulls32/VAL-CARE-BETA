import {initializeApp} from './firebase-app.js';
import {initializeAuth,inMemoryPersistence,signInWithEmailAndPassword,signOut} from './firebase-auth.js';
import {phoneLogin} from './phone-login.mjs';

const form=document.querySelector('form'),button=form.querySelector('button');
const status=document.querySelector('[role=status]'),again=document.querySelector('#again');
function start(){
  if(!/^https:\/\/val-care-beta--firstlogin-[a-z0-9-]+\.web\.app$/.test(location.origin))throw Error();
  const auth=initializeAuth(initializeApp({apiKey:'BETA_WEB_KEY',projectId:'val-care-beta'}),{persistence:inMemoryPersistence});
  phoneLogin(form);
  again.onclick=()=>location.reload();
  window.addEventListener('pagehide',()=>form.reset());
  form.onsubmit=async event=>{
    event.preventDefault();
    if(button.disabled||form.hidden||!form.reportValidity())return;
    button.disabled=true;
    document.activeElement?.blur();
    status.textContent='Checking sign-in…';
    const email=form.elements.email.value.trim();
    let result='Sign-in could not be confirmed. Check your test details and connection.';
    try{
      const {user}=await signInWithEmailAndPassword(auth,email,form.elements.password.value);
      const {claims}=await user.getIdTokenResult();
      if(user.email===email&&claims.email_verified===true&&claims.firebase?.sign_in_provider==='password'){
        result='Sign-in confirmed. You are signed out. Try saved sign-in to check autofill.';
      }else result='Email verification could not be confirmed.';
    }catch(error){
      if(error.code==='auth/multi-factor-auth-required')result='This account already requires two-step sign-in. Close this tab.';
    }finally{
      form.reset();
      form.hidden=true;
      try{await signOut(auth);again.hidden=false}
      catch{result='Sign-out unconfirmed. Close this tab.'}
      status.textContent=result;
      window.scrollTo(0,0);
    }
  };
  status.textContent='';
  form.hidden=false;
}
try{start()}catch{status.textContent='Site check failed. Close this tab.'}
