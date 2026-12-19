export function accountPanel({root,user,role,request,send,live}){
  if(!['Administrator','Care Manager'].includes(role))return;
  const box=document.createElement('details');
  box.className='fold';
  box.id='accountPanel';
  const roles=role==='Administrator'?['Carer','Care Manager','Family','Administrator']:['Carer'];
  box.innerHTML=`<summary>User management</summary>
  <form><label>Name<input name="name" required maxlength="100"></label>
  <label>Email<input name="email" type="email" autocomplete="off" required maxlength="254"></label>
  <label>Role<select name="role">${roles.map(r=>'<option>'+r+'</option>').join('')}</select></label>
  <button type="button">Add user</button></form><p role="status"></p><div></div>`;
  root.prepend(box);
  const form=box.querySelector('form'),message=box.querySelector('p'),list=box.querySelector('div');
  const current=()=>live()&&box.isConnected;
  let busy=false;
  async function run(task){
    if(busy||!current()||!navigator.onLine)return;
    busy=true;box.inert=true;
    message.textContent='Checking…';
    try{await task()}catch{message.textContent='Operation unconfirmed. Check the user list before retrying.'}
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
  box.ontoggle=()=>{if(box.open)run(async()=>{await refresh();message.textContent=''})};
  form.onsubmit=e=>e.preventDefault();
  form.querySelector('button').onclick=()=>{
    if(!form.reportValidity())return;
    const input=Object.fromEntries(new FormData(form));
    if(!confirm('Invite '+input.email+' as '+input.role+' with full care and medication history?'))return;
    run(async()=>{
      await request(user,'invite',input);
      if(!current())return;
      form.reset();
      let result='Login created. Use Resend setup email if no message arrives.';
      try{await send(input.email);result='Login created. Password setup email requested.'}catch{}
      await refresh();message.textContent=result;
    });
  };
}
