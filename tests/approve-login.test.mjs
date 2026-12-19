import {approve} from '../ops/live/approve-login.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
const project='care-records-live',name='projects/'+project+'/databases/(default)';
const uid='a'.repeat(28),email='fictional@example.invalid';
const existing={name:name+'/documents/users/'+uid,updateTime:'2026-01-01T00:00:00Z',
 fields:{active:{booleanValue:true},role:{stringValue:'Administrator'},email:{stringValue:email},name:{stringValue:'Administrator'}}};
async function exercise({apply=true,role='Carer',profile,granted=false,answer='APPROVE',user={}}={}){
 const replies=[{name,type:'FIRESTORE_NATIVE',locationId:'europe-west2'},
  {users:[{localId:uid,email,emailVerified:true,mfaInfo:[{totpInfo:{},mfaEnrollmentId:'factor'}],...user}]},
  {documents:profile?[profile]:[]},{documents:granted?[{name:name+'/documents/access/'+uid}]:[]}];
 const answers=[email,email,role,...(profile?[]:['Practice']),answer];
 let sent;
 const msg=await approve(project,apply,()=>answers.shift(),async(url,body)=>{
   if(!body)return replies.shift();
   assert.equal(url,'https://firestore.googleapis.com/v1/'+name+'/documents:commit');
   sent=body.writes;
   return {writeResults:[{},{},{}]};
 });
 assert.ok(!msg.includes(email));
 return sent;
}
test('no grants for unverified, conflicting, duplicate or cancelled approvals',async()=>{
 await assert.rejects(approve('other',true));
 for(const options of [{apply:false},{profile:existing},{granted:true},{answer:'no'},{user:{disabled:true}},
  {user:{emailVerified:false}},{user:{mfaInfo:[]}},{user:{mfaInfo:[{phoneInfo:'example'}]}}])
   assert.equal(await exercise(options),undefined);
});
test('atomic role approval preserves prior profile and forces a fresh login',async()=>{
 for(const role of ['Administrator','Care Manager','Carer','Family']){
  const writes=await exercise({role,profile:role==='Administrator'?existing:null});
  if(role==='Administrator'){
    assert.equal(writes[0].update.name,existing.name);
    assert.equal(writes[0].currentDocument.updateTime,existing.updateTime);
    assert.deepEqual(writes[0].updateMask.fieldPaths,['name']);
  }
  else assert.equal(writes[0].currentDocument.exists,false);
  const grant=writes[2];
  assert.equal(grant.currentDocument.exists,false);
  assert.equal(grant.update.fields.role.stringValue,role);
  assert.equal(grant.update.fields.factorId.stringValue,'factor');
  assert.equal(grant.updateTransforms[0].fieldPath,'revokedAt');
 }
});

test('owner shortcut only approves an existing self-created administrator matching Cloud Shell',async()=>{
 for(const mode of ['missing','wrong','cancel','ok']){
  const profile={...existing,fields:{...existing.fields,createdBy:{stringValue:mode==='wrong'?'another':uid}}};
  const replies=[{name,type:'FIRESTORE_NATIVE',locationId:'europe-west2'},
   {users:[{localId:uid,email,emailVerified:true,mfaInfo:[{totpInfo:{},mfaEnrollmentId:'example'}]}]},
   {documents:mode==='missing'?[]:[profile]},{}];
  let prompts=0,writes=0;
  await approve(project,true,q=>{prompts++;assert.match(q,/Type YES/);return mode==='cancel'?'no':'Yes '},
   async(url,body)=>{
    if(!body)return replies.shift();
    writes++;
    assert.equal(body.writes[2].update.fields.role.stringValue,'Administrator');
    return {writeResults:[{},{},{}]};
   },email);
  assert.equal(prompts,['cancel','ok'].includes(mode)?1:0);
  assert.equal(writes,mode==='ok'?1:0);
 }
});
