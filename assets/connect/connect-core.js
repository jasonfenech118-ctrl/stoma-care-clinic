/* ─────────────────────────────────────────────────────────────────────────
   Stoma Care Connect — workflow engine (Phase 1 prototype).
   Pure logic, no page or network access, so it runs in the browser and under
   node for the unit tests. FICTIONAL DATA ONLY: nothing here reads or writes the
   live Stoma Roster database.

   What it owns:
   - who may see what (role + patient-level filtering; internal content is
     removed before a CommCare view is built, not merely hidden);
   - the nine episode statuses and which transitions each role may make, with
     the fields every status change must carry;
   - duplicate prevention (one open episode per patient per clinical problem);
   - the closed loop: advice issued ≠ acknowledged ≠ implemented ≠ outcome
     confirmed, and only a confirmed outcome can resolve an episode;
   - the referral form: version 2 (plain words, two photographs every time) for
     new tickets, the version 1 rules kept for older ones;
   - the four checks before a ticket is sent (cut hole, stoma belt, 1/3 full, gas), what
     to say when one is not right, and the easy problem CommCare put right themselves;
   - a patient CommCare could not find: the details they type on top of the form,
     and the Stoma Care Team's check of who it is;
   - the proposed GREEN / AMBER / RED decision support (subject to governance);
   - care-plan versions with comparison and acknowledgement;
   - an append-only audit trail of every action.
   ───────────────────────────────────────────────────────────────────────── */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.ConnectCore=api;
})(typeof self!=='undefined'?self:this,function(){
  'use strict';

  /* ── Roles ─────────────────────────────────────────────────────────── */
  const ROLES={
    stoma_admin:{label:'Stoma Care Administrator',side:'stoma',canAct:true},
    stoma_nurse:{label:'Stoma Care Specialist Nurse',side:'stoma',canAct:true},
    cc_charge:{label:'CommCare Charge Nurse',side:'commcare',canAct:true,charge:true},
    cc_nurse:{label:'Authorised CommCare Nurse',side:'commcare',canAct:true},
    auditor:{label:'Read-only auditor',side:'audit',canAct:false}
  };
  const side=u=>(ROLES[u&&u.role]||{}).side||'';
  const isStoma=u=>side(u)==='stoma';
  const isCommCare=u=>side(u)==='commcare';
  const isAuditor=u=>side(u)==='audit';

  /* ── Statuses ──────────────────────────────────────────────────────── */
  const STATUSES={
    draft:{label:'Draft',icon:'⚪',tone:'grey',meaning:'Referral being prepared.'},
    submitted:{label:'Submitted',icon:'🔵',tone:'blue',meaning:'Referral submitted and awaiting specialist review.'},
    under_review:{label:'Under review',icon:'🟣',tone:'purple',meaning:'Stoma Care Team assessing the clinical issue.'},
    awaiting_info:{label:'Awaiting information',icon:'🟠',tone:'orange',meaning:'Additional clinical information or photographs requested.'},
    advice_issued:{label:'Advice issued',icon:'🟡',tone:'yellow',meaning:'Specialist instructions provided and awaiting implementation.'},
    monitoring:{label:'Monitoring',icon:'🟢',tone:'green',meaning:'Intervention undertaken and clinical outcome being monitored.'},
    resolved:{label:'Resolved',icon:'✅',tone:'done',meaning:'Clinical outcome confirmed and ticket closed.'},
    escalated:{label:'Escalated',icon:'🔴',tone:'red',meaning:'Further specialist or medical intervention required.'},
    reopened:{label:'Reopened',icon:'🔄',tone:'pink',meaning:'A previously resolved clinical issue has returned.'}
  };
  const OPEN=s=>s!=='resolved';
  /* Who may move an episode from one status to the next. 'stoma' / 'commcare' /
     'charge' (CommCare charge nurse only; or a CommCare email a Stoma Care nurse records). */
  const TRANSITIONS={
    draft:{submitted:['charge'],escalated:['commcare','stoma']},
    submitted:{under_review:['stoma'],awaiting_info:['stoma'],escalated:['stoma','commcare']},
    under_review:{awaiting_info:['stoma'],advice_issued:['stoma'],escalated:['stoma','commcare']},
    awaiting_info:{submitted:['commcare'],under_review:['stoma'],escalated:['stoma','commcare']},
    advice_issued:{monitoring:['commcare','stoma'],awaiting_info:['stoma'],escalated:['stoma','commcare']},
    monitoring:{resolved:['stoma'],advice_issued:['stoma'],escalated:['stoma','commcare']},
    escalated:{under_review:['stoma'],advice_issued:['stoma'],monitoring:['stoma']},
    resolved:{reopened:['stoma','commcare']},
    reopened:{under_review:['stoma'],advice_issued:['stoma'],escalated:['stoma','commcare']}
  };
  function mayTransition(user,from,to){
    if(!user||!(ROLES[user.role]||{}).canAct)return false;
    const who=(TRANSITIONS[from]||{})[to];if(!who)return false;
    return who.some(w=>w==='stoma'?isStoma(user):w==='commcare'?isCommCare(user):w==='charge'?user.role==='cc_charge'||!!user.relayedBy:false);
  }
  function allowedTransitions(user,ep){
    if(!ep||ep.fixed)return [];      // put right by CommCare: if it is back, a new ticket is opened
    return Object.keys(TRANSITIONS[ep.status]||{}).filter(to=>mayTransition(user,ep.status,to));
  }

  /* ── Clinical categories and the information each asks for ─────────── */
  const F={
    identified:'Date and time the problem was identified',latest:'Date and time of the latest assessment',
    duration:'Duration of the problem',trend:'Improving, stable or deteriorating',appearance:'Stoma appearance',
    colour:'Stoma colour',measure:'Stoma measurements (mm)',skin:'Peristomal skin condition',output:'Stoma output and consistency',
    pain:'Pain or discomfort',symptoms:'Associated symptoms',observations:'Relevant clinical observations',
    appliance:'Current appliance',code:'Appliance product code',system:'One-piece or two-piece system',flange:'Flat or convex flange',
    aperture:'Current flange aperture (mm)',changes:'Frequency of appliance changes',leaks:'Frequency of leakage',
    accessories:'Accessories currently used',tried:'Interventions already attempted',triedOutcome:'Outcome of previous interventions',
    ask:'Specific specialist assistance requested'
  };
  /* Photograph types, in plain words (CommCare nurses read them too). window, flange
     and extra came with the version 2 form; aperture and insitu stay for older tickets. */
  const P={nobag:'Stoma with the bag off',skin:'Close-up of the skin around the stoma',aperture:'Cut flange aperture',
    underside:'Back of the removed bag or flange',insitu:'Appliance in place',abdomen:'Tummy from the side (bulge or contours)',
    window:'New one-piece bag on — cut hole seen through the window',flange:'New two-piece flange on (bag off) — cut hole around the stoma',
    extra:'Other photograph'};
  const BASE=['identified','latest','trend','tried','triedOutcome','ask'];
  const APPL=['appliance','code','system','flange','aperture','changes','accessories'];
  /* label = clinical name; plain + hint = the words on the version 2 form (only the
     eight problems a community nurse can tick have them). fields / photos are the
     version 1 rules, kept for tickets saved before the version 2 form. */
  const CATEGORIES={
    leakage:{label:'Appliance leakage',plain:'Leaking',hint:'The bag leaks, or will not stay stuck on',fields:BASE.concat(APPL,['leaks','skin','output','measure']),photos:['nobag','skin','aperture','underside','insitu']},
    skin:{label:'Peristomal skin deterioration',plain:'Sore skin',hint:'Red, broken, weepy or itchy skin around the stoma',fields:BASE.concat(['duration','skin','pain','appliance','code','aperture','accessories']),photos:['nobag','skin','underside']},
    colour:{label:'Stoma colour changes',plain:'Colour change',hint:'The stoma looks aubergine or very pale',fields:BASE.concat(['colour','appearance','pain','symptoms','observations']),photos:['nobag']},
    bulge:{label:'Bulge or swelling around the stoma',plain:'Bulge or swelling',hint:'A lump or swelling around the stoma',fields:BASE.concat(['appearance','pain','symptoms','appliance','flange']),photos:['nobag','abdomen']},
    shape:{label:'Change in stoma size or shape',plain:'Size or shape change',hint:'Longer, sunk in, bigger or smaller than before',fields:BASE.concat(['appearance','measure','appliance','flange','aperture']),photos:['nobag','abdomen']},
    bleeding:{label:'Stoma bleeding',plain:'Bleeding',hint:'From the stoma or the skin around it',fields:BASE.concat(['duration','appearance','observations','symptoms']),photos:['nobag']},
    output:{label:'Stoma output concerns',plain:'Output change',hint:'Much more or less than usual, watery, or nothing',fields:BASE.concat(['output','duration','symptoms','observations']),photos:[]},
    retraction:{label:'Retraction',fields:BASE.concat(['appearance','measure','appliance','flange','aperture','leaks']),photos:['nobag','abdomen']},
    prolapse:{label:'Prolapse',fields:BASE.concat(['appearance','colour','measure','pain','symptoms']),photos:['nobag','abdomen']},
    hernia:{label:'Parastomal hernia',fields:BASE.concat(['appearance','pain','symptoms','appliance','flange']),photos:['abdomen','insitu']},
    mcs:{label:'Mucocutaneous separation',fields:BASE.concat(['appearance','skin','measure','pain']),photos:['nobag','skin']},
    application:{label:'Appliance application difficulties',fields:BASE.concat(APPL),photos:['aperture','insitu']},
    education:{label:'Patient education',fields:['latest','ask'],photos:[]},
    independence:{label:'Patient independence',fields:['latest','ask'],photos:[]},
    careplan:{label:'Care plan clarification',fields:['ask'],photos:[]},
    review:{label:'Appliance review',fields:BASE.concat(APPL),photos:['insitu']},
    other:{label:'Other clinical concerns',plain:'Other',hint:'Describe it in your own words',fields:BASE.concat(['observations']),photos:[]}
  };

  /* ── Proposed decision support (subject to clinical governance) ─────── */
  const RED_FLAGS={
    ischaemia:'Suspected ischaemia or necrosis (aubergine or darker stoma)',
    bleeding:'Significant bleeding',
    obstruction:'Suspected obstruction (no output with pain, distension or vomiting)',
    dehydration:'Severe dehydration (high output with dizziness, low urine output)',
    prolapse:'Acute concerning prolapse (swollen, dusky or not reducing)',
    deterioration:'Significant clinical deterioration'
  };
  const AMBER_FLAGS={
    repeatLeak:'Repeated leakage',earlySkin:'Early peristomal skin deterioration',seal:'Difficulty maintaining an adequate seal',
    unclear:'Uncertainty regarding care instructions',inconsistent:'Inconsistent nursing interventions',supervision:'Needs additional clinical supervision'
  };
  function escalationLevel(flags){
    const f=flags||{};
    if(Object.keys(RED_FLAGS).some(k=>f[k]))return 'red';
    if(Object.keys(AMBER_FLAGS).some(k=>f[k]))return 'amber';
    return 'green';
  }
  const LEVELS={
    green:{label:'GREEN — community nursing management',priority:'routine'},
    amber:{label:'AMBER — CommCare clinical review',priority:'soon'},
    red:{label:'RED — specialist or urgent medical escalation',priority:'urgent'}
  };

  /* ── Pre-referral checklist ────────────────────────────────────────── */
  const CHECKLIST={
    assessed:'The patient has been assessed',careplan:'The current care plan has been reviewed',
    appliance:'The prescribed appliance has been verified',measured:'Relevant stoma measurements have been taken',
    aperture:'The flange aperture has been assessed',skin:'The peristomal skin has been assessed',
    tried:'Appropriate nursing interventions have been attempted',documented:'The outcome has been documented',
    reason:'The reason for specialist referral has been established'
  };
  /* Each unticked item needs a documented clinical reason. A RED episode is never
     held back by the checklist, the form or missing photographs. */
  function checklistProblems(check,level){
    if(level==='red')return [];
    const c=check||{};
    return Object.keys(CHECKLIST).filter(k=>!(c[k]===true||(c[k]&&typeof c[k]==='object'&&String(c[k].exception||'').trim().length>=5)))
      .map(k=>CHECKLIST[k]);
  }
  function missingFields(category,answers,level){
    if(level==='red')return [];
    const cat=CATEGORIES[category];if(!cat)return ['Clinical issue category'];
    const a=answers||{};
    return cat.fields.filter(k=>!String(a[k]==null?'':a[k]).trim()).map(k=>F[k]);
  }
  function missingPhotos(category,photos,level){
    if(level==='red')return [];
    const cat=CATEGORIES[category];if(!cat)return [];
    const have=new Set((photos||[]).map(p=>p.category));
    return cat.photos.filter(k=>!have.has(k)).map(k=>P[k]);
  }

  /* ── Referral form, version 2 (20 Dec 2026) ───────────────────────────
     For community nurses who rarely see a stoma. They tick what they see in plain
     words, answer a few short questions (when it started, the output, leaks and how
     often, one-piece or two-piece bag) and always send two photographs: the stoma
     with the bag off, and the newly fitted appliance showing the cut hole — through
     the inspection window of a one-piece bag, or the two-piece flange on its own.
     No checklist. A ticket saved before this keeps the version 1 rules above.
     Stored as ep.form = 2; answers.problems lists every ticked problem.
     Since 24 Dec 2026 every ticket has a stoma assessment: the colour of the stoma and the
     output (effluent), chosen from a chart (stool types 1 to 7, or the urine of a urostomy).
     A colour change or an output change follows from it (ASSESSED) and is not ticked. The
     form also says which appliance is on file (THE APPLIANCE) and four checks come before
     the description (CHECKS). */
  const FORM_PROBLEMS=['leakage','skin','colour','bulge','shape','bleeding','output','other'];
  const FORM_TICKS=['leakage','skin','bleeding','bulge','shape','other'];   // the ones the nurse ticks
  // Most serious first. It only decides which problem a ticket is filed under
  // (lists, filters and the one-open-ticket-per-problem rule).
  const PROBLEM_ORDER=['colour','bleeding','bulge','shape','output','skin','leakage','other'];
  // A ticket raised with only a red sign is filed under the matching problem.
  const RED_TO_PROBLEM={ischaemia:'colour',bleeding:'bleeding',obstruction:'output',dehydration:'output',prolapse:'shape',deterioration:'other'};
  // The nurse ticks these; repeated leakage and sore skin follow from the answers.
  const PLAIN_AMBER={seal:'It is hard to get the bag to stick',unclear:'I am not sure what the care plan says to do',
    inconsistent:'Nurses are doing it in different ways',supervision:'I need someone to show me'};
  /* label = the question; short = how it is named in the "still missing" list;
     sum = its name in the referral summary other people read. */
  const Q={
    problems:{label:'What has been noticed?',short:'What has been noticed',sum:'What was noticed',type:'multi'},
    noticed:{label:'When was it noticed?',short:'When it was noticed',sum:'Noticed on',type:'date'},
    // Not asked since 23 Dec 2026; kept so that older tickets still read in words.
    trend:{label:'Since then, is it…',short:'Better, same or worse',sum:'Since then',type:'choice',optional:true,
      options:{better:'Getting better',same:'About the same',worse:'Getting worse'}},
    stoma:{label:'Which stoma has the problem?',short:'Which stoma has the problem',sum:'Which stoma',type:'text'},
    // Right and left are the patient's own. A place on file in other words is kept as it is written there.
    where:{label:'Where is this stoma?',short:'Where the stoma is',sum:'Where it is',type:'choice',
      options:{right:'Patient’s right side',left:'Patient’s left side',middle:'Middle of the tummy'}},
    colourNow:{label:'What colour is the stoma now?',short:'The colour of the stoma now',sum:'Colour now',type:'choice',
      options:{healthy:'Healthy',dusky:'Dusky',black:'Aubergine',pale:'Very pale',other:'Another colour'},words:{healthy:'Pink or red, and moist',black:'Or darker'},
      old:{dark:'Dark red',purple:'Purple or dusky'}},   // the choices until 24 Dec 2026: older tickets still read as they were sent
    bleedAmount:{label:'How much is it bleeding?',short:'How much it is bleeding',sum:'Bleeding',type:'choice',
      options:{spots:'A few spots when cleaning',more:'More than spots, but it stops',heavy:'Heavy, or it does not stop'}},
    skinLook:{label:'How does the skin look?',short:'How the skin looks',sum:'Skin',type:'choice',
      options:{red:'Red, but not broken',broken:'Broken, weepy or bleeding'}},
    describe:{label:'Description of problem',short:'Description of problem',sum:'Description of problem',type:'text',min:50},
    outputType:{label:'What is the consistency of the output?',short:'The consistency of the output',sum:'Output',type:'choice',
      // Types 1 to 7 are those of the Bristol stool chart, in our own words and drawings.
      options:{mucus:'Only mucus',t1:'Type 1',t2:'Type 2',t3:'Type 3',t4:'Type 4',t5:'Type 5',t6:'Type 6',t7:'Type 7',gas:'Only gas',none:'Nothing',urine:'Urine (urostomy)'},
      words:{mucus:'Normal for a mucus fistula',t1:'Small hard balls',t2:'Hard and lumpy',t3:'Firm, with cracks',t4:'Soft and smooth',t5:'Soft pieces',t6:'Loose, like porridge',t7:'Watery, like water'},
      // The answers before the chart (24 Dec 2026): older tickets still read in words.
      old:{watery:'Watery, like water',loose:'Loose, like porridge',thick:'Thick, like toothpaste',formed:'Formed, soft stool'}},
    urineLook:{label:'What does the urine look like?',short:'What the urine looks like',sum:'Urine',type:'choice',
      options:{clear:'Clear',pale:'Pale yellow',dark:'Dark yellow',brown:'Orange or brown',cloudy:'Cloudy',mucus:'With mucus (white threads)',blood:'Pink or red (blood)',other:'Another colour',none:'No urine'}},
    outputAmount:{label:'Compared with usual, the amount is…',short:'The amount compared with usual',sum:'Amount',type:'choice',
      options:{more:'More than usual',same:'About the same',less:'Less than usual'}},
    outputTimes:{label:'How many times a day is the bag emptied or changed?',short:'Times emptied or changed a day',sum:'Emptied or changed a day',type:'number',optional:true},
    leaking:{label:'Has the bag leaked?',short:'Whether the bag has leaked',sum:'Leaks',type:'choice',options:{yes:'Yes',no:'No'}},
    leakFreq:{label:'How often does it leak?',short:'How often it leaks',sum:'How often it leaks',type:'choice',
      options:{every:'Every bag, each time',daily:'About once a day',weekly:'A few times a week',once:'It happened once'}},
    // The four checks (CHECKS below).
    opening:{label:'Does the cut hole (aperture) fit the stoma?',short:'Whether the cut hole fits the stoma',sum:'Cut hole fits the stoma',type:'choice',
      options:{right:'Yes',wide:'No, too wide',tight:'No, too tight'},
      words:{right:'A gap of 1 to 2 mm all round',wide:'More than 2 mm of skin shows',tight:'It touches or presses on the stoma'},
      old:{fits:'Yes, no skin shows'}},   // builds 1117 and 1118: it could have been right or too tight
    belt:{label:'Is the stoma belt on?',short:'Whether the stoma belt is on',sum:'Stoma belt on',type:'choice',
      options:{yes:'Yes',no:'No',none:'The patient has no belt'}},
    third:{label:'Is the bag emptied (or changed) when it is 1/3 full?',short:'Whether the bag is emptied when it is 1/3 full',sum:'Emptied when 1/3 full',type:'choice',
      options:{yes:'Yes',no:'No, it gets fuller'}},
    gas:{label:'Was the bag full of gas?',short:'Whether the bag was full of gas',sum:'Bag full of gas',type:'choice',
      options:{no:'No',yes:'Yes'}},
    wear:{label:'How long does a bag usually stay on?',short:'How long a bag stays on',sum:'A bag stays on',type:'choice',optional:true,
      options:{hours:'Less than a day',day:'About a day',days:'2–3 days',long:'4 days or more'}},
    // What is on, and what was on file when the form was filled in (THE APPLIANCE below). Names, with "; " between them.
    appliance:{label:'What is on now?',short:'The appliance that is on',sum:'Appliance that is on',type:'text',optional:true},
    applianceFile:{label:'Appliance on file',short:'The appliance on file',sum:'Appliance on file',type:'text',optional:true},
    system:{label:'Which kind of bag is on?',short:'One-piece or two-piece bag',sum:'Bag',type:'choice',
      options:{one:'One-piece',two:'Two-piece'}},
    tried:{label:'What has been tried so far?',short:'What has been tried',sum:'Tried so far',type:'text',optional:true},
    ask:{label:'What would you like from the Stoma Care Team?',short:'What you need from us',sum:'Asks for',type:'text',optional:true}
  };
  /* The order a ticket is read in: the problem in the nurse's own words, then as the form goes. */
  const FORM_ORDER=['stoma','where','problems','noticed','trend','describe','appliance','system','colourNow','outputType','urineLook','outputAmount','outputTimes','leaking','leakFreq','skinLook','bleedAmount',
    'opening','belt','third','gas','wear','tried','ask'];
  const filled=v=>String(v==null?'':v).trim()!=='';
  /* How much of the description counts: spaces at the ends or repeated do not. */
  const describeLength=v=>String(v==null?'':v).replace(/\s+/g,' ').trim().length;
  /* A patient with more than one stoma (24 Dec 2026): the form says how many there are and where
     each one is, and the nurse ticks each stoma that has a problem. Every one of them gets an
     assessment, output, findings, checks, description and photographs of its own, and is saved
     as a ticket of its own (saveForm), so that each problem is followed until it is solved.
     stomaChoices names them by type, with the operation date when two are of the same type; []
     when there is one. The last choice is on tickets from before that day only: stomaNames
     leaves it out. */
  const MORE_STOMAS='More than one, or not sure';
  function stomaChoices(p){
    const l=((p&&p.stomas)||[]).filter(x=>filled(x.type));if(l.length<2)return [];
    const seen={},day=x=>{const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(x.formed||'');return m?' (operation '+(+m[3])+' '+MONTHS[+m[2]-1]+' '+m[1]+')':'';};
    return l.map(x=>{const t=String(x.type).trim();let n=l.filter(y=>String(y.type).trim()===t).length>1?t+day(x):t;
      seen[n]=(seen[n]||0)+1;if(seen[n]>1)n+=' — '+seen[n];return n;}).concat(MORE_STOMAS);
  }
  const stomaNames=p=>stomaChoices(p).slice(0,-1);
  const stomaAt=(p,chosen)=>{const i=filled(chosen)?stomaChoices(p).indexOf(String(chosen)):-1;return i<0?null:((p&&p.stomas)||[]).filter(x=>filled(x.type))[i]||null;};
  /* Where a stoma is. The Patient Registry keeps RIF, LIF or Other (older records: free text):
     'right', 'left' or 'middle', else the words on file; '' when it is not on file, so the form asks. */
  function placeOf(v){
    const t=String(v==null?'':v).trim(),r=/\b(rif|ruq|rlq|right)\b/i.test(t),l=/\b(lif|luq|llq|left)\b/i.test(t);
    return !t||/^other$/i.test(t)?'':r!==l?(r?'right':'left'):!r&&/umbil|midline|middle/i.test(t)?'middle':t;
  }
  const placeOnFile=(p,chosen)=>placeOf((stomaAt(p,chosen)||{}).location);
  const MUCUS=t=>/muc\w*\s*fist/i.test(String(t||''));
  /* What comes out: 'urine' (urostomy), 'mucus' (mucus fistula), 'stool', or '' when it is not
     known or there are both. With the stoma chosen, only that one counts. */
  function outputKind(p,chosen){
    const all=((p&&p.stomas)||[]).map(x=>String(x.type||'')),of=list=>{const t=list.join(' '),u=/uro|urin|conduit/i.test(t),b=/colo|ileos|jejun|caec|cec/i.test(t);
      return u&&!b?'urine':b&&!u?'stool':'';};
    const i=filled(chosen)?stomaChoices(p).indexOf(String(chosen)):-1,one=i>=0&&i<all.length?[all[i]]:all;
    return one.length&&one.every(MUCUS)?'mucus':of(one)||of(all);
  }
  const dayKey=ms=>{const d=new Date(ms);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
  /* Every ticked problem, most serious first. */
  function problemsOf(d){
    const a=(d&&d.answers)||{},list=String(a.problems||'').split(',').map(s=>s.trim());
    if(!filled(a.problems)&&d&&d.category)list.push(d.category);
    return PROBLEM_ORDER.filter(k=>list.includes(k));
  }
  const mainProblem=list=>PROBLEM_ORDER.find(k=>(list||[]).includes(k))||'';
  /* ASSESSED: what the stoma assessment and the output say by themselves. A stoma that is
     aubergine, very pale or another colour is a colour change; a dusky one is not (Jason, 24
     Dec 2026: it is written on the ticket, but is no problem by itself). The output has changed
     when it is more or less than usual, watery (unless that is usual), only gas or nothing, or
     when the urine does not look right. Nothing, or only mucus, is normal for a mucus fistula. */
  const COLOUR_OK=/^(healthy|dusky)$/,URINE_OK=/^(clear|pale|dark|mucus)$/,NO_OUTPUT=/^(none|gas)$/;
  const quiet=x=>x.outputType==='mucus'||(x.outputType==='none'&&MUCUS(x.stoma));
  function assessed(a){
    const x=a||{},out=[];
    if(filled(x.colourNow)&&!COLOUR_OK.test(x.colourNow))out.push('colour');
    if((NO_OUTPUT.test(x.outputType||'')&&!quiet(x))||/^(more|less)$/.test(x.outputAmount||'')||(/^(t7|watery)$/.test(x.outputType||'')&&x.outputAmount!=='same')||
      (x.outputType==='urine'&&filled(x.urineLook)&&!URINE_OK.test(x.urineLook)))out.push('output');
    return out;
  }
  /* The amount is asked unless nothing (or only gas, or only mucus) is coming out. */
  const asksAmount=a=>!/^(none|gas|mucus)$/.test((a||{}).outputType||'')&&!((a||{}).outputType==='urine'&&a.urineLook==='none');
  /* What the nurse ticked and assessed → what the ticket stores: the main problem (or,
     with only a red sign, the matching problem, so RED is never held up), answers that no
     longer apply dropped, and the red and amber signs that follow from the answers
     (proposed decision support, subject to governance). A change of output found beside
     another problem is listed too, but the ticket is filed under that other problem. */
  function prepareForm(input){
    const src=(input&&input.answers)||{},a={},flags={},f=(input&&input.flags)||{};
    Object.keys(src).forEach(k=>{if(filled(src[k]))a[k]=String(src[k]).trim();});
    Object.keys(RED_FLAGS).concat(Object.keys(PLAIN_AMBER)).forEach(k=>{if(f[k])flags[k]=true;});
    const ticked=problemsOf({answers:a,category:input&&input.category}).filter(k=>k!=='colour'||!COLOUR_OK.test(a.colourNow||'')),found=assessed(a);
    let probs=PROBLEM_ORDER.filter(k=>ticked.includes(k)||found.includes(k));
    if(!probs.length){const r=Object.keys(RED_FLAGS).find(k=>flags[k]);if(r)probs=[RED_TO_PROBLEM[r]];}
    if(probs.length)a.problems=probs.join(',');else delete a.problems;
    if(probs.includes('leakage'))a.leaking='yes';
    if(a.leaking!=='yes')delete a.leakFreq;
    if(a.outputType!=='urine')delete a.urineLook;
    if(!asksAmount(a))delete a.outputAmount;
    if(!probs.includes('bleeding'))delete a.bleedAmount;
    if(!probs.includes('skin'))delete a.skinLook;
    if(NO_GAS.test(a.outputType||''))delete a.gas;
    // The form has no “Is it urgent?” part (23 Dec 2026): these two answers say so (black = Aubergine;
    // purple = “Purple or dusky”, on tickets from before 24 Dec 2026, which keep their level).
    if(/^(purple|black)$/.test(a.colourNow||''))flags.ischaemia=true;
    if(a.bleedAmount==='heavy')flags.bleeding=true;
    if(a.leaking==='yes'&&a.leakFreq&&a.leakFreq!=='once')flags.repeatLeak=true;
    if(probs.includes('skin'))flags.earlySkin=true;
    return {category:mainProblem(probs.filter(k=>k!=='output'||ticked.includes(k)))||mainProblem(probs),answers:a,flags};
  }
  const has=(o,k)=>!!o&&Object.prototype.hasOwnProperty.call(o,k);
  /* What a version 2 referral still needs before it is submitted (never for RED). The four
     checks (ep.checks), the assessment on every ticket (ep.checks 2) and where the stoma is (ep.checks
     3, a patient with more than one) are asked on the form itself and on a ticket made with them, so
     an older ticket is not judged by them. */
  function formMissing(d,level,nowMs){
    if(level==='red')return [];
    const a=(d&&d.answers)||{},probs=problemsOf(d),out=[];
    const ok=k=>{if(!filled(a[k]))return false;const v=String(a[k]).trim(),q=Q[k];
      if(q.options)return has(q.options,v)||has(q.old,v);
      if(q.type==='date')return /^\d{4}-\d{2}-\d{2}$/.test(v);
      return true;};
    // Only a patient with more than one stoma is asked which (stomaChoices is kept on the ticket).
    const many=(d&&d.stomaChoices||[]).length>0;
    if(many&&!d.stomaChoices.includes(a.stoma))out.push(Q.stoma.short);
    const checks=!!d&&(!d.ref||!!d.checks),always=!!d&&(!d.ref||d.checks>=2);
    if(many&&(!d.ref||d.checks>=3)&&!filled(a.where))out.push(Q.where.short);
    if((always||probs.includes('colour'))&&!ok('colourNow'))out.push(Q.colourNow.short);
    if(!probs.length)out.push(Q.problems.short);
    if(probs.includes('bleeding')&&!ok('bleedAmount'))out.push(Q.bleedAmount.short);
    if(checks&&probs.includes('skin')&&!ok('skinLook'))out.push(Q.skinLook.short);
    if(!ok('outputType'))out.push(Q.outputType.short);
    else if(a.outputType==='urine'&&!ok('urineLook'))out.push(Q.urineLook.short);
    else if(always&&asksAmount(a)&&!ok('outputAmount'))out.push(Q.outputAmount.short);
    const leaking=a.leaking==='yes'||probs.includes('leakage');
    if(!leaking&&!ok('leaking'))out.push(Q.leaking.short);
    if(leaking&&!ok('leakFreq'))out.push(Q.leakFreq.short);
    if(checks)checksFor(a).forEach(k=>{if(!ok(k))out.push(Q[k].short);});
    // Always required, and long enough to say something: the home-care nurse passes on what was seen.
    const len=describeLength(a.describe),min=Q.describe.min;
    if(len<min)out.push(Q.describe.short+' — at least '+min+' characters'+(len?' ('+len+' so far)':''));
    if(!ok('noticed'))out.push(Q.noticed.short);
    else if(nowMs&&String(a.noticed)>dayKey(nowMs))out.push(Q.noticed.short+' — the date cannot be in the future');
    if(!ok('system'))out.push(Q.system.short);
    return out;
  }

  /* ── Check these first (24 Dec 2026) ───────────────────────────────────
     Four things that often cause a leak or sore skin, asked on every ticket: does the
     cut hole fit, is the stoma belt on, is the bag emptied when it is 1/3 full, was it
     full of gas (gas is output too). When an answer is not right the form says what to
     do, in the words of the clinic's own care plan where it has them. If that is all
     there is — a leak or red skin — CommCare put it right and close it themselves:
     kept on record, nothing sent. Decision support: the nurse decides. */
  const CHECKS=['opening','belt','third','gas'];
  const NO_GAS=/^(urine|gas|mucus)$/;                       // a urostomy or a mucus fistula; “Only gas” has said it already
  const checksFor=a=>CHECKS.filter(k=>k!=='gas'||!NO_GAS.test((a||{}).outputType||''));
  /* The appliances on file: Connect's own list, or the newest entry per stoma in the
     Patient Registry (p.onFile, read by connect-live.js). With the stoma chosen, that one. */
  function onFileOf(p,chosen){
    const all=stomaChoices(p),n=filled(chosen)?all.indexOf(String(chosen)):-1,i=n>=0&&n<all.length-1?n:-1;
    const own=((p&&p.appliances)||[]).filter(x=>i<0||x.i==null||x.i===i).map(x=>String(x.name||'').trim()).filter(Boolean);
    let reg=(p&&p.onFile)||[];
    if(i>=0)reg=reg.filter(x=>x.i===i||x.i<0);   // i -1: which stoma was not recorded
    return {own,reg};
  }
  const BELT=t=>/\bbelts?\b/i.test(t)&&!/\bno (?:stoma )?belt/i.test(t);
  /* Is a stoma belt on file? {on: its date, or ''} — or null. */
  function beltOnFile(p,chosen){
    const f=onFileOf(p,chosen);
    if(f.own.some(BELT))return {on:''};
    const r=f.reg.find(x=>(x.extras||[]).concat(x.bags||[]).some(BELT));if(r)return {on:r.on||''};
    const cp=currentPlan(p);
    return cp&&Object.values(cp.sections||{}).some(BELT)?{on:''}:null;
  }
  /* One-piece ('one') or two-piece ('two'), from what is on file; '' when it does not say. */
  function systemOnFile(p,chosen){
    const f=onFileOf(p,chosen);
    for(const n of f.own){if(/\b(2|two)[\s-]*piece\b|flange/i.test(n))return 'two';if(/\b(1|one)[\s-]*piece\b/i.test(n))return 'one';}
    const kinds=[...new Set(f.reg.map(x=>x.system).filter(Boolean))];
    return kinds.length===1?kinds[0]:'';
  }
  /* ── THE APPLIANCE (24 Dec 2026) ───────────────────────────────────────
     The form says which bag, accessories and stoma belt are on file for the patient. When
     the nurse finds something else on, they change it there: from the clinic's own list or
     by typing the name. The ticket keeps both, what is on (answers.appliance) and what was
     on file then (answers.applianceFile), and marks a difference. Nothing is changed in the
     Patient Registry: the Stoma Care Team do that.
     The list is that of the Patient Registry (APPLIANCE_CATALOGUE and ACCESSORIES in
     index.html; a test keeps the two the same). The belt is asked in the four checks. */
  const APPLIANCE_LIST={
    one:['Salts XND 1338','Salts XND1352','Salts XND1325','Salts XNL1352','Salts NDAL13','Salts NAL1390','Salts NDS13','Hollister 29500','Welland 201148','Welland MHCS513','Welland XFM535',
      'Welland XMDS513','Welland XMHCS513','Welland XMHDX213','Welland XMHNDS513','Welland XNHNDL913','Lentell 201150/ XPOP513','Lentell 201102M (70mm)','Lentell 201108-1 (70mm trans)',
      'Lentell 201142 (90mm)','Lentell 201148 (80mm)','Lentell 201156-1 (100mm)','Lentell 2011446M','Little Ones','Stomadress','Wound manager (small)','Wound manager (medium)',
      'Wound manager (large)','High-output fistula bag'],
    flange:['Hollister 25300','Hollister 27300','Hollister 34200','Stomahesive Flange 45mm','Deep Convexity 45/22mm','Deep Convexity Flange 45/25mm','Deep Convexity Flange 45/28mm',
      'Deep Convexity Flange 45/32mm','Deep Convexity Flange 45/35mm','Microporous 45mm','Stomahesive Flange 57mm','Deep Convexity Flange 57/38mm','Deep Convexity 57/41mm',
      'Deep Convexity Flange 57/45mm','Microporous 57mm','Stomahesive Flange 70mm','Microporous 70mm','Stomahesive Flange 100mm'],
    bag:['Hollister 24730','Hollister 25760','Hollister 27420','Hollister 27830','Closed Bag 45mm','Drainable Bag 45mm','Uro/transparent Bag 45mm','Closed Bag 57mm','Drainable Bag 57mm',
      'Uro/transparent Bag 57mm','Closed Bag 70mm','Drainable Bag 70mm','Uro/transparent Bag 70mm','Drainable Bag 100mm'],
    extra:['Dilators','Filler Paste Sting-Free','Filler Paste with Alcohol','Flange Extenders','Gelling Agents','Hydrocolloid 5x20','Hydrocolloid 20x20','Powder','Protective Wipes','Stick Paste','Stoma Seals'],
    dressing:['Paraffin Gauze Dressing','Gauze Dressing','Foam Dressing','Absorbent Dressing']};
  const KIND={};Object.entries(APPLIANCE_LIST).forEach(([k,l])=>l.forEach(n=>{KIND[n.toLowerCase()]=k;}));
  /* What is on file, without the belt: [{name, part ('bag' or 'extra'), on (date), system}]. */
  function applianceOnFile(p,chosen){
    const f=onFileOf(p,chosen),out=[],add=(n,part,x)=>{const name=String(n||'').trim();if(name&&!BELT(name)&&!out.some(y=>y.name===name))out.push({name,part,on:x?x.on||'':'',system:x?x.system||'':''});};
    if(f.own.length)f.own.forEach(n=>add(n,/piece|pouch|\bbags?\b|flange/i.test(n)?'bag':'extra'));
    else f.reg.forEach(x=>{(x.bags||[]).forEach(n=>add(n,'bag',x));(x.extras||[]).forEach(n=>add(n,'extra',x));});
    return out;
  }
  /* The names in an answer, and an answer from names. */
  const applianceNames=v=>[...new Set(String(v==null?'':v).split(';').map(x=>x.replace(/\s+/g,' ').trim()).filter(Boolean))];
  const applianceText=l=>applianceNames((l||[]).map(x=>String(x).replace(/;/g,',')).join(';')).join('; ');
  const sameAppliance=(x,y)=>{const k=v=>applianceNames(v).map(n=>n.toLowerCase()).sort().join(';');return k(x)===k(y);};
  /* 'one' (one-piece), 'flange' or 'bag' (the two parts of a two-piece), 'two' (a two-piece as a whole),
     'extra', 'dressing', or '' when the name does not say. file: what is on file, for a name that is not on the list. */
  function applianceKind(name,file){
    const n=String(name||'').trim(),k=KIND[n.toLowerCase()],f=(file||[]).find(x=>x.name===n);
    return k||(/\b(2|two)[\s-]*piece\b/i.test(n)?'two':/\b(1|one)[\s-]*piece\b/i.test(n)?'one':f&&f.part==='extra'?'extra':/\bflange\b/i.test(n)?'flange':f&&f.system||'');
  }
  const SYSTEM={one:'one',flange:'two',bag:'two',two:'two'};
  /* One-piece or two-piece, from the names; '' when they do not say, or say both. */
  function systemOfNames(names,file){const l=[...new Set((names||[]).map(n=>SYSTEM[applianceKind(n,file)]).filter(Boolean))];return l.length===1?l[0]:'';}
  /* The names that can be on together with a one-piece or a two-piece bag. */
  const fitsSystem=(names,system,file)=>(names||[]).filter(n=>{const s=SYSTEM[applianceKind(n,file)];return !s||!system||s===system;});
  /* What is on after the nurse adds what they found: one stoma has one bag, so a bag takes the place of
     the bag that was there (a flange that of a flange). Accessories stay, and so does everything when the
     ticket is about more than one stoma. */
  function addAppliance(names,add,file,more){
    const k=applianceKind(add,file),bagOf=n=>applianceKind(n,file)||((file||[]).some(x=>x.name===n&&x.part==='bag')?'two':'');
    const gone=k==='one'||k==='two'?['one','two','flange','bag','dressing']:k==='flange'?['one','two','flange','dressing']:k==='bag'?['one','two','bag','dressing']:k==='dressing'?['one','two','flange','bag']:[];
    return applianceNames((names||[]).filter(n=>n!==add&&(more||!gone.includes(bagOf(n)))).concat(add).join(';'));
  }
  /* Which of the four are not right. */
  function checksWrong(a,p){
    const x=a||{};
    return checksFor(x).filter(k=>k==='opening'?/^(wide|tight)$/.test(x.opening||''):k==='belt'?x.belt==='no'||(x.belt==='none'&&!!beltOnFile(p,x.stoma)):k==='third'?x.third==='no':x.gas==='yes');
  }
  // Each cause as it is said on the form, and on the record once it was put right.
  const CAUSE={wide:['the hole is cut too wide','the hole was cut too wide'],tight:['the hole is cut too tight','the hole was cut too tight'],belt:['the stoma belt is not on','the stoma belt was not on'],
    third:['the bag gets too full','the bag got too full'],gas:['the bag fills with gas','the bag filled with gas']};
  const causes=(l,a,past)=>{const t=l.map(k=>CAUSE[k==='opening'?a.opening:k][past?1:0]);return t.length<2?t.join(''):t.slice(0,-1).join(', ')+' and '+t[t.length-1];};
  /* What to do about one of them, in a few plain words. */
  function checkTip(k,a,p){
    const x=a||{},ileo=/ileos/i.test(((p&&p.stomas)||[]).filter((s,i)=>{const c=stomaChoices(p).indexOf(String(x.stoma||''));return c<0||c===i;}).map(s=>s.type).join(' '));
    const o=x.outputType||'',wet=o==='urine'?'urine':o==='mucus'||MUCUS(x.stoma)?'mucus':(/^(t6|t7|loose|watery)$/.test(o)||(ileo&&!/^t[1-5]$/.test(o))?'loose stool':'stool')+(ileo?' from the ileostomy':'');
    if(k==='opening'&&x.opening==='tight')return 'Do you think it is being cut too tight? A tight hole can cause bottling: it squeezes the stoma, which swells above the hole like a bottle with a narrow neck. The bag does not stick well either.'+
      ' Cut the next hole 1 to 2 mm wider than the stoma all round, and adjust the cutting template.';
    if(k==='opening')return 'Do you think it is being cut too wide? '+(problemsOf({answers:x}).includes('skin')
        ?'The skin that shows is wet with '+wet+', and that makes it red and sore.':'The skin that shows gets wet with '+wet+': it gets sore, and the bag leaks.')+
      ' Cut the next hole to the shape of the stoma, with a gap of 1 to 2 mm all round, and adjust the cutting template.';
    if(k==='belt')return x.belt==='none'?'A stoma belt is on file for this patient. Check that there is one at home, put it on and keep it on at all times, especially at bedtime.'
      :'Put the stoma belt on, and keep it on at all times, especially at bedtime. It holds the bag against the tummy, so it leaks less.';
    if(k==='third')return 'Empty the bag when it is 1/3 full (a closed bag is changed). A fuller bag is heavy: it pulls away from the skin and leaks.';
    if(k==='gas')return 'Gas is output too. Let it out, or change the bag, before the bag fills up: a bag full of gas lifts off the skin and leaks. Check that the filter is not wet or covered.';
    return '';
  }
  const FIX_AGAIN_DAYS=14;   // back within this time, it is sent to the Stoma Care Team (approved by Jason 24 Dec 2026; hospital approval still needed)
  const EASY=['leakage','skin'];
  /* Can CommCare put this right themselves? state: 'offer' (yes: only easy causes),
     'send' (put it right, but the ticket is needed too: why), 'wait' (answer `missing`
     first), 'right' (all four are right: carry on with the ticket), or '' (too early to
     say, or urgent). */
  function easyFix(state,p,d,nowMs){
    const f=prepareForm(d),a=f.answers,probs=problemsOf({answers:a}),wrong=checksWrong(a,p),out=(st,x)=>Object.assign({state:st,wrong,causes:causes(wrong,a)},x||{});
    if(escalationLevel(f.flags)==='red'||!probs.length||checksFor(a).some(k=>!has(Q[k].options,a[k])))return out('');
    if(!wrong.length)return out('right');
    const others=probs.filter(k=>!EASY.includes(k)&&!(k==='output'&&assessed(a).includes(k)));   // the output: said in words below
    const dup=p?openDuplicate(state,p.id,f.category,d&&d.id,a.stoma):null;
    if(dup)return out('send',{dup:dup.ref,why:dup.ref+' is already open for this problem. Add to that ticket instead.'});
    const back=p?lastFix(state,p.id,probs,a.stoma,nowMs):null;
    const why=others.length?'The Stoma Care Team need to know about: '+others.map(k=>CATEGORIES[k].plain).join(', ')+'.'
      :a.skinLook==='broken'?'Broken skin needs the Stoma Care Team.'
      :a.outputType==='none'&&!quiet(a)?'Nothing is coming out, so the Stoma Care Team need to know.'
      :a.outputType==='gas'?'Only gas is coming out, so the Stoma Care Team need to know.'
      :a.outputType==='t7'&&a.outputAmount==='more'?'The output is watery and more than usual, so the Stoma Care Team need to know.'
      :/^(more|less)$/.test(a.outputAmount||'')?'The '+(a.outputType==='urine'?'urine':'output')+' is '+a.outputAmount+' than usual, so the Stoma Care Team need to know.'
      :a.outputType==='urine'&&filled(a.urineLook)&&!URINE_OK.test(a.urineLook)?'The Stoma Care Team need to know about the urine.'
      :Object.keys(PLAIN_AMBER).some(k=>f.flags[k])?'You asked for help under “Anything else?”.'
      :back?'It was put right on '+answerText('noticed',dayKey(back.fixed.at))+' and it is back.':'';
    if(why)return out('send',{why,back:back?back.ref:''});
    const missing=[!filled(a.colourNow)&&'colourNow',!filled(a.outputType)&&'outputType',a.outputType==='urine'&&!filled(a.urineLook)&&'urineLook',
      filled(a.outputType)&&asksAmount(a)&&!filled(a.outputAmount)&&'outputAmount',probs.includes('skin')&&!filled(a.skinLook)&&'skinLook'].filter(Boolean).map(k=>Q[k].short);
    return missing.length?out('wait',{missing}):out('offer');
  }
  /* The last time CommCare put the same problem right, if that was not long ago. */
  function lastFix(state,patientId,probs,stoma,nowMs){
    const one=v=>filled(v)&&v!==MORE_STOMAS?v:'';
    return (state&&state.episodes||[]).filter(e=>e.fixed&&e.patientId===patientId&&nowMs-e.fixed.at<=FIX_AGAIN_DAYS*86400000&&problemsOf(e).some(k=>probs.includes(k))&&
      !(one(stoma)&&one((e.answers||{}).stoma)&&one(stoma)!==one(e.answers.stoma))).sort((x,y)=>y.fixed.at-x.fixed.at)[0]||null;
  }
  /* The two photographs every version 2 referral sends. Until the bag type is
     known the second one is just "the new bag on" ('fitted'). */
  function formPhotoSlots(d){
    const s=((d&&d.answers)||{}).system;
    return ['nobag',s==='one'?'window':s==='two'?'flange':'fitted'];
  }
  const FITTED='New bag on, showing the cut hole (first say whether it is a one-piece or two-piece bag)';
  function formMissingPhotos(d,photos,level){
    if(level==='red')return [];
    const have=new Set((photos||[]).map(p=>p.category));
    return formPhotoSlots(d).filter(k=>k==='fitted'?!(have.has('window')||have.has('flange')):!have.has(k)).map(k=>k==='fitted'?FITTED:P[k]);
  }
  /* What a referral still needs before it can be submitted, by its form version. */
  function referralGaps(ep,nowMs){
    if(ep.form===2)return formMissing(ep,ep.level,nowMs).concat(formMissingPhotos(ep,ep.photos,ep.level).map(x=>'Photograph: '+x));
    return missingFields(ep.category,ep.answers,ep.level).concat(missingPhotos(ep.category,ep.photos,ep.level).map(x=>'Photograph: '+x),
      checklistProblems(ep.checklist,ep.level).map(x=>'Checklist: '+x));
  }
  /* "Complete referral" (Audit page): every required detail answered — and on the
     version 2 form both photographs sent — judged as if the ticket were not RED. */
  function formComplete(ep){
    if(ep.form===2)return !formMissing(ep,'green').length&&!formMissingPhotos(ep,ep.photos,'green').length;
    return missingFields(ep.category,ep.answers,'green').length===0;
  }
  const MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  /* An answer as words: option labels, dates as "18 Dec 2026", problems by their plain names. */
  function answerText(k,v){
    const s=String(v==null?'':v).trim(),q=Q[k];if(!s)return '';
    if(k==='problems')return s.split(',').map(x=>(CATEGORIES[x.trim()]||{}).plain||x.trim()).join(', ');
    if((k==='outputType'&&/^t[1-7]$/.test(s))||(k==='opening'&&has(q.words,s)))return q.options[s]+' — '+q.words[s].replace(/^./,c=>c.toLowerCase());
    if(q&&q.options)return (has(q.options,s)&&q.options[s])||(has(q.old,s)&&q.old[s])||s;
    if(q&&q.type==='date'){const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s);return m?(+m[3])+' '+MONTHS[+m[2]-1]+' '+m[1]:s;}
    return s;
  }
  /* The version 2 referral as rows in form order: {k, v, label, text, warn}. warn marks a
     check that was not right (p: the patient, for the belt on file), or says how the appliance
     differs from the file. Anything else that was stored (for example from an older draft)
     follows, so nothing is hidden. */
  function formRows(ep,p){
    const a=(ep&&ep.answers)||{},rows=[],wrong=checksWrong(a,p),n=stomaNumber(ep);
    const belt=()=>a.belt!=='yes'?beltOnFile(p,a.stoma)?' — one is on file':'':p&&!p.added&&!p.onFileError&&!beltOnFile(p,a.stoma)?' — none is on file':'';
    FORM_ORDER.forEach(k=>{
      if(k==='outputType'&&a.outputType==='urine'&&filled(a.urineLook))return;
      if(k==='appliance'){rows.push(...applianceRows(a,p));return;}
      const t=answerText(k,a[k]);
      if(t)rows.push({k,v:String(a[k]).trim(),label:Q[k].sum,text:t+(k==='belt'?belt():k==='stoma'&&n?' (stoma '+n.n+' of '+n.of+')':''),warn:wrong.includes(k)});});
    Object.keys(a).filter(k=>!Q[k]&&filled(a[k])).forEach(k=>rows.push({k,v:String(a[k]).trim(),label:F[k]||k,text:String(a[k]).trim(),warn:false}));
    return rows;
  }
  /* What is on, the bag first; when that is not what was on file, both. A ticket from before 24 Dec 2026: what is on file now. */
  function applianceRows(a,p){
    const now=applianceOnFile(p,a.stoma),extra=n=>/^(extra|dressing)$/.test(applianceKind(n,now)),names=v=>applianceNames(v).sort((x,y)=>extra(x)-extra(y));
    const on=names(a.appliance),file=names(a.applianceFile),row=(k,l,text,warn)=>({k,v:l.join('; '),label:Q[k].sum,text:text||l.join(' + '),warn:warn||false});
    if(!on.length&&!file.length)return now.length?[row('applianceFile',now.map(x=>x.name))]:[];
    if(!file.length)return [row('appliance',on)];
    return sameAppliance(a.appliance,a.applianceFile)?[row('appliance',on,on.join(' + ')+' (as on file)')]
      :[row('appliance',on,on.length?'':'Not what is on file','Not as on file'),row('applianceFile',file)];
  }
  /* The same as [label, text] pairs. */
  const formSummary=(ep,p)=>formRows(ep,p).map(r=>[r.label,r.text]);
  /* Which of the patient's stomas a ticket is about: {n, of, name}, or null (one stoma, or not said). */
  function stomaNumber(ep){
    const l=((ep&&ep.stomaChoices)||[]).filter(x=>x!==MORE_STOMAS),name=String(((ep&&ep.answers)||{}).stoma||''),i=l.indexOf(name);
    return i<0?null:{n:i+1,of:l.length,name};
  }
  /* What a ticket is about, for lists and headings; the stoma first when the patient has more than one. */
  function issueText(ep){
    const n=stomaNumber(ep),st=n?n.name+': ':'';
    if(ep&&ep.form===2){const l=problemsOf(ep).map(k=>CATEGORIES[k].plain);if(l.length)return st+l.join(' · ');}
    return st+(((CATEGORIES[ep&&ep.category]||{}).label)||'');
  }

  /* ── Response deadlines (PROPOSED — to be agreed with the service) ──── */
  const SERVICE_HOURS={days:[1,2,3,4,5,6],start:'07:30',end:'15:30'};   // Mon–Sat
  const RESPONSE_MINUTES={urgent:60,soon:240,routine:480};             // working minutes
  const hm=s=>{const [h,m]=String(s).split(':').map(Number);return h*60+m;};
  function addWorkingMinutes(fromMs,minutes,hours){
    const H=hours||SERVICE_HOURS;let left=minutes,t=new Date(fromMs);
    for(let guard=0;guard<60&&left>0;guard++){
      const day=t.getDay(),mins=t.getHours()*60+t.getMinutes();
      const open=H.days.includes(day);
      if(!open||mins>=hm(H.end)){t=new Date(t.getFullYear(),t.getMonth(),t.getDate()+1,0,0);t.setMinutes(hm(H.start));continue;}
      if(mins<hm(H.start)){t.setHours(0,hm(H.start),0,0);continue;}
      const room=hm(H.end)-mins,use=Math.min(room,left);
      t=new Date(t.getTime()+use*60000);left-=use;
    }
    return t.getTime();
  }

  /* ── Ids ───────────────────────────────────────────────────────────── */
  function nextEpisodeRef(state,nowMs){
    const y=new Date(nowMs).getFullYear();
    const n=(state.episodes||[]).filter(e=>String(e.ref).startsWith('COM-'+y+'-')).length+1;
    return 'COM-'+y+'-'+String(n).padStart(6,'0');
  }
  let seq=0,idFactory=null;
  /* Live storage needs real UUIDs (they are kept when the records later move to
     Dataverse); the demo keeps short readable ids. */
  function setIdFactory(fn){idFactory=typeof fn==='function'?fn:null;}
  const uid=p=>idFactory?idFactory(p):(p||'x')+'-'+Date.now().toString(36)+'-'+(++seq).toString(36)+Math.random().toString(36).slice(2,6);
  /* Who an entry is recorded as. When a Stoma Care nurse records what a CommCare
     nurse emailed, the entry names the CommCare nurse AND the Stoma Care nurse who
     logged it. */
  const stamp=u=>Object.assign({by:u.id,byName:u.name},u.relayedBy?{relayedBy:u.relayedBy,relayedByName:u.relayedByName,via:u.via}:{});
  const stampAs=(u,k)=>Object.assign({[k+'By']:u.id,[k+'ByName']:u.name},u.relayedBy?{[k+'RelayedByName']:u.relayedByName,[k+'Via']:u.via}:{});
  /* CommCare always write by email, until their nurses use their own app. A Stoma Care
     nurse puts what a named CommCare nurse emailed on the record. The result acts with
     that CommCare nurse's permissions (same service rules); the audit keeps the real
     signed-in account. An emailed referral has already been sent, so it may be
     submitted without the charge nurse (see mayTransition). */
  function relayAs(user,reporter){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only a Stoma Care nurse can record a CommCare email.');
    const r=reporter||{};
    need(r.name,'Name the CommCare nurse who emailed.');
    if(String(r.name).trim().length>120)throw err('Keep the name to 120 characters or fewer.');
    need(r.service,'Choose the CommCare service.');
    return {id:user.id,name:String(r.name).trim(),role:'cc_nurse',service:r.service,
      relayedBy:user.id,relayedByName:user.name,via:'email'};
  }

  /* ── Audit ─────────────────────────────────────────────────────────── */
  function audit(state,user,action,target,detail,nowMs){
    state.audit=state.audit||[];
    state.audit.push(Object.assign({at:nowMs,by:user&&user.id,byName:user&&user.name,role:user&&user.role,action,target,detail:detail||''},user&&user.relayedBy?{relayedByName:user.relayedByName,via:user.via}:{}));
  }
  const err=m=>{const e=new Error(m);e.clinical=true;return e;};
  const need=(v,m)=>{if(!String(v==null?'':v).trim())throw err(m);};

  /* ── Visibility ────────────────────────────────────────────────────── */
  function canSeePatient(user,p){
    if(!user||!p)return false;
    if(isStoma(user)||isAuditor(user))return true;
    if(isCommCare(user))return p.service===user.service&&(awaitingCheck(p)||(!!p.referral&&p.referral.status==='published'));
    return false;
  }
  /* The community-facing copy of a patient: only what CommCare may see. Built as
     a new object so internal fields never travel to the CommCare view. */
  const SHARED_PATIENT=['id','idCard','firstName','surname','dob','address','service','stomas','dischargeLetter','carePlans','appliances','onFile','onFileError','precautions','independence','referral','followup','added'];
  /* Follow-up status, as the Stoma Roster keeps it (patients.followup_status, and a
     date of death). CommCare is shown active patients only: anyone else reads as just
     “Deceased”, “Reversed”, … with no details and no new ticket. Awaiting feedback and
     paused are still active follow-up. */
  const FOLLOWUP_LABEL={deceased:'Deceased',reversed:'Reversed',discharged_gozo:'Discharged to Gozo',relocated_overseas:'Relocated overseas'};
  const FOLLOWUP_ALIAS={reversal:'reversed',dead:'deceased',died:'deceased',discharged_to_gozo:'discharged_gozo',gozo:'discharged_gozo',
    relocated_abroad:'relocated_overseas',overseas:'relocated_overseas',abroad:'relocated_overseas'};
  function followupOf(p){
    let st=String((p&&p.followup)||'active').trim().toLowerCase().replace(/\s+/g,'_');st=FOLLOWUP_ALIAS[st]||st;
    return FOLLOWUP_LABEL[st]?st:'active';
  }
  const isActivePatient=p=>followupOf(p)==='active';
  const followupLabel=p=>FOLLOWUP_LABEL[followupOf(p)]||'Active';
  function patientView(user,p){
    if(!canSeePatient(user,p))return null;
    if(!isCommCare(user))return p;
    const out={};SHARED_PATIENT.forEach(k=>{if(k in p)out[k]=p[k];});
    // One letter: the latest. Those before it stay with the Stoma Care Team.
    const L=p.dischargeLetter;
    out.dischargeLetter=L&&L.approved?{approved:true,text:L.text,at:L.at,byName:L.byName,file:L.file}:null;
    // Earlier referrals (perhaps to another service) stay with the Stoma Care Team.
    if(out.referral){out.referral={...out.referral};delete out.referral.history;}
    return out;
  }
  function eventVisible(user,ev){
    if(ev.channel==='internal')return isStoma(user)||isAuditor(user);
    return true;
  }
  function episodeView(user,ep,state){
    const p=(state.patients||[]).find(x=>x.id===ep.patientId);
    if(!canSeePatient(user,p))return null;
    if(!isCommCare(user))return ep;
    const {notComplications,...seen}=ep;   // the Stoma Care Team's own answers (complicationAnswer)
    return {...seen,events:ep.events.filter(e=>eventVisible(user,e)),photos:ep.photos.filter(ph=>ph.channel!=='internal')};
  }
  function searchById(user,state,idCard){
    const q=String(idCard||'').replace(/\s+/g,'').toUpperCase();
    if(q.length<3)return [];
    return (state.patients||[]).filter(p=>String(p.idCard).toUpperCase()===q||(!isCommCare(user)&&String(p.idCard).toUpperCase().includes(q)))
      .map(p=>patientView(user,p)).filter(Boolean);
  }

  /* The Stoma Care Team saw the patient again and wrote an updated letter: it takes the place
     of the one before, which only they can still read (patientView). Demo: in Live the
     letters are written in the Stoma Roster and read from there. */
  function updateLetter(state,user,patientId,info,nowMs){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only the Stoma Care Team writes the discharge letter.');
    const p=(state.patients||[]).find(x=>x.id===patientId);if(!p)throw err('Patient not found.');
    checkedFirst(p);
    const text=String((info||{}).text||'').trim(),was=p.dischargeLetter&&p.dischargeLetter.approved?p.dischargeLetter:null;
    need(text,'Write the letter.');
    if(was&&was.text===text)throw err('Nothing has changed in the letter.');
    p.dischargeLetter={approved:true,text,at:nowMs,by:user.id,byName:user.name,
      earlier:was?[{text:was.text,at:was.at,byName:was.byName}].concat(was.earlier||[]):[]};
    audit(state,user,'letter.updated',p.id,was?'takes the place of the letter before':'',nowMs);
    return p.dischargeLetter;
  }

  /* ── Referral (discharge → CommCare) ───────────────────────────────── */
  /* At discharge the nurse answers one question — does the patient need CommCare for
     the stoma? — and picks the service. Yes makes the discharge letter readable by that
     service and notifies them (a "New discharge referral" to acknowledge); no email.
     A care plan and an independence summary travel with it when they exist. A patient
     whose service was stopped can be referred again; earlier referrals are kept. */
  function referToCommCare(state,user,patientId,info,nowMs){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only the Stoma Care Team can refer a patient to CommCare.');
    const p=state.patients.find(x=>x.id===patientId);if(!p)throw err('Patient not found.');
    checkedFirst(p);
    if(p.referral&&p.referral.status==='published')throw err('This patient has already been referred to CommCare.');
    const i=info||{};
    need(i.service,'Choose the CommCare service.');
    if(!p.dischargeLetter||!p.dischargeLetter.approved)throw err('Approve the discharge letter before referring — CommCare read it.');
    const prev=p.referral&&p.referral.status==='stopped'?p.referral:null;
    const history=prev?(prev.history||[]).concat([Object.fromEntries(Object.entries(prev).filter(([k])=>k!=='history'))]):[];
    p.service=i.service;
    p.referral={status:'published',issuedBy:user.id,issuedByName:user.name,issuedAt:nowMs,atDischarge:!!i.atDischarge,
      independenceSummary:String(i.independence||'').trim(),precautions:String(i.precautions||'').trim(),
      ackBy:null,ackByName:null,ackAt:null,history};
    audit(state,user,'referral.published',p.id,i.service+(i.atDischarge?' · at discharge':'')+(prev?' · again':''),nowMs);
    return p.referral;
  }
  /* Demo only: a patient still on the ward goes home (Live discharges in the Stoma Roster). */
  function recordDischarge(state,user,patientId,nowMs){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only the Stoma Care Team discharges a patient.');
    const p=(state.patients||[]).find(x=>x.id===patientId);if(!p)throw err('Patient not found.');
    if(!p.ward)throw err('This patient is not on the ward.');
    p.dischargedFrom=p.ward;p.ward='';p.dischargedAt=nowMs;
    audit(state,user,'patient.discharged',p.id,p.dischargedFrom,nowMs);
    return p;
  }
  /* CommCare stop their stoma service for a patient (independent, carer took over,
     declined, moved, admitted, died…). The patient leaves CommCare's list at once —
     they no longer see the patient or the patient's tickets — and the Stoma Care Team
     is told until a nurse marks it noted. A ticket still open stays with the Stoma
     Care Team to close. */
  const STOP_REASONS={independent:'Independent with stoma care',carer:'A relative or carer now does it',declined:'The patient declined the service',
    moved:'Moved out of the service’s area',admitted:'Admitted to hospital or long-term care',died:'The patient died',other:'Other reason'};
  function stopService(state,user,patientId,info,nowMs){
    if(!isCommCare(user)||!(ROLES[user.role]||{}).canAct)throw err('Only CommCare can stop their service for a patient.');
    const p=(state.patients||[]).find(x=>x.id===patientId);
    if(!p||!canSeePatient(user,p))throw err('This patient is not on your list.');
    if(awaitingCheck(p))throw err('The Stoma Care Team have not checked this patient yet. Tell them on the ticket that the service has stopped.');
    const i=info||{};
    if(!STOP_REASONS[i.reason])throw err('Choose why the service stopped.');
    if(i.reason==='other')need(i.note,'Describe why the service stopped.');
    const day=String(i.stoppedOn||'').trim(),dayMs=Date.parse(day+'T00:00:00');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(dayMs))throw err('Enter the date the service stopped.');
    if(dayMs>nowMs)throw err('The date the service stopped cannot be in the future.');
    const from=new Date(p.referral.issuedAt);from.setHours(0,0,0,0);
    if(dayMs<from.getTime())throw err('The service cannot stop before the referral ('+new Date(p.referral.issuedAt).toISOString().slice(0,10)+').');
    const open=(state.episodes||[]).filter(e=>e.patientId===p.id&&OPEN(e.status)).map(e=>e.ref);
    Object.assign(p.referral,{status:'stopped',stoppedOn:day,stoppedAt:nowMs,...stampAs(user,'stopped'),stoppedService:p.service,
      stopReason:i.reason,stopNote:String(i.note||'').trim(),openAtStop:open,stopNotedBy:null,stopNotedByName:null,stopNotedAt:null});
    audit(state,user,'referral.stopped',p.id,p.service+' · '+STOP_REASONS[i.reason]+(open.length?' · still open: '+open.join(', '):''),nowMs);
    return p.referral;
  }
  /* The Stoma Care Team marks a stopped service as seen (it leaves Needs you). */
  function noteServiceStopped(state,user,patientId,nowMs){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only the Stoma Care Team marks this as noted.');
    const p=(state.patients||[]).find(x=>x.id===patientId);
    if(!p||!p.referral||p.referral.status!=='stopped')throw err('CommCare have not stopped the service for this patient.');
    if(p.referral.stopNotedAt)throw err('Already noted.');
    Object.assign(p.referral,{stopNotedBy:user.id,stopNotedByName:user.name,stopNotedAt:nowMs});
    audit(state,user,'referral.stop_noted',p.id,'',nowMs);
  }
  const stopText=r=>'CommCare '+(r.stoppedService||'')+' stopped the service: '+(STOP_REASONS[r.stopReason]||'');
  const serviceStopped=p=>!!(p&&p.referral&&p.referral.status==='stopped');
  function acknowledgeReferral(state,user,patientId,nowMs){
    const p=state.patients.find(x=>x.id===patientId);
    if(!isCommCare(user)||!canSeePatient(user,p))throw err('Only the assigned CommCare service can acknowledge this referral.');
    if(!p.referral)throw err('There is no referral to acknowledge.');
    if(p.referral.ackAt)throw err('Already acknowledged.');
    Object.assign(p.referral,{...stampAs(user,'ack'),ackAt:nowMs});
    audit(state,user,'referral.acknowledged',p.id,'',nowMs);
  }

  /* ── A patient who is not on the list (23 Dec 2026) ───────────────────
     CommCare's ID card search found nobody, so they type the patient's details on top
     of the same referral form: ID card number, name, surname, address and type of
     stoma. All five are needed every time, also for an urgent ticket, because a ticket
     has to belong to somebody (the form says to get urgent help before anything is
     filled in). The patient is then on that service's own list, and the Stoma Care Team
     check who it is: the ticket is linked to the record they already have, or the
     patient is added to the register. CommCare are never told beforehand whether the
     team know the patient. */
  const STOMA_TYPES={
    colostomy:{label:'Colostomy',hint:'Stool comes out, usually thick or formed'},
    ileostomy:{label:'Ileostomy',hint:'Stool comes out, usually loose or watery'},
    urostomy:{label:'Urostomy',hint:'Urine comes out'},
    unsure:{label:'Not sure',hint:'The Stoma Care Team will check',type:'Type of stoma not known yet'}
  };
  const NEW_PATIENT={idCard:{label:'ID card number',max:20},firstName:{label:'Name',max:80},surname:{label:'Surname',max:80},
    address:{label:'Address',max:250},stoma:{label:'Type of stoma'}};
  const idKey=v=>String(v==null?'':v).replace(/\s+/g,'').toUpperCase();
  const idNorm=v=>idKey(v).replace(/^0+(?=\d)/,'');   // the Stoma Roster's own rule: leading zeros do not matter
  const oneLine=v=>String(v==null?'':v).replace(/\s+/g,' ').trim();
  const fullName=p=>(p.firstName+' '+p.surname).trim();
  const awaitingCheck=p=>!!(p&&p.added&&!p.added.checkedAt);
  const checkedFirst=p=>{if(awaitingCheck(p))throw err('CommCare added this patient. Check who it is first.');};
  const stomaKeys=v=>{const l=String(v==null?'':v).split(',').map(x=>x.trim());return Object.keys(STOMA_TYPES).filter(k=>l.includes(k));};   // each type the patient has
  function newPatientDetails(d){
    const x=d||{};
    return {idCard:idKey(x.idCard),firstName:oneLine(x.firstName),surname:oneLine(x.surname),address:oneLine(x.address),
      stoma:stomaKeys(x.stoma).join(',')};
  }
  /* What is missing or wrong, as {field: what to do}. Empty when the details are complete. */
  function newPatientProblems(d){
    const x=newPatientDetails(d),out={},letters=/\p{L}/u;
    if(!x.idCard)out.idCard='Type the ID card number.';
    else if(!/^[A-Z0-9/-]{3,20}$/.test(x.idCard)||!/\d/.test(x.idCard))out.idCard='Check the ID card number: it has only numbers and letters.';
    [['firstName','name'],['surname','surname']].forEach(([k,w])=>{if(!x[k])out[k]='Type the patient’s '+w+'.';else if(!letters.test(x[k]))out[k]='Check the '+w+'.';});
    if(!x.address)out.address='Type the patient’s address.';
    else if(!letters.test(x.address))out.address='Check the address: the street and the town are needed.';
    Object.keys(NEW_PATIENT).forEach(k=>{const m=NEW_PATIENT[k].max;if(m&&!out[k]&&x[k].length>m)out[k]='Keep this to '+m+' characters or fewer.';});
    if(!x.stoma)out.stoma='Choose the type of stoma.';
    return out;
  }
  const newPatientRows=d=>Object.keys(NEW_PATIENT).map(k=>[NEW_PATIENT[k].label,k==='stoma'?stomaKeys(d.stoma).map(x=>STOMA_TYPES[x].label).join(', '):d[k]]);
  const refuseDetails=bad=>{const k=Object.keys(bad);if(k.length)throw Object.assign(err('Fill in the patient’s details first. All five are needed:\n• '+k.map(x=>bad[x]).join('\n• ')),{fields:bad});};
  /* Complete, and not somebody already on this service's list. */
  function checkNewPatient(state,user,details,exceptId){
    if(!isCommCare(user)||!(ROLES[user.role]||{}).canAct)throw err('Only CommCare add a patient this way.');
    // Live, until CommCare use their own app: a ticket there belongs to a registered patient.
    if(user.relayedBy)throw err('Register the patient in the Stoma Roster first, then open the ticket.');
    refuseDetails(newPatientProblems(details));
    const d=newPatientDetails(details),on=(state.patients||[]).find(p=>p.id!==exceptId&&idNorm(p.idCard)===idNorm(d.idCard)&&canSeePatient(user,p));
    if(on){const m=isActivePatient(on)?'This ID card number is already on your list: '+fullName(on)+'.':'This patient is '+followupLabel(on).toLowerCase()+' — no ticket can be opened.';
      throw Object.assign(err(m),{fields:{idCard:m},onList:on.id});}
    return d;
  }
  const typedStomas=d=>stomaKeys((d||{}).stoma).map(k=>({code:'',type:STOMA_TYPES[k].type||STOMA_TYPES[k].label}));
  const typedIn=d=>({idCard:d.idCard,firstName:d.firstName,surname:d.surname,address:d.address,stomas:typedStomas(d)});
  function addNewPatient(state,user,d,nowMs){
    const p=Object.assign({id:uid('np'),dob:null,service:user.service},typedIn(d),{dischargeLetter:null,carePlans:[],appliances:[],precautions:'',
      independence:[],referral:null,internalNotes:'',added:{by:user.id,byName:user.name,at:nowMs,service:user.service,checkedAt:null}});
    state.patients.push(p);
    audit(state,user,'patient.added',p.id,'CommCare '+user.service,nowMs);
    return p;
  }
  /* Who on the register it may be: the same ID card first, then the same name (either
     way round, accents ignored). For the Stoma Care Team only. */
  const plainName=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ħ/g,'h').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const nameKey=p=>[plainName(p.firstName),plainName(p.surname)].sort().join('|');
  function registerMatches(state,p){
    const reg=(state.patients||[]).filter(x=>x.id!==p.id&&!awaitingCheck(x));
    const byId=reg.filter(x=>idNorm(x.idCard)===idNorm(p.idCard)),byName=reg.filter(x=>!byId.includes(x)&&nameKey(x)===nameKey(p));
    return byId.map(x=>({patient:x,by:'id'})).concat(byName.map(x=>({patient:x,by:'name'}))).slice(0,6);
  }
  function toCheck(state,user,patientId){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only the Stoma Care Team check a patient CommCare added.');
    const p=(state.patients||[]).find(x=>x.id===patientId);if(!p)throw err('Patient not found.');
    if(!awaitingCheck(p))throw err('This patient has already been checked.');
    return p;
  }
  /* The patient is now shared with the service that asked, which has nothing to
     acknowledge: they opened the ticket themselves. Earlier referrals are kept. */
  function shareAsked(user,p,added,nowMs){
    const r=p.referral;if(r&&r.status==='published'&&p.service===added.service)return;
    const last=r?Object.fromEntries(Object.entries(r).filter(([k])=>k!=='history')):null;
    if(last&&last.status==='published')Object.assign(last,{status:'moved',movedAt:nowMs,movedTo:added.service,stoppedService:p.service});
    p.service=added.service;
    p.referral={status:'published',asked:{by:added.by,byName:added.byName,at:added.at},issuedBy:user.id,issuedByName:user.name,issuedAt:nowMs,atDischarge:false,
      independenceSummary:'',precautions:'',ackBy:added.by,ackByName:added.byName,ackAt:nowMs,history:((r&&r.history)||[]).concat(last?[last]:[])};
  }
  const patientChecked=(user,ep,text,nowMs)=>ep.events.push({id:uid('ev'),type:'patient',at:nowMs,...stamp(user),channel:'shared',text});
  /* The patient is on the register: the tickets move to that record. */
  function linkNewPatient(state,user,patientId,targetId,nowMs){
    const p=toCheck(state,user,patientId),t=(state.patients||[]).find(x=>x.id===targetId);
    if(!t||t===p||awaitingCheck(t))throw err('Choose a patient who is on the register.');
    if(!isActivePatient(t))throw err(fullName(t)+' is '+followupLabel(t).toLowerCase()+' on the register. Ask CommCare on the ticket who this patient is before you link.');
    const eps=(state.episodes||[]).filter(e=>e.patientId===p.id),names=stomaNames(t);
    // “Colostomy”, as CommCare typed it, is the register's “End Colostomy” when that is the only one it can be.
    const known=e=>{const own=(e.answers||{}).stoma,n=String(own||(p.stomas.length===1?p.stomas[0].type:'')).toLowerCase(),l=n?names.filter(x=>x.toLowerCase().includes(n)):[];return l.length===1?l[0]:own;};
    eps.forEach(e=>{const dup=OPEN(e.status)&&openDuplicate(state,t.id,e.category,null,known(e));
      if(dup)throw Object.assign(err(fullName(t)+' already has an open ticket for the same problem: '+dup.ref+'. Close one of the two, then link.'),{duplicate:dup.ref});});
    shareAsked(user,t,p.added,nowMs);
    eps.forEach(e=>{const n=known(e);e.patientId=t.id;(e.photos||[]).forEach(ph=>{ph.patientRef=t.idCard;});
      if(n&&names.includes(n)){e.answers.stoma=n;e.stomaChoices=stomaChoices(t);fitStoma(e,t);}
      patientChecked(user,e,'Patient checked by the Stoma Care Team: '+fullName(t)+' ('+t.idCard+') is on the register. This ticket is now on that record.',nowMs);});
    state.patients.splice(state.patients.indexOf(p),1);
    audit(state,user,'patient.linked',t.id,eps.map(e=>e.ref).join(', '),nowMs);
    return t;
  }
  /* Nobody on the register: the patient is added to it, with the details corrected if
     needed. (In the Stoma Roster itself this is Add Patient.) */
  function registerNewPatient(state,user,patientId,details,nowMs){
    const p=toCheck(state,user,patientId),x=details||{idCard:p.idCard,firstName:p.firstName,surname:p.surname,address:p.address,stoma:stomaKey(p)};
    refuseDetails(newPatientProblems(x));
    const d=newPatientDetails(x),on=registerMatches(state,{id:p.id,idCard:d.idCard}).find(m=>m.by==='id');
    if(on)throw Object.assign(err('This ID card number is already on the register: '+fullName(on.patient)+'. Link the ticket to that patient instead.'),{fields:{idCard:'Already on the register: '+fullName(on.patient)+'.'}});
    Object.assign(p,typedIn(d));
    Object.assign(p.added,{checkedAt:nowMs,checkedBy:user.id,checkedByName:user.name});
    shareAsked(user,p,p.added,nowMs);
    (state.episodes||[]).filter(e=>e.patientId===p.id).forEach(e=>{(e.photos||[]).forEach(ph=>{ph.patientRef=p.idCard;});
      patientChecked(user,e,'Patient checked by the Stoma Care Team: '+fullName(p)+' ('+p.idCard+') is now on the register.',nowMs);});
    audit(state,user,'patient.registered',p.id,'',nowMs);
    return p;
  }
  /* The stoma types a typed-in patient has, as their keys with "," between them. */
  const stomaKey=p=>{const l=((p&&p.stomas)||[]).map(x=>x.type);return Object.keys(STOMA_TYPES).filter(k=>l.includes(STOMA_TYPES[k].type||STOMA_TYPES[k].label)).join(',');};

  /* ── Episodes ──────────────────────────────────────────────────────── */
  // One open ticket per patient per problem — and per stoma, when both tickets name a different one.
  function openDuplicate(state,patientId,category,exceptId,stoma){
    const one=v=>filled(v)&&v!==MORE_STOMAS?v:'';
    return (state.episodes||[]).find(e=>{const other=one((e.answers||{}).stoma);
      return e.patientId===patientId&&e.category===category&&OPEN(e.status)&&e.id!==exceptId&&!(one(stoma)&&other&&other!==stoma);})||null;
  }
  // The stoma chosen must be one this patient has; where it is comes from the file when it is there.
  const fitStoma=(f,p)=>{const a=f.answers;if(a.stoma&&!stomaChoices(p).includes(a.stoma))delete a.stoma;
    if(!a.stoma)delete a.where;else if(placeOnFile(p,a.stoma))a.where=placeOnFile(p,a.stoma);};
  function createEpisode(state,user,input,nowMs){
    // A patient typed in by hand joins the list only once the ticket itself can be saved.
    const typed=!input.patientId&&input.newPatient?checkNewPatient(state,user,input.newPatient):null;
    let p=typed?null:state.patients.find(x=>x.id===input.patientId);
    if(!typed){
      if(!canSeePatient(user,p))throw err('You do not have access to this patient.');
      if(!(ROLES[user.role]||{}).canAct)throw err('Read-only access.');
      if(isCommCare(user)&&!isActivePatient(p))throw err('This patient is '+followupLabel(p).toLowerCase()+' — no ticket can be opened.');
    }
    // Version 2 (input.form === 2): the problems ticked decide the category.
    const v2=input.form===2,f=v2?prepareForm(input):null,category=v2?f.category:input.category;
    if(!CATEGORIES[category])throw err(v2?'Tick what you have noticed.':'Choose the clinical issue.');
    if(typed)p=addNewPatient(state,user,typed,nowMs);
    if(v2)fitStoma(f,p);
    const dup=openDuplicate(state,p.id,category,null,v2?f.answers.stoma:'');
    if(dup)throw Object.assign(err('An open ticket already exists for this problem: '+dup.ref+'. Continue that ticket instead.'),{duplicate:dup.ref});
    const flags=v2?f.flags:{...(input.flags||{})},level=escalationLevel(flags);
    const ep={id:uid('ep'),ref:nextEpisodeRef(state,nowMs),patientId:p.id,category,
      openedAt:nowMs,openedBy:user.id,openedByName:user.name,referringNurse:user.name,
      commcareOwner:isCommCare(user)?user.name:(input.commcareOwner||''),stomaOwner:isStoma(user)?user.name:'',
      level,priority:LEVELS[level].priority,status:'draft',answers:v2?f.answers:{...(input.answers||{})},flags,
      checklist:v2?{}:{...(input.checklist||{})},photos:[],events:[],nextAction:'',nextOwner:'',reassessAt:null,
      dueBy:null,outcome:'',resolvedAt:null};
    if(v2){ep.form=2;ep.checks=3;const l=stomaChoices(p);if(l.length)ep.stomaChoices=l;}
    // Kept on the ticket as CommCare typed it (also on the ticket for a second stoma, made with the same form).
    if(typed)ep.newPatient=typed;else if(input.newPatient&&awaitingCheck(p))ep.newPatient=newPatientDetails(input.newPatient);
    ep.events.push({id:uid('ev'),type:'opened',at:nowMs,...stamp(user),channel:'shared',text:'Ticket opened — '+issueText(ep)+'.'});
    state.episodes.push(ep);
    audit(state,user,'episode.opened',ep.ref,category,nowMs);
    // RED: the urgent pathway is raised at once — never held up by the form.
    if(level==='red'){
      ep.events.push({id:uid('ev'),type:'urgent',at:nowMs,...stamp(user),channel:'shared',
        text:'RED flag: urgent medical escalation pathway started. Do not wait for this form, photographs or a reply.'});
      setStatus(state,user,ep,'escalated',{reason:'RED flag at referral: '+redFlagText(flags),nextAction:'Urgent medical review; Stoma Care Team informed',
        nextOwner:'Attending nurse / medical team'},nowMs,{skipRole:true});
    }
    return ep;
  }
  /* A draft can be completed or corrected before it is submitted. Adding a RED
     flag to a draft starts the urgent pathway at once. */
  function updateDraft(state,user,ep,input,nowMs){
    if(ep.status!=='draft')throw err('Only a draft can be edited. Add to the ticket’s conversation instead.');
    const p=state.patients.find(x=>x.id===ep.patientId);
    if(!canSeePatient(user,p)||!(ROLES[user.role]||{}).canAct)throw err('You do not have access to this patient.');
    // Details typed by hand can be put right until the Stoma Care Team have checked them.
    const typed=input.newPatient&&ep.newPatient&&awaitingCheck(p)?checkNewPatient(state,user,input.newPatient,p.id):null;
    if(input.form===2||ep.form===2){
      // A draft edited on the version 2 form becomes a version 2 ticket (older answers are kept).
      const f=prepareForm(input);
      if(!CATEGORIES[f.category])throw err('Tick what you have noticed.');
      const now=typed?{...p,...typedIn(typed)}:p;   // the type of stoma may have been put right as well
      fitStoma(f,now);const list=stomaChoices(now);
      if(f.category!==ep.category||(f.answers.stoma||'')!==((ep.answers||{}).stoma||'')){
        const dup=openDuplicate(state,ep.patientId,f.category,ep.id,f.answers.stoma);
        if(dup)throw Object.assign(err('An open ticket already exists for this problem: '+dup.ref+'.'),{duplicate:dup.ref});
        ep.category=f.category;
      }
      if(list.length)ep.stomaChoices=list;else delete ep.stomaChoices;
      ep.form=2;ep.checks=3;ep.answers=f.answers;ep.flags=f.flags;
    }else{
      if(input.category&&input.category!==ep.category){
        if(!CATEGORIES[input.category])throw err('Choose the clinical issue.');
        const dup=openDuplicate(state,ep.patientId,input.category,ep.id);
        if(dup)throw Object.assign(err('An open ticket already exists for this problem: '+dup.ref+'.'),{duplicate:dup.ref});
        ep.category=input.category;
      }
      if(input.answers)ep.answers={...input.answers};
      if(input.flags)ep.flags={...input.flags};
      if(input.checklist)ep.checklist={...input.checklist};
    }
    // Corrected details are the patient's: they also go on the draft for another stoma, made with the same form.
    if(typed){Object.assign(p,typedIn(typed));ep.newPatient=typed;
      state.episodes.filter(e=>e.patientId===p.id).forEach(e=>{if(e.newPatient&&e.status==='draft')e.newPatient=typed;(e.photos||[]).forEach(ph=>{ph.patientRef=p.idCard;});});}
    ep.level=escalationLevel(ep.flags);ep.priority=LEVELS[ep.level].priority;
    audit(state,user,'episode.draft_updated',ep.ref,'',nowMs);
    if(ep.level==='red'){
      ep.events.push({id:uid('ev'),type:'urgent',at:nowMs,...stamp(user),channel:'shared',
        text:'RED flag: urgent medical escalation pathway started. Do not wait for this form, photographs or a reply.'});
      setStatus(state,user,ep,'escalated',{reason:'RED flag: '+redFlagText(ep.flags),nextAction:'Urgent medical review; Stoma Care Team informed',
        nextOwner:'Attending nurse / medical team'},nowMs,{skipRole:true});
    }
    return ep;
  }
  /* One form can be about more than one stoma: each part becomes a ticket of its own (part.id: the
     draft it changes). They are all tried on a copy first, so that nothing is half saved; the
     error says which part it is about (x.part). */
  function saveForm(state,user,parts,nowMs){
    const run=s=>{let pid='';return parts.map((part,n)=>{
      const {id,...input}=part;
      try{
        const ep=id?updateDraft(s,user,s.episodes.find(e=>e.id===id),input,nowMs):createEpisode(s,user,pid?{...input,patientId:pid}:input,nowMs);
        pid=ep.patientId;return ep;                             // a patient typed in by hand is added once
      }catch(x){x.part=n;throw x;}
    });};
    if(parts.length>1)run(JSON.parse(JSON.stringify(state)));
    return run(state);
  }
  const redFlagText=f=>Object.keys(RED_FLAGS).filter(k=>f&&f[k]).map(k=>RED_FLAGS[k]).join('; ');
  const lastIndex=(evs,type)=>{for(let i=evs.length-1;i>=0;i--)if(evs[i].type===type)return i;return -1;};
  /* Every status change records when, who, why, what next, who next and (where
     it applies) when to reassess. */
  function setStatus(state,user,ep,to,info,nowMs,opts){
    if(ep.fixed)throw err(FIXED_MSG);
    if(!(opts&&opts.skipRole)&&!mayTransition(user,ep.status,to))
      throw err('You cannot move this ticket from '+STATUSES[ep.status].label+' to '+(STATUSES[to]||{label:to}).label+'.');
    const i=info||{};
    need(i.reason,'Give the reason for the change.');
    if(to!=='resolved'){need(i.nextAction,'State the next required action.');need(i.nextOwner,'Name who is responsible for the next action.');}
    if((to==='advice_issued'||to==='monitoring')&&!i.reassessAt)throw err('Set the expected reassessment date and time.');
    if(to==='submitted'&&ep.status==='draft'){
      const probs=referralGaps(ep,nowMs);
      if(probs.length)throw Object.assign(err('The referral is incomplete:\n• '+probs.join('\n• ')),{missing:probs});
      ep.dueBy=addWorkingMinutes(nowMs,RESPONSE_MINUTES[ep.priority]||480);
    }
    if(to==='advice_issued'){
      // Each round of advice needs instructions written since the previous round.
      const li=lastIndex(ep.events,'instruction');
      let prev=-1;ep.events.forEach((e,k)=>{if(e.type==='status'&&e.to==='advice_issued')prev=k;});
      if(li<0||li<prev)throw err('Write the specialist instructions before issuing advice.');
    }
    if(to==='monitoring'){
      const li=lastIndex(ep.events,'instruction');
      const ack=ep.events.findIndex((e,k)=>k>li&&e.type==='acknowledged');
      const impl=ep.events.findIndex((e,k)=>k>li&&e.type==='implemented');
      if(ack<0)throw err('The instructions have not been acknowledged by CommCare yet.');
      if(impl<0)throw err('Record that the intervention was implemented first.');
    }
    if(to==='resolved'){
      const oc=lastIndex(ep.events,'outcome');
      if(oc<0||oc<lastIndex(ep.events,'implemented'))throw err('Confirm the clinical outcome after the intervention before resolving.');
      ep.resolvedAt=nowMs;ep.outcome=ep.events[oc].text;
    }
    if(to==='reopened'){
      // One open ticket per patient per problem: a newer open ticket is continued instead.
      const dup=openDuplicate(state,ep.patientId,ep.category,ep.id,(ep.answers||{}).stoma);
      if(dup)throw Object.assign(err('An open ticket already exists for this problem: '+dup.ref+'. Continue that ticket instead.'),{duplicate:dup.ref});
      ep.resolvedAt=null;
    }
    const from=ep.status;ep.status=to;
    ep.nextAction=to==='resolved'?'':i.nextAction;ep.nextOwner=to==='resolved'?'':i.nextOwner;
    ep.reassessAt=i.reassessAt||null;
    if(isStoma(user)&&!ep.stomaOwner)ep.stomaOwner=user.name;
    ep.events.push({id:uid('ev'),type:'status',at:nowMs,...stamp(user),channel:'shared',from,to,
      reason:i.reason,nextAction:ep.nextAction,nextOwner:ep.nextOwner,reassessAt:ep.reassessAt});
    audit(state,user,'episode.status',ep.ref,from+'→'+to,nowMs);
    return ep;
  }
  /* CommCare stopped the service while a ticket was open: nobody there can acknowledge
     or carry out instructions any more, so the usual steps to Resolved cannot be
     completed. The Stoma Care Team closes the ticket directly, saying how it ended. */
  function closeStopped(state,user,ep,info,nowMs){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only the Stoma Care Team can close this ticket.');
    const p=(state.patients||[]).find(x=>x.id===ep.patientId);
    if(!serviceStopped(p))throw err('CommCare still look after this patient — close the ticket through its usual steps.');
    if(!OPEN(ep.status))throw err('This ticket is already closed.');
    const how=String((info||{}).outcome||'').trim();need(how,'Say how it ended.');
    const from=ep.status;
    Object.assign(ep,{status:'resolved',resolvedAt:nowMs,outcome:how,nextAction:'',nextOwner:'',reassessAt:null,stomaOwner:ep.stomaOwner||user.name});
    ep.events.push({id:uid('ev'),type:'status',at:nowMs,...stamp(user),channel:'shared',from,to:'resolved',
      reason:'CommCare stopped the service. '+how,nextAction:'',nextOwner:'',reassessAt:null});
    audit(state,user,'episode.status',ep.ref,from+'→resolved · service stopped',nowMs);
    return ep;
  }
  /* An easy problem CommCare put right themselves: the draft is closed at once and kept on
     record with what was wrong. Nothing is sent, and nobody is notified. */
  function closeFixed(state,user,ep,nowMs){
    if(!isCommCare(user)||!(ROLES[user.role]||{}).canAct)throw err('Only CommCare close a problem this way.');
    const p=(state.patients||[]).find(x=>x.id===ep.patientId);
    if(!canSeePatient(user,p))throw err('You do not have access to this patient.');
    if(ep.status!=='draft')throw err('This ticket has already been sent — continue it instead.');
    const x=easyFix(state,p,{answers:ep.answers,flags:ep.flags,id:ep.id},nowMs);
    if(x.state!=='offer')throw err('This cannot be closed as fixed. '+(x.why||(x.missing?'Answer first: '+x.missing.join(', ')+'.':'Send the ticket instead.')));
    ep.fixed={at:nowMs,...stamp(user),causes:x.wrong.slice()};
    Object.assign(ep,{status:'resolved',resolvedAt:nowMs,outcome:causes(x.wrong,ep.answers,true).replace(/^./,c=>c.toUpperCase())+'.',nextAction:'',nextOwner:'',reassessAt:null,dueBy:null});
    ep.events.push({id:uid('ev'),type:'status',at:nowMs,...stamp(user),channel:'shared',from:'draft',to:'resolved',
      reason:'Fixed by CommCare, no ticket needed. '+ep.outcome,nextAction:'',nextOwner:'',reassessAt:null});
    audit(state,user,'episode.fixed',ep.ref,x.wrong.join(', '),nowMs);
    return ep;
  }
  /* Problems of this patient that CommCare put right, newest first. */
  const fixesOf=(state,patientId,exceptId)=>(state.episodes||[]).filter(e=>e.fixed&&e.patientId===patientId&&e.id!==exceptId).sort((a,b)=>b.fixed.at-a.fixed.at);
  function addEvent(state,user,ep,type,data,nowMs){
    if(!(ROLES[user.role]||{}).canAct)throw err('Read-only access.');
    const p=state.patients.find(x=>x.id===ep.patientId);
    if(!canSeePatient(user,p))throw err('You do not have access to this patient.');
    if(!OPEN(ep.status))throw err(ep.fixed?FIXED_MSG:CLOSED_MSG);
    const d=data||{};
    const channel=d.channel==='internal'?'internal':'shared';
    if(channel==='internal'&&!isStoma(user))throw err('Only the Stoma Care Team can write internal notes.');
    const ev={id:uid('ev'),type,at:nowMs,...stamp(user),channel,text:String(d.text||'').trim()};
    const pics=Array.isArray(d.photos)?d.photos.filter(x=>x&&String(x.src||'').trim()):[];
    if(pics.length>REPLY_PHOTOS_MAX)throw err('Send up to '+REPLY_PHOTOS_MAX+' photographs with one reply.');
    if(pics.length&&type==='acknowledged')throw err('Add photographs to a reply instead.');
    switch(type){
      case 'message':if(!ev.text&&!pics.length)throw err('Write the reply, or add a photograph.');break;
      case 'instruction':
        if(!isStoma(user))throw err('Only the Stoma Care Team issues specialist instructions.');
        if(channel==='internal')throw err('Instructions are shared with CommCare.');
        if(!d.confirmShare)throw err('Confirm that these instructions are to be shared with CommCare.');
        need(ev.text,'Write the instructions.');break;
      case 'acknowledged':{
        if(!isCommCare(user))throw err('CommCare acknowledges the instructions.');
        const li=lastIndex(ep.events,'instruction');if(li<0)throw err('There are no instructions to acknowledge.');
        if(ep.events.some((e,k)=>k>li&&e.type==='acknowledged'))throw err('These instructions are already acknowledged.');
        ev.text=ev.text||'Instructions acknowledged.';break;}
      case 'implemented':{
        if(!isCommCare(user))throw err('CommCare records the intervention.');
        const li=lastIndex(ep.events,'instruction');
        if(!ep.events.some((e,k)=>k>li&&e.type==='acknowledged'))throw err('Acknowledge the instructions first.');
        need(ev.text,'Describe what was done.');break;}
      case 'outcome':need(ev.text,'Describe the clinical outcome.');
        if(lastIndex(ep.events,'implemented')<0)throw err('Record the intervention before the outcome.');break;
      case 'info':if(!isCommCare(user))throw err('CommCare provides the requested information.');need(ev.text,'Write the information provided.');break;
      default:throw err('Unknown entry.');
    }
    if(isCommCare(user)&&!ep.commcareOwner)ep.commcareOwner=user.name;
    // Photographs sent with the reply join the ticket's photographs, linked to it.
    if(pics.length){
      ev.photoIds=pics.map(x=>{
        const taken=Number(x.takenAt);
        const ph={id:uid('ph'),patientRef:p.idCard,episodeRef:ep.ref,category:'extra',takenAt:Number.isFinite(taken)&&taken>0?Math.min(taken,nowMs):nowMs,uploadedAt:nowMs,
          ...stamp(user),description:String(x.description||'').trim(),src:String(x.src),channel,eventId:ev.id};
        ep.photos.push(ph);return ph.id;
      });
    }
    ep.events.push(ev);
    audit(state,user,'episode.'+type,ep.ref,channel+(pics.length?' · '+pics.length+' photograph'+(pics.length===1?'':'s'):''),nowMs);
    return ev;
  }
  /* “Is this a complication?”, answered by the Stoma Care Team about a word on the ticket
     (assets/complication-flow.js). A complication itself is kept on the patient's profile in the
     Stoma Roster, never here; a No stays on the ticket, so it is not asked again. CommCare see
     neither. no: the words that are not one; what: a few words for the audit. */
  function complicationAnswer(state,user,ep,no,what,nowMs){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only the Stoma Care Team can answer this.');
    if(!OPEN(ep.status))throw err(ep.fixed?FIXED_MSG:CLOSED_MSG);
    const l=[...new Set((no||[]).map(x=>String(x).trim()).filter(Boolean))];
    if(l.length)ep.notComplications=l;else delete ep.notComplications;
    audit(state,user,'episode.complication',ep.ref,what,nowMs);
  }
  const REPLY_PHOTOS_MAX=4;
  const CLOSED_MSG='This ticket is closed — it stays here for reference. Reopen it to add to it.';
  const FIXED_MSG='CommCare put this right without a ticket. If it is back, open a new ticket.';
  function addPhoto(state,user,ep,photo,nowMs){
    if(!(ROLES[user.role]||{}).canAct)throw err('Read-only access.');
    const p=state.patients.find(x=>x.id===ep.patientId);
    if(!canSeePatient(user,p))throw err('You do not have access to this patient.');
    if(!OPEN(ep.status))throw err(ep.fixed?FIXED_MSG:CLOSED_MSG);
    if(!P[photo.category])throw err('Choose what the photograph shows.');
    if(!photo.takenAt)throw err('Enter when the photograph was taken.');
    if(photo.takenAt>nowMs+60000)throw err('The photograph cannot be taken in the future.');
    const channel=photo.channel==='internal'&&isStoma(user)?'internal':'shared';
    if(channel==='shared'&&isStoma(user)&&!photo.confirmShare)throw err('Confirm that this photograph is to be shared with CommCare.');
    const ph={id:uid('ph'),patientRef:p.idCard,episodeRef:ep.ref,category:photo.category,takenAt:photo.takenAt,uploadedAt:nowMs,
      ...stamp(user),description:String(photo.description||'').trim(),src:photo.src||'',channel};
    ep.photos.push(ph);
    ep.events.push({id:uid('ev'),type:'photo',at:nowMs,...stamp(user),channel,photoId:ph.id,text:'Photograph uploaded — '+P[ph.category]+'.'});
    audit(state,user,'episode.photo',ep.ref,ph.category,nowMs);
    return ph;
  }
  const PHOTO_STALE_HOURS=72;
  function photosOutdated(ep,nowMs){
    if(!OPEN(ep.status)||!ep.photos.length)return false;
    const latest=Math.max(...ep.photos.map(p=>p.takenAt));
    return nowMs-latest>PHOTO_STALE_HOURS*3600000;
  }

  /* ── Care plans ────────────────────────────────────────────────────── */
  function issueCarePlan(state,user,patientId,plan,nowMs){
    if(!isStoma(user))throw err('Only the Stoma Care Team issues care plans.');
    const p=state.patients.find(x=>x.id===patientId);if(!p)throw err('Patient not found.');
    checkedFirst(p);
    need(plan&&plan.summary,'Summarise what changed in this version.');
    const secs=plan.sections||{};
    if(!Object.values(secs).some(v=>String(v||'').trim()))throw err('The care plan is empty.');
    p.carePlans=p.carePlans||[];
    const v={version:p.carePlans.length+1,summary:plan.summary,sections:{...secs},...stamp(user),at:nowMs,acks:[],implemented:[]};
    p.carePlans.push(v);
    audit(state,user,'careplan.issued',p.id,'V'+v.version,nowMs);
    return v;
  }
  const currentPlan=p=>(p&&p.carePlans&&p.carePlans.length)?p.carePlans[p.carePlans.length-1]:null;
  function acknowledgeCarePlan(state,user,patientId,version,nowMs){
    const p=state.patients.find(x=>x.id===patientId);
    if(!isCommCare(user)||!canSeePatient(user,p))throw err('Only the assigned CommCare service acknowledges care plans.');
    const v=(p.carePlans||[]).find(x=>x.version===version);if(!v)throw err('No such version.');
    if(v!==currentPlan(p))throw err('Only the current care plan can be acknowledged.');
    if(v.acks.some(a=>a.by===user.id))throw err('You have already acknowledged this version.');
    v.acks.push({...stamp(user),at:nowMs});
    audit(state,user,'careplan.acknowledged',p.id,'V'+version,nowMs);
  }
  /* Line-level comparison of two versions, per section. */
  function compareCarePlans(a,b){
    const keys=[...new Set(Object.keys((a&&a.sections)||{}).concat(Object.keys((b&&b.sections)||{})))];
    return keys.map(k=>{
      const A=String(((a||{}).sections||{})[k]||'').split('\n').map(s=>s.trim()).filter(Boolean);
      const B=String(((b||{}).sections||{})[k]||'').split('\n').map(s=>s.trim()).filter(Boolean);
      return {section:k,removed:A.filter(x=>!B.includes(x)),added:B.filter(x=>!A.includes(x)),same:B.filter(x=>A.includes(x))};
    });
  }

  /* ── Independence ──────────────────────────────────────────────────── */
  const IND_TASKS={empty:'Emptying the pouch',remove:'Removing the appliance',clean:'Cleaning the peristomal skin',measure:'Measuring the stoma',
    cut:'Cutting the flange',apply:'Applying the appliance',recognise:'Recognising complications',supplies:'Managing supplies'};
  const IND_LEVELS={independent:'Independent',supervision:'Requires supervision',assistance:'Requires assistance',dependent:'Fully dependent',
    caregiver:'Managed by caregiver',na:'Not applicable'};
  const IND_SCORE={independent:3,supervision:2,assistance:1,dependent:0,caregiver:0};
  function recordIndependence(state,user,patientId,scores,barriers,nowMs){
    if(!(ROLES[user.role]||{}).canAct)throw err('Read-only access.');
    const p=state.patients.find(x=>x.id===patientId);
    if(!canSeePatient(user,p))throw err('You do not have access to this patient.');
    const missing=Object.keys(IND_TASKS).filter(k=>!IND_LEVELS[(scores||{})[k]]);
    if(missing.length)throw err('Assess every task: '+missing.map(k=>IND_TASKS[k]).join(', ')+'.');
    p.independence=p.independence||[];
    const rec={at:nowMs,...stamp(user),scores:{...scores},barriers:String(barriers||'').trim()};
    p.independence.push(rec);
    audit(state,user,'independence.recorded',p.id,'',nowMs);
    return rec;
  }
  function independenceScore(rec){
    if(!rec)return null;
    const vals=Object.values(rec.scores).filter(v=>v in IND_SCORE);
    return vals.length?Math.round(vals.reduce((s,v)=>s+IND_SCORE[v],0)/(vals.length*3)*100):null;
  }

  /* ── Notifications and dashboard ───────────────────────────────────── */
  function lastOf(ep,type){const i=lastIndex(ep.events,type);return i<0?null:{i,ev:ep.events[i]};}
  function notifications(state,user,nowMs){
    const out=[];const push=(kind,tone,ep,text)=>out.push({kind,tone,ref:ep&&ep.ref,episodeId:ep&&ep.id,patientId:ep&&ep.patientId,text});
    const eps=(state.episodes||[]).map(e=>episodeView(user,e,state)).filter(Boolean);
    // Added by CommCare and sent (a draft is still theirs to finish): the team check who it is.
    const unknown=new Set(isStoma(user)?(state.patients||[]).filter(awaitingCheck).map(p=>p.id):[]),shown=new Set();
    eps.forEach(ep=>{
      if(!OPEN(ep.status))return;
      if(ep.level==='red')push('urgent','red',ep,'Urgent clinical concern');
      if(unknown.has(ep.patientId)){shown.add(ep.patientId);if(ep.status!=='draft')push('newpatient','orange',ep,'CommCare added this patient: check who it is');}
      if(ep.status==='submitted'){push('new','blue',ep,'New referral awaiting review');if(ep.dueBy&&nowMs>ep.dueBy)push('unreviewed','red',ep,'Referral not reviewed within the response time');}
      if(ep.status==='awaiting_info')push('info','orange',ep,'Additional information requested');
      if(ep.status==='reopened')push('reopened','pink',ep,'Ticket reopened');
      const ins=lastOf(ep,'instruction');
      if(ins&&!ep.events.some((e,k)=>k>ins.i&&e.type==='acknowledged'))push('unack','yellow',ep,'Instructions not yet acknowledged');
      else if(ins&&!ep.events.some((e,k)=>k>ins.i&&e.type==='implemented'))push('impl','yellow',ep,'Intervention outstanding');
      if(ep.reassessAt&&nowMs>ep.reassessAt)push('overdue','red',ep,'Reassessment overdue');
      if(!ep.stomaOwner&&ep.status!=='draft')push('noowner','orange',ep,'No Stoma Care nurse allocated');
      if(photosOutdated(ep,nowMs))push('photos','orange',ep,'Photographs over '+PHOTO_STALE_HOURS+' h old — updated assessment needed');
    });
    (state.patients||[]).forEach(p=>{
      const v=patientView(user,p);if(!v)return;
      if(isCommCare(user)&&!isActivePatient(p))return;   // CommCare: active patients only
      if(isCommCare(user)&&p.referral&&p.referral.status==='published'&&!p.referral.ackAt)out.push({kind:'referral',tone:'blue',patientId:p.id,text:'New discharge referral to acknowledge — '+p.idCard});
      const theirs=eps.filter(e=>e.patientId===p.id),putRight=theirs.length>0&&theirs.every(e=>e.fixed);   // nothing was sent
      if(unknown.has(p.id)&&!shown.has(p.id)&&!putRight)out.push({kind:'newpatient',tone:'orange',patientId:p.id,text:'CommCare '+p.added.service+' added this patient: check who it is — '+p.idCard});
      if(isStoma(user)&&serviceStopped(p)&&!p.referral.stopNotedAt)out.push({kind:'stopped',tone:'orange',patientId:p.id,text:stopText(p.referral)+' — '+p.idCard});
      const cp=currentPlan(p);
      if(cp&&p.referral&&p.referral.status==='published'&&!cp.acks.length&&(isCommCare(user)||isStoma(user)))
        out.push({kind:'careplan',tone:'purple',patientId:p.id,text:'Care plan V'+cp.version+' not yet acknowledged — '+p.idCard});
    });
    return out;
  }
  function dashboard(state,user,nowMs){
    const eps=(state.episodes||[]).map(e=>episodeView(user,e,state)).filter(Boolean);
    const n=notifications(state,user,nowMs);
    const count=f=>eps.filter(f).length;
    return {
      newReferrals:n.filter(x=>x.kind==='referral').length+count(e=>e.status==='submitted'),
      active:count(e=>OPEN(e.status)&&e.status!=='draft'),
      awaitingSpecialist:count(e=>['submitted','under_review','reopened'].includes(e.status)),
      awaitingCommCare:count(e=>e.status==='awaiting_info'),
      adviceAwaiting:count(e=>e.status==='advice_issued'),
      monitoring:count(e=>e.status==='monitoring'),
      overdue:n.filter(x=>x.kind==='overdue'||x.kind==='unreviewed').length,
      escalated:count(e=>e.status==='escalated'),
      resolved:count(e=>e.status==='resolved'&&!e.fixed),
      fixed:count(e=>!!e.fixed),
      reopened:count(e=>e.status==='reopened'),
      carePlanAcks:n.filter(x=>x.kind==='careplan').length,
      drafts:count(e=>e.status==='draft')
    };
  }
  /* A Stoma Care nurse takes a ticket (or takes it over from a colleague). Shared
     with CommCare so they know who is handling it. */
  function allocate(state,user,ep,nowMs){
    if(!isStoma(user)||!(ROLES[user.role]||{}).canAct)throw err('Only a Stoma Care nurse can take a ticket.');
    if(!ep||!OPEN(ep.status)||ep.status==='draft')throw err('Only a submitted, open ticket can be taken.');
    if(ep.stomaOwner===user.name)throw err('This ticket is already yours.');
    const from=ep.stomaOwner||'';
    ep.stomaOwner=user.name;
    ep.events.push({id:uid('ev'),type:'allocated',at:nowMs,...stamp(user),channel:'shared',
      text:'Stoma Care nurse: '+user.name+(from?' (taken over from '+from+')':'')+'.'});
    audit(state,user,'episode.allocated',ep.ref,(from||'—')+'→'+user.name,nowMs);
    return ep;
  }
  /* Whose move it is, by status. Drafts wait for CommCare to submit. */
  const TURN={draft:'commcare',submitted:'stoma',under_review:'stoma',awaiting_info:'commcare',advice_issued:'commcare',
    monitoring:'monitoring',escalated:'stoma',reopened:'stoma'};
  const TAGS={urgent:'Urgent',new:'New',unreviewed:'Past response time',info:'Information requested',reopened:'Reopened',
    unack:'Not acknowledged',impl:'Intervention outstanding',overdue:'Reassessment overdue',noowner:'No nurse allocated',photos:'Photos over 72 h',newpatient:'New patient to check'};
  const TONE_RANK={red:0,orange:1,pink:2,yellow:3,blue:4,purple:5};
  /* The work list, one entry per ticket (not one per reason): 'mine' is what this
     account's side must act on, 'waiting' is with the other side, 'monitoring' is
     being watched. Patient-level items (acknowledgements) come separately. */
  function attention(state,user,nowMs){
    const notes=notifications(state,user,nowMs),by={};
    notes.forEach(n=>{if(n.episodeId)(by[n.episodeId]=by[n.episodeId]||[]).push(n);});
    const side=isCommCare(user)?'commcare':'stoma';
    const ours=n=>!n.episodeId&&(n.kind==='stopped'||n.kind==='newpatient');   // about a patient, and the Stoma Care Team's to do
    const out={mine:[],waiting:[],monitoring:[],patients:notes.filter(n=>!n.episodeId&&!ours(n)),stopped:notes.filter(ours)};
    const stoppedFor=new Set(side==='stoma'?(state.patients||[]).filter(serviceStopped).map(p=>p.id):[]);
    (state.episodes||[]).map(e=>episodeView(user,e,state)).filter(Boolean).filter(e=>OPEN(e.status)).forEach(ep=>{
      const reasons=by[ep.id]||[];
      const overdue=reasons.some(r=>r.kind==='overdue'||r.kind==='unreviewed');
      const tone=reasons.reduce((t,r)=>(TONE_RANK[r.tone]??9)<(TONE_RANK[t]??9)?r.tone:t,'');
      const tags=reasons.map(r=>({kind:r.kind,tone:r.tone,label:TAGS[r.kind]||r.text,text:r.text}));
      if(ep.status==='draft')tags.push({kind:'draft',tone:'blue',label:'Draft — not yet submitted',text:'Draft referral: complete it, then submit it.'});
      // CommCare stopped the service: the ticket is the Stoma Care Team's to close.
      const stopped=stoppedFor.has(ep.patientId);
      if(stopped)tags.unshift({kind:'stopped',tone:'orange',label:'CommCare service stopped',text:'CommCare stopped the service for this patient — close the ticket or follow up directly.'});
      const item={ep,tone:tone||(tags[0]&&tags[0].tone)||'',overdue,tags};
      // A draft logged from a CommCare email is the Stoma Care Team's to finish.
      const turn=ep.status==='draft'&&(ep.events[0]||{}).relayedBy?'stoma':TURN[ep.status];
      if(turn===side||(turn==='monitoring'&&overdue)||(side==='stoma'&&ep.level==='red')||stopped||reasons.some(r=>r.kind==='newpatient'))out.mine.push(item);
      else if(turn==='monitoring')out.monitoring.push(item);
      else out.waiting.push(item);
    });
    const due=e=>Math.min(e.dueBy||Infinity,e.reassessAt||Infinity);
    const last=e=>Math.max(e.openedAt||0,...(e.events||[]).map(v=>v.at||0));
    // RED tickets first, then the most serious reason, the earliest deadline, the latest activity.
    const red=x=>x.ep.level==='red'?0:1,num=v=>Number.isFinite(v)?v:9e15;
    const order=(a,b)=>(red(a)-red(b))||((TONE_RANK[a.tone]??9)-(TONE_RANK[b.tone]??9))||(num(due(a.ep))-num(due(b.ep)))||(last(b.ep)-last(a.ep));
    out.mine.sort(order);out.waiting.sort(order);out.monitoring.sort(order);
    // Acknowledgements are CommCare's to do; the Stoma Care side only watches them.
    out.patientsToAct=side==='commcare'?out.patients:out.stopped;
    return out;
  }
  function filterEpisodes(state,user,f){
    const q=f||{};
    return (state.episodes||[]).map(e=>episodeView(user,e,state)).filter(Boolean).filter(e=>{
      const p=state.patients.find(x=>x.id===e.patientId)||{};
      if(q.status&&e.status!==q.status)return false;
      if(q.category&&e.category!==q.category&&!(e.form===2&&problemsOf(e).includes(q.category)))return false;
      if(q.priority&&e.priority!==q.priority)return false;
      if(q.nurse&&![e.commcareOwner,e.stomaOwner,e.referringNurse].some(n=>String(n||'').toLowerCase().includes(String(q.nurse).toLowerCase())))return false;
      if(q.text){const t=String(q.text).toLowerCase().trim(),name=((p.firstName||'')+' '+(p.surname||'')).toLowerCase();
        if(!String(e.ref).toLowerCase().includes(t)&&!String(p.idCard||'').toLowerCase().includes(t)&&!name.includes(t))return false;}
      if(q.from&&e.openedAt<q.from)return false;
      if(q.to&&e.openedAt>q.to)return false;
      return true;
    }).sort((a,b)=>b.openedAt-a.openedAt);
  }

  /* ── Audit measures (definitions only — computed from recorded timestamps) ── */
  function timeline(ep,type){const e=ep.events.find(x=>x.type===type||(x.type==='status'&&x.to===type));return e?e.at:null;}
  function measures(state){
    // Put right by CommCare and never sent: counted on their own, not as tickets.
    const eps=(state.episodes||[]).filter(e=>e.status!=='draft'&&!e.fixed);
    const mins=(a,b)=>a!=null&&b!=null&&b>=a?Math.round((b-a)/60000):null;
    const med=arr=>{const v=arr.filter(x=>x!=null).sort((a,b)=>a-b);if(!v.length)return null;const m=Math.floor(v.length/2);return v.length%2?v[m]:Math.round((v[m-1]+v[m])/2);};
    const rows=eps.map(ep=>{
      const submitted=timeline(ep,'submitted'),advice=(ep.events.find(e=>e.type==='instruction')||{}).at;
      const ack=(ep.events.find(e=>e.type==='acknowledged')||{}).at,impl=(ep.events.find(e=>e.type==='implemented')||{}).at;
      const firstPhoto=ep.photos.length?Math.min(...ep.photos.map(p=>p.takenAt)):null;
      const nurses=new Set(ep.events.filter(e=>e.channel==='shared').map(e=>e.by));
      return {ref:ep.ref,referralToAdvice:mins(submitted,advice),adviceToAck:mins(advice,ack),adviceToImpl:mins(advice,impl),
        photoToReferral:mins(firstPhoto,submitted),toResolution:mins(submitted,ep.resolvedAt),nurses:nurses.size,
        reopened:ep.events.some(e=>e.type==='status'&&e.to==='reopened'),complete:formComplete(ep)};
    });
    return {episodes:rows.length,
      medianReferralToAdviceMin:med(rows.map(r=>r.referralToAdvice)),
      medianAdviceToImplementationMin:med(rows.map(r=>r.adviceToImpl)),
      medianToResolutionMin:med(rows.map(r=>r.toResolution)),
      medianPhotoToReferralMin:med(rows.map(r=>r.photoToReferral)),
      reopened:rows.filter(r=>r.reopened).length,
      completeReferrals:rows.filter(r=>r.complete).length,
      fixedByCommCare:(state.episodes||[]).filter(e=>e.fixed).length,
      rows};
  }

  return {ROLES,STATUSES,TRANSITIONS,CATEGORIES,FIELDS:F,PHOTO_TYPES:P,RED_FLAGS,AMBER_FLAGS,LEVELS,CHECKLIST,SERVICE_HOURS,RESPONSE_MINUTES,
    IND_TASKS,IND_LEVELS,PHOTO_STALE_HOURS,setIdFactory,relayAs,serviceStopped,closeStopped,
    isStoma,isCommCare,isAuditor,mayTransition,allowedTransitions,escalationLevel,checklistProblems,missingFields,missingPhotos,
    addWorkingMinutes,nextEpisodeRef,canSeePatient,patientView,followupOf,isActivePatient,followupLabel,episodeView,eventVisible,complicationAnswer,searchById,updateLetter,referToCommCare,acknowledgeReferral,
    recordDischarge,STOP_REASONS,stopService,noteServiceStopped,stopText,REPLY_PHOTOS_MAX,
    STOMA_TYPES,NEW_PATIENT,newPatientDetails,newPatientProblems,newPatientRows,awaitingCheck,registerMatches,linkNewPatient,registerNewPatient,stomaKey,typedStomas,sameId:(a,b)=>idNorm(a)===idNorm(b),
    openDuplicate,createEpisode,updateDraft,setStatus,addEvent,addPhoto,photosOutdated,issueCarePlan,currentPlan,acknowledgeCarePlan,compareCarePlans,
    recordIndependence,independenceScore,notifications,dashboard,attention,allocate,TURN,filterEpisodes,measures,audit,
    FORM_PROBLEMS,FORM_TICKS,PROBLEM_ORDER,PLAIN_AMBER,FORM_QUESTIONS:Q,assessed,asksAmount,FORM_ORDER,problemsOf,mainProblem,prepareForm,formMissing,
    formPhotoSlots,formMissingPhotos,referralGaps,formComplete,describeLength,outputKind,stomaChoices,stomaNames,stomaNumber,placeOf,placeOnFile,saveForm,answerText,formRows,formSummary,issueText,
    CHECKS,checksFor,checksWrong,checkTip,beltOnFile,systemOnFile,easyFix,lastFix,closeFixed,fixesOf,FIX_AGAIN_DAYS,
    APPLIANCE_LIST,applianceOnFile,applianceNames,applianceText,sameAppliance,applianceKind,systemOfNames,fitsSystem,addAppliance};
});
