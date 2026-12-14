// Offline build for the local emulator suite. Never output to a hosting directory.
import {readFile} from 'node:fs/promises';
import {authenticatorPrompt} from './challenge.mjs';
import {accessPage} from '../live/access-page.mjs';

export const projectId='demo-spark-care';

export async function rehearsalRules({passwordOnlyDemo=false}={}){
  const beta=await readFile('firestore.rules','utf8');
  const start=beta.indexOf('    match /displayNames/');
  if(start<0)throw Error('Unexpected rules layout');
  // Preserve the app's record validation. No legacy or account management rights.
  const records=beta.slice(start);
  if(records.includes('request.auth != null')||records.includes('match /users/'))
    throw Error('Unexpected access path');
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function owner() { return false; }
    function administrator() {
      return request.auth != null && request.auth.token.aud == 'demo-spark-care'
        && request.auth.token.firebase.sign_in_provider == 'password'
        ${passwordOnlyDemo?'':`&& request.auth.token.email_verified == true
        && request.auth.token.firebase.sign_in_second_factor == 'totp'`}
        && request.auth.token.auth_time is int
        && request.auth.token.auth_time * 1000 <= request.time.toMillis()
        && request.auth.token.auth_time * 1000 > request.time.toMillis() - 600000
        && get(/databases/$(database)/documents/access/admin).data.uid == request.auth.uid;
    }
    function role() {
      return get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role;
    }
    function activeMember() {
      return administrator() && role() == 'Administrator'
        && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.active == true
        && request.auth.token.auth_time * 1000 >
          get(/databases/$(database)/documents/access/admin).data.revokedAt.toMillis();
    }
    function writer() { return activeMember(); }
    function supervisor() { return activeMember(); }
    match /access/admin {
      allow get: if activeMember();
      allow update: if activeMember()
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['revokedAt'])
        && request.resource.data.revokedAt == request.time
        && request.time > resource.data.revokedAt;
    }
    match /users/{uid} {
      allow get: if activeMember() && uid == request.auth.uid;
    }
`+records;
}

export async function rehearsalPage(){
  let html=await accessPage({projectId:'demo-care-access',apiKey:'demo-key'});
  function replace(pattern,value){
    const result=html.replace(pattern,()=>value);
    if(result===html)throw Error('Unexpected app structure');
    html=result;
  }
  replace('demo-care-access',projectId);
  replace(/<header>.*?<\/aside>/,'<header><h2>Care records · Practice</h2></header><aside>Fictional data only. Sign in again after ten minutes. Online sign-out ends access on all devices.</aside>');
  replace('const trustedBackend=true;', 'const trustedBackend=false;');
  replace('import {initializeAuth,','import {getMultiFactorResolver,TotpMultiFactorGenerator,initializeAuth,');
  replace('else await signInWithEmailAndPassword(auth, form.email.value, form.password.value);',`else {
      try {
        await signInWithEmailAndPassword(auth, form.email.value, form.password.value);
      } catch(error) {
        form.reset();
        if(error.code!=='auth/multi-factor-auth-required')throw error;
        const resolveChallenge=${authenticatorPrompt.toString()};
        try {
          await resolveChallenge(getMultiFactorResolver(auth,error),TotpMultiFactorGenerator);
        } catch {
          status('Verification incomplete. Please sign in again.');
          return;
        }
      }
    }`);
  replace('import {getFirestore,','import {updateDoc,getFirestore,');
  replace('let previousIdleUid;',`let previousIdleUid, hardStop, warning, expiry=0;
  const enforceExpiry=()=>{
    if(expiry && Date.now()>=expiry && !idleExpired)lockAndSignOut();
  };
  window.addEventListener('pageshow',enforceExpiry);
  document.addEventListener('visibilitychange',enforceExpiry);
  window.addEventListener('offline',()=>{if(auth.currentUser)lockAndSignOut();});
  let unconfirmed=false;`);
  replace(/if\(trustedBackend && auth.currentUser\)\{[\s\S]*?await signOut\(auth\);/,`clearTimeout(hardStop);clearTimeout(warning);
    expiry=0;
    unconfirmed=true;
    if(navigator.onLine && auth.currentUser){
      try{
        await Promise.race([
          updateDoc(doc(db,'access','admin'),{revokedAt:serverTimestamp()}),
          new Promise((_,reject)=>setTimeout(reject,4000))
        ]);
        unconfirmed=false;
      }catch{}
    }
    await signOut(auth);`);
  replace("status(timedOut?'Signed out", "status(unconfirmed?'Locked on this device. Server sign-out unconfirmed. Previous access may last up to ten minutes.':timedOut?'Signed out");
  replace(/  if\(trustedBackend\)\{\s*try\{\s*const result=await user.getIdTokenResult\(\);[\s\S]*?\n\}\);\n<\/script>/,`  try{
    const {claims}=await user.getIdTokenResult();
    if(!current())return;
    expiry=Number(claims.auth_time)*1000+600000;
    if(!Number.isFinite(expiry)||expiry<=Date.now()||!navigator.onLine)throw Error();
    hardStop=setTimeout(enforceExpiry,expiry-Date.now());
    warning=setTimeout(()=>{
      if(current()&&!idleExpired)status('One minute left. Save your work now. Sign in again when time runs out.');
    },Math.max(0,expiry-Date.now()-60000));
    status('Checking administrator access…');
    let opened=false,grantReady=false,profileReady=false;
    const refuse=()=>{if(current()&&!idleExpired)lockAndSignOut();};
    const show=()=>{
      if(!current()||idleExpired||opened||!grantReady||!profileReady)return;
      if(Date.now()>=expiry)return refuse();
      opened=true;
      openShared(user,'Administrator');
      status('Practice only. Access ends at '+new Date(expiry).toLocaleTimeString('en-GB')+'.');
    };
    const stopGrant=onSnapshot(doc(db,'access','admin'),{includeMetadataChanges:true},snapshot=>{
      if(!current()||idleExpired)return;
      if(snapshot.metadata.fromCache){if(opened)refuse();return;}
      const grant=snapshot.data();
      if(grant?.uid!==user.uid || !(grant.revokedAt?.toMillis() < expiry-600000))return refuse();
      grantReady=true;
      show();
    },refuse);
    const stopUser=onSnapshot(doc(db,'users',user.uid),{includeMetadataChanges:true},snapshot=>{
      if(!current()||idleExpired)return;
      if(snapshot.metadata.fromCache){if(opened)lockAndSignOut();return;}
      const profile=snapshot.data();
      if(!profile?.active||profile.role!=='Administrator'||Date.now()>=expiry){lockAndSignOut();return;}
      profileReady=true;
      show();
    },refuse);
    stopProfile=()=>{stopGrant();stopUser();};
  }catch{if(current())lockAndSignOut();}
});
</script>`);
  if(html.includes('demo-care-access')||html.includes('val-care-beta'))throw Error('Unexpected project');
  return html;
}
