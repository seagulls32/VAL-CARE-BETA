import {applicationDefault} from 'firebase-admin/app';
import {readFile} from 'node:fs/promises';
import {collectSnapshot} from './backup-snapshot.mjs';
import {reader} from './recovery.mjs';
import {backupRecipient} from './backup-age.mjs';
import {uploadSnapshot} from './drive.mjs';

try{
  const {BACKUP_PROJECT,DRIVE_FOLDER,DRIVE_SECRET_FILE,BACKUP_AGE_RECIPIENT}=process.env;
  if(!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(BACKUP_PROJECT??''))throw Error();
  const {recipient:publicKey}=backupRecipient(BACKUP_AGE_RECIPIENT);
  const {client_id,client_secret,refresh_token}=JSON.parse(await readFile(DRIVE_SECRET_FILE,'utf8'));
  const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',redirect:'error',
    body:new URLSearchParams({client_id,client_secret,refresh_token,grant_type:'refresh_token'})});
  if(!response.ok)throw Error();
  const {access_token,scope}=await response.json();
  if(!access_token||scope!=='https://www.googleapis.com/auth/drive.file')throw Error();
  const base='https://firestore.googleapis.com/v1/projects/'+BACKUP_PROJECT+'/databases/(default)/documents';
  const credential=await applicationDefault().getAccessToken();
  const snapshot=await collectSnapshot(reader(base,credential.access_token),new Date(Date.now()-10000).toISOString());
  await uploadSnapshot(snapshot,{folder:DRIVE_FOLDER,publicKey,token:access_token});
  console.log('Encrypted snapshot verified');
}catch{
  console.error('Val Care backup failed. Check the private backup service.');
  process.exitCode=1;
}
