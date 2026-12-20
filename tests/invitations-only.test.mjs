import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {publish,rules} from '../ops/live/invitations-only.mjs';

const locked=readFileSync('ops/live/firestore.rules','utf8');
function mock({active=false,extra=false,source=locked,changed=false}={}){
  const root='projects/care-records-live/',name=root+'releases/cloud.firestore',uid='care-invite-worker-v2';
  const previous=root+'rulesets/old',next=root+'rulesets/new';
  let rulesetName=previous,prepared=false;
  const writes=[];
  async function request(url,method='GET',body){
    if(url.endsWith(':lookup'))return {users:[{localId:'care-invite-worker',disabled:!active},
      {localId:uid,email:uid+'@care-records-live.invalid',lastLoginAt:'1',
       customAttributes:JSON.stringify({invitationWorker:true,...(extra?{admin:true}:{})})}]};
    if(method==='GET'){
      if(url.endsWith(name))return {name,rulesetName};
      assert.ok(url.endsWith(rulesetName));
      return {source:{files:[{content:rulesetName===next?rules:source}]}};
    }
    writes.push(method);
    if(method==='POST'){
      assert.equal(body.source.files[0].content,rules);
      prepared=true;
      if(changed)rulesetName=root+'rulesets/concurrent';
      return {name:next};
    }
    assert.ok(prepared&&url.endsWith(name));
    assert.deepEqual(body.release,{name,rulesetName:next});
    rulesetName=next;
  }
  return {request,writes};
}
test('publishes only from a locked state and verifies re-runs',async()=>{
 const m=mock();await publish(m.request);await publish(m.request);
 assert.deepEqual(m.writes,['POST','PATCH']);
});
test('refuses unrecognised rules, unexpected worker permissions or concurrent edits',async()=>{
 for(const options of [{source:locked+'extra'},{active:true},{extra:true},{changed:true}]){
   const m=mock(options);
   await assert.rejects(publish(m.request));
   assert.deepEqual(m.writes,options.changed?['POST']:[]);
 }
});
