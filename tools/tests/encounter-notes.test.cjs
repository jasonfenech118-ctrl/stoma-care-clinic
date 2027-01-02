// What is written beside the encounters: why a patient was not seen, "No record"
// days, and addenda (assets/encounter-notes.js), on the Handover, in the
// Encounter, on the admission page and its print, on the profile and in both
// Holistic summaries. Synthetic patients, dates and nurses only.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const {boot}=require('./jason-encounters.fixture.cjs');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');
const notesJS=read('assets/encounter-notes.js'),encJS=read('assets/jason-encounters.js'),html=read('index.html');
const plain=x=>JSON.parse(JSON.stringify(x));
function source(name){const m=html.match(new RegExp('(?:async )?function '+name+'\\('));assert(m,name);return html.slice(m.index,html.indexOf('\n}',m.index)+2);}

const PID='11111111-1111-4111-8111-111111111111',EP='22222222-2222-4222-8222-222222222222';
const ME='test.nurse@example.test',COLLEAGUE='example.nurse@example.test';
function snap(colour,notes,more={}){return {stomas:[{uid:'stoma-one',number:'S1',type:'Loop ileostomy',colour,output:['Flatus present'],skin:{status:'Healthy',problems:[]},appliances:['Drainable pouch'],accessories:[],complications:[],notes:'',rod:{status:'Not recorded',due:'',removed:''}}],scope:['stoma-one'],notes,referrals:[],...more};}
function enc(id,date,time,author,email,snapshot,more={}){const at=date+'T'+time+':00Z',report='Saved report '+id;
  return {id,patient_id:PID,episode_id:EP,episode_ref:'EP-DEMO',encounter_date:date,created_at:at,created_by_name:author,created_by_email:email,nursing_report:report,assessment:{schema:2,current_version:1,snapshot,versions:[{version:1,saved_at:at,author_name:author,author_email:email,snapshot,report}]},...more};}
let seq=0;
const note=(kind,more={})=>({id:'aaaaaaaa-0000-4000-8000-'+String(++seq).padStart(12,'0'),patient_id:PID,episode_id:EP,encounter_id:null,kind,note_date:'2026-10-02',note_to:null,note_time:'',category:'',from_who:'',body:'',corrects_id:null,created_at:'2026-10-02T08:05:00Z',created_by_email:COLLEAGUE,created_by_name:'Example Nurse',...more});
const markOf=(n,body,more={})=>note('entered_in_error',{note_date:n.note_date,note_to:n.note_to,encounter_id:n.encounter_id,corrects_id:n.id,body,created_at:'2026-10-05T07:00:00Z',...more});

function setup(t,{records=[],notes=[],siting=null,row=''}={}){
  const dom=new JSDOM('<div id="app"><main class="main"><section id="page-handover" class="page active"><table><tr id="hv-row"><td></td></tr></table></section></main></div><div id="mo"><div id="mb" class="mb"></div></div>',{runScripts:'outside-only',url:'https://example.test'});
  t.after(()=>dom.window.close());const w=dom.window;boot(w);
  w.stomaTimeline=()=>[{uid:'stoma-one',code:'S1',type:'Loop ileostomy',typeLabel:'Loop ileostomy',shortLabel:'Ileo',origin:'initial',formed:'2026-09-30'}];
  w.fixture.email=ME;w.fixture.records=records;w.fixture.notes=notes;
  // The app's dialog: Cancel and Escape ask the guard; closing puts the box back.
  w.eval("var modalCloseGuard=null;function openMo(){document.getElementById('mo').classList.add('open');}function closeModal(){document.getElementById('mo').classList.remove('open');document.getElementById('mb').className='mb';}function closeModalGuarded(){if(modalCloseGuard&&!modalCloseGuard())return false;modalCloseGuard=null;closeModal();return true;}");
  // The clock is the test's: 5 October 2026, 14:05 in Malta.
  w.eval("(()=>{const D=Date;let now=D.parse('2026-10-05T12:05:00Z');window.moveClock=ms=>{now+=ms;};window.Date=class extends D{constructor(...a){super(...(a.length?a:[now]));}static now(){return now;}};})();");
  if(siting)w.fetchPatientSiting=async()=>plain(siting);
  $(w,'#hv-row td').innerHTML=row;   // the Handover as it is drawn before this file arrives
  w.eval(notesJS);w.eval(encJS);w.EncounterNotes.since='2026-10-01';return w;
}
const tick=async(n=6)=>{for(let i=0;i<n;i++)await new Promise(r=>setTimeout(r,0));};
const $=(w,s)=>w.document.querySelector(s),$$=(w,s)=>[...w.document.querySelectorAll(s)];
// Every piece of text apart from the next one, as it is read on the screen.
const text=el=>{const out=[];(function walk(n){for(const c of n.childNodes)c.nodeType===3?out.push(c.data):walk(c);})(el);return out.join(' ').replace(/\s+/g,' ').trim();};
const open=w=>$(w,'#mo').classList.contains('open');
function press(w,selector){const el=typeof selector==='string'?$(w,selector):selector;assert.ok(el,String(selector));el.click();}
function fill(w,id,value){const el=w.document.getElementById(id);assert.ok(el,id);el.value=value;el.dispatchEvent(new w.Event('input',{bubbles:true}));el.dispatchEvent(new w.Event('change',{bubbles:true}));}
const reason=(w,r)=>{w.moveClock(1000);press(w,$$(w,'#mb [data-enote="reason"]').find(b=>b.dataset.reason===r));};
const source_=(w,s)=>{const el=$$(w,'input[name="enote-source"]').find(x=>x.value===s);assert.ok(el,s);el.checked=true;};
async function handover(w,done=false){await w.EncounterNotes.loadToday([PID]);$(w,'#hv-row td').innerHTML=w.EncounterNotes.handoverHTML(PID,'Alex Sample',done);return $(w,'.hv-notseen-slot');}
const dayBox=(w,out)=>new w.DOMParser().parseFromString(out.timeline,'text/html').body;
const history=()=>[enc('e2','2026-10-02','09:40','Example Nurse',COLLEAGUE,snap('Dusky','Colour dusky, ward informed.')),enc('e1','2026-10-01','11:05','Test Nurse',ME,snap('Healthy pink','First review.'))];

test('Handover: "Not seen today" appears only when it can be used, and never beside a saved review',async t=>{
  const w=setup(t,{notes:undefined});w.fixture.notes=undefined;
  assert.equal(text(await handover(w)),'','the table is not in the database yet');assert.equal(w.EncounterNotes.available(),false);
  w.fixture.notes=[];assert.equal(text(await handover(w)),'','not asked for again at once');
  w.moveClock(6*60*1000);assert.equal(text(await handover(w)),'Not seen today');
  assert.equal(text(await handover(w,true)),'','a review is saved today');
  w.TODAY='2026-10-05';w.fixture.enabled=false;assert.equal(text(await handover(w)),'');
});

test('Handover on a Sunday or a public holiday: every inpatient reads "Not seen" with the day or the feast, nothing to press, and a review takes its place',async t=>{
  const w=setup(t);w.generatedHolidaysForYear=y=>({[y+'-01-01']:"New Year's Day",[y+'-12-13']:'Republic Day',[y+'-12-25']:'Christmas Day'});
  const reads=async(day,done)=>{w.TODAY=day;return text(await handover(w,done));};
  assert.equal(await reads('2026-10-04'),'🚫 Not seen: Sunday');assert.equal($(w,'.hv-notseen').tagName,'SPAN','words, not a button');assert.equal($$(w,'#hv-row [data-enote]').length,0);
  assert.equal(await reads('2026-12-25'),'🚫 Not seen: Christmas Day (25 December)');assert.equal(await reads('2027-01-01'),"🚫 Not seen: New Year's Day (1 January)");
  assert.equal(await reads('2026-12-13'),'🚫 Not seen: Republic Day (13 December)','a feast on a Sunday is named');
  assert.equal(await reads('2026-10-04',true),'','seen that Sunday after all');assert.equal(await reads('2026-10-05'),'Not seen today','a working day as before');
  assert.equal(w.fixture.noteWrites.length,0,'nobody wrote anything');
  // A reason a nurse gave that day is said instead.
  w.TODAY='2026-10-04';w.fixture.notes.push(note('not_seen',{note_date:'2026-10-04',category:'In theatre',created_at:'2026-10-04T08:30:00Z'}));assert.equal(text(await handover(w)),'🚫 Not seen: in theatre · 10:30');
  // Also where the table of the reasons is not in the database, and never for somebody who may not write Encounters.
  const w2=setup(t);w2.fixture.notes=undefined;w2.TODAY='2026-10-04';assert.equal(text(await handover(w2)),'🚫 Not seen: Sunday');w2.fixture.enabled=false;assert.equal(text(await handover(w2)),'');
});

test('an admission: each Sunday and public holiday is listed by itself from the first day to the last, and a review of that day takes its place',t=>{
  const w=setup(t),J=w.JasonEncounters,ep={...w.fixture.episode,record_date:'2026-12-24',discharge_date:null,is_current:true};
  w.generatedHolidaysForYear=y=>({[y+'-01-01']:"New Year's Day",[y+'-12-25']:'Christmas Day'});w.TODAY='2027-01-03';   // a Sunday
  const E=(id,date,more)=>enc(id,date,'09:00','Test Nurse',ME,snap('Healthy pink','Seen.'),more),days=(o={},rows=[],notes=[])=>plain(J.notSeenDays(w.fixture.patient,{...ep,...o},rows,notes).map(x=>[x.date,x.to,x.why]));
  const all=[['2026-12-25','2026-12-25','Christmas Day'],['2026-12-27','2026-12-27','Sunday'],['2027-01-01','2027-01-01',"New Year's Day"],['2027-01-03','2027-01-03','Sunday']];
  assert.deepEqual(days(),all,'a patient with no review yet, today included');
  assert.deepEqual(days({},[E('e1','2026-12-27'),E('e2','2026-12-28')]),[all[0],all[2],all[3]],'seen on that Sunday: nothing says "not seen" any more');
  assert.deepEqual(days({},[enc('p1','2026-12-27','09:00','Test Nurse',ME,null,{nursing_report:'Schedule 5 permit — Signed',assessment:null})]),all,'a permit step is not a review');
  // They stay with that admission after the discharge, and stop on the day the patient went home.
  assert.deepEqual(days({discharge_date:'2026-12-27',is_current:false},[E('e1','2026-12-24')]),all.slice(0,2));assert.deepEqual(days({discharge_date:'2026-12-26',is_current:false}),all.slice(0,1));
  assert.deepEqual(days({is_current:false},[E('e1','2026-12-28')]),all.slice(0,2),'closed without a discharge date: up to its last review');
  // Days before the nurses wrote the reviews here are not called "not seen", except between two reviews.
  w.EncounterNotes.since='2026-12-26';assert.deepEqual(days(),all.slice(1));assert.deepEqual(days({},[E('e1','2026-12-24')]),all);w.EncounterNotes.since='2026-10-01';
  // A reason over several days: the day the patient was seen after all is left out, and its Sunday is not listed twice.
  const away=note('not_seen',{note_date:'2026-12-26',note_to:'2026-12-30',category:'In theatre'});
  assert.deepEqual(days({},[E('e1','2026-12-28')],[away]),[all[0],['2026-12-26','2026-12-27','In theatre'],['2026-12-29','2026-12-30','In theatre'],all[2],all[3]]);
  assert.deepEqual(days({},[],[away,markOf(away,'Wrong patient')]),all,'entered in error: the days read as if it was never given');
});

test('a reason given in the morning and a review in the afternoon: the review takes its place on the Handover, in the admission and on paper',async t=>{
  const given=note('not_seen',{note_date:'2026-10-05',category:'In theatre',created_at:'2026-10-05T07:30:00Z'}),w=setup(t,{records:history(),notes:[given]}),J=w.JasonEncounters,p=w.fixture.patient,ep=w.fixture.episode;
  assert.equal(text(await handover(w)),'🚫 Not seen: in theatre · 09:30');const list=rows=>dayBox(w,J.admission(p,ep,rows,{notes:w.fixture.notes})).textContent;assert.match(list(history()),/Not seen — In theatre/);
  await J.open(PID);await tick();fill(w,'jenc-notes','Back from theatre, stoma seen.');await J.save();await tick();
  assert.equal(text(await handover(w,true)),'');const rows=plain(w.fixture.records);assert.equal(rows.length,3);
  assert.doesNotMatch(list(rows),/In theatre/);assert.match(list(rows),/Back from theatre, stoma seen\./);
  for(const mode of ['summary','full'])assert.doesNotMatch(J.admissionPrintHTML(p,ep,rows,{notes:w.fixture.notes},mode,'Test Nurse'),/In theatre/);
  assert.equal(w.fixture.notes.length,1,'what the nurse wrote is not deleted');
});

test('Handover drawn before this file arrived (a slow connection): the places it left are filled, and the button works',async t=>{
  const place=(pid,done)=>'<span class="hv-notseen-slot" data-pid="'+pid+'" data-name="Alex Sample"'+(done?' data-done="1"':'')+'></span>',OTHER='33333333-3333-4333-8333-333333333333',THIRD='44444444-4444-4444-8444-444444444444';
  const w=setup(t,{row:place(PID)+place(OTHER,true)+place(THIRD),notes:[note('not_seen',{patient_id:THIRD,note_date:'2026-10-05',category:'Declined',created_at:'2026-10-05T07:00:00Z'})]});await tick();
  assert.deepEqual($$(w,'.hv-notseen-slot').map(text),['Not seen today','','🚫 Not seen: declined · 09:00'],'nothing beside a saved review');
  press(w,'.hv-notseen-slot button');assert.match(text($(w,'#mb')),/Alex Sample/);reason(w,'In theatre');await tick();
  assert.equal(text($(w,'.hv-notseen-slot')),'🚫 Not seen: in theatre · 14:05');
  // Places that are already filled are not asked for again.
  $(w,'#hv-row td').querySelectorAll('.hv-notseen-slot')[1].remove();const reads=w.fixture.noteReads;assert.ok(reads>0);
  await w.EncounterNotes.fillHandover();assert.equal(w.fixture.noteReads,reads);
});

test('Handover: two taps save the reason; the server signs it; Undo marks it as entered in error',async t=>{
  const w=setup(t),slot=await handover(w);
  press(w,slot.querySelector('button'));assert.ok(open(w));assert.match(text($(w,'#mb')),/^Not seen today.?Alex Sample · Mon 5 Oct\./);
  assert.deepEqual($$(w,'#mb [data-enote="reason"]').map(b=>b.dataset.reason),['In theatre','Off the ward (scan, test, outpatients)','Declined','Too unwell or asleep','Long stay, not due','Discharged before review','Other']);
  // The second half of a double tap is not a choice.
  press(w,'#mb [data-enote="reason"]');await tick();assert.equal(w.fixture.noteWrites.length,0);assert.ok(open(w));
  reason(w,'In theatre');await tick();
  assert.equal(w.fixture.noteWrites.length,1);const row=w.fixture.noteWrites[0];
  assert.match(row.id,/^[0-9a-f-]{36}$/);assert.deepEqual({...row,id:''},{id:'',patient_id:PID,kind:'not_seen',note_date:'2026-10-05',note_to:null,category:'In theatre',body:'',episode_id:EP},'no signature is sent: the server writes it');
  assert.equal(open(w),false);assert.equal(text($(w,'.hv-notseen')),'🚫 Not seen: in theatre · 14:05');assert.ok($(w,'.hv-notseen').classList.contains('is-set'));
  assert.match(text($(w,'.enote-toast')),/Not seen: in theatre\./);
  press(w,'.enote-toast button');await tick();
  assert.equal(w.fixture.notes.length,2);assert.equal(w.fixture.notes[1].kind,'entered_in_error');assert.equal(w.fixture.notes[1].corrects_id,row.id);assert.equal(w.fixture.notes[1].body,'Undone straight after saving');
  assert.equal(text($(w,'.hv-notseen')),'Not seen today','a reason can be given again');
});

test('a reason already given can be marked wrong and the right one tapped, or another added for a later try',async t=>{
  const w=setup(t,{notes:[note('not_seen',{note_date:'2026-10-05',category:'Declined',body:'asked to come back after lunch',created_at:'2026-10-05T07:30:00Z'})]}),slot=await handover(w);
  assert.equal(text(slot),'🚫 Not seen: declined · 09:30');press(w,slot.querySelector('button'));
  assert.match(text($(w,'.enote-recorded')),/Declined — asked to come back after lunch 09:30 · Example Nurse/);
  press(w,'.enote-recorded [data-enote="error"]');assert.match(text($(w,'#mb')),/Entered in error/);assert.match(text($(w,'.enote-quote')),/Not seen — Declined/);
  press(w,'[data-enote="save-error"]');assert.match($(w,'#enote-msg').textContent,/Write why it is wrong/);assert.equal(w.fixture.noteWrites.length,0);
  press(w,'[data-enote="why"][data-why="Wrong reason"]');press(w,'[data-enote="save-error"]');await tick();
  assert.deepEqual(w.fixture.noteWrites.map(r=>[r.kind,r.body]),[['entered_in_error','Wrong reason']]);
  assert.ok(open(w),'back at the reasons');assert.match(text($(w,'#mb h2')),/Not seen today/);assert.equal($(w,'.enote-recorded'),null);
  reason(w,'Too unwell or asleep');await tick();assert.equal(text($(w,'.hv-notseen')),'🚫 Not seen: too unwell or asleep · 14:05');
});

test('"Other" needs words; a typed reason is not lost by accident',async t=>{
  const w=setup(t),slot=await handover(w);press(w,slot.querySelector('button'));
  reason(w,'Other');await tick();assert.equal(w.fixture.noteWrites.length,0);assert.match($(w,'#enote-msg').textContent,/Write the reason above/);
  fill(w,'enote-detail','Ward closed for cleaning');const asked=[];w.confirm=m=>{asked.push(m);return false;};
  press(w,'[data-enote="cancel"]');assert.equal(asked.length,1);assert.ok(open(w),'kept open');
  reason(w,'Other');await tick();assert.equal(w.fixture.notes[0].body,'Ward closed for cleaning');assert.equal(text($(w,'.hv-notseen')),'🚫 Not seen: Ward closed for cleaning · 14:05');
});

test('a lost answer is checked, a repeat cannot save twice, and a refusal is shown in plain words',async t=>{
  const w=setup(t),slot=await handover(w);press(w,slot.querySelector('button'));
  // Saved, but the answer was lost: found again by its own id.
  w.fixture.onNoteInsert=(row,save)=>{save(row);return {data:null,error:{code:'',message:'TypeError: Failed to fetch'}};};
  reason(w,'Declined');await tick();assert.equal(w.fixture.notes.length,1);assert.equal(open(w),false);assert.equal(text($(w,'.hv-notseen')),'🚫 Not seen: declined · 14:05');
  // Not saved and no answer: it says so, and trying again sends the same id.
  const w2=setup(t);press(w2,(await handover(w2)).querySelector('button'));
  w2.fixture.onNoteInsert=()=>({data:null,error:{code:'',message:'<html>502 Bad Gateway</html>'}});
  reason(w2,'Declined');await tick();assert.ok(open(w2));assert.match($(w2,'#enote-msg').textContent,/could not be confirmed that this was saved \(no clear answer from the server\)\. Try again/);assert.equal($(w2,'#mb [data-enote="reason"]').disabled,false);
  w2.fixture.onNoteInsert=null;reason(w2,'Declined');await tick();assert.equal(w2.fixture.noteWrites[0].id,w2.fixture.noteWrites[1].id);assert.equal(w2.fixture.notes.length,1);
  // Refused by the server: its own words, nothing looked for.
  const w3=setup(t);press(w3,(await handover(w3)).querySelector('button'));
  w3.fixture.onNoteInsert=()=>({data:null,error:{code:'22023',message:'Check the date: it cannot be in the future.'}});
  reason(w3,'Declined');await tick();assert.equal($(w3,'#enote-msg').textContent,'Check the date: it cannot be in the future.');
  w3.fixture.onNoteInsert=()=>({data:null,error:{code:'42501',message:'new row violates row-level security policy for table "encounter_notes"'}});
  reason(w3,'Declined');await tick();assert.match($(w3,'#enote-msg').textContent,/does not allow adding this note/);
});

// Mon 28 Sep is before the admission (Thu 1 Oct); Sun 4 Oct has no visit.
const quiet=(w,o)=>plain(w.JasonEncounters.journey({patient:w.fixture.patient,episodes:[w.fixture.episode],episodeId:EP,...o}).filter(i=>i.kind==='quiet').map(i=>[i.date,i.to,i.tone]));
test('No record: only past weekdays with neither a review nor a reason, and only when the notes are known',t=>{
  const w=setup(t),rows=[enc('e1','2026-10-01','11:05','Test Nurse',ME,snap('Healthy pink','First review.'))];
  assert.deepEqual(quiet(w,{rows,cutoff:'2026-10-05'}),[['2026-10-04','2026-10-04','novisit']],'not known: nothing is claimed');
  assert.deepEqual(quiet(w,{rows,notes:[],cutoff:'2026-10-05'}),[['2026-10-02','2026-10-03','norecord'],['2026-10-04','2026-10-04','novisit']]);
  // Today has not ended, so it is never called "No record" (the admission page includes today).
  assert.deepEqual(quiet(w,{rows,notes:[],cutoff:'2026-10-06'}),[['2026-10-02','2026-10-03','norecord'],['2026-10-04','2026-10-04','novisit']]);
  // Days before the button existed could not be given a reason.
  w.EncounterNotes.since='2026-10-03';assert.deepEqual(quiet(w,{rows,notes:[],cutoff:'2026-10-05'}),[['2026-10-03','2026-10-03','norecord'],['2026-10-04','2026-10-04','novisit']]);w.EncounterNotes.since='2026-10-01';
  // A reason explains its day; one entered in error does not.
  const n=note('not_seen',{note_date:'2026-10-02',category:'In theatre'});
  assert.deepEqual(quiet(w,{rows,notes:[n],cutoff:'2026-10-05'}),[['2026-10-03','2026-10-03','norecord'],['2026-10-04','2026-10-04','novisit']]);
  assert.deepEqual(quiet(w,{rows,notes:[n,markOf(n,'Wrong patient')],cutoff:'2026-10-05'}),[['2026-10-02','2026-10-03','norecord'],['2026-10-04','2026-10-04','novisit']]);
  // A stretch covers its Sunday too; a planned gap stays "Not due".
  assert.deepEqual(quiet(w,{rows,notes:[note('not_seen',{note_date:'2026-10-02',note_to:'2026-10-04',category:'Long stay, not due'})],cutoff:'2026-10-05'}),[]);
  const planned=[enc('e1','2026-10-01','11:05','Test Nurse',ME,snap('Healthy pink','Settled.',{next_review:{plan:'next week',due:'2026-10-08'}}))];
  assert.deepEqual(quiet(w,{rows:planned,notes:[],cutoff:'2026-10-05'}),[['2026-10-02','2026-10-03','notdue'],['2026-10-04','2026-10-04','novisit']]);
});

test('Previous reviews: a reason is added to a past day from the pane while writing, limited to the days between the reviews',async t=>{
  const w=setup(t,{records:[enc('e1','2026-10-01','11:05','Test Nurse',ME,snap('Healthy pink','First review.'))]});
  await w.JasonEncounters.open(PID);await tick();
  const pane=()=>$(w,'.jenc-prev-scroll'),notes=$(w,'#jenc-notes');fill(w,'jenc-notes','Half-written review of today');
  assert.match(text(pane()),/Fri 2 Oct – Sat 3 Oct No record — no review or reason saved Add reason Sun 4 Oct POD 4 🚫 Not seen — Sunday/);
  press(w,pane().querySelector('[data-enote="explain"]'));assert.match(text($(w,'#mb')),/^Why was there no review\?.?Alex Sample/);
  assert.equal($(w,'#enote-from').min,'2026-10-02');assert.equal($(w,'#enote-to').max,'2026-10-04','up to yesterday');
  assert.ok(!$$(w,'#mb [data-enote="reason"]').some(b=>b.dataset.reason==='Discharged before review'));
  fill(w,'enote-from','2026-10-03');fill(w,'enote-to','2026-10-02');reason(w,'Declined');await tick();assert.match($(w,'#enote-msg').textContent,/Choose days from Fri 2 Oct to Sun 4 Oct/);
  fill(w,'enote-from','2026-10-02');fill(w,'enote-to','2026-10-03');reason(w,'Long stay, not due');await tick();
  assert.deepEqual(w.fixture.noteWrites.map(r=>[r.note_date,r.note_to,r.category,r.episode_id]),[['2026-10-02','2026-10-03','Long stay, not due',EP]]);
  assert.match(text(pane()),/Fri 2 Oct – Sat 3 Oct ?🚫 Not seen — Long stay, not due written later: Mon 5 Oct 14:05 · Test Nurse/);assert.doesNotMatch(text(pane()),/No record/);
  assert.equal($(w,'#jenc-notes'),notes,'the form was not redrawn');assert.equal(w.JasonEncounters.state.draft.notes,'Half-written review of today');
});

test('notes that could not be read: no day is called "No record", and the pane says why',async t=>{
  const w=setup(t,{records:[enc('e1','2026-10-01','11:05','Test Nurse',ME,snap('Healthy pink','First review.'))]});w.fixture.notesError={code:'57014',message:'canceling statement due to statement timeout'};
  await w.JasonEncounters.open(PID);await tick();
  assert.doesNotMatch(text($(w,'.jenc-prev')),/No record/);assert.match(text($(w,'.jenc-prev-warn')),/could not be loaded/);
  const out=w.JasonEncounters.admission(w.fixture.patient,w.fixture.episode,w.fixture.records,{notes:null,notesFailed:true});
  assert.match(text(dayBox(w,out)),/could not be loaded/);assert.doesNotMatch(out.timeline,/data-enote/);
  assert.match(w.JasonEncounters.admissionPrintHTML(w.fixture.patient,w.fixture.episode,w.fixture.records,{notes:null,notesFailed:true},'summary',''),/could not be loaded when this was printed/);
});

test('without the table in the database the Encounter and the admission page are as before',async t=>{
  const w=setup(t,{records:history()});w.fixture.notes=undefined;await w.JasonEncounters.open(PID,'e2');await tick();
  assert.equal($(w,'[data-enote]'),null);assert.equal($(w,'.jenc-prev-warn'),null);assert.doesNotMatch(text($(w,'#page-jason-encounters')),/No record|Addend/);
  assert.doesNotMatch(w.JasonEncounters.admission(w.fixture.patient,w.fixture.episode,w.fixture.records,{notes:null}).timeline,/data-enote|No record/);
});

test('an addendum on a saved review: what, from whom, when and by whom; the review itself is not touched',async t=>{
  const w=setup(t,{records:history()});w.openComplicationsManager=(...a)=>{w.opened=a;};
  await w.JasonEncounters.open(PID,'e2');await tick();const before=JSON.stringify(w.fixture.records);
  press(w,'#jenc-add-slot button');assert.match(text($(w,'#mb')),/Addendum.?Alex Sample · to the review of Fri 2 Oct/);
  assert.deepEqual(plain(w.EncounterNotes.sources),['Phone call','CT or other imaging','Lab result','Doctor or team','Ward nurse','Patient or relative','Other']);
  assert.equal($(w,'#enote-date').value,'2026-10-05');assert.equal($(w,'#enote-time').value,'14:05');
  const save=async()=>{press(w,'[data-enote="save-addendum"]');await tick();return $(w,'#enote-msg')?.textContent||'';};
  assert.match(await save(),/Choose where it came from/);source_(w,'Phone call');fill(w,'enote-who','surgical registrar');
  assert.match(await save(),/Write what was said or found/);fill(w,'enote-body','CT shows a small parastomal collection.\nFor drainage tomorrow.');
  fill(w,'enote-time','18:00');assert.match(await save(),/That time has not come yet/);
  fill(w,'enote-date','2026-10-06');assert.match(await save(),/today or earlier/);
  // Before the admission is unusual: it asks, and keeps the dialog when told no.
  const asked=[];w.confirm=m=>{asked.push(m);return false;};fill(w,'enote-date','2026-09-30');await save();assert.match(asked[0],/Wed 30 Sep is before this admission \(Thu 1 Oct\)/);assert.ok(open(w));w.confirm=()=>true;
  assert.equal(w.fixture.noteWrites.length,0);
  fill(w,'enote-date','2026-10-05');fill(w,'enote-time','11:20');await save();
  assert.deepEqual({...w.fixture.noteWrites[0],id:''},{id:'',patient_id:PID,episode_id:EP,encounter_id:'e2',kind:'addendum',note_date:'2026-10-05',note_time:'11:20',category:'Phone call',from_who:'surgical registrar',body:'CT shows a small parastomal collection.\nFor drainage tomorrow.'});
  assert.equal(open(w),false);assert.equal(JSON.stringify(w.fixture.records),before);assert.equal(w.fixture.calls.length,0,'the encounter was not saved again');
  const block=$(w,'article.jenc-document .jenc-addenda');assert.ok(block,'inside the report, so it prints with it');
  assert.match(text(block),/^Addendum ?📎 Addendum ?Phone call · surgical registrar ?Mon 5 Oct 11:20 ?CT shows a small parastomal collection\. For drainage tomorrow\. ?Written 14:05 · Test Nurse/);
  press(w,'.enote-toast button');assert.deepEqual(w.opened,[PID,'Encounter']);
  // The summary, the history and an edit of the review carry it too.
  press(w,'[data-action="summary"]');assert.match(text($(w,'.jenc-summary .jenc-addenda')),/parastomal collection/);press(w,'[data-action="summary-back"]');
  press(w,'[data-action="history"]');assert.match(text($(w,'.jenc-history-card')),/parastomal collection/);
});

test('an addendum on today’s review stays in view while the review is corrected; a new review and a permit step offer none',async t=>{
  const today=enc('today','2026-10-05','09:00','Test Nurse',ME,snap('Healthy pink','Seen today.'));
  const w=setup(t,{records:[today].concat(history()),notes:[note('addendum',{encounter_id:'today',note_date:'2026-10-05',category:'Lab result',body:'Potassium 3.1',created_at:'2026-10-05T10:00:00Z'})]});
  await w.JasonEncounters.open(PID);await tick();assert.ok($(w,'#jenc-add-slot button'));press(w,'[data-action="edit"]');
  assert.equal($(w,'#jenc-add-slot'),null);assert.match(text($(w,'.jenc-split-main .jenc-addenda')),/Potassium 3\.1/);
  const w2=setup(t,{records:history()});await w2.JasonEncounters.open(PID);await tick();assert.equal($(w2,'[data-enote="addendum"]'),null,'nothing saved yet to add to');
  const step={id:'s5',patient_id:PID,episode_id:EP,episode_ref:'EP-DEMO',encounter_date:'2026-10-02',created_at:'2026-10-02T08:00:00Z',created_by_name:'Example Nurse',nursing_report:'Schedule 5 permit — Signed on 02-10-2026.'};
  const w3=setup(t,{records:[step].concat(history())});await w3.JasonEncounters.open(PID,'s5');await tick();assert.equal($(w3,'[data-enote="addendum"]'),null);
});

test('Previous reviews: an addendum reads under its review, points to it on the day it was written, and is marked new for the nurse who was off',async t=>{
  // I reviewed on Thursday and Saturday. On Monday a colleague added to Friday's review, and to the admission.
  const recs=[enc('e3','2026-10-03','10:15','Test Nurse',ME,snap('Healthy pink','My second review.'))].concat(history());
  const ct=note('addendum',{encounter_id:'e2',note_date:'2026-10-05',note_time:'08:10',category:'CT or other imaging',body:'Small collection beside the stoma.',created_at:'2026-10-05T06:30:00Z'});
  const team=note('addendum',{note_date:'2026-10-05',category:'Doctor or team',body:'Plan for home on Thursday.',created_at:'2026-10-05T06:40:00Z'});
  const mine=note('addendum',{encounter_id:'e1',note_date:'2026-10-02',category:'Ward nurse',body:'My own addendum.',created_at:'2026-10-03T12:00:00Z',created_by_email:ME,created_by_name:'Test Nurse'});
  const wrong=note('addendum',{encounter_id:'e2',note_date:'2026-10-05',category:'Phone call',body:'About another patient.',created_at:'2026-10-05T06:50:00Z'});
  const w=setup(t,{records:recs,notes:[ct,team,mine,wrong,markOf(wrong,'Wrong patient')]});await w.JasonEncounters.open(PID);await tick();
  const pane=$(w,'.jenc-prev'),scroll=$(w,'.jenc-prev-scroll');
  assert.match(text($(w,'.jenc-prev-sub')),/Last review Sat 3 Oct · POD 3 · Test Nurse · 2 addenda by colleagues since you last saw this patient \(Sat 3 Oct\)/);
  const friday=$$(w,'.jenc-tl-review').find(x=>x.dataset.encounterId==='e2');
  assert.match(text(friday),/CT or other imaging ?Mon 5 Oct 08:10 ?New ?Small collection beside the stoma\. ?Written 08:30 · Example Nurse/);
  const struck=friday.querySelector('.is-error');assert.match(text(struck),/About another patient\..*Entered in error — Wrong patient/);assert.equal(struck.querySelector('.enote-new'),null);
  assert.equal($$(w,'.enote-new').length,2,'not on my own');
  const t0=text(scroll),at=x=>{const i=t0.indexOf(x);assert.ok(i>=0,x);return i;};
  assert.ok(at('Since you last saw this patient')<at('📎 Addendum to the review of Fri 2 Oct — CT or other imaging: Small collection beside the stoma.'));
  assert.ok(at('📎 Addendum to the review of Fri 2 Oct')<at('Plan for home on Thursday.'));
  assert.equal(t0.split('Addendum to the review of').length-1,2,'one pointer for the CT, one for mine written the next day, none for the one in error');
  assert.equal(pane.querySelector('[data-enote="addendum"],[data-enote="error"]'),null,'the pane is for reading');
});

test('the count by colleagues keeps its wording, and joins reviews and addenda when there are both',async t=>{
  const w=setup(t,{records:history()});await w.JasonEncounters.open(PID);await tick();assert.match(text($(w,'.jenc-prev-sub')),/ · 1 by colleagues since you last saw this patient \(Thu 1 Oct\)/);
  const w2=setup(t,{records:history(),notes:[note('addendum',{encounter_id:'e2',category:'Lab result',body:'Hb 9.8',created_at:'2026-10-02T12:00:00Z'})]});await w2.JasonEncounters.open(PID);await tick();
  assert.match(text($(w2,'.jenc-prev-sub')),/ · 1 review and 1 addendum by colleagues since you last saw this patient \(Thu 1 Oct\)/);
});

test('a patient with no review yet: yesterday’s reason can still be read in the pane',async t=>{
  const w=setup(t,{notes:[note('not_seen',{note_date:'2026-10-03',category:'In theatre',created_at:'2026-10-03T08:00:00Z'})]});w.stomaTimeline=()=>[{uid:'stoma-one',code:'S1',type:'Loop ileostomy',origin:'initial',formed:''}];
  await w.JasonEncounters.open(PID);await tick();assert.match(text($(w,'.jenc-prev')),/No earlier review in this admission.*Sat 3 Oct ?🚫 Not seen — In theatre ?10:00 · Example Nurse/);
});

// ── the admission page (index.html) ──
function admissionPage(w){
  Object.assign(w,{htmlSafe:x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),jsSafe:String,fmtShortDate:String,patientHeaderAvatarHTML:()=>'',isPermitEntry:()=>false,linkPermitSteps:x=>x,episodeWardBed:()=>'SW1 - 12',getCurrentUserForAudit:async()=>null});
  w.eval('var careEpisodeView=null,careEpisodeRequest=0,clrState={};');
  for(const n of ['openCareEpisode','careEpisodePageHTML','printCareEpisode'])w.eval(source(n));
  const from=html.indexOf("window.addEventListener('encounter-note-saved'"),to=html.indexOf('\n});',from);assert.ok(from>0&&to>from);w.eval(html.slice(from,to+4));
  const q=w.SB.from;w.SB.from=table=>{const x=q(table);if(table==='clinical_records')x.single=async()=>({data:plain(w.fixture.episode),error:null});return x;};
}
test('admission page: addenda under their review and on the admission, also after the discharge; reasons and corrections in place',async t=>{
  const w=setup(t,{records:history()});admissionPage(w);Object.assign(w.fixture.episode,{discharge_date:'2026-10-04',is_current:false,detail:'Ward SW1, Bed 12'});
  await w.openCareEpisode(EP,PID);await tick();const page=()=>$(w,'#page-care-episode'),days=()=>$(w,'.care-episode-days > section');
  assert.equal(w.careEpisodeView.data.notesFailed,false);
  page().querySelector('details.jenc-adm-sec').open=false;const facts=page().querySelector('.jenc-adm-facts');
  // On the admission itself, after the discharge.
  assert.match(text($(w,'.enote-admission')),/＋ Addendum to this admission For something learnt that belongs to no single review, also after the discharge\./);
  press(w,'.enote-admission button');assert.match(text($(w,'#mb')),/to this admission/);source_(w,'Phone call');fill(w,'enote-body','Ward called: readmission planned.');press(w,'[data-enote="save-addendum"]');await tick();
  assert.equal(w.fixture.noteWrites[0].encounter_id,null);const after=text(days());assert.ok(after.indexOf('Discharged Sun 4 Oct')<after.indexOf('Ward called: readmission planned.'),'below the discharge');
  assert.equal(page().querySelector('.jenc-adm-facts'),facts,'only the day-by-day record is redrawn');assert.equal(page().querySelector('details.jenc-adm-sec').open,false);
  // On one review.
  press(w,'.jenc-tl-review[data-encounter-id="e1"] [data-enote="addendum"]');assert.match(text($(w,'#mb')),/to the review of Thu 1 Oct/);source_(w,'Patient or relative');fill(w,'enote-date','2026-10-01');fill(w,'enote-body','Daughter will help at home.');
  assert.equal($(w,'#enote-time').value,'','the time now is not the time of another day');press(w,'[data-enote="save-addendum"]');await tick();
  assert.match(text($(w,'.jenc-tl-review[data-encounter-id="e1"]')),/Daughter will help at home\. ?Written Mon 5 Oct 14:05 · Test Nurse/);
  // Entered in error: it stays, crossed through, with the reason.
  press(w,'.jenc-tl-review[data-encounter-id="e1"] [data-enote="error"]');assert.ok(!$$(w,'[data-why]').some(b=>b.dataset.why==='Wrong reason'));fill(w,'enote-why','Wrong patient');press(w,'[data-enote="save-error"]');await tick();
  const e1=$(w,'.jenc-tl-review[data-encounter-id="e1"]');assert.ok(e1.querySelector('.enote-add.is-error'));assert.match(text(e1),/Daughter will help at home\..*Entered in error — Wrong patient/);assert.equal(e1.querySelector('[data-enote="error"]'),null);
  assert.equal(open(w),false,'it does not lead to "Not seen today"');
  // A day without a record gets its reason here too (Sat 3 Oct, between the review and the discharge).
  assert.match(text(days()),/Sat 3 Oct ?POD 3 ?No record — no review or reason saved ?Add reason/);press(w,'[data-enote="explain"]');assert.equal($(w,'#enote-from'),null,'one day only');reason(w,'Declined');await tick();
  assert.match(text(days()),/Sat 3 Oct ?POD 3 ?🚫 Not seen — Declined ?written later: Mon 5 Oct 14:05 · Test Nurse/);
  // Both prints carry all of it, without buttons.
  const printed=[];w.openPrintDocument=(a,b,body)=>printed.push(body);w.printCareEpisode('summary');w.printCareEpisode('full');
  for(const body of printed){assert.match(body,/Ward called: readmission planned\./);assert.match(body,/enote-add is-error/);assert.match(body,/\.is-error \.enote-text\{text-decoration:line-through\}/);assert.match(body,/Not seen — Declined/);assert.doesNotMatch(body,/data-enote=/);}
});

test('text written by a nurse is shown as text, never as page code',async t=>{
  const bad='<img src=x onerror="window.hacked=1"> & "quotes"',w=setup(t,{records:history(),notes:[note('addendum',{encounter_id:'e2',category:'Other',from_who:bad,body:bad}),note('not_seen',{note_date:'2026-10-05',category:'Other',body:bad})]});
  const slot=await handover(w);assert.equal(slot.querySelector('img'),null);await w.JasonEncounters.open(PID,'e2');await tick();
  assert.equal($(w,'#page-jason-encounters img'),null);assert.ok(text($(w,'.enote-add')).includes(bad));press(w,'.enote-add [data-enote="error"]');assert.equal($(w,'#mb img'),null);assert.equal(w.hacked,undefined);
});

test('both Holistic summaries tell an addendum in the story of the admission, and leave out one entered in error',async t=>{
  for(const [file,name] of [['assets/holistic-summary.js','HolisticSummary'],['assets/holistic-summary-next.js','HolisticSummaryNext']]){
    const w=setup(t),wrong=note('addendum',{note_date:'2026-10-03',category:'Lab result',body:'About another patient.'});
    const notes=[note('addendum',{encounter_id:'e2',note_date:'2026-10-03',category:'CT or other imaging',from_who:'radiology',body:'small collection beside the stoma'}),wrong,markOf(wrong,'Wrong patient'),note('not_seen',{note_date:'2026-10-03',category:'Declined'})];
    w.clrState={patient:{...plain(w.fixture.patient),is_inpatient:true,inpatient_since:'2026-10-01'},rows:[plain(w.fixture.episode)],appts:[],encounters:history(),encounterNotes:notes};
    w.document.body.insertAdjacentHTML('beforeend','<div id="hs-host"></div><div id="story"></div>');w.eval(read(file));
    // The story as it is printed and emailed (the 2027 one shows it on the screen too).
    const draw=()=>{w[name].mount($(w,'#hs-host'),w.clrState.patient);$(w,'#story').innerHTML=w[name]._build().sto.paras.map(p=>'<p>'+p.html+'</p>').join('');return text($(w,'#story'));};
    assert.match(draw(),/an addendum \(CT or other imaging · radiology\) recorded: small collection beside the stoma/i,name);assert.doesNotMatch(draw(),/About another patient|Declined/,name);
    if(name==='HolisticSummaryNext')assert.match(text($(w,'#hs-host')),/small collection beside the stoma/i);
    // Notes that are not known, or another patient's, add nothing.
    w.clrState.encounterNotes=null;assert.doesNotMatch(draw(),/addendum/i,name);
  }
});
