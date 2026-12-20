// Run after npm run build. Private staging only, never merge into beta hosting.
import {mkdtemp,mkdir,copyFile,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {candidate} from './candidate.mjs';
const config=JSON.parse(await readFile(new URL('web.local.json',import.meta.url)));
const {index,setup,rules,worker,manifest}=await candidate(config);
const root=await mkdtemp(join(tmpdir(),'care-candidate-'));
for(const dir of ['public','private'])await mkdir(join(root,dir));
const put=(name,data)=>writeFile(join(root,name),data,{flag:'wx',mode:0o600});
for(const name of ['firebase-auth.js','firebase-app.js','firebase-firestore.js','sign-out.mjs'])
  await copyFile(join('hosting',name),join(root,'public',name));
await put('public/index.html',index);
await put('public/setup.html',setup);
await put('private/Invites.gs',worker);
await put('private/appsscript.json',manifest);
await put('private/firestore.rules',rules);
const {hosting}=JSON.parse(await readFile(new URL('firebase.json',import.meta.url)));
hosting.public='public';
hosting.cleanUrls=true;
hosting.headers[0].headers.find(h=>h.key==='Content-Security-Policy').value=
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
await put('firebase.json',JSON.stringify({hosting,firestore:{rules:'private/firestore.rules'}},null,2));
console.log(root);
