import {createServer} from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {doc,setDoc} from 'firebase/firestore';
import {chromium} from 'playwright-core';

test('medication access denial is distinct from waiting and does not hide working daily care',async t=>{
  const projectId='demo-medication-access';
  const rules=await readFile('firestore.rules','utf8');
  // Model the old shared-care rules without either set of medication permissions.
  const start=rules.indexOf('    // Fictional shared MAR pilot');
  const end=rules.indexOf('    match /sharedCare/');
  assert.ok(start>0 && end>start);
  const env=await initializeTestEnvironment({projectId,firestore:{rules:rules.slice(0,start)+rules.slice(end)}});
  t.after(()=>env.cleanup());
  const email=randomUUID()+'@example.test',password=randomUUID();
  const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  assert.ok(response.ok);
  const {localId}=await response.json();
  await env.withSecurityRulesDisabled(ctx=>setDoc(doc(ctx.firestore(),'users',localId),{active:true,role:'Carer'}));
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:360,height:800}});
  page.setDefaultTimeout(10000);
  const body=(await readFile('hosting/index.html','utf8')).replace('demo-val-care-beta',projectId);
  const server=createServer(async(req,res)=>{
    if(req.url==='/?emulator'){
      res.setHeader('Content-Type','text/html; charset=utf-8');
      return res.end(body);
    }
    if(!['/firebase-app.js','/firebase-auth.js','/firebase-firestore.js','/sign-out.mjs'].includes(req.url)){
      res.writeHead(404);return res.end();
    }
    res.setHeader('Content-Type','text/javascript');
    res.end(await readFile('hosting'+req.url));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>server.close());
  await page.goto('http://127.0.0.1:'+server.address().port+'/?emulator');
  await page.locator('#loginform input[name=email]').fill(email);
  await page.locator('#loginform input[name=password]').fill(password);
  await page.locator('#loginform button').click();
  await page.locator('#dashAlerts').getByText(/unavailable/).waitFor();
  for(const id of ['sharedForm','sharedMar','sharedPrn'])await page.locator('#'+id+'Fold > summary').click();
  await page.locator('#sharedEdit').waitFor();
  for(const selector of ['#sharedMar','#sharedPrn']){
    const panel=page.locator(selector);
    await panel.getByText(/access denied/i).waitFor();
    assert.doesNotMatch(await panel.innerText(),/awaiting server/i);
    assert.equal(await panel.locator('button,form').count(),0);
  }
  assert.equal(await page.locator('#jumpMar').isDisabled(),true);
});
