/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 V2 — the application shell (design-kit/ contract).

   Access: the same Supabase session as the current Stoma Roster (same site,
   same saved sign-in — no second login). On opening, the account is checked
   with the server and must be Jason's account id; anyone else is shown
   nothing and sent back to the current version. Sign-out (here or in another
   tab), an expired session or another account signing in wipes everything
   from the page at once. Every workspace is read-only.

   Shell: navy sidebar (collapsible) on a computer, bottom navigation with a
   More menu on a phone; search (Ctrl+K or /) over pages, patients,
   appointments, staff and product codes; theme; alerts; "New" quick actions
   (they open the matching page of the current version, where changes are
   made); breadcrumbs; browser Back / Forward move between workspaces and
   each workspace keeps its filters and scroll position.
   ─────────────────────────────────────────────────────────────────────────── */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const RV=window.RosterVersion,V=window.WSViews,V2=window.WSViews2,D=window.WSDesigner,I=n=>WSIcons.svg(n);
  const CONFIG={url:'https://gkixdimdmechujeqzfkl.supabase.co',key:'sb_publishable_o3y-iFcJ80dKRfrHA3mHuw_XI2qqjvS'};
  const NAV=[
    {id:'overview',label:'Overview',icon:'overview',keys:'dashboard command centre home today'},
    {id:'patients',label:'Patients',icon:'patients',keys:'registry register patient list search stoma'},
    {id:'appointments',label:'Appointments',icon:'appointments',keys:'clinic day booking follow-up siting cancellations calendar'},
    {id:'care',label:'Clinical care',icon:'care',keys:'handover inpatients ward schedule v flange complications surgical rotation'},
    {id:'roster',label:'Staff roster',icon:'roster',keys:'roster shifts overtime til change of duty attendance staff on duty'},
    {id:'inventory',label:'Inventory',icon:'inventory',keys:'orders mml catalogue products codes appliances esrf'},
    {id:'analytics',label:'Analytics',icon:'analytics',keys:'intelligence research metrics reports service activity data quality'},
    {id:'admin',label:'Administration',icon:'admin',keys:'account audit access preview switch settings'},
    {id:'designer',label:'Designer',icon:'designer',keys:'layout designer arrange overview pathway',designer:true}];
  const TITLES=Object.assign(Object.fromEntries(NAV.map(n=>[n.id,n.label])),{patient:'Patient'});
  const LEDE={overview:'',patients:'Every patient, their stomas and follow-up status.',appointments:'Clinic day, awaiting appointments, cancellations, sitings.',care:'Inpatients, outstanding nursing actions, surgical rotation and complications.',
    roster:'Shifts by month, week or day, with the same codes as the current roster.',inventory:'The weekly stores order catalogue and this week’s order.',analytics:'Defined metrics with filters and drill-down; predictive analytics inactive.',
    admin:'Account, preview and the administration pages of the current version.',designer:'Arrange the overview and the patient pathway (layout only).',patient:''};
  // Old 2027 V1 links keep working.
  const ALIAS={registry:'patients',holistic:'patient',handover:'care',intelligence:'analytics',service:'analytics',dashboard:'overview'};
  const BOTTOM=['overview','patients','appointments','care'];
  let SB=null,user=null,lockedFor='',lastCheck=0,current=null,previewCfg=null,lastFocus=null;
  const stack=[],pageCache=new Map();
  const status=t=>{$('status').textContent=t||'';};
  const h=(...a)=>V.h(...a);
  const isAdminUser=u=>!!u&&(RV.isAllowed(u)||/jacqueline\.?sammut/i.test(String(u.email||'')));
  const canDesign=()=>!!user&&RV.isAllowed(user);
  const navItems=()=>NAV.filter(n=>!n.designer||canDesign());

  /* ---------- leaving / access (same rules as V1) ---------- */
  const currentUrl=hash=>'../index.html?stay=1'+(hash?'#'+hash:'');
  const classicUrl=tab=>currentUrl(tab?'tab='+tab:'');
  function returnToCurrent(){
    const go=()=>{location.href='../index.html?stay=1';};
    if(!user||!RV){go();return;}
    RV.write(user.id,{version:'current'});
    Promise.race([RV.toAccount(SB,user.id,0),new Promise(r=>setTimeout(r,1500))]).finally(go);
  }
  function gate(title,text,actions){
    $('ws-app').hidden=true;
    const g=$('ws-gate');g.hidden=false;
    g.replaceChildren(h('h1',{tabindex:'-1'},title),h('p',null,text),h('div',{class:'ws-panel-nav',style:'justify-content:center'},actions||[]));
    try{g.querySelector('h1').focus();}catch(e){}
  }
  const signInLink=()=>h('a',{class:'ws-btn ws-btn-primary',href:'../index.html?stay=1'},'Go to the Stoma Roster sign-in');
  function lock(reason){
    if(lockedFor===reason)return;
    lockedFor=reason;
    try{WSData.wipe();}catch(e){}
    pageCache.clear();stack.length=0;current=null;user=null;previewCfg=null;palIndex=null;
    closeOverlays();try{if($('v2-palette').open)$('v2-palette').close();if($('v2-confirm').open)$('v2-confirm').close();}catch(e){}
    $('workspace').replaceChildren();status('');$('ws-data-note').replaceChildren();$('v2-crumbs').textContent='';$('v2-results').replaceChildren();
    $('ws-user').hidden=true;$('ws-user').textContent='';$('v2-alert-count').hidden=true;
    if(reason==='not-authorised'){
      gate('Private preview',(RV&&!RV.ENABLED?'Stoma Roster 2027 is switched off at the moment.':'Stoma Roster 2027 is not available for this account.')+' Taking you to the current Stoma Roster…',[h('a',{class:'ws-btn ws-btn-primary',href:'../index.html?stay=1'},'Go now')]);
      setTimeout(()=>location.replace('../index.html?stay=1'),1500);
    }else if(reason==='switched')gate('Account changed','Another account signed in on this device, so the preview was closed and cleared.',[signInLink()]);
    else if(reason==='unavailable')gate('Cannot load','The page could not load what it needs (no connection?). Check the connection and reload.',[h('button',{type:'button',class:'ws-btn ws-btn-primary',onclick:()=>location.reload()},'Reload')]);
    else gate('You are signed out','Sign in to the Stoma Care Clinic to continue. Nothing from the preview is left on screen.',[signInLink()]);
  }
  const authFailed=e=>!!e&&(e.status===401||e.status===403||/jwt|session|token|not.*auth|missing/i.test(String(e.message||''))&&!/fetch|network/i.test(String(e.name||'')+String(e.message||'')));
  async function verify(){
    const {data,error}=await SB.auth.getUser();
    if(error&&!authFailed(error))return 'offline';
    if(error||!data||!data.user)return 'signed-out';
    return data.user;
  }
  async function recheck(force){
    if(!user||!SB)return;
    if(!force&&Date.now()-lastCheck<60000)return;
    lastCheck=Date.now();
    let r;try{r=await verify();}catch(e){return;}
    if(r==='offline'){status('Offline — showing what was already loaded.');return;}
    if(r==='signed-out')return lock('signed-out');
    if(!user)return;
    if(r.id!==user.id)return lock(RV.isAllowed(r)?'switched':'not-authorised');
    if(!RV.isAllowed(r))return lock('not-authorised');
  }
  async function boot(){
    applyTheme(localTheme());
    if(!window.supabase||!window.WSData||!RV||!V||!V2||!D){lock('unavailable');return;}
    SB=supabase.createClient(CONFIG.url,CONFIG.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
    let r;
    try{const {data}=await SB.auth.getSession();if(!data||!data.session)return lock('signed-out');r=await verify();}catch(e){return lock('unavailable');}
    if(r==='offline')return lock('unavailable');
    if(r==='signed-out')return lock('signed-out');
    if(!RV.isAllowed(r))return lock('not-authorised');
    unlock(r);
    SB.auth.onAuthStateChange((ev,s)=>{
      if(ev==='INITIAL_SESSION')return;
      if(ev==='SIGNED_OUT'||!s||!s.user)return lock('signed-out');
      if(user&&s.user.id!==user.id)return lock(RV.isAllowed(s.user)?'switched':'not-authorised');
    });
    window.addEventListener('storage',e=>{if(user&&e.key&&/^sb-.+-auth-token$/.test(e.key)&&!e.newValue)lock('signed-out');});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recheck(false);});
    setInterval(()=>recheck(true),5*60*1000);
  }
  let wired=false;
  function unlock(u){
    user=u;lockedFor='';lastCheck=Date.now();
    WSData.init(SB,u.id);
    $('ws-user').textContent=u.email||'';$('ws-user').hidden=!u.email;
    $('ws-gate').hidden=true;$('ws-app').hidden=false;
    applyTheme(localTheme());
    const collapsed=localGet('sr2027-collapsed:'+u.id)==='1'&&!matchMedia('(max-width:760px)').matches;
    document.documentElement.classList.toggle('v2-collapsed',collapsed);$('v2-collapse').setAttribute('aria-expanded',String(!collapsed));
    buildNav();dataNote();
    if(!wired){wired=true;wire();}
    const m=/^#([a-z]+)(?:=(.+))?$/.exec(location.hash);
    history.replaceState(null,'',location.pathname+location.search);
    current=null;stack.length=0;
    show({id:'overview',params:{},key:keyOf('overview',{})},true);
    if(m){const id=ALIAS[m[1]]||m[1];if(routes[id]&&id!=='overview'&&(id!=='designer'||canDesign()))open(id,m[2]&&id==='patient'?{pid:decodeURIComponent(m[2])}:(m[1]==='service'?{mode:'service'}:{}));}
    refreshAlerts();
  }

  /* ---------- small storage helpers (layout, theme, recent ids only) ---------- */
  const localGet=k=>{try{return localStorage.getItem(k);}catch(e){return null;}};
  const localSet=(k,v)=>{try{localStorage.setItem(k,v);}catch(e){}};
  const listGet=k=>{try{const a=JSON.parse(localGet(k)||'[]');return Array.isArray(a)?a.filter(x=>typeof x==='string').slice(0,20):[];}catch(e){return [];}};
  const localTheme=()=>{const t=localGet('sr2027-theme');return t==='dark'||t==='light'?t:(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');};
  function applyTheme(t){
    document.documentElement.dataset.theme=t;
    const b=$('v2-theme');if(b){b.setAttribute('aria-pressed',String(t==='dark'));b.replaceChildren(I(t==='dark'?'sun':'moon'),h('span',{class:'v2-btn-label'},'Theme'));b.setAttribute('aria-label','Dark theme');}
  }

  /* ---------- the context every workspace gets ---------- */
  const ctx={
    open:(id,params)=>open(id,params||{}),
    openPatient:pid=>open('patient',{pid:String(pid)}),
    currentUrl,classic:classicUrl,
    get isAdmin(){return isAdminUser(user);},get canDesign(){return canDesign();},
    user:()=>user||{},
    recent:()=>user?listGet('sr2027-recent:'+user.id).slice(0,5):[],
    addRecent:pid=>{if(!user)return;const k='sr2027-recent:'+user.id;localSet(k,JSON.stringify([String(pid)].concat(listGet(k).filter(x=>x!==String(pid))).slice(0,5)));},
    favourites:()=>user?listGet('sr2027-fav:'+user.id):[],
    isFav:pid=>ctx.favourites().includes(String(pid)),
    toggleFav:pid=>{if(!user)return false;const k='sr2027-fav:'+user.id,l=listGet(k),on=!l.includes(String(pid));localSet(k,JSON.stringify(on?[String(pid)].concat(l).slice(0,20):l.filter(x=>x!==String(pid))));pageCache.delete(keyOf('overview',{}));return on;},
    clearRecent:()=>{if(!user)return;try{localStorage.removeItem('sr2027-recent:'+user.id);localStorage.removeItem('sr2027-fav:'+user.id);}catch(e){}pageCache.delete(keyOf('overview',{}));},
    setTitle:t=>{const el=$('workspace').querySelector('h1');if(el&&t){el.textContent=t;document.title=t+' · Stoma Roster 2027';$('v2-crumbs').textContent='Workspace / '+(current&&current.id==='patient'?'Patients / ':'')+t;}},
    layout:()=>D.resolve(previewCfg||designOf().published||D.DEFAULT),
    design:()=>designOf(),
    // Drafts: saved on this device at once and on the account shortly after.
    // Publish / roll back (confirm): the result is only kept if the server
    // confirms the account save; otherwise this device goes back to what it had.
    saveDesign:async(design,confirm)=>{if(!user)return false;const uid=user.id,before=RV.read(uid).design;
      RV.write(uid,{design:D.cleanDesign(design)});pageCache.delete(keyOf('overview',{}));
      if(!confirm){RV.toAccount(SB,uid);return true;}
      const ok=await RV.toAccount(SB,uid,0);
      if(!ok&&user&&user.id===uid){RV.write(uid,{design:before||{}});pageCache.delete(keyOf('overview',{}));}
      return ok;},
    previewDesign:cfg=>{previewCfg=cfg;pageCache.delete(keyOf('overview',{}));if(cfg){open('overview',{});toast('Previewing the draft layout. Publish it in the designer, or stop the preview.');}},
    toast,confirm:confirmBox,returnToClassic:returnToCurrent,refreshData
  };
  const designOf=()=>D.cleanDesign(user?RV.fromAccount(user).design:null);

  /* ---------- routes ---------- */
  const routes={
    overview:()=>V2.overview(ctx),
    patients:p=>V.VIEWS.registry(ctx,p),
    patient:p=>V.VIEWS.holistic(ctx,p),
    appointments:p=>V.VIEWS.appointments(ctx,p),
    care:p=>V2.care(ctx,p),
    roster:p=>V2.roster(ctx,p),
    inventory:p=>V2.inventory(ctx,p),
    analytics:p=>V2.analytics(ctx,p),
    admin:()=>V2.admin(ctx),
    designer:()=>canDesign()?D.view(ctx):{el:h('p',{class:'ws-alert'},'The designer is available to Jason’s account only.')}
  };
  const keyOf=(id,params)=>id+'|'+JSON.stringify(params||{});
  function open(id,params,fromPop){
    id=ALIAS[id]||id;
    if(!user||!routes[id])return;
    if(id==='designer'&&!canDesign())return;
    const key=keyOf(id,params);
    if(current&&current.key===key)return;
    if(current){stash();stack.push(current);if(stack.length>50)stack.shift();}
    const entry={id,params:params||{},key};
    if(!fromPop)history.pushState({ws:id,params:entry.params},'','#'+id+(entry.params.pid?'='+encodeURIComponent(entry.params.pid):''));
    show(entry);
  }
  function stash(){
    if(!current)return;
    const el=$('workspace').firstElementChild;
    if(el&&el.classList.contains('v2-page'))pageCache.set(current.key,{el,scroll:window.scrollY});
  }
  function show(entry,initial){
    current=entry;closeOverlays();
    const cached=entry.id==='overview'?null:pageCache.get(entry.key);
    let page;
    if(cached){page=cached.el;$('workspace').replaceChildren(page);requestAnimationFrame(()=>window.scrollTo(0,cached.scroll||0));}
    else{page=build(entry);$('workspace').replaceChildren(page);window.scrollTo(0,0);}
    const title=page.querySelector('h1').textContent;
    $('v2-crumbs').textContent='Workspace / '+(entry.id==='patient'?'Patients / ':'')+title;
    document.title=title+' · Stoma Roster 2027';
    const back=page.querySelector('.v2-back');if(back)back.hidden=!stack.length;
    markNav(entry.id==='patient'?'patients':entry.id);
    if(!initial){const h1=page.querySelector('h1');h1.focus({preventScroll:true});}
  }
  function build(entry){
    let view;
    try{view=routes[entry.id](Object.assign({},entry.params));}catch(e){view={el:h('p',{class:'ws-alert',role:'alert'},'This workspace could not be shown: '+e.message)};}
    const title=TITLES[entry.id];
    const head=h('div',{class:'ws-panel-nav'},h('button',{type:'button',class:'ws-btn ws-btn-sm v2-back',onclick:()=>history.back()},I('back'),'Back'));
    if(entry.id==='patient'&&entry.params.pid){
      const on=ctx.isFav(entry.params.pid);
      const fav=h('button',{type:'button',class:'ws-btn ws-btn-sm v2-fav','aria-pressed':String(on),onclick:()=>{const now=ctx.toggleFav(entry.params.pid);fav.setAttribute('aria-pressed',String(now));fav.lastChild.textContent=now?'Favourite':'Add to favourites';toast(now?'Added to favourites (this account).':'Removed from favourites.');}},I('star'),h('span',null,on?'Favourite':'Add to favourites'));
      head.append(fav);
    }
    const banner=entry.id==='overview'&&previewCfg?h('div',{class:'v2-banner',role:'status'},h('span',null,h('strong',null,'Previewing the draft layout. '),'Nothing is published yet.'),
      h('span',{class:'v2-toolbar',style:'margin:0'},h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>open('designer',{})},'Back to the designer'),h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{previewCfg=null;const k=current;current=null;show(k);}},'Stop preview'))):null;
    return h('section',{class:'v2-page v2-enter','aria-labelledby':'v2-h1'},head,banner,
      h('h1',{id:'v2-h1',tabindex:'-1'},title),
      LEDE[entry.id]?h('p',{class:'v2-lede'},LEDE[entry.id]):null,
      view.el);
  }
  function onPop(e){
    if(!user)return;
    stash();
    const s=e.state;
    const entry=s&&s.ws?{id:s.ws,params:s.params||{}}:{id:'overview',params:{}};
    entry.key=keyOf(entry.id,entry.params);
    const i=stack.map(x=>x.key).lastIndexOf(entry.key);
    if(i>=0){const back=stack[i];stack.length=i;show(back);}
    else if(!s||!s.ws){stack.length=0;show(entry);}
    else{if(current)stack.push(current);show(entry);}
    const h1=$('workspace').querySelector('h1');if(h1)h1.focus({preventScroll:true});
  }

  /* ---------- navigation: sidebar, bottom bar, More ---------- */
  function navButton(n){
    return h('button',{type:'button',dataset:{nav:n.id},onclick:()=>{closeOverlays();open(n.id,{});}},I(n.icon),h('span',{class:'v2-nav-label'},n.label));
  }
  function buildNav(){
    $('v2-nav').replaceChildren(...navItems().map(navButton));
    const more=h('button',{type:'button',id:'v2-more-btn','aria-haspopup':'dialog','aria-expanded':'false','aria-controls':'v2-more',onclick:()=>toggleMore()},I('more'),h('span',null,'More'));
    $('v2-bottom').replaceChildren(...BOTTOM.map(id=>{const n=NAV.find(x=>x.id===id);return h('button',{type:'button',dataset:{nav:id},onclick:()=>{closeOverlays();open(id,{});}},I(n.icon),h('span',null,n.label));}),more);
    if(current)markNav(current.id==='patient'?'patients':current.id);
  }
  function markNav(id){
    document.querySelectorAll('[data-nav]').forEach(b=>{if(b.dataset.nav===id)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    const more=$('v2-more-btn');if(more){if(!BOTTOM.includes(id))more.setAttribute('aria-current','page');else more.removeAttribute('aria-current');}
  }
  function toggleMore(force){
    const opening=force!=null?force:$('v2-more').hidden;
    closeOverlays(opening?'more':null);
    if(!opening){restoreFocus();return;}
    lastFocus=$('v2-more-btn');
    const sheet=$('v2-more');sheet.hidden=false;$('v2-more-btn').setAttribute('aria-expanded','true');
    sheet.replaceChildren(h('div',{class:'v2-drawer-head'},h('h2',{id:'v2-more-h'},'More'),h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>toggleMore(false),'aria-label':'Close the menu'},I('close'))),
      h('nav',{class:'v2-menu',style:'position:static;box-shadow:none;border:0;animation:none;padding:0','aria-labelledby':'v2-more-h'},navItems().filter(n=>!BOTTOM.includes(n.id)).map(n=>h('button',{type:'button',dataset:{nav:n.id},onclick:()=>{closeOverlays();open(n.id,{});}},I(n.icon),n.label)),
        h('button',{type:'button',onclick:returnToCurrent},I('back'),'Return to the current version')));
    scrim(()=>toggleMore(false));
    if(current)markNav(current.id==='patient'?'patients':current.id);
    sheet.querySelector('nav button').focus();
  }

  /* ---------- overlays: New menu, alerts drawer, More sheet, confirm ---------- */
  let scrimEl=null;
  function scrim(onClose){scrimEl=h('div',{class:'v2-scrim',onclick:onClose});document.body.append(scrimEl);}
  function closeOverlays(except){
    if(except!=='new'&&$('v2-new-menu')&&!$('v2-new-menu').hidden){$('v2-new-menu').hidden=true;$('v2-new').setAttribute('aria-expanded','false');}
    if(except!=='alerts'&&$('v2-alerts-drawer')&&!$('v2-alerts-drawer').hidden){$('v2-alerts-drawer').hidden=true;$('v2-alerts').setAttribute('aria-expanded','false');}
    if(except!=='more'&&$('v2-more')&&!$('v2-more').hidden){$('v2-more').hidden=true;const b=$('v2-more-btn');if(b)b.setAttribute('aria-expanded','false');}
    if(scrimEl){scrimEl.remove();scrimEl=null;}
  }
  function restoreFocus(){if(lastFocus&&document.body.contains(lastFocus))try{lastFocus.focus();}catch(e){}lastFocus=null;}
  const QUICK=[['Add a patient','add-patient'],['Book an appointment','appointments'],['Siting session','siting'],['Handover review','handover'],['Overtime or TIL entry','roster'],['Weekly order','ordering']];
  function toggleNew(){
    const m=$('v2-new-menu'),opening=m.hidden;closeOverlays(opening?'new':null);
    if(!opening){restoreFocus();return;}
    lastFocus=$('v2-new');m.hidden=false;$('v2-new').setAttribute('aria-expanded','true');
    m.replaceChildren(h('p',{class:'v2-menu-note'},'Changes are made in the current version. These open the right page there.'),...QUICK.map(([l,tab])=>h('a',{href:classicUrl(tab),role:'menuitem'},I('external'),l)));
    m.querySelector('a').focus();
  }
  function toggleAlerts(){
    const d=$('v2-alerts-drawer'),opening=d.hidden;closeOverlays(opening?'alerts':null);
    if(!opening){restoreFocus();return;}
    lastFocus=$('v2-alerts');d.hidden=false;$('v2-alerts').setAttribute('aria-expanded','true');
    const list=h('div',null,h('span',{class:'v2-skel'}),h('span',{class:'v2-skel'}));
    d.replaceChildren(h('div',{class:'v2-drawer-head'},h('h2',{id:'v2-alerts-h',tabindex:'-1'},'Alerts'),h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:toggleAlerts,'aria-label':'Close alerts'},I('close'))),
      h('p',{class:'ws-note'},'Worked out from the records now. They stay until the work is done in the current version.'),list);
    scrim(toggleAlerts);
    d.querySelector('h2').focus();
    V2.alerts(ctx).then(items=>{setBadge(items.length);list.replaceChildren(...(items.length?items.map(a=>h('div',{class:'v2-alert-item'+(a.tone==='bad'?' is-bad':''),role:'note'},h('strong',null,(a.tone==='bad'?'Urgent: ':'')+a.title),h('span',null,a.text),h('div',null,h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{closeOverlays();lastFocus=null;a.go();}},'Open →')))):[h('p',{class:'ws-empty'},'Nothing needs attention.')]));})
      .catch(e=>{if(String(e&&e.message)!=='stale')list.replaceChildren(h('p',{class:'ws-alert',role:'alert'},'Alerts could not be loaded: '+String(e&&e.message||e)));});
  }
  function setBadge(n){const b=$('v2-alert-count');b.hidden=!n;b.textContent=String(n);$('v2-alerts').setAttribute('aria-label','Alerts'+(n?', '+n+' need attention':''));}
  function refreshAlerts(){V2.alerts(ctx).then(items=>{if(user)setBadge(items.length);}).catch(()=>{});}
  function confirmBox(text){
    return new Promise(resolve=>{
      const d=$('v2-confirm');const back=document.activeElement;
      d.replaceChildren(h('form',{method:'dialog',style:'padding:20px;max-width:440px'},h('h2',{style:'margin-top:0;font-size:18px'},'Please confirm'),h('p',null,text),
        h('div',{class:'v2-toolbar'},h('button',{class:'ws-btn',value:'no'},'Cancel'),h('button',{class:'ws-btn ws-btn-primary',value:'yes'},'Yes, continue'))));
      d.onclose=()=>{resolve(d.returnValue==='yes');if(back&&document.body.contains(back))try{back.focus();}catch(e){}};
      d.returnValue='';d.showModal();
    });
  }
  let toastTimer=null;
  function toast(t){const el=$('v2-island');el.textContent=t;el.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.classList.remove('show'),3500);status(t);}

  /* ---------- search (pages, patients, appointments, staff, product codes) ---------- */
  let palIndex=null,palSel=0,palItems=[];
  async function buildIndex(){
    const items=navItems().map(n=>({kind:'Page',label:n.label,text:(n.label+' '+n.keys).toLowerCase(),go:()=>open(n.id,{})}));
    const [p,a,s]=await Promise.all([WSData.patients().catch(()=>({rows:[]})),WSData.appointments().catch(()=>({rows:[]})),WSData.staff().catch(()=>({rows:[]}))]);
    p.rows.forEach(x=>items.push({kind:'Patient',label:x._name+(x.id_card?' · '+x.id_card:''),text:x._search,go:()=>ctx.openPatient(x.id)}));
    const U=WSData.util,t=U.today(),pb=new Map(p.rows.map(x=>[String(x.id),x]));
    a.rows.filter(x=>U.iso(x.appt_date)>=t&&x.status!=='cancelled').slice(0,400).forEach(x=>{const pt=pb.get(String(x.patient_id));if(!pt)return;
      items.push({kind:'Appointment',label:U.fmt(x.appt_date)+' '+String(x.appt_slot||'').slice(0,5)+' · '+pt._name,text:(pt._search+' '+x.appt_date+' '+U.fmt(x.appt_date)).toLowerCase(),go:()=>open('appointments',{date:U.iso(x.appt_date)})});});
    s.rows.forEach(x=>{const n=x.full_name||x.name;if(n)items.push({kind:'Staff',label:n,text:String(n).toLowerCase(),go:()=>open('roster',{})});});
    const O=window.ClinicOrdering;if(O)[].concat(O.PART1||[],O.PART2||[]).forEach(x=>{if(x.code)items.push({kind:'Product',label:x.code+' · '+x.desc,text:(x.code+' '+x.desc).toLowerCase(),go:()=>open('inventory',{q:x.code,part:(O.PART2||[]).includes(x)?2:1})});});
    return items;
  }
  function openPalette(){
    if(!user)return;
    closeOverlays();lastFocus=document.activeElement;
    const d=$('v2-palette'),input=$('v2-q');input.value='';$('v2-results').replaceChildren();
    if(!d.open)d.showModal();input.focus();
    if(!palIndex)palIndex=buildIndex().catch(()=>[]);
    filterPalette();
  }
  async function filterPalette(){
    const q=$('v2-q').value.trim().toLowerCase(),idx=await palIndex,ul=$('v2-results');
    if(q!==$('v2-q').value.trim().toLowerCase())return;   // a newer keystroke is being handled
    if(!q){palItems=idx.filter(x=>x.kind==='Page');}
    else{const words=q.split(/\s+/);const hit=idx.filter(x=>words.every(w=>x.text.includes(w)));
      const by={};hit.forEach(x=>{(by[x.kind]=by[x.kind]||[]).push(x);});palItems=['Page','Patient','Appointment','Staff','Product'].flatMap(k=>(by[k]||[]).slice(0,6));}
    palSel=0;
    ul.replaceChildren(...(palItems.length?palItems.map((x,i)=>h('li',{role:'option',id:'v2-opt-'+i,'aria-selected':String(i===0),onclick:()=>choose(i),onmousemove:()=>select(i)},h('span',null,x.label),h('span',{class:'v2-kind'},x.kind))):[h('li',{class:'v2-empty'},'No match.')]));
    if(palItems.length)$('v2-q').setAttribute('aria-activedescendant','v2-opt-0');else $('v2-q').removeAttribute('aria-activedescendant');
    $('v2-palette-count').textContent=palItems.length+' result'+(palItems.length===1?'':'s');
  }
  function select(i){palSel=i;$('v2-results').querySelectorAll('[role=option]').forEach((li,j)=>li.setAttribute('aria-selected',String(j===i)));$('v2-q').setAttribute('aria-activedescendant','v2-opt-'+i);const li=$('v2-opt-'+i);if(li)li.scrollIntoView({block:'nearest'});}
  function choose(i){const x=palItems[i];if(!x)return;lastFocus=null;$('v2-palette').close();x.go();}

  /* ---------- data note / refresh ---------- */
  function dataNote(){
    const t=new Date().toLocaleTimeString('en-MT',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Malta'});
    $('ws-data-note').replaceChildren(I('lock'),'Read-only preview · data loaded '+t+' ',h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:refreshData},I('refresh'),'Refresh data'));
  }
  function refreshData(){
    if(!user)return;
    WSData.init(SB,user.id);pageCache.clear();palIndex=null;dataNote();
    if(current){const keep=current;current=null;show(keep);}
    refreshAlerts();toast('Data refreshed.');
  }

  /* ---------- wiring ---------- */
  function wire(){
    $('ws-return').addEventListener('click',returnToCurrent);
    $('v2-collapse').addEventListener('click',()=>{const on=!document.documentElement.classList.contains('v2-collapsed');document.documentElement.classList.toggle('v2-collapsed',on);$('v2-collapse').setAttribute('aria-expanded',String(!on));if(user)localSet('sr2027-collapsed:'+user.id,on?'1':'0');});
    $('v2-search').addEventListener('click',openPalette);
    $('v2-theme').addEventListener('click',()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';localSet('sr2027-theme',t);applyTheme(t);toast(t==='dark'?'Dark theme.':'Light theme.');});
    $('v2-alerts').addEventListener('click',toggleAlerts);
    $('v2-new').addEventListener('click',toggleNew);
    $('v2-q').addEventListener('input',filterPalette);
    $('v2-q').addEventListener('keydown',e=>{
      if(e.key==='ArrowDown'){e.preventDefault();if(palItems.length)select((palSel+1)%palItems.length);}
      else if(e.key==='ArrowUp'){e.preventDefault();if(palItems.length)select((palSel-1+palItems.length)%palItems.length);}
      else if(e.key==='Enter'){e.preventDefault();choose(palSel);}
    });
    $('v2-palette').addEventListener('close',()=>{restoreFocus();});
    $('v2-palette').addEventListener('click',e=>{if(e.target===$('v2-palette'))$('v2-palette').close();});
    window.addEventListener('popstate',onPop);
    document.addEventListener('keydown',e=>{
      const typing=/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement&&document.activeElement.tagName||'');
      if(!user)return;
      if(((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')||(e.key==='/'&&!typing&&!document.querySelector('dialog[open]'))){e.preventDefault();openPalette();return;}
      if(e.key==='Escape'){
        if(!$('v2-new-menu').hidden||!$('v2-alerts-drawer').hidden||!$('v2-more').hidden){e.preventDefault();closeOverlays();restoreFocus();return;}
        if(!e.defaultPrevented&&!typing&&!document.querySelector('dialog[open]')&&stack.length)history.back();
      }
    });
    $('v2-new-menu').addEventListener('keydown',e=>{const items=[...$('v2-new-menu').querySelectorAll('a')],i=items.indexOf(document.activeElement);
      if(e.key==='ArrowDown'){e.preventDefault();items[(i+1)%items.length].focus();}if(e.key==='ArrowUp'){e.preventDefault();items[(i-1+items.length)%items.length].focus();}});
    $('v2-new-menu').addEventListener('focusout',e=>{if(!$('v2-new-menu').hidden&&e.relatedTarget&&!$('v2-new-menu').contains(e.relatedTarget)&&e.relatedTarget!==$('v2-new'))closeOverlays();});
    window.addEventListener('resize',()=>{if(matchMedia('(max-width:760px)').matches)document.documentElement.classList.remove('v2-collapsed');});
  }

  // Exposed for the automated browser tests only (no data, no access).
  window.WS2027={_recheck:()=>recheck(true),_resolve:D.resolve,_recover:D.recover,_state:()=>({signedIn:!!user,current:current&&current.id,stack:stack.map(x=>x.id),locked:lockedFor,previewing:!!previewCfg})};
  boot();
})();
