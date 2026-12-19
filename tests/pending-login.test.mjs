import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingLogin} from '../ops/live/pending-login.mjs';
const project='care-records-live',email='practice@example.invalid';
const ask=(...answers)=>async()=>answers.shift();

test('login creation requires correct project, matched email and explicit confirmation',async()=>{
  let requests=0;
  const post=async()=>{requests++;throw Error()};
  await assert.rejects(pendingLogin('other',ask(email,email,'CREATE'),post,post));
  await assert.rejects(pendingLogin(project,ask(email,'other@example.invalid','CREATE'),post,post));
  await assert.rejects(pendingLogin(project,ask('invalid'),post,post));
  assert.match(await pendingLogin(project,ask(email,email,'no'),post,post),/Cancelled/);
  assert.equal(requests,0);
});

test('creates an unverified login only and never replaces an existing password',async()=>{
  const secrets=new Set(),mail=[];
  for(const duplicate of [false,true]){
    const result=await pendingLogin(project,ask(email,email,'CREATE'),async(url,body)=>{
      assert.equal(url,'https://identitytoolkit.googleapis.com/v1/projects/care-records-live/accounts');
      assert.deepEqual(Object.keys(body).sort(),['email','emailVerified','password']);
      assert.equal(body.emailVerified,false);
      assert.equal(body.email,email);
      assert.ok(body.password.length>=43);
      secrets.add(body.password);
      return duplicate?Response.json({error:{message:'EMAIL_EXISTS'}},{status:400}):Response.json({localId:'fictional'});
    },async body=>{mail.push(body);return Response.json({})});
    assert.deepEqual(mail,[{requestType:'PASSWORD_RESET',email}]);
    assert.match(result,duplicate?/already exists/:/No record access granted/);
    assert.ok(!result.includes(email));
    for(const secret of secrets)assert.ok(!result.includes(secret));
  }
  assert.equal(secrets.size,2);
});

test('email failure reports the existing account without retrying creation',async()=>{
  let created=0;
  const result=await pendingLogin(project,ask(email,email,'CREATE'),async()=>{
    created++;
    return Response.json({localId:'fictional'});
  },async()=>{throw Error('private')});
  assert.equal(created,1);
  assert.match(result,/Do not recreate/);
  assert.doesNotMatch(result,/private/);
});
