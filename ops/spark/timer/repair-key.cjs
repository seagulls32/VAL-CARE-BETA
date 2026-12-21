// Run from the private, cloned Apps Script directory. Never read worker credentials.
const fs = require('node:fs');
const {createHash} = require('node:crypto');
const expected = 'cc62e6e57f630f3bda82e1bfb4f9f057ae96c8ac58d867e2326f220c637f2c70';
async function repair() {
  const source = fs.readFileSync('Code.js','utf8');
  const line = "const key=PropertiesService.getScriptProperties().getProperty('CARE_WEB_KEY');";
  if (!source.includes("const project='care-records-live';") || source.split(line).length!==2)
    throw Error('Unexpected script or update already installed');
  const raw = require('node:child_process').execFileSync('curl',['-fsS','--max-time','20','https://care-records-live.web.app/__/firebase/init.json']);
  const {projectId,apiKey}=JSON.parse(raw);
  if(projectId!=='care-records-live'||createHash('sha256').update(apiKey).digest('hex')!==expected)
    throw Error('Registration mismatch');
  // Public web app identifier, never a password. Repair the property at next run.
  const updated=source.replace(line, 'const key='+JSON.stringify(apiKey)+';\n  const settings=PropertiesService.getScriptProperties();\n  if(settings.getProperty("CARE_WEB_KEY")!==key)settings.setProperty("CARE_WEB_KEY",key);');
  new (require('node:vm').Script)(updated);
  fs.copyFileSync('Code.js','Code.js.before-key');
  fs.writeFileSync('Code.js',updated);
  console.log('Firebase web configuration verified');
}
repair().catch(()=>{console.error('Update stopped. No upload.');process.exitCode=1;});
