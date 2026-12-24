// Stoma Care Connect — workflow engine. Fictional records only.
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const C=require(path.join(__dirname,'../../assets/connect/connect-core.js'));

const T0=new Date(2027,0,4,9,0).getTime();          // Monday 09:00
const H=3600000;
const users={
  admin:{id:'u-admin',name:'Admin Test',role:'stoma_admin'},
  sn:{id:'u-sn',name:'Specialist Test',role:'stoma_nurse'},
  charge:{id:'u-ch',name:'Charge Test',role:'cc_charge',service:'North'},
  ccn:{id:'u-cc',name:'Community Test',role:'cc_nurse',service:'North'},
  otherCharge:{id:'u-ch2',name:'South Charge',role:'cc_charge',service:'South'},
  aud:{id:'u-aud',name:'Auditor Test',role:'auditor'}
};
function fresh(){
  return {patients:[
    {id:'p1',idCard:'0000001X',firstName:'Fictional',surname:'One',service:'',internalNotes:'INTERNAL',encounters:['x'],
      dischargeLetter:{approved:true,text:'Letter'},carePlans:[],stomas:[{code:'STO-TEST-A'}]},
    {id:'p2',idCard:'0000002X',firstName:'Fictional',surname:'Two',service:'',internalNotes:'INTERNAL',dischargeLetter:{approved:true},carePlans:[]}
  ],episodes:[],audit:[]};
}
function referred(){
  const s=fresh();
  C.issueCarePlan(s,users.sn,'p1',{summary:'First plan',sections:{appliance:'Convex 1-piece\nCut to 30 mm',skin:'Barrier film'}},T0);
  C.referToCommCare(s,users.sn,'p1',{service:'North',independence:'Needs assistance applying'},T0);
  return s;
}
const fullAnswers=cat=>Object.fromEntries(C.CATEGORIES[cat].fields.map(k=>[k,'x']));
const fullChecklist=()=>Object.fromEntries(Object.keys(C.CHECKLIST).map(k=>[k,true]));
const photosFor=(s,ep,user)=>C.CATEGORIES[ep.category].photos.forEach(c=>C.addPhoto(s,user,ep,{category:c,takenAt:T0-H},T0));

test('CommCare sees only referred patients of its own service, without internal fields',()=>{
  const s=referred();
  assert.equal(C.canSeePatient(users.charge,s.patients[0]),true);
  assert.equal(C.canSeePatient(users.charge,s.patients[1]),false,'unassigned patient');
  assert.equal(C.canSeePatient(users.otherCharge,s.patients[0]),false,'other service');
  const v=C.patientView(users.ccn,s.patients[0]);
  assert.equal('internalNotes' in v,false);assert.equal('encounters' in v,false);
  assert.equal(C.patientView(users.sn,s.patients[0]).internalNotes,'INTERNAL');
  assert.deepEqual(C.searchById(users.charge,s,'0000002X'),[]);
  assert.equal(C.searchById(users.charge,s,'0000001x').length,1);
  assert.deepEqual(C.searchById(users.charge,s,'00000'),[],'CommCare needs the exact ID card');
  assert.equal(C.searchById(users.sn,s,'00000').length,2);
});

test('referral at discharge needs the CommCare service and an approved discharge letter (care plan and independence travel when there); acknowledgement is separate',()=>{
  const s=fresh();
  assert.throws(()=>C.referToCommCare(s,users.charge,'p1',{service:'North'},T0),/Only the Stoma Care Team/);
  assert.throws(()=>C.referToCommCare(s,users.aud,'p1',{service:'North'},T0),/Only the Stoma Care Team/);
  assert.throws(()=>C.referToCommCare(s,users.sn,'p1',{},T0),/CommCare service/);
  s.patients[0].dischargeLetter={approved:false};
  assert.throws(()=>C.referToCommCare(s,users.sn,'p1',{service:'North'},T0),/discharge letter/);
  s.patients[0].dischargeLetter={approved:true,text:'Letter'};
  assert.equal(C.canSeePatient(users.charge,s.patients[0]),false,'not on CommCare\'s list before the referral');
  // No care plan and no independence summary: the discharge letter is enough.
  const r=C.referToCommCare(s,users.sn,'p1',{service:'North',atDischarge:true},T0);
  assert.equal(r.status,'published');assert.equal(r.atDischarge,true);assert.equal(r.independenceSummary,'');
  assert.throws(()=>C.referToCommCare(s,users.sn,'p1',{service:'North'},T0),/already been referred/);
  assert.equal(s.patients[0].referral.ackAt,null);
  assert.ok(C.canSeePatient(users.charge,s.patients[0]),'on the North list now');
  assert.equal(C.patientView(users.charge,s.patients[0]).dischargeLetter.text,'Letter','CommCare read the discharge letter');
  assert.ok(C.notifications(s,users.charge,T0).some(n=>n.kind==='referral'&&/New discharge referral/.test(n.text)),'North are notified');
  assert.ok(!C.notifications(s,users.otherCharge,T0).some(n=>n.kind==='referral'),'South are not');
  assert.match(s.audit.slice(-1)[0].detail,/North · at discharge/);
  C.acknowledgeReferral(s,users.ccn,'p1',T0+H);
  assert.equal(s.patients[0].referral.ackByName,'Community Test');
  assert.ok(!C.notifications(s,users.charge,T0+H).some(n=>n.kind==='referral'));
});

test('CommCare read one discharge letter, the latest: an updated letter takes the place of the one before, which only the Stoma Care Team can still read',()=>{
  const s=fresh(),p=s.patients[0];p.dischargeLetter={approved:true,text:'Letter',at:T0-H,byName:'Specialist Test'};
  C.referToCommCare(s,users.sn,'p1',{service:'North',atDischarge:true},T0);
  for(const who of [users.charge,users.ccn,users.aud])assert.throws(()=>C.updateLetter(s,who,'p1',{text:'Not theirs to write'},T0+H),/Only the Stoma Care Team writes/);
  assert.throws(()=>C.updateLetter(s,users.sn,'p1',{text:'  '},T0+H),/Write the letter/);
  assert.throws(()=>C.updateLetter(s,users.sn,'p1',{text:'Letter'},T0+H),/Nothing has changed/);
  C.updateLetter(s,users.sn,'p1',{text:'Second letter'},T0+H);C.updateLetter(s,users.admin,'p1',{text:'Third letter'},T0+2*H);
  assert.deepEqual(p.dischargeLetter.earlier.map(l=>[l.text,l.at]),[['Second letter',T0+H],['Letter',T0-H]],'kept for the Stoma Care Team, newest first');
  for(const who of [users.charge,users.ccn]){
    const seen=C.patientView(who,p);
    assert.deepEqual([seen.dischargeLetter.text,seen.dischargeLetter.at,seen.dischargeLetter.byName],['Third letter',T0+2*H,'Admin Test']);
    assert.doesNotMatch(JSON.stringify(seen),/Second letter|earlier/,'nothing of an earlier letter reaches CommCare');
  }
  assert.equal(C.patientView(users.sn,p).dischargeLetter.earlier.length,2);
  assert.deepEqual(s.audit.slice(-2).map(a=>[a.action,a.target]),[['letter.updated','p1'],['letter.updated','p1']]);
});

test('CommCare stop the service: the patient leaves their list, the Stoma Care Team is told, and a new referral keeps the history',()=>{
  const s=fresh();const day=d=>new Date(T0+d*24*H).toISOString().slice(0,10);
  C.referToCommCare(s,users.sn,'p1',{service:'North',atDischarge:true},T0);
  const ep=C.createEpisode(s,users.charge,{patientId:'p1',category:'leakage'},T0+H);
  assert.throws(()=>C.stopService(s,users.sn,'p1',{reason:'independent',stoppedOn:day(1)},T0+2*H),/Only CommCare/);
  assert.throws(()=>C.stopService(s,users.otherCharge,'p1',{reason:'independent',stoppedOn:day(1)},T0+2*H),/not on your list/);
  assert.throws(()=>C.stopService(s,users.aud,'p1',{reason:'independent',stoppedOn:day(1)},T0+2*H),/Only CommCare/);
  assert.throws(()=>C.stopService(s,users.ccn,'p1',{stoppedOn:day(0)},T0+2*H),/why the service stopped/);
  assert.throws(()=>C.stopService(s,users.ccn,'p1',{reason:'other',stoppedOn:day(0)},T0+2*H),/Describe why/);
  assert.throws(()=>C.stopService(s,users.ccn,'p1',{reason:'independent'},T0+2*H),/date the service stopped/);
  assert.throws(()=>C.stopService(s,users.ccn,'p1',{reason:'independent',stoppedOn:day(3)},T0+2*H),/future/);
  assert.throws(()=>C.stopService(s,users.ccn,'p1',{reason:'independent',stoppedOn:day(-5)},T0+2*H),/before the referral/);
  const r=C.stopService(s,users.ccn,'p1',{reason:'independent',stoppedOn:day(0),note:'Managing well'},T0+2*H);
  assert.equal(r.status,'stopped');assert.equal(r.stoppedByName,'Community Test');assert.deepEqual(r.openAtStop,[ep.ref]);
  // Delisted: CommCare no longer see the patient, their tickets or a search result.
  assert.equal(C.canSeePatient(users.charge,s.patients[0]),false);
  assert.equal(C.patientView(users.ccn,s.patients[0]),null);
  assert.deepEqual(C.searchById(users.charge,s,'0000001X'),[]);
  assert.equal(C.episodeView(users.charge,ep,s),null,'their tickets go with the patient');
  assert.throws(()=>C.stopService(s,users.ccn,'p1',{reason:'independent',stoppedOn:day(0)},T0+3*H),/not on your list/);
  assert.throws(()=>C.addEvent(s,users.ccn,ep,'message',{text:'Hello'},T0+3*H),/do not have access/);
  // The Stoma Care Team see it under Needs you, and the open ticket is theirs to close.
  const a=C.attention(s,users.sn,T0+3*H);
  assert.equal(a.patientsToAct.length,1);assert.match(a.patientsToAct[0].text,/CommCare North stopped the service: Independent with stoma care/);
  const item=a.mine.find(x=>x.ep.id===ep.id);assert.ok(item,'the open ticket needs the Stoma Care Team');assert.equal(item.tags[0].kind,'stopped');
  assert.equal(a.patients.length,0,'not listed as waiting for an acknowledgement');
  assert.throws(()=>C.noteServiceStopped(s,users.ccn,'p1',T0+3*H),/Only the Stoma Care Team/);
  C.noteServiceStopped(s,users.sn,'p1',T0+3*H);
  assert.equal(C.attention(s,users.sn,T0+3*H).patientsToAct.length,0,'noted');
  assert.throws(()=>C.noteServiceStopped(s,users.sn,'p1',T0+3*H),/Already noted/);
  assert.ok(s.audit.some(x=>x.action==='referral.stopped'&&/Independent with stoma care · still open: COM-/.test(x.detail)));
  // Referred again later: back on the list, with the earlier referral kept for the Stoma Care Team only.
  C.referToCommCare(s,users.sn,'p1',{service:'North'},T0+48*H);
  assert.equal(s.patients[0].referral.history.length,1);assert.equal(s.patients[0].referral.history[0].stopReason,'independent');
  assert.ok(C.canSeePatient(users.charge,s.patients[0]));
  assert.equal(C.patientView(users.charge,s.patients[0]).referral.history,undefined,'CommCare do not see earlier referrals');
  assert.ok(s.patients[0].referral.history,'the stored record still has them');
});

test('replies: plain text from either side, photographs from either side, internal notes stay internal, closed tickets are kept read-only',()=>{
  const s=referred();const ep=C.createEpisode(s,users.charge,{patientId:'p1',category:'leakage'},T0+H);
  const pic=n=>({src:'data:image/jpeg;base64,AAAA'+n,takenAt:T0});
  assert.throws(()=>C.addEvent(s,users.ccn,ep,'message',{text:'  '},T0+2*H),/Write the reply, or add a photograph/);
  const a=C.addEvent(s,users.ccn,ep,'message',{text:'',photos:[pic(1)]},T0+2*H);
  assert.equal(a.photoIds.length,1,'a photograph on its own is a reply');
  const b=C.addEvent(s,users.sn,ep,'message',{text:'Cut it this size',photos:[pic(2),pic(3)]},T0+3*H);
  const shared=ep.photos.filter(ph=>ph.eventId===b.id);
  assert.equal(shared.length,2);assert.equal(shared[0].channel,'shared');assert.equal(shared[0].byName,'Specialist Test');assert.equal(shared[0].category,'extra');
  const c=C.addEvent(s,users.sn,ep,'message',{text:'Internal look',channel:'internal',photos:[pic(4)]},T0+4*H);
  const cc=C.episodeView(users.ccn,ep,s);
  assert.ok(!cc.events.some(e=>e.id===c.id)&&!cc.photos.some(ph=>ph.eventId===c.id),'internal note and its photograph hidden from CommCare');
  assert.ok(cc.photos.some(ph=>ph.eventId===b.id)&&cc.photos.some(ph=>ph.eventId===a.id),'both sides see the shared photographs');
  assert.throws(()=>C.addEvent(s,users.ccn,ep,'message',{text:'x',photos:[pic(1),pic(2),pic(3),pic(4),pic(5)]},T0+5*H),/up to 4/);
  assert.throws(()=>C.addEvent(s,users.ccn,ep,'message',{text:'x',channel:'internal'},T0+5*H),/internal notes/);
  const later=C.addEvent(s,users.ccn,ep,'message',{text:'x',photos:[{src:'data:image/jpeg;base64,B',takenAt:T0+99*H}]},T0+5*H);
  assert.equal(ep.photos.find(ph=>ph.eventId===later.id).takenAt,T0+5*H,'a clock ahead of ours is clamped to now');
  assert.ok(s.audit.some(x=>x.action==='episode.message'&&/shared · 2 photographs/.test(x.detail)));
  // Closed: kept, readable by both, nothing more can be added until reopened.
  ep.status='resolved';
  assert.throws(()=>C.addEvent(s,users.ccn,ep,'message',{text:'More'},T0+6*H),/closed — it stays here for reference/);
  assert.throws(()=>C.addEvent(s,users.sn,ep,'message',{text:'More'},T0+6*H),/closed/);
  assert.throws(()=>C.addPhoto(s,users.ccn,ep,{category:'nobag',takenAt:T0},T0+6*H),/closed/);
  assert.ok(C.episodeView(users.ccn,ep,s).events.length>=3,'CommCare can still read the closed ticket');
});

test('episode refs are COM-YYYY-NNNNNN and a second open episode for the same problem is refused',()=>{
  const s=referred();
  const a=C.createEpisode(s,users.ccn,{patientId:'p1',category:'leakage'},T0);
  assert.equal(a.ref,'COM-2027-000001');assert.equal(a.status,'draft');
  assert.throws(()=>C.createEpisode(s,users.charge,{patientId:'p1',category:'leakage'},T0),e=>e.duplicate==='COM-2027-000001');
  const b=C.createEpisode(s,users.ccn,{patientId:'p1',category:'skin'},T0);
  assert.equal(b.ref,'COM-2027-000002');
  assert.throws(()=>C.createEpisode(s,users.ccn,{patientId:'p2',category:'skin'},T0),/access/);
  assert.throws(()=>C.createEpisode(s,users.aud,{patientId:'p1',category:'output'},T0),/Read-only/);
});

test('only the charge nurse submits, and only a complete referral (checklist exceptions need a reason)',()=>{
  const s=referred();
  const ep=C.createEpisode(s,users.ccn,{patientId:'p1',category:'leakage'},T0);
  const info={reason:'Ready',nextAction:'Specialist review',nextOwner:'Stoma Care Team'};
  assert.throws(()=>C.setStatus(s,users.ccn,ep,'submitted',info,T0),/cannot move/);
  assert.throws(()=>C.setStatus(s,users.charge,ep,'submitted',info,T0),e=>e.missing&&e.missing.length>0);
  ep.answers=fullAnswers('leakage');photosFor(s,ep,users.ccn);
  ep.checklist={...fullChecklist(),measured:{exception:'no'}};
  assert.throws(()=>C.setStatus(s,users.charge,ep,'submitted',info,T0),/measurements/);
  ep.checklist.measured={exception:'Stoma too oedematous to measure today'};
  C.setStatus(s,users.charge,ep,'submitted',info,T0);
  assert.equal(ep.status,'submitted');assert.ok(ep.dueBy>T0);
  const ev=ep.events.at(-1);
  assert.equal(ev.reason,'Ready');assert.equal(ev.nextOwner,'Stoma Care Team');assert.equal(ev.byName,'Charge Test');
});

test('RED flags escalate at once and are never held back by an incomplete form',()=>{
  const s=referred();
  const ep=C.createEpisode(s,users.ccn,{patientId:'p1',category:'colour',flags:{ischaemia:true}},T0);
  assert.equal(ep.level,'red');assert.equal(ep.priority,'urgent');assert.equal(ep.status,'escalated');
  assert.ok(ep.events.some(e=>e.type==='urgent'));
  assert.deepEqual(C.missingFields('colour',{},'red'),[]);
  assert.equal(C.escalationLevel({repeatLeak:true}),'amber');
  assert.equal(C.escalationLevel({}),'green');
  assert.ok(C.notifications(s,users.sn,T0).some(n=>n.kind==='urgent'));
});

function submitted(){
  const s=referred();
  const ep=C.createEpisode(s,users.ccn,{patientId:'p1',category:'leakage',answers:fullAnswers('leakage'),checklist:fullChecklist()},T0);
  photosFor(s,ep,users.ccn);
  C.setStatus(s,users.charge,ep,'submitted',{reason:'r',nextAction:'Review',nextOwner:'Stoma'},T0);
  return {s,ep};
}

test('closed loop: advice ≠ acknowledged ≠ implemented ≠ outcome; issuing advice does not close',()=>{
  const {s,ep}=submitted();
  const next={reason:'r',nextAction:'n',nextOwner:'o'};
  C.setStatus(s,users.sn,ep,'under_review',next,T0+H);
  assert.throws(()=>C.setStatus(s,users.sn,ep,'advice_issued',{...next,reassessAt:T0+48*H},T0+H),/instructions/);
  assert.throws(()=>C.addEvent(s,users.sn,ep,'instruction',{text:'Use convex'},T0+H),/Confirm/);
  assert.throws(()=>C.addEvent(s,users.ccn,ep,'instruction',{text:'x',confirmShare:true},T0+H),/Only the Stoma Care Team/);
  C.addEvent(s,users.sn,ep,'instruction',{text:'Change to convex flange, cut 32 mm',confirmShare:true},T0+H);
  assert.throws(()=>C.setStatus(s,users.sn,ep,'advice_issued',next,T0+H),/reassessment/);
  C.setStatus(s,users.sn,ep,'advice_issued',{...next,reassessAt:T0+48*H},T0+H);
  assert.equal(ep.status,'advice_issued');assert.equal(ep.resolvedAt,null);
  assert.ok(C.notifications(s,users.charge,T0+H).some(n=>n.kind==='unack'));
  assert.throws(()=>C.addEvent(s,users.ccn,ep,'implemented',{text:'done'},T0+2*H),/Acknowledge/);
  assert.throws(()=>C.setStatus(s,users.ccn,ep,'monitoring',{...next,reassessAt:T0+72*H},T0+2*H),/acknowledged/);
  C.addEvent(s,users.ccn,ep,'acknowledged',{},T0+2*H);
  assert.throws(()=>C.addEvent(s,users.charge,ep,'acknowledged',{},T0+2*H),/already/);
  assert.throws(()=>C.setStatus(s,users.ccn,ep,'monitoring',{...next,reassessAt:T0+72*H},T0+2*H),/implemented/);
  C.addEvent(s,users.ccn,ep,'implemented',{text:'Convex applied at visit'},T0+3*H);
  C.setStatus(s,users.ccn,ep,'monitoring',{...next,reassessAt:T0+72*H},T0+3*H);
  assert.throws(()=>C.setStatus(s,users.ccn,ep,'resolved',{reason:'ok'},T0+4*H),/cannot move/);
  assert.throws(()=>C.setStatus(s,users.sn,ep,'resolved',{reason:'ok'},T0+4*H),/outcome/);
  C.addEvent(s,users.ccn,ep,'outcome',{text:'No leaks for 72 h, skin intact'},T0+75*H);
  C.setStatus(s,users.sn,ep,'resolved',{reason:'Outcome confirmed'},T0+75*H);
  assert.equal(ep.status,'resolved');assert.equal(ep.outcome,'No leaks for 72 h, skin intact');
  // Resolved → a new episode for the same problem is allowed; reopen is also possible.
  C.setStatus(s,users.ccn,ep,'reopened',{reason:'Leaking again',nextAction:'Review',nextOwner:'Stoma'},T0+100*H);
  assert.equal(ep.status,'reopened');assert.equal(ep.resolvedAt,null);
  const statusTrail=ep.events.filter(e=>e.type==='status').map(e=>e.to);
  assert.deepEqual(statusTrail,['submitted','under_review','advice_issued','monitoring','resolved','reopened']);
  assert.ok(s.audit.length>=10);
});

test('internal notes and internal photos never reach CommCare; auditors are read-only',()=>{
  const {s,ep}=submitted();
  C.addEvent(s,users.sn,ep,'message',{text:'Internal: discuss with consultant',channel:'internal'},T0+H);
  assert.throws(()=>C.addEvent(s,users.ccn,ep,'message',{text:'x',channel:'internal'},T0+H),/Only the Stoma Care Team/);
  C.addPhoto(s,users.sn,ep,{category:'nobag',takenAt:T0,channel:'internal'},T0+H);
  assert.throws(()=>C.addPhoto(s,users.sn,ep,{category:'nobag',takenAt:T0},T0+H),/Confirm/);
  const v=C.episodeView(users.ccn,ep,s);
  assert.equal(v.events.some(e=>e.channel==='internal'),false);
  assert.equal(v.photos.some(p=>p.channel==='internal'),false);
  assert.ok(C.episodeView(users.sn,ep,s).events.some(e=>e.channel==='internal'));
  assert.ok(C.episodeView(users.aud,ep,s).events.some(e=>e.channel==='internal'));
  assert.throws(()=>C.addEvent(s,users.aud,ep,'message',{text:'x'},T0),/Read-only/);
  assert.deepEqual(C.allowedTransitions(users.aud,ep),[]);
  assert.equal(C.episodeView(users.otherCharge,ep,s),null);
});

test('photographs carry metadata, cannot be future-dated, and flag as outdated after 72 h',()=>{
  const {s,ep}=submitted();
  assert.throws(()=>C.addPhoto(s,users.ccn,ep,{category:'nobag',takenAt:T0+5*H},T0),/future/);
  assert.throws(()=>C.addPhoto(s,users.ccn,ep,{category:'bogus',takenAt:T0},T0),/what the photograph shows/);
  const ph=ep.photos[0];
  assert.equal(ph.patientRef,'0000001X');assert.equal(ph.episodeRef,ep.ref);assert.equal(ph.byName,'Community Test');
  assert.equal(C.photosOutdated(ep,T0+10*H),false);
  assert.equal(C.photosOutdated(ep,T0+80*H),true);
});

test('care plan versions, comparison and acknowledgement of the current version only',()=>{
  const s=referred();
  C.issueCarePlan(s,users.sn,'p1',{summary:'Convex added',sections:{appliance:'Convex 1-piece\nCut to 32 mm',skin:'Barrier film'}},T0+H);
  const p=s.patients[0];
  assert.equal(C.currentPlan(p).version,2);
  const diff=C.compareCarePlans(p.carePlans[0],p.carePlans[1]);
  const ap=diff.find(d=>d.section==='appliance');
  assert.deepEqual(ap.removed,['Cut to 30 mm']);assert.deepEqual(ap.added,['Cut to 32 mm']);
  assert.deepEqual(diff.find(d=>d.section==='skin').added,[]);
  assert.throws(()=>C.acknowledgeCarePlan(s,users.ccn,'p1',1,T0),/current/);
  assert.throws(()=>C.acknowledgeCarePlan(s,users.sn,'p1',2,T0),/CommCare/);
  C.acknowledgeCarePlan(s,users.ccn,'p1',2,T0+2*H);
  assert.throws(()=>C.acknowledgeCarePlan(s,users.ccn,'p1',2,T0+2*H),/already/);
  assert.throws(()=>C.issueCarePlan(s,users.charge,'p1',{summary:'x',sections:{a:'b'}},T0),/Only the Stoma/);
});

test('independence needs all eight tasks and scores 0–100',()=>{
  const s=referred();
  assert.throws(()=>C.recordIndependence(s,users.ccn,'p1',{empty:'independent'},'',T0),/Assess every task/);
  const all=Object.fromEntries(Object.keys(C.IND_TASKS).map(k=>[k,'independent']));
  assert.equal(C.independenceScore(C.recordIndependence(s,users.ccn,'p1',all,'',T0)),100);
  const mixed={...all,cut:'assistance',supplies:'na'};
  assert.equal(C.independenceScore(C.recordIndependence(s,users.ccn,'p1',mixed,'Poor dexterity',T0)),Math.round(19/21*100));
});

test('response deadlines count service hours only (Mon–Sat 07:30–15:30)',()=>{
  const sat=new Date(2027,0,9,15,0).getTime();          // Saturday 15:00
  const due=new Date(C.addWorkingMinutes(sat,60));
  assert.equal(due.getDay(),1);assert.equal(due.getHours(),8);assert.equal(due.getMinutes(),0);  // Monday 08:00
  assert.equal(new Date(C.addWorkingMinutes(T0,60)).getHours(),10);
});

test('dashboard, filters and measures come from recorded events only',()=>{
  const {s,ep}=submitted();
  const d=C.dashboard(s,users.sn,T0);
  assert.equal(d.awaitingSpecialist,1);assert.equal(d.active,1);assert.equal(d.resolved,0);
  assert.equal(C.filterEpisodes(s,users.sn,{status:'submitted'}).length,1);
  assert.equal(C.filterEpisodes(s,users.sn,{text:'0000001'}).length,1);
  assert.equal(C.filterEpisodes(s,users.sn,{category:'skin'}).length,0);
  assert.equal(C.filterEpisodes(s,users.otherCharge,{}).length,0);
  C.setStatus(s,users.sn,ep,'under_review',{reason:'r',nextAction:'n',nextOwner:'o'},T0+H);
  C.addEvent(s,users.sn,ep,'instruction',{text:'x',confirmShare:true},T0+2*H);
  const m=C.measures(s);
  assert.equal(m.episodes,1);assert.equal(m.medianReferralToAdviceMin,120);assert.equal(m.medianToResolutionMin,null);
  assert.ok(C.notifications(s,users.sn,T0+200*H).some(n=>n.kind==='photos'));
});

test('a CommCare email is logged by a Stoma Care nurse: names both, follows that service, always by email',()=>{
  const C=require('../../assets/connect/connect-core.js'),D=require('../../assets/connect/connect-data.js');
  const {state:s,users}=D.build(Date.UTC(2027,0,11,9));const U=Object.fromEntries(users.map(u=>[u.id,u]));
  const sn=U['demo-sn1'],t=Date.UTC(2027,0,11,10);
  assert.throws(()=>C.relayAs(U['demo-ccn'],{name:'X',service:'North'}),/Only a Stoma Care nurse/);
  assert.throws(()=>C.relayAs(U['demo-aud'],{name:'X',service:'North'}),/Only a Stoma Care nurse/);
  assert.throws(()=>C.relayAs(sn,{name:' ',service:'North'}),/Name the CommCare nurse who emailed/);
  assert.throws(()=>C.relayAs(sn,{name:'Test CC',service:''}),/Choose the CommCare service/);
  // Never by phone: whatever is passed, the entry says email.
  assert.equal(C.relayAs(sn,{name:'Test CC',service:'North',via:'phone'}).via,'email');
  assert.equal(C.VIA,undefined,'no phone / in-person choices left');
  const rc=C.relayAs(sn,{name:'Test CC',service:'North'});
  assert.equal(rc.role,'cc_nurse');
  // Same service rules as the CommCare nurse: South patient stays hidden.
  assert.equal(C.searchById(rc,s,'0000104D').length,0);
  const ep=C.createEpisode(s,rc,{patientId:'dp1',category:'prolapse',answers:{},checklist:{}},t);
  const opened=ep.events[0];
  assert.deepEqual([opened.byName,opened.relayedByName,opened.via],['Test CC',sn.name,'email']);
  const a=s.audit[s.audit.length-1];assert.equal(a.by,sn.id,'audit keeps the signed-in account');assert.equal(a.relayedByName,sn.name);
  // The draft is the Stoma Care Team's to finish; an ordinary CommCare draft is not.
  assert.ok(C.attention(s,sn,t).mine.some(x=>x.ep.id===ep.id),'logged draft needs the Stoma Care Team');
  // An emailed referral was already sent, so it may be submitted; a CommCare nurse still needs the charge nurse.
  assert.ok(C.mayTransition(rc,'draft','submitted'));assert.ok(!C.mayTransition(U['demo-ccn'],'draft','submitted'));assert.ok(!C.mayTransition(sn,'draft','submitted'));
  // It cannot write internal notes or issue instructions.
  assert.throws(()=>C.addEvent(s,rc,ep,'message',{text:'x',channel:'internal'},t),/Only the Stoma Care Team/);
  assert.throws(()=>C.addEvent(s,rc,ep,'instruction',{text:'x',confirmShare:true},t),/Only the Stoma Care Team/);
  // An emailed acknowledgement of a referral keeps both names.
  const p=s.patients.find(x=>x.referral&&x.referral.status==='published'&&!x.referral.ackAt&&x.service==='North');
  C.acknowledgeReferral(s,rc,p.id,t);
  assert.deepEqual([p.referral.ackByName,p.referral.ackRelayedByName,p.referral.ackVia],['Test CC',sn.name,'email']);
});
test('a ticket left open when CommCare stop the service can be closed by the Stoma Care Team',()=>{
  const C=require('../../assets/connect/connect-core.js'),D=require('../../assets/connect/connect-data.js');
  const T=Date.UTC(2027,0,11,9),{state:s,users}=D.build(T),U=Object.fromEntries(users.map(u=>[u.id,u]));
  const sn=U['demo-sn1'],cc=U['demo-chn'],p=s.patients.find(x=>x.id==='dp6'),ep=s.episodes.find(e=>e.patientId==='dp6'&&e.status!=='resolved');
  assert.throws(()=>C.closeStopped(s,sn,ep,{outcome:'x'},T),/CommCare still look after this patient/,'not before the service stops');
  C.stopService(s,cc,'dp6',{reason:'independent',stoppedOn:'2027-01-11'},T+1000);
  assert.ok(C.serviceStopped(p));
  // The usual steps need CommCare, who can no longer see the ticket.
  assert.throws(()=>C.setStatus(s,sn,ep,'monitoring',{reason:'x',nextAction:'y',nextOwner:'z',reassessAt:T+9e7},T+2000),/not been acknowledged/);
  assert.throws(()=>C.closeStopped(s,cc,ep,{outcome:'x'},T+2000),/Only the Stoma Care Team/);
  assert.throws(()=>C.closeStopped(s,U['demo-aud'],ep,{outcome:'x'},T+2000),/Only the Stoma Care Team/);
  assert.throws(()=>C.closeStopped(s,sn,ep,{outcome:'  '},T+2000),/Say how it ended/);
  assert.notEqual(ep.status,'resolved');
  C.closeStopped(s,sn,ep,{outcome:'Seen in clinic, stoma healthy'},T+3000);
  assert.deepEqual([ep.status,ep.outcome,ep.resolvedAt,ep.nextAction,ep.reassessAt],['resolved','Seen in clinic, stoma healthy',T+3000,'',null]);
  const last=ep.events[ep.events.length-1];assert.equal(last.to,'resolved');assert.match(last.reason,/CommCare stopped the service\. Seen in clinic/);
  assert.match(s.audit[s.audit.length-1].detail,/→resolved · service stopped/);
  assert.throws(()=>C.closeStopped(s,sn,ep,{outcome:'again'},T+4000),/already closed/);
  assert.ok(!C.attention(s,sn,T+5000).mine.some(x=>x.ep.id===ep.id),'it leaves Needs you');
});
test('setIdFactory gives live records real UUIDs and can be cleared',()=>{
  const C=require('../../assets/connect/connect-core.js'),D=require('../../assets/connect/connect-data.js');
  const {state:s,users}=D.build(Date.UTC(2027,0,11,9));const sn=users.find(u=>u.id==='demo-sn1');
  C.setIdFactory(()=>require('node:crypto').randomUUID());
  try{const ep=C.createEpisode(s,sn,{patientId:'dp7',category:'education',answers:{}},Date.UTC(2027,0,11,10));
    assert.match(ep.id,/^[0-9a-f-]{36}$/);assert.match(ep.events[0].id,/^[0-9a-f-]{36}$/);}
  finally{C.setIdFactory(null);}
  const ep2=C.createEpisode(s,sn,{patientId:'dp6',category:'education',answers:{}},Date.UTC(2027,0,11,11));assert.match(ep2.id,/^ep-/);
});

test('work list: one entry per ticket, grouped by whose turn it is; other services never appear',()=>{
  const {s,ep}=submitted();
  // A submitted ticket has several reasons (new, no nurse allocated) but is listed once.
  assert.ok(C.notifications(s,users.sn,T0).filter(n=>n.episodeId===ep.id).length>1);
  let a=C.attention(s,users.sn,T0);
  assert.deepEqual(a.mine.map(x=>x.ep.id),[ep.id]);assert.equal(a.waiting.length,0);
  assert.deepEqual(a.mine[0].tags.map(t=>t.label),['New','No nurse allocated']);
  a=C.attention(s,users.charge,T0);
  assert.deepEqual([a.mine.length,a.waiting.map(x=>x.ep.id)],[0,[ep.id]],'CommCare waits for the Stoma Care Team');
  a=C.attention(s,users.otherCharge,T0);
  assert.deepEqual([a.mine.length,a.waiting.length,a.monitoring.length,a.patients.length],[0,0,0,0],'other service sees nothing');
  // Past the response time it is flagged overdue.
  assert.equal(C.attention(s,users.sn,ep.dueBy+H).mine[0].overdue,true);
  // Advice issued: CommCare's turn (acknowledge), the Stoma Care Team waits.
  const next={reason:'r',nextAction:'n',nextOwner:'o'};
  C.setStatus(s,users.sn,ep,'under_review',next,T0+H);
  C.addEvent(s,users.sn,ep,'instruction',{text:'Convex',confirmShare:true},T0+H);
  C.setStatus(s,users.sn,ep,'advice_issued',{...next,reassessAt:T0+48*H},T0+H);
  a=C.attention(s,users.charge,T0+2*H);
  assert.deepEqual(a.mine.map(x=>x.ep.id),[ep.id]);assert.ok(a.mine[0].tags.some(t=>t.label==='Not acknowledged'));
  assert.deepEqual(C.attention(s,users.sn,T0+2*H).waiting.map(x=>x.ep.id),[ep.id]);
  // Monitoring: watched by both sides until the reassessment date passes, then it needs both.
  C.addEvent(s,users.ccn,ep,'acknowledged',{},T0+3*H);C.addEvent(s,users.ccn,ep,'implemented',{text:'Done'},T0+4*H);
  C.setStatus(s,users.ccn,ep,'monitoring',{...next,reassessAt:T0+24*H},T0+5*H);
  for(const u of [users.sn,users.charge]){
    assert.deepEqual(C.attention(s,u,T0+6*H).monitoring.map(x=>x.ep.id),[ep.id]);
    const late=C.attention(s,u,T0+30*H);
    assert.deepEqual(late.mine.map(x=>x.ep.id),[ep.id]);assert.equal(late.mine[0].overdue,true);
  }
  // Closed tickets leave the list.
  C.addEvent(s,users.sn,ep,'outcome',{text:'Seal holding'},T0+30*H);
  C.setStatus(s,users.sn,ep,'resolved',{reason:'r'},T0+31*H);
  a=C.attention(s,users.sn,T0+32*H);
  assert.equal(a.mine.length+a.waiting.length+a.monitoring.length,0);
});

test('work list: RED first; drafts wait for CommCare; acknowledgements are CommCare’s to do',()=>{
  const {s,ep}=submitted();
  const red=C.createEpisode(s,users.ccn,{patientId:'p1',category:'colour',flags:{ischaemia:true}},T0+H);
  const a=C.attention(s,users.sn,T0+2*H);
  assert.deepEqual(a.mine.map(x=>x.ep.id),[red.id,ep.id],'RED ticket listed first');
  assert.equal(a.mine[0].tone,'red');
  const draft=C.createEpisode(s,users.ccn,{patientId:'p1',category:'skin'},T0+H);
  const cc=C.attention(s,users.charge,T0+2*H);
  const d=cc.mine.find(x=>x.ep.id===draft.id);assert.ok(d,'the draft is CommCare’s to finish');
  assert.ok(d.tags.some(t=>t.kind==='draft'));
  assert.ok(C.attention(s,users.sn,T0+2*H).waiting.some(x=>x.ep.id===draft.id));
  // The referral and care plan wait for CommCare: theirs to act on, the Stoma Care Team only watches.
  assert.ok(cc.patientsToAct.some(n=>n.kind==='referral'));
  const st=C.attention(s,users.sn,T0+2*H);
  assert.deepEqual(st.patientsToAct,[]);assert.ok(st.patients.some(n=>n.kind==='careplan'));
  C.acknowledgeReferral(s,users.charge,'p1',T0+3*H);
  assert.ok(!C.attention(s,users.charge,T0+3*H).patientsToAct.some(n=>n.kind==='referral'));
});

test('take a ticket: Stoma Care nurses only, shared with CommCare, audited; take-over names the previous nurse',()=>{
  const {s,ep}=submitted();
  const sn2={id:'u-sn2',name:'Second Specialist',role:'stoma_nurse'};
  assert.throws(()=>C.allocate(s,users.charge,ep,T0),/Only a Stoma Care nurse/);
  assert.throws(()=>C.allocate(s,users.aud,ep,T0),/Only a Stoma Care nurse/);
  const draft=C.createEpisode(s,users.ccn,{patientId:'p1',category:'skin'},T0);
  assert.throws(()=>C.allocate(s,users.sn,draft,T0),/submitted, open ticket/);
  assert.ok(C.notifications(s,users.sn,T0).some(n=>n.kind==='noowner'&&n.episodeId===ep.id));
  C.allocate(s,users.sn,ep,T0+H);
  assert.equal(ep.stomaOwner,'Specialist Test');
  assert.ok(!C.notifications(s,users.sn,T0+H).some(n=>n.kind==='noowner'&&n.episodeId===ep.id),'no longer unallocated');
  const ev=ep.events.at(-1);
  assert.deepEqual([ev.type,ev.channel,ev.text],['allocated','shared','Stoma Care nurse: Specialist Test.']);
  assert.ok(C.episodeView(users.ccn,ep,s).events.some(e=>e.type==='allocated'),'CommCare sees who has it');
  assert.equal(s.audit.at(-1).action,'episode.allocated');
  assert.throws(()=>C.allocate(s,users.sn,ep,T0+H),/already yours/);
  C.allocate(s,sn2,ep,T0+2*H);
  assert.equal(ep.stomaOwner,'Second Specialist');
  assert.equal(ep.events.at(-1).text,'Stoma Care nurse: Second Specialist (taken over from Specialist Test).');
});

test('ticket search matches the patient’s name as well as the COM number and ID card',()=>{
  const {s}=submitted();
  assert.equal(C.filterEpisodes(s,users.sn,{text:'Fictional One'}).length,1);
  assert.equal(C.filterEpisodes(s,users.sn,{text:'  one '}).length,1,'case and spaces ignored');
  assert.equal(C.filterEpisodes(s,users.sn,{text:'Fictional Two'}).length,0);
  assert.equal(C.filterEpisodes(s,users.sn,{text:'COM-2027-000001'}).length,1);
  assert.equal(C.filterEpisodes(s,users.otherCharge,{text:'Fictional One'}).length,0,'still limited to what the account may see');
});

/* ── Referral form version 2: plain words for community nurses, two photographs every time ── */
const v2=over=>Object.assign({problems:'leakage',describe:'Leaks at night on the left side, and the skin there is wet',noticed:'2027-01-03',skinLook:'broken',colourNow:'healthy',outputType:'t6',outputAmount:'same',leakFreq:'daily',
  opening:'right',belt:'yes',third:'yes',gas:'no',system:'one'},over||{});

test('form v2: the ticked problems decide the ticket, most serious first; questions follow what is ticked',()=>{
  const f=C.prepareForm({answers:{problems:'skin',colourNow:'pale'}});
  assert.equal(f.category,'colour','a colour change, from the assessment, outranks sore skin');
  assert.equal(f.answers.problems,'colour,skin');
  assert.equal(f.flags.earlySkin,true,'sore skin is an amber sign');
  const empty=C.formMissing({answers:{}},'green',T0);
  for(const x of ['What has been noticed','When it was noticed','The colour of the stoma now','The consistency of the output','Whether the bag has leaked','One-piece or two-piece bag'])
    assert.ok(empty.includes(x),'asks: '+x);
  const need=a=>C.formMissing({answers:a},'green',T0);
  assert.ok(need({problems:'colour'}).includes('The colour of the stoma now'));
  assert.ok(need({problems:'bleeding'}).includes('How much it is bleeding'));
  assert.equal(C.CATEGORIES.other.plain,'Other');
  const said=d=>need({problems:'skin',describe:d}).filter(x=>/^Description of problem/.test(x));
  assert.deepEqual(said(''),['Description of problem — at least 50 characters'],'a description is always required');
  assert.deepEqual(said('Red ring at 6 o\'clock'),['Description of problem — at least 50 characters (21 so far)']);
  assert.equal(said('x'.repeat(49)).length,1);assert.equal(said('x'.repeat(50)).length,0,'50 characters are enough');
  assert.equal(said('x'+' '.repeat(60)+'y').length,1,'spaces do not count');
  assert.ok(need(v2({outputType:'urine'})).includes('What the urine looks like'));
  assert.deepEqual(need(v2({outputType:'urine',urineLook:'cloudy'})),[]);
  assert.equal(C.prepareForm({answers:v2({urineLook:'clear'})}).answers.urineLook,undefined,'no urine answer when the output is stool');
  const leak=need({problems:'leakage'});
  assert.ok(leak.includes('How often it leaks')&&!leak.includes('Whether the bag has leaked'),'ticking Leaking answers "has it leaked"');
  assert.ok(need({leaking:'yes'}).includes('How often it leaks'));
  assert.ok(!need({leaking:'no'}).includes('How often it leaks'));
  assert.deepEqual(need(v2()),[],'a full answer set');
  assert.ok(need(v2({noticed:'2027-01-05'})).some(x=>/cannot be in the future/.test(x)),'future date refused');
  assert.ok(need(v2({system:'three'})).includes('One-piece or two-piece bag'),'an unknown choice counts as missing');
  assert.ok(need(v2({noticed:'yesterday'})).includes('When it was noticed'),'a date must be a date');
  assert.deepEqual(C.formMissing({answers:{}},'red',T0),[],'RED is never held back');
});

test('form v2: two photographs — the stoma with the bag off, and the new bag through the window (one-piece) or the flange (two-piece)',()=>{
  const miss=(system,cats)=>C.formMissingPhotos({answers:{system}},cats.map(category=>({category})),'green');
  assert.deepEqual(miss('one',[]),[C.PHOTO_TYPES.nobag,C.PHOTO_TYPES.window]);
  assert.deepEqual(miss('two',[]),[C.PHOTO_TYPES.nobag,C.PHOTO_TYPES.flange]);
  assert.deepEqual(miss('one',['nobag','window']),[]);
  assert.deepEqual(miss('two',['nobag','window']),[C.PHOTO_TYPES.flange],'a window photo is not a flange photo');
  const none=miss(undefined,[]);
  assert.equal(none.length,2);assert.match(none[1],/one-piece or two-piece/,'asks for the bag type first');
  assert.deepEqual(miss(undefined,['nobag','flange']),[],'either new-bag photo will do until the type is known');
  assert.deepEqual(miss('two',['skin','underside','extra']),[C.PHOTO_TYPES.nobag,C.PHOTO_TYPES.flange],'extra photographs do not replace the two');
  assert.deepEqual(C.formMissingPhotos({answers:{}},[],'red'),[]);
  assert.deepEqual(C.formPhotoSlots({answers:{system:'two'}}),['nobag','flange']);
});

test('form v2: the charge nurse submits without a checklist once the answers and both photographs are in; RED goes straight through',()=>{
  const s=referred();
  const ep=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:v2({problems:'skin,leakage'})},T0);
  assert.equal(ep.form,2);assert.equal(ep.category,'skin');assert.deepEqual(ep.checklist,{});
  assert.match(ep.events[0].text,/Ticket opened — Sore skin · Leaking\./);
  assert.throws(()=>C.setStatus(s,users.charge,ep,'submitted',{reason:'r',nextAction:'n',nextOwner:'o'},T0),
    e=>e.missing.length===2&&e.missing.every(x=>/^Photograph: /.test(x)),'both photographs required');
  C.addPhoto(s,users.ccn,ep,{category:'nobag',takenAt:T0-H},T0);
  C.addPhoto(s,users.ccn,ep,{category:'window',takenAt:T0-H},T0);
  C.setStatus(s,users.charge,ep,'submitted',{reason:'r',nextAction:'n',nextOwner:'o'},T0);
  assert.equal(ep.status,'submitted');assert.ok(ep.dueBy>T0);
  assert.equal(ep.level,'amber','repeated leakage and sore skin are amber');
  // Only an urgent box ticked: filed under the matching problem and escalated at once.
  const red=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:{},flags:{bleeding:true}},T0);
  assert.equal(red.category,'bleeding');assert.equal(red.status,'escalated');assert.equal(red.level,'red');
  assert.throws(()=>C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:{}},T0),/Tick what you have noticed/);
  // One open ticket per main problem still holds.
  assert.throws(()=>C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:{problems:'skin'}},T0),e=>e.duplicate===ep.ref);
});

test('form v2: amber follows the answers, answers that no longer apply are dropped, the summary reads in words',()=>{
  assert.equal(C.prepareForm({answers:v2({leakFreq:'daily'})}).flags.repeatLeak,true);
  assert.equal(C.prepareForm({answers:v2({leakFreq:'once'})}).flags.repeatLeak,undefined,'a single leak is not repeated leakage');
  // Aubergine (stored as black) or heavy bleeding is urgent from the answer itself; nothing else is, a dusky stoma neither
  // (Jason, 24 Dec 2026). Tickets from before that day keep their level: “Purple or dusky” was urgent, “Dark red” was not.
  const red=a=>C.escalationLevel(C.prepareForm({answers:a}).flags)==='red';
  assert.deepEqual([{colourNow:'dusky'},{colourNow:'black'},{problems:'bleeding',bleedAmount:'heavy'},{colourNow:'purple'},{colourNow:'dark'},{colourNow:'pale'},{colourNow:'other'},{colourNow:'healthy'},{problems:'bleeding',bleedAmount:'spots'},{outputType:'none'}].map(red),[false,true,true,true,false,false,false,false,false,false]);
  const g=C.prepareForm({answers:{problems:'output',leaking:'no',leakFreq:'daily',colourNow:'healthy',bleedAmount:'heavy'},flags:{seal:true,repeatLeak:true,made_up:true}});
  assert.equal(g.answers.leakFreq,undefined);assert.equal(g.answers.bleedAmount,undefined);assert.equal(g.answers.colourNow,'healthy','the colour is part of every ticket');
  assert.deepEqual(g.flags,{seal:true},'only real flags; repeated leakage comes from the answers');
  const s=referred();
  const ep=C.createEpisode(s,users.charge,{form:2,patientId:'p1',answers:v2({problems:'colour,skin',colourNow:'dark',trend:'worse',leaking:'no',system:'two',latest:'kept from an older draft'})},T0);
  const rows=C.formSummary(ep),get=l=>(rows.find(r=>r[0]===l)||[])[1];
  assert.equal(get('What was noticed'),'Colour change, Sore skin');assert.equal(get('Noticed on'),'3 Jan 2027');
  assert.equal(get('Colour now'),'Dark red');assert.equal(get('Since then'),'Getting worse');assert.equal(get('Bag'),'Two-piece');
  assert.equal(get('Leaks'),'No');assert.equal(get('Output'),'Type 6 — loose, like porridge');
  const u=C.formSummary({answers:v2({outputType:'urine',urineLook:'clear'})});assert.ok(u.some(r=>r[0]==='Urine'&&r[1]==='Clear')&&!u.some(r=>r[0]==='Output'),'a urostomy reads as its urine');
  const kind=(...x)=>C.outputKind({stomas:x.map(type=>({type}))});
  assert.deepEqual([kind('Urostomy'),kind('Ileal Conduit'),kind('Loop Ileostomy'),kind('End Colostomy'),kind('Urostomy, End Colostomy'),kind('Type of stoma not known yet'),kind()],['urine','urine','stool','stool','','','']);
  assert.deepEqual(rows[rows.length-1],[C.FIELDS.latest,'kept from an older draft'],'older answers are still shown');
  assert.equal(C.issueText(ep),'Colour change · Sore skin');
  assert.equal(C.filterEpisodes(s,users.sn,{category:'skin'}).length,1,'filter finds a ticket by any of its problems');
  // A draft from the version 1 form becomes version 2 when edited on the new form.
  const old=C.createEpisode(s,users.ccn,{patientId:'p1',category:'education',answers:{ask:'Teach the daughter'}},T0);
  C.updateDraft(s,users.ccn,old,{form:2,answers:{...old.answers,problems:'other',describe:'Daughter needs teaching'}},T0);
  assert.equal(old.form,2);assert.equal(old.category,'other');assert.equal(old.answers.ask,'Teach the daughter');
  // "Complete referral" on the version 2 form needs both photographs.
  C.addPhoto(s,users.charge,ep,{category:'nobag',takenAt:T0-H},T0);
  C.setStatus(s,users.charge,old,'escalated',{reason:'r',nextAction:'n',nextOwner:'o'},T0);
  C.addPhoto(s,users.charge,ep,{category:'flange',takenAt:T0-H},T0);
  C.setStatus(s,users.charge,ep,'submitted',{reason:'r',nextAction:'n',nextOwner:'o'},T0);
  const m=C.measures(s);
  assert.equal(m.rows.find(r=>r.ref===ep.ref).complete,true);
  assert.equal(m.rows.find(r=>r.ref===old.ref).complete,false,'no answers or photographs yet');
});

test('a closed ticket cannot be reopened while a newer open ticket covers the same problem',()=>{
  const s=referred();
  const a=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:v2({problems:'bulge',leaking:'no',leakFreq:undefined})},T0);
  C.addPhoto(s,users.ccn,a,{category:'nobag',takenAt:T0-H},T0);C.addPhoto(s,users.ccn,a,{category:'window',takenAt:T0-H},T0);
  const go=(u,to,extra)=>C.setStatus(s,u,a,to,Object.assign({reason:'r',nextAction:'n',nextOwner:'o',reassessAt:T0+48*H},extra||{}),T0);
  go(users.charge,'submitted');go(users.sn,'under_review');
  C.addEvent(s,users.sn,a,'instruction',{text:'Support garment',confirmShare:true},T0);go(users.sn,'advice_issued');
  C.addEvent(s,users.ccn,a,'acknowledged',{},T0);C.addEvent(s,users.ccn,a,'implemented',{text:'Fitted'},T0);go(users.ccn,'monitoring');
  C.addEvent(s,users.sn,a,'outcome',{text:'Settled'},T0);go(users.sn,'resolved');
  const b=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:{problems:'bulge'}},T0+H);
  assert.throws(()=>go(users.ccn,'reopened'),e=>e.duplicate===b.ref,'continue the open ticket instead');
  assert.equal(a.status,'resolved');
  C.setStatus(s,users.ccn,b,'escalated',{reason:'r',nextAction:'n',nextOwner:'o'},T0+H);
  b.status='resolved';                       // once the newer one is closed, reopening works again
  go(users.ccn,'reopened');assert.equal(a.status,'reopened');
});

test('the Dataverse export says which form each ticket used, keeps the ticked problems and leaves photographs out',()=>{
  const L=require(path.join(__dirname,'../../assets/connect/connect-live.js'));
  const s=referred();
  const a=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:v2({problems:'skin,leakage'})},T0);
  C.addPhoto(s,users.ccn,a,{category:'nobag',takenAt:T0-H,src:'data:image/png;base64,AAAA'},T0);
  const b=C.createEpisode(s,users.ccn,{patientId:'p1',category:'education',answers:{ask:'Teach the daughter'}},T0);
  const out=L.dataverseExport(s,[]),rows=out.stoma_communicationepisode;
  const ra=rows.find(r=>r.stoma_reference===a.ref),rb=rows.find(r=>r.stoma_reference===b.ref);
  assert.equal(ra.stoma_form,2);assert.equal(rb.stoma_form,1,'a ticket from before the plain-words form');
  assert.equal(ra.stoma_checks,3,'which questions the form had');assert.equal(ra.stoma_stomachoices,null,'one stoma: nothing to choose');
  assert.equal(ra.stoma_category,'skin');
  assert.equal(JSON.parse(ra.stoma_answers).problems,'skin,leakage');
  assert.ok(!JSON.stringify(out).includes('data:image'),'photographs are not in the export file');
});

/* ── a patient who is not on CommCare's list, added by hand (23 Dec 2026) ── */
const typed=x=>Object.assign({idCard:' 0000 777x ',firstName:' Invented ',surname:'Person',address:'12, Demo Street,\n Testville',stoma:'ileostomy'},x||{});
const leak={problems:'leakage',noticed:'2027-01-03',describe:'Invented: leaks at the lower edge, about once every day',skinLook:'broken',colourNow:'healthy',outputType:'t6',outputAmount:'same',leakFreq:'daily',opening:'right',belt:'none',third:'yes',gas:'no',system:'one'};
const addByHand=(s,user,x,more)=>C.createEpisode(s,user,Object.assign({form:2,newPatient:typed(x),answers:leak,flags:{}},more||{}),T0);

test('added by hand: ID card, name, surname, address and type of stoma are all needed, and nothing is kept until the ticket can be saved',()=>{
  const s=referred(),n=s.patients.length;
  assert.deepEqual(Object.values(C.NEW_PATIENT).map(f=>f.label),['ID card number','Name','Surname','Address','Type of stoma']);
  assert.deepEqual(Object.values(C.STOMA_TYPES).map(f=>f.label),['Colostomy','Ileostomy','Urostomy','Not sure']);
  for(const k of Object.keys(C.NEW_PATIENT)){
    assert.deepEqual(Object.keys(C.newPatientProblems(typed({[k]:'  '}))),[k],k+' is needed');
    assert.throws(()=>addByHand(s,users.ccn,{[k]:''}),e=>e.clinical&&Object.keys(e.fields).join()===k&&/All five are needed/.test(e.message),k);
    // An urgent ticket needs them too: it has to belong to somebody.
    assert.throws(()=>addByHand(s,users.ccn,{[k]:''},{flags:{bleeding:true}}),e=>Object.keys(e.fields).join()===k,k+', urgent');
  }
  assert.deepEqual(C.newPatientProblems(typed()),{});
  assert.ok(C.newPatientProblems(typed({idCard:'12'})).idCard&&C.newPatientProblems(typed({idCard:'ABCDE'})).idCard&&C.newPatientProblems(typed({idCard:'12<b>'})).idCard,'not an ID card number');
  assert.ok(C.newPatientProblems(typed({firstName:'123'})).firstName&&C.newPatientProblems(typed({address:'12'})).address&&C.newPatientProblems(typed({address:'x'.repeat(251)})).address);
  assert.deepEqual(C.newPatientProblems(typed({firstName:'Ġorġ',surname:'Ħ'})),{},'Maltese letters');
  assert.ok(C.newPatientProblems(typed({stoma:'toString'})).stoma,'only the four choices');
  // Complete details, but nothing ticked on the form: refused, and no patient is left behind.
  assert.throws(()=>addByHand(s,users.ccn,{},{answers:{}}),/Tick what you have noticed/);
  assert.equal(s.patients.length,n);assert.equal(s.episodes.length,0);assert.ok(!s.audit.some(a=>a.action==='patient.added'));
  // Only CommCare, and not while a Stoma Care nurse is putting an email on the record (Live needs a registered patient).
  assert.throws(()=>addByHand(s,users.sn),/Only CommCare/);assert.throws(()=>addByHand(s,users.aud),/Only CommCare/);
  assert.throws(()=>addByHand(s,C.relayAs(users.sn,{name:'Community Test',service:'North'})),/Register the patient in the Stoma Roster first/);
  const ep=addByHand(s,users.ccn),p=s.patients.find(x=>x.id===ep.patientId);
  assert.deepEqual([p.idCard,p.firstName,p.surname,p.address,p.stomas[0].type,p.service],['0000777X','Invented','Person','12, Demo Street, Testville','Ileostomy','North']);
  assert.deepEqual(C.newPatientRows(ep.newPatient).map(r=>r[1]),['0000777X','Invented','Person','12, Demo Street, Testville','Ileostomy'],'the ticket keeps what was typed');
  assert.equal(s.audit.filter(a=>a.action==='patient.added').length,1);
  assert.ok(!s.audit.some(a=>/Invented|0000777X|Demo Street/.test(JSON.stringify(a))),'the audit names nobody');
});

test('added by hand: on that service’s own list at once, seen by no other service, and never added twice',()=>{
  const s=referred(),ep=addByHand(s,users.ccn),p=s.patients.find(x=>x.id===ep.patientId);
  assert.equal(C.awaitingCheck(p),true);
  assert.equal(C.canSeePatient(users.charge,p),true);assert.equal(C.canSeePatient(users.otherCharge,p),false);assert.equal(C.canSeePatient(users.sn,p),true);
  assert.equal(C.episodeView(users.otherCharge,ep,s),null);
  assert.equal(C.searchById(users.charge,s,'0000777x').length,1);assert.deepEqual(C.searchById(users.otherCharge,s,'0000777X'),[]);
  const v=C.patientView(users.charge,p);assert.equal(v.address,'12, Demo Street, Testville');assert.equal('internalNotes' in v,false);
  // The same number again (leading zeros do not matter), or a patient already referred to them, is on their list.
  for(const [id,who] of [['777X','Invented Person'],['0000001x','Fictional One']])
    assert.throws(()=>addByHand(s,users.charge,{idCard:id},{answers:{...leak,problems:'skin'}}),e=>e.fields.idCard&&e.onList&&e.message.includes('already on your list: '+who),id);
  s.patients[0].followup='deceased';assert.throws(()=>addByHand(s,users.charge,{idCard:'0000001X'}),/deceased — no ticket can be opened/);s.patients[0].followup='active';
  // Somebody the team know but this service was never given: CommCare are not told, the ticket simply opens.
  const known=addByHand(s,users.charge,{idCard:'0000002X',firstName:'Fictional',surname:'Two'});
  assert.equal(known.newPatient.idCard,'0000002X');assert.ok(!/regist/i.test(JSON.stringify(C.episodeView(users.charge,known,s))),'nothing about the register');
  // More than one ticket for the same added patient; one per problem as always.
  assert.equal(C.createEpisode(s,users.charge,{form:2,patientId:p.id,answers:{...leak,problems:'skin'},flags:{}},T0+H).patientId,p.id);
  assert.throws(()=>C.createEpisode(s,users.charge,{form:2,patientId:p.id,answers:leak,flags:{}},T0+H),/already exists/);
  // Everything that needs to know who the patient is waits for the check.
  assert.throws(()=>C.issueCarePlan(s,users.sn,p.id,{summary:'x',sections:{a:'b'}},T0),/Check who it is first/);
  assert.throws(()=>C.updateLetter(s,users.sn,p.id,{text:'x'},T0),/Check who it is first/);
  assert.throws(()=>C.referToCommCare(s,users.sn,p.id,{service:'North'},T0),/Check who it is first/);
  assert.throws(()=>C.stopService(s,users.charge,p.id,{reason:'independent',stoppedOn:'2027-01-04'},T0+H),/have not checked this patient yet/);
  assert.throws(()=>C.acknowledgeReferral(s,users.charge,p.id,T0),/no referral to acknowledge/);
});

test('added by hand: an urgent ticket is raised at once, the draft’s details can be put right, and the rest of the ticket works as for anybody',()=>{
  const s=referred();
  const red=addByHand(s,users.ccn,{},{answers:{},flags:{bleeding:true}});assert.equal(red.status,'escalated');assert.equal(red.category,'bleeding');
  const ep=addByHand(s,users.ccn,{idCard:'0000778X',surname:'Persn',stoma:'unsure'}),p=s.patients.find(x=>x.id===ep.patientId);
  assert.equal(p.stomas[0].type,'Type of stoma not known yet');assert.equal(C.stomaKey(p),'unsure');
  C.addPhoto(s,users.ccn,ep,{category:'nobag',takenAt:T0-H},T0);C.addPhoto(s,users.ccn,ep,{category:'window',takenAt:T0-H},T0);
  const edit=(u,x)=>C.updateDraft(s,u,ep,{form:2,newPatient:typed(x),answers:leak,flags:{}},T0+H);
  assert.throws(()=>edit(users.ccn,{idCard:'0000778X',address:''}),e=>!!e.fields.address);
  assert.throws(()=>edit(users.ccn,{idCard:'0000777X'}),/already on your list/,'not the number of another patient on the list');
  assert.equal(p.surname,'Persn','a refused change leaves everything as it was');
  edit(users.ccn,{idCard:'0000779X'});
  assert.deepEqual([p.idCard,p.surname,p.stomas[0].type,ep.newPatient.surname],['0000779X','Person','Ileostomy','Person']);
  assert.ok(ep.photos.every(ph=>ph.patientRef==='0000779X'));
  C.setStatus(s,users.charge,ep,'submitted',{reason:'r',nextAction:'n',nextOwner:'o'},T0+2*H);
  C.addEvent(s,users.sn,ep,'instruction',{text:'Do x',confirmShare:true},T0+3*H);C.addEvent(s,users.ccn,ep,'acknowledged',{},T0+4*H);
  assert.equal(C.episodeView(users.charge,ep,s).events.length,ep.events.length);
});

test('added by hand: the Stoma Care Team are told to check who it is — once per ticket, urgent first, not while it is a draft',()=>{
  const s=referred(),ep=addByHand(s,users.ccn),p=s.patients.find(x=>x.id===ep.patientId),kinds=(u,t)=>C.attention(s,u,t||T0+H);
  let a=kinds(users.sn);assert.equal(a.mine.length,0);assert.equal(a.patientsToAct.length,0);assert.deepEqual(a.waiting.map(x=>x.ep.id),[ep.id],'CommCare’s draft to finish');
  ['nobag','window'].forEach(k=>C.addPhoto(s,users.ccn,ep,{category:k,takenAt:T0-H},T0));
  C.setStatus(s,users.charge,ep,'submitted',{reason:'r',nextAction:'n',nextOwner:'o'},T0+H);
  a=kinds(users.sn);assert.deepEqual(a.mine.map(x=>x.tags.map(t=>t.kind)),[['newpatient','new','noowner']]);assert.equal(a.patientsToAct.length,0,'one card per ticket');
  assert.ok(!C.notifications(s,users.charge,T0+H).some(n=>n.kind==='newpatient'),'CommCare are not asked to check');
  // Advice can go out before the check; the check stays with the team although the ticket now waits on CommCare.
  C.setStatus(s,users.sn,ep,'under_review',{reason:'r',nextAction:'n',nextOwner:'o'},T0+H);C.addEvent(s,users.sn,ep,'instruction',{text:'x',confirmShare:true},T0+H);
  C.setStatus(s,users.sn,ep,'advice_issued',{reason:'r',nextAction:'n',nextOwner:'o',reassessAt:T0+48*H},T0+H);
  a=kinds(users.sn);assert.deepEqual([a.mine.length,a.waiting.length],[1,0]);assert.deepEqual(kinds(users.charge).mine.map(x=>x.ep.id),[ep.id],'and CommCare still have theirs');
  // Closed before anybody checked: the patient is still listed.
  C.addEvent(s,users.ccn,ep,'acknowledged',{},T0+2*H);C.addEvent(s,users.ccn,ep,'implemented',{text:'x'},T0+2*H);
  C.setStatus(s,users.sn,ep,'monitoring',{reason:'r',nextAction:'n',nextOwner:'o',reassessAt:T0+48*H},T0+2*H);C.addEvent(s,users.sn,ep,'outcome',{text:'x'},T0+2*H);C.setStatus(s,users.sn,ep,'resolved',{reason:'r'},T0+2*H);
  a=kinds(users.sn);assert.equal(a.mine.length,0);assert.deepEqual(a.patientsToAct.map(n=>[n.kind,n.patientId]),[['newpatient',p.id]]);
  C.registerNewPatient(s,users.sn,p.id,null,T0+3*H);assert.equal(kinds(users.sn).patientsToAct.length,0);
  const red=addByHand(s,users.ccn,{idCard:'0000780X'},{answers:{},flags:{bleeding:true}});
  assert.deepEqual(kinds(users.sn).mine.find(x=>x.ep.id===red.id).tags.slice(0,2).map(t=>t.kind),['urgent','newpatient']);
});

test('linking: the ticket moves to the patient on the register, whoever they were with; what blocks it is said plainly',()=>{
  const s=referred();   // p1 with North; p2 on the register, never referred
  const ep=addByHand(s,users.ccn,{idCard:'002x',firstName:'Two',surname:'FICTIONAL'}),added=s.patients.find(x=>x.id===ep.patientId);
  C.addPhoto(s,users.ccn,ep,{category:'nobag',takenAt:T0-H},T0);
  assert.deepEqual(C.registerMatches(s,added).map(m=>[m.patient.id,m.by]),[['p2','id']],'the same ID card, leading zeros aside');
  assert.deepEqual(C.registerMatches(s,{id:'z',idCard:'9',firstName:'two',surname:'fictionál'}).map(m=>[m.patient.id,m.by]),[['p2','name']],'the same name, either way round, accents aside');
  for(const u of [users.ccn,users.charge,users.aud])assert.throws(()=>C.linkNewPatient(s,u,added.id,'p2',T0+H),/Only the Stoma Care Team/);
  assert.throws(()=>C.linkNewPatient(s,users.sn,added.id,added.id,T0+H),/on the register/);assert.throws(()=>C.linkNewPatient(s,users.sn,added.id,'nobody',T0+H),/on the register/);
  assert.throws(()=>C.linkNewPatient(s,users.sn,'p2','p1',T0+H),/already been checked/);
  s.patients[1].followup='deceased';assert.throws(()=>C.linkNewPatient(s,users.sn,added.id,'p2',T0+H),/deceased on the register/);s.patients[1].followup='active';
  assert.equal(s.patients.includes(added),true,'nothing moved by a refusal');
  const t=C.linkNewPatient(s,users.sn,added.id,'p2',T0+H);
  assert.equal(t.id,'p2');assert.equal(ep.patientId,'p2');assert.equal(ep.photos[0].patientRef,'0000002X');assert.equal(s.patients.length,2);
  assert.equal(C.canSeePatient(users.charge,t),true,'now shared with the service that asked');assert.equal(C.awaitingCheck(t),false);
  assert.deepEqual([t.referral.status,t.referral.asked.byName,t.referral.issuedByName,!!t.referral.ackAt],['published','Community Test','Specialist Test',true]);
  assert.ok(!C.notifications(s,users.charge,T0+2*H).some(n=>n.kind==='referral'&&n.patientId==='p2'),'nothing to acknowledge: they asked');
  assert.match(ep.events[ep.events.length-1].text,/Fictional Two \(0000002X\) is on the register/);assert.equal(ep.newPatient.surname,'FICTIONAL','what they typed stays on the ticket');
  assert.ok(s.audit.some(a=>a.action==='patient.linked'&&a.target==='p2'&&a.detail===ep.ref));
  assert.throws(()=>C.linkNewPatient(s,users.sn,added.id,'p2',T0+H),/Patient not found/);
  // With another service: the patient moves, the earlier referral is kept for the team only, and that service no longer sees them.
  const e2=addByHand(s,users.otherCharge,{idCard:'0000001X'},{answers:{...leak,problems:'skin'}});
  C.linkNewPatient(s,users.admin,e2.patientId,'p1',T0+2*H);
  assert.deepEqual([s.patients[0].service,C.canSeePatient(users.charge,s.patients[0]),C.canSeePatient(users.otherCharge,s.patients[0])],['South',false,true]);
  assert.deepEqual(s.patients[0].referral.history.map(h=>[h.status,h.stoppedService,h.movedTo]),[['moved','North','South']]);
  assert.equal('history' in C.patientView(users.otherCharge,s.patients[0]).referral,false);
  // The same problem already open for that patient: one of the two is closed first.
  const e3=addByHand(s,users.ccn,{idCard:'0000001X'},{answers:{...leak,problems:'skin'}});
  assert.throws(()=>C.linkNewPatient(s,users.sn,e3.patientId,'p1',T0+3*H),x=>x.duplicate===e2.ref&&/Close one of the two/.test(x.message));
  assert.equal(s.patients[0].service,'South','a refused link moves nobody');assert.notEqual(e3.patientId,'p1');
});

test('linking a patient already on the service’s own list (a mistyped number) changes nothing but the ticket; after a stop it is a new referral',()=>{
  const s=referred(),was=JSON.stringify(s.patients[0].referral);
  const e1=addByHand(s,users.ccn,{idCard:'0000001Y',firstName:'Fictional',surname:'One'});
  C.linkNewPatient(s,users.sn,e1.patientId,'p1',T0+H);
  assert.equal(JSON.stringify(s.patients[0].referral),was);assert.equal(e1.patientId,'p1');
  C.stopService(s,users.charge,'p1',{reason:'independent',stoppedOn:'2027-01-04'},T0+2*H);
  const e2=addByHand(s,users.ccn,{idCard:'0000001X'},{answers:{...leak,problems:'skin'}});
  C.linkNewPatient(s,users.sn,e2.patientId,'p1',T0+3*H);
  assert.equal(s.patients[0].referral.status,'published');assert.deepEqual(s.patients[0].referral.history.map(h=>[h.status,h.stopReason]),[['stopped','independent']]);
  assert.equal(C.canSeePatient(users.charge,s.patients[0]),true);
});

test('adding to the register: the team correct the details, a number already on it is refused, and the patient is then like any other',()=>{
  const s=referred(),ep=addByHand(s,users.ccn,{surname:'Persn',stoma:'unsure'}),p=s.patients.find(x=>x.id===ep.patientId);
  assert.throws(()=>C.registerNewPatient(s,users.charge,p.id,null,T0+H),/Only the Stoma Care Team/);
  assert.throws(()=>C.registerNewPatient(s,users.sn,p.id,typed({address:''}),T0+H),e=>!!e.fields.address);
  assert.throws(()=>C.registerNewPatient(s,users.sn,p.id,typed({idCard:'002x'}),T0+H),/already on the register: Fictional Two\. Link the ticket/);
  assert.equal(p.surname,'Persn');
  C.registerNewPatient(s,users.sn,p.id,typed({stoma:'urostomy'}),T0+H);
  assert.deepEqual([p.surname,p.stomas[0].type,ep.newPatient.surname,C.awaitingCheck(p),p.added.checkedByName],['Person','Urostomy','Persn',false,'Specialist Test']);
  assert.deepEqual([p.service,p.referral.status,p.referral.asked.byName],['North','published','Community Test']);
  assert.match(ep.events[ep.events.length-1].text,/Invented Person \(0000777X\) is now on the register/);
  C.issueCarePlan(s,users.sn,p.id,{summary:'First',sections:{appliance:'x'}},T0+2*H);C.acknowledgeCarePlan(s,users.ccn,p.id,1,T0+2*H);
  C.stopService(s,users.charge,p.id,{reason:'independent',stoppedOn:'2027-01-04'},T0+3*H);assert.equal(C.canSeePatient(users.charge,p),false);
  // The other service typed the same patient meanwhile: now there is a match to link to.
  const e2=addByHand(s,users.otherCharge,{},{answers:{...leak,problems:'skin'}});assert.deepEqual(C.registerMatches(s,s.patients.find(x=>x.id===e2.patientId)).map(m=>m.patient.id),[p.id]);
  assert.throws(()=>C.registerNewPatient(s,users.sn,e2.patientId,null,T0+4*H),/already on the register/);
  C.linkNewPatient(s,users.sn,e2.patientId,p.id,T0+4*H);assert.equal(C.canSeePatient(users.otherCharge,p),true);
});

test('more than one stoma: which one has the problem',()=>{
  const p=(...t)=>({stomas:t.map(x=>typeof x==='string'?{type:x}:x)}),M='More than one, or not sure';
  assert.deepEqual(C.stomaChoices(p('Urostomy')),[]);
  assert.deepEqual(C.stomaChoices(p('End Colostomy','Urostomy')),['End Colostomy','Urostomy',M]);
  assert.deepEqual(C.stomaChoices(p({type:'Loop Ileostomy',formed:'2026-01-05'},{type:'Loop Ileostomy',formed:'2026-03-09'})),['Loop Ileostomy (operation 5 Jan 2026)','Loop Ileostomy (operation 9 Mar 2026)',M]);
  assert.deepEqual(C.stomaChoices(p('Urostomy','Urostomy')),['Urostomy','Urostomy — 2',M]);
  const two=p('End Colostomy','Urostomy');
  assert.deepEqual(['End Colostomy','Urostomy',M,''].map(v=>C.outputKind(two,v)),['stool','urine','','']);
  assert.deepEqual(['Mucus Fistula','End Ileostomy',M].map(v=>C.outputKind(p('End Ileostomy','Mucus Fistula'),v)),['mucus','stool','stool']);
  const need=(a,l,c)=>C.formMissing({answers:a,stomaChoices:c},l).includes('Which stoma has the problem'),list=C.stomaChoices(two);
  assert.deepEqual([need({},'green',list),need({stoma:'Urostomy'},'green',list),need({stoma:'Other'},'green',list),need({},'red',list),need({},'green')],[true,false,true,false,false]);
});

/* ── colours and charts, the four checks, and an easy problem CommCare put right (24 Dec 2026) ── */
const G=require(path.join(__dirname,'../../assets/connect/connect-guides.js')),DAY=24*H;

test('charts: every colour, type of stool and look of the urine has its own picture; the dark stoma is Aubergine, never “black”',()=>{
  const Q=C.FORM_QUESTIONS;
  for(const k of ['colourNow','outputType','urineLook','opening','where']){
    const pics=Object.keys(Q[k].options).map(v=>G.pic(k,v));
    assert.ok(pics.every(x=>/^<svg /.test(x)),k+': each answer has a picture');assert.equal(new Set(pics).size,pics.length,k+': no two are the same');
    assert.deepEqual(Object.keys(G.PICS[k]).filter(v=>!Q[k].options[v]),Object.keys(k==='colourNow'?Q[k].old:{}),k+': no picture without an answer');
  }
  assert.equal(G.pic('belt','yes'),'');assert.equal(G.pic('outputType','toString'),'');
  assert.deepEqual(Object.values(Q.colourNow.options),['Healthy','Dusky','Aubergine','Very pale','Another colour']);
  assert.deepEqual(['dusky','dark','purple'].map(v=>C.answerText('colourNow',v)),['Dusky','Dark red','Purple or dusky'],'a ticket sent earlier keeps its words');
  assert.ok(!C.formMissing({answers:v2({colourNow:'dark'})},'green',T0).length,'and an earlier draft its answer');
  assert.match(G.pic('colourNow','black'),/#41133b/i,'coloured as aubergine');
  assert.ok(!/black/i.test(JSON.stringify([Object.values(Q).map(q=>[q.label,q.options&&Object.values(q.options),q.words&&Object.values(q.words)]),C.CATEGORIES,C.RED_FLAGS])),'the word is not on the form');
  assert.deepEqual(Object.values(Q.outputType.options),['Only mucus'].concat([1,2,3,4,5,6,7].map(n=>'Type '+n),'Only gas','Nothing','Urine (urostomy)'));
  assert.deepEqual(['t1','t7','gas','none'].map(v=>C.answerText('outputType',v)),['Type 1 — small hard balls','Type 7 — watery, like water','Only gas','Nothing']);
  assert.deepEqual(Object.values(Q.urineLook.options),['Clear','Pale yellow','Dark yellow','Orange or brown','Cloudy','With mucus (white threads)','Pink or red (blood)','Another colour','No urine']);
  // The answers from before the chart: an older ticket reads as it did, and an older draft keeps its answer.
  assert.deepEqual(['watery','loose','thick','formed'].map(v=>C.answerText('outputType',v)),['Watery, like water','Loose, like porridge','Thick, like toothpaste','Formed, soft stool']);
  assert.ok(!C.formMissing({answers:v2({outputType:'formed'})},'green',T0).length);
  assert.ok(C.formMissing({answers:v2({outputType:'toString'})},'green',T0).includes('The consistency of the output'));
});

test('the cut hole: right with a gap of 1 to 2 mm, too wide or too tight, each with its picture',()=>{
  const q=C.FORM_QUESTIONS.opening;
  assert.deepEqual(Object.entries(q.options).map(([k,l])=>[k,l,q.words[k]]),[['right','Yes','A gap of 1 to 2 mm all round'],['wide','No, too wide','More than 2 mm of skin shows'],['tight','No, too tight','It touches or presses on the stoma']]);
  assert.deepEqual(['right','wide','tight'].map(v=>/>([^<>]+)<\/text>/.exec(G.pic('opening',v))[1]),['1–2 mm','too wide','no gap'],'the words on the drawings');
  assert.deepEqual(['right','wide','tight'].map(v=>C.answerText('opening',v)),['Yes — a gap of 1 to 2 mm all round','No, too wide — more than 2 mm of skin shows','No, too tight — it touches or presses on the stoma']);
  // “Yes, no skin shows” (builds 1117 and 1118) could have been right or too tight: the ticket keeps its words, and a draft is asked again before an easy problem is closed.
  assert.equal(C.answerText('opening','fits'),'Yes, no skin shows');assert.deepEqual(C.checksWrong(v2({opening:'fits'}),{}),[]);
  assert.ok(!C.formMissing({answers:v2({opening:'fits'})},'green',T0).length);
  assert.equal(C.easyFix({episodes:[]},null,{answers:v2({opening:'fits',belt:'no'})},T0).state,'');assert.equal(C.easyFix({episodes:[]},null,{answers:v2({belt:'no'})},T0).state,'offer');
});

test('the four checks are asked on every new ticket, and a ticket sent before they existed is not judged by them',()=>{
  const four=['Whether the cut hole fits the stoma','Whether the stoma belt is on','Whether the bag is emptied when it is 1/3 full','Whether the bag was full of gas'];
  const need=(a,more)=>C.formMissing(Object.assign({answers:v2(a)},more||{}),'green',T0),none={opening:'',belt:'',third:'',gas:''};
  assert.deepEqual(need(none),four);
  assert.deepEqual(need({...none,outputType:'urine',urineLook:'pale'}),four.slice(0,3),'gas is not asked of a urostomy');
  assert.deepEqual(need({...none,outputType:'gas'}),four.slice(0,3),'“Only gas” has said it');
  assert.deepEqual(need({problems:'skin',skinLook:'',leaking:'no'}),['How the skin looks']);
  assert.deepEqual(need(none,{ref:'COM-2026-000001'}),[],'a ticket from before');assert.deepEqual(need(none,{ref:'COM-2027-000001',checks:true}),four);
  assert.deepEqual(C.formMissing({answers:v2(none)},'red',T0),[],'never for an urgent ticket');
  const s=referred(),ep=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:v2(none)},T0);
  assert.equal(ep.checks,3);assert.ok(four.every(x=>C.referralGaps(ep,T0).includes(x)));
  const old=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:v2({...none,problems:'bulge',leaking:'no'})},T0);delete old.checks;
  assert.ok(!C.referralGaps(old,T0).some(x=>four.includes(x)));
  C.updateDraft(s,users.ccn,old,{form:2,answers:old.answers},T0);assert.ok(four.every(x=>C.referralGaps(old,T0).includes(x)),'an older draft is asked when it is edited');
  assert.equal(C.prepareForm({answers:v2({outputType:'urine',urineLook:'clear',gas:'yes'})}).answers.gas,undefined);
});

test('what is on file: the stoma belt and the kind of bag, of the stoma that has the problem',()=>{
  const two={stomas:[{type:'Loop Ileostomy'},{type:'Urostomy'}],onFile:[{i:0,bags:['Closed Bag 57mm'],extras:['Stoma Belt'],on:'2026-12-03',system:'two'},{i:1,bags:['Salts NDAL13'],extras:[],on:'2026-12-04',system:'one'}]};
  assert.deepEqual([C.beltOnFile(two),C.beltOnFile(two,'Loop Ileostomy'),C.beltOnFile(two,'Urostomy'),C.beltOnFile(two,'More than one, or not sure')],[{on:'2026-12-03'},{on:'2026-12-03'},null,{on:'2026-12-03'}]);
  assert.deepEqual([C.systemOnFile(two),C.systemOnFile(two,'Loop Ileostomy'),C.systemOnFile(two,'Urostomy')],['','two','one'],'two kinds of bag: it depends on the stoma');
  two.onFile.push({i:-1,bags:[],extras:['Stoma Belt'],on:'2026-12-05',system:''});assert.deepEqual(C.beltOnFile(two,'Urostomy'),{on:'2026-12-05'},'an entry that names no stoma may be for this one');
  assert.deepEqual(C.beltOnFile({appliances:[{name:'Demo stoma belt'}]}),{on:''});assert.equal(C.systemOnFile({appliances:[{name:'Demo 2-piece drainable'}]}),'two');
  const plan=x=>({carePlans:[{version:1,sections:{accessories:x}}]});
  assert.deepEqual(C.beltOnFile(plan('Seal ring\nStoma belt at all times')),{on:''},'on the care plan');
  assert.equal(C.beltOnFile(plan('No belt')),null);assert.equal(C.beltOnFile(plan('Seal ring')),null);assert.equal(C.beltOnFile(null),null);assert.equal(C.systemOnFile({}),'');
  const s=referred();s.patients[0].onFile=two.onFile;assert.deepEqual(C.patientView(users.ccn,s.patients[0]).onFile,two.onFile,'CommCare see it too');
});

test('check these first: what is not right, and what to do about it in the clinic’s own words',()=>{
  const ileo={stomas:[{type:'End Ileostomy'}]},a=x=>v2(x);
  assert.deepEqual(C.checksWrong(a(),ileo),[]);
  for(const opening of ['wide','tight'])assert.deepEqual(C.checksWrong(a({opening,belt:'no',third:'no',gas:'yes'}),ileo),['opening','belt','third','gas']);
  assert.deepEqual(C.checksWrong(a({belt:'none'}),ileo),[],'a patient without a belt');
  assert.deepEqual(C.checksWrong(a({belt:'none'}),{...ileo,appliances:[{name:'Demo stoma belt'}]}),['belt'],'one is on file');
  assert.deepEqual(C.checksWrong(a({outputType:'urine',gas:'yes'}),ileo),[],'not asked, not judged');
  const tip=(k,x,p)=>C.checkTip(k,a(x),p||ileo);
  assert.match(tip('opening',{problems:'skin'}),/^Do you think it is being cut too wide\? .*wet with loose stool from the ileostomy, and that makes it red and sore\. Cut the next hole to the shape of the stoma, with a gap of 1 to 2 mm all round, and adjust the cutting template\.$/);
  assert.match(tip('opening',{opening:'tight'}),/^Do you think it is being cut too tight\? A tight hole can cause bottling: it squeezes the stoma, which swells above the hole .*Cut the next hole 1 to 2 mm wider than the stoma all round, and adjust the cutting template\.$/);
  assert.doesNotMatch(tip('opening',{opening:'tight'}),/cut it|rub|bleed|sore/,'a tight hole does not cut the stoma (Jason, 24 Dec 2026)');
  assert.match(tip('opening',{outputType:'t4'},{stomas:[{type:'End Colostomy'}]}),/gets wet with stool: it gets sore, and the bag leaks/);
  assert.match(tip('opening',{outputType:'urine'},{stomas:[{type:'Urostomy'}]}),/wet with urine/);
  assert.match(tip('belt',{belt:'no'}),/keep it on at all times, especially at bedtime/);assert.match(tip('belt',{belt:'none'}),/on file for this patient/);
  assert.match(tip('third'),/when it is 1\/3 full/);assert.match(tip('gas'),/^Gas is output too/);
  assert.ok(C.CHECKS.every(k=>['wide','tight'].every(opening=>!/\bmm\b|millimet|ruler|measure/i.test(tip(k,{opening}).replace(/(gap of )?1 to 2 mm/,'')))),'the gap is said, but nobody is asked to measure a stoma');
});

test('an easy problem: a leak or red skin with a plain cause may be closed as fixed; anything else goes to the Stoma Care Team',()=>{
  const s=referred(),p=s.patients[0],wide={problems:'skin',skinLook:'red',leaking:'no',opening:'wide'};
  const x=(o,more)=>C.easyFix(s,p,Object.assign({answers:v2(Object.assign({},wide,o))},more||{}),T0),st=(o,more)=>x(o,more).state;
  assert.deepEqual([st({}),st({opening:'tight'}),st({problems:'leakage'}),st({problems:'skin,leakage'}),st({opening:'right',belt:'no'}),st({opening:'right',third:'no'}),st({opening:'right',gas:'yes'})],Array(7).fill('offer'));
  assert.equal(x({belt:'no'}).causes,'the hole is cut too wide and the stoma belt is not on');assert.equal(x({opening:'tight'}).causes,'the hole is cut too tight');
  assert.equal(st({opening:'right'}),'right','nothing wrong with the basics: carry on with the ticket');
  assert.equal(st({colourNow:'dusky'}),'offer','a dusky stoma is not a problem by itself');
  // Put it right, but the team need to know as well — and the form says why.
  const why=(o,more)=>{const r=x(o,more);assert.equal(r.state,'send',JSON.stringify(o));return r.why;};
  assert.match(why({problems:'skin,bulge'}),/need to know about: Bulge or swelling/);assert.match(why({problems:'output'}),/Output change/);
  assert.match(why({skinLook:'broken'}),/Broken skin/);assert.match(why({outputType:'none'}),/Nothing is coming out/);assert.match(why({outputType:'gas'}),/Only gas/);
  assert.match(why({outputType:'t7',outputAmount:'more'}),/watery and more than usual/);
  assert.match(why({colourNow:'pale'}),/need to know about: Colour change/);assert.match(why({outputAmount:'more'}),/The output is more than usual/);
  assert.match(why({outputType:'urine',urineLook:'pale',outputAmount:'less'}),/The urine is less than usual/);
  for(const u of ['brown','cloudy','blood','other','none'])assert.match(why({outputType:'urine',urineLook:u}),/about the urine/,u);
  for(const u of ['clear','pale','dark','mucus'])assert.equal(st({outputType:'urine',urineLook:u}),'offer',u);
  assert.match(why({},{flags:{supervision:true}}),/asked for help/);
  // Too early to say: what is still to be answered.
  assert.deepEqual(x({skinLook:''}).missing,['How the skin looks']);assert.deepEqual(x({outputType:''}).missing,['The consistency of the output']);
  assert.deepEqual(x({outputType:'t7',outputAmount:''}).missing,['The amount compared with usual']);assert.equal(st({outputType:'t7',outputAmount:'same'}),'offer');
  assert.deepEqual(x({colourNow:'',outputAmount:''}).missing,['The colour of the stoma now','The amount compared with usual'],'the assessment comes first');
  assert.deepEqual([st({gas:''}),st({problems:''})],['',''],'not before the four are answered, nor without a problem');
  assert.deepEqual([st({problems:'skin,colour',colourNow:'black'}),st({problems:'skin,bleeding',bleedAmount:'heavy'})],['',''],'never when it is urgent');
  const open=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:v2(wide)},T0);
  assert.equal(x({}).dup,open.ref,'already open: add to that ticket');assert.equal(x({},{id:open.id}).state,'offer','unless it is this very draft');
});

test('fixed by CommCare: kept on record with the cause, nothing sent, nobody asked to act, and not a ticket in the counts',()=>{
  const s=referred(),wide=v2({problems:'skin',skinLook:'red',leaking:'no',opening:'wide',describe:'',noticed:''}),make=(u,a,t)=>C.createEpisode(s,u,{form:2,patientId:'p1',answers:a||wide},t||T0);
  const bell=()=>[users.sn,users.charge].map(u=>{const a=C.attention(s,u,T0+H);return a.mine.length+a.waiting.length+a.monitoring.length;}),before=bell(),counts=C.measures(s);
  const ep=make(users.ccn);
  for(const u of [users.sn,users.aud])assert.throws(()=>C.closeFixed(s,u,ep,T0),/Only CommCare/);
  assert.throws(()=>C.closeFixed(s,users.otherCharge,ep,T0),/access/);
  C.closeFixed(s,users.ccn,ep,T0);                          // the community nurse closes it: no charge nurse, no description, no photograph
  assert.deepEqual([ep.status,ep.resolvedAt,ep.outcome,ep.fixed.causes,ep.fixed.byName,ep.nextAction,ep.dueBy],['resolved',T0,'The hole was cut too wide.',['opening'],'Community Test','',null]);
  const last=ep.events[ep.events.length-1];assert.deepEqual([last.type,last.from,last.to],['status','draft','resolved']);assert.match(last.reason,/^Fixed by CommCare, no ticket needed\. The hole was cut too wide\.$/);
  assert.ok(s.audit.some(a=>a.action==='episode.fixed'&&a.target===ep.ref&&a.detail==='opening'));
  assert.deepEqual(bell(),before,'nothing waits for anybody');assert.ok(!C.notifications(s,users.sn,T0+H).some(n=>n.episodeId===ep.id));
  const m=C.measures(s);assert.deepEqual([m.episodes,m.fixedByCommCare,m.rows.length],[counts.episodes,1,counts.rows.length]);
  const d=C.dashboard(s,users.sn,T0+H);assert.deepEqual([d.resolved,d.fixed],[0,1]);
  // It stays as it is: both teams can read it; to say more, a ticket is opened.
  assert.deepEqual([users.sn,users.charge].map(u=>C.allowedTransitions(u,ep)),[[],[]]);
  assert.throws(()=>C.setStatus(s,users.charge,ep,'reopened',{reason:'r',nextAction:'n',nextOwner:'o'},T0+H),/If it is back, open a new ticket/);
  assert.throws(()=>C.addEvent(s,users.sn,ep,'message',{text:'x'},T0+H),/open a new ticket/);
  assert.ok(C.episodeView(users.sn,ep,s));assert.equal(C.episodeView(users.otherCharge,ep,s),null);
  // Back within two weeks: this time it is sent. Later, or another problem, may be fixed again.
  const again=(t,o)=>C.easyFix(s,s.patients[0],{answers:Object.assign({},wide,o||{})},t);
  assert.deepEqual([again(T0+3*DAY).state,again(T0+3*DAY).back,/put right on 4 Jan 2027 and it is back/.test(again(T0+3*DAY).why)],['send',ep.ref,true]);
  assert.equal(again(T0+3*DAY,{problems:'leakage'}).state,'offer');assert.equal(again(T0+(C.FIX_AGAIN_DAYS+1)*DAY).state,'offer');assert.equal(C.FIX_AGAIN_DAYS,14);
  const e2=make(users.charge,wide,T0+3*DAY);assert.throws(()=>C.closeFixed(s,users.charge,e2,T0+3*DAY),/cannot be closed as fixed\. It was put right on 4 Jan 2027/);assert.equal(e2.status,'draft');e2.status='resolved';   // (closed by hand here, to leave the way free)
  assert.deepEqual(C.fixesOf(s,'p1').map(e=>e.ref),[ep.ref]);assert.deepEqual(C.fixesOf(s,'p1',ep.id),[]);
  // Everything right, broken skin, or already sent: refused.
  for(const [o,re] of [[{opening:'right'},/Send the ticket instead/],[{skinLook:'broken'},/Broken skin/]]){const e=make(users.ccn,v2({problems:'leakage',...o,...(o.skinLook?{problems:'leakage,skin',opening:'wide'}:{})}),T0+40*DAY);
    assert.throws(()=>C.closeFixed(s,users.ccn,e,T0+40*DAY),re);e.status='resolved';}
  assert.throws(()=>C.closeFixed(s,users.ccn,ep,T0),/already been sent/);
  // A Stoma Care nurse recording a CommCare email: put right by the nurse who wrote.
  const mail=C.relayAs(users.sn,{name:'Emailing Nurse',service:'North'}),e3=C.createEpisode(s,mail,{form:2,patientId:'p1',answers:v2({problems:'leakage',belt:'no'})},T0+60*DAY);
  C.closeFixed(s,mail,e3,T0+60*DAY);assert.deepEqual([e3.fixed.byName,e3.fixed.relayedByName,e3.outcome],['Emailing Nurse','Specialist Test','The stoma belt was not on.']);
});

test('fixed by CommCare for a patient they added by hand: the Stoma Care Team are not asked to check anybody',()=>{
  const s=referred(),ep=addByHand(s,users.ccn,{},{answers:{...leak,third:'no'}});
  C.closeFixed(s,users.ccn,ep,T0+H);
  assert.ok(!C.notifications(s,users.sn,T0+H).some(n=>n.kind==='newpatient'));assert.equal(C.attention(s,users.sn,T0+H).patientsToAct.length,0);
  const p=s.patients.find(x=>x.id===ep.patientId),sent=C.createEpisode(s,users.charge,{form:2,patientId:p.id,answers:{...leak,problems:'skin',leaking:'no'}},T0+H);
  ['nobag','window'].forEach(k=>C.addPhoto(s,users.charge,sent,{category:k,takenAt:T0},T0+H));C.setStatus(s,users.charge,sent,'submitted',{reason:'r',nextAction:'n',nextOwner:'o'},T0+H);
  assert.ok(C.notifications(s,users.sn,T0+H).some(n=>n.kind==='newpatient'&&n.episodeId===sent.id),'once a ticket is sent they are');
});

test('the ticket in words: a check that was not right is marked, for both teams',()=>{
  const p={appliances:[{name:'Demo stoma belt'}],stomas:[{type:'Ileostomy'}]},rows=C.formRows({answers:v2({opening:'wide',belt:'none'})},p),get=k=>rows.find(r=>r.k===k);
  assert.deepEqual([get('opening').label,get('opening').text,get('opening').warn],['Cut hole fits the stoma','No, too wide — more than 2 mm of skin shows',true]);
  const tight=C.formRows({answers:v2({opening:'tight'})},p).find(r=>r.k==='opening');assert.deepEqual([tight.text,tight.warn],['No, too tight — it touches or presses on the stoma',true]);
  assert.deepEqual([get('belt').text,get('belt').warn],['The patient has no belt — one is on file',true]);assert.deepEqual([get('third').warn,get('gas').warn],[false,false]);
  assert.deepEqual([get('outputType').v,get('outputType').text],['t6','Type 6 — loose, like porridge']);
  assert.deepEqual(C.formSummary({answers:v2({})}).find(r=>r[0]==='Stoma belt on'),['Stoma belt on','Yes']);
});

/* ── the stoma assessment on every ticket, and the appliance that is on (24 Dec 2026) ── */
test('the stoma assessment: colour and output are asked on every ticket, and a change follows from the answers',()=>{
  assert.deepEqual(C.FORM_TICKS.map(k=>C.CATEGORIES[k].plain),['Leaking','Sore skin','Bleeding','Bulge or swelling','Size or shape change','Other'],'colour and output are not ticked');
  const a=x=>C.assessed(x);
  assert.deepEqual([a({}),a({colourNow:'healthy',outputType:'t4',outputAmount:'same'}),a({colourNow:'dusky',outputType:'t4',outputAmount:'same'})],[[],[],[]]);
  for(const c of ['black','pale','other'])assert.deepEqual(a({colourNow:c}),['colour'],c);
  for(const x of [{outputType:'none'},{outputType:'gas'},{outputType:'t7'},{outputType:'t4',outputAmount:'more'},{outputType:'t1',outputAmount:'less'},{outputType:'urine',urineLook:'cloudy'},{outputType:'urine',urineLook:'none'}])assert.deepEqual(a(x),['output'],JSON.stringify(x));
  for(const x of [{outputType:'t7',outputAmount:'same'},{outputType:'t1',outputAmount:'same'},{outputType:'urine',urineLook:'mucus',outputAmount:'same'}])assert.deepEqual(a(x),[],JSON.stringify(x));
  assert.deepEqual(['t4','gas','none','urine'].map(outputType=>C.asksAmount({outputType})),[true,false,false,true]);assert.equal(C.asksAmount({outputType:'urine',urineLook:'none'}),false);
  assert.equal(C.prepareForm({answers:v2({outputType:'none',outputAmount:'more'})}).answers.outputAmount,undefined,'nothing coming out has no amount');
  // The ticket is filed under what the nurse noticed; a changed output found beside it is listed too. A colour change comes first.
  const file=x=>{const f=C.prepareForm({answers:v2(x)});return [f.category,f.answers.problems];};
  assert.deepEqual(file({outputAmount:'more'}),['leakage','output,leakage']);assert.deepEqual(file({colourNow:'pale'}),['colour','colour,leakage']);
  assert.deepEqual(file({problems:'',outputAmount:'more'}),['output','output']);assert.deepEqual(file({problems:'colour,leakage'}),['leakage','leakage'],'a healthy colour is not a colour change');
  // Needed on every ticket, except an urgent one; a ticket sent before is not judged by it.
  const need=(x,d,l)=>C.formMissing(Object.assign({answers:v2(Object.assign({colourNow:'',outputAmount:''},x))},d||{}),l||'green',T0),both=['The colour of the stoma now','The amount compared with usual'];
  assert.deepEqual(need(),both);assert.deepEqual(need({},{ref:'COM-2026-000001',checks:2}),both);assert.deepEqual(need({},{ref:'COM-2026-000001',checks:true}),[]);assert.deepEqual(need({},{},'red'),[]);
  const s=referred(),healthy=v2({problems:'',leaking:'no'});assert.throws(()=>C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:healthy},T0),/Tick what you have noticed/,'all healthy: nothing to report');
  // Dusky (Jason, 24 Dec 2026): written on the ticket, never urgent, and no reason for a ticket by itself.
  assert.throws(()=>C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:{...healthy,colourNow:'dusky'}},T0),/Tick what you have noticed/);
  assert.deepEqual(file({problems:'colour,leakage',colourNow:'dusky'}),['leakage','leakage'],'nor a colour change, on a draft that had ticked one');
  const dusk=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:v2({colourNow:'dusky',leakFreq:'once'})},T0);
  assert.deepEqual([dusk.category,dusk.level,dusk.status,C.formSummary(dusk).find(r=>r[0]==='Colour now')[1]],['leakage','green','draft','Dusky']);
  const ep=C.createEpisode(s,users.ccn,{form:2,patientId:'p1',answers:{colourNow:'black'}},T0);assert.deepEqual([ep.category,ep.level,ep.status],['colour','red','escalated'],'an aubergine stoma is urgent at once');
  assert.match(C.RED_FLAGS.ischaemia,/aubergine or darker/);assert.ok(!/dusky/i.test(JSON.stringify([C.RED_FLAGS.ischaemia,C.CATEGORIES])),'the colour alone is not a warning sign');
});

/* ── two or three stomas: one form, and a ticket for each stoma with a problem (24 Dec 2026) ── */
const three=()=>{const s=referred();s.patients[0].stomas=[{type:'End Ileostomy',location:'RIF'},{type:'Mucus Fistula',location:'LIF'},{type:'Urostomy'}];return s;};

test('two or three stomas: how many there are, and where each one is',()=>{
  const p=three().patients[0];
  assert.deepEqual(C.stomaNames(p),['End Ileostomy','Mucus Fistula','Urostomy'],'without “More than one, or not sure”');assert.deepEqual(C.stomaNames({stomas:[{type:'Urostomy'}]}),[]);assert.deepEqual(C.stomaNames(null),[]);
  // As the Patient Registry writes it (RIF, LIF, Other), or in the words of an older record.
  assert.deepEqual(['RIF','LIF','rif ','RUQ','left upper quadrant','Right side of abdomen','Midline','umbilicus','Other','',null].map(C.placeOf),['right','left','right','right','left','right','middle','middle','','','']);
  assert.equal(C.placeOf('RIF, moved to LIF'),'RIF, moved to LIF','both sides: the words as they are');assert.equal(C.placeOf('Below the scar'),'Below the scar');
  assert.deepEqual(C.stomaNames(p).map(n=>C.placeOnFile(p,n)),['right','left','']);assert.equal(C.placeOnFile(p,'Something else'),'');
  assert.deepEqual(['right','left','middle','Below the scar',''].map(v=>C.answerText('where',v)),['Patient’s right side','Patient’s left side','Middle of the tummy','Below the scar','']);
  // Asked only when it is not on file, and only on a ticket made with this form.
  const list=C.stomaChoices(p),need=(a,d)=>C.formMissing(Object.assign({answers:v2(a),stomaChoices:list},d||{}),'green',T0).filter(x=>/stoma is$/.test(x));
  assert.deepEqual([need({stoma:'Urostomy'}),need({stoma:'Urostomy',where:'left'}),need({stoma:'Urostomy'},{ref:'COM-2026-000001',checks:2}),need({stoma:'Urostomy'},{ref:'COM-2026-000001',checks:3})],[['Where the stoma is'],[],[],['Where the stoma is']]);
  assert.ok(!C.formMissing({answers:v2()},'green',T0).includes('Where the stoma is'),'a patient with one stoma is not asked');
});

test('two or three stomas: every stoma with a problem has a ticket of its own, with its own answers, all from one form',()=>{
  const s=three(),part=(stoma,o)=>({form:2,patientId:'p1',answers:v2(Object.assign({stoma},o)),flags:{}});
  const [a,b]=C.saveForm(s,users.charge,[part('End Ileostomy',{where:'left',describe:'Ileostomy: '+'x'.repeat(50)}),part('Urostomy',{where:'middle',problems:'skin',leaking:'no',outputType:'urine',urineLook:'cloudy',describe:'Urostomy: '+'y'.repeat(50)})],T0);
  assert.deepEqual([a.ref,b.ref],['COM-2027-000001','COM-2027-000002']);assert.deepEqual(s.episodes,[a,b]);
  assert.deepEqual([a,b].map(e=>[e.answers.stoma,e.answers.where,e.answers.outputType,e.category,e.checks]),[['End Ileostomy','right','t6','leakage',3],['Urostomy','middle','urine','skin',3]],'where a stoma is on file is taken from there');
  assert.deepEqual([a,b].map(C.stomaNumber),[{n:1,of:3,name:'End Ileostomy'},{n:3,of:3,name:'Urostomy'}]);
  assert.equal(C.issueText(a),'End Ileostomy: Leaking');assert.match(C.issueText(b),/^Urostomy: /);
  const rows=C.formRows(b,s.patients[0]);assert.deepEqual(rows.slice(0,2).map(r=>[r.label,r.text]),[['Which stoma','Urostomy (stoma 3 of 3)'],['Where it is','Middle of the tummy']]);
  assert.match(rows.find(r=>r.k==='describe').text,/^Urostomy: y+$/);
  // The export for Dataverse says which stoma, where it is, and how many the patient has.
  const L=require(path.join(__dirname,'../../assets/connect/connect-live.js')),x=L.dataverseExport(s,[]).stoma_communicationepisode.find(r=>r.stoma_reference===b.ref);
  assert.deepEqual([JSON.parse(x.stoma_answers).stoma,JSON.parse(x.stoma_answers).where,JSON.parse(x.stoma_stomachoices).slice(0,-1)],['Urostomy','middle',['End Ileostomy','Mucus Fistula','Urostomy']]);
  // The same problem on two stomas is two tickets; twice on one stoma is not.
  assert.equal(C.saveForm(s,users.charge,[part('Mucus Fistula',{outputType:'mucus'})],T0)[0].category,'leakage');
  assert.throws(()=>C.saveForm(s,users.charge,[part('End Ileostomy')],T0),x=>x.duplicate===a.ref);
  // An older ticket that did not say which stoma has no number.
  assert.equal(C.stomaNumber({stomaChoices:C.stomaChoices(s.patients[0]),answers:{stoma:'More than one, or not sure'}}),null);assert.equal(C.stomaNumber({answers:{}}),null);
});

test('two or three stomas: nothing is half saved, the part that is wrong is named, and an urgent one goes at once',()=>{
  const s=three(),part=(stoma,o,more)=>Object.assign({form:2,patientId:'p1',answers:v2(Object.assign({stoma},o)),flags:{}},more||{}),same=()=>JSON.stringify(s),before=same();
  assert.throws(()=>C.saveForm(s,users.charge,[part('End Ileostomy'),{form:2,patientId:'p1',answers:{stoma:'Urostomy'},flags:{}}],T0),x=>x.part===1&&x.clinical&&/Tick what you have noticed/.test(x.message));
  assert.equal(same(),before,'the first one is not saved on its own');
  const [red,green]=C.saveForm(s,users.charge,[part('End Ileostomy',{colourNow:'black'}),part('Urostomy',{outputType:'urine',urineLook:'pale',leakFreq:'once'})],T0);
  assert.deepEqual([[red.level,red.status],[green.level,green.status]],[['red','escalated'],['green','draft']]);
  // Editing the draft of one stoma can add a ticket for another; the first keeps its number and its photographs.
  C.addPhoto(s,users.charge,green,{category:'nobag',takenAt:T0-H},T0);
  const [g2,m]=C.saveForm(s,users.charge,[part('Urostomy',{outputType:'urine',urineLook:'pale',leakFreq:'daily',where:'left'},{id:green.id}),part('Mucus Fistula',{outputType:'mucus',leakFreq:'once'})],T0+H);
  assert.equal(g2,green);assert.deepEqual([green.answers.where,green.level,green.photos.length,m.answers.stoma,m.photos.length],['left','amber',1,'Mucus Fistula',0]);
  assert.throws(()=>C.saveForm(s,users.charge,[part('Urostomy',{},{id:green.id}),part('Mucus Fistula',{outputType:'mucus'})],T0+H),x=>x.part===1&&x.duplicate===m.ref);
  // Put right for one stoma, a ticket for the other: the fixed one does not count against the other.
  const f=C.saveForm(three(),users.ccn,[part('End Ileostomy',{opening:'tight'})],T0)[0];assert.equal(f.answers.where,'right');
  const t=three(),wide={problems:'leakage',opening:'wide',describe:'',noticed:''},fx=C.saveForm(t,users.ccn,[part('End Ileostomy',wide)],T0)[0];C.closeFixed(t,users.ccn,fx,T0);
  assert.equal(C.easyFix(t,t.patients[0],{answers:v2(Object.assign({stoma:'Urostomy',outputType:'urine',urineLook:'pale'},wide))},T0+H).state,'offer');
  assert.equal(C.easyFix(t,t.patients[0],{answers:v2(Object.assign({stoma:'End Ileostomy'},wide))},T0+H).state,'send','back on the same stoma: it is sent');
});

test('a mucus fistula: only mucus, or nothing, is normal; gas and the amount are not asked',()=>{
  const s=three(),p=s.patients[0],m=o=>Object.assign({stoma:'Mucus Fistula'},o);
  for(const outputType of ['mucus','none'])assert.deepEqual(C.assessed(m({outputType})),[],outputType);
  assert.deepEqual([C.assessed({stoma:'End Ileostomy',outputType:'none'}),C.assessed(m({outputType:'t4',outputAmount:'more'}))],[['output'],['output']],'nothing from the ileostomy is a problem');
  assert.equal(C.asksAmount(m({outputType:'mucus'})),false);assert.deepEqual(C.checksFor(m({outputType:'mucus'})),['opening','belt','third']);
  assert.equal(C.answerText('outputType','mucus'),'Only mucus');
  assert.match(C.checkTip('opening',v2(m({outputType:'mucus',opening:'wide'})),p),/gets wet with mucus/);
  assert.equal(C.easyFix(s,p,{answers:v2(m({outputType:'none',opening:'wide'}))},T0).state,'offer','nothing coming out does not send it');
  assert.equal(C.easyFix(s,p,{answers:v2({stoma:'End Ileostomy',outputType:'none',opening:'wide'})},T0).state,'send');
});

test('added by hand with two types of stoma: one patient, a ticket for each stoma, and details put right on one are right on both',()=>{
  const s=referred(),d=typed({stoma:'colostomy,urostomy'}),n=s.patients.length,part=(stoma,o)=>({form:2,newPatient:d,answers:Object.assign({},leak,{stoma,where:'left'},o),flags:{}});
  assert.deepEqual(C.newPatientProblems(d),{});assert.deepEqual(C.typedStomas(d).map(x=>x.type),['Colostomy','Urostomy']);assert.equal(C.newPatientDetails(typed({stoma:'urostomy, colostomy,nonsense'})).stoma,'colostomy,urostomy');
  assert.equal(C.newPatientRows(d).pop()[1],'Colostomy, Urostomy');
  assert.throws(()=>C.saveForm(s,users.ccn,[part('Colostomy'),part('Urostomy',{problems:'',leaking:'no'})],T0),x=>x.part===1);assert.equal(s.patients.length,n,'a refused form adds nobody');
  const [a,b]=C.saveForm(s,users.ccn,[part('Colostomy'),part('Urostomy',{outputType:'urine',urineLook:'pale'})],T0),p=s.patients[n];
  assert.equal(s.patients.length,n+1);assert.deepEqual([a.patientId,b.patientId,C.stomaKey(p)],[p.id,p.id,'colostomy,urostomy']);assert.deepEqual([a,b].map(C.stomaNumber).map(x=>[x.n,x.of]),[[1,2],[2,2]]);
  assert.equal(s.audit.filter(x=>x.action==='patient.added').length,1);
  C.addPhoto(s,users.ccn,b,{category:'nobag',takenAt:T0-H},T0);
  C.updateDraft(s,users.ccn,a,{form:2,newPatient:typed({stoma:'colostomy,urostomy',idCard:'0000779X',surname:'Personne'}),answers:a.answers,flags:{}},T0+H);
  assert.deepEqual([p.idCard,p.surname,b.newPatient.surname,b.photos[0].patientRef],['0000779X','Personne','Personne','0000779X']);
  // On the register the stomas have fuller names: each ticket goes to the one it can only be.
  s.patients[1].stomas=[{type:'Loop Colostomy',location:'LIF'},{type:'Urostomy',location:'RIF'}];
  C.linkNewPatient(s,users.sn,p.id,'p2',T0+2*H);
  assert.deepEqual([a,b].map(e=>[e.patientId,e.answers.stoma,e.answers.where]),[['p2','Loop Colostomy','left'],['p2','Urostomy','right']]);assert.equal(C.stomaNumber(a).name,'Loop Colostomy');
});

test('the appliances to choose from are those of the Patient Registry',()=>{
  const html=require('node:fs').readFileSync(path.join(__dirname,'../../index.html'),'utf8'),cut=(from,to)=>{const i=html.indexOf(from);assert.ok(i>0,from);return html.slice(i,html.indexOf(to,i));};
  const cat=cut('const APPLIANCE_CATALOGUE=[','\n];').split('\n').map(l=>/\{name:'([^']+)',(.*)\}/.exec(l)).filter(Boolean).map(m=>[m[1],/system:'dressing'/.test(m[2])?'dressing':/part:'flange'/.test(m[2])?'flange':/part:'bag'/.test(m[2])?'bag':'one']);
  assert.ok(cat.length>60);
  const acc=[...cut('const ACCESSORIES=[','];').matchAll(/'([^']+)'/g)].map(m=>m[1]).filter(n=>!/belt/i.test(n)).map(n=>[n,'extra']);
  const key=l=>l.map(x=>x.join(' = ')).sort(),list=C.APPLIANCE_LIST;
  assert.deepEqual(key(Object.entries(list).flatMap(([k,l])=>l.map(n=>[n,k]))),key(cat.concat(acc)));
});

test('the appliance on file: bag and accessories of the stoma that has the problem, the belt apart',()=>{
  const two={stomas:[{type:'Loop Ileostomy'},{type:'Urostomy'}],onFile:[{i:0,bags:['Stomahesive Flange 57mm','Drainable Bag 57mm'],extras:['Stoma Belt','Stoma Seals'],on:'2026-12-03',system:'two'},{i:1,bags:['Salts NDAL13'],extras:[],on:'2026-12-04',system:'one'}]};
  const names=(p,c)=>C.applianceOnFile(p,c).map(x=>x.name);
  assert.deepEqual(names(two,'Loop Ileostomy'),['Stomahesive Flange 57mm','Drainable Bag 57mm','Stoma Seals']);assert.deepEqual(names(two,'Urostomy'),['Salts NDAL13']);assert.equal(names(two).length,4);
  assert.deepEqual(C.applianceOnFile(two,'Urostomy')[0],{name:'Salts NDAL13',part:'bag',on:'2026-12-04',system:'one'});
  assert.deepEqual(names({appliances:[{name:'Demo 2-piece drainable'},{name:'Demo stoma belt'},{name:'Demo seal ring'},{name:' '}]}),['Demo 2-piece drainable','Demo seal ring']);
  assert.deepEqual([names(null),names({})],[[],[]]);
  // What kind of bag the names say.
  const sys=(...l)=>C.systemOfNames(l);
  assert.deepEqual([sys('Salts NDS13'),sys('Drainable Bag 45mm'),sys('Microporous 57mm','Stoma Seals'),sys('Demo 1-piece closed, flat'),sys('Stoma Seals'),sys('Some other bag'),sys('Salts NDS13','Drainable Bag 45mm'),sys()],['one','two','two','one','','','','']);
  assert.equal(C.systemOfNames(['Old clinic pouch'],[{name:'Old clinic pouch',part:'bag',system:'two'}]),'two','the file knows');
  assert.deepEqual(C.fitsSystem(['Salts NDS13','Stoma Seals','Some other bag'],'two'),['Stoma Seals','Some other bag']);assert.deepEqual(C.fitsSystem(['Salts NDS13'],''),['Salts NDS13']);
});

test('changing the appliance: one bag at a time, accessories stay, and with more than one stoma nothing is taken away',()=>{
  const on=['Stomahesive Flange 57mm','Drainable Bag 57mm','Stoma Seals'],add=(n,l,f,m)=>C.addAppliance(l||on,n,f,m);
  assert.deepEqual(add('Salts NDS13'),['Stoma Seals','Salts NDS13'],'a one-piece takes the place of both parts');
  assert.deepEqual(add('Closed Bag 57mm'),['Stomahesive Flange 57mm','Stoma Seals','Closed Bag 57mm'],'a bag that of the bag');assert.deepEqual(add('Microporous 57mm'),['Drainable Bag 57mm','Stoma Seals','Microporous 57mm'],'a flange that of the flange');
  assert.deepEqual(add('Drainable Bag 57mm',['Salts NDS13','Powder']),['Powder','Drainable Bag 57mm']);assert.deepEqual(add('Powder'),on.concat('Powder'));assert.deepEqual(add('Powder',['Powder']),['Powder']);
  assert.deepEqual(add('Salts NDS13',['Old clinic pouch'],[{name:'Old clinic pouch',part:'bag',system:''}]),['Salts NDS13'],'a bag on file whose kind is not known');
  assert.deepEqual(add('Salts NDS13',on,null,true),on.concat('Salts NDS13'));
  assert.deepEqual(C.applianceNames(C.applianceText([' Salts  NDS13 ','A; B','','Salts NDS13'])),['Salts NDS13','A, B'],'names are kept apart');
  assert.ok(C.sameAppliance('Powder; Salts NDS13','salts nds13;Powder')&&!C.sameAppliance('Powder','')&&C.sameAppliance('',null));
});

test('the ticket says what is on and what is on file; a difference is marked, and older tickets show what is on file now',()=>{
  const p={appliances:[{name:'Demo 2-piece drainable, convex'},{name:'Demo seal ring'},{name:'Demo stoma belt'}],stomas:[{type:'Ileostomy'}]},file=C.applianceText(C.applianceOnFile(p).map(x=>x.name));
  const rows=(a,q)=>C.formRows({answers:v2(a)},q===undefined?p:q).filter(r=>/^appliance/.test(r.k)).map(r=>[r.label,r.text,r.warn]);
  assert.deepEqual(rows({appliance:file,applianceFile:file}),[['Appliance that is on','Demo 2-piece drainable, convex + Demo seal ring (as on file)',false]]);
  assert.deepEqual(rows({appliance:'Demo seal ring; Salts NDS13',applianceFile:file}),[['Appliance that is on','Salts NDS13 + Demo seal ring','Not as on file'],['Appliance on file','Demo 2-piece drainable, convex + Demo seal ring',false]],'the bag first');
  assert.deepEqual(rows({appliance:'',applianceFile:file})[0],['Appliance that is on','Not what is on file','Not as on file']);
  assert.deepEqual(rows({appliance:'Salts NDS13',applianceFile:''},{}),[['Appliance that is on','Salts NDS13',false]],'nothing on file');
  assert.deepEqual(rows({}),[['Appliance on file','Demo 2-piece drainable, convex + Demo seal ring',false]]);assert.deepEqual(rows({},null),[]);
  // The belt beside its answer. Nothing is said of a patient typed in by hand, or when the file could not be read.
  const belt=(v,q)=>C.formRows({answers:v2({belt:v})},q).find(r=>r.k==='belt').text,none={stomas:[{type:'Ileostomy'}]};
  assert.deepEqual([belt('yes',p),belt('no',p),belt('yes',none),belt('no',none),belt('yes',{...none,added:{}}),belt('yes',{...none,onFileError:true}),belt('yes')],['Yes','No — one is on file','Yes — none is on file','No','Yes','Yes','Yes']);
  const s=referred();s.patients[0].onFileError=true;assert.equal(C.patientView(users.ccn,s.patients[0]).onFileError,true,'CommCare’s form knows that the file could not be read');
});

test('“Is this a complication?”: only the Stoma Care Team answer it, on an open ticket; a No stays on the ticket and CommCare never see it',()=>{
  const s=referred(),ep=C.createEpisode(s,users.charge,{patientId:'p1',category:'leakage'},T0+H);ep.status='under_review';
  for(const u of [users.charge,users.ccn,users.aud])assert.throws(()=>C.complicationAnswer(s,u,ep,['Bleeding'],'x',T0+2*H),/Only the Stoma Care Team/);
  const before=s.audit.length;
  C.complicationAnswer(s,users.sn,ep,['Bleeding',' Bleeding ',''],'Bleeding (not a complication)',T0+2*H);
  assert.deepEqual(ep.notComplications,['Bleeding']);assert.equal(s.audit.length,before+1);assert.equal(s.audit[s.audit.length-1].action,'episode.complication');
  assert.deepEqual(C.episodeView(users.sn,ep,s).notComplications,['Bleeding']);assert.equal('notComplications' in C.episodeView(users.ccn,ep,s),false);assert.deepEqual(ep.notComplications,['Bleeding'],'still on the ticket itself');
  C.complicationAnswer(s,users.sn,ep,[],'Asked again',T0+3*H);assert.equal('notComplications' in ep,false);
  ep.status='resolved';assert.throws(()=>C.complicationAnswer(s,users.sn,ep,[],'x',T0+4*H),/closed/);
});
