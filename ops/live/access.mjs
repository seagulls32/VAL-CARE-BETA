import {createHash} from 'node:crypto';
import {handler} from '../../server/handler.mjs';

// Server-only. Never send the expected fingerprint to the browser.
export function accessHandler(app, fingerprint) {
  const project=app.options.projectId;
  const demo=project==='demo-care-access' &&
    process.env.FIRESTORE_EMULATOR_HOST==='127.0.0.1:8080' &&
    process.env.FIREBASE_AUTH_EMULATOR_HOST==='127.0.0.1:9099';
  if(!demo && (project!=='care-records-live'||process.env.FIRESTORE_EMULATOR_HOST||
    process.env.FIREBASE_AUTH_EMULATOR_HOST))throw Error('Unexpected access environment');
  if(typeof fingerprint!=='string'||!/^[a-f0-9]{64}$/.test(fingerprint))
    throw Error('Administrator identity required');
  return handler(getAuth(app),getFirestore(app),uid=>
    createHash('sha256').update(project+':'+uid).digest('hex')===fingerprint);
}
import {getAuth} from 'firebase-admin/auth';
import {getFirestore} from 'firebase-admin/firestore';
