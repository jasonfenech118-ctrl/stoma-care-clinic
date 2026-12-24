// Stoma Care Connect — Phase 2 verification of the workflow engine.
// Fictional records only. Two parts:
//  1. the full role × status permission matrix, checked against the agreed table;
//  2. random multi-role simulations (seeded, repeatable) that must never break
//     the safety rules, whatever order nurses press things in.
const test=require('node:test'),assert=require('node:assert/strict'),path=require('node:path');
const C=require(path.join(__dirname,'../../assets/connect/connect-core.js'));
global.ConnectCore=C;
const D=require(path.join(__dirname,'../../assets/connect/connect-data.js'));

const ROLE_USERS={
  stoma_admin:{id:'a',name:'A',role:'stoma_admin'},stoma_nurse:{id:'s',name:'S',role:'stoma_nurse'},
  cc_charge:{id:'c',name:'C',role:'cc_charge',service:'North'},cc_nurse:{id:'n',name:'N',role:'cc_nurse',service:'North'},
  auditor:{id:'x',name:'X',role:'auditor'}
};
/* The agreed table (spec §8): who may make each move. S = Stoma Care, K = any
   CommCare nurse, CH = CommCare charge nurse only. Anything not listed is refused. */
const AGREED={
  'draft>submitted':'CH','draft>escalated':'S K',
  'submitted>under_review':'S','submitted>awaiting_info':'S','submitted>escalated':'S K',
  'under_review>awaiting_info':'S','under_review>advice_issued':'S','under_review>escalated':'S K',
  'awaiting_info>submitted':'K','awaiting_info>under_review':'S','awaiting_info>escalated':'S K',
  'advice_issued>monitoring':'S K','advice_issued>awaiting_info':'S','advice_issued>escalated':'S K',
  'monitoring>resolved':'S','monitoring>advice_issued':'S','monitoring>escalated':'S K',
  'escalated>under_review':'S','escalated>advice_issued':'S','escalated>monitoring':'S',
  'resolved>reopened':'S K',
  'reopened>under_review':'S','reopened>advice_issued':'S','reopened>escalated':'S K'
};
const allowedBy=(who,role)=>who.split(' ').some(w=>w==='S'?role.startsWith('stoma'):w==='K'?role.startsWith('cc_'):w==='CH'?role==='cc_charge':false);

test('permission matrix: every role × every status pair matches the agreed table',()=>{
  const S=Object.keys(C.STATUSES),bad=[];let checked=0;
  for(const role of Object.keys(ROLE_USERS))for(const from of S)for(const to of S){
    if(from===to)continue;checked++;
    const who=AGREED[from+'>'+to],want=!!who&&allowedBy(who,role),got=C.mayTransition(ROLE_USERS[role],from,to);
    if(want!==got)bad.push(role+' '+from+'→'+to+' got '+got);
  }
  assert.equal(checked,5*9*8);assert.deepEqual(bad,[]);
  // Resolved is a dead end apart from reopening; nobody resolves without the Stoma Care Team.
  for(const role of Object.keys(ROLE_USERS))assert.equal(C.mayTransition(ROLE_USERS[role],'monitoring','resolved'),role.startsWith('stoma'));
});

/* ── seeded random simulation ── */
function rng(seed){let s=seed>>>0;return ()=>{s=(s*1664525+1013904223)>>>0;return s/4294967296;};}
function invariants(st,t){
  const refs=new Set();
  for(const ep of st.episodes){
    assert.ok(!refs.has(ep.ref),'unique ref '+ep.ref);refs.add(ep.ref);
    assert.match(ep.ref,/^COM-\d{4}-\d{6}$/);
    assert.ok(C.STATUSES[ep.status],'known status');
    // Every status event carries who, when and why; open moves name the next action and owner.
    let cur='draft';
    ep.events.forEach((e,i)=>{
      if(i)assert.ok(e.at>=ep.events[i-1].at,'timeline order');
      assert.ok(e.by&&e.byName,'event has an author');
      if(e.type!=='status')return;
      assert.equal(e.from,cur,'status chain unbroken');cur=e.to;
      assert.ok(String(e.reason).trim(),'reason');
      if(e.to!=='resolved'){assert.ok(String(e.nextAction).trim(),'next action');assert.ok(String(e.nextOwner).trim(),'owner');}
      if(e.to==='advice_issued'||e.to==='monitoring')assert.ok(e.reassessAt,'reassessment date');
      // An easy problem CommCare put right themselves: straight from the draft, by CommCare, and never opened or written on again.
      if(e.to==='resolved'&&ep.fixed){
        assert.equal(e.from,'draft','fixed: only from a draft');assert.ok(ep.events.slice(i+1).every(x=>x.type==='patient'),'fixed: nobody writes on it again (only the note that the team checked who the patient is)');
        assert.ok(st.audit.some(a=>a.action==='episode.fixed'&&a.target===ep.ref&&a.role.startsWith('cc_')),'fixed: by CommCare');
        assert.ok(ep.fixed.causes.length&&ep.level!=='red','fixed: with a cause, never when urgent');
        assert.ok(/^(healthy|dusky)$/.test(ep.answers.colourNow)&&!C.assessed(ep.answers).length,'fixed: no change of colour, and the output as usual');
      }else if(e.to==='resolved'){
        const before=ep.events.slice(0,i),oc=before.map(x=>x.type).lastIndexOf('outcome'),im=before.map(x=>x.type).lastIndexOf('implemented');
        assert.ok(oc>=0&&oc>im&&im>=0,'resolved only after implemented then outcome');
      }
      if(e.to==='monitoring'){
        const before=ep.events.slice(0,i),ins=before.map(x=>x.type).lastIndexOf('instruction');
        assert.ok(before.slice(ins+1).some(x=>x.type==='acknowledged')&&before.slice(ins+1).some(x=>x.type==='implemented'),'monitoring only after acknowledged + implemented');
      }
    });
    assert.equal(cur,ep.status,'status equals last status event');
    if(ep.level==='red')assert.notEqual(ep.status,'draft','RED is never left as a draft');
    if(ep.status==='resolved')assert.ok(ep.resolvedAt&&ep.outcome,'resolved has outcome');
  }
  // One open episode per patient and problem; with two or three stomas, one for each stoma that is named.
  const by={};st.episodes.filter(e=>e.status!=='resolved').forEach(e=>{const k=e.patientId+'|'+e.category;(by[k]=by[k]||[]).push(e.answers.stoma||'');});
  Object.entries(by).forEach(([k,l])=>assert.ok(l.length===1||(l.every(Boolean)&&new Set(l).size===l.length),'no duplicate open episodes: '+k));
  // Where a stoma is comes from the patient's record when it is there, and a ticket names only a stoma that the patient has.
  st.episodes.filter(e=>e.checks>=3&&e.answers.stoma&&!e.newPatient).forEach(e=>{const p=st.patients.find(x=>x.id===e.patientId),w=C.placeOnFile(p,e.answers.stoma);
    assert.ok(C.stomaNumber(e),'the stoma is one of the patient’s');if(w)assert.equal(e.answers.where,w,'where the stoma is');});
  // CommCare views never contain internal material; other services see nothing.
  for(const u of Object.values(ROLE_USERS).concat([{id:'z',name:'Z',role:'cc_charge',service:'South'}])){
    if(!C.isCommCare(u))continue;
    for(const ep of st.episodes){
      const v=C.episodeView(u,ep,st);if(!v)continue;
      assert.ok(v.events.every(e=>e.channel!=='internal'),'no internal event for CommCare');
      assert.ok(v.photos.every(p=>p.channel!=='internal'),'no internal photo for CommCare');
      assert.equal(st.patients.find(p=>p.id===ep.patientId).service,u.service,'own service only');
    }
    for(const p of st.patients){const v=C.patientView(u,p);if(v){assert.equal('internalNotes' in v,false);assert.equal('encounters' in v,false);assert.equal('handover' in v,false);}}
  }
  // Every ticket belongs to a patient, once each; one added by hand is seen by the service that added them and by no other.
  assert.equal(new Set(st.patients.map(p=>p.id)).size,st.patients.length,'each patient once');
  for(const ep of st.episodes)assert.ok(st.patients.some(p=>p.id===ep.patientId),'the ticket’s patient exists');
  for(const p of st.patients.filter(C.awaitingCheck)){
    assert.deepEqual(C.newPatientProblems({idCard:p.idCard,firstName:p.firstName,surname:p.surname,address:p.address,stoma:C.stomaKey(p)}),{},'added by hand: complete');
    assert.equal(p.referral,null,'added by hand: nothing shared before the check');
    for(const svc of ['North','South'])assert.equal(C.canSeePatient({id:'q',name:'Q',role:'cc_nurse',service:svc},p),p.added.service===svc,'own service only, before the check');
    assert.ok(st.episodes.some(e=>e.patientId===p.id),'added by hand: always with a ticket');
  }
  // The auditor never appears as the author of anything.
  assert.ok(st.audit.every(a=>a.role!=='auditor'),'auditor made no changes');
}
const ACTIONS=['create','status','message','internal','instruction','ack','implemented','outcome','info','photo','plan','ackplan','draft','addpt','linkpt','regpt','stopsvc','fix','stomas'];
function simulate(seed,steps){
  const r=rng(seed),pick=a=>a[Math.floor(r()*a.length)];
  let t=new Date(2027,0,4,8,0).getTime();
  const {state:st,users}=D.build(t);
  const people=users.concat([ROLE_USERS.auditor]);
  let ok=0,refused=0,links=0,regs=0,fixes=0,forms=0;
  for(let i=0;i<steps;i++){
    t+=Math.floor(r()*6*3600000)+60000;
    const u=pick(people),ep=st.episodes.length?pick(st.episodes):null,act=pick(ACTIONS);
    const info={reason:r()<0.9?'Reason '+i:'',nextAction:r()<0.9?'Next '+i:'',nextOwner:r()<0.9?'Owner':'',reassessAt:r()<0.8?t+48*3600000:null};
    try{
      switch(act){
        case 'create':C.createEpisode(st,u,{patientId:pick(st.patients).id,category:pick(Object.keys(C.CATEGORIES)),
          flags:r()<0.1?{ischaemia:true}:r()<0.3?{repeatLeak:true}:{},answers:r()<0.5?{ask:'x'}:{}},t);break;
        case 'status':if(ep)C.setStatus(st,u,ep,pick(Object.keys(C.STATUSES)),info,t);break;
        case 'message':if(ep)C.addEvent(st,u,ep,'message',{text:r()<0.9?'m':''},t);break;
        case 'internal':if(ep)C.addEvent(st,u,ep,'message',{text:'secret '+i,channel:'internal'},t);break;
        case 'instruction':if(ep)C.addEvent(st,u,ep,'instruction',{text:'do x',confirmShare:r()<0.8},t);break;
        case 'ack':if(ep)C.addEvent(st,u,ep,'acknowledged',{},t);break;
        case 'implemented':if(ep)C.addEvent(st,u,ep,'implemented',{text:'done'},t);break;
        case 'outcome':if(ep)C.addEvent(st,u,ep,'outcome',{text:'better'},t);break;
        case 'info':if(ep)C.addEvent(st,u,ep,'info',{text:'more'},t);break;
        case 'photo':if(ep)C.addPhoto(st,u,ep,{category:pick(Object.keys(C.PHOTO_TYPES)),takenAt:t-(r()<0.1?-3600000:3600000),channel:r()<0.3?'internal':'shared',confirmShare:r()<0.7},t);break;
        case 'plan':C.issueCarePlan(st,u,pick(st.patients).id,{summary:'v',sections:{a:'line '+i}},t);break;
        case 'ackplan':{const p=pick(st.patients);const cp=C.currentPlan(p);if(cp)C.acknowledgeCarePlan(st,u,p.id,cp.version,t);break;}
        case 'addpt':C.createEpisode(st,u,{form:2,newPatient:{idCard:r()<0.3?pick(st.patients).idCard:'0'+Math.floor(r()*60+200)+'D',firstName:'Made',surname:'Up',address:r()<0.9?'1, Demo Street':'',stoma:pick(Object.keys(C.STOMA_TYPES))},
          answers:{problems:pick(C.FORM_PROBLEMS)},flags:r()<0.2?{bleeding:true}:{}},t);break;
        case 'linkpt':{const p=pick(st.patients.filter(C.awaitingCheck).concat(st.patients[0]));C.linkNewPatient(st,u,p.id,pick(st.patients).id,t);links++;break;}
        case 'regpt':{const p=pick(st.patients.filter(C.awaitingCheck).concat(st.patients[0]));C.registerNewPatient(st,u,p.id,null,t);regs++;break;}
        case 'stopsvc':C.stopService(st,u,pick(st.patients).id,{reason:'independent',stoppedOn:new Date(t).toISOString().slice(0,10)},t);break;
        case 'fix':{const q=C.FORM_QUESTIONS,any=k=>pick(Object.keys(q[k].options)),a={problems:pick(['leakage','skin','leakage,skin','skin,bulge']),skinLook:any('skinLook'),colourNow:r()<0.85?'healthy':r()<0.3?'':any('colourNow'),
            outputType:r()<0.6?pick(['t3','t4','t5','t6']):any('outputType'),outputAmount:r()<0.85?'same':r()<0.3?'':any('outputAmount'),urineLook:any('urineLook'),leaking:'no',leakFreq:any('leakFreq'),
            appliance:r()<0.3?'Salts NDS13':'',applianceFile:C.applianceText(C.applianceOnFile(st.patients[0]).map(x=>x.name))};
          C.CHECKS.forEach(k=>{a[k]=any(k);});
          const e=ep&&r()<0.3?ep:C.createEpisode(st,u,{form:2,patientId:pick(st.patients).id,answers:a,flags:r()<0.1?{bleeding:true}:{}},t);C.closeFixed(st,u,e,t);fixes++;break;}
        // One form about two or three stomas (Nina, Leo, or a patient typed in with two types): all of it is saved, or nothing.
        case 'stomas':{const q=C.FORM_QUESTIONS,any=k=>pick(Object.keys(q[k].options)),np=r()<0.3?{idCard:'0'+Math.floor(r()*60+300)+'D',firstName:'Made',surname:'Up',address:'1, Demo Street',stoma:'colostomy,urostomy'}:null;
          const id=pick(['dp10','dp11']),p=np?{stomas:C.typedStomas(np)}:st.patients.find(x=>x.id===id),mine=ep&&ep.status==='draft'&&!np&&ep.patientId===p.id?ep:null;
          const parts=C.stomaNames(p).filter(()=>r()<0.7).map((stoma,n)=>({id:n===0&&mine?mine.id:undefined,form:2,patientId:np?'':p.id,newPatient:np||undefined,flags:{},
            answers:{stoma,where:r()<0.5?any('where'):'',problems:pick(C.FORM_TICKS.concat('')),colourNow:r()<0.8?'healthy':any('colourNow'),outputType:any('outputType'),outputAmount:any('outputAmount'),leaking:'no'}}));
          const was=JSON.stringify(st),n=st.episodes.length;
          try{C.saveForm(st,u,parts,t);}catch(x){assert.equal(JSON.stringify(st),was,'a refused form saves nothing');throw x;}
          assert.equal(st.episodes.length,n+parts.filter(x=>!x.id).length,'a ticket for each stoma');if(parts.length>1)forms++;break;}
        case 'draft':if(ep)C.updateDraft(st,u,ep,{answers:{ask:'y'},flags:r()<0.1?{bleeding:true}:{}},t);break;
      }
      ok++;
    }catch(e){
      if(!e.clinical)throw e;   // only the engine's own refusals are acceptable
      refused++;
    }
    invariants(st,t);
  }
  return {st,ok,refused,links,regs,fixes,forms};
}
test('random simulations (50 seeds × 400 actions) never break a safety rule',()=>{
  let ok=0,refused=0,resolved=0,red=0,commcareActs=0,added=0,links=0,regs=0,fixes=0,forms=0;
  for(let seed=1;seed<=50;seed++){
    const r=simulate(seed,400);ok+=r.ok;refused+=r.refused;links+=r.links;regs+=r.regs;fixes+=r.fixes;forms+=r.forms;
    added+=r.st.audit.filter(a=>a.action==='patient.added').length;
    resolved+=r.st.episodes.filter(e=>e.status==='resolved'&&!e.fixed).length;
    red+=r.st.episodes.filter(e=>e.level==='red').length;
    commcareActs+=r.st.audit.filter(a=>a.role&&a.role.startsWith('cc_')).length;
  }
  // The simulation must really exercise the workflow, not just bounce off refusals.
  assert.ok(ok>2000,'accepted actions: '+ok);assert.ok(refused>2000,'refused actions: '+refused);
  assert.ok(red>20,'RED episodes: '+red);assert.ok(commcareActs>500,'CommCare actions: '+commcareActs);
  assert.ok(resolved>=4,'resolved episodes: '+resolved);   // demo data already has one per seed
  assert.ok(added>50&&links>20&&regs>20,'patients added by hand: '+added+', linked: '+links+', put on the register: '+regs);
  assert.ok(fixes>20,'put right by CommCare: '+fixes);
  assert.ok(forms>20,'one form about more than one stoma: '+forms);
});

test('a long correct loop through every status resolves, reopens and resolves again',()=>{
  let t=new Date(2027,0,4,9,0).getTime();const H=3600000;
  const {state:st,users}=D.build(t);
  const U=Object.fromEntries(users.map(u=>[u.id,u]));const sn=U['demo-sn1'],ch=U['demo-chn'],cc=U['demo-ccn'];
  const step=(u,to,x)=>C.setStatus(st,u,ep,to,Object.assign({reason:'r',nextAction:'n',nextOwner:'o',reassessAt:t+48*H},x||{}),t+=H);
  const ep=C.createEpisode(st,cc,{patientId:'dp1',category:'careplan',answers:{ask:'Clarify cut size'},checklist:Object.fromEntries(Object.keys(C.CHECKLIST).map(k=>[k,true]))},t);
  step(ch,'submitted');step(sn,'awaiting_info');C.addEvent(st,cc,ep,'info',{text:'Measured 31 mm'},t+=H);step(cc,'submitted');step(sn,'under_review');
  for(let round=0;round<2;round++){
    C.addEvent(st,sn,ep,'instruction',{text:'Cut 32 mm',confirmShare:true},t+=H);step(sn,'advice_issued');
    C.addEvent(st,cc,ep,'acknowledged',{},t+=H);C.addEvent(st,cc,ep,'implemented',{text:'Done'},t+=H);step(cc,'monitoring');
    C.addEvent(st,cc,ep,'outcome',{text:'Settled'},t+=H);step(sn,'resolved');
    if(!round){step(cc,'reopened');step(sn,'under_review');}
  }
  assert.equal(ep.status,'resolved');
  assert.deepEqual(ep.events.filter(e=>e.type==='status').map(e=>e.to),
    ['submitted','awaiting_info','submitted','under_review','advice_issued','monitoring','resolved','reopened','under_review','advice_issued','monitoring','resolved']);
  // A second round of advice needs new instructions: the old ones do not count.
  invariants(st,t);
});

test('CommCare sees active patients only: deceased and reversed read as just their status, with no new ticket',()=>{
  const t=Date.UTC(2027,0,10,10);
  const {state:st,users}=D.build(t);
  const cc=users.find(u=>u.id==='demo-ccn'),sn=users.find(u=>u.id==='demo-sn1');
  const dead=st.patients.find(p=>p.id==='dp8'),rev=st.patients.find(p=>p.id==='dp9');
  assert.equal(C.followupOf(dead),'deceased');assert.equal(C.followupLabel(dead),'Deceased');
  assert.equal(C.followupOf(rev),'reversed');assert.equal(C.followupLabel(rev),'Reversed');
  assert.equal(C.followupOf({followup:'Discharged to Gozo'}),'discharged_gozo');
  assert.equal(C.followupOf({followup:'reversal'}),'reversed');
  for(const s of ['active','paused','awaiting_feedback','',null,'nonsense'])assert.equal(C.isActivePatient({followup:s}),true,String(s));
  // Referred to CommCare North, but not active: no ticket, and no acknowledgement asked of CommCare.
  assert.ok(C.patientView(cc,dead),'still referred, so CommCare can read the status');
  assert.throws(()=>C.createEpisode(st,cc,{patientId:'dp8',category:'leakage',answers:{}},t),/deceased — no ticket can be opened/);
  assert.throws(()=>C.createEpisode(st,cc,{patientId:'dp9',category:'leakage',answers:{}},t),/reversed — no ticket can be opened/);
  const acts=C.attention(st,cc,t).patientsToAct.map(n=>n.patientId);
  assert.ok(!acts.includes('dp8')&&!acts.includes('dp9'),'no acknowledgements for inactive patients');
  // The Stoma Care Team still sees them in full.
  assert.equal(C.patientView(sn,dead).firstName,'Frank');
});
