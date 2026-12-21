import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFile,readdir,rm} from 'node:fs/promises';
import {chromium} from 'playwright-core';

test('beta phone password check keeps submit visible and signs out before repeat',async t=>{
  const root=execFileSync('bash',['ops/spark/beta-preview.sh','--local-test','password'],{encoding:'utf8'}).trim().split('\n').at(-1);
  assert.match(root,/^\/tmp\/tmp\.[a-zA-Z0-9]+$/);
  t.after(()=>rm(root,{recursive:true}));
  const {hosting}=JSON.parse(await readFile(root+'/firebase.json'));
  assert.equal(hosting.site,'val-care-beta');
  assert.deepEqual((await readdir(root+'/public')).sort(),['firebase-app.js','firebase-auth.js','index.html','password.js','phone-login.mjs']);
  const headers=Object.fromEntries(hosting.headers[0].headers.map(h=>[h.key,h.value]));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:720},isMobile:true,hasTouch:true});
  page.setDefaultTimeout(4500);
  const origin='https://val-care-beta--firstlogin-test.web.app',email='fixture+caretest@gmail.com';
  let count=0;
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());
    if(url.origin===origin||url.origin==='https://val-care-beta.web.app'){
      const path=url.pathname==='/'?'/index.html':url.pathname;
      return route.fulfill({body:await readFile(root+'/public'+path),headers,contentType:path.endsWith('.html')?'text/html':'text/javascript'});
    }
    if(url.hostname!=='identitytoolkit.googleapis.com'){errors.push(url.hostname);return route.abort()}
    const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':req.headers()['access-control-request-headers']||'*'};
    if(req.method()==='OPTIONS')return route.fulfill({headers:cors,status:204});
    const send=json=>route.fulfill({headers:cors,json});
    if(url.pathname.endsWith('accounts:lookup'))return send({users:[{email,localId:'example',emailVerified:true}]});
    if(!url.pathname.endsWith('accounts:signInWithPassword')){errors.push(url.pathname);return route.abort()}
    assert.equal(req.postDataJSON().email,email);
    count++;
    if(req.postDataJSON().password==='stale')return route.fulfill({headers:cors,status:400,json:{error:{message:'INVALID_LOGIN_CREDENTIALS'}}});
    const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64url'),now=Math.floor(Date.now()/1000);
    const idToken=encode({alg:'none'})+'.'+encode({sub:'example',email_verified:true,auth_time:now,iat:now,exp:now+3600,firebase:{sign_in_provider:'password'}})+'.';
    return send({idToken,refreshToken:'fictional',expiresIn:'3600',localId:'example',email});
  });
  await page.goto('https://val-care-beta.web.app');
  await page.getByText(/Site check failed/).waitFor();
  await page.goto(origin);
  for(let i=0;i<2;i++){
    const password=page.getByLabel('Password',{exact:true});
    await password.waitFor();
    assert.equal(await password.getAttribute('autocomplete'),'current-password');
    await page.getByLabel('Email',{exact:true}).fill(i?email.toUpperCase():email);
    await password.fill('stale');
    await password.press('Enter');
    await page.locator('form').evaluate(form=>{
      form.requestSubmit();
      form.querySelector('button').click();
    });
    assert.equal(await password.inputValue(),'stale');
    assert.ok(await password.isEditable());
    assert.ok(await page.getByLabel('Email',{exact:true}).isEditable());
    assert.equal(count,i);
    await password.fill('fictional');
    await page.setViewportSize({width:360,height:300});
    await page.waitForFunction(()=>document.querySelector('form button').getBoundingClientRect().bottom<=innerHeight);
    await page.getByText('Sign in',{exact:true}).tap();
    await page.getByText(/Sign-in confirmed/).waitFor();
    assert.equal(await password.inputValue(),'');
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
    if(!i)await page.getByRole('button',{name:'Try saved sign-in'}).tap();
  }
  assert.equal(count,2);
  await page.goto(origin);
  const submit=page.getByRole('button',{name:'Sign in',exact:true});
  await page.getByLabel('Email',{exact:true}).fill('fixture@gmail.com');
  await submit.tap();
  await page.getByText(/Address check failed/).waitFor();
  await page.getByLabel('Email',{exact:true}).fill(email);
  await submit.tap();
  await page.getByText(/Password field is empty/).waitFor();
  assert.equal(count,2);
  await page.getByLabel('Password',{exact:true}).fill('stale');
  await submit.tap();
  await page.getByText(/Firebase rejected the sign-in details/).waitFor();
  assert.equal(count,3);
  assert.deepEqual(errors,[]);
});
