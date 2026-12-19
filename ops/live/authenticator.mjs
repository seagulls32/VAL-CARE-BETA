import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const project='care-records-live';
const endpoint='https://identitytoolkit.googleapis.com/v2/projects/'+project+'/config';
const readUrl=endpoint+'?fields=subtype,mfa';
function inspect(config){
  if(config.subtype!=='IDENTITY_PLATFORM')throw Error('Identity Platform not confirmed.');
  const {state,enabledProviders=[],providerConfigs=[]}=config.mfa??{};
  if(enabledProviders.length||state==='MANDATORY'||providerConfigs.length>1)
    throw Error('Unexpected MFA configuration. Check settings.');
  if(!providerConfigs.length){
    if(state==='ENABLED')throw Error('Check existing MFA settings.');
    return false;
  }
  const provider=providerConfigs[0];
  if(provider.state!=='ENABLED'||!provider.totpProviderConfig)
    throw Error('Unexpected provider configuration.');
  return true;
}
export async function configure(selected,apply,request){
  if(selected!==project)throw Error('Wrong Cloud Shell project.');
  if(!inspect(await request(readUrl))){
    if(apply!==true)return 'Authenticator apps are off. No changes made.';
    await request(endpoint+'?updateMask=mfa',{mfa:{providerConfigs:[
      {state:'ENABLED',totpProviderConfig:{adjacentIntervals:1}}
    ]}});
    if(!inspect(await request(readUrl)))throw Error('Provider not confirmed.');
  }
  return 'Authenticator provider enabled. SMS off. No accounts changed.';
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const cloud=(...args)=>execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  try{
    const selected=cloud('config','get-value','project');
    const token=cloud('auth','print-access-token');
    console.log(await configure(selected,process.argv[2]==='--enable',async(url,body)=>{
      const result=await fetch(url,{
        method:body?'PATCH':'GET',redirect:'error',signal:AbortSignal.timeout(20000),
        headers:{Authorization:'Bearer '+token,'x-goog-user-project':project,'Content-Type':'application/json'},
        body:JSON.stringify(body)
      });
      if(!result.ok)throw Error('Firebase HTTP '+result.status);
      return result.json().catch(()=>{throw Error('Invalid response');});
    }));
  }catch(error){console.error(error.message);process.exitCode=1;}
}
