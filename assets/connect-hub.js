/* Stoma Care Connect hub inside the Stoma Roster (💬 CommCare communication).
   Used by the classic top bar, the Stoma Roster 2027 left sidebar and the
   patient profile (patientButton).
   - Shown only when the database says this account may use Connect
     (connect_me role; Jason, or a member while the rollout switch allows).
   - Lists every Connect ticket in three groups: Needs review (new, escalated,
     reopened), Pending (draft, under review, awaiting information, advice issued,
     monitoring) and Closed (resolved). Each opens the ticket in Connect.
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
  const POLL_MS=60000;
  let SB=null,me='',eps=[],names={},known=null,timer=null,chan=null,busy=null,again=false,url='prototypes/stoma-care-connect.html',
    BTN=null,BADGE=null,openPt=null,accessP=null;
  const esc=v=>String(v==null?'':v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const $=id=>document.getElementById(id);
  const KEY=()=>'scc-hub-known:'+me;
  const when=t=>t?new Date(t).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'}):'';
  const cat=c=>String(c||'').replace(/_/g,' ').replace(/^./,x=>x.toUpperCase());
  const ptName=id=>{const p=names[id];return p?(p.first_name+' '+p.surname).trim()+(p.id_card?' · '+p.id_card:''):'Patient';};
  const openEp=id=>window.open(url+'#ep='+encodeURIComponent(id),'_blank','noopener');
  const openNew=pid=>window.open(url+'#pt='+encodeURIComponent(pid),'_blank','noopener');
  /* Does this account have Connect? Asked of the database once per page. */
  function access(db){
    if(!accessP)accessP=Promise.resolve().then(()=>db.rpc('connect_me')).then(r=>(!r.error&&r.data&&r.data.role)?r.data:null).catch(()=>null);
    return accessP;
  }
  const changed=()=>{try{document.dispatchEvent(new CustomEvent('connect-hub:changed'));}catch(e){}};

  /* opts: db, userId, button / badge (elements; default #connect-btn / #connect-badge),
     url (the Connect page), openPatient(id) (opens the patient profile). */
  async function init(opts){
    SB=opts.db;me=String(opts.userId||'');if(opts.url)url=opts.url;
    openPt=typeof opts.openPatient==='function'?opts.openPatient:null;
    BTN=opts.button||$('connect-btn');BADGE=opts.badge||$('connect-badge');
    const btn=BTN;if(!btn||!SB)return false;
    const ok=await access(SB);
    if(!ok){btn.hidden=true;btn.style.display='none';return false;}
    btn.hidden=false;btn.style.display='';btn.onclick=()=>openPanel();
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
        if(!was){if(String(e.created_by||'')!==me)alertBox(e,'New CommCare ticket');}
        else if(was!==e.status&&String(e.updated_by||'')!==me)alertBox(e,'Ticket update — now '+(LABEL[e.status]||e.status));
      });
    }
    known=now;try{localStorage.setItem(KEY(),JSON.stringify(now));}catch(e){}
  }
  function badge(){
    const n=eps.filter(e=>GROUP[e.status]==='review').length,b=BADGE;
    if(b){b.textContent=n;b.style.display=n?'':'none';b.hidden=!n;}
    const btn=BTN;if(btn)btn.title='CommCare communication'+(n?' — '+n+' ticket'+(n===1?'':'s')+' need'+(n===1?'s':'')+' review':'');
  }
  function alertBox(e,title){
    let box=$('connect-alerts');
    if(!box){box=document.createElement('div');box.id='connect-alerts';box.className='connect-alerts';box.setAttribute('role','status');box.setAttribute('aria-live','polite');document.body.appendChild(box);}
    if(box.querySelector('[data-ep="'+e.id+'"]'))box.querySelector('[data-ep="'+e.id+'"]').remove();
    const el=document.createElement('div');el.className='connect-alert'+(e.status==='escalated'?' is-red':'');el.dataset.ep=e.id;
    el.innerHTML='<strong>💬 '+esc(title)+'</strong><span>'+esc(e.ref)+' · '+esc(ptName(String(e.patient_id)))+'<br>'+esc(cat(e.category))+'</span>'+
      '<div><button type="button" class="ca-open">Open</button>'+(openPt?'<button type="button" class="ca-pt">🪪 Profile</button>':'')+'<button type="button" class="ca-close" aria-label="Dismiss">Dismiss</button></div>';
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
        if(ev.target.closest('[data-hub-close]'))d.close();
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
    const showPt=!panelPt,prof=openPt&&panelProfile;
    d.innerHTML='<div class="ch-head"><h2 id="connect-hub-h">💬 CommCare communication'+(panelPt?' — '+esc(panelName||ptName(panelPt)):'')+'</h2><button type="button" data-hub-close aria-label="Close">✕</button></div>'+
      '<p class="ch-note">'+(panelPt?'This patient\'s tickets with the community nurses. <button type="button" class="ch-new" data-new="'+esc(panelPt)+'">＋ New ticket / patient file in Connect</button>':
        'Updates appear here and as alerts while the app is open. <a href="'+esc(url)+'" target="_blank" rel="noopener">Open Stoma Care Connect</a>')+'</p>'+
      GROUPS.map(([k,l])=>'<details class="ch-group ch-'+k+'"'+(k!=='closed'?' open':'')+'><summary>'+esc(l)+' ('+by[k].length+')</summary>'+
        (by[k].length?'<ul>'+by[k].map(e=>'<li class="ch-row"><button type="button" data-open="'+esc(e.id)+'"><b>'+esc(e.ref)+'</b>'+(showPt?' · '+esc(ptName(String(e.patient_id))):'')+
          '<span>'+esc(cat(e.category))+' · '+esc(LABEL[e.status]||e.status)+' · '+esc(when(e.updated_at||e.created_at))+'</span></button>'+
          (prof?'<button type="button" class="ch-prof" data-profile="'+esc(String(e.patient_id))+'" aria-label="Open the patient profile of '+esc(ptName(String(e.patient_id)))+'">🪪 Profile</button>':'')+'</li>').join('')+'</ul>':'<p class="ch-empty">None.</p>')+'</details>').join('');
  }

  /* 💬 CommCare communication on a patient profile. Hidden for accounts without
     Connect. Shows how many of the patient's tickets are open, and stays current:
     it re-reads when the hub sees a change and when the page comes back. */
  async function patientButton(host,o){
    const db=o.db,pid=String(o.patientId||'');if(!host||!db||!pid)return null;
    if(o.url)url=o.url;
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
  window.ConnectHub={init,refresh,openPanel,patientButton,_state:()=>({eps,known})};
})();
