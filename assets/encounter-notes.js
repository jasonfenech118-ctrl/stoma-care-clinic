/* Encounter notes: what is written beside the encounters, never inside them —
   why a patient was not seen on a day, and addenda (something learnt after a
   review was saved, or after the discharge). They live in the database
   (sql/add-encounter-notes.sql), where a note can be added and read but never
   edited or deleted: a mistake is marked "entered in error", with a reason, and
   stays readable. The server signs each note with the nurse and the time.

   This file holds the lists, the reading and saving, the dialogs and the
   Handover's button. The pages draw the notes in their own record and listen
   for "encounter-note-saved". Until the table is in the database none of this
   shows, and nothing is said about days without a review. */
(function(){
  'use strict';
  const TABLE='encounter_notes';
  // The first full day with the "Not seen today" button. Days before it had no
  // way to give a reason (and may be on paper), so they are never called "No record".
  let since='2026-12-23';
  // [wording saved, short wording for the Handover, icon]
  const REASONS=[
    ['In theatre','in theatre','🏥'],
    ['Off the ward (scan, test, outpatients)','off the ward','🚪'],
    ['Declined','declined','✋'],
    ['Too unwell or asleep','too unwell or asleep','😴'],
    ['Long stay, not due','long stay, not due','📅'],
    ['Discharged before review','discharged before review','🏠'],
    ['Other','other','✏️']];
  const SOURCES=['Phone call','CT or other imaging','Lab result','Doctor or team','Ward nurse','Patient or relative','Other'];
  const WHY_WRONG=['Wrong patient','Wrong day','Wrong reason','Written twice'];
  const list=x=>Array.isArray(x)?x:[];
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const isoDay=x=>{const d=String(x||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)?d:'';};
  // A saved time as Malta's clock reads it: "2026-10-05 14:05".
  function localStamp(x){const d=new Date(x);if(!x||isNaN(d))return '';try{return d.toLocaleString('sv-SE',{timeZone:'Europe/Malta',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'}).replace('T',' ');}catch(_){return '';}}
  const nowStamp=()=>localStamp(new Date().toISOString());
  const today=()=>typeof TODAY!=='undefined'&&TODAY?TODAY:nowStamp().slice(0,10);
  const enabled=()=>typeof isEncounterUser==='function'&&isEncounterUser();
  function dayLabel(d){try{if(window.JasonEncounters&&JasonEncounters.dayLabel)return JasonEncounters.dayLabel(d);}catch(_){}return typeof fmtShortDate==='function'?fmtShortDate(d):String(d||'');}
  const daysLabel=(a,b)=>dayLabel(a)+(b&&b!==a?' – '+dayLabel(b):'');

  // ── Reading ──
  let ready=null,checked=0;   // true once the table answers, false while it is not in the database
  const known=new Map();      // notes read on this screen, by id
  const remember=rows=>list(rows).forEach(r=>{if(r&&r.id)known.set(String(r.id),r);});
  // Asked again after five minutes, so running the SQL is noticed without a request on every record.
  const absent=()=>ready===false&&Date.now()-checked<5*60*1000;
  const missing=e=>!!e&&(e.code==='42P01'||e.code==='PGRST205'||/encounter_notes['"]?\s+(?:does not exist|in the schema cache)/i.test(String(e.message||'')));
  // Every note of one patient. state: 'ready', 'missing' (no table yet) or
  // 'failed' (could not be read, so nothing may be said about what is not there).
  async function load(patientId){
    if(!patientId||!enabled()||absent())return {state:'missing',rows:[]};
    try{
      const {data,error}=await SB.from(TABLE).select('*').eq('patient_id',String(patientId)).order('created_at',{ascending:true});
      if(error){if(missing(error)){ready=false;checked=Date.now();return {state:'missing',rows:[]};}return {state:'failed',rows:[]};}
      ready=true;remember(data);return {state:'ready',rows:list(data)};
    }catch(_){return {state:'failed',rows:[]};}
  }
  // Today's "not seen" reasons for the Handover. Never throws: the sheet loads without them.
  async function loadToday(ids){
    if(!enabled()||!list(ids).length||absent())return;
    try{
      for(let i=0;i<ids.length;i+=100){
        const {data,error}=await SB.from(TABLE).select('*').eq('note_date',today()).in('kind',['not_seen','entered_in_error']).in('patient_id',ids.slice(i,i+100).map(String));
        if(error){if(missing(error)){ready=false;checked=Date.now();}return;}
        ready=true;remember(data);
      }
    }catch(_){}
  }
  /* The notes themselves, oldest first. One marked "entered in error" carries
     that mark (who, when, why) as .mark; the marks are not listed on their own. */
  function resolve(rows){
    const marks=new Map();list(rows).forEach(r=>{if(r&&r.kind==='entered_in_error'&&r.corrects_id)marks.set(String(r.corrects_id),r);});
    return list(rows).filter(r=>r&&(r.kind==='not_seen'||r.kind==='addendum')).map(r=>({...r,mark:marks.get(String(r.id))||null}))
      .sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||'')));
  }
  const ofPatient=pid=>resolve([...known.values()].filter(r=>String(r.patient_id)===String(pid)));
  // Today's valid reasons for one patient, the latest last.
  const todays=pid=>ofPatient(pid).filter(n=>n.kind==='not_seen'&&!n.mark&&isoDay(n.note_date)===today());
  const lastDay=n=>isoDay(n&&n.note_to)||isoDay(n&&n.note_date);
  const covers=(n,d)=>isoDay(n.note_date)<=d&&d<=lastDay(n);

  // ── Wording ──
  const author=n=>String(n.created_by_name||n.created_by_email||'').trim();
  const reasonText=n=>n.category==='Other'?String(n.body||'Other'):String(n.category||'')+(n.body?' — '+n.body:'');
  function shortReason(n){const r=REASONS.find(x=>x[0]===n.category);const t=r&&r[0]!=='Other'?r[1]:String(n.body||n.category||'').trim();return t.length>60?t.slice(0,57).trim()+'…':t;}
  // "10:05 · Nurse", or with its day when it was written on another one.
  function writtenBy(n,day,later){const w=localStamp(n.created_at),d=w.slice(0,10);return [(d&&d!==day?(later||'')+dayLabel(d)+' ':'')+w.slice(11),author(n)].filter(Boolean).join(' · ');}
  const markHTML=n=>n.mark?'<div class="enote-mark">Entered in error — '+esc(n.mark.body)+' <span class="jenc-meta">'+esc(writtenBy(n.mark,''))+'</span></div>':'';
  const errorButton=n=>n.mark?'':'<button type="button" class="enote-link jenc-no-print" data-enote="error" data-note="'+esc(n.id)+'">Entered in error…</button>';
  const sourceText=n=>[n.category==='Other'&&n.from_who?'':n.category,n.from_who].map(x=>String(x||'').trim()).filter(Boolean).join(' · ');
  /* One addendum: where it came from, when, what was said, and who wrote it when.
     o.day: the day it is shown under (not repeated); o.buttons; o.isNew. */
  function addendumHTML(n,o={}){
    const d=isoDay(n.note_date),when=[d!==o.day?dayLabel(d):'',n.note_time||''].filter(Boolean).join(' ');
    return '<div class="enote-add'+(n.mark?' is-error':'')+'" data-note-id="'+esc(n.id)+'"><div class="enote-head"><strong>📎 Addendum</strong><span class="enote-source">'+esc(sourceText(n))+'</span>'+(when?'<span class="enote-when">'+esc(when)+'</span>':'')+(o.isNew?'<span class="jenc-tl-tag enote-new" title="Added since you last saw this patient">New</span>':'')+'</div>'+
      '<p class="enote-text wse-keep">'+esc(n.body)+'</p><div class="jenc-meta">Written '+esc(writtenBy(n,d))+'</div>'+markHTML(n)+(o.buttons?errorButton(n):'')+'</div>';
  }
  const data=(o,keys)=>keys.map(k=>o[k]?' data-'+k+'="'+esc(o[k])+'"':'').join('');
  // o: pid, ep (admission id), enc (review id, or none for the admission), name, label ("the review of Mon 5 Oct"), min (earliest day)
  const addButton=(o,text='＋ Addendum',cls='psm-btn')=>'<button type="button" class="'+cls+' enote-add-btn jenc-no-print" data-enote="addendum"'+data(o,['pid','ep','enc','name','label','min'])+' title="Add something learnt after it was saved. The saved record is not changed.">'+esc(text)+'</button>';
  const explainButton=o=>'<button type="button" class="enote-link jenc-no-print" data-enote="explain"'+data(o,['pid','ep','name','from','to','min','max'])+'>Add reason</button>';

  /* ── Beside the Encounter button of the Handover: "Not seen today", or the reason once it is
     given. On a Sunday or a public holiday nobody presses anything: every inpatient reads
     "Not seen", with the day or the feast. A patient reviewed today (done) has none of them. ── */
  function dayOff(){
    let why='';try{why=window.JasonEncounters&&JasonEncounters.noVisitReason?JasonEncounters.noVisitReason(today()):'';}catch(_){}
    return !why||why==='Sunday'?why:why+' ('+new Date(today()+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'})+')';
  }
  function slotHTML(pid,name,done){
    if(done||!enabled())return '';
    const off=dayOff();if(ready!==true&&!off)return '';
    const n=todays(pid).pop(),attrs=' data-enote="not-seen" data-pid="'+esc(pid)+'" data-name="'+esc(name)+'"';
    if(n)return '<button type="button" class="ncb-btn hv-notseen is-set"'+attrs+' title="'+esc(reasonText(n)+' · '+writtenBy(n,today()))+' — tap to correct it or add another">🚫 Not seen: '+esc(shortReason(n))+' · '+esc(localStamp(n.created_at).slice(11))+'</button>';
    return off?'<span class="hv-notseen is-set is-off">🚫 Not seen: '+esc(off)+'</span>':'<button type="button" class="ncb-btn hv-notseen"'+attrs+' title="Say why this patient was not reviewed today">Not seen today</button>';
  }
  const handoverHTML=(pid,name,done)=>'<span class="hv-notseen-slot" data-pid="'+esc(pid)+'" data-name="'+esc(name)+'"'+(done?' data-done="1"':'')+'>'+slotHTML(pid,name,done)+'</span>';
  function refreshHandover(pid){document.querySelectorAll('.hv-notseen-slot').forEach(el=>{if(el.dataset.pid===String(pid))el.innerHTML=slotHTML(el.dataset.pid,el.dataset.name||'',!!el.dataset.done);});}
  /* On a slow connection this file can arrive after the Handover was drawn. The rows
     keep a place for the button, filled here as soon as today's reasons are read. */
  async function fillHandover(){
    const ids=[...new Set([...document.querySelectorAll('.hv-notseen-slot:empty')].map(el=>el.dataset.pid))];
    if(!ids.length)return;
    await loadToday(ids);ids.forEach(refreshHandover);
  }

  // ── Saving ──
  function bounded(build,ms){
    const c=new AbortController();
    return new Promise((resolve,reject)=>{
      const t=setTimeout(()=>{c.abort();reject(Object.assign(new Error('The clinic server did not respond in time.'),{code:'CLIENT_TIMEOUT'}));},ms);
      Promise.resolve().then(()=>build(q=>typeof q?.abortSignal==='function'?q.abortSignal(c.signal):q)).then(resolve,reject).finally(()=>clearTimeout(t));
    });
  }
  /* Adds one note and returns it as the server saved it. The id is made here, so
     a repeat of the same request can never add a second note: with no clear
     answer the note is looked for before the save is called a failure. */
  async function add(row){
    let failure;
    try{
      const r=await bounded(q=>q(SB.from(TABLE).insert(row).select('*')),20000);
      if(!r.error&&list(r.data)[0])return saved(r.data[0]);
      failure=r.error||new Error('The saved note was not returned.');
    }catch(e){failure=e;}
    const refused=!!failure.code&&!['23505','CLIENT_TIMEOUT'].includes(failure.code);
    if(!refused){
      try{const r=await bounded(q=>q(SB.from(TABLE).select('*').eq('id',row.id).limit(1)),8000);if(!r.error&&list(r.data)[0])return saved(r.data[0]);}catch(_){}
    }
    if(missing(failure))throw new Error('This needs one database change first: run sql/add-encounter-notes.sql once in Supabase.');
    if(failure.code==='23505')throw new Error('This note is already marked as entered in error. Refresh to see it.');
    const why=String(failure.message||'');
    if(/^PGRST30/.test(failure.code||'')||/\bjwt\b/i.test(why))throw new Error('Your sign-in has ended. Sign in again, then save. What you wrote is still here.');
    if(/row-level security|permission denied/i.test(why))throw new Error('Your sign-in does not allow adding this note. Refresh the page and sign in again.');
    throw new Error(refused?why:'It could not be confirmed that this was saved ('+(!why||why.length>120||why.includes('<')?'no clear answer from the server':why.replace(/\.$/,''))+'). Try again: the same note cannot be saved twice.');
  }
  function saved(row){remember([row]);refreshHandover(row.patient_id);try{window.dispatchEvent(new CustomEvent('encounter-note-saved',{detail:{note:row}}));}catch(_){}return row;}
  // The admission the patient is in now. One is opened, as the Encounter does,
  // for an older Handover entry that never had it — only when saving (create).
  async function episodeFor(pid,create){
    const {data,error}=await SB.from('clinical_records').select('id').eq('patient_id',String(pid)).eq('kind','episode').eq('is_current',true).is('discharge_date',null).order('record_date',{ascending:false}).limit(1);
    if(error)throw new Error('Could not read this patient’s admission: '+(error.message||'try again')+'.');
    if(list(data)[0])return String(data[0].id);
    if(!create)return '';
    let admitted='';try{admitted=typeof fetchPatientById==='function'?isoDay((await fetchPatientById(pid))?.data?.inpatient_since):'';}catch(_){}
    const made=typeof createInpatientEpisodeFor==='function'?await createInpatientEpisodeFor(pid,admitted||today()):null;
    if(made?.data?.id)return String(made.data.id);
    throw new Error('This patient has no open admission.');
  }

  // ── The dialogs ──
  let view=null;
  const $=id=>document.getElementById(id);
  const val=id=>String($(id)?.value||'').trim();
  function say(text){const el=$('enote-msg');if(el){el.textContent=text||'';el.hidden=!text;}}
  const setGuard=g=>{if(typeof modalCloseGuard!=='undefined')modalCloseGuard=g;};
  function show(html,v,guard){
    const mb=$('mb');if(!mb||typeof openMo!=='function')return;
    view={...v,shownAt:Date.now(),busy:false};mb.className='mb enote-dialog';mb.innerHTML=html;setGuard(()=>!view?.busy&&(!guard||guard()));openMo();
    try{mb.querySelector('[data-first]')?.focus({preventScroll:true});}catch(_){}
  }
  function hide(){view=null;setGuard(null);if(typeof closeModal==='function')closeModal();}
  function cancel(){if(typeof closeModalGuarded==='function'){if(closeModalGuarded())view=null;}else hide();}
  function busy(on,text){if(!view)return;view.busy=on;document.querySelectorAll('#mb button,#mb input,#mb textarea').forEach(el=>{el.disabled=on;});const b=$('enote-save');if(b)b.textContent=on?text||'Saving…':b.dataset.label;}
  // The same content keeps its id (a retry); anything changed is a new note.
  function idFor(content){const key=JSON.stringify(content);if(view.key!==key){view.key=key;view.noteId=crypto.randomUUID();}return view.noteId;}
  function toast(msg,label,run){
    document.querySelectorAll('.hs-undo').forEach(x=>x.remove());
    const t=document.createElement('div');t.className='hs-undo enote-toast';t.setAttribute('role','status');
    t.innerHTML='<span>'+esc(msg)+'</span>'+(label?'<button type="button">'+esc(label)+'</button>':'');
    if(label)t.querySelector('button').onclick=()=>{t.remove();run();};
    document.body.appendChild(t);setTimeout(()=>t.remove(),12000);
  }
  const head=(title,o,rest)=>'<h2>'+esc(title)+'</h2><div class="msub">'+(o.name?'<strong>'+esc(o.name)+'</strong> · ':'')+esc(rest)+'</div><div id="enote-msg" class="enote-msg" role="alert" hidden></div>';

  /* Why a patient was not seen: today (two taps from the Handover), or a day —
     or stretch of days — in the past that has neither a review nor a reason. */
  function openNotSeen(o){
    const from=isoDay(o.from)||today(),to=isoDay(o.to)||from,past=from<today();
    const min=isoDay(o.min)||from,max=isoDay(o.max)||to,range=past&&min<max,was=past?[]:todays(o.pid);
    const v={kind:'not-seen',o,pid:o.pid,ep:o.ep||'',from,to,min,max,range,past};
    v.episode=v.ep?Promise.resolve(v.ep):episodeFor(o.pid,false).catch(()=>'');
    show(head(past?'Why was there no review?':'Not seen today',o,range?'Choose the days, then tap the reason.':daysLabel(from,to)+'. Tap the reason to save it.')+
      was.map(n=>'<div class="enote-recorded"><span><strong>'+esc(reasonText(n))+'</strong> <span class="jenc-meta">'+esc(writtenBy(n,today()))+'</span></span>'+errorButton(n)+'</div>').join('')+
      (was.length?'<p class="enote-hint">Tried again since? Tap the reason for this time.</p>':'')+
      (range?'<div class="enote-row"><div class="fg"><label for="enote-from">From</label><input type="date" id="enote-from" value="'+esc(from)+'" min="'+esc(min)+'" max="'+esc(max)+'"></div><div class="fg"><label for="enote-to">To</label><input type="date" id="enote-to" value="'+esc(to)+'" min="'+esc(min)+'" max="'+esc(max)+'"></div></div>':'')+
      '<div class="fg"><label for="enote-detail">Detail <span class="enote-opt">optional — write it before tapping the reason</span></label><input type="text" id="enote-detail" maxlength="500" autocomplete="off" placeholder="'+(past?'e.g. seen by the surgical team only':'e.g. back on the ward after 2 pm')+'"></div>'+
      '<div class="enote-reasons" role="group" aria-label="Reason">'+REASONS.filter(r=>!past||r[0]!=='Discharged before review').map((r,i)=>'<button type="button" class="enote-reason" data-enote="reason" data-reason="'+esc(r[0])+'"'+(i?'':' data-first')+'><span aria-hidden="true">'+r[2]+'</span>'+esc(r[0]==='Other'?'Other (write it above)':r[0])+'</button>').join('')+'</div>'+
      '<p class="enote-hint">Saved with your name and the time'+(past?', so it reads as written later':'')+'.</p><div class="mact"><button type="button" class="btn-cancel" data-enote="cancel">Cancel</button></div>',v,()=>!val('enote-detail')||window.confirm('Close without saving a reason?'));
  }
  async function saveNotSeen(reason){
    const v=view;if(!v||v.busy||v.kind!=='not-seen'||Date.now()-v.shownAt<350)return;   // the second half of a double tap is not a choice
    const body=val('enote-detail');let from=v.from,to=v.to;say('');
    if(reason==='Other'&&!body){say('Write the reason above, then tap Other.');$('enote-detail')?.focus();return;}
    if(v.range){
      from=isoDay(val('enote-from'));to=isoDay(val('enote-to'))||from;
      if(!from||to<from||from<v.min||to>v.max){say('Choose days from '+dayLabel(v.min)+' to '+dayLabel(v.max)+': the days between the two reviews.');return;}
    }
    const row={patient_id:v.pid,kind:'not_seen',note_date:from,note_to:to>from?to:null,category:reason,body},id=idFor(row);
    busy(true);
    try{
      const episode_id=v.ep||await v.episode||await episodeFor(v.pid,true);if(view!==v)return;
      const note=await add({id,...row,episode_id});if(view!==v)return;
      hide();toast((v.past?'Saved for '+daysLabel(from,to)+': ':'Not seen: ')+shortReason(note)+'.','Undo',()=>undo(note));
    }catch(e){if(view===v){busy(false);say(e.message);}}
  }
  // Undo adds the mark like any other correction; the record shows both.
  async function undo(note){
    try{await add({id:crypto.randomUUID(),patient_id:note.patient_id,episode_id:note.episode_id,kind:'entered_in_error',note_date:note.note_date,corrects_id:note.id,body:'Undone straight after saving'});toast('Undone. It is marked as entered in error.');}
    catch(e){toast('Could not undo it: '+e.message);}
  }

  /* Something learnt after a review was saved (or after the discharge): it is
     added under that review, or on the admission, and the saved text stays. */
  function openAddendum(o){
    const now=nowStamp(),d=today();
    show(head('📎 Addendum',o,'to '+(o.label||'this admission'))+
      '<p class="enote-hint">What is already saved stays as it is. This is added to it with your name and the time, and cannot be changed afterwards.</p>'+
      '<div class="fg"><div class="enote-label" id="enote-source-label">Where did it come from?</div><div class="enote-pills" role="radiogroup" aria-labelledby="enote-source-label">'+SOURCES.map((s,i)=>'<label class="enote-pill"><input type="radio" name="enote-source" value="'+esc(s)+'"'+(i?'':' data-first')+'><span>'+esc(s)+'</span></label>').join('')+'</div></div>'+
      '<div class="enote-row"><div class="fg"><label for="enote-who">From whom <span class="enote-opt">optional</span></label><input type="text" id="enote-who" maxlength="200" autocomplete="off" placeholder="e.g. surgical registrar"></div>'+
      '<div class="fg"><label for="enote-date">When it happened</label><div class="enote-datetime"><input type="date" id="enote-date" value="'+esc(d)+'" max="'+esc(d)+'"><input type="time" id="enote-time" aria-label="Time it happened" value="'+esc(now.slice(11))+'"></div></div></div>'+
      '<div class="fg"><label for="enote-body">What was said or found</label><textarea id="enote-body" rows="5" maxlength="8000"></textarea><div id="enote-cf"></div></div>'+
      '<div class="mact"><button type="button" class="btn-cancel" data-enote="cancel">Cancel</button><button type="button" class="btn-save" id="enote-save" data-enote="save-addendum" data-label="Save addendum">Save addendum</button></div>',
      {kind:'addendum',o},()=>!(val('enote-body')||val('enote-who'))||window.confirm('Discard this addendum?'));
    // 2027: a complication word in it is asked about, and the answer goes to the patient's profile with the addendum.
    const v=view,text=$('enote-body');
    if(v&&text&&typeof window.askAboutComplications==='function'){
      v.ask=window.askAboutComplications({host:$('enote-cf'),text:()=>text.value,patientId:o.pid,later:'when you save the addendum'});
      if(v.ask)text.addEventListener('input',()=>v.ask.soon());
    }
    // The time filled in is "now", so it goes when another day is chosen.
    const date=$('enote-date'),time=$('enote-time');let typed=false;
    if(time)time.addEventListener('input',()=>{typed=true;});
    if(date&&time)date.addEventListener('change',()=>{if(!typed)time.value=isoDay(date.value)===today()?nowStamp().slice(11):'';});
  }
  async function saveAddendum(){
    const v=view;if(!v||v.busy||v.kind!=='addendum')return;const o=v.o;say('');
    const source=document.querySelector('#mb input[name="enote-source"]:checked')?.value||'',date=isoDay(val('enote-date')),time=val('enote-time').slice(0,5),body=val('enote-body');
    if(!source){say('Choose where it came from.');return;}
    if(!date||date>today()){say('Choose the day it happened: today or earlier.');$('enote-date')?.focus();return;}
    if(date===nowStamp().slice(0,10)&&time>nowStamp().slice(11)){say('That time has not come yet. Check when it happened.');$('enote-time')?.focus();return;}
    if(!body){say('Write what was said or found.');$('enote-body')?.focus();return;}
    if(isoDay(o.min)&&date<isoDay(o.min)&&!window.confirm(dayLabel(date)+' is before this admission ('+dayLabel(o.min)+'). Save it with that date?')){$('enote-date')?.focus();return;}
    const row={patient_id:o.pid,episode_id:o.ep,encounter_id:o.enc||null,kind:'addendum',note_date:date,note_time:time,category:source,from_who:val('enote-who'),body},id=idFor(row);
    busy(true);
    try{
      await add({id,...row});
      if(v.ask){
        const told=await window.keepComplicationAnswers('The addendum',o.pid,window.ComplicationFlow.change(v.ask.a),{date,source:'Encounter',ref:{kind:'encounter',id:o.enc||''}});
        if(view===v)hide();toast('Addendum saved.'+(told?' Complications: '+told+'.':''));return;
      }
      if(view!==v)return;hide();
      const can=typeof window.openComplicationsManager==='function';
      toast('Addendum saved.'+(can?' Does it show a complication?':''),can?'⚠️ Open complications':'',()=>window.openComplicationsManager(o.pid,'Encounter'));
    }catch(e){if(view===v){busy(false);say(e.message);}}
  }

  /* A mistake is never removed: the note stays, crossed through, with why. */
  async function openError(noteId,back){
    let n=known.get(String(noteId));
    if(!n){try{const {data}=await SB.from(TABLE).select('*').eq('id',String(noteId)).limit(1);n=list(data)[0];}catch(_){}}
    if(!n)return toast('This note could not be opened. Refresh and try again.');
    remember([n]);
    show(head('Entered in error',{},'The note stays readable, crossed through, with your reason, name and the time.')+
      '<blockquote class="enote-quote">'+esc(n.kind==='addendum'?n.body:'Not seen — '+reasonText(n))+'<span class="jenc-meta">'+esc(daysLabel(isoDay(n.note_date),lastDay(n))+' · '+writtenBy(n,isoDay(n.note_date),'written '))+'</span></blockquote>'+
      '<div class="fg"><label for="enote-why">Why is it wrong?</label><input type="text" id="enote-why" maxlength="500" autocomplete="off"></div>'+
      '<div class="enote-pills">'+WHY_WRONG.filter(w=>n.kind==='not_seen'||w!=='Wrong reason').map((w,i)=>'<button type="button" class="enote-quick" data-enote="why" data-why="'+esc(w)+'"'+(i?'':' data-first')+'>'+esc(w)+'</button>').join('')+'</div>'+
      '<div class="mact"><button type="button" class="btn-cancel" data-enote="cancel">Cancel</button><button type="button" class="btn-save" id="enote-save" data-enote="save-error" data-label="Mark as entered in error">Mark as entered in error</button></div>',{kind:'error',n,back});
  }
  async function saveError(){
    const v=view;if(!v||v.busy||v.kind!=='error')return;const n=v.n,body=val('enote-why');say('');
    if(!body){say('Write why it is wrong, or tap one of the choices.');$('enote-why')?.focus();return;}
    const row={patient_id:n.patient_id,episode_id:n.episode_id,kind:'entered_in_error',note_date:isoDay(n.note_date),corrects_id:n.id,body},id=idFor(row);
    busy(true);
    try{
      await add({id,...row});if(view!==v)return;
      // From "Not seen today" the right reason is then one tap away.
      if(v.back){view=null;openNotSeen(v.back);}else{hide();toast('Marked as entered in error.');}
    }catch(e){if(view===v){busy(false);say(e.message);}}
  }

  document.addEventListener('click',e=>{
    const b=e.target&&e.target.closest?e.target.closest('[data-enote]'):null;if(!b||!enabled())return;
    const d=b.dataset,o={pid:d.pid,ep:d.ep,enc:d.enc,name:d.name,label:d.label,from:d.from,to:d.to,min:d.min,max:d.max};
    if(d.enote==='not-seen'||d.enote==='explain')openNotSeen(o);
    else if(d.enote==='addendum')openAddendum(o);
    else if(d.enote==='error')openError(d.note,b.closest('#mb')&&view?.kind==='not-seen'?view.o:null);
    else if(d.enote==='reason')saveNotSeen(d.reason);
    else if(d.enote==='why'){const i=$('enote-why');if(i){i.value=d.why;say('');}}
    else if(d.enote==='save-addendum')saveAddendum();
    else if(d.enote==='save-error')saveError();
    else if(d.enote==='cancel')cancel();
  });
  // Nothing about a patient stays in memory after signing out.
  try{SB.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){known.clear();ready=null;view=null;}});}catch(_){}
  window.EncounterNotes={load,loadToday,resolve,todays,covers,lastDay,reasonText,shortReason,writtenBy,localStamp,sourceText,markHTML,errorButton,addendumHTML,addButton,explainButton,handoverHTML,refreshHandover,fillHandover,openNotSeen,openAddendum,openError,
    reasons:REASONS.map(r=>r[0]),sources:SOURCES.slice(),available:()=>ready===true,
    get since(){return since;},set since(v){since=isoDay(v)||since;}};
  fillHandover();
})();
