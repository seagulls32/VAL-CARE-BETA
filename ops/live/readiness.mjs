// Cloud Shell status only. No API enablement, user changes or project writes.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const project='care-records-live';
const identity='https://identitytoolkit.googleapis.com/';
const yes=value=>value?'yes':'no';
const enabled=value=>['ENABLED','MANDATORY'].includes(value);
export async function report(selected,read){
  if(selected!==project)throw Error('Wrong project. Stopped.');
  const lines=[];
  try{
    const billing=await read('https://cloudbilling.googleapis.com/v1/projects/'+project+'/billingInfo?fields=billingEnabled,billingAccountName,name');
    if(billing.name!=='projects/'+project+'/billingInfo')throw Error();
    lines.push('Billing linked: '+yes(billing.billingEnabled===true||!!billing.billingAccountName));
  }catch{lines.push('Billing linked: unknown');}
  try{
    const config=await read(identity+'v2/projects/'+project+'/config?fields=subtype,mfa');
    lines.push('Auth type: '+(['IDENTITY_PLATFORM','FIREBASE_AUTH'].includes(config.subtype)?config.subtype:'unknown'));
    lines.push('Authenticator app enabled: '+yes(enabled(config.mfa?.state)&&
      config.mfa.providerConfigs?.some(p=>enabled(p.state)&&p.totpProviderConfig!=null)));
  }catch{lines.push('Auth settings: unknown');}
  try{
    const {users,nextPageToken}=await read(identity+'v1/projects/'+project+
      '/accounts:batchGet?maxResults=2&fields=users(emailVerified,disabled,mfaInfo(totpInfo)),nextPageToken');
    if(users?.length!==1||nextPageToken||users[0].disabled){
      lines.push('Expected one enabled account. Check account list.');
    }else{
      lines.push('Email verified: '+yes(users[0].emailVerified===true));
      lines.push('Authenticator app enrolled: '+yes(users[0].mfaInfo?.some(m=>m.totpInfo!=null)));
    }
  }catch{lines.push('Account status: unknown');}
  return lines.join('\n');
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const cloud=(...args)=>execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  try{
    const selected=cloud('config','get-value','project');
    const token=cloud('auth','print-access-token');
    console.log(await report(selected,async url=>{
      const res=await fetch(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{Authorization:'Bearer '+token,'x-goog-user-project':project}});
      if(!res.ok)throw Error();
      return res.json();
    }));
  }catch{console.error('Unable to check. Confirm the active project and Cloud Shell connection.');process.exitCode=1;}
}
