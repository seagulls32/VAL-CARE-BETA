import {createServer} from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {chromium} from 'playwright-core';
import {accessPage} from '../ops/live/access-page.mjs';
import {accessHandler} from '../ops/live/access.mjs';

test('app requires pinned active administrator and server session with care data closed',async t=>{
  const projectId='demo-care-access';
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const env=await initializeTestEnvironment({projectId,firestore:{rules:await readFile('ops/live/firestore.rules','utf8')}});
  const app=initializeApp({projectId},projectId);
  t.after(async()=>{await deleteApp(app);await env.cleanup();});
  const auth=getAuth(app),db=getFirestore(app);
  const password=randomUUID();
  const email=randomUUID()+'@example.invalid';
  const {uid}=await auth.createUser({email,password});
  const other=await auth.createUser({email:'other'+email,password});
  const profile=db.doc('users/'+uid);
  const active={role:'Administrator',active:true};
  await db.doc('users/'+other.uid).set(active);
  assert.throws(()=>accessHandler(app,''));
  const api=accessHandler(app,createHash('sha256').update(projectId+':'+uid).digest('hex'));
  await assert.rejects(accessPage({projectId:'val-care-beta'}));
  const html=await accessPage({projectId,apiKey:'demo-key'});
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:740}});
  page.setDefaultTimeout(7000);
  const errors=[],actions=[];
  page.on('pageerror',e=>errors.push(e.message));

  let token;
  async function call(body,authorization){
    let status,json;
    await api({method:'POST',headers:{authorization},body},{
      setHeader(){},status(code){status=code;return this;},json(value){json=value;}
    });
    return {status,json};
  }
  const server=createServer(async(req,res)=>{
    if(req.url==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end(html);
    if(req.url!=='/api/care'){
      if(!/^\/(firebase-(app|auth|firestore)\.js|sign-out\.mjs)$/.test(req.url))return res.writeHead(404).end();
      return res.writeHead(200,{'Content-Type':'text/javascript'}).end(await readFile('hosting'+req.url));
    }
    let raw='';
    for await(const chunk of req)raw+=chunk;
    const body=JSON.parse(raw);
    actions.push(body.action);
    if(body.action==='check')token=req.headers.authorization;
    const {status,json}=await call(body,req.headers.authorization);
    res.writeHead(status,{'Content-Type':'application/json'}).end(JSON.stringify(json));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.close();server.closeAllConnections();});
  const origin='http://127.0.0.1:'+server.address().port;

  await page.goto(origin);
  async function login(address,expected){
    await page.locator('[name=email]').fill(address);
    await page.locator('[name=password]').fill(password);
    await page.locator('#loginform button').click();
    await page.locator('#loginform button:enabled').waitFor({state:'attached'});
    await page.locator('#status').filter({hasText:expected}).waitFor();
    assert.equal(await page.locator('#shared').isVisible(),false);
    assert.equal(await page.locator('#app').isVisible(),false);
  }
  await login(other.email,'Sign-in failed');
  await login(email,'Sign-in failed');
  await profile.set({...active,active:false});
  await login(email,'Sign-in failed');
  await profile.set({...active,role:'Carer'});
  await login(email,'Sign-in failed');
  assert.equal((await db.collection('careSessions').get()).size,0);
  await profile.set(active);
  await login(email,'Administrator access confirmed');
  assert.equal((await call({action:'provision',input:{}},token)).status,403);
  await profile.update({active:false});
  assert.equal((await call({action:'check'},token)).status,403);
  await page.locator('#logout').click();
  await page.locator('#loginform').waitFor();
  assert.equal((await db.collection('careSessions').get()).size,0);
  await profile.update({active:true});
  assert.equal((await call({action:'check'},token)).status,403);
  assert.deepEqual(actions,['issue','issue','issue','issue','issue','check','revoke']);
  assert.deepEqual(errors,[]);
});
