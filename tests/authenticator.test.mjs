import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {authenticatorPrompt} from '../ops/spark/challenge.mjs';

test('mobile authenticator preserves leading zeros, clears failed codes, cancels and times out',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:740}});
  await page.clock.install();
  await page.setContent('<main>Practice</main>');
  await page.addScriptTag({content:authenticatorPrompt.toString()});
  const start=()=>page.evaluate(()=>{
    window.result='pending';
    const resolver={hints:[{factorId:'totp',uid:'fiction'}],async resolveSignIn(value){
      if(value!=='fiction:012345')throw {code:'auth/invalid-verification-code'};
    }};
    authenticatorPrompt(resolver,{FACTOR_ID:'totp',assertionForSignIn:(id,code)=>id+':'+code})
      .then(()=>window.result='success',()=>window.result='closed');
  });
  await start();
  const code=page.getByLabel('Six-digit code');
  const verify=page.getByText('Verify code');
  await code.fill('123456');
  await verify.click();
  await page.getByText(/Code declined/).waitFor();
  assert.equal(await code.inputValue(),'');
  await code.fill('012345');
  await verify.click();
  assert.equal(await page.evaluate(()=>window.result),'success');
  assert.equal(await code.count(),0);
  await start();
  await page.getByText('Cancel').click();
  assert.equal(await page.evaluate(()=>window.result),'closed');
  await start();
  await page.clock.fastForward(121000);
  assert.equal(await page.evaluate(()=>window.result),'closed');
  assert.equal(await code.count(),0);
});
