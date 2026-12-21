// Trusted environment only. Browser requests never supply the caller's role.
import {randomBytes} from 'node:crypto';
import {FieldValue} from 'firebase-admin/firestore';

const roles=['Administrator','Care Manager','Carer','Family'];
const requireValid=ok=>{if(!ok)throw Error('Account operation denied')};
const stamp=()=>FieldValue.serverTimestamp();
const canManage=(role,target)=>roles.includes(target)&&
  (role==='Administrator'||(role==='Care Manager'&&target==='Carer'));

export function accountService(auth,db){
  return async(token,action,input={})=>{
    const id=await auth.verifyIdToken(token,true);
    const {uid,email,auth_time:login,firebase}=id;
    const factor=firebase?.second_factor_identifier;
    requireValid(email&&id.email_verified===true&&Number.isInteger(login)&&
      firebase.sign_in_provider==='password'&&firebase.sign_in_second_factor==='totp'&&factor);
    const profile=db.collection('users').doc(uid),grant=db.collection('access').doc(uid);
    async function caller(tx){
      const snap=await tx.get(profile),user=snap.data();
      const now=snap.readTime.toMillis(),age=now-login*1000;
      requireValid(age>=0&&age<600000&&user?.active===true&&user.email===email&&roles.includes(user.role));
      const permission=(await tx.get(grant)).data();
      if(!permission&&action==='activate'){
        requireValid(user.pending===true&&user.createdAt.toMillis()<login*1000);
        const record=await auth.getUser(uid);
        const factors=record.multiFactor?.enrolledFactors;
        requireValid(!record.disabled&&record.emailVerified&&record.email===email&&
          factors?.length===1&&factors[0].factorId==='totp'&&factors[0].uid===factor);
        tx.create(grant,{uid,email,factorId:factor,role:user.role,fullLog:true,revokedAt:user.createdAt});
        tx.update(profile,{pending:false,activatedAt:stamp()});
        return user.role;
      }
      requireValid(permission?.uid===uid&&permission.fullLog===true&&permission.email===email&&
        permission.role===user.role&&permission.factorId===factor&&permission.revokedAt.toMillis()<login*1000);
      return user.role;
    }
    if(action==='activate')return db.runTransaction(async tx=>{await caller(tx);return {ok:true}});
    if(action==='list')return db.runTransaction(async tx=>{
      const role=await caller(tx);
      requireValid(canManage(role,'Carer'));
      const users=db.collection('users');
      const snap=await tx.get(role==='Administrator'?users:users.where('role','==','Carer'));
      return {users:snap.docs.filter(d=>d.id!==uid).map(d=>{
        const {name,email,role,active,pending}=d.data();
        return {uid:d.id,name,email,role,active,owner:d.data().createdBy===d.id,pending:pending===true};
      })};
    });
    if(action==='suspend')return db.runTransaction(async tx=>{
      const role=await caller(tx);
      requireValid(typeof input.uid==='string'&&input.uid!==uid&&!input.uid.includes('/'));
      const ref=db.collection('users').doc(input.uid),target=(await tx.get(ref)).data();
      requireValid(target?.active===true&&canManage(role,target.role)&&target.createdBy!==input.uid);
      tx.update(ref,{active:false,updatedBy:uid,updatedAt:stamp()});
      return {ok:true};
    });
    requireValid(action==='invite'&&typeof input.email==='string'&&typeof input.name==='string');
    const address=input.email.trim().toLowerCase(),name=input.name.trim(),role=input.role;
    requireValid(name&&name.length<=100&&address.length<=254&&/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)&&address!==email.toLowerCase());
    const check=async tx=>requireValid(canManage(await caller(tx),role));
    await db.runTransaction(check);
    // Never take ownership of a pre-existing login. A partial failure leaves no grant.
    const account=await auth.createUser({email:address,password:randomBytes(32).toString('base64url')+'Aa1!',emailVerified:false});
    await db.runTransaction(async tx=>{
      await check(tx);
      tx.create(db.collection('users').doc(account.uid),{name,email:address,role,createdBy:uid,createdAt:stamp(),active:true,pending:true});
      tx.create(db.collection('displayNames').doc(account.uid),{name});
    });
    return {ok:true};
  };
}

export function accountEndpoint(service){
  return async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    try{
      const token=/^Bearer (\S+)$/.exec(req.headers.authorization)?.[1];
      requireValid(req.method==='POST'&&token&&req.headers['content-type']==='application/json');
      let raw='';
      req.setEncoding('utf8');
      for await(const chunk of req){raw+=chunk;requireValid(raw.length<=4096)}
      const {action,input}=JSON.parse(raw);
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify(await service(token,action,input)));
    }catch{res.statusCode=403;res.end('{}')}
  };
}
