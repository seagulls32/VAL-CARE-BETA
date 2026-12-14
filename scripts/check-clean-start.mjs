// Read-only rehearsal. Use a fresh local emulator process, never a hosted project.
import assert from 'node:assert/strict';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
import {chromium} from 'playwright-core';
assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
const app=initializeApp({projectId:'demo-val-care-beta'});
try {
 const auth=getAuth(app),db=getFirestore(app);
 async function checkEmpty(){
  assert.equal((await auth.listUsers(1)).users.length,0,'Accounts already present');
  assert.deepEqual(await db.listCollections(),[],'Database already populated');
 }
 await checkEmpty();
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  const external=[];
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());
   if(['5000','8080','9099'].includes(url.port)&&url.hostname==='127.0.0.1')return route.continue();
   external.push(url.origin);
   return route.abort();
  });
  await page.goto('http://127.0.0.1:5000/?emulator');
  await page.locator('#loginform').waitFor({timeout:10000});
  assert.match(await page.locator('header').innerText(),/0\.24/);
  assert.match(await page.locator('body').innerText(),/Fictional data only/);
  assert.ok(await page.locator('#shared').isHidden());
  assert.deepEqual(external,[]);
  await checkEmpty();
  console.log('Clean start verified locally. No accounts or Firestore collections before or after sign-in screen.');
 }finally{await browser.close();}
}finally{await deleteApp(app);}
