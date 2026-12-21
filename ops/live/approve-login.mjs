// Owner-run Cloud Shell tool. Default mode is read-only. No changes to Auth or rules.
import {execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';

const project='care-records-live';
const root='projects/'+project+'/databases/(default)';
const base='https://firestore.googleapis.com/v1/'+root;
const lookup='https://identitytoolkit.googleapis.com/v1/projects/'+project+
  '/accounts:batchGet?maxResults=20&fields=users(localId,email,emailVerified,disabled,mfaInfo(totpInfo,mfaEnrollmentId)),nextPageToken';
const roles=['Administrator','Care Manager','Carer','Family'];
const str=stringValue=>({stringValue});
const create=(name,fields,time)=>({
  update:{name:root+'/documents/'+name,fields},currentDocument:{exists:false},
  ...(time?{updateTransforms:[{fieldPath:time,setToServerValue:'REQUEST_TIME'}]}:{})
});
export async function approve(selected,apply,ask,request,ownerEmail=null){
  if(selected!==project||typeof apply!=='boolean')throw Error();
  const owner=ownerEmail!==null;
  const email=(owner?ownerEmail:await ask('Verified login email: ')).trim().toLowerCase();
  if(!email.includes('@')||(!owner&&email!==(await ask('Repeat email: ')).trim().toLowerCase()))
    return 'Check the email. No changes.';
  const role=owner?'Administrator':(await ask('Role (Administrator, Care Manager, Carer or Family): ')).trim();
  if(!roles.includes(role))return 'Unknown role. No changes.';
  const db=await request(base);
  if(db.name!==root||db.locationId!=='europe-west2'||db.type!=='FIRESTORE_NATIVE')throw Error();
  const accounts=await request(lookup);
  if(accounts.nextPageToken)throw Error();
  const matches=accounts.users?.filter(u=>u.email?.toLowerCase()===email);
  if(matches?.length!==1)return 'Expected one matching login. No changes.';
  const user=matches[0],uid=user.localId,factor=user.mfaInfo?.[0];
  if(!/^[a-zA-Z0-9]{28}$/.test(uid)||user.disabled||user.emailVerified!==true||
    user.mfaInfo?.length!==1||!factor.totpInfo||!factor.mfaEnrollmentId)
    return 'Enabled login, verified email and one enrolled authenticator required. No changes.';
  const profiles=await request(base+'/documents/users?pageSize=20');
  if(profiles.nextPageToken)throw Error();
  const existing=profiles.documents?.find(d=>d.name===root+'/documents/users/'+uid);
  if(owner&&(!existing||existing.fields?.createdBy?.stringValue!==uid))
    return 'Original administrator profile not found. No changes.';
  if(existing&&(existing.fields.active?.booleanValue!==true||existing.fields.role?.stringValue!==role||
    existing.fields.email?.stringValue!==user.email||!existing.updateTime))
    return 'Existing account suspended or details differ. No changes.';
  const grants=await request(base+'/documents/access?pageSize=20&mask.fieldPaths=role');
  if(grants.nextPageToken)throw Error();
  if(grants.documents?.some(d=>d.name===root+'/documents/access/'+uid))
    return 'Already provisioned. Existing access unchanged.';
  if(!apply)return 'Verified login eligible for review. No changes.';
  const name=existing?.fields.name?.stringValue??(await ask('Display name: ')).trim();
  if(!name||name.length>100)throw Error();
  const prompt=owner?'Approve the existing Cloud Shell administrator for full care and medication history? Type YES: ':
    'Confirm identity and authority for '+role+' access to ALL care and medication history. Type APPROVE: ';
  if((await ask(prompt)).trim().toUpperCase()!==(owner?'YES':'APPROVE'))
    return 'Cancelled. No changes.';
  const writes=[
    existing?{update:{name:existing.name,fields:{name:str(name)}},updateMask:{fieldPaths:['name']},
      currentDocument:{updateTime:existing.updateTime}}:
      create('users/'+uid,{active:{booleanValue:true},role:str(role),name:str(name),email:str(user.email)},'createdAt'),
    create('displayNames/'+uid,{name:str(name)}),
    create('access/'+uid,{uid:str(uid),role:str(role),email:str(user.email),factorId:str(factor.mfaEnrollmentId),
      fullLog:{booleanValue:true}},'revokedAt')
  ];
  const result=await request(base+'/documents:commit',{writes});
  if(result.writeResults?.length!==writes.length)throw Error();
  return 'Profile and grant confirmed. Fresh sign-in required. Rules unchanged.';
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const ui=createInterface({input:process.stdin,output:process.stdout});
  const cloud=(...args)=>execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  let stage='Cloud Shell',code='';
  try{
    if(!process.stdin.isTTY||process.argv.length>3||!['--approve','--approve-owner',undefined].includes(process.argv[2]))throw Error();
    const token=cloud('auth','print-access-token');
    const account=process.argv[2]==='--approve-owner'?cloud('config','get-value','account'):null;
    console.log(await approve(cloud('config','get-value','project'),!!process.argv[2],q=>ui.question(q),
      async(url,body)=>{
        stage=body?'saving approval':url===base?'database':url===lookup?'login':url.includes('/documents/users')?'profile':'access';
        const res=await fetch(url,{method:body?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(15000),
          headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','x-goog-user-project':project},
          body:JSON.stringify(body)});
        if(!res.ok){code=' HTTP '+res.status;throw Error()}
        return res.json();
      },account));
  }catch{console.error('Stopped during '+stage+code+'. '+(stage==='saving approval'?'Save unconfirmed.':'No changes.'));process.exitCode=1}
  finally{ui.close()}
}
