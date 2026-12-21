import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp,mkdir,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {addHomeScreen} from './home-screen.mjs';
import {signInFeedback} from './sign-in-feedback.mjs';
const feedback=process.argv.includes('--feedback');
const project='care-records-live';
const expected={
 'index.html':'975e21f6784d5ec00f85585a1ce65ad03d91c152df3068ba54123e70800273a2',
 'setup.html':'20981b3f28438108715030b5d4d26c8947e56b4adaeaaafa1a6fd31eced16d45',
 'sign-out.mjs':'d2780c3c67a279415375d62d441d84d1cd88bbec41b2393085f77c02abb911b5',
 'firebase-app.js':'e230beda63c8689290e04b4c7e8b85248511132ba270e5621ccc390011b0ff57',
 'firebase-auth.js':'32263577ef0864996c6d8257b6492aeb80c9618022043598794199b67cf9ebff',
 'firebase-firestore.js':'27311a357b7768b3d1d2195d6cd71de3df13e69dd8416a7e07c00660b8b85f49'
};

if(feedback)expected['index.html']='f9e8d536e4ad8742f83f0d1b6819c504d57b24ffc8dc929848cf6ae4fc3f8560';
const root=await mkdtemp(join(tmpdir(),'icon-'));
const dir=join(root,'public');
await mkdir(dir);
const read=name=>execFileSync('curl',['-fsS','--retry','2','--max-time','30','https://care-records-live.web.app'+
  (name==='index.html'?'/':name==='setup.html'?'/setup':'/'+name)],{maxBuffer:8000000});
for(const [name,hash] of Object.entries(expected)){
  const bytes=read(name);
  if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Unexpected live file '+name);
  await writeFile(join(dir,name),bytes);
}
if(feedback){
  const file=join(dir,'index.html');
  await writeFile(file,signInFeedback(await readFile(file,'utf8')));
}
const hosting=await addHomeScreen(root);
await writeFile(join(root,'firebase.json'),JSON.stringify({hosting}));
console.log(feedback?'SIGN-IN BUILD VERIFIED':'ICON BUILD VERIFIED');
if(process.argv[2]==='--publish'){
  execFileSync('npx',['--yes','firebase-tools@15.39.0','deploy','--only','hosting','--project',project,'--non-interactive'],{cwd:root,stdio:'inherit'});
  for(const name of [...Object.keys(expected),'manifest.webmanifest',...[48,180,192,512].map(n=>'icons/val-'+n+'.png')]){
    if(!read(name).equals(await readFile(join(dir,name))))throw Error('Check published '+name);
  }
  console.log(feedback?'LIVE SIGN-IN VERIFIED':'LIVE ICON VERIFIED');
}
