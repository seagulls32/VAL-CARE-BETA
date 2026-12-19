// Read only notes explicitly shared with family. Include revisions across dates.
export function familyView({root,db,collection,query,where,onSnapshot}){
  root.innerHTML=`<section><h2>Daily care log</h2>
    <p>Only entries shared with family appear here. For urgent concerns call the care team.</p>
    <label>Care date (UK time)<input type="date"></label>
    <button type="button">Today</button>
    <p role="status"></p><div aria-live="polite"></div></section>`;
  const date=root.querySelector('input'),feed=root.querySelector('div'),status=root.querySelector('[role=status]');
  const zone={timeZone:'Europe/London'};
  const day=()=>new Intl.DateTimeFormat('sv-SE',zone).format(new Date());
  let rows=null,lastDay=day();
  date.value=lastDay;
  function draw(){
    feed.replaceChildren();
    if(!rows)return;
    const visible=rows.filter(item=>item.date===date.value).sort((a,b)=>b.time.localeCompare(a.time));
    if(!visible.length)feed.textContent='No entries shared for this day. Check with the care team if you expected one.';
    for(const item of visible){
      const article=document.createElement('article'),heading=document.createElement('strong'),body=document.createElement('p');
      heading.textContent=item.time+' · '+item.category;
      body.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere';
      body.textContent=item.kind==='void'?'Entered in error':(item.kind==='correction'?'Corrected · ':'')+item.notes+(item.fluid?' · '+item.fluid+' ml':'');
      article.append(heading,body);
      feed.append(article);
    }
  }
  date.onchange=draw;
  root.querySelector('button').onclick=()=>{date.value=lastDay=day();draw()};
  const timer=setInterval(()=>{
    const now=day();
    if(now!==lastDay&&date.value===lastDay){date.value=now;draw()}
    lastDay=now;
  },15000);
  function clear(message){rows=null;status.textContent=message;draw()}
  clear('Checking for entries…');
  const stop=onSnapshot(query(collection(db,'sharedCare'),where('familyVisible','==',true)),
    {includeMetadataChanges:true},snap=>{
      if(snap.metadata.fromCache||snap.metadata.hasPendingWrites)return clear('Waiting for a server connection…');
      const entries=snap.docs.map(d=>({...d.data(),id:d.id})).sort((a,b)=>
        b.createdAt.seconds-a.createdAt.seconds||b.createdAt.nanoseconds-a.createdAt.nanoseconds||b.id.localeCompare(a.id));
      const latest=new Map();
      for(const item of entries)if(item.target&&!latest.has(item.target))latest.set(item.target,item);
      rows=entries.filter(item=>item.kind==='entry').map(item=>latest.get(item.id)||item);
      status.textContent='Last checked '+new Date().toLocaleTimeString('en-GB',zone)+' UK';
      draw();
    },()=>clear('Log unavailable. Contact the care team.'));
  return ()=>{clearInterval(timer);stop();root.replaceChildren()};
}
