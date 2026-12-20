// Manual setup only. No trigger, role assignment, email, or Firestore calls.
function prepareWorker(){
  let status='LOCK';
  function report(value){
    console.log(value);
    PropertiesService.getScriptProperties().setProperty('SETUP_RESULT',value);
  }
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))throw Error('Setup already running');
  try{
    status='WEB CONFIGURATION';
    const key=PropertiesService.getScriptProperties().getProperty('CARE_WEB_KEY');
    if(!key||Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,key)
      .map(b=>(b&255).toString(16).padStart(2,'0')).join('')!=='cc62e6e57f630f3bda82e1bfb4f9f057ae96c8ac58d867e2326f220c637f2c70')
      throw Error('Check web configuration');
    const api='https://identitytoolkit.googleapis.com/v1/';
    const users='projects/care-records-live/accounts';
    const uid='care-invite-worker-v2';
    const email=uid+'@care-records-live.invalid';
    let quota=false;
    function post(path,body,stage,admin=true){
      status=stage;
      const headers=admin?{Authorization:'Bearer '+ScriptApp.getOAuthToken()}:{};
      if(admin&&quota)headers['x-goog-user-project']='care-records-live';
      let response;
      try{
        response=UrlFetchApp.fetch(api+path,{method:'post',headers,contentType:'application/json',
          payload:JSON.stringify(body),followRedirects:false,muteHttpExceptions:true});
      }catch{throw Error(stage+' unavailable')}
      if(response.getResponseCode()!==200){
        const http=response.getResponseCode();
        let reason='';
        try{
          const e=JSON.parse(response.getContentText()).error;
          const allowed=['SERVICE_DISABLED','USER_PROJECT_DENIED','ACCESS_TOKEN_SCOPE_INSUFFICIENT',
            'IAM_PERMISSION_DENIED','PERMISSION_DENIED','INVALID_LOGIN_CREDENTIALS','EMAIL_EXISTS',
            'INVALID_PASSWORD','OPERATION_NOT_ALLOWED','INVALID_ARGUMENT','INSUFFICIENT_PERMISSION'];
          reason=allowed.find(r=>e.details?.some(d=>d.reason===r)||e.message===r||e.status===r)||'';
        }catch{}
        // Only retry a read if the default Apps Script API consumer is disabled.
        if(path===users+':lookup'&&!quota&&http===403&&reason==='SERVICE_DISABLED'){
          quota=true;
          return post(path,body,stage,admin);
        }
        status=[stage,http,reason,quota?'PROJECT':'DEFAULT'].join(' ');
        throw Error(status);
      }
      return JSON.parse(response.getContentText());
    }
    const accounts=post(users+':lookup',{localId:['care-invite-worker',uid]},'Account check').users||[];
    status='OLD WORKER CHECK';
    if(!accounts.some(a=>a.localId==='care-invite-worker'&&a.disabled===true))
      throw Error('Old worker not confirmed disabled');
    const existing=accounts.find(a=>a.localId===uid);
    status='PRIVATE STORAGE';
    const props=PropertiesService.getUserProperties();
    let password=props.getProperty('CARE_V2_PASSWORD');
    if(existing){
      if(!password||existing.email!==email||existing.disabled)throw Error('Existing account requires review');
    }else{
      if(!password){
        password=Utilities.getUuid()+Utilities.getUuid()+'Aa1!';
        props.setProperty('CARE_V2_PASSWORD',password);
      }
      const created=post(users,{localId:uid,email,password,emailVerified:false},'Creation');
      if(created.localId!==uid)throw Error('Unexpected login');
    }
    const login=post('accounts:signInWithPassword?key='+encodeURIComponent(key),
      {email,password,returnSecureToken:true},'Verification',false);
    if(login.localId!==uid||!login.idToken)throw Error('Unexpected login');
    report('REPLACEMENT LOGIN VERIFIED'+(quota?' PROJECT':''));
  }catch{
    report(status);
    throw Error(status);
  }finally{lock.releaseLock()}
}
