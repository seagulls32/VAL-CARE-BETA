import test from 'node:test';
import assert from 'node:assert/strict';
import {report} from '../ops/live/readiness.mjs';
const project='care-records-live';
test('readiness checks only the selected project and reports limited status',async()=>{
  let count=0;
  const responses=[{name:'projects/'+project+'/billingInfo',billingEnabled:false},
    {subtype:'IDENTITY_PLATFORM',mfa:{state:'ENABLED',providerConfigs:[{state:'ENABLED',totpProviderConfig:{}}]}},
    {users:[{emailVerified:true,mfaInfo:[{totpInfo:{}}]}]}];
  const read=async url=>{
    assert.ok(url.includes('/projects/'+project+'/'));
    assert.doesNotMatch(url,/password|localId|phoneInfo/);
    return responses[count++];
  };
  await assert.rejects(report('val-care-beta',read));
  assert.equal(count,0);
  assert.equal(await report(project,read),[
    'Billing linked: no','Auth type: IDENTITY_PLATFORM','Authenticator app enabled: yes',
    'Email verified: yes','Authenticator app enrolled: yes'].join('\n'));
  assert.equal(count,3);
});
test('errors and ambiguous accounts never expose response details or report success',async()=>{
  const result=await report(project,async url=>{
    if(url.includes('batchGet'))return {users:[{},{}]};
    throw Error('sensitive');
  });
  assert.match(result,/Billing linked: unknown/);
  assert.match(result,/Expected one enabled account/);
  assert.doesNotMatch(result,/sensitive|yes/);
});
