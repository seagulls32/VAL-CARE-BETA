import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { addDoc, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, runTransaction } from 'firebase/firestore';

const owner = 'KXf54fJkK7OIdUtRZUFQY1RmHQo1';
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-val-care-beta',
    firestore: { rules: await readFile('firestore.rules', 'utf8') },
  });
  await env.withSecurityRulesDisabled(async ctx => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'beta/logbook'), { records: [], meds: [], audit: [], revision: 0 });
    for (const [id, role, active] of [
      ['carer', 'Carer', true], ['manager', 'Care Manager', true],
      ['admin', 'Administrator', true], ['family', 'Family', true],
      ['suspended', 'Carer', false],
    ]) {
      await setDoc(doc(db, 'users', id), { role, active });
    }
  });
});

after(async () => { await env?.cleanup(); });

const dbFor = uid => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();
const entry = (actor, changes = {}) => ({
  actor, kind: 'entry', target: '', createdAt: serverTimestamp(), date: '2026-12-10',
  time: '12:00', category: 'Food & drink', notes: 'Fictional person offered water', reason: '', fluid: 125,
  ...changes,
});
const shared = db => collection(db, 'sharedCare');

test('legacy logbook and user management stay owner-only', async () => {
  await assertSucceeds(getDoc(doc(dbFor(owner), 'beta/logbook')));
  await assertSucceeds(getDocs(collection(dbFor(owner), 'users')));
  for (const uid of [undefined, 'carer', 'manager', 'admin', 'family', 'suspended', 'unknown']) {
    await assertFails(getDoc(doc(dbFor(uid), 'beta/logbook')));
    await assertFails(getDocs(collection(dbFor(uid), 'users')));
  }
  await assertSucceeds(getDoc(doc(dbFor('family'), 'users/family')));
  await assertFails(updateDoc(doc(dbFor('family'), 'users/family'), { role: 'Administrator' }));
});

test('only active members read shared care and only writers add entries', async () => {
  for (const uid of [owner, 'carer', 'manager', 'admin', 'family']) {
    await assertSucceeds(getDocs(shared(dbFor(uid))));
  }
  for (const uid of [undefined, 'suspended', 'unknown']) {
    await assertFails(getDocs(shared(dbFor(uid))));
    await assertFails(addDoc(shared(dbFor(uid)), entry(uid ?? 'unknown')));
  }
  await assertFails(addDoc(shared(dbFor('family')), entry('family')));
  for (const uid of [owner, 'carer', 'manager', 'admin']) {
    await assertSucceeds(addDoc(shared(dbFor(uid)), entry(uid)));
  }
});

test('shared care preserves history and limits who can correct or void', async () => {
  const carer = dbFor('carer');
  const original = await assertSucceeds(addDoc(shared(carer), entry('carer')));
  const correction = { kind: 'correction', target: original.id, reason: 'Fictional volume corrected', fluid: 150 };
  await assertFails(updateDoc(original, { fluid: 150 }));
  await assertFails(deleteDoc(doc(dbFor(owner), original.path)));
  await assertFails(addDoc(shared(carer), entry('manager')));
  await assertFails(addDoc(shared(carer), entry('carer', { notes: '  ' })));
  await assertFails(addDoc(shared(carer), entry('carer', { time: '29:99' })));
  await assertSucceeds(addDoc(shared(carer), entry('carer', correction)));
  await assertSucceeds(addDoc(shared(dbFor('manager')), entry('manager', { ...correction, kind: 'void' })));
  const managerOriginal = await assertSucceeds(addDoc(shared(dbFor('manager')), entry('manager')));
  await assertFails(addDoc(shared(carer), entry('carer', { ...correction, target: managerOriginal.id })));
});

test('browser saves fictional care, blocks offline controls, reconnects and expires inactive session', async () => {
  const { chromium } = await import('playwright-core');
  const email = 'fictional-carer@example.test';
  const password = 'emulator-only-password';
  const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  if (!response.ok) throw Error('Fictional account creation failed: ' + await response.text());
  const { localId } = await response.json();
  await env.withSecurityRulesDisabled(async ctx => {
    await setDoc(doc(ctx.firestore(), 'users', localId), { role: 'Carer', active: true });
  });

  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(12000);
    page.on('pageerror', error => console.error(error));
    await page.clock.install();
    await page.goto('http://127.0.0.1:5000/?emulator', { timeout: 15000 });
    await page.getByText('Sign in to access the fictional beta.', { exact: true }).waitFor({ timeout: 15000 });
    await page.locator('#loginform input[name=email]').fill(email);
    await page.locator('#loginform input[name=password]').fill(password);
    await page.locator('#loginform button').click();
  await page.locator('#quick').getByText('Write').click();
    await page.locator('#sharedEdit textarea[name=notes]').fill('Fictional browser test handover');
    await page.getByRole('button', { name: 'Save entry', exact: true }).click();
    await page.locator('#sharedList').getByText('Fictional browser test handover', { exact: true }).waitFor();
    const saved = await getDocs(shared(dbFor(localId)));
    assert.ok(saved.docs.some(document => document.data().notes === 'Fictional browser test handover'));
    await page.context().setOffline(true);
    await page.locator('#connectionWarning').waitFor({state:'visible'});
    assert.equal(await page.locator('#shared').evaluate(el=>el.inert), true);
    assert.equal(await page.locator('#app').evaluate(el=>el.inert), true);
    await page.context().setOffline(false);
    await page.locator('#connectionWarning').waitFor({state:'hidden'});
    await page.locator('#sharedList').getByText('Fictional browser test handover', {exact:true}).waitFor();
    await page.locator('#quick').getByText('Write').click();
    await page.locator('#sharedEdit textarea[name=notes]').click();
    // Advance browser time without waiting fifteen real minutes.
    await page.clock.fastForward(14 * 60 * 1000 + 1000);
    await page.getByRole('button', {name:'Stay signed in'}).waitFor();
    await page.getByRole('button', {name:'Stay signed in'}).click();
    await page.getByRole('button', {name:'Stay signed in'}).waitFor({state:'hidden'});
    await page.clock.fastForward(15 * 60 * 1000 + 1000);

    await page.locator('#shared').waitFor({ state: 'hidden' });
    await page.locator('#loginform').waitFor();
  } finally {
    await browser.close();
  }
});

test('administrator session warns at nine minutes and expires at ten', async () => {
  const { chromium } = await import('playwright-core');
  const email = 'fictional-admin@example.test', password = 'emulator-only-password';
  const response = await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key', {
    method:'POST', headers:{'Content-Type':'application/json'},
    body:JSON.stringify({email,password,returnSecureToken:true}),
  });
  assert.ok(response.ok);
  const {localId}=await response.json();
  await env.withSecurityRulesDisabled(async ctx=>{
    await setDoc(doc(ctx.firestore(),'users',localId),{role:'Administrator',active:true});
  });
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try {
    const context=await browser.newContext();const page=await context.newPage();
    page.setDefaultTimeout(15000);
    await page.clock.install();
    await page.goto('http://127.0.0.1:5000/?emulator');
    await page.locator('#loginform input[name=email]').fill(email);
    await page.locator('#loginform input[name=password]').fill(password);
    await page.locator('#loginform button').click();
  await page.locator('#quick').getByText('Write').click();
    await page.locator('#sharedEdit').waitFor();
    const other=await page.context().newPage();
    await other.goto('http://127.0.0.1:5000/?emulator');
    await other.getByText('Sign in to access the fictional beta.',{exact:true}).waitFor();
    await page.bringToFront();
    await page.locator('#sharedEdit').waitFor();
    await other.close();
    await page.locator('#quick').getByText('Write').click();
    await page.locator('#sharedEdit textarea[name=notes]').click();
    await page.clock.fastForward(9*60*1000+1000);
    await page.getByRole('button',{name:'Stay signed in'}).waitFor();
    await page.clock.fastForward(60*1000);
    await page.locator('#loginform').waitFor();
    await page.locator('#shared').waitFor({state:'hidden'});
    await page.getByText('Signed out after inactivity. Please sign in again.').waitFor();
    await page.locator('#loginform input[name=email]').fill(email);
    page.once('dialog',d=>d.accept());
    await page.locator('#forgot').click();
    await page.getByText(/check your inbox and spam folder/).waitFor();
    const codes=await fetch('http://127.0.0.1:9099/emulator/v1/projects/demo-val-care-beta/oobCodes');
    assert.ok((await codes.json()).oobCodes.some(c=>c.email===email&&c.requestType==='PASSWORD_RESET'));
  } finally { await browser.close(); }
});

test('MAR correction permissions and immutable original outcome', async () => {
  const schedule = await assertSucceeds(addDoc(collection(dbFor(owner),'marSchedules'),{name:'Fictional test medication',dose:'Test dose',date:'2026-12-11',due:'12:00'}));
  const initial = {actor:'carer',createdAt:serverTimestamp(),status:'Delayed',actual:'12:00',notes:'Fictional delay'};
  const outcome = doc(dbFor('carer'),'marOutcomes',schedule.id);
  await assertSucceeds(setDoc(outcome,initial));
  await assertFails(setDoc(outcome,initial));
  const correction = uid => ({target:schedule.id,actor:uid,createdAt:serverTimestamp(),status:'Given',actual:'12:30',notes:'Fictional follow-up',reason:'Delayed dose follow-up'});
  for(const uid of ['carer','family','suspended','unknown']) {
    await assertFails(addDoc(collection(dbFor(uid),'marCorrections'),correction(uid)));
  }
  await assertFails(addDoc(collection(dbFor('manager'),'marCorrections'),{...correction('manager'),reason:''}));
  await assertFails(addDoc(collection(dbFor('manager'),'marCorrections'),correction('carer')));
  const change = await assertSucceeds(addDoc(collection(dbFor('manager'),'marCorrections'),correction('manager')));
  await assertFails(updateDoc(change,{status:'Omitted'}));
  await assertFails(deleteDoc(doc(dbFor(owner),change.path)));
  assert.equal((await getDoc(outcome)).data().status,'Delayed');
  assert.equal((await getDoc(doc(dbFor('family'),change.path))).data().status,'Given');
  await assertFails(getDoc(doc(dbFor('suspended'),change.path)));
});

test('recurring fictional doses retain independent outcomes', async () => {
 const db=dbFor(owner);
 const first=doc(collection(db,'marSchedules')), second=doc(collection(db,'marSchedules'));
 await runTransaction(db,async tx=>{
  tx.set(first,{name:'Fictional recurring test',dose:'Test dose',date:'2026-12-20',due:'09:00'});
  tx.set(second,{name:'Fictional recurring test',dose:'Test dose',date:'2026-12-21',due:'09:00'});
 });
 const carer=dbFor('carer');
 await setDoc(doc(carer,'marOutcomes',first.id),{actor:'carer',createdAt:serverTimestamp(),status:'Given',actual:'09:00',notes:''});
 assert.equal((await getDoc(doc(carer,'marOutcomes',first.id))).data().status,'Given');
 assert.equal((await getDoc(doc(carer,'marOutcomes',second.id))).exists(),false);
});
test('aborted recurring schedule transaction leaves no partial records', async()=>{
 const db=dbFor(owner), first=doc(collection(db,'marSchedules')), second=doc(collection(db,'marSchedules'));
 await assert.rejects(runTransaction(db,async tx=>{
  tx.set(first,{name:'Fictional aborted batch',dose:'Test dose',date:'2026-12-22',due:'09:00'});
  tx.set(second,{name:'Fictional aborted batch',dose:'Test dose',date:'2026-12-23',due:'09:00'});
  throw Error('Simulated cancellation');
 }),/Simulated cancellation/);
 assert.equal((await getDoc(first)).exists(),false);
 assert.equal((await getDoc(second)).exists(),false);
});

test('recurring schedule can be retried after a cancelled transaction', async()=>{
 const db=dbFor(owner);
 const refs=[doc(collection(db,'marSchedules')),doc(collection(db,'marSchedules'))];
 const save=cancel=>runTransaction(db,async tx=>{
  for(let i=0;i<refs.length;i++)tx.set(refs[i],{name:'Fictional retry test',dose:'Test dose',date:'2026-12-'+(26+i),due:'09:00'});
  if(cancel)throw Error('Simulated cancellation');
 });
 await assert.rejects(save(true),/Simulated cancellation/);
 for(const ref of refs)assert.equal((await getDoc(ref)).exists(),false);
 await save(false);
 for(let i=0;i<refs.length;i++){
  const snap=await getDoc(refs[i]);
  assert.equal(snap.exists(),true);
  assert.equal(snap.data().date,'2026-12-'+(26+i));
 }
});

test('simultaneous recurring schedule transactions retain one matching record',async()=>{
 const db=dbFor(owner);
 const ref=doc(db,'marSchedules','fictional-concurrent-test');
 const save=()=>runTransaction(db,async tx=>{
  if((await tx.get(ref)).exists())throw Error('Already scheduled');
  tx.set(ref,{name:'Fictional concurrent test',dose:'Test dose',date:'2026-12-28',due:'09:00'});
 });
 const results=await Promise.allSettled([save(),save()]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(results.filter(x=>x.status==='rejected').length,1);
 assert.equal((await getDoc(ref)).data().name,'Fictional concurrent test');
});

const prnFixture={name:'Fictional PRN',dose:'One fictional unit',instructions:'Fictional test only',intervalMinutes:60,periodMinutes:1440,maxDoses:4};
async function prnSetup(id,changes={}){await assertSucceeds(setDoc(doc(dbFor(owner),'prnPrescriptions',id),{...prnFixture,...changes}));}
function prnRecord(uid,id,changes={}){
 const db=dbFor(uid),guard=doc(db,'prnGuards',id),event=doc(collection(db,'prnEvents'));
 return runTransaction(db,async tx=>{
  const old=await tx.get(guard);
  tx.set(doc(db,'prnPrescriptions',id,'history',String(old.exists()?old.data().count+1:1)),{event:event.id,createdAt:serverTimestamp()});
  tx.set(event,{prescription:id,actor:uid,createdAt:serverTimestamp(),reason:'Fictional symptom',...changes});
  tx.set(guard,{lastAt:serverTimestamp(),event:event.id,count:old.exists()?old.data().count+1:1});
 });
}
test('PRN first administration succeeds and immediate repeat is rejected',async()=>{
 await prnSetup('prn-first');
 await assertSucceeds(prnRecord('carer','prn-first'));
 await assertFails(prnRecord('carer','prn-first'));
 const g=await getDoc(doc(dbFor(owner),'prnGuards','prn-first'));
 assert.equal(g.data().count,1);
 const event=doc(dbFor(owner),'prnEvents',g.data().event);
 await assertFails(updateDoc(event,{reason:'Changed'}));
 await assertFails(deleteDoc(event));
});
test('PRN concurrent carers cannot both record a dose',async()=>{
 await prnSetup('prn-race');
 const result=await Promise.allSettled([prnRecord('carer','prn-race'),prnRecord('manager','prn-race')]);
 assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
 assert.equal((await getDoc(doc(dbFor(owner),'prnGuards','prn-race'))).data().count,1);
});
test('PRN rolling allowance and minimum interval independently reject early doses',async()=>{
 for(const [id,config,elapsed] of [['prn-allowance',{maxDoses:1},120],['prn-interval',{intervalMinutes:480},420]]){
  await prnSetup(id,config);
  await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),'prnGuards',id),{lastAt:new Date(Date.now()-elapsed*60000),count:1,event:'AAAAAAAAAAAAAAAAAAAA'});await setDoc(doc(ctx.firestore(),'prnPrescriptions',id,'history','1'),{createdAt:new Date(Date.now()-elapsed*60000),event:'AAAAAAAAAAAAAAAAAAAA'});});
  await assertFails(prnRecord('carer',id));
 }
 await prnSetup('prn-eligible');
 await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),'prnGuards','prn-eligible'),{lastAt:new Date(Date.now()-420*60000),count:1,event:'AAAAAAAAAAAAAAAAAAAA'});});
 await assertSucceeds(prnRecord('carer','prn-eligible'));
});
test('PRN stopped prescriptions and unauthorised writes are rejected',async()=>{
 await prnSetup('prn-stopped');
 await assertSucceeds(setDoc(doc(dbFor(owner),'prnStops','prn-stopped'),{actor:owner,createdAt:serverTimestamp(),reason:'Fictional stop'}));
 await assertFails(prnRecord('carer','prn-stopped'));
 await prnSetup('prn-access');
 for(const uid of ['family','suspended','unknown'])await assertFails(prnRecord(uid,'prn-access'));
 await assertFails(setDoc(doc(dbFor('carer'),'prnPrescriptions','unauthorised'),prnFixture));
 await assertFails(setDoc(doc(dbFor(owner),'prnPrescriptions','invalid'),{...prnFixture,maxDoses:0}));
 await assertFails(prnRecord('carer','prn-access',{actor:'manager'}));
 await assertFails(prnRecord('carer','prn-access',{reason:''}));
 await assertFails(addDoc(collection(dbFor('carer'),'prnEvents'),{prescription:'prn-access',actor:'carer',createdAt:serverTimestamp(),reason:'Bypass attempt'}));
 await assertSucceeds(prnRecord('carer','prn-access'));
});

test('PRN permits prescribed minimum interval before rolling allowance is exhausted',async()=>{await prnSetup('prn-flex');await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),'prnGuards','prn-flex'),{lastAt:new Date(Date.now()-120*60000),count:1,event:'AAAAAAAAAAAAAAAAAAAA'});});await assertSucceeds(prnRecord('carer','prn-flex'));});

test('PRN rolling maximum blocks extra doses and permits only one after oldest expires',async()=>{
 const id='prn-rolling-boundary';
 await prnSetup(id,{maxDoses:3,intervalMinutes:60,periodMinutes:1440});
 const seed=async ages=>env.withSecurityRulesDisabled(async ctx=>{
  const db=ctx.firestore(),base=Date.now();
  for(let i=0;i<ages.length;i++){
   const event=String(i+1).padStart(20,'0'),createdAt=new Date(base-ages[i]*60000);
   await setDoc(doc(db,'prnPrescriptions',id,'history',String(i+1)),{event,createdAt});
   await setDoc(doc(db,'prnEvents',event),{prescription:id,actor:'carer',createdAt,reason:'Fictional seeded administration'});
  }
  await setDoc(doc(db,'prnGuards',id),{count:ages.length,lastAt:new Date(base-ages.at(-1)*60000),event:String(ages.length).padStart(20,'0')});
 });
 await seed([180,120]);
 await assertSucceeds(prnRecord('carer',id));
 await seed([240,180,120]);
 await assertFails(prnRecord('carer',id));
 assert.equal((await getDoc(doc(dbFor(owner),'prnGuards',id))).data().count,3);
 await seed([1500,180,120]);
 const results=await Promise.allSettled([prnRecord('carer',id),prnRecord('manager',id)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
 assert.equal((await getDoc(doc(dbFor(owner),'prnGuards',id))).data().count,4);
 await assertFails(prnRecord('carer',id));
});

const amendment = (changes={})=>({actor:owner,createdAt:serverTimestamp(),dose:'Fictional revised dose',instructions:'Fictional instructions',reason:'Fictional prescription source',...changes});
async function amendmentFixture(id){
 const db=dbFor(owner);
 await assertSucceeds(setDoc(doc(db,'marSchedules',id),{name:'Fictional amendment test',dose:'Original fictional dose',date:'2026-12-28',due:'09:00'}));
 return doc(db,'marChanges',id);
}
function amendAgain(p,changes={},archiveChanges={}){
 const db=p.firestore;
 return runTransaction(db,async tx=>{
  const old=await tx.get(p);
  const archive=doc(collection(p,'history'));
  tx.set(archive,{...old.data(),...archiveChanges});
  tx.set(p,amendment({...changes,archive:archive.id}));
 });
}
test('repeat prescription amendments preserve exact immutable history',async()=>{
 const p=await amendmentFixture('amend-history-test');
 await assertSucceeds(setDoc(p,amendment()));
 const first=(await getDoc(p)).data();
 await assertSucceeds(amendAgain(p,{dose:'Second fictional dose'}));
 const second=(await getDoc(p)).data();
 await assertSucceeds(amendAgain(p,{dose:'Third fictional dose'}));
 const history=await getDocs(collection(p,'history'));
 assert.equal(history.size,2);
 assert.deepEqual((await getDoc(doc(p,'history',second.archive))).data(),first);
 const latest=(await getDoc(p)).data();
 assert.deepEqual((await getDoc(doc(p,'history',latest.archive))).data(),second);
 for(const row of history.docs){
  await assertFails(updateDoc(row.ref,{reason:'Tampered'}));
  await assertFails(deleteDoc(row.ref));
 }
 await assertFails(deleteDoc(p));
 await assertFails(setDoc(p,amendment()));
 await assertFails(amendAgain(p,{}, {dose:'Forged archive'}));
 await assertFails(setDoc(doc(collection(p,'history')),first));
 assert.equal((await getDoc(p)).data().dose,'Third fictional dose');
});
test('amendments reject unauthorised actors and invalid prescription details',async()=>{
 const p=await amendmentFixture('amend-access-test');
 for(const uid of ['carer','manager','admin','family','suspended','unknown',undefined]){
  await assertFails(setDoc(doc(dbFor(uid),p.path),amendment({actor:uid||'unknown'})));
 }
 for(const changes of [{reason:''},{dose:''},{actor:'carer'},{createdAt:new Date(0)},{instructions:'x'.repeat(2001)}]){
  await assertFails(setDoc(p,amendment(changes)));
 }
 await assertSucceeds(setDoc(p,amendment()));
 await assertSucceeds(getDocs(collection(doc(dbFor('family'),p.path),'history')));
 await assertFails(getDocs(collection(doc(dbFor('suspended'),p.path),'history')));
});
test('amendments cannot change administered or discontinued doses',async()=>{
 for(const [id,kind] of [['amend-administered-test','outcome'],['amend-stopped-test','stop']]){
  const p=await amendmentFixture(id);
  await assertSucceeds(setDoc(p,amendment()));
  await env.withSecurityRulesDisabled(async ctx=>{
   await setDoc(doc(ctx.firestore(),kind==='outcome'?'marOutcomes':'marDiscontinuations',id),{actor:owner,createdAt:new Date(),reason:'Fictional fixture'});
  });
  await assertFails(amendAgain(p));
  assert.equal((await getDocs(collection(p,'history'))).size,0);
 }
});

test('four role browser access to fictional shared care records',async()=>{
 const {chromium}=await import('playwright-core');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  await prnSetup('gap',{name:'Fictional incomplete PRN'});
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'prnGuards','gap'),
    {count:1,event:'AAAAAAAAAAAAAAAAAAAA',lastAt:new Date()}));
  await prnSetup('rehearsal',{name:'Fictional rehearsal PRN'});
  await assertFails(setDoc(doc(dbFor(owner),'prnPrescriptions','invalid-period'),{...prnFixture,intervalMinutes:240,periodMinutes:15}));
  const legacy=doc(collection(dbFor(owner),'marSchedules'));
  const modern=doc(collection(dbFor(owner),'marSchedules'));
  const fixture={name:'Fictional legacy tablet',dose:'Test A',due:'08:30',date:'2025-01-02'};
  await setDoc(legacy,fixture);
  const stopped=await addDoc(collection(dbFor(owner),'marSchedules'),{...fixture,name:'Fictional discontinued'});
  await setDoc(doc(dbFor(owner),'marDiscontinuations',stopped.id),{actor:owner,createdAt:serverTimestamp(),reason:'Fictional stop'});
  await setDoc(modern,{...fixture,name:'Fictional current tablet',instructions:'Test <b>label</b>'});
  const revised=doc(collection(dbFor(owner),'marSchedules'));
  await setDoc(revised,{...fixture,name:'Fictional revised tablet',dose:'Superseded test dose'});
  await setDoc(doc(dbFor(owner),'marChanges',revised.id),amendment());
  const original=doc(dbFor('carer'),'marOutcomes',revised.id);
  await setDoc(original,{actor:'carer',createdAt:serverTimestamp(),status:'Delayed',actual:'08:31',notes:'Fictional delay'});
  await addDoc(shared(dbFor('carer')),{...entry('carer'),date:'2025-03-01',category:'Health & wellbeing',fluid:0,notes:'Fictional wellbeing observation'});
  await addDoc(shared(dbFor('carer')),{...entry('carer'),date:'2025-02-28',category:'Food & drink',fluid:220,notes:'Fictional water'});
  await addDoc(shared(dbFor('carer')),entry('carer',{date:'2025-03-01',category:'Sleep',fluid:0,notes:'I noticed — fictional longer nap'}));
  await addDoc(shared(dbFor('carer')),entry('carer',{date:'2025-02-27',fluid:785,notes:'Fictional juice'}));
  await addDoc(shared(dbFor('carer')),entry('carer',{date:'2025-03-01',fluid:0,category:'Concerns & handover',notes:'Fictional concern'}));
  await prnSetup('gp-example',{name:'Fictional powder',dose:'1 sachet · 1 sachet'});
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore(),createdAt=new Date('2025-03-01T09:00:00Z');
   const e=await addDoc(collection(db,'prnEvents'),{prescription:'gp-example',createdAt,actor:'carer',reason:'Fictional symptom'});
   await setDoc(doc(db,'prnGuards','gp-example'),{count:1,event:e.id,lastAt:createdAt});
   await addDoc(collection(db,'prnEffects'),{event:e.id,actor:'carer',createdAt:new Date('2025-03-01T11:00:00Z'),note:'Fictional effect'});
  });
  const refused=await addDoc(collection(dbFor(owner),'marSchedules'),{name:'Fictional refusal',dose:'One unit',date:'2025-03-01',due:'08:30'});
  await setDoc(doc(dbFor('carer'),'marOutcomes',refused.id),{actor:'carer',createdAt:serverTimestamp(),status:'Refused',actual:'08:31',notes:'Declined'});
  const review=(uid,id,status)=>setDoc(doc(dbFor(uid),'marReviews',id+'_original'),{target:id,version:'original',actor:uid,createdAt:serverTimestamp(),status,reason:'Checked'});
  await assertFails(review('carer',refused.id,'Refused'));
  await assertFails(review('family',refused.id,'Refused'));
  await assertFails(review('suspended',refused.id,'Refused'));
  await assertFails(review(owner,revised.id,'Refused'));
  for(const [i,role] of ['Administrator','Care Manager','Carer','Family'].entries()){
   const email='fictional-role-'+i+'@example.test',password='emulator-only-role-password';
   const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
   assert.ok(response.ok);
   const {localId}=await response.json();
   await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'users',localId),{role,active:true}));
   const context=await browser.newContext({viewport:{width:390,height:844}});
   try{
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    await page.goto('http://127.0.0.1:5000/?emulator');
    await page.locator('#loginform input[name=email]').fill(email);
    await page.locator('#loginform input[name=password]').fill(password);
    await page.locator('#loginform button').click();
    await page.getByText('Signed in as '+role+'. Earlier records are separate.',{exact:true}).waitFor();
  assert.equal(await page.locator('#shared .fold[open]').count(),0);
    assert.equal(await page.locator('#sharedFormFold').count(),role==='Family'?0:1);
    assert.equal(await page.locator('#team').count(),['Care Manager','Carer'].includes(role)?1:0);
    assert.equal(await page.locator('#ownerActivity').count(),0);
    await page.locator('#sharedDate').waitFor();
    for(const selector of ['#management','#gp','#reviewTotals']){
     assert.equal(await page.locator(selector).count(),i<2?1:0,role+' '+selector);
    }
    if(role==='Care Manager'){
     const overview=page.locator('#management');
     await overview.locator(':scope > summary').click();
     await page.locator('#flagAlert .unread').first().click();
     await overview.locator('article').filter({hasText:'Fictional concern'}).getByText('Mark as read').click();
     await overview.locator('#managerRead').getByText(/Read by/).waitFor({state:'attached'});
     await page.locator('#flagAlert .waiting').click();
     await overview.locator('[data-draft]').fill('Fictional follow-up completed');
     await overview.locator('[data-resolve]').click();
     await overview.locator('#managerResolved').getByText(/Fictional follow-up completed/).waitFor({state:'attached'});
     assert.equal(await page.locator('#flagAlert .waiting').count(),0);
     await overview.locator('#managerAudit summary').click();
     await overview.locator('#mgDate').fill('2025-03-01');
     assert.match(await overview.locator('#mgRows').innerText(),/Fictional concern/);
     await overview.locator('#goReport').click();
     await page.locator('#gpShow').click();
     await page.locator('#gpOutput h2').waitFor();
     await page.locator('#gp > summary').click();
     await overview.locator(':scope > summary').click();
    }
    assert.doesNotMatch(await page.locator('#quick').innerText(),/\b(PRN|MAR)\b/);
    if(role==='Administrator'){
     const warning=page.locator('#dashAlerts button').filter({hasText:'Fictional refusal'});
     await page.locator('#sharedSummary').getByText(/Outstanding medicine reviews/).waitFor();
     await warning.click();
     assert.equal(await page.locator('#marDate').inputValue(),'2025-03-01');
     const accept=d=>d.accept(d.type()==='prompt'?'Fictional review complete':undefined);
     page.on('dialog',accept);
     await page.getByRole('button',{name:'Mark resolved'}).click();
     await warning.waitFor({state:'detached'});
     await page.locator('#marRows').getByText('✓ Review resolved').waitFor();
     page.off('dialog',accept);
     await page.locator('#marRows summary').click();
     await page.locator('#marRows').getByText(/Fictional review complete/).waitFor();
     await assertFails(review(owner,refused.id,'Refused'));
     await page.locator('#sharedDate').fill('2025-03-01');
     await page.locator('#gp summary').click();
     await page.locator('#gpShow').click();
     const report=page.locator('#gpOutput');
     assert.deepEqual(await report.locator('dl').first().locator('dd').allTextContents(),['1,005 ml','2 of 7','503 ml','5']);
     assert.match(await report.innerText(),/Fictional concern/);
     assert.match(await report.innerText(),/Fictional effect/);
     assert.doesNotMatch(await report.innerText(),/1 sachet · 1 sachet/);
     assert.equal(await report.locator('.reportAlert').count(),1);
     assert.ok(await report.locator('#gpDoses').isHidden());
     await report.getByRole('button',{name:/Scheduled doses and follow-ups/}).click();
     assert.match(await report.innerText(),/Fictional review complete/);
     assert.match(await report.innerText(),/Fictional wellbeing observation/);
     assert.match(await report.innerText(),/Sleep · I noticed — fictional longer nap/);
     await page.locator('#gpPeriod').selectOption('month');
     await page.locator('#gpShow').click();
     assert.ok(await report.locator('#gpFluids').isHidden());
     assert.match(await report.innerText(),/Unavailable/);
     assert.doesNotMatch(await report.innerText(),/220 ml/);
     await page.emulateMedia({media:'print'});
     assert.ok(await page.locator('#quick').isHidden());
     assert.ok(await report.isVisible());
     assert.match(await report.innerText(),/31.03.2025 · No volume recorded/);
     assert.match(await report.innerText(),/Fictional review complete/);
     if(process.env.GP_SAMPLE)await page.pdf({path:process.env.GP_SAMPLE,format:'A4',margin:{top:'15mm',bottom:'15mm',left:'15mm',right:'15mm'}});
     await page.emulateMedia({media:'screen'});
     await page.locator('#gp summary').click();
     await page.locator('#dashAlerts button').filter({hasText:'Fictional revised tablet'}).click();
     await page.locator('#marRows .delayNote p').waitFor();
     assert.equal(await page.locator('#marDate').inputValue(),'2025-01-02');
    }
    await page.locator('#prnAlert button').filter({hasText:'Fictional incomplete PRN'}).click();
    assert.match(await page.locator('article:focus').innerText(),/history incomplete/);
    const prn=page.locator('article').filter({hasText:'Fictional rehearsal PRN'});
    await prn.waitFor();
    assert.match(await prn.textContent(),/1 hour between doses. Maximum 4 doses in any 24 hours/);
    const gap=page.locator('article').filter({hasText:'Fictional incomplete PRN'});
    await gap.getByText(/history incomplete/).waitFor();
    assert.equal(await gap.locator('button').count(),0);
    if(role==='Carer'){
     const accept=dialog=>dialog.accept(dialog.type()==='prompt'?'Fictional reason':undefined);
     page.on('dialog',accept);
     await prn.getByRole('button',{name:'Record dose given'}).click();
     await prn.getByText(/Last recorded .UK./).waitFor();
     const card=prn.locator('.lastAdministration');
     assert.match(await card.innerText(),/Recorded by.*Reason.*Fictional reason.*Awaiting follow-up/s);
     await prn.getByRole('button',{name:'Record effect'}).click();
     await prn.locator('[name=effect]').fill('Fictional improvement');
     await prn.getByText('Save effect').click();
     await card.getByText(/Fictional improvement/).waitFor();
     const eventId=(await getDoc(doc(dbFor(owner),'prnGuards','rehearsal'))).data().event;
     const saved=(await getDocs(collection(dbFor(owner),'prnEffects'))).docs.find(d=>d.data().event===eventId);
     assert.ok(saved,'Expected an effect for the recorded rehearsal dose');
     const effect=saved.data();
     assert.equal(effect.actor,localId);
     assert.equal((await getDoc(doc(dbFor(owner),'prnEvents',effect.event))).data().prescription,'rehearsal');
     await assertFails(deleteDoc(saved.ref));
     await assertFails(addDoc(collection(dbFor('family'),'prnEffects'),{...effect,actor:'family',createdAt:serverTimestamp()}));
     await assertFails(addDoc(collection(dbFor(owner),'prnEffects'),{...effect,actor:owner,event:'zzzzzzzzzzzzzzzzzzzz',createdAt:serverTimestamp()}));
     page.off('dialog',accept);
     await page.locator('#addShift').click();
     const note=page.locator('#sharedEdit');
     assert.equal(await note.locator('select').inputValue(),'Concerns & handover');
     assert.ok(await note.locator('[name=flagged]').isChecked());
     await note.locator('select').selectOption('Sleep');
     assert.ok(!await note.locator('[name=flagged]').isChecked());
     await note.locator('[name=flagged]').check();
     await note.locator('textarea').fill('Fictional night handover <b>review</b>');
     await note.locator('[type=submit]').click();
     await page.locator('#shiftNotes > summary').click();
     await page.locator('#shiftNotes').getByText(/Fictional night handover/).waitFor();
     assert.match(await page.locator('#shiftNotes').textContent(),/Fictional night handover <b>review<.b>/);
    }
    if(role==='Family'){
     assert.equal(await page.locator('#addShift').count(),0);
     assert.equal(await prn.locator('button').count(),0);
     assert.match(await prn.textContent(),/Fictional reason/);
     await prn.locator('.lastAdministration').getByText(/Fictional improvement/).waitFor();
     assert.match(await prn.locator('details').last().textContent(),/Fictional improvement/);
     assert.match(await page.locator('#shiftNotes').textContent(),/Fictional night handover <b>review<.b>/);
     await page.locator('#sharedDate').fill(fixture.date);
     assert.doesNotMatch(await page.locator('#shiftNotes').textContent(),/Fictional night handover/);
     await page.locator('#jumpMar').click();
     assert.equal(await page.locator('#marDate').inputValue(),fixture.date);
     assert.equal(await page.locator('#sharedDate').inputValue(),fixture.date);
     await page.locator('#quick').getByText('Notes').click();
    }else {await page.locator('#sharedDate').fill(fixture.date);await page.locator('#jumpMar').click();}
    const rows=page.locator('#marRows');
    await rows.getByText('Instructions: Test <b>label</b>',{exact:true}).waitFor();
    assert.equal(await rows.locator('aside b').count(),0);
    assert.match(await page.locator('#doseSummary').textContent(),/Discontinued: 1/);
    assert.equal(await rows.locator('article').filter({hasText:'Fictional discontinued'}).locator('[data-dose]').count(),0);
    const oldRow=rows.locator('article').filter({hasText:fixture.name});
    await oldRow.waitFor();
    const revisedRow=rows.locator('article').filter({hasText:'Fictional revised tablet'});
    if(role==='Care Manager'){
     const messages=[];
     page.on('dialog',async dialog=>{messages.push(dialog.message());await dialog.accept();});
     await revisedRow.locator('.delayNote summary').click();
     await revisedRow.locator('.delayNote p').waitFor();
     await revisedRow.locator('.delayNote summary').click();
     assert.ok(await revisedRow.locator('.delayNote p').isHidden());
     await revisedRow.locator('[data-correct]').click();
     const form=page.locator('#marCorrection');
     assert.match(await form.locator('h3').innerText(),/Fictional revised dose · 2025-01-02 at 08:30/);
     assert.match(await form.locator('aside').innerText(),/Fictional instructions/);
     await form.locator('[value=resolved]').check();
     assert.equal(await form.locator('[name=actual]').inputValue(),'');
     await form.locator('select').selectOption('Refused');
     assert.match(await form.locator('#reviewHint').innerText(),/separate supervisor review/);
     await form.locator('select').selectOption('Given');
     await form.locator('[name=actual]').fill('08:45');
     await form.locator('[name=notes]').fill('Fictional follow-up');
     await page.locator('#hideReview').click();
     assert.ok(await form.isHidden());
     assert.match(await revisedRow.innerText(),/Delayed.*Follow-up needed/);
     assert.equal(messages.length,0);
     assert.equal((await getDocs(collection(dbFor(owner),'marCorrections'))).docs.filter(d=>d.data().target===revised.id).length,0);
     const summary=page.locator('#marReview summary');
     assert.match(await summary.innerText(),/Unsaved changes/);
     await summary.click();
     assert.equal(await form.locator('[name=notes]').inputValue(),'Fictional follow-up');
     await summary.click();
     await revisedRow.locator('[data-correct]').click();
     assert.equal(await form.locator('select').inputValue(),'Given');
     await form.locator('[name=reason]').fill('   ');
     await form.locator('button').click();
     assert.match(messages[0],/reason for the correction/);
     await form.locator('[value=open]').check();
     assert.ok(await form.locator('select').isHidden());
     await form.locator('[name=notes]').fill('Fictional delay');
     await form.locator('[name=reason]').fill('Waiting for update');
     await form.locator('button').click();
     assert.match(messages[1],/Keep warning open/);
     await revisedRow.getByText('Review reason',{exact:true}).waitFor({state:'attached'});
     assert.match(await revisedRow.textContent(),/Review reason Waiting for update/);
     const delayedWarning=page.locator('#dashAlerts button').filter({hasText:'Fictional revised tablet'});
     await delayedWarning.waitFor();
     await revisedRow.locator('[data-correct]').click();
     await form.locator('[value=resolved]').check();
     await form.locator('select').selectOption('Given');
     await form.locator('[name=actual]').fill('08:45');
     await form.locator('[name=notes]').fill('Fictional follow-up');
     await form.locator('[name=reason]').fill('Fictional delay resolved');
     await form.locator('button').click();
     await delayedWarning.waitFor({state:'detached'});
     assert.match(messages[2],/Given at 08:45.*Fictional revised dose.*08:30/);
     await revisedRow.getByText('✓ Delay resolved').waitFor();
     await revisedRow.locator('.outcomeDetails summary').click();
     await revisedRow.locator('.outcomeDetails').getByText(/Fictional follow-up/).waitFor();
     assert.equal((await getDoc(original)).data().status,'Delayed');
    }
    if(role==='Family'){
     assert.match(await revisedRow.textContent(),/Fictional follow-up/);
     assert.match(await revisedRow.textContent(),/Fictional delay/);
    }
    if(role==='Carer'){
     page.on('dialog',dialog=>dialog.accept());
     await oldRow.locator('[data-dose]').click();
     await page.locator('#marOutcome select').selectOption('Refused');
     await page.locator('#marOutcome textarea').fill('Fictional refusal');
     await page.locator('#marOutcome button').click();
     await oldRow.locator('details').waitFor({state:'attached'});
     assert.equal(await oldRow.locator('[data-dose],[data-correct]').count(),0);
     assert.match(await oldRow.locator('.outcome').textContent(),/Recorded by/);
     const recorded=await getDoc(doc(dbFor(owner),'marOutcomes',legacy.id));
     assert.equal(recorded.data().actor,localId);
     assert.equal(recorded.data().status,'Refused');
    }
    if(role==='Family'){
     assert.match(await oldRow.textContent(),/Fictional refusal/);
    }
    if(role==='Family'){
     await page.locator('#sharedList article').first().waitFor();
     assert.equal(await page.locator('#sharedEdit').count(),0);
     assert.equal(await page.locator('[data-dose],[data-correct],[data-change],[data-bulk-change]').count(),0);
    }else{
     const notes='Fictional role browser entry '+role;
     await page.locator('#quick').getByText('Write').click();
     await page.locator('#sharedEdit textarea[name=notes]').fill(notes);
     await page.getByRole('button',{name:'Save entry',exact:true}).click();
     await page.locator('#sharedList').getByText(notes,{exact:true}).waitFor();
     const saved=await getDocs(shared(dbFor(localId)));
     assert.ok(saved.docs.some(d=>d.data().notes===notes&&d.data().actor===localId));
    }
   }finally{await context.close();}
  }
 }finally{await browser.close();}
});

test('isolated fictional care database backup and restoration round trip',async()=>{
 const {randomBytes}=await import('node:crypto');
 const {encryptBackup,decryptBackup}=await import('../scripts/backup-crypto.mjs');
 const isolated=await initializeTestEnvironment({projectId:'demo-val-care-restore',firestore:{rules:await readFile('firestore.rules','utf8')}});
 try{
  const key=randomBytes(32);
  let rows;
  await env.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore(),ref=doc(db,'sharedCare','fictional-restore-source');
   await setDoc(ref,entry('carer',{notes:'Fictional restoration sample'}));
   const snap=await getDoc(ref),data=snap.data();
   rows=[{id:snap.id,data:{...data,createdAt:{seconds:data.createdAt.seconds,nanoseconds:data.createdAt.nanoseconds}}}];
  });
  const recovered=decryptBackup(encryptBackup({version:1,rows},key),key);
  const {Timestamp}=await import('firebase/firestore');
  await isolated.withSecurityRulesDisabled(async ctx=>{
   const db=ctx.firestore();
   assert.equal((await getDocs(collection(db,'sharedCare'))).size,0);
   for(const row of recovered.rows){
    const {createdAt,...data}=row.data;
    await setDoc(doc(db,'sharedCare',row.id),{...data,createdAt:new Timestamp(createdAt.seconds,createdAt.nanoseconds)});
   }
   const restored=await getDoc(doc(db,'sharedCare',rows[0].id));
   const data=restored.data();
   assert.deepEqual({...data,createdAt:{seconds:data.createdAt.seconds,nanoseconds:data.createdAt.nanoseconds}},rows[0].data);
   await setDoc(doc(db,'users','restore-family'),{role:'Family',active:true});
  });
  const family=isolated.authenticatedContext('restore-family').firestore();
  await assertSucceeds(getDoc(doc(family,'sharedCare',rows[0].id)));
  await assertFails(updateDoc(doc(family,'sharedCare',rows[0].id),{notes:'Unauthorised edit'}));
 }finally{await isolated.clearFirestore();await isolated.cleanup();}
});

test('fictional shared care synchronises across independent phone and tablet browser sessions',async()=>{
 const {chromium}=await import('playwright-core');
 const {randomUUID}=await import('node:crypto');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const pages=[],uids=[];
  for(const [i,role] of ['Carer','Care Manager'].entries()){
   const email='sync-'+randomUUID()+'@example.test',password='emulator-only-sync-password';
   const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
   assert.ok(response.ok);
   const {localId}=await response.json();
   await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'users',localId),{role,active:true}));
   const context=await browser.newContext({viewport:i?{width:1024,height:768}:{width:390,height:844}});
   const page=await context.newPage();
   page.setDefaultTimeout(15000);
   await page.goto('http://127.0.0.1:5000/?emulator');
   await page.locator('#loginform input[name=email]').fill(email);
   await page.locator('#loginform input[name=password]').fill(password);
   await page.locator('#loginform button').click();
   await page.locator('#sharedFormFold > summary').click();
   await page.locator('#sharedListFold > summary').click();
   await page.getByText('Signed in as '+role+'. Earlier records are separate.',{exact:true}).waitFor();
   pages.push(page);uids.push(localId);
  }
  for(const i of [0,1]){
   const notes='Fictional sync '+randomUUID();
   await pages[i].locator('#sharedEdit textarea[name=notes]').fill(notes);
   await pages[i].getByRole('button',{name:'Save entry',exact:true}).click();
   for(const page of pages)await page.locator('#sharedList').getByText(notes,{exact:true}).waitFor();
  }
  const disconnected=pages[0],online=pages[1];
  await disconnected.context().setOffline(true);
  await disconnected.waitForFunction(()=>!navigator.onLine);
  const notes='Fictional reconnect '+randomUUID();
  await online.locator('#quick').getByText('Write').click();
  await online.locator('#sharedEdit textarea[name=notes]').fill(notes);
  await online.getByRole('button',{name:'Save entry',exact:true}).click();
  await online.locator('#sharedList').getByText(notes,{exact:true}).waitFor();
  await disconnected.context().setOffline(false);
  await disconnected.waitForFunction(()=>navigator.onLine);
  await disconnected.locator('#sharedList').getByText(notes,{exact:true}).waitFor({timeout:45000});
  await disconnected.context().setOffline(true);
  await disconnected.waitForFunction(()=>!navigator.onLine);
  await env.withSecurityRulesDisabled(async ctx=>updateDoc(doc(ctx.firestore(),'users',uids[0]),{active:false}));
  const restricted='Fictional post suspension '+randomUUID();
  await online.locator('#quick').getByText('Write').click();
  await online.locator('#sharedEdit textarea[name=notes]').fill(restricted);
  await online.getByRole('button',{name:'Save entry',exact:true}).click();
  await online.locator('#sharedList').getByText(restricted,{exact:true}).waitFor();
  await disconnected.context().setOffline(false);
  await disconnected.waitForFunction(()=>navigator.onLine);
  await assertFails(getDocs(collection(dbFor(uids[0]),'sharedCare')));
  await disconnected.locator('#sharedEdit').waitFor({state:'detached',timeout:45000});
  await disconnected.locator('#sharedList article').first().waitFor({state:'detached'});
  await disconnected.reload();
  await disconnected.locator('#sharedEdit').waitFor({state:'detached'});
  assert.equal(await disconnected.getByText(restricted,{exact:true}).count(),0);
 }finally{await browser.close();}
});

test('privileged browser sessions expire after ten minutes and hide care records',async()=>{
 const {chromium}=await import('playwright-core');
 const {randomUUID}=await import('node:crypto');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  for(const role of ['Administrator','Care Manager']){
   const email='idle-'+randomUUID()+'@example.test',password='emulator-only-idle-password';
   const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
   assert.ok(response.ok);
   const {localId}=await response.json();
   await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'users',localId),{role,active:true}));
   const context=await browser.newContext();
   try{
    const page=await context.newPage();
    page.setDefaultTimeout(15000);
    await page.clock.install();
    await page.goto('http://127.0.0.1:5000/?emulator');
    await page.locator('#loginform input[name=email]').fill(email);
    await page.locator('#loginform input[name=password]').fill(password);
    await page.locator('#loginform button').click();
    await page.getByText('Signed in as '+role+'. Earlier records are separate.',{exact:true}).waitFor();
    const remaining=await page.evaluate(uid=>Number(sessionStorage.getItem('val-care-idle:'+uid))-Date.now(),localId);
    assert.ok(remaining>590000&&remaining<=600000);
    const deadline=await page.evaluate(uid=>sessionStorage.getItem('val-care-idle:'+uid),localId);
    await page.locator("#sharedDate").waitFor();
    const alternate=await context.newPage();
    await alternate.bringToFront();
    await page.clock.fastForward(30000);
    await page.bringToFront();
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    assert.ok(await page.locator('#loginform').isHidden());
    assert.ok(await page.locator('#sharedDate').isVisible());
    await alternate.goto(page.url());
    await alternate.locator('#loginform').waitFor();
    await alternate.close();
    await page.clock.fastForward(90000);
    await page.reload();
    await page.getByText('Signed in as '+role+'. Earlier records are separate.',{exact:true}).waitFor();
    assert.equal(await page.evaluate(uid=>sessionStorage.getItem('val-care-idle:'+uid),localId),deadline);
    const afterReload=await page.evaluate(uid=>Number(sessionStorage.getItem('val-care-idle:'+uid))-Date.now(),localId);
    await page.clock.fastForward(afterReload-30000);
    await page.getByRole('button',{name:'Stay signed in'}).waitFor();
    await page.getByRole('button',{name:'Stay signed in'}).click();
    await page.getByRole('button',{name:'Stay signed in'}).waitFor({state:'hidden'});
    // Simulate a background tab whose timers have not run while wall time advances.
    const background=await context.newPage();
    await background.goto('about:blank');
    await background.bringToFront();
    const expiry=await page.evaluate(uid=>Number(sessionStorage.getItem('val-care-idle:'+uid)),localId);
    await page.clock.setSystemTime(expiry+1000);
    await page.bringToFront();
    // Explicit lifecycle event also covers headless browsers without native visibility transitions.
    await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    await page.locator('#loginform').waitFor({state:'visible'});
    await background.close();
    await page.locator('#sharedEdit').waitFor({state:'detached'});
   }finally{await context.close();}
  }
 }finally{await browser.close();}
});

test('concurrent fictional shared care corrections retain both revisions and original',async()=>{
 const original=await assertSucceeds(addDoc(shared(dbFor('carer')),entry('carer',{notes:'Fictional concurrent original'})));
 const before=(await getDoc(original)).data();
 const revisions=await Promise.all([
  assertSucceeds(addDoc(shared(dbFor('carer')),entry('carer',{kind:'correction',target:original.id,reason:'Fictional correction A',fluid:150}))),
  assertSucceeds(addDoc(shared(dbFor('manager')),entry('manager',{kind:'correction',target:original.id,reason:'Fictional correction B',fluid:200})))
 ]);
 assert.notEqual(revisions[0].id,revisions[1].id);
 assert.deepEqual((await getDoc(original)).data(),before);
 const rows=await getDocs(shared(dbFor('family')));
 for(const [i,revision] of revisions.entries()){
  const row=rows.docs.find(d=>d.id===revision.id);
  assert.ok(row);
  assert.equal(row.data().target,original.id);
  assert.equal(row.data().actor,i?'manager':'carer');
  await assertFails(deleteDoc(revision));
  await assertFails(updateDoc(revision,{reason:'Tampered'}));
 }
});

test('family browser displays multiple revision warning and full fictional audit history',async()=>{
 const {chromium}=await import('playwright-core');
 const {randomUUID}=await import('node:crypto');
 const tag='Fictional review '+randomUUID();
 const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 const original=await addDoc(shared(dbFor('carer')),entry('carer',{date,notes:tag}));
 for(const suffix of ['A','B'])await addDoc(shared(dbFor('carer')),entry('carer',{date,kind:'correction',target:original.id,notes:tag+' '+suffix,reason:'Fictional review '+suffix}));
 // Put the corrected note beyond the first eight displayed records.
 const careDb=shared(dbFor('carer'));
 await Promise.all(Array.from({length:9},(_,i)=>addDoc(careDb,entry('carer',{date,time:'16:0'+i,notes:'Later visit '+i}))));
 const email='review-'+randomUUID()+'@example.test',password='emulator-only-review-password';
 const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
 assert.ok(response.ok);
 const {localId}=await response.json();
 await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'users',localId),{role:'Family',active:true}));
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.goto('http://127.0.0.1:5000/?emulator');
  await page.locator('#loginform input[name=email]').fill(email);
  await page.locator('#loginform input[name=password]').fill(password);
  await page.locator('#loginform button').click();
  await page.locator('#quick').getByText('Notes').click();
  await page.getByText('Signed in as Family. Earlier records are separate.',{exact:true}).waitFor();
  const article=page.locator('#sharedList article').filter({hasText:tag});
  await page.locator('#reviewNotes').waitFor();
  assert.equal(await article.count(),0);
  await page.locator('#reviewNotes').click();
  await article.getByText('Multiple revisions — review required.',{exact:true}).waitFor();
  const shift=page.locator('#shiftNotes');
  assert.match(await shift.textContent(),/Multiple revisions/);
  assert.ok((await shift.textContent()).includes(tag+' B'));
  assert.ok(!(await shift.textContent()).includes(tag+' A'));
  await article.getByText('Audit history (3)',{exact:true}).click();
  for(const notes of [tag,tag+' A',tag+' B'])await article.locator('details p').filter({hasText:notes}).first().waitFor();
  assert.equal(await article.locator('details p').count(),3);
  const care=shared(dbFor('carer'));
  const drinkDate='2031-02-17';
  const drink=await addDoc(care,entry('carer',{date:drinkDate,notes:'Fictional tea'}));
  await addDoc(care,entry('carer',{date:drinkDate,kind:'correction',target:drink.id,reason:'Measured again',fluid:90,notes:'Corrected tea'}));
  await page.locator('#sharedDate').fill(drinkDate);
  await shift.locator(':scope > summary').click();
  await shift.getByText('90 ml at 12:00',{exact:true}).waitFor();
  assert.equal(await page.locator('#sharedSummary .metric').first().textContent(),'90 ml');
  await page.locator('#jumpDrink').click();
  assert.ok(await page.locator('#sharedList [data-drink=true]').evaluate(el=>el.getBoundingClientRect().top<innerHeight));
  await addDoc(care,entry('carer',{date:drinkDate,kind:'void',target:drink.id,reason:'Duplicate',notes:'Removed tea'}));
  await shift.getByText('No volume recorded.',{exact:true}).waitFor();
  assert.doesNotMatch(await shift.textContent(),/tea/);
  assert.equal(await page.locator('#sharedSummary .metric').first().textContent(),'0 ml');
  await page.locator('#sharedDate').fill(date);
  await page.locator('#reviewNotes').click();
  await article.waitFor();
  assert.equal(await article.locator('button').count(),0);
 }finally{await browser.close();}
});

test('phone and tablet handover preserves drafts and shows a saved observation on the selected date',async()=>{
 const {chromium}=await import('playwright-core');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const email='fictional-shift@example.test',password='emulator-only-shift';
  const result=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  assert.ok(result.ok);
  const {localId}=await result.json();
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'users',localId),{role:'Carer',active:true}));
  const page=await browser.newPage({viewport:{width:360,height:800},hasTouch:true});
  page.setDefaultTimeout(12000);
  await page.clock.install();
  await page.goto('http://127.0.0.1:5000/?emulator');
  await page.locator('#loginform input[name=email]').fill(email);
  await page.locator('#loginform input[name=password]').fill(password);
  await page.locator('#loginform button').click();
  await page.locator('#quick').getByText('Write').tap();
  const form=page.locator('#sharedEdit'),note=form.locator('[name=notes]');
  await page.getByRole('button',{name:'Washed',exact:true}).tap();
  await page.getByRole('button',{name:'Dressed',exact:true}).tap();
  assert.equal(await note.inputValue(),'Washed.\nDressed.');
  await note.fill('');
  await form.locator('select').selectOption({label:'Health & wellbeing'});
  await page.locator('#observation').getByText('Mum said').tap();
  assert.equal(await note.inputValue(),'Mum said — ');
  await form.locator('select').selectOption({label:'Sleep'});
  await page.locator('#observation').getByText(/How long was she awake/).waitFor();
  await form.locator('select').selectOption({label:'Health & wellbeing'});
  await note.fill('Fictional evening observation');
  assert.equal(await page.locator('#expandAll,#collapseAll').count(),0);
  const heading=page.locator('#sharedFormFold > summary');
  await page.locator('#sharedPrnFold > summary').tap();
  await heading.tap();
  assert.ok(await note.isHidden());
  assert.ok(await page.locator('#sharedPrn').isVisible());
  await heading.tap();
  assert.equal(await note.inputValue(),'Fictional evening observation');
  await page.locator('#sharedPrnFold > summary').tap();
  assert.ok(await note.isVisible());
  await page.locator('#sharedDate').fill('2025-01-09');
  page.once('dialog',d=>d.dismiss());
  await page.locator('#addShift').tap();
  assert.equal(await note.inputValue(),'Fictional evening observation');
  await form.locator('[name=date]').fill('2025-01-09');
  await form.locator('[name=time]').fill('21:15');
  assert.ok(await form.locator('[name=fluid]').isHidden());
  for(const label of ['Scheduled medicines','Medicines when needed','Notes','Write']){
   await page.locator('#quick').getByText(label,{exact:true}).tap();
   assert.equal(await note.inputValue(),'Fictional evening observation');
  }
  await form.locator('select').selectOption({label:'Food & drink'});
  await form.locator('[name=fluid]').fill('100');
  await form.locator('select').selectOption({label:'Health & wellbeing'});
  const alerts=[];
  page.once('dialog',async d=>{alerts.push(d.message());await d.accept();});
  await form.locator('[type=submit]').tap();
  assert.match(alerts[0],/Food & drink/);
  assert.equal(await note.inputValue(),'Fictional evening observation');
  await form.locator('[name=fluid]').fill('0');
  await form.locator('[type=submit]').tap();
  const shift=page.locator('#shiftNotes');
  await shift.locator(':scope > summary').tap();
  assert.ok(await shift.getByText(/Fictional evening observation/).isHidden());
  await page.locator('#shiftHealth summary').tap();
  await shift.getByText(/Fictional evening observation/).waitFor();
  await page.locator('#sharedFormFold summary').click();await page.locator('#newNote').waitFor();
  assert.ok(await form.isHidden());
  assert.match(await page.locator('#savedNote').textContent(),/Saved/);
  for(const width of [320,360,390,768]){
   await page.setViewportSize({width,height:800});
   assert.ok(await page.locator('#quick').evaluate(el=>el.scrollWidth<=el.clientWidth+1 && [...el.children].every(b=>b.scrollWidth<=b.clientWidth+1)));
   assert.ok(await page.locator('#sharedSummary').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  }
  await page.locator('#addShift').tap();
  assert.equal(await form.locator('[name=date]').inputValue(),'2025-01-09');
  await note.fill('Fictional morning visit requested');
  await form.locator('[type=submit]').tap();
  await shift.getByText(/Fictional morning visit requested/).waitFor();
  await page.reload();
  await page.locator('#sharedDate').fill('2025-01-09');
  await shift.locator(':scope > summary').tap();
  await shift.getByText(/Fictional morning visit requested/).waitFor();
  await page.locator('#shiftHealth summary').tap();
  assert.match(await shift.innerText(),/21:15/);
  const busyDay='2032-05-10';
  await env.withSecurityRulesDisabled(async ctx=>{
   const care=shared(ctx.firestore());
   await Promise.all(Array.from({length:24},(_,i)=>addDoc(care,entry(localId,{
    date:busyDay,time:String(i).padStart(2,'0')+':00',notes:'Visit '+i,
    category:i%2?'Personal care':'Food & drink',fluid:i%2?0:100
   }))));
  });
  await page.locator('#sharedDate').fill(busyDay);
  await page.locator('#quick').getByText('Notes').tap();
  await page.getByText(/Showing 8 of 24/).waitFor();
  await page.locator('#noteFilter').selectOption({label:'Personal care'});
  await page.getByText(/Showing 8 of 12/).waitFor();
  await page.getByText('Show 4 older notes').click();
  assert.equal(await page.locator('#sharedList article').count(),12);
  assert.equal(await page.locator('#jumpDrink .metric').textContent(),'1200 ml');
  await page.locator('#jumpList').tap();
  await page.getByText(/Showing 8 of 24/).waitFor();

  const due=new Date(Date.now()+60000);
  const date=due.toLocaleDateString('en-CA',{timeZone:'Europe/London'});
  const time=due.toLocaleTimeString('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit'});
  await addDoc(collection(dbFor(owner),'marSchedules'),{name:'Fictional clock test',dose:'One unit',date,due:time});
  await page.locator('#sharedDate').fill(date);await page.locator('#jumpMar').tap();
  const outcome=page.locator('#marRows article').filter({hasText:'Fictional clock test'}).locator('.outcome');
  await outcome.getByText('Pending',{exact:true}).waitFor();
  await page.locator('#sharedMarFold > summary').tap();
  await page.clock.fastForward(130000);
  await page.locator('#dashAlerts button').filter({hasText:'Fictional clock test'}).filter({hasText:/overdue/}).waitFor();
  assert.match(await page.locator('#dashAlerts .today strong').innerText(),/Today · [1-9]\d* outstanding/);
  assert.ok(await outcome.isHidden());
  await page.locator('#dashAlerts .today button').filter({hasText:'Fictional clock test'}).tap();
  await outcome.getByText(/OVERDUE/).waitFor();
 }finally{await browser.close();}
});

test('PRN corrections preserve old limits and lock after first administration',async()=>{
 const id='prn-correct';
 await prnSetup(id);
 const ref=doc(dbFor(owner),'prnPrescriptions',id);
 const {name,...fields}=prnFixture;
 const snapshot={...fields,changedAt:null,actor:'',reason:''};
 const revision={...prnFixture,periodMinutes:720,actor:owner,changedAt:serverTimestamp(),reason:'Fictional correction',revisions:[snapshot]};
 await assertFails(setDoc(doc(dbFor('carer'),'prnPrescriptions',id),revision));
 await assertFails(setDoc(ref,{...revision,revisions:[]}));
 await assertSucceeds(setDoc(ref,revision));
 const {name:n,revisions,...prior}=(await getDoc(ref)).data();
 await assertSucceeds(prnRecord('carer',id));
 await assertFails(setDoc(ref,{...revision,revisions:[snapshot,prior]}));
});

test('owner schedules two daily times for exactly seven shared dates',async()=>{
 const {chromium}=await import('playwright-core');
 const email='schedule-owner@example.test',password='fictional-owner-test';
 const result=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-val-care-beta/accounts',{
  method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer owner'},
  body:JSON.stringify({localId:owner,email,password})});
 assert.ok(result.ok,await result.text());
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  page.setDefaultTimeout(8000);
  await page.goto('http://127.0.0.1:5000/?emulator');
  await page.locator('#loginform input[name=email]').fill(email);
  await page.locator('#loginform input[name=password]').fill(password);
  await page.locator('#loginform button').click();
  const home=page.locator('#sharedDate'),med=page.locator('#marDate');
  await home.waitFor();
  const today=await home.inputValue();
  await home.fill('2035-12-13');
  await page.locator('#jumpMar').click();
  assert.equal(await med.inputValue(),'2035-12-13');
  await page.locator('#sharedMar .dateNotice').getByText(/Future date/).waitFor();
  const form=page.locator('#scheduleForm');
  assert.match(await page.locator('#careSync').textContent(),/last synced.*UK/);
  assert.ok(await form.isHidden());
  await page.locator('#scheduleFold summary').click();
  const messages=[];
  page.on('dialog',d=>{messages.push(d.message());return d.accept(d.type()==='prompt'?'Training complete':undefined);});
  await form.locator('[name=name]').fill('Fictional double');
  await form.locator('[name=dose]').fill('Test unit');
  await form.locator('[name=days]').fill('7');
  await form.locator('[name=due]').first().fill('09:00');
  await page.locator('#addTime').click();
  const second=form.locator('[name=due]').last();
  await second.fill('09:00');
  await form.getByText('Add scheduled doses').click();
  assert.match(messages.at(-1),/different/);
  await second.fill('18:43');
  await form.getByText('Add scheduled doses').click();
  const group=page.locator('#marRows .medicineGroup').filter({hasText:'Fictional double'});
  const rows=group.locator('article');
  await rows.nth(1).waitFor();
  assert.match(messages.at(-1),/14 fictional doses/);
  await page.locator('#saveReceipt').getByText('Schedule saved').waitFor();
  assert.ok(await form.isHidden());
  assert.equal(await group.locator('h4').count(),1);
  assert.deepEqual(await rows.locator('time').allTextContents(),['09:00','18:43']);
  assert.equal(await group.locator('[data-dose]').count(),2);
  assert.ok(await group.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await group.getByText('Manage medication').click();
  await group.getByText('Manage 18:43 dose').click();
  assert.ok(await group.locator('[data-stop]').first().isHidden());
  assert.ok(await group.locator('[data-stop]').last().isVisible());
  assert.ok(await rows.last().locator('[data-dose]').isDisabled());
  assert.ok(await page.locator('#sharedEdit [name=date]').evaluate(el=>el.validity.rangeOverflow));
  assert.equal(await page.locator('#marOutcome').count(),0);
  for(let day=13;day<=21;day++){
   const date='2035-12-'+day;
   await (day%2?med:home).fill(date);
   assert.equal(await med.inputValue(),date);
   assert.equal(await home.inputValue(),date);
   assert.equal(await page.locator('#sharedEdit [name=date]').inputValue(),date);
   assert.equal(await rows.count(),day<=19?2:0);
  }
  for(const [due,instructions] of [['09:00','Test only'],['12:00','Different'],['18:43','Test only']]){
   await addDoc(collection(dbFor(owner),'marSchedules'),{name:'Fictional double',date:'2025-04-02',dose:'Test unit',due,instructions});
  }
  await page.locator('#dashAlerts .previous button').filter({hasText:/Fictional double.*18:43/}).click();
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(),2);
  assert.equal(await group.locator('aside').count(),1);
  assert.equal(await group.locator('article:focus time').textContent(),'18:43');
  assert.ok(await group.locator('[data-stop]').last().isHidden());
  const noon=page.locator('#marRows article').filter({hasText:'Different'});
  await noon.locator('.doseManagement summary').click();
  await noon.locator('[data-stop]').click();
  await page.locator('#saveReceipt').getByText('Dose discontinued').waitFor();
  assert.match(messages.at(-1),/only this dose.*12:00/s);
  await page.locator('#dashAlerts button').filter({hasText:/Fictional double.*12:00/}).waitFor({state:'detached'});
  assert.equal(await page.locator('#dashAlerts button').filter({hasText:/Fictional double/}).count(),2);
  await rows.last().locator('[data-dose]').click();
  assert.match(await page.locator('#marOutcome h3').textContent(),/18:43/);
  await home.fill('2035-12-21');
  await page.locator('#quick').getByText('Write').click();
  await page.locator('#sharedEdit [name=notes]').fill('Keep my draft');
  await page.locator('#marToday').click();
  assert.match(await page.locator('#noteDayNotice').textContent(),/21.12.2035/);
  assert.equal(await page.locator('#sharedEdit [name=notes]').inputValue(),'Keep my draft');
  assert.equal(await home.inputValue(),today);
  assert.equal(await med.inputValue(),today);
  assert.equal(await page.locator('#sharedMar .dateNotice').textContent(),'');
 }finally{await browser.close();}
});

test('supervisor acknowledgements are immutable and linked to one handover version',async()=>{
 const note=await addDoc(shared(dbFor('carer')),entry('carer',{category:'Concerns & handover',fluid:0}));
 const read=(uid,id,actor=uid)=>setDoc(doc(dbFor(uid),'handoverReads',id),{actor,createdAt:serverTimestamp()});
 for(const uid of ['carer','family','suspended']){
  await assertFails(read(uid,note.id));
  await assertFails(getDocs(collection(dbFor(uid),'handoverReads')));
 }
 const resolve=(uid,id,reason='Followed up',actor=uid)=>setDoc(doc(dbFor(uid),'handoverResolutions',id),{actor,reason,createdAt:serverTimestamp()});
 await assertFails(resolve(owner,note.id));
 const flagged=await addDoc(shared(dbFor('carer')),entry('carer',{flagged:true}));
 await assertFails(addDoc(shared(dbFor('carer')),entry('carer',{flagged:'yes'})));
 await assertFails(addDoc(shared(dbFor('carer')),entry('carer',{kind:'correction',target:flagged.id,reason:'Unflag'})));
 await assertSucceeds(read(owner,flagged.id));
 for(const uid of ['carer','family','suspended'])await assertFails(resolve(uid,flagged.id));
 await assertFails(resolve(owner,flagged.id,'   '));
 await assertFails(resolve(owner,flagged.id,'ok','manager'));
 await assertSucceeds(resolve('manager',flagged.id));
 await assertFails(resolve(owner,flagged.id));
 await assertFails(deleteDoc(doc(dbFor(owner),'handoverResolutions',flagged.id)));
 await assertFails(read('manager',note.id,owner));
 await assertSucceeds(read('manager',note.id));
 await assertFails(read(owner,note.id));
 await assertFails(deleteDoc(doc(dbFor(owner),'handoverReads',note.id)));
 const corrected=await addDoc(shared(dbFor('manager')),entry('manager',{category:'Concerns & handover',fluid:0,kind:'correction',target:note.id,reason:'Test'}));
 await assertSucceeds(read(owner,corrected.id));
 const other=await addDoc(shared(dbFor('carer')),entry('carer'));
 await assertFails(read('manager',other.id));
 const dose=await addDoc(collection(dbFor(owner),'marSchedules'),{name:'Test review',date:'2025-01-01',due:'10:00',dose:'Training only'});
 await setDoc(doc(dbFor('carer'),'marOutcomes',dose.id),{actor:'carer',status:'Omitted',actual:'10:00',createdAt:serverTimestamp(),notes:'Test'});
 await assertSucceeds(setDoc(doc(dbFor('manager'),'marReviews',dose.id+'_original'),{actor:'manager',status:'Omitted',version:'original',target:dose.id,reason:'Test',createdAt:serverTimestamp()}));
});

test('manager can add only carers, plan cover and suspend without deleting history',async()=>{
  const db=dbFor('manager'), uid='abcdefghij1234567890abcdefgh';
  const profile={role:'Carer',name:'Practice',email:'practice@example.invalid',active:true,createdAt:serverTimestamp(),createdBy:'manager'};
  for(const role of ['Administrator','Family','Care Manager'])
    await assertFails(setDoc(doc(db,'users',uid),{...profile,role}));
  await runTransaction(db,async tx=>{
    tx.set(doc(db,'users',uid),profile);
    tx.set(doc(db,'displayNames',uid),{name:profile.name});
  });
  await assertFails(updateDoc(doc(db,'users',uid),{role:'Administrator'}));
  const shift={carer:uid,start:new Date('2027-01-10T21:00Z'),end:new Date('2027-01-11T07:00Z'),
    actor:'manager',at:serverTimestamp(),revision:1,cancelled:false};
  const r=doc(db,'rota/night');
  await assertFails(setDoc(r,{...shift,end:shift.start}));
  await assertFails(setDoc(r,{...shift,carer:'family'}));
  await setDoc(r,shift);
  await getDoc(doc(dbFor(uid),'rota/night'));
  for(const id of ['family','carer','suspended',undefined]){
    await assertFails(getDoc(doc(dbFor(id),'rota/night')));
    await assertFails(setDoc(doc(dbFor(id),'rota/extra'),{...shift,actor:id||'none'}));
  }
  const suspend={active:false,updatedAt:serverTimestamp(),updatedBy:'manager'};
  await assertFails(updateDoc(doc(db,'users/admin'),suspend));
  await updateDoc(doc(db,'users',uid),suspend);
  await assertFails(getDoc(doc(dbFor(uid),'rota/night')));
  await assertFails(setDoc(doc(db,'rota/extra'),shift));
  await assertFails(updateDoc(doc(db,'users',uid),{active:true}));
  const cover={...shift,carer:'carer',revision:2};
  await assertFails(setDoc(r,cover));
  await runTransaction(db,async tx=>{
    tx.set(doc(r,'history/1'),(await tx.get(r)).data());
    tx.set(r,cover);
  });
  await getDoc(doc(dbFor('carer'),'rota/night'));
  await assertFails(deleteDoc(doc(r,'history/1')));
  await assertFails(deleteDoc(r));
});

test('phone manager recruits, assigns an overnight shift, changes cover and suspends',async()=>{
 const {chromium}=await import('playwright-core');
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const email='rota-manager@example.test',password='emulator-only-role-password';
  const res=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
   method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
  const {localId}=await res.json();
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'users',localId),{role:'Care Manager',active:true}));
  const page=await browser.newPage({viewport:{width:360,height:740}});
  page.setDefaultTimeout(8000);
  page.on('dialog',d=>d.accept());
  page.on('pageerror',e=>console.log(e.message));
  await page.goto('http://127.0.0.1:5000/?emulator');
  await page.locator('#loginform input[name=email]').fill(email);
  await page.locator('#loginform input[name=password]').fill(password);
  await page.locator('#loginform button').click();
  await page.locator('#team > summary').click();
  await page.getByText('Manage carers',{exact:true}).click();
  await page.locator('#recruit [name=name]').fill('Practice cover');
  await page.locator('#recruit [name=email]').fill('rota-practice@example.test');
  await page.locator('#recruit button').click();
  const recruit=page.locator('#staffList p').filter({hasText:'Practice cover'});
  await recruit.waitFor();
  const form=page.locator('#shiftEdit');
  await form.locator('select').selectOption({label:'Practice cover'});
  await form.locator('[name=start]').fill('2027-06-01T21:00');
  await form.locator('[name=end]').fill('2027-06-02T07:00');
  await page.locator('#shiftSave').click();
  const row=page.locator('#shiftList section').filter({hasText:'2027-06-01 21:00'});
  await row.getByText('Practice cover').waitFor();
  await recruit.locator('button').click();
  await row.getByText(/Cover needed/).waitFor();
  await row.getByText('Edit or reassign').click();
  await form.locator('select').selectOption('carer');
  await page.locator('#shiftSave').click();
  await row.getByText('Carer',{exact:true}).waitFor();
  await row.getByText('Cancel shift').click();
  await row.getByText('Cancelled',{exact:true}).waitFor();
 }finally{await browser.close()}
});
