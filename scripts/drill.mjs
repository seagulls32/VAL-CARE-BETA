import {readFile} from 'node:fs/promises';
import {decryptBackup} from './backup-crypto.mjs';
import {restoreDrill} from './recovery.mjs';

try{
  if(process.env.FIRESTORE_EMULATOR_HOST!=='127.0.0.1:8080')throw Error();
  const start=Date.now();
  const key=await readFile(process.env.RECOVERY_KEY_FILE);
  const archive=await readFile(process.env.FICTIONAL_ARCHIVE_FILE);
  const count=await restoreDrill(decryptBackup(archive,key));
  console.log(JSON.stringify({verifiedDocuments:count,elapsedMs:Date.now()-start,completed:new Date().toISOString()}));
}catch{
  console.error('Drill failed. Keep the target isolated and start the next drill with an empty emulator.');
  process.exitCode=1;
}
