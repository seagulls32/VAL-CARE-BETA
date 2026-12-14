import {randomUUID} from 'node:crypto';
import {Timestamp, FieldValue} from 'firebase-admin/firestore';

export const owner='KXf54fJkK7OIdUtRZUFQY1RmHQo1';
const limits=new Map([['Administrator',10],['Care Manager',10],['Carer',15],['Family',15]]);
function requireAccess(ok){
  if(!ok) throw Error('Access denied');
}

export function security(auth,db,administratorOnly=null){
  async function session(token,action){
    const identity=await auth.verifyIdToken(token,true);
    const {uid,sid}=identity;
    if(administratorOnly) requireAccess(administratorOnly(uid));
    const issuing=action==='issue';
    requireAccess(issuing ? !sid && identity.firebase.sign_in_provider==='password'
      : ['check','renew','revoke'].includes(action) && /^[a-f0-9-]{36}$/.test(sid));
    const ref=db.collection('careSessions').doc(issuing?randomUUID():sid);
    const expires=await db.runTransaction(async tx=>{
      const current=await tx.get(ref);
      const now=current.readTime.toMillis();
      if(issuing){
        const age=now-identity.auth_time*1000;
        requireAccess(age>=0 && age<60000);
      }else{
        requireAccess(current.data()?.uid===uid);
        if(action==='revoke'){tx.delete(ref);return;}
      }
      const profile=(await tx.get(db.collection('users').doc(uid))).data();
      const role=!administratorOnly && uid===owner?'Administrator':profile?.active===true && profile.role;
      requireAccess(limits.has(role));
      if(administratorOnly) requireAccess(role==='Administrator');
      if(!issuing) requireAccess(current.data().role===role && current.data().expires.toMillis()>now);
      if(action==='check')return current.data().expires.toMillis();
      const expires=Timestamp.fromMillis(now+limits.get(role)*60000);
      tx.set(ref,{uid,role,expires});
      return expires.toMillis();
    });
    return issuing?{expires,token:await auth.createCustomToken(uid,{sid:ref.id})}:{expires};
  }

  // The caller persists a random request ID across retries. Never adopt an existing email.
  async function provision(token,{requestId,email,name,role}){
    requireAccess(!administratorOnly);
    const identity=await auth.verifyIdToken(token,true);
    requireAccess(identity.uid===owner && /^[a-f0-9-]{36}$/.test(identity.sid)
      && /^[a-f0-9-]{36}$/.test(requestId) && limits.has(role)
      && typeof name==='string' && name.trim() && name.length<=100
      && typeof email==='string' && email===email.trim().toLowerCase());
    const job=db.collection('provisionJobs').doc(requestId);
    async function check(tx){
      const session=await tx.get(db.collection('careSessions').doc(identity.sid));
      requireAccess(session.data()?.uid===owner && session.data().expires.toMillis()>session.readTime.toMillis());
      const saved=await tx.get(job);
      if(saved.exists){
        const data=saved.data();
        requireAccess(data.email===email && data.name===name && data.role===role);
        return data;
      }
      const data={uid:randomUUID(),email,name,role};
      tx.create(job,data);
      return data;
    }
    const {uid,complete}=await db.runTransaction(check);
    if(complete)return uid;
    try{
      await auth.createUser({uid,email,disabled:true});
    }catch(error){
      if(!['auth/uid-already-exists','auth/email-already-exists'].includes(error.code))throw error;
      requireAccess((await auth.getUser(uid)).email===email);
    }
    await db.runTransaction(async tx=>{
      const state=await check(tx);
      requireAccess(state.uid===uid);
      if(state.profile)return;
      tx.create(db.collection('users').doc(uid),{email,name,role,active:true,createdBy:owner,createdAt:FieldValue.serverTimestamp()});
      tx.create(db.collection('displayNames').doc(uid),{name});
      tx.update(job,{profile:true});
    });
    await auth.updateUser(uid,{disabled:false});
    await job.update({complete:true});
    return uid;
  }
  return {session,provision};
}
