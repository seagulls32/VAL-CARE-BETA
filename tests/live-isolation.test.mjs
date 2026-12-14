import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,collection,getDoc,getDocs,setDoc,updateDoc,deleteDoc} from 'firebase/firestore';

test('initial live isolation denies anonymous, signed-in and privileged client access',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const rules=await readFile('ops/live/firestore.rules','utf8');
  const env=await initializeTestEnvironment({projectId:'demo-isolated-start',firestore:{rules}});
  t.after(()=>env.cleanup());
  const paths=['sharedCare/example','prnPrescriptions/example/history/1','users/example','marSchedules/example'];
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    for(const path of paths)await setDoc(doc(db,path),{fictional:true});
  });
  for(const ctx of [env.unauthenticatedContext(),env.authenticatedContext('example'),
    env.authenticatedContext('privileged',{role:'Administrator',admin:true})]){
    const db=ctx.firestore();
    for(const path of paths)await assertFails(getDoc(doc(db,path)));
    await assertFails(getDocs(collection(db,'sharedCare')));
    await assertFails(setDoc(doc(db,'sharedCare/new'),{fictional:true}));
    await assertFails(updateDoc(doc(db,'users/example'),{active:true}));
    await assertFails(deleteDoc(doc(db,'prnPrescriptions/example/history/1')));
  }
});
