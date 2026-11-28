/* Missing sex — one patient after another (sub-tab beside Update Register, Jason only).
   Lists every patient whose sex is empty; tap Male or Female (or press M / F)
   and it is saved at once and the next patient shows. Skip leaves one for
   later; Back returns to the one before. Each save is in the audit trail. */
(function(root){
  'use strict';
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const db=()=>root.SB||(typeof SB!=='undefined'?SB:null);
  let st={list:[],i:0,done:0,busy:false};
  // A to Z by the name as shown (first name, then surname), letter by letter: Aa…, Ab…, Ac….
  const nameOf=p=>[p.first_name,p.surname].map(x=>String(x||'').trim()).filter(Boolean).join(' ').replace(/\s+/g,' ');
  const isJason=u=>/jason\.?fenech/i.test(String(u&&u.email||''));
  // Its sub-tab beside Update Register shows for Jason only.
  async function showCard(){
    let ok=false;try{const{data}=await db().auth.getUser();ok=isJason(data&&data.user);}catch(e){}
    if(ok===api.allowed)return;api.allowed=ok;
    try{if(root.renderSubTabs&&root.currentTabName)root.renderSubTabs(root.currentTabName());}catch(e){}
  }
  async function open(){
    const mb=root.document.getElementById('mb');if(!mb)return;
    mb.className='mb';mb.innerHTML='<h2>⚧ Missing sex</h2><p class="report-note">Finding the patients with no sex recorded…</p>';
    if(root.openMo)root.openMo();
    try{
      const r=await root.fetchAllRows(()=>db().from('patients').select('id,id_card,first_name,surname,date_of_birth,sex').order('id'));
      if(r.error)throw r.error;
      st={list:(r.rows||[]).filter(p=>!String(p.sex||'').trim()).sort((a,b)=>nameOf(a).localeCompare(nameOf(b),'en',{sensitivity:'base'})),i:0,done:0,busy:false};
      draw();
    }catch(e){mb.innerHTML='<h2>⚧ Missing sex</h2><div class="registry-lookup-note error">Could not load the patients: '+esc(e&&e.message||e)+'</div><div class="mact"><button class="btn-cancel" onclick="closeModal()">Close</button></div>';}
  }
  function draw(msg){
    const mb=root.document.getElementById('mb');if(!mb)return;
    const left=st.list.length-st.i;
    if(left<=0){
      mb.innerHTML='<h2>⚧ Missing sex</h2><div class="registry-lookup-note found">'+(st.list.length?'All done — '+st.done+' saved.':'Every patient has a sex recorded.')+'</div><div class="mact"><button class="btn-save" onclick="closeModal()">Close</button></div>';
      return;
    }
    const p=st.list[st.i],dob=/^\d{4}-\d{2}-\d{2}/.test(p.date_of_birth||'')?String(p.date_of_birth).slice(0,10).split('-').reverse().join('/'):'';
    mb.innerHTML='<h2>⚧ Missing sex</h2>'
      +'<p class="report-note" style="margin:2px 0 12px;">'+left+' left · '+st.done+' saved. Tap Male or Female (or press M / F) — it saves and shows the next patient.</p>'
      +'<div style="border:1px solid var(--border);border-radius:12px;padding:16px;margin-bottom:14px;">'
      +'<div style="font-size:22px;font-weight:800;color:var(--navy);">'+esc([p.first_name,p.surname].filter(Boolean).join(' ')||'(no name)')+'</div>'
      +'<div style="margin-top:4px;color:#475569;">ID '+esc(p.id_card||'—')+(dob?' · born '+esc(dob):'')+'</div></div>'
      +'<div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;">'
      +'<button class="btn-save" style="padding:16px;font-size:18px;" onclick="SexFill.set(\'Male\')"'+(st.busy?' disabled':'')+'>♂ Male</button>'
      +'<button class="btn-save" style="padding:16px;font-size:18px;background:#be185d;" onclick="SexFill.set(\'Female\')"'+(st.busy?' disabled':'')+'>♀ Female</button></div>'
      +(msg?'<div style="margin-top:10px;">'+msg+'</div>':'')
      +'<div class="mact"><button class="btn-cancel" onclick="closeModal()">Close</button>'
      +'<button class="btn-cancel" onclick="SexFill.back()"'+(st.i?'':' disabled')+'>‹ Back</button><button class="btn-cancel" onclick="SexFill.skip()">Skip ›</button></div>';
  }
  async function set(sex){
    const p=st.list[st.i];if(!p||st.busy)return;
    st.busy=true;draw();
    const res=root.updatePatientTolerant?await root.updatePatientTolerant(p.id,{sex}):await db().from('patients').update({sex}).eq('id',p.id);
    st.busy=false;
    if(res&&res.error){draw('<div class="registry-lookup-note error">Could not save: '+esc(res.error.message||res.error)+'</div>');return;}
    if(!p.sex)st.done++;
    p.sex=sex;
    try{root.logAudit&&root.logAudit({action:'update',entity:'patient',entity_id:p.id,patient_id:p.id,summary:'Sex recorded: '+sex});}catch(e){}
    st.i++;draw();
  }
  function skip(){if(st.i<st.list.length){st.i++;draw();}}
  function back(){if(st.i>0){st.i--;draw();}}
  root.document.addEventListener('keydown',e=>{
    const mb=root.document.getElementById('mb');if(!mb||!/Missing sex/.test(mb.textContent||'')||!root.document.querySelector('.mo.open'))return;
    if(e.target&&/input|textarea|select/i.test(e.target.tagName))return;
    const k=e.key.toLowerCase();if(k==='m'){e.preventDefault();set('Male');}else if(k==='f'){e.preventDefault();set('Female');}
  });
  const api={open,set,skip,back,showCard,allowed:false};root.SexFill=api;
  if(root.document.readyState!=='loading')setTimeout(showCard,0);else root.document.addEventListener('DOMContentLoaded',showCard);
})(window);
