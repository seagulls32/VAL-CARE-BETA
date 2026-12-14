import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';

test('phone PRN review uses hours, catches mixed units and blocks inconsistent old entries',async t=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:360,height:780}});
 page.setDefaultTimeout(4000);
 const html=await readFile('index.html','utf8');
 await page.setContent(html.split('</style>')[0]+'</style><main id="shared"><section></section></main>');
 const code=html.slice(html.indexOf('let receiptTimer;'),html.indexOf('function openShared('))+html.slice(html.indexOf('function openPrn('),html.indexOf('function openMar('));
 await page.addScriptTag({content:code+`
 const ownerUid='test',idleExpired=false,db={},E=String,collection=(_,name)=>name;
 const doc=()=>({}),serverTimestamp=()=>null;
 let fail=true;
 async function runTransaction(db,fn){
  if(fail){fail=false;throw Object.assign(new Error(),{code:'permission-denied'});}
  await fn({get:async()=>({data:()=>({name:'Test',dose:'Test',instructions:'Test',intervalMinutes:240,periodMinutes:15,maxDoses:4})}),set:(_,data)=>window.saved=data});
 }
 function onSnapshot(name,options,callback){
  const docs=name==='prnPrescriptions'?[{metadata:{},id:'test',data:()=>({name:'Test',instructions:'Test',dose:'Test',intervalMinutes:240,periodMinutes:15,maxDoses:4})}]:[];
  callback({metadata:{},docs});
  return ()=>{};
 }
 openPrn(document.querySelector('section'),{uid:ownerUid},'Administrator',()=>true);
 `});
 await page.getByText(/counting period is shorter/).waitFor();
 assert.equal(await page.getByText('Record dose given').count(),0);
 await page.getByText('Add fictional prescription').click();
 for(const [name,value] of Object.entries({medicine:'Test',strength:'Test',amount:'Test',when:'Test',how:'Test',gap:'4',maximum:'4',window:'15'})){
  await page.locator('[name="'+name+'"]').fill(value);
 }
 const units=page.locator('[name=windowUnit]');
 await units.selectOption('1');
 await page.getByText('Review prescription').click();
 assert.match(await page.getByRole('status').textContent(),/shorter/);
 await units.selectOption('60');
 await page.locator('[name=window]').fill('24');
 assert.match(await page.getByRole('status').textContent(),/4 hours between doses. Maximum 4 doses in any 24 hours/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 await page.getByText('Review prescription').click();
 assert.match(await page.getByRole('status').textContent(),/Check both fields/);
 await page.getByText('Cancel',{exact:true}).click();
 await page.getByText('Correct prescription',{exact:true}).click();
 for(const [key,value] of Object.entries({strength:'Fictional',when:'Test only',window:'24',reason:'Correct test units'})){
  await page.locator('[name='+key+']').fill(value);
 }
 await units.selectOption('60');
 page.on('dialog',d=>d.accept());
 await page.getByText('Review and save correction').click();
 await page.getByText(/Not saved. Firebase denied/).waitFor();
 assert.equal(await page.locator('[name=reason]').inputValue(),'Correct test units');
 await page.getByText('Review and save correction').click();
 await page.getByText(/Correction saved for Test/).waitFor();
 assert.equal(await page.evaluate(()=>window.saved.periodMinutes),1440);
 assert.equal(await page.evaluate(()=>window.saved.revisions[0].periodMinutes),15);
});
