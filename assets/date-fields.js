/* Dates and times typed by hand.
   The browser reports a date after every digit of its year ("0002", "0020", "0202", "2026"). A page that saved, loaded
   or drew itself again on each report kept the first digit and lost the rest: "30 Dec 2" instead of 30 Dec 2026.
   Here the page hears of a typed date once: when the typing has stopped and the year is complete, or when the field is
   left. A date picked from the calendar is passed on at once. Covers every date field, also those drawn later. */
(function(){
  'use strict';
  const TYPES=['date','time','datetime-local','month','week'],PAUSE=700;
  const isField=el=>!!el&&el.tagName==='INPUT'&&TYPES.includes(el.type);
  // An empty field and a time have no year; a year is complete from 1900 to 2199.
  const complete=v=>!/-/.test(v)||/^(19|20|21)\d\d-/.test(v);
  const states=new WeakMap();
  const stateOf=el=>{let s=states.get(el);if(!s)states.set(el,s={was:el.value,typing:false,waiting:false,passing:false,timer:0,note:null});return s;};

  function hold(e){
    const el=e.target;if(!isField(el))return;
    const s=stateOf(el);if(s.passing)return;
    clearTimeout(s.timer);
    if(!s.typing&&complete(el.value)){s.waiting=false;quiet(s);return;}   // picked from the calendar, or set by the page
    e.stopImmediatePropagation();
    s.waiting=true;
    // An empty value while typing means a part was deleted to type it again: it counts only when the field is left.
    if(el.value&&complete(el.value))s.timer=setTimeout(()=>pass(el),PAUSE);
  }
  function pass(el){
    const s=stateOf(el);clearTimeout(s.timer);
    if(!s.waiting)return;
    s.waiting=false;s.was=el.value;if(!el.isConnected)return;
    s.passing=true;
    try{el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}finally{s.passing=false;}
  }
  /* Enter, or the field is left. A year typed as 26 is completed when it can only be this year or the next one.
     Any other half-typed date is not kept: the field goes back to what it was, and says so. */
  function finish(el){
    const s=stateOf(el),half=!!(el.validity&&el.validity.badInput);
    if(/-dob$/.test(el.id)||(!half&&complete(el.value)))return pass(el);   // a date of birth has its own check and message
    if(!half&&!s.waiting)return;   // an older record nobody touched
    const m=/^00(\d\d)(-.+)$/.exec(el.value),now=new Date().getFullYear(),year=m&&[now,now+1].find(y=>y%100===+m[1]);
    if(year){el.value=year+m[2];s.waiting=true;return pass(el);}
    clearTimeout(s.timer);s.waiting=false;
    const typed=/-(\d\d)-(\d\d)/.exec(el.value);
    if(!half||s.was)el.value=s.was;
    const what=el.type==='time'?'time':'date';
    say(el,s,s.was?'The '+what+' typed was not complete, so it was not changed.'
      :half?'The '+what+' is not complete yet.'
      :'The year was not complete. Type the date again'+(typed?', for example '+typed[2]+'/'+typed[1]+'/'+now:'')+'.');
  }
  function say(el,s,text){
    quiet(s);
    const n=s.note=document.createElement('span');n.className='date-note';n.setAttribute('role','alert');n.textContent=text;
    n.style.cssText='display:block;margin-top:4px;font-size:12px;font-weight:700;line-height:1.35;color:#d92d20;';
    el.insertAdjacentElement('afterend',n);
  }
  function quiet(s){if(s.note){s.note.remove();s.note=null;}}

  // The window hears of it first, so nothing on the page acts on half a date.
  window.addEventListener('input',hold,true);
  window.addEventListener('change',hold,true);
  window.addEventListener('keydown',e=>{
    const el=e.target;if(!isField(el)||e.ctrlKey||e.metaKey||e.altKey)return;
    if(e.key==='Enter')return finish(el);
    if(!/^\d$/.test(e.key)&&!['Backspace','Delete','ArrowUp','ArrowDown','Unidentified'].includes(e.key))return;
    const s=stateOf(el);if(!s.waiting)s.was=el.value;
    s.typing=true;quiet(s);
  },true);
  window.addEventListener('pointerdown',e=>{if(isField(e.target))stateOf(e.target).typing=false;},true);
  // Going to another window for a moment is not leaving the field.
  window.addEventListener('focusout',e=>{if(isField(e.target)&&document.hasFocus()){finish(e.target);stateOf(e.target).typing=false;}},true);
})();
