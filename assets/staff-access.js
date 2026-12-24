/* Staff access: what each person may open, as ticked by Jason on the Staff access page of Stoma Roster 2027.

   The ticks are kept on the person's own account (Supabase app metadata "clinic_pages": page names from the list
   below, or ["all"]), where only the database can change them (sql/staff-access.sql). The database itself closes
   what a closed page works with; this file keeps the menus, the links and the first page in step with it, in both
   versions. An account without ticks opens everything if it was made before staff access, and nothing if it was
   made later.

   A NEW PAGE IN THE APP: add it to AREAS too, or people with ticks can never open it. */
window.StaffAccess=(()=>{
  'use strict';
  const OWNER='dd084e24-e851-4243-883d-f6404299585c',SINCE=Date.UTC(2026,11,24,20);   // the same moment as in the SQL
  // Area, its pages (name, label), in the order of the menu. NO_PATIENTS: the pages that show no patient.
  const AREAS=[
    ['today','Today',[['overview','Today'],['bell','Alerts, reminders and to-dos']]],
    ['calendar','Clinic Calendar',[['roster','Monthly Roster'],['overtime','Overtime & Time in Lieu'],['daily-attendance','Daily Attendance'],['attendance-records','Attendance Records'],['cod','Change of Duty']]],
    ['appointments','Appointments',[['appointments','Daily Clinic'],['staff-audit','Follow-up Planning'],['ot-followup','Overtime Follow-ups'],['awaiting','Awaiting an appointment'],['cancelled','Cancelled appointments']]],
    ['siting','Siting',[['siting','Siting Session'],['siting-book','Book Siting Session'],['stomaperformed','Performed Stoma'],['nostoma','No Stomas Performed'],['siting-cancelled','Cancelled Stoma Appointments']]],
    ['handover','Handover',[['handover','Handover'],['postop','Postop Discharges'],['temporary','Temporary Patients'],['snapshots','Archived Handover'],['complications','Open complications']]],
    ['ordering','Orders',[['ordering','Weekly MML'],['esrf','ESRF'],['printing-press','Printing Press']]],
    ['surgical-rotation','Surgical Rotation',[['surgical-rotation','Surgical Rotation']]],
    ['patients','Registry',[['patients','Patient Registry'],['new-patients','New Patients'],['add-patient','Add Patient'],['update-register','Update Register'],['duplicates','Needs Checking'],['fistulas','Fistulas & Bagging'],
      ['operated-outside-mdh','Operated Outside MDH']]],
    ['audit','Audit & Reports',[['data-analysis','Data Analysis'],['annual-report','Annual Report'],['registry-map','Map'],['dntu-policy','DNTU'],['analytics','Analytics']]],
    ['library','Stoma Library',[['library','All books']]],
    ['other','Other',[['phone','Quick Look (phone)'],['delete-patient','Delete a patient']]]
  ];
  const NO_PATIENTS=['roster','overtime','daily-attendance','attendance-records','cod','ordering','esrf','printing-press','surgical-rotation','library'];
  const RECORDS='patient-records';   // goes with every page that shows patients: their records open from there
  const NOT_A_PAGE=['bell','phone','delete-patient'];
  const ALWAYS=['admin','profile','help','manual','connect'];   // connect: CommCare communication has its own list of members
  const PART_OF={'patient-record':RECORDS,'care-episode':RECORDS,'discharge-letters':RECORDS,'jason-encounters':RECORDS,discharge:RECORDS,reports:'data-analysis','appointment-outcomes':'appointments'};
  const KEYS=AREAS.flatMap(a=>a[2].map(p=>p[0]));

  let list=null;   // null: everything
  function listOf(u){
    if(!u||u.id===OWNER)return null;
    const ticks=u.app_metadata&&u.app_metadata.clinic_pages;
    if(Array.isArray(ticks))return ticks.includes('all')?null:ticks.map(String);
    return Date.parse(u.created_at||'')>=SINCE?[]:null;
  }
  // Who is signed in. true: what they can open is not what it was.
  function set(user){
    const was=String(list);list=listOf(user);
    return String(list)!==was;
  }
  const may=name=>{
    name=String(name||'');if(name.startsWith('record:'))name=RECORDS;
    return !list||ALWAYS.includes(name)||list.includes(PART_OF[name]||name);
  };
  // A page of the current version: overtime and time in lieu are part of its Monthly Roster.
  const mayTab=tab=>may(tab)||(tab==='roster'&&may('overtime'));
  const first=here=>KEYS.find(k=>!NOT_A_PAGE.includes(k)&&may(k)&&(!here||here(k)))||'';
  // What is saved for these ticks.
  function toSave(keys){
    const on=KEYS.filter(k=>keys.includes(k));
    return on.some(k=>!NO_PATIENTS.includes(k))?on.concat(RECORDS):on;
  }

  /* ---------- said on screen ---------- */
  const REFUSED='This page is not open for your account. Ask Jason if you need it.',NOTHING='No pages are open for your account yet. Ask Jason to tick what you need.';
  function style(){
    if(document.getElementById('sa-style'))return;
    const s=document.createElement('style');s.id='sa-style';
    s.textContent='#sa-note{position:fixed;left:50%;bottom:28px;transform:translateX(-50%);z-index:2147483000;max-width:min(92vw,460px);padding:12px 18px;border-radius:12px;background:#14243d;color:#fff;font:600 14px/1.4 "Segoe UI",Arial,sans-serif;box-shadow:0 8px 28px rgba(0,0,0,.28)}'
      +'#sa-first{border:0;border-radius:16px;padding:0;width:min(92vw,400px);background:#fff;color:#17263d;box-shadow:0 20px 60px rgba(0,0,0,.35)}#sa-first::backdrop{background:rgba(20,36,61,.72)}'
      +'#sa-first form{display:grid;gap:12px;padding:26px 24px;margin:0;font:400 15px/1.45 "Segoe UI",Arial,sans-serif}#sa-first h2{margin:0;font-size:20px;line-height:1.25;color:#17263d}#sa-first p{margin:0}'
      +'#sa-first label{display:grid;gap:5px;font-weight:600;font-size:14px}#sa-first input{box-sizing:border-box;width:100%;min-height:44px;padding:8px 12px;border:1px solid #8a96aa;border-radius:10px;background:#fff;color:#17263d;font:inherit;font-weight:400}'
      +'#sa-first button{min-height:44px;padding:8px 16px;border:0;border-radius:10px;font:inherit;font-weight:600;cursor:pointer}#sa-first .sa-go{background:#6a56b8;color:#fff}#sa-first .sa-out{background:none;color:#4c3a9e;text-decoration:underline}'
      +'#sa-block{position:fixed;inset:0;z-index:2147482000;display:grid;place-content:center;justify-items:center;gap:14px;padding:24px;background:#f5f7fb;color:#17263d;text-align:center;font:400 16px/1.5 "Segoe UI",Arial,sans-serif}#sa-block p{margin:0;max-width:420px}'
      +'#sa-block button{min-height:44px;padding:8px 18px;border:0;border-radius:10px;background:#6a56b8;color:#fff;font:inherit;font-weight:600;cursor:pointer}#sa-block .sa-out{background:none;color:#4c3a9e;text-decoration:underline}'
      +'#sa-first button:disabled{opacity:.6;cursor:default}#sa-first :focus-visible{outline:3px solid #8f7fd3;outline-offset:2px}#sa-first [role=alert]{color:#b42318;font-weight:600}#sa-first [role=alert]:empty{display:none}';
    document.head.append(s);
  }
  let hide=null;
  function note(text){
    style();
    let el=document.getElementById('sa-note');
    if(!el){el=document.createElement('div');el.id='sa-note';el.setAttribute('role','status');document.body.append(el);}
    el.textContent=text||REFUSED;el.hidden=false;
    clearTimeout(hide);hide=setTimeout(()=>{el.hidden=true;},4500);
  }
  // Asked for a page: true, and said on screen, when it is not open for this account.
  function refused(tab){
    if(mayTab(tab))return false;
    note();return true;
  }

  // Nothing to show: said on the whole page (the current version, and its two phone apps).
  function block(text,signOut){
    style();
    const el=document.createElement('div');el.id='sa-block';el.setAttribute('role','alert');
    el.innerHTML='<p></p><button type="button">Try again</button><button type="button" class="sa-out">Sign out</button>';
    el.firstChild.textContent=text||NOTHING;
    el.children[1].onclick=()=>location.reload();el.children[2].onclick=signOut;
    document.getElementById('sa-block')?.remove();document.body.append(el);
  }

  /* ---------- the first time a new staff member signs in ---------- */
  // The first password is known to whoever added the account: the person chooses their own before anything else.
  function welcome(SB,user,signOut){
    document.getElementById('sa-first')?.remove();
    if(!user||!user.user_metadata||user.user_metadata.first_password!==true)return false;
    style();
    const box=document.createElement('dialog');box.id='sa-first';box.setAttribute('aria-labelledby','sa-first-h');
    box.innerHTML='<form><h2 id="sa-first-h">Choose your own password</h2><p>You signed in with a first password. Choose one that only you know.</p>'
      +'<input type="email" autocomplete="username" readonly hidden><label>New password (at least 8 letters or numbers)<input type="password" id="sa-new" autocomplete="new-password" required></label>'
      +'<label>Type it again<input type="password" id="sa-again" autocomplete="new-password" required></label><div role="alert"></div><button class="sa-go">Save my password</button><button type="button" class="sa-out">Sign out</button></form>';
    document.body.append(box);
    const form=box.firstChild,one=box.querySelector('#sa-new'),two=box.querySelector('#sa-again'),says=box.querySelector('[role=alert]'),go=box.querySelector('.sa-go');
    box.querySelector('[type=email]').value=user.email||'';
    let done=false;
    box.addEventListener('cancel',e=>e.preventDefault());
    box.addEventListener('close',()=>{if(!done&&box.isConnected)box.showModal();});
    const refuse=(text,field)=>{says.textContent=text;field.focus();field.select();};
    form.onsubmit=async e=>{
      e.preventDefault();says.textContent='';
      if(one.value.length<8)return refuse('Use at least 8 letters or numbers.',one);
      if(one.value!==two.value)return refuse('The two passwords are not the same.',two);
      go.disabled=true;
      const r=await SB.auth.updateUser({password:one.value,data:{first_password:null}}).catch(error=>({error}));
      go.disabled=false;
      if(r.error)return refuse(/different from the old/i.test(r.error.message||'')?'Choose a password that is not the first one.':/fetch|network/i.test((r.error.name||'')+(r.error.message||''))?'Not saved. Check the connection and try again.':r.error.message||'Not saved. Try again.',one);
      if(user.user_metadata)delete user.user_metadata.first_password;
      done=true;box.close();box.remove();note('Your own password is saved.');
    };
    box.querySelector('.sa-out').onclick=signOut;
    box.showModal();one.focus();
    return true;
  }

  return {AREAS,KEYS,OWNER,REFUSED,NOTHING,listOf,set,may,mayTab,first,toSave,note,refused,block,welcome,
    limited:()=>!!list,nothing:()=>!!list&&!first()};
})();
