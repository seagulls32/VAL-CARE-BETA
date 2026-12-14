import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {initializeTestEnvironment,assertFails} from '@firebase/rules-unit-testing';
import {doc,getDocFromServer,setDoc,updateDoc,serverTimestamp,Timestamp,collection,getDocsFromServer} from 'firebase/firestore';
import {rehearsalPage,rehearsalRules,projectId} from '../ops/spark/rehearsal.mjs';

test('Spark administrator access, ten minute limit and phone rehearsal',async t=>{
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
  await seed('access/admin',{uid,revokedAt:Timestamp.fromMillis(0)});
  await list(admin);
  for(const db of [env.unauthenticatedContext().firestore(),client('other'),client(uid,now-601),client(uid,now+120),client(uid,now,'anonymous')]){
    await assertFails(list(db));
  }
  await assertFails(getDocFromServer(doc(admin,'users/other')));
  await assertFails(getDocFromServer(doc(admin,'beta/logbook')));
  await assertFails(updateDoc(doc(admin,profile),{active:true}));
  await assertFails(updateDoc(doc(admin,'access/admin'),{uid:'other',revokedAt:serverTimestamp()}));
  await assertFails(updateDoc(doc(admin,'access/admin'),{revokedAt:Timestamp.fromMillis(100)}));
  await seed(profile,{...active,active:false});
  await assertFails(list(admin));
  await seed(profile,{active:true,role:'Carer'});
  await assertFails(list(admin));
  await seed(profile,active);
  const html=await rehearsalPage();
  const server=createServer(async(req,res)=>{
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
  await page.goto('http://127.0.0.1:'+server.address().port);
  async function login(page){
    await page.locator('[name=email]').fill(email);
    await page.locator('[name=password]').fill(password);
    await page.locator('#loginform button').click();
    await page.locator('#quick').waitFor();
  }
  await login(page);
  await page.locator('#quick').getByText('Write').click();
  const note='Fictional practice entry';
  await page.locator('#sharedEdit textarea[name=notes]').fill(note);
  await page.getByRole('button',{name:'Save entry',exact:true}).click();
  await page.locator('#sharedList').getByText(note,{exact:true}).waitFor();
  assert.equal((await list(admin)).size,1);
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

test('strict rules require a verified email and authenticator claim on top of the password',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const env=await initializeTestEnvironment({projectId,firestore:{rules:await rehearsalRules()}});
  t.after(()=>env.cleanup());
  const uid=randomUUID();
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    await setDoc(doc(db,'users',uid),{active:true,role:'Administrator'});
    await setDoc(doc(db,'access/admin'),{uid,revokedAt:Timestamp.fromMillis(0)});
  });
  const check=(verified,factor)=>{
    const firebase={sign_in_provider:'password'};
    if(factor)firebase.sign_in_second_factor=factor;
    const db=env.authenticatedContext(uid,{auth_time:Math.floor(Date.now()/1000),aud:projectId,
      email_verified:verified,firebase}).firestore();
    return getDocFromServer(doc(db,'users',uid));
  };
  await assertFails(check(false,'totp'));
  await assertFails(check(true));
  await assertFails(check(true,'phone'));
  assert.ok((await check(true,'totp')).exists());
});
