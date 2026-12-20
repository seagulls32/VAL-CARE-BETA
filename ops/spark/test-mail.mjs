// One beta Auth login only. Never write Firestore or reset a pre-existing user.
import {execFileSync} from 'node:child_process';
import {randomBytes,createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

const project='val-care-beta',api='https://identitytoolkit.googleapis.com/v1/';
export async function testMail(email,request,token){
  if(!/^[a-z0-9.]+\+caretest@gmail\.com$/.test(email))throw Error();
  const config=await request('https://val-care-beta.web.app/__/firebase/init.json');
  if(!config.ok)throw Error();
  const {projectId,apiKey}=await config.json();
  if(projectId!==project||createHash('sha256').update(apiKey).digest('hex')!==
    '1ead5ed338a2103ec8efc3bd4b9e245edcd5be4d36f513945312d6e14bfa1aba')throw Error();
  const result=await request(api+'projects/'+project+'/accounts',{
    method:'POST',headers:{Authorization:'Bearer '+token(),'x-goog-user-project':project,'Content-Type':'application/json'},
    body:JSON.stringify({email,emailVerified:false,password:randomBytes(32).toString('hex')+'Aa1!'})
  });
  const data=await result.json();
  if(result.status===400&&data.error?.message==='EMAIL_EXISTS')return 'Already registered. No email sent.';
  if(!result.ok||!data.localId)throw Error();
  try{
    const mail=await request(api+'accounts:sendOobCode?key='+encodeURIComponent(apiKey),{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({email,requestType:'PASSWORD_RESET'})
    });
    if(mail.ok)return 'Beta setup email requested.';
  }catch{}
  return 'Beta login created. Email unconfirmed. Do not repeat.';
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    console.log(await testMail(process.argv[2],(url,options)=>fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(15000)}),
      ()=>execFileSync('gcloud',['auth','print-access-token'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim()));
  }catch{console.error('Beta test unconfirmed. Do not repeat.');process.exitCode=1}
}
