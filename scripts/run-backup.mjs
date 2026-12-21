import {readFile} from 'node:fs/promises';
import {collectSnapshot} from './backup-snapshot.mjs';
import {reader} from './recovery.mjs';
import {backupRecipient} from './backup-age.mjs';
import {uploadSnapshot} from './drive.mjs';

export async function runBackup(env,getCredential,request=fetch){
  const {BACKUP_PROJECT,DRIVE_FOLDER,DRIVE_SECRET_FILE,BACKUP_AGE_RECIPIENT}=env;
  if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(BACKUP_PROJECT??''))throw Error();
  const {recipient:publicKey}=backupRecipient(BACKUP_AGE_RECIPIENT);
  const access_token=await driveToken(await readFile(DRIVE_SECRET_FILE,'utf8'),request);
  const base='https://firestore.googleapis.com/v1/projects/'+BACKUP_PROJECT+'/databases/(default)/documents';
  const credential=await getCredential();
  const snapshot=await collectSnapshot(reader(base,credential.access_token,request),new Date(Date.now()-10000).toISOString());
  await uploadSnapshot(snapshot,{folder:DRIVE_FOLDER,publicKey,token:access_token,request});
}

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
