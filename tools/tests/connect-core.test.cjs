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

test('referral needs an approved letter, a care plan and independence; acknowledgement is separate',()=>{
  const s=fresh();
  assert.throws(()=>C.referToCommCare(s,users.sn,'p1',{service:'North',independence:'x'},T0),/care plan/);
  C.issueCarePlan(s,users.sn,'p1',{summary:'v1',sections:{a:'b'}},T0);
  assert.throws(()=>C.referToCommCare(s,users.charge,'p1',{service:'North',independence:'x'},T0),/Only the Stoma Care Team/);
  assert.throws(()=>C.referToCommCare(s,users.sn,'p1',{service:'North'},T0),/independence/);
  C.referToCommCare(s,users.sn,'p1',{service:'North',independence:'x'},T0);
  assert.equal(s.patients[0].referral.ackAt,null);
  assert.ok(C.notifications(s,users.charge,T0).some(n=>n.kind==='referral'));
  C.acknowledgeReferral(s,users.ccn,'p1',T0+H);
  assert.equal(s.patients[0].referral.ackByName,'Community Test');
  assert.ok(!C.notifications(s,users.charge,T0+H).some(n=>n.kind==='referral'));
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

test('relay: a Stoma Care nurse records on behalf of a named CommCare nurse',()=>{
  const C=require('../../assets/connect/connect-core.js'),D=require('../../assets/connect/connect-data.js');
  const {state:s,users}=D.build(Date.UTC(2027,0,11,9));const U=Object.fromEntries(users.map(u=>[u.id,u]));
  const sn=U['demo-sn1'],t=Date.UTC(2027,0,11,10);
  assert.throws(()=>C.relayAs(U['demo-ccn'],{name:'X',service:'North',via:'phone'}),/Only a Stoma Care nurse/);
  assert.throws(()=>C.relayAs(U['demo-aud'],{name:'X',service:'North',via:'phone'}),/Only a Stoma Care nurse/);
  assert.throws(()=>C.relayAs(sn,{name:'',service:'North',via:'phone'}),/Name the CommCare nurse/);
  assert.throws(()=>C.relayAs(sn,{name:'Test CC',service:'North',via:'fax'}),/how CommCare contacted/);
  const rc=C.relayAs(sn,{name:'Test Charge',service:'North',via:'phone',charge:true});
  assert.equal(rc.role,'cc_charge');
  // Same service rules as the CommCare nurse: South patient stays hidden.
  assert.equal(C.searchById(rc,s,'0000104D').length,0);
  const ep=C.createEpisode(s,rc,{patientId:'dp1',category:'prolapse',answers:{},checklist:{}},t);
  const opened=ep.events[0];
  assert.deepEqual([opened.byName,opened.relayedByName,opened.via],['Test Charge',sn.name,'phone']);
  const a=s.audit[s.audit.length-1];assert.equal(a.by,sn.id,'audit keeps the signed-in account');assert.equal(a.relayedByName,sn.name);
  // A relayed CommCare nurse cannot write internal notes.
  assert.throws(()=>C.addEvent(s,rc,ep,'message',{text:'x',channel:'internal'},t),/Only the Stoma Care Team/);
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
