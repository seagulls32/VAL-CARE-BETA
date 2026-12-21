export function accountPanel({root,user,role,request,send,live,queue,familyPreview=false}){
  if(!['Administrator','Care Manager'].includes(role))return;
  const box=document.createElement('details');
  box.className='fold';
  box.id='accountPanel';
  const roles=familyPreview&&role==='Administrator'?['Family','Administrator']:role==='Administrator'?['Carer','Care Manager','Family','Administrator']:['Carer'];
  box.innerHTML=`<summary>User management</summary>
  <form><label>Name<input name="name" required maxlength="100"></label>
  <label>Email<input name="email" type="email" autocomplete="off" required maxlength="254"></label>
  <label>Role<select name="role">${roles.map(r=>'<option>'+r+'</option>').join('')}</select></label>
  <button type="button">Add user</button></form><p role="status"></p><div></div>`;
  root.prepend(box);
  const form=box.querySelector('form'),message=box.querySelector('p'),list=box.querySelector('div');
  if(familyPreview){
    const select=form.elements.role;
    select.required=true;
    select.prepend(new Option('Choose a role','',true,true));
    select.value='';
    form.elements.email.autocomplete='off';
  }
  const current=()=>live()&&box.isConnected;
  let busy=false;
  async function run(task){
    if(busy||!current()||!navigator.onLine)return;
    busy=true;box.inert=true;
    message.textContent='Checking…';
    try{await task()}catch{message.textContent=familyPreview?'Check invitation status before retrying.':'Operation unconfirmed. Check the user list before retrying.'}
    finally{busy=false;box.inert=false}
  }
  async function refresh(){
    list.replaceChildren();
    const {users}=await request(user,'list');
    if(!current())return;
    for(const person of users){
      const row=document.createElement('p');
      row.style.overflowWrap='anywhere';
      row.textContent=[person.name,person.email,person.role,person.active?(person.pending?'Setup pending':'Active'):'Suspended'].join(' · ');
      const button=(text,action)=>{
        const b=document.createElement('button');b.textContent=text;
        b.onclick=()=>{if(confirm(text+' for '+person.email+'?'))run(action)};
        row.append(b);
      };
      if(person.active&&person.pending)button('Resend setup email',async()=>{
        await send(person.email);message.textContent='Setup email requested.';
      });
      if(person.active&&!person.owner)button('Suspend',async()=>{
        await request(user,'suspend',{uid:person.uid});
        await refresh();message.textContent='Access suspended.';
      });
      list.append(row);
    }
  }
  const add=form.querySelector('button');
  async function checkQueue(){
    add.disabled=true;
    const job=await queue();
    if(!current())return;
    add.disabled=!!job;
    if(!job){message.textContent=familyPreview?'Choose a role and enter the recipient’s own email.':'No invitation waiting. Check the user list before resending.';return}
    if(familyPreview&&job.state==='processed'){message.textContent='Request processed. Ask the recipient to check their inbox and spam folder.';return}
    const expired=Date.now()>=job.login*1000+600000;
    const state=job.state==='mailPending'?'Setup email unconfirmed. Check with the administrator.':
      expired?'Invitation needs attention. Contact the administrator.':
      job.state==='claimed'?'Creating login…':'Invitation waiting for processing.';
    message.textContent=job.email+' · '+state;
  }
  if(queue){
    add.disabled=true;
    const control=(label,action)=>{
      const b=document.createElement('button');b.type='button';b.textContent=label;
      b.onclick=()=>run(action);box.insertBefore(b,list);
    };
    control('Check invitation',checkQueue);
    if(!familyPreview)control('Show users',async()=>{await refresh();message.textContent='User list updated.'});
  }
  box.ontoggle=()=>{if(box.open)run(queue?checkQueue:async()=>{await refresh();message.textContent=''})};
  form.onsubmit=e=>e.preventDefault();
  form.querySelector('button').onclick=()=>{
    if(!form.reportValidity())return;
    const input=Object.fromEntries(new FormData(form));
    if(!confirm(familyPreview?'Send a real setup email to '+input.email+' as '+input.role+'? '+(input.role==='Administrator'?'Administrators can manage users and medicines. Two-step sign-in is required. ':'')+'They can see full care and medication history once activated at launch.':'Invite '+input.email+' as '+input.role+' with full care and medication history?'))return;
    run(async()=>{
      if(queue){
        add.disabled=true;
        await queue(input);
        if(!current())return;
        form.reset();
        message.textContent='Invitation waiting for processing. Check invitation before adding another user.';
        return;
      }
      await request(user,'invite',input);
      if(!current())return;
      form.reset();
      let result='Login created. Use Resend setup email if no message arrives.';
      try{await send(input.email);result='Login created. Password setup email requested.'}catch{}
      await refresh();message.textContent=result;
    });
  };
}

// Inject the SDK so the same adapter runs under the strict emulator rules.
export function invitationQueue(user,ref,{getDocFromServer,runTransaction,serverTimestamp},live,marker){
  return async input=>{
    if(!input){
      const job=(await getDocFromServer(ref)).data();
      if(!job&&marker&&(await getDocFromServer(marker)).exists())return {state:'processed'};
      return job;
    }
    const {claims}=await user.getIdTokenResult();
    const factorId=claims.firebase?.second_factor_identifier??'verified-password';
    if(!factorId||claims.firebase?.sign_in_provider!=='password'||!claims.email_verified)
      throw Error('Fresh verified login required');
    const name=input.name.trim(),email=input.email.trim().toLowerCase();
    if(!name||!email)throw Error('Missing details');
    return runTransaction(ref.firestore,async tx=>{
      if((await tx.get(ref)).exists()||!live())throw Error('Unable to queue');
      if(marker)tx.set(marker,{at:serverTimestamp()});
      tx.set(ref,{actor:user.uid,name,email,role:input.role,createdAt:serverTimestamp(),
        login:claims.auth_time,factorId});
    });
  };
}

// Always use a server read. A cached roster could outlive a manager's authority.
export function rosterRequest(db,role,{collection,query,where,getDocsFromServer,doc,runTransaction,serverTimestamp},live){
  return async(user,action,input)=>{
    if(!live()||!['Administrator','Care Manager'].includes(role))throw Error('Access denied');
    const users=collection(db,'users');
    if(action==='list'){
      const source=role==='Administrator'?users:query(users,where('role','==','Carer'));
      const snap=await getDocsFromServer(source);
      if(!live())throw Error('Session ended');
      return {users:snap.docs.filter(d=>d.id!==user.uid).map(d=>{
        const {name,email,role,active,pending,createdBy}=d.data();
        return {uid:d.id,name,email,role,active,pending:pending===true,owner:!createdBy||createdBy===d.id};
      })};
    }
    if(action!=='suspend'||!input?.uid||input.uid===user.uid||input.uid.includes('/'))throw Error('Access denied');
    const ref=doc(users,input.uid);
    await runTransaction(db,async tx=>{
      const target=(await tx.get(ref)).data();
      if(!live()||!target?.active||!target.createdBy||target.createdBy===input.uid||
        (role==='Care Manager'&&target.role!=='Carer'))throw Error('Access denied');
      tx.update(ref,{active:false,updatedAt:serverTimestamp(),updatedBy:user.uid});
    });
    return {ok:true};
  };
}
