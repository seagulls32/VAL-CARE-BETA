import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {collectSnapshot,collections} from '../scripts/backup-snapshot.mjs';
import {encryptBackup,decryptBackup} from '../scripts/backup-crypto.mjs';
import {restoreDrill} from '../scripts/recovery.mjs';
import {uploadSnapshot} from '../scripts/drive.mjs';

const time='2026-12-12T00:00:00Z';
const key=randomBytes(32);
const sample=()=>collectSnapshot(async({collection})=>({documents:[{
  name:'projects/demo/databases/(default)/documents/'+collection+'/fictional',
  fields:{createdAt:{timestampValue:time},label:{stringValue:'Fictional '+collection},revision:{integerValue:'2'}}
}]}),time);

test('encrypted restore covers all application paths including nested history and refuses overwrite',async()=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  const snapshot=decryptBackup(encryptBackup(await sample(),key),key);
  assert.ok(snapshot.collections['marChanges/fictional/history']);
  assert.ok(snapshot.collections['prnPrescriptions/fictional/history']);
  assert.equal(await restoreDrill(snapshot),collections.length+2);
  await assert.rejects(restoreDrill(snapshot),/empty/);
});

test('Drive requires private folder and verified ciphertext before scoped retention',async()=>{
  const snapshot=await sample();
  let bytes,corrupt=true,shared=true;
  const removed=[];
  const request=async(url,options)=>{
    const path=new URL(url).pathname;
    if(path.endsWith('/folder'))return Response.json({mimeType:'application/vnd.google-apps.folder',
      permissions:shared?[]:[{role:'owner',type:'user'}]});
    if(path.startsWith('/upload/')){
      assert.ok(!options.body.includes('Fictional'));
      const start=options.body.indexOf('VALCARE-BACKUP-1');
      bytes=options.body.subarray(start,options.body.lastIndexOf('\r\n--'));
      return Response.json({id:'new',createdTime:time});
    }
    if(path.endsWith('/new'))return new Response(corrupt?Buffer.alloc(1):bytes);
    if(options.method==='PATCH'){
      removed.push(path);
      assert.deepEqual(JSON.parse(options.body),{trashed:true});
      return Response.json({});
    }
    const file={id:'old',name:'val-care-'+randomUUID()+'.enc',parents:['folder'],
      appProperties:{archive:'val-care-v2'},createdTime:'2026-11-01T00:00:00Z'};
    return Response.json({files:[file,{...file,id:'recent',createdTime:time},
      {...file,id:'elsewhere',parents:['other']},{...file,id:'unmarked',appProperties:{}}]});
  };
  const run=()=>uploadSnapshot(snapshot,{key,folder:'folder',token:'fictional',request});
  await assert.rejects(run(),/Private folder/);
  shared=false;
  await assert.rejects(run(),/mismatch/);
  assert.deepEqual(removed,[]);
  corrupt=false;
  assert.equal((await run()).pruned,1);
  assert.deepEqual(removed,['/drive/v3/files/old']);
});
