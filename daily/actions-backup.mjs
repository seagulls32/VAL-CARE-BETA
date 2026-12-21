import {backupRecipient} from './backup-age.mjs';
import {collectSnapshot} from './backup-snapshot.mjs';
import {uploadSnapshot} from './drive.mjs';
import {reader} from './reader.mjs';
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
      env.GITHUB_EVENT_NAME!=='schedule'||env.ENABLE_DAILY!=='activate-v1'))throw Error();
  const manual=folderId(env.LIVE_FOLDER);
  const previous=folderId(env.DRIVE_FOLDER);
  const {recipient:publicKey}=backupRecipient(env.LIVE_RECIPIENT);
  if(!manual||!previous||manual===previous||
    publicKey===backupRecipient(env.BACKUP_AGE_RECIPIENT).recipient)throw Error();
  const bearer=env.FIRESTORE_TOKEN;
  if(rehearsal?!!bearer:(!bearer||bearer==='owner'))throw Error();
  const token=await driveToken(env.DRIVE_CREDENTIALS,request);
  // Select only the folder created in the Drive rehearsal, never a same-name folder.
  const params=new URLSearchParams({
    q:"appProperties has { key='valCareDestination' and value='live-v1' }",
    spaces:'drive',pageSize:'2',fields:'nextPageToken,incompleteSearch,files(id,trashed,ownedByMe,mimeType,permissions(type,role),appProperties)'
  });
  const response=await request('https://www.googleapis.com/drive/v3/files?'+params,{
    headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error();
  const listing=await response.json();
  if(listing.incompleteSearch||listing.nextPageToken||!Array.isArray(listing.files)||listing.files.length!==1)throw Error();
  const [target]=listing.files;
  const folder=target.id;
  if(typeof folder!=='string'||!/^[-\w]+$/.test(folder)||folder===manual||folder===previous||
    target.ownedByMe!==true||target.trashed!==false||target.mimeType!=='application/vnd.google-apps.folder'||
    target.appProperties?.valCareDestination!=='live-v1'||target.permissions?.length!==1||
    target.permissions[0].type!=='user'||target.permissions[0].role!=='owner')throw Error();
  const base='https://firestore.googleapis.com/v1/projects/care-records-live/databases/(default)/documents';
  const read=rehearsal?async({collection})=>({documents:[{
    name:'projects/demo/databases/(default)/documents/'+collection+'/example',
    fields:{label:{stringValue:'FICTIONAL RECOVERY TEST'}}
  }]}):reader(base,bearer,request);
  const snapshot=await collectSnapshot(read,new Date(Date.now()-10000).toISOString());
  if(!snapshot.collections.users.length)throw Error();
  await uploadSnapshot(snapshot,{folder,token,publicKey,request,rehearsal});
}
