// Run in the owner's Cloud Shell. No writes and no record contents in output.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';

const project='care-records-live', root='projects/'+project;
const db=root+'/databases/(default)';
const auth='https://identitytoolkit.googleapis.com/';
const rules='https://firebaserules.googleapis.com/v1/';
const data='https://firestore.googleapis.com/v1/'+db;
const clean=s=>s.replace(/\/\/[^\n]*/g,'').replace(/\s+/g,'');
const closed=clean("rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if false; } } }");
export async function check(selected,get){
  if(selected!==project)throw Error();
  const lines=[];
  async function inspect(label,fn){
    try{lines.push(label+' '+(await fn()?'OK':'REVIEW'))}
    catch{lines.push(label+' UNKNOWN')}
  }
  await inspect('Billing unlinked',async()=>{
    const b=await get('https://cloudbilling.googleapis.com/v1/'+root+'/billingInfo');
    return b.name===root+'/billingInfo'&&!b.billingAccountName&&b.billingEnabled!==true;
  });
  await inspect('London database',async()=>{
    const d=await get(data);
    return d.name===db&&d.type==='FIRESTORE_NATIVE'&&d.locationId==='europe-west2';
  });
  await inspect('Records locked',async()=>{
    const r=await get(rules+root+'/releases/cloud.firestore');
    if(!r.rulesetName?.startsWith(root+'/rulesets/')||!/^[-a-zA-Z0-9]+$/.test(r.rulesetName.slice((root+'/rulesets/').length)))return false;
    const files=(await get(rules+r.rulesetName)).source.files;
    return files.length===1&&clean(files[0].content)===closed;
  });
  await inspect('Password and authenticator',async()=>{
    const c=await get(auth+'v2/'+root+'/config?fields=subtype,mfa,signIn(email)');
    return c.subtype==='IDENTITY_PLATFORM'&&c.signIn?.email?.enabled===true&&
      !c.mfa?.enabledProviders?.length&&c.mfa?.providerConfigs?.some(p=>p.state==='ENABLED'&&p.totpProviderConfig!=null);
  });
  await inspect('Verified administrator',async()=>{
    const accounts=await get(auth+'v1/'+root+'/accounts:batchGet?maxResults=10&fields=users(localId,email,emailVerified,disabled,mfaInfo(totpInfo)),nextPageToken');
    const profiles=await get(data+'/documents/users?pageSize=10');
    if(accounts.nextPageToken||profiles.nextPageToken)return false;
    const admins=profiles.documents?.filter(d=>d.fields?.role?.stringValue==='Administrator'&&d.fields.active?.booleanValue===true);
    if(admins?.length!==1)return false;
    const a=admins[0],u=accounts.users?.find(u=>a.name===db+'/documents/users/'+u.localId);
    return !!u?.email&&u.email===a.fields.email?.stringValue&&u.emailVerified===true&&!u.disabled&&
      u.mfaInfo?.length===1&&u.mfaInfo[0].totpInfo!=null;
  });
  for(const [label,path] of [['Access grants','access'],['Scheduled doses','marSchedules'],['As-needed prescriptions','prnPrescriptions']]){
    try{
      const result=await get(data+'/documents/'+path+'?pageSize=1&mask.fieldPaths=preflightUnusedField');
      lines.push(label+(result.documents?.length?' PRESENT':result.nextPageToken?' UNKNOWN':' EMPTY'));
    }catch{lines.push(label+' UNKNOWN')}
  }
  return lines.join('\n');
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const cloud=(...args)=>execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  try{
    const selected=cloud('config','get-value','project');
    if(selected!==project)throw Error();
    const token=cloud('auth','print-access-token');
    console.log(await check(selected,async url=>{
      const res=await fetch(url,{method:'GET',redirect:'error',signal:AbortSignal.timeout(12000),
        headers:{Authorization:'Bearer '+token,'x-goog-user-project':project}});
      if(!res.ok)throw Error();
      return res.json();
    }));
  }catch{console.error('Check the Cloud Shell connection and selected project.');process.exitCode=1}
}
