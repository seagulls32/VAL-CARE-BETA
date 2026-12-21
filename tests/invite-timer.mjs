import {rules as invitationRules} from '../ops/live/invitations-only.mjs';
import {before,after} from 'node:test';
import {initializeTestEnvironment} from '@firebase/rules-unit-testing';
import {initializeApp,deleteApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {rehearsalRules,projectId} from '../ops/spark/rehearsal.mjs';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {runInNewContext} from 'node:vm';
const processInvite=runInNewContext(readFileSync('ops/spark/timer/Invites.gs','utf8')+'\nprocessInvite');
const root='projects/demo-spark-care/databases/(default)/documents';
function request(url,body,method=body?'POST':'GET',token='owner'){
  return JSON.parse(execFileSync('curl',['--max-time','5','--noproxy','*','-fs','-X',method,'-H','Authorization: Bearer '+token,
    '-H','Content-Type: application/json',...(body?['--data-binary','@-']:[]),url],{input:body?JSON.stringify(body):'',stdio:['pipe','pipe','ignore']}));
}
const db=(path,data,method)=>request('http://127.0.0.1:8080/v1/'+root+path,data,method);
const auth='http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/';
let env,app,token,settings;
const worker=(path,data)=>request('http://127.0.0.1:8080/v1/'+root+path,data,undefined,token);
before(async()=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
  env=await initializeTestEnvironment({projectId,firestore:{rules:process.env.ONLY_WORKER?invitationRules.replaceAll('care-records-live',projectId).replaceAll('care-invite-worker-v2','practice-invite-worker'):await rehearsalRules()}});
  app=initializeApp({projectId});
  const admin=getAuth(app),uid='practice-invite-worker',email=randomUUID()+'@example.invalid',password=randomUUID()+'Aa1!';
  settings={TEST_WORKER_EMAIL:email,TEST_WORKER_PASSWORD:password,TEST_WEB_KEY:'demo-key'};
  await admin.createUser({uid,email,password});
  const signIn=()=>request(auth+'accounts:signInWithPassword?key=demo-key',{email,password,returnSecureToken:true}).idToken;
  token=signIn();
  assert.throws(()=>worker('/inviteRequests?pageSize=20'));
  await admin.setCustomUserClaims(uid,{invitationWorker:true});
  token=signIn();
});
after(async()=>{await env?.cleanup();if(app)await deleteApp(app)});
test('worker can poll queues but cannot read care data, browse profiles or fabricate access',()=>{
  worker('/inviteRequests?pageSize=20');
  worker('/activationRequests?pageSize=20');
  for(const path of ['sharedCare','marSchedules','marOutcomes','prnPrescriptions','prnEvents','prnEffects','marCorrections','handoverResolutions','users','access','displayNames']){
    db('/'+path+'/boundary',{fields:{practice:{booleanValue:true}}},'PATCH');
    assert.throws(()=>worker('/'+path+'/boundary'));
    assert.throws(()=>worker('/'+path+'?pageSize=20'));
    assert.throws(()=>worker(':commit',{writes:[{update:{name:root+'/'+path+'/fabricated',fields:{active:{booleanValue:true}}}}]}));
  }
});
const str=stringValue=>({stringValue}),yes={booleanValue:true};
test('private invitation timer against local Firestore and Auth',()=>{
  assert.equal(process.env.FIRESTORE_EMULATOR_HOST,'127.0.0.1:8080');
  assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST,'127.0.0.1:9099');
  for(const scenario of ['success','admin','forbidden','withdraw','mailFailure','expired']){
    const uid=randomUUID(),email=uid+'@example.invalid',target=randomUUID()+'@example.invalid';
    const set=(path,fields)=>db('/'+path+'/'+uid,{fields},'PATCH');
    const profile={role:str(scenario==='admin'?'Administrator':'Care Manager'),email:str(email),active:yes};
    set('users',profile);
    set('access',{...profile,uid:str(uid),factorId:str('practice'),fullLog:yes,revokedAt:{timestampValue:new Date(0).toISOString()}});
    const now=Date.now()-(scenario==='expired'?700000:0);
    const job=set('inviteRequests',{actor:str(uid),email:str(target),factorId:str('practice'),name:str('Practice'),
      role:str(['admin','forbidden'].includes(scenario)?'Administrator':'Carer'),createdAt:{timestampValue:new Date(now).toISOString()},
      login:{integerValue:String(Math.floor(now/1000))}});
    const lookup=()=>({localId:uid,email,emailVerified:true,mfaInfo:[{totpInfo:{},mfaEnrollmentId:'practice'}]});
    let id,creates=0,mails=0;
    const run=()=>processInvite(root,job,worker,lookup,address=>{
      creates++;
      id=request(auth+'projects/demo-spark-care/accounts',{email:address,password:randomUUID()+'Aa1!',emailVerified:false}).localId;
      if(scenario==='withdraw')set('users',{...profile,active:{booleanValue:false}});
      return id;
    },address=>{
      mails++;
      if(scenario==='mailFailure')throw Error('offline');
      request(auth+'accounts:sendOobCode?key=demo-key',{requestType:'PASSWORD_RESET',email:address});
    });
    if(['admin','success'].includes(scenario))run();else assert.throws(run);
    assert.throws(run);
    assert.equal(creates,['forbidden','expired'].includes(scenario)?0:1);
    const pending=['success','admin','mailFailure'].includes(scenario);
    assert.equal(mails,pending?1:0);
    if(!id)continue;
    assert.throws(()=>db('/access/'+id));
    if(!pending){assert.throws(()=>db('/users/'+id));continue}
    assert.equal(db('/users/'+id).fields.pending.booleanValue,true);
    if(scenario==='admin')assert.equal(db('/users/'+id).fields.passwordAccess.booleanValue,false);
    if(['admin','success'].includes(scenario)){
      const inbox=request('http://127.0.0.1:9099/emulator/v1/projects/demo-spark-care/oobCodes');
      const mail=inbox.oobCodes.filter(c=>c.email===target&&c.requestType==='PASSWORD_RESET');
      assert.equal(mail.length,1);
      const password=randomUUID()+'Aa1!';
      request(auth+'accounts:resetPassword?key=demo-key',{oobCode:mail[0].oobCode,newPassword:password});
      const login=request(auth+'accounts:signInWithPassword?key=demo-key',{email:target,password,returnSecureToken:true});
      assert.equal(login.localId,id);
      assert.throws(()=>db('/access/'+id));
      assert.equal(db('/inviteReceipts/'+id).fields.state.stringValue,'mailRequested');
      assert.throws(()=>db('/inviteRequests/'+uid));
      db('/inviteRequests/'+uid+'?currentDocument.exists=false',{fields:job.fields},'PATCH');
      assert.throws(run);
      assert.equal(creates,1);
    }else assert.equal(db('/inviteRequests/'+uid).fields.state.stringValue,'mailPending');
  }
});

test('activation checks the current factor and suspension and never overwrites a grant',()=>{
  const activate=runInNewContext(readFileSync('ops/spark/timer/Invites.gs','utf8')+'\nprocessActivation');
  const uid=randomUUID(),email=uid+'@example.invalid',login=Math.floor(Date.now()/1000);
  const user={localId:uid,email,emailVerified:true,mfaInfo:[{totpInfo:{},mfaEnrollmentId:'practice'}]};
  const proof=db('/activationRequests/'+uid,{fields:{login:{integerValue:String(login)},factorId:str('practice')}},'PATCH');
  const profile=active=>db('/users/'+uid,{fields:{active:{booleanValue:active},pending:yes,createdBy:str(randomUUID()),
    email:str(email),role:str('Family'),createdAt:{timestampValue:new Date((login-10)*1000).toISOString()}}},'PATCH');
  const run=(extra={})=>activate(root,proof,worker,()=>({...user,...extra}));
  profile(false);
  assert.throws(()=>run());
  profile(true);
  for(const extra of [{disabled:true},{emailVerified:false},{mfaInfo:[]},{mfaInfo:[...user.mfaInfo,...user.mfaInfo]},
    {mfaInfo:[{totpInfo:{},mfaEnrollmentId:'other'}]}])assert.throws(()=>run(extra));
  assert.throws(()=>db('/access/'+uid));
  run();
  const grant=db('/access/'+uid).fields;
  assert.equal(grant.factorId.stringValue,'practice');
  assert.equal(grant.role.stringValue,'Family');
  assert.ok(Date.parse(grant.revokedAt.timestampValue)>=login*1000);
  assert.equal(db('/users/'+uid).fields.pending.booleanValue,false);
  assert.throws(()=>run());
});

test('timer adapter keeps Google OAuth out of Firestore and refuses unexpected worker identity',()=>{
  let uid='practice-invite-worker',reads=0,lookups=0;
  const poll=runInNewContext(readFileSync('ops/spark/timer/Invites.gs','utf8')+'\npollInvites',{
    PropertiesService:{getScriptProperties:()=>({getProperty:()=> 'practice'})},
    ScriptApp:{getOAuthToken:()=> 'google-test'},
    UrlFetchApp:{fetch(url,options){
      const response=body=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify(body)});
      if(url.includes('signInWithPassword')){
        assert.equal(options.headers.Authorization,undefined);
        return response({localId:uid,idToken:'firebase-test'});
      }
      if(url.endsWith('accounts:lookup')){
        if(options.headers.Authorization==='Bearer google-test')lookups++;
        return response({users:[]});
      }
      assert.ok(url.startsWith('https://firestore.googleapis.com/'));
      assert.equal(options.headers.Authorization,'Bearer firebase-test');
      reads++;
      return response({documents:url.includes('activationRequests')?
        [{name:root+'/activationRequests/sample',updateTime:'fixture',fields:{login:{integerValue:'1'}}}]:[]});
    }}
  });
  poll();
  assert.equal(reads,2);
  assert.equal(lookups,1);
  uid='wrong';
  assert.throws(poll);
  assert.equal(reads,2);
});

test('poll twice through the Apps Script entry point with one fictional password email',async()=>{
  await env.clearFirestore();
  const uid=randomUUID(),email=uid+'@example.invalid',target=randomUUID()+'@example.invalid';
  const profile={role:str('Care Manager'),email:str(email),active:yes};
  const seed=(path,fields)=>db('/'+path+'/'+uid,{fields},'PATCH');
  seed('users',profile);
  seed('access',{...profile,uid:str(uid),factorId:str('fixture'),fullLog:yes,revokedAt:{timestampValue:new Date(0).toISOString()}});
  const now=Date.now();
  seed('inviteRequests',{actor:str(uid),name:str('Practice'),email:str(target),role:str('Carer'),
    createdAt:{timestampValue:new Date(now).toISOString()},login:{integerValue:String(Math.floor(now/1000))},factorId:str('fixture')});
  const warnings=[];
  const poll=runInNewContext(readFileSync('ops/spark/timer/Invites.gs','utf8')+'\npollInvites',{
    console:{warn:m=>warnings.push(m)},Utilities:{getUuid:randomUUID},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>settings[k]})},
    ScriptApp:{getOAuthToken:()=> 'mock-google'},
    UrlFetchApp:{fetch(url,options){
      const {hostname,pathname,search}=new URL(url);
      const body=options.payload?JSON.parse(options.payload):undefined;
      const bearer=options.headers.Authorization;
      let result;
      if(hostname==='firestore.googleapis.com'){
        assert.ok(bearer?.startsWith('Bearer ey'));
        result=request('http://127.0.0.1:8080'+pathname+search,body,undefined,bearer.slice(7));
      }else{
        assert.equal(hostname,'identitytoolkit.googleapis.com');
        if(pathname.startsWith('/v1/projects/')){
          assert.equal(bearer,'Bearer mock-google');
          if(pathname.endsWith('accounts:lookup')){
            assert.equal(body.localId[0],uid);
            result={users:[{localId:uid,email,emailVerified:true,mfaInfo:[{totpInfo:{},mfaEnrollmentId:'fixture'}]}]};
          }else result=request(auth+'projects/'+projectId+'/accounts',body);
        }else{
          assert.equal(bearer,undefined);
          result=request(auth+pathname.slice(4)+search,body,undefined,'');
        }
      }
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(result)};
    }}
  });
  poll();
  poll();
  assert.equal(warnings.length,0);
  const messages=request('http://127.0.0.1:9099/emulator/v1/projects/'+projectId+'/oobCodes').oobCodes;
  assert.equal(messages.filter(m=>m.email===target&&m.requestType==='PASSWORD_RESET').length,1);
  const account=await getAuth(app).getUserByEmail(target);
  assert.equal(db('/users/'+account.uid).fields.pending.booleanValue,true);
  assert.throws(()=>db('/access/'+account.uid));
});

test('password activation requires an eligible profile, verified address and no existing factor',()=>{
  const activate=runInNewContext(readFileSync('ops/spark/timer/Invites.gs','utf8')+'\nprocessActivation');
  for(const role of ['Administrator','Care Manager','Carer','Family']){
    const uid=randomUUID(),email=uid+'@example.invalid',login=Math.floor(Date.now()/1000);
    const proof=db('/activationRequests/'+uid,{fields:{login:{integerValue:String(login)},factorId:str('verified-password')}},'PATCH');
    const seed=flag=>db('/users/'+uid,{fields:{active:yes,pending:yes,createdBy:str(randomUUID()),passwordAccess:{booleanValue:flag},
      email:str(email),role:str(role),createdAt:{timestampValue:new Date((login-10)*1000).toISOString()}}},'PATCH');
    const run=(extra={})=>activate(root,proof,worker,()=>({localId:uid,email,emailVerified:true,...extra}));
    seed(false);
    assert.throws(()=>run());
    seed(true);
    assert.throws(()=>run({emailVerified:false}));
    assert.throws(()=>run({mfaInfo:[{totpInfo:{},mfaEnrollmentId:'bound'}]}));
    if(role==='Administrator'){assert.throws(()=>run());continue}
    run();
    assert.equal(db('/access/'+uid).fields.factorId.stringValue,'verified-password');
  }
});

test('sender versions are checked at both commits without opening a transaction',()=>{
  for(const path of ['users','access'])for(const stage of [1,2]){
    const uid=randomUUID(),email=uid+'@example.invalid',now=Date.now();
    const profile={role:str('Administrator'),email:str(email),active:yes};
    const grant={...profile,uid:str(uid),factorId:str('practice'),fullLog:yes,revokedAt:{timestampValue:new Date(0).toISOString()}};
    const set=(name,fields)=>db('/'+name+'/'+uid,{fields},'PATCH');
    set('users',profile);set('access',grant);
    const job=set('inviteRequests',{actor:str(uid),email:str('test@example.invalid'),factorId:str('practice'),name:str('Practice'),
      role:str('Administrator'),createdAt:{timestampValue:new Date(now).toISOString()},login:{integerValue:String(Math.floor(now/1000))}});
    let commits=0,creates=0,sends=0;
    const client=(url,body)=>{
      if(url===':commit'&&++commits===stage){
        // Even an unrelated edit invalidates the version, while the role stays authorised.
        set(path,{...(path==='users'?profile:grant),revision:str('changed')});
      }
      return worker(url,body);
    };
    const lookup=()=>({localId:uid,email,emailVerified:true,mfaInfo:[{totpInfo:{},mfaEnrollmentId:'practice'}]});
    assert.throws(()=>processInvite(root,job,client,lookup,()=>{creates++;return randomUUID()},()=>sends++));
    assert.equal(commits,stage);
    assert.equal(creates,stage-1);
    assert.equal(sends,0);
    assert.equal(db('/inviteRequests/'+uid).fields.state?.stringValue,stage===1?undefined:'claimed');
  }
});
