import { after, before, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDocs, setDoc, updateDoc, addDoc, serverTimestamp } from 'firebase/firestore';

let env;
const uid = 'fictional-regression-carer';
before(async () => {
  env = await initializeTestEnvironment({projectId:'demo-val-care-beta',firestore:{rules:await readFile('firestore.rules','utf8')}});
});
after(async () => { await env?.cleanup(); });
const profile = (role, active) => env.withSecurityRulesDisabled(async ctx => {
  await setDoc(doc(ctx.firestore(),'users',uid),{role,active});
});
const record = () => ({actor:uid,kind:'entry',target:'',createdAt:serverTimestamp(),date:'2026-12-10',time:'12:00',category:'Personal care',notes:'Fictional regression record',reason:'',fluid:0});
test('role downgrade and suspension revoke permissions for the same authenticated account', async () => {
  await profile('Carer',true);
  const db = env.authenticatedContext(uid).firestore();
  const shared = collection(db,'sharedCare');
  await assertSucceeds(getDocs(shared));
  await assertSucceeds(addDoc(shared,record()));
  await assertFails(updateDoc(doc(db,'users',uid),{role:'Administrator'}));
  await profile('Family',true);
  await assertSucceeds(getDocs(shared));
  await assertFails(addDoc(shared,record()));
  await profile('Family',false);
  await assertFails(getDocs(shared));
  await assertFails(addDoc(shared,record()));
  await profile('Unrecognised',true);
  await assertFails(getDocs(shared));
  await assertFails(addDoc(shared,record()));
});
