import {accountPanel,invitationQueue,rosterRequest} from '../ops/spark/accounts.mjs';
import {setupPage} from '../ops/spark/setup-page.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {query,where,runTransaction,doc,getDocFromServer,setDoc,updateDoc,serverTimestamp,Timestamp,collection,getDocsFromServer} from 'firebase/firestore';
import {rehearsalPage,rehearsalRules,projectId} from '../ops/spark/rehearsal.mjs';

test('Spark carer and administrator handover, account separation, suspension and expiry',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
  const env=await initializeTestEnvironment({projectId,firestore:{rules:await rehearsalRules({passwordOnlyDemo:true})}});
  t.after(()=>env.cleanup());
  const password=randomUUID(),email=randomUUID()+'@example.invalid';
  const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  assert.ok(response.ok);
  const {localId:uid}=await response.json();
  const active={role:'Administrator',active:true};
  const seed=(path,value)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),value));
  const profile='users/'+uid;
  await seed(profile,active);
  await seed('users/other',active);
  const now=Math.floor(Date.now()/1000);
  const client=(id=uid,time=now,provider='password')=>env.authenticatedContext(id,{
    auth_time:time,firebase:{sign_in_provider:provider},aud:projectId
  }).firestore();
  const list=db=>getDocsFromServer(collection(db,'sharedCare'));
  const admin=client();
  await assertFails(list(admin));
  await seed('access/'+uid,{uid,role:'Administrator',fullLog:true,revokedAt:Timestamp.fromMillis(0)});
  await list(admin);
  await getDocsFromServer(collection(admin,'marSchedules'));
  await getDocsFromServer(collection(admin,'prnEvents'));
  for(const db of [env.unauthenticatedContext().firestore(),client('other'),client(uid,now-601),client(uid,now+120),client(uid,now,'anonymous')]){
    await assertFails(list(db));
  }
  await assertFails(getDocFromServer(doc(admin,'users/other')));
  await assertFails(getDocFromServer(doc(admin,'beta/logbook')));
  await assertFails(updateDoc(doc(admin,profile),{active:true}));
  await assertFails(updateDoc(doc(admin,'access/'+uid),{uid:'other',revokedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(admin,'access/'+uid),{revokedAt:Timestamp.fromMillis(100)}));
  await seed(profile,{...active,active:false});
  await assertFails(list(admin));
  await seed(profile,{active:true,role:'Carer'});
  await assertFails(list(admin));
  await seed(profile,active);
  const html=await rehearsalPage();
  const server=createServer(async(req,res)=>{
    if(req.url==='/setup')return res.writeHead(200,{'Content-Type':'text/html'}).end(setupPage());
    if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end(html);
    if(!/^\/(firebase-(app|auth|firestore)\.js|sign-out\.mjs)$/.test(req.url))return res.writeHead(404).end();
    res.writeHead(200,{'Content-Type':'text/javascript'}).end(await readFile('hosting'+req.url));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.close();server.closeAllConnections();});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:740}});
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message);});
  page.on('request',req=>{if(new URL(req.url()).hostname!=='127.0.0.1')errors.push('external request');});
  const origin='http://127.0.0.1:'+server.address().port;
  await page.goto(origin);
  await page.getByText('Set up two-step sign-in').click();
  await page.getByLabel('Practice email').fill(email);
  await page.getByLabel('Practice password').fill(password);
  await page.getByRole('button',{name:'Start setup'}).click();
  await page.getByText(/Verification email requested/).waitFor();
  const inbox=await (await fetch('http://127.0.0.1:9099/emulator/v1/projects/'+projectId+'/oobCodes')).json();
  assert.equal(inbox.oobCodes.filter(c=>c.email===email&&c.requestType==='VERIFY_EMAIL').length,1);
  assert.equal(await page.locator('dialog').count(),0);
  assert.equal(await page.getByLabel('Practice password').inputValue(),'');
  await page.getByText('Return to sign-in').click();
  async function login(page,address=email,secret=password){
    await page.locator('[name=email]').fill(address);
    const field=page.locator('#loginform [name=password]');
    await field.fill(secret);
    assert.equal(await field.getAttribute('autocomplete'),'current-password');
    assert.equal(await page.locator('#loginform button').getAttribute('type'),'button');
    await field.press('Enter');
    await page.locator('#loginform').evaluate(form=>{
      form.requestSubmit();
      form.querySelector('button').click();
    });
    assert.ok(await field.isEditable());
    assert.ok(await field.evaluate(input=>input.value.length>0));
    assert.ok(await page.locator('#loginform button').isEnabled());
    await page.locator('#loginform button').click();
    await page.locator('#quick').waitFor();
  }
  await login(page);
  assert.deepEqual(await page.locator('#accountPanel select option').allTextContents(),['Carer', 'Care Manager', 'Family', 'Administrator']);
  await page.locator('#quick').getByText('Write').click();
  const note='Fictional practice entry';
  await page.locator('#sharedEdit textarea[name=notes]').fill(note);
  await page.getByRole('button',{name:'Save entry',exact:true}).click();
  await page.locator('#sharedList').getByText(note,{exact:true}).waitFor();
  assert.equal((await list(admin)).size,1);
  const staffEmail=randomUUID()+'@example.invalid',staffPassword=randomUUID();
  const signup=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:staffEmail,password:staffPassword,returnSecureToken:true})});
  assert.ok(signup.ok);
  const {localId:staff}=await signup.json();
  const staffDb=client(staff);
  await seed('users/'+staff,{role:'Carer',active:true});
  await assertFails(list(staffDb));
  await seed('access/'+staff,{uid:staff,role:'Carer',fullLog:true,revokedAt:Timestamp.fromMillis(0)});
  await seed('displayNames/'+staff,{name:'Practice carer'});
  await seed('displayNames/'+uid,{name:'Practice administrator'});
  await assertFails(getDocFromServer(doc(staffDb,profile)));
  await getDocsFromServer(collection(staffDb,'marSchedules'));
  await getDocsFromServer(collection(staffDb,'prnEvents'));
  await assertFails(getDocFromServer(doc(staffDb,'access/'+uid)));
  await assertFails(updateDoc(doc(staffDb,'access/'+uid),{revokedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(staffDb,'access/'+staff),{role:'Administrator',revokedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(staffDb,'users/'+staff),{role:'Administrator'}));
  const original=(await list(staffDb)).docs[0];
  await assertFails(setDoc(doc(collection(staffDb,'sharedCare')),{...original.data(),
    kind:'correction',reason:'Practice',actor:staff,target:original.id,createdAt:serverTimestamp()}));
  const phone=await browser.newPage({locale:'en-GB',viewport:{width:360,height:740}});
  phone.setDefaultTimeout(9000);
  phone.on('pageerror',e=>errors.push(e.message));
  await phone.goto(page.url());
  await login(phone,staffEmail,staffPassword);
  assert.deepEqual(await phone.locator('#accountPanel select option').allTextContents(),[]);
  await phone.getByText('Care records · Practice').waitFor();
  await phone.getByText(/Signed in as Carer/).waitFor();
  assert.equal(await phone.locator('#gp').count(),0);
  await phone.locator('#jumpMar').waitFor();

  assert.equal(await phone.locator('#quick').getByText('Admin').count(),0);
  await phone.locator('#quick').getByText('Write').click();
  page.on('dialog',dialog=>dialog.accept());
  await page.locator('#jumpMar').click();
  await page.locator('#scheduleFold summary').click();
  const scheduled=page.locator('#scheduleForm');
  await scheduled.locator('[name=name]').fill('Fictional medicine');
  await scheduled.locator('[name=dose]').fill('Practice dose');
  await scheduled.locator('[name=due]').fill('09:00');
  await scheduled.getByText('Add scheduled doses').click();
  await phone.locator('#marRows [data-dose]').first().waitFor({state:'attached'});
  const doses=await getDocsFromServer(collection(admin,'marSchedules'));
  assert.equal(doses.size,1);
  const doseId=doses.docs[0].id;
  assert.equal(doses.docs[0].data().dose,'Practice dose');
  await page.locator('#sharedPrnFold > summary').click();
  await page.getByText('Add fictional prescription').click();
  for(const [key,value] of Object.entries({medicine:'Practice PRN',strength:'Demo strength',amount:'Demo amount',
    when:'Practice when',how:'Practice how',gap:'4',window:'24',maximum:'3'})){
    await page.locator('#sharedPrn [name='+key+']').fill(value);
  }
  await page.getByText('Review prescription',{exact:true}).click();
  await phone.locator('#sharedPrn article').filter({hasText:'Practice PRN'}).first().waitFor({state:'attached'});
  const prescriptions=await getDocsFromServer(collection(admin,'prnPrescriptions'));
  assert.equal(prescriptions.size,1);
  assert.equal(prescriptions.docs[0].data().maxDoses,3);
  async function noMedicineEditor(view){
    assert.equal(await view.locator('#scheduleForm,#sharedPrn [name=medicine],[data-stop],[data-group]').count(),0);
  }
  await noMedicineEditor(phone);
  const readers=[];
  for(let i=0;i<2;i++){
    const email=randomUUID()+'@example.invalid',password=randomUUID();
    const signup=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password})});
    const {localId:id}=await signup.json();
    await seed('users/'+id,{role:'Family',active:true});
    const family=client(id);
    const grant={uid:id,role:'Family',revokedAt:Timestamp.fromMillis(0)};
    await seed('access/'+id,grant);
    await assertFails(list(family));
    await assertFails(getDocsFromServer(collection(family,'marSchedules')));
    await seed('access/'+id,{...grant,fullLog:true});
    await list(family);
    await assertFails(setDoc(doc(collection(family,'sharedCare')),{...original.data(),actor:id,createdAt:serverTimestamp()}));
    await assertFails(setDoc(doc(family,'marOutcomes/'+doseId),{actor:id,createdAt:serverTimestamp(),status:'Given',actual:'09:00',notes:''}));
    const view=await browser.newPage({viewport:{width:360,height:740}});
    view.setDefaultTimeout(6000);
    await view.goto(origin);
    await view.locator('[name=email]').fill(email);
    await view.locator('[name=password]').fill(password);
    await view.locator('#loginform button').click();
    await view.locator('#jumpDrink').waitFor();
    assert.deepEqual(await view.locator('#accountPanel select option').allTextContents(),[]);
    await view.locator(`#marRows [data-record="${doseId}"]`).waitFor({state:'attached'});
    assert.equal(await view.locator('[data-dose],[data-correct]').count(),0);
    await view.locator('#sharedPrn article').filter({hasText:'Practice PRN'}).first().waitFor({state:'attached'});
    await noMedicineEditor(view);
    readers.push({view,id});
  }
  await phone.locator('#sharedEdit [name=category]').selectOption('Food & drink');
  await phone.locator('#sharedEdit [name=fluid]').fill('180');
  await phone.locator('#sharedEdit textarea[name=notes]').fill('Practice water');
  await phone.getByRole('button',{name:'Save entry',exact:true}).click();
  for(const screen of [page,...readers.map(r=>r.view)])
    await screen.locator('#jumpDrink').getByText('180 ml').waitFor();
  await phone.locator('#jumpMar').click();
  phone.on('dialog',dialog=>dialog.accept());
  await phone.locator(`[data-dose="${doseId}"]`).click();
  await phone.locator('#marOutcome select').selectOption('Refused');
  await phone.locator('#marOutcome textarea').fill('Practice only');
  await phone.locator('#marOutcome button').click();
  for(const screen of [page,...readers.map(r=>r.view)])
    await screen.locator(`#marRows [data-record="${doseId}"] .outcome`).filter({hasText:'Refused'}).waitFor({state:'attached'});
  await phone.locator('#quick').getByText('Write').click();
  const handover='Practice only. Afternoon handover completed.';
  assert.equal(await phone.locator('#team').count(),0);
  await phone.locator('#sharedEdit textarea[name=notes]').fill(handover);
  await phone.locator('#sharedEdit [name=flagged]').check();
  await phone.getByRole('button',{name:'Save entry',exact:true}).click();
  await page.locator('#sharedList').getByText(handover,{exact:true}).waitFor();
  const added=(await list(admin)).docs.find(d=>d.data().notes===handover);
  assert.equal(added.data().actor,staff);
  await assertFails(setDoc(doc(staffDb,'handoverReads',added.id),{actor:staff,createdAt:serverTimestamp()}));
  const managerEmail=randomUUID()+'@example.invalid',managerPassword=randomUUID();
  const registration=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:managerEmail,password:managerPassword})});
  assert.ok(registration.ok);
  const {localId:managerId}=await registration.json();
  await seed('users/'+managerId,{role:'Care Manager',active:true});
  await seed('access/'+managerId,{uid:managerId,role:'Care Manager',fullLog:true,revokedAt:Timestamp.fromMillis(0)});
  const manager=await browser.newPage({viewport:{width:360,height:740}});
  manager.setDefaultTimeout(7000);
  manager.on('pageerror',e=>errors.push(e.message));
  await manager.goto(origin);
  await login(manager,managerEmail,managerPassword);
  await manager.locator('#sharedPrn article').first().waitFor({state:'attached'});
  await noMedicineEditor(manager);
  assert.deepEqual(await manager.locator('#accountPanel select option').allTextContents(),['Carer']);
  await manager.getByText(/Signed in as Care Manager/).waitFor();
  await manager.locator('#flagAlert .unread').first().click();
  await manager.locator('#management article').filter({hasText:handover}).getByText('Mark as read').click();
  await manager.locator('#flagAlert .waiting').click();
  await manager.locator('#management [data-draft]').fill('Practice follow-up complete');
  await manager.locator('#management [data-resolve]').click();
  await page.locator('#managerResolved').getByText(/Practice follow-up complete/).waitFor({state:'attached'});
  const resolution=await getDocFromServer(doc(staffDb,'handoverResolutions',added.id));
  assert.equal(resolution.data().actor,managerId);
  for(const {view} of readers){
    await view.locator('#quick').getByText('Notes',{exact:true}).click();
    await view.locator('#sharedList').getByText(handover,{exact:true}).waitFor();
    await view.locator('#sharedList').getByText(note,{exact:true}).waitFor();
    assert.equal(await view.locator('#sharedEdit').count(),0);
  }
  const correction={...added.data(),kind:'correction',reason:'Practice edit',target:added.id,createdAt:serverTimestamp(),notes:'Updated practice entry'};
  await assertFails(setDoc(doc(collection(staffDb,'sharedCare')),{...correction,actor:uid}));
  await setDoc(doc(collection(staffDb,'sharedCare')),correction);
  for(const {view,id} of readers){
    await view.locator('#sharedList').getByText('Updated practice entry',{exact:true}).waitFor();
    await seed('users/'+id,{role:'Family',active:false});
    await view.locator('#loginform').waitFor();
    assert.equal(await view.getByText(/Updated practice entry/).count(),0);
    await view.close();
  }
  await manager.close();

  assert.ok(await phone.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  if(process.env.PRACTICE_CAPTURE){
    await phone.evaluate(()=>window.scrollTo(0,0));
    await phone.screenshot({path:'/tmp/care-practice.png'});
  }
  const tablet=await browser.newPage({viewport:{width:800,height:1100}});
  tablet.setDefaultTimeout(10000);
  await tablet.goto(page.url());
  await login(tablet);
  await tablet.locator('#quick').getByText('Notes',{exact:true}).click();
  await tablet.locator('#sharedList').getByText(note,{exact:true}).waitFor();
  await page.locator('#logout').click();
  await tablet.locator('#loginform').waitFor();
  assert.equal(await tablet.getByText(note,{exact:true}).count(),0);
  await tablet.close();
  await phone.locator('#sharedList').getByText('Updated practice entry',{exact:true}).waitFor();
  await list(staffDb);
  await seed('users/'+staff,{role:'Carer',active:false});
  await phone.locator('#loginform').waitFor();
  assert.equal(await phone.getByText(handover,{exact:true}).count(),0);
  await assertFails(list(staffDb));
  await phone.close();
  await page.locator('#loginform').waitFor();
  await assertFails(list(admin));
  assert.equal(await page.getByText(note,{exact:true}).count(),0);
  await new Promise(resolve=>setTimeout(resolve,1100));
  await login(page);
  await page.locator('#quick').getByText('Notes',{exact:true}).click();
  await page.locator('#sharedList').getByText(note,{exact:true}).waitFor();
  await page.context().setOffline(true);
  await page.locator('#loginform').waitFor();
  assert.equal(await page.getByText(note,{exact:true}).count(),0);
  await page.getByText(/Server sign-out unconfirmed/).waitFor();
  await page.context().setOffline(false);
  await page.clock.install();
  await page.reload();
  await login(page);
  await page.clock.fastForward(541000);
  await page.getByText(/One minute left/).waitFor();
  await page.locator('#quick').getByText('Notes',{exact:true}).click();
  await page.clock.fastForward(60000);
  await page.locator('#loginform').waitFor();
  assert.equal(await page.getByText(note,{exact:true}).count(),0);
  assert.deepEqual(errors,[]);
});

test('strict rules bind each login to the approved email and authenticator',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const env=await initializeTestEnvironment({projectId,firestore:{rules:await rehearsalRules()}});
  t.after(()=>env.cleanup());
  for(const role of ['Administrator','Care Manager','Carer','Family']){
    const uid=randomUUID(),email=uid+'@example.invalid',factorId=randomUUID();
    const seed=(path,value)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path),value));
    const session=(claims={},factor={})=>env.authenticatedContext(uid,{
      auth_time:Math.floor(Date.now()/1000),aud:projectId,email,email_verified:true,
      firebase:{sign_in_provider:'password',sign_in_second_factor:'totp',
        second_factor_identifier:factorId,...factor},...claims
    }).firestore();
    const notes=db=>getDocsFromServer(collection(db,'sharedCare'));
    const approved=session();
    await seed('users/'+uid,{active:true,role});
    await assertFails(notes(approved));
    const grant={uid,role,email,factorId,fullLog:true,revokedAt:Timestamp.fromMillis(0)};
    await seed('access/'+uid,{...grant,fullLog:false});
    await assertFails(notes(approved));
    await assertFails(getDocsFromServer(collection(approved,'marSchedules')));
    await seed('access/'+uid,grant);
    const schedule={name:'Practice only',date:'2026-01-01',due:'10:00',dose:'Practice dose'};
    const prn={name:'Practice only',dose:'Sample',instructions:'Test only',intervalMinutes:120,periodMinutes:720,maxDoses:2};
    for(const [path,fields] of [['marSchedules',schedule],['prnPrescriptions',prn]]){
      const add=(db,data=fields)=>setDoc(doc(collection(db,path)),data);
      if(role==='Administrator'){
        await add(approved);
        await assertFails(add(approved,{...fields,dose:''}));
        await assertFails(add(session({firebase:{sign_in_provider:'password'}})));
        await assertFails(add(session({auth_time:Math.floor(Date.now()/1000)-601})));
        await assertFails(add(session({},{second_factor_identifier:'different'})));
      }else await assertFails(add(approved));
    }
    const login=Math.floor(Date.now()/1000);
    const actor=session({auth_time:login});
    const path='inviteRequests/'+uid;
    const invite=(db,patch={})=>setDoc(doc(db,path),{actor:uid,name:'Practice',email:'cover@example.invalid',
      role:'Carer',createdAt:serverTimestamp(),login,factorId,...patch});
    await assertFails(invite(session({auth_time:login,email_verified:false})));
    await assertFails(invite(session({auth_time:login},{sign_in_second_factor:'sms'})));
    for(const patch of [{actor:'other'},{factorId:'other'},{login:0},{email},{fullLog:true},{role:'Owner'}])
      await assertFails(invite(actor,patch));
    if(role==='Care Manager'||role==='Administrator'){
      if(role==='Care Manager')await assertFails(invite(actor,{role:'Family'}));
      await invite(actor,{role:role==='Administrator'?'Family':'Carer'});
      await getDocFromServer(doc(actor,path));
      await assertFails(invite(actor,{email:'replacement@example.invalid'}));
      await assertFails(getDocsFromServer(collection(actor,'inviteRequests')));
    }else await assertFails(invite(actor));
    if(role==='Family'){
      await seed('marSchedules/strict',{name:'Practice only',date:'2026-01-01',due:'10:00',dose:'Practice dose'});
      await assertFails(setDoc(doc(approved,'marOutcomes/strict'),{actor:uid,createdAt:serverTimestamp(),status:'Given',actual:'10:00',notes:''}));
      await assertFails(setDoc(doc(collection(approved,'sharedCare')),{actor:uid,createdAt:serverTimestamp(),category:'Sleep',notes:'Practice',fluid:0,date:'2026-01-01',time:'10:00',kind:'entry',target:'',reason:''}));
    }
    await notes(approved);
    await assertFails(notes(session({email_verified:false})));
    await assertFails(notes(session({email:'changed@example.invalid'})));
    await assertFails(notes(session({firebase:{sign_in_provider:'password'}})));
    await assertFails(notes(session({},{sign_in_second_factor:'phone'})));
    const replacement=randomUUID();
    const changed=session({},{second_factor_identifier:replacement});
    await assertFails(notes(changed));
    await assertFails(updateDoc(doc(approved,'access/'+uid),{factorId:replacement,revokedAt:serverTimestamp()}));
    await getDocsFromServer(collection(approved,'marSchedules'));
    await seed('access/'+uid,{...grant,factorId:replacement});
    await assertFails(notes(approved));
    await notes(changed);
    await seed('users/'+uid,{active:false,role});
    await assertFails(notes(changed));
    await assertFails(setDoc(doc(collection(changed,'marSchedules')),schedule));
    await assertFails(setDoc(doc(collection(changed,'prnPrescriptions')),prn));
  }
});

test('phone invitation form submits once under strict rules and reports stalled mail',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const env=await initializeTestEnvironment({projectId,firestore:{rules:await rehearsalRules()}});
  t.after(()=>env.cleanup());
  const uid=randomUUID(),role='Care Manager',email=uid+'@example.invalid',factorId=randomUUID();
  const claims={aud:projectId,email,email_verified:true,auth_time:Math.floor(Date.now()/1000),
    firebase:{sign_in_provider:'password',sign_in_second_factor:'totp',second_factor_identifier:factorId}};
  const db=env.authenticatedContext(uid,claims).firestore(),path='inviteRequests/'+uid;
  const seed=(key,value)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),key),value));
  await seed('users/'+uid,{role,email,active:true});
  await seed('access/'+uid,{role,email,uid,factorId,fullLog:true,revokedAt:Timestamp.fromMillis(0)});
  const queue=invitationQueue({uid,getIdTokenResult:async()=>({claims})},doc(db,path),
    {getDocFromServer,runTransaction,serverTimestamp},()=>true);
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:740}});
  page.setDefaultTimeout(6000);
  const carer=randomUUID();
  await seed('users/'+carer,{active:true,role:'Carer',name:'Phone cover',email:'phone@example.invalid',createdBy:uid});
  const request=rosterRequest(db,role,{collection,query,where,getDocsFromServer,doc,runTransaction,serverTimestamp},()=>true);
  await page.exposeFunction('manage',(_,action,input)=>request({uid},action,input));
  await page.exposeFunction('submitInvitation',async input=>{
    const job=await queue(input);
    return job&&{email:job.email,state:job.state,login:job.login};
  });
  await page.setContent(`<main></main><script>
    (${accountPanel.toString()})({root:document.querySelector('main'),role:'Care Manager',
      live:()=>true,request:window.manage,queue:window.submitInvitation});
  </script>`);
  page.on('dialog',d=>d.accept());
  await page.locator('summary').click();
  await page.getByText(/No invitation waiting/).waitFor();
  await page.getByLabel('Name').fill('Practice');
  await page.getByLabel('Email').fill('Cover@example.invalid');
  const add=page.getByText('Add user',{exact:true});
  await add.click();
  await page.getByText(/Invitation waiting/).waitFor();
  assert.ok(await add.isDisabled());
  const job=await queue();
  assert.equal(job.email,'cover@example.invalid');
  assert.equal(job.role,'Carer');
  await assert.rejects(queue({...job,email:'second@example.invalid'}));
  await seed(path,{...job,state:'mailPending'});
  await page.getByText('Check invitation',{exact:true}).click();
  await page.getByText(/Setup email unconfirmed/).waitFor();
  assert.ok(await add.isDisabled());
  await page.getByText('Show users').click();
  const row=page.locator('div p').filter({hasText:'phone@example.invalid'});
  await row.getByText('Suspend',{exact:true}).click();
  await page.getByText('Access suspended.').waitFor();
  assert.match(await row.textContent(),/Suspended/);
  assert.equal((await getDocFromServer(doc(db,'users',carer))).data().active,false);
});

test('strict roster limits and immediate suspension without an account server',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const env=await initializeTestEnvironment({projectId,firestore:{rules:await rehearsalRules()}});
  t.after(()=>env.cleanup());
  const owner=randomUUID();
  async function member(role,uid=randomUUID()){
    const email=uid+'@example.invalid',factorId=randomUUID();
    const db=env.authenticatedContext(uid,{email,email_verified:true,aud:projectId,auth_time:Math.floor(Date.now()/1000),
      firebase:{sign_in_provider:'password',sign_in_second_factor:'totp',second_factor_identifier:factorId}}).firestore();
    await env.withSecurityRulesDisabled(async ctx=>{
      const store=ctx.firestore();
      await setDoc(doc(store,'users',uid),{role,email,active:true,createdBy:owner});
      await setDoc(doc(store,'access',uid),{uid,role,email,fullLog:true,factorId,revokedAt:Timestamp.fromMillis(0)});
    });
    const request=rosterRequest(db,role,{collection,query,where,getDocsFromServer,doc,runTransaction,serverTimestamp},()=>true);
    return {db,uid,list:()=>request({uid},'list'),stop:target=>request({uid},'suspend',{uid:target.uid}),
      change:(target,extra={})=>updateDoc(doc(db,'users',target.uid),{active:false,updatedAt:serverTimestamp(),updatedBy:uid,...extra})};
  }
  const original=await member('Administrator',owner),admin=await member('Administrator');
  const manager=await member('Care Manager'),family=await member('Family'),carer=await member('Carer');
  const roster=(await manager.list()).users;
  assert.ok(roster.some(p=>p.uid===carer.uid));
  assert.ok(roster.every(p=>p.role==='Carer'));
  assert.ok((await admin.list()).users.some(p=>p.uid===owner&&p.owner));
  await assertFails(getDocsFromServer(collection(manager.db,'users')));
  await assertFails(getDocsFromServer(collection(family.db,'users')));
  await assertFails(getDocFromServer(doc(manager.db,'users',family.uid)));
  for(const attempt of [()=>admin.change(original),()=>admin.change(admin),()=>family.change(carer),
    ()=>manager.change(family),()=>manager.change(admin),()=>manager.change(carer,{role:'Administrator'}),
    ()=>manager.change(carer,{updatedBy:owner})])await assertFails(attempt());
  const records=()=>getDocsFromServer(collection(carer.db,'sharedCare'));
  await records();
  await manager.stop(carer);
  await assertFails(records());
  await assertFails(admin.change(carer,{active:true}));
  await admin.stop(manager);
  await assertFails(manager.list());
  await original.stop(admin);
  await assertFails(admin.list());
});

test('only the invited user with a fresh matching two-step login can request activation',async t=>{
  const env=await initializeTestEnvironment({projectId,firestore:{rules:await rehearsalRules()}});
  t.after(()=>env.cleanup());
  const uid=randomUUID(),email=uid+'@example.invalid',factorId=randomUUID(),login=Math.floor(Date.now()/1000);
  const seed=active=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'users',uid),
    {email,active,pending:true,createdAt:Timestamp.fromMillis((login-5)*1000),role:'Carer'}));
  await seed(true);
  const client=(overrides={})=>env.authenticatedContext(uid,{auth_time:login,email,email_verified:true,aud:projectId,
    firebase:{sign_in_provider:'password',sign_in_second_factor:'totp',second_factor_identifier:factorId},...overrides}).firestore();
  const request=(db,patch={})=>setDoc(doc(db,'activationRequests',uid),{login,factorId,...patch});
  const db=client();
  await getDocFromServer(doc(db,'users',uid));
  await assertFails(getDocsFromServer(collection(db,'sharedCare')));
  for(const change of [{email_verified:false},{email:'wrong@example.invalid'},{firebase:{sign_in_provider:'password'}}])
    await assertFails(request(client(change)));
  for(const patch of [{role:'Administrator'},{factorId:'replacement'},{login:login-10}])await assertFails(request(db,patch));
  await request(db);
  await assertFails(getDocsFromServer(collection(db,'sharedCare')));
  await seed(false);
  await assertFails(request(db));
});

test('verified password access requires explicit invitation and cannot replace administrator or enrolled MFA',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const env=await initializeTestEnvironment({projectId,firestore:{rules:await rehearsalRules()}});
  t.after(()=>env.cleanup());
  for(const role of ['Administrator','Carer','Care Manager','Family']){
    const uid=randomUUID(),email=uid+'@example.invalid',login=Math.floor(Date.now()/1000);
    const claims={aud:projectId,email,email_verified:true,auth_time:login,firebase:{sign_in_provider:'password'}};
    const client=(extra={})=>env.authenticatedContext(uid,{...claims,...extra}).firestore();
    const db=client(),read=db=>getDocsFromServer(collection(db,'sharedCare'));
    const seed=(path,value)=>env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),path,uid),value));
    const profile={active:true,role,email,passwordAccess:true,createdAt:Timestamp.fromMillis((login-5)*1000)};
    const grant={uid,email,role,fullLog:true,revokedAt:Timestamp.fromMillis(0),factorId:'verified-password'};
    await seed('users',{...profile,pending:true});
    const activate=()=>setDoc(doc(db,'activationRequests',uid),{login,factorId:grant.factorId});
    if(role==='Administrator')await assertFails(activate());else await activate();
    await assertFails(read(db));
    await seed('users',{...profile,pending:false});
    await seed('access',grant);
    if(role==='Administrator'){await assertFails(read(db));continue}
    await read(db);
    await assertFails(setDoc(doc(collection(db,'marSchedules')),{name:'Practice',dose:'Example',due:'09:00',date:'2026-01-01'}));
    await assertFails(setDoc(doc(collection(db,'prnPrescriptions')),{name:'Practice',dose:'Example',
      instructions:'Fictional',intervalMinutes:120,periodMinutes:720,maxDoses:2}));
    await assertFails(read(client({email_verified:false})));
    await assertFails(read(client({auth_time:login-601})));
    if(role==='Care Manager'){
      const queue=invitationQueue({uid,getIdTokenResult:async()=>({claims})},doc(db,'inviteRequests',uid),
        {getDocFromServer,runTransaction,serverTimestamp},()=>true);
      await queue({email:'new@example.invalid',role:'Carer',name:'Practice'});
    }
    await seed('users',{...profile,active:false});
    await assertFails(read(db));
    await seed('users',{...profile,passwordAccess:false});
    await assertFails(read(db));
    await seed('users',profile);
    await seed('access',{...grant,factorId:'original-totp'});
    await assertFails(read(db));
  }
});
