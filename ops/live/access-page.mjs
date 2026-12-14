// Assemble in memory only. Never write this variant into beta Hosting.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';

export async function accessPage(config) {
  const demo=config.projectId==='demo-care-access' && config.apiKey==='demo-key';
  if(!demo){
    const digest=createHash('sha256').update(JSON.stringify(config,Object.keys(config).sort())).digest('hex');
    if(digest!=='6cad84a5d4fca15135d0cc350810717c6f706603d4fd2db044d99b75e69547d8')
      throw Error('Unexpected registration');
  }
  let html=await readFile('hosting/index.html','utf8');
  function change(pattern,replacement){
    const next=html.replace(pattern,()=>replacement);
    if(next===html)throw Error('Unexpected application build');
    html=next;
  }
  change(/const localTest = .*\nconst app=initializeApp\(.*\),auth=getAuth\(app\)/,
    `const localTest=${demo};
    if(${demo?"location.hostname!=='127.0.0.1'":"location.origin!=='https://care-records-live.web.app'"})throw Error('Unexpected host');
    const app=initializeApp(${JSON.stringify(demo?{projectId:'demo-care-access',apiKey:'demo-key'}:config)}),auth=initializeAuth(app,{persistence:inMemoryPersistence})`);
  change('import {getAuth,','import {initializeAuth,getAuth,');
  change('const trustedBackend=false;', 'const trustedBackend=true;');
  change(/const ownerUid='[^']+';/,'const ownerUid=null;');
  change(/<link rel="manifest".*?<meta name="theme-color"/,'<meta name="theme-color"');
  change(/<header>.*?<\/header>/,'<header><h2>Care records</h2>Administrator access check</header>');
  change('Val\'s Care Record','Care records');
  change(/<aside>.*?<\/aside>/,'<aside>Setup in progress. Continue using the agreed care and medication records.</aside>');
  change('Sign in to access the fictional beta.','Sign in to check administrator access.');
  change('id="forgot"','id="forgot" hidden');
  change('await setPersistence(auth, browserSessionPersistence);','await setPersistence(auth, inMemoryPersistence);');
  change('const temporary=getAuth(secondary);','const temporary=initializeAuth(secondary,{persistence:inMemoryPersistence});');
  change('await careRequest(user,\'check\');',`await careRequest(user,'check');
      if(!current())return;
      startIdle('Administrator');
      if(!idleExpired)status('Administrator access confirmed. Care records remain closed. Please sign out.');
      return;`);
  change('form.reset();\n  } catch (error) {\n    status(error.code', 'form.reset();\n  } catch (error) {\n    form.reset();\n    status(error.code');
  change(/  startIdle\(user.uid===ownerUid[\s\S]*?\n}\);\n<\/script>/, '  lockAndSignOut();\n});\n</script>');
  change('function idleActivity(event){', "function idleActivity(event){if(event.target===$('logout'))return;");
  change('Sign-in failed. Check your email and password and try again.', 'Sign-in failed. Check your details or contact the administrator.');
  if(html.includes('val-care-beta'))throw Error('Unexpected beta reference');
  return html;
}
