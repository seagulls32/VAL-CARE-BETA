import {initializeApp} from './firebase-app.js';
import {initializeAuth,inMemoryPersistence,signInWithEmailAndPassword,signOut,getMultiFactorResolver,TotpMultiFactorGenerator} from './firebase-auth.js';
import {getFirestore,doc,getDocFromServer,serverTimestamp,runTransaction} from './firebase-firestore.js';
import {accountPanel,invitationQueue} from './accounts.mjs';
import {authenticatorPrompt} from './challenge.mjs';
import {phoneLogin} from './phone-login.mjs';

const form=document.querySelector('#login'),button=form.querySelector('button'),root=document.querySelector('section');
const status=document.querySelector('#status'),exit=document.querySelector('#exit');
if(!/^https:\/\/care-records-live--familycheck-[a-z0-9-]+\.web\.app$/.test(location.origin))throw Error('Wrong host');
const config=await (await fetch('/__/firebase/init.json',{redirect:'error'})).json();
if(config.projectId!=='care-records-live')throw Error('Wrong project');
const app=initializeApp(config),auth=initializeAuth(app,{persistence:inMemoryPersistence}),db=getFirestore(app);
form.hidden=false;status.textContent='';
phoneLogin(form);
form.onsubmit=e=>e.preventDefault();
let deadline=0,timer;
async function close(message){
  deadline=0;clearTimeout(timer);root.replaceChildren();exit.hidden=true;
  form.reset();status.textContent=message;
  await signOut(auth);form.hidden=false;button.disabled=false;
}
exit.onclick=()=>close('Signed out.');
button.onclick=async e=>{
  if(!e.isTrusted||button.disabled||!form.reportValidity())return;
  button.disabled=true;status.textContent='Checking sign-in…';
  try{
    try{
      await signInWithEmailAndPassword(auth,form.elements.email.value.trim(),form.elements.password.value);
    }catch(err){
      if(err.code!=='auth/multi-factor-auth-required')throw err;
      form.reset();
      await authenticatorPrompt(getMultiFactorResolver(auth,err),TotpMultiFactorGenerator);
    }
    form.reset();
    const user=auth.currentUser,{claims}=await user.getIdTokenResult();
    if(claims.firebase?.sign_in_second_factor!=='totp')throw Error();
    deadline=claims.auth_time*1000+600000;
    const live=()=>auth.currentUser===user&&Date.now()<deadline;
    const ref=doc(db,'inviteRequests',user.uid),marker=doc(db,'familyPreview',user.uid);
    const queue=invitationQueue(user,ref,{getDocFromServer,serverTimestamp,runTransaction},live,marker);
    await queue();
    if(!live())throw Error();
    timer=setTimeout(()=>close('Session ended.'),deadline-Date.now());
    form.hidden=true;exit.hidden=false;
    status.textContent='Confirm one real invitation within four minutes of sign-in. Processing can take five minutes.';
    accountPanel({root,user,role:'Administrator',queue,live,familyPreview:true});
    root.querySelector('details').open=true;
  }catch{await close('Unable to confirm administrator access. Check your sign-in or the preview expiry.')}
};
