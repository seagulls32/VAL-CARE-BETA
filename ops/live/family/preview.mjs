// Standalone Cloud Shell entry point. Only preview-channel hosting and a timed rules overlay.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
const project='care-records-live', root='projects/'+project;
const release=root+'/releases/cloud.firestore',api='https://firebaserules.googleapis.com/v1/';
const channel='familycheck',day=86400000;
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const pinned={
  'ops/live/family/build.mjs':'71523d3f52b316d27c4e773deccd48ba5c99816bd40b1581bff98e2758ecaf30',
  'ops/live/family/rules.mjs':'be28f9a39ab985a04736687fc7f2a51cfe446974e24e4e5db15fe4c6e86bc9c6',
  'ops/live/family/index.html':'e3f9ec44d1b318652dbcd77ff7a681b14b31644a8d53df86e9eeebb72e38f05a',
  'ops/live/family/invite.mjs':'9f0638e08f7b225e433930d78382ec347ba1ad675f963dba06eb42e9f4e6ad86',
  'ops/live/invitations-only.mjs':'fac759c672793a929ddfed67259ff01ac8555e3f314b45597d7eeb67caa5958b',
  'ops/live/firebase.json':'20aa1484e673f7c2be6c4d987a3c27e82bd496cef8a6383e9e29f17fd2134a15',
  'ops/spark/accounts.mjs':'e56200eb1a821645f849777824dc3751084e130aa32f1be03a4134472f4576dd',
  'ops/spark/phone-login.mjs':'d2da8e8013abddaab70838e4fb99928c80ad7762c146d5435af511b632c8137b',
  'ops/spark/challenge.mjs':'30a91d78fa51b1e94f4bff7cebd0e78a102d65d5cf3e7d5b6e6f50c19f31e6e2',
};
const curl=url=>execFileSync('curl',['-fsSL','--proto','=https','--retry','2','--max-time','60',url],{maxBuffer:16e6});
export async function prepare(){
  const work=mkdtempSync(join(tmpdir(),'care-stage-'));
  process.chdir(work);
  for(const dir of ['ops/live/family','ops/spark','hosting'])mkdirSync(dir,{recursive:true});
  for(const [file,digest] of Object.entries(pinned)){
    const bytes=curl('https://raw.githubusercontent.com/seagulls32/VAL-CARE-BETA/1acb9b1341d17459f8962a843e9fc8982e754ac2/'+file);
    check(createHash('sha256').update(bytes).digest('hex')===digest,'Source check');
    writeFileSync(file,bytes);
  }
  const archive=curl('https://registry.npmjs.org/firebase/-/firebase-13.5.0.tgz');
  for(const name of ['auth','app','firestore']){
    const file='firebase-'+name+'.js';
    const js=execFileSync('tar',['-xzOf','-','package/'+file],{input:archive,encoding:'utf8',maxBuffer:8e6});
    writeFileSync('hosting/'+file,js.replaceAll('https://www.gstatic.com/firebasejs/13.5.0/','./'));
  }
  const local=path=>import(pathToFileURL(join(work,path)).href);
  const {build}=await local('ops/live/family/build.mjs');
  const {rules}=await local('ops/live/invitations-only.mjs');
  const {familyRules}=await local('ops/live/family/rules.mjs');
  return {dir:await build(),rules,familyRules};
}

export async function launch({rules,familyRules,request,deploy,verify}){
  const valid=name=>/^projects\/care-records-live\/rulesets\/[a-zA-Z0-9-]+$/.test(name);
  async function current(){
    const ref=await request(api+release);
    check(ref.name===release&&valid(ref.rulesetName),'Check project');
    const files=(await request(api+ref.rulesetName)).source.files;
    check(files.length===1,'Unexpected rule files');
    return {name:ref.rulesetName,content:files[0].content.trim()};
  }
  const before=await current();
  let cutoff,previousUrl;
  if(before.content!==rules.trim()){
    const expiry=Number(before.content.match(/request.time.toMillis\(\) < (\d{13});/)?.[1]);
    check(expiry>Date.now()&&expiry<=Date.now()+day,'Preview expired or unexpected rules');
    const upgrade=before.content===familyRules(expiry,true).trim();
    check(upgrade||before.content===familyRules(expiry).trim(),'Existing rules differ');
    const existing=await request('https://firebasehosting.googleapis.com/v1beta1/sites/'+project+'/channels/'+channel);
    check(Date.parse(existing.expireTime)>Date.now(),'Preview expired');
    if(!upgrade){
      await verify(existing.url);
      return existing.url;
    }
    previousUrl=existing.url;
    cutoff=Math.min(expiry,Date.parse(existing.expireTime));
    check(cutoff>Date.now()+600000,'Too close to expiry');
  }
  const started=Date.now();
  const {url,expireTime}=await deploy(cutoff);
  check(!previousUrl||previousUrl===url,'Unexpected channel');
  const expiry=Math.min(Date.parse(expireTime),started+day,cutoff??Infinity);
  check(expiry>Date.now()&&Date.parse(expireTime)<=Date.now()+day+60000,'Check channel expiry');
  await verify(url);
  const content=familyRules(expiry);
  const created=await request(api+root+'/rulesets','POST',{source:{files:[{name:'firestore.rules',content}]}});
  check(valid(created.name)&&(await current()).name===before.name,'Rules changed during staging');
  await request(api+release,'PATCH',{release:{name:release,rulesetName:created.name}});
  const after=await current();
  check(after.name===created.name&&after.content===content.trim(),'Release unconfirmed');
  return url;
}

async function main(){
  const cloud=(...args)=>execFileSync('gcloud',args,{encoding:'utf8'}).trim();
  check(cloud('config','get-value','project')===project,'Select care-records-live');
  const stage=await prepare();
  if(process.argv[2]==='--build-only')return console.log('BUILD VERIFIED');
  check(process.argv[2]==='--preview','Missing preview option');
  const token=cloud('auth','print-access-token');
  const request=async(url,method='GET',body)=>{
    const res=await fetch(url,{method,headers:{Authorization:'Bearer '+token,'x-goog-user-project':project,
      'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});
    check(res.ok,'Project check HTTP '+res.status);
    return res.json();
  };
  const deploy=cutoff=>{
    const ttl=cutoff?Math.floor((cutoff-Date.now())/60000)+'m':'24h';
    console.log('Publishing the temporary sign-in page…');
    const out=execFileSync('npx',['--yes','firebase-tools@15.39.0','hosting:channel:deploy',channel,
      '--project',project,'--expires',ttl,'--no-authorized-domains','--non-interactive','--json'],
      {cwd:stage.dir,encoding:'utf8',maxBuffer:8e6,stdio:['ignore','pipe','inherit']});
    return JSON.parse(out).result[project];
  };
  const verify=async url=>{
    check(/^https:\/\/care-records-live--familycheck-[a-z0-9-]+\.web\.app$/.test(url),'Unexpected preview address');
    for(let attempt=0;attempt<12;attempt++){
      try{
        const options={redirect:'error',signal:AbortSignal.timeout(8000)};
        const page=await fetch(url+'/',options);
        const config=await fetch(url+'/__/firebase/init.json',options);
        const panel=await fetch(url+'/accounts.mjs',options);
        if(panel.ok&&(await panel.text())===readFileSync(join(stage.dir,'public/accounts.mjs'),'utf8')&&page.ok&&config.ok&&(await config.json()).projectId===project&&
          (await page.text())===readFileSync(join(stage.dir,'public/index.html'),'utf8'))return;
      }catch{}
      await new Promise(r=>setTimeout(r,4000));
    }
    throw Error('Preview page unavailable');
  };
  const url=await launch({...stage,request,deploy,verify});
  console.log('PREVIEW VERIFIED\n'+url);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error('CHECK REQUIRED',e.message.split('\n')[0].slice(0,110));process.exitCode=1});
