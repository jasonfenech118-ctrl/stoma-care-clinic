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

  /* Stoma Roster 2027 — private preview, Jason's account only.
     The button appears on Jason's profile page only, and the switch is checked
     again with the server (the account id, never the name) at the moment it is
     pressed. The preferred version is remembered for the account; with 2027
     preferred, signing in opens the preview (add ?stay=1 to stay here). The
     preview page checks the account again itself and loads nothing for anyone
     else. Other nurses never see any of this. */
  let previewEpoch=0,redirectChecked=false;
  const RV=()=>window.RosterVersion;
  function removePreview(){previewEpoch++;$('roster-2027-switch')?.remove();}
  function installPreview(){
    if(!isJason()||!RV()||!RV().isAllowed(user)||$('roster-2027-switch'))return;
    const b=document.createElement('button');b.id='roster-2027-switch';b.type='button';b.className='btn-save';
    b.textContent='Switch to Stoma Roster 2027 (private preview)';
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
      if(error||!RV()||!RV().isAllowed(data?.user)){if(status)status.textContent='The 2027 preview is not available for this account.';return;}
      RV().write(data.user.id,{version:'2027'});
      await RV().toAccount(SB,data.user.id,0);
      if(epoch!==previewEpoch)return;
      location.href=RV().PAGE_2027;
    }catch(e){if(epoch===previewEpoch&&status)status.textContent='Could not open the 2027 preview. Please try again.';}
    finally{if(btn)btn.disabled=false;}
  }
  // On sign-in only: open the preview when the account prefers it.
  function maybeOpen2027(){
    if(redirectChecked)return;redirectChecked=true;
    if(!isJason()||!RV()||!RV().isAllowed(user))return;
    if(/[?&]stay=1\b/.test(location.search))return;
    if(RV().fromAccount(user).version==='2027')location.replace(RV().PAGE_2027);
  }
  function clear(){
    removePreview();
    if(typeof manualResetAccount==='function')manualResetAccount();
    const testingBanner=$('sr-testing-banner');if(testingBanner)testingBanner.hidden=true;
    window.ClinicAccess?.stop();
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
    const {data,error}=await SB.auth.getUser();
    if(error||!data?.user)return;
    user=data.user;
    window.ClinicAccess?.start(SB,user.id);
    installPreview();
    maybeOpen2027();
    $('profile-email').textContent=user.email||'';
    $('profile-name').value=user.user_metadata?.full_name||'';
    $('login-audit-button').hidden=!isAdmin();
    $('profile-audit-tools').hidden=!isAdmin();
    // Let the rest of the app re-apply admin-gated visibility (roster OT/TIL).
    try{window.applyRosterOTTILVisibility&&window.applyRosterOTTILVisibility();}catch(e){}
  }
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
  return {sync,clear,save,audit,isJason,isAdmin,openProfile,testing};
})();
