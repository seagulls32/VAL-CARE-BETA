import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
test('registration reports distinct partial failure states without encouraging duplicate registration',async()=>{
 const html=await readFile('index.html','utf8');
 const start=html.indexOf('let secondary,created,profileSaved=false,emailRequested=false;');
 assert.ok(start>=0);
 const end=html.indexOf('userBusy=false}',start);
 assert.ok(end>start);
 const source=html.slice(start,end);
 assert.ok(source.indexOf('profileSaved=true;')>source.indexOf('await runTransaction'));
 assert.ok(source.indexOf('emailRequested=true;')>source.indexOf('await sendPasswordResetEmail'));
 assert.match(source,/Do not retry registration/);
 assert.match(source,/Do not recreate the account/);
 assert.match(source,/Refresh the user list before retrying/);
 assert.match(source,/Check Firebase Authentication before retrying/);
});

test('registration failure messages select the correct recovery action',async()=>{
 const html=await readFile('index.html','utf8');
 const start=html.indexOf("status(emailRequested?'Account and profile created;");
 assert.ok(start>=0);
 const end=html.indexOf('}finally',start);
 assert.ok(end>start);
 const expression=html.slice(start+'status('.length,end).trim().replace(/;$/,'').replace(/\)$/,'');
 const message=new Function('emailRequested','profileSaved','created','return ('+expression+')');
 assert.match(message(false,false,false),/Check Firebase Authentication/);
 assert.match(message(false,false,true),/Do not retry registration/);
 assert.match(message(false,true,true),/Do not recreate the account/);
 assert.match(message(true,true,true),/Refresh the user list/);
});
