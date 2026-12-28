/* ── ANNUAL REPORT: THE POWER BI FILE ─────────────────────────────────────────
   One Excel workbook with what the app keeps about every stoma patient, made in the
   browser: nothing is sent anywhere. Each kind of record is a sheet of its own, with
   one line for each record and real dates and numbers, and every line names the
   patient by the same number, so Power BI can join the sheets.
   Names, ID cards and dates of birth are there only when the nurse asks for them.
   Typed notes, phone numbers and addresses never are. The app's own codes of a stoma
   and of an episode carry the ID card, so they are never used here.             */
(()=>{
'use strict';
const list=v=>Array.isArray(v)?v:[];
const NOT='Not recorded';

/* ── THE SHEETS ──────────────────────────────────────────────────────────────
   d: what annual-report.js has read, and its own rules (k), so that a type, a reason
   or an age is worked out in one way only. A column is [title, kind, value], kind
   'd' for a day (YYYY-MM-DD), 'n' for a number and '' for words.                */

// Option A. Replace internal keys before serialisation. Full random UUIDs are
// required: never derive a patient code from a name, card or sequential number.
async function analysis(d){
  const aliases=new Map();
  async function register(prefix,id){
    const value=String(id).toLowerCase();
    if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value))
      throw Error('A record needs a random registry key before export');
    const data=new TextEncoder().encode('stoma-roster/analysis/v1/'+prefix+value);
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',data));
    aliases.set(prefix+id,prefix+Array.from(digest.slice(0,16),b=>b.toString(16).padStart(2,'0')).join(''));
  }
  await Promise.all([
    ...d.pats.filter(p=>p&&p.archived!==true&&!d.rules.isFistula(p)).map(p=>register('P',p.id)),
    ...d.came.filter(r=>!r.p).map(r=>register('S',r.s.id))
  ]);
  if(new Set(aliases.values()).size!==aliases.size)throw Error('Duplicate analysis codes');
  return sheets(d,false,aliases);
}

// Only calculated categories and controlled values. No fallback to narrative text.
function restrictColumns(name,cols,k){
  const common=['Patient','Age','Age group','Sex','Stoma','Stoma type','Stoma type in detail'];
  const labels={
    Patients:['Status','Followed by','Operated at','On the ward now','Community care','Schedule 5 permit'],
    Surgery:['What was done','Reason','Operated at','Stoma now'],
    Appointments:['Kind','Result'],Appliances:['Kind','Change','In use now','Where'],
    Sitings:['Day known','Result','In the registry'],Admissions:['Still on the ward'],
    'Stoma reviews':['Rod'],Complications:['Noted in','Status'],Treatment:['Treatment'],
    Referrals:['Seen'],Correspondence:['With','Contact'],
    'Annual Report':['Day known','Record','Reason','Result','Visit type']
  };
  const keep=new Set(common.concat(labels[name]||[]));
  const result=cols.filter(([label,type])=>keep.has(label)||type==='n'||(type==='d'&&label!=='Date of birth'))
    .map(([label,type,get])=>[label,type,r=>{
      const v=get(r);
      if(v==null||v==='')return '';
      if(type==='n')return Number.isFinite(v)?v:'';
      if(type==='d')return /^\d{4}-\d\d-\d\d$/.test(v)?v:'';
      if(label==='Stoma')return /^Stoma \d+$/.test(v)?v:'';
      if(label==='Stoma type in detail')return STOMA_TYPE_OPTIONS.includes(v)?v:NOT;
      if(label==='Reason')return k.reasons.includes(v)?v:NOT;
      return v;
    }]);
  if(name==='Surgery'){
    const get=label=>result.find(c=>c[0]===label)[2];
    const formed=r=>get('What was done')(r)==='New stoma';
    result.push(['Year formed','n',r=>formed(r)&&r.on?Number(r.on.slice(0,4)):''],
      ['Age at formation','n',r=>formed(r)&&r.on?get('Age')(r):''],
      ['Age group at formation','',r=>{
        const a=get('Age at formation')(r);
        return a===''?NOT:a<18?'Under 18':a<40?'18–39':a<50?'40–49':a<65?'50–64':a<75?'65–74':'75+';
      }]);
  }
  return result;
}
function sheets(d,names,aliases){
  if(aliases)names=false;
  const k=d.rules,day=k.realDay,out=[],unread=new Set(),today=String(TODAY).slice(0,10);
  // One odd record does not stop the file: what cannot be read stays empty, and the patient is counted in "unread".
  const safe=(p,read,or)=>{try{return read();}catch(e){unread.add(no(p));return or;}};
  // The lines by their date: the first one that is not a date of birth.
  const sheet=(name,rows,cols)=>{
    if(aliases)cols=restrictColumns(name,cols,k);
    const by=cols.findIndex(c=>c[1]==='d'&&c[0]!=='Date of birth');
    const cell=(r,c)=>{let v='';try{v=c[2](r);}catch(e){unread.add(cols[0][2](r));}return typeof v==='number'?v:String(v??'').trim();};
    out.push({name,cols:cols.map(c=>c.slice(0,2)),rows:rows.map(r=>cols.map(c=>cell(r,c))).sort((a,b)=>a[by].localeCompare(b[by]))});
  };
  const malta=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Malta',year:'numeric',month:'2-digit',day:'2-digit'});
  const moment=v=>{const t=new Date(v||NaN);return /T|\s\d/.test(String(v||''))&&!isNaN(t)?day(malta.format(t)):day(v);};   // the day in Malta
  const days=(a,b)=>{a=day(a);b=day(b);return a&&b&&b>=a?Math.round((Date.parse(b)-Date.parse(a))/864e5):'';};
  const month=(m,y)=>+m>=1&&+m<=12&&+y>2000?`${y}-${String(+m).padStart(2,'0')}-01`:'';
  const yes=v=>v===true?'Yes':'No';

  /* Who a line is about. A patient's number comes from the record itself, so it stays
     the same in every file. A double record that was archived gives its lines to the
     patient who was kept. A person who only came for a siting is not in the registry:
     the number starts with S.                                                     */
  const numbers=(head,ids)=>{if(aliases)return new Map(ids.map(i=>[i,aliases.get(head+i)]));for(let n=8;;n+=4){const m=new Map(ids.map(i=>[i,head+i.replace(/\W/g,'').slice(0,n).toUpperCase()]));if(n>32||new Set(m.values()).size===m.size)return m;}};
  const byId=k.idMap(d.pats),people=d.pats.filter(p=>p&&!k.isFistula(p)),kept=people.filter(p=>p.archived!==true),number=numbers('P',kept.map(p=>String(p.id)));
  const twin=new Map(kept.map(p=>[k.personKey(p),p]));
  const own=p=>p&&p.archived===true?twin.get(k.personKey(p))||p:p;
  const only=new Map();d.came.forEach(r=>{const w=r.p?'':k.personKey(r.s),i=String(r.s.id);if(w&&(!only.has(w)||i<only.get(w)))only.set(w,i);});
  const sited=numbers('S',[...only.values()]);
  const no=(p,s)=>p?number.get(String(own(p).id))||'':s?sited.get(only.get(k.personKey(s)))||'':'';
  const age=(p,on)=>{const a=p?k.ageOn(own(p).date_of_birth,on):null;return a==null?'':a;};
  const band=a=>k.ageBand(a===''?null:a).replace('Under 40','0–39');   // the youngest first in every chart
  const about=(p,on)=>[['Patient','',r=>no(p(r))],['Sex','',r=>p(r)?daSexLabel(own(p(r)).sex):NOT],['Age','n',r=>age(p(r),on(r))],['Age group','',r=>band(age(p(r),on(r)))]];
  const patient=r=>byId.get(String(r.patient_id??''))||null;
  const ours=r=>{const p=patient(r);return !!p&&!k.isFistula(p);};
  // A name or an ID card that somebody typed with the operation: every part of it, also without its Maltese letters.
  const plain=t=>String(t||'').toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/ħ/g,'h'),WORD=/[\p{L}\p{N}]+/gu;
  const clean=(p,text)=>{
    const t=String(text||'').normalize('NFC').trim();if(names||!t)return t;
    const who=new Set(plain(p?[p.id_card,p.first_name,p.surname].join(' '):'').match(WORD));
    return t.replace(/\b\d{3,7}\s?[MGAPLHBZ]\b/gi,'…').replace(WORD,w=>w.length>1&&who.has(plain(w))?'…':w);
  };

  /* The stomas of each patient. */
  const stomas=new Map(people.map(p=>[String(p.id),safe(p,()=>patientStomaList(p),[])]));
  const stomaOf=(p,uid)=>p&&uid?stomas.get(String(p.id)).find(x=>x.uid===uid)||null:null;
  const since=(p,st)=>normaliseFollowupStatus(p.followup_status)===st?p.followup_status_effective_date:'';
  const died=p=>k.pastDay(p.deceased_date||p.reversed_deceased_date||since(p,'deceased')),dead=p=>patientIsDeceased(p)||!!died(p);
  const nurse=(...ids)=>{const id=ids.find(Boolean);return id?d.staff.get(String(id))||NOT:'';};
  const which=(p,x)=>[['Stoma','',r=>x(r)?'Stoma '+x(r).number:''],['Stoma type','',r=>x(r)?k.typeName(k.typeOf(p(r),x(r)).col):''],['Stoma type in detail','',r=>x(r)?k.typeOf(p(r),x(r)).type||NOT:'']];
  const nowOf=(p,x)=>x.reversal_date||x.reversal_unknown?'Reversed':x.superseded?(x.supersededByNew?'Replaced by a new stoma':'Refashioned'):x.present?(dead(p)?'Present until death':'Present'):'Closed';

  const status=p=>followupStatusText(derivedFollowupStatus(p)),permit={in_ward:'Left in ward',signed:'Signed',collected:'Collected',archived:'From an earlier admission'};
  const said=v=>({yes:'Yes',no:'No',na:'Not available'})[String(v||'').trim().toLowerCase()]||'';
  sheet('Patients',kept,[
    ['Patient','',p=>no(p)],
    ...(names?[['ID card','',p=>p.id_card],['First name','',p=>p.first_name],['Surname','',p=>p.surname],['Date of birth','d',p=>day(p.date_of_birth,1880)]]:[]),
    ['Sex','',p=>daSexLabel(p.sex)],
    ['Age','n',p=>dead(p)&&!died(p)?'':age(p,died(p)||today)],
    ['Age group','',p=>band(dead(p)&&!died(p)?'':age(p,died(p)||today))],
    ['Locality','',p=>patientLocalityCached(p)||NOT],
    ['Firm','',p=>p.consultant||NOT],
    ['Nurse owner','',p=>normaliseFollowupOwner(p.followup_owner)],
    ['Registered on','d',p=>moment(p.created_at)],
    ['Status','',status],
    ['Status since','d',p=>k.pastDay(since(p,derivedFollowupStatus(p)))],
    ['Other status','',p=>[...new Set(parseExtraStatuses(p).concat(dead(p)?'deceased':[]))].filter(s=>s!==derivedFollowupStatus(p)).map(followupStatusText).join(' + ')],
    ['Followed by','',p=>normaliseFollowupType(p.followup_type)==='tele'?'Tele follow-up':'Clinic visit'],
    ['Next follow-up month','d',p=>['active','awaiting_feedback'].includes(derivedFollowupStatus(p))?month(p.followup_due_month,p.followup_year):''],
    ['First operation on','d',p=>k.pastDay(registrySurgeryDate(p))],
    ['Stomas formed','n',p=>stomas.get(String(p.id)).filter(x=>x.kind!=='refashion').length],
    ['Stomas now','n',p=>dead(p)?0:stomas.get(String(p.id)).filter(x=>x.present).length],
    ['Type of stoma now','',p=>dead(p)?'':[...new Set(stomas.get(String(p.id)).filter(x=>x.present).map(x=>k.typeOf(p,x).type||NOT))].join(' + ')],
    ['Operated at','',p=>p.operated_abroad?'Outside MDH':'MDH'],
    ['Hospital outside MDH','',p=>p.operated_abroad_hospital],
    ['Country outside Malta','',p=>p.operated_abroad_country],
    ['Planned operation on','d',p=>day(p.upcoming_surgery_date)],
    ['Planned reversal on','d',p=>day(p.proposed_reversal_date)],
    ['Rod removal due','d',p=>day(p.rod_removal_date)],
    ['Rod removed on','d',p=>k.pastDay(p.rod_removed_date)],
    ['Flange due','d',p=>day(p.flange_due)],
    ['On the ward now','',p=>yes(p.is_inpatient)],
    ['On the ward since','d',p=>p.is_inpatient===true?day(p.inpatient_since):''],
    ['Ward now','',p=>p.is_inpatient===true?wardName(p.inpatient_ward):''],
    ['Community care','',p=>said(p.community_care)],
    ['Community care decided on','d',p=>day(p.community_care_date)],
    ['Care plan sent on','d',p=>day(p.comcare_plan_sent_date)],
    ['Discharge letter done on','d',p=>day(p.discharge_letter_done_date)],
    ['Schedule 5 permit','',p=>permit[String(p.schedule_five_permit||'').trim().toLowerCase()]||''],
    ['Permit left on','d',p=>day(p.schedule_five_left_date)],
    ['Permit signed on','d',p=>day(p.schedule_five_signed_date)],
    ['Permit collected on','d',p=>day(p.schedule_five_collected_date)],
    ['Data protection form','',p=>said(p.dpa_status)],
    ['Moved to Gozo on','d',p=>k.pastDay(p.discharged_gozo_date||since(p,'discharged_gozo'))],
    ['Moved abroad on','d',p=>k.pastDay(p.relocated_overseas_date||since(p,'relocated_overseas'))],
    ['Deceased on','d',died]
  ]);

  sheet('Surgery',kept.flatMap(p=>{const l=stomas.get(String(p.id));return l.map(x=>({p,x,on:k.pastDay(x.formed_date),next:l.find(y=>y.fromStoma&&y.fromStoma.uid===x.uid)}));}),[
    ...about(r=>r.p,r=>r.on),
    ['Operation date','d',r=>r.on],
    ['What was done','',r=>r.x.kind==='refashion'?'Stoma refashioned':'New stoma'],
    ...which(r=>r.p,r=>r.x),
    ['Place on the abdomen','',r=>r.x.location],
    ['Reason','',r=>r.x.kind==='refashion'?'':k.reasonOf(r.p,r.x).label||NOT],
    ['Operation and findings','',r=>clean(r.p,k.stomaWords(r.p,r.x))],
    ['Firm','',r=>r.x.consultant||NOT],
    ['Operated at','',r=>r.p.operated_abroad?'Outside MDH':'MDH'],
    ['Went home on','d',r=>day(r.x.discharge_date)],
    ['Stoma now','',r=>nowOf(r.p,r.x)],
    ['Reversed on','d',r=>k.pastDay(r.x.reversal_date)],
    ['Days to reversal','n',r=>days(r.on,k.pastDay(r.x.reversal_date))],
    ['Refashioned or replaced on','d',r=>k.pastDay(r.x.superseded_date||r.next&&r.next.formed_date)]
  ]);

  const visits=d.appts.filter(a=>a&&day(a.appt_date)&&!isLegacyAdminAppliancePlaceholder(a)&&!k.isFistula(patient(a)));
  const result=a=>{const s=String(a.status||'').trim().toLowerCase(),by=String(a.cancellation_source||'').trim().toLowerCase();
    return s==='attended'?k.REVIEW.seen:s==='did_not_attend'?k.REVIEW.dntu:!s||s==='booked'?k.REVIEW.booked:s==='cancelled'?k.REVIEW[by==='patient'?'cancelledPatient':by==='clinic'?'cancelledClinic':'cancelledUnrecorded']:'Other';};
  sheet('Appointments',visits,[
    ...about(patient,a=>a.appt_date),
    ['Appointment date','d',a=>day(a.appt_date)],
    ['Time','',a=>String(a.appt_slot||'').slice(0,5)],
    ['Kind','',a=>isTeleAppointment(a)?'Tele follow-up':'Clinic visit'],
    ['Nurse','',a=>nurse(a.assigned_to,a.bank_staff_id)||'Common'],
    ['Result','',result],
    ['Reason for cancelling','',a=>result(a).startsWith('Cancelled')?cancellationReasonLabel(a):''],
    ['Cancelled on','d',a=>result(a).startsWith('Cancelled')?day(a.cancellation_date):''],
    ['Rescheduled on','d',a=>moment(a.rescheduled_at)],
    ['ComCare asked on','d',a=>day(a.comcare_email_sent_date)],
    ['ComCare answered on','d',a=>day(a.comcare_feedback_date)],
    ['What is next','',a=>plFollowupActionLabel(a.followup_action)],
    ['Next review month','d',a=>month(a.followup_due_month,a.followup_year)]
  ]);

  /* Appliances and accessories: one line for each item each time they were recorded,
     by the app's own history. An item that is no longer there was replaced (another
     appliance came with that change) or stopped.                                  */
  const group=rows=>{const m=new Map();rows.forEach(r=>{const i=String(r.patient_id??'');if(m.has(i))m.get(i).push(r);else m.set(i,[r]);});return m;};
  const recordsOf=group(d.records),visitsOf=group(d.appts),tele=new Set(d.appts.filter(isTeleAppointment).map(a=>String(a.id))),items=[];
  people.forEach(p=>{
    const records=recordsOf.get(String(p.id))||[],seen=visitsOf.get(String(p.id))||[];if(!records.length&&!seen.length)return;
    const history=safe(p,()=>stomaApplianceHistory(p,records,seen),[]);
    const has=(l,n)=>list(l).some(v=>String(v).toLowerCase()===String(n).toLowerCase());
    history.forEach((events,uid)=>{
      const x=stomaOf(p,uid);
      events.forEach((e,i)=>{
        const add=(kind,item,change,gone)=>items.push({p,x,e,kind,item,change,now:!x||p.archived===true?'':yes(!i&&!gone&&x.present&&!dead(p))});
        const change=n=>e.first?'First recorded':has(e.added,n)?'New':'No change',before=events[i+1];
        e.appliances.forEach(n=>add('Appliance',n,change(n)));
        e.accessories.forEach(n=>add('Accessory',n,change(n)));
        e.was.filter(n=>!has(e.appliances.concat(e.accessories),n)).forEach(n=>add(has(before.accessories,n)?'Accessory':'Appliance',n,has(e.stopped,n)?'Stopped':'Replaced',true));
      });
    });
  });
  sheet('Appliances',items,[
    ...about(r=>r.p,r=>r.e.date),
    ['Recorded on','d',r=>day(r.e.date)],
    ['Kind','',r=>r.kind],
    ['Item','',r=>r.item],
    ['Change','',r=>r.change],
    ['In use now','',r=>r.now],
    ...which(r=>r.p,r=>r.x),
    ['Where','',r=>r.e.source==='followup'?(tele.has(String(r.e.appt_id))?'Tele follow-up':'Clinic visit'):r.e.source==='correspondence'?'Correspondence':'Ward'],
    ['Ward','',r=>wardName(r.e.ward)],
    ['Flange due','d',r=>day(r.e.flange_due)]
  ]);

  /* What the siting assessment holds (the "Date of survey" of the patient's profile), and
     the operation that ended without a stoma. A person entered twice for one day is one
     line: the assessment may be on either entry.                                       */
  const entries=r=>[r.s].concat(list(r.also)),survey=r=>entries(r).map(sitingChecklistOf).find(c=>c&&Object.keys(c).length)||null;
  const noStoma=new Map(list(d.noStoma).map(o=>[String(o.siting_session_id||''),o])),operation=r=>r.col==='notFormed'&&entries(r).map(s=>noStoma.get(String(s.id))).find(Boolean)||{};
  const siteOf=(c,n)=>{const i=list(c.items)[n-1]||{};return list(i.sites).join('/')||i.site||'';},ticked=(c,what)=>list(c.items).filter(i=>i&&i.status===what).length;
  const ofSurvey=read=>r=>{const c=survey(r);return c?read(c,r.p||r.s):'';};
  sheet('Sitings',d.came,[
    ['Patient','',r=>no(r.p,r.s)],
    ...(names?[['ID card','',r=>r.s.id_card],['First name','',r=>r.s.first_name],['Surname','',r=>r.s.surname]]:[]),
    ...about(r=>r.p,r=>r.d).slice(1),
    ['Siting date','d',r=>k.firstDay(r)],
    ['Day known','',r=>yes(!r.month)],
    ['Time','',r=>String(r.s.session_slot||'').slice(0,5)],
    ['Nurse','',r=>nurse(r.s.nurse_id)],
    ['Result','',r=>k.SITING[r.col]],
    ['Reason for cancelling','',r=>r.col==='cancelled'?sitingCancelReasonLabel(r.s)||'Reason not recorded':''],
    ['Cancelled on','d',r=>r.col==='cancelled'?moment(r.s.cancelled_at):''],
    ['Firm','',r=>r.s.consultant||NOT],
    ['Sited for','',r=>clean(r.p||r.s,r.s.siting_for)],
    ['Planned operation','',r=>clean(r.p||r.s,r.s.proposed_operation)],
    ['Date of survey','d',ofSurvey(c=>day(c.signed_date))],
    ['Assessed by','',ofSurvey((c,p)=>{const n=clean(p,c.signed_name);return /\p{L}/u.test(n)?c.signed_name:n;})],   // a nurse may have the same first name as the patient
    ['Stoma type marked','',ofSurvey(c=>(list(c.stoma_types).length?c.stoma_types:[c.stoma_type]).filter(Boolean).map(t=>t[0].toUpperCase()+t.slice(1)).join(' + '))],
    ['Site chosen','',ofSurvey(c=>siteOf(c,9)||siteOf(c,8))],
    ['Positions marked','n',ofSurvey(c=>list(c.stoma_marks).length||(c.stoma_mark?1:0))],
    ['Items met','n',ofSurvey(c=>ticked(c,'met'))],
    ['Items unmet','n',ofSurvey(c=>ticked(c,'unmet'))],
    ['Operated on','d',r=>k.pastDay(r.s.surgery_date||operation(r).surgery_date)],
    ['Operation without a stoma','',r=>clean(r.p||r.s,[operation(r).operation,operation(r).findings].filter(Boolean).join('. '))],
    ['In the registry','',r=>yes(!!r.p)]
  ]);

  const reviews=d.encounters.filter(e=>ours(e)&&!safe(patient(e),()=>JasonEncounters.autoEntry(e))),reviewsOf=new Map();
  reviews.forEach(e=>{const i=String(e.episode_id||'');reviewsOf.set(i,(reviewsOf.get(i)||0)+1);});
  const open=e=>e.is_current===true&&!e.discharge_date;
  sheet('Admissions',d.records.filter(r=>r.kind==='episode'&&day(r.record_date)&&ours(r)),[
    ...about(patient,e=>e.record_date),
    ['Admitted on','d',e=>day(e.record_date)],
    ['Discharged on','d',e=>day(e.discharge_date)],
    ['Days in hospital','n',e=>days(e.record_date,e.discharge_date)],
    ['Still on the ward','',e=>yes(open(e))],
    ['Ward','',e=>episodeWardBed(e).split(' - ')[0]||(open(e)?wardName(patient(e).inpatient_ward):'')],
    ['Reviews on the ward','n',e=>reviewsOf.get(String(e.id))||0]
  ]);

  /* The stoma as it was seen: on the ward (every review, one line for each stoma) and
     at a clinic visit where the findings were chosen from the lists.              */
  const seen=[];
  reviews.forEach(e=>{
    const p=patient(e),s=safe(p,()=>JasonEncounters.versions(e).slice(-1)[0].snapshot)||{},on=day(e.encounter_date)||moment(e.created_at),l=list(s.stomas).filter(Boolean);
    (l.length?l:[{}]).forEach(x=>seen.push({p,on,x,s,by:e.created_by_name,where:'Ward'}));
  });
  visits.filter(a=>String(a.status)==='attended'&&ours(a)).forEach(a=>list(safe(patient(a),()=>VisitStomaReview.rowsOf(a.stoma_assessment)))
    .filter(x=>x&&(x.colour||list(x.output).length||x.skin&&(x.skin.status||list(x.skin.problems).length))).forEach(x=>seen.push({p:patient(a),on:day(a.appt_date),x,s:{},by:nurse(a.assigned_to,a.bank_staff_id),where:'Clinic visit'})));
  const skin=s=>!s?'':s.status==='Healthy'?'Healthy':s.status==='Not assessed'?'Not assessed':list(s.problems).join(', ')||(s.status==='Not healthy'?'Not healthy':'');
  const ops=new Map(),opsOf=p=>{if(!ops.has(p))ops.set(p,JasonEncounters.operationsOf(p));return ops.get(p);};
  const taught=s=>s.teaching_plan?JasonEncounters.teachingProgress(JasonEncounters.teachingItems(s.teaching_plan)):null;
  sheet('Stoma reviews',seen,[
    ...about(r=>r.p,r=>r.on),
    ['Review date','d',r=>r.on],
    ['Where','',r=>r.where],
    ['Nurse','',r=>r.by],
    ['Days after the operation','n',r=>{const o=opsOf(r.p).filter(o=>o.date<=r.on).pop();return o?days(o.date,r.on):'';}],
    ...which(r=>r.p,r=>stomaOf(r.p,r.x.uid)),
    ['Colour','',r=>r.x.colour],
    ['Output','',r=>list(r.x.output).join(', ')],
    ['Skin','',r=>skin(r.x.skin)],
    ['Rod','',r=>r.x.rod_asked!==false&&r.x.rod&&['In place','Removed'].includes(r.x.rod.status)?r.x.rod.status:''],
    ['Infection','',r=>r.s.infection&&['Infection','Resolved'].includes(r.s.infection.status)?[r.s.infection.organism,r.s.infection.status].filter(Boolean).join(' · '):''],
    ['Skills to learn','n',r=>taught(r.s)?taught(r.s).total:''],
    ['Skills done alone','n',r=>taught(r.s)?taught(r.s).independent:''],
    ['Next review on','d',r=>r.s.next_review?day(r.s.next_review.due):'']
  ]);

  // The days a nurse wrote why there was no review on the ward. One marked "entered in error" is left out.
  sheet('Not seen on the ward',EncounterNotes.resolve(d.unseen).filter(n=>n.kind==='not_seen'&&!n.mark&&ours(n)),[
    ...about(patient,n=>n.note_date),
    ['Not seen on','d',n=>day(n.note_date)],
    ['Until','d',n=>day(EncounterNotes.lastDay(n))],
    ['Days','n',n=>{const d=days(n.note_date,EncounterNotes.lastDay(n));return d===''?'':d+1;}],
    ['Reason','',n=>n.category||NOT],
    ['Nurse','',n=>n.created_by_name]
  ]);

  const place={enc:'Ward',visit:'Clinic visit',comm:'Correspondence',cc:'CommCare',rec:'Patient record'};
  sheet('Complications',kept.flatMap(p=>safe(p,()=>parseComplications(p),[]).map(c=>({p,c}))),[
    ...about(r=>r.p,r=>r.c.date),
    ['Complication','',r=>clean(r.p,r.c.text)],
    ['Noted on','d',r=>day(r.c.date)],
    ['Noted in','',r=>place[ComplicationFlow.source(r.c.source).cls]],
    ['Status','',r=>r.c.status==='resolved'?'Resolved':'Open'],
    ['Resolved on','d',r=>r.c.status==='resolved'?day(r.c.resolved_date):''],
    ['Days until resolved','n',r=>r.c.status==='resolved'?days(r.c.date,r.c.resolved_date):''],
    ...which(r=>r.p,r=>stomaOf(r.p,ComplicationFlow.ownerOf(r.c,stomas.get(String(r.p.id)))))
  ]);

  sheet('Treatment',kept.flatMap(p=>{const t=safe(p,()=>patientTreatment(p))||{};return list(t.items).filter(i=>i&&i.on).map(i=>({p,i,t,g:TREATMENT_GROUPS.find(g=>g.key===i.key)})).filter(r=>r.g);}),[
    ...about(r=>r.p,r=>died(r.p)||today),
    ['Treatment','',r=>r.g.label],
    ['Recorded on','d',r=>moment(r.t.updated_at)]
  ]);

  sheet('Referrals',kept.flatMap(p=>safe(p,()=>JasonEncounters.patientReferrals(p),[]).map(f=>({p,f}))),[
    ...about(r=>r.p,r=>r.f.referred_on),
    ['Referred to','',r=>r.f.profession],
    ['Referred on','d',r=>day(r.f.referred_on)],
    ['Seen','',r=>yes(r.f.seen)],
    ['Seen on','d',r=>r.f.seen?day(r.f.seen_on):'']
  ]);

  sheet('Correspondence',d.contacts.filter(ours),[
    ...about(patient,c=>c.communication_date),
    ['Contact date','d',c=>day(c.communication_date)],
    ['Time','',c=>String(c.communication_time||'').slice(0,5)],
    ['With','',c=>c.kind==='patient'?'Patient or relative':'Community'],
    ['Service','',c=>c.kind==='patient'?'':clean(patient(c),c.service)],
    ['Method','',c=>c.method],
    ['Direction','',c=>c.direction],
    ['Contact','',c=>c.parent_id?'Later contact':'First contact'],
    ['Status','',c=>c.parent_id?'':c.status==='Completed'?'Closed':c.status==='Recorded'?'Open':c.status],
    ['Follow-up on','d',c=>day(c.followup_date)],
    ['Closed on','d',c=>moment(c.resolved_at)]
  ]);

  /* One line for each stoma formed, reversal, review and siting that the Annual Report
     counts, so its numbers can be made again in Power BI.                         */
  sheet('Annual Report',d.counted,[
    ['Patient','',r=>no(r.p,r.s)],['Sex','',r=>r.sex],['Age','n',r=>r.age==null?'':r.age],['Age group','',r=>band(r.age==null?'':r.age)],
    ['Date','d',r=>r.on],['Day known','',r=>yes(!r.month)],['Record','',r=>r.record],
    ['Stoma type','',r=>r.type],['Stoma type in detail','',r=>r.detail],['Reason','',r=>r.reason],['Result','',r=>r.result],['Visit type','',r=>r.visit]
  ]);
  return {sheets:out,unread:unread.size};
}

/* ── THE EXCEL FILE ──────────────────────────────────────────────────────────
   Plain sheets with a header line. The dimension must be right: Power BI reads no
   further than it says. Power BI also learns what a column holds from the first 200
   lines, so lines that have a value in every column come first.                 */
const NS='http://schemas.openxmlformats.org/',MAIN=NS+'spreadsheetml/2006/main',REL=NS+'officeDocument/2006/relationships',X='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const letters=i=>(i>25?String.fromCharCode(64+Math.floor(i/26)):'')+String.fromCharCode(65+i%26);
const serial=v=>Math.round((Date.parse(v+'T00:00:00Z')-Date.UTC(1899,11,30))/864e5);   // Excel counts days from 1900
async function smaller(data){
  try{return new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer());}
  catch(e){return null;}   // an older browser: a bigger file, but the same one
}
async function workbook(all){
  const {x,bytes,zip}=AnnualWord,words=new Map();let used=0;
  const word=t=>{used++;let i=words.get(t);if(i===undefined){i=words.size;words.set(t,i);}return i;};
  const cell=(v,kind,at)=>v===''?'':kind==='n'?`<c r="${at}"><v>${v}</v></c>`:kind==='d'&&v>='1900-03-01'?`<c r="${at}" s="1"><v>${serial(v)}</v></c>`:`<c r="${at}" t="s"><v>${word(String(v).slice(0,32000))}</v></c>`;
  const page=(s,i)=>{
    const end=letters(s.cols.length-1)+(s.rows.length+1),first=new Set();
    s.cols.forEach((c,j)=>{const r=s.rows.find(r=>r[j]!=='');if(r)first.add(r);});
    const rows=[...first,...s.rows.filter(r=>!first.has(r))];
    const wide=s.cols.map(([t,kind],j)=>Math.max(t.length+4,kind?11:Math.min(45,Math.max(8,...rows.slice(0,200).map(r=>String(r[j]).length+2)))));
    return `${X}<worksheet xmlns="${MAIN}"><dimension ref="A1:${end}"/><sheetViews><sheetView${i?'':' tabSelected="1"'} workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      +`<cols>${wide.map((w,j)=>`<col min="${j+1}" max="${j+1}" width="${w}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${s.cols.map(([t],j)=>`<c r="${letters(j)}1" s="2" t="s"><v>${word(t)}</v></c>`).join('')}</row>`
      +rows.map((r,n)=>`<row r="${n+2}">${r.map((v,j)=>cell(v,s.cols[j][1],letters(j)+(n+2))).join('')}</row>`).join('')+`</sheetData><autoFilter ref="A1:${end}"/></worksheet>`;
  };
  const pages=all.map(page),type=(part,what)=>`<Override PartName="/xl/${part}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.${what}+xml"/>`;
  const parts=[
    ['[Content_Types].xml',`${X}<Types xmlns="${NS}package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${type('workbook','sheet.main')}${type('styles','styles')}${type('sharedStrings','sharedStrings')}${all.map((s,i)=>type(`worksheets/sheet${i+1}`,'worksheet')).join('')}</Types>`],
    ['_rels/.rels',`${X}<Relationships xmlns="${NS}package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml',`${X}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${all.map((s,i)=>`<sheet name="${x(s.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels',`${X}<Relationships xmlns="${NS}package/2006/relationships">${all.map((s,i)=>`<Relationship Id="rId${i+1}" Type="${REL}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rIdS" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rIdT" Type="${REL}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`],
    ['xl/styles.xml',`${X}<styleSheet xmlns="${MAIN}"><numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0D7377"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ['xl/sharedStrings.xml',`${X}<sst xmlns="${MAIN}" count="${used}" uniqueCount="${words.size}">${[...words.keys()].map(t=>`<si><t>${x(t)}</t></si>`).join('')}</sst>`],
    ...pages.map((p,i)=>[`xl/worksheets/sheet${i+1}.xml`,p])
  ];
  const files=[];for(const [name,text] of parts){const data=bytes(text);files.push([name,data,await smaller(data)]);}
  return zip(files,'spreadsheetml.sheet');
}
window.AnnualPowerBi={sheets,analysis,workbook};
})();
