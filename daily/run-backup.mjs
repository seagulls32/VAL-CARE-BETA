export async function driveToken(json,request){
  const {client_id,client_secret,refresh_token}=JSON.parse(json);
  if(![client_id,client_secret,refresh_token].every(v=>typeof v==='string'&&v.trim()))throw Error();
  const response=await request('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',
    body:new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'})});
  if(!response.ok)throw Error();
  const {access_token,scope}=await response.json();
  if(!access_token||scope!=='https://www.googleapis.com/auth/drive.file')throw Error();
  return access_token;
}
