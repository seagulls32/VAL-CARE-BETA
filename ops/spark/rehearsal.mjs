import {phoneLogin} from './phone-login.mjs';
import {accountPanel,invitationQueue,rosterRequest} from './accounts.mjs';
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
  const startRecords=beta.indexOf('    match /marSchedules/',start);
  if(startRecords<0)throw Error('Care records missing');
  const endMedicines=beta.indexOf('    function flagged(',startRecords);
  if(endMedicines<0)throw Error('Medication rules boundary missing');
  const medicines=beta.slice(startRecords,endMedicines)
    .replaceAll('owner() || activeMember()', 'activeMember()')
    .replaceAll('owner()', 'medicineAdmin()');
  const records='    match /displayNames/{uid} { allow read: if activeMember(); }\n'+medicines+beta.slice(endMedicines);
  if(records.includes('request.auth != null')||records.includes('match /users/'))
    throw Error('Unexpected access path');
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    ${passwordOnlyDemo?'':await readFile(new URL('./timer/worker.rules',import.meta.url),'utf8')}
    function owner() { return false; }
    function recentLogin() {
      return request.auth != null && request.auth.uid != 'practice-invite-worker' && request.auth.token.aud == 'demo-spark-care'
        && request.auth.token.firebase.sign_in_provider == 'password'
        ${passwordOnlyDemo?'':`&& request.auth.token.email_verified == true`}
        && request.auth.token.auth_time is int
        && request.auth.token.auth_time * 1000 <= request.time.toMillis()
        && request.auth.token.auth_time * 1000 > request.time.toMillis() - 600000;
    }
    function loginBinding() {
      let f = request.auth.token.firebase;
      return f.get('sign_in_second_factor','') == 'totp'
        ? f.get('second_factor_identifier','')
        : (!('sign_in_second_factor' in f) && !('second_factor_identifier' in f) ? 'verified-password' : '');
    }
    function matchesLogin(p) {
      let binding = loginBinding();
      return binding is string && binding.size() > 0 &&
        (binding == 'verified-password'
          ? (p.role in ['Care Manager','Carer','Family'] && p.get('passwordAccess',false) == true
             && !('sign_in_second_factor' in request.auth.token.firebase))
          : request.auth.token.firebase.sign_in_second_factor == 'totp');
    }
    function grant() {
      return get(/databases/$(database)/documents/access/$(request.auth.uid)).data;
    }
    function role() {
      return get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role;
    }
    function approved() {
      return recentLogin() && role() in ['Administrator','Care Manager','Carer','Family']
        ${passwordOnlyDemo?'':`&& request.auth.token.email is string
        && request.auth.token.email.size() > 0
        && grant().email == request.auth.token.email
        && matchesLogin(get(/databases/$(database)/documents/users/$(request.auth.uid)).data)
        && grant().factorId == loginBinding()`}
        && grant().uid == request.auth.uid && grant().role == role()
        && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.active == true
        && request.auth.token.auth_time * 1000 >
          grant().revokedAt.toMillis();
    }
    function activeMember() { return approved() && grant().fullLog == true; }
    function medicineAdmin() { return activeMember() && role() == 'Administrator'; }
    function writer() { return activeMember() && role() != 'Family'; }
    function supervisor() { return activeMember() && role() in ['Administrator','Care Manager']; }
    // One immutable outstanding request per supervisor. Never a record grant.
    ${passwordOnlyDemo?'':`match /inviteRequests/{uid} {
      function validInvitation(d) {
        return d.keys().hasOnly(['actor','name','email','role','createdAt','login','factorId'])
          && d.actor == uid && d.createdAt == request.time
          && d.login == request.auth.token.auth_time && d.factorId == grant().factorId
          && d.name is string && d.name.size() > 0 && d.name.size() <= 100
          && d.email is string && d.email.size() <= 254
          && d.email.matches('[a-z0-9_+.-]+@[a-z0-9.-]+[.][a-z]+')
          && d.email != request.auth.token.email.lower()
          && (d.role == 'Carer' || (role() == 'Administrator'
            && d.role in ['Administrator','Care Manager','Family']));
      }
      allow create: if supervisor() && uid == request.auth.uid && validInvitation(request.resource.data);
      allow get: if supervisor() && uid == request.auth.uid;
    }`}
    ${passwordOnlyDemo?'':`function pendingLogin(uid) {
      let p = get(/databases/$(database)/documents/users/$(uid)).data;
      return recentLogin() && uid == request.auth.uid && p.active == true && p.pending == true
        && p.email == request.auth.token.email && p.createdAt.toMillis() < request.auth.token.auth_time * 1000
        && matchesLogin(p);
    }
    match /activationRequests/{uid} {
      allow create, update: if pendingLogin(uid)
        && request.resource.data.keys().hasOnly(['factorId','login'])
        && request.resource.data.factorId == loginBinding()
        && request.resource.data.login == request.auth.token.auth_time;
    }`}
    match /access/{uid} {
      allow get: if approved() && request.auth.uid == uid;
      allow update: if approved() && request.auth.uid == uid
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['revokedAt'])
        && request.resource.data.revokedAt == request.time
        && request.time > resource.data.revokedAt;
    }
    match /users/{uid} {
      allow get: if approved() && uid == request.auth.uid;
      ${passwordOnlyDemo?'':`allow get: if pendingLogin(uid);
      function managesTarget() {
        return supervisor() && (role() == 'Administrator' || resource.data.role == 'Carer');
      }
      allow get, list: if managesTarget();
      allow update: if managesTarget() && uid != request.auth.uid
        && resource.data.createdBy is string && resource.data.createdBy.size() > 0
        && resource.data.createdBy != uid && resource.data.active == true
        && request.resource.data.active == false
        && request.resource.data.updatedBy == request.auth.uid
        && request.resource.data.updatedAt == request.time
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['active','updatedBy','updatedAt']);`}
    }
`+records;
}

export async function rehearsalPage(){
  return dashboard(await accessPage({projectId:'demo-care-access',apiKey:'demo-key'}),true);
}

export async function registeredDashboard(config){
  if(config?.projectId!=='care-records-live')throw Error('Unexpected project');
  return dashboard(await accessPage(config),false);
}

function dashboard(html,practice){
  function replace(pattern,value){
    const result=html.replace(pattern,()=>value);
    if(result===html)throw Error('Unexpected app structure');
    html=result;
  }
  if(practice)replace('demo-care-access',projectId);
  // Only the two medication modules inherit the approved administrator role.
  const meds=html.match(/function openPrn\([\s\S]*?(?=let temporarySession=false;)/)?.[0];
  if(!meds?.includes('function openMar(')||meds.split('ownerUid').length!==5)
    throw Error('Unexpected medication controls');
  replace(meds,meds.replaceAll('user.uid===ownerUid',"role==='Administrator'")
    .replaceAll('user.uid!==ownerUid',"role!=='Administrator'"));
  replace("$('loginform').onsubmit =",`(${phoneLogin.toString()})($('loginform'));
  $('loginform').onsubmit = event=>event.preventDefault();
  $('loginform').querySelector('button').onclick =`);
  replace('const form = event.target;\n  const button = form.querySelector(\'button\');',`const button = event.currentTarget;
  const form = button.form;
  if(!event.isTrusted||button.disabled||!form.reportValidity())return;
  document.activeElement?.blur();`);
  replace('<button>Sign in</button></form>',`<button type="button">Sign in</button></form>
  <p>New here? Set your password using the emailed link, then return here and sign in. On your own locked phone you can use saved passwords, including Samsung Pass where supported. After autofill, tap Sign in.</p>
  <strong>Administrators only</strong>
  <a href="/setup" style="display:block;padding:12px;color:#12655e;font-weight:bold">Set up two-step sign-in</a>`);
  replace('Sign in to check administrator access.','Sign in for practice.');
  replace(/<header>.*?<\/aside>/,'<header><h2>Care records · Practice</h2></header><aside>Fictional entries only. Sign in again after ten minutes. Online sign-out closes your sessions on all devices.</aside>');
  replace('</style>', '#quick button:nth-child(n){flex:1 1 0}#quick{flex-wrap:nowrap}#quick button:last-child{background:#11695f}</style>');
  // Exclude team provisioning and shift listeners from the practice build.
  replace(/function openTeam[\s\S]*?function closeShared/, 'function closeShared');
  replace('openTeam(user,role,live);',`(${accountPanel.toString()})({root:panel,user,role,
    request:(${rosterRequest.toString()})(db,role,{collection,query,where,getDocsFromServer,doc,runTransaction,serverTimestamp},live),
    queue:(${invitationQueue.toString()})(user,doc(db,'inviteRequests',user.uid),{getDocFromServer,runTransaction,serverTimestamp},live),
    send:email=>sendPasswordResetEmail(auth,email),live});`);
  replace("fetch('/api/care'", "fetch('/api/accounts'");
  replace('Signed in as ${E(role)}. Earlier records are separate.', 'Signed in as ${E(role)}. Fictional records only.');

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
  replace('import {getFirestore,','import {getDocsFromServer,updateDoc,getFirestore,');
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
          updateDoc(doc(db,'access',auth.currentUser.uid),{revokedAt:serverTimestamp()}),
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
    status('Checking account access…');
    if(claims.email_verified===true){
      const own=await getDocFromServer(doc(db,'users',user.uid));
      if(!current())return;
      if(own.data()?.pending===true){
        await setDoc(doc(db,'activationRequests',user.uid),{
          factorId:claims.firebase.second_factor_identifier??'verified-password',login:claims.auth_time});
        if(!current())return;
        await signOut(auth);
        status('Activation requested. Wait five minutes, then sign in again.');
        return;
      }
      if(!current())return;
    }
    let opened=false,grantRole,profileRole;
    const refuse=()=>{if(current()&&!idleExpired)lockAndSignOut();};
    const show=()=>{
      if(!current()||idleExpired||opened||!grantRole||!profileRole)return;
      if(grantRole!==profileRole||Date.now()>=expiry)return refuse();
      opened=true;
      openShared(user,profileRole);
      status('Practice only. Access ends at '+new Date(expiry).toLocaleTimeString('en-GB')+'.');
    };
    const stopGrant=onSnapshot(doc(db,'access',auth.currentUser.uid),{includeMetadataChanges:true},snapshot=>{
      if(!current()||idleExpired)return;
      if(snapshot.metadata.fromCache){if(opened)refuse();return;}
      const grant=snapshot.data();
      if(grant?.fullLog!==true||grant.uid!==user.uid || !(grant.revokedAt?.toMillis() < expiry-600000))return refuse();
      if(!['Carer','Care Manager','Administrator','Family'].includes(grant.role)||(opened&&grant.role!==grantRole))return refuse();
      grantRole=grant.role;
      show();
    },refuse);
    const stopUser=onSnapshot(doc(db,'users',user.uid),{includeMetadataChanges:true},snapshot=>{
      if(!current()||idleExpired)return;
      if(snapshot.metadata.fromCache){if(opened)lockAndSignOut();return;}
      const profile=snapshot.data();
      if(!profile?.active||(!['Administrator','Care Manager','Carer','Family'].includes(profile.role)||(opened&&profile.role!==profileRole))||Date.now()>=expiry){lockAndSignOut();return;}
      profileRole=profile.role;
      show();
    },refuse);
    stopProfile=()=>{stopGrant();stopUser();};
  }catch{if(current())lockAndSignOut();}
});
</script>`);
  if(html.includes('demo-care-access')||html.includes('val-care-beta'))throw Error('Unexpected project');
  return html;
}
