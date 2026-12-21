import {rules} from '../invitations-only.mjs';
export function familyRules(until,legacy=false){
  if(!Number.isSafeInteger(until))throw Error('Missing expiry');
  const end='    match /{document=**}';
  if(!rules.includes(end))throw Error('Missing lock');
  return rules.replace(end, `    function admin(id) {
      let p = get(/databases/$(database)/documents/users/$(id)).data;
      let g = get(/databases/$(database)/documents/access/$(id)).data;
      let t = request.auth.token;
      return request.auth.uid == id && t.aud == 'care-records-live' && t.email_verified == true
        && t.firebase.sign_in_provider == 'password' && t.firebase.sign_in_second_factor == 'totp'
        && t.firebase.second_factor_identifier == g.factorId && g.factorId.size() > 0
        && g.uid == id && g.email == t.email && p.email == t.email && p.active == true
        && p.role == 'Administrator' && g.role == p.role && g.fullLog == true
        && t.auth_time * 1000 > g.revokedAt.toMillis() && t.auth_time * 1000 <= request.time.toMillis()
        && t.auth_time * 1000 > request.time.toMillis()-600000 && request.time.toMillis() < ${until};
    }
    match /familyPreview/{id} {
      allow get: if admin(id);
      allow create: if admin(id) && request.resource.data.keys().hasOnly(['at'])
        && request.resource.data.at == request.time
        && !exists(/databases/$(database)/documents/inviteRequests/$(id))
        && getAfter(/databases/$(database)/documents/inviteRequests/$(id)).data.createdAt == request.time;
    }
    match /inviteRequests/{id} {
      function family(d) {
        return d.keys().hasOnly(['actor','email','name','role','factorId','login','createdAt'])
          && d.actor == id && ${legacy?"d.role == 'Family'":"d.role in ['Family','Administrator']"} && d.createdAt == request.time
          && d.login == request.auth.token.auth_time && d.login * 1000 > request.time.toMillis()-240000
          && d.factorId == request.auth.token.firebase.second_factor_identifier
          && d.name is string && d.name.size()>0 && d.name.size()<=100
          && d.email is string && d.email.size()<=254 && d.email != request.auth.token.email.lower()
          && d.email.matches('[a-z0-9_+.-]+@[a-z0-9.-]+[.][a-z]+')
          && !exists(/databases/$(database)/documents/familyPreview/$(id))
          && getAfter(/databases/$(database)/documents/familyPreview/$(id)).data.at == request.time;
      }
      allow get: if admin(id);
      allow create: if admin(id) && family(request.resource.data);
    }
`+end);
}
