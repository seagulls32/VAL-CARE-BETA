// Private registration is needed only for the positive offline packaging test.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {candidate} from '../ops/live/candidate.mjs';

test('rejects another project and altered registration',async()=>{
  await assert.rejects(candidate({projectId:'val-care-beta'}),/Unexpected project/);
  await assert.rejects(candidate({projectId:'care-records-live',apiKey:'other'}),/registration/);
});
test('registered dashboard and worker agree on restricted live target',async()=>{
  const config=JSON.parse(await readFile('ops/live/web.local.json'));
  const {index,setup,worker,rules}=await candidate(config);
  for(const page of [index,setup]){
    assert.ok(page.includes("location.origin!=='https://care-records-live.web.app'"));
    assert.ok(!page.includes('connectAuthEmulator('));
    assert.ok(!page.includes('CARE_WORKER_PASSWORD'));
  }
  assert.ok(index.includes("doc(db,'inviteRequests',user.uid)"));
  assert.ok(index.includes('Samsung Pass'));
  assert.ok(index.includes("role==='Administrator'"));
  assert.ok(worker.includes('CARE_V2_PASSWORD')&&worker.includes('getUserProperties()')&&!worker.includes('CARE_WORKER_PASSWORD'));
  for(const text of [rules,worker])assert.ok(text.includes("'care-invite-worker-v2'"));
  assert.ok(rules.includes("sign_in_second_factor == 'totp'"));
});

test('phone upload matches build and uses quota project only for administrative calls',async()=>{
  const {runInNewContext}=await import('node:vm');
  const {worker}=await candidate(JSON.parse(await readFile('ops/live/web.local.json')));
  assert.equal(await readFile('ops/live/Invites.gs','utf8'),worker);
  let count=0;
  runInNewContext(worker+`\nprocessInvite=(root,job,db,lookup,create)=>{lookup('test');create('test@example.invalid')};pollInvites();`,{
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='CARE_WEB_KEY'?'key':null}),
      getUserProperties:()=>({getProperty:k=>k==='CARE_V2_PASSWORD'?'private':null})},
    Utilities:{getUuid:()=>'mock'},ScriptApp:{getOAuthToken:()=>'admin'},
    UrlFetchApp:{fetch(url,opts){
      count++;
      const admin=url.endsWith('/accounts')||url.endsWith('/accounts:lookup');
      assert.equal(opts.headers['x-goog-user-project'],admin?'care-records-live':undefined);
      let data={};
      if(admin){
        assert.equal(opts.headers.Authorization,'Bearer admin');
        data={users:[{}],localId:'test'};
      }else if(url.includes('signInWithPassword')){
        assert.equal(JSON.parse(opts.payload).password,'private');
        data={localId:'care-invite-worker-v2',idToken:'worker'};
      }else{
        assert.equal(opts.headers.Authorization,'Bearer worker');
        if(url.includes('inviteRequests'))data={documents:[{}]};
      }
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(data)};
    }},console:{warn:()=>{throw Error('request failed')}}
  });
  assert.equal(count,5);
});
