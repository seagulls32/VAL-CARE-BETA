import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {testMail} from '../ops/spark/test-mail.mjs';
const apiKey=readFileSync('index.html','utf8').match(/apiKey:'([^']+)'/)[1];
test('mail trial only targets a fresh beta alias',async()=>{
  for(const mode of ['wrong','missing','duplicate','success','failed']){
    const email='fixture+caretest@gmail.com';
    let calls=0;
    const run=()=>testMail(email,async(url,opts)=>{
      calls++;
      if(calls===1){
        assert.ok(url.startsWith('https://firebase.googleapis.com/v1beta1/projects/val-care-beta/webApps/'));
        assert.equal(opts.headers.Authorization,'Bearer fake');
        if(mode==='missing')return new Response(null,{status:404});
        return Response.json({projectId:mode==='wrong'?'wrong':'val-care-beta',apiKey});
      }
      assert.equal(JSON.parse(opts.body).email,email);
      if(calls===2){
        assert.ok(url.endsWith('/projects/val-care-beta/accounts'));
        return mode==='duplicate'?Response.json({error:{message:'EMAIL_EXISTS'}},{status:400}):Response.json({localId:'fixture'});
      }
      assert.equal(opts.headers.Authorization,undefined);
      assert.equal(JSON.parse(opts.body).requestType,'PASSWORD_RESET');
      return new Response(null,{status:mode==='failed'?400:200});
    },()=> 'fake');
    if(mode==='wrong')await assert.rejects(run);
    else if(mode==='missing')assert.match(await run(),/404/);
    else assert.match(await run(),mode==='duplicate'?/Already registered/:mode==='failed'?/unconfirmed/:/requested/);
    assert.equal(calls,['wrong','missing'].includes(mode)?1:mode==='duplicate'?2:3);
  }
});
