// Manual setup only. No trigger, role assignment, email, or Firestore calls.
function prepareWorker(){
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(1000))throw Error('Setup already running');
  try{
    const key=PropertiesService.getScriptProperties().getProperty('CARE_WEB_KEY');
    if(!key||Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256,key)
      .map(b=>(b&255).toString(16).padStart(2,'0')).join('')!=='cc62e6e57f630f3bda82e1bfb4f9f057ae96c8ac58d867e2326f220c637f2c70')
      throw Error('Check web configuration');
    const api='https://identitytoolkit.googleapis.com/v1/';
    const users='projects/care-records-live/accounts';
    const uid='care-invite-worker-v2';
    const email=uid+'@care-records-live.invalid';
    function post(path,body,stage,admin=true){
      const headers=admin?{Authorization:'Bearer '+ScriptApp.getOAuthToken()}:{};
      let response;
      try{
        response=UrlFetchApp.fetch(api+path,{method:'post',headers,contentType:'application/json',
          payload:JSON.stringify(body),followRedirects:false,muteHttpExceptions:true});
      }catch{throw Error(stage+' unavailable')}
      if(response.getResponseCode()!==200)throw Error(stage+' HTTP '+response.getResponseCode());
      return JSON.parse(response.getContentText());
    }
    const accounts=post(users+':lookup',{localId:['care-invite-worker',uid]},'Account check').users||[];
    if(!accounts.some(a=>a.localId==='care-invite-worker'&&a.disabled===true))
      throw Error('Old worker not confirmed disabled');
    const existing=accounts.find(a=>a.localId===uid);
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
    console.log('REPLACEMENT LOGIN VERIFIED');
  }finally{lock.releaseLock()}
}
