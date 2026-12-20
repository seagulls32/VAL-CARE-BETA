import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,rm,readdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright-core';

for(const beta of [false,true])test((beta?'beta':'live')+' preview uses Firebase SDK for explicit enrolment and fresh MFA sign-in only',async t=>{
  const root=beta?execFileSync('bash',['ops/spark/beta-preview.sh','--local-test'],{encoding:'utf8'}).trim().split('\n').at(-1)+'/':'ops/live/factor/';
  if(beta){
    assert.match(root,/^\/tmp\/tmp\.[a-zA-Z0-9]+\/$/);
    t.after(()=>rm(root,{recursive:true}));
    assert.deepEqual((await readdir(root+'public')).sort(),['challenge.js','enrol.js','firebase-app.js','firebase-auth.js','index.html','setup.js']);
  }
  const {hosting}=JSON.parse(await readFile(root+'firebase.json'));
  if(beta)assert.equal(hosting.site,'val-care-beta');
  const headers=Object.fromEntries(hosting.headers[0].headers.map(h=>[h.key,h.value]));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:740}});
  page.setDefaultTimeout(4500);
  const origin=beta?'https://val-care-beta--firstlogin-xyz.web.app':'https://care-records-live--factor-xyz.web.app';
  const key='fictional',projectId='care-records-live',email=beta?'fixture+caretest@gmail.com':'example@example.invalid';
  const errors=[],calls=[];
  let enrolled=false,verified=false,factorId='other';
  const time=Math.floor(Date.now()/1000);
  const info={mfaEnrollmentId:'practice',totpInfo:{},enrolledAt:new Date().toISOString()};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const token=()=>encode({alg:'none'})+'.'+encode({sub:'example',email_verified:verified,auth_time:time,iat:time,exp:time+3600,
    firebase:{sign_in_provider:'password',...(enrolled?{sign_in_second_factor:'totp',second_factor_identifier:factorId}:{})}})+'.';
  const credentials=()=>({idToken:token(),refreshToken:'fictional',expiresIn:'3600',localId:'example',email});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===origin||url.origin==='https://care-records-live.web.app'){
      if(url.pathname==='/__/firebase/init.json')return route.fulfill({json:{projectId,apiKey:key}});
      const file=beta?root+'public/'+(url.pathname==='/'?'index.html':url.pathname.slice(1)):{'/':root+'index.html','/setup.js':root+'setup.js','/challenge.js':'ops/spark/challenge.mjs',
        '/enrol.js':'ops/spark/enrol.mjs','/firebase-app.js':'hosting/firebase-app.js','/firebase-auth.js':'hosting/firebase-auth.js'}[url.pathname];
      if(!file)return route.abort();
      const body=(await readFile(file,'utf8')).replace('cc62e6e57f630f3bda82e1bfb4f9f057ae96c8ac58d867e2326f220c637f2c70',createHash('sha256').update(key).digest('hex'));
      return route.fulfill({body,headers,contentType:file.endsWith('html')?'text/html':'text/javascript'});
    }
    const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':req.headers()['access-control-request-headers']||'*'};
    if(req.method()==='OPTIONS')return route.fulfill({headers:cors,status:204});
    const path=url.pathname;
    calls.push(path);
    const send=json=>route.fulfill({headers:cors,json});
    if(path.endsWith('accounts:signInWithPassword'))return send(enrolled?{mfaPendingCredential:'pending',mfaInfo:[info]}:credentials());
    if(path.endsWith('accounts:sendOobCode')){
      if(req.postDataJSON().requestType==='PASSWORD_RESET'){
        assert.equal(req.postDataJSON().email,email);
        return send({email});
      }
      assert.equal(req.postDataJSON().requestType,'VERIFY_EMAIL');
      return send({email});
    }
    if(path.endsWith('accounts:lookup'))return send({users:[{localId:'example',email,emailVerified:verified,mfaInfo:enrolled?[info]:[]}]});
    if(path.endsWith('/token'))return send({access_token:token(),refresh_token:'fictional',expires_in:3600});
    if(path.endsWith('mfaEnrollment:start'))return send({totpSessionInfo:{sharedSecretKey:'FICTIONALKEY',hashingAlgorithm:'SHA1',verificationCodeLength:6,periodSec:30,finalizeEnrollmentTime:new Date(Date.now()+120000).toISOString(),sessionInfo:'session'}});
    if(path.endsWith('mfaEnrollment:finalize')){enrolled=true;return send(credentials());}
    if(path.endsWith('mfaSignIn:finalize'))return send(credentials());
    errors.push(path);
    return route.abort();
  });
  await page.goto('https://care-records-live.web.app');
  await page.getByText(/Site check failed/).waitFor();
  await page.goto(origin);
  if(beta){
    await page.getByLabel('Care account email').fill('other@example.invalid');
    await page.getByLabel('Care app password').fill('fictional');
    await page.locator('#start').click();
    assert.deepEqual(calls,[]);
  }
  await page.getByLabel('Care account email').fill(email);
  await page.getByText('Need another password setup email?').click();
  page.once('dialog',dialog=>dialog.dismiss());
  await page.locator('#passwordLink').click();
  assert.deepEqual(calls,[]);
  page.once('dialog',dialog=>dialog.accept());
  await page.locator('#passwordLink').click();
  await page.getByText(/If the account exists/).waitFor();
  assert.equal(calls.length,1);
  assert.ok(calls.pop().endsWith('accounts:sendOobCode'));
  async function login(name){
    await page.goto(origin);
    await page.getByLabel('Care account email').fill(email);
    await page.getByLabel('Care app password').fill('fictional');
    await page.locator('input[type=password]').press('Enter');
    await page.locator('form').evaluate(form=>form.requestSubmit());
    assert.equal(await page.locator('form button:visible').count(),3);
    await page.getByRole('button',{name,exact:true}).click();
  }
  await login('Set up authenticator');
  await page.getByText(/choose Verify email first/).waitFor();
  assert.ok(!calls.some(x=>x.includes('sendOobCode')||x.includes('mfaEnrollment')));
  await login('Verify email');
  await page.locator('#progress').filter({hasText:/Check your inbox/}).waitFor();
  verified=true;
  await login('Verify email');
  await page.getByText(/Email already verified/).waitFor();
  assert.equal(calls.filter(x=>x.includes('sendOobCode')).length,1);
  await login('Check two-step sign-in');
  await page.getByText(/Password accepted/).waitFor();
  assert.ok(!calls.some(x=>x.includes('mfaEnrollment')));
  await login('Set up authenticator');
  await page.getByText('Show setup key').click();
  await page.getByText('FICTIONALKEY').waitFor();
  await page.getByLabel('Six-digit code').fill('012345');
  await page.getByText('Confirm setup').click();
  await page.getByText(/Authenticator enrolled/).waitFor();
  await login('Check two-step sign-in');
  await page.getByLabel('Six-digit code').fill('123456');
  await page.getByText('Verify code').click();
  await page.getByText(/did not match the access requirements/).waitFor();
  factorId=info.mfaEnrollmentId;
  await login('Check two-step sign-in');
  await page.getByLabel('Six-digit code').fill('234567');
  await page.getByText('Verify code').click();
  await page.getByText(/Two-step sign-in confirmed/).waitFor();
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.deepEqual(errors,[]);
});
