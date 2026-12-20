// Owner Cloud Shell only. Restrict the default Firestore database to the invitation worker.
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
const project='care-records-live', root='projects/'+project;
const release=root+'/releases/cloud.firestore';
const api='https://firebaserules.googleapis.com/v1/';
const uid='care-invite-worker-v2';
const closed="rules_version = '2'; service cloud.firestore { match /databases/{database}/documents { match /{document=**} { allow read, write: if false; } } }";
const clean=s=>s.replace(/\/\/[^\n]*/g,'').replace(/\s+/g,'');
export const rules=`rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function worker() {
      return request.auth != null && request.auth.uid == 'care-invite-worker-v2'
        && request.auth.token.aud == 'care-records-live'
        && request.auth.token.invitationWorker == true
        && request.auth.token.firebase.sign_in_provider == 'password'
        && request.auth.token.auth_time * 1000 > request.time.toMillis() - 600000;
    }
    function freshProof(d) {
      return d.login * 1000 <= request.time.toMillis()
        && d.login * 1000 > request.time.toMillis() - 600000;
    }
    function validSender(uid,d) {
      let p = get(/databases/$(database)/documents/users/$(uid)).data;
      let g = get(/databases/$(database)/documents/access/$(uid)).data;
      return d.actor == uid && freshProof(d) && p.active == true && p.email == g.email
        && g.uid == uid && g.fullLog == true && g.factorId == d.factorId && g.role == p.role
        && g.revokedAt.toMillis() < d.login * 1000
        && (p.role == 'Administrator' || (p.role == 'Care Manager' && d.role == 'Carer'));
    }
    match /inviteRequests/{uid} {
      allow list: if worker();
      allow update: if worker() && validSender(uid,resource.data)
        && ((!('state' in resource.data) && request.resource.data.state == 'claimed'
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['state']))
        || (resource.data.state == 'claimed' && request.resource.data.state == 'mailPending'
          && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['state','target'])
          && getAfter(/databases/$(database)/documents/users/$(request.resource.data.target)).data.createdBy == uid));
      allow delete: if worker() && resource.data.state == 'mailPending'
        && getAfter(/databases/$(database)/documents/inviteReceipts/$(resource.data.target)).data.actor == uid;
    }
    match /inviteReceipts/{uid} {
      allow create: if worker() && request.resource.data.keys().hasOnly(['actor','state','requestedAt'])
        && request.resource.data.state == 'mailRequested'
        && get(/databases/$(database)/documents/inviteRequests/$(request.resource.data.actor)).data.target == uid;
    }
    match /activationRequests/{uid} {
      allow list: if worker();
      allow delete: if worker() && getAfter(/databases/$(database)/documents/access/$(uid)).data.factorId == resource.data.factorId;
    }
    match /users/{uid} {
      function invited(p) {
        let job = get(/databases/$(database)/documents/inviteRequests/$(p.createdBy)).data;
        return job.state == 'claimed' && p.email == job.email && p.role == job.role && p.name == job.name
          && p.active == true && p.pending == true && p.createdAt == request.time
          && p.passwordAccess == (p.role in ['Care Manager','Carer','Family'])
          && p.keys().hasOnly(['passwordAccess','email','role','name','active','pending','createdAt','createdBy'])
          && getAfter(/databases/$(database)/documents/inviteRequests/$(p.createdBy)).data.target == uid;
      }
      allow get: if worker() && (exists(/databases/$(database)/documents/inviteRequests/$(uid))
        || exists(/databases/$(database)/documents/activationRequests/$(uid)));
      allow create: if worker() && uid != request.auth.uid && invited(request.resource.data);
      allow update: if worker() && resource.data.pending == true && request.resource.data.pending == false
        && request.resource.data.activatedAt == request.time
        && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['activatedAt','pending'])
        && !exists(/databases/$(database)/documents/access/$(uid))
        && existsAfter(/databases/$(database)/documents/access/$(uid));
    }
    match /displayNames/{uid} {
      allow create: if worker() && !exists(/databases/$(database)/documents/users/$(uid))
        && request.resource.data.keys().hasOnly(['name'])
        && request.resource.data.name == getAfter(/databases/$(database)/documents/users/$(uid)).data.name;
    }
    match /access/{uid} {
      function bound(g) {
        let p = get(/databases/$(database)/documents/users/$(uid)).data;
        let proof = get(/databases/$(database)/documents/activationRequests/$(uid)).data;
        return freshProof(proof)
          && (proof.factorId != 'verified-password' || (p.get('passwordAccess',false) == true
            && p.role in ['Care Manager','Carer','Family'])) && p.createdAt.toMillis() < proof.login * 1000
          && p.active == true && p.pending == true && g.uid == uid && g.email == p.email
          && g.role == p.role && g.factorId == proof.factorId && g.fullLog == true
          && g.revokedAt == request.time && g.keys().hasOnly(['uid','email','role','factorId','fullLog','revokedAt'])
          && !existsAfter(/databases/$(database)/documents/activationRequests/$(uid))
          && getAfter(/databases/$(database)/documents/users/$(uid)).data.pending == false;
      }
      allow get: if worker() && exists(/databases/$(database)/documents/inviteRequests/$(uid));
      allow create: if worker() && uid != request.auth.uid && bound(request.resource.data);
    }
    match /{document=**} { allow read, write: if false; }
  }
}
`;
export async function publish(request){
  function check(ok){if(!ok)throw Error('Unexpected state')}
  function valid(name){check(/^projects\/care-records-live\/rulesets\/[a-zA-Z0-9-]+$/.test(name));return name}
  async function current(){
    const ref=await request(api+release);
    check(ref.name===release);
    const name=valid(ref.rulesetName);
    const files=(await request(api+name)).source.files;
    check(files.length===1);
    return {name,text:clean(files[0].content)};
  }
  const before=await current();
  check(before.text===clean(closed)||before.text===clean(rules));
  const {users}=await request('https://identitytoolkit.googleapis.com/v1/'+root+'/accounts:lookup','POST',
    {localId:[uid,'care-invite-worker']});
  const w=users.find(u=>u.localId===uid);
  check(users.some(u=>u.localId==='care-invite-worker'&&u.disabled===true));
  check(w&&!w.disabled&&w.email===uid+'@care-records-live.invalid'&&Number(w.lastLoginAt)>0);
  const claims=JSON.parse(w.customAttributes);
  check(claims.invitationWorker===true&&Object.keys(claims).length===1);
  if(before.text===clean(rules))return;
  const created=await request(api+root+'/rulesets','POST',{source:{files:[{name:'firestore.rules',content:rules}]}});
  const name=valid(created.name);
  check((await current()).name===before.name);
  await request(api+release,'PATCH',{release:{name:release,rulesetName:name}});
  const after=await current();
  check(after.name===name&&after.text===clean(rules));
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  let step='PROJECT';
  try{
    const cloud=(...args)=>execFileSync('gcloud',args,{encoding:'utf8'}).trim();
    if(cloud('config','get-value','project')!==project)throw Error();
    const token=cloud('auth','print-access-token');
    await publish(async(url,method='GET',body)=>{
      step=url.endsWith(':lookup')?'WORKER':method==='PATCH'?'RELEASE':method==='POST'?'COMPILE':'RULES';
      const res=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'x-goog-user-project':project,
        'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});
      if(!res.ok){step+=' '+res.status;throw Error()}
      return res.json();
    });
    console.log('INVITATION RULES VERIFIED');
  }catch{console.error('CHECK REQUIRED '+step);process.exitCode=1}
}
