/* 2027 look for current-version pages shown inside Stoma Roster 2027
   (index.html?embed=1 in a frame). Does nothing unless html.ws-embed is set,
   so the current version itself is unchanged.

   Presentation only — it never changes data, saving or behaviour:
   1. Palette: the current version's brand teal and navy become the 2027
      purple and navy, in its stylesheets and in markup it builds later.
      Status colours and codes (red, amber, green, blue, the outcome colours,
      Overseas #0f766e, TIL-In cyan, Schedule 5 "Collected", each nurse's
      caseload colour, the Handover and roster codes) are not in the map and
      stay as they are,
      and print-only rules are left alone, so paper copies look the same
      from either version.
   2. Icons: an emoji at the start of a button, heading, tab, chip or note is
      shown as a 2027 line icon. An icon-only control keeps its emoji as hidden
      text, so what a screen reader announces does not change.
   3. Windows: when one opens, the 2027 page scrolls just enough to show this whole
      frame, so its buttons are never below the screen or behind the phone's bottom bar.
   4. One page kept open: 2027 changes pages inside this frame (window.wsEmbed) as the
      current version does, instead of loading the whole app again for every page.
   5. One line at the top: on a computer a page with buttons of its own writes its title
      beside them, in the place of the title of the 2027 page around it. */
(function(){
  'use strict';
  const root=document.documentElement;
  if(!root.classList.contains('ws-embed'))return;

  /* ---------- 1. palette ---------- */
  const HEX={
    // brand teal (both classic stylesheets) and its hover / darker inks → 2027 purple
    '0d7377':'7864c5','087f7b':'7864c5','176b73':'7864c5','08747b':'7864c5','0d747a':'7864c5','168179':'7864c5','14a085':'8f7fd3',
    '0a5c5f':'6a56b8','145a62':'6a56b8','0f5f63':'6a56b8','0b4e57':'6a56b8','0d5c66':'5b48b0',
    '0d5f63':'4c3a9e','185963':'4c3a9e','075962':'4c3a9e','075f62':'4c3a9e','0b5f63':'4c3a9e',
    '0d4f5a':'3b2d80','0d4f52':'3b2d80','0f4c4e':'3b2d80','114f52':'3b2d80','0f4f52':'3b2d80','13515d':'3b2d80','155e63':'3b2d80',
    '155e62':'3b2d80','0b585b':'3b2d80','08575a':'3b2d80','0b5454':'3b2d80','163d3b':'3b2d80','24655f':'3b2d80','0b4f52':'3b2d80',
    // teal tints → lilac tints
    'e8f5f4':'eeeaf8','e6f4f1':'eeeaf8','e9f7f5':'eeeaf8','e3f2f1':'eeeaf8','e7f6f4':'eeeaf8','d8f3ef':'eeeaf8',
    'd8eeeb':'eeeaf8','e7f4f2':'eeeaf8','e3f1f0':'eeeaf8','ddf1f0':'eeeaf8','e4f2f2':'eeeaf8','e0f3f1':'eeeaf8','dbe9e8':'eeeaf8',
    'f0faf9':'f6f4fc','f2faf9':'f6f4fc','f4fbfa':'f6f4fc','f0f9f8':'f6f4fc','eef9f8':'f6f4fc','f0fdfa':'f6f4fc',
    'edf8f7':'f6f4fc','eef7f6':'f6f4fc','f2fbfa':'f6f4fc','edf7f5':'f6f4fc','f0fbfa':'f6f4fc','f0f9f9':'f6f4fc','f1f8f8':'f6f4fc',
    'f3faf9':'f6f4fc','f4faf9':'f6f4fc','f3fafa':'f6f4fc','f6fbfb':'f6f4fc','f2fafa':'f6f4fc','f8fcfc':'f6f4fc','eefafa':'f6f4fc',
    'f0f8f8':'f6f4fc','f8fffe':'f6f4fc','fbffff':'f6f4fc',
    // teal borders → lilac borders
    'b5e0dd':'d6cdef','8fd4ce':'d6cdef','bfe6e2':'d6cdef','b7dedb':'d6cdef','cfe1de':'d6cdef','8fd3d0':'d6cdef','c8e6e4':'d6cdef','99f6e4':'d6cdef',
    'b7ddd9':'d6cdef','b5d7d4':'d6cdef','b7e4df':'d6cdef','a9cbd4':'d6cdef','d6e9e8':'d6cdef','b8ddda':'d6cdef','b9d7d7':'d6cdef',
    '9fd3cf':'d6cdef','99d5d0':'d6cdef','a7d8d3':'d6cdef','99d8d5':'d6cdef','c9dfe0':'d6cdef','cfe0df':'d6cdef','bfe0dd':'d6cdef',
    'd1e7e5':'d6cdef','cfe3e4':'d6cdef','a7d9d5':'d6cdef','abd8d7':'d6cdef','b3dedd':'d6cdef','c5dcdf':'d6cdef','5eead4':'b6a9e6',
    '77b8b3':'b6a9e6','8eb8c4':'b6a9e6','80bdb6':'b6a9e6','6aabaa':'b6a9e6',
    // table heads, section bars, text and navy → 2027 surface, ink and navy
    'deebef':'f0f3f8','eef4f4':'f0f3f8','173f45':'17263d','1a2e2d':'17263d','19334a':'17263d','123b48':'17263d',
    '1a2e4a':'14243d','173556':'14243d'
  };
  const RGB={};
  Object.keys(HEX).forEach(k=>{RGB[[0,2,4].map(i=>parseInt(k.slice(i,i+2),16)).join(',')]=HEX[k];});
  const toRgb=h=>[0,2,4].map(i=>parseInt(h.slice(i,i+2),16)).join(', ');
  const HEX_RE=/#([0-9a-f]{6})\b/gi,RGB_RE=/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,\s*[\d.]+\s*)?\)/g;
  function remap(v){
    if(v.indexOf('#')<0&&v.indexOf('rgb')<0)return v;
    return v.replace(HEX_RE,(m,h)=>{const n=HEX[h.toLowerCase()];return n?'#'+n:m;})
      .replace(RGB_RE,(m,r,g,b,a)=>{const n=RGB[r+','+g+','+b];return n?(a?'rgba('+toRgb(n)+a+')':'rgb('+toRgb(n)+')'):m;});
  }
  function remapStyle(st){
    for(let i=0;i<st.length;i++){
      const p=st[i],v=st.getPropertyValue(p);
      if(!v)continue;
      const n=remap(v);
      if(n!==v)st.setProperty(p,n,st.getPropertyPriority(p));
    }
  }
  const printOnly=m=>!!m&&/\bprint\b/i.test(m.mediaText)&&!/\b(screen|all)\b/i.test(m.mediaText);
  function remapRules(rules){
    for(const r of rules){
      if(printOnly(r.media))continue;
      if(r.style)remapStyle(r.style);
      if(r.cssRules)remapRules(r.cssRules);
    }
  }
  const doneSheets=new WeakSet();
  function remapSheet(sheet){
    if(!sheet||doneSheets.has(sheet))return;
    let rules;try{rules=sheet.cssRules;}catch(e){return;}   // other sites' sheets (fonts) cannot be read
    if(!rules)return;
    doneSheets.add(sheet);if(!printOnly(sheet.media))remapRules(rules);
  }
  const allSheets=()=>{for(const s of document.styleSheets)remapSheet(s);};

  /* ---------- 2. icons ---------- */
  const ICON={
    '🖨':'print','📋':'care','📍':'pin','⚠':'alert','🗑':'trash','📝':'edit','✏':'edit','✎':'edit','💬':'chat',
    '✕':'close','✖':'close','📧':'mail','✉':'mail','📨':'mail','📊':'analytics','📈':'analytics','📄':'file','🧾':'file',
    '➕':'plus','📅':'appointments','🗓':'appointments','📆':'appointments','👥':'patients','👤':'user','☎':'phone','📱':'phone',
    '🗂':'folder','📁':'folder','📂':'folder','🗄':'folder','🔔':'bell','🔄':'refresh','↻':'refresh','🔁':'refresh',
    '📚':'book','💊':'pill','🕘':'clock','🕒':'clock','⏳':'clock','⏰':'clock','⏱':'clock','🔎':'search','🔍':'search','↗':'external',
    '📤':'upload','⬆':'upload','📥':'download','💾':'save','📸':'camera','📷':'camera','📦':'inventory','🔒':'lock','🔐':'lock',
    '🏷':'tag','🪪':'idCard','✅':'check','✔':'check','✓':'check','🩺':'stethoscope','🏥':'hospital','🩹':'bandage',
    '🌍':'globe','🗺':'map','🚫':'ban','⛔':'ban','❓':'help','👜':'stomaPouch','🔗':'link','🖼':'image','🏘':'home','↩':'undo','↺':'undo',
    '⬇':'download','ℹ':'info','🧪':'flask','🎉':'check','📎':'paperclip','🚪':'door','✋':'hand','😴':'moon','🏠':'home','🔩':'rod'
  };
  const esc=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const LEAD=new RegExp('^(\\s*)('+Object.keys(ICON).sort((a,b)=>b.length-a.length).map(esc).join('|')+')\\uFE0F?[ \\u00A0]?','u');
  const QUICK=/^\s*[\u2190-\u2BFF\uD83C-\uD83E]/;
  // Where an emoji works as an icon: controls, headings, tabs, chips, labels and notes.
  const CHROME='button,a,summary,h1,h2,h3,h4,h5,h6,th,label,legend,[role=button],[role=tab],[class*=btn],[class*=title],[class*=head],'+
    '[class*=chip],[class*=pill],[class*=badge],[class*=tag],[class*=note],[class*=banner],[class*=empty],[class*=icon],[class*=legend],[class*=label],[class*=hint],.pd-rep-h,.jenc-tl-event';
  const SKIP='input,textarea,select,option,script,style,svg,[contenteditable=""],[contenteditable=true],.wse-sr,.wse-keep';
  function iconFor(name){
    const s=window.WSIcons.svg(name,'wse-ic');
    // Drawn without the 2027 stylesheet too (e.g. in a print window).
    s.setAttribute('width','1em');s.setAttribute('height','1em');s.setAttribute('fill','none');s.setAttribute('stroke','currentColor');
    s.setAttribute('stroke-width','2');s.setAttribute('stroke-linecap','round');s.setAttribute('stroke-linejoin','round');
    return s;
  }
  // Icons this script drew, by the text they stand for: if the page later
  // rewrites that text, the old icon goes before a new one is drawn.
  const drawn=new WeakMap();
  function iconText(t){
    const old=drawn.get(t);
    if(old){
      if(old.data===t.data)return;            // still the text this script left
      old.nodes.forEach(n=>n.remove());drawn.delete(t);
    }
    const d=t.data;
    if(!d||!QUICK.test(d))return;
    const p=t.parentElement;
    if(!p||p.closest(SKIP)||!p.closest(CHROME))return;
    const m=LEAD.exec(d);if(!m)return;
    const name=ICON[m[2]];if(!name||!window.WSIcons.has(name))return;
    const rest=d.slice(m[0].length);
    const icon=iconFor(name);
    if(!rest.trim()&&!(p.textContent||'').replace(m[0],'').trim()){
      // Icon only: the emoji stays as hidden text, so the control keeps its name.
      const sr=document.createElement('span');sr.className='wse-sr';sr.textContent=m[2];
      p.insertBefore(icon,t);p.insertBefore(sr,t);t.data=rest;drawn.set(t,{nodes:[icon,sr],data:t.data});
    }else{
      p.insertBefore(icon,t);t.data=m[1]+rest;drawn.set(t,{nodes:[icon],data:t.data});
    }
  }
  function iconTree(node){
    if(!window.WSIcons)return;
    if(node.nodeType===3){iconText(node);return;}
    if(node.nodeType!==1)return;
    const w=document.createTreeWalker(node,NodeFilter.SHOW_TEXT,{acceptNode:n=>QUICK.test(n.data)?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_SKIP});
    const list=[];for(let n=w.nextNode();n;n=w.nextNode())list.push(n);
    list.forEach(iconText);
  }

  /* ---------- markup built later ---------- */
  function styleTree(node){
    if(node.nodeType!==1)return;
    if(node.hasAttribute('style'))remapStyle(node.style);
    node.querySelectorAll('[style]').forEach(el=>remapStyle(el.style));
    if(node.tagName==='STYLE')remapSheet(node.sheet);
    else if(node.tagName==='LINK'&&node.rel==='stylesheet'){if(node.sheet)remapSheet(node.sheet);else node.addEventListener('load',()=>remapSheet(node.sheet),{once:true});}
    else node.querySelectorAll('style').forEach(s=>remapSheet(s.sheet));
  }
  let mo=null,redrawn=null;   // redrawn: section 5 looks again after the page was drawn
  function handle(recs){
    for(const r of recs){
      if(r.type==='childList')r.addedNodes.forEach(n=>{styleTree(n);iconTree(n);});
      else if(r.type==='attributes'){if(r.target.style)remapStyle(r.target.style);}
      else if(r.type==='characterData')iconText(r.target);
    }
    mo.takeRecords();   // only this function's own changes are pending here
    if(redrawn)redrawn();
  }
  function start(){
    allSheets();
    styleTree(document.body);
    iconTree(document.body);
    mo=new MutationObserver(handle);
    mo.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['style']});
  }
  // The 2027 icon set, loaded only in this view.
  const icons=document.createElement('script');
  icons.src='assets/workspace-2027/icons.js?v=2027.6.7';
  icons.onload=()=>{if(document.body)iconTree(document.body);};
  document.head.appendChild(icons);

  // 2027 keeps this page beside its own ones: out of sight while Today, Analytics … is on screen.
  const resting=()=>{try{const h=window.frameElement&&window.frameElement.parentElement;return !!h&&h.id==='ws-frame-host'&&!h.classList.contains('is-shown');}catch(e){return false;}};

  /* ---------- 3. windows ---------- */
  function watchWindows(){
    const seen=new MutationObserver(ms=>{
      if(!resting()&&ms.some(m=>m.target.classList.contains('open')))try{window.frameElement&&window.frameElement.scrollIntoView({block:'nearest'});}catch(e){}
    });
    ['mo','mo2'].forEach(id=>{const el=document.getElementById(id);if(el)seen.observe(el,{attributes:true,attributeFilter:['class']});});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watchWindows,{once:true});else watchWindows();
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
  window.addEventListener('load',allSheets,{once:true});

  /* ---------- 4. one page kept open inside 2027 ---------- */
  // Stoma Roster 2027 keeps this page open and asks it to show another page, to step back
  // inside, or whether the nurse may go elsewhere (typed text is never dropped without a
  // question). Nothing here changes data, or how anything is saved.
  if(window.top===window)return;   // the Handover in a tab of its own has no 2027 page around it
  const $=id=>document.getElementById(id);
  const isOpen=id=>!!$(id)&&$(id).classList.contains('open');
  const activePage=()=>{const el=document.querySelector('.page.active');return el?el.id.replace(/^page-/,''):'';};
  let ready=false,serial=0;
  const say=m=>{try{window.parent.postMessage(Object.assign({serial},m),location.origin);}catch(e){}};

  /* Which page is on screen. An admission, the letters and an Encounter belong to the page
     they were opened from: that is the address a reload, or Back, returns to. */
  const SUB={'care-episode':'Inpatient admission','discharge-letters':'Discharge letters','jason-encounters':'Encounter'};
  let under='';
  function view(){
    const name=activePage();
    try{
      if(name==='patient-record')under='record:'+patientRecordTargetId;
      else if(name==='care-episode')under='record:'+careEpisodeView.patientId;
      else if(name==='discharge-letters')under='record:'+dischargeArchiveContext.patientId;
      else if(name&&!SUB[name])under=name==='roster'&&root.classList.contains('ws-view-ottil')?'overtime':name;
    }catch(e){}
    return {tab:under,sub:SUB[name]?name:'',title:SUB[name]||(name==='patient-record'?'Patient record':''),label:TAB_LABELS[name]||''};
  }
  let told='',awaited='';   // awaited: a record asked for; until it is on screen the page before it is still there
  function tell(){
    const v=view(),key=v.tab+'|'+v.sub;
    if(!ready||!v.tab||key===told||(awaited&&v.tab!==awaited))return;
    told=key;awaited='';
    const rec=/^record:(.+)$/.exec(v.tab);
    try{history.replaceState(null,'',location.pathname+'?stay=1&embed=1'+(v.tab==='overtime'?'&view=ottil#tab=roster':rec?'#patient='+encodeURIComponent(rec[1]):'#tab='+v.tab));}catch(e){}
    say({type:'page-shown',tab:v.tab,title:v.title,label:v.label});
  }

  /* Typed and not saved: a window, or a form that starts empty again when it is opened again.
     Searches and filters are left out, and so are fields that save by themselves (the Handover,
     Daily Attendance) or keep a draft (ESRF, Printing Press), windows marked data-no-loss (what is
     chosen there is saved at once, or is only a print setting), and the nurse's name on Change of
     Duty (it stays there after recording). The Encounter and the weekly order know it themselves. */
  const FORMS=['add-patient','siting-book','patient-record','care-episode'];
  const STAYS=['cod'];   // stays filled in while the app is open: asked only when this whole page goes
  const FIELD='input,textarea,select,[contenteditable="true"],[contenteditable=""]',ASIDE=/search|filter|\bfind\b|sort|^cod-\w-staff/i;
  const isField=e=>e.matches(FIELD)&&!e.closest('[data-no-loss]')&&!/^(search|hidden|button|submit|reset)$/.test(e.type||'')&&!ASIDE.test([e.id,e.name,e.placeholder,e.getAttribute('aria-label')].join(' '));
  const reads=box=>[...box.querySelectorAll(FIELD)].filter(isField).map(e=>/^(checkbox|radio)$/.test(e.type)?String(e.checked):e.value===undefined?e.textContent:e.value).join('\u0001');
  // The form of a stoma formed at a sited patient's operation is drawn on the Siting page, which is otherwise a list.
  const stomaForm=()=>{try{return sitingStomaCtx&&document.querySelector('#page-siting.active .pf-newop');}catch(e){return null;}};
  const forms=new Map();   // the box → what it read before the nurse touched it, and whether anything was typed
  function boxOf(el){
    if(!el||!el.closest)return null;
    const win=['mb2','mb'].map($).find(b=>b&&b.contains(el));if(win)return win;
    const page=el.closest('.page.active'),form=stomaForm();if(form&&form.contains(el))return form;
    return page&&FORMS.concat(STAYS).includes(page.id.replace(/^page-/,''))?page:null;
  }
  const begin=e=>{const b=boxOf(e.target);if(b&&!forms.has(b))forms.set(b,{was:reads(b),typed:false});};
  const typing=e=>{if(!e.isTrusted||!e.target.matches||!isField(e.target))return;left=false;const b=boxOf(e.target);if(b){if(!forms.has(b))forms.set(b,{was:'',typed:true});forms.get(b).typed=true;}};
  ['pointerdown','focusin'].forEach(t=>document.addEventListener(t,begin,true));
  ['input','change'].forEach(t=>document.addEventListener(t,typing,true));
  const changed=b=>{const f=b&&forms.get(b);return !!f&&f.typed&&b.isConnected&&reads(b)!==f.was;};
  // "Is this a complication?" answered in a visit and not saved yet counts too.
  const answered=b=>!!b&&!!b.querySelector('.cf-new,.cf-done');
  const windowTyped=()=>(isOpen('mo2')&&changed($('mb2')))||(isOpen('mo')&&(changed($('mb'))||answered($('mb'))));
  // What was typed on the pages is done with (all: also what stays filled in while the app is open).
  const forget=all=>[...forms.keys()].forEach(b=>{if(all||!STAYS.some(n=>b===$('page-'+n)))forms.delete(b);});
  let left=false;   // the nurse chose to leave the weekly order without saving it
  function pageTyped(all){
    const name=activePage();
    try{if(!left&&name==='ordering'&&ClinicOrdering.isDirty())return true;}catch(e){}
    try{if((all||name==='bell')&&!left&&Pages2027.typed())return true;}catch(e){}   // a to-do or reminder not added yet
    return changed(stomaForm())||FORMS.filter(n=>n===name).concat(all?STAYS:[]).some(n=>changed($('page-'+n)));
  }
  const ASK='You have typed something here that is not saved. Leave without saving it?';
  // Opening an email counts as leaving the page for the browser, and nothing is lost there.
  let mailing=false;
  document.addEventListener('click',e=>{
    if(!e.target.closest||!e.target.closest('a[href^="mailto:"],a[href^="tel:"]'))return;
    mailing=true;setTimeout(()=>{mailing=false;},300);
  },true);
  window.addEventListener('beforeunload',e=>{if(!mailing&&(windowTyped()||pageTyped(true))){e.preventDefault();e.returnValue='';}});

  function closeWindows(){
    if(isOpen('mo2'))closeMo2();
    if(isOpen('mo')){modalCloseGuard=null;closeModal();}
    ['mb','mb2'].forEach(id=>forms.delete($(id)));
  }
  // Closes the open window as its own Cancel would. false: the nurse wants to stay.
  function leaveWindows(){
    if(!isOpen('mo')&&!isOpen('mo2'))return true;
    if(isOpen('mo')&&typeof modalCloseGuard==='function'){if(!modalCloseGuard())return false;}
    else if(windowTyped()&&!window.confirm(ASK))return false;
    closeWindows();return true;
  }
  // '' : nothing typed; 'dropped': the nurse leaves it; false: the nurse wants to stay.
  function leavePage(all){
    if(!pageTyped(all))return '';
    if(!window.confirm(ASK))return false;
    forget(all);left=true;try{Pages2027.clear();}catch(e){}return 'dropped';
  }
  function closeLayers(){
    closeWindows();
    document.querySelectorAll('dialog[open]').forEach(d=>{try{d.close();}catch(e){}});
    [()=>closeHandoverDocMenu(),()=>{if(document.querySelector('#rw-overlay'))ResearchWorkspace.close();}].forEach(f=>{try{f();}catch(e){}});
  }

  // The day or month a page stands on: today when it is opened from the menu, as it was when coming back to it.
  const DAY={
    appointments:{get:()=>$('appt-date').value,set:v=>{$('appt-date').value=v||TODAY;}},
    'daily-attendance':{get:()=>$('da-date').value,set:v=>{$('da-date').value=v||TODAY;$('da-date').dataset.initialized='true';}},
    'ot-followup':{get:()=>$('otf-date').value,set:v=>{$('otf-date').value=v||TODAY;}},
    roster:{get:()=>({month:curMonth.getTime(),jump:selectedJumpDate,day:snapCurrentDate}),set:v=>{
      curMonth=v?new Date(v.month):new Date();curMonth.setDate(1);
      selectedJumpDate=v?v.jump:TODAY;$('jump-date').value=selectedJumpDate||'';
      const day=v?v.day:TODAY;if(day!==snapCurrentDate){snapCurrentDate=day;loadTodaySnapshot();}}}
  };
  const dayOf=tab=>DAY[tab==='overtime'?'roster':tab];

  /* Back to where the nurse had scrolled, once the page is long enough again; any touch ends it. */
  let scrolling=null;
  function scrollBackTo(y){
    clearInterval(scrolling);if(!(y>0))return;
    let n=0,at=0;const mine=scrolling=setInterval(()=>{
      const now=window.scrollY;
      if(++n>30||(at&&now>2&&Math.abs(now-at)>2))return stop();   // long enough, or the nurse scrolls
      if(Math.abs(now-y)>2&&document.documentElement.scrollHeight-window.innerHeight>=y-2){window.scrollTo(0,y);at=window.scrollY;}
    },100),stop=()=>clearInterval(mine);
    ['wheel','touchstart','pointerdown','keydown'].forEach(t=>window.addEventListener(t,stop,{once:true,passive:true}));
  }

  /* Show one page. o: serial (which request this is), day, print, and — when coming back to a page —
     back, trail and scroll. false when this account may not open it. */
  function show(target,o){
    if(window.StaffAccess&&!StaffAccess.mayTab(target))return false;
    o=o||{};serial=o.serial||serial;told='';awaited='';
    closeLayers();missed=left=false;
    try{if(document.body.classList.contains('jenc-open'))JasonEncounters.dismiss(true);}catch(e){}
    forget();
    navHistory.length=0;if(Array.isArray(o.trail))navHistory.push(...o.trail);
    root.classList.toggle('ws-view-ottil',target==='overtime');
    const rec=/^record:(.+)$/.exec(target);
    if(rec){openPatientRecord(rec[1],{fromBack:true});awaited=target;}
    else{
      const tab=target==='overtime'?'roster':target,d=dayOf(target);
      if(!$('page-'+tab))return false;
      if(d&&(!o.back||o.day))d.set(o.day);
      if(o.fresh&&tab==='staff-audit'){   // the list a figure on Today was counted from
        const now=new Date();selectedFollowupOwner='Common';$('followup-year').value=String(now.getFullYear());$('followup-month').value=String(now.getMonth()+1);followupMonthDefaulted=true;
      }
      if(o.print&&tab==='appointments')window._dailyClinicPrint=null;   // the sheet of the day asked for, not an earlier one
      Promise.resolve(switchTab(tab,{fromBack:true})).catch(e=>console.error(e));
      if(activePage()!==tab)return false;
      if(o.print&&tab==='appointments')readyDailyClinicPrint(o.day);
    }
    window.scrollTo(0,0);scrollBackTo(o.scroll);
    tell();
    return true;
  }
  // The page is on screen already (it was named in this frame's address): only what goes with it.
  function adopt(o){
    serial=o.serial||serial;told='';
    navHistory.length=0;if(Array.isArray(o.trail))navHistory.push(...o.trail);
    scrollBackTo(o.scroll);tell();
    return true;
  }

  /* One step back inside this page: the open window, the Encounter, the admission or letters, then the
     pages visited. '' when there is nothing left to step back from. */
  function back(){
    if(isOpen('mo2')||isOpen('mo')){
      // Only the top window closes, as with Escape.
      if(isOpen('mo2')){if(!changed($('mb2'))||window.confirm(ASK)){closeMo2();forms.delete($('mb2'));}}
      else leaveWindows();
      return 'stayed';
    }
    const dlg=document.querySelector('dialog[open]');if(dlg){dlg.close();return 'stayed';}
    if(document.body.classList.contains('jenc-open')){
      if(JasonEncounters.saving())return 'saving';
      JasonEncounters.topBack();return 'moved';
    }
    const name=activePage();
    if((SUB[name]||navHistory.length)&&leavePage()===false)return 'stayed';
    if(name==='care-episode'){backCareEpisode();return 'moved';}
    if(name==='discharge-letters'){backDischargeLetters();return 'moved';}
    if(navHistory.length){navBack();return 'moved';}
    return '';
  }

  /* The nurse goes elsewhere in 2027. all: this whole page goes too (refresh, sign-out).
     ok false: something is being saved, or they chose to stay. Otherwise: where to come back to
     (gone: what was on screen is closed, so the page has to be opened again). */
  function leave(all){
    const a=document.activeElement;if(a&&a!==document.body&&a.blur)a.blur();   // a field that saves when it is left saves now
    const v=view(),inEncounter=document.body.classList.contains('jenc-open'),d=dayOf(v.tab);
    if(inEncounter&&JasonEncounters.saving())return {ok:false,why:'saving'};
    const state={ok:true,tab:v.tab,trail:navHistory.slice(),scroll:v.sub?0:window.scrollY,day:d?d.get():'',gone:inEncounter};
    if(inEncounter&&!JasonEncounters.dismiss(false))return {ok:false};
    if(!leaveWindows())return {ok:false};
    const page=leavePage(all);if(page===false)return {ok:false};
    if(page==='dropped')state.gone=true;   // coming back opens the page again, empty
    closeLayers();
    return state;
  }

  // Overtime & Time in Lieu is one part of the roster page: any other way to the roster shows all of it.
  // Out of sight, a page is not drawn again at every change saved elsewhere: once, when it is back on screen.
  const openTab=window.switchTab,openRecord=window.openPatientRecord;let missed=false;
  window.switchTab=function(name,opts){
    if(!opts&&name===activePage()&&resting()){missed=true;return;}
    if(name==='roster'&&activePage()!=='roster'&&!(opts&&opts.fromBack))root.classList.remove('ws-view-ottil');
    awaited='';
    return openTab.apply(this,arguments);
  };
  window.openPatientRecord=function(id,opts){
    if(!opts&&activePage()==='patient-record'&&String(id)===String(patientRecordTargetId)&&resting()){missed=true;return Promise.resolve(null);}
    awaited='';forms.delete($('page-patient-record'));   // drawn again: what was typed there is saved or gone
    return openRecord.apply(this,arguments);
  };
  // Back on screen as it was left; old: long enough ago to read it again in any case.
  function wake(old){
    if(!missed&&!old)return;
    missed=false;
    const name=activePage();
    if(name==='patient-record')openRecord(patientRecordTargetId);
    else if(name&&!SUB[name]&&!FORMS.includes(name)&&name!=='ordering'&&!stomaForm()&&!changed($('page-'+name)))Promise.resolve(openTab(name,{fromBack:true})).catch(e=>console.error(e));
  }
  /* Refresh data: a list, a day or a report on screen reads its records again where it is, with its
     filters, its day and its place. 'done'; 'saving'; or '' when the whole page has to be opened again
     (a form, an order, a record, an Encounter, an open window, something typed and not saved). */
  const LISTS=['appointments','staff-audit','ot-followup','daily-attendance','attendance-records','siting','siting-cancelled','stomaperformed','nostoma',
    'handover','postop','temporary','snapshots','patients','new-patients','operated-outside-mdh','duplicates','fistulas','dntu-policy',
    'data-analysis','registry-map','annual-report','audit-trail','login-audit','surgical-rotation'];
  async function reread(){
    const name=activePage(),busy=()=>isOpen('mo')||isOpen('mo2')||!!document.querySelector('dialog[open]')||document.body.classList.contains('jenc-open')||!!stomaForm()||windowTyped()||pageTyped(true);
    if(!LISTS.includes(name)||busy())return '';
    const a=document.activeElement;if(a&&a!==document.body&&a.blur)a.blur();   // a field that saves when it is left saves now
    if(!await settled())return 'saving';
    if(activePage()!==name||busy())return '';
    try{sbReadCache.clear();}catch(e){}
    const y=window.scrollY;
    Promise.resolve(openTab(name,{fromBack:true})).catch(e=>console.error(e));
    scrollBackTo(y);
    return 'done';
  }
  // A window that closes takes what was typed in it with it.
  [['closeModal','mb'],['closeMo','mb'],['closeMo2','mb2']].forEach(([fn,id])=>{
    const close=window[fn];if(typeof close==='function')window[fn]=function(){forms.delete($(id));return close.apply(this,arguments);};
  });

  // 2027's own pages (Today, the patient summary …) read their figures again after something is saved here.
  const send=window.fetch,NOT_SAVED=/\/rpc\/(record_clinic_app_access|connect_me|patient_documentation_dates|audit_restore_preview)\b/;
  let saves=0;   // on their way to the clinic's records
  window.fetch=function(input,init){
    const answer=send.apply(this,arguments);
    try{
      const url=typeof input==='string'?input:(input&&input.url)||String(input),how=String((init&&init.method)||(input&&input.method)||'GET').toUpperCase();
      if(/\/(rest|storage)\/v1\//.test(url)&&!/^(GET|HEAD|OPTIONS)$/.test(how)&&!NOT_SAVED.test(url)){
        saves++;
        answer.then(r=>{if(r.ok&&/\/rest\/v1\//.test(url))say({type:'saved'});},()=>{}).then(()=>{saves--;});
      }
    }catch(e){}
    return answer;
  };
  /* Before this whole page goes: a Handover note saves as its box is left, so Refresh data or Sign out
     pressed straight after typing waits for it. false: something is still being saved after 8 seconds. */
  async function settled(){
    const end=Date.now()+8000;let quiet=0;
    while(quiet<2&&Date.now()<end){await new Promise(r=>setTimeout(r,70));quiet=saves>0?0:quiet+1;}
    return saves<=0;
  }
  document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&String(e.key).toLowerCase()==='k'){e.preventDefault();say({type:'search-open'});}});
  // Jason changed what this account may open: the outer page has checked it, and leaves a page that is closed now.
  function access(user){if(window.StaffAccess&&StaffAccess.set(user))staffAccessChanged();}

  /* ---------- 5. one line at the top ---------- */
  // On a computer 2027 lays this page over its own title (class is-line on the box around the frame).
  // The page's header then shows that title and the time the data was read, with the page's buttons
  // beside them, and stays at the top while the page scrolls. A page without buttons of its own, and
  // a phone, keep the title above the page.
  const HEADER='.phdr,.ord-topbar',box=window.frameElement&&window.frameElement.parentElement;
  const words=s=>'"'+String(s||'').replace(/["\\]/g,'\\$&').replace(/\s+/g,' ')+'"';
  let headEl=null,headPage=null;
  const size=window.ResizeObserver?new ResizeObserver(()=>line()):null;
  function line(){
    if(!box||box.id!=='ws-frame-host')return;
    const page=document.querySelector('.page.active'),el=page&&page.querySelector(HEADER);
    if(el!==headEl||page!==headPage){if(size){if(headEl)size.unobserve(headEl);if(el)size.observe(el);}headEl=el||null;headPage=page;}
    let on=false;
    try{on=!!el&&window.parent.matchMedia('(min-width:761px)').matches&&[...el.children].some((c,i)=>i>0&&c.offsetWidth>0&&c.offsetHeight>0);}catch(e){}
    if(on!==root.classList.contains('ws-line'))root.classList.toggle('ws-line',on);
    if(on!==box.classList.contains('is-line'))box.classList.toggle('is-line',on);
    const h=on&&getComputedStyle(el).position==='sticky'?el.offsetHeight+'px':'0px';
    if(root.style.getPropertyValue('--ws-line-h')!==h)root.style.setProperty('--ws-line-h',h);
  }
  redrawn=()=>{if(!headEl||!headEl.isConnected||!headPage.classList.contains('active'))line();};
  window.addEventListener('resize',()=>line());
  function head(title,note){
    root.style.setProperty('--ws-title',words(title));root.style.setProperty('--ws-note',words(note));
    try{root.classList.toggle('ws-line-dark',window.parent.document.documentElement.dataset.theme==='dark');}catch(e){}
    line();
  }
  window.wsEmbed={get ready(){return ready;},show,adopt,back,leave,wake,view,settled,access,reread,head,typed:()=>windowTyped()||pageTyped(true)};

  const pages=new MutationObserver(()=>{watchPages();line();tell();});
  const watched=new WeakSet();
  function watchPages(){document.querySelectorAll('.page').forEach(p=>{if(!watched.has(p)){watched.add(p);pages.observe(p,{attributes:true,attributeFilter:['class']});}});}
  function begun(){ready=true;tell();say({type:'page-ready'});}
  function keep(){
    // The page named by the address is the first one: the roster under it was never on screen.
    if(/^#(tab|patient)=/.test(location.hash)&&location.hash!=='#tab=roster'){const r=$('page-roster');if(r&&!window.clinicStarted)r.classList.remove('active');}
    const main=document.querySelector('#app .main');if(main)pages.observe(main,{childList:true});
    watchPages();
    const windows=new MutationObserver(()=>{if(!isOpen('mo'))forms.delete($('mb'));if(!isOpen('mo2'))forms.delete($('mb2'));});
    ['mo','mo2'].forEach(id=>{if($(id))windows.observe($(id),{attributes:true,attributeFilter:['class']});});
    if(window.clinicStarted)begun();else document.addEventListener('clinic-started',begun,{once:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',keep,{once:true});else keep();
})();
