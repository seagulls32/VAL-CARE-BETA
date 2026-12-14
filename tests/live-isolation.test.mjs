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

test('password login with an active administrator profile leaves live records locked',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
  const {initializeApp,deleteApp}=await import('firebase/app');
  const {initializeAuth,inMemoryPersistence,connectAuthEmulator,signInWithEmailAndPassword,
    createUserWithEmailAndPassword,signOut}=await import('firebase/auth');
  const {getFirestore,connectFirestoreEmulator,getDocFromServer}=await import('firebase/firestore');
  const projectId='demo-closed-login';
  const rules=await readFile('ops/live/firestore.rules','utf8');
  const env=await initializeTestEnvironment({projectId,firestore:{rules}});
  t.after(()=>env.cleanup());
  const app=initializeApp({projectId,apiKey:'fictional'},projectId);
  t.after(()=>deleteApp(app));
  const auth=initializeAuth(app,{persistence:inMemoryPersistence});
  connectAuthEmulator(auth,'http://127.0.0.1:9099',{disableWarnings:true});
  const db=getFirestore(app);
  connectFirestoreEmulator(db,'127.0.0.1',8080);
  const email=crypto.randomUUID()+'@example.invalid';
  const password=crypto.randomUUID();
  const {user}=await createUserWithEmailAndPassword(auth,email,password);
  const profile='users/'+user.uid;
  await env.withSecurityRulesDisabled(async ctx=>{
    await setDoc(doc(ctx.firestore(),profile),{active:true,role:'Administrator'});
  });
  await signOut(auth);
  await assert.rejects(signInWithEmailAndPassword(auth,email,'incorrect'),{code:/^auth\/(wrong-password|invalid-credential)$/});
  const login=await signInWithEmailAndPassword(auth,email,password);
  assert.equal(login.user.uid,user.uid);
  await assertFails(getDocFromServer(doc(db,profile)));
  await assertFails(setDoc(doc(db,'sharedCare/example'),{fictional:true}));
  await signOut(auth);
  assert.equal(auth.currentUser,null);
});
