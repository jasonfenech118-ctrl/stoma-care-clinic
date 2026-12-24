/* Stoma Care Connect hub inside the Stoma Roster (💬 CommCare communication).
   Used by the classic top bar, the Stoma Roster 2027 left sidebar and the
   patient profile (patientButton). Styles: assets/connect-hub.css (both pages);
   classes use the cxh- prefix because clinical-history.css styles ch-* page-wide.
   - The top-bar / sidebar button opens Stoma Care Connect's ticket list (#tickets);
     the patient profile's button opens a popup of that patient's tickets.
   - Where Connect opens: a page that passes open(hash) shows Connect itself (Stoma
     Roster 2027 opens it inside its own page, and its embedded pages ask it to);
     otherwise — the classic page — every Connect link opens in a new tab.
   - Shown only when the database says this account may use Connect
     (connect_me role; Jason, or a member while the rollout switch allows).
   - Groups tickets as Needs review (new, escalated, reopened), Pending (draft,
     under review, awaiting information, advice issued, monitoring) and Closed
     (resolved) — the same groups as Connect's ticket list.
   - Live alerts: a new ticket, or a change made by someone else, raises an alert
     that stays until dismissed. Updates arrive through Supabase Realtime when the
     table is published, and a check every 60 seconds covers everything else.
   Reads only id / ref / patient / status / times — never the clinical record. */
(function(){
  'use strict';
  const GROUP={submitted:'review',escalated:'review',reopened:'review',
    draft:'pending',under_review:'pending',awaiting_info:'pending',advice_issued:'pending',monitoring:'pending',resolved:'closed'};
  const LABEL={draft:'Draft',submitted:'New — awaiting review',under_review:'Under review',awaiting_info:'Awaiting information',
    advice_issued:'Advice issued',monitoring:'Monitoring',resolved:'Resolved',escalated:'Escalated',reopened:'Reopened'};
  const GROUPS=[['review','Needs review'],['pending','Pending'],['closed','Closed']];
  // Status pill colours in the popup (red = escalated, amber = waiting on someone, green = closed).
  const TONE={submitted:'blue',escalated:'red',reopened:'amber',draft:'grey',under_review:'blue',awaiting_info:'amber',
    advice_issued:'purple',monitoring:'purple',resolved:'green'};
  const POLL_MS=60000;
  let SB=null,me='',eps=[],names={},known=null,timer=null,chan=null,busy=null,again=false,url='prototypes/stoma-care-connect.html',
    BTN=null,BADGE=null,openPt=null,accessP=null,openAt=null;
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $=id=>document.getElementById(id);
  const KEY=()=>'scc-hub-known:'+me;
  const when=t=>t?new Date(t).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  const cat=c=>String(c||'').replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());
  const ptName=id=>{const p=names[id];return p?(p.first_name+' '+p.surname).trim()+(p.id_card?' · '+p.id_card:''):'Patient';};
  /* Open Connect at #tickets, #ep=<id> or #pt=<id>: here (the host page's open) or in a new tab. */
  const go=hash=>{
    if(!openAt)return window.open(url+hash,'_blank','noopener');
    const d=$('connect-hub');if(d&&d.open)d.close();
    openAt(hash);
  };
  const openEp=id=>go('#ep='+encodeURIComponent(id));
  const openNew=pid=>go('#pt='+encodeURIComponent(pid));
  const openList=()=>go('#tickets');
  const newTab=()=>!openAt;
  /* Does this account have Connect? Asked of the database once per page. */
  function access(db){
    if(!accessP)accessP=Promise.resolve().then(()=>db.rpc('connect_me')).then(r=>(!r.error&&r.data&&r.data.role)?r.data:null).catch(()=>null);
    return accessP;
  }
  const changed=()=>{try{document.dispatchEvent(new CustomEvent('connect-hub:changed'));}catch(e){}};

  /* opts: db, userId, button / badge (elements; default #connect-btn / #connect-badge),
     url (the Connect page), openPatient(id) (opens the patient profile),
     open(hash) (shows Connect in this page; without it Connect opens in a new tab). */
  async function init(opts){
    SB=opts.db;me=String(opts.userId||'');if(opts.url)url=opts.url;
    if(typeof opts.open==='function')openAt=opts.open;
    openPt=typeof opts.openPatient==='function'?opts.openPatient:null;
    BTN=opts.button||$('connect-btn');BADGE=opts.badge||$('connect-badge');
    const btn=BTN;if(!btn||!SB)return false;
    const ok=await access(SB);
    if(!ok){btn.hidden=true;btn.style.display='none';return false;}
    btn.hidden=false;btn.style.display='';btn.onclick=()=>openList();
    try{known=JSON.parse(localStorage.getItem(KEY())||'null');}catch(e){known=null;}
    await refresh();
    try{
      chan=SB.channel('connect-hub-'+me).on('postgres_changes',{event:'*',schema:'public',table:'connect_episodes'},()=>refresh());
      chan.subscribe();
    }catch(e){chan=null;}
    clearInterval(timer);timer=setInterval(refresh,POLL_MS);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
    return true;
  }
  /* One refresh at a time; a request during a refresh runs once more after it. */
  function refresh(){
    if(busy){again=true;return busy;}
    busy=load().catch(()=>{}).finally(()=>{busy=null;if(again){again=false;refresh();}});
    return busy;
  }
  async function load(){
    const{data,error}=await SB.from('connect_episodes').select('id,ref,patient_id,category,status,created_at,created_by,updated_at,updated_by').order('updated_at',{ascending:false}).limit(2000);
    if(error)return;
    eps=data||[];
    const need=[...new Set(eps.map(e=>String(e.patient_id)).filter(id=>!names[id]))];
    if(need.length){
      const{data:ps}=await SB.from('patients').select('id,first_name,surname,id_card').in('id',need);
      (ps||[]).forEach(p=>{names[String(p.id)]=p;});
    }
    notify();badge();changed();
    if($('connect-hub')&&$('connect-hub').open)drawPanel();
  }
  /* Alerts for what is new or changed since this account last looked. The first
     visit on a device only records what exists (no flood of old alerts). */
  function notify(){
    const now={};eps.forEach(e=>{now[e.id]=e.status;});
    if(known){
      eps.forEach(e=>{
        const was=known[e.id];
        // Closed the first time it is seen here: CommCare put it right themselves and sent nothing.
        if(e.status==='resolved'&&(!was||was==='draft'))return;
        if(!was){if(String(e.created_by||'')!==me)alertBox(e,'New CommCare ticket');}
        else if(was!==e.status&&String(e.updated_by||'')!==me)alertBox(e,'Ticket update — now '+(LABEL[e.status]||e.status));
      });
    }
    known=now;try{localStorage.setItem(KEY(),JSON.stringify(now));}catch(e){}
  }
  function badge(){
    const n=eps.filter(e=>GROUP[e.status]==='review').length,b=BADGE;
    if(b){b.textContent=n;b.style.display=n?'':'none';b.hidden=!n;}
    const btn=BTN;if(btn)btn.title='CommCare communication'+(n?' — '+n+' ticket'+(n===1?'':'s')+' need'+(n===1?'s':'')+' review':'')+' · opens Stoma Care Connect'+(newTab()?' in a new tab':'');
  }
  function alertBox(e,title){
    let box=$('connect-alerts');
    if(!box){box=document.createElement('div');box.id='connect-alerts';box.className='connect-alerts';box.setAttribute('role','status');box.setAttribute('aria-live','polite');document.body.appendChild(box);}
    if(box.querySelector('[data-ep="'+e.id+'"]'))box.querySelector('[data-ep="'+e.id+'"]').remove();
    const el=document.createElement('div');el.className='connect-alert'+(e.status==='escalated'?' is-red':'');el.dataset.ep=e.id;
    el.innerHTML='<strong>💬 '+esc(title)+'</strong><span>'+esc(e.ref)+' · '+esc(ptName(String(e.patient_id)))+'<br>'+esc(cat(e.category))+'</span>'+
      '<div><button type="button" class="ca-open">Open'+(newTab()?' ↗':'')+'</button>'+(openPt?'<button type="button" class="ca-pt">🪪 Profile</button>':'')+'<button type="button" class="ca-close" aria-label="Dismiss">Dismiss</button></div>';
    el.querySelector('.ca-open').onclick=()=>{openEp(e.id);el.remove();};
    if(openPt)el.querySelector('.ca-pt').onclick=()=>{openPt(String(e.patient_id));el.remove();};
    el.querySelector('.ca-close').onclick=()=>el.remove();
    box.appendChild(el);
  }
  /* The panel. With a patient it lists only that patient's tickets (the patient
     profile's 💬 button); without, every ticket (the hub button). */
  let panelPt=null,panelList=null,panelName='',panelProfile=true;
  function dialog(){
    let d=$('connect-hub');
    if(!d){d=document.createElement('dialog');d.id='connect-hub';d.className='connect-hub';d.setAttribute('aria-labelledby','connect-hub-h');document.body.appendChild(d);
      d.addEventListener('click',ev=>{
        const b=ev.target.closest('[data-open]');if(b)openEp(b.dataset.open);
        const p=ev.target.closest('[data-profile]');if(p&&openPt){d.close();openPt(p.dataset.profile);}
        const n=ev.target.closest('[data-new]');if(n)openNew(n.dataset.new);
        if(ev.target.closest('[data-list]'))openList();
        if(ev.target.closest('[data-hub-close]')||ev.target===d)d.close();   // ✕, or a click on the dimmed backdrop
      });}
    return d;
  }
  function openPanel(o){
    o=o||{};panelPt=o.patientId?String(o.patientId):null;panelList=o.list||null;panelName=o.name||'';panelProfile=!o.patientId;
    const d=dialog();drawPanel();if(!d.open)d.showModal();if(SB&&BTN)refresh();
  }
  function drawPanel(){
    const d=$('connect-hub');if(!d)return;
    const list=panelList||(panelPt?eps.filter(e=>String(e.patient_id)===panelPt):eps);
    const by={review:[],pending:[],closed:[]};list.forEach(e=>{(by[GROUP[e.status]]||by.pending).push(e);});
    const showPt=!panelPt,prof=openPt&&panelProfile,who=panelPt?(panelName||ptName(panelPt)):'';
    // A live refresh redraws the popup: keep the groups the nurse opened or closed.
    const was={};d.querySelectorAll('details.cxh-group').forEach(g=>{was[g.dataset.g]=g.open;});
    const row=e=>{const pid=String(e.patient_id),pn=ptName(pid);
      return '<li class="cxh-row"><button type="button" class="cxh-ticket" data-open="'+esc(e.id)+'" title="'+(newTab()?'Opens in a new tab':'Opens in Stoma Care Connect')+'">'+
        '<span class="cxh-t-line"><b class="cxh-t-ref">'+esc(e.ref)+'</b><span class="cxh-pill cxh-p-'+(TONE[e.status]||'grey')+'">'+esc(LABEL[e.status]||e.status)+'</span></span>'+
        (showPt?'<span class="cxh-t-pt">'+esc(pn)+'</span>':'')+
        '<span class="cxh-t-sub">'+esc(cat(e.category))+' · Updated '+esc(when(e.updated_at||e.created_at))+'</span>'+
        '<span class="cxh-t-go" aria-hidden="true">'+(newTab()?'↗':'›')+'</span></button>'+
        (prof?'<button type="button" class="cxh-prof" data-profile="'+esc(pid)+'" aria-label="Open the patient profile of '+esc(pn)+'">🪪 Profile</button>':'')+'</li>';};
    d.innerHTML='<div class="cxh-head"><span class="cxh-ico" aria-hidden="true">💬</span><div class="cxh-title">'+
        '<h2 id="connect-hub-h">CommCare communication'+(who?'<span class="cxh-who">'+esc(who)+'</span>':'')+'</h2>'+
        '<p class="cxh-sub">'+(panelPt?'This patient’s tickets with the community nurses.':'Every Stoma Care Connect ticket, newest first.')+'</p></div>'+
        '<button type="button" class="cxh-x" data-hub-close aria-label="Close">✕</button></div>'+
      '<div class="cxh-body"><div class="cxh-stats">'+GROUPS.map(([k,l])=>'<div class="cxh-stat cxh-s-'+k+'"><b>'+by[k].length+'</b><span>'+esc(l)+'</span></div>').join('')+'</div>'+
        (list.length?GROUPS.filter(([k])=>by[k].length).map(([k,l])=>'<details class="cxh-group cxh-'+k+'" data-g="'+k+'"'+((k in was?was[k]:k!=='closed')?' open':'')+'>'+
            '<summary><span>'+esc(l)+'</span><span class="cxh-n">'+by[k].length+'</span></summary><ul class="cxh-list">'+by[k].map(row).join('')+'</ul></details>').join('')
          :'<div class="cxh-none"><span aria-hidden="true">✓</span><p><b>'+(panelPt?'No tickets for this patient yet.':'No tickets yet.')+'</b>New tickets and replies show here, and as alerts, by themselves.</p></div>')+
      '</div><div class="cxh-foot"><span class="cxh-live">Live — updates by themselves</span><span class="cxh-acts">'+
        (panelPt?'<button type="button" class="cxh-btn cxh-btn-primary cxh-new" data-new="'+esc(panelPt)+'">＋ New ticket / patient file'+(newTab()?' ↗':'')+'</button>':'')+
        (newTab()?'<a class="cxh-btn'+(panelPt?'':' cxh-btn-primary')+'" href="'+esc(url)+'#tickets" target="_blank" rel="noopener">Open Stoma Care Connect ↗</a>'
          :'<button type="button" class="cxh-btn'+(panelPt?'':' cxh-btn-primary')+'" data-list>Open Stoma Care Connect</button>')+'</span></div>';
  }

  /* 💬 CommCare communication on a patient profile. Hidden for accounts without
     Connect. Shows how many of the patient's tickets are open, and stays current:
     it re-reads when the hub sees a change and when the page comes back. */
  async function patientButton(host,o){
    const db=o.db,pid=String(o.patientId||'');if(!host||!db||!pid)return null;
    if(o.url)url=o.url;if(typeof o.open==='function')openAt=o.open;
    if(!(await access(db)))return null;
    host.querySelector('.connect-pt-btn')?.remove();
    const b=document.createElement('button');b.type='button';b.className='psm-btn connect-pt-btn';
    b.innerHTML='💬 CommCare communication <span class="cpb-n" hidden></span>';
    host.appendChild(b);
    let list=[],tick=null;
    const read=async()=>{
      if(!b.isConnected){clearInterval(tick);document.removeEventListener('connect-hub:changed',read);document.removeEventListener('visibilitychange',vis);return;}
      try{
        const{data,error}=await db.from('connect_episodes').select('id,ref,patient_id,category,status,created_at,updated_at').eq('patient_id',pid).order('updated_at',{ascending:false});
        if(error)return;list=data||[];
      }catch(e){return;}
      const open=list.filter(e=>e.status!=='resolved').length,rv=list.filter(e=>GROUP[e.status]==='review').length,n=b.querySelector('.cpb-n');
      n.hidden=!list.length;n.textContent=open?open+' open':list.length+' closed';n.classList.toggle('is-review',!!rv);
      b.title=list.length?list.length+' ticket'+(list.length===1?'':'s')+' with CommCare'+(rv?' — '+rv+' need'+(rv===1?'s':'')+' review':''):'No tickets yet — start one in Stoma Care Connect';
      const d=$('connect-hub');if(d&&d.open&&panelPt===pid){panelList=list;drawPanel();}
    };
    const vis=()=>{if(!document.hidden)read();};
    b.onclick=()=>{openPanel({patientId:pid,name:o.name,list});};
    document.addEventListener('connect-hub:changed',read);document.addEventListener('visibilitychange',vis);
    tick=setInterval(read,POLL_MS);
    await read();return b;
  }
  window.ConnectHub={init,refresh,openPanel,patientButton,has:db=>access(db).then(Boolean),_state:()=>({eps,known})};
})();
