import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createHash,randomUUID} from 'node:crypto';
const code=readFileSync('ops/live/Prepare.gs','utf8');
const key=JSON.parse(readFileSync('ops/live/web.local.json')).apiKey;
function fixture(disabled=true,deny=false){
  const users=[{localId:'care-invite-worker',disabled}],store=new Map(),logs=[];
  const run=()=>runInNewContext(code+'\nprepareWorker()',{
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},
    Utilities:{getUuid:randomUUID,DigestAlgorithm:{},computeDigest:(_,s)=>Array.from(createHash('sha256').update(s).digest())},
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>key,setProperty:(k,v)=>store.set(k,v)}),getUserProperties:()=>({getProperty:k=>store.get(k),setProperty:(k,v)=>store.set(k,v)})},
    ScriptApp:{getOAuthToken:()=>'test'},console:{log:s=>logs.push(s)},
    UrlFetchApp:{fetch(url,opts){
      const body=JSON.parse(opts.payload);
      if(deny)return {getResponseCode:()=>403,getContentText:()=>JSON.stringify({error:{
        message:'hidden',details:[{reason:opts.headers['x-goog-user-project']?'USER_PROJECT_DENIED':'SERVICE_DISABLED'}]}})};
      let result;
      if(url.endsWith(':lookup'))result={users};
      else if(url.endsWith('/accounts')){
        assert.equal(body.customAttributes,undefined);
        users.push(body);result=body;
      }else if(url.includes('signInWithPassword')){
        assert.equal(opts.headers.Authorization,undefined);
        assert.equal(body.password,users[1].password);
        result={localId:users[1].localId,idToken:'mock'};
      }else throw Error('Unexpected network request');
      return {getResponseCode:()=>200,getContentText:()=>JSON.stringify(result)};
    }}
  });
  return {users,logs,run,store};
}
test('refuses active old worker',()=>{
 const f=fixture(false);assert.throws(f.run,/OLD WORKER CHECK/);assert.equal(f.store.has("CARE_V2_PASSWORD"),false);
});
test('private credential, safe retry and no takeover',()=>{
 const f=fixture(); f.run();f.run();
 assert.equal(f.users.length,2);assert.equal(f.users[0].disabled,true);
 assert.equal(f.store.get('CARE_V2_PASSWORD'),f.users[1].password);
 assert.deepEqual(f.logs,Array(2).fill('REPLACEMENT LOGIN VERIFIED'));
 f.store.clear();assert.throws(f.run,/PRIVATE STORAGE/);
});

test('only safe status retained after denied API consumer check',()=>{
 const f=fixture(true,true);
 assert.throws(f.run,/USER_PROJECT_DENIED/);
 assert.deepEqual(f.logs,['Account check 403 USER_PROJECT_DENIED PROJECT']);
 assert.equal(f.store.get('SETUP_RESULT'),f.logs[0]);
 assert.equal(f.users.length,1);
});
