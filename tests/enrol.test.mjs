import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {enrolAuthenticator} from '../ops/spark/enrol.mjs';

test('phone enrolment hides the key, verifies the new factor and signs out on every exit',async t=>{
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:740}});
  page.setDefaultTimeout(4000);
  await page.clock.install();
  await page.setContent('<main>Practice</main>');
  await page.addScriptTag({content:enrolAuthenticator.toString()});
  const start=mode=>page.evaluate(mode=>{
    window.outcome='waiting';
    const user={uid:'fictional',emailVerified:mode!=='unverified',reload:async()=>{},
      getIdTokenResult:async()=>({claims:{email_verified:true,firebase:{sign_in_provider:'password'}}})};
    const auth={currentUser:user};
    const account={enrolledFactors:mode==='existing'?[{factorId:'totp'}]:[],getSession:async()=>({}),
      async enroll(code){
        if(code!=='012345')throw Error('declined');
        account.enrolledFactors.push({factorId:'totp'});
      }};
    const generator={FACTOR_ID:'totp',generateSecret:async()=>({secretKey:'FICTIONAL-KEY',
      enrollmentCompletionDeadline:new Date(Date.now()+60000).toISOString()}),
      assertionForEnrollment:(_,code)=>code};
    enrolAuthenticator(auth,{multiFactor:()=>account,TotpMultiFactorGenerator:generator,
      signOut:async()=>{auth.currentUser=null;}}).then(result=>{if(!auth.currentUser)window.outcome=result;});
  },mode);
  for(const [mode,outcome] of [['unverified','verified-login-required'],['existing','already-enrolled'],
    ['cancel','cancelled'],['timeout','expired'],['bad','unconfirmed'],['valid','enrolled']]){
    await start(mode);
    if(!['existing','unverified'].includes(mode)){
      await page.getByText('Show setup key').click();
      await page.getByText('FICTIONAL-KEY').waitFor();
      await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      assert.equal(await page.getByText('FICTIONAL-KEY').count(),0);
      if(mode==='cancel')await page.getByText('Cancel').click();
      else if(mode==='timeout')await page.clock.fastForward(61000);
      else{
        await page.getByLabel('Six-digit code').fill(mode==='valid'?'012345':'123456');
        await page.getByText('Confirm setup').click();
      }
    }
    assert.equal(await page.evaluate(()=>window.outcome),outcome);
    assert.equal(await page.locator('dialog').count(),0);
  }
});
