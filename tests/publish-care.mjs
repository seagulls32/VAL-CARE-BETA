import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {candidate} from '../ops/live/candidate.mjs';
import {publish} from '../ops/live/publish-care.mjs';
import {familyRules} from '../ops/live/family/rules.mjs';
const {rules:content,index}=await candidate(JSON.parse(readFileSync('ops/live/web.local.json')));
const release='projects/care-records-live/releases/cloud.firestore';
const root='projects/care-records-live/rulesets/';
for(const scenario of ['publish','already released','failed hosting','concurrent change','unknown rules','wrong site']){
 test(scenario,async()=>{
  let active=scenario==='already released'?'new':'old',published=false,changed=false,verified=false;
  const request=async(path,method,body)=>{
   if(method==='POST'){
    assert.equal(body.source.files[0].content,content);
    return {name:root+'new'};
   }
   if(method==='PATCH'){
    assert.ok(verified);
    assert.equal(body.release.rulesetName,root+'new');
    active='new';changed=true;return {};
   }
   if(path.startsWith('/releases/'))return {name:release,rulesetName:root+active};
   return {source:{files:[{content:active==='new'?content:scenario==='unknown rules'?'unknown':familyRules(1700000000000)}]}};
  };
  const run=()=>publish({request,content,homepage:()=>scenario==='wrong site'?'unknown':active==='new'?index:
    readFileSync('ops/live/first-release/locked-site/index.html'),deploy:async()=>{published=true},
    verify:async()=>{if(scenario==='failed hosting')throw Error('failure');
     if(scenario==='concurrent change')active='other';
     verified=true}});
  if(['publish','already released'].includes(scenario))await run();
  else await assert.rejects(run());
  assert.equal(published,['publish','failed hosting','concurrent change'].includes(scenario));
  assert.equal(changed,scenario==='publish');
 });
}
