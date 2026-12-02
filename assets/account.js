/* Profile controls and a server-protected login audit. Never store passwords. */
window.ClinicAccount=(()=>{
  const JASON_ID='dd084e24-e851-4243-883d-f6404299585c';
  let user=null,offset=0,request=0;
  const $=id=>document.getElementById(id);
  const isJason=()=>user?.id===JASON_ID;
  // Jacqueline Sammut is a co-administrator (matched by her account email, since
  // her user id is not hard-coded). isAdmin() gates the admin tools — the App
  // Access Audit here, and the roster Overtime / Time-in-Lieu sections.
  const isAdminEmail=()=>{const e=String(user?.email||'').trim().toLowerCase();return e==='jacqueline.sammut@gov.mt'||/jacqueline\.?sammut/.test(e);};
  const isAdmin=()=>isJason()||isAdminEmail();

  // Private, read-only interface preview; no new clinical data access.
  let previewEpoch=0;
  const previewKey='clinic-roster-preview-v2027';
  const sections=['Overview','Demographics','Surgical pathways','Complications','Appliances','Investigations','Oncology','Nursing outcomes','Quality of life','Service management','Predictive analytics','Research & AI','Data quality'];
  function closePreview(){previewEpoch++;$('roster-2027-dialog')?.remove();$('roster-2027-switch')?.remove();}
  function installPreview(){
    if(!isJason()||$('roster-2027-switch'))return;
    const b=document.createElement('button');b.id='roster-2027-switch';b.type='button';b.textContent='Switch to Stoma Roster 2027 Preview';
    b.style.cssText='display:block;margin:16px 0;padding:12px;border:0;border-radius:8px;background:#0d7377;color:white;font:inherit;font-weight:700;cursor:pointer';
    b.onclick=async()=>{
      const epoch=++previewEpoch;
      try{
        const {data,error}=await SB.auth.getUser();
        if(epoch!==previewEpoch||error||!isJason()||data?.user?.id!==JASON_ID)return;
        showPreview();
      }catch(e){if(epoch===previewEpoch)$('profile-status').textContent='Unable to verify preview access.';}
    };
    $('profile-audit-tools').before(b);
  }
  function showPreview(){
    if(!isJason()||$('roster-2027-dialog'))return;
    const d=document.createElement('dialog');d.id='roster-2027-dialog';
    d.style.cssText='position:fixed;inset:0;margin:auto;width:min(960px,96vw);max-height:92dvh;overflow:auto;border:1px solid #dde3ea;border-radius:16px;padding:20px;background:white;color:#17364c;box-shadow:0 0 0 100vmax #12304f88';
    const header=document.createElement('header');header.style.cssText='background:#12304f;color:white;padding:20px;border-radius:10px;margin-bottom:16px';
    const h=document.createElement('h2');h.textContent='STOMA ROSTER 2027';header.append(h);
    const sub=document.createElement('p');sub.textContent='Clinical Intelligence & Research Centre · Private preview';header.append(sub);d.append(header);
    const back=document.createElement('button');back.type='button';back.textContent='Return to current version';back.style.cssText='padding:10px;margin-bottom:16px;cursor:pointer';back.onclick=()=>d.close();d.append(back);
    const grid=document.createElement('div');grid.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr));gap:16px';
    const nav=document.createElement('nav');nav.setAttribute('aria-label','Preview analytics categories');
    const panel=document.createElement('section');panel.setAttribute('aria-live','polite');
    const title=document.createElement('h2'),note=document.createElement('p');note.style.marginTop='12px';panel.append(title,note);
    const buttons=[];
    function select(i){title.textContent=sections[i];note.textContent='Planned analytics dashboard. No clinical data is loaded in this preview.';buttons.forEach((b,j)=>{b.setAttribute('aria-pressed',String(i===j));b.style.background=i===j?'#0d7377':'#eef2f5';b.style.color=i===j?'white':'#17364c';});try{localStorage.setItem(previewKey,String(i));}catch(e){}}
    sections.forEach((name,i)=>{const b=document.createElement('button');b.type='button';b.textContent=name;b.style.cssText='display:block;width:100%;text-align:left;padding:12px;margin-bottom:6px;border:0;border-radius:8px;font:inherit;cursor:pointer';b.onclick=()=>select(i);buttons.push(b);nav.append(b);});
    grid.append(nav,panel);d.append(grid);document.body.append(d);
    d.addEventListener('close',()=>{d.remove();$('roster-2027-switch')?.focus();});
    let i=0;try{i=Number(localStorage.getItem(previewKey)||0);}catch(e){}select(Number.isInteger(i)&&i>=0&&i<sections.length?i:0);d.showModal();back.focus();
  }
  function clear(){
    closePreview();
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
  return {sync,clear,save,audit,isJason,isAdmin,openProfile};
})();
