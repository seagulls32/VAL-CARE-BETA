import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createServer} from 'node:http';
import {chromium} from 'playwright-core';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore,Timestamp} from 'firebase-admin/firestore';
import {accountService,accountEndpoint} from '../server/accounts.mjs';
import {accountPanel} from '../ops/spark/accounts.mjs';

test('in-app registration limits, private setup, activation and suspension',async t=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
  const app=initializeApp({projectId:'demo-care-accounts'},randomUUID());
  t.after(()=>deleteApp(app));
  const db=getFirestore(app),auth=getAuth(app);
  const identities=new Map();
  const identity=(uid,email)=>({uid,email,email_verified:true,auth_time:Math.floor(Date.now()/1000),
    firebase:{sign_in_provider:'password',sign_in_second_factor:'totp',second_factor_identifier:'practice'}});
  const service=accountService({
    verifyIdToken:async token=>identities.get(token),
    createUser:data=>auth.createUser(data),
    getUser:async uid=>({...await auth.getUser(uid),multiFactor:{enrolledFactors:[{factorId:'totp',uid:'practice'}]}})
  },db);
  for(const role of ['Administrator','Care Manager','Family','Carer']){
    const uid=randomUUID(),email=uid+'@example.invalid';
    identities.set(role.replace(' ',''),identity(uid,email));
    await db.doc('users/'+uid).set({role,email,active:true,name:role});
    await db.doc('access/'+uid).set({uid,email,role,fullLog:true,factorId:'practice',revokedAt:Timestamp.fromMillis(0)});
  }
  const email=randomUUID()+'@example.invalid',input={name:'Practice cover',email,role:'Carer'};
  for(const token of ['Family','Carer']){
    await assert.rejects(service(token,'list'));
    await assert.rejects(service(token,'invite',input));
  }
  for(const role of ['Administrator','Family','Care Manager'])
    await assert.rejects(service('CareManager','invite',{...input,role}));
  await assert.rejects(service('CareManager','suspend',{uid:identities.get('Administrator').uid}));
  const server=createServer((req,res)=>{
    if(req.url==='/api/accounts')return accountEndpoint(service)(req,res);
    res.setHeader('Content-Type','text/html');
    res.end(`<main></main><script>
      const request=async(_,action,input)=>{
        const r=await fetch('/api/accounts',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer CareManager'},body:JSON.stringify({action,input})});
        if(!r.ok)throw Error();return r.json();
      };
      window.sent=[];
      (${accountPanel.toString()})({root:document.querySelector('main'),role:'Care Manager',request,send:async email=>sent.push(email),live:()=>true});
    </script>`);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.close();server.closeAllConnections()});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:740}});
  page.setDefaultTimeout(6000);
  await page.goto('http://127.0.0.1:'+server.address().port);
  page.on('dialog',d=>d.accept());
  await page.locator('summary').click();
  await page.getByLabel('Name').fill(input.name);
  await page.getByLabel('Email').fill(email);
  assert.equal(await page.locator('option').count(),1);
  await page.getByText('Add user').click();
  await page.getByText(/Password setup email requested/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.sent),[email]);
  const row=page.locator('div p').filter({hasText:email});
  await row.getByText('Resend setup email').click();
  await page.getByText('Setup email requested.',{exact:true}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.sent),[email,email]);
  await assert.rejects(service('CareManager','invite',input));
  const {uid}=await auth.getUserByEmail(email);
  assert.equal((await db.doc('access/'+uid).get()).exists,false);
  const login=identity(uid,email);
  identities.set('new',login);
  await assert.rejects(service('new','activate'));
  await auth.updateUser(uid,{emailVerified:true});
  await new Promise(resolve=>setTimeout(resolve,1100));
  login.auth_time=Math.floor(Date.now()/1000);
  login.firebase.second_factor_identifier='different';
  await assert.rejects(service('new','activate'));
  login.firebase.second_factor_identifier='practice';
  await service('new','activate');
  assert.equal((await db.doc('access/'+uid).get()).data().role,'Carer');
  await row.getByText('Suspend').click();
  await page.getByText('Access suspended.').waitFor();
  await assert.rejects(service('new','activate'));
  await service('Administrator','invite',{...input,email:randomUUID()+'@example.invalid',role:'Family'});
  assert.ok((await service('CareManager','list')).users.every(u=>u.role==='Carer'));
});
