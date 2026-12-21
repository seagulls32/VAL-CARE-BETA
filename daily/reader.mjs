const encode=path=>path.split('/').map(encodeURIComponent).join('/');
export function reader(base,token,request=fetch){
  return async({collection,readTime,pageToken})=>{
    const query=new URLSearchParams({pageSize:'300'});
    query.set('readTime',readTime);
    if(pageToken)query.set('pageToken',pageToken);
    const result=await request(base+'/'+encode(collection)+'?'+query,{
      headers:{Authorization:'Bearer '+token},redirect:'error'
    });
    if(!result.ok)throw Error('Snapshot read failed');
    const page=await result.json();
    const prefix=base.slice('https://firestore.googleapis.com/v1/'.length)+'/'+collection+'/';
    for(const doc of page.documents??[])if(!doc.name?.startsWith(prefix))throw Error();
    return page;
  };
}
