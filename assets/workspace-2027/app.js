/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 — the workspace shell.

   Access: the same Supabase session as the current Stoma Roster (same site,
   same saved sign-in — no second login). On opening, the account is checked
   with the server and must be Jason's account id; anyone else is shown
   nothing and sent back to the current version. Sign-out (here or in another
   tab), an expired session or another account signing in wipes everything
   from the page at once.

   Dashboard: six cards that open into workspaces. Edit layout to move them
   (drag on a computer, press-and-drag on a touch screen, or the Move buttons
   / arrow keys) and resize them (width and height). The layout is saved for
   the account (this device and the account itself) and can be reset.
   Workspaces keep their state (filters, page, scroll) when you go back, and
   the browser / phone back button moves between them.
   ─────────────────────────────────────────────────────────────────────────── */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const RV=window.RosterVersion,V=window.WSViews;
  const CONFIG={url:'https://gkixdimdmechujeqzfkl.supabase.co',key:'sb_publishable_o3y-iFcJ80dKRfrHA3mHuw_XI2qqjvS'};
  const ORDER=['registry','handover','appointments','intelligence','holistic','service'];
  const RELATED={registry:['holistic','handover','appointments'],handover:['registry','appointments','holistic'],appointments:['registry','handover','service'],
    intelligence:['service','registry'],holistic:['registry','appointments','handover'],service:['appointments','intelligence','handover']};
  const WIDTHS=[1,2,4],WLABEL={1:'Small',2:'Medium',4:'Full width'},HLABEL={1:'Normal',2:'Tall'};
  let SB=null,user=null,lockedFor='',lastCheck=0,editing=false,tiles=[],current=null,lastCard=null;
  const stack=[],pageCache=new Map();
  const reduced=()=>window.matchMedia&&matchMedia('(prefers-reduced-motion: reduce)').matches;
  const status=t=>{$('status').textContent=t||'';};
  const h=(...a)=>V.h(...a);

  /* ---------- leaving / access ---------- */
  const currentUrl=hash=>'../index.html?stay=1'+(hash?'#'+hash:'');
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
  // Remove every trace of clinical data from the page.
  function lock(reason){
    if(lockedFor===reason)return;
    lockedFor=reason;
    try{WSData.wipe();}catch(e){}
    pageCache.clear();stack.length=0;current=null;user=null;
    $('workspace').replaceChildren();status('');$('ws-data-note').replaceChildren();
    $('ws-user').hidden=true;$('ws-user').textContent='';
    if(reason==='not-authorised'){
      gate('Private preview',(RV&&!RV.ENABLED?'Stoma Roster 2027 is switched off at the moment.':'Stoma Roster 2027 is not available for this account.')+' Taking you to the current Stoma Roster…',[h('a',{class:'ws-btn ws-btn-primary',href:'../index.html?stay=1'},'Go now')]);
      setTimeout(()=>location.replace('../index.html?stay=1'),1500);
    }else if(reason==='switched')gate('Account changed','Another account signed in on this device, so the preview was closed and cleared.',[signInLink()]);
    else if(reason==='unavailable')gate('Cannot load','The page could not load what it needs (no connection?). Check the connection and reload.',[h('button',{type:'button',class:'ws-btn ws-btn-primary',onclick:()=>location.reload()},'Reload')]);
    else gate('You are signed out','Sign in to the Stoma Care Clinic to continue. Nothing from the preview is left on screen.',[signInLink()]);
  }
  // A real "not signed in" answer from the server (not a dropped connection).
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
    $('ws-return').addEventListener('click',returnToCurrent);
    if(!window.supabase||!window.WSData||!RV||!V){lock('unavailable');return;}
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
    // Signed out in another tab of the current version.
    window.addEventListener('storage',e=>{if(user&&e.key&&/^sb-.+-auth-token$/.test(e.key)&&!e.newValue)lock('signed-out');});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recheck(false);});
    setInterval(()=>recheck(true),5*60*1000);
  }
  function unlock(u){
    user=u;lockedFor='';lastCheck=Date.now();
    WSData.init(SB,u.id);
    $('ws-user').textContent=u.email||'';$('ws-user').hidden=!u.email;
    $('ws-gate').hidden=true;$('ws-app').hidden=false;
    const got=recoverLayout(RV.fromAccount(u).layout);tiles=got.tiles;if(got.message)status(got.message);
    dataNote();
    $('edit').onclick=()=>{editing=!editing;renderDashboard();status(editing?'Editing the layout: move or resize the cards, then press Done.':'Layout saved.');};
    $('reset').onclick=()=>{tiles=fresh();saveLayout('Layout reset to the default.');renderDashboard();};
    window.addEventListener('popstate',onPop);
    document.addEventListener('keydown',e=>{if(e.key==='Escape'&&current&&!e.defaultPrevented&&!/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement&&document.activeElement.tagName||''))history.back();});
    // A link straight to a workspace (#registry, #holistic=<id>) keeps a
    // dashboard entry underneath, so Back always returns to the dashboard.
    const m=/^#(registry|handover|appointments|intelligence|holistic|service)(?:=(.+))?$/.exec(location.hash);
    history.replaceState(null,'',location.pathname+location.search);
    renderDashboard();
    if(m)open(m[1],m[2]?{pid:decodeURIComponent(m[2])}:{});
  }
  function dataNote(){
    const t=new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'});
    $('ws-data-note').replaceChildren('Read-only · data loaded '+t+' ',h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:refreshData},'↻ Refresh data'));
  }
  function refreshData(){
    if(!user)return;
    WSData.init(SB,user.id);pageCache.clear();dataNote();
    if(current){const keep=current;current=null;showPage(keep,null);}else renderDashboard();
    status('Data refreshed.');
  }

  /* ---------- layout (saved per account) ---------- */
  const fresh=()=>ORDER.map(id=>({id,w:id==='intelligence'?2:1,h:1}));
  function recoverLayout(raw){
    if(raw==null)return {tiles:fresh(),message:''};
    const input=raw&&raw.version===2&&Array.isArray(raw.tiles)?raw.tiles:null;
    if(!input)return {tiles:fresh(),message:'The saved layout could not be read, so the default layout is shown.'};
    const out=[],seen=new Set();
    input.forEach(t=>{if(!t||!ORDER.includes(t.id)||seen.has(t.id))return;seen.add(t.id);out.push({id:t.id,w:WIDTHS.includes(t.w)?t.w:1,h:t.h===2?2:1});});
    ORDER.forEach(id=>{if(!seen.has(id))out.push(fresh().find(t=>t.id===id));});
    const repaired=JSON.stringify(out)!==JSON.stringify(input);
    return {tiles:out,message:repaired?'The saved layout was repaired.':''};
  }
  function saveLayout(msg){
    if(!user)return;
    RV.write(user.id,{layout:{version:2,tiles}});
    RV.toAccount(SB,user.id).then(ok=>{if(!ok)status('Layout saved on this device (the account copy will update next time).');});
    status(msg||'Layout saved.');
  }
  function move(from,to,focusWhat){
    if(from===to||from<0||to<0||from>=tiles.length||to>=tiles.length)return;
    const t=tiles.splice(from,1)[0];tiles.splice(to,0,t);
    saveLayout(V.CARDS[t.id].title+' moved to position '+(to+1)+' of '+tiles.length+'.');
    renderDashboard();
    document.querySelector('[data-card="'+t.id+'"] '+(focusWhat||'.drag-handle'))?.focus();
  }
  function resize(id,dim){
    const t=tiles.find(x=>x.id===id);if(!t)return;
    if(dim==='w')t.w=WIDTHS[(WIDTHS.indexOf(t.w)+1)%WIDTHS.length];else t.h=t.h===2?1:2;
    saveLayout(V.CARDS[id].title+': '+(dim==='w'?WLABEL[t.w].toLowerCase()+' width':HLABEL[t.h].toLowerCase()+' height')+'.');
    renderDashboard();
    document.querySelector('[data-card="'+id+'"] [data-resize="'+dim+'"]')?.focus();
  }

  /* ---------- the dashboard ---------- */
  function renderDashboard(){
    if(!user)return;
    document.body.classList.toggle('ws-editing',editing);
    $('edit').textContent=editing?'Done':'Edit layout';$('edit').setAttribute('aria-pressed',String(editing));
    $('edit').hidden=false;$('reset').hidden=false;
    const grid=h('div',{class:'ws-grid',role:'list','aria-label':'Dashboard'});
    let drag=null;
    tiles.forEach((t,i)=>{
      const C=V.CARDS[t.id];
      const card=h('article',{class:'ws-card'+(editing?' editing':''),role:'listitem',dataset:{card:t.id,size:String(t.w),h:String(t.h)},'aria-label':C.title});
      card.append(h('div',{class:'ws-card-head'},h('span',{class:'ws-card-icon','aria-hidden':'true'},C.icon),h('h2',null,C.title)),h('p',{class:'ws-meta'},C.meta));
      const kpis=h('div',{class:'ws-kpis','aria-live':'polite'},h('span',{class:'ws-note'},'Loading…'));card.append(kpis);
      Promise.resolve().then(()=>C.stats(ctx)).then(list=>{kpis.replaceChildren(...list.map(([l,v])=>h('div',{class:'ws-kpi'},h('b',null,String(v)),h('span',null,l))));})
        .catch(e=>{if(String(e&&e.message)!=='stale')kpis.replaceChildren(h('span',{class:'ws-note'},'Not available: '+String(e&&e.message||e)));});
      if(!editing){
        card.append(h('button',{type:'button',class:'ws-btn ws-btn-primary ws-open','aria-label':'Open '+C.title,onclick:()=>open(t.id,{})},'Open'));
      }else{
        // A focusable element with the button role, not a <button>: browsers do
        // not start a mouse drag from a <button>.
        const handle=h('div',{class:'ws-btn drag-handle',role:'button',tabindex:'0',draggable:'true','aria-label':'Move '+C.title+'. Drag, or use the arrow keys.','aria-describedby':'status'},'⠿ Move');
        handle.addEventListener('keydown',e=>{const k=e.key;if(k==='ArrowLeft'||k==='ArrowUp'){e.preventDefault();move(i,i-1);}if(k==='ArrowRight'||k==='ArrowDown'){e.preventDefault();move(i,i+1);}
          if(k==='Home'){e.preventDefault();move(i,0);}if(k==='End'){e.preventDefault();move(i,tiles.length-1);}});
        // Mouse: HTML drag and drop.
        handle.addEventListener('dragstart',e=>{drag=t.id;e.dataTransfer.effectAllowed='move';try{e.dataTransfer.setData('text/plain',t.id);}catch(_){}card.classList.add('dragging');});
        handle.addEventListener('dragend',()=>{drag=null;grid.querySelectorAll('.dragging,.drop-target').forEach(x=>x.classList.remove('dragging','drop-target'));});
        // Touch / pen: press and drag (10 px before it counts as a drag).
        let g=null,target=null;
        const clearTarget=()=>{target&&target.classList.remove('drop-target');target=null;};
        const cancel=()=>{if(g&&handle.hasPointerCapture&&handle.hasPointerCapture(g.id))try{handle.releasePointerCapture(g.id);}catch(_){}g=null;clearTarget();card.classList.remove('dragging');};
        handle.addEventListener('pointerdown',e=>{if(e.pointerType==='mouse'||!e.isPrimary||g)return;g={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false};try{handle.setPointerCapture(e.pointerId);}catch(_){g=null;}});
        handle.addEventListener('pointermove',e=>{if(!g||e.pointerId!==g.id)return;if(!g.moved){if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<10)return;g.moved=true;card.classList.add('dragging');}
          clearTarget();const el=document.elementFromPoint(e.clientX,e.clientY);const c=el&&el.closest&&el.closest('[data-card]');if(c&&c!==card&&grid.contains(c)){target=c;c.classList.add('drop-target');}});
        handle.addEventListener('pointerup',e=>{if(!g||e.pointerId!==g.id)return;const dest=g.moved&&target?tiles.findIndex(x=>x.id===target.dataset.card):-1;cancel();if(dest>=0)move(i,dest);});
        handle.addEventListener('pointercancel',e=>{if(g&&e.pointerId===g.id)cancel();});
        handle.addEventListener('lostpointercapture',e=>{if(g&&e.pointerId===g.id)cancel();});
        const earlier=h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-label':'Move '+C.title+' earlier',disabled:i===0,onclick:()=>move(i,i-1,'[aria-label="Move '+C.title+' earlier"]')},'◀ Earlier');
        const later=h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-label':'Move '+C.title+' later',disabled:i===tiles.length-1,onclick:()=>move(i,i+1,'[aria-label="Move '+C.title+' later"]')},'Later ▶');
        const wBtn=h('button',{type:'button',class:'ws-btn ws-btn-sm',dataset:{resize:'w'},'aria-label':'Width of '+C.title+': '+WLABEL[t.w]+'. Press to change.',onclick:()=>resize(t.id,'w')},'↔ '+WLABEL[t.w]);
        const hBtn=h('button',{type:'button',class:'ws-btn ws-btn-sm',dataset:{resize:'h'},'aria-label':'Height of '+C.title+': '+HLABEL[t.h]+'. Press to change.',onclick:()=>resize(t.id,'h')},'↕ '+HLABEL[t.h]);
        card.append(h('div',{class:'ws-controls'},handle,earlier,later,wBtn,hBtn));
      }
      card.addEventListener('dragover',e=>{if(!editing||!drag)return;e.preventDefault();e.dataTransfer.dropEffect='move';if(drag!==t.id)card.classList.add('drop-target');});
      card.addEventListener('dragleave',e=>{if(!card.contains(e.relatedTarget))card.classList.remove('drop-target');});
      card.addEventListener('drop',e=>{if(!editing||!drag)return;e.preventDefault();const from=tiles.findIndex(x=>x.id===drag);drag=null;grid.querySelectorAll('.dragging,.drop-target').forEach(x=>x.classList.remove('dragging','drop-target'));move(from,i);});
      grid.append(card);
    });
    $('workspace').replaceChildren(grid);
    document.title='Stoma Roster 2027';
  }

  /* ---------- workspaces ---------- */
  const keyOf=(id,params)=>id+'|'+JSON.stringify(params||{});
  const ctx={
    open:(id,params)=>open(id,params||{}),
    openPatient:pid=>open('holistic',{pid:String(pid)}),
    currentUrl,
    recent:()=>{try{return JSON.parse(localStorage.getItem('sr2027-recent:'+(user&&user.id))||'[]').filter(x=>typeof x==='string').slice(0,5);}catch(e){return [];}},
    addRecent:pid=>{if(!user)return;try{const k='sr2027-recent:'+user.id;const l=[String(pid)].concat(ctx.recent().filter(x=>x!==String(pid))).slice(0,5);localStorage.setItem(k,JSON.stringify(l));}catch(e){}},
    setTitle:t=>{const el=$('workspace').querySelector('.ws-panel h1');if(el&&t)el.textContent=t;document.title=t+' · Stoma Roster 2027';}
  };
  function stash(){
    if(!current)return;
    const el=$('workspace').firstElementChild;
    if(el&&el.classList.contains('ws-panel'))pageCache.set(current.key,{el,scroll:window.scrollY});
  }
  function open(id,params,fromPop){
    if(!user||!V.VIEWS[id])return;
    const key=keyOf(id,params);
    if(current&&current.key===key)return;
    const card=!current&&document.querySelector('[data-card="'+id+'"]');
    const from=card?card.getBoundingClientRect():null;
    if(current){stash();stack.push(current);if(stack.length>50)stack.shift();}
    else lastCard=id;
    const entry={id,params:params||{},key};
    if(!fromPop)history.pushState({ws:id,params:entry.params},'','#'+id+(entry.params.pid?'='+encodeURIComponent(entry.params.pid):''));
    showPage(entry,from);
  }
  function showPage(entry,from){
    current=entry;
    $('edit').hidden=true;$('reset').hidden=true;
    const cached=pageCache.get(entry.key);
    let panel;
    if(cached){panel=cached.el;$('workspace').replaceChildren(panel);requestAnimationFrame(()=>window.scrollTo(0,cached.scroll||0));}
    else{panel=buildPanel(entry);$('workspace').replaceChildren(panel);window.scrollTo(0,0);}
    const prev=panel.querySelector('.ws-prev');if(prev)prev.disabled=!stack.length;
    const h1=panel.querySelector('h1');if(h1){h1.focus({preventScroll:true});document.title=h1.textContent+' · Stoma Roster 2027';}
    animate(from,panel);
  }
  function buildPanel(entry){
    const C=V.CARDS[entry.id];
    let view;try{view=V.VIEWS[entry.id](ctx,entry.params);}catch(e){view={el:h('p',{class:'ws-alert',role:'alert'},'This workspace could not be shown: '+e.message)};}
    return h('section',{class:'ws-panel ws-enter','aria-labelledby':'ws-h-'+entry.id},
      h('div',{class:'ws-panel-nav'},
        h('button',{type:'button',class:'ws-btn',onclick:toDashboard},'← Dashboard'),
        h('button',{type:'button',class:'ws-btn ws-prev',onclick:()=>history.back()},'‹ Previous workspace'),
        h('span',{class:'ws-crumbs'},'Dashboard › '+C.title)),
      h('h1',{id:'ws-h-'+entry.id,tabindex:'-1'},(C.icon+' ')+C.title),
      view.el,
      h('nav',{class:'ws-related','aria-label':'Related workspaces'},h('span',{class:'ws-note'},'Related: '),RELATED[entry.id].map(r=>h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>open(r,{})},V.CARDS[r].icon+' '+V.CARDS[r].title))));
  }
  function toDashboard(){
    const n=stack.length+1;
    history.go(-n);
  }
  function onPop(e){
    if(!user)return;
    const s=e.state;
    if(!s||!s.ws){
      const leaving=current;stash();
      const from=$('workspace').firstElementChild?$('workspace').firstElementChild.getBoundingClientRect():null;
      current=null;stack.length=0;renderDashboard();
      const id=(leaving&&lastCard)||lastCard;
      const card=id&&document.querySelector('[data-card="'+id+'"]');
      if(card){card.querySelector('.ws-open')?.focus();animate(from,card,true);}
      return;
    }
    stash();
    const key=keyOf(s.ws,s.params);
    const i=stack.map(x=>x.key).lastIndexOf(key);
    if(i>=0){const entry=stack[i];stack.length=i;showPage(entry,null);}
    else{if(current)stack.push(current);showPage({id:s.ws,params:s.params||{},key},null);}
  }
  // Card ⇄ workspace: the page grows out of the card (and back into it).
  function animate(fromRect,el,shrink){
    if(!fromRect||!el||typeof el.animate!=='function'||reduced())return;
    const to=el.getBoundingClientRect();if(!to.width||!to.height)return;
    const dx=fromRect.left-to.left,dy=fromRect.top-to.top,sx=Math.max(.1,Math.min(2,fromRect.width/to.width)),sy=Math.max(.1,Math.min(2,fromRect.height/to.height));
    el.animate([{transformOrigin:'top left',transform:'translate('+dx+'px,'+dy+'px) scale('+sx+','+sy+')',opacity:shrink?.4:.6},{transformOrigin:'top left',transform:'none',opacity:1}],{duration:shrink?200:260,easing:'cubic-bezier(.2,.7,.2,1)'});
  }

  // Exposed for the automated browser tests only (no data, no access).
  window.WS2027={_recheck:()=>recheck(true),_recoverLayout:recoverLayout,_state:()=>({signedIn:!!user,current:current&&current.id,stack:stack.map(x=>x.id),tiles:tiles.map(t=>t.id+':'+t.w+'x'+t.h),locked:lockedFor})};
  boot();
})();
