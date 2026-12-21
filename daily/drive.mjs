import {randomUUID} from 'node:crypto';
import {backupRecipient,sealSnapshot} from './backup-age.mjs';

const root='https://www.googleapis.com';
const files='/drive/v3/files';
export async function uploadSnapshot(snapshot,{folder,token,publicKey,request=fetch,rehearsal=false}){
  if(!/^[a-zA-Z0-9_-]+$/.test(folder)||!token||snapshot.version!==3)throw Error('Invalid backup configuration');
  const {recipient}=backupRecipient(publicKey);
  // A rotated or mistyped recipient must never retire another key's recovery copies.
  const marker=(rehearsal?'fictional-age-':'val-care-age-')+recipient;
  async function call(path,options={}){
    const res=await request(root+path,{...options,redirect:'error',signal:AbortSignal.timeout(90000),
      headers:{Authorization:'Bearer '+token,...options.headers}});
    if(!res.ok)throw Error('Drive request failed');
    return res;
  }
  const info=await (await call(files+'/'+folder+'?fields=mimeType,trashed,permissions(type,role)')).json();
  if(info.trashed!==false||info.mimeType!=='application/vnd.google-apps.folder'||info.permissions?.length!==1||
    info.permissions[0].role!=='owner'||info.permissions[0].type!=='user')throw Error('Private folder required');
  const archive=await sealSnapshot(snapshot,recipient);
  const metadata={name:(rehearsal?'Val-Care-Fictional-':'val-care-')+randomUUID()+'.age',parents:[folder],appProperties:{archive:marker}};
  const boundary=randomUUID();
  const body=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Type: application/json\r\n\r\n'+
    JSON.stringify(metadata)+'\r\n--'+boundary+'\r\nContent-Type: application/octet-stream\r\n\r\n'),
    archive,Buffer.from('\r\n--'+boundary+'--\r\n')]);
  const uploaded=await (await call('/upload'+files+'?uploadType=multipart&fields=id,createdTime,name,parents,appProperties,permissions(type,role),trashed',{
    method:'POST',body,headers:{'Content-Type':'multipart/related; boundary='+boundary}
  })).json();
  if(!uploaded.id||!Number.isFinite(Date.parse(uploaded.createdTime)))throw Error('Missing upload receipt');
  if(uploaded.trashed!==false||uploaded.name!==metadata.name||uploaded.parents?.length!==1||
    uploaded.parents[0]!==folder||uploaded.appProperties?.archive!==marker||uploaded.permissions?.length!==1||
    uploaded.permissions[0].type!=='user'||uploaded.permissions[0].role!=='owner')throw Error('Unexpected upload destination');
  const copy=Buffer.from(await (await call(files+'/'+uploaded.id+'?alt=media')).arrayBuffer());
  if(!copy.equals(archive))throw Error('Upload mismatch');
  if(rehearsal)return {id:uploaded.id,pruned:0};
  // Only the offline owner can verify decryption.
  const cutoff=Date.parse(uploaded.createdTime)-14*86400000;
  const query=new URLSearchParams({
    q:"'"+folder+"' in parents and trashed=false and appProperties has { key='archive' and value='"+marker+"' }",
    fields:'nextPageToken,incompleteSearch,files(id,createdTime,name,appProperties,parents)'
  });
  const old=new Set();
  do{
    const page=await (await call(files+'?'+query)).json();
    if(page.incompleteSearch)throw Error('Incomplete listing');
    for(const file of page.files){
      if(file.id!==uploaded.id && file.parents?.includes(folder) && file.appProperties?.archive===marker
        && /^val-care-[a-f0-9-]{36}\.age$/.test(file.name) && Date.parse(file.createdTime)<cutoff)old.add(file.id);
    }
    if(!page.nextPageToken)break;
    query.set('pageToken',page.nextPageToken);
  }while(true);
  for(const id of old)await call(files+'/'+id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:'{"trashed":true}'});
  return {id:uploaded.id,pruned:old.size};
}
