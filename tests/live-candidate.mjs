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
