import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSignOut} from '../scripts/sign-out.mjs';

for (const synchronous of [true,false]) {
  test('lock before '+(synchronous?'thrown error':'rejected sign-out')+' and permit retry',async()=>{
    const events=[];
    let attempts=0;
    const logout=createSignOut({
      lock:()=>events.push('locked'),
      status:message=>events.push(message),
      disconnect(){
        events.push('disconnect');
        if(++attempts===1){
          if(synchronous) throw Error('private');
          return Promise.reject(Error('private'));
        }
      }
    });
    await logout();
    assert.deepEqual(events,['locked','Session locked. Signing out…','disconnect',
      'Session locked. Sign-out failed; use Sign out to retry.']);
    await logout();
    assert.equal(attempts,2);
    assert.equal(events.at(-1),'disconnect');
  });
}
test('overlapping timeout and manual logout share one attempt',async()=>{
  const deferred=Promise.withResolvers();
  let calls=0;
  const logout=createSignOut({lock(){},status(){},disconnect(){calls++;return deferred.promise;}});
  const first=logout();
  await logout();
  assert.equal(calls,1);
  deferred.resolve();
  await first;
});
