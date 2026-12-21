import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

test('connection preparation and default plan never grant Firestore access',t=>{
  const dir=mkdtempSync(join(tmpdir(),'fake-cloud-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  writeFileSync(join(dir,'gcloud'),`#!/bin/bash
echo "$*" >&2
case "$*" in
 "config get-value project") echo "$PROJECT";;
 "projects describe "*) echo 123456;;
 *"providers create-oidc "*) echo "\${!#}" | cut -d= -f2- > "$STATE";;
 *"providers describe "*) cat "$STATE";;
 *"roles describe "*) echo "$ROLE";;
esac
`,{mode:0o700});
  const run=(arg='',env={})=>spawnSync('bash',['ops/live/backup-access.sh',arg],{
    encoding:'utf8',env:{PATH:dir+':/usr/bin:/bin',PROJECT:'care-records-live',STATE:join(dir,'condition'),
    ROLE:'{"includedPermissions":["datastore.entities.list","datastore.entities.get"]}',...env}});
  assert.equal(run().stderr,'');
  assert.notEqual(run('--prepare-identity',{PROJECT:'val-care-beta'}).status,0);
  const setup=run('--prepare-identity');
  assert.equal(setup.status,0);
  assert.doesNotMatch(setup.stderr,/projects add-iam-policy-binding|keys create/);
  assert.match(setup.stderr,/assertion.event_name=='schedule'/);
  assert.match(setup.stderr,/daily-backup\.yml@refs\/heads\/main/);
  const bad=run('--grant-read',{ROLE:'{"includedPermissions":["datastore.entities.update"]}'});
  assert.notEqual(bad.status,0);
  assert.doesNotMatch(bad.stderr,/projects add-iam-policy-binding/);
  const grant=run('--grant-read');
  assert.equal(grant.status,0);
  assert.match(grant.stderr,/projects add-iam-policy-binding.*databases\/\(default\)/);
});
