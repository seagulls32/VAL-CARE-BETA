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

test('non-medication care backup survives disk storage and recovery', async()=>{
 const {mkdtemp,writeFile,readFile,rm}=await import('node:fs/promises');
 const {tmpdir}=await import('node:os');
 const {join}=await import('node:path');
 const dir=await mkdtemp(join(tmpdir(),'fictional-care-backup-'));
 try{
  const key=randomBytes(32),file=join(dir,'backup.enc');
  const sample={version:1,collections:{sharedCare:Array.from({length:250},(_,i)=>({id:String(i),notes:'Fictional care entry '+i+' — café',fluid:i})),users:[{id:'fictional',role:'Family',active:true}]}};
  await writeFile(file,encryptBackup(sample,key),{mode:0o600});
  const stored=await readFile(file);
  assert.deepEqual(decryptBackup(stored,key),sample);
  assert.throws(()=>decryptBackup(stored,randomBytes(32)));
  for(const offset of [0,18,30,stored.length-1]){
   const damaged=Buffer.from(stored);damaged[offset]^=1;
   assert.throws(()=>decryptBackup(damaged,key));
  }
  assert.throws(()=>decryptBackup(stored.subarray(0,-1),key));
 }finally{await rm(dir,{recursive:true,force:true});}
});
