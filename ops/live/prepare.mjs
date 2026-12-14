import {readFile, mkdir, readdir, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {initializeApp,deleteApp} from 'firebase/app';

const local=name=>new URL(name,import.meta.url);
const json=async name=>JSON.parse(await readFile(local(name),'utf8'));
const config=await json('web.local.json');
const digest=createHash('sha256').update(JSON.stringify(config,Object.keys(config).sort())).digest('hex');
if(digest!=='6cad84a5d4fca15135d0cc350810717c6f706603d4fd2db044d99b75e69547d8')
  throw Error('Unexpected web configuration. Verify registration before preparing hosting.');
const target=await json('firebase.json');
if(Object.keys(target).join()!=='hosting'||target.hosting.site!==config.projectId||
   config.projectId!=='care-records-live'||target.hosting.public!=='locked-site')
  throw Error('Unexpected hosting target');
// Exercise SDK configuration offline. Never activate Auth, Firestore or Analytics.
const app=initializeApp(config,'registration-check');
await deleteApp(app);
const out=local('locked-site/');
await mkdir(out,{recursive:true});
const files={
 'index.html':`<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>Care records | Setup in progress</title><link rel="stylesheet" href="/site.css">
<main><strong>Care records</strong><h1>Setup in progress</h1>
<p>This service is closed. Continue using your agreed care and medication records.</p>
<p>Contact your care manager if you need help.</p></main></html>`,
 'site.css':`body{background:#edf3f5;color:#214652;font:1.1rem/1.5 system-ui;margin:0;padding:6vh 5vw}main{background:white;max-width:30rem;margin:auto;border-top:6px solid #19756d;border-radius:12px;padding:1.4rem}h1{font-size:1.6rem;line-height:1.2}strong{color:#176a63}`
};
for(const f of await readdir(out,{withFileTypes:true}))
  if(!f.isFile()||!Object.hasOwn(files,f.name))throw Error('Unexpected hosting content');
for(const [path,body] of Object.entries(files))await writeFile(new URL(path,out),body);
console.log('Registration matches. Closed landing page built locally. No deployment.');
