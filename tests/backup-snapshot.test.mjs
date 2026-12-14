import {test} from 'node:test';
import assert from 'node:assert/strict';
import {collectSnapshot,collections} from '../scripts/backup-snapshot.mjs';
const readTime='2026-12-12T00:00:00Z';
test('snapshot preserves typed fields and all collection pages',async()=>{
 const fields={createdAt:{timestampValue:readTime},fluid:{integerValue:'125'}};
 const reader=async ({collection,pageToken,readTime:time})=>{
  assert.equal(time,readTime);
  if(collection!=='sharedCare')return {};
  return {documents:[{name:'projects/demo/databases/(default)/documents/sharedCare/'+(pageToken?'second':'first'),fields}],...(!pageToken?{nextPageToken:'next'}:{})};
 };
 const snapshot=await collectSnapshot(reader,readTime);
 assert.deepEqual(Object.keys(snapshot.collections),collections);
 assert.equal(snapshot.collections.sharedCare.length,2);
 assert.deepEqual(snapshot.collections.sharedCare[0].fields,fields);
 await assert.rejects(collectSnapshot(async()=>{throw Error('Unavailable');},readTime));
 await assert.rejects(collectSnapshot(async()=>({nextPageToken:'repeat'}),readTime));
});
