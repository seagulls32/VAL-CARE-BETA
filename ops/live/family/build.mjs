// Offline only. Build outside all existing hosting directories.
import {mkdtemp,readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
export async function build(){
  const dir=await mkdtemp(join(tmpdir(),'family-check-'));
  const dest=join(dir,'public');
  await mkdir(dest);
  for(const [name,hash] of Object.entries({
    app:'e230beda63c8689290e04b4c7e8b85248511132ba270e5621ccc390011b0ff57',
    auth:'32263577ef0864996c6d8257b6492aeb80c9618022043598794199b67cf9ebff',
    firestore:'27311a357b7768b3d1d2195d6cd71de3df13e69dd8416a7e07c00660b8b85f49'
  })){
    const file='firebase-'+name+'.js';
    const bytes=await readFile('hosting/'+file);
    if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Check Firebase SDK');
    await writeFile(join(dest,file),bytes);
  }
  for(const file of ['accounts','challenge','phone-login'])await copyFile('ops/spark/'+file+'.mjs',join(dest,file+'.mjs'));
  for(const name of ['index.html','invite.mjs'])await copyFile(new URL(name,import.meta.url),join(dest,name==='invite.mjs'?'invite.js':name));
  const {hosting}=JSON.parse(await readFile(new URL('../firebase.json',import.meta.url)));
  hosting.public='public';
  hosting.headers[0].headers.find(h=>h.key==='Content-Security-Policy').value=
    "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://firestore.googleapis.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
  hosting.headers.push({source:'**/*.mjs',headers:[{key:'Content-Type',value:'text/javascript'}]});
  await writeFile(join(dir,'firebase.json'),JSON.stringify({hosting}));
  return dir;
}
