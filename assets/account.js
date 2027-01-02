/* Profile controls and a server-protected login audit. Never store passwords. */
window.ClinicAccount=(()=>{
  const JASON_ID='dd084e24-e851-4243-883d-f6404299585c';
  let user=null,offset=0,request=0;
  const $=id=>document.getElementById(id);
  const isJason=()=>user?.id===JASON_ID;
  // Jacqueline Sammut is a co-administrator. She is recognised by her account
  // email, or — whatever her login email is — by the administrator flag set
  // once in Supabase (sql/add-clinic-admin-flag.sql). That flag lives in the
  // account's app_metadata, which only the server can change (a nurse can edit
  // her own display name / user_metadata, never app_metadata). isAdmin() gates
  // the admin tools: the App Access Audit, the roster Overtime / Time-in-Lieu
  // sections, Daily Attendance date browsing, pictures and email linking.
  const isAdminEmail=()=>{const e=String(user?.email||'').trim().toLowerCase();return e==='jacqueline.sammut@gov.mt'||/jacqueline\.?sammut/.test(e);};
  const isAdminFlag=()=>user?.app_metadata?.clinic_admin===true;
  const isAdmin=()=>isJason()||isAdminEmail()||isAdminFlag();

  /* Stoma Roster 2027 — private preview: Jason's account, and Jacqueline's (by her
     verified sign-in email). The button appears on their profile pages only, and the switch is checked
     again with the server (the account id, never the name) at the moment it is
     pressed. The preferred version is remembered for the account; with 2027
     preferred, signing in opens the preview (?stay=1 stays here only while the old version is open: RosterVersion.oldClosed). The
     preview page checks the account again itself and loads nothing for anyone
     else. Other nurses never see any of this. */
  let previewEpoch=0,redirectChecked=false;
  const RV=()=>window.RosterVersion;
  let launchTimer=null;
  function removePreview(){previewEpoch++;$('roster-2027-switch')?.remove();clearTimeout(launchTimer);launchTimer=null;$('sr2027-launch-bar')?.remove();}
  // A page left open over the launch moment offers 2027 straight away (it never
  // jumps away by itself, so nothing being typed is lost); the next sign-in or
  // reload opens 2027.
  function watchLaunch(){
    if(!RV()||!RV().ENABLED||RV().launched()||!user)return;
    if(/[?&](stay|embed)=1\b/.test(location.search))return;
    const wait=RV().LAUNCH_AT-Date.now();
    if(wait>24*864e5)return; // timers cannot wait that long; the next load handles it
    launchTimer=setTimeout(()=>{
      launchTimer=null;
      if(!user||!RV().prefers2027(user)||$('sr2027-launch-bar'))return;
      installPreview();
      const bar=document.createElement('div');bar.id='sr2027-launch-bar';bar.setAttribute('role','status');
      const txt=document.createElement('span');txt.textContent='Stoma Roster 2027 is now live. Save what you are doing, then open it.';
      const go=document.createElement('button');go.type='button';go.className='nbb-go';go.textContent='Open Stoma Roster 2027';
      go.onclick=()=>{location.href=RV().PAGE_2027;};
      bar.append(txt,go);document.body.appendChild(bar);
    },Math.max(0,wait)+1000);
  }
  // Before the launch: Jason and Jacqueline (RosterVersion.isPreviewer). From 1 January 2027 00:01 (RosterVersion.
  // LAUNCH_AT) every nurse has the button, and signing in opens 2027.
  const mayUse2027=()=>!!RV()&&RV().isAllowed(user)&&(RV().isPreviewer(user)||RV().launched());
  function installPreview(){
    if(!mayUse2027()||$('roster-2027-switch'))return;
    const b=document.createElement('button');b.id='roster-2027-switch';b.type='button';b.className='btn-save';
    b.textContent=RV().launched()?'Switch to Stoma Roster 2027':'Switch to Stoma Roster 2027 (private preview)';
    b.style.cssText='display:block;margin:16px 0;';
    b.onclick=()=>switchTo2027(b);
    $('profile-audit-tools')?.before(b);
  }
  async function switchTo2027(btn){
    const epoch=++previewEpoch,status=$('profile-status');
    if(btn)btn.disabled=true;
    try{
      const {data,error}=await SB.auth.getUser();
      if(epoch!==previewEpoch)return;
      if(error||!RV()||!RV().isAllowed(data?.user)){if(status)status.textContent='Stoma Roster 2027 is not available for this account yet.';return;}
      RV().write(data.user.id,{version:'2027'});
      await RV().toAccount(SB,data.user.id,0);
      if(epoch!==previewEpoch)return;
      location.href=RV().PAGE_2027;
    }catch(e){if(epoch===previewEpoch&&status)status.textContent='Could not open the 2027 preview. Please try again.';}
    finally{if(btn)btn.disabled=false;}
  }
  // On sign-in only: open the preview when the account prefers it — at the record or page this
  // address names, if any. The two phone apps (Quick Look, Surgical Rotation) stay as they are.
  function maybeOpen2027(){
    if(redirectChecked)return;redirectChecked=true;
    if(!mayUse2027())return;
    const q=location.search;
    if(/[?&]phoneFrame=/.test(q)||/[?&]look=2027\b/.test(q)&&location.hash==='#handover')return;   // the phone apps; the Handover in its own tab
    if(/[?&](stay|embed)=1\b/.test(q)&&(window.top!==window||!RV().oldClosed()))return;            // a page shown inside 2027
    if(!RV().prefers2027(user))return;
    if(location.hash==='#handover'){location.replace('index.html?stay=1&look=2027#handover');return true;}   // the Handover in a tab of its own
    const to=/^#(patient|tab)=([^&]+)/.exec(location.hash);
    location.replace(RV().PAGE_2027+(to?'#page='+(to[1]==='patient'?'record:':'')+to[2]:''));
    return true;
  }

  /* What this nurse may open is ticked by Jason (Staff access, assets/staff-access.js) and asked again every five
     minutes, so a page left open follows a change. Inside Stoma Roster 2027 the outer page does this. */
  let ticks=null;
  const in2027=()=>{const look=document.documentElement.classList;return look.contains('ws-embed')&&!look.contains('ws-own-tab');};
  function watchTicks(){
    if(!window.StaffAccess||in2027())return;
    ticks=setInterval(()=>{
      if(!user||document.hidden)return;
      SB.auth.getUser().then(({data})=>{
        if(!data?.user||data.user.id!==user?.id)return;
        user=data.user;if(StaffAccess.set(user))staffAccessChanged();
      }).catch(()=>{});
    },5*60*1000);
  }
  const signInPage=()=>{if(/[?&]phoneFrame=quick-look\b/.test(location.search))location.href='quicklook.html?phoneFrame=quick-look';else location.reload();};
  // Sign out and start again, from a page that covers the app.
  function signOut(){clear();return Promise.resolve(SB.auth.signOut()).catch(()=>{}).then(signInPage);}
  function clear(){
    removePreview();
    if(typeof manualResetAccount==='function')manualResetAccount();
    const testingBanner=$('sr-testing-banner');if(testingBanner)testingBanner.hidden=true;
    window.ClinicAccess?.stop();
    window.StaffAccess?.set(null);clearInterval(ticks);
    user=null;request++;offset=0;
    $('login-audit-button').hidden=true;
    $('profile-audit-tools').hidden=true;$('profile-audit-tools').open=false;
    $('login-audit-rows').replaceChildren();
    $('profile-form').reset();$('profile-email').textContent='';
    $('profile-status').textContent='';$('login-audit-status').textContent='';
    const privatePages=['page-profile','page-login-audit','page-audit-trail'].map(id=>$(id)).filter(Boolean);
    const wasPrivate=privatePages.some(page=>page.classList.contains('active'));
    privatePages.forEach(page=>page.classList.remove('active'));
    if(wasPrivate)$('page-roster')?.classList.add('active');
  }
  async function sync(){
    clear();
    // Time-limited (falls back to the saved session), so a hung request to the
    // sign-in service cannot stop the app from opening.
    const u=window.authUserQuick?await window.authUserQuick():await SB.auth.getUser().then(r=>r.data?.user||null).catch(()=>null);
    if(!u)return;
    user=u;
    window.StaffAccess?.set(user);
    window.ClinicAccess?.start(SB,user.id);
    installPreview();
    const leaving=maybeOpen2027();
    watchLaunch();watchTicks();
    $('profile-email').textContent=user.email||'';
    $('profile-name').value=user.user_metadata?.full_name||'';
    $('login-audit-button').hidden=!isAdmin();
    $('profile-audit-tools').hidden=!isAdmin();
    // Let the rest of the app re-apply admin-gated visibility (roster OT/TIL).
    try{window.applyRosterOTTILVisibility&&window.applyRosterOTTILVisibility();}catch(e){}
    if(!leaving&&!in2027())window.StaffAccess?.welcome(SB,user,signOut);   // a new staff member chooses their own password first
  }
  /* A sign-in can end by itself: the nurse signed out on another computer, or this one was off for long. The clinic's
     data opens only to signed-in nurses, so the page is covered and the same nurse signs in again on the spot: what was
     typed stays. Inside Stoma Roster 2027 the outer page does this. */
  function heard(event,session){
    const box=$('signin-again');
    if(session?.user&&box){   // signed in again, here or in another tab; somebody else starts with a fresh page
      if(session.user.id!==user?.id){location.reload();return;}
      box.close();box.remove();
      try{stopClinicRealtime();startClinicRealtime();}catch(e){}   // live updates again, and what changed meanwhile
      return;
    }
    if(event!=='SIGNED_OUT'||box||getComputedStyle($('app')).display==='none'||in2027())return;
    if(user)askAgain();
    else{$('app').style.display='none';$('login-screen').style.display='flex';}   // still opening, or Sign Out was pressed
  }
  function askAgain(){
    const box=document.createElement('dialog');box.id='signin-again';box.setAttribute('aria-labelledby','sa-title');
    box.innerHTML='<form class="lc"><h1 id="sa-title">You have been signed out</h1><p>Sign in again to carry on.<br>What you typed is still here.</p>'
      +'<input type="email" id="sa-email" autocomplete="username" aria-label="Clinic email" readonly>'
      +'<input type="password" id="sa-pass" autocomplete="current-password" aria-label="Password" placeholder="Password" required>'
      +'<button class="btn-li">Sign In</button><div class="lerr" id="sa-err" role="alert"></div><button type="button" class="sa-other">Open the sign-in page instead</button></form>';
    document.body.append(box);
    const form=box.firstChild,pass=$('sa-pass');$('sa-email').value=user.email||'';
    box.addEventListener('cancel',e=>e.preventDefault());
    box.addEventListener('close',()=>{if(box.isConnected)box.showModal();});   // only signing in closes it
    form.onsubmit=async e=>{
      e.preventDefault();
      const go=form.querySelector('.btn-li');go.disabled=true;$('sa-err').textContent='';
      const {data,error}=await SB.auth.signInWithPassword({email:user.email,password:pass.value}).catch(error=>({error}));
      go.disabled=false;
      if(!error)return heard('SIGNED_IN',data);
      $('sa-err').textContent=/invalid/i.test(error.message||'')?'Wrong password. Try again.':'Not signed in. Check the connection and try again.';pass.select();
    };
    form.querySelector('.sa-other').onclick=signInPage;
    box.showModal();pass.focus();
  }
  // A request was refused as "not signed in": ask again when no sign-in is left (not when only the connection is down).
  const refused=()=>SB.auth.getSession().then(({data,error})=>{if(!data?.session&&error?.name!=='AuthRetryableFetchError')heard('SIGNED_OUT');}).catch(()=>{});
  async function save(event){
    event.preventDefault();
    const button=$('profile-save'),status=$('profile-status');
    const password=$('profile-password').value,confirm=$('profile-confirm').value;
    status.textContent='';
    if(password!==confirm){status.textContent='The new passwords do not match.';return;}
    if(password&&password.length<8){status.textContent='Use at least 8 characters for your new password.';return;}
    button.disabled=true;
    try{
      const {data:verified,error:verifyError}=await SB.auth.getUser();
      if(verifyError||!verified?.user||verified.user.id!==user?.id)throw new Error('Please sign in again before updating your profile.');
      const changes={data:{full_name:$('profile-name').value.trim()}};
      if(password)changes.password=password;
      const {data,error}=await SB.auth.updateUser(changes);
      if(error)throw error;
      user=data.user;
      $('profile-password').value='';$('profile-confirm').value='';
      status.textContent=password?'Profile and password updated.':'Profile updated.';
    }catch(error){status.textContent=error.message||'Could not update your profile. Please try again.';}
    finally{button.disabled=false;}
  }
  async function audit(delta=0){
    if(!isAdmin())return;
    const token=++request,owner=user.id;
    offset=Math.max(0,offset+delta);
    const status=$('login-audit-status'),body=$('login-audit-rows');
    body.replaceChildren();status.textContent='Loading app visits…';
    $('login-audit-prev').disabled=true;$('login-audit-next').disabled=true;
    try{
      const {data,error}=await SB.from('clinic_app_access')
        .select('id,nurse_name,email,accessed_at,last_activity_at').order('accessed_at',{ascending:false})
        .order('id',{ascending:false}).range(offset,offset+50);
      if(token!==request||user?.id!==owner||!isAdmin())return;
      if(error)throw error;
      const rows=data||[];
      for(const row of rows.slice(0,50)){
        const tr=document.createElement('tr');
        for(const text of [row.nurse_name,row.email,...[row.accessed_at,row.last_activity_at].map(time=>new Date(time).toLocaleString('en-GB',{timeZone:'Europe/Malta',dateStyle:'medium',timeStyle:'medium'}))]){
          const td=document.createElement('td');td.textContent=text;tr.append(td);
        }
        body.append(tr);
      }
      status.textContent=rows.length?`Showing ${offset+1}–${offset+Math.min(rows.length,50)}. Times shown in Malta time.`:'No app visits recorded in this range.';
      $('login-audit-prev').disabled=offset===0;$('login-audit-next').disabled=rows.length<=50;
    }catch(error){if(token===request)status.textContent='Unable to load app access audit. Please refresh and try again.';}
  }
  function openProfile(){ $('profile-audit-tools').open=false; $('profile-password').value='';$('profile-confirm').value='';$('profile-status').textContent=''; }
  // Testing mode (see RosterVersion.testing): only for the server-verified account.
  const testing=()=>!!user&&!!window.RosterVersion&&!!RosterVersion.testing&&RosterVersion.testing(user);
  return {sync,clear,save,audit,isJason,isAdmin,openProfile,testing,heard,refused,signOut};
})();
