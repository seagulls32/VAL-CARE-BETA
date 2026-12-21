import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';

test('phone shows sign-in failure or activation result directly under the button',async t=>{
  const dir=execFileSync('node',['ops/live/package-candidate.mjs'],{encoding:'utf8'}).trim();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium'});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:375,height:580},isMobile:true});
  page.setDefaultTimeout(3500);
  const origin='https://care-records-live.web.app';
  const html=(await readFile(dir+'/public/index.html','utf8'))
    .replace('onAuthStateChanged(auth, async user => {','window.observe = async user => {')
    .replace(/\}\);\s*<\/script>/, '}; await window.observe(null);</script>')
    .replace('await signInWithEmailAndPassword(auth, form.email.value, form.password.value);',`
      if(!window.activate)throw {code:'auth/invalid-credential'};
      auth.currentUser={uid:'fixture',getIdTokenResult:async()=>({claims:{auth_time:Math.floor(Date.now()/1000),email_verified:true,firebase:{}}})};
      await window.observe(auth.currentUser);`)
    .replace("await getDocFromServer(doc(db,'users',user.uid))","({data:()=>({pending:true})})")
    .replace("await setDoc(doc(db,'activationRequests',user.uid),","await Promise.resolve(")
    .replace("await signOut(auth);\n        return;",'auth.currentUser=null; await window.observe(null); return;');
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const u=new URL(route.request().url());
    if(u.origin!==origin||!['/','/firebase-app.js','/firebase-auth.js','/firebase-firestore.js','/sign-out.mjs'].includes(u.pathname))return route.abort();
    return route.fulfill(u.pathname==='/'?{body:html,contentType:'text/html'}:{path:dir+'/public'+u.pathname,contentType:'text/javascript'});
  });
  await page.goto(origin);
  assert.deepEqual(errors,[]);
  for(const activate of [false,true]){
    await page.evaluate(x=>window.activate=x,activate);
    await page.fill('#loginform [name=email]','fictional@example.invalid');
    await page.fill('#loginform [name=password]','fictional');
    await page.click('#loginform button');
    await page.locator('#loginform + #status').filter({hasText:activate?'Activation requested':'Sign-in failed'}).waitFor();
    assert.equal(await page.inputValue('#loginform [name=password]'),'');
    assert.deepEqual(errors,[]);
  }
});
