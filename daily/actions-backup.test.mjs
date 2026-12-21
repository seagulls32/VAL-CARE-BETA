import test from 'node:test';
import assert from 'node:assert/strict';
import {generateIdentity,identityToRecipient} from 'age-encryption';
import {actionsBackup} from './actions-backup.mjs';
import {Decrypter} from 'age-encryption';
function receipt(body){
  return {...JSON.parse(body.toString().split('\r\n')[3]),trashed:false,permissions:[{type:'user',role:'owner'}]};
}
async function openArchive(bytes,key){
  const d=new Decrypter();
  d.addIdentity(key.toString());
  return JSON.parse(await d.decrypt(bytes,'text'));
}

test('manual transfer uses fictional data only, scheduled transfer requires separate key, folder and approval',async()=>{
  const key=await generateIdentity();
  const env={GITHUB_EVENT_NAME:'workflow_dispatch',GITHUB_REPOSITORY_ID:'1490368817',
    GITHUB_REF:'refs/heads/main',GITHUB_RUN_ATTEMPT:'1',GITHUB_ACTOR_ID:'362462608',
    LIVE_FOLDER:'new',DRIVE_FOLDER:'old',LIVE_RECIPIENT:await identityToRecipient(key),
    BACKUP_AGE_RECIPIENT:await identityToRecipient(await generateIdentity()),
    DRIVE_CREDENTIALS:JSON.stringify({client_id:'fake',client_secret:'fake',refresh_token:'fake'})};
  let calls=0,reads=0,lists=0,archive,page={};
  const target={id:'managed',ownedByMe:true,trashed:false,mimeType:'application/vnd.google-apps.folder',
    permissions:[{role:'owner',type:'user'}],appProperties:{valCareDestination:'live-v1'}};
  let listing;
  async function request(url,opt){
    calls++;
    const u=new URL(url);
    if(u.hostname==='oauth2.googleapis.com')return Response.json({access_token:'drive',scope:'https://www.googleapis.com/auth/drive.file'});
    if(u.hostname==='firestore.googleapis.com'){
      reads++;
      assert.equal(opt.headers.Authorization,'Bearer fictional');
      assert.ok(u.pathname.startsWith('/v1/projects/care-records-live/databases/(default)/documents/'));
      return Response.json(u.pathname.endsWith('/users')?page:{});
    }
    assert.equal(opt.headers.Authorization,'Bearer drive');
    if(u.searchParams.get('q')?.includes('valCareDestination'))return Response.json(listing);
    if(u.pathname.endsWith('/managed'))return Response.json({trashed:false,mimeType:'application/vnd.google-apps.folder',permissions:[{role:'owner',type:'user'}]});
    if(u.pathname.startsWith('/upload/')){
      assert.ok(opt.body.includes('"parents":["managed"]'));
      assert.ok(!opt.body.includes('FICTIONAL RECOVERY TEST'));
      archive=opt.body.subarray(opt.body.indexOf('age-encryption.org/v1'),opt.body.lastIndexOf('\r\n--'));
      return Response.json({...receipt(opt.body),id:'saved',createdTime:new Date().toISOString()});
    }
    if(u.pathname.endsWith('/saved'))return new Response(archive);
    lists++;
    return Response.json({files:[]});
  }
  const run=patch=>actionsBackup({...env,...patch},request);
  for(const patch of [{GITHUB_REF:'refs/heads/test'},{LIVE_FOLDER:'old'},
    {LIVE_FOLDER:'https://drive.google.com/drive/folders/old?usp=sharing'},
    {LIVE_FOLDER:'https://drive.google.com.example.org/drive/folders/new'},
    {LIVE_FOLDER:'https://drive.google.com/file/d/new/view'},{LIVE_RECIPIENT:env.BACKUP_AGE_RECIPIENT},
    {GITHUB_EVENT_NAME:'schedule',FIRESTORE_TOKEN:'fictional'},{GITHUB_EVENT_NAME:'schedule',ENABLE_DAILY:'yes',FIRESTORE_TOKEN:'fictional'},{FIRESTORE_TOKEN:'fictional'},{GITHUB_EVENT_NAME:'pull_request'}])
    await assert.rejects(run(patch));
  assert.equal(calls,0);
  for(listing of [{files:[]},{files:[target,target]},{files:[target],nextPageToken:'more'},
    {files:[target],incompleteSearch:true},...[{id:'new'},{id:'old'},{permissions:[]},{trashed:true},
      {ownedByMe:false},{appProperties:{}}].map(p=>({files:[{...target,...p}]}))])
    await assert.rejects(run({GITHUB_EVENT_NAME:'schedule',ENABLE_DAILY:'activate-v1',FIRESTORE_TOKEN:'fictional'}));
  assert.equal(reads,0);
  assert.equal(archive,undefined);
  listing={files:[target]};
  await run({LIVE_FOLDER:'https://drive.google.com/drive/folders/new?usp=drive_link'});
  await run({LIVE_FOLDER:'https://drive.google.com/drive/u/0/folders/new/'});
  assert.equal(reads+lists,0);
  assert.equal((await openArchive(archive,Buffer.from(key))).collections.users[0].fields.label.stringValue,'FICTIONAL RECOVERY TEST');
  const daily={GITHUB_EVENT_NAME:'schedule',ENABLE_DAILY:'activate-v1',FIRESTORE_TOKEN:'fictional'};
  for(page of [{},{error:{}},{documents:null},{nextPageToken:42}])await assert.rejects(run(daily));
  assert.equal(lists,0);
  page={documents:[{name:'projects/care-records-live/databases/(default)/documents/users/example',fields:{}}]};
  await run(daily);
  assert.equal(lists,1);
});

import {uploadSnapshot} from './drive.mjs';
import {randomUUID} from 'node:crypto';
import {collectSnapshot} from './backup-snapshot.mjs';
const identity=await generateIdentity(),publicKey=await identityToRecipient(identity);
const privateFile=Buffer.from(identity),time='2026-12-12T00:00:00Z';
const sample=()=>collectSnapshot(async({collection})=>({documents:[{
  createTime:time,updateTime:time,
  name:'projects/demo/databases/(default)/documents/'+collection+'/fictional',
  fields:{createdAt:{timestampValue:time},label:{stringValue:'Fictional '+collection},revision:{integerValue:'2'}}
}]}),time);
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
      return Response.json({...receipt(options.body),id:'new',createdTime:time});
    }
    if(path.endsWith('/new'))return new Response(corrupt?Buffer.alloc(1):bytes);
    if(options.method==='PATCH'){
      removed.push(path);
      assert.deepEqual(JSON.parse(options.body),{trashed:true});
      return Response.json({});
    }
    const file={id:'old',name:'val-care-'+randomUUID()+'.age',parents:['folder'],
      appProperties:{archive:'val-care-age-'+publicKey},createdTime:'2026-11-01T00:00:00Z'};
    return Response.json({files:[file,{...file,id:'boundary',createdTime:'2026-11-28T00:00:00Z'},{...file,id:'rotated',appProperties:{archive:'val-care-age-other'}},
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
