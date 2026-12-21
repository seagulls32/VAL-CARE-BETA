// Keep the form scrollable when the visual viewport shrinks under a keyboard.
export function phoneLogin(form){
  const password=form.elements.password,button=form.querySelector('button');
  let frame;
  function reveal(){
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>{
      if(!form.contains(document.activeElement)||!password.value||!button.getClientRects().length)return;
      const view=window.visualViewport;
      const bottom=view?view.offsetTop+view.height:innerHeight;
      const overflow=button.getBoundingClientRect().bottom+16-bottom;
      if(overflow>0)window.scrollBy(0,overflow);
    });
  }
  for(const name of ['input','change','focusin'])form.addEventListener(name,reveal);
  window.visualViewport?.addEventListener('resize',reveal);
  window.addEventListener('resize',reveal);
}
