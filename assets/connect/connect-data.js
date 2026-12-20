/* Stoma Care Connect — FICTIONAL demonstration records (Phase 1 prototype).
   Every name, ID card and clinical detail below is invented. No record comes
   from, or is sent to, the Stoma Roster database. */
(function(root,factory){
  const api=factory(root.ConnectCore||(typeof require==='function'?require('./connect-core.js'):null));
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ConnectData=api;
})(typeof self!=='undefined'?self:this,function(C){
  'use strict';
  const USERS=[
    {id:'demo-admin',name:'Demo Administrator',role:'stoma_admin'},
    {id:'demo-sn1',name:'Demo Stoma Nurse A',role:'stoma_nurse'},
    {id:'demo-sn2',name:'Demo Stoma Nurse B',role:'stoma_nurse'},
    {id:'demo-chn',name:'Demo Charge Nurse (North)',role:'cc_charge',service:'North'},
    {id:'demo-ccn',name:'Demo Community Nurse (North)',role:'cc_nurse',service:'North'},
    {id:'demo-chs',name:'Demo Charge Nurse (South)',role:'cc_charge',service:'South'},
    {id:'demo-ccs',name:'Demo Community Nurse (South)',role:'cc_nurse',service:'South'},
    {id:'demo-aud',name:'Demo Auditor',role:'auditor'}
  ];
  const SERVICES=['North','Central','South'];
  const PHOTO_COLOURS={nobag:'#c2185b',skin:'#7b1fa2',aperture:'#3949ab',underside:'#1e88e5',insitu:'#00897b',abdomen:'#5e35b1'};
  /* A plain placeholder picture, clearly labelled as a demo image. */
  function demoImage(cat,label){
    const c=PHOTO_COLOURS[cat]||'#6a1b9a';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="'+c+'"/>'+
      '<circle cx="160" cy="110" r="52" fill="#ffffff" fill-opacity=".25"/><circle cx="160" cy="110" r="26" fill="#ffffff" fill-opacity=".45"/>'+
      '<text x="160" y="200" fill="#fff" font-family="sans-serif" font-size="16" text-anchor="middle">DEMO IMAGE · '+label+'</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  }
  const plan=(appliance,skin,extra)=>({appliance,skin,changes:extra&&extra.changes||'Change every 2 days or sooner if leaking',
    accessories:extra&&extra.accessories||'Adhesive remover spray',review:extra&&extra.review||'Contact the Stoma Care Team if the skin breaks down'});

  function build(nowMs){
    const now=nowMs||Date.now(),H=3600000,D=24*H;
    const U=Object.fromEntries(USERS.map(u=>[u.id,u]));
    const sn=U['demo-sn1'],sn2=U['demo-sn2'],chn=U['demo-chn'],ccn=U['demo-ccn'],chs=U['demo-chs'],ccs=U['demo-ccs'];
    const mk=(id,idCard,first,last,dob,stomaType,extra)=>Object.assign({id,idCard,firstName:first,surname:last,dob,service:'',
      stomas:[{code:'STO-'+idCard+'-A',type:stomaType,formed:new Date(now-40*D).toISOString().slice(0,10)}],
      dischargeLetter:{approved:true,text:'DEMO discharge letter for '+first+' '+last+'. Fictional content for testing only.'},
      carePlans:[],appliances:[],precautions:'',independence:[],referral:null,
      internalNotes:'Internal Stoma Care note (never shown to CommCare).',encounters:['Demo ward review'],handover:'Demo handover text'},extra||{});
    const s={patients:[
      mk('dp1','0000101D','Anna','Demo','1950-03-14','Colostomy',{appliances:[{name:'Demo 1-piece closed, flat',code:'DEMO-1001'}]}),
      mk('dp2','0000102D','Joseph','Sample','1946-07-02','Ileostomy',{appliances:[{name:'Demo 2-piece drainable, convex',code:'DEMO-2040'},{name:'Demo seal ring',code:'DEMO-0301'}],precautions:'Anticoagulated — gentle skin care'}),
      mk('dp3','0000103D','Maria','Testcase','1961-11-20','Urostomy',{appliances:[{name:'Demo 1-piece urostomy',code:'DEMO-3010'}]}),
      mk('dp4','0000104D','Paul','Example','1958-01-09','Ileostomy',{appliances:[{name:'Demo 1-piece drainable',code:'DEMO-2011'}]}),
      mk('dp5','0000105D','Rita','Placeholder','1939-05-30','Colostomy',{appliances:[{name:'Demo 1-piece closed, soft convex',code:'DEMO-1080'}]}),
      mk('dp6','0000106D','Carmel','Fictive','1970-09-17','Colostomy',{appliances:[{name:'Demo 1-piece closed',code:'DEMO-1001'}]}),
      mk('dp7','0000107D','George','Mockup','1944-12-01','Ileostomy',{appliances:[{name:'Demo 2-piece drainable',code:'DEMO-2030'}]})
    ],episodes:[],audit:[]};
    const at=k=>now-k*H;
    // Care plans and referrals (dp7 stays with the Stoma Care Team only — not referred).
    const refer=(pid,service,ind,ackBy,t)=>{
      C.issueCarePlan(s,sn,pid,{summary:'Initial community care plan',sections:plan('Demo appliance as listed, cut to 30 mm','Barrier film at each change')},at(t+2));
      C.referToCommCare(s,sn,pid,{service,independence:ind},at(t));
      if(ackBy)C.acknowledgeReferral(s,ackBy,pid,at(t-1));
    };
    refer('dp1','North','Needs assistance applying the appliance',ccn,300);
    refer('dp2','North','Independent with emptying; needs help with changes',chn,400);
    refer('dp3','North','Fully dependent — managed by daughter',null,6);
    refer('dp4','South','Independent',ccs,500);
    refer('dp5','South','Requires supervision',chs,600);
    refer('dp6','North','Independent',ccn,700);
    C.issueCarePlan(s,sn2,'dp2',{summary:'Convex added after leakage review',sections:plan('Demo 2-piece drainable, convex, cut to 32 mm\nSeal ring around the stoma','Barrier film at each change\nStoma powder on moist areas',{accessories:'Adhesive remover spray\nSeal ring'})},at(30));
    C.acknowledgeCarePlan(s,chn,'dp1',1,at(290));
    // George Mockup: care plan ready, not yet referred (test scenario 9).
    C.issueCarePlan(s,sn,'dp7',{summary:'Initial community care plan',sections:plan('Demo 2-piece drainable, cut to 35 mm','Barrier film at each change')},at(10));
    const ind=(pid,by,lvl,t)=>C.recordIndependence(s,by,pid,Object.fromEntries(Object.keys(C.IND_TASKS).map((k,i)=>[k,lvl[i]||lvl[0]])),'',at(t));
    ind('dp1',ccn,['independent','independent','supervision','assistance','assistance','assistance','supervision','independent'],200);
    ind('dp2',chn,['independent','supervision','supervision','assistance','assistance','supervision','supervision','independent'],350);
    const full=cat=>Object.fromEntries(C.CATEGORIES[cat].fields.map(k=>[k,C.FIELDS[k]==null?'':'Demo: '+C.FIELDS[k].toLowerCase()]));
    const ticks=()=>Object.fromEntries(Object.keys(C.CHECKLIST).map(k=>[k,true]));
    const photos=(ep,by,t)=>C.CATEGORIES[ep.category].photos.forEach(c=>C.addPhoto(s,by,ep,{category:c,takenAt:at(t+1),description:'Demo photograph',src:demoImage(c,C.PHOTO_TYPES[c])},at(t)));
    const st=(ep,by,to,t,extra)=>C.setStatus(s,by,ep,to,Object.assign({reason:'Demo: '+C.STATUSES[to].label.toLowerCase(),nextAction:'Demo next action',nextOwner:C.isStoma(by)?'Stoma Care Team':'CommCare'},extra||{}),at(t));
    const ev=(ep,by,type,text,t,extra)=>C.addEvent(s,by,ep,type,Object.assign({text},extra||{}),at(t));

    // 1. Leakage — advice issued, waiting for CommCare to acknowledge.
    let e=C.createEpisode(s,ccn,{patientId:'dp2',category:'leakage',answers:{...full('leakage'),leaks:'Daily, mostly at night',aperture:'30'},checklist:ticks(),flags:{repeatLeak:true}},at(50));
    photos(e,ccn,49);st(e,chn,'submitted',48);st(e,sn2,'under_review',46);
    ev(e,sn2,'message','Internal: likely needs convexity — check stock first.',45,{channel:'internal'});
    ev(e,sn2,'instruction','Change to the demo convex 2-piece, cut to 32 mm, add a seal ring. Review the seal at the next visit.',44,{confirmShare:true});
    st(e,sn2,'advice_issued',44,{reassessAt:now+24*H,nextAction:'Acknowledge and apply the new appliance',nextOwner:'CommCare North'});
    // 2. Skin — submitted, not yet reviewed (past the response time).
    e=C.createEpisode(s,ccn,{patientId:'dp1',category:'skin',answers:full('skin'),checklist:ticks(),flags:{earlySkin:true}},at(30));
    photos(e,ccn,29);st(e,chn,'submitted',28);
    // 3. Colour — RED, escalated at once.
    e=C.createEpisode(s,chn,{patientId:'dp6',category:'colour',answers:{colour:'Dusky purple'},flags:{ischaemia:true}},at(2));
    C.addPhoto(s,chn,e,{category:'nobag',takenAt:at(2),description:'Demo photograph',src:demoImage('nobag','Stoma')},at(2));
    // 4. Output — resolved.
    e=C.createEpisode(s,ccs,{patientId:'dp4',category:'output',answers:full('output'),checklist:ticks()},at(300));
    st(e,chs,'submitted',299);st(e,sn,'under_review',297);
    ev(e,sn,'instruction','Increase oral fluids with oral rehydration; record output for 48 h.',296,{confirmShare:true});
    st(e,sn,'advice_issued',296,{reassessAt:at(250)});
    ev(e,ccs,'acknowledged','',295);ev(e,ccs,'implemented','Fluids and output chart started at visit.',290);
    st(e,ccs,'monitoring',290,{reassessAt:at(240)});
    ev(e,ccs,'outcome','Output thickened to 900 ml/day; patient well.',240);
    st(e,sn,'resolved',239,{reason:'Outcome confirmed by CommCare'});
    // 5. Retraction — awaiting information.
    e=C.createEpisode(s,chs,{patientId:'dp5',category:'retraction',answers:full('retraction'),checklist:ticks()},at(80));
    photos(e,chs,79);st(e,chs,'submitted',78);
    st(e,sn,'awaiting_info',70,{nextAction:'Send a photograph of the abdomen lying and sitting',nextOwner:'CommCare South',reason:'Need contours to judge convexity'});
    // 6. Hernia — monitoring.
    e=C.createEpisode(s,ccn,{patientId:'dp2',category:'hernia',answers:full('hernia'),checklist:ticks()},at(200));
    photos(e,ccn,199);st(e,chn,'submitted',198);st(e,sn,'under_review',196);
    ev(e,sn,'instruction','Measure for a support garment; avoid heavy lifting.',195,{confirmShare:true});
    st(e,sn,'advice_issued',195,{reassessAt:at(150)});
    ev(e,ccn,'acknowledged','',190);ev(e,ccn,'implemented','Measured and garment ordered.',170);
    st(e,ccn,'monitoring',170,{reassessAt:now-4*H,nextAction:'Check garment fit',nextOwner:'CommCare North'});
    // 7. Education — draft.
    C.createEpisode(s,ccn,{patientId:'dp3',category:'education',answers:{ask:'Daughter needs teaching on night drainage'}},at(1));
    return {users:USERS,services:SERVICES,state:s};
  }
  /* Clinical test script (Phase 2). Same scenarios as docs/connect/phase2-testing.md. */
  const TEST_SCRIPT=[
    {n:1,as:'demo-chn',steps:'Patients → search 0000103D → Acknowledge receipt.',expect:'The referral shows as acknowledged, with your name and the time.'},
    {n:2,as:'demo-ccn',steps:'Patients → search 0000104D (a South patient).',expect:'No patient found.'},
    {n:3,as:'demo-chn',steps:'New referral → Anna Demo → Stoma bleeding → tick “Significant bleeding” → Save draft.',expect:'The ticket opens as Escalated with the RED banner; no other field was required.'},
    {n:4,as:'demo-ccn',steps:'New referral → Joseph Sample → Appliance leakage → Save draft.',expect:'Refused: an open ticket already exists, with a link to open it.'},
    {n:5,as:'demo-ccn',steps:'Open Joseph Sample’s leakage ticket → Acknowledge receipt → send “Intervention implemented” → Move to → Monitoring.',expect:'Monitoring asks for the reason, next action, who is responsible and a reassessment date.'},
    {n:6,as:'demo-sn1',steps:'Same ticket → Move to → Resolved.',expect:'Refused until a clinical outcome is recorded.'},
    {n:7,as:'demo-sn1',steps:'Send a “Clinical outcome” → Move to → Resolved.',expect:'The ticket closes; the conversation shows every step in order.'},
    {n:8,as:'demo-sn1',steps:'Patients → Joseph Sample → Care plan → Compare with V1.',expect:'Removed lines in red, added lines in green.'},
    {n:9,as:'demo-sn1',steps:'Patients → George Mockup → Refer to CommCare (South).',expect:'George is now visible to the South charge nurse.'},
    {n:10,as:'demo-chn',steps:'Maria Testcase’s draft (Patient education) → Edit the referral → fill it → Save and submit.',expect:'Submitted, or a clear list of what is still missing.'},
    {n:11,as:'demo-sn1',steps:'Send an Internal message on any ticket, then switch to a CommCare nurse and open it.',expect:'CommCare does not see the internal message.'},
    {n:12,as:'demo-ccn',steps:'Open a ticket → ＋ Add a photograph → upload a test picture (never a patient photograph) with “Taken” set in the future.',expect:'Refused.'},
    {n:13,as:'demo-aud',steps:'Open any ticket, then the Audit page.',expect:'No buttons to change anything; the Audit page lists every action.'},
    {n:14,as:'',steps:'Use the prototype on a phone.',expect:'Everything is readable and nothing is cut off.'}
  ];
  return {USERS,SERVICES,TEST_SCRIPT,build,demoImage};
});
