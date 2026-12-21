// Apply the same changes to the release build and the pinned hosted page.
export function signInFeedback(page){
  function edit(from,to){
    if(page.split(from).length!==2)throw Error('Unexpected sign-in page');
    page=page.replace(from,()=>to);
  }
  edit("let timedOut=false;",`let timedOut=false,signInNotice='';
function loginMessage(text){
  status(text);
  if(!$('login').hidden)$('status').scrollIntoView({block:'nearest'});
}`);
  edit("document.activeElement?.blur();\n  button.disabled = true;",`document.activeElement?.blur();
  button.disabled = true;
  signInNotice='';
  loginMessage('Signing in…');`);
  edit("        form.reset();\n        if(error.code!=='auth/multi-factor-auth-required')throw error;",`        if(error.code!=='auth/multi-factor-auth-required')throw error;
        form.reset();`);
  edit(`    form.reset();
    status(error.code === 'auth/network-request-failed'
      ? 'Could not reach Firebase. Check your connection and try again.'
      : 'Sign-in failed. Check your details or contact the administrator.');`,`    form.password.value='';
    loginMessage(error.code==='auth/network-request-failed'?'Connection failed. Check your internet connection.':
      error.code==='auth/too-many-requests'?'Too many attempts. Wait before trying again.':
      ['auth/invalid-credential','auth/wrong-password','auth/user-not-found','auth/invalid-email'].includes(error.code)?
      'Sign-in failed. Check the email on your invitation and the password you set for this app.':
      'Sign-in unavailable. Contact the administrator.');`);
  edit("  $('login').hidden = !!user;",`  $('login').hidden = !!user;
  if(user)$('logout').before($('status'));
  else $('loginform').after($('status'));`);
  edit("    timedOut=false;\n    return;",`    if(signInNotice){
      loginMessage(signInNotice+(unconfirmed?' Sign-out could not be confirmed.':''));
      signInNotice='';
    }
    timedOut=false;
    return;`);
  edit("        await signOut(auth);\n        status('Activation requested. Wait five minutes, then sign in again.');",`        signInNotice='Activation requested. Wait five minutes, then sign in again.';
        await signOut(auth);`);
  edit("const refuse=()=>{if(current()&&!idleExpired)lockAndSignOut();};",`const refuse=()=>{
      if(current()&&!idleExpired){
        if(!opened)signInNotice='Sign-in succeeded but access could not be confirmed. Contact the administrator.';
        lockAndSignOut();
      }
    };`);
  edit("  }catch{if(current())lockAndSignOut();}",`  }catch{
    if(current()){
      signInNotice='Sign-in succeeded but account setup could not finish. Contact the administrator.';
      lockAndSignOut();
    }
  }`);
  edit('</style><header>', '#login #status{background:#fff2ce;color:#283f47;padding:12px;border-left:4px solid #a56c11;font-weight:bold}</style><header>');
  return page;
}
