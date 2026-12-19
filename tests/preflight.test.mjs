import {check} from '../ops/live/preflight.mjs';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import assert from 'node:assert/strict';
const project='care-records-live',root='projects/'+project,db=root+'/databases/(default)';
test('preflight checks isolated live state without exposing user data',async()=>{
 const email='private@example.invalid';
 const replies=[
  {name:root+'/billingInfo',billingEnabled:false},
  {name:db,type:'FIRESTORE_NATIVE',locationId:'europe-west2'},
  {rulesetName:root+'/rulesets/123'},
  {source:{files:[{content:await readFile('ops/live/firestore.rules','utf8')}]}},
  {subtype:'IDENTITY_PLATFORM',signIn:{email:{enabled:true}},mfa:{providerConfigs:[{state:'ENABLED',totpProviderConfig:{}}]}},
  {users:[{email,emailVerified:true,localId:'private',mfaInfo:[{totpInfo:{}}]}]},
  {documents:[{name:db+'/documents/users/private',fields:{email:{stringValue:email},role:{stringValue:'Administrator'},active:{booleanValue:true}}}]},
  {},{documents:[{name:'private'}]},{}
 ];
 const get=async()=>replies.shift();
 await assert.rejects(check('wrong',get));
 const result=await check(project,get);
 assert.equal(result.match(/ OK/g)?.length,5);
 assert.match(result,/Scheduled doses PRESENT/);
 assert.doesNotMatch(result,/private/);
});
test('rejects open rules and redacts failures',async()=>{
 const result=await check(project,async url=>{
  if(url.includes('/releases/'))return {rulesetName:root+'/rulesets/123'};
  if(url.includes('/rulesets/'))return {source:{files:[{content:'allow read: if true;'}]}};
  throw Error('private');
 });
 assert.match(result,/Records locked REVIEW/);
 assert.match(result,/Verified administrator UNKNOWN/);
 assert.doesNotMatch(result,/private| OK/);
});
