import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright-core';

test('mobile audit filters combine UK saved date, care date, author and action, then reset',async t=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:360,height:780}});
 page.setDefaultTimeout(3000);
 const html=await readFile('index.html','utf8');
 await page.setContent(html.split('</style>')[0]+'</style><nav id=nav></nav><main id=view></main>');
 const code=html.slice(html.indexOf('const $=id'),html.indexOf('function showConnection'))+
  html.slice(html.indexOf('const today='),html.indexOf('function log('));
 await page.addScriptTag({content:code+`
 const ownerUid='owner';
 const detail=JSON.stringify({after:{date:'2030-06-01',category:'Test'}});
 data={meds:[],records:[],audit:[{who:'Administrator',when:'02/06/2030',action:'New entry',detail}]};
 names.set('carer','Casey');
 sharedAudit=['owner','carer'].map(actor=>({actor,who:actor,when:'02/06/2030',timestamp:Date.parse('2030-06-01T23:30Z'),action:'Correction',detail}));
 go('Audit');
 `});
 const count=async n=>assert.equal(await page.locator('#auditResults article').count(),n);
 await count(3);
 await page.getByLabel('Recorded by').selectOption({label:'Administrator'});
 await count(2);
 await page.getByLabel('Action').selectOption({label:'Correction'});
 await count(1);
 await page.getByLabel('Date saved').fill('2030-06-02');
 await count(1);
 await page.getByLabel('Date of care').fill('2030-06-02');
 await count(0);
 await page.getByLabel('Date of care').fill('2030-06-01');
 await count(1);
 await page.getByLabel('Date saved').fill('2030-06-01');
 await count(0);
 await page.getByText('Clear filters').click();
 await count(3);
 await page.evaluate(()=>{
  const note={id:'shared-test',actor:'carer',kind:'entry',notes:'Cup of tea',fluid:200,date:'2030-06-01',time:'22:21',category:'Food & drink'};
  sharedRecords=[note];
  sharedAudit.push({who:note.actor,actor:note.actor,action:sharedAction(note.kind),detail:JSON.stringify({after:note})});
  setDay(note.date);
  go('Care records');
 });
 const cards=page.locator('#view article');
 assert.equal(await cards.count(),1);
 assert.match(await cards.textContent(),/Cup of tea · 200 ml/);
 assert.match(await cards.textContent(),/Casey/);
 assert.equal(await cards.locator('button').count(),0);
 await page.getByRole('button',{name:'Audit'}).click();
 await page.getByLabel('Recorded by').selectOption({label:'Casey'});
 await page.getByLabel('Action').selectOption({label:'Care entry added'});
 await count(1);
 assert.match(await page.locator('#auditResults').innerText(),/Cup of tea · 200 ml/);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});

test('owner management menu separates record history and counts changes by UK date saved',async t=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:360,height:780}});
 page.setDefaultTimeout(3000);
 const html=await readFile('index.html','utf8');
 await page.setContent(html.split('</style>')[0]+'</style><div id=activity></div><nav id=nav></nav><main id=view></main>');
 const code=html.slice(html.indexOf('const $=id'),html.indexOf('function showConnection'))+
  html.slice(html.indexOf('const today='),html.indexOf('function log('));
 await page.addScriptTag({content:code+`
 const ownerUid='owner';
 data={meds:[{name:'Earlier sample',date:'2030-06-02',due:'10:00',status:'Given'}],records:[{id:1,notes:'Earlier note',time:'12:00',date:'2030-06-02',fluid:125}],audit:[]};
 day='2030-06-02';
 const events=['entry','correction','void','correction'].map((kind,i)=>({action:sharedAction(kind),when:i===3?'01/06/2030':'02/06/2030'}));
 $('activity').innerHTML=activityPanel(events,day,3);
 go('Management');
 `});
 await page.getByText('Admin · 2 care changes').click();
 assert.match(await page.locator('#manageAccounts').innerText(),/Active accounts · 3/);
 assert.match(await page.locator('#reviewActivity').innerText(),/New notes · 1.*Corrections · 1.*Voided · 1/s);
 assert.deepEqual(await page.locator('#nav button:visible').allTextContents(),['Users','Audit']);
 assert.equal(await page.locator('#view').innerText(),'');
 await page.getByText('Record history').click();
 await page.getByRole('button',{name:'Care timeline'}).click();
 await page.getByText('Earlier note').waitFor();
 await page.getByRole('button',{name:'Seven-day fluid history'}).click();
 await page.getByText(/02.06.2030 · 125 ml/).waitFor();
 await page.getByRole('button',{name:'Earlier medication records'}).click();
 await page.getByText(/Earlier sample/).waitFor();
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});
