import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';

const project = 'care-records-live';
const database = 'projects/' + project + '/databases/(default)';
const base = 'https://firestore.googleapis.com/v1/' + database;
const accounts = 'https://identitytoolkit.googleapis.com/v1/projects/' + project +
  '/accounts:batchGet?maxResults=2&fields=users(localId,email,emailVerified,disabled),nextPageToken';

function check(ok, message) {
  if (!ok) throw new Error(message);
}

export async function setup(selected, fingerprint, create, request) {
  check(selected === project, 'Wrong Cloud Shell project.');
  check(/^[a-f0-9]{64}$/.test(fingerprint), 'Invalid account fingerprint.');
  const db = await request(base);
  check(db.name === database && db.locationId === 'europe-west2' &&
    db.type === 'FIRESTORE_NATIVE', 'Unexpected database.');
  const result = await request(accounts);
  check(result.users?.length === 1 && !result.nextPageToken, 'Expected exactly one account.');
  const { localId: uid, email, disabled } = result.users[0];
  check(!disabled && typeof email === 'string' && email.includes('@') &&
    /^[A-Za-z0-9]{28}$/.test(uid) &&
    createHash('sha256').update(project + ':' + uid).digest('hex') === fingerprint,
    'Account check failed.');
  const sync = create === '--sync-email';
  check(sync || typeof create === 'boolean', 'Invalid mode.');
  if (sync) check(result.users[0].emailVerified === true && /@gmail\.com$/i.test(email),
    'Verified Gmail login required.');
  const name = database + '/documents/users/' + uid;
  const fields = {
    email: { stringValue: email },
    name: { stringValue: 'Administrator' },
    role: { stringValue: 'Administrator' },
    active: { booleanValue: true },
    createdBy: { stringValue: uid }
  };
  const list = () => request(base + '/documents/users?pageSize=2');
  function verify(page, expected = fields) {
    const doc = page.documents?.[0];
    const { createdAt, ...stored } = doc?.fields ?? {};
    check(!page.nextPageToken && page.documents?.length === 1 && doc.name === name &&
      createdAt?.timestampValue && isDeepStrictEqual(stored, expected),
      'Unexpected profile state. Check Firestore before continuing.');
    return 'Administrator profile verified. No rules changed.';
  }
  const before = await list();
  if (sync) {
    const profile = before.documents?.[0];
    const previous = profile?.fields?.email;
    if (previous?.stringValue !== email) {
      check(profile?.updateTime && /@yahoo\.co\.uk$/i.test(previous?.stringValue),
        'Original profile missing or unexpected.');
      verify(before, { ...fields, email: previous });
      await request(base + '/documents:commit', { writes: [{
        update: { name, fields: { email: fields.email } },
        updateMask: { fieldPaths: ['email'] },
        currentDocument: { updateTime: profile.updateTime }
      }] });
    }
    verify(await list());
    return 'Verified Gmail matches original active administrator. No rules changed.';
  }
  if (before.nextPageToken || before.documents?.length) return verify(before);
  if (!create) return 'Checks passed. No profile created.';
  await request(base + '/documents:commit', { writes: [{
    update: { name, fields },
    currentDocument: { exists: false },
    updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }]
  }] });
  return verify(await list());
}

function cloud(...args) {
  return execFileSync('gcloud', args, {
    encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']
  }).trim();
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const selected = cloud('config', 'get-value', 'project');
    const token = cloud('auth', 'print-access-token');
    const message = await setup(selected, process.argv[2], process.argv[3] === '--sync-email' ? '--sync-email' : process.argv[3] === '--create',
      async (url, body) => {
        const response = await fetch(url, {
          method: body ? 'POST' : 'GET', redirect: 'error',
          headers: { 'x-goog-user-project': project, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
          body: JSON.stringify(body), signal: AbortSignal.timeout(30000)
        });
        check(response.ok, new URL(url).hostname + ' HTTP ' + response.status);
        return response.json().catch(() => { throw new Error('Invalid service response.'); });
      });
    console.log(message);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
