// Cloud Shell only. No Firestore writes, role assignment or record access.
import {execFileSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';

const project='care-records-live';
const endpoint='https://identitytoolkit.googleapis.com/v1/projects/'+project+'/accounts';

export async function pendingLogin(selected,ask,post,send){
  if(selected!==project||typeof send!=='function')throw Error();
  const email=(await ask('New user email: ')).trim().toLowerCase();
  if(email.length>254||!/^\S+@[^@\s]+\.[^@\s]+$/.test(email)||email.split('@').length!==2)throw Error();
  if((await ask('Repeat the email: ')).trim().toLowerCase()!==email)throw Error();
  if(await ask('Create a login and request a password setup email? Records stay closed. Type CREATE to continue: ')!=='CREATE')
    return 'Cancelled. Nothing changed.';
  const response=await post(endpoint,{
    email,emailVerified:false,password:randomBytes(32).toString('base64url')+'Aa1!'
  });
  if(response.status===400&&(await response.json()).error?.message==='EMAIL_EXISTS')
    return 'Login already exists. No changes made.';
  if(!response.ok||!(await response.json()).localId)throw Error();
  try{
    const mail=await send({requestType:'PASSWORD_RESET',email});
    if(!mail.ok)throw Error();
    return 'Login created. Password setup email requested. No record access granted.';
  }catch{
    return 'Login created. Email request unconfirmed. Check the inbox and use resend if needed. Do not recreate the account.';
  }
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const ui=createInterface({input:process.stdin,output:process.stdout});
  const cloud=(...args)=>execFileSync('gcloud',args,{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();
  try{
    if(!process.stdin.isTTY||process.argv.length!==2)throw Error();
    const selected=cloud('config','get-value','project');
    if(selected!==project)throw Error();
    const config=await fetch('https://care-records-live.web.app/__/firebase/init.json',
      {redirect:'error',signal:AbortSignal.timeout(15000)});
    if(!config.ok)throw Error();
    const {apiKey,projectId}=await config.json();
    if(projectId!==project||createHash('sha256').update(apiKey).digest('hex')!==
      'cc62e6e57f630f3bda82e1bfb4f9f057ae96c8ac58d867e2326f220c637f2c70')throw Error();
    console.log(await pendingLogin(selected,q=>ui.question(q),
      (url,body)=>fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
        headers:{'Content-Type':'application/json','x-goog-user-project':project,
          Authorization:'Bearer '+cloud('auth','print-access-token')},body:JSON.stringify(body)}),
      body=>fetch('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key='+encodeURIComponent(apiKey),
        {method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
          headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})));
  }catch{
    console.error('Creation unconfirmed. Check the project and Authentication users before retrying.');
    process.exitCode=1;
  }finally{ui.close()}
}
