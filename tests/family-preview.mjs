import test from 'node:test';
import assert from 'node:assert/strict';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {setDoc,doc,getDocFromServer,deleteDoc,Timestamp,serverTimestamp,runTransaction} from 'firebase/firestore';
import {familyRules} from '../ops/live/family/rules.mjs';
import {invitationQueue} from '../ops/spark/accounts.mjs';
for(const invited of ['Administrator','Family'])test('one invitation for '+invited+' per active TOTP admin, records and activation locked',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const projectId='demo-spark-care',now=Math.floor(Date.now()/1000);
  const env=await initializeTestEnvironment({projectId,firestore:{rules:familyRules(Date.now()+86400000).replaceAll('care-records-live',projectId)}});
  t.after(()=>env.cleanup());
  const email='admin@example.invalid',uid='testadmin'+invited,role='Administrator';
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    await setDoc(doc(db,'users',uid),{active:true,role,email});
    await setDoc(doc(db,'access',uid),{uid,fullLog:true,email,role,factorId:'factor',revokedAt:Timestamp.fromMillis(1)});
  });
  const claims={email,email_verified:true,aud:projectId,auth_time:now,firebase:{sign_in_provider:'password',sign_in_second_factor:'totp',second_factor_identifier:'factor'}};
  const client=changes=>env.authenticatedContext(uid,{...claims,...changes}).firestore();
  const db=client({});
  for(const changes of [{email_verified:false},{auth_time:now-610},{firebase:{sign_in_provider:'password'}},{email:'other@example.invalid'}])
    await assertFails(getDocFromServer(doc(client(changes),'inviteRequests',uid)));
  for(const path of ['users','access','marSchedules','sharedCare','prnPrescriptions','activationRequests']){
    await assertFails(getDocFromServer(doc(db,path,uid)));
    await assertFails(setDoc(doc(db,path,uid),{active:true}));
  }
  const queue=invitationQueue({uid,getIdTokenResult:async()=>({claims})},doc(db,'inviteRequests',uid),{getDocFromServer,runTransaction,serverTimestamp},()=>true,doc(db,'familyPreview',uid));
  const input={name:'Test',email:'family@example.invalid',role:invited};
  await assertFails(queue({...input,role:'Care Manager'}));
  await queue(input);
  assert.equal((await queue()).role,invited);
  await env.withSecurityRulesDisabled(ctx=>deleteDoc(doc(ctx.firestore(),'inviteRequests',uid)));
  assert.equal((await queue()).state,'processed');
  await assertFails(queue(input));
  const expired=await initializeTestEnvironment({projectId,firestore:{rules:familyRules(Date.now()-1000).replaceAll("care-records-live",projectId)}});
  t.after(()=>expired.cleanup());
  await assertFails(getDocFromServer(doc(expired.authenticatedContext(uid,claims).firestore(),"familyPreview",uid)));
});
