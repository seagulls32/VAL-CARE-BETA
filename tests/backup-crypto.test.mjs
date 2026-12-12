import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { encryptBackup, decryptBackup } from '../scripts/backup-crypto.mjs';

test('fictional backup survives encryption and recovery', () => {
  const key = randomBytes(32);
  const sample = { version: 1, collections: { sharedCare: [{id:'fictional',notes:'Test record'}], marOutcomes:[{id:'dose',status:'Delayed'}], marCorrections:[{target:'dose',status:'Given'}] } };
  const archive = encryptBackup(sample,key);
  assert.deepEqual(decryptBackup(archive,key),sample);
  assert.equal(archive.includes(Buffer.from('Test record')),false);
  assert.notDeepEqual(encryptBackup(sample,key),archive);
  assert.throws(()=>decryptBackup(archive,randomBytes(32)));
  const damaged = Buffer.from(archive);
  damaged[damaged.length-1] ^= 1;
  assert.throws(()=>decryptBackup(damaged,key));
  assert.throws(()=>decryptBackup(archive.subarray(0,20),key));
  assert.throws(()=>encryptBackup(sample,Buffer.alloc(16)));
});
