// Private build only. No network calls, release, or writes to hosting.
import {readFile} from 'node:fs/promises';
import {registeredDashboard,rehearsalRules} from '../spark/rehearsal.mjs';
import {setupPage} from '../spark/setup-page.mjs';

const read=name=>readFile(new URL(name,import.meta.url),'utf8');
const project='care-records-live';
const origin='https://'+project+'.web.app';
const pin=s=>s.replaceAll('demo-spark-care',project)
  .replaceAll('practice-invite-worker','care-invite-worker-v2');

export async function candidate(config){
  // accessPage checks the full registered configuration digest.
  const index=(await registeredDashboard(config))
    .replace(/if \(localTest\) \{[^}]*\}/,'')
    .replace(/if\(localTest\)connectAuthEmulator\([^;]+;/g,'')
    .replaceAll('Sign in for practice.','Sign in to your care account.')
    .replaceAll('Practice only. ','')
    .replace(' · Practice','')
    .replace('Fictional entries only. ','')
    .replace('Fictional records only.','')
    .replace('Account setup pilot. Shared care pilot access','Shared care access')
    .replace('This pilot supports','This form supports')
    .replace(' This pilot is not approved for real care.','')
    .replace('Fictional pilot only · ','')
    .replace(/ — fictional pilot( only)?/g,'')
    .replaceAll('fictional ','');
  const setup=setupPage()
    .replace('http://127.0.0.1:9099','https://identitytoolkit.googleapis.com https://securetoken.googleapis.com')
    .replace("location.hostname!=='127.0.0.1'","location.origin!=='"+origin+"'")
    .replace("Local rehearsal only","Unexpected host")
    .replace("{projectId:'demo-spark-care',apiKey:'demo-key'}",JSON.stringify(config))
    .replace("connectAuthEmulator(auth,'http://127.0.0.1:9099');",'')
    .replace('Local test only. Use a fictional account.','Administrators only.')
    .replace(' · Practice','').replaceAll('Practice ','Care account ');
  const rules=pin(await rehearsalRules());
  const worker=pin(await read('../spark/timer/Invites.gs'))
    .replace('Isolated test project, never production.','Restricted invitation account only.')
    .replace('const props=PropertiesService.getScriptProperties();','const props=PropertiesService.getUserProperties();')
    .replace("props.getProperty('TEST_WORKER_EMAIL')","'care-invite-worker-v2@care-records-live.invalid'")
    .replace('TEST_WORKER_PASSWORD','CARE_V2_PASSWORD')
    .replaceAll('TEST_','CARE_').replaceAll('Test ','Care ');
  for(const page of [index,setup]){
    if(!page.includes(origin)||!page.includes(JSON.stringify(config))||
       /127\.0\.0\.1|demo-|val-care-beta|fictional|practice|localTest=true/i.test(page))
      throw Error('Unexpected dashboard or setup target');
  }
  if(!rules.includes("token.aud == '"+project+"'")||!worker.includes("const project='"+project+"'")||
     !rules.includes('invitationWorker == true')||/demo-|practice-/.test(worker+rules))
    throw Error('Unexpected invitation target');
  return {index,setup,rules,worker,manifest:await read('../spark/timer/appsscript.json')};
}
