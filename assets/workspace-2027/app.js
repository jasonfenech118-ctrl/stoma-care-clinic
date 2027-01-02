/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 V2 — the application shell (design-kit/ contract).

   Access: the same Supabase session as the current Stoma Roster (same site,
   same saved sign-in — no second login). On opening, the account is checked
   with the server and must be Jason's account id; anyone else is shown
   nothing and sent back to the current version. Sign-out (here or in another
   tab), an expired session or another account signing in wipes everything
   from the page at once. The workspaces only read, but for a complication marked
   resolved or removed on the patient page. What else an account may open is
   ticked by Jason (Staff access, assets/staff-access.js).

   Shell: navy sidebar (collapsible) on a computer, bottom navigation with a
   More menu on a phone; search (Ctrl+K or /) over pages, patients,
   appointments, staff and product codes; theme; alerts; "New" quick actions
   (they open the matching page of the current version, where changes are
   made); browser Back / Forward move between workspaces and
   each workspace keeps its filters and scroll position.

   The pages of the current version run in one frame that stays open beside
   the workspace: they change inside it (window.wsEmbed, assets/ws-embed.js)
   as quickly as in the current version itself. Leaving a page asks first if
   something typed there would be lost.
   ─────────────────────────────────────────────────────────────────────────── */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const noteEl=$('ws-data-note');   // when the data was read: sits beside the title of the page shown
  const RV=window.RosterVersion,V=window.WSViews,V2=window.WSViews2,D=window.WSDesigner,SA=window.StaffAccess,I=n=>WSIcons.svg(n);
  const CONFIG={url:'https://gkixdimdmechujeqzfkl.supabase.co',key:'sb_publishable_o3y-iFcJ80dKRfrHA3mHuw_XI2qqjvS'};
  const NAV=[
    {id:'overview',label:'Today',icon:'overview',keys:'overview dashboard command centre home today'},
    {id:'patients',label:'Patients',icon:'patients',keys:'registry register patient list search stoma'},
    {id:'appointments',label:'Appointments',icon:'appointments',keys:'clinic day booking follow-up siting cancellations calendar'},
    {id:'care',label:'Clinical care',mobileLabel:'Handover',icon:'care',keys:'handover inpatients ward schedule v flange surgical rotation'},
    {id:'roster',label:'Staff roster',icon:'roster',keys:'roster shifts overtime til change of duty attendance staff on duty'},
    {id:'inventory',label:'Inventory',icon:'inventory',keys:'orders mml catalogue products codes appliances esrf'},
    {id:'analytics',label:'Analytics',icon:'analytics',keys:'intelligence research metrics reports service activity data quality'},
    {id:'admin',label:'Administration',icon:'admin',keys:'account audit access preview switch settings profile password sign out reports'},
    {id:'staff',label:'Staff access',icon:'idCard',keys:'staff access nurses permissions ticks add staff member new user add users account limit restrict'},
    {id:'library',label:'Stoma Library',icon:'book',keys:'library books reading chapters index reference textbook'},
    {id:'vision',label:'Stoma Vision',mobileLabel:'Stoma Vision',icon:'camera',keys:'stoma vision camera photo picture image upload practice'}];
  const TITLES=Object.assign(Object.fromEntries(NAV.map(n=>[n.id,n.label])),{patient:'Patient',connect:'CommCare communication'});
  const LEDE={overview:'',patients:'Every patient, their stomas and follow-up status.',appointments:'Clinic day, awaiting appointments, cancellations, sitings.',
    roster:'Shifts by month, week or day, with the same codes as the current roster.',inventory:'The weekly stores order catalogue and this week’s order.',analytics:'',
    admin:'Your account, the reports and this device.',staff:'Tick what each person can open.',
    library:'Clinical references and licensed books, with private access where required.',vision:'Educational image assessment and matching clinical atlas references.',patient:''};
  // Old 2027 V1 links keep working.
  const ALIAS={registry:'patients',holistic:'patient',handover:'care',intelligence:'analytics',service:'analytics',dashboard:'overview'};
  const BOTTOM=['overview','patients','appointments','care'];
  // Same area names, colours, order and page labels as the Classic tab map.
  // Destinations without a 2027 workspace explicitly open Classic.
  const AREAS=[
    ['today','Today','#7c3aed','overview', [['overview','Today','overview']]],
    ['calendar','Clinic Calendar','#db2777','roster',[
      ['roster','Monthly Roster'],['overtime','Overtime & Time in Lieu'],['daily-attendance','Daily Attendance'],['attendance-records','Attendance Records'],['cod','Change of Duty']]],
    ['appointments','Appointments','#2563eb','appointments',[
      ['appointments','Daily Clinic'],['staff-audit','Follow-up Planning'],['ot-followup','Overtime Follow-ups'],
      ['awaiting','Awaiting an appointment','appointments',{section:'awaiting'}],['cancelled','Cancelled appointments','appointments',{section:'cancelled'}]]],
    ['siting','Siting','#0891b2','care',[
      ['siting','Siting Session'],['siting-book','Book Siting Session'],['stomaperformed','Performed Stoma'],['nostoma','No Stomas Performed'],['siting-cancelled','Cancelled Stoma Appointments']]],
    ['handover','Handover','#f97316','care',[
      ['handover','Handover'],['postop','Postop Discharges'],['temporary','Temporary Patients'],['snapshots','Archived Handover']]],
    ['ordering','Orders','#ca8a04','inventory',[
      ['ordering','Weekly MML'],['esrf','ESRF'],['printing-press','Printing Press']]],
    ['surgical-rotation','Surgical Rotation','#65a30d','care',[
      ['surgical-rotation','Surgical Rotation']]],
    ['patients','Registry','#15803d','patients',[
      ['patients','Patient Registry'],['new-patients','New Patients'],['add-patient','Add Patient'],['update-register','Update Register'],
      ['duplicates','Needs Checking'],['fistulas','Fistulas & Bagging'],['operated-outside-mdh','Operated Outside MDH']]],
    ['audit','Audit & Reports','#dc2626','analytics',[
      ['data-analysis','Data Analysis'],['annual-report','Annual Report'],['registry-map','Map'],['dntu-policy','DNTU'],['audit-trail','Audit Trail'],
      ['analytics','Analytics','analytics']]],
    ['library','Stoma Library','#92400e','library',[
      ['library','All books','library']]],
    ['vision','Stoma Vision','#0d9488','vision',[['vision','Camera','vision']]],
    ['admin','Administration','#64748b','admin',[
      ['admin','Administration','admin'],['staff','Staff access','staff'],['profile','My Profile'],['login-audit','App Access Audit']]]
  ];
  // Pages that run the current version's own page inside 2027 (same data, same
  // saving), shown without the Classic top bars and with the 2027 look.
  const PAGE_LABEL={},PAGE_AREA={};
  AREAS.forEach(([aid,,,,pages])=>pages.forEach(([key,label,route])=>{if(!route){PAGE_LABEL[key]=label;PAGE_AREA[key]=aid;}}));
  // Quick actions that save open the editable page too.
  Object.assign(PAGE_LABEL,{appointments:'Daily Clinic',handover:'Handover',roster:'Monthly Roster',ordering:'Weekly MML'});
  Object.assign(PAGE_AREA,{appointments:'appointments',handover:'handover',roster:'calendar',ordering:'ordering',patients:'patients'});
  Object.assign(PAGE_LABEL,{patients:'Patient Registry',bell:'Reminders',help:'Help',tools:'Tools being tested'});
  Object.assign(PAGE_AREA,{bell:'today',help:'today',tools:'admin'});   // opened from the top bar, the bell and Today
  // Daily Clinic, Monthly Roster, Weekly MML and Patient Registry open the original pages with all their
  // features; the simpler 2027 summaries are kept only where a link asks for a specific date or section.
  const ORIGINAL_PAGE={appointments:'appointments',roster:'roster',inventory:'ordering',patients:'patients'};
  // "tab" is a Classic page key, or "record:<patient id>" for a full patient record.
  const validTab=t=>/^[a-z0-9-]{1,40}$/.test(String(t||''))||/^record:[A-Za-z0-9-]{1,64}$/.test(String(t||''));
  // Pages that show one part of a current-version page (view=…).
  const EMBED_VIEW={overtime:['roster','ottil']};
  // The Daily Clinic can open on a given day (date=), with its Print button ready (print=1).
  const embedUrl=(tab,p)=>EMBED_VIEW[tab]?'../index.html?stay=1&embed=1&view='+EMBED_VIEW[tab][1]+'#tab='+EMBED_VIEW[tab][0]:'../index.html?stay=1&embed=1#'+(String(tab).startsWith('record:')?'patient='+encodeURIComponent(tab.slice(7)):'tab='+encodeURIComponent(tab)
    +(tab==='appointments'&&p&&/^\d{4}-\d{2}-\d{2}$/.test(String(p.date||''))?'&date='+p.date+(p.print==='1'?'&print=1':''):''));
  const pageLabel=tab=>PAGE_LABEL[tab]||(String(tab).startsWith('record:')?'Patient record':String(tab).replace(/-/g,' ').replace(/^./,c=>c.toUpperCase()));
  const AREA_BY_ROUTE={overview:'today',roster:'calendar',appointments:'appointments',care:'handover',inventory:'ordering',patients:'patients',patient:'patients',analytics:'audit',admin:'admin',staff:'admin',library:'library',vision:'vision'};
  const DEFAULT_PAGE={overview:'overview',roster:'roster',appointments:'appointments',care:'handover',inventory:'ordering',patients:'patients',patient:'patients',analytics:'analytics',admin:'admin',staff:'staff',library:'library',vision:'vision'};
  let areaOpen=null,lastActiveArea=null,sideOpen=false;
  const phone=matchMedia('(max-width:760px)'), reduce=matchMedia('(prefers-reduced-motion: reduce)');
  let SB=null,user=null,lockedFor='',lastCheck=0,current=null,lastFocus=null;
  const stack=[],pageCache=new Map();
  const status=t=>{$('status').textContent=t||'';};
  const h=(...a)=>V.h(...a);
  // Administrators: Jason, Jacqueline, or the server-set clinic_admin flag (same as the current version).
  const isAdminUser=u=>!!u&&(RV.isOwner(u)||/jacqueline\.?sammut/i.test(String(u.email||''))||!!(u.app_metadata&&u.app_metadata.clinic_admin===true));
  const visionAllowed=()=>!!(user&&RV.isOwner(user));
  // Audit Trail and App Access Audit open only for the owner, in the current version too; so does Staff access.
  const OWNER_PAGES=['audit-trail','login-audit','staff'];
  /* What this account may open (assets/staff-access.js), by the name the page has there. */
  const pageOf=(id,p)=>id==='page'?String(p&&p.tab||''):id==='patient'?'patient-record':id==='appointments'&&p&&/^(awaiting|cancelled)$/.test(p.section)?p.section:DEFAULT_PAGE[id]||id;
  const mayOpen=(id,p)=>SA.may(pageOf(id,p))&&(id!=='vision'||visionAllowed())&&(id!=='staff'||RV.isOwner(user));
  const navItems=()=>NAV.filter(n=>n.id==='care'?SA.may('handover'):mayOpen(n.id));
  const visibleAreas=()=>AREAS.filter(a=>a[0]!=='vision'||visionAllowed())
    .map(a=>[...a.slice(0,4),a[4].filter(p=>SA.may(p[0])&&(RV.isOwner(user)||!OWNER_PAGES.includes(p[0])))]).filter(a=>a[4].length);
  const bottomItems=()=>(visionAllowed()?[...BOTTOM,'vision']:BOTTOM).filter(id=>navItems().some(n=>n.id===id));
  // Where 2027 starts: Today, or the first page this account may open.
  function homeEntry(n){
    const pages=AREAS.flatMap(a=>a[4]),key=SA.first(k=>pages.some(p=>p[0]===k))||'admin';
    const [,,route,params]=pages.find(p=>p[0]===key),id=route||'page',at=route?params||{}:{tab:key};
    return {id,params:at,key:keyOf(id,at),n:n||0};
  }

  /* ---------- leaving / access (same rules as V1) ---------- */
  const currentUrl=hash=>'../index.html?stay=1'+(hash?'#'+hash:'');
  const classicUrl=tab=>currentUrl(tab?'tab='+tab:'');
  async function returnToCurrent(){
    if((RV&&RV.launched())||!await frameMayGo())return;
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
  // Signing in there opens the version this account uses.
  const signInLink=()=>h('a',{class:'ws-btn ws-btn-primary',href:'../index.html'},'Go to the Stoma Roster sign-in');
  async function signOut(){
    if(!user||!await frameMayGo())return;
    const b=$('v2-signout');b.disabled=true;
    let error=null;try{error=(await SB.auth.signOut()).error;}catch(e){error=e;}
    b.disabled=false;
    if(error)return toast('Not signed out — check the connection and try again.');
    lock('signed-out');
    location.href='../index.html';   // the sign-in screen, for the next nurse
  }
  function lock(reason){
    if(lockedFor===reason)return;
    lockedFor=reason;
    try{WSData.wipe();}catch(e){}
    try{window.WSLibrary&&WSLibrary.wipe();}catch(e){}
    try{window.ClinicAccess&&ClinicAccess.stop();}catch(e){}
    $('sa-first')?.remove();
    pageCache.clear();stack.length=0;current=null;user=null;palIndex=null;stopLive();dropInner();
    closeOverlays();try{if($('v2-palette').open)$('v2-palette').close();if($('v2-confirm').open)$('v2-confirm').close();}catch(e){}
    reminders=null;orderDue=false;$('v2-newer').hidden=true;
    areaOpen=null;lastActiveArea=null;$('v2-nav').replaceChildren();$('workspace').replaceChildren();status('');noteEl.replaceChildren();$('v2-results').replaceChildren();
    $('ws-user').hidden=true;$('ws-user').textContent='';$('v2-side-user').textContent='';$('v2-alert-count').hidden=true;
    if(reason==='not-authorised'){
      document.title='Stoma Roster';
      gate('Stoma Roster','Returning to Stoma Roster…',[h('a',{class:'ws-btn ws-btn-primary',href:'../index.html?stay=1'},'Continue')]);
      setTimeout(()=>location.replace('../index.html?stay=1'),1500);
    }else if(reason==='switched')gate('Account changed','Sign in again to continue.',[signInLink()]);
    else if(reason==='nothing')gate('Nothing to open yet',SA.NOTHING,[h('button',{type:'button',class:'ws-btn ws-btn-primary',onclick:()=>location.reload()},'Try again'),
      h('button',{type:'button',class:'ws-btn',onclick:()=>SB.auth.signOut().catch(()=>{}).then(()=>{location.href='../index.html';})},'Sign out')]);
    else if(reason==='unavailable')gate('Cannot load','The page could not load what it needs (no connection?). Check the connection and reload.',[h('button',{type:'button',class:'ws-btn ws-btn-primary',onclick:()=>location.reload()},'Reload')]);
    else gate('You are signed out','Sign in to the Stoma Care Clinic to continue.',[signInLink()]);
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
    if(SA.set(r)||!onOpenPage())accessChanged(r);
  }
  // Is the page on screen (still) open for this account?
  const onOpenPage=()=>!current||mayOpen(current.id,current.at?{tab:current.at.tab}:current.params);
  // Jason changed what this account may open while 2027 is on screen.
  function accessChanged(u){
    if(SA.nothing())return lock('nothing');
    try{const api=innerApi();if(api)api.access(u);}catch(e){console.error(e);}
    freshData();orderDue=false;if(!SA.may('bell'))reminders=null;   // a list read while its page was closed came back empty
    buildNav();accessButtons();setBadge(0);refreshAlerts();checkOrder();
    if(!current)return;
    if(onOpenPage()){
      // What 2027 draws from the records itself is drawn again, with the ticks of now.
      if(!/^(page|connect|library|vision|staff)$/.test(current.id)){const keep=current,y=window.scrollY;current=null;show(keep,true);window.scrollTo(0,y);}
      return;
    }
    if(!leaveOk())return;   // something typed there is not saved: it stays, and is asked again at the next check
    closeOverlays();dropInner();stack.length=0;
    const e=homeEntry(current.n);current=null;
    history.replaceState(stateOf(e),'',hashOf(e));
    show(e);toast(SA.REFUSED);warmSoon();
  }
  // "+ New" and the bell go when there is nothing in them for this account; the search names only what it finds.
  const searchWords=()=>SA.limited()?'Search'+(SA.may('patient-record')?' patients and pages':' pages'):'Search patients, appointments, staff, codes or pages';
  function accessButtons(){$('v2-new').hidden=!quick().length;$('v2-alerts').hidden=!SA.may('bell');$('v2-search').querySelector('span').textContent=searchWords();}
  async function boot(){
    applyTheme(localTheme());
    if(!window.supabase||!window.WSData||!RV||!V||!V2||!D||!SA){lock('unavailable');return;}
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
    window.addEventListener('storage',e=>{
      if(user&&e.key&&/^sb-.+-auth-token$/.test(e.key)&&!e.newValue)lock('signed-out');
      if(e.key==='clinic:registry-updated')savedHere=true;   // a patient was changed on another page of this browser, a CommCare ticket included
    });
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){recheck(false);autoTick();}});
    setInterval(()=>recheck(true),5*60*1000);
    setInterval(autoTick,60*1000);
  }
  let wired=false;
  function unlock(u){
    SA.set(u);if(SA.nothing())return lock('nothing');
    user=u;lockedFor='';lastCheck=Date.now();
    WSData.init(SB,u.id);
    $('ws-user').textContent=u.email||'';$('ws-user').hidden=!u.email;
    $('v2-side-user').textContent=String(u.user_metadata&&u.user_metadata.full_name||'').trim()||u.email||'';
    try{window.ClinicAccess&&ClinicAccess.start(SB,u.id);}catch(e){}   // the App Access Audit, as in the current version
    $('ws-gate').hidden=true;$('ws-app').hidden=false;
    applyTheme(localTheme());
    applyMotion();
    try{$('v2-side-tag').textContent=RV.launched()?'':'Preview';}catch(e){}
    // Official from the launch: no way back to the current version.
    try{$('ws-return').hidden=RV.launched();}catch(e){}
    dropInner();
    buildNav();accessButtons();
    startConnect(u);
    setCollapsed(!phone.matches&&localGet('sr2027-collapsed:'+u.id)==='1',false);
    dataNote();startLive();
    if(!wired){wired=true;wire();}
    const to=linkOf(location.hash);
    // n: this page's place in the browser's history, so Back and Forward are told apart.
    const was=history.state,n=Number(was&&was.n)||0;
    history.replaceState({n},'',location.pathname+location.search);
    current=null;stack.length=0;
    show(homeEntry(n),true);
    if(was&&was.ws==='page'&&validTab(was.at)&&was.params&&validTab(was.params.tab))open('page',was.params,{inner:deeper(was)});
    else if(to&&to.id!=='overview')open(to.id,to.params);
    refreshAlerts();
    warmSoon();
    checkOrder();
    SA.welcome(SB,u,signOut);   // a new staff member chooses their own password first
  }

  /* ---------- small storage helpers (layout, theme, recent ids only) ---------- */
  const localGet=k=>{try{return localStorage.getItem(k);}catch(e){return null;}};
  const localSet=(k,v)=>{try{localStorage.setItem(k,v);}catch(e){}};
  const listGet=k=>{try{const a=JSON.parse(localGet(k)||'[]');return Array.isArray(a)?a.filter(x=>typeof x==='string').slice(0,20):[];}catch(e){return [];}};
  const localTheme=()=>{const t=localGet('sr2027-theme');return t==='dark'||t==='light'?t:(window.matchMedia&&matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light');};
  // No Motion switch: animation simply follows the device's reduced-motion setting.
  function applyMotion(){document.documentElement.dataset.motion=reduce.matches?'off':'on';}
  function applyTheme(t){
    document.documentElement.dataset.theme=t;
    const b=$('v2-theme');if(b){b.setAttribute('aria-pressed',String(t==='dark'));b.replaceChildren(I(t==='dark'?'sun':'moon'),h('span',{class:'v2-btn-label'},'Theme'));b.setAttribute('aria-label','Dark theme');}
  }

  /* ---------- the context every workspace gets ---------- */
  const ctx={
    open:(id,params)=>open(id,params||{}),
    openPatient:pid=>open('patient',{pid:String(pid)}),
    findPatient:()=>openPalette('patient'),
    navigationChanged:markAreas,
    openHandover,
    waiting:drawWaiting,
    currentUrl,classic:classicUrl,
    may:page=>SA.may(page),
    rpc:(name,args)=>SB.rpc(name,args),   // Staff access: saved by the database's own functions
    /* A patient's complications: one marked resolved, not resolved, or removed on the patient page.
       stomas as in assets/complication-flow.js. → {list,done} or {error}. */
    changeComplications:async(pid,change,stomas)=>{
      const email=user&&user.email||'',name=String(user&&user.user_metadata&&user.user_metadata.full_name||'').trim();
      const r=await window.ComplicationFlow.store(SB,pid,change,{by:name||window.ComplicationFlow.person(email),email,source:'Patient record',stomas});
      if(!r.error)savedHere=true;
      return r;
    },
    get isAdmin(){return isAdminUser(user);},
    user:()=>user||{},
    libraryToken:async()=>{
      if(!user||!RV.isOwner(user)||!SB)throw Error('Library access restricted.');
      const currentId=user.id;
      const {data,error}=await SB.auth.getSession();
      if(error||!data?.session?.access_token||data.session.user?.id!==currentId||user?.id!==currentId)throw Error('Sign in again to open the library.');
      return data.session.access_token;
    },
    recent:()=>user?listGet('sr2027-recent:'+user.id).slice(0,5):[],
    addRecent:pid=>{if(!user)return;const k='sr2027-recent:'+user.id;localSet(k,JSON.stringify([String(pid)].concat(listGet(k).filter(x=>x!==String(pid))).slice(0,5)));},
    favourites:()=>user?listGet('sr2027-fav:'+user.id):[],
    isFav:pid=>ctx.favourites().includes(String(pid)),
    toggleFav:pid=>{if(!user)return false;const k='sr2027-fav:'+user.id,l=listGet(k),on=!l.includes(String(pid));localSet(k,JSON.stringify(on?[String(pid)].concat(l).slice(0,20):l.filter(x=>x!==String(pid))));pageCache.delete(keyOf('overview',{}));return on;},
    clearRecent:()=>{if(!user)return;try{localStorage.removeItem('sr2027-recent:'+user.id);localStorage.removeItem('sr2027-fav:'+user.id);}catch(e){}pageCache.delete(keyOf('overview',{}));},
    setTitle:t=>{const el=$('workspace').querySelector('h1');if(el&&t){el.textContent=t;document.title=t+' · Stoma Roster 2027';}},
    layout:()=>D.resolve(designOf().published||D.DEFAULT),
    toast,confirm:confirmBox,returnToClassic:returnToCurrent,refreshData,signOut,
    get isOwner(){return !!user&&RV.isOwner(user);}
  };
  const designOf=()=>D.cleanDesign(user?RV.fromAccount(user).design:null);

  /* ---------- routes ---------- */
  const routes={
    overview:()=>V2.overview(ctx),
    patients:p=>V.VIEWS.registry(ctx,p),
    patient:p=>V.VIEWS.holistic(ctx,p),
    appointments:p=>V.VIEWS.appointments(ctx,p),
    care:()=>({el:null}),   // an address only: it opens the Handover (open)
    roster:p=>V2.roster(ctx,p),
    inventory:p=>V2.inventory(ctx,p),
    analytics:p=>V2.analytics(ctx,p),
    admin:()=>V2.admin(ctx),
    staff:p=>V2.staff(ctx,p),
    library:p=>window.WSLibrary?WSLibrary.view(ctx,p):{el:h('p',{class:'ws-alert'},'The library could not load.')},
    vision:()=>visionAllowed()&&window.WSLibrary?.visionView?WSLibrary.visionView(ctx):{el:h('p',{class:'ws-alert'},'Stoma Vision is not available for this account.')},
    // 💬 CommCare communication: Stoma Care Connect inside this page (not a new tab).
    connect:p=>{
      const at=validConnectAt(p.at)?p.at:'tickets';
      const box=h('div',{class:'v2-embed v2-connect-embed'},h('p',{class:'v2-lede'},'Opening Stoma Care Connect…'));
      (connectReady||Promise.resolve(false)).then(ok=>box.replaceChildren(ok
        ?h('iframe',{class:'v2-embed-frame',src:'stoma-care-connect.html?embed=1#'+at,title:'Stoma Care Connect',loading:'eager'})
        :h('p',{class:'ws-alert',role:'alert'},'Stoma Care Connect is not available for this account.')));
      return {el:box};
    },
    page:p=>{
      const tab=validTab(p.tab)?p.tab:'';
      if(!tab)return {el:h('p',{class:'ws-alert',role:'alert'},'This page is not available.')};
      return {el:null};   // shown in the frame beside the workspace (showInner)
    }
  };
  const keyOf=(id,params)=>id+'|'+JSON.stringify(params||{});
  // The workspace or page an address names: #page=handover, #connect=…, and the links of the first 2027 version.
  function linkOf(hash){
    const m=/^#([a-z]+)(?:=(.+))?$/.exec(hash);if(!m)return null;
    const id=ALIAS[m[1]]||m[1];if(!Object.hasOwn(routes,id))return null;
    let v='';try{v=decodeURIComponent(m[2]||'');}catch(e){return null;}
    return {id,params:v&&id==='patient'?{pid:v}:v&&id==='page'?{tab:v}:v&&id==='connect'?{at:v}:m[1]==='service'?{mode:'service'}:{}};
  }
  // o.summary: 2027's own list instead of the page of the current version (tests). o.inner: where the page
  // had got to. o.here: the browser has already made its place in the history (followLink).
  function open(id,params,o){
    o=o||{};
    id=ALIAS[id]||id;
    const otherDay=params&&params.date&&params.date!==new Date().toLocaleDateString('en-CA');
    if(ORIGINAL_PAGE[id]&&!o.summary&&!(params&&(params.section||otherDay||params.q))){params={tab:ORIGINAL_PAGE[id]};id='page';}
    if(id==='care'){params={tab:params&&params.tab==='rotation'?'surgical-rotation':'handover'};id='page';}
    if(!user||!routes[id]||((id==='vision'||id==='staff')&&!mayOpen(id)))return;
    if(!mayOpen(id,params)){toast(SA.REFUSED);return;}
    const key=keyOf(id,params),same=!!current&&current.key===key;
    if((same&&id!=='page')||!leaveOk())return;
    // Choosing the page that is already open starts it again: from its first screen, with today's date.
    if(same){current.inner=current.at=null;return show(current);}
    if(current){stash();stack.push(current);if(stack.length>50)stack.shift();}
    const entry={id,params:params||{},key,n:(current?current.n||0:0)+1};
    if(o.inner)entry.inner=o.inner;
    history[o.here?'replaceState':'pushState'](stateOf(entry),'',hashOf(entry));
    show(entry);
  }
  const stateOf=e=>Object.assign({ws:e.id,params:e.params,n:e.n},e.at&&e.at.tab!==e.params.tab?{at:e.at.tab}:null);
  // A page reached inside another one (a record from the Registry): Back leads to that one.
  const deeper=s=>{const base=String(s.params.tab),rec=/^record:(.+)$/.exec(base);return {tab:s.at,trail:[rec?{type:'patient',id:rec[1]}:{type:'tab',name:base==='overtime'?'roster':base}]};};
  const hashOf=e=>'#'+e.id+(e.params.pid?'='+encodeURIComponent(e.params.pid):e.id==='page'&&e.params.tab?'='+encodeURIComponent(e.at?e.at.tab:e.params.tab):e.id==='connect'&&e.params.at?'='+encodeURIComponent(e.params.at):'');
  // Handover is the current version's own Handover page (colour codes, editing).
  function openHandover(){open('page',{tab:'handover'});}
  function stash(){
    if(!current||current.id==='page'||current.id==='staff')return;   // the frame keeps its page itself; the staff list is read again
    const el=$('workspace').firstElementChild;
    if(el&&current.id==='vision'){el._disposeView?.();pageCache.delete(current.key);return;}
    if(el&&el.classList.contains('v2-page'))pageCache.set(current.key,{el,scroll:window.scrollY});
  }
  function show(entry,initial){
    if(!mayOpen(entry.id,entry.params))entry=homeEntry(entry.n);
    current=entry;document.documentElement.dataset.workspace=entry.id;closeOverlays();
    // Something was saved since these figures were read: read them again. After a colleague's
    // change only Today is, so a list in use keeps its filters.
    if(!initial&&entry.id!=='page'&&(savedHere||(changed&&entry.id==='overview')))freshData();
    const cached=entry.id==='overview'||entry.id==='vision'||(entry.id==='library'&&entry.params?.atlas)?null:pageCache.get(entry.key);
    let page;
    if(cached){page=cached.el;$('workspace').replaceChildren(page);requestAnimationFrame(()=>window.scrollTo(0,cached.scroll||0));}
    else{page=build(entry);$('workspace').replaceChildren(page);window.scrollTo(0,0);}
    const title=page.querySelector('h1').textContent;
    page.querySelector('.v2-pagehead>h1').after(noteEl);
    document.title=title+' · Stoma Roster 2027';
    $('v2-back').hidden=!stack.length;
    if(entry.id==='page'&&validTab(entry.params.tab))showInner(entry);else restInner();
    markAreas();
    if(!initial){const h1=page.querySelector('h1');h1.focus({preventScroll:true});}
  }
  function build(entry){
    let view;
    try{view=routes[entry.id](Object.assign({},entry.params));}catch(e){view={el:h('p',{class:'ws-alert',role:'alert'},'This workspace could not be shown: '+e.message)};}
    const title=entry.id==='page'?(entry.at?entry.at.title:pageLabel(entry.params.tab)):view.title||TITLES[entry.id];
    // The title and the time the data was read. Back and Refresh data are in the top bar, the same on every page.
    let head=view.head?h('div',{class:'ws-panel-nav'},view.head):null;
    if(entry.id==='patient'&&entry.params.pid){
      const on=ctx.isFav(entry.params.pid);
      const fav=h('button',{type:'button',class:'ws-btn ws-btn-sm v2-fav','aria-pressed':String(on),onclick:()=>{const now=ctx.toggleFav(entry.params.pid);fav.setAttribute('aria-pressed',String(now));fav.lastChild.textContent=now?'Favourite':'Add to favourites';toast(now?'Added to favourites (this account).':'Removed from favourites.');}},I('star'),h('span',null,on?'Favourite':'Add to favourites'));
      head=h('div',{class:'ws-panel-nav'},fav);
    }
    const page=h('section',{class:'v2-page v2-enter','aria-labelledby':'v2-h1'},
      h('div',{class:'v2-pagehead'},h('h1',{id:'v2-h1',tabindex:'-1'},title),head),
      (view.lede??LEDE[entry.id])?h('p',{class:'v2-lede'},view.lede??LEDE[entry.id]):null,
      view.el);
    if(typeof view.dispose==='function')page._disposeView=view.dispose;
    return page;
  }
  /* Back: one step inside the page first (an open window, an Encounter, the page a record was
     opened from), then the 2027 page before it. The browser's own Back button does the same. */
  function goBack(){
    const r=stepBackInner();
    if(r||!stack.length||!leaveOk())return;
    leaving=true;history.back();
  }
  let leaving=false,stayPut=false;
  const goButStay=steps=>{stayPut=true;setTimeout(()=>{stayPut=false;},1000);history.go(steps);};   // the address only
  function onPop(e){
    if(!user)return;
    if(stayPut){stayPut=false;return;}
    const s=e.state;
    if(!s&&location.hash&&current)return followLink(linkOf(location.hash));
    if(!leaving&&current){
      const steps=(current.n||0)-(Number(s&&s.n)||0);   // more than 0: Back
      if((steps>0&&stepBackInner())||!leaveOk()){
        if(steps)goButStay(steps);
        return;
      }
    }
    leaving=false;
    stash();
    if(s?.ws&&!Object.hasOwn(routes,s.ws)){
      history.replaceState({n:s.n},'',location.pathname+location.search);
      stack.length=0;
      return show(homeEntry(s.n));
    }
    const entry=s&&s.ws?{id:s.ws,params:s.params||{}}:homeEntry();
    entry.key=keyOf(entry.id,entry.params);entry.n=Number(s&&s.n)||0;
    if(entry.id==='page'&&validTab(s.at))entry.inner=deeper(s);
    // The same page can be in the history twice: the one at this place in it.
    const i=stack.map(x=>x.key===entry.key&&(x.n||0)===entry.n).lastIndexOf(true);
    if(i>=0){const back=stack[i];stack.length=i;show(back);}
    else if(!s||!s.ws){stack.length=0;show(entry);}
    else{if(current)stack.push(current);show(entry);}
    const h1=$('workspace').querySelector('h1');if(h1)h1.focus({preventScroll:true});
  }

  // An address typed, or a bookmark chosen, while 2027 is open in this tab.
  function followLink(to){
    const was=current,again=hashOf(was)===location.hash;
    if(to)open(to.id,to.params,{here:true});
    if(current!==was)return;
    if(again)history.replaceState(stateOf(was),'',hashOf(was));   // the same page: its place is kept
    else goButStay(-1);   // no such page, or the nurse stays to save something
  }

  /* ---------- the pages of the current version: one frame, kept open ---------- */
  // inner.entry: the page (history entry) whose content the frame holds. inner.want: a page asked
  // for while the frame is still starting. A new frame is started only the first time, for Refresh
  // data, on another day, or when the last one never started.
  const inner={el:null,entry:null,want:null,serial:0,day:'',begun:0,seen:0,timer:null};
  let warmTimer=null;
  const dayNow=()=>new Date().toLocaleDateString('en-CA');
  const innerApi=()=>{try{const a=inner.el&&inner.el.contentWindow.wsEmbed;return a&&a.ready?a:null;}catch(e){return null;}};
  const innerShown=()=>!!current&&current.id==='page'&&inner.entry===current;
  function dropInner(){
    clearTimeout(warmTimer);clearTimeout(inner.timer);
    if(inner.el)inner.el.remove();
    Object.assign(inner,{el:null,entry:null,want:null,serial:0,seen:0});
    restInner();
  }
  function startInner(src,title){
    clearTimeout(inner.timer);
    if(inner.el)inner.el.remove();
    inner.el=h('iframe',{class:'v2-embed-frame',src,title,loading:'eager'});
    Object.assign(inner,{entry:null,want:null,serial:0,day:dayNow(),begun:Date.now()});
    const mine=inner.el;
    mine.addEventListener('load',()=>{
      let there=false;try{there=!!mine.contentDocument.getElementById('app');}catch(e){}
      if(!there&&mine===inner.el)innerFailed();
    });
    $('ws-frame-host').classList.remove('is-line');
    $('ws-frame-host').replaceChildren(mine);
  }
  // It could not be fetched (no connection): said only when a page is waiting for it. The next page asked for tries again.
  function innerFailed(){
    const w=inner.want;inner.begun=0;clearTimeout(inner.timer);
    if(!w||current!==w.entry)return;
    inner.want=null;inner.entry=null;restInner();
    w.entry.inner={tab:w.tab,trail:w.trail,scroll:w.scroll,day:w.day};
    $('workspace').firstElementChild.append(h('p',{class:'ws-alert',role:'alert'},'This page could not be loaded. Check the connection, then try again.'),
      h('button',{type:'button',class:'ws-btn ws-btn-primary',onclick:()=>{if(current===w.entry)show(current);}},'Try again'));
  }
  // Gets ready in the background, so the first page opens at once too (not on a device that saves data).
  function warmSoon(){
    clearTimeout(warmTimer);if(navigator.connection&&navigator.connection.saveData)return;
    warmTimer=setTimeout(()=>{if(user&&!inner.el)startInner('../index.html?stay=1&embed=1','Stoma Roster');},1500);
  }
  // Out of sight, but still laid out at its size and still open.
  function restInner(){
    const host=$('ws-frame-host');
    if(host.classList.contains('is-shown'))inner.seen=Date.now();
    host.classList.remove('is-shown','is-loading');host.inert=true;host.setAttribute('aria-hidden','true');
  }
  const innerWait=on=>{$('ws-frame-host').classList.toggle('is-loading',!!on);};
  // What a page with buttons of its own writes beside them: this title and the time the data was read.
  function headline(){
    if(inner.want||!innerShown())return;   // still opening: written once the page is there
    const api=innerApi(),el=$('v2-h1');
    if(api&&el)try{api.head(el.textContent,noteEl.textContent);}catch(e){console.error(e);}
  }
  function showInner(entry){
    const host=$('ws-frame-host'),p=entry.params,was=entry.inner||{},tab=was.tab||p.tab;
    host.classList.add('is-shown');host.inert=false;host.removeAttribute('aria-hidden');innerWait(false);
    // A new day starts it afresh, unless something typed there (Change of Duty …) would go with it.
    const api=innerApi(),sameDay=inner.day===dayNow()||!!(api&&api.typed());
    if(api&&sameDay&&inner.entry===entry&&!was.gone&&entry.inner){   // still there as it was left
      entry.inner=null;named(entry);
      api.wake(Date.now()-inner.seen>10*60*1000);return;
    }
    const starting=!!inner.el&&!api&&sameDay&&Date.now()-inner.begun<25000,anew=!starting&&!(api&&sameDay);
    if(anew)startInner(embedUrl(tab,{date:p.date||(typeof was.day==='string'?was.day:''),print:p.print}),pageLabel(tab));
    else if(starting)innerWait(true);
    inner.entry=entry;
    entry.at=!was.tab||was.tab===p.tab?null:!was.gone&&entry.at||{tab:was.tab,title:pageLabel(was.tab)};
    inner.want={entry,tab,back:!!entry.inner,trail:was.trail,scroll:was.scroll,day:was.day||p.date||'',print:p.print==='1',fresh:p.from==='today',direct:anew};
    entry.inner=null;
    named(entry);
    if(!anew&&api)giveInner();
    else{   // it never started: once more, with the page in its address
      clearTimeout(inner.timer);
      inner.timer=setTimeout(()=>{if(inner.want&&!inner.want.direct&&current===entry){entry.inner=was;inner.begun=0;showInner(entry);}},25000);
    }
  }
  // Hands the page asked for to the frame, once it has started.
  function giveInner(){
    const api=innerApi(),w=inner.want;
    if(!api)return;
    if(!w){api.adopt({serial:inner.serial});return;}   // it started again by itself (after a restore from the audit trail)
    inner.want=null;innerWait(false);
    if(!user||current!==w.entry){inner.entry=null;return;}
    headline();
    let ok;
    try{
      // Started with this very page in its address: it is already there.
      if(w.direct&&api.view().tab===w.tab&&!(w.back&&w.day&&w.tab!=='appointments'))ok=api.adopt({serial:++inner.serial,trail:w.trail,scroll:w.scroll});
      else ok=api.show(w.tab,{serial:++inner.serial,back:w.back,trail:w.trail,scroll:w.scroll,day:w.day,print:w.print,fresh:w.fresh});
    }catch(e){console.error(e);ok=false;}
    if(!ok){
      restInner();inner.entry=null;
      $('workspace').firstElementChild.append(h('p',{class:'ws-alert',role:'alert'},'This page is not available for this account.'));
    }
  }
  // The title, the address and the menu follow what the frame shows.
  function named(entry){
    const at=entry.at||{tab:entry.params.tab,title:pageLabel(entry.params.tab)};
    if(inner.el){Object.assign(inner.el.dataset,{page:at.tab,date:entry.params.date||'',print:entry.params.print||''});inner.el.title=at.title;}
    const el=$('workspace').querySelector('h1');
    if(current!==entry||!el)return;
    if(el.textContent!==at.title)el.textContent=at.title;
    document.title=at.title+' · Stoma Roster 2027';headline();
    history.replaceState(stateOf(entry),'',hashOf(entry));
  }
  function innerMoved(m){
    if(m.serial!==inner.serial||inner.want||!innerShown()||!validTab(m.tab))return;
    const title=String(m.title||'')||PAGE_LABEL[m.tab]||String(m.label||'')||pageLabel(m.tab);
    current.at=m.tab===current.params.tab&&title===pageLabel(m.tab)?null:{tab:m.tab,title};
    named(current);markAreas();
  }
  // One step back inside the page. true: something closed or moved (or the nurse chose to stay).
  function stepBackInner(){
    const api=innerShown()&&innerApi();if(!api)return false;
    let r='';try{r=api.back();}catch(e){console.error(e);}
    if(r==='saving')toast('Still saving — try again in a moment.');
    return !!r;
  }
  // May the nurse leave this page? Asks when something typed there would be lost. all: the frame itself goes.
  function leaveOk(all){
    if(current&&current.id==='connect'){   // Stoma Care Connect: a reply or a referral being typed
      try{const c=$('workspace').querySelector('iframe').contentWindow.ConnectUI;if(c&&c.unsaved()&&!window.confirm('You have typed something here that is not saved. Leave without saving it?'))return false;}catch(e){}
    }
    if($('workspace').querySelector('[data-unsaved]')&&!window.confirm('These ticks are not saved. Leave without saving them?'))return false;
    const api=innerApi(),shown=innerShown();
    if(!api||(!shown&&!all))return true;
    let r;try{r=api.leave(!!all);}catch(e){console.error(e);return true;}
    if(!r.ok){if(r.why==='saving')toast('Still saving — try again in a moment.');return false;}
    if(shown)current.inner=r;
    return true;
  }
  // The frame itself goes (refresh, sign-out, the current version): asked first, and only once what
  // was just typed there has reached the clinic's records. One of them at a time.
  let going=false;
  async function frameMayGo(){
    if(going||!leaveOk(true))return false;
    const api=innerApi();let ok=true;going=true;
    try{if(api)ok=await api.settled();}catch(e){console.error(e);}
    going=false;
    if(!ok)toast('Still saving — try again in a moment.');
    return ok;
  }

  /* ---------- Classic navigation groups, shared by desktop and phone ---------- */
  function activeArea(){
    const id=current?.id,el=$('workspace');
    if(id==='connect')return ['connect','connect'];
    if(id==='appointments'&&current.params?.section)return ['appointments',current.params.section];
    if(id==='page'){
      const tab=current.at?.tab||current.params?.tab||'';
      return [PAGE_AREA[tab]||(tab.startsWith('record:')?'patients':PAGE_AREA[current.params?.tab]||'today'),tab];
    }
    return [AREA_BY_ROUTE[id]||'today',DEFAULT_PAGE[id]||'overview'];
  }
  function markAreas(){
    const [active,page]=activeArea(),area=AREAS.find(a=>a[0]===active)||CONNECT_AREA;
    const cb=$('v2-connect');if(cb){if(active==='connect')cb.setAttribute('aria-current','page');else cb.removeAttribute('aria-current');}
    if(active!==lastActiveArea){
      areaOpen=active==='today'?null:active;
      lastActiveArea=active;
    }
    const nav=$('v2-nav');
    nav.querySelectorAll('[data-area]').forEach(b=>{
      if(b.dataset.area===active)b.setAttribute('aria-current',active==='today'?'page':'location');else b.removeAttribute('aria-current');
      if(!b.hasAttribute('aria-controls'))return;
      const expanded=b.dataset.area===areaOpen&&!document.documentElement.classList.contains('v2-collapsed');
      b.setAttribute('aria-expanded',String(expanded));
      $(b.getAttribute('aria-controls')).hidden=!expanded;
    });
    $('v2-area-current').textContent=area[1]+(area[4].length===1?'':' / '+(area[4].find(x=>x[0]===page)?.[1]||area[4][0][1]));
    nav.querySelectorAll('[data-area-page]').forEach(b=>{
      if(b.dataset.areaPage===page)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
    });
    document.documentElement.style.setProperty('--v2-active-area',area[2]);
    markNav(current?.id==='patient'?'patients':current?.id==='page'?({handover:'care',patients:'patients',appointments:'appointments'}[page]||(page.startsWith('record:')?'patients':'page')):current?.id);
  }
  function chooseAreaRoute(route,params){
    const wasOpen=sideOpen;
    closeOverlays();
    const key=keyOf(route,params||{});
    if(current?.key===key&&route!=='page'){
      if(wasOpen)$('v2-h1')?.focus({preventScroll:true});
      return;
    }
    open(route,params||{});
  }
  function setCollapsed(on,save=true){
    document.documentElement.classList.toggle('v2-collapsed',on);
    $('v2-collapse').setAttribute('aria-expanded',String(!on));
    $('v2-collapse').setAttribute('aria-label',on?'Expand the side menu':'Collapse the side menu');
    if(save&&user)localSet('sr2027-collapsed:'+user.id,on?'1':'0');
    markAreas();
  }
  function toggleGroup(id){
    if(document.documentElement.classList.contains('v2-collapsed')){
      areaOpen=id;
      return setCollapsed(false);
    }
    areaOpen=areaOpen===id?null:id;
    markAreas();
  }
  function buildNav(){
    const connect=$('v2-connect')?.closest('.v2-connect-group')||connectNav();   // kept as it is when the menu is drawn again
    $('v2-nav').replaceChildren(...visibleAreas().map(([id,label,color,icon,pages])=>{
      const direct=id==='today'||id==='vision';
      const listId='v2-group-'+id;
      const button=h('button',{type:'button',class:'v2-area-tab',dataset:{area:id,...(direct?{nav:id==='today'?'overview':'vision'}:{})},
        'aria-expanded':direct?undefined:'false','aria-controls':direct?undefined:listId,
        onclick:()=>direct?chooseAreaRoute(id==='today'?'overview':'vision'):toggleGroup(id)},
        I(NAV.find(n=>n.id===icon).icon),h('span',{class:'v2-nav-label'},label),direct?null:I('chevronDown'));
      return h('div',{class:'v2-area-group',style:'--area-color:'+color},button,direct?null:
        h('ul',{id:listId,class:'v2-area-links',hidden:true},pages.map(([key,label,route,params])=>
          h('li',null,route
            ?h('button',{type:'button',class:'v2-area-choice',dataset:{areaPage:key,nav:route},onclick:()=>chooseAreaRoute(route,params)},label)
            :h('button',{type:'button',class:'v2-area-choice',dataset:{areaPage:key,nav:'page'},onclick:()=>chooseAreaRoute('page',{tab:key})},label)))));
    }),connect);
    const menu=h('button',{type:'button',id:'v2-menu-btn','aria-haspopup':'dialog','aria-expanded':'false','aria-controls':'v2-sidebar',onclick:()=>toggleSidebar()},I('more'),h('span',null,'Menu'));
    $('v2-bottom').replaceChildren(...bottomItems().map(id=>{const n=NAV.find(x=>x.id===id);return h('button',{type:'button',dataset:{nav:id},onclick:()=>chooseAreaRoute(id,id==='care'?{tab:'handover'}:null)},I(n.icon),h('span',null,n.mobileLabel||n.label));}),menu);
    markAreas();
  }
  /* 💬 CommCare communication (Stoma Care Connect) — hidden until the database says
     this account has Connect; assets/connect-hub.js fills the badge and raises live
     alerts. Connect opens inside this page (the connect route), not in a new tab —
     and so do Connect links from the pages embedded here (they post a message). */
  const CONNECT_AREA=['connect','CommCare communication','#c026d3','overview',[['connect','CommCare communication']]];
  const validConnectAt=a=>/^(tickets|ep=[A-Za-z0-9_-]{1,80}|pt=[A-Za-z0-9_-]{1,80})$/.test(String(a||''));
  let connectReady=null;
  function openConnect(at){
    at=String(at||'').replace(/^#/,'');
    if(!validConnectAt(at))at='tickets';
    closeOverlays();
    const params=at==='tickets'?{}:{at},key=keyOf('connect',params);
    if(current?.key===key)return $('v2-h1')?.focus({preventScroll:true});
    open('connect',params);
  }
  function connectNav(){
    const badge=h('span',{id:'v2-connect-count',class:'v2-badge',hidden:true,'aria-hidden':'true'});
    const button=h('button',{type:'button',id:'v2-connect',class:'v2-area-tab'},I('chat'),
      h('span',{class:'v2-nav-label'},'CommCare communication'),badge);
    return h('div',{class:'v2-area-group v2-connect-group',style:'--area-color:#c026d3',hidden:true},button);
  }
  // Pages embedded here (Connect, the classic pages' 💬 buttons, the discharge steps) ask the
  // 2027 page to open Connect, a patient file or one of its pages. Same origin and one of
  // our own frames only.
  window.addEventListener('message',e=>{
    if(e.origin!==location.origin||!e.data||typeof e.data!=='object')return;
    const fromInner=!!inner.el&&inner.el.contentWindow===e.source;
    if(!fromInner&&![...document.querySelectorAll('#workspace iframe')].some(f=>f.contentWindow===e.source))return;
    if(fromInner&&e.data.type==='page-ready')giveInner();
    else if(fromInner&&e.data.type==='page-shown')innerMoved(e.data);
    else if(fromInner&&e.data.type==='saved')savedHere=true;
    else if(fromInner&&e.data.type==='reminders')gotReminders(e.data);
    else if(fromInner&&e.data.type==='search-open')openPalette();
    else if(e.data.type==='connect-open'&&connectReady)connectReady.then(ok=>{if(ok)openConnect(e.data.at);});
    else if(e.data.type==='connect-patient'&&/^[A-Za-z0-9_-]{1,80}$/.test(String(e.data.pid||''))){closeOverlays();open('patient',{pid:String(e.data.pid)});}
    else if(e.data.type==='page-open'&&Object.hasOwn(PAGE_LABEL,String(e.data.tab))){closeOverlays();open('page',{tab:String(e.data.tab)});}
  });
  function startConnect(u){
    const btn=$('v2-connect');if(!btn||!window.ConnectHub){connectReady=Promise.resolve(false);return;}
    const group=btn.closest('.v2-connect-group');
    connectReady=ConnectHub.init({db:SB,userId:u.id,button:btn,badge:$('v2-connect-count'),url:'stoma-care-connect.html',
      open:hash=>{if(sideOpen)setSidebarOpen(false);openConnect(hash);},
      openPatient:id=>{closeOverlays();open('patient',{pid:String(id)});}})
      .then(ok=>{if(group)group.hidden=!ok;return !!ok;}).catch(()=>false);
  }
  function markNav(id){
    $('v2-bottom').querySelectorAll('[data-nav]').forEach(b=>{if(b.dataset.nav===id)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
    const menu=$('v2-menu-btn');if(menu){if(id&&!bottomItems().includes(id))menu.setAttribute('aria-current','page');else menu.removeAttribute('aria-current');}
  }
  function setSidebarOpen(on){
    sideOpen=on;
    const side=$('v2-sidebar');
    document.documentElement.classList.toggle('v2-side-open',on);
    $('v2-menu-btn')?.setAttribute('aria-expanded',String(on));
    if(on){side.setAttribute('role','dialog');side.setAttribute('aria-modal','true');}
    else{side.removeAttribute('role');side.removeAttribute('aria-modal');}
    document.querySelectorAll('.v2-main,#v2-bottom,.skip-link').forEach(el=>{el.inert=on;});
  }
  function toggleSidebar(){
    if(!phone.matches)return;
    const opening=!sideOpen;
    closeOverlays();
    if(!opening){restoreFocus();return;}
    lastFocus=$('v2-menu-btn');
    const [active]=activeArea();
    areaOpen=active==='today'?null:active;
    setSidebarOpen(true);
    markAreas();
    scrim(toggleSidebar);
    $('v2-side-close').focus();
  }

  /* ---------- overlays: New menu, alerts drawer, More sheet, confirm ---------- */
  let scrimEl=null;
  function scrim(onClose){scrimEl=h('div',{class:'v2-scrim',onclick:onClose});document.body.append(scrimEl);}
  function closeOverlays(except){
    if(except!=='new'&&$('v2-new-menu')&&!$('v2-new-menu').hidden){$('v2-new-menu').hidden=true;$('v2-new').setAttribute('aria-expanded','false');}
    if(except!=='alerts'&&$('v2-alerts-drawer')&&!$('v2-alerts-drawer').hidden){$('v2-alerts-drawer').hidden=true;$('v2-alerts').setAttribute('aria-expanded','false');}
    if(sideOpen)setSidebarOpen(false);
    if(scrimEl){scrimEl.remove();scrimEl=null;}
  }
  function restoreFocus(){if(lastFocus&&document.body.contains(lastFocus))try{lastFocus.focus();}catch(e){}lastFocus=null;}
  const QUICK=[['Add a patient','add-patient'],['Book an appointment','appointments'],['Siting session','siting'],['Handover review','handover'],['Overtime or TIL entry','roster'],['Weekly order','ordering'],['To-do or reminder','bell']];
  const quick=()=>QUICK.filter(([,tab])=>SA.may(tab));
  function toggleNew(){
    const m=$('v2-new-menu'),opening=m.hidden;closeOverlays(opening?'new':null);
    if(!opening){restoreFocus();return;}
    lastFocus=$('v2-new');m.hidden=false;$('v2-new').setAttribute('aria-expanded','true');
    m.replaceChildren(...quick().map(([l,tab])=>h('button',{type:'button',role:'menuitem',onclick:()=>{closeOverlays();open('page',{tab});}},I('plus'),l)));
    m.querySelector('button').focus();
  }
  function toggleAlerts(){
    const d=$('v2-alerts-drawer'),opening=d.hidden;closeOverlays(opening?'alerts':null);
    if(!opening){restoreFocus();return;}
    lastFocus=$('v2-alerts');d.hidden=false;$('v2-alerts').setAttribute('aria-expanded','true');
    const list=h('div',null,h('span',{class:'v2-skel'}),h('span',{class:'v2-skel'}));
    d.replaceChildren(h('div',{class:'v2-drawer-head'},h('h2',{id:'v2-alerts-h',tabindex:'-1'},'Alerts'),h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:toggleAlerts,'aria-label':'Close alerts'},I('close'))),
      h('button',{type:'button',id:'v2-rem',class:'ws-btn v2-today-action',onclick:openReminders}),
      h('p',{class:'ws-note'},'Worked out from the records now. Each one stays until the work is done.'),list);
    drawWaiting();
    scrim(toggleAlerts);
    d.querySelector('h2').focus();
    V2.alerts(ctx).then(items=>{setBadge(items.length);list.replaceChildren(...(items.length?items.map(a=>h('div',{class:'v2-alert-item'+(a.tone==='bad'?' is-bad':''),role:'note'},h('strong',null,(a.tone==='bad'?'Urgent: ':'')+a.title),h('span',null,a.text),h('div',null,h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{closeOverlays();lastFocus=null;a.go();}},'Open →')))):[h('p',{class:'ws-empty'},'Nothing needs attention.')]));})
      .catch(e=>{if(String(e&&e.message)!=='stale')list.replaceChildren(h('p',{class:'ws-alert',role:'alert'},'Alerts could not be loaded: '+String(e&&e.message||e)));});
  }
  /* ---------- the bell's reminders and to-dos, and the weekly order ---------- */
  // Counted by the page of the current version in the frame, with its own rules; null: not known yet.
  let reminders=null,orderDue=false,alertCount=0;
  const openReminders=()=>{closeOverlays();lastFocus=null;open('page',{tab:'bell'});};
  function gotReminders(m){
    if(!SA.may('bell'))return;
    const n=x=>Math.max(0,Math.floor(Number(x))||0);
    reminders={n:n(m.n),flange:n(m.flange),failed:m.failed===true};
    setBadge(alertCount);drawWaiting();
  }
  function drawWaiting(){
    const r=reminders,label=h('span',null,'Reminders and to-dos',r?null:h('small',null,'Open to see them'),r&&r.failed?h('small',null,'Some could not be checked'):null);
    const tag=r?h('span',{class:'v2-tag'+(r.n?' is-warn':'')},String(r.n)):h('span');
    const fill=b=>b.replaceChildren(label.cloneNode(true),tag.cloneNode(true),I('chevronRight'));
    if($('v2-rem'))fill($('v2-rem'));
    const box=$('workspace').querySelector('.v2-today-rem');if(!box)return;
    const lines=[];
    if(orderDue)lines.push(h('button',{type:'button',class:'ws-btn v2-today-action',dataset:{todo:'order'},onclick:()=>open('page',{tab:'ordering'})},h('span',null,'Weekly stores order to send'),h('span',{class:'v2-tag is-warn'},'Today'),I('chevronRight')));
    if(r&&(r.n||r.failed)){const b=h('button',{type:'button',class:'ws-btn v2-today-action',dataset:{todo:'reminders'},onclick:openReminders});fill(b);lines.push(b);}
    box.replaceChildren(...lines);box.hidden=!lines.length;
  }
  // Saturday from 06:30, until somebody has sent it (assets/ordering.js).
  function checkOrder(){
    const O=window.ClinicOrdering;if(!O||!user||!SA.may('ordering'))return;
    O.init({db:SB});
    O.isDue().then(on=>{if(user&&on!==orderDue){orderDue=on;drawWaiting();}}).catch(()=>{});
  }
  /* ---------- a newer version is ready ---------- */
  const buildNo=b=>{const m=/^(\d{4})\.(\d{2})\.(\d{2})-(\d+)$/.exec(String(b||''));return m?Number(m[1]+m[2]+m[3])*1e6+Number(m[4]):0;};
  let newerAsked=0,newerNo='';
  async function checkNewer(){
    if(!user||Date.now()-newerAsked<60000)return;newerAsked=Date.now();
    try{
      const r=await fetch('../build.json?t='+Date.now(),{cache:'no-store'});if(!r.ok)return;
      const live=String((await r.json()).build||''),mine=buildNo(document.documentElement.dataset.build);
      if(user&&mine&&buildNo(live)>mine&&live!==newerNo){
        $('v2-newer').hidden=false;
        $('v2-newer').replaceChildren(h('span',null,'A newer version of the app is ready.'),
          h('button',{type:'button',class:'ws-btn ws-btn-sm ws-btn-primary',onclick:async()=>{if(!await frameMayGo())return;
            try{await fetch('../index.html?stay=1&embed=1',{cache:'reload'});}catch(e){}   // the page in the frame comes new as well
            location.reload();}},'Reload now'),
          h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{newerNo=live;$('v2-newer').hidden=true;}},'Not now'));
      }
    }catch(e){}
  }
  // The flange changes are in both lists: counted once.
  function setBadge(alerts){alertCount=alerts;const n=alerts+(reminders?Math.max(0,reminders.n-reminders.flange):0),b=$('v2-alert-count');b.hidden=!n;b.textContent=String(n);$('v2-alerts').setAttribute('aria-label','Alerts'+(n?', '+n+' need attention':''));}
  function refreshAlerts(){if(!user||!SA.may('bell'))return;V2.alerts(ctx).then(items=>{if(user)setBadge(items.length);}).catch(()=>{});}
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
  let palIndex=null,palSel=0,palItems=[],palScope='all',palRequest=0;
  async function buildIndex(){
    const items=navItems().map(n=>({kind:'Page',label:n.label,text:(n.label+' '+n.keys).toLowerCase(),go:()=>open(n.id,{})}));
    if(SA.may('bell'))items.push({kind:'Page',label:'Reminders',text:'reminders bell to-do todo task dated reminder',go:openReminders});
    items.push({kind:'Page',label:'Help',text:'help manual how to guide',go:()=>open('page',{tab:'help'})});
    const none={rows:[]},read=(page,get)=>SA.may(page)?get().catch(()=>none):none;
    const [p,a,s]=await Promise.all([read('patient-record',WSData.patients),read('appointments',WSData.appointments),read('roster',WSData.staff)]);
    p.rows.forEach(x=>items.push({kind:'Patient',label:[x._name,x.id_card,x._kind].filter(Boolean).join(' · '),text:(x._search+' '+x._kind).toLowerCase(),go:()=>ctx.openPatient(x.id)}));
    const U=WSData.util,t=U.today(),pb=new Map(p.rows.map(x=>[String(x.id),x]));
    a.rows.filter(x=>U.iso(x.appt_date)>=t&&x.status!=='cancelled').slice(0,400).forEach(x=>{const pt=pb.get(String(x.patient_id));if(!pt)return;
      items.push({kind:'Appointment',label:U.fmt(x.appt_date)+' '+WSViews.timeOf(x)+' · '+pt._name,text:(pt._search+' '+x.appt_date+' '+U.fmt(x.appt_date)).toLowerCase(),go:()=>open('appointments',{date:U.iso(x.appt_date)})});});
    s.rows.forEach(x=>{const n=x.full_name||x.name;if(n)items.push({kind:'Staff',label:n,text:String(n).toLowerCase(),go:()=>open('roster',{})});});
    const O=window.ClinicOrdering;if(O&&SA.may('ordering'))[].concat(O.PART1||[],O.PART2||[]).forEach(x=>{if(x.code)items.push({kind:'Product',label:x.code+' · '+x.desc,text:(x.code+' '+x.desc).toLowerCase(),go:()=>open('inventory',{q:x.code,part:(O.PART2||[]).includes(x)?2:1})});});
    return items;
  }
  function openPalette(scope='all'){
    if(!user)return;
    closeOverlays();lastFocus=document.activeElement;
    const d=$('v2-palette'),input=$('v2-q');
    palScope=scope==='patient'?'patient':'all';palItems=[];
    d.setAttribute('aria-label',palScope==='patient'?'Find a patient':'Search');
    input.setAttribute('aria-label',palScope==='patient'?'Patient name or ID card':'Search');
    input.placeholder=palScope==='patient'?'Name or ID card':searchWords();
    input.value='';$('v2-results').replaceChildren();
    if(!d.open)d.showModal();input.focus();
    if(!palIndex)palIndex=buildIndex().catch(()=>[]);
    filterPalette();
  }
  async function filterPalette(){
    const request=++palRequest,scope=palScope,q=$('v2-q').value.trim().toLowerCase(),idx=await palIndex,ul=$('v2-results');
    if(request!==palRequest||!user||!$('v2-palette').open)return;
    if(!q){palItems=scope==='patient'?[]:idx.filter(x=>x.kind==='Page');}
    else{const words=q.split(/\s+/);const hit=idx.filter(x=>(scope!=='patient'||x.kind==='Patient')&&words.every(w=>x.text.includes(w)));
      const by={};hit.forEach(x=>{(by[x.kind]=by[x.kind]||[]).push(x);});palItems=['Page','Patient','Appointment','Staff','Product'].flatMap(k=>(by[k]||[]).slice(0,6));}
    palSel=0;
    ul.replaceChildren(...(palItems.length?palItems.map((x,i)=>h('li',{role:'option',id:'v2-opt-'+i,'aria-selected':String(i===0),onclick:()=>choose(i),onmousemove:()=>select(i)},h('span',null,x.label),h('span',{class:'v2-kind'},x.kind))):[h('li',{class:'v2-empty'},scope==='patient'&&!q?'Enter a patient name or ID card.':'No match.')]));
    if(palItems.length)$('v2-q').setAttribute('aria-activedescendant','v2-opt-0');else $('v2-q').removeAttribute('aria-activedescendant');
    $('v2-palette-count').textContent=palItems.length+' result'+(palItems.length===1?'':'s');
  }
  function select(i){palSel=i;$('v2-results').querySelectorAll('[role=option]').forEach((li,j)=>li.setAttribute('aria-selected',String(j===i)));$('v2-q').setAttribute('aria-activedescendant','v2-opt-'+i);const li=$('v2-opt-'+i);if(li)li.scrollIntoView({block:'nearest'});}
  function choose(i){const x=palItems[i];if(!x)return;lastFocus=null;$('v2-palette').close();x.go();}

  /* ---------- data note / refresh ---------- */
  function dataNote(){
    loadedAt=Date.now();changed=savedHere=false;
    const t=new Date().toLocaleTimeString('en-MT',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Malta'});
    noteEl.replaceChildren(WSIcons.svg('stomaPouch','v2-clinic-mark'),(RV.launched()?'Data loaded ':'Preview · data loaded ')+t);
    headline();
  }
  /* ---------- Today keeps itself up to date ---------- */
  // While Today is on screen it is read again a few minutes after a change is
  // saved anywhere (the database's change signal carries only a table name,
  // never patient details), and every 10 minutes at the latest. Never while a
  // dialog, menu or form control is in use.
  let loadedAt=Date.now(),changed=false,savedHere=false,liveChannel=null;   // savedHere: by this nurse, in the frame
  const TODAY_TABLES=new Set(['appointments','patients','clinical_records','handover_temporary_patients','siting_sessions','roster','staff','bank_staff','bank_staff_assignments','leave_records','public_holidays']);
  function quietRefresh(){
    if(!user||!current||current.id!=='overview'||document.visibilityState!=='visible'||sideOpen)return false;
    if(document.querySelector('dialog[open]')||!$('v2-new-menu').hidden||!$('v2-alerts-drawer').hidden)return false;
    const a=document.activeElement;if(a&&$('workspace').contains(a)&&/^(SELECT|INPUT|TEXTAREA)$/.test(a.tagName))return false;
    const y=window.scrollY,keep=current;
    freshData();
    current=null;show(keep,true);window.scrollTo(0,y);
    refreshAlerts();return true;
  }
  function freshData(){WSData.init(SB,user.id);pageCache.clear();palIndex=null;dataNote();}
  function autoTick(){
    checkOrder();
    const age=Date.now()-loadedAt;
    if((changed&&age>=3*60*1000)||age>=10*60*1000)quietRefresh();
  }
  async function startLive(){
    if(liveChannel||!SB||typeof SB.channel!=='function')return;
    try{
      if(SB.realtime&&typeof SB.realtime.setAuth==='function')await SB.realtime.setAuth();
      if(!user||liveChannel)return;
      liveChannel=SB.channel('clinic:changes',{config:{private:true}})
        .on('broadcast',{event:'changed'},msg=>{const tb=msg&&msg.payload&&msg.payload.table;if(!tb||TODAY_TABLES.has(tb))changed=true;})
        .subscribe();
    }catch(e){liveChannel=null;}
  }
  function stopLive(){try{if(liveChannel&&SB&&SB.removeChannel)SB.removeChannel(liveChannel);}catch(e){}liveChannel=null;changed=false;}
  /* A page of the current version with a list, a day or a report reads its records again where it is, and the
     filters stay. A form, an order, a record or an Encounter is opened again, and what is typed is asked about first. */
  async function refreshData(){
    if(!user||going)return;
    const api=innerShown()&&innerApi();
    if(api){
      const at=current;let r='';going=true;
      try{r=await api.reread();}catch(e){console.error(e);}
      going=false;
      if(!user||current!==at)return;
      if(r==='saving')return toast('Still saving — try again in a moment.');
      if(r==='done'){freshData();refreshAlerts();return toast('Data refreshed.');}
    }
    if(!await frameMayGo()||!user)return;
    $('workspace').firstElementChild?._disposeView?.();
    freshData();dropInner();
    if(current){const keep=current;current=null;show(keep);}
    warmSoon();
    refreshAlerts();toast('Data refreshed.');
  }

  /* ---------- wiring ---------- */
  function wire(){
    // Links to a page of the current version open it inside 2027 instead.
    document.addEventListener('click',e=>{
      const a=e.target.closest&&e.target.closest('a[href]');if(!a||e.defaultPrevented||e.button!==0||e.ctrlKey||e.metaKey||e.shiftKey)return;
      const m=/index\.html\?stay=1#(tab|patient)=([^&]+)$/.exec(a.getAttribute('href')||'');if(!m)return;
      const tab=m[1]==='patient'?'record:'+decodeURIComponent(m[2]):decodeURIComponent(m[2]);
      if(!validTab(tab))return;
      e.preventDefault();closeOverlays();open('page',{tab});
    });
    document.querySelector('.skip-link').addEventListener('click',e=>{e.preventDefault();($('v2-h1')||$('workspace')).focus();});
    $('ws-return').addEventListener('click',returnToCurrent);
    $('v2-signout').addEventListener('click',signOut);
    reduce.addEventListener('change',()=>{if(user)applyMotion();});
    $('v2-collapse').addEventListener('click',()=>setCollapsed(!document.documentElement.classList.contains('v2-collapsed')));
    $('v2-side-close').addEventListener('click',toggleSidebar);
    $('v2-sidebar').addEventListener('keydown',e=>{
      if(!sideOpen||e.key!=='Tab')return;
      const items=[...$('v2-sidebar').querySelectorAll('button,a[href]')].filter(el=>el.getClientRects().length);
      const edge=e.shiftKey?items[0]:items.at(-1);
      if(edge===document.activeElement){e.preventDefault();(e.shiftKey?items.at(-1):items[0])?.focus();}
    });
    $('v2-search').addEventListener('click',()=>openPalette());
    $('v2-back').replaceChildren(I('back'),'Back');$('v2-back').addEventListener('click',goBack);
    $('v2-refresh').replaceChildren(I('refresh'),h('span',{class:'v2-btn-label'},'Refresh data'));$('v2-refresh').addEventListener('click',refreshData);
    $('v2-theme').addEventListener('click',()=>{const t=document.documentElement.dataset.theme==='dark'?'light':'dark';localSet('sr2027-theme',t);applyTheme(t);headline();toast(t==='dark'?'Dark theme.':'Light theme.');});
    $('v2-help').addEventListener('click',()=>{closeOverlays();if(current&&current.id==='page'&&current.params.tab==='help'&&!current.at)return;open('page',{tab:'help'});});
    $('v2-alerts').addEventListener('click',toggleAlerts);
    setTimeout(checkNewer,8000);setInterval(checkNewer,5*60*1000);window.addEventListener('focus',checkNewer);
    $('v2-new').addEventListener('click',toggleNew);
    $('v2-q').addEventListener('input',filterPalette);
    $('v2-q').addEventListener('keydown',e=>{
      if(e.key==='ArrowDown'){e.preventDefault();if(palItems.length)select((palSel+1)%palItems.length);}
      else if(e.key==='ArrowUp'){e.preventDefault();if(palItems.length)select((palSel-1+palItems.length)%palItems.length);}
      else if(e.key==='Enter'){e.preventDefault();choose(palSel);}
    });
    $('v2-palette-close').addEventListener('click',()=>$('v2-palette').close());
    $('v2-palette').addEventListener('close',()=>{restoreFocus();});
    $('v2-palette').addEventListener('click',e=>{if(e.target===$('v2-palette'))$('v2-palette').close();});
    window.addEventListener('popstate',onPop);
    document.addEventListener('keydown',e=>{
      const typing=/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement&&document.activeElement.tagName||'');
      if(!user)return;
      if(((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k')||(e.key==='/'&&!typing&&!document.querySelector('dialog[open]'))){e.preventDefault();openPalette();return;}
      if(e.key==='Escape'){
        if(sideOpen){e.preventDefault();toggleSidebar();return;}
        if($('v2-palette').open){e.preventDefault();$('v2-palette').close();return;}
        if(!$('v2-new-menu').hidden||!$('v2-alerts-drawer').hidden){e.preventDefault();closeOverlays();restoreFocus();return;}
        if(!e.defaultPrevented&&!typing&&!document.querySelector('dialog[open]')&&stack.length)goBack();
      }
    });
    $('v2-new-menu').addEventListener('keydown',e=>{const items=[...$('v2-new-menu').querySelectorAll('button')],i=items.indexOf(document.activeElement);
      if(e.key==='ArrowDown'){e.preventDefault();items[(i+1)%items.length].focus();}if(e.key==='ArrowUp'){e.preventDefault();items[(i-1+items.length)%items.length].focus();}});
    $('v2-new-menu').addEventListener('focusout',e=>{if(!$('v2-new-menu').hidden&&e.relatedTarget&&!$('v2-new-menu').contains(e.relatedTarget)&&e.relatedTarget!==$('v2-new'))closeOverlays();});
    phone.addEventListener('change',()=>{if(sideOpen){closeOverlays();$('v2-sidebar').querySelector('[aria-current]')?.focus();}if(user)setCollapsed(!phone.matches&&localGet('sr2027-collapsed:'+user.id)==='1',false);});
  }

  // Exposed for the automated browser tests only (no data, no access).
  window.WS2027={_recheck:()=>recheck(true),_autoTick:autoTick,_changed:()=>{changed=true;},_openSummary:(id,p)=>open(id,p||{},{summary:true}),_resolve:D.resolve,_recover:D.recover,_state:()=>({signedIn:!!user,current:current&&current.id,stack:stack.map(x=>x.id),locked:lockedFor})};
  boot();
})();
