// Discharging a patient from the Handover in Stoma Roster 2027: one question at a time,
// a community care referral only with a finished letter of this admission, and nothing
// recorded before the last Yes. The current version keeps its own window. Made-up patients.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');
const html=read('index.html'),stepsJS=read('assets/letter-view.js')+'\n'+read('assets/discharge-steps.js');
function source(name){const m=html.match(new RegExp('\\n((?:async )?function '+name+'\\()'));assert.ok(m,name);const a=m.index+1,line=html.slice(a,html.indexOf('\n',a));
  return line.trim().endsWith('}')?line:html.slice(a,html.indexOf('\n}',a)+2);}
const tick=async(n=12)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r));};
const plain=x=>JSON.parse(JSON.stringify(x));
const LETTER=body=>'<html><head><title>x</title><style>p[title]{color:red}</style></head><body><div class="WordSection1">'+body+'</div></body></html>';
const FULL=LETTER('<p>Dear Community Nurses,</p><p>Synthetic letter with nothing left to fill in.</p>');
const HALF=LETTER('<p>Dear Community Nurses,</p><p>The stoma is [stoma colour] in colour.</p><p><b>Teaching session:</b> [confirm at discharge]</p>');
const letter=(id,at,body=FULL,more)=>({id,patient_id:'p1',created_at:at,created_by_name:'Test Nurse',letter_date:'',letter_html:body,...more});

function app(t,{patient,letters=[],look='ws-embed',fail={},postop=''}={}){
  const dom=new JSDOM(`<!doctype html><html class="${look}"><body><button class="hv-undo-btn">Undo</button><div id="mo"><div class="mb" id="mb"></div></div></body></html>`,
    {url:'https://clinic.test/index.html',runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window,writes=[],calls=[],alerts=[],timers=[];let now=1.8e12;
  const db={patients:[{id:'p1',first_name:'Mary',surname:'Borg-Example',id_card:'7000011M',is_inpatient:true,inpatient_since:'2026-12-20',inpatient_ward:'SW4',inpatient_bed:'11',
      schedule_five_permit:'collected',followup_status:'active',community_care:'',community_care_date:null,discharge_date:null,...patient}],
    clinical_records:[{id:'e1',patient_id:'p1',kind:'episode',record_date:'2026-12-20',is_current:true,status:'Admitted',discharge_date:null}],patient_discharge_letters:letters};
  const from=name=>{const f=[];let op='read',pay,lim=1e9,ord,one=false;
    const q={select:()=>q,eq:(k,v)=>(f.push(r=>String(r[k])===String(v)),q),order:(k,o)=>(ord=[k,o&&o.ascending===false?-1:1],q),limit:n=>(lim=n,q),maybeSingle:()=>(one=true,q),
      update:p=>(op='update',pay=p,q),
      then:(ok,no)=>Promise.resolve().then(()=>{
        if(fail[name]&&(fail[name]===true||fail[name]===op))return {data:null,error:{message:'Simulated failure'}};
        let hit=(db[name]||[]).filter(r=>f.every(x=>x(r)));
        if(op==='update'){writes.push([name,plain(pay)]);hit.forEach(r=>Object.assign(r,pay));return {data:null,error:null};}
        if(ord)hit=hit.slice().sort((a,b)=>String(a[ord[0]]).localeCompare(String(b[ord[0]]))*ord[1]);
        hit=hit.slice(0,lim).map(r=>({...r}));
        return {data:one?hit[0]||null:hit,error:null};}).then(ok,no)};
    return q;};
  Object.assign(w,{TODAY:'2026-12-28',SB:{from},dischargeCtx:null,hvRecentDischarge:null,dischargeArchiveContext:null,
    htmlSafe:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),fmtShortDate:d=>String(d),
    alert:m=>alerts.push(String(m)),setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout:i=>{if(i)timers[i-1]=null;},flushClinicRealtime(){},
    dischargeOptionsHTML:p=>p.noOperation?'No new operation is recorded for this admission.':'',getCurrentUserForAudit:async()=>({email:'nurse.test@example.test'}),
    dischargeLetterWindows:new w.Map(),
    createPatientDischargeLetter:(id,o)=>calls.push(['new letter',id,plain(o||null)]),editDischargeLetterFull:id=>calls.push(['edit letter',id]),
    renderScheduleVBlock:(p,n)=>{calls.push(['permit first',n]);w.document.getElementById('mb').innerHTML='permit';},
    renderDischargeModal:()=>calls.push(['window of the current version']),
    updatePatientTolerant:async(id,body)=>{const keep={...body},dropped=[];for(const k of Object.keys(keep))if((fail.columns||[]).includes(k)){delete keep[k];dropped.push(k);}
      const r=await from('patients').update(keep).eq('id',id);return {...r,dropped};},
    closeOpenInpatientEpisode:async(id,o)=>from('clinical_records').update({is_current:false,status:o.postop?'Discharged':'Closed (old case)',discharge_date:o.postop?'2026-12-28':null}).eq('patient_id',id),
    stampPostopDischargeDate:async(id,d)=>from('patients').update({discharge_date:d}).eq('id',id),
    logAudit:a=>calls.push(['audit',a.summary]),loadHandover:async()=>{calls.push(['handover again']);},refreshReminders:async()=>{},
    finishStatusAppointmentChange:c=>calls.push(['appointments cancelled',plain(c)]),missingColumnFromError:()=>'',
    loadPostopDischarges:async()=>{},postopNotListedReason:()=>postop});
  w.Date.now=()=>now;
  for(const n of ['openMo','closeModal','scheduleFiveCollected','openDischargeModal','dischargeCommit','undoLastDischarge'])w.eval(source(n));
  w.eval(stepsJS);
  const $=s=>w.document.querySelector(s);
  return {w,db,writes,calls,alerts,$,
    said:()=>$('#mo.open #mb .ds')?$('#mb .ds-body').innerHTML.replace(/<\/(p|h3|li|dt|dd|button|div)>/g,' ').replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim():'(closed)',
    step:()=>$('#mo.open #mb .ds')?$('#mb .ds').dataset.step:'(closed)',
    async open(){await w.openDischargeModal('p1','Mary Borg-Example');await tick();},
    // A tap well after the question appeared; {quick:true} is the second half of a double tap.
    async tap(act,{quick}={}){if(!quick)now+=2000;const b=$('#mb [data-ds="'+act+'"]');assert.ok(b,'button '+act+' on '+this.step());b.click();await tick();},
    async saved(id='p1'){w.onDischargeLetterSaved(id,'x');for(const f of timers.splice(0))if(f)f();await tick();}};
}
const LIST=a=>[...a.w.document.querySelectorAll('#mb .ds-rail li')].map(x=>x.querySelector('span').textContent+(x.className==='is-on'?'*':x.className==='is-done'?'+':'')).join(' ');

test('the four questions in order, with a No to community care; nothing is recorded before the last Yes',async t=>{
  const a=app(t);await a.open();
  assert.equal(a.step(),'type');assert.match(a.said(),/^How is Mary Borg-Example leaving\?/);
  assert.deepEqual([...a.w.document.querySelectorAll('.ds-type b')].map(x=>x.textContent),['Postop discharge','Discharge (old case)','Discharged to Gozo','Relocated overseas']);
  assert.equal(LIST(a),'Type* Patient Community Discharge');
  await a.tap('pick:postop');
  assert.match(a.said(),/^Are you sure you want to discharge Mary Borg-Example\?/);assert.match(a.$('#mb .ds-who').textContent,/7000011M · SW4 - 11/);
  await a.tap('to:care');assert.match(a.said(),/^Is a community care referral needed\?/);
  await a.tap('care:no');
  assert.match(a.said(),/^Are you sure you want to discharge Mary Borg-Example\?.*Postop discharge.*Community care No, not needed/);
  assert.equal(LIST(a),'Type+ Patient+ Community+ Discharge*','without a referral there is no letter step');
  assert.deepEqual(a.writes,[],'nothing recorded before the last Yes');assert.equal(a.db.patients[0].is_inpatient,true);
  await a.tap('commit');
  assert.equal(a.step(),'done');assert.match(a.said(),/^Mary Borg-Example is now in Postop Discharges/);
  assert.deepEqual(a.writes[0],['patients',{is_inpatient:false,community_care:'no',community_care_date:'2026-12-28'}],'leaves the ward and the answer in one write');
  assert.deepEqual([a.db.patients[0].discharge_date,a.db.clinical_records[0].is_current],['2026-12-28',false]);
  assert.deepEqual(a.calls.filter(c=>c[0]!=='handover again'),[['audit','Discharged from handover (Postop discharge)']],'no letter was opened');
  assert.doesNotMatch(a.said(),/Comcare/);
});

test('community care without a letter: the nurse is taken to the Comcare letter, and goes on only when it is finished',async t=>{
  const a=app(t);await a.open();await a.tap('pick:old');await a.tap('to:care');await a.tap('care:yes');
  assert.equal(a.step(),'letter');assert.match(a.said(),/^A Comcare discharge letter is needed first Mary Borg-Example has no discharge letter for this admission yet\./);
  assert.deepEqual(a.calls,[['new letter','p1',{greeting:'Dear Community Nurses,'}]],'opened by the same tap');
  assert.equal(LIST(a),'Type+ Patient+ Community+ Letter* Discharge');
  assert.equal(a.$('#mb [data-ds="commit"]'),null,'no way to discharge from here');
  a.db.patient_discharge_letters.push(letter('l1','2026-12-28T09:00:00Z',HALF));await a.saved();
  assert.match(a.said(),/^The Comcare discharge letter is not finished yet These are still to be filled in: stoma colour Teaching session /);
  a.db.patient_discharge_letters[0].letter_html=FULL;await a.saved('someone else');assert.equal(a.step(),'letter','another patient’s letter changes nothing');
  await a.saved();
  assert.equal(a.step(),'final');assert.match(a.said(),/Community care Yes, refer to Comcare Comcare letter Saved 2026-12-28 · signed by Test Nurse/);
  assert.deepEqual(a.writes,[]);
  // The question came by itself, perhaps under the nurse's finger: a tap in its first moment is not an answer.
  await a.tap('commit',{quick:true});assert.equal(a.step(),'final');assert.deepEqual(a.writes,[]);
  await a.tap('commit');
  assert.deepEqual(a.writes[0],['patients',{is_inpatient:false,community_care:'yes',community_care_date:'2026-12-28'}]);
  assert.match(a.said(),/^Mary Borg-Example is discharged They are off the Handover\. This was not a postop discharge.*Email the letter to Comcare/);
  assert.equal('comcare_plan_sent_date' in a.db.patients[0],false,'an email is not claimed as sent');
});

test('a letter with something left empty can be accepted as finished, and says so',async t=>{
  const a=app(t,{letters:[letter('l1','2026-12-27T09:00:00Z',HALF)]});await a.open();await a.tap('pick:postop');await a.tap('to:care');await a.tap('care:yes');
  assert.equal(a.step(),'letter');assert.deepEqual(a.calls,[],'an unfinished letter is shown first, not opened unasked');
  await a.tap('open');assert.deepEqual(a.calls,[['edit letter','l1']]);
  await a.tap('accept');assert.equal(a.step(),'final');assert.match(a.said(),/not everything is filled in/);
  // Changed since: other blanks are not what was accepted.
  a.db.patient_discharge_letters[0].letter_html=LETTER('<p>Dear Community Nurses,</p><p>[function]</p>');
  await a.tap('commit');
  assert.equal(a.step(),'letter');assert.match(a.said(),/still to be filled in: function/);assert.deepEqual(a.writes,[]);
});

test('only a letter of this admission counts',async t=>{
  const at=async(l,want)=>{const a=app(t,{letters:l});await a.open();await a.tap('pick:postop');await a.tap('to:care');await a.tap('care:yes');assert.equal(a.step(),want);return a;};
  const old=await at([letter('l0','2026-03-12T09:00:00Z')],'letter');
  assert.match(old.said(),/The last letter of Mary Borg-Example \(2026-03-12\) is from an earlier admission/);
  assert.deepEqual(old.calls,[['new letter','p1',{greeting:'Dear Community Nurses,'}]],'a new one, not the old one again');
  await at([letter('l0','2026-03-12T09:00:00Z'),letter('l1','2026-12-20T07:00:00Z')],'final');
  await at([letter('l1','2026-12-19T23:30:00Z')],'final');                                       // already the 20th in Malta
  await at([letter('l1','2026-12-19T10:00:00Z',FULL,{letter_date:'22nd December 2026'})],'final');   // prepared early, dated for this stay
});

test('a double tap never answers two questions',async t=>{
  const a=app(t,{letters:[letter('l1','2026-12-27T09:00:00Z')]});await a.open();
  await a.tap('pick:postop',{quick:true});assert.equal(a.step(),'type','the tap that opened the window');
  await a.tap('pick:postop');await a.tap('to:care',{quick:true});assert.equal(a.step(),'sure');
  await a.tap('to:care');await a.tap('care:yes',{quick:true});assert.equal(a.step(),'care');
  await a.tap('care:yes');assert.equal(a.step(),'final','the letter is already there: straight to the last question');
  await a.tap('commit',{quick:true});assert.deepEqual(a.writes,[]);
  // Two taps on the last Yes save once.
  await a.tap('commit');assert.equal(a.writes.filter(x=>x[0]==='patients'&&x[1].is_inpatient===false).length,1);
});

test('going back keeps the answers, and Cancel records nothing',async t=>{
  const a=app(t);await a.open();await a.tap('pick:postop');await a.tap('to:type');
  assert.ok(a.$('.ds-type.is-on b').textContent==='Postop discharge');
  await a.tap('pick:discharged_gozo');await a.tap('to:care');await a.tap('care:no');await a.tap('to:care');
  assert.match(a.$('.ds-yn-b.is-on').textContent,/^No/);
  await a.tap('to:sure');await a.tap('to:type');await a.tap('close');
  assert.equal(a.step(),'(closed)');assert.deepEqual([a.writes,a.calls],[[],[]]);
});

test('the last Yes checks the record again: already discharged, permit not collected, or no connection',async t=>{
  const upTo=async(o,change)=>{const a=app(t,o);await a.open();await a.tap('pick:postop');await a.tap('to:care');await a.tap('care:no');change(a);await a.tap('commit');return a;};
  const gone=await upTo({},a=>{a.db.patients[0].is_inpatient=false;});
  assert.equal(gone.step(),'(closed)');assert.match(gone.alerts[0],/already off the Handover: a colleague discharged them\. Nothing was changed\./);assert.deepEqual(gone.writes,[]);
  const permit=await upTo({},a=>{a.db.patients[0].schedule_five_permit='signed';});
  assert.deepEqual(permit.calls,[['permit first','Mary Borg-Example']]);assert.deepEqual(permit.writes,[]);
  const fail={};const off=await upTo({fail},()=>{fail.patients=true;});
  assert.equal(off.step(),'final');assert.match(off.said(),/could not be read, so nothing was changed\. Check the connection and try again\./);assert.deepEqual(off.writes,[]);
  delete fail.patients;await off.tap('commit');assert.equal(off.step(),'done','and it can be tried again');
  const bad={};const no=await upTo({fail:bad},()=>{bad.patients='update';});
  assert.match(no.said(),/Could not discharge: Simulated failure/);assert.equal(no.db.patients[0].is_inpatient,true);assert.equal(no.w.hvRecentDischarge,null);
});

test('letters that cannot be read stop the referral, never the way back',async t=>{
  const fail={patient_discharge_letters:true},a=app(t,{fail});await a.open();await a.tap('pick:postop');await a.tap('to:care');await a.tap('care:yes');
  assert.match(a.said(),/The saved letters could not be read\. Check the connection and try again\./);assert.deepEqual(a.calls,[]);
  delete fail.patient_discharge_letters;a.db.patient_discharge_letters.push(letter('l1','2026-12-27T09:00:00Z'));
  await a.tap('reread');assert.equal(a.step(),'final');
});

test('it says Postop Discharges only when the patient is on that list',async t=>{
  const a=app(t,{postop:'no operation date is recorded.'});await a.open();await a.tap('pick:postop');await a.tap('to:care');await a.tap('care:no');await a.tap('commit');
  assert.match(a.said(),/^Mary Borg-Example is discharged They are off the Handover, but not shown in Postop Discharges: no operation date is recorded\./);
  assert.equal(a.$('#mb [data-ds="postop"]'),null);
  const g=app(t);await g.open();await g.tap('pick:relocated_overseas');await g.tap('to:care');await g.tap('care:no');await g.tap('commit');
  assert.match(g.said(),/^Mary Borg-Example is recorded as relocated overseas/);
  assert.deepEqual(g.writes[0],['patients',{is_inpatient:false,followup_status:'relocated_overseas',followup_status_effective_date:'2026-12-28',relocated_overseas_date:'2026-12-28',discharged_gozo_date:null,community_care:'no',community_care_date:'2026-12-28'}]);
});

test('Undo puts back the ward, the admission and the community care answer',async t=>{
  const a=app(t,{patient:{community_care:'no',community_care_date:'2026-11-02'},letters:[letter('l1','2026-12-27T09:00:00Z')]}),was=plain([a.db.patients[0],a.db.clinical_records[0]]);
  await a.open();await a.tap('pick:postop');await a.tap('to:care');await a.tap('care:yes');await a.tap('commit');
  assert.equal(a.db.patients[0].community_care,'yes');
  await a.tap('undo');
  assert.equal(a.step(),'(closed)');
  const now=plain([a.db.patients[0],a.db.clinical_records[0]]);delete now[1].updated_at;
  assert.deepEqual(now,was);assert.equal(a.w.hvRecentDischarge,null);
});

test('a database without the community care columns still discharges, and says what was not kept',async t=>{
  const a=app(t,{fail:{columns:['community_care','community_care_date']}});await a.open();await a.tap('pick:postop');await a.tap('to:care');await a.tap('care:no');await a.tap('commit');
  assert.match(a.said(),/The community care answer could not be saved\. Ask Jason to run sql\/add-community-care\.sql/);assert.equal(a.db.patients[0].is_inpatient,false);
});

test('no new operation in this admission: warned at the choice and again before going on',async t=>{
  const a=app(t,{patient:{noOperation:true}});await a.open();
  assert.match(a.$('.ds-type').textContent,/No new operation is recorded for this admission\. Choose this only if they had surgery during this stay\./);
  await a.tap('pick:postop');assert.match(a.said(),/Record it on the patient’s profile/);
  await a.tap('to:type');await a.tap('pick:old');assert.doesNotMatch(a.said(),/No new operation/);
});

test('the permit still comes first, and the current version keeps its own window',async t=>{
  const p=app(t,{patient:{schedule_five_permit:'in_ward'}});await p.open();
  assert.deepEqual(p.calls,[['permit first','Mary Borg-Example']]);assert.equal(p.$('#mb .ds'),null);
  const c=app(t,{look:''});await c.open();
  assert.deepEqual(c.calls,[['window of the current version']]);assert.equal(c.$('#mb .ds'),null);assert.equal(c.w.dischargeCtx.name,'Mary Borg-Example');
});

test('the discharge of the current version saves as before: no community care answer is added to it',async t=>{
  const a=app(t,{look:''}),before={...a.db.patients[0]};
  const r=await a.w.dischargeCommit('p1','Mary Borg-Example','postop',before);
  assert.deepEqual(plain(r),{label:'Postop discharge',listNote:'They are on the Postop Discharges list to be booked for follow-up.',statusAppointmentChange:null,dropped:[]});
  assert.deepEqual(a.writes[0],['patients',{is_inpatient:false}]);
  assert.deepEqual(plain(a.w.hvRecentDischarge.patientBefore),{is_inpatient:true,followup_status:'active',discharge_date:null});
  assert.match(source('confirmDischargeModal'),/const done=await dischargeCommit\(patientId,name,v,before\);/);
});

test('what is left empty in a letter is named, and dates typed on a letter are read',t=>{
  const {w}=app(t),{typedDay}=w.DischargeSteps._,{blanksIn}=w.LetterView;   // here read by a browser's own parser
  assert.deepEqual(plain(blanksIn(HALF)),['stoma colour','Teaching session']);
  assert.deepEqual(plain(blanksIn(FULL)),[]);assert.deepEqual(plain(blanksIn('')),[]);
  assert.deepEqual(plain(blanksIn(LETTER('<p>[stoma colour]</p><p>[Stoma colour]</p>'))),['stoma colour'],'named once');
  for(const [typed,day] of [['22nd December 2026','2026-12-22'],['1st Jan 2027','2027-01-01'],['22/12/2026','2026-12-22'],['3.1.2027','2027-01-03'],['2026-12-22','2026-12-22'],['tomorrow',''],['',''],[null,'']])assert.equal(typedDay(typed),day,String(typed));
});

test('the row of a community care patient keeps its own colour in 2027; the current version still marks it',()=>{
  const row=source('handoverRowHTML'),expr=row.match(/const commPending=([\s\S]*?);\n/)[1];
  const pending=(p,look)=>new Function('p','document','return '+expr)(p,{documentElement:{classList:{contains:c=>c===look}}});
  const p={community_care:'Yes',comcare_plan_sent_date:null};
  assert.equal(pending(p,'ws-embed'),false);assert.equal(pending(p,''),true);
  assert.equal(pending({...p,comcare_plan_sent_date:'2026-12-27'},''),false);assert.equal(pending({community_care:'no'},''),false);
  assert.match(row,/commPending\?' hv-comm-pending':''/);
});
