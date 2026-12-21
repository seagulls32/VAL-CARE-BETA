import {backupRecipient} from './backup-age.mjs';
import {collectSnapshot} from './backup-snapshot.mjs';
import {uploadSnapshot} from './drive.mjs';
import {reader} from './recovery.mjs';
import {driveToken} from './run-backup.mjs';

// Extract an ID locally. Never follow a link supplied in the environment.
function folderId(value){
  const input=value?.trim()??'';
  if(/^[-\w]+$/.test(input))return input;
  return /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([-\w]+)\/?(?:[?#]\S*)?$/.exec(input)?.[1];
}

export async function actionsBackup(env,request=fetch){
  const rehearsal=env.GITHUB_EVENT_NAME==='workflow_dispatch';
  if(env.GITHUB_REPOSITORY_ID!=='1490368817'||env.GITHUB_REF!=='refs/heads/main'||
    env.GITHUB_RUN_ATTEMPT!=='1'||(rehearsal?env.GITHUB_ACTOR_ID!=='362462608':
      env.GITHUB_EVENT_NAME!=='schedule'||env.ENABLE_DAILY!=='yes'))throw Error();
  const folder=folderId(env.LIVE_FOLDER);
  const previous=folderId(env.DRIVE_FOLDER);
  const {recipient:publicKey}=backupRecipient(env.LIVE_RECIPIENT);
  if(!folder||!previous||folder===previous||
    publicKey===backupRecipient(env.BACKUP_AGE_RECIPIENT).recipient)throw Error();
  const bearer=env.FIRESTORE_TOKEN;
  if(rehearsal?!!bearer:(!bearer||bearer==='owner'))throw Error();
  const token=await driveToken(env.DRIVE_CREDENTIALS,request);
  const base='https://firestore.googleapis.com/v1/projects/care-records-live/databases/(default)/documents';
  const read=rehearsal?async({collection})=>({documents:[{
    name:'projects/demo/databases/(default)/documents/'+collection+'/example',
    fields:{label:{stringValue:'FICTIONAL RECOVERY TEST'}}
  }]}):reader(base,bearer,request);
  const snapshot=await collectSnapshot(read,new Date(Date.now()-10000).toISOString());
  if(!snapshot.collections.users.length)throw Error();
  await uploadSnapshot(snapshot,{folder,token,publicKey,request,rehearsal});
}
