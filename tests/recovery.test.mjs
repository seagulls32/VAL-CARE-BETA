import test from 'node:test';
import assert from 'node:assert/strict';
import {generateIdentity,identityToRecipient} from 'age-encryption';
import {sealSnapshot,openArchive} from '../scripts/backup-age.mjs';
import {randomBytes,randomUUID} from 'node:crypto';
import {collectSnapshot,collections} from '../scripts/backup-snapshot.mjs';
import {encryptBackup,decryptBackup} from '../scripts/backup-crypto.mjs';
import {restoreDrill} from '../scripts/recovery.mjs';
import {uploadSnapshot} from '../scripts/drive.mjs';

const time='2026-12-12T00:00:00Z';
const key=randomBytes(32);
const identity=await generateIdentity();
const publicKey=await identityToRecipient(identity);
const privateFile=Buffer.from('# fictional key\n'+identity+'\n');
const sample=()=>collectSnapshot(async({collection})=>({documents:[{
  createTime:time,updateTime:time,
  name:'projects/demo/databases/(default)/documents/'+collection+'/fictional',
  fields:{createdAt:{timestampValue:time},label:{stringValue:'Fictional '+collection},revision:{integerValue:'2'}}
}]}),time);

test('encrypted restore covers all application paths including nested history and refuses overwrite',async()=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const sampleData=await sample();
  const legacy=encryptBackup(sampleData,key);
  assert.deepEqual(await openArchive(legacy,key),decryptBackup(legacy,key));
  const snapshot=await openArchive(await sealSnapshot(sampleData,publicKey),privateFile);
  assert.deepEqual(snapshot,sampleData);
  assert.ok(snapshot.collections['marChanges/fictional/history']);
  assert.ok(snapshot.collections['prnPrescriptions/fictional/history']);
  for(const path of ["access","inviteRequests","inviteReceipts","activationRequests"])assert.ok(snapshot.collections[path].length);
  const older=structuredClone(snapshot);
  older.version=2;
  for(const path of ["access","inviteRequests","inviteReceipts","activationRequests"])delete older.collections[path];
  await assert.rejects(restoreDrill({...older,version:3}),/Incomplete/);
  assert.equal(await restoreDrill(snapshot),collections.length+2);
  await assert.rejects(restoreDrill(snapshot),/empty/);
  await assert.rejects(restoreDrill(older),/empty/);
});

test('Drive rejects secret or malformed recipients before any network request',async()=>{
  let called=false;
  const snapshot=await sample();
  for (const invalid of [identity,undefined,publicKey.slice(0,-1)+(publicKey.endsWith('q')?'p':'q')]){
    await assert.rejects(uploadSnapshot(snapshot,{folder:'folder',token:'fictional',publicKey:invalid,
      request:async()=>{called=true;throw Error('Unexpected network call');}}));
  }
  assert.equal(called,false);
});

test('Drive requires private folder and verified ciphertext before scoped retention',async()=>{
  const snapshot=await sample();
  let bytes,corrupt=true,shared=true;
  const removed=[];
  const request=async(url,options)=>{
    const path=new URL(url).pathname;
    if(path.endsWith('/folder'))return Response.json({mimeType:'application/vnd.google-apps.folder',
      trashed:false,permissions:shared?[]:[{role:'owner',type:'user'}]});
    if(path.startsWith('/upload/')){
      assert.ok(!options.body.includes('Fictional'));
      const start=options.body.indexOf('age-encryption.org/v1');
      bytes=options.body.subarray(start,options.body.lastIndexOf('\r\n--'));
      return Response.json({id:'new',createdTime:time});
    }
    if(path.endsWith('/new'))return new Response(corrupt?Buffer.alloc(1):bytes);
    if(options.method==='PATCH'){
      removed.push(path);
      assert.deepEqual(JSON.parse(options.body),{trashed:true});
      return Response.json({});
    }
    const file={id:'old',name:'val-care-'+randomUUID()+'.age',parents:['folder'],
      appProperties:{archive:'val-care-age-'+publicKey},createdTime:'2026-11-01T00:00:00Z'};
    return Response.json({files:[file,{...file,id:'rotated',appProperties:{archive:'val-care-age-other'}},
      {...file,id:'legacy',appProperties:{archive:'val-care-v2'}},{...file,id:'recent',createdTime:time},
      {...file,id:'elsewhere',parents:['other']},{...file,id:'unmarked',appProperties:{}}]});
  };
  const run=()=>uploadSnapshot(snapshot,{publicKey,folder:'folder',token:'fictional',request});
  await assert.rejects(run(),/Private folder/);
  shared=false;
  await assert.rejects(run(),/mismatch/);
  assert.deepEqual(removed,[]);
  corrupt=false;
  assert.equal((await run()).pruned,1);
  assert.deepEqual(await openArchive(bytes,privateFile),snapshot);
  assert.deepEqual(removed,['/drive/v3/files/old']);
});
