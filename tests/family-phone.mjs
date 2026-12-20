import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import {build} from '../ops/live/family/build.mjs';
test('mobile sign-in loads only trusted modules and waits for a tap after autofill',async t=>{
  const dir=await build();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:480},isMobile:true});
  const origin='https://care-records-live--familycheck-abc123.web.app';
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const csp=JSON.parse(await readFile(dir+'/firebase.json')).hosting.headers[0].headers.find(h=>h.key==='Content-Security-Policy').value;
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin){errors.push('unexpected network');return route.abort()}
    if(u.pathname==='/__/firebase/init.json')return route.fulfill({json:{projectId:'care-records-live',apiKey:'demo-key',appId:'demo'}});
    const html=u.pathname==='/';
    await route.fulfill({path:dir+'/public'+(html?'/index.html':u.pathname),contentType:html?'text/html':'text/javascript',headers:{'Content-Security-Policy':csp}});
  });
  await page.goto(origin);
  assert.deepEqual(errors,[]);
  await page.fill('[name=email]','demo@example.invalid',{timeout:4000});
  await page.fill('[name=password]','fictional');
  await page.keyboard.press('Enter');
  assert.ok(await page.locator('#login button').isVisible());
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  assert.deepEqual(errors,[]);
});
