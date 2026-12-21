import {isDeepStrictEqual} from 'node:util';
import {collections,legacyCollections,collectSnapshot} from './backup-snapshot.mjs';

const encode=path=>path.split('/').map(encodeURIComponent).join('/');
export function reader(base,token,request=fetch){
  return async({collection,readTime,pageToken})=>{
    const query=new URLSearchParams({pageSize:'300'});
    if(token!=='owner')query.set('readTime',readTime);
    if(pageToken)query.set('pageToken',pageToken);
    const result=await request(base+'/'+encode(collection)+'?'+query,{
      headers:{Authorization:'Bearer '+token},redirect:'error'
    });
    if(!result.ok)throw Error('Snapshot read failed');
    return result.json();
  };
}

// Restore only into the dedicated local drill database. Never accept a target URL.
export async function restoreDrill(snapshot){
  if(![2,3].includes(snapshot.version) || !Number.isFinite(Date.parse(snapshot.readTime)))throw Error('Unsupported snapshot');
  const paths=Array.from(snapshot.version===2?legacyCollections:collections);
  const records=snapshot.collections;
  const seen=new Set();
  const base='http://127.0.0.1:8080/v1/projects/demo-val-restore/databases/(default)/documents';
  const writes=[];
  for(const group of paths){
    if(!Array.isArray(records[group]))throw Error('Incomplete archive');
    for(const {path,fields} of records[group]){
      const parts=path.split('/');
      const id=parts.pop();
      if(!id||id==='.'||id==='..'||parts.join('/')!==group||seen.has(path)||!fields)throw Error('Invalid record');
      seen.add(path);
      if(group==='marChanges'||group==='prnPrescriptions')paths.push(path+'/history');
      writes.push({path,fields});
    }
  }
  if(paths.length!==Object.keys(records).length)throw Error('Unexpected collection');
  const read=reader(base,'owner');
  const before=await collectSnapshot(read,new Date().toISOString());
  if(Object.values(before.collections).some(rows=>rows.length))throw Error('Drill target must be empty');
  for(const {path,fields} of writes){
    const response=await fetch(base+'/'+encode(path)+'?currentDocument.exists=false',{
      method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},
      body:JSON.stringify({fields}),redirect:'error'
    });
    if(!response.ok)throw Error('Drill write failed');
  }
  const after=await collectSnapshot(read,new Date().toISOString());
  const actual=new Map(Object.values(after.collections).flat().map(r=>[r.path,r.fields]));
  if(actual.size!==writes.length || writes.some(r=>!isDeepStrictEqual(r.fields,actual.get(r.path))))
    throw Error('Restored field verification failed');
  return actual.size;
}
