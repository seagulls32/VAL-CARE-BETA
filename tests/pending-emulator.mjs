import {pendingLogin} from '../ops/live/pending-login.mjs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
const host='http://127.0.0.1:9099',project='demo-val-care-beta';
const api=host+'/identitytoolkit.googleapis.com/v1/';
const email=randomUUID()+'@example.invalid';
const post=(path,body,headers={})=>fetch(api+path,{method:'POST',redirect:'error',
  headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
const send=body=>post('accounts:sendOobCode?key=demo-key',body);
async function create(){
  const answers=[email,email,'CREATE'];
  return pendingLogin('care-records-live',()=>answers.shift(),
    (_,body)=>post('projects/'+project+'/accounts',body,{Authorization:'Bearer owner'}),send);
}
assert.match(await create(),/email requested/);
assert.match(await create(),/already exists/);
const {oobCodes}=await (await fetch(host+'/emulator/v1/projects/'+project+'/oobCodes')).json();
const messages=oobCodes.filter(c=>c.email===email);
assert.equal(messages.length,1);
const newPassword=randomUUID()+'aA1!';
const reset=await post('accounts:resetPassword?key=demo-key',{oobCode:messages[0].oobCode,newPassword});
assert.ok(reset.ok);
const login=await post('accounts:signInWithPassword?key=demo-key',{email,password:newPassword,returnSecureToken:true});
assert.ok(login.ok);
console.log('One setup message, duplicate blocked, password set and login accepted.');
