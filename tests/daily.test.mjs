import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {generateIdentity,identityToRecipient} from 'age-encryption';
import {runBackup} from '../scripts/run-backup.mjs';
import {openArchive} from '../scripts/backup-age.mjs';
import {collections} from '../scripts/backup-snapshot.mjs';

test('daily backup with fictional credentials and simulated Google APIs recovers the uploaded snapshot',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'fictional-backup-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const identity=await generateIdentity();
  const env={BACKUP_PROJECT:'demo-fictional',DRIVE_FOLDER:'private',DRIVE_SECRET_FILE:join(dir,'fixture.json'),
    BACKUP_AGE_RECIPIENT:await identityToRecipient(identity)};
  await writeFile(env.DRIVE_SECRET_FILE,JSON.stringify({client_id:'demo',client_secret:'fake',refresh_token:'fixture'}));
  let scope='https://www.googleapis.com/auth/drive',archive,verified=false;
  const times=new Set();
  const request=async(url,options)=>{
    const u=new URL(url);
    assert.equal(options.redirect,'error');
    if(url==='https://oauth2.googleapis.com/token'){
      assert.equal(options.body.get('refresh_token'),'fixture');
      return Response.json({access_token:'drive',scope});
    }
    if(u.hostname==='firestore.googleapis.com'){
      assert.equal(options.headers.Authorization,'Bearer firestore');
      assert.ok(u.pathname.startsWith('/v1/projects/demo-fictional/databases/(default)/documents/'));
      times.add(u.searchParams.get('readTime'));
      return Response.json({documents:[{name:u.pathname.slice(4)+'/fictional',fields:{label:{stringValue:'Synthetic record'}}}]});
    }
    assert.equal(u.hostname,'www.googleapis.com');
    assert.equal(options.headers.Authorization,'Bearer drive');
    if(u.pathname==='/drive/v3/files/private')return Response.json({mimeType:'application/vnd.google-apps.folder',
      trashed:false,permissions:[{role:'owner',type:'user'}]});
    if(u.pathname==='/upload/drive/v3/files'){
      assert.equal(options.method,'POST');
      assert.ok(!options.body.includes('Synthetic record'));
      const boundary=options.headers['Content-Type'].split('boundary=')[1];
      const parts=options.body.toString('latin1').split('--'+boundary);
      assert.deepEqual(JSON.parse(parts[1].split('\r\n\r\n')[1]).parents,['private']);
      archive=Buffer.from(parts[2].slice(parts[2].indexOf('\r\n\r\n')+4,-2),'latin1');
      return Response.json({id:'uploaded',createdTime:new Date().toISOString()});
    }
    if(u.pathname==='/drive/v3/files/uploaded' && u.search==='?alt=media'){
      verified=true;
      return new Response(archive);
    }
    assert.equal(u.pathname,'/drive/v3/files');
    assert.ok(verified);
    return Response.json({files:[]});
  };
  const run=()=>runBackup(env,async()=>({access_token:'firestore'}),request);
  await assert.rejects(run());
  assert.equal(times.size,0);
  scope='https://www.googleapis.com/auth/drive.file';
  await run();
  assert.ok(verified);
  const snapshot=await openArchive(archive,Buffer.from(identity));
  assert.deepEqual([...times],[snapshot.readTime]);
  assert.equal(snapshot.version,2);
  for(const path of [...collections,'marChanges/fictional/history','prnPrescriptions/fictional/history']){
    assert.equal(snapshot.collections[path][0].path,path+'/fictional');
    assert.equal(snapshot.collections[path][0].fields.label.stringValue,'Synthetic record');
  }
});
