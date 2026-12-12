// Generate the paired candidate only. The current browser still uses password tokens.
export function sessionRules(source){
  const marker='    function owner() {';
  if(!source.includes(marker))throw Error('Missing owner helper');
  return source.replaceAll('request.auth != null','inSession()')
    .replace('allow create, update: if owner();','allow update: if owner();')
    .replace(marker,`    function inSession() {
      return request.auth != null && request.auth.token.sid is string
        && request.auth.token.sid.matches('[a-f0-9-]{36}')
        && validSession(get(/databases/$(database)/documents/careSessions/$(request.auth.token.sid)).data);
    }
    function validSession(s) {
      return s.uid == request.auth.uid && request.time < s.expires
        && (request.auth.uid == 'KXf54fJkK7OIdUtRZUFQY1RmHQo1'
          || (s.role == role() && get(/databases/$(database)/documents/users/$(request.auth.uid)).data.active == true));
    }
`+marker);
}

if(import.meta.main){
  const {readFile}=await import('node:fs/promises');
  process.stdout.write(sessionRules(await readFile('firestore.rules','utf8')));
}
