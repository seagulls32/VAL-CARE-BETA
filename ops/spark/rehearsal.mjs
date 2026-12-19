import {familyView} from './family.mjs';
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
  const notes=beta.indexOf('    function flagged(note)',start);
  if(notes<0)throw Error('Shared notes missing');
  const records='    match /displayNames/{uid} { allow read: if activeMember(); }\n'+beta.slice(notes)
    .replace("'fluid','flagged'])", "'fluid','flagged','familyVisible'])")
    .replace('&& entry.actor ==', `&& entry.get('familyVisible',false) is bool
          && (entry.kind == 'entry' || entry.get('familyVisible',false) ==
            get(/databases/$(database)/documents/sharedCare/$(entry.target)).data.get('familyVisible',false))
          && entry.actor ==`);
  if(records.includes('request.auth != null')||records.includes('match /users/'))
    throw Error('Unexpected access path');
  return `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function owner() { return false; }
    function recentLogin() {
      return request.auth != null && request.auth.token.aud == 'demo-spark-care'
        && request.auth.token.firebase.sign_in_provider == 'password'
        ${passwordOnlyDemo?'':`&& request.auth.token.email_verified == true
        && request.auth.token.firebase.sign_in_second_factor == 'totp'`}
        && request.auth.token.auth_time is int
        && request.auth.token.auth_time * 1000 <= request.time.toMillis()
        && request.auth.token.auth_time * 1000 > request.time.toMillis() - 600000;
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
        && request.auth.token.firebase.second_factor_identifier is string
        && request.auth.token.firebase.second_factor_identifier.size() > 0
        && grant().factorId == request.auth.token.firebase.second_factor_identifier`}
        && grant().uid == request.auth.uid && grant().role == role()
        && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.active == true
        && request.auth.token.auth_time * 1000 >
          grant().revokedAt.toMillis();
    }
    function activeMember() { return approved() && role() != 'Family'; }
    match /sharedCare/{id} {
      allow read: if approved() && role() == 'Family' && resource.data.familyVisible == true;
    }
    function writer() { return activeMember(); }
    function supervisor() { return activeMember() && role() in ['Administrator','Care Manager']; }
    match /access/{uid} {
      allow get: if approved() && request.auth.uid == uid;
      allow update: if approved() && request.auth.uid == uid
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['revokedAt'])
        && request.resource.data.revokedAt == request.time
        && request.time > resource.data.revokedAt;
    }
    match /users/{uid} {
      allow get: if approved() && uid == request.auth.uid;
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
  replace('Sign in to check administrator access.','Sign in for practice.');
  replace(/<header>.*?<\/aside>/,'<header><h2>Care notes · Practice</h2></header><aside>Fictional entries only. Sign in again after ten minutes. Online sign-out closes your sessions on all devices.</aside>');
  replace('</style>', '#quick button:nth-child(n){flex:1 1 0}#quick{flex-wrap:nowrap}#quick button:last-child{background:#11695f}</style>');
  // Exclude team provisioning and shift listeners from the notes-only build.
  replace(/function openTeam[\s\S]*?function closeShared/, 'function closeShared');
  replace('<button type=submit>Save ${E(kind)}',`\${kind==='entry'?'<label><input type=checkbox name=familyVisible> Share this note and future changes with family</label>':x.familyVisible?'<p>Family can see this change, including the reason.</p>':'<p>Care team only</p>'}<button type=submit>Save \${E(kind)}`);
  replace("collection(db,'sharedCare'),{kind,", "collection(db,'sharedCare'),{kind,familyVisible:kind==='entry'?f.elements.familyVisible.checked:!!x.familyVisible,");
  replace('openTeam(user,role,live);','');
  // Remove medicine and report controls together with their listeners.
  replace(/stopMar=openMar[^\n]+/, 'selectDay=date=>{if(!date||!live())return false;useDay(date);return true;};');
  replace(/\$\('sharedMar'\)\.nextElementSibling.id='sharedPrn';/,'');
  replace(/fold\('sharedMar'.*\nfold\('sharedPrn'.*/,'');
  replace(/links.push\(\['sharedMar'.*/,'');
  replace(/<button id=jumpMar>.*<\/button>/,'<p style="margin:4px;padding:10px;background:#fff1d4;border-radius:8px">Use the agreed medication record.</p>');
  replace(/ \$\('jumpMar'\).disabled=[\s\S]*?\n};/,'');
  replace(/\$\{supervisor\?'<details class=fold id=gp>.*/,'');
  replace(/ \$\('goReviews'\).onclick=.*\n \$\('goReport'\).onclick=.*/, " $('goReviews').remove(); $('goReport').remove();");
  replace(/function openPrn\([\s\S]*?let temporarySession=false;/,'let temporarySession=false;');
  replace('Signed in as ${E(role)}. Earlier records are separate.', 'Signed in as ${E(role)}. Practice notes only.');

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
    let opened=false,grantRole,profileRole;
    const refuse=()=>{if(current()&&!idleExpired)lockAndSignOut();};
    const show=()=>{
      if(!current()||idleExpired||opened||!grantRole||!profileRole)return;
      if(grantRole!==profileRole||Date.now()>=expiry)return refuse();
      opened=true;
      if(profileRole==='Family'){
        const root=$('shared');
        root.hidden=false;
        stopTeam=(${familyView.toString()})({root,db,collection,query,where,onSnapshot});
      }else openShared(user,profileRole);
      status('Practice only. Access ends at '+new Date(expiry).toLocaleTimeString('en-GB')+'.');
    };
    const stopGrant=onSnapshot(doc(db,'access',auth.currentUser.uid),{includeMetadataChanges:true},snapshot=>{
      if(!current()||idleExpired)return;
      if(snapshot.metadata.fromCache){if(opened)refuse();return;}
      const grant=snapshot.data();
      if(grant?.uid!==user.uid || !(grant.revokedAt?.toMillis() < expiry-600000))return refuse();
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
