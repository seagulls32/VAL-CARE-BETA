import test from 'node:test';
import assert from 'node:assert/strict';
import {launch} from '../ops/live/family/preview.mjs';
import {familyRules} from '../ops/live/family/rules.mjs';
import {rules} from '../ops/live/invitations-only.mjs';
function fixture({initial=rules,change=false,offline=false}={}){
  const base='projects/care-records-live/',name=base+'releases/cloud.firestore';
  const channel={url:'https://care-records-live--familycheck-demo.web.app',expireTime:new Date(Date.now()+86400000).toISOString()};
  const events=[];
  const state={name,rulesetName:base+'rulesets/old'};
  let text=initial,staged;
  const run=()=>launch({rules,familyRules,
    deploy:()=>{events.push('channel');return channel},
    verify:url=>{assert.equal(url,channel.url);events.push('verify');if(offline)throw Error('offline')},
    request:async(url,method='GET',body)=>{
      if(url.endsWith('/channels/familycheck'))return channel;
      if(method==='GET'){
        if(url.endsWith(name))return state;
        assert.ok(url.endsWith(state.rulesetName));
        return {source:{files:[{content:text}]}};
      }
      events.push(method);
      if(method==='POST'){
        staged=body.source.files[0].content;
        if(change)state.rulesetName=base+'rulesets/other';
        return {name:base+'rulesets/new'};
      }
      assert.equal(method,'PATCH');
      assert.ok(url.endsWith(name));assert.equal(body.release.name,name);
      state.rulesetName=body.release.rulesetName;text=staged;
    }});
  return {run,events,content:()=>text};
}
test('checks hosting before rules, caps at 24 hours, rerun does not extend access',async()=>{
  const f=fixture();
  assert.equal(await f.run(),await f.run());
  assert.deepEqual(f.events,['channel','verify','POST','PATCH','verify']);
  const expiry=Number(f.content().match(/request.time.toMillis\(\) < (\d{13});/)[1]);
  assert.ok(expiry>Date.now()&&expiry<=Date.now()+86400000);
  assert.equal(f.content(),familyRules(expiry));
});
test('rejects unknown or changed access and failed page checks',async()=>{
  for(const input of [{initial:'unexpected'},{change:true},{offline:true},{initial:familyRules(Date.now()-5000)}]){
    const f=fixture(input);await assert.rejects(f.run);assert.ok(!f.events.includes('PATCH'));
  }
});
test('updates the existing role choice without extending the original window',async()=>{
  const until=Date.now()+3600000;
  const f=fixture({initial:familyRules(until,true)});
  await f.run();
  assert.equal(f.content(),familyRules(until));
  await f.run();
  assert.deepEqual(f.events,['channel','verify','POST','PATCH','verify']);
});
