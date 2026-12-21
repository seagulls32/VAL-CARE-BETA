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
  form.noValidate=true;
  // Password managers may submit immediately when they fill both fields.
  form.onsubmit=event=>event.preventDefault();
  button.onclick=async event=>{
    if(!event.isTrusted)return;
    if(button.disabled||form.hidden)return;
    const address=form.elements.email,secret=form.elements.password;
    const email=address.value.trim().toLowerCase();
    address.value=email;
    if(!address.validity.valid||!secret.value){
      status.textContent=!address.validity.valid
        ?'Address check failed. Use the full +caretest Gmail address. Nothing was sent.'
        :'Password field is empty. Type your beta password. Nothing was sent.';
      status.scrollIntoView({block:'nearest'});
      return;
    }
    button.disabled=true;
    document.activeElement?.blur();
    status.textContent='Checking sign-in…';
    let result='Sign-in could not be confirmed. Check your test details and connection.';
    try{
      const {user}=await signInWithEmailAndPassword(auth,email,secret.value);
      const {claims}=await user.getIdTokenResult();
      if(user.email?.toLowerCase()===email&&claims.email_verified===true&&claims.firebase?.sign_in_provider==='password'){
        result='Sign-in confirmed. You are signed out. Try saved sign-in to check autofill.';
      }else result='Email verification could not be confirmed.';
    }catch(error){
      if(['auth/invalid-credential','auth/wrong-password','auth/user-not-found','auth/invalid-login-credentials'].includes(error.code))
        result='Firebase rejected the sign-in details. Try typing just the beta password instead of using the saved password.';
      if(error.code==='auth/invalid-email')result='Firebase rejected the email format. Retype the full test address.';
      if(error.code==='auth/network-request-failed')result='Could not reach Firebase. Check your connection.';
      if(error.code==='auth/too-many-requests')result='Firebase paused sign-in attempts. Wait before trying again.';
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
