import {applicationDefault} from 'firebase-admin/app';
import {runBackup} from './run-backup.mjs';

try{
  await runBackup(process.env,()=>applicationDefault().getAccessToken());
  console.log('Encrypted snapshot verified');
}catch{
  console.error('Val Care backup failed. Check the private backup service.');
  process.exitCode=1;
}
