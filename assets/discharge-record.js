/* Recorded-patient discharge letters. The standalone letter keeps its manual
   wizard; a registry snapshot has one section and one assessment per stoma. */
var dischargeRecord=null;
var recordedStomas=[];
var recordAssessmentIndex=0;
var recordLoadError='';

function recordedStomaLabel(stoma){
  return 'Stoma '+stoma.number+' — '+(stoma.mucusFistula?'Mucus fistula':(stoma.type||'Type not recorded'))+
    (stoma.location?' ('+stoma.location+')':'');
}
// The heading used on the LETTER itself (body stoma title and care-plan title):
// the type and location only, without the "Stoma N — " number prefix. The wizard
// tabs still use recordedStomaLabel so numbering helps navigation there.
function recordedStomaHeading(stoma){
  return (stoma.mucusFistula?'Mucus fistula':(stoma.type||'Type not recorded'))+
    (stoma.location?' ('+stoma.location+')':'');
}
function recordedComplicationText(c){
  var text=String(c.text||'');
  if(c.note)text+=' — '+c.note;
  if(c.trend&&c.trend!=='noted')text+=' ('+c.trend+')';
  return text;
}
// The discharge letter names the operation but NOT the diagnosis / indication — a
// patient may not know or may not wish to know their diagnosis, and the letter
// must not disclose it. Strip a "for / due to / secondary to <condition>" clause
// while keeping the procedure and any "with … formation". The nurse can still edit.
function stripIndication(text){
  var t=String(text||'');
  t=t.replace(/\s+(?:for|due to|secondary to|because of|owing to)\s+[^.,;]*?(?=\s+with\b|,|;|\.|$)/ig,'');
  return t.replace(/\s{2,}/g,' ').replace(/\s+([.,;])/g,'$1').trim();
}
// Tidy the procedure so it reads naturally inside "… underwent <procedure> on <date>":
//  • drop a trailing "performed"/"was performed" and any trailing full stop (the
//    sentence already says it was performed);
//  • lower-case the first word when it is an ordinary capitalised word (e.g.
//    "Defunctioning" → "defunctioning"), but leave acronyms ("AP") and eponyms
//    with an apostrophe ("Hartmann's") untouched.
function normalizeProcedure(text){
  var t=String(text||'').trim();
  t=t.replace(/[\s,]*\b(?:was\s+)?performed\b[.\s]*$/i,'');  // "… performed." tail
  t=t.replace(/[.\s]+$/,'').trim();                          // any remaining trailing stop
  var first=(t.match(/^(\S+)/)||[])[1]||'';
  if(/^[A-Z][a-z]+$/.test(first))t=first.charAt(0).toLowerCase()+t.slice(1);
  return t;
}
function recordedRodText(rod){
  if(!rod)return '';
  if(rod.removedDate)return 'Rod removed on '+_fmtDate(rod.removedDate)+'.';
  if(rod.inSitu)return 'Rod in situ'+(rod.removalDate?', due for removal on '+_fmtDate(rod.removalDate):' — removal date not recorded')+'.';
  return '';
}
function prefillRecordedLetter(){
  var token=new URLSearchParams(location.search).get('record');
  if(!token)return false;
  try{
    var data=JSON.parse(sessionStorage.getItem('stoma-discharge:'+token)||'null');
    if(!data||data.version!==1||!data.patient||!Array.isArray(data.stomas)||!data.stomas.length)
      throw Error('The recorded discharge details are unavailable. Close this tab and reopen the discharge letter from the patient record.');
    dischargeRecord=data;
    var patient=data.patient,master=WZ;
    ['title','fname','sname','id','consultant'].forEach(function(key){master[key]=String(patient[key]||'');});
    recordedStomas=data.stomas.map(function(stoma){
      resetWZ();
      ['title','fname','sname','id','consultant'].forEach(function(key){WZ[key]=master[key];});
      WZ.type=_mapStomaType(stoma.type);
      WZ.subtype=_mapSubtype(stoma.type);
      WZ.procedure=normalizeProcedure(stripIndication(stoma.operation));
      WZ.opdate=String(stoma.operationDate||'');
      _prefillAppliances((stoma.appliances||[]).join('|'),(stoma.accessories||[]).join('|'));
      // Preserve the known system even if a catalogue name cannot be matched.
      WZ.system=stoma.system||WZ.system;
      WZ.nextChange=String(stoma.flangeDue||'');
      WZ.applianceFromRecord=true;
      WZ.rodInSitu=stoma.rod&&stoma.rod.inSitu?'yes':'no';
      WZ.rodRemovalDate=stoma.rod&&stoma.rod.removalDate||'';
      WZ.rodRemovedDate=stoma.rod&&stoma.rod.removedDate||'';
      WZ.rodFromRecord=true;
      WZ.urostomyStents=''; // Unknown is distinct from a recorded/confirmed No.
      WZ.peristomalSkin=(stoma.complications||[]).filter(function(c){
        return /peristomal|excoriation|dermatitis|skin redness|maceration/i.test(c.text||'');
      }).map(function(c){return c.text;}).join('; ');
      return {record:stoma,wizard:WZ};
    });
    WZ=master;
    // A letter for community care opens already addressed to the community nurses.
    var greet=document.querySelector('.fld-salutation');
    if(greet&&data.greeting&&[].some.call(greet.options,function(o){return o.value===data.greeting;}))greet.value=data.greeting;
    var hint=document.querySelector('.toolbar .hint');
    if(hint)hint.textContent='Review each recorded stoma, complete its discharge assessment and teaching details, then save or print.';
    applyRecordedLetter();
  }catch(e){
    recordLoadError=e.message||'Could not read the discharge details.';
    document.querySelector('.body').textContent=recordLoadError;
    document.getElementById('planList').innerHTML='';
    // An unavailable snapshot must not turn into an unrelated blank letter.
    document.querySelectorAll('.toolbar .actions > button').forEach(function(button){
      if(button.textContent!=='Clear')button.disabled=true;
    });
  }
  return true;
}
function withRecordedStoma(index,action){
  var saved={wizard:WZ,type:curType,system:curSystem,outlet:curOutlet,base:curBaseplateKind};
  var state=recordedStomas[index];
  try{
    WZ=clone(state.wizard);
    ['title','fname','sname','id','consultant','teaching','teachingWith'].forEach(function(key){WZ[key]=saved.wizard[key];});
    curType=WZ.type;
    curSystem=WZ.system;
    var bag=primaryBag(),one=CAT.onePiece[parseInt(WZ.onePieceIdx,10)]||null;
    var base=CAT.baseplates[parseInt(WZ.baseplateIdx,10)]||null;
    curOutlet=state.record.outlet||(bag&&bag.outlet)||(one&&one.outlet)||'';
    curBaseplateKind=base&&base.kind||'';
    return action(state);
  }finally{
    WZ=saved.wizard;curType=saved.type;curSystem=saved.system;curOutlet=saved.outlet;curBaseplateKind=saved.base;
  }
}
function recordedReviewHTML(){
  if(recordLoadError)return '<p class="wz-record-missing">'+_esc(recordLoadError)+'</p>';
  var html='<p class="wz-cap">These details are filled from the saved patient record and handover.</p>';
  recordedStomas.forEach(function(state,index){
    var s=state.record,w=state.wizard;
    html+='<section class="wz-record-card"><h3>'+_esc(recordedStomaLabel(s))+'</h3>'+
      recordedOperationField(index,w)+
      (s.findings?'<p class="wz-cap"><strong>Recorded operative findings (not printed):</strong> '+_esc(s.findings)+'</p>':'')+
      '<p class="wz-cap">Write the <strong>procedure only</strong> — do <strong>not</strong> include the diagnosis / indication (e.g. “for rectal tumour”); the patient may not wish to know it, and the letter must not disclose it.'+(s.operationDate?' Operation date: '+_esc(_fmtDate(s.operationDate)):'')+'</p>'+
      '<p class="'+(s.appliance?'':'wz-record-missing')+'"><strong>Appliance &amp; accessories:</strong> '+
      _esc(s.appliance||'No current appliance recorded — update the stoma record before discharge.')+'</p>';
    if(s.flangeDue)html+='<p><strong>Next flange change (on the handover):</strong> '+_esc(_fmtDate(s.flangeDue))+' — the letter leaves a blank line to write it by hand.</p>';
    if((s.complications||[]).length)html+='<p><strong>Open complications:</strong> '+
      _esc(s.complications.map(recordedComplicationText).join('; '))+'</p>';
    var rod=recordedRodText(s.rod);
    if(rod)html+='<p><strong>'+_esc(rod)+'</strong></p>';
    html+='</section>';
  });
  if((dischargeRecord.unassignedComplications||[]).length)html+='<p><strong>Other recorded complications (stoma not specified):</strong> '+
    _esc(dischargeRecord.unassignedComplications.map(recordedComplicationText).join('; '))+'</p>';
  if(dischargeRecord.unassignedRod)html+='<p><strong>Rod (stoma not specified):</strong> '+_esc(recordedRodText(dischargeRecord.unassignedRod))+'</p>';
  return html;
}
// The operation summary box (required). Shown on the review page, and on the
// assessment page of a single-stoma letter whose record has no operation.
function recordedOperationField(index,w){
  return '<div class="wz-field"><label for="record-operation-'+index+'">Operation summary'+'<span class="wz-req" aria-hidden="true"> *</span>'+'</label><textarea id="record-operation-'+index+'" data-req="record-operation-'+index+'" required aria-required="true" rows="3" placeholder="e.g. Hartmann’s procedure with end colostomy formation" oninput="recordSetOperation('+index+',\'procedure\',this.value)">'+_esc(w.procedure||'')+'</textarea></div>';
}
// Every discharge entry is required. What is still empty, per stoma:
function recordedStomaMissing(index){
  var state=recordedStomas[index];if(!state)return [];
  var s=state.record,w=state.wizard,out=[],many=recordedStomas.length>1;
  var pre=many?recordedStomaLabel(s)+': ':'';
  var t=function(v){return String(v==null?'':v).trim();};
  if(!many&&!t(s.operation)&&!t(w.procedure))out.push({key:'record-operation-0',label:'Operation summary',stoma:index});
  if(!t(w.stomaColour))out.push({key:'record-colour',label:pre+'Stoma colour',stoma:index});
  if(!t(w.stomaFunction))out.push({key:'record-function',label:pre+'Stoma function',stoma:index});
  if(!t(w.peristomalSkin))out.push({key:'record-skin',label:pre+'Peristomal skin',stoma:index});
  if(_mapStomaType(s.type)==='urostomy'&&w.urostomyStents!=='yes'&&w.urostomyStents!=='no')out.push({key:'record-stents',label:pre+'Urostomy stents in situ (Yes or No)',stoma:index});
  return out;
}
function recordedAssessmentMissing(){
  var out=[];recordedStomas.forEach(function(_,i){out=out.concat(recordedStomaMissing(i));});return out;
}
function recordedReviewMissing(){
  var out=[];
  recordedStomas.forEach(function(state,i){
    if(!String(state.wizard.procedure||'').trim())out.push({key:'record-operation-'+i,label:'Operation summary — '+recordedStomaLabel(state.record)});
  });
  return out;
}
function recordSetOperation(index,field,value){
  if(!recordedStomas[index]||field!=='procedure')return;
  recordedStomas[index].wizard[field]=String(value||'');
}
function recordedAssessmentHTML(){
  var state=recordedStomas[recordAssessmentIndex],s=state.record,w=state.wizard;
  var many=recordedStomas.length>1;
  var tabs=recordedStomas.map(function(item,i){
    // ✓ once every entry of that stoma is filled in; • while something is still empty
    var done=!recordedStomaMissing(i).length;
    return '<button type="button" class="wz-record-tab'+(i===recordAssessmentIndex?' sel':'')+'" '+
      'aria-pressed="'+(i===recordAssessmentIndex)+'" onclick="recordSelectStoma('+i+')">'+
      _esc(recordedStomaLabel(item.record))+(many?'<span class="wz-tab-mark '+(done?'done':'todo')+'" aria-label="'+(done?'complete':'still to complete')+'">'+(done?'✓':'•')+'</span>':'')+'</button>';
  }).join('');
  var html='<div class="wz-record-tabs">'+tabs+'</div><h3>'+_esc(recordedStomaLabel(s))+'</h3>'+
    '<p class="wz-cap">Fill in every entry'+(many?' for each stoma':'')+' — all are required. Recorded complications, powder use and rod dates are included automatically.</p>';
  if(!many&&!String(s.operation||'').trim())html+=recordedOperationField(0,w);
  [['colour','Stoma colour','stomaColour','e.g. healthy, pink/red'],
   ['function','Stoma function','stomaFunction','e.g. functioning well'],
   ['skin','Peristomal skin','peristomalSkin','e.g. intact, or describe the skin']].forEach(function(field){
    html+='<div class="wz-field"><label for="record-'+field[0]+'">'+field[1]+'<span class="wz-req" aria-hidden="true"> *</span>'+'</label>'+
      '<input id="record-'+field[0]+'" data-req="record-'+field[0]+'" required aria-required="true" value="'+_esc(w[field[2]])+'" placeholder="'+field[3]+'" '+
      'oninput="recordSetAssessment(\''+field[0]+'\',this.value)"></div>';
  });
  if(_mapStomaType(s.type)==='urostomy')html+='<div class="wz-field"><label for="record-stents">Urostomy stents in situ'+'<span class="wz-req" aria-hidden="true"> *</span>'+'</label>'+
    '<select id="record-stents" data-req="record-stents" required aria-required="true" onchange="recordSetAssessment(\'stents\',this.value)">'+
    '<option value=""'+(w.urostomyStents===''?' selected':'')+'>Choose Yes or No</option>'+
    '<option value="yes"'+(w.urostomyStents==='yes'?' selected':'')+'>Yes</option>'+
    '<option value="no"'+(w.urostomyStents==='no'?' selected':'')+'>No</option></select></div>';
  if(recordedStomas.length>1)html+='<p class="wz-cap">Use the stoma buttons above to complete each stoma’s assessment.</p>';
  return html;
}
function recordSelectStoma(index){
  if(!recordedStomas[index])return;
  recordAssessmentIndex=index;renderWizard();
}
function recordSetAssessment(field,value){
  var keys={colour:'stomaColour',function:'stomaFunction',skin:'peristomalSkin',stents:'urostomyStents'};
  if(keys[field]&&recordedStomas[recordAssessmentIndex])recordedStomas[recordAssessmentIndex].wizard[keys[field]]=value;
  // keep the ✓ / • on the stoma buttons current
  var tab=document.querySelectorAll('.wz-record-tab')[recordAssessmentIndex],mark=tab&&tab.querySelector('.wz-tab-mark');
  if(mark){var done=!recordedStomaMissing(recordAssessmentIndex).length;mark.className='wz-tab-mark '+(done?'done':'todo');mark.textContent=done?'✓':'•';}
}
function recordedStomaPlan(state){
  var s=state.record,b;
  if(s.mucusFistula||!WZ.system){
    b=[planPhrase('common.wash'),s.mucusFistula?'Dressing care: [confirm instructions for the recorded dressing].':
      'Appliance care: [confirm instructions for the current appliance].'];
    if(WZ.accessories.indexOf('Stoma powder')>=0)b.push(planPhrase('acc.powder',{treatment:'protective powder'}));
    b=b.concat(automaticRodPlan());
  }else{
    b=buildPlan();
    if(WZ.type==='urostomy'&&!WZ.urostomyStents){
      var noStents=planPhrase(WZ.system==='two'?'two.uroNoStents':'one.uroNoStents');
      b=b.filter(function(text){return text!==noStents;});
      b.push('Urostomy stent status: [confirm at discharge].');
    }
  }
  // Powder use does not establish that the patient has skin excoriation. When
  // that diagnosis is absent, keep the standard instruction neutral; preserve
  // any application wording the clinic has explicitly customised.
  if(WZ.accessories.indexOf('Stoma powder')>=0&&
      !(s.complications||[]).some(function(c){return /excoriation|dermatitis/i.test(c.text||'');})&&
      PLAN_PHRASES['acc.powder']===DEFAULT_PLAN_PHRASES['acc.powder']){
    var powder=planPhrase('acc.powder',{treatment:'protective powder'});
    b=b.map(function(text){return text===powder?
      'Apply <strong>protective powder</strong> to the affected area as instructed and dust off the excess.':text;});
  }
  return b;
}
function applyRecordedLetter(){
  var body=[],plans=[];
  recordedStomas.forEach(function(state,index){
    withRecordedStoma(index,function(){
      var s=state.record,label=recordedStomaHeading(s),typeWord=s.mucusFistula?'mucus fistula':
        (subtypeLabel()||s.type||'stoma').toLowerCase();
      var procedure=WZ.procedure||'[procedure]';
      var vars={who:((WZ.title?WZ.title+' ':'')+WZ.sname).trim()||'[Patient]',
        pron:WZ.title==='Mr'?'He':_isFemaleTitle()?'She':'He/She',
        heShe:WZ.title==='Mr'?'he':_isFemaleTitle()?'she':'he/she',
        hisHer:WZ.title==='Mr'?'his':_isFemaleTitle()?'her':'his/her',
        procedure:procedure,type:typeWord,a:_an(typeWord),
        formation:/colostomy|ileostomy|urostomy|conduit|stoma|formation/i.test(procedure)?'':
          ' with formation of '+_an(typeWord)+' '+typeWord,
        date:_fmtDate(WZ.opdate)||'[date of operation]',consultant:WZ.consultant||'[consultant]',
        retracted:'',colour:WZ.stomaColour||'[stoma colour]',function:WZ.stomaFunction||'[function]',
        skin:WZ.peristomalSkin||'[peristomal skin]',mucoSep:'',rod:'',stents:'',teaching:''};
      var tpl=bodyTemplateFor(WZ.type),defaults=DEFAULT_BODY_TEMPLATES[WZ.type]||DEFAULT_BODY_TEMPLATES.colostomy;
      // Keep customised discharge wording; standard teaching is written once.
      var discharge=tpl.discharge===defaults.discharge?tpl.discharge.split(' During hospitalisation')[0]:tpl.discharge;
      if(recordedStomas.length>1)body.push('<p class="record-stoma-title"><strong>'+_esc(label)+'</strong></p>');
      body.push('<p>'+fillBodyTemplate(tpl.opening,vars)+'</p>',
        '<p>'+fillBodyTemplate(discharge,vars)+'</p>');
      // Complications are NOT printed on the discharge letter (kept on the record).
      // Name the system (one-piece / two-piece) before the appliance, e.g.
      // "discharged with a one-piece Lentell 201148 (80mm) and protective wipes".
      var sysWord=s.appliance?(s.system==='one'?'a one-piece ':s.system==='two'?'a two-piece ':''):'';
      body.push('<p>Patient discharged with <strong>'+sysWord+_esc(s.appliance||'[current appliance not recorded]')+'</strong>.</p>');
      if(recordedRodText(s.rod))body.push('<p>'+_esc(recordedRodText(s.rod))+'</p>');
      plans.push({heading:label,bullets:recordedStomaPlan(state)});
    });
  });
  // Unassigned complications are also kept off the letter (shown in the review only).
  if(dischargeRecord.unassignedRod)body.push('<p><strong>Rod (stoma not specified):</strong> '+_esc(recordedRodText(dischargeRecord.unassignedRod))+'</p>');
  if(WZ.teaching==='yes')body.push('<p>A teaching session has been carried out with '+_esc(_teachingWithPhrase())+'.</p>');
  else if(WZ.teaching==='no')body.push('<p>No teaching session was carried out.</p>');
  else body.push('<p>Teaching session: [confirm at discharge].</p>');
  document.querySelector('.body').innerHTML=body.join('');
  var ul=document.getElementById('planList');ul.innerHTML='';
  plans.forEach(function(plan){
    if(recordedStomas.length>1){
      var title=document.createElement('li');title.className='record-plan-title';
      title.innerHTML='<strong>'+_esc(plan.heading)+'</strong>';ul.appendChild(title);
    }
    plan.bullets.forEach(function(text){var li=document.createElement('li');li.innerHTML=text;ul.appendChild(li);});
  });
  ['title','fname','sname','id'].forEach(function(key){
    var sel={title:'.fld-title',fname:'.fld-fname',sname:'.fld-sname',id:'.fld-id'}[key];
    document.querySelector(sel).value=WZ[key];
  });
  autosizePatientFlds();lastAutoPlan=planText();updateRibbon();
}
function clearRecordedLetter(){
  var token=new URLSearchParams(location.search).get('record');
  if(token){try{sessionStorage.removeItem('stoma-discharge:'+token);}catch(e){}}
  if(token){var url=new URL(location.href);url.searchParams.delete('record');history.replaceState(null,'',url.href);}
  dischargeRecord=null;recordedStomas=[];recordAssessmentIndex=0;recordLoadError='';
  document.querySelectorAll('.toolbar .actions > button').forEach(function(button){button.disabled=false;});
}
