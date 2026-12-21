import {readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
export async function addHomeScreen(root){
const dir=join(root,'public');
const file=join(dir,'index.html');
const page=await readFile(file,'utf8');
const anchor='<meta name="theme-color"';

const links='<link rel="manifest" href="/manifest.webmanifest"><link rel="apple-touch-icon" sizes="180x180" href="/icons/val-180.png"><link rel="icon" type="image/png" sizes="48x48" href="/icons/val-48.png"><link rel="icon" type="image/png" sizes="192x192" href="/icons/val-192.png"><meta name="apple-mobile-web-app-title" content="Val Care">';
if(page.split(anchor).length!==2||page.includes('rel="manifest"')&&!page.includes(links+anchor))throw Error('Unexpected page');
await mkdir(join(dir,'icons'));
for(const path of ['manifest.webmanifest',...[48,180,192,512].map(n=>'icons/val-'+n+'.png')])
  await copyFile(new URL('../../'+path,import.meta.url),join(dir,path));
await writeFile(file,page.includes(links+anchor)?page:page.replace(anchor,links+anchor));
const {hosting}=JSON.parse(await readFile(new URL('firebase.json',import.meta.url)));
hosting.public='public';
hosting.cleanUrls=true;
hosting.headers[0].headers.find(h=>h.key==='Content-Security-Policy').value=
  "default-src 'none'; img-src 'self'; manifest-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
hosting.headers[0].headers.push({key:'X-Robots-Tag',value:'noindex, nofollow'});
hosting.headers.push({source:'**/*.mjs',headers:[{key:'Content-Type',value:'text/javascript'}]},
 {source:'/manifest.webmanifest',headers:[{key:'Content-Type',value:'application/manifest+json'}]});
return hosting;
}
