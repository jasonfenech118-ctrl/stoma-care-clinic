// Continuity of care in the Encounter and on the admission page: post-op day,
// Previous reviews (oldest at the top, opened at the latest), days not seen,
// "Last review" hints, Next review, teaching levels, and the printed admission.
// Synthetic patients, dates and nurses only.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const {boot}=require('./jason-encounters.fixture.cjs');
const script=fs.readFileSync(path.join(__dirname,'../../assets/jason-encounters.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const plain=x=>JSON.parse(JSON.stringify(x));
function source(name){const m=html.match(new RegExp('(?:async )?function '+name+'\\('));assert(m,name);return html.slice(m.index,html.indexOf('\n}',m.index)+2);}

const ME='jason.fenech@gov.mt',COLLEAGUE='example.nurse@example.test';
function snap(colour,notes,more={}){
  return {stomas:[
    {uid:'stoma-one',number:'S1',type:'Loop ileostomy',colour,output:['Flatus present'],skin:{status:'Healthy',problems:[]},appliances:['Drainable pouch'],accessories:['Barrier ring'],complications:[],notes:'',rod:{status:'In place',due:'2026-10-07',removed:''},rod_asked:true},
    {uid:'stoma-two',number:'S2',type:'Urostomy',colour:'Healthy pink',output:['Urine clear'],skin:{status:'Healthy',problems:[]},appliances:['Urostomy pouch'],accessories:['Night drainage bag'],complications:[],notes:''}],
    scope:['stoma-one','stoma-two'],notes,referrals:[],...more};
}
function enc(id,date,time,author,email,snapshot){
  const at=date+'T'+time+':00Z',report='Saved report '+id;
  return {id,patient_id:'11111111-1111-4111-8111-111111111111',episode_id:'22222222-2222-4222-8222-222222222222',episode_ref:'EP-DEMO',encounter_date:date,created_at:at,created_by_name:author,created_by_email:email,nursing_report:report,
    assessment:{schema:2,current_version:1,snapshot,versions:[{version:1,saved_at:at,author_name:author,author_email:email,snapshot,report}]}};
}
const LONG='Synthetic long report. '+'Stoma reviewed with the ward team and plan discussed. '.repeat(7)+'TAIL-OF-THE-REPORT';
// Thu 1 Oct (me), Fri 2 Oct and Sat 3 Oct (a colleague); Sun 4 Oct no visit; today Mon 5 Oct.
function history(){return [
  enc('e3','2026-10-03','10:15','Staff Nurse Example',COLLEAGUE,snap('Healthy pink',LONG)),
  enc('e2','2026-10-02','09:40','Staff Nurse Example',COLLEAGUE,snap('Dusky','Colour dusky, ward informed.')),
  enc('e1','2026-10-01','11:05','Jason Fenech',ME,snap('Dusky','First review after the operation.'))];}
const SITING={id:'s1',session_date:'2026-09-20',consultant:'Firm Example',siting_for:'Loop ileostomy',proposed_operation:'Synthetic anterior resection',status:'seen',notes:'Synthetic siting note',checklist:{stoma_types:['Loop ileostomy'],stoma_marks:[{x:1,y:2}],signed_name:'Siting Nurse Example',signed_date:'2026-09-20'}};
function setup(t,{records=[],siting=null,operated=true}={}){
  const dom=new JSDOM('<div id="app"><main class="main"><section id="page-handover" class="page active"><table><tr><td>All patients</td></tr></table></section></main></div>',{runScripts:'outside-only',url:'https://example.test'});
  t.after(()=>dom.window.close());const w=dom.window;boot(w);
  const stomas=[{uid:'stoma-one',code:'S1',type:'Loop ileostomy',typeLabel:'Loop ileostomy',shortLabel:'Ileo',origin:'initial',formed:operated?'2026-09-30':''},{uid:'stoma-two',code:'S2',type:'Urostomy',typeLabel:'Urostomy',shortLabel:'Uro',origin:'initial',formed:operated?'2026-09-30':''}];
  w.stomaTimeline=()=>plain(stomas);w.fixture.patient.procedure_performed='Synthetic operation: loop ileostomy and ileal conduit';
  w.fixture.records=records;w.sitingChecklistOf=ss=>ss&&ss.checklist||null;w.sitingStatusLabel=()=>'Seen';
  if(siting)w.fetchPatientSiting=async()=>plain(siting);
  w.eval(script);return w;
}
const tick=()=>new Promise(r=>setTimeout(r,0));
function pick(w,selector){const el=w.document.querySelector(selector);assert.ok(el,selector);el.checked=true;el.dispatchEvent(new w.Event('change',{bubbles:true}));}
function click(w,action){const el=w.document.querySelector('[data-action="'+action+'"]');assert.ok(el,action);el.click();}
const order=(text,parts)=>parts.map(p=>{const i=text.indexOf(p);assert.ok(i>=0,'missing: '+p);return i;});

test('days with no ward visit: Sundays and public holidays; the next review skips them',t=>{
  const w=setup(t),J=w.JasonEncounters;
  assert.equal(J.noVisitReason('2026-10-04'),'Sunday');assert.equal(J.noVisitReason('2026-10-05'),'');
  w.holidays={'2026-10-07':'Synthetic Holiday'};assert.equal(J.noVisitReason('2026-10-07'),'Synthetic Holiday');
  assert.equal(J.nextReviewDue('2026-10-03','tomorrow'),'2026-10-05','Saturday → Monday, not Sunday');
  assert.equal(J.nextReviewDue('2026-10-05','2-3 days'),'2026-10-08','the holiday is skipped');
  assert.equal(J.nextReviewDue('2026-10-05','next week'),'2026-10-12');assert.equal(J.nextReviewDue('2026-10-05','when asked'),'');
  w.generatedHolidaysForYear=()=>({'2026-12-25':'Christmas Day'});w.holidays={};assert.equal(J.noVisitReason('2026-12-25'),'Christmas Day');
  w.holidays={'2026-10-04':'Synthetic Feast'};assert.equal(J.noVisitReason('2026-10-04'),'Synthetic Feast','a feast on a Sunday is named');w.holidays={};
  assert.equal(J.dayLabel('2026-10-05'),'Mon 5 Oct');assert.equal(J.dayLabel('2025-12-31'),'Wed 31 Dec 2025');
});

test('post-op day counts from the latest operation, for six months, and not without one',t=>{
  const w=setup(t),J=w.JasonEncounters,ops=J.operationsOf(w.fixture.patient);
  assert.equal(ops.length,1);assert.equal(ops[0].date,'2026-09-30');assert.match(ops[0].texts.join(' '),/Synthetic operation/);
  assert.equal(J.podOn('2026-10-05',ops),5);assert.equal(J.podOn('2026-09-29',ops),null);assert.equal(J.podOn('2027-06-01',ops),null);
  const w2=setup(t,{operated:false});assert.deepEqual(plain(w2.JasonEncounters.operationsOf(w2.fixture.patient)),[]);
});

test('Previous reviews: oldest at the top from the siting and the operation, opened at the latest, marking what colleagues saw since',async t=>{
  const w=setup(t,{records:history(),siting:SITING});await w.JasonEncounters.open(w.fixture.patient.id);await tick();await tick();
  const box=w.document.querySelector('.jenc-split-side .jenc-prev');assert.ok(box,'the pane sits beside (or above) the form');assert.ok(box.classList.contains('is-open'),'open while writing');
  assert.ok(w.document.querySelector('.jenc-split-main [data-step="review"]'),'the form is in the main column');
  assert.ok(box.classList.contains('jenc-no-print'));assert.equal(box.querySelector('.jenc-prev-head').getAttribute('aria-expanded'),'true');
  const sub=box.querySelector('.jenc-prev-head').textContent;assert.match(sub,/this admission/);
  assert.match(sub,/Last review Sat 3 Oct · POD 3 · Staff Nurse Example/);assert.match(sub,/2 by colleagues since you last saw this patient \(Thu 1 Oct\)/);
  const scroll=box.querySelector('.jenc-prev-scroll');assert.equal(scroll.getAttribute('tabindex'),'0');assert.match(scroll.getAttribute('aria-label'),/oldest at the top/);
  const text=scroll.textContent;
  const [siting,op,admitted,first,marker,second,third,sunday]=order(text,['Pre-operative siting','Operation','Admitted Thu 1 Oct','Thu 1 Oct','Since you last saw this patient','Fri 2 Oct','Sat 3 Oct','Not seen — Sunday']);
  assert.ok(siting<op&&op<admitted&&admitted<marker&&first<marker&&marker<second&&second<third&&third<sunday,'chronological, latest at the bottom');
  assert.match(text,/Firm Example/);assert.match(text,/Siting Nurse Example/);assert.match(text,/Synthetic operation/);
  assert.match(text,/TAIL-OF-THE-REPORT/,'the written report is shown in full');
  const items=[...scroll.querySelectorAll('.jenc-tl-review')];assert.equal(items.length,3);assert.ok(items[2].classList.contains('is-latest'));assert.ok(items[0].classList.contains('is-mine'));
  assert.match(w.document.querySelector('.jenc-head').textContent+w.document.querySelector('#page-jason-encounters').textContent,/POD 5/);
});

test('"Last review" hints show what was seen before without filling today\'s findings',async t=>{
  const w=setup(t,{records:history()});await w.JasonEncounters.open(w.fixture.patient.id);
  const s=w.JasonEncounters.state;assert.equal(s.record,null);assert.equal(s.draft.stomas[0].colour,'','nothing is copied');
  const hints=[...w.document.querySelectorAll('.jenc-lasttime')].map(x=>x.textContent);
  assert.ok(hints.some(h=>/^Last review \(Sat 3 Oct\): Healthy pink$/.test(h)),hints.join(' | '));
  assert.ok(hints.some(h=>/Flatus present/.test(h)));assert.ok(hints.some(h=>/Present · removal Wed 7 Oct/.test(h)),'the rod');
});

test('the pane opens while writing, keeps being open or closed across redraws, is closed when reading a saved encounter, and is absent with nothing before',async t=>{
  const recs=history();recs.unshift(enc('e4','2026-10-04','08:00','Jason Fenech',ME,snap('Healthy pink','Seen on call.')));
  const w=setup(t,{records:recs});await w.JasonEncounters.open(w.fixture.patient.id);
  let box=w.document.querySelector('.jenc-prev');assert.ok(box.classList.contains('is-open'));assert.doesNotMatch(box.textContent,/Since you last saw/,'I wrote the latest review');
  box.querySelector('[data-action="prev-toggle"]').click();box=w.document.querySelector('.jenc-prev');
  assert.equal(box.classList.contains('is-open'),false);assert.equal(box.querySelector('.jenc-prev-body').hidden,true);assert.equal(box.querySelector('.jenc-prev-head').getAttribute('aria-expanded'),'false');
  assert.ok(w.document.getElementById('page-jason-encounters').classList.contains('jenc-prev-collapsed'));
  const colour=w.document.querySelector('[data-kind="stoma"][data-field="colour"][data-uid="stoma-one"]');colour.value='Healthy pink';colour.dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.equal(w.document.querySelector('.jenc-prev').classList.contains('is-open'),false,'still closed after the form redraws');
  w.document.querySelector('[data-action="prev-toggle"]').click();assert.ok(w.document.querySelector('.jenc-prev').classList.contains('is-open'));
  // Jump to the top (the operation) or back to the latest.
  w.document.querySelector('[data-action="prev-jump"][data-to="top"]').click();assert.equal(w.JasonEncounters.state.prevScroll,0);
  w.document.querySelector('[data-action="prev-jump"][data-to="latest"]').click();assert.equal(w.JasonEncounters.state.prevScroll,null);
  // A saved encounter opened to read: the pane starts closed on a narrow screen.
  await w.JasonEncounters.save();assert.equal(w.JasonEncounters.state.editable,false);
  const w4=setup(t,{records:history()});await w4.JasonEncounters.open(w4.fixture.patient.id,'e3');
  assert.equal(w4.JasonEncounters.state.editable,false);const ro=w4.document.querySelector('.jenc-prev');assert.ok(ro);assert.equal(ro.classList.contains('is-open'),false);
  assert.ok(w4.document.querySelector('.jenc-split-main .jenc-document'),'the saved report sits beside the pane');
  const w2=setup(t,{operated:false});await w2.JasonEncounters.open(w2.fixture.patient.id);assert.equal(w2.document.querySelector('.jenc-prev'),null);
  assert.ok(w2.document.querySelector('.jenc-split-side:empty'),'no pane, the form has the width');
  // The first review after the operation can still read the operation (closed until opened).
  const w3=setup(t);await w3.JasonEncounters.open(w3.fixture.patient.id);const first=w3.document.querySelector('.jenc-prev');
  assert.ok(first);assert.equal(first.classList.contains('is-open'),false);assert.match(first.querySelector('.jenc-prev-head').textContent,/No earlier review in this admission — the operation can be read here/);
});

test('Previous reviews shows this admission; earlier admissions are offered at the top and can be hidden again',async t=>{
  const older=enc('old1','2026-06-10','10:00','Staff Nurse Example',COLLEAGUE,snap('Healthy pink','Review from an earlier admission.'));
  older.episode_id='99999999-9999-4999-8999-999999999999';older.episode_ref='EP-OLD';
  const w=setup(t,{records:history().concat(older)});await w.JasonEncounters.open(w.fixture.patient.id);
  let scroll=w.document.querySelector('.jenc-prev-scroll');
  assert.doesNotMatch(scroll.textContent,/earlier admission\./);assert.equal(scroll.querySelectorAll('.jenc-tl-review').length,3);
  const more=scroll.querySelector('[data-action="prev-all"]');assert.ok(more);assert.match(more.textContent,/Show earlier admissions \(1 review\)/);
  assert.ok(scroll.firstElementChild===more,'offered at the very top');
  more.click();scroll=w.document.querySelector('.jenc-prev-scroll');
  assert.match(scroll.textContent,/Review from an earlier admission\./);assert.equal(scroll.querySelectorAll('.jenc-tl-review').length,4);
  assert.match(w.document.querySelector('.jenc-prev-head').textContent,/all admissions/);assert.equal(w.JasonEncounters.state.prevScroll,0,'opens at the top to read the earlier admission');
  scroll.querySelector('[data-action="prev-all"]').click();assert.equal(w.document.querySelectorAll('.jenc-prev-scroll .jenc-tl-review').length,3);
});

test('Not due: a review planned for later, or only when asked, explains the quiet days',t=>{
  const w=setup(t),J=w.JasonEncounters,ep=w.fixture.episode;
  const later=enc('e1','2026-10-01','11:05','Jason Fenech',ME,snap('Healthy pink','Settled.',{next_review:{plan:'next week',due:'2026-10-08'}}));
  const quiet=J.journey({patient:w.fixture.patient,episodes:[ep],rows:[later],cutoff:'2026-10-09',episodeId:ep.id}).filter(i=>i.kind==='quiet').map(i=>[i.date,i.to,i.text]);
  assert.deepEqual(quiet,[['2026-10-02','2026-10-03','Not due — next review planned for Thu 8 Oct'],['2026-10-04','2026-10-04','Not seen — Sunday'],['2026-10-05','2026-10-07','Not due — next review planned for Thu 8 Oct']]);
  const asked=enc('e1','2026-10-01','11:05','Jason Fenech',ME,snap('Healthy pink','Long stay.',{next_review:{plan:'when asked',due:''}}));
  const q2=J.journey({patient:w.fixture.patient,episodes:[ep],rows:[asked],cutoff:'2026-10-04',episodeId:ep.id}).filter(i=>i.kind==='quiet').map(i=>i.text);
  assert.deepEqual(q2,['Not due — review only when asked']);
  // A daily plan: a weekday with no review gets no line yet (only Sunday is explained).
  const daily=enc('e1','2026-10-01','11:05','Jason Fenech',ME,snap('Healthy pink','Daily.',{next_review:{plan:'tomorrow',due:'2026-10-02'}}));
  assert.deepEqual(J.journey({patient:w.fixture.patient,episodes:[ep],rows:[daily],cutoff:'2026-10-06',episodeId:ep.id}).filter(i=>i.kind==='quiet').map(i=>i.date),['2026-10-04']);
});

// The one-line entry the app writes when a Schedule 5 permit step is ticked: an
// event of the admission, never a review of the patient.
function permitStep(id,date,time,label,linked=true){return {id,patient_id:'11111111-1111-4111-8111-111111111111',episode_id:linked?'22222222-2222-4222-8222-222222222222':null,episode_ref:'EP-DEMO',encounter_date:date,created_at:date+'T'+time+':00Z',created_by_name:'Staff Nurse Example',nursing_report:'Schedule 5 permit — '+label+' on '+date.split('-').reverse().join('/')+'.',assessment:{}};}
test('a Schedule 5 step never opens as today\'s encounter and never hides today\'s review; the step itself is read only',async t=>{
  // Ticked before anyone reviewed the patient today: Encounter still starts a new review.
  const w=setup(t,{records:[permitStep('s5','2026-10-05','08:00','Left in ward')].concat(history())});await w.JasonEncounters.open(w.fixture.patient.id);
  assert.equal(w.JasonEncounters.state.record,null);assert.equal(w.JasonEncounters.state.editable,true);
  // Ticked after today's review (kept beside the admission): the review opens, as V1 to read.
  const today=enc('today','2026-10-05','09:00','Jason Fenech',ME,snap('Healthy pink','Seen today.'));
  for(const linked of [false,true]){
    const w2=setup(t,{records:[permitStep('s5','2026-10-05','12:00','Signed',linked),today].concat(history())});await w2.JasonEncounters.open(w2.fixture.patient.id);
    assert.equal(w2.JasonEncounters.state.record.id,'today');assert.equal(w2.JasonEncounters.state.editable,false);
    assert.ok(w2.document.querySelector('[data-action="edit"]'),'the review can be corrected today');
    await w2.JasonEncounters.open(w2.fixture.patient.id,'s5');
    assert.equal(w2.JasonEncounters.state.record.id,'s5','opened from the patient record');assert.equal(w2.document.querySelector('[data-action="edit"]'),null);
    assert.match(w2.document.querySelector('.jenc-locked').textContent,/Written by the app when the Schedule 5 permit step was ticked — not a review/);
  }
});

test('a Schedule 5 step shows as an event on its day, not as a review, in Previous reviews and on the admission page',async t=>{
  const recs=[permitStep('s5b','2026-10-03','12:30','Signed',false),permitStep('s5a','2026-10-02','08:05','Left in ward')].concat(history());
  const w=setup(t,{records:recs,siting:SITING});await w.JasonEncounters.open(w.fixture.patient.id);await tick();
  const scroll=w.document.querySelector('.jenc-prev-scroll');
  assert.equal(scroll.querySelectorAll('.jenc-tl-review').length,3);assert.deepEqual([...scroll.querySelectorAll('.jenc-tl-event')].map(x=>x.querySelectorAll('span')[2].textContent),['📋 Schedule 5 permit — Left in ward','📋 Schedule 5 permit — Signed']);
  assert.match(w.document.querySelector('.jenc-prev-title').textContent,/3/);assert.match(w.document.querySelector('.jenc-prev-head').textContent,/Last review Sat 3 Oct · POD 3 · Staff Nurse Example/);
  assert.ok([...w.document.querySelectorAll('.jenc-lasttime')].some(x=>/Last review \(Sat 3 Oct\): Healthy pink/.test(x.textContent)),'hints come from the last review');
  const p=w.fixture.patient,ep=w.fixture.episode,linked=recs.map(r=>({...r,episode_id:ep.id})),out=w.JasonEncounters.admission(p,ep,linked,{siting:SITING,ward:'SW1 - 12'});
  assert.equal(out.count,3,'three reviews');order(new w.DOMParser().parseFromString(out.timeline,'text/html').body.textContent,['Schedule 5 permit — Left in ward','Colour dusky, ward informed.','Schedule 5 permit — Signed']);
  for(const mode of ['summary','full'])assert.match(w.JasonEncounters.admissionPrintHTML(p,ep,linked,{siting:SITING,ward:'SW1 - 12'},mode,'Printer Example'),/Schedule 5 permit — Signed/);
  // A day whose only entry is a permit step is still a day the patient was not seen.
  const J=w.JasonEncounters,sunday=J.journey({patient:p,episodes:[ep],rows:history().concat(permitStep('s5c','2026-10-04','10:00','Collected from pharmacy')),cutoff:'2026-10-05',episodeId:ep.id});
  assert.ok(sunday.some(i=>i.kind==='quiet'&&i.date==='2026-10-04'&&/Sunday/.test(i.text)));
});

test('a correction that could not change current care says so',async t=>{
  const w=setup(t);await w.JasonEncounters.open(w.fixture.patient.id);const rpc=w.SB.rpc;
  w.SB.rpc=async(name,args)=>{const r=await rpc(name,args);r.data.assessment.versions.slice(-1)[0].published_current_care=false;return r;};
  const colour=w.document.querySelector('[data-kind="stoma"][data-field="colour"][data-uid="stoma-one"]');colour.value='Healthy pink';colour.dispatchEvent(new w.Event('change',{bubbles:true}));
  w.JasonEncounters.state.draft.stomas[0].appliances=['Convex drainable pouch'];
  await w.JasonEncounters.save();
  assert.match(w.document.getElementById('jenc-message').textContent,/saved · V1\. ⚠️ A later entry exists in this admission, so the patient’s current appliance and alerts were not changed/);
});

test('Next review: Tomorrow by default, carried from the last review, saved and written in the report',async t=>{
  const w=setup(t);await w.JasonEncounters.open(w.fixture.patient.id);
  assert.deepEqual(plain(w.JasonEncounters.state.draft.next_review),{plan:'tomorrow',due:'2026-10-06'});
  pick(w,'[data-kind="next"][value="when asked"]');assert.deepEqual(plain(w.JasonEncounters.state.draft.next_review),{plan:'when asked',due:''});
  pick(w,'[data-kind="next"][value="2-3 days"]');assert.equal(w.JasonEncounters.state.draft.next_review.due,'2026-10-07');
  await w.JasonEncounters.save();const args=w.fixture.calls[0].args;
  assert.equal(args.p_snapshot.next_review.plan,'2-3 days');assert.match(args.p_report,/Next review: .*\(in 2–3 days\)\./);
  const recs=[enc('e1','2026-10-02','09:00','Staff Nurse Example',COLLEAGUE,snap('Healthy pink','Weekly now.',{next_review:{plan:'next week',due:'2026-10-09'}}))];
  const w2=setup(t,{records:recs});await w2.JasonEncounters.open(w2.fixture.patient.id);
  assert.deepEqual(plain(w2.JasonEncounters.state.draft.next_review),{plan:'next week',due:'2026-10-12'});
});

test('teaching levels: each change is dated and signed, re-picking in one review replaces the step, N/A is not counted',async t=>{
  const w=setup(t);await w.JasonEncounters.open(w.fixture.patient.id);click(w,'add-teaching');
  pick(w,'[data-kind="teach-level"][data-index="1"][value="Shown"]');pick(w,'[data-kind="teach-level"][data-index="1"][value="With help"]');
  let it=w.JasonEncounters.state.draft.teaching_plan.items[1];
  assert.equal(it.level,'With help');assert.deepEqual(plain(it.steps),[{level:'With help',date:'2026-10-05',by:'Jason Fenech'}]);assert.equal(it.done,false);
  pick(w,'[data-kind="teach-level"][data-index="2"][value="N/A"]');pick(w,'[data-kind="teach-level"][data-index="3"][value="Independent"]');
  assert.equal(w.JasonEncounters.state.draft.teaching_plan.items[3].done,true,'older readers still see "done"');
  assert.match(w.document.querySelector('.jenc-teach-progress').textContent,/1 of 7 skills independent · 1 with help · 5 not yet · 1 not applicable/);
  assert.equal(w.document.querySelector('[data-kind="teach-level"][data-index="0"][value="Seen"]')!=null,true,'the first item is Seen / Not yet');
  assert.equal(w.document.querySelector('[data-kind="teach-level"][data-index="0"][value="Shown"]'),null);
  change(w,'#jenc-learner','Relative or carer');assert.ok(w.document.getElementById('jenc-learner-rel'));
  click(w,'plan-back');assert.match(w.document.querySelector('[data-action="add-teaching"]').textContent,/Teaching plan · 1\/7/);
  await w.JasonEncounters.save();const tp=w.fixture.calls[0].args.p_snapshot.teaching_plan;
  assert.equal(tp.learner,'Relative or carer');assert.equal(tp.items[1].level,'With help');assert.equal(tp.items[2].level,'N/A');
});

test('an older ticked teaching plan carries forward as Seen / Independent with its own date and nurse',async t=>{
  const w0=setup(t),keys=w0.JasonEncounters.teachingItems({}).map(i=>i.key);
  const old=snap('Healthy pink','Teaching started.',{teaching_plan:{note:'Done with wife',items:keys.map((key,i)=>({key,done:i<2,date:i<2?'2026-10-01':'',by:i<2?'Staff Nurse Example':''})),by:'Staff Nurse Example',updated:'2026-10-01'}});
  const w=setup(t,{records:[enc('e1','2026-10-01','11:05','Staff Nurse Example',COLLEAGUE,old)]});await w.JasonEncounters.open(w.fixture.patient.id);
  const items=w.JasonEncounters.state.draft.teaching_plan.items;
  assert.equal(items[0].level,'Seen');assert.equal(items[1].level,'Independent');assert.equal(items[2].level,'');
  assert.deepEqual(plain(items[1].steps),[{level:'Independent',date:'2026-10-01',by:'Staff Nurse Example'}]);
  click(w,'add-teaching');pick(w,'[data-kind="teach-level"][data-index="2"][value="Shown"]');
  assert.deepEqual(plain(w.JasonEncounters.state.draft.teaching_plan.items[1].steps),[{level:'Independent',date:'2026-10-01',by:'Staff Nurse Example'}],'earlier steps are kept as they were');
  assert.match(w.document.querySelector('.jenc-teach').textContent,/Independent Thu 1 Oct \(POD 1\) · Staff Nurse Example/);
});

test('the admission page reads day by day with the sections the admission led to',t=>{
  const w=setup(t),p=w.fixture.patient,ep=w.fixture.episode;
  p.complications=JSON.stringify([{id:'c1',text:'Mucocutaneous separation',stoma_uid:'stoma-one',date:'2026-10-02',status:'open'},{id:'c0',text:'Old resolved problem',date:'2025-01-01',status:'resolved',resolved_date:'2025-02-01'}]);
  const recs=history(),out=w.JasonEncounters.admission(p,ep,recs,{siting:SITING,ward:'SW1 - 12'});
  assert.equal(out.count,3);
  const facts=new w.DOMParser().parseFromString(out.facts,'text/html').body.textContent;
  assert.match(facts,/Admitted\s*Thu 1 Oct 2026/);assert.match(facts,/Still in hospital/);assert.match(facts,/4 days so far/);assert.match(facts,/Wed 30 Sep 2026/);assert.match(facts,/Sun 20 Sep 2026 · Firm Example/);
  const tl=new w.DOMParser().parseFromString(out.timeline,'text/html').body;
  const text=tl.textContent;order(text,['Pre-operative siting','Operation','Thu 1 Oct','Fri 2 Oct','Sat 3 Oct','Not seen — Sunday']);
  assert.equal(tl.querySelectorAll('.jenc-tl-open').length,3);assert.match(tl.querySelector('.jenc-tl-open').getAttribute('onclick'),/^openEncounter\('11111111-1111-4111-8111-111111111111','e1'\)$/);
  const sec=new w.DOMParser().parseFromString(out.sections,'text/html').body.textContent;
  assert.match(sec,/Mucocutaneous separation · Loop Ileostomy · noted Fri 2 Oct \(POD 2\) · active/);assert.doesNotMatch(sec,/Old resolved problem/);
  assert.match(sec,/In place \(Loop Ileostomy\) · planned removal Wed 7 Oct/);assert.match(sec,/Not yet removed/);
});

test('printing an admission: Summary shortens reports, Full record keeps them; every page names the patient and who printed it',t=>{
  const w=setup(t),p=w.fixture.patient,ep=w.fixture.episode,recs=history();
  const summary=w.JasonEncounters.admissionPrintHTML(p,ep,recs,{siting:SITING,ward:'SW1 - 12'},'summary','Printer Example');
  const full=w.JasonEncounters.admissionPrintHTML(p,ep,recs,{siting:SITING,ward:'SW1 - 12'},'full','Printer Example');
  for(const doc of [summary,full]){assert.match(doc,/<thead><tr><td><div class="ap-run">Alex Sample · ID DEMO-001 · Inpatient admission /);assert.match(doc,/<tfoot>/);assert.match(doc,/printed Mon 5 Oct 2026 by Printer Example/);assert.match(doc,/display:table-header-group/);}
  assert.doesNotMatch(summary,/TAIL-OF-THE-REPORT/);assert.match(summary,/…/);assert.match(full,/TAIL-OF-THE-REPORT/);
  assert.match(summary,/Summary · printed/);assert.match(full,/Full record · printed/);assert.doesNotMatch(full,/onclick=/,'no buttons in print');
});

test('the classic admission page uses the day-by-day record and prints either version',t=>{
  const w=setup(t),p=w.fixture.patient,ep={...w.fixture.episode,detail:'Ward SW1, Bed 12'},recs=history();
  Object.assign(w,{htmlSafe:x=>String(x??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'),jsSafe:String,fmtShortDate:String,patientHeaderAvatarHTML:()=>'',isEncounterUser:()=>true,
    episodeWardBed:r=>{const m=String(r&&r.detail||'').match(/Ward\s*([^,]+?)(?:,\s*Bed\s*(.+))?$/i);return m?m[1].trim()+(m[2]?' - '+m[2].trim():''):'';}});
  for(const name of ['careEpisodePageHTML','printCareEpisode'])w.eval(source(name));
  const page=w.careEpisodePageHTML(p,ep,recs,{siting:SITING});
  assert.match(page,/Encounters \(3\) · day by day/);assert.match(page,/Print summary/);assert.match(page,/Print full record/);assert.doesNotMatch(page,/pd-pathway-table/);
  assert.match(page,/Add \/ update encounter/);
  const printed=[];w.openPrintDocument=(title,sub,body)=>printed.push({title,sub,body});w.clrState={patient:p};
  w.eval('var careEpisodeView=null;');w.careEpisodeView={data:{p,ep,encounters:recs,siting:SITING,printedBy:'Printer Example'}};
  w.printCareEpisode('full');w.printCareEpisode('summary');
  assert.equal(printed.length,2);assert.match(printed[0].title,/^Inpatient admission — Alex Sample$/);assert.match(printed[0].sub,/^Full record · ID DEMO-001/);assert.match(printed[0].body,/TAIL-OF-THE-REPORT/);
  assert.match(printed[1].sub,/^Summary/);assert.doesNotMatch(printed[1].body,/TAIL-OF-THE-REPORT/);assert.match(printed[1].body,/SW1 - 12/);
});
function change(w,selector,value){const el=w.document.querySelector(selector);assert.ok(el,selector);el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));}

test('Whole admission leaves the encounter (asking about unsaved changes) for the admission page via the patient record',async t=>{
  const w=setup(t,{records:history()}),calls=[];
  w.openPatientRecord=async id=>calls.push(['record',id]);w.openCareEpisode=async(ep,pid)=>calls.push(['admission',ep,pid]);
  await w.JasonEncounters.open(w.fixture.patient.id);
  const btn=w.document.querySelector('[data-action="admission"]');assert.ok(btn,'shown when the admission page exists');assert.match(btn.textContent,/Whole admission/);
  const colour=w.document.querySelector('[data-kind="stoma"][data-field="colour"][data-uid="stoma-one"]');colour.value='Healthy pink';colour.dispatchEvent(new w.Event('change',{bubbles:true}));
  w.confirm=()=>false;w.document.querySelector('[data-action="admission"]').click();await tick();
  assert.equal(calls.length,0,'unsaved changes kept when the nurse cancels');assert.ok(w.JasonEncounters.state);
  w.confirm=()=>true;w.document.querySelector('[data-action="admission"]').click();await tick();await tick();
  assert.deepEqual(calls,[['record',w.fixture.patient.id],['admission',w.fixture.episode.id,w.fixture.patient.id]]);assert.equal(w.JasonEncounters.state,null);
});

test('each admission in the Episodes tab opens its admission summary',()=>{
  const body=source('episodeCategoryHTML');
  assert.match(body,/meta\.kind==='episode'\?`<button class="clr-mini" onclick="openCareEpisode\('\$\{jsSafe\(String\(r\.id\)\)\}'\)"[^`]*>🗂 Admission summary<\/button>`/);
  assert.match(source('openCareEpisode'),/^async function openCareEpisode\(episodeId,forPatientId\)\{\n  const patientId=forPatientId\|\|clrState\.patientId;/);
});

test('the admission summary gives the day the rod was removed; corrected on the profile, that day; undone or back in place, not yet removed',t=>{
  const w=setup(t),J=w.JasonEncounters,ep=w.fixture.episode,due={status:'In place',due:'2026-10-07',removed:''};
  const said=(rods,patient)=>{const recs=rods.map((rod,i)=>{const s=snap('Healthy pink','Review '+(i+1)+'.');s.stomas[0].rod=rod;return enc('r'+i,'2026-10-0'+(i+1),'10:00','Jason Fenech',ME,s);}).reverse();
    const out=J.admission({...w.fixture.patient,...patient},ep,recs,{siting:SITING}),box=new w.DOMParser().parseFromString(out.sections,'text/html').querySelector('[data-adm="rod"]');assert.ok(box,'a Rod section');
    return [...box.querySelectorAll('li')].map(x=>x.textContent);};
  const out2={status:'Removed',due:'2026-10-07',removed:'2026-10-02'},IN='In place (Loop Ileostomy) · planned removal Wed 7 Oct';
  assert.deepEqual(said([due,out2],{rod_removed_date:'2026-10-02'}),[IN,'Removed Fri 2 Oct (POD 2)']);
  assert.deepEqual(said([due,out2],{rod_removed_date:'2026-10-01'}),[IN,'Removed Thu 1 Oct (POD 1)'],'the day was corrected on the profile');
  assert.deepEqual(said([due],{rod_removed_date:'2026-10-03'}),[IN,'Removed Sat 3 Oct (POD 3)'],'removed on the profile or in the bell');
  assert.deepEqual(said([due,out2],{rod_removed_date:null}),[IN,'Not yet removed'],'undone on the profile');
  assert.deepEqual(said([due,out2,due],{rod_removed_date:null}),[IN,'Not yet removed'],'a later review found it in place');
  assert.deepEqual(said([due,out2],{rod_stoma_uid:'another',rod_removal_date:'2026-10-30',rod_removed_date:null}),[IN,'Removed Fri 2 Oct (POD 2)'],'the record now speaks of the rod of another stoma');
});
