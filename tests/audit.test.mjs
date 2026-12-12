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
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
});
