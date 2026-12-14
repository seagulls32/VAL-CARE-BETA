import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { setup } from '../ops/live/administrator.mjs';

const project = 'care-records-live';
const localId = 'X'.repeat(28);
const fingerprint = createHash('sha256').update(project + ':' + localId).digest('hex');
const user = { localId, email: 'fiction@example.invalid' };

function fixture(users = [user]) {
  const state = { writes: 0, documents: [] };
  state.run = (create = true, selected = project) =>
    setup(selected, fingerprint, create, async (url, body) => {
      if (url.endsWith('(default)')) return {
        name: 'projects/' + project + '/databases/(default)',
        locationId: 'europe-west2', type: 'FIRESTORE_NATIVE'
      };
      if (url.includes('accounts:batchGet')) return { users };
      if (url.endsWith('/documents/users?pageSize=2')) return state;
      assert.ok(url.endsWith('/documents:commit'));
      state.writes++;
      const [write] = structuredClone(body.writes);
      assert.equal(body.writes.length, 1);
      assert.deepEqual(write.currentDocument, { exists: false });
      assert.equal(write.update.fields.role.stringValue, 'Administrator');
      assert.equal(write.update.fields.active.booleanValue, true);
      assert.ok(write.update.name.endsWith('/users/' + localId));
      write.update.fields.createdAt = { timestampValue: new Date().toISOString() };
      if (!state.drop) state.documents.push(write.update);
    });
  return state;
}

test('dry run, create and repeat safely', async () => {
  const state = fixture();
  await state.run(false);
  assert.equal(state.writes, 0);
  assert.match(await state.run(), /verified/);
  await state.run();
  assert.equal(state.writes, 1);
});
test('reject unexpected accounts, projects and existing records', async () => {
  for (const accounts of [[], [user,user], [{...user,disabled:true}],
    [{...user,localId:'Y'.repeat(28)}]]) {
    const state = fixture(accounts);
    await assert.rejects(state.run());
    assert.equal(state.writes, 0);
  }
  const state = fixture();
  await assert.rejects(state.run(true,'val-care-beta'));
  state.documents.push({});
  await assert.rejects(state.run());
  assert.equal(state.writes, 0);
});
test('require readback', async () => {
  const state = fixture();
  state.drop = true;
  await assert.rejects(state.run(), /profile state/);
});
