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

test('phone upload matches build and uses quota project only for administrative calls',async()=>{
  const {runInNewContext}=await import('node:vm');
  const {worker}=await candidate(JSON.parse(await readFile('ops/live/web.local.json')));
  assert.equal(await readFile('ops/live/Invites.gs','utf8'),worker);
  let count=0;
  runInNewContext(worker+`\nprocessInvite=(root,job,db,lookup,create)=>{lookup('test');create('test@example.invalid')};pollInvites();`,{
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='CARE_WEB_KEY'?'key':null}),
      getUserProperties:()=>({getProperty:k=>k==='CARE_V2_PASSWORD'?'private':null})},
    Utilities:{getUuid:()=>'mock'},ScriptApp:{getOAuthToken:()=>'admin'},
    UrlFetchApp:{fetch(url,opts){
      count++;
      const admin=url.endsWith('/accounts')||url.endsWith('/accounts:lookup');
      assert.equal(opts.headers['x-goog-user-project'],admin?'care-records-live':undefined);
      let data={};
      if(admin){
        assert.equal(opts.headers.Authorization,'Bearer admin');
        data={users:[{}],localId:'test'};
      }else if(url.includes('signInWithPassword')){
        assert.equal(JSON.parse(opts.payload).password,'private');
        data={localId:'care-invite-worker-v2',idToken:'worker'};
      }else{
        assert.equal(opts.headers.Authorization,'Bearer worker');
        if(url.includes('inviteRequests'))data={documents:[{}]};
      }
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(data)};
    }},console:{warn:()=>{throw Error('request failed')}}
  });
  assert.equal(count,5);
});

test('timer reports only a fixed stage and HTTP code and never retries stale or claimed invitations',async()=>{
  const {runInNewContext}=await import('node:vm');
  const worker=await readFile('ops/live/Invites.gs','utf8');
  const str=stringValue=>({stringValue});
  const now=Date.now(),uid='sample',login={integerValue:String(Math.floor(now/1000))};
  const fields={login,actor:str(uid),name:str('Private'),email:str('private@example.invalid'),
    role:str('Administrator'),createdAt:{timestampValue:new Date(now).toISOString()},factorId:str('fixture')};
  const job={name:'projects/care-records-live/databases/(default)/documents/inviteRequests/'+uid,updateTime:'version',fields};
  let jobs=[job],lookups=0;
  const reports=[];
  const poll=runInNewContext(worker+'\npollInvites',{
    PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'key',setProperty:(...a)=>reports.push(a)}),
      getUserProperties:()=>({getProperty:()=> 'password'})},
    ScriptApp:{getOAuthToken:()=> 'mock'},
    UrlFetchApp:{fetch(url){
      const reply=(body,status=200)=>({getResponseCode:()=>status,getContentText:()=>JSON.stringify(body)});
      if(url.includes('signInWithPassword'))return reply({localId:'care-invite-worker-v2',idToken:'worker'});
      if(url.includes('/activationRequests?'))return reply({});
      if(url.includes('/inviteRequests?'))return reply({documents:jobs});
      if(url.endsWith('accounts:lookup')){lookups++;return reply({error:'private@example.invalid'},403)}
      throw Error('Unexpected call');
    }}
  });
  assert.throws(poll,/^Error: Invitation failed at SENDER LOOKUP HTTP 403$/);
  jobs=[{...job,fields:{...fields,login:{integerValue:'1'}}},{...job,fields:{...fields,state:str('claimed')}}];
  poll();
  assert.equal(lookups,1);
  assert.deepEqual(reports,[['INVITE_CHECK','SENDER LOOKUP HTTP 403']]);
});

test('profile failures report a specific safe label before writes or mail',async()=>{
  const {runInNewContext}=await import('node:vm');
  const invite=runInNewContext(await readFile('ops/live/Invites.gs','utf8')+'\nprocessInvite');
  const str=stringValue=>({stringValue}),yes={booleanValue:true};
  const email='admin@example.invalid',root='fixture',uid='sender';
  const profile={active:yes,role:str('Administrator'),email:str(email)};
  const grant={...profile,fullLog:yes,uid:str(uid),factorId:str('factor'),revokedAt:{timestampValue:new Date(0).toISOString()}};
  const lookup=()=>({localId:uid,email,emailVerified:true,mfaInfo:[{totpInfo:{},mfaEnrollmentId:'factor'}]});
  for(const [expected,patch,age] of [
    ['ACCESS EMAIL',{email:str('different')},0],
    ['ACCESS TIMESTAMP',{revokedAt:{timestampValue:'invalid'}},0],
    ['SESSION REVOKED',{revokedAt:{timestampValue:new Date().toISOString()}},0],
    ['SESSION EXPIRED',{},610000]
  ]){
    const now=Date.now()-age;
    const fields={actor:str(uid),email:str('other@example.invalid'),name:str('Other'),role:profile.role,
      factorId:grant.factorId,createdAt:{timestampValue:new Date(now).toISOString()},login:{integerValue:String(Math.floor(now/1000))}};
    let label;
    const db=path=>({name:root+path,updateTime:'v',fields:path==='/users/sender'?profile:{...grant,...patch}});
    assert.throws(()=>invite(root,{fields,name:root+'/inviteRequests/sender',updateTime:'v'},db,lookup,
      assert.fail,assert.fail,value=>{label=value}),/Invitation denied/);
    assert.equal(label,expected);
  }
});

test('live shortcut uses the original PNGs and starts on the live dashboard',async t=>{
  const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises');
  const {tmpdir}=await import('node:os');
  const {addHomeScreen}=await import('../ops/live/home-screen.mjs');
  const root=await mkdtemp(tmpdir()+'/care-icon-');
  t.after(()=>rm(root,{recursive:true,force:true}));
  const dir=root+'/public/';
  await mkdir(dir);
  await writeFile(dir+'index.html','<meta name="theme-color" content="#234653">');
  const hosting=await addHomeScreen(root);
  const page=await readFile(dir+'index.html','utf8');
  const manifest=JSON.parse(await readFile(dir+'manifest.webmanifest'));
  assert.equal(manifest.short_name,'Val Care');
  assert.equal(new URL(manifest.start_url,'https://care-records-live.web.app/manifest.webmanifest').href,'https://care-records-live.web.app/');
  assert.ok(page.includes('href="/manifest.webmanifest"'));
  for(const n of [48,180,192,512]){
    const path='icons/val-'+n+'.png';
    assert.ok(page.includes('/'+path)||manifest.icons.some(i=>i.src===path));
    const bytes=await readFile(dir+path);
    assert.deepEqual(bytes,await readFile(path));
    assert.equal(bytes.readUInt32BE(16),n);
    assert.equal(bytes.readUInt32BE(20),n);
  }
  assert.ok(hosting.headers[0].headers.some(h=>h.value.includes("manifest-src 'self'")));
});
