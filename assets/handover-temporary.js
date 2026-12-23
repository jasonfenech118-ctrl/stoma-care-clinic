/* Temporary patients on the Handover: someone the team is seeing who is not in the
   Patient Registry and should not be added to it. They are rows of a small table of
   their own (sql/add-handover-temporary-patients.sql). Only the Handover reads it, the
   page Temporary Patients, and Today in Stoma Roster 2027 (WSData.temporary), so they
   cannot turn up in the registry, a search, a count of patients or a report.

   The Handover (index.html, the current version and Stoma Roster 2027 alike) asks
   for them while it loads, sorts them in with the ward's rows and draws each with
   rowHTML(); the print and the saved daily sheet read them from there like any row.
   So that nobody the clinic follows is left out of the registry, the window says
   plainly what a temporary patient is, sends an ID card already in the registry to
   its record, and the row reminds the team after a few days.
   Taking one off the Handover deletes nothing: the page Temporary Patients (page())
   lists everyone ever added, and who of them is in the registry by now.
   Until the table is in the database the Handover works as before, and the button
   says what is missing. */
(function(){
  'use strict';
  const TABLE='handover_temporary_patients',SQL_FILE='sql/add-handover-temporary-patients.sql',LATE_DAYS=3;
  const $=id=>document.getElementById(id);
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const list=x=>Array.isArray(x)?x:[];
  const txt=x=>String(x??'').trim();
  const nameOf=r=>[r&&r.first_name,r&&r.surname].map(txt).filter(Boolean).join(' ')||'This patient';
  const whereOf=r=>[txt(r&&r.ward),txt(r&&r.bed)].filter(Boolean).join(' - ');
  const card=v=>normaliseIdCard(v);   // the registry's own way of comparing ID cards
  const plain=v=>txt(v).normalize('NFD').toLowerCase().replace(/ħ/g,'h').replace(/[^\p{L}\p{N}]/gu,'');
  const dayOf=x=>{const d=new Date(x);if(!x||isNaN(d))return '';try{return d.toLocaleDateString('sv-SE',{timeZone:'Europe/Malta'});}catch(_){return String(x).slice(0,10);}};
  const shortDay=x=>{const d=dayOf(x);return d?fmtShortDate(d):'';};
  const daysOn=r=>{const d=dayOf(r.created_at);return d?Math.round((Date.parse(TODAY)-Date.parse(d))/864e5):0;};

  // ── Reading ──
  let rows=[],state='',checked=0;   // state: '' not read yet, 'ready', 'missing' (no table yet) or 'failed'
  const missing=e=>!!e&&(e.code==='42P01'||e.code==='PGRST205'||/handover_temporary_patients['"]?\s+(?:does not exist|in the schema cache)/i.test(String(e.message||'')));
  async function read(again){
    // Asked again after five minutes, so running the SQL is noticed without a request on every refresh.
    if(!again&&state==='missing'&&Date.now()-checked<5*60*1000)return;
    if(again)try{sbReadCache.clear(TABLE);}catch(_){}   // as it is now, not as it was read a minute ago
    try{
      const {data,error}=await SB.from(TABLE).select('*').is('removed_at',null).order('created_at',{ascending:true});
      if(!error){state='ready';rows=list(data);return;}
      if(missing(error)){state='missing';checked=Date.now();rows=[];return;}
    }catch(_){}
    state='failed';   // what was read before stays on the sheet, with a note that it may be old
  }
  /* The people on the Handover only, shaped as the Handover's rows. inpatients:
     the registry patients on the sheet now. Never throws: the sheet loads without them. */
  async function load(inpatients){
    await read();
    try{await settle(list(inpatients));}catch(_){}
    return rows.map(r=>({_temporary:r,first_name:r.first_name,surname:r.surname,id_card:r.id_card,inpatient_ward:r.ward,inpatient_bed:r.bed}));
  }
  /* Someone added here who was admitted from their own record since is on the sheet
     as an inpatient: the note typed here moves to that row and this row goes, so
     nobody is listed twice. Only when the ID card AND the surname agree — a mistyped
     ID card must never move one patient's note to another. */
  async function settle(inpatients){
    const left=[];
    for(const r of rows){
      delete r._clash;
      const key=card(r.id_card),twin=key&&inpatients.find(p=>card(p.id_card)===key);
      if(!twin){left.push(r);continue;}
      if(plain(twin.surname)!==plain(r.surname)){r._clash=nameOf(twin);left.push(r);continue;}
      try{
        const note=txt(r.notes);
        if(note){
          // The note on that row now, not the copy read when the sheet began to load.
          try{sbReadCache.clear('patients');}catch(_){}
          const now=await SB.from('patients').select('id,inpatient_nurse_notes').eq('id',twin.id).maybeSingle();
          if(now.error)throw now.error;
          const had=txt(now.data&&now.data.inpatient_nurse_notes);
          twin.inpatient_nurse_notes=had;
          if(!had.includes(note)){
            const notes=[had,note].filter(Boolean).join('\n');
            const {error}=await SB.from('patients').update({inpatient_nurse_notes:notes}).eq('id',twin.id);
            if(error)throw error;
            twin.inpatient_nurse_notes=notes;
          }
        }
        const {error}=await SB.from(TABLE).update({removed_at:new Date().toISOString(),removed_reason:'registered'}).eq('id',r.id).is('removed_at',null);
        if(error)throw error;
        toast(nameOf(r)+' is on the Handover as an inpatient now. The temporary row was taken off'+(note?' and its note moved to their row.':'.'));
      }catch(_){left.push(r);}   // kept, and tried again at the next refresh
    }
    rows=left;
  }
  const warningHTML=()=>state!=='failed'?'':'<div class="report-note hv-temp-warning" role="alert">⚠️ The temporary patients could not be '+(rows.length?'refreshed, so they may have changed':'loaded')+'. Press <strong>Refresh</strong> to try again.</div>';

  // ── The row, in the same columns as every other patient ──
  function rowHTML(p,cls){
    const r=p._temporary,by=txt(r.created_by_name)?' by '+esc(r.created_by_name):'',days=daysOn(r),hospital=wardHospitalLabel(r.ward);
    return `<tr class="${cls||''} hv-temp" data-temp-id="${esc(r.id)}">
    <td class="hv-wb" data-label="Ward" style="${wardBlockStyle(r.ward)}" title="${esc(wardBlockTitle(r.ward))}"><div class="hv-wbin"><input type="text" class="hv-inp hv-ward" value="${esc(r.ward)}" placeholder="Ward" maxlength="60"
      oninput="this.value=this.value.toUpperCase();fitWardBed(this)" onchange="recolourWardCell(this);HandoverTemporary.field(this,'ward')"/><span
      class="hv-dash">-</span><input type="text" class="hv-inp hv-bed" value="${esc(r.bed)}" placeholder="Bed" maxlength="20"
      oninput="fitWardBed(this)" onchange="HandoverTemporary.field(this,'bed')"/></div>${hospital?`<div class="hv-ward-hosp">${esc(hospital)}</div>`:''}</td>
    ${handoverIdCellHTML(r.id_card)}
    <td data-label="Surname"><strong>${esc(r.surname)}</strong> <span class="fistula-tag hv-temp-tag" title="Not in the Patient Registry — on the Handover only">TEMPORARY</span></td>
    <td data-label="First name">${esc(r.first_name)}</td>
    <td data-label="Appliance + notes" class="hv-appl-cell${hvIsInfectionNote(r.notes)?' hv-inf':''}">
      <div class="hv-applwrap">
        <textarea class="hv-inp hv-note" rows="1" maxlength="8000" placeholder="Appliance and notes…"
          oninput="hvNoteInput(this)" onchange="HandoverTemporary.field(this,'notes')">${esc(r.notes)}</textarea>
        ${r._clash?`<div class="hv-temp-note">⚠️ ${esc(r._clash)} on this sheet has the same ID card — check the number.</div>`:''}
        ${days<LATE_DAYS?`<div class="hv-temp-line">Not in the registry · added ${esc(shortDay(r.created_at))}${by}</div>`
          :`<div class="hv-temp-note">⚠️ Temporary for ${days} days${by?', added'+by:''}. If the clinic is following them, press Add to registry.</div>`}
      </div></td>
    <td data-label="Discharge letter">—</td>
    <td data-label="Schedule 5 permit">—</td>
    <td class="hv-actions-cell"><div class="followup-actions">
      <button type="button" class="ncb-btn" style="background:#e8f1fb;color:#0b5aa2;" data-hvt="edit" title="Correct the name, ID card, ward or bed">✏️ Edit</button>
      <button type="button" class="ncb-btn" style="background:#e8f5ee;color:#127a3e;" data-hvt="register" title="The clinic will follow them: opens Add Patient with these details filled in">👤 Add to registry</button>
      <button type="button" class="ncb-btn" style="background:#fdecea;color:#c0392b;" data-hvt="off" title="Take this temporary patient off the Handover">✕ Take off</button>
    </div></td>
  </tr>`;
  }
  const byId=id=>rows.find(r=>String(r.id)===String(id));

  // ── Saving ──
  const why=e=>{
    const m=String(e&&e.message||e||'');
    if(missing(e))return 'The clinic database needs one step first: run '+SQL_FILE+' once in Supabase.';
    if(/^PGRST30/.test(e&&e.code||'')||/\bjwt\b|sign in to/i.test(m))return 'Your sign-in has ended. Sign in again, then save.';
    if(/row-level security|permission denied/i.test(m))return 'Your sign-in does not allow this. Refresh the page and sign in again.';
    return !m||m.length>160||m.includes('<')?'The clinic server did not answer clearly. Try again.':m;
  };
  const GONE='This temporary patient is no longer on the Handover: a colleague took them off.';
  async function change(id,patch){
    const {data,error}=await SB.from(TABLE).update(patch).eq('id',id).is('removed_at',null).select('*');
    if(error)throw error;
    if(!list(data).length)throw new Error(GONE);
    const r=byId(id);if(r)Object.assign(r,data[0]);
    return data[0];
  }
  // Ward, bed and notes save when the nurse leaves the box, as on every row.
  async function field(el,key){
    const tr=el.closest('tr'),id=tr&&tr.dataset.tempId;if(!id)return false;
    const value=key==='ward'?txt(el.value).toUpperCase():txt(el.value);
    try{await change(id,{[key]:value});return true;}
    catch(e){alert('Could not save the change to this temporary patient: '+why(e));if(e.message===GONE)loadHandover();return false;}
  }

  // ── The windows ──
  let view=null;
  const setGuard=g=>{if(typeof modalCloseGuard!=='undefined')modalCloseGuard=g;};
  function show(html,v,guard){
    const mb=$('mb');if(!mb)return;
    document.querySelectorAll('.hs-undo').forEach(x=>x.remove());   // on a phone it would lie over this window's buttons
    view={...v,busy:false};mb.className='mb hvt-dialog'+(v.kind==='form'?' hvt-form':'');mb.innerHTML=html;
    setGuard(()=>!view?.busy&&(!guard||guard()));openMo();
    // On a phone or tablet the keyboard would cover the window before it is read.
    if(!matchMedia('(pointer:coarse)').matches)mb.querySelector('[data-first]')?.focus({preventScroll:true});
  }
  // Only this file's own window: it may have been closed already, with another one open by now.
  function hide(){
    const mine=$('mo')?.classList.contains('open')&&$('mb')?.classList.contains('hvt-dialog');view=null;
    if(mine){setGuard(null);closeModal();}
  }
  function say(html){const el=$('hvt-msg');if(!el)return;el.innerHTML=html||'';el.hidden=!html;if(html)try{el.scrollIntoView({block:'nearest'});}catch(_){}}
  function busy(on,label){
    if(!view)return;view.busy=on;
    document.querySelectorAll('#mb button,#mb input,#mb select,#mb textarea').forEach(el=>{el.disabled=on;});
    const b=$('hvt-save');if(b)b.textContent=on?label||'Saving…':view.label;
  }
  function toast(msg,undo){
    if(undo&&typeof hsUndoToast==='function')return hsUndoToast(msg,undo);
    document.querySelectorAll('.hs-undo').forEach(x=>x.remove());
    const t=document.createElement('div');t.className='hs-undo';t.setAttribute('role','status');t.textContent=msg;
    document.body.appendChild(t);setTimeout(()=>t.remove(),12000);
  }
  function missingWindow(){
    show(`<h2>Temporary patients are not switched on yet</h2>
      <div class="msub">The clinic database needs one small step first. Run <strong>${SQL_FILE}</strong> once in Supabase, then press the button again. The rest of the Handover works as usual.</div>
      <div class="mact"><button type="button" class="btn-save" data-hvt="cancel" data-first>Close</button></div>`,{});
  }
  const FIELDS={id_card:'hvt-idcard',surname:'hvt-surname',first_name:'hvt-first',ward:'hvt-ward',bed:'hvt-bed',notes:'hvt-notes'};
  function typed(){
    const v={};Object.keys(FIELDS).forEach(k=>{v[k]=txt($(FIELDS[k])?.value);});
    v.ward=v.ward==='__add__'?'':v.ward.toUpperCase();v.id_card=card(v.id_card);   // stored as the registry stores it
    return v;
  }
  const who=v=>JSON.stringify([card(v.id_card),plain(v.surname),plain(v.first_name)]);

  let opening=false;
  async function open(id,from){   // from: somebody added before, on the Handover again
    if(opening)return;opening=true;
    try{
      if(state!=='ready')await read(true);
      if(state==='missing')return missingWindow();
      const r=id?byId(id):null;if(id&&!r)return;
      const label=r?'Save changes':'Add as temporary',p=r||from||{};
      const name=(id,label,value,max)=>`<div class="fg"><label for="${id}">${label}</label><input type="text" id="${id}" maxlength="${max}" autocomplete="off" value="${esc(value)}" oninput="if(!event.isComposing)formatPatientIdentityInput(this,'name')"/></div>`;
      show(`<h2>${r?'Edit temporary patient':'Temporary patient'}</h2>
        <div class="hvt-banner"><div><strong>⚠️ TEMPORARY: not in the Patient Registry</strong>
          They show on the Handover, with no patient record and no follow-up. Their details are kept separately, in Temporary Patients.</div>
          <button type="button" class="ncb-btn hvt-instead" data-hvt="instead">Clinic patient? Add to the registry instead</button></div>
        <div class="edit-seen-grid hvt-grid">
          <div class="fg"><label for="hvt-idcard">ID card <span class="hvt-hint">(if known)</span></label><input type="text" id="hvt-idcard" maxlength="40" autocomplete="off" value="${esc(p.id_card)}"${r?'':' data-first'} oninput="if(!event.isComposing)formatPatientIdentityInput(this,'id')" onchange="HandoverTemporary.idTyped()"/></div>
          ${name('hvt-surname','Surname *',p.surname,80)}${name('hvt-first','First name',p.first_name,80)}
          <div class="fg"><label for="hvt-ward">Ward *</label><select id="hvt-ward" onchange="optionAdd(this,'Enter the ward or place')">${wardOptions(p.ward)}<option value="__add__">＋ Another ward or place…</option></select></div>
          <div class="fg"><label for="hvt-bed">Bed</label><input type="text" id="hvt-bed" maxlength="20" autocomplete="off" value="${esc(p.bed)}" placeholder="e.g. 15"/></div>
          <div class="fg hvt-wide"><label for="hvt-notes">Note</label><textarea id="hvt-notes" rows="2" maxlength="8000" placeholder="Appliance, and what the next nurse needs to know">${esc(p.notes)}</textarea></div>
        </div>
        <div id="hvt-msg" class="registry-lookup-note new hvt-msg" role="alert" hidden></div>
        <div class="mact"><button type="button" class="btn-cancel" data-hvt="cancel">Cancel</button><button type="button" class="btn-save" id="hvt-save" data-hvt="save">${label}</button></div>`,
        {kind:'form',id:r?r.id:'',newId:crypto.randomUUID(),label},()=>!view||JSON.stringify(typed())===view.was||confirm(r?'Close without saving the changes?':'Close without adding this patient?'));
      view.was=JSON.stringify(typed());if(r)view.agreed=who(typed());
    }finally{opening=false;}
  }
  /* What is known already about the person typed in. stop: it is not saved.
     ask: the nurse is told, and pressing the button again saves it. */
  async function known(v){
    const key=card(v.id_card),mine=String(view.id||view.newId);   // this window's own row, also when only the answer to its save was lost
    await read(true);   // a colleague may be adding the same person now
    const others=rows.filter(r=>String(r.id)!==mine);
    // The registry's rows on the sheet: inpatients, and those waiting for surgery or a reversal.
    const sheet=[...document.querySelectorAll('#hv-table tbody tr:not(.hv-temp)')].filter(tr=>tr._handoverPrintPatient)
      .map(tr=>{const p=tr._handoverPrintPatient;return {...p,ward:p.inpatient_ward,bed:p.inpatient_bed,waiting:tr.classList.contains('hv-awaiting')};});
    const called=p=>`<strong>${esc(nameOf(p))}</strong>${p.waiting?' (waiting for surgery)':whereOf(p)?' ('+esc(whereOf(p))+')':''}`;
    const theirRecord=p=>`<button type="button" class="ncb-btn hvt-open" data-hvt="record" data-pid="${esc(p.id)}">Open their record</button>`;
    if(key){
      const twin=others.find(r=>card(r.id_card)===key);
      if(twin)return {stop:`⚠️ ${called(twin)} is already on the Handover as a temporary patient with this ID card.`};
      const here=sheet.find(p=>card(p.id_card)===key);
      if(here&&!here.waiting)return {stop:`⚠️ ${called(here)} has this ID card and is already on the Handover. Write the note on their own row.`};
      const {matches,error}=await findRegistryPatientsByIdCard(v.id_card);
      if(error)return {ask:'⚠️ The registry could not be checked for this ID card.'};
      if(matches.length)return {stop:`⚠️ This ID card is in the registry: ${called(matches[0])}. They are not a temporary patient: open their record and press ＋ Open inpatient visit. ${theirRecord(matches[0])}`};
      if(here)return {ask:`⚠️ ${called(here)} has this ID card and is already at the top of the Handover.`};
    }
    const same=others.concat(sheet).find(p=>plain(p.surname)===plain(v.surname)&&plain(p.first_name)===plain(v.first_name));
    if(same)return {ask:`⚠️ ${called(same)} is already on the Handover${txt(same.created_by_name)?', added by '+esc(same.created_by_name):''}. Is this another person?`};
    if(!key&&v.first_name){   // without an ID card, the name is all there is to look for
      const like=x=>x.replace(/[\\%_*]/g,'\\$&');
      const {data,error}=await SB.from('patients').select('id,first_name,surname,id_card').ilike('surname',like(v.surname)).ilike('first_name',like(v.first_name)).limit(5);
      if(!error&&list(data).length)return {ask:`⚠️ The registry has ${called(data[0])}, ID card ${esc(txt(data[0].id_card)||'not recorded')}${data.length>1?', and others with this name':''}. Write the ID card to be sure this is not the same person. ${theirRecord(data[0])}`};
    }
    return {};
  }
  // Told as soon as the ID card is written, before the rest is typed.
  async function idTyped(){
    const v=view;if(!v||v.busy||v.kind!=='form')return;
    say('');const row=typed(),key=card(row.id_card);if(!key)return;
    let k={};try{k=await known(row);}catch(_){}
    if(k.stop&&view===v&&!v.busy&&card($('hvt-idcard')?.value)===key)say(k.stop);
  }
  function complete(row){
    say('');
    if(row.surname&&row.ward)return true;
    say(row.surname?'Choose the ward.':'Write the surname.');$(row.surname?'hvt-ward':'hvt-surname')?.focus();
    return false;
  }
  async function save(){
    const v=view;if(!v||v.busy||v.kind!=='form')return;
    const row=typed();if(!complete(row))return;
    if(v.agreed!==who(row)){
      busy(true,'Checking…');
      let k;try{k=await known(row);}catch(_){k={ask:'⚠️ The registry could not be checked.'};}
      if(view!==v)return;
      if(k.stop){busy(false);say(k.stop);return;}
      if(k.ask){v.agreed=who(row);v.label=v.id?'Save anyway':'Add anyway';busy(false);say(k.ask);return;}
    }
    busy(true);
    try{
      const saved=v.id?await change(v.id,row):await add(v.newId,row);
      if(view!==v)return;
      hide();await loadHandover();point(saved.id);
    }catch(e){
      if(view!==v)return;
      busy(false);say('⚠️ Not saved. '+esc(why(e)));
      if(e.message===GONE)loadHandover();
    }
  }
  // The id is made by this window, so pressing the button twice cannot add the person twice.
  async function add(id,row){
    const {data,error}=await SB.from(TABLE).insert({id,...row}).select('*');
    if(error&&error.code==='23505')return change(id,row);
    if(error)throw error;
    return list(data)[0]||{id,...row};
  }
  // Shows the nurse where the row is.
  function point(id){
    const tr=[...document.querySelectorAll('#hv-table tr[data-temp-id]')].find(x=>x.dataset.tempId===String(id));if(!tr)return;
    try{tr.scrollIntoView({block:'center'});}catch(_){}
    tr.classList.add('hv-temp-new');setTimeout(()=>tr.classList.remove('hv-temp-new'),2500);
  }

  function askOff(id){
    const r=byId(id);if(!r)return;
    show(`<h2>Take ${esc(nameOf(r))} off the Handover?</h2>
      <div class="msub">${whereOf(r)?esc(whereOf(r))+'. ':''}They are <strong>not in the Patient Registry</strong>. If the clinic will follow them, keep them and press <strong>Add to registry</strong> on their row. Their details stay in <strong>Temporary Patients</strong>.</div>
      <div id="hvt-msg" class="registry-lookup-note error hvt-msg" role="alert" hidden></div>
      <div class="mact"><button type="button" class="btn-cancel" data-hvt="cancel" data-first>Keep</button><button type="button" class="btn-save" style="background:#b91c1c;" id="hvt-save" data-hvt="off-yes">Take off</button></div>`,{kind:'off',id:r.id,label:'Take off'});
  }
  async function takeOff(){
    const v=view;if(!v||v.busy||v.kind!=='off')return;
    const r=byId(v.id),name=nameOf(r);busy(true,'Taking off…');
    try{
      const {error}=await SB.from(TABLE).update({removed_at:new Date().toISOString(),removed_reason:'taken_off'}).eq('id',v.id).is('removed_at',null);
      if(error)throw error;
      if(view===v)hide();
      await loadHandover();
      toast(name+' was taken off the Handover. Their details are kept in Temporary Patients.',()=>putBack(v.id));
    }catch(e){if(view===v){busy(false);say('⚠️ Not done. '+esc(why(e)));}}
  }
  async function putBack(id){
    try{
      const {error}=await SB.from(TABLE).update({removed_at:null}).eq('id',id);if(error)throw error;
      hide();await loadHandover();point(id);
    }catch(e){alert('Could not put this patient back: '+why(e));}
  }
  // ── To the registry after all: Add Patient, with what is known filled in ──
  let carry=null;   // the ward, bed and note that follow them to their inpatient visit
  function addPatientPage(v,tempId){
    switchTab('add-patient');
    [['ap-idcard',v.id_card],['ap-surname',v.surname],['ap-first',v.first_name]].forEach(([field,value])=>{const el=$(field);if(el&&value)el.value=value;});
    carry={tempId,off:!!v.removed_at,surname:txt(v.surname),ward:txt(v.ward),bed:txt(v.bed),notes:txt(v.notes),since:v.created_at};
    // While this note is on the form it is their form; Clear form takes it away.
    const box=document.createElement('div');box.id='ap-temp';box.className='registry-lookup-note found hvt-carry';
    const back=(act,label)=>`<button type="button" class="ncb-btn hvt-open" data-hvt="${act}">${label}</button>`;
    box.innerHTML=carry.off?`Adding to the <strong>Patient Registry</strong>, from Temporary Patients.${carry.notes?`<div class="hvt-text">Their note there: ${esc(carry.notes)}</div>`:''} ${back('list','Back to Temporary Patients')}`
      :`Adding to the <strong>Patient Registry</strong>, from the Handover. Once added, their inpatient visit opens${carry.ward?' with the ward and bed filled in':''}, and they are on the Handover as an inpatient. ${back('handover','Back to the Handover')}`;
    $('ap-body')?.querySelector('.ap-card')?.prepend(box);
    window.scrollTo(0,0);   // the page before was read further down
  }
  async function toRegistry(id){
    const r=byId(id)||keptById(id);if(!r)return;
    const {matches}=card(r.id_card)?await findRegistryPatientsByIdCard(r.id_card):{};
    if(!list(matches).length)return addPatientPage(r,r.id);
    show(`<h2>Already in the registry</h2>
      <div class="msub">This ID card belongs to <strong>${esc(nameOf(matches[0]))}</strong>. ${r.removed_at?'Nothing needs to be added.':'Open their record and press <strong>＋ Open inpatient visit</strong>. If it is the same person, this temporary row then goes by itself and its note moves to their row.'}</div>
      <div class="mact"><button type="button" class="btn-cancel" data-hvt="cancel">Cancel</button><button type="button" class="btn-save" data-first data-hvt="record" data-pid="${esc(matches[0].id)}">Open their record</button></div>`,{});
  }
  // From the window: what was typed goes along, so nothing is typed twice. A row that
  // is on the sheet already takes the corrections first.
  async function instead(){
    const v=view;if(!v||v.busy)return;
    const row=typed();
    if(!v.id){hide();addPatientPage(row,'');return;}
    if(JSON.stringify(row)!==v.was){
      if(!complete(row))return;
      busy(true);
      try{await change(v.id,row);}catch(e){if(view===v){busy(false);say('⚠️ Not saved. '+esc(why(e)));}return;}
      if(view!==v)return;
      loadHandover();
    }
    hide();toRegistry(v.id);
  }
  // Called by saveNewPatient() in index.html when the form was opened from here.
  async function registered(pid,saved){
    const c=carry;carry=null;if(!c)return;
    // The temporary row takes the details that were registered, so it is known as the same person from now on.
    if(c.tempId)try{await SB.from(TABLE).update({id_card:txt(saved.id_card),surname:txt(saved.surname)||c.surname,first_name:txt(saved.first_name)}).eq('id',c.tempId);}catch(_){}
    if(c.off)return;   // no longer on the ward: registered, without an inpatient visit
    try{
      if(c.notes){const {error}=await SB.from('patients').update({inpatient_nurse_notes:c.notes}).eq('id',pid);if(error)throw error;}
      const {data:pat}=await fetchPatientById(pid);
      await openInpatientVisitFor(pid,pat||null,dayOf(c.since)||TODAY);
      if(ivWizard&&ivWizard.pid===pid){ivWizard.ward=c.ward;ivWizard.bed=c.bed;renderInpatientStep();}
    }catch(e){alert('The patient was added to the registry. Open their record and press ＋ Open inpatient visit to put them on the Handover.'+(c.notes?'\n\nNote for their row: '+c.notes:''));}
  }

  // ── Temporary Patients: the page where everyone ever added is kept ──
  let kept=null,registry=null,asked=0;   // registry: ID card → patient; null not read yet, false could not be read
  const onPage=name=>!!$('page-'+name)?.classList.contains('active');
  const keptById=id=>list(kept).find(r=>String(r.id)===String(id));
  const patientOf=r=>registry?registry.get(card(r.id_card)):undefined;
  const clock=x=>{const d=new Date(x);return !x||isNaN(d)?'':d.toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Malta'});};
  const readAll=async query=>{try{return await fetchAllRows(query);}catch(error){return {rows:[],error};}};
  async function page(){
    const body=$('temporary-body'),mine=++asked;if(!body)return;
    if(!kept)body.innerHTML='<div class="report-note">Loading the temporary patients…</div>';
    const {rows:all,error}=await readAll(()=>SB.from(TABLE).select('*'));
    if(mine!==asked)return;
    if(error){
      kept=null;const bar=$('temporary-toolbar');if(bar)bar.hidden=true;
      body.innerHTML=missing(error)?handoverMissingHTML('Temporary patients are not switched on yet. Run <strong>'+SQL_FILE+'</strong> once in Supabase, then press Refresh.')
        :'<div class="report-note" role="alert">The temporary patients could not be loaded. Nothing is lost: press <strong>Refresh</strong> to try again.<br><small>'+esc(why(error))+'</small></div>';
      return;
    }
    // On the Handover now first, then the ones taken off last.
    const at=r=>String(r.removed_at||r.created_at);
    kept=list(all).sort((a,b)=>!!a.removed_at-!!b.removed_at||at(b).localeCompare(at(a)));
    draw();
    if(!kept.some(r=>card(r.id_card)))return;
    const found=await readAll(()=>SB.from('patients').select('id,id_card'));
    if(mine!==asked)return;
    registry=found.error?false:new Map(list(found.rows).filter(p=>card(p.id_card)).map(p=>[card(p.id_card),p]));
    draw();
  }
  function keptHTML(r){
    const theirs=patientOf(r),days=daysOn(r),hospital=wardHospitalLabel(r.ward);
    const cell=(label,html)=>`<td data-label="${label}"><div class="hvt-stack">${html}</div></td>`;
    const tag=(tone,label)=>`<span class="hvt-state ${tone}">${label}</span>`;
    const btn=(act,label,look,more)=>`<button type="button" class="ncb-btn hvt-act" style="${look}" data-hvt="${act}"${more||''}>${label}</button>`;
    const signed=(what,x,name)=>`<div>${what}<span class="hvt-day">${esc(shortDay(x))}</span><span class="hvt-sub">${esc([clock(x),txt(name)].filter(Boolean).join(', '))}</span></div>`;
    const blue='background:#e8f1fb;color:#0b5aa2;';
    return `<tr data-temp-id="${esc(r.id)}">
      <td data-label="Ward" style="${wardBlockStyle(r.ward)}" title="${esc(wardBlockTitle(r.ward))}"><div class="hvt-place">${esc(whereOf(r))||'—'}${hospital?`<div class="hv-ward-hosp">${esc(hospital)}</div>`:''}</div></td>
      ${handoverIdCellHTML(r.id_card)}
      <td data-label="Patient"><div><strong>${esc(r.surname)}</strong> ${esc(r.first_name)}</div></td>
      <td data-label="Appliance + notes"><div class="hvt-text">${esc(r.notes)||'—'}</div></td>
      ${cell('Added',signed('',r.created_at,r.created_by_name))}
      ${cell('Handover',!r.removed_at?tag(days<LATE_DAYS?'good':'late','On it now'+(days<LATE_DAYS?'':', '+days+' days'))+btn('show','Show',blue,' title="Opens the Handover at their row"')
        :signed(r.removed_reason==='registered'?'Moved to their own record ':'Taken off ',r.removed_at,r.removed_by_name)+(theirs?'':btn('again','➕ Add again','background:#fff3e0;color:#7a3e00;',' title="On the Handover again, as a temporary patient"')))}
      ${cell('Patient Registry',theirs?tag('good','In the registry')+btn('record','Open their record',blue,` data-pid="${esc(theirs.id)}"`)
        :tag('plain',!card(r.id_card)?'No ID card to check':registry?'Not in the registry':registry===false?'Could not be checked':'Checking…')+btn('register','👤 Add to registry','background:#e8f5ee;color:#127a3e;',' title="The clinic will follow them: opens Add Patient with these details filled in"'))}
    </tr>`;
  }
  function draw(){
    const body=$('temporary-body'),bar=$('temporary-toolbar');if(!body||!kept)return;
    if(bar)bar.hidden=!kept.length;
    if(!kept.length){body.innerHTML=emptyStateHTML('⏳','No temporary patients yet','Everyone added with <strong>Temporary patient</strong> on the Handover is kept here, also after they are taken off.');return;}
    const words=txt($('temporary-search')?.value).split(/\s+/).map(plain).filter(Boolean),only=$('temporary-show')?.value||'all';
    const shown=kept.filter(r=>{
      if((only==='on'&&r.removed_at)||(only==='off'&&!r.removed_at)||(only==='out'&&patientOf(r))||(only==='in'&&!patientOf(r)))return false;
      const hay=[r.surname,r.first_name,r.id_card,r.ward,r.bed,r.notes,r.created_by_name,r.removed_by_name].map(plain).join(' ');
      return words.every(x=>hay.includes(x)||hay.includes(x.replace(/^0+(?=\d)/,'')));   // an ID card also with its zeros in front
    });
    const now=kept.filter(r=>!r.removed_at).length;
    body.innerHTML=!shown.length?emptyStateHTML('🔍','Nobody matches','Try another name, ID card or ward, or choose Everyone.')
      :`<div class="roster-wrap"><table class="hv-xl" id="temporary-table">
      <colgroup><col style="width:116px"><col style="width:104px"><col style="width:190px"><col><col style="width:128px"><col style="width:158px"><col style="width:158px"></colgroup>
      <thead>
        <tr class="hv-bannerrow"><th colspan="7"><span class="hv-date">Temporary Patients</span><span class="hv-count">${shown.length===kept.length?kept.length+' in all':shown.length+' of '+kept.length} · ${now} on the Handover now</span></th></tr>
        <tr><th>Ward</th><th>ID number</th><th>Patient</th><th>Appliance + notes</th><th>Added</th><th>Handover</th><th>Patient Registry</th></tr>
      </thead><tbody>${shown.map(keptHTML).join('')}</tbody></table></div>`;
  }
  // Adding is always done on the Handover, where the new row is seen.
  async function toHandover(){if(!onPage('handover'))await switchTab('handover');return onPage('handover');}
  const addNew=async()=>{if(await toHandover())open();};
  // Added again it is a new row, through the same window and its checks. Where they were is kept only for the same day.
  async function again(id){
    const r=keptById(id);if(!r||!await toHandover())return;
    open('',dayOf(r.removed_at)===TODAY?r:{...r,ward:'',bed:''});
  }

  document.addEventListener('click',async e=>{
    const b=e.target&&e.target.closest?e.target.closest('[data-hvt]'):null;if(!b)return;
    const id=b.closest('tr')?.dataset.tempId;
    switch(b.dataset.hvt){
      case 'edit':open(id);break;
      case 'register':toRegistry(id);break;
      case 'off':askOff(id);break;
      case 'off-yes':takeOff();break;
      case 'save':save();break;
      case 'instead':instead();break;
      case 'handover':switchTab('handover');break;
      case 'list':switchTab('temporary');break;
      case 'again':again(id);break;
      case 'show':if(await toHandover())point(id);break;
      case 'record':hide();openPatientRecord(b.dataset.pid);break;
      case 'cancel':if(closeModalGuarded())view=null;break;
    }
  });
  // Nothing about a patient stays in memory after signing out.
  try{SB.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){rows=[];state='';view=carry=kept=registry=null;}});}catch(_){}
  window.HandoverTemporary={load,rowHTML,warningHTML,field,open,idTyped,registered,page,draw,addNew};
  // On a slow connection the page can be drawn before this file arrives.
  if(onPage('temporary'))page();
  if(typeof handoverLoadVersion!=='undefined'&&handoverLoadVersion&&$('page-handover')?.classList.contains('active'))loadHandover();
})();
