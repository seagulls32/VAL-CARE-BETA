import {security} from './security.mjs';

// Mount at /api/care behind same-origin HTTPS with a size-limited JSON parser.
export function handler(auth,db,administratorOnly=null){
  const api=security(auth,db,administratorOnly);
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    try{
      const token=/^Bearer (\S+)$/.exec(req.headers.authorization)?.[1];
      if(req.method!=='POST'||!token)throw Error();
      const {action,input}=req.body;
      const result=action==='provision'?{uid:await api.provision(token,input)}:await api.session(token,action);
      res.status(200).json(result);
    }catch{
      res.status(403).json({error:'Access or operation not confirmed'});
    }
  };
}
