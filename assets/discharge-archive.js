
const dischargeLetterWindows=new Map();
let dischargeArchiveContext=null,dischargeArchiveRequest=0,dischargeArchiveEditId=null;
// Saved letters are bulky (a full styled HTML document each), so they are stored
// gzip-compressed — roughly 6–8× smaller in Supabase. A "GZ:" prefix marks a
// compressed row; older plain-HTML rows are read back unchanged. If the browser
// has no CompressionStream the letter is stored as-is (still works, just larger).
async function dischargeCompress(html){
  try{
    if(typeof CompressionStream==='undefined')return String(html||'');
    const cs=new CompressionStream('gzip'),w=cs.writable.getWriter();
    w.write(new TextEncoder().encode(String(html||'')));w.close();
    const u8=new Uint8Array(await new Response(cs.readable).arrayBuffer());
    let bin='';for(let i=0;i<u8.length;i+=0x8000)bin+=String.fromCharCode.apply(null,u8.subarray(i,i+0x8000));
    return 'GZ:'+btoa(bin);
  }catch(e){return String(html||'');}
}
async function dischargeDecompress(stored){
  const s=String(stored||'');
  if(s.slice(0,3)!=='GZ:')return s;
  try{
    const bin=atob(s.slice(3)),u8=new Uint8Array(bin.length);
    for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
    const ds=new DecompressionStream('gzip'),w=ds.writable.getWriter();
    w.write(u8);w.close();
    return new TextDecoder().decode(await new Response(ds.readable).arrayBuffer());
  }catch(e){return s;}
}
function registerDischargeLetterWindow(token,patientId,target,snapshot,existingLetterId){
  // existingLetterId pre-aims autosave at a saved row, so editing YOUR OWN letter
  // updates that same letter. Another nurse's letter is never passed here: edits
  // to it are inserted as a new letter signed by you (the original stays unchanged).
  dischargeLetterWindows.set(token,{patientId:String(patientId),target,snapshot,last:null,pending:null,
    autosave:existingLetterId?{id:String(existingLetterId),fingerprint:''}:null});
}
// Who signs a saved letter: always the signed-in nurse (never the typed field).
async function dischargeSignerName(auth,payload){
  let name='';try{name=typeof getDischargeSigner==='function'?await getDischargeSigner():'';}catch(e){}
  return String(name||payload?.author||auth?.user?.email||'').trim();
}
// Autosave keeps ONE row per editing session: the first change inserts the
// letter, every later change updates that same row in place (compressed). This
// is what the editor calls on each change instead of the manual "save a copy"
// flow, so the record holds the latest letter without a pile of near-duplicates.
async function autosaveDischargeLetter(token,source,payload){
  const session=dischargeLetterWindows.get(token);
  if(!session||session.target!==source)throw Error('Reopen the letter from the patient record before it can save.');
  if(!payload||typeof payload.html!=='string'||!payload.html.trim()||payload.html.length>1000000)throw Error('The letter is empty or too large to save.');
  if(typeof payload.text!=='string'||!payload.text.trim())throw Error('There is nothing to save yet.');
  if(String(payload.patientIdNo||'').replace(/\s/g,'').toUpperCase()!==String(session.snapshot.patient.id||'').replace(/\s/g,'').toUpperCase())throw Error('The letter ID number differs from the selected patient. Correct it before it can save.');
  const fingerprint=JSON.stringify(payload);
  if(session.autosave&&session.autosave.fingerprint===fingerprint)return session.autosave.id;  // nothing changed
  if(session.busy){session.autosaveDirty=true;return session.autosave?session.autosave.id:null;} // a save is mid-flight; retry after
  session.busy=true;
  try{
    const {data:auth,error:authError}=await SB.auth.getUser();if(authError||!auth?.user)throw Error('Sign in to Stoma Roster again, then reopen the letter.');
    const letterHtml=await dischargeCompress(payload.html);
    const fields={created_by_name:await dischargeSignerName(auth,payload),letter_date:String(payload.date||''),filename:String(payload.filename||'Discharge_letter'),letter_html:letterHtml,letter_text:''};
    if(!session.autosave){
      const id=crypto.randomUUID();
      const row={id,patient_id:session.patientId,created_by:auth.user.id,...fields,stoma_uids:session.snapshot.stomas.map(s=>s.uid).filter(Boolean)};
      const {error}=await SB.from('patient_discharge_letters').insert(row);
      if(error&&error.code!=='23505')throw Error(error.message);
      session.autosave={id,fingerprint};
      // The handover's Discharge letter column turns Done once a letter exists.
      try{if(typeof window.markDischargeLetterDone==='function')window.markDischargeLetterDone(session.patientId);}catch(e){}
    }else{
      // Only ever your own letter (see registerDischargeLetterWindow); a blocked
      // update changes no row, so check one came back rather than assume it saved.
      const {data:upd,error}=await SB.from('patient_discharge_letters').update(fields).eq('id',session.autosave.id).eq('patient_id',session.patientId).eq('created_by',auth.user.id).select('id');
      const refused='the database did not allow this edit — ask Jason to run sql/discharge-letters-edit-own-only.sql in Supabase';
      if(error)throw Error(error.code==='42501'||/permission denied|row-level security/i.test(error.message||'')?refused:error.message);
      if(!upd||!upd.length)throw Error(refused);
      session.autosave.fingerprint=fingerprint;
    }
    // Let an open discharge wizard refresh its read-only view of this letter.
    try{if(typeof window.onDischargeLetterSaved==='function')window.onDischargeLetterSaved(session.patientId,session.autosave.id);}catch(e){}
    return session.autosave.id;
  }finally{session.busy=false;}
}
async function openDischargeLetterFor(patientId){
  const request=++dischargeArchiveRequest;
  dischargeArchiveContext={patientId:String(patientId)};
  let page=document.getElementById('page-discharge-letters');
  if(!page){page=document.createElement('section');page.id='page-discharge-letters';page.className='page';document.querySelector('#app .main').append(page);}
  closeModal();document.querySelectorAll('.main > .page.active').forEach(p=>p.classList.remove('active'));
  page.classList.add('active');page.innerHTML='<p class="report-note">Loading discharge letters…</p>';window.scrollTo(0,0);
  try{
    const [patientResult,letters,me]=await Promise.all([fetchPatientById(patientId),
      fetchAllRows(()=>SB.from('patient_discharge_letters').select('id,patient_id,created_at,created_by,created_by_name,letter_date,filename').eq('patient_id',patientId).order('created_at',{ascending:false}).order('id')),
      SB.auth.getSession().then(r=>r?.data?.session?.user?.id||'').catch(()=>'')]);
    if(request!==dischargeArchiveRequest)return;
    if(patientResult.error||letters.error)throw Error(patientResult.error?.message||letters.error?.message);
    if(!patientResult.data)throw Error('Patient record unavailable.');
    const p=patientResult.data;
    page.innerHTML=dischargeArchiveHTML(p,letters.rows||[],me);
  }catch(e){if(request===dischargeArchiveRequest)page.innerHTML='<button class="psm-back" onclick="backDischargeLetters()">Back to patient record</button><p role="alert">'+htmlSafe(e.message||'Could not load saved letters.')+'</p><button class="psm-btn" onclick="openDischargeLetterFor(\''+jsSafe(String(patientId))+'\')">Retry</button>';}
}
// me: the signed-in nurse's id. Your own letters are edited in place; anyone
// else's letter is edited as a NEW letter signed by you (the original stays).
function dischargeArchiveEditBtn(r,me){
  const own=!!me&&String(r.created_by||'')===String(me);
  const who=String(r.created_by_name||'the author').trim()||'the author';
  return own?`<button type="button" class="psm-btn" title="Edit your letter — changes are saved to it" onclick="editDischargeLetterFull('${jsSafe(String(r.id))}')">✏️ Edit</button>`
    :`<button type="button" class="psm-btn" title="${htmlSafe('Your changes are saved as a new letter signed by you; '+who+'’s letter stays unchanged')}" onclick="editDischargeLetterFull('${jsSafe(String(r.id))}')">✏️ Edit as new letter</button>`;
}
function dischargeArchiveHTML(p,letters,me){
  const id=jsSafe(String(p.id)),name=[p.first_name,p.surname].filter(Boolean).join(' ');
  return `<div class="discharge-archive"><button type="button" class="psm-back" onclick="backDischargeLetters()">‹ Back to patient record</button><header class="psm-head"><div><h2>Discharge letters</h2><p>${htmlSafe(name)} · ${htmlSafe(p.id_card||'No ID recorded')}</p></div><button type="button" class="psm-btn psm-btn-primary" onclick="createPatientDischargeLetter('${id}')">Create new discharge letter</button></header><h3>Past discharge letters</h3>${letters.length?`<div class="pd-table-scroll"><table class="pd-history-table dl-archive-table" style="table-layout:auto;width:100%"><thead><tr><th style="width:170px">Letter date</th><th style="min-width:300px">Saved by</th><th style="width:200px">Saved on</th><th style="width:1%"></th></tr></thead><tbody>${letters.map(r=>`<tr><td>${htmlSafe(r.letter_date||'Not recorded')}</td><td style="min-width:300px;white-space:nowrap">${htmlSafe(r.created_by_name||'Clinic nurse')}</td><td>${htmlSafe(new Date(r.created_at).toLocaleString('en-GB',{timeZone:'Europe/Malta'}))}</td><td><div class="dl-row-actions" style="display:flex;gap:6px;flex-wrap:nowrap;justify-content:flex-end;white-space:nowrap"><button type="button" class="psm-btn" onclick="viewSavedDischargeLetter('${jsSafe(String(r.id))}')">Open letter</button>${dischargeArchiveEditBtn(r,me)}<button type="button" class="psm-btn" style="color:#b91c1c;border-color:#fca5a5" onclick="deleteSavedDischargeLetter('${jsSafe(String(r.id))}',this)">🗑 Delete</button></div></td></tr>`).join('')}</tbody></table></div>`:'<p class="report-note">No discharge letters have been saved to this patient record yet. Create a new letter, then choose Save to patient record.</p>'}${letters.length?'<p class="report-note" style="margin-top:8px">Each letter is signed by the nurse who saved it. Editing another nurse’s letter saves your changes as a new letter signed by you — the original stays as it was.</p>':''}<div id="saved-discharge-letter"></div></div>`;
}
async function viewSavedDischargeLetter(letterId){
  const ctx=dischargeArchiveContext;if(!ctx)return;
  const host=document.getElementById('saved-discharge-letter');if(!host)return;
  const request=++dischargeArchiveRequest;host.innerHTML='<p>Loading saved letter…</p>';
  try{
    const {data,error}=await SB.from('patient_discharge_letters').select('id,patient_id,letter_html,letter_date,created_by,created_by_name').eq('patient_id',ctx.patientId).eq('id',letterId).single();
    if(request!==dischargeArchiveRequest)return;if(error||!data)throw Error(error?.message||'Letter unavailable.');
    dischargeArchiveEditId=String(data.id);
    let me='';try{const{data:ses}=await SB.auth.getSession();me=ses?.session?.user?.id||'';}catch(e){}
    if(request!==dischargeArchiveRequest)return;
    host.innerHTML='<h3>Saved discharge letter</h3><p class="report-note" id="saved-discharge-note">Saved copy · read only'+(data.created_by_name?' · signed by '+htmlSafe(data.created_by_name):'')+'</p>'
      +'<div id="saved-discharge-actions"><button class="psm-btn" type="button" onclick="printSavedDischargeLetter()">Print / save PDF</button> '
      +dischargeArchiveEditBtn(data,me)+'</div>';
    const frame=document.createElement('iframe');frame.id='saved-discharge-letter-frame';frame.title='Saved discharge letter';frame.setAttribute('sandbox','allow-same-origin allow-modals');frame.style.cssText='width:100%;height:85vh;background:white;border:1px solid #d1d9e2;margin-top:12px';{const raw=await dischargeDecompress(data.letter_html);frame.srcdoc=typeof dischargeLetterPrintable==='function'?dischargeLetterPrintable(raw):raw;}host.append(frame);host.scrollIntoView({behavior:'smooth',block:'start'});
  }catch(e){if(request===dischargeArchiveRequest)host.textContent='Could not open this saved letter. '+e.message;}
}
// Delete a saved letter after a confirmation. The delete is checked (a blocked
// delete returns no rows), logged to the audit trail, and the list reloads.
async function deleteSavedDischargeLetter(letterId,btn){
  const ctx=dischargeArchiveContext;const patientId=ctx&&ctx.patientId;
  if(!patientId)return;
  const row=btn&&btn.closest('tr');const when=row?row.cells[0].textContent.trim():'';
  if(!confirm('Delete the discharge letter'+(when?' dated '+when:'')+'? This cannot be undone.'))return;
  if(btn){btn.disabled=true;btn.textContent='Deleting…';}
  try{
    const{data,error}=await SB.from('patient_discharge_letters').delete().eq('id',letterId).eq('patient_id',patientId).select('id');
    if(error)throw Error(error.message);
    if(!data||!data.length)throw Error('The database did not allow the delete. Ask Jason to run sql/allow-discharge-letter-delete.sql in Supabase.');
    try{logAudit({action:'delete',entity:'discharge_letter',entity_id:String(letterId),patient_id:String(patientId),summary:'Deleted a saved discharge letter'+(when?' ('+when+')':''),details:{letter_date:when}});}catch(e){}
    if(dischargeArchiveEditId===String(letterId))dischargeArchiveEditId=null;
    await openDischargeLetterFor(patientId);
  }catch(e){if(btn){btn.disabled=false;btn.textContent='🗑 Delete';}alert('Could not delete the letter. '+(e.message||e));}
}
function printSavedDischargeLetter(){document.getElementById('saved-discharge-letter-frame')?.contentWindow?.print();}
// Re-open a saved letter in the full discharge-letter editor (with its toolbar and
// feature buttons) rather than editing it inline. The patient snapshot is built as
// for a new letter, the saved wording is loaded into the editor's body/plan, and
// autosave is pre-aimed at this same row so the edits update it in place.
async function editDischargeLetterFull(letterId){
  const ctx=dischargeArchiveContext;const patientId=ctx&&ctx.patientId;
  if(!patientId){alert('Open the patient record, then try again.');return;}
  const target=window.open('about:blank','_blank');
  if(!target){alert('Allow pop-ups to open the discharge letter, then try again.');return;}
  try{
    target.document.title='Loading discharge letter';
    const letterRes=await SB.from('patient_discharge_letters').select('id,letter_html,created_by,created_by_name,letter_date,created_at').eq('patient_id',patientId).eq('id',letterId).single();
    if(letterRes.error||!letterRes.data)throw Error('Could not load the saved letter.');
    const savedHtml=await dischargeDecompress(letterRes.data.letter_html);
    let uid='';try{const{data}=await SB.auth.getSession();uid=data?.session?.user?.id||'';}catch(e){}
    if(!uid){try{const{data}=await SB.auth.getUser();uid=data?.user?.id||'';}catch(e){}}
    const own=!!uid&&String(letterRes.data.created_by||'')===uid;
    const result=await fetchPatientById(patientId);
    if(result.error||!result.data)throw Error('Could not load the patient record.');
    const [episodes,appointments]=await Promise.all([
      fetchAllRows(()=>SB.from('clinical_records').select('*').eq('patient_id',patientId).eq('kind','episode')),
      fetchAllRows(()=>SB.from('appointments').select('*').eq('patient_id',patientId).eq('status','attended'))
    ]);
    if(episodes.error||appointments.error)throw Error('Could not load the current appliances.');
    const snapshot=dischargeLetterRecord(result.data,episodes.rows,appointments.rows);
    if(!snapshot.stomas.length)throw Error('No current stoma is recorded for this patient.');
    snapshot.signer={name:await getDischargeSigner()};
    snapshot.editing={own,authorName:String(letterRes.data.created_by_name||'').trim(),letterDate:String(letterRes.data.letter_date||'').trim(),
      savedOn:letterRes.data.created_at?new Date(letterRes.data.created_at).toLocaleDateString('en-GB',{timeZone:'Europe/Malta'}):''};
    if(target.closed)return;
    const token=crypto.randomUUID();
    registerDischargeLetterWindow(token,patientId,target,snapshot,own?String(letterId):null);
    target.sessionStorage.setItem('stoma-discharge:'+token,JSON.stringify(snapshot));
    target.sessionStorage.setItem('stoma-discharge-saved:'+token,savedHtml);
    target.location.href=new URL('discharge-letter.html?record='+encodeURIComponent(token)+'&editLetter=1&v='+APP_BUILD,location.href).href;
  }catch(e){target.close();alert('Could not open the letter for editing. '+(e.message||e));}
}
async function backDischargeLetters(){++dischargeArchiveRequest;const id=dischargeArchiveContext?.patientId;document.getElementById('page-discharge-letters')?.classList.remove('active');if(id)await openPatientRecord(id);}
async function savePatientDischargeLetter(token,source,payload){
  const session=dischargeLetterWindows.get(token);
  if(!session||session.target!==source)throw Error('Reopen the letter from the patient record before saving.');
  if(!payload||typeof payload.html!=='string'||!payload.html.trim()||payload.html.length>1000000)throw Error('The letter is empty or too large to save.');
  if(typeof payload.text!=='string'||!payload.text.trim())throw Error('Complete the letter before saving.');
  if(String(payload.patientIdNo||'').replace(/\s/g,'').toUpperCase()!==String(session.snapshot.patient.id||'').replace(/\s/g,'').toUpperCase())throw Error('The letter ID number differs from the selected patient. Correct it before saving.');
  const fingerprint=JSON.stringify(payload);
  if(session.last?.fingerprint===fingerprint)return session.last.id;
  if(session.busy)throw Error('The letter is already being saved.');
  session.busy=true;
  try{
    const {data:auth,error:authError}=await SB.auth.getUser();if(authError||!auth?.user)throw Error('Sign in to Stoma Roster again, then reopen the letter.');
    if(!session.pending||session.pending.fingerprint!==fingerprint)session.pending={id:crypto.randomUUID(),fingerprint};
    const id=session.pending.id;
    // Store the letter compressed; letter_text is never read back, so it is kept
    // empty to save further space (the plain-text copy is rebuilt live when emailing).
    const letterHtml=await dischargeCompress(payload.html);
    const row={id,patient_id:session.patientId,created_by:auth.user.id,created_by_name:await dischargeSignerName(auth,payload),letter_date:String(payload.date||''),filename:String(payload.filename||'Discharge_letter'),letter_html:letterHtml,letter_text:'',stoma_uids:session.snapshot.stomas.map(s=>s.uid).filter(Boolean)};
    const {error}=await SB.from('patient_discharge_letters').insert(row);
    if(error&&error.code!=='23505')throw Error(error.message);
    if(error){const check=await SB.from('patient_discharge_letters').select('id,letter_html').eq('id',id).eq('patient_id',session.patientId).single();if(check.error||check.data?.letter_html!==letterHtml)throw Error('Could not verify the saved letter. Try saving again.');}
    session.last={id,fingerprint};session.pending=null;
    try{if(typeof window.markDischargeLetterDone==='function')window.markDischargeLetterDone(session.patientId);}catch(e){}
    if(dischargeArchiveContext?.patientId===session.patientId&&document.getElementById('page-discharge-letters')?.classList.contains('active'))openDischargeLetterFor(session.patientId);
    return id;
  }finally{session.busy=false;}
}
