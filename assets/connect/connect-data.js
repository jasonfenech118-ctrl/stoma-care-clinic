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
  // The demo offers two views (20 Dec 2026): the Stoma Care Team and CommCare (North,
  // acting as the charge nurse, who can submit). The other demo users stay because the
  // demo records name them; the engine's unit tests cover the other roles (community
  // nurse, other services, auditor).
  const VIEWS=[{id:'demo-sn1',label:'Stoma Care Team',side:'stoma'},{id:'demo-chn',label:'CommCare',side:'commcare'}];
  const SERVICES=['North','Central','South'];
  const PHOTO_COLOURS={nobag:'#c2185b',skin:'#7b1fa2',aperture:'#3949ab',underside:'#1e88e5',insitu:'#00897b',abdomen:'#5e35b1',
    window:'#ad1457',flange:'#283593',extra:'#546e7a'};
  // The photograph guides (assets/connect/connect-guides.js), looked up when needed so the load order does not matter.
  const guides=()=>(typeof self!=='undefined'&&self.ConnectGuides)||(typeof require==='function'?require('./connect-guides.js'):null);
  /* A placeholder picture, clearly labelled as a demo image: the photograph's guide
     drawn in white on a plain colour (never a real photograph). */
  function demoImage(cat,label){
    const c=PHOTO_COLOURS[cat]||'#6a1b9a',G=guides();
    const art=G&&G.has(cat)?'<g color="#ffffff" opacity=".9">'+G.svg(cat)+'</g>':
      '<circle cx="160" cy="110" r="52" fill="#ffffff" fill-opacity=".25"/><circle cx="160" cy="110" r="26" fill="#ffffff" fill-opacity=".45"/>';
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="270" viewBox="0 0 320 270"><style>text{font:600 13px sans-serif}</style>'+
      '<rect width="320" height="270" fill="'+c+'"/>'+art+'<rect y="240" width="320" height="30" fill="#000" fill-opacity=".3"/>'+
      '<text x="160" y="260" fill="#fff" text-anchor="middle">DEMO IMAGE · '+label+'</text></svg>';
    return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
  }
  const SHORT={nobag:'bag off',window:'one-piece window',flange:'two-piece flange',skin:'skin close-up',abdomen:'from the side',underside:'back of the bag',extra:'other'};
  const plan=(appliance,skin,extra)=>({appliance,skin,changes:extra&&extra.changes||'Change every 2 days or sooner if leaking',
    accessories:extra&&extra.accessories||'Adhesive remover spray',review:extra&&extra.review||'Contact the Stoma Care Team if the skin breaks down'});

  function build(nowMs){
    const now=nowMs||Date.now(),H=3600000,D=24*H;
    const U=Object.fromEntries(USERS.map(u=>[u.id,u]));
    const sn=U['demo-sn1'],sn2=U['demo-sn2'],chn=U['demo-chn'],ccn=U['demo-ccn'],chs=U['demo-chs'],ccs=U['demo-ccs'];
    const mk=(id,idCard,first,last,dob,stomaType,extra)=>Object.assign({id,idCard,firstName:first,surname:last,dob,service:'',
      stomas:[].concat(stomaType).map((x,i)=>{const [type,location]=x.split(' @ ');return Object.assign({code:'STO-'+idCard+'-'+'ABC'[i],type,formed:new Date(now-40*D).toISOString().slice(0,10)},location?{location}:{});}),
      dischargeLetter:{approved:true,text:'DEMO discharge letter for '+first+' '+last+'. Fictional content for testing only.',at:now-10*H,byName:sn.name},
      carePlans:[],appliances:[],precautions:'',independence:[],referral:null,
      internalNotes:'Internal Stoma Care note (never shown to CommCare).',encounters:['Demo ward review'],handover:'Demo handover text'},extra||{});
    const s={patients:[
      mk('dp1','0000101D','Anna','Demo','1950-03-14','Colostomy @ LIF',{appliances:[{name:'Demo 1-piece closed, flat',code:'DEMO-1001'}]}),
      mk('dp2','0000102D','Joseph','Sample','1946-07-02','Ileostomy @ RIF',{appliances:[{name:'Demo 2-piece drainable, convex',code:'DEMO-2040'},{name:'Demo seal ring',code:'DEMO-0301'},{name:'Demo stoma belt',code:'DEMO-0410'}],precautions:'Anticoagulated — gentle skin care'}),
      mk('dp3','0000103D','Maria','Testcase','1961-11-20','Urostomy @ RIF',{appliances:[{name:'Demo 1-piece urostomy',code:'DEMO-3010'}]}),
      mk('dp4','0000104D','Paul','Example','1958-01-09','Ileostomy @ RIF',{appliances:[{name:'Demo 1-piece drainable',code:'DEMO-2011'}]}),
      mk('dp5','0000105D','Rita','Placeholder','1939-05-30','Colostomy @ LIF',{appliances:[{name:'Demo 1-piece closed, soft convex',code:'DEMO-1080'}]}),
      mk('dp6','0000106D','Carmel','Fictive','1970-09-17','Colostomy @ LIF',{appliances:[{name:'Demo 1-piece closed',code:'DEMO-1001'}]}),
      mk('dp7','0000107D','George','Mockup','1944-12-01','Ileostomy @ RIF',{ward:'Surgical Ward 3 · bed 12 (demo)',appliances:[{name:'Demo 2-piece drainable',code:'DEMO-2030'}]}),
      // Not active any more: CommCare sees only “Deceased” / “Reversed” for these.
      mk('dp8','0000108D','Frank','Formerdemo','1936-04-22','Colostomy @ LIF',{followup:'deceased',appliances:[{name:'Demo 1-piece closed',code:'DEMO-1001'}]}),
      mk('dp9','0000109D','Lucy','Reverseddemo','1975-08-08','Ileostomy @ RIF',{followup:'reversed',appliances:[{name:'Demo 1-piece drainable',code:'DEMO-2011'}]}),
      // Two and three stomas: the form says so, and asks about each one that has a problem (test scenarios 24 and 29). i: which stoma.
      mk('dp10','0000110D','Nina','Twostomas','1953-02-11',['End Colostomy @ LIF','Urostomy @ RIF'],{appliances:[{name:'Demo 1-piece closed, flat',code:'DEMO-1001',i:0},{name:'Demo 1-piece urostomy',code:'DEMO-3010',i:1}]}),
      mk('dp11','0000111D','Leo','Threestomas','1949-06-25',['End Ileostomy @ RIF','Mucus Fistula @ LIF','Urostomy'],{appliances:[{name:'Demo 2-piece drainable',code:'DEMO-2030',i:0},{name:'Demo 1-piece closed, small',code:'DEMO-1005',i:1},{name:'Demo 1-piece urostomy',code:'DEMO-3010',i:2}]})
    ],episodes:[],audit:[]};
    const at=k=>now-k*H;
    // Care plans and referrals (dp7 is still on the ward — discharged and referred in test scenario 9).
    const refer=(pid,service,ind,ackBy,t)=>{
      C.issueCarePlan(s,sn,pid,{summary:'Initial community care plan',sections:plan('Demo appliance as listed, cut to 30 mm','Barrier film at each change')},at(t+2));
      s.patients.find(p=>p.id===pid).dischargeLetter.at=at(t+3);
      C.referToCommCare(s,sn,pid,{service,independence:ind},at(t));
      if(ackBy)C.acknowledgeReferral(s,ackBy,pid,at(t-1));
    };
    refer('dp1','North','Needs assistance applying the appliance',ccn,300);
    refer('dp2','North','Independent with emptying; needs help with changes',chn,400);
    refer('dp3','North','Fully dependent — managed by daughter',null,6);
    refer('dp4','South','Independent',ccs,500);
    refer('dp5','South','Requires supervision',chs,600);
    refer('dp6','North','Independent',ccn,700);
    refer('dp8','North','Independent',ccn,800);
    refer('dp9','North','Independent',ccn,900);
    refer('dp10','North','Requires supervision',ccn,450);
    refer('dp11','North','Requires supervision',ccn,460);
    C.issueCarePlan(s,sn2,'dp2',{summary:'Convex added after leakage review',sections:plan('Demo 2-piece drainable, convex, cut to 32 mm\nSeal ring around the stoma','Barrier film at each change\nStoma powder on moist areas',{accessories:'Adhesive remover spray\nSeal ring\nStoma belt, kept on at all times'})},at(30));
    // Seen again after the leakage: the updated letter takes the place of the first one (test scenario 20).
    C.updateLetter(s,sn2,'dp2',{text:'DEMO updated discharge letter for Joseph Sample, after the leakage review.\nDemo 2-piece drainable pouch, convex, cut to 32 mm, with a seal ring. Fictional content for testing only.'},at(30));
    C.acknowledgeCarePlan(s,chn,'dp1',1,at(290));
    // George Mockup: on the ward, care plan ready, not yet referred (test scenario 9).
    C.issueCarePlan(s,sn,'dp7',{summary:'Initial community care plan',sections:plan('Demo 2-piece drainable, cut to 35 mm','Barrier film at each change')},at(10));
    const ind=(pid,by,lvl,t)=>C.recordIndependence(s,by,pid,Object.fromEntries(Object.keys(C.IND_TASKS).map((k,i)=>[k,lvl[i]||lvl[0]])),'',at(t));
    ind('dp1',ccn,['independent','independent','supervision','assistance','assistance','assistance','supervision','independent'],200);
    ind('dp2',chn,['independent','supervision','supervision','assistance','assistance','supervision','supervision','independent'],350);
    // Referrals on the plain-words form (version 2): answers as a community nurse gives them.
    const day=k=>{const d=new Date(now-k*D);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
    // Every referral carries the appliance (what is on file, unless something else was found), the colour of the stoma,
    // a description of what the Healthmark nurse reported (required), and the four checks.
    const right={colourNow:'healthy',opening:'right',belt:'none',third:'yes',gas:'no'};
    const refer2=(by,pid,answers,t,flags)=>{const file=C.applianceText(C.applianceOnFile(s.patients.find(p=>p.id===pid)).map(x=>x.name));
      return C.createEpisode(s,by,{form:2,patientId:pid,answers:Object.assign({describe:'Demo: as the Healthmark nurse reported it (fictional).',appliance:file,applianceFile:file},answers),flags:flags||{}},at(t));};
    // The two photographs every referral sends, plus any extra ones.
    const photos=(ep,by,t,more)=>C.formPhotoSlots(ep).concat(more||[]).forEach(c=>C.addPhoto(s,by,ep,{category:c,takenAt:at(t+1),description:'Demo photograph',src:demoImage(c,SHORT[c]||c)},at(t)));
    const st=(ep,by,to,t,extra)=>C.setStatus(s,by,ep,to,Object.assign({reason:'Demo: '+C.STATUSES[to].label.toLowerCase(),nextAction:'Demo next action',nextOwner:C.isStoma(by)?'Stoma Care Team':'CommCare'},extra||{}),at(t));
    const ev=(ep,by,type,text,t,extra)=>C.addEvent(s,by,ep,type,Object.assign({text},extra||{}),at(t));

    // 1. Leaking — advice issued, waiting for CommCare to acknowledge.
    let e=refer2(ccn,'dp2',{problems:'leakage',noticed:day(5),outputType:'t6',outputAmount:'same',outputTimes:'6',leakFreq:'daily',...right,belt:'yes',wear:'day',system:'two',
      tried:'Changed the bag more often; added the seal ring',ask:'Advice on a better seal, mostly leaks at night'},50);
    photos(e,ccn,49,['underside']);st(e,chn,'submitted',48);st(e,sn2,'under_review',46);
    ev(e,sn2,'message','Internal: likely needs convexity — check stock first.',45,{channel:'internal'});
    ev(e,sn2,'instruction','Change to the demo convex 2-piece, cut to 32 mm, add a seal ring. Review the seal at the next visit.',44,{confirmShare:true});
    st(e,sn2,'advice_issued',44,{reassessAt:now+24*H,nextAction:'Acknowledge and apply the new appliance',nextOwner:'CommCare North'});
    // 2. Sore skin — submitted, not yet reviewed (past the response time).
    e=refer2(ccn,'dp1',{problems:'skin',skinLook:'broken',noticed:day(3),outputType:'t4',outputAmount:'same',leaking:'no',...right,wear:'day',system:'one',tried:'Barrier film at each change'},30);
    photos(e,ccn,29,['skin']);st(e,chn,'submitted',28);
    // 3. Colour change — RED, escalated at once (photographs never hold it up).
    e=refer2(chn,'dp6',{colourNow:'black',noticed:day(0)},2,{ischaemia:true});
    C.addPhoto(s,chn,e,{category:'nobag',takenAt:at(2),description:'Demo photograph',src:demoImage('nobag',SHORT.nobag)},at(2));
    // 4. Output change — resolved.
    e=refer2(ccs,'dp4',{problems:'output',noticed:day(14),outputType:'t7',outputAmount:'more',outputTimes:'10',leaking:'no',...right,system:'one'},300);
    photos(e,ccs,300);st(e,chs,'submitted',299);st(e,sn,'under_review',297);
    ev(e,sn,'instruction','Increase oral fluids with oral rehydration; record output for 48 h.',296,{confirmShare:true});
    st(e,sn,'advice_issued',296,{reassessAt:at(250)});
    ev(e,ccs,'acknowledged','',295);ev(e,ccs,'implemented','Fluids and output chart started at visit.',290);
    st(e,ccs,'monitoring',290,{reassessAt:at(240)});
    ev(e,ccs,'outcome','Output thickened to 900 ml/day; patient well.',240);
    st(e,sn,'resolved',239,{reason:'Outcome confirmed by CommCare'});
    // 5. Size or shape change (looks sunk in), with another bag on than the one on file — awaiting information.
    e=refer2(chs,'dp5',{problems:'shape',noticed:day(6),describe:'The stoma looks sunk in when she sits down, and flat when she lies',outputType:'t4',outputAmount:'same',leaking:'yes',leakFreq:'weekly',...right,wear:'days',system:'one',
      appliance:'Demo 1-piece closed, flat'},80);
    photos(e,chs,79);st(e,chs,'submitted',78);
    st(e,sn,'awaiting_info',70,{nextAction:'Send a photograph of the abdomen lying and sitting',nextOwner:'CommCare South',reason:'Need contours to judge convexity'});
    // 6. Bulge or swelling — monitoring.
    e=refer2(ccn,'dp2',{problems:'bulge',noticed:day(12),outputType:'t5',outputAmount:'same',leaking:'no',...right,belt:'yes',system:'two',ask:'Is a support garment needed?'},200);
    photos(e,ccn,199,['abdomen']);st(e,chn,'submitted',198);st(e,sn,'under_review',196);
    ev(e,sn,'instruction','Measure for a support garment; avoid heavy lifting.',195,{confirmShare:true});
    st(e,sn,'advice_issued',195,{reassessAt:at(150)});
    ev(e,ccn,'acknowledged','',190);ev(e,ccn,'implemented','Measured and garment ordered.',170);
    st(e,ccn,'monitoring',170,{reassessAt:now-4*H,nextAction:'Check garment fit',nextOwner:'CommCare North'});
    // 7. Other — a draft for the charge nurse to complete (test scenario 10).
    refer2(ccn,'dp3',{problems:'other',describe:'Her daughter needs teaching on how to connect the night drainage',ask:'Teaching visit for the daughter'},1);
    return {users:USERS,services:SERVICES,state:s};
  }
  /* Clinical test script (Phase 2). Same scenarios as docs/connect/phase2-testing.md. */
  const TEST_SCRIPT=[
    {n:1,as:'demo-chn',steps:'Patients → search 0000103D → Acknowledge receipt.',expect:'The referral shows as acknowledged, with your name and the time.'},
    {n:2,as:'demo-chn',steps:'Home → ＋ Open a ticket → type 0000104D (a South patient).',expect:'No details appear; the page says the number is not on your CommCare North list, to check it against the ID card, and offers ＋ Add this patient (scenario 22).'},
    {n:3,as:'demo-chn',steps:'Home → ＋ Open a ticket → type 0000101D → Yes, open a ticket → tick “Bleeding” → choose “Heavy, or it does not stop” → Save draft.',expect:'Anna Demo’s details appear as soon as the number is typed; the ticket opens as Escalated with the RED banner; no other question or photograph was required.'},
    {n:4,as:'demo-chn',steps:'＋ Open a ticket → 0000102D → Yes, open a ticket → tick “Leaking” → Save draft.',expect:'Before you answer Yes, the details list Joseph Sample’s open leakage ticket; saving is refused, with a link to open that ticket.'},
    {n:5,as:'demo-chn',steps:'Home → 📂 Opened tickets → Joseph Sample’s leakage ticket → Acknowledge receipt → send “Intervention implemented” → Move to → Monitoring.',expect:'Monitoring asks for the reason, next action, who is responsible and a reassessment date.'},
    {n:6,as:'demo-sn1',steps:'Same ticket → Move to → Resolved.',expect:'Refused until a clinical outcome is recorded.'},
    {n:7,as:'demo-sn1',steps:'Send a “Clinical outcome” → Move to → Resolved.',expect:'The ticket closes; the conversation shows every step in order.'},
    {n:8,as:'demo-sn1',steps:'Patients → Joseph Sample → Care plan → Compare with V1.',expect:'Removed lines in red, added lines in green.'},
    {n:9,as:'demo-sn1',steps:'Patients → George Mockup (on the ward) → Discharge… → “Does George need CommCare?” Yes → CommCare North → tick “Yes, I am sure” → Discharge and refer; then switch to CommCare → 🔔 → ＋ Open a ticket → 0000107D.',expect:'George is discharged and referred with no email: the 🔔 shows his new discharge referral, his discharge letter can be read, and his details now appear for CommCare.'},
    {n:10,as:'demo-chn',steps:'📂 Opened tickets → Maria Testcase’s draft (Other) → Edit the referral → answer the questions and add the two photographs (test pictures only) → Save and submit.',expect:'Submitted, or a clear list of what is still missing.'},
    {n:11,as:'demo-sn1',steps:'Send an Internal message on any ticket, then switch to CommCare and open the same ticket.',expect:'CommCare does not see the internal message.'},
    {n:12,as:'demo-chn',steps:'📂 Opened tickets → any ticket → ＋ Add a photograph → upload a test picture (never a patient photograph) with “Taken” set in the future.',expect:'Refused.'},
    {n:13,as:'demo-sn1',steps:'Open any ticket, then the Audit page.',expect:'The Audit page lists every action, with who did it, their role and when.'},
    {n:14,as:'',steps:'Use the prototype on a phone.',expect:'Everything is readable and nothing is cut off.'},
    {n:15,as:'demo-chn',steps:'＋ Open a ticket → 0000106D (Carmel Fictive) → Yes, open a ticket → tick “Sore skin” → under “Appliance” press Change, choose Two-piece, then One-piece, and watch photograph 2 → Save and submit without photographs.',expect:'Photograph 2 changes between the flange and the inspection window, each with a faint outline; the referral is kept as a draft and both photographs are listed as still missing.'},
    {n:16,as:'demo-chn',steps:'＋ Open a ticket → 0000106D → No.',expect:'Nothing is opened; the search box is empty and ready for another number.'},
    {n:17,as:'demo-chn',steps:'📂 Opened tickets → any open ticket → write a reply → 📷 Add photographs → a test picture (never a patient photograph) → Send; then switch to the Stoma Care Team and reply on the same ticket.',expect:'Each reply shows on its own side of the conversation in plain words, with its picture (tap it to see it large); both teams see both replies.'},
    {n:18,as:'demo-sn1',steps:'Tickets → Closed → the leakage ticket closed in scenario 7.',expect:'The referral form and the whole conversation can still be read; there is no reply box — it says the ticket is kept for reference (Move to → Reopened adds to it again).'},
    {n:19,as:'demo-chn',steps:'👥 Our patients → Carmel Fictive → ⏹ Stop the service… → “Independent with stoma care” → Stop the service; then switch to the Stoma Care Team.',expect:'Carmel leaves the CommCare list (her number no longer comes up for CommCare); the Stoma Care Team see “CommCare North stopped the service” under Needs you, press Noted, and can refer her again. Her open ticket has “Close this ticket…”, because CommCare can no longer act on it.'},
    {n:20,as:'demo-chn',steps:'👥 Our patients → Joseph Sample → 📄 Discharge letter; then switch to the Stoma Care Team and open the same card.',expect:'CommCare see one letter only, the latest, marked “Updated since the referral”. The Stoma Care Team also see “Earlier letters (1)”, and when they write an updated letter CommCare see that one instead.'},
    {n:21,as:'demo-chn',steps:'＋ Open a ticket → type 0000120D (nobody has it) → ＋ Add this patient → fill in the name, surname and address (made-up), choose the type of stoma → under “What colour is the stoma now?” choose “Aubergine” → Save draft; then switch to the Stoma Care Team → that ticket → Add to the register….',expect:'The same form opens with the ID card number, name, surname, address and type of stoma on top. Saving with one of them empty is refused and says which. The ticket opens as Escalated; the Stoma Care Team see “New patient to check”, and after they add the patient the ticket says “Patient checked” for both.'},
    {n:22,as:'demo-chn',steps:'＋ Open a ticket → type 0000104D → ＋ Add this patient → Paul, Example, a made-up address, Ileostomy → tick “Leaking” → Save draft; then switch to the Stoma Care Team → that ticket → Link to a patient on the register….',expect:'CommCare are not told that the team know the number. The Stoma Care Team see that this ID card is on the register (Paul Example, with CommCare South now); after Link the ticket is on his record and he is on CommCare North’s list.'},
    {n:23,as:'demo-chn',steps:'＋ Open a ticket → 0000103D (Maria Testcase, urostomy) → Yes, open a ticket → tick “Sore skin” → type a few words under “Description of problem” → Save and submit.',expect:'The form asks what the urine looks like, never the consistency of stool. It is not submitted: the description must have at least 50 characters, and the count under the box shows how many are there.'},
    {n:24,as:'demo-chn',steps:'＋ Open a ticket → 0000110D (Nina Twostomas) → Yes, open a ticket → tick both stomas → for the End Colostomy: “Healthy”, “Type 4”, “About the same”, tick “Leaking” → press Open beside Urostomy → “Dusky”, “Cloudy”, “About the same” → Save draft.',expect:'The form says that Nina has 2 stomas and shows where each one is. Each one has its own questions: the stool chart for the colostomy, the urine chart for the urostomy. Two tickets are saved, one for each stoma, and each says which stoma it is about and shows the other.'},
    {n:25,as:'demo-chn',steps:'＋ Open a ticket → 0000102D (Joseph Sample, ileostomy) → Yes, open a ticket → colour “Healthy” → Type 6 → “About the same” → tick “Sore skin” → “Red, but not broken” → under “Check these first”: “No, too wide”, stoma belt “No”, 1/3 full “Yes”, gas “No” → ✓ Fixed — no ticket needed; then switch to the Stoma Care Team.',expect:'The form asks if the hole is being cut too wide, and says that a stoma belt is on file for Joseph and to put it on. No description or photograph is asked for. The Stoma Care Team get nothing under Needs you; the record is under Tickets → Closed as “Fixed by CommCare”, with what was wrong.'},
    {n:26,as:'demo-chn',steps:'After scenario 25: open a ticket for Joseph Sample again, with the same answers.',expect:'The form says that it was put right before and is back, so this time the ticket is sent; the Fixed button is not offered.'},
    {n:27,as:'demo-chn',steps:'＋ Open a ticket → 0000102D (Joseph Sample) → Yes, open a ticket → read “Appliance” → Change → under “Add what you found” choose “Salts NDS13” → colour “Healthy”, Type 6, “About the same” → tick “Other” → Save draft; then switch to the Stoma Care Team and open the ticket.',expect:'The form says which bag and accessory are on file, and that a stoma belt is on file. When Salts NDS13 is added, the two-piece bag is no longer ticked, One-piece is chosen and photograph 2 becomes the inspection window. The ticket says which appliance is on and which is on file, marked ⚠; the Patient Registry stays as it was.'},
    {n:28,as:'demo-chn',steps:'＋ Open a ticket → 0000101D (Anna Demo) → Yes, open a ticket → colour “Dusky” → Type 4 → “About the same” → tick “Leaking” → under “Check these first”: “No, too tight”, “The patient has no belt”, 1/3 full “Yes”, gas “No” → ✓ Fixed — no ticket needed.',expect:'“Dusky” is written down but is not urgent, and needs no ticket by itself. The form asks if the hole is being cut too tight, and says to leave a gap of 1 to 2 mm all round. The record under Tickets → Closed says that the hole was cut too tight.'},
    {n:29,as:'demo-chn',steps:'＋ Open a ticket → 0000111D (Leo Threestomas) → Yes, open a ticket → tick “Urostomy” → choose where it is → untick it → tick “Mucus Fistula”.',expect:'The form says that Leo has 3 stomas. Where the urostomy is, is not on file, so the form asks. For the mucus fistula “Only mucus” comes first under “Stoma output”, and is normal.'},
    {n:30,as:'demo-chn',steps:'＋ Open a ticket → type 0000121D (nobody has it) → ＋ Add this patient → a made-up name, surname and address → tick “Colostomy” and “Urostomy” → under “Which one has a problem?” tick “Urostomy” → choose where it is → “Healthy”, “Cloudy”, “About the same” → Save draft.',expect:'The form says that this patient has 2 stomas. Only the questions about the urostomy open, with the urine chart. The ticket says that it is about stoma 2 of 2, and where that is.'}
  ];
  // Saved demo records from an older shape are replaced by a fresh set (fictional data only).
  const VERSION=6;
  return {USERS,VIEWS,SERVICES,TEST_SCRIPT,VERSION,build,demoImage};
});
