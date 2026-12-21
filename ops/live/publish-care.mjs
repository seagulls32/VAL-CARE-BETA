// Owner Cloud Shell. Run from a fresh checkout in a private temporary directory.
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {familyRules} from './family/rules.mjs';
import {rules as locked} from './invitations-only.mjs';

const project='care-records-live',site='https://'+project+'.web.app';
const api='https://firebaserules.googleapis.com/v1/projects/'+project;
const release='projects/'+project+'/releases/cloud.firestore';
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const digest=data=>createHash('sha256').update(data).digest('hex');
const closed='9ddd08313e588bf9ceef7ca803c82b527f101318a7645f94883eec364140a23a';
const expected={
 'index.html':'975e21f6784d5ec00f85585a1ce65ad03d91c152df3068ba54123e70800273a2',
 'setup.html':'20981b3f28438108715030b5d4d26c8947e56b4adaeaaafa1a6fd31eced16d45',
 'sign-out.mjs':'d2780c3c67a279415375d62d441d84d1cd88bbec41b2393085f77c02abb911b5',
 'firebase-app.js':'e230beda63c8689290e04b4c7e8b85248511132ba270e5621ccc390011b0ff57',
 'firebase-auth.js':'32263577ef0864996c6d8257b6492aeb80c9618022043598794199b67cf9ebff',
 'firebase-firestore.js':'27311a357b7768b3d1d2195d6cd71de3df13e69dd8416a7e07c00660b8b85f49'
};
const rulesHash='ecc9dc41da217d192edb2a01e45016d008bae04ef174cd37073394e70f53783e';
const run=(bin,args,cwd)=>execFileSync(bin,args,{cwd,encoding:'utf8',stdio:['ignore','pipe','inherit']}).trim();
async function remote(path){
 return execFileSync('curl',['-fsS','--max-time','20',site+path],{maxBuffer:8000000});
}
async function build(){
 const web=JSON.parse(await remote('/__/firebase/init.json'));
 const config=Object.fromEntries(['apiKey','authDomain','projectId','storageBucket','messagingSenderId','appId'].map(k=>[k,web[k]]));
 check(config.projectId===project,'Unexpected site');
 writeFileSync('ops/live/web.local.json',JSON.stringify(config),{flag:'wx',mode:0o600});
 const tar=execFileSync('curl',['-fsSL','--proto','=https','--retry','2','https://registry.npmjs.org/firebase/-/firebase-13.5.0.tgz'],{maxBuffer:64000000});
 check('sha512-'+createHash('sha512').update(tar).digest('base64')===JSON.parse(readFileSync('package-lock.json')).packages['node_modules/firebase'].integrity,'SDK mismatch');
 mkdirSync('node_modules/firebase',{recursive:true});
 execFileSync('tar',['-xzf','-','-C','node_modules/firebase','--strip-components=1',...['package.json','firebase-app.js','firebase-auth.js','firebase-firestore.js'].map(s=>'package/'+s)],{input:tar});
 run('node',['scripts/build.mjs']);
 const dir=run('node',['ops/live/package-candidate.mjs']);
 const file=name=>readFileSync(join(dir,name));
 check(readdirSync(join(dir,'public')).length===Object.keys(expected).length,'Extra assets');
 for(const [name,hash] of Object.entries(expected))check(digest(file('public/'+name))===hash,'Build mismatch '+name);
 const content=file('private/firestore.rules').toString();
 check(digest(content)===rulesHash,'Access rules mismatch');
 const settings=file('firebase.json');
 check(digest(settings)==='f0bed3cda5045668f1cacd325b88820636b14bd884e79481433ceb3d98d22168','Hosting mismatch');
 const {hosting}=JSON.parse(settings);
 hosting.headers[0].headers.push({key:'X-Robots-Tag',value:'noindex, nofollow'});
 hosting.headers.push({source:'**/*.mjs',headers:[{key:'Content-Type',value:'text/javascript'}]});
 writeFileSync(join(dir,'firebase.json'),JSON.stringify({hosting}));
 return {content,dir};
}

export async function publish({content,request,deploy,verify,homepage}){
 check(digest(content)===rulesHash,'Unexpected access policy');
 const valid=name=>/^projects\/care-records-live\/rulesets\/[a-zA-Z0-9-]+$/.test(name);
 async function current(){
  const ref=await request('/releases/cloud.firestore');
  check(ref.name===release&&valid(ref.rulesetName),'Wrong database');
  const files=(await request('/rulesets/'+ref.rulesetName.split('/').pop())).source.files;
  check(files.length===1,'Unexpected policy files');
  return {name:ref.rulesetName,text:files[0].content.trim()};
 }
 const before=await current();
 const expiry=Number(before.text.match(/request.time.toMillis\(\) < (\d{13});/)?.[1]);
 const ready=before.text===content.trim();
 check(ready||before.text===locked.trim()||(Number.isSafeInteger(expiry)&&
  [familyRules(expiry),familyRules(expiry,true)].some(r=>r.trim()===before.text)),'Existing policy changed');
 const hash=digest(await homepage());
 check(hash===closed||hash===expected['index.html'],'Unexpected existing site');
 let next;
 if(!ready){
  next=(await request('/rulesets','POST',{source:{files:[{name:'firestore.rules',content}]}})).name;
  check(valid(next),'Policy validation failed');
 }
 if(hash===closed)await deploy();
 await verify();
 check((await current()).name===before.name,'Policy changed during release');
 if(!ready)await request('/releases/cloud.firestore','PATCH',{release:{name:release,rulesetName:next}});
 const after=await current();
 check(after.text===content.trim()&&after.name===(next??before.name),'Check active rules');
}

async function main(){
 const buildOnly=process.argv[2]==='--build-only';
 const cloud=(...args)=>run('gcloud',args);
 if(!buildOnly)check(process.argv[2]==='--publish'&&cloud('config','get-value','project')===project,'Select care-records-live');
 const {content,dir}=await build();
 console.log('BUILD VERIFIED');
 if(buildOnly)return;
 const token=cloud('auth','print-access-token');
 const request=async(path,method='GET',body)=>{
  const res=await fetch(api+path,{method,headers:{Authorization:'Bearer '+token,'x-goog-user-project':project,'Content-Type':'application/json'},
   body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});
  check(res.ok,'Rules '+method+' HTTP '+res.status);
  return res.json();
 };
 const deploy=async()=>{
  console.log('Publishing sign-in and dashboard');
  run('npx',['--yes','firebase-tools@15.39.0','deploy','--only','hosting','--project',project,'--non-interactive'],dir);
 };
 const verify=async()=>{
  for(let attempt=0;attempt<15;attempt++){
   try{
    for(const [file,hash] of Object.entries(expected)){
     const path=file==='index.html'?'/':file==='setup.html'?'/setup':'/'+file;
     check(digest(await remote(path))===hash,'Asset mismatch');
    }
    return;
   }catch{await new Promise(resolve=>setTimeout(resolve,4000))}
  }
  throw Error('Hosting verification incomplete. No new policy activated.');
 };
 await publish({content,request,deploy,verify,homepage:()=>remote('/')});
 console.log('SITE AND RULES VERIFIED\n'+site);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 main().catch(e=>{console.error('CHECK REQUIRED',e.message.split('\n')[0].slice(0,120));process.exitCode=1});
