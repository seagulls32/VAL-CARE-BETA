import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';
import {createHash} from 'node:crypto';

test('isolated mobile preview fails closed and keeps no Firebase session',async t=>{
  const root='ops/live/check/';
  const {hosting}=JSON.parse(await readFile(root+'firebase.json'));
  const headers=Object.fromEntries(hosting.headers[0].headers.map(h=>[h.key,h.value]));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',args:['--no-sandbox']});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:720}});
  const origin='https://care-records-live--signin-xyz.web.app';
  const key='fictional';
  const messages=[];
  let projectId='wrong', calls=0;
  await page.route('**/*',async route=>{
    const request=route.request();
    const url=new URL(request.url());
    if(url.origin==='https://identitytoolkit.googleapis.com'){
      const cors={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type'};
      if(request.method()==='OPTIONS')return route.fulfill({headers:cors,status:204});
      if(url.pathname==='/v1/accounts:sendOobCode'){
        messages.push(request.postDataJSON());
        return route.fulfill({headers:cors,status:messages.length===2?400:200,json:{}});
      }
      calls++;
      const good=request.postDataJSON().password==='fictional-password';
      return route.fulfill({headers:cors,status:good?200:400,json:good?{idToken:'fictional-token'}:{}});
    }
    if(url.pathname==='/__/firebase/init.json')return route.fulfill({json:{projectId,apiKey:key}});
    const file={'/':'index.html','/site.css':'site.css','/check.js':'check.js'}[url.pathname];
    if(!file)return route.abort();
    const body=(await readFile(root+'public/'+file,'utf8')).replace('cc62e6e57f630f3bda82e1bfb4f9f057ae96c8ac58d867e2326f220c637f2c70',createHash('sha256').update(key).digest('hex'));
    await route.fulfill({body,headers,contentType:file.endsWith('js')?'text/javascript':file.endsWith('css')?'text/css':'text/html'});
  });
  page.setDefaultTimeout(4000);
  await page.goto(origin);
  await page.getByText(/Site check failed/).waitFor();
  assert.equal(await page.locator('form').isVisible(),false);
  projectId='care-records-live';
  await page.goto('https://care-records-live.web.app');
  await page.getByText(/Site check failed/).waitFor();
  for(const [password,outcome] of [['incorrect',/could not be confirmed/],['fictional-password',/Sign-in successful/]]){
    await page.goto(origin);
    await page.getByLabel('Email',{exact:true}).fill('fiction@example.invalid');
    await page.getByLabel('Password').fill(password);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.locator('input[type=password]').press('Enter');
    await page.locator('form').evaluate(form=>form.requestSubmit());
    assert.equal(await page.locator('form button:visible').count(),2);
    await page.getByRole('button',{name:'Check sign-in only'}).click();
    await page.getByText(outcome).waitFor();
    assert.equal(await page.getByLabel('Password').inputValue(),'');
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  }
  assert.equal(calls,2);
  assert.equal(messages.length,0);
  for(const [password,outcome,count] of [['incorrect',/could not be confirmed/,0],['fictional-password',/Verification email requested/,1],['fictional-password',/Email request unconfirmed/,2]]){
    await page.goto(origin);
    await page.getByLabel('Email',{exact:true}).fill('fiction@example.invalid');
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button',{name:'Send verification email'}).click();
    await page.getByText(outcome).waitFor();
    assert.equal(messages.length,count);
    if(count)assert.deepEqual(messages.at(-1),{requestType:'VERIFY_EMAIL',idToken:'fictional-token'});
    assert.equal(await page.getByLabel('Password').inputValue(),'');
    assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  }

  await page.goto(origin);
  await page.getByLabel('Email',{exact:true}).fill('fiction@example.invalid');
  await page.getByLabel('Password').fill('fictional-password');
  await page.getByText('Switch login to Gmail').click();
  const destination='fictionaltest123@gmail.com';
  await page.getByLabel('New Gmail address').fill(destination);
  await page.getByText('Send link to Gmail').click();
  await page.getByText(/same new Gmail/).waitFor();
  await page.getByLabel('Repeat Gmail address').fill(destination);
  page.once('dialog',dialog=>dialog.dismiss());
  await page.getByText('Send link to Gmail').click();
  assert.equal(messages.length,2);
  page.once('dialog',dialog=>dialog.accept());
  await page.getByText('Send link to Gmail').click();
  await page.getByText(/Change requested/).waitFor();
  assert.deepEqual(messages.at(-1),{requestType:'VERIFY_AND_CHANGE_EMAIL',idToken:'fictional-token',newEmail:destination});
  assert.equal(await page.getByLabel('Password').inputValue(),'');
});
