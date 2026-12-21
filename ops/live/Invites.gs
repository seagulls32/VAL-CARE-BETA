// Private time trigger only. Restricted invitation account only.
function pollInvites(){
  const project='care-records-live';
  const key=PropertiesService.getScriptProperties().getProperty('CARE_WEB_KEY');
  if(!key)throw Error('Care configuration missing');
  const api='https://identitytoolkit.googleapis.com/v1/';
  const accounts=api+'projects/'+project+'/accounts';
  let stage='REQUEST',failure='';
  function mark(label){stage=label}
  function call(url,data,token){
    if(token!==false&&!token)throw Error('Missing credential');
    const options={followRedirects:false,muteHttpExceptions:true,
      headers:token?{Authorization:'Bearer '+token}:{}};
    if(url===accounts||url===accounts+':lookup')options.headers['x-goog-user-project']=project;
    if(data)Object.assign(options,{method:'post',contentType:'application/json',payload:JSON.stringify(data)});
    const r=UrlFetchApp.fetch(url,options);
    if(r.getResponseCode()!==200){
      const code=r.getResponseCode();
      if(Number.isInteger(code)&&code>=100&&code<600)stage+=' HTTP '+code;
      throw Error('Request failed at '+stage);
    }
    return JSON.parse(r.getContentText());
  }
  const lookup=uid=>call(accounts+':lookup',{localId:[uid]},ScriptApp.getOAuthToken()).users[0];
  const root='projects/'+project+'/databases/(default)/documents';
  const props=PropertiesService.getUserProperties();
  const email='care-invite-worker-v2@care-records-live.invalid',password=props.getProperty('CARE_V2_PASSWORD');
  if(!email||!password)throw Error('Care identity missing');
  mark('WORKER LOGIN');
  const login=call(api+'accounts:signInWithPassword?key='+encodeURIComponent(key),
    {email,password,returnSecureToken:true},false);
  if(login.localId!=='care-invite-worker-v2'||!login.idToken)throw Error('Unexpected worker');
  const db=(path,data)=>call('https://firestore.googleapis.com/v1/'+root+path,data,login.idToken);
  mark('ACTIVATION LIST');
  for(const proof of db('/activationRequests?pageSize=20').documents||[]){
    try{processActivation(root,proof,db,lookup)}
    catch{console.warn('Check activation status privately.')}
  }
  mark('INVITATION LIST');
  const jobs=db('/inviteRequests?pageSize=20');
  for(const job of jobs.documents||[]){
    if(job.fields?.state)continue;
    // Never turn an expired request into a new one. Leave it for owner review.
    const loginMs=Number(job.fields?.login?.integerValue)*1000;
    if(Number.isFinite(loginMs)&&Date.now()-loginMs>=600000)continue;
    mark('REQUEST FORMAT');
    try{
      processInvite(root,job,db,lookup,
        email=>call(accounts,{email,emailVerified:false,password:Utilities.getUuid()+Utilities.getUuid()+'Aa1!'},ScriptApp.getOAuthToken()).localId,
        email=>call(api+'accounts:sendOobCode?key='+encodeURIComponent(key),{requestType:'PASSWORD_RESET',email},false),mark);
    }catch{failure=stage}
  }
  // Keep the last failure through idle polls. Never persist input or exception text.
  if(failure){
    PropertiesService.getScriptProperties().setProperty('INVITE_CHECK',failure);
    throw Error('Invitation failed at '+failure);
  }
}

function processInvite(root,job,db,lookup,create,send,mark=()=>{}){
  const check=ok=>{if(!ok)throw Error('Invitation denied')};
  const uid=job.name.split('/').pop(),f=job.fields;
  const str=stringValue=>({stringValue});
  const email=f.email.stringValue,role=f.role.stringValue,name=f.name.stringValue;
  const login=Number(f.login.integerValue)*1000,created=Date.parse(f.createdAt.timestampValue);
  check(/^[A-Za-z0-9_-]{1,128}$/.test(uid)&&job.name===root+'/inviteRequests/'+uid&&job.updateTime&&
    !f.state&&uid===f.actor.stringValue&&name.trim()&&name.length<=100&&
    email.length<=254&&/^[a-z0-9_+.-]+@[a-z0-9.-]+[.][a-z]+$/.test(email)&&
    login<=created&&created-login<600000);
  function change(version,state,target){
    return {update:{name:job.name,fields:target?{state:str(state),target:str(target)}:{state:str(state)}},updateMask:{fieldPaths:target?['state','target']:['state']},
      currentDocument:{updateTime:version}};
  }
  function commit(body){
    const result=db(':commit',body);
    check(result.writeResults.length===body.writes.length);
    return result.writeResults[0].updateTime;
  }
  function authorised(version,state,extra=[]){
    mark('SENDER LOOKUP');
    const user=lookup(uid),factor=user.mfaInfo?.[0];
    mark('SENDER SIGN-IN');
    check(user.localId===uid&&!user.disabled&&user.emailVerified===true&&user.email.toLowerCase()!==email&&
      (f.factorId.stringValue==='verified-password'? !user.mfaInfo?.length :
        user.mfaInfo?.length===1&&factor.totpInfo&&factor.mfaEnrollmentId&&factor.mfaEnrollmentId===f.factorId.stringValue)&&
      Number(user.validSince||0)*1000<=login);
    // Optimistic commit like the Firestore web SDK. Fail if either sender document changed.
    mark('PROFILE READ');
    const versions=[];
    function read(path){
      const suffix='/'+path+'/'+uid;
      const doc=db(suffix);
      check(doc.name===root+suffix&&doc.updateTime&&doc.fields);
      versions.push({verify:doc.name,currentDocument:{updateTime:doc.updateTime}});
      return doc.fields;
    }
    const p=read('users'),g=read('access');
    // Only fixed labels reach Script Properties. Never include account details.
    mark('PROFILE ROLE');
    const r=p.role.stringValue;
    mark('PROFILE ACTIVE');
    check(p.active.booleanValue===true);
    mark('PROFILE EMAIL');
    check(p.email.stringValue===user.email);
    mark('ACCESS ID');
    check(g.uid.stringValue===uid);
    mark('ACCESS EMAIL');
    check(g.email.stringValue===user.email);
    mark('ACCESS FACTOR');
    check(g.factorId.stringValue===f.factorId.stringValue);
    mark('PASSWORD POLICY');
    check(f.factorId.stringValue!=='verified-password'||(r==='Care Manager'&&p.passwordAccess?.booleanValue===true));
    mark('ACCESS HISTORY');
    check(g.fullLog.booleanValue===true);
    mark('ACCESS ROLE');
    check(g.role.stringValue===r);
    mark('ACCESS TIMESTAMP');
    const revoked=Date.parse(g.revokedAt.timestampValue);
    check(Number.isFinite(revoked));
    mark('SESSION REVOKED');
    check(revoked<login);
    mark('INVITE ROLE');
    check((r==='Administrator'&&['Administrator','Care Manager','Carer','Family'].includes(role))||
        (r==='Care Manager'&&role==='Carer'));
    mark('REQUEST CLOCK');
    check(created<=Date.now());
    mark('SESSION EXPIRED');
    check(Date.now()-login<600000);
    mark(extra.length?'SAVE PROFILE':'CLAIM');
    return commit({writes:[change(version,state,extra[0]?.update.name.split('/').pop()),...extra,...versions]});
  }
  // Claim before external effects. Never replay a claimed or ambiguous job.
  const claimed=authorised(job.updateTime,'claimed');
  check(claimed);
  mark('CREATE LOGIN');
  const id=create(email);
  check(typeof id==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(id)&&id!==uid);
  const add=(path,fields)=>({update:{name:root+'/'+path+'/'+id,fields},currentDocument:{exists:false}});
  const profile=add('users',{name:str(name.trim()),email:str(email),role:str(role),createdBy:str(uid),
    passwordAccess:{booleanValue:role!=='Administrator'},active:{booleanValue:true},pending:{booleanValue:true}});
  profile.updateTransforms=[{fieldPath:'createdAt',setToServerValue:'REQUEST_TIME'}];
  const pending=authorised(claimed,'mailPending',[profile,add('displayNames',{name:str(name.trim())})]);
  check(pending);
  mark('REQUEST EMAIL');
  send(email);
  mark('SAVE RECEIPT');
  commit({writes:[
    add('inviteReceipts',{actor:str(uid),state:str('mailRequested'),requestedAt:f.createdAt}),
    {delete:job.name,currentDocument:{updateTime:pending}}
  ]});
}

// Only strict rules can accept proof of a fresh verified sign-in.
// Bind the grant to that factor and require another login after commit.
function processActivation(root,job,db,lookup){
  const uid=job.name.split('/').pop(),proof=job.fields;
  const check=ok=>{if(!ok)throw Error('Activation denied')};
  const login=Number(proof.login.integerValue)*1000;
  check(/^[A-Za-z0-9_-]{1,128}$/.test(uid)&&job.name===root+'/activationRequests/'+uid&&job.updateTime);
  const user=lookup(uid),factor=user.mfaInfo?.[0];
  const simple=proof.factorId.stringValue==='verified-password';
  check(user.localId===uid&&user.emailVerified===true&&!user.disabled&&
    (simple?!user.mfaInfo?.length:user.mfaInfo?.length===1&&
    factor.totpInfo&&factor.mfaEnrollmentId&&factor.mfaEnrollmentId===proof.factorId.stringValue)&&
    Number(user.validSince||0)*1000<=login);
  const profile=db('/users/'+uid),p=profile.fields;
  check((!simple||(p.passwordAccess?.booleanValue===true&&p.role.stringValue!=='Administrator'))&&profile.updateTime&&p.active.booleanValue===true&&p.pending.booleanValue===true&&
    p.email.stringValue===user.email&&p.createdBy.stringValue&&p.createdBy.stringValue!==uid&&
    ['Administrator','Care Manager','Carer','Family'].includes(p.role.stringValue)&&
    Date.parse(p.createdAt.timestampValue)<login&&login<=Date.now()&&Date.now()-login<600000);
  const timestamp=fieldPath=>({fieldPath,setToServerValue:'REQUEST_TIME'});
  db(':commit',{writes:[
    {delete:job.name,currentDocument:{updateTime:job.updateTime}},
    {update:{name:root+'/users/'+uid,fields:{pending:{booleanValue:false}}},
      updateMask:{fieldPaths:['pending']},currentDocument:{updateTime:profile.updateTime},
      updateTransforms:[timestamp('activatedAt')]},
    {update:{name:root+'/access/'+uid,fields:{uid:{stringValue:uid},role:p.role,email:p.email,
      factorId:proof.factorId,fullLog:{booleanValue:true}}},currentDocument:{exists:false},
      updateTransforms:[timestamp('revokedAt')]}
  ]});
}
