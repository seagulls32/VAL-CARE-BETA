import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDocFromServer,setDoc} from 'firebase/firestore';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {getAuth} from 'firebase-admin/auth';
import {security,owner} from '../server/security.mjs';
import {sessionRules} from '../server/rules.mjs';

test('trusted device sessions and resumable owner provisioning',async t=>{
  const projectId='demo-val-security';
  assert.match(process.env.FIRESTORE_EMULATOR_HOST,/^127\.0\.0\.1:/);
  assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST,/^127\.0\.0\.1:/);
  const env=await initializeTestEnvironment({projectId,firestore:{
    rules:sessionRules(await readFile('firestore.rules','utf8'))
  }});
  const app=initializeApp({projectId});
  t.after(async()=>{await env.cleanup();await deleteApp(app);});
  const db=getFirestore(app),auth=getAuth(app);
  // Substitute only token verification and signing. User lifecycle uses Auth emulator.
  const api=security({
    verifyIdToken:async token=>token,
    createCustomToken:async(uid,claims)=>({uid,...claims}),
    createUser:input=>auth.createUser(input),
    getUser:uid=>auth.getUser(uid),
    updateUser:(...args)=>auth.updateUser(...args)
  },db);
  const login=uid=>({uid,auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'password'}});
  const client=({uid,sid})=>env.authenticatedContext(uid,sid?{sid}:{}).firestore();
  const issue=async uid=>(await api.session(login(uid),'issue')).token;
  const first=await issue(owner),second=await issue(owner);
  const firstDb=client(first),secondDb=client(second);
  await setDoc(doc(firstDb,'beta/logbook'),{records:[]});
  await assertFails(setDoc(doc(firstDb,'careSessions',first.sid),{expires:new Date()}));
  await assertFails(getDocFromServer(doc(client(login(owner)),'beta/logbook')));
  const original=await api.session(first,'check');
  assert.deepEqual(await api.session(first,'check'),original);
  await assert.rejects(api.session({...login(owner),auth_time:1},'issue'));
  await api.session(first,'renew');
  await api.session(first,'revoke');
  await assertFails(getDocFromServer(doc(firstDb,'beta/logbook')));
  await assert.rejects(api.session(first,'renew'));
  await getDocFromServer(doc(secondDb,'beta/logbook'));
  const input={requestId:randomUUID(),name:'Fictional User',role:'Carer',email:'fictional@example.invalid'};
  await assert.rejects(api.provision(first,input));
  // Simulate loss of response after creation of a disabled login.
  const interrupted=security({verifyIdToken:async token=>token,createUser:async data=>{
    await auth.createUser(data);throw Error('interrupted');
  }},db);
  await assert.rejects(interrupted.provision(second,input),/interrupted/);
  const pending=await auth.getUserByEmail(input.email);
  assert.equal(pending.disabled,true);
  await assert.rejects(api.provision(second,{...input,role:'Administrator'}));
  const uid=await api.provision(second,input);
  assert.equal(uid,pending.uid);
  assert.equal((await auth.getUser(uid)).disabled,false);
  assert.equal(await api.provision(second,input),uid);
  const member=await issue(uid),memberDb=client(member);
  await getDocFromServer(doc(memberDb,'sharedCare/example'));
  await assert.rejects(api.provision(member,input));
  await db.doc('users/'+uid).update({role:'Family'});
  await assertFails(getDocFromServer(doc(memberDb,'sharedCare/example')));
  await assert.rejects(api.session(member,'renew'));
  await db.doc('careSessions/'+second.sid).update({expires:new Date(0)});
  await assert.rejects(api.session(second,'renew'));
  await assertFails(setDoc(doc(secondDb,'beta/logbook'),{records:[]}));
  for(const path of ['users/'+owner,'displayNames/example','beta/logbook','sharedCare/example',
    'pilotAccess/example','marSchedules/example','marChanges/example/history/one',
    'marOutcomes/example','marCorrections/example','marDiscontinuations/example',
    'prnPrescriptions/example/history/one','prnEvents/example','prnGuards/example','prnStops/example']){
    await assertFails(getDocFromServer(doc(secondDb,path)));
  }
});

test('trusted browser exchanges password login for a device session and revokes it',async t=>{
  const {chromium}=await import('playwright-core');
  const {handler}=await import('../server/handler.mjs');
  const projectId='demo-val-session';
  assert.match(process.env.FIRESTORE_EMULATOR_HOST,/^127\.0\.0\.1:/);
  assert.match(process.env.FIREBASE_AUTH_EMULATOR_HOST,/^127\.0\.0\.1:/);
  const env=await initializeTestEnvironment({projectId,firestore:{
    rules:sessionRules(await readFile('firestore.rules','utf8'))
  }});
  // The Auth emulator routes browser API keys to its default project.
  const loginApp=initializeApp({projectId:'demo-val-care-beta'},'session-login');
  t.after(()=>deleteApp(loginApp));
  const app=initializeApp({projectId},projectId);
  t.after(async()=>{await env.cleanup();await deleteApp(app);});
  const db=getFirestore(app),auth=getAuth(loginApp);
  const email='device@example.invalid',password=randomUUID();
  const {uid}=await auth.createUser({email,password});
  await db.doc('users/'+uid).set({role:'Carer',active:true});
  const serve=handler(auth,db);
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  page.setDefaultTimeout(15000);
  const html=(await readFile('hosting/index.html','utf8')).replace('const trustedBackend=false;', 'const trustedBackend=true;')
    .replace('demo-val-care-beta',projectId);
  const actions=[];
  const {createServer}=await import('node:http');
  const server=createServer(async(req,res)=>{
    if(req.url==='/api/care'){
      let text='';
      for await(const chunk of req)text+=chunk;
      req.body=JSON.parse(text);
      res.status=code=>{res.statusCode=code;return res;};
      res.json=data=>{
        actions.push([req.body.action,res.statusCode]);
        res.setHeader('Content-Type','application/json');
        res.end(JSON.stringify(data));
      };
      return serve(req,res);
    }
    if(req.url==='/?emulator'){
      res.setHeader('Content-Type','text/html');
      return res.end(html);
    }
    if(['/sign-out.mjs','/firebase-app.js','/firebase-auth.js','/firebase-firestore.js'].includes(req.url)){
      res.setHeader('Content-Type','text/javascript');
      return res.end(await readFile('hosting'+req.url));
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  await page.goto('http://127.0.0.1:'+server.address().port+'/?emulator');
  await page.locator('#loginform input[name=email]').fill(email);
  await page.locator('#loginform input[name=password]').fill(password);
  await page.locator('#loginform button').click();
  await page.getByText('Signed in as Carer. Separate from legacy records and MAR.',{exact:true}).waitFor()
    .catch(async()=>assert.fail(JSON.stringify([actions,await page.locator('#status').textContent()])));
  await page.locator('#quick').getByText('Write').click();
  await page.locator('#sharedEdit textarea[name=notes]').click();
  await page.locator('#logout').click();
  await page.locator('#loginform button').waitFor();
  for(const action of ['issue','check','renew','revoke'])assert.ok(actions.some(([a,status])=>a===action&&status===200),JSON.stringify(actions));
  assert.equal((await db.collection('careSessions').get()).size,0);
});
