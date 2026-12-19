import test from 'node:test';
import assert from 'node:assert/strict';
import {configure} from '../ops/live/authenticator.mjs';
const project='care-records-live';
const subtype='IDENTITY_PLATFORM';
test('preview, enable TOTP only, check readback and repeat',async()=>{
  let config={subtype,mfa:{state:'DISABLED'}},writes=0;
  const request=async(url,body)=>{
    if(body){
      assert.equal(url,'https://identitytoolkit.googleapis.com/v2/projects/'+project+'/config?updateMask=mfa');
      assert.deepEqual(body,{mfa:{providerConfigs:[{state:'ENABLED',totpProviderConfig:{adjacentIntervals:1}}]}});
      writes++;
      config={subtype,...body};
    }
    return config;
  };
  await configure(project,false,request);
  assert.equal(writes,0);
  await configure(project,true,request);
  await configure(project,true,request);
  assert.equal(writes,1);
});
test('stop on other project, unexpected MFA or failed readback',async()=>{
  let writes=0;
  for(const config of [{subtype:'FIREBASE_AUTH'},{subtype,mfa:{enabledProviders:['PHONE_SMS']}},{subtype,mfa:{state:'MANDATORY'}}]){
    await assert.rejects(configure(project,true,async(_,body)=>{if(body)writes++;return config;}));
  }
  assert.equal(writes,0);
  await assert.rejects(configure('val-care-beta',true,async()=>({subtype})),/Wrong/);
  await assert.rejects(configure(project,true,async()=>({subtype})),/not confirmed/);
});
