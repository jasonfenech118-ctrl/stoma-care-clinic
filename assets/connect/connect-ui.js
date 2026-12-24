/* Stoma Care Connect — interface.
   Demo: fictional records in this browser, any role can be simulated (Jason).
   Live (Phase 3+): records in the connect_* tables (sql/connect-live.sql). Opens for
   Jason's verified account, and for members only while the database rollout switch
   allows — checked by the server, never by the displayed name.
   CommCare nurses will use a Microsoft Power App (decided 20 Dec 2026, see
   docs/connect/commcare-power-app.md). The CommCare screens here are its working
   model; until it is live CommCare write by email, and in Live a Stoma Care nurse
   puts what they emailed on the referral, the ticket or the patient’s page (mailOK).
   Layout (Dec 2026): Today = one card per ticket that needs you (reasons as small
   tags, not one row per reason); Tickets = search + Needs review / Pending / Closed;
   a ticket = next step, conversation and a side panel; New referral = one page in
   plain words with two guided photographs (form version 2, 20 Dec 2026). */
(()=>{
  'use strict';
  const C=window.ConnectCore,D=window.ConnectData,RV=window.RosterVersion,F=window.ComplicationFlow;
  const CONFIG={url:'https://gkixdimdmechujeqzfkl.supabase.co',key:'sb_publishable_o3y-iFcJ80dKRfrHA3mHuw_XI2qqjvS'};
  const $=id=>document.getElementById(id);
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const now=()=>Date.now();
  const fmt=ms=>ms?new Date(ms).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'—';
  const fmtDay=d=>d?new Date(d).toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}):'—';
  /* "Today 14:05", "Yesterday 09:10", "18 Dec 14:05" — for lists and the conversation. */
  function fmtShort(ms){
    if(!ms)return '—';
    const d=new Date(ms),t=new Date(),day=k=>new Date(t.getFullYear(),t.getMonth(),t.getDate()+k).toDateString();
    const hm=d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'}),ds=d.toDateString();
    if(ds===day(0))return 'Today '+hm;
    if(ds===day(-1))return 'Yesterday '+hm;
    if(ds===day(1))return 'Tomorrow '+hm;
    return d.toLocaleDateString('en-GB',{day:'2-digit',month:'short'})+(d.getFullYear()!==t.getFullYear()?' '+d.getFullYear():'')+' '+hm;
  }
  /* The same inside a sentence: "today at 14:05", "on 18 Dec 14:05". */
  const onShort=ms=>{const t=fmtShort(ms);return /^(Today|Yesterday) /.test(t)?t.toLowerCase().replace(' ',' at '):'on '+t;};
  const localInput=ms=>{const d=new Date(ms-new Date(ms).getTimezoneOffset()*60000);return d.toISOString().slice(0,16);};
  const fromInput=v=>v?new Date(v).getTime():null;
  let SB=null,account=null,KEY='',S=null,USERS=[],me=null,view={name:'dash'},filters={},compareSel=[];
  // Live records (Phase 3): MODE is 'demo' (fictional, this browser) or 'live' (connect_* tables).
  let MODE='demo',LIVE=null,LIVEME=null,liveQ=Promise.resolve();
  // A link from the Daily Clinic 💬 button: #ep=<episode id> opens that live ticket.
  let pendingEp=(/^#ep=([0-9a-f-]{36})$/i.exec(location.hash||'')||[])[1]||null;
  // From the patient profile's 💬 button: #pt=<patient id> opens that patient's live file.
  let pendingPt=(/^#pt=([0-9a-f-]{36})$/i.exec(location.hash||'')||[])[1]||null;
  // From the Stoma Roster's 💬 CommCare communication button: #tickets opens the live ticket list.
  let pendingList=/^#tickets$/i.test(location.hash||'');
  // Live: a link back to the patient profile in the Stoma Roster (same patient id).
  // Embedded in Stoma Roster 2027 (?embed=1 inside a same-origin frame): no back link,
  // and the patient profile opens in the 2027 page itself (a message to the parent).
  const EMBED=(()=>{try{return /[?&]embed=1(&|$)/.test(location.search)&&window.parent!==window&&window.parent.location.origin===location.origin;}catch(e){return false;}})();
  if(EMBED)document.documentElement.classList.add('cx-embed');
  const profileLink=id=>MODE==='live'&&id?(EMBED
    ?' <button type="button" class="cx-btn cx-btn-sm cx-profile" data-profile="'+esc(id)+'">🪪 Patient profile</button>'
    :' <a class="cx-btn cx-btn-sm cx-profile" href="../index.html?stay=1#patient='+encodeURIComponent(id)+'" target="_blank" rel="noopener">🪪 Patient profile</a>'):'';
  document.addEventListener('click',e=>{
    const b=e.target.closest&&e.target.closest('[data-profile]');if(!b||!EMBED)return;
    e.preventDefault();window.parent.postMessage({type:'connect-patient',pid:b.dataset.profile},location.origin);
  });

  /* ── access ─────────────────────────────────────────────────────────── */
  function gate(title,text,link){
    $('cx-app').hidden=true;const g=$('cx-gate');g.hidden=false;
    g.innerHTML='<h1 tabindex="-1">'+esc(title)+'</h1><p>'+esc(text)+'</p>'+(link?'<p><a class="cx-btn cx-btn-primary" href="../index.html?stay=1"'+(EMBED?' target="_top"':'')+'>'+esc(link)+'</a></p>':'');
  }
  function lock(reason){
    S=null;account=null;$('cx-main').innerHTML='';$('cx-nav').innerHTML='';document.title='Stoma Roster';
    try{$('cx-dialog').open&&$('cx-dialog').close();}catch(e){}
    if(reason==='not-authorised'){gate('Stoma Roster',EMBED?'Stoma Care Connect is not available for this account.':'Returning to Stoma Roster…','Continue');if(!EMBED)setTimeout(()=>location.replace('../index.html?stay=1'),1500);}
    else if(reason==='unavailable')gate('Cannot load','The page could not load what it needs. Check the connection and reload.');
    else gate('You are signed out','Sign in to the Stoma Care Clinic to continue.','Go to the Stoma Roster sign-in');
  }
  async function boot(){
    if(!window.supabase||!C||!D||!RV||!window.ConnectGuides)return lock('unavailable');
    SB=supabase.createClient(CONFIG.url,CONFIG.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
    let u;
    try{
      const {data}=await SB.auth.getSession();if(!data||!data.session)return lock('signed-out');
      const r=await SB.auth.getUser();if(r.error||!r.data||!r.data.user)return lock('signed-out');
      u=r.data.user;
    }catch(e){return lock('unavailable');}
    // Jason always; anyone else only as an active Connect member while the rollout
    // switch allows it (checked by the database, never by the displayed name).
    LIVE=window.ConnectLive?window.ConnectLive.create(SB):null;
    try{LIVEME=LIVE?await LIVE.me():null;}catch(e){LIVEME={error:'unavailable'};}
    const liveRole=LIVEME&&!LIVEME.error&&LIVEME.role;
    if(!RV.isOwner(u)&&!liveRole)return lock('not-authorised');
    start(u);
    SB.auth.onAuthStateChange((ev,s)=>{
      if(ev==='INITIAL_SESSION')return;
      if(ev==='SIGNED_OUT'||!s||!s.user)return lock('signed-out');
      if(s.user.id!==account.id||(!RV.isOwner(s.user)&&!liveRole))return lock('not-authorised');
    });
  }

  /* ── demo state (fictional, this browser only) ──────────────────────── */
  function load(){
    try{const raw=localStorage.getItem(KEY);if(raw){const v=JSON.parse(raw);if(v&&v.state&&v.users&&v.version===D.VERSION){
      // A demo kept from an earlier build: its tickets stay, and what the demo patients have on file is this build's.
      const own=D.build(now()).state.patients;v.state.patients.forEach(p=>{const q=own.find(x=>x.id===p.id);if(q)p.appliances=q.appliances;});return v;}}}catch(e){}
    return D.build(now());
  }
  function save(){
    if(MODE==='live')return saveLive();
    const data={version:D.VERSION,users:USERS,services:D.SERVICES,state:demoOnly(S),me:me&&me.id};
    try{localStorage.setItem(KEY,JSON.stringify(data));return;}catch(e){}
    // Browser storage full: keep the records, drop uploaded pictures (demo images stay).
    try{
      const lite=JSON.parse(JSON.stringify(data));
      lite.state.episodes.forEach(ep=>ep.photos.forEach(p=>{if(!/^data:image\/svg/.test(p.src))p.src='';}));
      localStorage.setItem(KEY,JSON.stringify(lite));say('Saved — uploaded pictures are kept for this visit only (browser storage is full).');
    }catch(e){say('Could not save the demo data in this browser.');}
  }
  /* What the demo may keep in this browser: never a real patient from the Stoma Roster,
     their tickets, or audit lines about them (see “Testing with real patients”), and never a
     patient typed in by hand unless the number is a demo one (_tab): it could be somebody real. */
  function demoOnly(st){
    const real=new Set(st.patients.filter(p=>p._real||p._tab).map(p=>p.id)),out=e=>real.has(e.patientId)||!!e._tab;
    const eps=st.episodes.filter(out);
    if(!real.size&&!eps.length)return st;
    const drop=new Set([...real].concat(eps.map(e=>e.id),eps.map(e=>e.ref)));
    return Object.assign({},st,{patients:st.patients.filter(p=>!real.has(p.id)),episodes:st.episodes.filter(e=>!out(e)),
      audit:(st.audit||[]).filter(a=>!drop.has(a.target)&&!eps.some(e=>String(a.detail||'').includes(e.ref)))});
  }
  /* Demo ID card numbers end in D (0000101D); no real one does. Anything typed under another
     number stays out of the saved demo for good, also when the number is corrected later. */
  const DEMO_ID=/^\d+D$/;
  function keepInTab(ep){
    const p=patient(ep.patientId);if(MODE!=='demo'||!ep.newPatient||!p)return;
    if(!DEMO_ID.test(ep.newPatient.idCard)||(p.added&&!DEMO_ID.test(p.idCard)))ep._tab=true;
    if(p.added&&ep._tab)p._tab=true;
  }
  function start(u){
    account=u;KEY='scc-proto-v1:'+u.id;
    $('cx-gate').hidden=true;$('cx-app').hidden=false;
    const liveOK=!!(LIVEME&&!LIVEME.error&&LIVEME.role);
    $('cx-mode-wrap').hidden=!liveOK;
    $('cx-mode').onchange=()=>enterMode($('cx-mode').value);
    $('cx-reset').onclick=resetDemo;
    let want='demo';try{want=localStorage.getItem('scc-mode:'+u.id)||'';}catch(e){}
    if(!want)want=RV.isOwner(u)?'demo':'live';
    if((pendingEp||pendingPt||pendingList)&&liveOK)want='live';
    if(!liveOK)want='demo';
    wireDemo();
    $('cx-main').addEventListener('click',onClick);
    $('cx-main').addEventListener('submit',onSubmit);
    $('cx-main').addEventListener('change',onChange);
    $('cx-main').addEventListener('input',onInput);
    $('cx-main').addEventListener('keydown',onKey);
    // "toggle" does not bubble, so it is caught on the way down.
    $('cx-main').addEventListener('toggle',e=>{if(e.target.matches('[data-letter]')){letter.open=e.target.open;fillLetter();}},true);
    $('cx-bell').onclick=showNotifications;
    enterMode(want);
  }
  async function enterMode(mode){
    MODE=mode;$('cx-mode').value=mode;try{localStorage.setItem('scc-mode:'+account.id,mode);}catch(e){}
    const live=mode==='live';
    view={name:'dash'};filters={};draft=null;
    if(!live){
      C.setIdFactory(null);
      const d=load();S=d.state;USERS=d.users;me=viewUser(d.me);
      document.title='Stoma Care Connect · prototype';
      $('cx-user').innerHTML=D.VIEWS.map(v=>'<option value="'+esc(v.id)+'">'+esc(v.label)+'</option>').join('');
      $('cx-user').value=me.id;
      return go('dash');
    }
    C.setIdFactory(()=>LIVE.newId());
    S=null;me=null;$('cx-main').innerHTML='<p>Loading live records…</p>';$('cx-nav').innerHTML='';strip();
    try{
      const r=await LIVE.load();S=r.state;USERS=r.users;
      me={id:account.id,name:LIVEME.display_name||'Stoma Care nurse',role:LIVEME.role};
      document.title='Stoma Care Connect';
      const target=pendingEp&&S.episodes.find(e=>e.id===pendingEp);pendingEp=null;
      let tp=null;
      if(!target&&pendingPt&&C.isStoma(me)){try{if(LIVE.addPatient)await LIVE.addPatient(S,pendingPt);}catch(e){}tp=patient(pendingPt);}
      pendingPt=null;
      const list=pendingList;pendingList=false;
      if(target)go('ep',target.id);else if(tp)go('pt',tp.id);else if(list)go('eps');else go('dash');
    }catch(x){
      S=null;$('cx-main').innerHTML='<p class="cx-err">'+esc(x.message)+'</p>';
      if(RV.isOwner(account)){say('Live records could not load — showing the demo.');enterMode('demo');}
    }
  }
  /* Demo: two views, the Stoma Care Team and CommCare. Someone saved under one of the
     older demo users (before 20 Dec 2026) is moved to the view for their side. */
  const viewFor=id=>{const u=USERS.find(x=>x.id===id);return D.VIEWS.find(v=>v.id===id)||D.VIEWS.find(v=>v.side===(u&&C.isCommCare(u)?'commcare':'stoma'));};
  const viewUser=id=>USERS.find(x=>x.id===viewFor(id).id)||USERS[1];
  const viewLabel=u=>(D.VIEWS.find(v=>v.id===(u&&u.id))||{}).label||(u?u.name:'');
  function useView(id){me=viewUser(id);$('cx-user').value=me.id;draft=null;finder=null;save();}
  function wireDemo(){
    $('cx-user').onchange=()=>{useView($('cx-user').value);go('dash');say('Now viewing as '+viewLabel(me)+'.');};
  }
  function resetDemo(){if(!confirm('Reset all demo records to the starting set?'))return;try{localStorage.removeItem(KEY);}catch(e){}const d=D.build(now());S=d.state;USERS=d.users;draft=null;save();go('dash');say('Demo data reset.');}
  /* Live: saves run one after another; a refused save reloads the latest records. */
  function saveLive(){
    const st=S;
    liveQ=liveQ.then(()=>LIVE.save(st)).then(()=>{},async x=>{
      alert(x.message||String(x));
      try{const r=await LIVE.load();S=r.state;USERS=r.users;render();}catch(e){say('Could not reload: '+e.message);}
    });
    return liveQ;
  }
  /* The strip under the top bar belongs to the demo: it says the records are fictional
     and holds the view picker. Live has none. */
  function strip(){
    $('cx-strip').hidden=MODE==='live';
    $('cx-strip').className='cx-strip '+(hasReal()?'is-demo is-real':'is-demo');
    $('cx-banner').innerHTML=hasReal()
      ?'<strong>Demo + real patient test</strong> · a real Stoma Roster patient is open in this tab only. Nothing about them is saved — reload, close the tab or reset the demo to clear them.'
      :'<strong>Demo</strong> · fictional records only — never enter real patient information.'+(hasTab()?' A patient you added is in this tab only and is not saved.':'');
  }
  /* Live, until CommCare nurses use their own app: they write by email, and a Stoma Care
     nurse puts what they emailed on the record. Each entry names the CommCare nurse and
     the nurse who logged it. In the demo, switch to the CommCare view instead. */
  const mailOK=()=>MODE==='live'&&!!me&&C.isStoma(me)&&canAct();
  const byEmail=(p,name)=>C.relayAs(me,{name,service:p&&p.service});
  const ccNameField=v=>'<label>CommCare nurse who emailed<input name="ccname" maxlength="120" autocomplete="off" value="'+esc(v||'')+'"></label>';
  const loggedBy=(name,via)=>name?' <span class="cx-muted">('+(via==='email'?'by email, ':'')+'logged by '+esc(name)+')</span>':'';
  const say=t=>{$('cx-status').textContent=t;const n=$('cx-toast')||document.body.appendChild(Object.assign(document.createElement('div'),{id:'cx-toast',className:'cx-toast'}));n.textContent=t;n.classList.add('on');clearTimeout(say.t);say.t=setTimeout(()=>n.classList.remove('on'),3500);};

  /* ── small pieces ───────────────────────────────────────────────────── */
  const canAct=()=>!!C.ROLES[me.role].canAct;
  const patient=id=>S.patients.find(p=>p.id===id);
  const pname=p=>p?esc(p.firstName+' '+p.surname)+' <span class="cx-id">'+esc(p.idCard)+'</span>':'';
  const chip=s=>{const x=C.STATUSES[s];return '<span class="cx-st cx-st-'+x.tone+'" title="'+esc(x.meaning)+'"><span aria-hidden="true">'+x.icon+'</span> '+esc(x.label)+'</span>';};
  const lvl=l=>'<span class="cx-lv cx-lv-'+l+'">'+esc(l.toUpperCase())+'</span>';
  // The status of a ticket — or that CommCare put it right themselves and nothing was sent.
  const epChip=e=>e.fixed?'<span class="cx-st cx-st-done" title="CommCare put this right themselves. Nothing was sent to the Stoma Care Team."><span aria-hidden="true">✓</span> Fixed by CommCare</span>':chip(e.status);
  // The bag, the accessories and the stoma belt on file: the patient's own list here, or the
  // newest entry of each stoma in the Patient Registry, with its date.
  function bagOnFile(p,sep){
    const st=p.stomas||[],of=x=>st.length>1?'<b>'+esc((st[x.i]||{}).type||'Stoma not recorded')+':</b> ':'',own=(p.appliances||[]).map(x=>of(x)+esc(x.name)+' <span class="cx-id">'+esc(x.code)+'</span>');
    return (own.length?own:(p.onFile||[]).map(x=>of(x)+
      x.bags.concat(x.extras).map(esc).join(', ')+(x.on?' <span class="cx-muted">('+fmtDay(x.on)+')</span>':''))).join(sep||'<br>');
  }
  // Where a stoma is, for the middle of a sentence; and “2 stomas: End Colostomy (patient’s left side), …”.
  const placeWords=v=>C.answerText('where',v).replace(/^(Patient|Middle)/,c=>c.toLowerCase());
  const stomaWords=(p,dates)=>{const l=p.stomas||[];return (l.length>1?'<b>'+l.length+' stomas:</b> ':'')+l.map(x=>{const more=[placeWords(C.placeOf(x.location)),dates&&x.formed?'operation '+fmtDay(x.formed):''].filter(Boolean);
    return esc(x.type)+(more.length?' <span class="cx-muted">('+esc(more.join(', '))+')</span>':'');}).join(', ')||'—';};
  const beltText=b=>b?'On file'+(b.on?' ('+fmtDay(b.on)+')':''):'None on file';
  const opt=(obj,sel,blank)=>(blank!=null?'<option value="">'+esc(blank)+'</option>':'')+Object.entries(obj).map(([k,v])=>'<option value="'+esc(k)+'"'+(k===sel?' selected':'')+'>'+esc(typeof v==='string'?v:v.label)+'</option>').join('');
  const visibleEps=f=>C.filterEpisodes(S,me,f||{});
  const count=n=>'<span class="cx-count">'+n+'</span>';
  const cap=s=>String(s||'').replace(/^./,c=>c.toUpperCase());
  // The same three groups as the 💬 CommCare communication button in the Stoma Roster.
  const GROUP_OF=s=>({submitted:'review',escalated:'review',reopened:'review',resolved:'closed'})[s]||'pending';
  const lastActivity=e=>Math.max(e.openedAt||0,...(e.events||[]).map(v=>v.at||0));
  /* Which side wrote an entry, for the conversation (CommCare on the left, Stoma Care Team on the right). */
  function sideOf(e){
    if(e.relayedBy)return 'commcare';
    const u=USERS.find(x=>x.id===e.by);if(u)return C.isCommCare(u)?'commcare':'stoma';
    return /^(acknowledged|implemented|info)$/.test(e.type)?'commcare':'stoma';
  }

  /* Typed and not sent or saved yet: a reply, a form, a referral being filled in. Asked about before
     Connect is closed — by the browser in a tab of its own, by Stoma Roster 2027 when it is inside it. */
  let typed=false,draftTyped=null;   // draftTyped: the referral that was typed in (it stays open between pages of Connect)
  const unsaved=()=>!!me&&(typed||(!!draft&&draftTyped===draft));
  document.addEventListener('input',e=>{
    const t=e.target;if(!e.isTrusted||!t.closest||t.type==='search'||t.closest('[data-form=filters],[role=search]')||!t.closest('#cx-main,#cx-dialog')||/^cx-(idq|find-q)$/.test(t.id))return;
    if(view.name==='refer'&&t.closest('[data-form=refer]'))draftTyped=draft;else typed=true;
  },true);
  window.addEventListener('beforeunload',e=>{if(unsaved()){e.preventDefault();e.returnValue='';}});

  function go(name,arg){view={name,arg};compareSel=[];replyPics={ep:null,list:[]};letter={};comp={};render();try{$('cx-main').focus({preventScroll:true});window.scrollTo(0,0);}catch(e){}}
  function nav(){
    const cc=C.isCommCare(me);
    const main=cc?[['dash','Home'],['eps','Opened tickets'],['pts','Our patients']]:[['dash','Today'],['eps','Tickets'],['pts','Patients']],extra=[];
    if(C.isStoma(me)||C.isAuditor(me))extra.push(['audit','Audit']);
    if(MODE==='demo')extra.push(['uat','Test script']);
    if(MODE==='live'&&LIVEME&&LIVEME.is_owner)extra.push(['admin','Members & rollout']);
    const cur=k=>view.name===k||(view.name==='ep'&&k==='eps')||(view.name==='pt'&&k==='pts');
    const btn=([k,l],cls)=>'<button type="button" data-go="'+k+'" class="'+cls+'"'+(cur(k)?' aria-current="page"':'')+'>'+esc(l)+'</button>';
    $('cx-nav').innerHTML='<div class="cx-nav-main">'+main.map(x=>btn(x,'cx-tab')).join('')+'</div><div class="cx-nav-side">'+
      extra.map(x=>btn(x,'cx-tab cx-tab-quiet')).join('')+(canAct()?btn(cc?['open','＋ Open a ticket']:['refer','＋ New referral'],'cx-btn cx-btn-primary cx-btn-sm cx-new'):'')+'</div>';
    $('cx-nav').onclick=e=>{const b=e.target.closest('[data-go]');if(b){if(b.dataset.go==='refer')draft=null;if(b.dataset.go==='open')finder=null;if(b.dataset.go==='pts')filters.idq='';go(b.dataset.go);}};
    const a=C.attention(S,me,now()),n=a.mine.length+a.patientsToAct.length;
    $('cx-bell-n').hidden=!n;$('cx-bell-n').textContent=n;
    $('cx-bell').setAttribute('aria-label',n?'Needs you: '+n:'Needs you: nothing waiting');
  }
  function render(){
    typed=false;
    if(!S)return;
    // CommCare opens a ticket from the ID card search, so the form always has its patient.
    if(view.name==='refer'&&view.pid&&ccInactive(patient(view.pid)))view={name:'pt',arg:view.pid};
    if(view.name==='refer'&&C.isCommCare(me)&&!view.arg&&!view.pid&&view.add==null&&!(draft&&draft.for==='new'&&draft.patientId)){view={name:'open'};finder=null;}
    nav();strip();
    const v=view.name,m=$('cx-main');
    m.innerHTML=v==='eps'?episodesView():v==='ep'?episodeView(view.arg):v==='pts'?patientsView():v==='pt'?patientView(view.arg):
      v==='refer'?referView(view.arg):v==='open'?openView():v==='audit'?auditView():v==='uat'&&MODE==='demo'?uatView():v==='admin'?adminView():dashView();
    fillLetter();fillComplications();
  }

  /* ── Today ──────────────────────────────────────────────────────────── */
  /* CommCare's home: two big buttons in the middle — open a ticket, or see the opened ones. */
  function homeView(){
    const a=C.attention(S,me,now()),mine=a.mine.length+a.patientsToAct.length;
    const open=visibleEps({}).filter(e=>e.status!=='resolved').length;
    const ours=S.patients.map(p=>C.patientView(me,p)).filter(Boolean).filter(C.isActivePatient).length;
    return '<div class="cx-today cx-home"><div class="cx-head"><h1>Home</h1><p class="cx-muted">CommCare'+(me.service?' '+esc(me.service):'')+' · '+esc(C.ROLES[me.role].label)+'</p></div>'+
      '<div class="cx-home-actions">'+
        (canAct()?'<button type="button" class="cx-home-btn cx-home-open" data-act="open-ticket"><span class="cx-home-ico" aria-hidden="true">＋</span>'+
          '<span class="cx-home-txt"><b>Open a ticket</b><small>Find the patient by ID card</small></span></button>':'')+
        '<button type="button" class="cx-home-btn cx-home-list" data-go2="eps"><span class="cx-home-ico" aria-hidden="true">📂</span>'+
          '<span class="cx-home-txt"><b>Opened tickets</b><small>'+(open?open+' still open':'None open')+'</small></span></button>'+
        '<button type="button" class="cx-home-btn cx-home-pts" data-go2="pts"><span class="cx-home-ico" aria-hidden="true">👥</span>'+
          '<span class="cx-home-txt"><b>Our patients</b><small>'+(ours?ours+' on your list':'None on your list')+'</small></span></button>'+
      '</div>'+
      (mine?'<p class="cx-home-need"><button type="button" class="cx-btn cx-btn-sm" data-act="needs">🔔 '+mine+' thing'+(mine===1?'':'s')+' need'+(mine===1?'s':'')+' you</button></p>'
        :'<p class="cx-home-need cx-muted">✓ Nothing needs you right now.</p>')+'</div>';
  }
  function dashView(){
    if(C.isCommCare(me))return homeView();
    const a=C.attention(S,me,now()),cc=C.isCommCare(me),other=cc?'the Stoma Care Team':'CommCare';
    const mine=a.mine.length+a.patientsToAct.length,overdue=a.mine.concat(a.waiting,a.monitoring).filter(x=>x.overdue).length;
    const role=esc(C.ROLES[me.role].label)+(me.service?' · '+esc(me.service):'');
    let h='<div class="cx-today"><div class="cx-head"><h1>Today</h1><p class="cx-muted">'+role+'</p></div>'+
      '<p class="cx-lead"><b>'+mine+'</b> need'+(mine===1?'s':'')+' '+(canAct()?'you':'the Stoma Care Team')+' · <b>'+a.waiting.length+'</b> with '+other+
        (a.monitoring.length?' · <b>'+a.monitoring.length+'</b> in monitoring':'')+(overdue?' · <b class="cx-red">'+overdue+' overdue</b>':'')+
        ' · <button type="button" class="cx-link" data-go2="eps">All tickets</button></p>';
    h+='<section class="cx-sec" aria-labelledby="cx-mine-h"><h2 id="cx-mine-h">'+(canAct()?'Needs you':'Needs the Stoma Care Team')+' '+count(mine)+'</h2>'+
      (mine?'<ul class="cx-list">'+a.mine.map(itemHTML).join('')+a.patientsToAct.map(ptItemHTML).join('')+'</ul>':'<p class="cx-empty">✓ Nothing needs you right now.</p>')+'</section>';
    if(a.waiting.length)h+=fold('Waiting on '+other,a.waiting.map(itemHTML),a.waiting.some(x=>x.overdue||x.ep.level==='red'));
    if(a.monitoring.length)h+=fold('Monitoring',a.monitoring.map(itemHTML),false);
    // The Stoma Care side only watches acknowledgements CommCare still owes — folded into one line.
    if(!cc&&a.patients.length)h+=fold('Waiting for CommCare to acknowledge',a.patients.map(ptItemHTML),false);
    return h+'</div>';
  }
  const fold=(title,items,open)=>'<details class="cx-fold"'+(open?' open':'')+'><summary>'+esc(title)+' '+count(items.length)+'</summary><ul class="cx-list">'+items.join('')+'</ul></details>';
  /* One card per ticket: who and what, its status, the next step and why it is here. */
  // CommCare stopped the service: the ticket no longer waits on them, whatever its last next step said.
  const toClose=e=>C.isStoma(me)&&e.status!=='resolved'&&C.serviceStopped(patient(e.patientId));
  function itemHTML(x){
    const e=x.ep,p=patient(e.patientId),tags=x.tags.slice(0,3),more=x.tags.length-tags.length;
    return '<li><button type="button" class="cx-ticket cx-lvl-'+e.level+'" data-ep="'+esc(e.id)+'">'+
      '<span class="cx-t-main"><b class="cx-ref">'+esc(e.ref)+'</b> '+pname(p)+'</span><span class="cx-t-status">'+chip(e.status)+'</span>'+
      '<span class="cx-t-sub">'+esc(C.issueText(e))+(toClose(e)?' · Next: close this ticket':e.nextAction?' · Next: '+esc(e.nextAction):'')+'</span>'+
      (tags.length?'<span class="cx-tags">'+tags.map(t=>'<span class="cx-tag cx-tag-'+esc(t.tone)+'" title="'+esc(t.text)+'">'+esc(t.label)+'</span>').join('')+(more?'<span class="cx-tag">+'+more+'</span>':'')+'</span>':'')+
      '</button></li>';
  }
  const ptItemHTML=n=>'<li><button type="button" class="cx-ticket cx-lvl-none" data-pt="'+esc(n.patientId)+'"><span class="cx-t-main">'+pname(patient(n.patientId))+'</span>'+
    '<span class="cx-t-sub">'+esc(String(n.text).replace(/ — [^—]*$/,''))+'</span></button></li>';
  function showNotifications(){
    const a=C.attention(S,me,now()),items=a.mine.map(itemHTML).join('')+a.patientsToAct.map(ptItemHTML).join('');
    dialog(canAct()?'Needs you':'Needs the Stoma Care Team',items?'<ul class="cx-list">'+items+'</ul>':'<p class="cx-empty">✓ Nothing needs you right now.</p>',null);
    $('cx-dialog').onclick=e=>{const b=e.target.closest('[data-ep],[data-pt]');if(!b)return;$('cx-dialog').close();b.dataset.ep?go('ep',b.dataset.ep):go('pt',b.dataset.pt);};
  }

  /* ── tickets ────────────────────────────────────────────────────────── */
  function ticketRow(e){
    const p=patient(e.patientId);
    return '<li><button type="button" class="cx-ticket cx-ep cx-lvl-'+e.level+'" data-ep="'+esc(e.id)+'">'+
      '<span class="cx-t-main"><b class="cx-ref">'+esc(e.ref)+'</b> '+pname(p)+newTag(p)+'</span><span class="cx-t-status">'+epChip(e)+'</span>'+
      '<span class="cx-t-sub">'+esc(C.issueText(e))+' · '+(e.fixed?esc(e.outcome):e.status==='resolved'?'Closed '+fmtShort(e.resolvedAt):toClose(e)?'CommCare service stopped — Next: close this ticket':e.nextAction?'Next: '+esc(e.nextAction)+(e.nextOwner?' — '+esc(e.nextOwner):''):'Opened '+fmtShort(e.openedAt))+'</span>'+
      '<span class="cx-t-when">Updated '+fmtShort(lastActivity(e))+'</span></button></li>';
  }
  // Added by CommCare and not checked yet (the Stoma Care Team's lists; Today says so in its own tags).
  const newTag=p=>C.awaitingCheck(p)&&!C.isCommCare(me)?' <span class="cx-tag cx-tag-orange">New patient to check</span>':'';
  const GROUPS=[['all','All'],['review','Needs review'],['pending','Pending'],['closed','Closed']];
  function episodesView(){
    const f=filters,base=visibleEps(f),g=f.group||'all',n={all:base.length,review:0,pending:0,closed:0};
    base.forEach(e=>n[GROUP_OF(e.status)]++);
    const rank={review:0,pending:1,closed:2};
    const list=base.filter(e=>g==='all'||GROUP_OF(e.status)===g)
      .sort((a,b)=>(rank[GROUP_OF(a.status)]-rank[GROUP_OF(b.status)])||((a.level==='red'?0:1)-(b.level==='red'?0:1))||(lastActivity(b)-lastActivity(a)));
    const more=['status','category','priority','nurse'].filter(k=>f[k]).length,any=more||f.text;
    return '<div class="cx-head"><h1>'+(C.isCommCare(me)?'Opened tickets':'Tickets')+'</h1></div>'+
      '<form class="cx-search" data-form="filters" role="search"><label class="cx-sr" for="cx-q">Search tickets</label>'+
        '<input id="cx-q" type="search" name="text" value="'+esc(f.text||'')+'" placeholder="Name, ID card or COM number" autocomplete="off">'+
        '<button class="cx-btn">Search</button>'+(any?'<button type="button" class="cx-link" data-act="clear-filters">Clear</button>':'')+
        (f.group?'<input type="hidden" name="group" value="'+esc(f.group)+'">':'')+
        '<details class="cx-more"'+(more?' open':'')+'><summary>More filters'+(more?' ('+more+')':'')+'</summary><div class="cx-more-body">'+
          '<label>Status<select name="status">'+opt(C.STATUSES,f.status,'Any')+'</select></label>'+
          '<label>Issue<select name="category">'+opt(C.CATEGORIES,f.category,'Any')+'</select></label>'+
          '<label>Priority<select name="priority">'+opt({urgent:'Urgent',soon:'Soon',routine:'Routine'},f.priority,'Any')+'</select></label>'+
          '<label>Nurse<input name="nurse" value="'+esc(f.nurse||'')+'"></label><button class="cx-btn cx-btn-sm">Apply</button></div></details></form>'+
      '<div class="cx-seg" role="group" aria-label="Show tickets">'+GROUPS.map(([k,l])=>'<button type="button" data-group="'+k+'" aria-pressed="'+(g===k)+'">'+esc(l)+' '+count(n[k])+'</button>').join('')+'</div>'+
      (list.length?'<ul class="cx-list">'+list.map(ticketRow).join('')+'</ul>':'<p class="cx-empty">No tickets here.</p>');
  }
  function episodeView(id){
    const raw=S.episodes.find(e=>e.id===id),ep=raw&&C.episodeView(me,raw,S);
    if(!ep)return '<p>This ticket is not available to you.</p><button class="cx-btn" data-go2="eps">Back</button>';
    const p=patient(ep.patientId),t=C.allowedTransitions(me,raw),nowMs=now();
    const ins=ep.events.map((e,i)=>[e,i]).filter(([e])=>e.type==='instruction').pop();
    const ackDone=ins&&ep.events.some((e,k)=>k>ins[1]&&e.type==='acknowledged');
    const act=canAct()&&C.canSeePatient(me,p),gone=toClose(ep);
    // CommCare no longer see the ticket, so it cannot wait on them.
    const moves=gone?t.filter(s=>!/^(submitted|awaiting_info|advice_issued|monitoring)$/.test(s)):t;
    const canTake=act&&C.isStoma(me)&&ep.status!=='draft'&&ep.status!=='resolved'&&ep.stomaOwner!==me.name;
    let h='<p class="cx-crumb"><button type="button" class="cx-link" data-go2="eps">← '+(C.isCommCare(me)?'Opened tickets':'Tickets')+'</button></p>'+
      '<h1>'+esc(ep.ref)+' '+epChip(ep)+' '+(ep.fixed?'':lvl(ep.level))+'</h1>'+
      '<p class="cx-sub"><button type="button" class="cx-link" data-pt="'+esc(p.id)+'">'+pname(p)+'</button> · '+esc(C.issueText(ep))+profileLink(p.id)+'</p>';
    h+=stomaLine(ep,p);
    if(ep.level==='red'&&ep.status!=='resolved')h+='<div class="cx-alert cx-alert-red" role="alert"><strong>RED — urgent pathway.</strong> Follow the local urgent medical escalation now; do not wait for this platform, photographs or a reply. <em>Decision support proposed for governance approval.</em></div>';
    h+=newPatientCard(p,true);
    if(C.photosOutdated(ep,nowMs))h+='<div class="cx-alert">Photographs are older than '+C.PHOTO_STALE_HOURS+' h — upload an updated assessment.</div>';
    // Next step: what happens now, by when, and the moves this account may make.
    const late=ms=>ms&&nowMs>ms?' <b class="cx-red">overdue</b>':'';
    const when=gone?'':[ep.status==='submitted'&&ep.dueBy?'Response due '+fmtShort(ep.dueBy)+late(ep.dueBy):'',ep.reassessAt&&ep.status!=='resolved'?'Reassess by '+fmtShort(ep.reassessAt)+late(ep.reassessAt):''].filter(Boolean).join(' · ');
    h+='<section class="cx-next" aria-label="Next step"><p class="cx-next-what">'+(ep.fixed?'<b>Fixed by CommCare.</b> '+esc(ep.outcome)+' Nothing was sent to the Stoma Care Team.':ep.status==='resolved'?'<b>Closed</b>'+(ep.outcome?' — '+esc(ep.outcome):''):
        gone?'<b>Next:</b> close this ticket <span class="cx-muted">— Stoma Care Team</span>':
        ep.nextAction?'<b>Next:</b> '+esc(ep.nextAction)+(ep.nextOwner?' <span class="cx-muted">— '+esc(ep.nextOwner)+'</span>':''):
        ep.status==='draft'?'<b>Draft:</b> '+(mailOK()?'open <b>Edit the referral</b> to complete and submit it.':'complete the referral; the charge nurse submits it.'):'<b>Next:</b> specialist review')+'</p>'+
      (when?'<p class="cx-next-when">'+when+'</p>':'')+
      (ep.fixed&&act?'<p class="cx-row"><span>Not better, or it is back?</span> '+(C.isCommCare(me)?'<button type="button" class="cx-btn cx-btn-sm" data-act="open-for" data-id="'+esc(p.idCard)+'">＋ Open a ticket</button>'
        :'<button type="button" class="cx-btn cx-btn-sm" data-go2="refer" data-pid="'+esc(p.id)+'">＋ New referral</button>')+'</p>':'')+
      (act&&C.isCommCare(me)&&ins&&!ackDone?'<div class="cx-alert cx-alert-yellow">New specialist instructions are waiting. <button type="button" class="cx-btn cx-btn-primary" data-act="ack">Acknowledge receipt</button></div>':'')+
      (raw.status==='draft'?draftGaps(raw,nowMs):'')+
      (raw.status==='draft'&&canAct()?'<p><button type="button" class="cx-btn" data-go2="refer" data-arg="'+esc(ep.id)+'">Edit the referral</button></p>':'')+
      (gone?'<div class="cx-alert"><b>'+esc(C.stopText(p.referral))+'</b> ('+fmtDay(p.referral.stoppedOn)+'). They no longer see this ticket, so you can close it here.'+
        (act?' <button type="button" class="cx-btn cx-btn-primary" data-act="close-stopped">Close this ticket…</button>':'')+'</div>':'')+
      (moves.length||canTake?'<div class="cx-row cx-moves">'+(moves.length?'<span class="cx-muted">Move to</span>'+moves.map(s=>'<button type="button" class="cx-btn cx-btn-sm" data-status="'+s+'">'+chip(s)+'</button>').join(''):'')+
        (canTake?'<button type="button" class="cx-btn cx-btn-sm" data-act="take">'+(ep.stomaOwner?'Take over this ticket':'Take this ticket')+'</button>':'')+'</div>':'')+
      '</section>'+(asksComplications(ep)?'<div id="cx-cf"></div>':'');
    // Put right by CommCare: nothing was said between the teams, so there is no conversation to show.
    const talk=!ep.fixed||ep.events.some(e=>!/^(opened|status)$/.test(e.type));
    h+='<div class="cx-cols"><div class="cx-col-main">'+referralCard(ep,raw)+(talk?conversation(ep,act,ins,ackDone,gone):'')+'</div><aside class="cx-col-side" aria-label="Ticket details">'+
      detailsCard(ep)+(ep.fixed&&!ep.photos.length?'':photosCard(ep,nowMs))+'</aside></div>';
    return h;
  }
  /* ── “Is this a complication?” ──
     For the Stoma Care Team, on an open ticket. The complication words of the form and the conversation
     are underlined, and a line under the next step asks about each (assets/complication-flow.js). Yes puts
     it on the patient's profile in the Stoma Roster there and then; No stays on the ticket. CommCare see
     none of it. In the demo nothing leaves this browser. */
  let comp={};         // the ticket on screen: {id, stomas, entries, a: answered so far, undo: how each was before, busy}
  let compNames=[];    // the clinic's own words, once read
  const asksComplications=ep=>!!F&&C.isStoma(me)&&canAct()&&!/^(draft|resolved)$/.test(ep.status)&&!C.awaitingCheck(patient(ep.patientId));
  const markWords=ep=>asksComplications(ep)?t=>'<span class="cx-mark">'+F.marked(t,compNames)+'</span>':esc;
  // What was reported and written: the problem, the answers of the form, the flags and the conversation.
  function ticketText(ep){
    const flags=Object.keys(ep.flags||{}).filter(k=>ep.flags[k]).map(k=>C.RED_FLAGS[k]||C.AMBER_FLAGS[k]);
    return [C.issueText(ep)].concat(ep.form===2?C.formRows(ep,patient(ep.patientId)).map(r=>r.text):Object.values(ep.answers||{}),flags,
      ep.events.filter(e=>/^(message|instruction|implemented|outcome|info)$/.test(e.type)).map(e=>e.text)).filter(Boolean).join('.\n');
  }
  async function fillComplications(){
    if(!$('cx-cf'))return;
    const ep=S.episodes.find(e=>e.id===view.arg);
    if(comp.id===ep.id)return drawComplications();
    const at=comp={id:ep.id,a:F.answers({no:ep.notComplications}),undo:{}},p=patient(ep.patientId);let k;
    if(MODE==='demo')k={stomas:(p.stomas||[]).map((s,i)=>({uid:'s'+(i+1),slot:'',number:i+1,type:s.type,present:true})),entries:p.complications||[],names:[]};
    else try{k=await LIVE.complicationsOf(p.id);}catch(e){return;}   // the profile could not be read: nothing is asked
    if(comp!==at)return;
    at.stomas=k.stomas;at.entries=F.parse(k.entries);
    if(k.names.join('|')!==compNames.join('|')){compNames=k.names;document.querySelectorAll('.cx-mark').forEach(el=>{el.innerHTML=F.marked(el.textContent,compNames);});}
    drawComplications();
  }
  function drawComplications(){
    const host=$('cx-cf');if(!host||!comp.entries)return;
    const ep=S.episodes.find(e=>e.id===comp.id),text=ticketText(ep),k=F.known(comp.stomas,comp.entries);
    // The ticket says which of the patient's stomas it is about.
    const n=C.stomaNumber(ep),one=n&&k.stomas.length===n.of?k.stomas[n.n-1]:null;
    F.draw(host,{words:F.words(text,compNames),mentioned:F.mentioned(text,compNames),stomas:one?[one]:k.stomas,where:one?one.label:'',open:k.open,a:comp.a,
      now:true,later:MODE==='demo'?'in the demo only':'',act:answerComplication});
    host.querySelectorAll('button').forEach(b=>{b.disabled=!!comp.busy;});
  }
  async function answerComplication(kind,x){
    const at=comp,ep=S.episodes.find(e=>e.id===at.id);if(!ep||at.busy)return;
    // Undo puts the entry on the profile back as it was before the answer.
    const undo=/^undo/.test(kind),key=/yes/.test(kind)?x.text+'|'+x.uid:x.id;
    const change=kind==='yes'?{add:[{text:x.text,uid:x.uid}]}:kind==='resolve'?{resolve:[x.id]}:undo&&at.undo[key]?{restore:[at.undo[key]]}:null;
    let done=[];
    if(change){
      const who={by:me.name,email:account.email||'',source:'CommCare',ref:{kind:'connect',id:ep.id},stomas:at.stomas};let r;
      at.busy=true;drawComplications();
      if(MODE==='demo'){const p=patient(ep.patientId);r=F.apply(F.parse(p.complications),change,who);p.complications=r.list;}
      else r=await F.store(SB,ep.patientId,change,who);
      at.busy=false;
      if(r.error){if(comp===at)drawComplications();return say('Not saved: '+r.error.message);}
      done=r.done;
    }
    const d=done[0],fresh=S.episodes.find(e=>e.id===at.id);   // the records may have been read again meanwhile
    if(undo)delete at.undo[key];else if(d&&d.what!=='same')at.undo[key]={id:d.id,event:d.event,was:d.was};
    F.answer(at.a,kind,x);
    if(fresh&&fresh.status!=='resolved'){C.complicationAnswer(S,me,fresh,at.a.no,done.length?F.sentence(done):kind==='no'?x.text+' (not a complication)':'Asked again',now());save();}
    if(comp===at)drawComplications();
    if(kind==='yes')say(x.text+' is on the patient’s profile.');else if(kind==='resolve'&&d)say(d.text+' is resolved on the patient’s profile.');
    else if(undo&&d)say(d.what==='same'?'A colleague changed '+d.text+' meanwhile. Open the patient’s profile to change it.':'Undone.');
  }
  /* A patient with two or three stomas: which one the ticket is about, and the open tickets of the others. */
  function stomaLine(ep,p){
    const n=C.stomaNumber(ep);if(!n)return '';
    const w=placeWords(ep.answers.where),others=visibleEps({}).filter(e=>{const x=C.stomaNumber(e);return e.patientId===p.id&&e.status!=='resolved'&&x&&x.name!==n.name;});
    return '<p class="cx-many"><b>'+esc(p.firstName)+' has '+n.of+' stomas.</b> This ticket is about stoma '+n.n+' of '+n.of+': <b>'+esc(n.name)+'</b>'+(w?', '+esc(w):'')+'.'+
      (others.length?' Also open: '+others.map(e=>'<button type="button" class="cx-link" data-ep="'+esc(e.id)+'">'+esc(e.ref)+' — '+esc(C.issueText(e))+'</button>').join(', ')+'.':'')+'</p>';
  }
  function draftGaps(raw,nowMs){
    const g=C.referralGaps(raw,nowMs);
    return g.length?'<details class="cx-missing" open><summary><b>'+g.length+' still missing</b> before it can be submitted</summary><ul>'+g.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></details>':
      '<p class="cx-ok">✓ Complete — '+(mailOK()?'ready to submit: open Edit the referral.':'ready for the charge nurse to submit.')+'</p>';
  }
  /* Replies are plain text, from either side, with up to four photographs each. A
     closed ticket is kept, read-only, for both teams to look back on. */
  let replyPics={ep:null,list:[]};          // photographs chosen for the reply being written
  const pendingPics=id=>replyPics.ep===id?replyPics.list:[];
  const picsHTML=list=>list.map((ph,i)=>'<figure class="cx-pend"><img src="'+esc(ph.src)+'" alt="Photograph '+(i+1)+' to send"><button type="button" class="cx-pend-x" data-act="unpic" data-i="'+i+'" aria-label="Remove photograph '+(i+1)+'">✕</button></figure>').join('')+
    (list.length?'<p class="cx-muted cx-small cx-pend-note">'+list.length+' of '+C.REPLY_PHOTOS_MAX+' photographs — sent with the reply'+(MODE==='demo'?' · demo: test pictures only, never a patient photograph':'')+'.</p>':'');
  function conversation(ep,act,ins,ackDone,gone){
    let h='<section class="cx-card cx-convo" aria-labelledby="cx-convo-h"><h2 id="cx-convo-h">Conversation</h2><ol class="cx-timeline">'+
      ep.events.slice().sort((a,b)=>a.at-b.at).map(e=>eventHTML(e,ep)).join('')+'</ol>';
    if(ep.fixed)return h+'<p class="cx-closed"><span aria-hidden="true">🔒</span> <span><b>Put right by CommCare '+fmtShort(ep.resolvedAt)+'</b> — kept here for reference, for CommCare and the Stoma Care Team.</span></p></section>';
    if(ep.status==='resolved')return h+'<p class="cx-closed"><span aria-hidden="true">🔒</span> <span><b>Closed'+(ep.resolvedAt?' '+fmtShort(ep.resolvedAt):'')+'</b> — kept here for reference, for CommCare and the Stoma Care Team.'+
      (act?' To add to it, reopen it with <b>Move to → Reopened</b>.':'')+'</span></p></section>';
    if(act){
      const types=[['message',gone?'Note':'Reply']],p=patient(ep.patientId),done=ins&&ep.events.some((e,k)=>k>ins[1]&&e.type==='implemented');
      if(C.isStoma(me)&&!gone)types.push(['instruction','Specialist instructions']);
      if(C.isCommCare(me)){if(ins&&ackDone)types.push(['implemented','Intervention implemented']);if(ep.status==='awaiting_info')types.push(['info','Information requested']);}
      if(ep.events.some(e=>e.type==='implemented'))types.push(['outcome','Clinical outcome']);
      // What a CommCare nurse emailed about this ticket (Live, until they use their own app).
      const mail=!mailOK()||!p.referral||p.referral.status!=='published'||ep.status==='draft'?[]:[['cc:message','What they wrote']]
        .concat(ins&&!ackDone?[['cc:acknowledged','They acknowledge the instructions']]:[],ins&&!done?[['cc:implemented','They carried out the instructions']]:[],
          ep.status==='awaiting_info'?[['cc:info','The information we asked for']]:[],ep.events.some(e=>e.type==='implemented')?[['cc:outcome','The outcome they report']]:[]);
      const opts=l=>l.map(([k,v])=>'<option value="'+k+'">'+v+'</option>').join('');
      h+='<form data-form="entry" class="cx-compose" data-ep="'+esc(ep.id)+'"><label class="cx-compose-text"><span data-compose-label>'+(gone?'Add a note — CommCare no longer see this ticket':C.isStoma(me)?'Reply to CommCare':'Reply to the Stoma Care Team')+'</span>'+
        '<textarea name="text" rows="3" placeholder="Write in plain words…"></textarea></label>'+
        '<div class="cx-compose-bar"><button class="cx-btn cx-btn-primary cx-send">Send</button>'+
          '<label class="cx-btn cx-btn-sm cx-attach">📷 Add photographs<input type="file" name="pics" accept="image/*" multiple class="cx-sr"></label>'+
          (types.length>1||mail.length?'<label class="cx-compose-opt">As<select name="type">'+(mail.length?'<optgroup label="From us">'+opts(types)+'</optgroup><optgroup label="From a CommCare email">'+opts(mail)+'</optgroup>':opts(types))+'</select></label>':'<input type="hidden" name="type" value="message">')+
          (mail.length?'<div class="cx-compose-opt" data-cc-name hidden>'+ccNameField(ep.commcareOwner)+'</div>':'')+
          (gone?'<input type="hidden" name="channel" value="internal">':C.isStoma(me)?'<label class="cx-compose-opt" data-channel>Who sees it<select name="channel"><option value="shared">CommCare and us</option><option value="internal">Internal — Stoma Care Team only</option></select></label>':'')+
        '</div><div class="cx-compose-pics" data-pics>'+picsHTML(pendingPics(ep.id))+'</div>'+
        (C.isStoma(me)?'<label class="cx-check" data-share-confirm hidden><input type="checkbox" name="confirmShare"> I confirm these instructions may be shared with CommCare</label>':'')+
        '<p class="cx-err" hidden></p></form>';
    }
    return h+'</section>';
  }
  /* Choosing photographs for a reply: reduced in size, shown above Send, removable. */
  async function addReplyPics(f,input){
    const id=f.dataset.ep,files=[...(input.files||[])];input.value='';
    if(replyPics.ep!==id)replyPics={ep:id,list:[]};
    const room=Math.max(0,C.REPLY_PHOTOS_MAX-replyPics.list.length);
    if(files.length>room)say('Up to '+C.REPLY_PHOTOS_MAX+' photographs with one reply'+(room?' — the first '+room+' were added.':'.'));
    for(const file of files.slice(0,room)){
      try{replyPics.list.push({src:await shrink(file),takenAt:file.lastModified||now()});}catch(x){say(x.message);}
    }
    const box=f.querySelector('[data-pics]');if(box)box.innerHTML=picsHTML(replyPics.list);
  }
  function viewPhoto(id){
    const raw=S.episodes.find(x=>x.id===view.arg),ep=raw&&C.episodeView(me,raw,S),ph=ep&&ep.photos.find(x=>x.id===id);
    if(!ph)return say('This photograph is not available.');
    dialog(C.PHOTO_TYPES[ph.category]||'Photograph','<figure class="cx-viewer">'+(ph.src?'<img src="'+esc(ph.src)+'" alt="'+esc(ph.description||C.PHOTO_TYPES[ph.category]||'Photograph')+'">':'<div class="cx-nopic">Picture not kept</div>')+
      '<figcaption>'+fmt(ph.takenAt)+' · '+esc(ph.byName)+(ph.channel==='internal'?' · <b>internal</b>':'')+(ph.description?'<br>'+esc(ph.description):'')+'</figcaption></figure>',null);
  }
  const fact=(k,v)=>'<div><dt>'+esc(k)+'</dt><dd>'+v+'</dd></div>';
  const detailsCard=ep=>'<section class="cx-card"><h2>Details</h2><dl class="cx-facts cx-facts-1">'+
    (ep.fixed?fact('Put right',fmtShort(ep.fixed.at)+' · '+esc(ep.fixed.byName)+loggedBy(ep.fixed.relayedByName,ep.fixed.via)):
    fact('Opened',fmtShort(ep.openedAt)+' · '+esc(ep.openedByName))+fact('CommCare nurse',esc(ep.commcareOwner||'—'))+fact('Stoma Care nurse',esc(ep.stomaOwner||'Not allocated'))+
    fact('Priority',esc(cap(ep.priority)))+(ep.status==='submitted'&&ep.dueBy?fact('Response due',fmt(ep.dueBy)):'')+(ep.reassessAt?fact('Reassess by',fmt(ep.reassessAt)):'')+
    (ep.outcome?fact('Outcome',esc(ep.outcome)):''))+putRightBefore(ep)+'</dl></section>';
  /* What CommCare put right for this patient before, so both teams see that it came back. */
  function putRightBefore(ep){
    const l=C.fixesOf({episodes:visibleEps({})},ep.patientId,ep.id).filter(e=>e.fixed.at<=ep.openedAt||!ep.fixed).slice(0,3);
    return l.length?fact('Fixed by CommCare before',l.map(e=>'<button type="button" class="cx-link" data-ep="'+esc(e.id)+'">'+fmtDay(e.fixed.at)+'</button> — '+esc(e.outcome)).join('<br>')):'';
  }
  /* Which photographs can be added to a ticket, most needed first. Version 2 tickets
     offer the form's types; older tickets every type. */
  function photoChoices(ep){
    if(ep.form!==2)return Object.keys(C.PHOTO_TYPES);
    const s=(ep.answers||{}).system,fitted=s==='one'?['window']:s==='two'?['flange']:['window','flange'];
    return ['nobag'].concat(fitted,EXTRA_KINDS);
  }
  function photosCard(ep,nowMs){
    const list=ep.photos.slice().sort((a,b)=>a.takenAt-b.takenAt),open=ep.status!=='resolved';
    const missing=!open?[]:ep.form===2?C.formMissingPhotos(ep,ep.photos,ep.level):C.missingPhotos(ep.category,ep.photos,ep.level);
    const choices=photoChoices(ep),haveSet=new Set(ep.photos.map(p=>p.category));
    const first=ep.form===2?(choices.find(k=>(k==='nobag'||k==='window'||k==='flange')&&!haveSet.has(k)&&!(k!=='nobag'&&(haveSet.has('window')||haveSet.has('flange'))))||choices[0])
      :(C.CATEGORIES[ep.category].photos[0]||'nobag');
    return '<section class="cx-card"><h2>Photographs '+count(list.length)+'</h2>'+
      (missing.length?'<p class="cx-muted">Still asked for: '+missing.map(esc).join(', ')+'.</p>':'')+
      (list.length?'<div class="cx-photos">'+list.map(ph=>
        '<figure class="cx-photo'+(nowMs-ph.takenAt>C.PHOTO_STALE_HOURS*3600000&&open?' is-old':'')+'">'+(ph.src?'<img src="'+esc(ph.src)+'" alt="'+esc(C.PHOTO_TYPES[ph.category])+'">':'<div class="cx-nopic">Picture not kept</div>')+
        '<figcaption><b>'+esc(C.PHOTO_TYPES[ph.category])+'</b><br>'+fmtShort(ph.takenAt)+' · '+esc(ph.byName)+(ph.channel==='internal'?' · <b>internal</b>':'')+(ph.description?'<br>'+esc(ph.description):'')+
        '<label class="cx-check"><input type="checkbox" data-compare="'+esc(ph.id)+'"> Compare</label></figcaption></figure>').join('')+'</div>'+
        (list.length>1?'<button type="button" class="cx-btn cx-btn-sm" data-act="compare">Compare the two ticked</button>':''):'<p class="cx-muted">No photographs yet.</p>')+
      (canAct()&&open?'<details class="cx-addphoto"'+(missing.length&&C.isCommCare(me)?' open':'')+'><summary>＋ Add a photograph</summary><form data-form="photo" class="cx-form cx-form-1"><p class="cx-warn">Prototype: use test images only — never a real patient photograph.</p>'+
        '<label>Shows<select name="category">'+choices.map(k=>'<option value="'+k+'"'+(k===first?' selected':'')+'>'+esc(C.PHOTO_TYPES[k])+'</option>').join('')+'</select></label>'+
        '<div class="cx-addmore"><div class="cx-guide cx-guide-mini" data-guide-mini>'+G.svg(first)+'</div><p class="cx-tip" data-tip-mini>'+esc(G.tip(first))+'</p></div>'+
        '<label>Picture<input type="file" name="file" accept="image/*"></label>'+
        '<label>Taken<input type="datetime-local" name="takenAt" value="'+localInput(nowMs)+'" max="'+localInput(nowMs)+'"></label><label>Description<input name="description"></label>'+
        (C.isStoma(me)?'<label>Who can see it<select name="channel"><option value="shared">Shared with CommCare</option><option value="internal">Internal</option></select></label><label class="cx-check"><input type="checkbox" name="confirmShare"> I confirm a shared picture may go to CommCare</label>':'')+
        '<p class="cx-err" hidden></p><button class="cx-btn">Upload</button></form></details>':'')+'</section>';
  }
  function referralCard(ep,raw){
    const ans=Object.entries(ep.answers||{}).filter(([,v])=>String(v).trim());
    const flags=Object.keys(ep.flags||{}).filter(k=>ep.flags[k]).map(k=>C.RED_FLAGS[k]||C.AMBER_FLAGS[k]).filter(Boolean);
    const exc=Object.entries(ep.checklist||{}).filter(([,v])=>v&&typeof v==='object');
    const rows=raw.form===2?C.formRows(ep,patient(ep.patientId)):ans.map(([k,v])=>({k:'',v:'',label:C.FIELDS[k]||k,text:String(v)}));
    const mark=markWords(ep);
    const said=r=>{const pic=G.pic(r.k,r.v);return (pic?'<span class="cx-pic" aria-hidden="true">'+pic+'</span> ':'')+(r.warn?'<span class="cx-not-right"><span aria-hidden="true">⚠</span><span class="cx-sr">'+(r.warn===true?'Not right':esc(r.warn))+':</span> '+mark(r.text)+'</span>':mark(r.text));};
    return '<details class="cx-card cx-fold-card cx-form-card" open><summary><h2>📋 Referral form</h2><span class="cx-muted cx-small">Opened '+fmtShort(ep.openedAt)+' by '+esc(ep.openedByName||'')+' · seen by CommCare and the Stoma Care Team</span></summary>'+
      (raw.newPatient?'<h3>Patient’s details, as CommCare typed them</h3><dl class="cx-facts">'+C.newPatientRows(raw.newPatient).map(([k,v])=>fact(k,esc(v))).join('')+'</dl>':'')+(flags.length?'<p><b>Flags:</b> '+flags.map(mark).join('; ')+'</p>':'')+
      (rows.length?'<dl class="cx-facts cx-facts-1">'+rows.map(r=>fact(r.label,said(r))).join('')+'</dl>':'<p class="cx-muted">No details recorded.</p>')+
      (exc.length?'<p><b>Checklist exceptions:</b></p><ul>'+exc.map(([k,v])=>'<li>'+esc(C.CHECKLIST[k])+' — '+esc(v.exception)+'</li>').join('')+'</ul>':'')+'</details>';
  }
  const EV_LABEL={opened:'Ticket opened',urgent:'Urgent pathway',status:'Status changed',message:'Reply',instruction:'Specialist instructions',
    acknowledged:'Acknowledged',implemented:'Intervention implemented',outcome:'Clinical outcome',info:'Information provided',photo:'Photograph',allocated:'Allocated',patient:'Patient checked'};
  const whoWrote=e=>esc(e.byName)+loggedBy(e.relayedByName,e.via);
  function eventHTML(e,ep){
    if(e.type==='status')return '<li class="cx-ev cx-ev-status"><div class="cx-ev-h">'+chip(e.from)+' → '+chip(e.to)+'<span>'+fmtShort(e.at)+' · '+whoWrote(e)+'</span></div>'+
      '<p><b>Reason:</b> '+esc(e.reason)+(e.nextAction?'<br><b>Next:</b> '+esc(e.nextAction)+(e.nextOwner?' — '+esc(e.nextOwner):''):'')+(e.reassessAt?'<br><b>Reassess by:</b> '+fmt(e.reassessAt):'')+'</p></li>';
    return '<li class="cx-ev cx-ev-'+esc(e.type)+' '+(sideOf(e)==='commcare'?'is-cc':'is-sc')+(e.channel==='internal'?' is-internal':'')+'"><div class="cx-ev-h"><b>'+esc(EV_LABEL[e.type]||e.type)+'</b>'+
      (e.channel==='internal'?' <span class="cx-int">Internal</span>':'')+'<span>'+fmtShort(e.at)+' · '+whoWrote(e)+'</span></div>'+(e.text?'<p>'+(/^(message|instruction|implemented|outcome|info)$/.test(e.type)?markWords(ep)(e.text):esc(e.text))+'</p>':'')+evPics(e,ep)+'</li>';
  }
  function evPics(e,ep){
    const ids=(e.photoIds||[]).concat(e.photoId?[e.photoId]:[]),list=ids.map(id=>((ep&&ep.photos)||[]).find(x=>x.id===id)).filter(Boolean);
    return list.length?'<div class="cx-ev-pics">'+list.map(ph=>'<button type="button" class="cx-ev-pic" data-photo="'+esc(ph.id)+'" aria-label="Open the photograph">'+
      (ph.src?'<img src="'+esc(ph.src)+'" alt="">':'<span class="cx-nopic">Picture not kept</span>')+'</button>').join('')+'</div>':'';
  }

  /* ── patients ───────────────────────────────────────────────────────── */
  function patientsView(){
    const q=filters.idq||'';
    const all=q?C.searchById(me,S,q):S.patients.map(p=>C.patientView(me,p)).filter(Boolean);
    // CommCare: the list is active patients only; a searched number that is not active shows just its status.
    const res=C.isCommCare(me)?all.filter(C.isActivePatient):all,gone=C.isCommCare(me)&&q?all.filter(p=>!C.isActivePatient(p)):[];
    const open=id=>visibleEps({}).filter(e=>e.patientId===id&&e.status!=='resolved').length;
    return '<div class="cx-head"><h1>'+(C.isCommCare(me)?'Our patients':'Patients')+'</h1></div><form data-form="idsearch" class="cx-search" role="search"><label class="cx-sr" for="cx-idq">ID card number</label>'+
      '<input id="cx-idq" name="idq" value="'+esc(q)+'" placeholder="ID card number" autocomplete="off" inputmode="text"><button class="cx-btn">Search</button>'+
      (q?'<button type="button" class="cx-link" data-act="clear-id">Show all</button>':'')+'</form>'+
      (C.isCommCare(me)?'<p class="cx-muted">Patients referred to CommCare '+esc(me.service)+' for stoma care (active patients only), and any you added yourselves. When a patient stops the service, open them and press <b>Stop the service</b> — they leave this list.</p>':'')+
      (res.length?'<ul class="cx-list">'+res.map(p=>{const n=open(p.id);return '<li><button type="button" class="cx-ticket cx-lvl-none" data-pt="'+esc(p.id)+'"><span class="cx-t-main">'+pname(p)+newTag(p)+'</span>'+
        (n?'<span class="cx-t-status"><span class="cx-tag cx-tag-blue">'+n+' open ticket'+(n===1?'':'s')+'</span></span>':'')+
        '<span class="cx-t-sub">'+referralLine(p)+'</span></button></li>';}).join('')+'</ul>':(gone.length?'':'<p class="cx-muted">'+(C.isCommCare(me)&&!q?'No patients on your list.':'No patient found.')+'</p>'+
        (canAddByHand()&&q?'<p><button type="button" class="cx-btn cx-btn-primary" data-act="open-for" data-id="'+esc(q)+'">Open a ticket for '+esc(idKey(q))+'</button></p>':'')))+
      gone.map(p=>statusHTML(q,p)).join('');
  }
  /* One line on where the patient stands with CommCare. */
  function referralLine(p){
    const r=p.referral;
    if(C.awaitingCheck(p))return (C.isCommCare(me)?'Added by '+esc(p.added.byName):'Added by CommCare '+esc(p.added.service))+' on '+fmtDay(p.added.at)+' · <b>'+
      (!wasSent(p)?'the referral has not been sent yet':C.isCommCare(me)?'the Stoma Care Team are checking the details':'not checked yet')+'</b>';
    if(r&&r.status==='published')return (C.isCommCare(me)?'Referred '+fmtDay(r.issuedAt)+(r.atDischarge?' at discharge':''):'CommCare '+esc(p.service))+
      (r.ackAt?' · referral acknowledged':' · <b>referral not yet acknowledged</b>');
    if(r&&r.status==='stopped')return 'CommCare '+esc(r.stoppedService||p.service)+' · <b>service stopped '+fmtDay(r.stoppedOn)+'</b>';
    return 'Not referred to CommCare'+(p.ward?' · 🏥 on the ward':'');
  }
  function patientView(id){
    const raw=patient(id),p=C.patientView(me,raw);
    if(!p)return '<p>This patient is not available to you.</p><button class="cx-btn" data-go2="pts">Back</button>';
    if(ccInactive(p))return '<p class="cx-crumb"><button type="button" class="cx-link" data-go2="pts">← Patients</button></p><h1>'+esc(C.followupLabel(p))+'</h1>'+
      '<p>This patient is '+esc(C.followupLabel(p).toLowerCase())+' and no longer under active stoma follow-up. No ticket can be opened.</p>';
    const cp=C.currentPlan(p),ind=(p.independence||[]).slice(-1)[0],eps=visibleEps({}).filter(e=>e.patientId===p.id);
    let h='<p class="cx-crumb"><button type="button" class="cx-link" data-go2="pts">← Patients</button></p><h1>'+pname(p)+'</h1>'+
      '<p class="cx-sub">'+(p.dob?'Born '+fmtDay(p.dob)+' · ':'')+referralLine(p)+profileLink(p.id)+'</p>'+newPatientCard(raw);
    // tickets first: this is a communication page
    h+='<section class="cx-card"><div class="cx-card-h"><h2>Tickets '+count(eps.length)+'</h2>'+
      (canAct()&&(p.referral&&p.referral.status==='published'||C.isCommCare(me)&&C.awaitingCheck(p))?(C.isCommCare(me)?'<button type="button" class="cx-btn cx-btn-sm" data-act="open-for" data-id="'+esc(p.idCard)+'">＋ Open a ticket for this patient</button>'
        :'<button type="button" class="cx-btn cx-btn-sm" data-go2="refer" data-pid="'+esc(p.id)+'">＋ New referral for this patient</button>'):'')+'</div>'+
      (eps.length?'<ul class="cx-list">'+eps.map(ticketRow).join('')+'</ul>':'<p class="cx-muted">No tickets yet.</p>')+'</section>';
    // Not known yet who this is: the rest of the page comes with the check.
    if(C.awaitingCheck(p))return h;
    // care plan
    h+='<section class="cx-card"><h2>Care plan</h2>';
    if(cp){
      h+='<p><b>V'+cp.version+'</b> — '+esc(cp.summary)+' · '+fmtShort(cp.at)+' · '+esc(cp.byName)+'</p>'+planHTML(cp)+
        '<p>'+(cp.acks.length?'<span class="cx-ok">✓ Acknowledged by '+cp.acks.map(a=>esc(a.byName)+loggedBy(a.relayedByName,a.via)+' ('+fmtShort(a.at)+')').join(', ')+'</span>':'<span class="cx-warn">Not yet acknowledged by CommCare.</span>')+'</p>'+
        '<div class="cx-row">'+(C.isCommCare(me)&&!cp.acks.some(a=>a.by===me.id)?'<button type="button" class="cx-btn cx-btn-primary" data-act="ack-plan" data-id="'+esc(p.id)+'" data-v="'+cp.version+'">Acknowledge V'+cp.version+'</button>':'')+
        (mailOK()&&!cp.acks.length&&p.referral&&p.referral.status==='published'?'<button type="button" class="cx-btn cx-btn-sm" data-act="mail-ack-plan" data-id="'+esc(p.id)+'" data-v="'+cp.version+'">✉️ They acknowledged V'+cp.version+' by email…</button>':'')+
        (p.carePlans.length>1?'<button type="button" class="cx-btn cx-btn-sm" data-act="plan-diff" data-id="'+esc(p.id)+'">Compare with V'+(cp.version-1)+'</button>':'')+'</div>'+
        '<details><summary>All versions ('+p.carePlans.length+')</summary><ul>'+p.carePlans.slice().reverse().map(v=>'<li>V'+v.version+' — '+esc(v.summary)+' · '+fmtShort(v.at)+' · '+esc(v.byName)+'</li>').join('')+'</ul></details>';
    }else h+='<p class="cx-muted">No care plan yet.</p>';
    if(C.isStoma(me)){
      const sec=cp?cp.sections:{appliance:'',skin:'',changes:'',accessories:'',review:''};
      h+='<details class="cx-issue"><summary>Issue a new version</summary><form data-form="plan" class="cx-form" data-id="'+esc(p.id)+'">'+
        Object.keys(sec).map(k=>'<label class="cx-wide">'+esc(cap(k))+'<textarea name="sec-'+esc(k)+'" rows="2">'+esc(sec[k])+'</textarea></label>').join('')+
        '<label class="cx-wide">What changed (shown to CommCare)<input name="summary"></label><p class="cx-err" hidden></p><button class="cx-btn cx-btn-primary">Issue V'+((p.carePlans||[]).length+1)+'</button></form></details>';
    }
    h+='</section>';
    h+=commcareCard(p,raw);
    // stoma, appliances, precautions
    h+='<section class="cx-card"><h2>Stoma and appliances</h2><dl class="cx-facts">'+
      fact((p.stomas||[]).length>1?p.stomas.length+' stomas':'Stoma',(p.stomas||[]).map(s=>{const w=placeWords(C.placeOf(s.location));return esc(s.type)+(w?' <span class="cx-muted">('+esc(w)+')</span>':'')+' <span class="cx-id">'+esc(s.code)+'</span>';}).join('<br>')||'—')+
      (p.address?fact('Address',esc(p.address)):'')+
      fact('Appliances',bagOnFile(p)||'—')+fact('Stoma belt',esc(beltText(C.beltOnFile(p))))+
      fact('Precautions',esc(p.precautions||(p.referral&&p.referral.precautions)||'—'))+'</dl></section>';
    // independence
    h+='<section class="cx-card"><h2>Independence</h2>'+(ind?'<p>'+fmtShort(ind.at)+' · '+esc(ind.byName)+' · score '+C.independenceScore(ind)+'%'+(ind.barriers?' · Barriers: '+esc(ind.barriers):'')+'</p>'+
      '<details><summary>Show the assessment</summary><table class="cx-table"><tbody>'+
      Object.entries(C.IND_TASKS).map(([k,l])=>'<tr><th>'+esc(l)+'</th><td>'+esc(C.IND_LEVELS[ind.scores[k]])+'</td></tr>').join('')+'</tbody></table></details>':'<p class="cx-muted">Not assessed.</p>')+
      '<p class="cx-muted cx-small">The score is the share of assessed tasks done independently (3) / with supervision (2) / with assistance (1); it is descriptive, not a validated scale.</p>'+
      (canAct()?'<details><summary>Record an assessment</summary><form data-form="ind" class="cx-form" data-id="'+esc(p.id)+'">'+
        Object.entries(C.IND_TASKS).map(([k,l])=>'<label>'+esc(l)+'<select name="'+k+'">'+opt(C.IND_LEVELS,ind&&ind.scores[k],'Choose…')+'</select></label>').join('')+
        '<label class="cx-wide">Barriers (dexterity, vision, cognition, carer…)<input name="barriers"></label><p class="cx-err" hidden></p><button class="cx-btn">Save assessment</button></form></details>':'')+'</section>';
    h+=letterCard(p);
    if(C.isStoma(me)||C.isAuditor(me))h+='<section class="cx-card cx-internal"><h2>Internal — Stoma Care Team only</h2><p>'+esc(raw.internalNotes||'—')+'</p></section>';
    return h;
  }
  /* ── the discharge letter ──
     Both sides are shown one letter: the latest. CommCare are never told of another one; the
     Stoma Care Team also see how many came before it, and whether a newer one is still being
     written. A real letter is read from the Stoma Roster when the card is open, afresh each
     time the patient is opened, and stays in this page's memory only. */
  let letter={};   // {pid, open, x: what LIVE.latestLetter gave, or a state}
  const shownLetter=p=>p.dischargeLetter.file?(letter.x||{}).letter:p.dischargeLetter;
  const letterDay=l=>esc(l.date||(l.at?fmtDay(l.at):''))+(l.byName?' · '+esc(l.byName):'');
  function letterWhen(p){
    const l=shownLetter(p),r=p.referral;if(!l)return '';
    return letterDay(l)+(r&&r.status==='published'&&l.at>r.issuedAt?' <span class="cx-tag cx-tag-blue">Updated since the referral</span>':'');
  }
  function letterCard(p){
    if(!p.dischargeLetter)return '';
    if(letter.pid!==p.id)letter={pid:p.id};
    const open=letter.open==null?C.isCommCare(me)&&!!p.referral&&!p.referral.ackAt:letter.open;
    return '<details class="cx-card cx-fold-card" data-letter'+(open?' open':'')+'><summary><h2>📄 Discharge letter</h2> <span class="cx-muted cx-small" data-letter-when>'+letterWhen(p)+'</span></summary>'+
      '<div data-letter-body>'+letterBody(p)+'</div></details>';
  }
  function letterBody(p){
    const L=p.dischargeLetter,team=!C.isCommCare(me),text=v=>'<p class="cx-letter-text">'+esc(v||'')+'</p>';
    if(!L.file)return text(L.text)+
      (team&&(L.earlier||[]).length?'<details><summary>Earlier letters ('+L.earlier.length+') — CommCare do not see these</summary>'+L.earlier.map(e=>'<h3 class="cx-small">'+letterDay(e)+'</h3>'+text(e.text)).join('')+'</details>':'')+
      (C.isStoma(me)&&canAct()?'<details class="cx-issue"><summary>Write an updated letter</summary><form data-form="letter" class="cx-form cx-form-1" data-id="'+esc(p.id)+'">'+
        '<label class="cx-wide">The updated letter<textarea name="text" rows="4">'+esc(L.text||'')+'</textarea></label>'+
        '<p class="cx-muted cx-small">It takes the place of this one: CommCare see only the latest letter. (Demo — real letters are written in the Stoma Roster.)</p>'+
        '<p class="cx-err" hidden></p><button class="cx-btn cx-btn-primary">Save the updated letter</button></form></details>':'');
    const x=letter.x||{state:'loading'},l=x.letter;
    if(x.state==='loading')return '<p class="cx-muted">Opening the letter…</p>';
    if(x.state==='error')return '<p class="cx-warn">The letter could not be opened. Check the connection and try again.</p><button type="button" class="cx-btn cx-btn-sm" data-act="letter-again">Try again</button>';
    if(!l)return '<p class="cx-muted">The letter is no longer in the Stoma Roster.</p>';
    return (team&&x.newer?'<p class="cx-warn">A newer letter ('+letterDay(x.newer)+') is not finished, so CommCare still see this one. Still to fill in: '+x.newer.blanks.map(esc).join('; ')+'.</p>':'')+
      (team&&l.blanks.length?'<p class="cx-warn">This letter is not finished. Still to fill in: '+l.blanks.map(esc).join('; ')+'.</p>':'')+
      '<iframe class="cx-letter" title="Discharge letter (read only)" sandbox="allow-same-origin allow-modals"></iframe>'+
      '<div class="cx-row"><button type="button" class="cx-btn cx-btn-sm" data-act="letter-print">🖨 Print</button>'+
      (team&&x.earlier?'<span class="cx-muted cx-small">'+x.earlier+' earlier letter'+(x.earlier===1?' is':'s are')+' in the Stoma Roster. CommCare do not see '+(x.earlier===1?'it':'them')+'.</span>':'')+'</div>';
  }
  /* After the page is drawn: the letter goes into its frame, and is read when the card is open. */
  function fillLetter(){
    const f=document.querySelector('.cx-letter');if(f&&letter.x&&letter.x.letter)f.srcdoc=window.LetterView.page(letter.x.letter.html);
    const card=document.querySelector('[data-letter]');if(card&&card.open&&!letter.x)readLetter();
  }
  async function readLetter(){
    const at=letter,p=patient(at.pid),no=at.no=(at.no||0)+1;
    if(!p||!p.dischargeLetter||!p.dischargeLetter.file||!LIVE)return;
    const draw=()=>{const card=document.querySelector('[data-letter]'),v=C.patientView(me,p);if(!card||!v)return;
      card.querySelector('[data-letter-when]').innerHTML=letterWhen(v);card.querySelector('[data-letter-body]').innerHTML=letterBody(v);fillLetter();};
    if(!at.x||at.x.state==='error'){at.x={state:'loading'};draw();}
    let x;try{x=await LIVE.latestLetter(at.pid)||{};}catch(e){x={state:'error'};}
    // Another patient was opened meanwhile, or nothing has changed: leave the page alone.
    if(letter!==at||at.no!==no||(at.x.letter&&(x.state==='error'||JSON.stringify(x)===JSON.stringify(at.x))))return;
    at.x=x;draw();
  }
  // The letter is written in another tab: back here, look again.
  document.addEventListener('visibilitychange',()=>{const card=document.querySelector('[data-letter]');if(!document.hidden&&card&&card.open&&letter.x)readLetter();});
  /* CommCare's part: referral (made at discharge), acknowledgement, and Stop the service. */
  function commcareCard(p,raw){
    const r=p.referral,cc=C.isCommCare(me),act=canAct(),sc=C.isStoma(me)&&act;
    let h='<section class="cx-card cx-cc-card"><h2>'+(cc?'CommCare service':'CommCare referral')+'</h2>';
    if(r&&r.status==='published'){
      h+=(r.asked?'<p><b>CommCare '+esc(p.service)+'</b> added this patient themselves '+onShort(r.asked.at)+' ('+esc(r.asked.byName)+'). Checked by '+esc(r.issuedByName)+' '+onShort(r.issuedAt)+'.'
        :'<p>Referred'+(r.atDischarge?' at discharge':'')+' by '+esc(r.issuedByName)+' '+onShort(r.issuedAt)+' to <b>CommCare '+esc(p.service)+'</b>.')+
        (r.independenceSummary?' Independence: '+esc(r.independenceSummary)+'.':'')+(p.dischargeLetter&&!cc?' They see the latest discharge letter only.':'')+'</p>'+
        (r.asked?'':r.ackAt?'<p class="cx-ok">✓ Acknowledged by '+esc(r.ackByName)+loggedBy(r.ackRelayedByName,r.ackVia)+' on '+fmt(r.ackAt)+'</p>':
          '<p class="cx-warn">Not yet acknowledged by CommCare.</p>'+(cc&&act?'<button type="button" class="cx-btn cx-btn-primary" data-act="ack-ref" data-id="'+esc(p.id)+'">Acknowledge receipt</button>':''));
      // Live: CommCare tell us by email until their nurses use their own app.
      if(mailOK())h+='<div class="cx-stop"><p class="cx-muted">Has CommCare emailed about this patient?</p><div class="cx-row">'+
        (r.ackAt?'':'<button type="button" class="cx-btn cx-btn-sm" data-act="mail-ack" data-id="'+esc(p.id)+'">✉️ They acknowledged the referral…</button>')+
        '<button type="button" class="cx-btn cx-btn-sm" data-act="mail-stop" data-id="'+esc(p.id)+'">✉️ The service has stopped…</button></div></div>';
      if(cc&&act)h+='<div class="cx-stop"><p class="cx-muted">Has the patient stopped the service? They will leave your list and the Stoma Care Team will be told.</p>'+
        '<button type="button" class="cx-btn cx-btn-stop" data-act="stop-service" data-id="'+esc(p.id)+'">⏹ Stop the service…</button></div>';
    }else if(r&&r.status==='stopped'){
      h+='<p class="cx-stopped"><b>⏹ CommCare '+esc(r.stoppedService||p.service)+' stopped the service on '+fmtDay(r.stoppedOn)+'</b> — '+esc(C.STOP_REASONS[r.stopReason]||'')+(r.stopNote?': '+esc(r.stopNote):'')+'.<br>'+
        '<span class="cx-muted cx-small">'+(r.stoppedRelayedByName?'':'Recorded by ')+esc(r.stoppedByName)+loggedBy(r.stoppedRelayedByName,r.stoppedVia)+' '+onShort(r.stoppedAt)+
        (r.openAtStop&&r.openAtStop.length?' · still open then: '+r.openAtStop.map(esc).join(', '):'')+'</span></p>'+
        (r.stopNotedAt?'<p class="cx-ok">✓ Noted by '+esc(r.stopNotedByName)+' '+onShort(r.stopNotedAt)+'</p>':'')+
        (sc?'<div class="cx-row">'+(r.stopNotedAt?'':'<button type="button" class="cx-btn cx-btn-primary" data-act="stop-noted" data-id="'+esc(p.id)+'">Noted</button>')+
          '<button type="button" class="cx-btn" data-act="refer-cc" data-id="'+esc(p.id)+'">Refer to CommCare again…</button></div>':'');
    }else if(C.isStoma(me)){
      h+=(p.ward?'<p>🏥 On the ward — <b>'+esc(p.ward)+'</b>. Not referred to CommCare yet.</p>':'<p class="cx-muted">Not referred to CommCare.</p>')+
        (sc?'<button type="button" class="cx-btn cx-btn-primary" data-act="'+(p.ward?'discharge':'refer-cc')+'" data-id="'+esc(p.id)+'">'+(p.ward?'Discharge…':'Refer to CommCare…')+'</button>':'');
    }else h+='<p class="cx-muted">Not referred.</p>';
    const hist=(raw&&raw.referral&&raw.referral.history)||[];
    if(hist.length&&(C.isStoma(me)||C.isAuditor(me)))h+='<details><summary>Earlier referrals ('+hist.length+')</summary><ul>'+hist.slice().reverse().map(x=>
      '<li>CommCare '+esc(x.stoppedService||'')+' · referred '+fmtDay(x.issuedAt)+' by '+esc(x.issuedByName)+(x.status==='stopped'?' · stopped '+fmtDay(x.stoppedOn)+' — '+esc(C.STOP_REASONS[x.stopReason]||''):x.status==='moved'?' · moved to CommCare '+esc(x.movedTo)+' '+fmtDay(x.movedAt):'')+'</li>').join('')+'</ul></details>';
    return h+'</section>';
  }
  /* A patient CommCare could not find and typed in themselves. The Stoma Care Team check who
     it is, on the ticket or the patient's page; CommCare only read that it is being checked. */
  const nameOf=p=>p.firstName+' '+p.surname;
  const wasSent=p=>S.episodes.some(e=>e.patientId===p.id&&e.status!=='draft'&&!e.fixed);
  function newPatientCard(p,onTicket){
    if(!C.awaitingCheck(p))return '';
    const cc=C.isCommCare(me),a=p.added,sent=wasSent(p);
    if(cc)return onTicket&&!sent?'':'<section class="cx-card cx-newpt"><h2>New patient</h2><p>'+(sent?'The Stoma Care Team are checking the details you typed. You can go on using the ticket meanwhile.':'The details can be corrected on the referral until it is sent.')+'</p>'+
      (onTicket?'':typedFacts(p))+'</section>';
    const m=C.registerMatches(S,p),byId=m.filter(x=>x.by==='id'),act=canAct()&&sent;
    return '<section class="cx-card cx-newpt" aria-labelledby="cx-newpt-h"><h2 id="cx-newpt-h">New patient: check who this is</h2>'+
      '<p>CommCare '+esc(a.service)+' could not find this patient, so '+esc(a.byName)+' typed the details '+onShort(a.at)+(onTicket?': <b>'+esc(nameOf(p))+'</b> <span class="cx-id">'+esc(p.idCard)+'</span> · '+
        esc(typesOf(p))+' · '+esc(p.address)+'.</p>':'.</p>'+typedFacts(p))+
      (byId.length?'<p class="cx-newpt-hit">✓ This ID card is on the register: '+byId.map(x=>'<b>'+esc(nameOf(x.patient))+'</b>').join(', ')+'.</p>'
        :m.length?'<p class="cx-newpt-hit">This ID card is not on the register, but the same name is: '+m.map(x=>'<b>'+esc(nameOf(x.patient))+'</b> <span class="cx-id">'+esc(x.patient.idCard)+'</span>').join(', ')+'. Check the number.</p>'
        :'<p class="cx-muted">Nobody on the register has this ID card or this name.</p>')+
      (act?'<div class="cx-row"><button type="button" class="cx-btn'+(m.length?' cx-btn-primary':'')+'" data-act="np-link" data-id="'+esc(p.id)+'">Link to a patient on the register…</button>'+
        (byId.length?'':'<button type="button" class="cx-btn'+(m.length?'':' cx-btn-primary')+'" data-act="np-new" data-id="'+esc(p.id)+'">Add to the register…</button>')+'</div>'
        :canAct()?'<p class="cx-muted">CommCare have not sent this referral yet. You can check the patient once they do.</p>':'')+'</section>';
  }
  const typesOf=p=>(p.stomas||[]).map(x=>x.type).join(', ');
  const typedFacts=p=>'<dl class="cx-facts">'+fact('ID card number',esc(p.idCard))+fact('Name',esc(p.firstName))+fact('Surname',esc(p.surname))+fact('Address',esc(p.address))+fact('Type of stoma',esc(C.stomaKey(p).split(',').map(k=>(C.STOMA_TYPES[k]||{}).label).filter(Boolean).join(', ')||'—'))+'</dl>';
  /* One patient on the register as a choice: who they are, what differs from what CommCare typed,
     and what linking does to the service they are with now. */
  function candidateHTML(p,t,on){
    const off=!C.isActivePatient(t),diff=[],svc=p.added.service,r=t.referral,known=(t.stomas||[]).map(x=>String(x.type)).join(', '),typed=C.stomaKey(p).split(',').filter(k=>k&&k!=='unsure');
    if(!C.sameId(t.idCard,p.idCard))diff.push('the ID card number');
    if(!C.registerMatches({patients:[{...t,idCard:''}]},p).length)diff.push('the name');
    if(known&&typed.some(k=>!known.toLowerCase().includes(k)))diff.push('the type of stoma');
    const now_=r&&r.status==='published'?(t.service===svc?'Already on CommCare '+svc+'’s list.':'With CommCare '+t.service+' now: linking moves the patient to CommCare '+svc+', and '+t.service+' no longer see them.'):
      r&&r.status==='stopped'?'CommCare '+(r.stoppedService||'')+' stopped the service on '+fmtDay(r.stoppedOn)+'.':'Not referred to CommCare yet.';
    return '<label class="cx-check cx-cand"><input type="radio" name="to" value="'+esc(t.id)+'"'+(on&&!off?' checked':'')+(off?' disabled':'')+'><span><b>'+esc(nameOf(t))+'</b> <span class="cx-id">'+esc(t.idCard)+'</span><br>'+
      '<small>'+(t.dob?'Born '+fmtDay(t.dob)+' · ':'')+esc(known||'Stoma not recorded')+'</small>'+
      (off?'<br><small class="cx-warn">'+esc(C.followupLabel(t))+' on the register — ask CommCare on the ticket who this patient is.</small>':
        (diff.length?'<br><small class="cx-warn">Different from what CommCare typed: '+esc(diff.join(', '))+'.</small>':'')+'<br><small>'+esc(now_)+'</small>')+'</span></label>';
  }
  function linkDialog(pid){
    const p=patient(pid),found=C.registerMatches(S,p).map(m=>m.patient);
    const list=on=>found.length?'<fieldset class="cx-yn"><legend>Which patient is it?</legend>'+found.map(t=>candidateHTML(p,t,t.id===on)).join('')+'</fieldset>':'<p class="cx-muted">Nobody on the register has this ID card or this name. Find the patient by another number below.</p>';
    dialog('Link to a patient on the register','<p>CommCare typed <b>'+esc(nameOf(p))+'</b> <span class="cx-id">'+esc(p.idCard)+'</span> · '+esc(typesOf(p))+' · '+esc(p.address)+'.</p>'+
      '<div data-cands>'+list(found.length===1?found[0].id:'')+'</div>'+
      '<div class="cx-find-row cx-cand-find"><label>Another ID card number<input name="idc" autocomplete="off" spellcheck="false" maxlength="20"></label><button type="button" class="cx-btn" data-cand-find>Find</button></div><p class="cx-muted" data-cand-none role="status" hidden></p>'+
      '<p class="cx-muted">CommCare '+esc(p.added.service)+' will then see this patient like any other on their list, with the care plan and the latest discharge letter.</p>',
      fd=>{const to=fd.get('to');if(!to)throw clinical('Choose the patient.');
        const t=C.linkNewPatient(S,me,pid,to,now());if(view.name==='pt')view={name:'pt',arg:t.id};say('Linked — the ticket is now on '+nameOf(t)+'’s record.');},'Link');
    const d=$('cx-dialog'),find=()=>{
      const box=d.querySelector('[name=idc]'),none=d.querySelector('[data-cand-none]'),q=box.value,t=idKey(q).length<3?null:S.patients.find(x=>x.id!==p.id&&!C.awaitingCheck(x)&&C.sameId(x.idCard,q));
      none.hidden=!!t;none.textContent=t?'':'Nobody on the register has that ID card number.';if(!t)return;
      if(!found.includes(t))found.push(t);
      d.querySelector('[data-cands]').innerHTML=list(t.id);const r=d.querySelector('[name=to]:checked');if(r)r.focus();
    };
    d.querySelector('[data-cand-find]').onclick=find;
    // Enter in the number box finds; it must not link whoever happens to be chosen above.
    d.querySelector('[name=idc]').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();find();}};
  }
  function registerDialog(pid){
    const p=patient(pid);
    dialog('Add '+nameOf(p)+' to the register','<p>Check each detail with the patient’s documents and correct it if needed. What CommCare typed stays on the ticket.</p>'+
      npFields({idCard:p.idCard,firstName:p.firstName,surname:p.surname,address:p.address,stoma:C.stomaKey(p)})+
      '<p class="cx-muted">Demo: in the Stoma Roster itself the patient is registered with <b>Add Patient</b>, and the ticket is then linked.</p>',
      fd=>{const t=C.registerNewPatient(S,me,pid,readNp(fd),now());
        S.episodes.filter(e=>e.patientId===t.id).forEach(keepInTab);
        say(nameOf(t)+' is on the register.');},'Add to the register');
    $('cx-dialog').querySelector('form').noValidate=true;
  }
  const todayISO=()=>localInput(now()).slice(0,10);
  const svcSelect=sel=>'<label>CommCare service<select name="service">'+D.SERVICES.map(x=>'<option'+(x===sel?' selected':'')+'>'+esc(x)+'</option>').join('')+'</select></label>';
  const letterLine=p=>p.dischargeLetter&&p.dischargeLetter.approved?'<li>📄 The latest discharge letter will be available to <b>CommCare <span data-svc>'+esc(D.SERVICES[0])+'</span></b>.</li>':
    '<li class="cx-warn">⚠ No discharge letter on file — write it first: CommCare read it.</li>';
  const notifyLine=p=>'<li>🔔 <b>CommCare <span data-svc>'+esc(D.SERVICES[0])+'</span></b> will be notified that '+esc(p.firstName+' '+p.surname)+' is now referred to them.</li>';
  /* The service named in the lines follows the service chosen. */
  const followService=d=>{d.onchange=e=>{const t=e.target;if(t.name==='service')d.querySelectorAll('[data-svc]').forEach(x=>x.textContent=t.value);
    if(t.name==='cc'){const y=d.querySelector('[data-cc-yes]');if(y)y.hidden=t.value!=='yes';const ok=d.querySelector('button[value=ok]');if(ok)ok.textContent=t.value==='yes'?'Discharge and refer':'Discharge';}};};
  /* Discharge (demo, a patient still on the ward): are you sure — and does the patient need CommCare? */
  function dischargeDialog(pid){
    const p=patient(pid),nm=p.firstName+' '+p.surname;
    dialog('Discharge '+nm,
      '<p>You are about to discharge <b>'+esc(nm)+'</b> ('+esc(p.idCard)+') from <b>'+esc(p.ward||'the ward')+'</b>. Are you sure?</p>'+
      '<fieldset class="cx-yn"><legend>Does '+esc(nm)+' need CommCare (home care) for the stoma?</legend>'+
        '<label class="cx-check"><input type="radio" name="cc" value="yes"> <span><b>Yes</b> — refer to CommCare</span></label>'+
        '<label class="cx-check"><input type="radio" name="cc" value="no"> <span><b>No</b> — no CommCare referral</span></label></fieldset>'+
      '<div data-cc-yes hidden>'+svcSelect(D.SERVICES[0])+'<ul class="cx-dlg-list">'+letterLine(p)+notifyLine(p)+'</ul></div>'+
      '<label class="cx-check"><input type="checkbox" name="sure"> <span>Yes, I am sure — discharge '+esc(nm)+'.</span></label>',
      fd=>{
        const cc=fd.get('cc');
        if(!cc)throw Object.assign(new Error('Answer: does '+nm+' need CommCare?'),{clinical:true});
        if(!fd.get('sure'))throw Object.assign(new Error('Tick “Yes, I am sure” to discharge '+nm+'.'),{clinical:true});
        if(cc==='yes')C.referToCommCare(S,me,pid,{service:fd.get('service'),atDischarge:true},now());
        C.recordDischarge(S,me,pid,now());
        say(cc==='yes'?nm+' discharged and referred to CommCare '+fd.get('service')+' — they have been notified.':nm+' discharged — no CommCare referral.');
      },'Discharge');
    followService($('cx-dialog'));
  }
  /* Refer a patient already at home (or again, after CommCare stopped the service). */
  function referDialog(pid){
    const p=patient(pid),nm=p.firstName+' '+p.surname,again=!!(p.referral&&p.referral.status==='stopped');
    dialog('Refer '+nm+' to CommCare'+(again?' again':''),
      '<p>Does <b>'+esc(nm)+'</b> need CommCare (home care) for the stoma? Referring shares the discharge letter with the service you choose and notifies them — no email is needed.</p>'+
      svcSelect(again?p.referral.stoppedService:D.SERVICES[0])+'<ul class="cx-dlg-list">'+letterLine(p)+notifyLine(p)+'</ul>'+
      '<details><summary>Add a note for CommCare (optional)</summary><label>Level of independence<input name="independence"></label><label>Precautions<input name="precautions"></label></details>',
      fd=>{C.referToCommCare(S,me,pid,{service:fd.get('service'),independence:fd.get('independence'),precautions:fd.get('precautions')},now());
        say(nm+' referred to CommCare '+fd.get('service')+' — they have been notified.');},'Refer to CommCare');
    const d=$('cx-dialog');followService(d);const sel=d.querySelector('[name=service]');if(sel)d.querySelectorAll('[data-svc]').forEach(x=>x.textContent=sel.value);
  }
  /* CommCare: the patient stopped the service — they leave the list, the Stoma Care Team is told.
     mail (Live): a Stoma Care nurse records that CommCare emailed this; the team already knows,
     so it is noted at once. */
  function stopDialog(pid,mail){
    const raw=patient(pid),p=raw&&C.patientView(me,raw);if(!p)return say('This patient is not on your list.');
    const nm=p.firstName+' '+p.surname,open=visibleEps({}).filter(e=>e.patientId===pid&&e.status!=='resolved'),t=todayISO();
    dialog(mail?'CommCare stopped the service for '+nm:'Stop the service for '+nm,
      (mail?'<p>Record what CommCare '+esc(p.service)+' emailed. <b>'+esc(nm)+'</b> leaves their list; you can refer them again later.</p>'+ccNameField((p.referral||{}).ackByName)
        :'<p><b>'+esc(nm)+'</b> will leave your list — you will no longer see them or their tickets — and the Stoma Care Team will be told.</p>')+
      '<fieldset class="cx-yn"><legend>Why did the service stop?</legend>'+Object.entries(C.STOP_REASONS).map(([k,l])=>'<label class="cx-check"><input type="radio" name="reason" value="'+k+'"> <span>'+esc(l)+'</span></label>').join('')+'</fieldset>'+
      '<label>Date the service stopped<input type="date" name="stoppedOn" value="'+t+'" max="'+t+'"></label>'+
      '<label>Note'+(mail?'':' for the Stoma Care Team')+' <span class="cx-small">(needed for “Other reason”)</span><textarea name="note" rows="2"></textarea></label>'+
      (open.length?'<p class="cx-warn">'+open.map(e=>esc(e.ref)).join(', ')+(open.length===1?' is still open — it stays':' are still open — they stay')+' with the Stoma Care Team to close.</p>':''),
      fd=>{
        C.stopService(S,mail?byEmail(p,fd.get('ccname')):me,pid,{reason:fd.get('reason'),stoppedOn:fd.get('stoppedOn'),note:fd.get('note')},now());
        if(mail){C.noteServiceStopped(S,me,pid,now());return say('Recorded — '+nm+' has left CommCare’s list.');}
        view={name:'pts'};say(nm+' has left your list — the Stoma Care Team has been told.');
      },mail?'Record':'Stop the service');
  }
  /* Live: a CommCare nurse acknowledged the referral or a care plan by email. */
  function mailAckDialog(pid,version){
    const p=patient(pid),nm=p.firstName+' '+p.surname,what=version?'care plan V'+version:'the referral';
    dialog('CommCare acknowledged '+what,'<p>Record that CommCare '+esc(p.service)+' emailed to say they have received '+esc(what)+' for <b>'+esc(nm)+'</b>.</p>'+ccNameField(version&&p.referral&&p.referral.ackByName),
      fd=>{const who=byEmail(p,fd.get('ccname'));version?C.acknowledgeCarePlan(S,who,pid,version,now()):C.acknowledgeReferral(S,who,pid,now());say('Recorded — acknowledged by '+who.name+'.');},'Record');
  }
  /* A ticket left open when CommCare stopped the service: close it, saying how it ended. */
  function closeStoppedDialog(){
    const ep=S.episodes.find(e=>e.id===view.arg);
    dialog('Close '+ep.ref,'<p>CommCare no longer look after this patient, so this ticket is closed by the Stoma Care Team. It stays here for reference.</p>'+
      '<label>How did it end?<textarea name="outcome" rows="3"></textarea></label>',
      fd=>{C.closeStopped(S,me,ep,{outcome:fd.get('outcome')},now());say(ep.ref+' is closed.');},'Close the ticket');
  }
  const planHTML=cp=>'<dl class="cx-facts">'+Object.entries(cp.sections).map(([k,v])=>fact(cap(k),esc(v).replace(/\n/g,'<br>'))).join('')+'</dl>';

  /* ── referral form: one page in plain words (the model for the CommCare Power App) ──
     Version 2 (20 Dec 2026), for community nurses who rarely see a stoma: tick what
     you see, a few short questions, and two photographs taken to match a faint
     outline — the stoma with the bag off, and the new bag on showing the cut hole
     (one-piece: through the inspection window; two-piece: the flange on its own). */
  let draft=null;
  /* ── open a ticket (CommCare): ID card → the patient's details → “Are you sure?” ──
     CommCare sees only patients referred to their own service, so a number that is not
     on their list gets the same answer whether or not the Stoma Care Team knows the
     patient — and the page never says the patient was never seen. They can add the
     patient themselves: the same form, with the patient's details to fill in on top. */
  let finder=null;   // {q, tried}
  // Demo (and the CommCare Power App it models). In Live a ticket belongs to a registered patient.
  const canAddByHand=()=>MODE==='demo'&&!!me&&C.isCommCare(me)&&canAct();
  const idKey=v=>String(v||'').replace(/\s+/g,'').toUpperCase();
  /* The Stoma Roster's own rule: spaces, small letters and leading zeros do not matter. */
  const normId=v=>idKey(v).replace(/^0+(?=\d)/,'');
  /* Testing with real patients (Jason only, Demo, CommCare view): a whole ID card number
     that is not a demo patient is looked up in the Stoma Roster, read-only. A ticket
     can then be tried for that patient, but only in this tab — nothing about a real
     patient is written to this browser or to Connect's records, and it all goes on
     reload. CommCare's own rule (only patients referred to their service) is unchanged
     for everyone else and in Live. */
  const regCache=new Map();     // normalised ID card → {status:'loading'|'done', rows, error}
  const regOK=()=>MODE==='demo'&&!!LIVE&&!!LIVE.lookupIdCard&&!!account&&RV.isOwner(account)&&!!me&&C.isCommCare(me);
  function lookUp(key){
    if(regCache.has(key))return;
    regCache.set(key,{status:'loading'});
    LIVE.lookupIdCard(key).then(rows=>regCache.set(key,{status:'done',rows}),x=>regCache.set(key,{status:'done',rows:[],error:x.message||String(x)}))
      .then(()=>{const box=$('cx-found');if(box&&finder&&normId(finder.q)===key)box.innerHTML=foundHTML();});
  }
  const isReal=p=>!!(p&&p._real);
  const hasReal=()=>MODE==='demo'&&!!S&&S.patients.some(isReal);
  const hasTab=()=>MODE==='demo'&&!!S&&(S.patients.some(p=>p._tab)||S.episodes.some(e=>e._tab));
  function openView(){
    if(!finder)finder={q:'',tried:false};
    return '<div class="cx-open"><p class="cx-crumb"><button type="button" class="cx-link" data-go2="dash">← Home</button></p>'+
      '<div class="cx-head"><h1>Open a ticket</h1><p class="cx-muted">Type the patient’s ID card number — their details appear by themselves.</p></div>'+
      '<form data-form="find-pt" class="cx-card cx-find" role="search" autocomplete="off"><label for="cx-find-q">ID card number</label>'+
        '<div class="cx-find-row"><input id="cx-find-q" name="q" value="'+esc(finder.q)+'" placeholder="e.g. 0000101D" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="cx-found">'+
        '<button class="cx-btn">Search</button></div></form>'+
      '<div id="cx-found" class="cx-found" aria-live="polite">'+foundHTML()+'</div></div>';
  }
  const realTag='<p class="cx-real-tag"><span aria-hidden="true">●</span> Real patient from the Stoma Roster · test only, nothing is saved</p>';
  const confirmHTML=(p,attr,note)=>'<div class="cx-confirm"><p><b>Are you sure you want to open a ticket for '+esc(p.firstName+' '+p.surname)+'?</b></p>'+(note||'')+'<div class="cx-row">'+
    '<button type="button" class="cx-btn cx-btn-primary" data-act="open-yes" '+attr+'>Yes, open a ticket</button>'+
    '<button type="button" class="cx-btn" data-act="open-no">No</button></div></div>';
  /* CommCare sees active patients only: anyone else reads as just their status. */
  const ccInactive=p=>C.isCommCare(me)&&!!p&&!C.isActivePatient(p);
  const statusHTML=(q,p)=>'<section class="cx-card cx-inactive" role="status"><h2>'+esc(C.followupLabel(p))+'</h2>'+
    '<p>ID card <b>'+esc(q)+'</b> · '+esc(C.followupLabel(p))+'. No ticket can be opened.</p></section>';
  function foundHTML(){
    const q=idKey(finder&&finder.q);if(!q)return '';
    const key=normId(q);
    // Same as C.searchById (exact, and only patients this view may see), with the Roster's leading-zero rule.
    const p=key.length<3?null:S.patients.map(x=>C.patientView(me,x)).filter(Boolean).find(x=>normId(x.idCard)===key);
    const tried=finder.tried||/^\d{3,}[A-Z]$/.test(q);
    if(!p){
      // Say “not found” only once the number looks complete (digits then a letter) or Search was pressed.
      if(!tried)return '';
      let extra='';
      if(regOK()&&key.length>=3){
        const r=regCache.get(key);
        if(!r||r.status==='loading'){lookUp(key);return '<section class="cx-card cx-looking" role="status"><p>Looking for '+esc(q)+' in the Stoma Roster…</p></section>';}
        if(r.rows.length){const act=r.rows.filter(C.isActivePatient);return act.length?registryHTML(act):statusHTML(q,r.rows[0]);}
        extra='<p class="cx-real-note">'+(r.error?esc(r.error):'Not in the Stoma Roster either (checked for you as Jason — CommCare will only ever see the message above).')+'</p>';
      }
      return '<section class="cx-card cx-notfound"><h2>Not on your list</h2>'+
        '<p>No patient with ID card <b>'+esc(q)+'</b> is on the CommCare'+(me.service?' '+esc(me.service):'')+' list.</p>'+
        '<p>Check the number against the patient’s ID card. '+(canAddByHand()?'If it is right, add the patient: the same form opens, with the patient’s details to fill in on top.</p>'+
          '<p><button type="button" class="cx-btn cx-btn-primary" data-act="add-patient" data-id="'+esc(q)+'">＋ Add this patient</button></p>'
          :'If it is right, email the Stoma Care Team — the patient may not have been referred to your service yet.</p>')+extra+'</section>';
    }
    if(ccInactive(p))return statusHTML(q,p);
    // p is CommCare's copy (C.patientView), so ask the working set whether it is a real patient.
    const real=isReal(patient(p.id)),cp=C.currentPlan(p),open=visibleEps({}).filter(e=>e.patientId===p.id&&e.status!=='resolved');
    return '<section class="cx-card cx-found-card'+(real?' cx-real':'')+'" aria-labelledby="cx-found-h">'+(real?realTag:'')+'<h2 id="cx-found-h">'+pname(p)+'</h2><dl class="cx-facts">'+
        (p.dob?fact('Born',fmtDay(p.dob)):'')+(p.address?fact('Address',esc(p.address)):'')+
        fact('Stoma',stomaWords(p,real))+
        fact('Bag on file',bagOnFile(p)||'—')+
        fact('CommCare',esc(p.service||'—')+(real?' · test only, not a real referral':C.awaitingCheck(p)?' · added by '+esc(p.added.byName)+', being checked by the Stoma Care Team':p.referral?(p.referral.ackAt?' · referral acknowledged':' · referral not yet acknowledged'):''))+
        fact('Care plan',cp?'V'+cp.version+' — '+esc(cp.summary):'None yet')+'</dl>'+
      (open.length?'<div class="cx-note">Already open for this patient: '+open.map(e=>'<button type="button" class="cx-link" data-ep="'+esc(e.id)+'">'+esc(e.ref)+' — '+esc(C.issueText(e))+'</button> ('+esc(C.STATUSES[e.status].label)+')').join(', ')+
        '. If it is the same problem, add to that ticket instead.</div>':'')+
      confirmHTML(p,'data-pid="'+esc(p.id)+'"')+'</section>';
  }
  /* A real patient found in the Stoma Roster (Jason's test only). */
  function registryHTML(rows){
    const r=rows[0];
    return '<section class="cx-card cx-found-card cx-real" aria-labelledby="cx-found-h">'+realTag+'<h2 id="cx-found-h">'+pname(r)+'</h2><dl class="cx-facts">'+
        fact('Born',fmtDay(r.dob))+fact('Stoma',stomaWords(r,true))+fact('Bag on file',bagOnFile(r)||'—')+
        fact('Discharge letter',r.dischargeLetter?'On file in the Stoma Roster':'None on file')+
        fact('CommCare','For this test, treated as referred to CommCare '+esc(me.service||'')+' (not a real referral)')+'</dl>'+
      (rows.length>1?'<div class="cx-note">'+rows.length+' Stoma Roster records have this ID card — check them in the Stoma Roster. This shows the first.</div>':'')+
      confirmHTML(r,'data-reg="'+esc(r.id)+'"','<p class="cx-muted cx-small">Test only: the ticket stays in this tab and is not saved. It disappears when you reload or close the page, switch to Live, or reset the demo.</p>')+'</section>';
  }
  /* Bring the real patient into this tab's working set, with a test-only referral to
     the viewer's service so the CommCare screens can be tried end to end. */
  function addReal(id){
    const key=normId(finder&&finder.q),r=(regCache.get(key)||{}).rows||[],row=r.find(x=>String(x.id)===String(id));
    if(!row)return null;
    if(!S.patients.some(x=>x.id===row.id))S.patients.push(Object.assign(JSON.parse(JSON.stringify(row)),{_real:true,service:me.service,
      referral:{status:'published',test:true,issuedBy:'test',issuedByName:'Test only — not a real referral',issuedAt:now(),independenceSummary:'Test only',precautions:'',ackBy:null,ackByName:null,ackAt:null}}));
    return row.id;
  }
  function onInput(e){
    if(e.target.name==='ans-describe'){const c=$('cx-describe-count');if(c)c.textContent=describeCount(e.target.value);}
    const n=/^np-(\w+)$/.exec(e.target.name||'');
    if(n&&e.target.form&&e.target.form.dataset.form==='refer'){
      // Being put right: its own message goes. A number already on the list is said at once.
      const m=e.target.form.querySelector('#np-err-'+n[1]);if(m&&!m.hidden){m.hidden=true;m.textContent='';e.target.form.querySelectorAll('[name="'+e.target.name+'"]').forEach(x=>x.removeAttribute('aria-invalid'));}
      if(n[1]==='idCard')npNote(e.target.form);
      return;
    }
    if(e.target.id!=='cx-find-q'||!finder)return;
    finder.q=e.target.value;finder.tried=false;
    const box=$('cx-found');if(box)box.innerHTML=foundHTML();
  }
  function npNote(f){
    const box=f.querySelector('[data-np-note]'),q=f.elements['np-idCard'].value,own=draft&&draft.patientId;if(!box)return;
    const p=idKey(q).length<3?null:S.patients.map(x=>C.patientView(me,x)).find(x=>x&&x.id!==own&&C.sameId(x.idCard,q));
    box.hidden=!p;
    box.innerHTML=!p?'':ccInactive(p)?'This number belongs to a patient who is '+esc(C.followupLabel(p).toLowerCase())+'. No ticket can be opened.'
      :'This number is already on your list: <b>'+esc(nameOf(p))+'</b>. <button type="button" class="cx-link" data-act="open-for" data-id="'+esc(p.idCard)+'">Open a ticket for them</button>';
  }
  const G=window.ConnectGuides,Q=C.FORM_QUESTIONS;
  const EXTRA_KINDS=['skin','abdomen','underside','extra'];
  const todayInput=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
  const clinical=m=>Object.assign(new Error(m),{clinical:true});
  /* The appliance. The form starts from what is on file for the chosen patient and stoma (bag and
     accessories; the belt is asked in the four checks). “Change” lets the nurse untick what is not
     on and add what they found. answers.appliance is what is on, answers.applianceFile what was on
     file. One-piece or two-piece follows from the names, and the second photograph's outline with it;
     when the names do not say, the nurse chooses the drawing, and a bag of the other kind is unticked. */
  const applWait=()=>!draft.np&&(!patient(draft.patientId)||(stomasOf().length>0&&!stomasOf().includes(draft.answers.stoma)));
  const applKey=()=>applWait()?'':draft.np?'np':draft.patientId+'|'+(draft.answers.stoma||'');
  const applFile=()=>draft.np||applWait()?[]:C.applianceOnFile(patient(draft.patientId),draft.answers.stoma);
  const applOpen=()=>!!draft.applOpen||!C.sameAppliance(draft.answers.appliance,draft.answers.applianceFile);
  function fitAppliance(){
    if(!draft)return;
    const a=draft.answers,key=applKey(),file=applFile(),names=file.map(x=>x.name),first=draft.applFor==null;
    if(draft.applFor!==key){
      // Another patient or stoma starts again from the file. A saved draft keeps what it says; one from before
      // this part existed may say one-piece where the file has a two-piece: then that bag is not the one on.
      if(!first){delete a.system;delete draft.systemFrom;}
      if(!first||(a.appliance==null&&a.applianceFile==null))a.appliance=C.applianceText(C.fitsSystem(names,a.system,file));
      draft.applFor=key;draft.applOpen=draft.applOther=false;
    }
    a.appliance=a.appliance||'';a.applianceFile=C.applianceText(names);
    const want=C.systemOfNames(C.applianceNames(a.appliance),file);
    if(want){a.system=want;draft.systemFrom='names';}
    else if(draft.systemFrom==='names'){delete a.system;delete draft.systemFrom;}
  }
  /* A urostomy patient is asked about the urine, a colostomy or ileostomy patient about
     the stool. Not known, or both: the nurse chooses. */
  // Who the form is about: the patient, or the stoma type typed in for somebody not on the list.
  const about=()=>draft.np?{stomas:C.typedStomas(draft.np)}:patient(draft.patientId);
  const outputOf=()=>C.outputKind(about(),draft.answers.stoma);
  const stomasOf=()=>C.stomaNames(about());   // [] when the patient has one
  function fitOutput(){
    if(!draft)return;
    fitStomas();
    const kind=outputOf(),a=draft.answers;
    if(kind==='urine'){a.outputType='urine';draft.outputFrom='file';}
    else if(a.outputType==='urine'&&(kind||draft.outputFrom==='file')){delete a.outputType;delete a.urineLook;}
    if(kind!=='mucus'&&a.outputType==='mucus')delete a.outputType;
    if(kind!=='urine')delete draft.outputFrom;
  }
  /* A patient with two or three stomas (24 Dec 2026). The nurse ticks each stoma that has a problem
     (draft.picked) and each one has a part of its own: where it is, and parts 2 to 9. One is open at a
     time: its answers, flags and photographs are the draft's own; the others wait in draft.rest, by
     name. An unticked one keeps its answers there, in case it is ticked again, but is not saved. */
  const PART=['answers','flags','photos','applFor','applOpen','applOther','systemFrom','outputFrom','extraKind'];
  const newPart=n=>({answers:n?{stoma:n}:{},flags:{},photos:[]});
  const setPart=x=>{PART.forEach(k=>delete draft[k]);Object.assign(draft,x);};
  const partOf=n=>n===(draft.answers.stoma||'')?draft:draft.rest[n]||newPart(n);
  function openPart(n){
    const cur=draft.answers.stoma||'';if(cur===n)return;
    if(cur)draft.rest[cur]=Object.fromEntries(PART.filter(k=>k in draft).map(k=>[k,draft[k]]));
    if(cur||draft.rest[n])setPart(draft.rest[n]||newPart(n));   // else: what was answered before a stoma was ticked is about this one
    delete draft.rest[n];if(n)draft.answers.stoma=n;
    if(n&&draft.for!=='new'&&!stomasOf().includes(draft.own))draft.own=n;   // a draft from before each stoma was ticked
  }
  function fitStomas(){
    const all=stomasOf(),left=all.length?null:draft.rest[(((about()||{}).stomas||[])[0]||{}).type];
    if(left)setPart(left);   // one of two types typed in was unticked: the stoma that is left has answers of its own
    const a=draft.answers;
    draft.picked=all.filter(n=>draft.picked.includes(n));
    Object.keys(draft.rest).forEach(n=>{if(!all.includes(n))delete draft.rest[n];});
    if(!all.includes(a.stoma)){delete a.stoma;delete a.where;}
    if(!draft.picked.includes(a.stoma))openPart(draft.picked[0]||'');
    const w=C.placeOnFile(about(),draft.answers.stoma);if(w)draft.answers.where=w;
  }
  const placeNow=n=>C.placeOnFile(about(),n)||partOf(n).answers.where||'';
  /* A draft being edited belongs to one stoma; any other that is ticked gets a ticket of its own. */
  const ownPart=()=>stomasOf().length?draft.picked.includes(draft.own)?draft.own:draft.picked[0]||'':'';
  const ownTicket=n=>draft.for!=='new'&&(n||'')===ownPart()&&S.episodes.find(e=>e.id===draft.for&&e.status==='draft')||null;
  /* What the part of one stoma still needs (n '': the patient's only one). */
  function partLeft(n){
    const x=partOf(n),f=C.prepareForm({answers:x.answers,flags:x.flags}),level=C.escalationLevel(f.flags),ep=ownTicket(n);
    return {level,empty:!C.CATEGORIES[f.category],fresh:x!==draft&&!draft.rest[n],left:C.formMissing({answers:f.answers,stomaChoices:stomasOf()},level,now())
      .concat(C.formMissingPhotos({answers:f.answers},(ep?ep.photos:[]).concat(x.photos),level).map(t=>'Photograph: '+t))};
  }
  /* In the patient's part: how many stomas, where each one is, and a tick for each that has a problem. */
  function stomasHTML(){
    const all=stomasOf(),who=about();if(!all.length)return '';
    return '<p class="cx-many"><b>'+esc(draft.np?'This patient':who.firstName)+' has '+all.length+' stomas.</b></p>'+
      '<fieldset class="cx-q cx-stomas" data-which-stoma><legend>Which one has a problem?</legend><p class="cx-muted">Tick each one that has a problem. Each has its own questions below.</p><div class="cx-choices cx-charts">'+
      all.map((n,i)=>{const w=placeNow(n);return '<label class="cx-choice"><input type="checkbox" name="which" value="'+esc(n)+'"'+(draft.picked.includes(n)?' checked':'')+'><span class="cx-pic" aria-hidden="true">'+G.place(w)+'</span>'+
        '<span>'+(i+1)+'. '+esc(n)+'</span><small>'+esc(w?C.answerText('where',w):'Where it is: not on file')+'</small></label>';}).join('')+'</div></fieldset>';
  }
  /* The heading of one stoma's part. The one that is open asks where the stoma is when that is not on file. */
  function partHead(n,place){
    const all=stomasOf(),w=placeNow(n),t='<span class="cx-part-n">Stoma '+(all.indexOf(n)+1)+' of '+all.length+'</span> <span>'+esc(n)+(w?' <small>'+esc(C.answerText('where',w))+'</small>':'')+'</span>';
    if(n===draft.answers.stoma)return '<section class="cx-card cx-part is-open"><h2 tabindex="-1">'+t+'</h2>'+(C.placeOnFile(about(),n)?'':place)+'</section>';
    const x=partLeft(n);
    return '<section class="cx-card cx-part"><h2><button type="button" data-act="part" data-stoma="'+esc(n)+'">'+t+' <span class="cx-part-go">'+
      (x.level==='red'?lvl('red')+' urgent':x.fresh?'Not filled in yet':x.left.length?x.left.length+' still missing':'✓ Filled in')+' <span class="cx-btn cx-btn-sm" aria-hidden="true">Open</span></span></button></h2></section>';
  }
  /* The description counts from 50 characters (Q.describe.min). */
  const describeCount=v=>{const n=C.describeLength(v),min=Q.describe.min;return n>=min?'✓ '+n+' characters':'At least '+min+' characters — '+n+' so far';};
  /* The patient's details on top of the form, when the ID card search found nobody. */
  const NP_TIPS={idCard:'',firstName:'',surname:'',address:'House or flat, street and town'};
  function npFields(d){
    const F=C.NEW_PATIENT,f=k=>'<label class="cx-q cx-q-text cx-np-'+k+'"><span>'+esc(F[k].label)+'</span><input name="np-'+k+'" value="'+esc(d[k]||'')+'" maxlength="'+F[k].max+'" required autocomplete="off"'+
      (k==='idCard'?' autocapitalize="characters" spellcheck="false"':' autocapitalize="words"')+(NP_TIPS[k]?' placeholder="'+esc(NP_TIPS[k])+'"':'')+' aria-describedby="np-err-'+k+'"><small class="cx-np-err" id="np-err-'+k+'" hidden></small></label>';
    return '<div class="cx-np">'+['idCard','firstName','surname','address'].map(f).join('')+'</div>'+
      '<fieldset class="cx-q cx-np-stoma"><legend>'+esc(F.stoma.label)+' <span class="cx-opt">tick each one the patient has</span></legend><div class="cx-probs">'+Object.entries(C.STOMA_TYPES).map(([k,t])=>
        '<label class="cx-prob"><input type="checkbox" name="np-stoma" value="'+k+'"'+(String(d.stoma||'').split(',').includes(k)?' checked':'')+' aria-describedby="np-err-stoma"><span><b>'+esc(t.label)+'</b><small>'+esc(t.hint)+'</small></span></label>').join('')+
      '</div><small class="cx-np-err" id="np-err-stoma" hidden></small></fieldset>';
  }
  const readNp=fd=>Object.fromEntries(Object.keys(C.NEW_PATIENT).map(k=>[k,k==='stoma'?fd.getAll('np-stoma').join(','):String(fd.get('np-'+k)||'')]));
  /* Say what is wrong beside each detail, and go to the first one. */
  function markNp(scope,bad){
    let first=null;
    Object.keys(C.NEW_PATIENT).forEach(k=>{
      const els=[...scope.querySelectorAll('[name="np-'+k+'"]')],m=scope.querySelector('#np-err-'+k),t=(bad||{})[k]||'';
      els.forEach(x=>t?x.setAttribute('aria-invalid','true'):x.removeAttribute('aria-invalid'));
      if(m){m.hidden=!t;m.textContent=t;}
      if(t&&!first&&els.length)first=els[0];
    });
    if(first)try{first.focus({preventScroll:true});first.closest('.cx-card,.cx-dlg').scrollIntoView({block:'start'});}catch(x){}
  }
  const step=(n,t,sub)=>'<h2><span class="cx-step" aria-hidden="true">'+n+'</span> <span>'+t+'</span></h2>'+(sub?'<p class="cx-muted cx-step-sub">'+sub+'</p>':'');
  const note=(t,red)=>'<p class="cx-note'+(red?' cx-note-red':'')+'">'+t+'</p>';
  /* One-piece or two-piece, with a drawing of each. */
  const bagKinds=()=>'<fieldset class="cx-q" data-q="system"><legend>'+esc(Q.system.label)+'</legend><div class="cx-bags">'+
    [['one','One-piece','The bag and the sticky part are all one piece. It comes off in one go.'],['two','Two-piece','A flat ring (the flange) stays stuck on the skin; the bag clips or sticks onto it.']].map(([v,t,d])=>
      '<label class="cx-bag"><input type="radio" name="ans-system" value="'+v+'"'+(draft.answers.system===v?' checked':'')+'><span class="cx-bag-pic" aria-hidden="true">'+G.svg(v)+'</span><b>'+t+'</b><small>'+esc(d)+'</small></label>').join('')+'</div></fieldset>';
  const KIND_WORD={one:'One-piece',two:'Two-piece',flange:'Two-piece, the flange',bag:'Two-piece, the bag',extra:'Accessory',dressing:'Dressing'};
  const LIST_GROUPS=[['one','One-piece bags'],['flange','Two-piece: the flange (the part on the skin)'],['bag','Two-piece: the bag'],['extra','Accessories'],['dressing','Dressings']];
  /* Part 2, the appliance: what is on file is stated, the stoma belt too; Change opens it. */
  function applianceHTML(){
    const a=draft.answers,pt=draft.np?null:patient(draft.patientId);
    const file=applFile(),on=C.applianceNames(a.appliance),belt=pt&&C.beltOnFile(pt,a.stoma),day=d=>d?' <span class="cx-muted">('+fmtDay(d)+')</span>':'',kind=n=>KIND_WORD[C.applianceKind(n,file)]||'';
    const beltSays=!pt||pt.onFileError?'':belt?'<b>Yes, on file</b>'+day(belt.on):'None on file';
    if(file.length&&!applOpen()){
      const names=(l,words)=>l.map(x=>'<b>'+esc(x.name)+'</b>'+(words&&kind(x.name)?' · '+esc(kind(x.name).toLowerCase()):'')+day(x.on)).join('<br>'),bags=file.filter(x=>x.part==='bag'),extras=file.filter(x=>x.part!=='bag');
      return step(2,'Appliance','On file for '+esc(pt.firstName)+'. If something else is on, press Change.')+
        '<div class="cx-appl-now">'+(a.system?'<span class="cx-bag-pic" aria-hidden="true">'+G.svg(a.system)+'</span>':'')+'<dl class="cx-facts cx-facts-1">'+
          fact('Bag',bags.length?names(bags,true):'None on file')+(extras.length?fact('Accessories',names(extras)):'')+(beltSays?fact('Stoma belt',beltSays):'')+'</dl></div>'+
        '<p><button type="button" class="cx-btn" data-act="appl-change">Change</button></p>'+(draft.systemFrom==='names'?'':bagKinds());
    }
    const all=file.map(x=>x.name).concat(on.filter(n=>!file.some(x=>x.name===n)));
    return step(2,'Appliance',file.length?'Untick what is not on, and add what you found.':!pt?'This patient is not on your list, so nothing is on file.':pt.onFileError?'What is on file for '+esc(pt.firstName)+' could not be read just now.':'No bag is on file for '+esc(pt.firstName)+'.')+
      '<input type="hidden" name="appl-for" value="'+esc(applKey())+'">'+
      (all.length?'<fieldset class="cx-q cx-q-bare"><legend class="cx-sr">What is on now</legend><div class="cx-probs">'+all.map(n=>{const x=file.find(y=>y.name===n);
        return '<label class="cx-prob"><input type="checkbox" name="appl-on" value="'+esc(n)+'"'+(on.includes(n)?' checked':'')+'><span><b>'+esc(n)+'</b><small>'+[kind(n),x?'on file':'found now'].filter(Boolean).join(' · ').replace(/^./,c=>c.toUpperCase())+'</small></span></label>';}).join('')+'</div></fieldset>':'')+
      (beltSays?'<p class="cx-appl-belt"><b>Stoma belt:</b> '+beltSays.replace(/<\/?b>/g,'').replace('Yes, on','on').replace('None','none')+'</p>':'')+
      '<div class="cx-appl-add"><label class="cx-q cx-q-text"><span>'+(all.length?'Add what you found':esc(Q.appliance.label)+' <span class="cx-opt">if you know the name</span>')+'</span><select name="appl-add"><option value="">Choose from the list…</option><option value="other">Not on the list: type the name</option>'+
        LIST_GROUPS.map(([k,t])=>'<optgroup label="'+t+'">'+C.APPLIANCE_LIST[k].filter(n=>!on.includes(n)).map(n=>'<option value="'+esc(n)+'">'+esc(n)+'</option>').join('')+'</optgroup>').join('')+'</select></label>'+
      (draft.applOther?'<label class="cx-q cx-q-text"><span>Name on the bag or the box</span><input name="appl-other" maxlength="80" autocomplete="off"></label>':'')+'</div>'+
      bagKinds()+(file.length?'<p><button type="button" class="cx-link" data-act="appl-file">Go back to what is on file</button></p>':'');
  }
  function referView(arg){
    const editing=arg&&S.episodes.find(e=>e.id===arg&&e.status==='draft');
    const own=editing&&patient(editing.patientId);
    if(!draft||draft.for!==(arg||'new'))draft=editing
      ?{for:arg,np:editing.newPatient&&C.isCommCare(me)&&C.awaitingCheck(own)?{idCard:own.idCard,firstName:own.firstName,surname:own.surname,address:own.address,stoma:C.stomaKey(own)}:null,patientId:editing.patientId,ccname:editing.commcareOwner||'',answers:{...editing.answers,problems:editing.form===2?(editing.answers.problems||''):(C.FORM_PROBLEMS.includes(editing.category)?editing.category:'')},flags:{...editing.flags},photos:[],picked:[editing.answers.stoma||''],rest:{},own:editing.answers.stoma||''}
      :{for:'new',picked:[],rest:{},own:'',np:view.add!=null?{idCard:view.add}:null,patientId:view.pid||'',ccname:'',answers:{},flags:{},photos:[]};
    fitOutput();fitAppliance();
    const f=C.prepareForm(draft),a=draft.answers,level=C.escalationLevel(f.flags),cc=C.isCommCare(me),mail=mailOK();
    const probs=C.problemsOf({answers:{problems:a.problems||''}}),leaking=f.answers.leaking==='yes';
    const np=draft.np;
    // Patients CommCare look after now (one whose service stopped would not see the ticket).
    const pts=S.patients.filter(p=>p.referral&&C.canSeePatient(me,p)&&(p.referral.status==='published'||p.id===draft.patientId)),pt=patient(draft.patientId);
    const opt2=k=>Q[k].optional&&k!=='wear'?' <span class="cx-opt">optional</span>':'';   // the last step is optional as a whole
    // One question. Where there is a picture of an answer (a colour, a type of stool) it stands above it, large.
    const radios=(k,note,skip,sub,label)=>{
      const q=Q[k],list=Object.entries(q.options).filter(([v])=>!(skip||'').split(' ').includes(v)),pics=list.some(([v])=>G.pic(k,v));
      if((q.old||{})[a[k]])list.unshift([a[k],q.old[a[k]]]);   // a draft from before the chart keeps its answer
      return '<fieldset class="cx-q" data-q="'+k+'"><legend>'+esc(label||q.label)+opt2(k)+'</legend>'+(sub||'')+'<div class="cx-choices'+(pics?' cx-charts':'')+'">'+
        list.map(([v,l])=>'<label class="cx-choice"><input type="radio" name="ans-'+k+'" value="'+esc(v)+'"'+(a[k]===v?' checked':'')+'>'+(pics?'<span class="cx-pic" aria-hidden="true">'+G.pic(k,v)+'</span>':'')+
          '<span>'+esc(l)+'</span>'+((q.words||{})[v]?'<small>'+esc(q.words[v])+'</small>':'')+'</label>').join('')+
        '</div>'+(note||'')+'</fieldset>';};
    let h='<div class="cx-head"><h1>'+(editing?'Edit referral '+esc(editing.ref):'New referral')+'</h1>'+
      '<p class="cx-muted">'+(mail?'One page in plain words. Fill it in from the CommCare nurse’s email and name them — the ticket shows it came from them.'
        :'One page in plain words, filled in by the CommCare (home care) nurse from what the Healthmark nurse reports — the same form as the Power App. Messages always go Stoma Care ↔ CommCare ↔ Healthmark.')+'</p></div>'+
      '<form data-form="refer" class="cx-refer" novalidate>';
    const many=stomasOf().length>0,ask=many&&!a.stoma,mine=ownTicket(a.stoma);
    // 1. Patient — or, for somebody not on the list, their details to fill in.
    if(np)h+='<section class="cx-card cx-newpt">'+step(1,'Patient’s details','This patient is not on your list. Fill in all five; the Stoma Care Team check them when the ticket arrives.')+
      npFields(np)+'<p class="cx-note" data-np-note role="status" hidden></p>'+
      '<p class="cx-warn">Demo: use made-up details. A number that ends in D (0000120D) is kept with the demo; any other stays in this tab only and is not saved.</p>'+
      (editing?'':'<p><button type="button" class="cx-link" data-act="open-ticket">Search for another number</button></p>')+stomasHTML()+'</section>';
    else{h+='<section class="cx-card">'+step(1,'Patient')+(cc&&pt
      ?'<p class="cx-chosen"><b>'+esc(pt.firstName+' '+pt.surname)+'</b> <span class="cx-id">'+esc(pt.idCard)+'</span>'+(editing?'':' <button type="button" class="cx-link" data-act="open-ticket">Change patient</button>')+'</p>'
      :'<div class="cx-form cx-form-1"><label>Patient<select name="patientId"'+(editing?' disabled':'')+'><option value="">Choose…</option>'+
      pts.map(p=>'<option value="'+esc(p.id)+'"'+(p.id===draft.patientId?' selected':'')+'>'+esc(p.firstName+' '+p.surname+' · '+p.idCard)+'</option>').join('')+'</select></label>'+(mail?ccNameField(draft.ccname):'')+'</div>'+
      (pts.length?'':'<p class="cx-note">No patient is referred to CommCare yet. Find the patient under <button type="button" class="cx-link" data-go2="pts">Patients</button>, open them and press <b>Refer to CommCare…</b> first.</p>'));
    if(pt){
      const open=visibleEps({}).filter(e=>e.patientId===pt.id&&e.status!=='resolved'&&e.id!==draft.for);
      h+=(many?'':'<p class="cx-muted cx-small">'+((pt.stomas||[]).length?stomaWords(pt):'Stoma')+'</p>')+
        (open.length?'<div class="cx-note">Open ticket'+(open.length===1?'':'s')+' for this patient: '+open.map(e=>'<button type="button" class="cx-link" data-ep="'+esc(e.id)+'">'+esc(e.ref)+' — '+esc(C.issueText(e))+'</button>').join(', ')+
          '. If it is the same problem, add to that ticket instead.</div>':'');
      h+=stomasHTML();
    }
    h+='</section>';}
    // The rest is about one stoma: it opens once the patient (or the type of stoma) is chosen, and the stoma ticked.
    const waitFor=np&&!np.stoma?'Choose the type of stoma first.':!np&&!pt?'Choose the patient first.':ask?'Tick the stoma that has a problem first.':'',top=h;h='';
    if(waitFor)h+='<section class="cx-card cx-wait" data-wait><p><b>'+waitFor+'</b> These open here:</p><ol>'+['Appliance','Stoma assessment','Stoma output: stool (colostomy or ileostomy) or urine (urostomy)',
      'What else has been noticed?','Check these first',Q.describe.label,'Photographs','Anything else?'].map((t,i)=>'<li><span class="cx-step" aria-hidden="true">'+(i+2)+'</span> '+esc(t)+'</li>').join('')+'</ol></section>';
    else{
    // 2. The appliance on file, and what the nurse found if something else is on.
    h+='<section class="cx-card cx-appl">'+applianceHTML()+'</section>';
    // 3. The stoma assessment, on every ticket: the colour. An aubergine (or darker) stoma is urgent, and so is
    // heavy bleeding (part 5). A dusky one is not a problem by itself (Jason, 24 Dec 2026).
    const help='get urgent medical help now — do not wait for a reply here.',red=on=>on?'<div class="cx-alert cx-alert-red" role="alert"><strong>Urgent:</strong> '+help+' Saving sends this ticket to the Stoma Care Team straight away; '+(np?'besides the patient’s details above, ':'')+'nothing else on this form is required.</div>':'';
    h+='<section class="cx-card">'+step(3,'Stoma assessment','Every time: the colour of the stoma.')+radios('colourNow',red(f.flags.ischaemia))+'</section>';
    // 4. The output (effluent), on every ticket: the stool chart for a colostomy or ileostomy, the urine chart for a urostomy.
    const kind=outputOf(),tummy=note('If there is also tummy pain, swelling or vomiting, '+help,true);
    const stoolNote={none:note('Gas is output too: if there is gas in the bag, choose “Only gas”.')+tummy,gas:note('Gas is output too: let it out before the bag fills up.')+tummy,
      t7:note('If the patient is also dizzy or passing very little urine, '+help,true)};stoolNote.watery=stoolNote.t7;
    if(kind==='mucus')stoolNote.none=note('Nothing, or only mucus, is normal for a mucus fistula.');
    const urineNote={none:tummy,dark:note('Dark urine often means that the patient needs to drink more.'),mucus:note('Some mucus is normal with a urostomy.'),
      cloudy:note('Cloudy urine with a bad smell, fever or pain can be an infection: send the ticket.'),blood:note('If there is a lot of blood, or clots, '+help,true)};
    h+='<section class="cx-card">'+step(4,'Stoma output','Every time: '+(kind==='urine'?'the urine.':kind==='stool'?'the stool.':'what comes out.'))+
      (kind==='urine'?'':radios('outputType',stoolNote[a.outputType]||'',kind==='mucus'?'urine':kind==='stool'?'urine mucus':'mucus','<p class="cx-muted cx-small">Types 1 to 7 are those of the Bristol stool chart.</p>',kind==='stool'?'What does the stool look like?':''))+
      (a.outputType==='urine'?radios('urineLook',urineNote[a.urineLook]||''):'')+(C.asksAmount(a)?radios('outputAmount'):'')+'</section>';
    // 5. What else the nurse sees, in plain words. A change of colour or output is known from parts 3 and 4.
    const found=C.assessed(a).map(k=>C.CATEGORIES[k].plain);
    h+='<section class="cx-card">'+step(5,'What else has been noticed?','Tick all that apply.')+
      '<fieldset class="cx-q cx-q-bare"><legend class="cx-sr">What else has been noticed?</legend><div class="cx-probs">'+C.FORM_TICKS.map(k=>{const c=C.CATEGORIES[k];
        return '<label class="cx-prob"><input type="checkbox" name="prob-'+k+'"'+(probs.includes(k)?' checked':'')+'><span><b>'+esc(c.plain)+'</b><small>'+esc(c.hint)+'</small></span></label>';}).join('')+'</div></fieldset>'+
      (found.length?'<p class="cx-note" data-found>From the answers above: <b>'+esc(found.join(', '))+'</b>.</p>':'')+
      (probs.includes('leakage')?'':radios('leaking'))+(leaking?radios('leakFreq'):'')+
      (probs.includes('skin')?radios('skinLook'):'')+
      (probs.includes('bleeding')?radios('bleedAmount',red(f.flags.bleeding)):'')+'</section>';
    // 6. Four things to check before sending. When one is not right the form says what to do, and
    // an easy problem (a leak or red skin with a cause that is plain to see) needs no ticket.
    const who=about(),wrong=C.checksWrong(f.answers,who),belt=pt&&C.beltOnFile(pt,a.stoma);
    h+='<section class="cx-card cx-first4">'+step(6,'Check these first','Leaks and sore skin often start with one of these.')+'<div class="cx-four">'+
      C.checksFor(f.answers).map(k=>radios(k,wrong.includes(k)?'<p class="cx-tip4"><span aria-hidden="true">💡</span> <span>'+esc(C.checkTip(k,f.answers,who))+'</span></p>':'','',
        k==='belt'&&pt&&(belt||!pt.onFileError)?'<p class="cx-muted cx-small">'+(belt?'A':'No')+' stoma belt is on file for '+esc(pt.firstName)+(belt&&belt.on?' ('+fmtDay(belt.on)+')':'')+'.</p>':'')).join('')+'</div><div data-fix aria-live="polite">'+fixHTML()+'</div></section>';
    // 7. In the nurse's own words
    h+='<section class="cx-card">'+step(7,esc(Q.describe.label),'From here on, only to send a ticket.')+
      '<label class="cx-q cx-q-text cx-q-bare"><span class="cx-sr">'+esc(Q.describe.label)+'</span><textarea name="ans-describe" rows="3" required minlength="'+Q.describe.min+'" aria-describedby="cx-describe-count">'+esc(a.describe||'')+'</textarea><small class="cx-chars" id="cx-describe-count">'+describeCount(a.describe)+'</small></label>'+
      '<label class="cx-q cx-q-text cx-q-short"><span>'+esc(Q.noticed.label)+'</span><input type="date" name="ans-noticed" value="'+esc(a.noticed||'')+'" max="'+todayInput()+'"></label></section>';
    // 8. Photographs: two needed, each with a faint outline to copy; more if they help.
    const slots=C.formPhotoSlots({answers:f.answers});
    h+='<section class="cx-card">'+step(8,'Photographs','Two are needed every time. Take each one to match the faint outline.')+
      '<p class="cx-warn">Prototype: use test images only — never a real patient photograph.</p>'+
      '<ul class="cx-tips"><li>Good light, no flash glare.</li><li>Only the tummy — never the face.</li><li>Hold the phone straight on, close enough to fill the outline.</li></ul>'+
      (cc?'':'<p class="cx-muted cx-small">Photographs added here are shared with CommCare.</p>')+
      '<div class="cx-slots">'+slots.map((k,n)=>slotHTML(n+1,k,mine)).join('')+'</div>';
    const extras=draft.photos.map((p,i)=>[p,i]).filter(([p])=>!slots.includes(p.category));
    const xk=EXTRA_KINDS.includes(draft.extraKind)?draft.extraKind:'skin';
    h+='<h3>More photographs <span class="cx-opt">optional</span></h3>'+
      (extras.length?'<ul class="cx-attached">'+extras.map(([ph,i])=>'<li><img src="'+esc(ph.src)+'" alt="'+esc(C.PHOTO_TYPES[ph.category])+'"><span><b>'+esc(C.PHOTO_TYPES[ph.category])+'</b>'+
        '<label>Taken<input type="datetime-local" name="ph-taken-'+i+'" value="'+localInput(ph.takenAt)+'" max="'+localInput(now())+'"></label>'+
        '<label>Note<input name="ph-desc-'+i+'" value="'+esc(ph.description||'')+'"></label></span>'+
        '<button type="button" class="cx-link" data-act="detach-photo" data-i="'+i+'">Remove</button></li>').join('')+'</ul>':'')+
      '<div class="cx-addmore"><div class="cx-guide cx-guide-mini" data-guide-mini>'+G.svg(xk)+'</div><div class="cx-addmore-body">'+
        '<label>What it shows<select name="ph-extra-kind">'+EXTRA_KINDS.map(k=>'<option value="'+k+'"'+(k===xk?' selected':'')+'>'+esc(C.PHOTO_TYPES[k])+'</option>').join('')+'</select></label>'+
        '<p class="cx-tip" data-tip-mini>'+esc(G.tip(xk))+'</p>'+
        '<label class="cx-btn cx-file">＋ Add this photograph<input type="file" accept="image/*" data-slot="+extra" class="cx-file-input"></label></div></div>'+
      '<p class="cx-attach-err" role="alert" hidden></p></section>';
    // 9. Anything else (optional)
    h+='<section class="cx-card">'+step(9,'Anything else?','Optional.')+
      '<label class="cx-q cx-q-text cx-q-short"><span>'+esc(Q.outputTimes.label)+'</span><input type="number" name="ans-outputTimes" min="0" max="50" inputmode="numeric" value="'+esc(a.outputTimes||'')+'"></label>'+
      radios('wear')+
      '<label class="cx-q cx-q-text"><span>'+esc(Q.tried.label)+'</span><textarea name="ans-tried" rows="2">'+esc(a.tried||'')+'</textarea></label>'+
      '<label class="cx-q cx-q-text"><span>'+esc(Q.ask.label)+'</span><textarea name="ans-ask" rows="2">'+esc(a.ask||'')+'</textarea></label>'+
      '<fieldset class="cx-q"><legend>Also tick if:</legend><div class="cx-checks">'+Object.entries(C.PLAIN_AMBER).map(([k,l])=>'<label class="cx-check"><input type="checkbox" name="flag-'+k+'"'+(draft.flags[k]?' checked':'')+'> '+esc(l)+'</label>').join('')+'</div></fieldset></section>';
    }
    // Two or three stomas: the part of each one that is ticked, in order; the open one with its questions.
    h=top+(many&&!ask?draft.picked.map(n=>partHead(n,radios('where'))+(n===a.stoma?h:'')).join(''):h);
    // Send
    if(np||(pt&&!ask))h+='<section class="cx-card cx-send"><div data-left>'+leftHTML()+'</div>'+
      '<p class="cx-small">'+(draft.picked.length>1?'Proposed levels':'Proposed level: '+lvl(level)+' '+esc(C.LEVELS[level].label))+' <span class="cx-muted">(decision support — subject to governance approval)</span></p>'+
      '<p class="cx-err" hidden></p><div class="cx-row"><button class="cx-btn cx-btn-primary" name="go" value="save">'+(editing?'Update draft':'Save draft')+'</button>'+
      (mail?'<button class="cx-btn" name="go" value="submit">Save and submit</button>':me.role==='cc_charge'?'<button class="cx-btn" name="go" value="submit">Save and submit to the Stoma Care Team</button>':cc?'<span class="cx-muted">Your charge nurse submits the referral.</span>':'')+'</div></section>';
    return h+'</form>';
  }
  /* Under the four checks: what they say together, and the button that closes an easy problem. */
  function fixHTML(){
    const p=about();if(!p||(!draft.np&&!draft.patientId))return '';
    const x=C.easyFix(S,p,{answers:draft.answers,flags:draft.flags,id:(ownTicket(draft.answers.stoma)||{}).id},now()),own=C.isCommCare(me)||mailOK();
    const link=ref=>{const e=S.episodes.find(y=>y.ref===ref);return e?'<button type="button" class="cx-link" data-ep="'+esc(e.id)+'">'+esc(ref)+'</button>':esc(ref);};
    if(x.state==='offer')return '<div class="cx-fix is-easy"><p><b>This looks easy to fix: '+esc(x.causes)+'.</b></p>'+(own
      ?'<p>Do it now, or ask the nurse who is with the patient to do it. When it is done, press Fixed: nothing is sent to the Stoma Care Team.</p><p><button class="cx-btn cx-btn-primary" name="go" value="fixed">✓ Fixed — no ticket needed</button></p><p class="cx-muted cx-small">If it is not better at the next visit, open a ticket.</p>'
      :'<p>CommCare can put it right themselves, without a ticket.</p>')+'</div>';
    if(x.state==='send')return '<div class="cx-fix"><p><b>Put this right now ('+esc(x.causes)+')'+(x.dup?'.</b> ':' and send the ticket as well.</b> ')+(x.dup?esc(x.why).replace(esc(x.dup),link(x.dup)):x.back?esc(x.why).replace(' and it is back',' ('+link(x.back)+') and it is back'):esc(x.why))+'</p></div>';
    if(x.state==='wait')return '<div class="cx-fix"><p><b>This may be easy to fix.</b> Answer first, above: '+esc(x.missing.join(', '))+'.</p></div>';
    return x.state==='right'?'<div class="cx-fix is-right"><p><b>✓ The basics are right.</b> Carry on with the ticket.</p></div>':'';
  }
  /* What still has to be filled in, above the buttons: for each stoma that is ticked. */
  function leftHTML(){
    const who=draft.np?Object.keys(C.newPatientProblems(draft.np)).map(k=>'Patient: '+C.NEW_PATIENT[k].label):[];
    const list=(l,t,k)=>'<details class="cx-missing" data-for="'+esc(k)+'"><summary>'+t+'</summary><ul>'+l.map(x=>'<li>'+esc(x)+'</li>').join('')+'</ul></details>';
    if(draft.picked.length>1)return '<p><b>One ticket for each stoma: '+draft.picked.length+' tickets.</b></p>'+(who.length?list(who,'<b>The patient’s details</b> are needed before you save','who'):'')+
      draft.picked.map(n=>{const x=partLeft(n),b='<b>'+esc(n)+'</b> '+lvl(x.level)+' ';return x.level==='red'?'<p class="cx-ok">'+b+'sent straight away when you save.</p>':x.fresh?'<p class="cx-warn">'+b+'not filled in yet.</p>':x.left.length?list(x.left,b+x.left.length+' still missing',n):'<p class="cx-ok">'+b+'✓ everything is filled in.</p>';}).join('');
    const x=partLeft(draft.answers.stoma||'');
    if(x.level==='red')return who.length?'<p class="cx-warn">The patient’s details at the top are needed before you save.</p>':'';
    const left=who.concat(x.left);
    return left.length?list(left,'<b>'+left.length+' still missing</b> — '+(who.length?'fill in the patient’s details to save a draft; the rest can wait.':'you can save a draft and finish it later.'),''):'<p class="cx-ok">✓ Everything the referral needs is filled in.</p>';
  }
  /* One required photograph: the faint outline until a picture is added, then the
     picture with its time (check it) and Change / Remove. */
  function slotHTML(n,k,editing){
    const title=k==='fitted'?'New bag on, showing the cut hole':C.PHOTO_TYPES[k];
    if(k==='fitted')return '<div class="cx-slot is-wait"><div class="cx-guide">'+G.svg('fitted')+'</div><div class="cx-slot-body"><b>'+n+'. '+esc(title)+'</b><span class="cx-tip">'+esc(G.tip('fitted'))+'</span></div></div>';
    const i=draft.photos.findIndex(p=>p.category===k),ph=i>=0?draft.photos[i]:null;
    const prev=editing&&editing.photos.filter(p=>p.category===k).slice(-1)[0];
    if(ph)return '<div class="cx-slot is-filled" data-slot-kind="'+k+'"><img src="'+esc(ph.src)+'" alt="'+esc(title)+'"><div class="cx-slot-body"><b>'+n+'. '+esc(title)+'</b>'+
      '<label>Taken — check this is right<input type="datetime-local" name="ph-taken-'+i+'" value="'+localInput(ph.takenAt)+'" max="'+localInput(now())+'"></label>'+
      '<div class="cx-row"><label class="cx-btn cx-btn-sm cx-file">Change<input type="file" accept="image/*" data-slot="'+k+'" class="cx-file-input"></label>'+
      '<button type="button" class="cx-link" data-act="detach-photo" data-i="'+i+'">Remove</button></div></div></div>';
    return '<label class="cx-slot is-empty" data-slot-kind="'+k+'"><span class="cx-guide">'+G.svg(k)+'</span><span class="cx-slot-body"><b>'+n+'. '+esc(title)+'</b>'+
      '<span class="cx-tip">'+esc(G.tip(k))+'</span>'+(prev?'<span class="cx-muted cx-small">Already on the ticket ('+fmtShort(prev.takenAt)+'). Add one only if it has changed.</span>':'')+
      '<span class="cx-btn cx-btn-primary cx-btn-sm cx-slot-add" aria-hidden="true">＋ Add photo</span></span>'+
      '<input type="file" accept="image/*" data-slot="'+k+'" class="cx-file-input" aria-label="Add photo: '+esc(title)+'"></label>';
  }
  /* Something has been filled in about this patient (what comes from their file does not count). */
  const filledIn=()=>!!draft&&(['firstName','surname','address'].some(k=>String((draft.np||{})[k]||'').trim())||[draft,...Object.values(draft.rest)].some(x=>x.photos.length||x.applOpen||Object.values(x.flags).some(Boolean)||
    Object.entries(x.answers).some(([k,v])=>!/^(stoma|where|appliance|applianceFile|system)$/.test(k)&&!(k==='outputType'&&v==='urine')&&String(v||'').trim())));
  /* What was filled in about one patient is never kept for another: asked about, then cleared. */
  function changePatient(){
    const p=draft&&!draft.np&&patient(draft.patientId);
    return !filledIn()||confirm('Change the patient?\n\nWhat you filled in'+(p?' about '+nameOf(p):'')+' will be cleared.');
  }
  function readDraft(form){
    const fd=new FormData(form),a=draft.answers,ps=form.querySelector('[name=patientId]'),pid=fd.get('patientId')||'',moved=!!ps&&!ps.disabled&&pid!==draft.patientId;
    if(moved){draft.patientId=pid;draft.picked=[];draft.rest={};setPart(newPart(''));}   // another patient: nothing is carried over (changePatient asks first)
    if(fd.get('ccname')!=null)draft.ccname=String(fd.get('ccname'));
    if(draft.np)draft.np=readNp(fd);
    // Parts 2 to 9, those of the stoma that is open. They are not on the page before one is chosen.
    if(!moved&&form.querySelector('[name^="prob-"]')){
      a.problems=C.FORM_TICKS.filter(k=>fd.get('prob-'+k)).join(',');
      draft.flags={};Object.keys(C.PLAIN_AMBER).forEach(k=>{if(fd.get('flag-'+k))draft.flags[k]=true;});
      const sysWas=a.system;
      C.FORM_ORDER.forEach(k=>{if(k==='problems')return;const v=fd.get('ans-'+k);if(v!=null)a[k]=String(v);});
      if(fd.get('appl-for')&&fd.get('appl-for')===applKey()){
        const file=applFile(),add=String(fd.get('appl-add')||''),typed=String(fd.get('appl-other')||'').trim();
        let on=fd.getAll('appl-on').map(String);
        if(add==='other')draft.applOther=true;else if(add)on=C.addAppliance(on,add,file);
        if(typed){on.push(typed);draft.applOther=false;}
        a.appliance=C.applianceText(on);
      }
      if(a.system!==sysWas){a.appliance=C.applianceText(C.fitsSystem(C.applianceNames(a.appliance),a.system,applFile()));delete draft.systemFrom;}   // the nurse chose the drawing
      draft.photos.forEach((p,i)=>{const t=fromInput(fd.get('ph-taken-'+i));if(t)p.takenAt=t;const d=fd.get('ph-desc-'+i);if(d!=null)p.description=String(d).trim();});
      const xk=fd.get('ph-extra-kind');if(xk)draft.extraKind=xk;
      fitAppliance();
    }
    if(!moved&&form.querySelector('[name=which]'))draft.picked=fd.getAll('which').map(String);
    fitOutput();fitAppliance();
  }
  /* A picture chosen for a slot (or as an extra) waits in the draft until it is saved.
     Its time comes from the file when that is in the past; the nurse checks it. */
  async function slotPhoto(input){
    const form=input.form,errP=form.querySelector('.cx-attach-err');readDraft(form);
    const file=input.files&&input.files[0],photos=draft.photos;if(!file)return;   // photos: of the stoma that is open now
    const extra=input.dataset.slot==='+extra',kind=extra?(EXTRA_KINDS.includes(draft.extraKind)?draft.extraKind:'skin'):input.dataset.slot;
    let src;try{src=await shrink(file);}catch(x){errP.hidden=false;errP.textContent=x.message;return;}
    const t=file.lastModified&&file.lastModified<=now()?file.lastModified:now();
    const ph={category:kind,takenAt:t,description:'',src},i=extra?-1:photos.findIndex(p=>p.category===kind);
    if(i>=0)photos[i]=ph;else photos.push(ph);
    render();
    const el=$('cx-main').querySelector(extra?'.cx-attached li:last-child input':'[data-slot-kind="'+kind+'"] input[type=datetime-local]');
    if(el)try{el.focus({preventScroll:true});}catch(x){}
    say(C.PHOTO_TYPES[kind]+' added — check the time it was taken.');
  }
  // After a re-render, put the keyboard back where it was.
  function refocus(t){
    const all=[...$('cx-main').querySelectorAll('[name="'+t.name+'"]')];
    const el=t.type==='radio'||/^(appl-on|which|np-stoma)$/.test(t.name)?all.find(x=>x.value===t.value)||$('cx-main').querySelector('[name="appl-add"]'):t.value==='other'&&$('cx-main').querySelector('[name="appl-other"]')||all[0];
    if(el)try{el.focus({preventScroll:true});}catch(x){}
  }

  /* ── audit ──────────────────────────────────────────────────────────── */
  function auditView(){
    const m=C.measures(S),mins=v=>v==null?'—':v<120?v+' min':(v/60).toFixed(1)+' h';
    return '<div class="cx-head"><h1>Audit</h1></div><p class="cx-warn">Calculated from the recorded entries — these are not validated clinical statistics. Definitions: time from submission to the first specialist instruction; from that instruction to the recorded intervention; from submission to resolution; from the first photograph to submission. A complete referral has every required detail answered and, on the plain-words form, both photographs.</p>'+
      '<dl class="cx-stats">'+[['Tickets (excluding drafts)',m.episodes],['Median referral → advice',mins(m.medianReferralToAdviceMin)],['Median advice → implementation',mins(m.medianAdviceToImplementationMin)],
        ['Median to resolution',mins(m.medianToResolutionMin)],['Median photo → referral',mins(m.medianPhotoToReferralMin)],['Reopened',m.reopened],['Complete referrals',m.completeReferrals],['Fixed by CommCare, nothing sent',m.fixedByCommCare]].map(([l,v])=>'<div><dt>'+esc(l)+'</dt><dd>'+esc(v)+'</dd></div>').join('')+'</dl>'+
      '<h2>Audit trail</h2><div class="cx-scroll"><table class="cx-table"><thead><tr><th>When</th><th>Who</th><th>Role</th><th>Action</th><th>Record</th><th>Detail</th></tr></thead><tbody>'+
      S.audit.slice().reverse().slice(0,300).map(a=>'<tr><td>'+fmt(a.at)+'</td><td>'+esc(a.byName)+loggedBy(a.relayedByName,a.via)+'</td><td>'+esc((C.ROLES[a.role]||{}).label||a.role)+'</td><td>'+esc(a.action)+'</td><td>'+esc(a.target)+'</td><td>'+esc(a.detail)+'</td></tr>').join('')+'</tbody></table></div>';
  }

  /* ── clinical test script (Phase 2) ─────────────────────────────────
     Results are kept apart from the demo records, so Reset demo data keeps them. */
  const UAT_KEY=()=>'scc-uat-v1:'+(account&&account.id);
  function uatLoad(){try{const v=JSON.parse(localStorage.getItem(UAT_KEY())||'null');if(v&&v.results)return v;}catch(e){}return {tester:'',results:{}};}
  function uatSave(u){try{localStorage.setItem(UAT_KEY(),JSON.stringify(u));}catch(e){say('Could not save the test results in this browser.');}}
  const RESULT={pass:'Pass',fail:'Fail',skip:'Not tried'};
  function uatCounts(u){const c={pass:0,fail:0,skip:0};D.TEST_SCRIPT.forEach(t=>c[(u.results[t.n]||{}).result||'skip']++);return c;}
  function uatView(){
    const u=uatLoad(),c=uatCounts(u);
    return '<div class="cx-head"><h1>Clinical test script</h1></div><p class="cx-muted">Press <b>Reset demo data</b> before starting. Work through each scenario in the view shown — <b>Stoma Care Team</b> or <b>CommCare</b> — and record what happened; comments on wording and layout help too. Results stay in this browser until you clear them.</p>'+
      '<form data-form="uat-tester" class="cx-search"><label>Tester <input name="tester" value="'+esc(u.tester)+'" autocomplete="off"></label><button class="cx-btn">Save name</button></form>'+
      '<p class="cx-uat-sum" aria-live="polite"><span class="cx-st cx-st-green">Pass '+c.pass+'</span> <span class="cx-st cx-st-red">Fail '+c.fail+'</span> <span class="cx-st cx-st-grey">Not tried '+c.skip+'</span></p>'+
      '<ol class="cx-uat">'+D.TEST_SCRIPT.map(t=>{const r=u.results[t.n]||{},who=USERS.find(x=>x.id===t.as);
        return '<li class="cx-card cx-uat-item'+(r.result?' is-'+r.result:'')+'" data-uat="'+t.n+'"><h2>Scenario '+t.n+'</h2>'+
          '<p><b>View:</b> '+(who?esc(viewLabel(who))+(me.id===who.id?' <span class="cx-ok">(current)</span>':' <button type="button" class="cx-btn cx-btn-sm" data-act="uat-as" data-id="'+esc(who.id)+'">Switch to this view</button>'):'either view')+'</p>'+
          '<p><b>Steps:</b> '+esc(t.steps)+'</p><p><b>Expected:</b> '+esc(t.expect)+'</p>'+
          '<form data-form="uat" data-n="'+t.n+'" class="cx-form"><fieldset class="cx-wide cx-row"><legend>Result</legend>'+Object.entries(RESULT).map(([k,l])=>
            '<label class="cx-check"><input type="radio" name="result" value="'+k+'"'+((r.result||'skip')===k?' checked':'')+'> '+l+'</label>').join('')+'</fieldset>'+
          '<label class="cx-wide">What happened / comments<textarea name="comment" rows="2">'+esc(r.comment||'')+'</textarea></label>'+
          '<button class="cx-btn">Save result</button>'+(r.at?' <span class="cx-muted">Saved '+fmt(r.at)+'</span>':'')+'</form></li>';}).join('')+'</ol>'+
      '<div class="cx-row"><button type="button" class="cx-btn cx-btn-primary" data-act="uat-copy">Copy results</button><button type="button" class="cx-btn" data-act="uat-csv">Download results (CSV)</button><button type="button" class="cx-btn" data-act="uat-clear">Clear results</button></div>';
  }
  function uatText(){
    const u=uatLoad(),c=uatCounts(u);
    return ['Stoma Care Connect — clinical test results (fictional records)','Tester: '+(u.tester||'—')+' · '+fmt(now()),'Pass '+c.pass+' · Fail '+c.fail+' · Not tried '+c.skip,'']
      .concat(D.TEST_SCRIPT.map(t=>{const r=u.results[t.n]||{};return t.n+'. '+RESULT[r.result||'skip']+' — '+t.steps+(r.comment?'\n   Comment: '+r.comment:'');})).join('\n');
  }
  function uatCSV(){
    const u=uatLoad(),q=v=>'"'+String(v==null?'':v).replace(/"/g,'""')+'"';
    return ['Scenario,View,Steps,Expected,Result,Comment,Saved,Tester'].concat(D.TEST_SCRIPT.map(t=>{const r=u.results[t.n]||{},who=USERS.find(x=>x.id===t.as);
      return [t.n,who?viewLabel(who):'Either',t.steps,t.expect,RESULT[r.result||'skip'],r.comment||'',r.at?new Date(r.at).toISOString():'',u.tester].map(q).join(',');})).join('\r\n');
  }

  /* ── members & rollout (live, Jason only; the database enforces it too) ── */
  function adminView(){
    if(MODE!=='live'||!LIVEME||!LIVEME.is_owner)return '<p>Not available.</p>';
    const R={owner:['Only me','Nobody else can open live records.'],pilot:['Pilot','Members ticked “Pilot” can use live records.'],all:['All members','Every active member can use live records.']};
    return '<div class="cx-head"><h1>Members &amp; rollout</h1></div>'+
      '<section class="cx-card"><h2>Who can use live records</h2><form data-form="rollout" class="cx-form">'+Object.entries(R).map(([k,[l,d]])=>
        '<label class="cx-check cx-wide"><input type="radio" name="rollout" value="'+k+'"'+(LIVEME.rollout===k?' checked':'')+'> <b>'+esc(l)+'</b> — '+esc(d)+'</label>').join('')+
      '<button class="cx-btn cx-btn-primary">Save rollout</button></form>'+
      '<p class="cx-muted">CommCare nurses are not members here: they will use the Power App on Dataverse (docs/connect/commcare-power-app.md). Until then, put what they email on the record yourself: <b>＋ New referral</b> asks who emailed, a ticket’s reply box has <b>As → From a CommCare email</b>, and the patient’s page has <b>✉️</b> buttons.</p></section>'+
      '<section class="cx-card"><h2>Members</h2><div class="cx-scroll"><table class="cx-table"><thead><tr><th>Name</th><th>Role</th><th>Pilot</th><th>Active</th></tr></thead><tbody>'+
      USERS.map(u=>'<tr><td>'+esc(u.name)+(u.id===account.id?' (you)':'')+'</td><td>'+esc((C.ROLES[u.role]||{}).label||u.role)+'</td>'+
        '<td>'+(u.id===account.id?'—':'<button type="button" class="cx-btn cx-btn-sm" data-act="mem-pilot" data-id="'+esc(u.id)+'">'+(u.pilot?'✓ Pilot':'Not pilot')+'</button>')+'</td>'+
        '<td>'+(u.id===account.id?'—':'<button type="button" class="cx-btn cx-btn-sm" data-act="mem-active" data-id="'+esc(u.id)+'">'+(u.active?'Active':'Removed')+'</button>')+'</td></tr>').join('')+'</tbody></table></div>'+
      '<details><summary>Add or update a member</summary><form data-form="member" class="cx-form">'+
      '<label>Stoma Roster sign-in email<input name="email" type="email" required autocomplete="off"></label><label>Name shown in Connect<input name="name" required maxlength="120"></label>'+
      '<label>Role<select name="role"><option value="stoma_nurse">Stoma Care Specialist Nurse</option><option value="stoma_admin">Stoma Care Administrator</option><option value="auditor">Read-only auditor</option></select></label>'+
      '<label class="cx-check"><input type="checkbox" name="pilot" checked> Pilot</label><p class="cx-err" hidden></p><button class="cx-btn cx-btn-primary">Save member</button></form></details></section>'+
      '<section class="cx-card"><h2>Move to Dataverse</h2><p>Downloads every live Connect record with the same IDs and <code>stoma_</code> column names, for the Power Platform team. The download is logged.</p>'+
      '<button type="button" class="cx-btn" data-act="dv-export">Download Dataverse export</button></section>';
  }

  /* ── dialogs ────────────────────────────────────────────────────────── */
  function dialog(title,body,onOk,okLabel){
    const d=$('cx-dialog');
    d.innerHTML='<form method="dialog" class="cx-dlg"><h2 id="cx-dialog-h">'+esc(title)+'</h2><div class="cx-dlg-body">'+body+'</div><p class="cx-err" hidden></p><div class="cx-row">'+
      (onOk?'<button type="submit" value="ok" class="cx-btn cx-btn-primary">'+esc(okLabel||'Save')+'</button>':'')+'<button type="button" class="cx-btn" data-close>'+(onOk?'Cancel':'Close')+'</button></div></form>';
    d.onclick=null;d.onchange=null;
    d.querySelector('[data-close]').onclick=()=>d.close();
    d.querySelector('form').onsubmit=e=>{
      if(!onOk)return;e.preventDefault();
      try{onOk(new FormData(e.target));d.close();save();render();}catch(x){showErr(d,x);if(x&&x.fields)markNp(d,x.fields);}
    };
    d.showModal();
  }
  function showErr(scope,x){const p=scope.querySelector('.cx-err');if(p){p.hidden=false;p.textContent=x&&x.message||String(x);}if(!x||!x.clinical)console.warn(x);}
  function statusDialog(to){
    const ep=S.episodes.find(e=>e.id===view.arg);
    const needReassess=to==='advice_issued'||to==='monitoring',resolved=to==='resolved';
    dialog('Move '+ep.ref+' to '+C.STATUSES[to].label,
      '<p>'+chip(ep.status)+' → '+chip(to)+'</p><p class="cx-muted">'+esc(C.STATUSES[to].meaning)+'</p>'+
      '<label>Reason<textarea name="reason" rows="2" required></textarea></label>'+
      (resolved?'':'<label>Next required action<input name="nextAction" required></label><label>Who is responsible<input name="nextOwner" required value="'+esc(C.isStoma(me)?(to==='awaiting_info'||to==='advice_issued'?'CommCare '+(patient(ep.patientId).service||''):'Stoma Care Team'):'Stoma Care Team')+'"></label>')+
      (needReassess?'<label>Reassess by<input type="datetime-local" name="reassessAt" required min="'+localInput(now())+'"></label>':''),
      fd=>{C.setStatus(S,me,ep,to,{reason:fd.get('reason'),nextAction:fd.get('nextAction'),nextOwner:fd.get('nextOwner'),reassessAt:fromInput(fd.get('reassessAt'))},now());say(ep.ref+' is now '+C.STATUSES[to].label+'.');},'Change status');
  }

  /* ── events ─────────────────────────────────────────────────────────── */
  function onClick(e){
    const b=e.target.closest('button,[data-compare]');if(!b)return;
    if(b.dataset.compare)return;
    if(b.dataset.photo)return viewPhoto(b.dataset.photo);
    if(b.dataset.ep)return go('ep',b.dataset.ep);
    if(b.dataset.pt)return go('pt',b.dataset.pt);
    if(b.dataset.go2){draft=null;if(b.classList.contains('cx-home-pts'))filters.idq='';view={name:b.dataset.go2,arg:b.dataset.arg,pid:b.dataset.pid};render();try{window.scrollTo(0,0);}catch(x){}return;}
    if(b.dataset.group){filters.group=b.dataset.group==='all'?undefined:b.dataset.group;return render();}
    if(b.dataset.status)return statusDialog(b.dataset.status);
    const act=b.dataset.act;
    try{
      if(act==='clear-filters'){filters={};return render();}
      if(act==='take'){
        const ep=S.episodes.find(x=>x.id===view.arg);
        if(ep.stomaOwner&&!confirm(ep.ref+' is with '+ep.stomaOwner+'. Take it over?'))return;
        C.allocate(S,me,ep,now());save();render();return say(ep.ref+' is now yours.');
      }
      if(act==='appl-change'||act==='appl-file'){
        readDraft(b.closest('form'));const back=act==='appl-file';draft.applOpen=!back;
        if(back){draft.answers.appliance=draft.answers.applianceFile;draft.applOther=false;delete draft.answers.system;delete draft.systemFrom;}
        render();const el=$('cx-main').querySelector(back?'[data-act="appl-change"]':'[name="appl-on"],[name="appl-add"]');if(el)try{el.focus({preventScroll:true});}catch(x){}return;
      }
      if(act==='part'){   // the questions of another stoma
        readDraft(b.closest('form'));openPart(b.dataset.stoma);render();
        const el=$('cx-main').querySelector('.cx-part.is-open');if(el)try{el.scrollIntoView({block:'start'});el.querySelector('h2').focus({preventScroll:true});}catch(x){}return;
      }
      if(act==='detach-photo'){readDraft(b.closest('form'));draft.photos.splice(+b.dataset.i,1);render();return say('Photograph removed.');}
      if(act==='uat-as'){useView(b.dataset.id);render();return say('Now viewing as '+viewLabel(me)+'.');}
      if(act==='open-ticket'&&view.name==='refer'){const f=b.closest('form');if(f&&draft)readDraft(f);if(!changePatient())return;draft=null;}
      if(act==='open-ticket'||act==='open-for'){finder={q:act==='open-for'?b.dataset.id:'',tried:act==='open-for'};go('open');if(act==='open-ticket')try{$('cx-find-q').focus();}catch(x){}return;}
      if(act==='open-yes'){const pid=b.dataset.reg?addReal(b.dataset.reg):b.dataset.pid;if(!pid)return say('Search again — that result is no longer shown.');
        if(ccInactive(patient(pid)))return say('This patient is not under active follow-up — no ticket can be opened.');
        if(b.dataset.reg)say('Real patient brought in for this test — nothing about them is saved.');
        draft=null;finder=null;view={name:'refer',pid};render();try{window.scrollTo(0,0);$('cx-main').focus({preventScroll:true});}catch(x){}return;}
      if(act==='add-patient'){
        if(!canAddByHand())return;
        const q=idKey(b.dataset.id);draft=null;finder=null;view={name:'refer',add:q};render();
        try{window.scrollTo(0,0);$('cx-main').querySelector('[name=np-firstName]').focus({preventScroll:true});}catch(x){}return;
      }
      if(act==='np-link')return linkDialog(b.dataset.id);
      if(act==='np-new')return registerDialog(b.dataset.id);
      if(act==='open-no'){finder={q:'',tried:false};render();try{$('cx-find-q').focus();}catch(x){}return say('No ticket opened.');}
      if(act==='needs')return showNotifications();
      if(act==='uat-copy'){const t=uatText();(navigator.clipboard?navigator.clipboard.writeText(t):Promise.reject()).then(()=>say('Results copied.'),()=>dialog('Copy the results','<textarea rows="12" readonly class="cx-wide">'+esc(t)+'</textarea>',null));return;}
      if(act==='uat-csv'){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([uatCSV()],{type:'text/csv'}));a.download='connect-test-results.csv';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},0);return say('Results downloaded.');}
      if(act==='uat-clear'){if(!confirm('Clear all recorded test results?'))return;try{localStorage.removeItem(UAT_KEY());}catch(e){}render();return say('Test results cleared.');}
      if(act==='clear-id'){filters.idq='';return render();}
      if(act==='mem-pilot'||act==='mem-active'){
        const u=USERS.find(x=>x.id===b.dataset.id);if(!u)return;
        const patch=act==='mem-pilot'?{pilot:!u.pilot}:{active:!u.active};
        LIVE.updateMember(u.id,patch).then(async()=>{C.audit(S,me,'member.changed','connect',u.name+' '+JSON.stringify(patch),now());await save();const r=await LIVE.load();S=r.state;USERS=r.users;render();say('Member updated.');},x=>say(x.message));
        return;
      }
      if(act==='dv-export'){
        if(!confirm('Download every live Connect record (patient identifiers included) as a file for the Dataverse move? Keep the file on a work device only.'))return;
        const data=window.ConnectLive.dataverseExport(S,USERS);
        C.audit(S,me,'export.dataverse','connect',data.stoma_communicationepisode.length+' episodes',now());save();
        const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,1)],{type:'application/json'}));a.download='stoma-connect-dataverse.json';document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},0);
        return say('Export downloaded.');
      }
      if(act==='ack'){const ep=S.episodes.find(x=>x.id===view.arg);C.addEvent(S,me,ep,'acknowledged',{},now());save();render();return say('Instructions acknowledged.');}
      if(act==='ack-ref'){C.acknowledgeReferral(S,me,b.dataset.id,now());save();render();return say('Referral acknowledged.');}
      if(act==='unpic'){replyPics.list.splice(+b.dataset.i,1);const box=b.closest('[data-pics]');if(box)box.innerHTML=picsHTML(replyPics.list);return say('Photograph removed.');}
      if(act==='letter-again')return readLetter();
      if(act==='letter-print'){const w=document.querySelector('.cx-letter').contentWindow;w.focus();return w.print();}
      if(act==='discharge')return dischargeDialog(b.dataset.id);
      if(act==='refer-cc')return referDialog(b.dataset.id);
      if(act==='stop-service')return stopDialog(b.dataset.id);
      if(act==='mail-stop')return stopDialog(b.dataset.id,true);
      if(act==='mail-ack')return mailAckDialog(b.dataset.id);
      if(act==='mail-ack-plan')return mailAckDialog(b.dataset.id,+b.dataset.v);
      if(act==='close-stopped')return closeStoppedDialog();
      if(act==='stop-noted'){C.noteServiceStopped(S,me,b.dataset.id,now());save();render();return say('Noted — it has left Needs you.');}
      if(act==='ack-plan'){C.acknowledgeCarePlan(S,me,b.dataset.id,+b.dataset.v,now());save();render();return say('Care plan acknowledged.');}
      if(act==='plan-diff'){
        const p=patient(b.dataset.id),n=p.carePlans.length,diff=C.compareCarePlans(p.carePlans[n-2],p.carePlans[n-1]);
        return dialog('Care plan V'+(n-1)+' → V'+n,diff.map(d=>'<h3>'+esc(d.section)+'</h3>'+(!d.added.length&&!d.removed.length?'<p class="cx-muted">No change.</p>':'')+
          d.removed.map(x=>'<p class="cx-del">− '+esc(x)+'</p>').join('')+d.added.map(x=>'<p class="cx-add">＋ '+esc(x)+'</p>').join('')).join(''),null);
      }
      if(act==='compare'){
        const ids=[...document.querySelectorAll('[data-compare]:checked')].map(i=>i.dataset.compare);
        const ep=C.episodeView(me,S.episodes.find(x=>x.id===view.arg),S);
        const ph=ids.map(id=>ep.photos.find(p=>p.id===id)).filter(Boolean).sort((a,b)=>a.takenAt-b.takenAt);
        if(ph.length!==2)return say('Tick exactly two photographs to compare.');
        return dialog('Compare photographs','<div class="cx-compare">'+ph.map(p=>'<figure>'+(p.src?'<img src="'+esc(p.src)+'" alt="">':'<div class="cx-nopic">Picture not kept</div>')+'<figcaption>'+esc(C.PHOTO_TYPES[p.category])+'<br>'+fmt(p.takenAt)+' · '+esc(p.byName)+'</figcaption></figure>').join('')+'</div>',null);
      }
    }catch(x){say(x.message);}
  }
  function onChange(e){
    const t=e.target,f=t.form;if(!f)return;
    const guide=k=>{const g=f.querySelector('[data-guide-mini]'),tp=f.querySelector('[data-tip-mini]');if(g)g.innerHTML=G.svg(k);if(tp)tp.textContent=G.tip(k);};
    if(f.dataset.form==='photo'&&t.name==='category')return guide(t.value);
    if(f.dataset.form==='entry'){
      if(t.name==='pics')return addReplyPics(f,t);
      if(t.name==='type'){
        const cc=t.value.startsWith('cc:'),set=(sel,fn)=>{const x=f.querySelector(sel);if(x)fn(x);};
        set('[data-share-confirm]',x=>x.hidden=t.value!=='instruction');
        set('[data-cc-name]',x=>x.hidden=!cc);set('[data-channel]',x=>x.hidden=cc);
        set('[data-compose-label]',x=>x.textContent=cc?'What CommCare wrote in their email':C.isStoma(me)?'Reply to CommCare':'Reply to the Stoma Care Team');
        set('.cx-send',x=>x.textContent=cc?'Add':'Send');
      }
      return;
    }
    // (A field that still had the cursor when the page changed also reports here: its form is gone.)
    if(f.dataset.form!=='refer'||!draft||!f.isConnected)return;
    if(t.dataset.slot!=null){slotPhoto(t);return;}
    if(t.name==='ph-extra-kind'){draft.extraKind=t.value;return guide(t.value);}
    if(t.name==='patientId'&&t.value!==draft.patientId&&!changePatient()){t.value=draft.patientId;return;}
    if(/^(patientId|prob-|flag-|np-stoma$|which$|appl-(on|add)$|ans-(where|leaking|system|colourNow|bleedAmount|skinLook|outputType|urineLook|outputAmount|opening|belt|third|gas)$)/.test(t.name)){
      readDraft(f);
      render();refocus(t);return;
    }
    // Anything else changes only what is still missing: the page itself stays as it is.
    const box=f.querySelector('[data-left]');if(!box)return;
    const open=[...box.querySelectorAll('.cx-missing[open]')].map(x=>x.dataset.for);
    readDraft(f);box.innerHTML=leftHTML();
    box.querySelectorAll('.cx-missing').forEach(x=>{x.open=open.includes(x.dataset.for);});
  }
  /* Enter in the referral form never saves half a referral: among the patient's details it goes to the next one. */
  function onKey(e){
    const t=e.target,f=t.form;
    if(e.key!=='Enter'||e.isComposing||!f||f.dataset.form!=='refer'||t.tagName!=='INPUT'||t.type==='file')return;
    e.preventDefault();
    if(t.name==='appl-other'&&t.value.trim()){readDraft(f);render();const el=$('cx-main').querySelector('[name="appl-add"]');if(el)el.focus({preventScroll:true});return;}   // the typed name joins the list
    const n=/^np-(\w+)$/.exec(t.name),keys=Object.keys(C.NEW_PATIENT),next=n&&keys[keys.indexOf(n[1])+1];
    const el=next&&(f.querySelector('[name="np-'+next+'"]:checked')||f.querySelector('[name="np-'+next+'"]'));
    if(el)el.focus();
  }
  async function onSubmit(e){
    const f=e.target;if(!f.dataset||!f.dataset.form)return;e.preventDefault();
    const fd=new FormData(f),kind=f.dataset.form;
    try{
      if(kind==='filters'){const g=filters.group;filters={};for(const [k,v] of fd)if(String(v).trim())filters[k]=String(v).trim();if(g&&!filters.group)filters.group=g;return render();}
      if(kind==='uat-tester'){const u=uatLoad();u.tester=String(fd.get('tester')||'').trim();uatSave(u);render();return say('Tester saved.');}
      if(kind==='uat'){const u=uatLoad(),n=f.dataset.n;u.results[n]={result:fd.get('result')||'skip',comment:String(fd.get('comment')||'').trim(),at:now()};uatSave(u);render();
        const el=document.querySelector('[data-uat="'+n+'"]');if(el)el.scrollIntoView({block:'nearest'});return say('Scenario '+n+' saved.');}
      if(kind==='find-pt'){finder={q:String(fd.get('q')||''),tried:true};const k=normId(finder.q),c=regCache.get(k);if(c&&c.error)regCache.delete(k);const box=$('cx-found');if(box)box.innerHTML=foundHTML();return;}
      if(kind==='idsearch'){filters.idq=String(fd.get('idq')||'').trim();
        if(MODE==='live'&&C.isStoma(me)&&filters.idq)await LIVE.findPatients(S,filters.idq);
        return render();}
      if(kind==='rollout'){
        const v=fd.get('rollout');if(v===LIVEME.rollout)return;
        const msg={owner:'Only you will be able to open live Connect records.',pilot:'Members marked “Pilot” will be able to open and change live Connect records.',all:'EVERY active member will be able to open and change live Connect records.'}[v];
        if(!confirm(msg+'\n\nChange the rollout?'))return render();
        await LIVE.setRollout(v);LIVEME.rollout=v;C.audit(S,me,'rollout.changed','connect',v,now());save();render();return say('Rollout set to '+v+'.');
      }
      if(kind==='member'){
        await LIVE.addMember(String(fd.get('email')||'').trim(),String(fd.get('name')||'').trim(),fd.get('role'),!!fd.get('pilot'));
        C.audit(S,me,'member.added','connect',String(fd.get('name')||'').trim()+' · '+fd.get('role'),now());save();
        const r=await LIVE.load();S=r.state;USERS=r.users;render();return say('Member saved.');
      }
      if(kind==='entry'){
        const ep=S.episodes.find(x=>x.id===view.arg),type=fd.get('type')||'message',photos=pendingPics(ep.id),t=now();
        if(type.startsWith('cc:')){
          // What a CommCare nurse emailed: their entry, logged by this nurse.
          const kind2=type.slice(3),text=String(fd.get('text')||'').trim(),who=byEmail(patient(ep.patientId),fd.get('ccname'));
          if(kind2==='implemented'){
            if(!text)throw clinical('Write what CommCare said they did.');
            // “We have changed it as you advised” also says the instructions arrived.
            const li=ep.events.map(e=>e.type).lastIndexOf('instruction');
            if(!ep.events.some((e,k)=>k>li&&e.type==='acknowledged'))C.addEvent(S,who,ep,'acknowledged',{text:'Instructions received (same email).'},t);
          }
          C.addEvent(S,who,ep,kind2,{text,photos},t);
        }else C.addEvent(S,me,ep,type,{text:fd.get('text'),channel:fd.get('channel')||'shared',confirmShare:!!fd.get('confirmShare'),photos},t);
        replyPics={ep:null,list:[]};save();render();return say((type.startsWith('cc:')?'Added to ':'Sent — added to ')+ep.ref+'.');
      }
      if(kind==='photo'){
        const ep=S.episodes.find(x=>x.id===view.arg),file=f.querySelector('[name=file]').files[0];
        if(!file)throw Object.assign(new Error('Choose a picture.'),{clinical:true});
        const src=await shrink(file);
        C.addPhoto(S,me,ep,{category:fd.get('category'),takenAt:fromInput(fd.get('takenAt')),description:fd.get('description'),src,channel:fd.get('channel')||'shared',confirmShare:!!fd.get('confirmShare')},now());
        save();render();return say('Photograph added.');
      }
      if(kind==='refer'){
        readDraft(f);
        const goSubmit=e.submitter&&e.submitter.value==='submit',fixed=e.submitter&&e.submitter.value==='fixed';
        if(!draft.patientId&&!draft.np)throw clinical('Choose the patient.');
        const many=stomasOf().length>0;if(many&&!draft.picked.length)throw clinical('Tick the stoma that has the problem.');
        markNp(f,null);
        // Each stoma that is ticked is saved as a ticket of its own. “Fixed” is about the one that is open.
        const all=!many?['']:fixed?[draft.answers.stoma]:draft.picked.slice(),about1=(n,x)=>Object.assign(x,{stoma:n});
        all.forEach(n=>{if(partOf(n).photos.some(p=>!p.takenAt||p.takenAt>now()+60000))throw about1(n,clinical('A photograph’s “Taken” time is in the future — correct it, then save again.'));});
        // An urgent one is never held up by another that was ticked but not filled in.
        const skip=all.some(n=>partLeft(n).level==='red')?all.filter(n=>partLeft(n).empty):[],names=all.filter(n=>!skip.includes(n));
        const none=names.length>1&&names.find(n=>partLeft(n).empty);
        if(none)throw about1(none,clinical('Tick what you have noticed. If this stoma has no problem, untick it at the top.'));
        const parts=names.map(n=>({id:(ownTicket(n)||{}).id,form:2,patientId:draft.patientId,newPatient:draft.np||undefined,answers:partOf(n).answers,flags:partOf(n).flags}));
        // Live: filled in from a CommCare email — the ticket is theirs, logged by this nurse.
        const mail=mailOK()&&String(draft.ccname||'').trim(),who=mail?byEmail(patient(draft.patientId),draft.ccname):me;
        if(goSubmit&&mailOK()&&!mail)throw clinical('Name the CommCare nurse who emailed — the ticket is submitted for them.');
        if(fixed){
          if(mailOK()&&!mail)throw clinical('Name the CommCare nurse who emailed — it is recorded as put right by them.');
          const x=C.easyFix(S,about(),parts[0],now());
          if(x.state!=='offer')throw clinical(x.why||'Answer the four checks first, or send the ticket.');
        }
        /* After “Fixed” with another stoma still ticked, the form stays open for that one. */
        const carryOn=t=>{
          const done=names[0],next=draft.picked.find(n=>n!==done);if(!next)return false;
          if(parts[0].id){draft.for='new';draft.own='';draft.np=null;view={name:'refer',pid:draft.patientId};}
          draft.picked=draft.picked.filter(n=>n!==done);openPart(next);delete draft.rest[done];render();
          const el=$('cx-main').querySelector('.cx-part.is-open');if(el)try{el.scrollIntoView({block:'start'});}catch(x){}
          say('✓ '+done+': fixed. '+t+' Carry on with the '+next+'.');return true;
        };
        // Typed in by hand and not on the list: there is no patient to keep it on.
        if(fixed&&draft.for==='new'&&draft.np){
          if(carryOn('Nothing was sent.'))return;
          draft=null;go('dash');return say('✓ Fixed. Nothing was sent, and nothing was saved: the patient is not on your list.');}
        let eps;try{eps=C.saveForm(S,who,parts,now());}catch(x){throw x.part!=null?about1(names[x.part],x):x;}
        let lost=0;
        eps.forEach((ep,i)=>{
          if(mail&&parts[i].id)ep.commcareOwner=who.name;
          keepInTab(ep);
          // Photographs picked on the form go onto the ticket before it is submitted
          // (the form says they are shared with CommCare).
          partOf(names[i]).photos.forEach(ph=>{try{C.addPhoto(S,who,ep,{...ph,confirmShare:true},now());}catch(x){lost++;}});
        });
        const lostSay=lost?lost+' photograph'+(lost===1?'':'s')+' could not be ':'',ep=eps[0];
        if(fixed){
          C.closeFixed(S,who,ep,now());save();
          if(carryOn('Nothing was sent.'+(lost?' '+cap(lostSay)+'kept.':'')))return;
          draft=null;go('ep',ep.id);return say('✓ Fixed. Nothing was sent to the Stoma Care Team.'+(lost?' '+lostSay+'kept.':''));
        }
        draft=null;save();
        const refs=l=>l.map(x=>x.ref).join(' and '),drafts=eps.filter(x=>x.status==='draft'),sent=[],kept=[];
        if(goSubmit&&!lost)drafts.forEach(x=>{
          try{C.setStatus(S,who,x,'submitted',{reason:mail?'Emailed by CommCare':'Submitted by the charge nurse',nextAction:'Specialist review',nextOwner:'Stoma Care Team'},now());sent.push(x);}
          catch(e2){kept.push(x);}});
        const red=eps.filter(x=>x.status==='escalated'),plain=goSubmit&&!lost?[]:drafts;save();
        go('ep',(red[0]||kept[0]||ep).id);
        return say([red.length&&refs(red)+' raised as RED — escalated.',sent.length&&refs(sent)+' submitted.',plain.length&&refs(plain)+' saved.',
          kept.length&&(eps.length>1?refs(kept)+(kept.length===1?' is saved as a draft':' are saved as drafts')+': what is still missing is listed on the ticket.':'Saved as a draft — it cannot be submitted yet. What is still missing is listed on the ticket.'),
          skip.length&&skip.join(' and ')+': no problem was ticked, so no ticket was made.',lost&&cap(lostSay)+'added; add '+(lost===1?'it':'them')+' on the ticket.'].filter(Boolean).join(' '));
      }
      if(kind==='plan'){
        const sections={};for(const [k,v] of fd)if(k.startsWith('sec-'))sections[k.slice(4)]=String(v);
        const v=C.issueCarePlan(S,me,f.dataset.id,{summary:fd.get('summary'),sections},now());save();render();return say('Care plan V'+v.version+' issued — CommCare is notified to acknowledge it.');
      }
      if(kind==='letter'){
        C.updateLetter(S,me,f.dataset.id,{text:fd.get('text')},now());save();render();return say('Updated letter saved — CommCare see only this one.');
      }
      if(kind==='ind'){
        const scores={};Object.keys(C.IND_TASKS).forEach(k=>scores[k]=fd.get(k));
        C.recordIndependence(S,me,f.dataset.id,scores,fd.get('barriers'),now());save();render();return say('Independence assessment saved.');
      }
    }catch(x){
      let at=f;
      if(kind==='refer'&&x&&x.stoma&&draft&&draft.picked.length>1){   // say which stoma it is about, and open its part
        x.message=x.stoma+': '+x.message;
        if(x.stoma!==draft.answers.stoma){openPart(x.stoma);render();at=$('cx-main').querySelector('[data-form=refer]')||f;}
      }
      showErr(at,x);
      if(at!==f)try{at.querySelector('.cx-err').scrollIntoView({block:'center'});}catch(y){}
      if(x&&x.fields&&kind==='refer')markNp(at,x.fields);
      if(x&&x.duplicate){const ex=S.episodes.find(y=>y.ref===x.duplicate);if(ex){const p=at.querySelector('.cx-err');p.innerHTML=esc(x.message)+' <button type="button" class="cx-link" data-ep="'+esc(ex.id)+'">Open '+esc(ex.ref)+'</button>';}}
    }
  }
  /* Uploaded pictures are reduced to 640 px and kept only in this browser. */
  function shrink(file){
    return new Promise((res,rej)=>{
      const img=new Image(),url=URL.createObjectURL(file);
      img.onload=()=>{const k=Math.min(1,640/Math.max(img.width,img.height)),c=document.createElement('canvas');c.width=Math.round(img.width*k);c.height=Math.round(img.height*k);
        c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(url);res(c.toDataURL('image/jpeg',0.8));};
      img.onerror=()=>{URL.revokeObjectURL(url);rej(Object.assign(new Error('That file is not a picture.'),{clinical:true}));};
      img.src=url;
    });
  }
  window.ConnectUI={unsaved,_state:()=>({S,me,view}),_uatText:()=>uatText(),_uatCSV:()=>uatCSV(),_reset:()=>{try{localStorage.removeItem(KEY);}catch(e){}},
    // Tests only, demo only: act as a demo user the view picker no longer offers (community
    // nurse, South, auditor), whose rules the CommCare Power App will follow.
    _as:id=>{const u=MODE==='demo'&&USERS.find(x=>x.id===id);if(!u)return false;me=u;draft=null;finder=null;go('dash');return true;}};
  boot();
})();
