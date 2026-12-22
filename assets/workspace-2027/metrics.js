/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 — Clinical Intelligence & Research Centre: metric
   definitions.

   Every metric states exactly what it counts and from which recorded field.
   Nothing is estimated, imputed or invented: a metric with no structured data
   behind it is shown as "not available" with the reason. Predictive analytics
   and Research & AI stay INACTIVE until a model or method is validated and
   authorised — no scores, accuracies or findings are produced.
   ─────────────────────────────────────────────────────────────────────────── */
window.WSMetrics=(()=>{
  'use strict';
  const U=()=>WSData.util;

  /* ---------- reporting periods ---------- */
  function periods(){
    const y=new Date().getFullYear();
    return [{id:'all',label:'All dates'},{id:'12m',label:'Last 12 months'},{id:'y'+y,label:String(y)},{id:'y'+(y-1),label:String(y-1)},{id:'y'+(y-2),label:String(y-2)}];
  }
  function range(id){
    const t=U().today();
    if(id==='12m')return {from:U().addDays(t,-365),to:t,label:'last 12 months'};
    if(/^y\d{4}$/.test(id)){const y=id.slice(1);return {from:y+'-01-01',to:y+'-12-31',label:y};}
    return {from:'0000-01-01',to:'9999-12-31',label:'all dates',all:true};
  }
  const inR=(d,r)=>!!d&&d>=r.from&&d<=r.to;
  const pct=(n,d)=>d?Math.round(1000*n/d)/10:null;
  const median=a=>{if(!a.length)return null;const s=a.slice().sort((x,y)=>x-y),m=s.length>>1;return s.length%2?s[m]:Math.round((s[m-1]+s[m])/2);};
  const tidyType=t=>{t=String(t||'').trim();if(!t)return 'Not recorded';return t.toLowerCase().replace(/\s*[-_]\s*/g,' ').replace(/\s+/g,' ').replace(/(^|\s)(\w)/g,(m,a,b)=>a+b.toUpperCase());};
  // Group items into bars: [{label,value,ids}], largest first.
  function groupBy(items,keyOf,idOf,limit){
    const m=new Map();
    items.forEach(x=>{const k=keyOf(x);if(k==null)return;if(!m.has(k))m.set(k,{label:k,value:0,ids:new Set()});const g=m.get(k);g.value++;const id=idOf&&idOf(x);if(id!=null)g.ids.add(String(id));});
    let out=[...m.values()].map(g=>({label:g.label,value:g.value,ids:[...g.ids]})).sort((a,b)=>b.value-a.value||String(a.label).localeCompare(String(b.label)));
    if(limit&&out.length>limit){const rest=out.slice(limit);out=out.slice(0,limit);out.push({label:'Other ('+rest.length+')',value:rest.reduce((n,g)=>n+g.value,0),ids:[...new Set(rest.flatMap(g=>g.ids))]});}
    return out;
  }
  const allStomas=D=>D.patients.flatMap(p=>p._stomas.map(s=>Object.assign({pid:p.id},s)));
  const cohort=(D,r)=>r.all?D.patients:D.patients.filter(p=>p._stomas.some(s=>inR(s.formed,r)));
  // Clinic appointments: a tele follow-up is handled by email with the community
  // team, so it is not counted, as in the Annual Report.
  const apptsIn=(D,r)=>D.appointments.filter(a=>inR(U().iso(a.appt_date),r)&&!WSData.isTele(a));
  const normId=v=>String(v||'').toUpperCase().replace(/\s+/g,'').replace(/^0+/,'');

  /* ---------- the categories ---------- */
  const M=(id,label,def,needs,compute)=>({id,label,def,needs,compute});
  const CATS=[
    {id:'overview',label:'Overview',metrics:[
      M('registered','Registered patients','Every patient in the Registry, whatever their status (fistula and archived records are not counted). Split by follow-up status.',['patients'],
        D=>({value:D.patients.length,series:groupBy(D.patients,p=>p._status,p=>p.id)})),
      M('active','In active follow-up','Patients whose follow-up status is Active (or not set) and who are not recorded as deceased.',['patients'],
        D=>{const a=D.patients.filter(p=>p._status==='Active follow-up');return {value:a.length,ids:a.map(p=>p.id)};}),
      M('formed','Stomas formed','Stomas (first, second, refashioned and later) whose formation date falls in the period, by stoma type.',['patients'],
        (D,r)=>{const s=allStomas(D).filter(x=>inR(x.formed,r));return {value:s.length,series:groupBy(s,x=>tidyType(x.type),x=>x.pid,12)};}),
      M('closed','Stomas closed / reversed','Stomas whose closure / reversal date falls in the period, by stoma type.',['patients'],
        (D,r)=>{const s=allStomas(D).filter(x=>inR(x.reversal,r));return {value:s.length,series:groupBy(s,x=>tidyType(x.type),x=>x.pid,12)};}),
      M('attended','Clinic attendances','Clinic appointments marked Attended in the period (tele follow-ups not counted). Appointments are read from the last 25 months.',['appointments'],
        (D,r)=>{const a=apptsIn(D,r).filter(x=>x.status==='attended');return {value:a.length,ids:[...new Set(a.map(x=>String(x.patient_id)))],note:r.all?'Appointments older than 25 months are not loaded.':''};})
    ]},
    {id:'demographics',label:'Demographics',metrics:[
      M('age','Age','Age today (or at death) of patients with a stoma formed in the period (all registered patients for All dates).',['patients'],
        (D,r)=>{const c=cohort(D,r);const band=a=>a==null?'Not recorded':a<30?'Under 30':a<50?'30–49':a<65?'50–64':a<80?'65–79':'80 and over';
          const order=['Under 30','30–49','50–64','65–79','80 and over','Not recorded'];
          return {value:c.length,unit:'patients',series:groupBy(c,p=>band(p._age),p=>p.id).sort((a,b)=>order.indexOf(a.label)-order.indexOf(b.label))};}),
      M('sex','Sex','Recorded sex of the same patients.',['patients'],
        (D,r)=>{const c=cohort(D,r);return {value:c.length,unit:'patients',series:groupBy(c,p=>/^f/i.test(p.sex||'')?'Female':/^m/i.test(p.sex||'')?'Male':'Not recorded',p=>p.id)};}),
      M('locality','Locality','Recorded locality of the same patients (15 most frequent).',['patients'],
        (D,r)=>{const c=cohort(D,r);return {value:c.length,unit:'patients',series:groupBy(c,p=>String(p.locality||'').trim()||'Not recorded',p=>p.id,15)};})
    ]},
    {id:'surgical',label:'Surgical pathways',metrics:[
      M('bytype','Stoma types formed','Stomas formed in the period by recorded stoma type (spellings joined).',['patients'],
        (D,r)=>{const s=allStomas(D).filter(x=>inR(x.formed,r));return {value:s.length,series:groupBy(s,x=>tidyType(x.type),x=>x.pid)};}),
      M('byconsultant','By consultant / firm','Patients with a stoma formed in the period, by the consultant recorded on the patient.',['patients'],
        (D,r)=>{const c=r.all?D.patients.filter(p=>p._stomas.length):cohort(D,r);return {value:c.length,unit:'patients',series:groupBy(c,p=>String(p.consultant||'').trim()||'Not recorded',p=>p.id,15)};}),
      M('reversalshare','Closed so far','Of the stomas formed in the period, how many are closed / reversed, refashioned, replaced by a new stoma or still present today.',['patients'],
        (D,r)=>{const s=allStomas(D).filter(x=>inR(x.formed,r)),end={reversed:'Closed / reversed',refashioned:'Refashioned',replaced:'Replaced'};const closed=s.filter(x=>!x.present&&x.endedBy==='reversed').length;
          return {value:s.length?pct(closed,s.length)+'%':'—',sub:closed+' of '+s.length,series:groupBy(s,x=>x.present?'Present':end[x.endedBy]||'Closed / reversed',x=>x.pid)};}),
      M('timetoreversal','Time to closure','Median days from formation to closure for stomas closed in the period with both dates recorded.',['patients'],
        (D,r)=>{const d=allStomas(D).filter(x=>inR(x.reversal,r)&&x.formed).map(x=>U().days(x.formed,x.reversal)).filter(n=>n!=null&&n>=0);
          return {value:d.length?median(d)+' days':'—',sub:d.length+' stoma'+(d.length===1?'':'s')+' with both dates'};})
    ]},
    {id:'complications',label:'Complications',metrics:[
      M('compatients','Patients with a complication','Patients with at least one complication recorded (dated in the period; any date for All dates).',['patients'],
        (D,r)=>{const c=D.patients.filter(p=>p._comp.some(k=>r.all||inR(k.date,r)));return {value:c.length,ids:c.map(p=>p.id)};}),
      M('comptypes','Complication types','Complications recorded in the period, by the complication named.',['patients'],
        (D,r)=>{const k=D.patients.flatMap(p=>p._comp.filter(x=>r.all||inR(x.date,r)).map(x=>Object.assign({pid:p.id},x)));return {value:k.length,series:groupBy(k,x=>x.text,x=>x.pid,15)};}),
      M('compstatus','Open and resolved','The same complications by status.',['patients'],
        (D,r)=>{const k=D.patients.flatMap(p=>p._comp.filter(x=>r.all||inR(x.date,r)).map(x=>Object.assign({pid:p.id},x)));return {value:k.length,series:groupBy(k,x=>x.status==='resolved'?'Resolved':'Open',x=>x.pid)};})
    ]},
    {id:'appliances',label:'Appliances',metrics:[
      M('products','Appliances and accessories used','Product names recorded on the ward, in correspondence and at attended clinic visits, dated in the period; each product counted once per admission or visit (records from the last 25 months).',['records','appointments'],
        (D,r)=>{const items=D.records.concat(D.appointments).flatMap(rec=>WSData.productsOf(rec,r.from,r.to).map(n=>({n,pid:rec.patient_id})));
          return {value:items.length,unit:'mentions',series:groupBy(items,x=>x.n,x=>x.pid,15)};})
    ]},
    {id:'investigations',label:'Investigations',metrics:[
      M('hospitalrecords','Hospital records pasted','Entries in Hospital records dated in the period, by section (lab results, imaging, ECG, operation notes, case summaries …).',['history'],
        (D,r)=>{const lab={surgery:'Performed procedures',consult:'Operation / consultation notes',imaging:'Medical imaging',ecg:'ECG',doc_icm:'iCM notes',poyc:'POYC medicines',case:'Case summaries',lab:'Lab results'};
          const h=D.history.filter(x=>r.all||inR(U().iso(x.entry_date),r));return {value:h.length,series:groupBy(h,x=>lab[x.category]||x.category||'Other',x=>x.patient_id)};}),
      M('labpatients','Patients with lab results','Patients with at least one lab result dated in the period.',['history'],
        (D,r)=>{const ids=[...new Set(D.history.filter(x=>x.category==='lab'&&(r.all||inR(U().iso(x.entry_date),r))).map(x=>String(x.patient_id)))];return {value:ids.length,ids};})
    ]},
    {id:'oncology',label:'Oncology',inactive:'Not available. The registry has no structured diagnosis or oncology field. Indications in pasted operation notes are free text and are not turned into statistics until a coding rule is agreed and validated.'},
    {id:'nursing',label:'Nursing outcomes',metrics:[
      M('records','Ward and clinic activity','Admissions, Encounters (each patient once a day; the automatic Schedule 5 notes are not counted) and attended clinic visits dated in the period (records from the last 25 months).',['records','encounters','appointments'],
        (D,r)=>{const x=[...D.records.filter(y=>y.kind==='episode'&&inR(U().iso(y.record_date),r)).map(y=>['Admission',y.patient_id]),
            ...D.encounters.filter(y=>inR(U().iso(y.encounter_date),r)).map(y=>['Encounter',y.patient_id]),...apptsIn(D,r).filter(y=>y.status==='attended').map(y=>['Clinic visit',y.patient_id])];
          return {value:x.length,series:groupBy(x,y=>y[0],y=>y[1])};}),
      M('dna','Did not attend','Share of attended + did-not-attend appointments in the period that were not attended.',['appointments'],
        (D,r)=>{const a=apptsIn(D,r),att=a.filter(x=>x.status==='attended').length,dna=a.filter(x=>x.status==='did_not_attend');
          return {value:att+dna.length?pct(dna.length,att+dna.length)+'%':'—',sub:dna.length+' of '+(att+dna.length),ids:[...new Set(dna.map(x=>String(x.patient_id)))]};})
    ]},
    {id:'qol',label:'Quality of life',inactive:'Not available. No validated patient-reported outcome measure (e.g. a stoma quality-of-life questionnaire) is recorded in the registry yet, so no score is shown.'},
    {id:'service',label:'Service management',metrics:[
      M('apptstatus','Appointments by outcome','Clinic appointments dated in the period by status (tele follow-ups not counted).',['appointments'],
        (D,r)=>{const a=apptsIn(D,r);const lab={attended:'Attended',did_not_attend:'Did not attend',cancelled:'Cancelled',booked:'Booked'};return {value:a.length,series:groupBy(a,x=>lab[x.status]||String(x.status||'Not recorded'),x=>x.patient_id)};}),
      M('apptmonth','Appointments per month','Clinic appointments dated in the period, by month (tele follow-ups not counted).',['appointments'],
        (D,r)=>{const a=apptsIn(D,r);const s=groupBy(a,x=>U().iso(x.appt_date).slice(0,7),x=>x.patient_id).sort((x,y)=>x.label.localeCompare(y.label));return {value:a.length,series:s.slice(-24)};}),
      M('inpatients','Inpatients now','Patients on the Handover now.',['ward'],
        D=>({value:D.ward.length,ids:D.ward.map(x=>x.p.id)})),
      M('newpatients','New registrations','Patients added to the registry in the period (date the record was created).',['patients'],
        (D,r)=>{const c=D.patients.filter(p=>inR(U().iso(p.created_at),r));return {value:c.length,ids:c.map(p=>p.id)};})
    ]},
    {id:'predictive',label:'Predictive analytics',inactive:'Inactive. No predictive model has been validated or authorised for this service. Candidate risk factors, model performance and any risk score will only appear after validation on local data, clinical governance approval and authorisation.'},
    {id:'research',label:'Research & AI',inactive:'Inactive. Research cohorts and AI-assisted analysis require an approved protocol, data-protection review and validation. No patient data is sent to any AI or outside service from this workspace.'},
    {id:'quality',label:'Data quality',metrics:[
      M('nodate','Stoma without surgery date','Patients with a stoma type recorded but no surgery date on any stoma.',['patients'],
        D=>{const c=D.patients.filter(p=>p._stomas.length&&p._stomas.some(s=>s.type)&&!p._stomas.some(s=>s.formed));return {value:c.length,ids:c.map(p=>p.id)};}),
      M('notype','Stoma without type','Patients with a stoma recorded whose type is empty.',['patients'],
        D=>{const c=D.patients.filter(p=>p._stomas.some(s=>!String(s.type||'').trim()));return {value:c.length,ids:c.map(p=>p.id)};}),
      M('generic','Type too general','Stomas recorded only as "Colostomy" or "Ileostomy" (not End / Loop / …).',['patients'],
        D=>{const c=D.patients.filter(p=>p._stomas.some(s=>/^(colostomy|ileostomy)$/i.test(String(s.type||'').trim())));return {value:c.length,ids:c.map(p=>p.id)};}),
      M('noconsultant','No consultant','Patients with a stoma and no consultant recorded.',['patients'],
        D=>{const c=D.patients.filter(p=>p._stomas.length&&!String(p.consultant||'').trim());return {value:c.length,ids:c.map(p=>p.id)};}),
      M('nodob','No date of birth','Patients with no date of birth recorded.',['patients'],
        D=>{const c=D.patients.filter(p=>!U().iso(p.date_of_birth));return {value:c.length,ids:c.map(p=>p.id)};}),
      M('dupid','Possible duplicates','Patients sharing the same ID card number (spaces, letter case and leading zeros ignored).',['patients'],
        D=>{const m=new Map();D.patients.forEach(p=>{const k=normId(p.id_card);if(!k)return;if(!m.has(k))m.set(k,[]);m.get(k).push(p);});
          const d=[...m.values()].filter(a=>a.length>1);return {value:d.length,unit:'ID numbers',ids:d.flat().map(p=>p.id)};})
    ]}
  ];
  return {periods,range,CATS,_groupBy:groupBy,_tidyType:tidyType};
})();
