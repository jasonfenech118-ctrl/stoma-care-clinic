/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 — data layer (READ-ONLY).

   Reads the same Supabase tables as the current Stoma Roster, through the
   same signed-in session, so the database's own row-level security decides
   what can be read — exactly as for the current version. Nothing here writes
   clinical data: every query is a SELECT. Clinical changes are made in the
   current version (each workspace links to the exact page).

   Data isolation: everything is kept in memory for the signed-in account
   only. wipe() drops it (sign-out, expired session, another account); a query
   that finishes after that is discarded.
   ─────────────────────────────────────────────────────────────────────────── */
window.WSData=(()=>{
  'use strict';
  let SB=null,owner=null,epoch=0;
  const cache=new Map();
  const PAGE=1000,MAX_ROWS=50000;

  function init(client,userId){SB=client;owner=userId;epoch++;cache.clear();}
  function wipe(){epoch++;cache.clear();owner=null;SB=null;}
  const ownerId=()=>owner;

  /* ---------- dates ---------- */
  const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
  const iso=v=>/^\d{4}-\d{2}-\d{2}/.test(String(v||''))?String(v).slice(0,10):'';
  const addDays=(d,n)=>{const t=Date.parse(iso(d));return isFinite(t)?new Date(t+n*864e5).toISOString().slice(0,10):'';};
  const days=(a,b)=>{const x=Date.parse(iso(a)),y=Date.parse(iso(b));return isFinite(x)&&isFinite(y)?Math.round((y-x)/864e5):null;};
  const MON=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const fmt=v=>{const d=iso(v);if(!d)return '';const [y,m,dd]=d.split('-');return dd+' '+MON[+m-1]+' '+(+y<1000?'(year missing)':y);};

  /* ---------- reading ---------- */
  const isMissing=e=>/does not exist|schema cache|relation|Could not find/i.test(String(e&&(e.message||e)));
  async function fetchAll(table,build,cols){
    const my=epoch,rows=[];
    for(let off=0;off<MAX_ROWS;off+=PAGE){
      let q=SB.from(table).select(cols||'*');
      if(build)q=build(q);
      const {data,error}=await q.range(off,off+PAGE-1);
      if(my!==epoch)throw new Error('stale');
      if(error){if(isMissing(error))return {rows:[],missing:true};throw error;}
      rows.push(...(data||[]));
      if(!data||data.length<PAGE)break;
    }
    return {rows,missing:false};
  }
  // One request per key per signed-in account; a failure is not cached.
  function memo(k,fn){
    if(!SB)return Promise.reject(new Error('Not signed in'));
    if(!cache.has(k)){const my=epoch;cache.set(k,fn().then(v=>{if(my!==epoch)throw new Error('stale');return v;}).catch(e=>{if(my===epoch)cache.delete(k);throw e;}));}
    return cache.get(k);
  }

  /* ---------- patients ---------- */
  const J=v=>{if(typeof v==='string'){try{v=JSON.parse(v);}catch(e){v=null;}}return Array.isArray(v)?v:[];};
  // The patient's stomas, from the same fields and rules as the current version's
  // stoma list (patientStomaList): the first stoma, second stomas formed with it,
  // refashionings and later new stomas. A refashioning takes the place, and the
  // number, of the stoma it remade; one replaced at its site or closed in the
  // operation history is no longer present either.
  //   present   the patient has it now
  //   until     the day it ended (reversed, replaced or refashioned), if known
  //   endedBy   'reversed', 'replaced' or 'refashioned'
  // A mucus fistula mark left behind when the type was corrected is ignored, as in
  // the current version (withoutOldMucusMark there says when).
  const isMucus=t=>/muc\w*\s*fistula/i.test(String(t||''));
  function oldMark(p){
    const marked=s=>!!(s&&s.mucus_fistula&&String(s.type||'').trim()&&!isMucus(s.type)),open=x=>x&&!x.reversal_date&&!x.closure_date&&!x.superseded_date;
    const others=J(p.initial_stomas).concat(J(p.extra_stomas)).filter(open),m=others.filter(marked);if(m.length!==1)return null;
    const base=(p.surgery_date||String(p.stoma_type||'').trim())&&!p.reversal_date&&!p.stoma_superseded_date;
    const working=(base&&!isMucus(p.stoma_type))||others.some(x=>!x.mucus_fistula&&!isMucus(x.type))||J(p.extra_refashionings).some(x=>open(x)&&!isMucus(x.type));
    return !working&&((base&&isMucus(p.stoma_type))||others.some(x=>isMucus(x.type)))?(m[0].uid||m[0].type+'|'+(m[0].location||'')):null;
  }
  function stomasOf(p){
    const out=[],wrong=oldMark(p),marked=s=>s.mucus_fistula&&!(wrong&&wrong===(s.uid||s.type+'|'+(s.location||'')));
    // `oldId`: how an appliance entry named this stoma before it had an id of its own.
    const add=(kind,oldId,s,formed,reversal,superseded,operation)=>out.push({uid:String(s.uid||oldId),oldId,kind,
      made:String(s.type||'').trim(),type:marked(s)?'Mucus Fistula':String(s.type||'').trim(),location:s.location||'',formed:iso(formed),discharge:iso(s.discharge_date),
      reversal:iso(reversal),superseded:iso(superseded),operation:operation||'',target:String(s.target_uid||'')});
    if(p.surgery_date||String(p.stoma_type||'').trim())add('first','base',{uid:'base',type:p.stoma_type,location:p.stoma_location,discharge_date:p.discharge_date},
      p.surgery_date,p.reversal_date,p.stoma_superseded_date,p.procedure_performed||p.findings);
    J(p.initial_stomas).filter(Boolean).forEach((s,i)=>add('initial','init:'+(s.type||'')+':'+(s.location||'')+':'+i,s,p.surgery_date,s.reversal_date,s.superseded_date,s.operation));
    // Records written before each refashioning / later stoma had its own entry.
    let refashioned=J(p.extra_refashionings).filter(Boolean),later=J(p.extra_stomas).filter(Boolean);
    if(!refashioned.length&&(p.refashion_formed_date||p.refashion_closure_date||p.refashion_discharge_date||p.refashion_findings))
      refashioned=[{formed_date:p.refashion_formed_date,closure_date:p.refashion_closure_date,discharge_date:p.refashion_discharge_date,findings:p.refashion_findings}];
    if(!later.length&&(p.newstoma_formed_date||p.newstoma_findings||p.newstoma_location||p.newstoma_closure_date))
      later=[{formed_date:p.newstoma_formed_date,location:p.newstoma_location,reversal_date:p.newstoma_closure_date,findings:p.newstoma_findings}];
    refashioned.forEach((r,i)=>add('refashion','ref:'+(r.formed_date||'#'+i),r,r.formed_date,r.closure_date,r.superseded_date,r.operation||r.findings));
    later.forEach((s,i)=>add('later','new:'+(s.formed_date||'#'+i),s,s.formed_date,s.reversal_date,s.superseded_date,s.operation||s.row_operation||s.findings));
    out.sort((a,b)=>(a.formed||'9999').localeCompare(b.formed||'9999'));
    let n=0;
    out.forEach(x=>{
      x.number=x.kind==='refashion'?(n||1):++n;
      x.present=!x.reversal&&!x.superseded;x.endedBy=x.reversal?'reversed':x.superseded?'replaced':'';
      // Stomas made at the first operation shared the patient's one reversal date on older records.
      x.until=x.reversal||x.superseded||(x.kind==='initial'?iso(p.reversal_date):'');
    });
    // A refashioning ends the stoma it names, else the latest one before it.
    const before=(i,ok)=>{for(let j=i-1;j>=0;j--)if(ok(out[j]))return out[j];return null;};
    out.forEach((r,i)=>{
      if(r.kind!=='refashion')return;
      const named=r.target&&out.find(x=>x.uid===r.target&&x!==r),gone=named||before(i,x=>x.present),ends=r.target?named:before(i,x=>!x.until);
      if(gone){gone.present=false;gone.endedBy=gone.endedBy||'refashioned';r.number=gone.number;}
      if(ends&&!ends.until)ends.until=r.formed;
      // One that does not say what was made kept the type it remade.
      if(!r.type){const from=named&&named.made?named:before(i,x=>x.made);if(from)r.made=r.type=from.made;}
    });
    J(p.stoma_operation_history).forEach(ev=>[].concat(ev&&ev.affected||[]).forEach(a=>{
      const x=a&&out.find(q=>q.uid===String(a.uid||''));if(!x||a.state==='present')return;
      x.until=iso(ev.date)||x.until;
      if(a.state==='refashioned'||a.state==='replaced'){x.present=false;x.endedBy=a.state;}
      if(a.state==='reversed'&&ev.date_unknown&&!x.reversal){x.present=false;x.endedBy='reversed';}
    }));
    return out;
  }
  // What a patient wears an appliance on today (stomasPresentOn); a fistula, or the
  // drain or wound being bagged, takes the place of a stoma.
  const worn=p=>p._stomas.length||!isFistula(p)?p._stomas:[{uid:'fistula',oldId:'fistula',kind:'fistula',formed:iso(p.fistula_operation_date),until:''}];
  function wearing(p){
    const t=today(),history=J(p.stoma_operation_history).length>0;
    return worn(p).filter(s=>(!history||s.present)&&!(s.formed>t)&&!(s.until&&s.until<=t));
  }
  function complicationsOf(p){
    return J(p.complications).filter(x=>x&&(x.text||x.name)).map(x=>({text:String(x.text||x.name).trim(),stoma:String(x.stoma||''),date:iso(x.date||x.on),
      status:x.status==='resolved'?'resolved':'open',resolved:iso(x.resolved_date)}));
  }
  const STATUS={active:'Active follow-up',awaiting_feedback:'Awaiting feedback',paused:'Paused',relocated_overseas:'Relocated overseas',discharged_gozo:'Discharged to Gozo',reversed:'Reversed',deceased:'Deceased'};
  const statusOf=p=>STATUS[isDeceased(p)?'deceased':fuStatus(p.followup_status)];
  function ageOf(p){
    const b=iso(p.date_of_birth);if(!b)return null;
    const end=iso(p.deceased_date)||today();
    let a=+end.slice(0,4)-+b.slice(0,4);if(end.slice(5)<b.slice(5))a--;return a>=0&&a<130?a:null;
  }
  // Deceased, or reversed with no stoma left: the Handover takes these patients
  // off by itself (handoverShouldAutoLeave).
  function leavesWard(p,stomas){
    if(isDeceased(p))return true;
    const t=today();
    if(stomas.some(s=>!(s.formed>t)&&(s.present||s.reversal>t||s.superseded>t)))return false;
    const dates=stomas.map(s=>s.reversal).filter(Boolean);[p.reversal_date,p.refashion_closure_date].forEach(d=>{if(iso(d))dates.push(iso(d));});
    const recorded=J(p.stoma_operation_history).some(e=>e&&!e.reverted_at&&(!e.date||iso(e.date)<=t)&&[].concat(e.affected||[]).some(a=>a&&a.state==='reversed'));
    return dates.some(d=>d<=t)||recorded||(!dates.length&&fuStatus(p.followup_status)==='reversed');
  }
  // Fistula and bagging-advice patients have their own page, and an archived record
  // was taken out of the registry: every list and count of stoma patients leaves
  // both out. `_kind` says so where they can still be opened.
  const isFistula=p=>String(p.patient_kind||'').trim().toLowerCase()==='fistula';
  const kindOf=p=>p.archived===true?'Archived':!isFistula(p)?'':String(p.fistula_category||'').trim().toLowerCase()==='bagging'?'Bagging advice':'Fistula patient';
  function norm(p){
    const name=[p.first_name,p.surname].filter(Boolean).join(' ').trim()||'Unnamed patient',stomas=stomasOf(p);
    return Object.assign({},p,{inpatient_ward:wardName(p.inpatient_ward),_name:name,_stomas:stomas,_comp:complicationsOf(p),_status:statusOf(p),_age:ageOf(p),
      _kind:kindOf(p),_registered:!kindOf(p),_offWard:leavesWard(p,stomas),
      _search:[name,p.id_card,p.phone_number,p.consultant,p.locality].filter(Boolean).join(' ').toLowerCase()});
  }
  // Everyone in the patients table (names on the Handover and on appointments) …
  const patients=()=>memo('patients',async()=>{const r=await fetchAll('patients',q=>q.order('surname',{ascending:true}));return {rows:r.rows.map(norm),missing:r.missing};});
  // … and the stoma patients of the Registry, which is what the figures count.
  const registered=()=>patients().then(r=>({rows:r.rows.filter(p=>p._registered),missing:r.missing}));
  // Without the placeholder visits an old administration tool wrote (the current
  // version leaves them out of its lists and reports too).
  const appointments=()=>memo('appointments',async()=>{const r=await fetchAll('appointments',q=>q.gte('appt_date',addDays(today(),-760)).order('appt_date',{ascending:true}));
    return {rows:r.rows.filter(a=>!legacyPlaceholder(a)),missing:r.missing};});
  const staff=()=>memo('staff',async()=>fetchAll('staff'));
  const bankStaff=()=>memo('bankStaff',async()=>fetchAll('bank_staff'));
  const sitings=()=>memo('sitings',async()=>fetchAll('siting_sessions',q=>q.gte('session_date',addDays(today(),-400))));
  // Lighter tables, read only when a workspace needs them.
  // On the Handover only, not in the registry (assets/handover-temporary.js). days: how long, in
  // Malta days. One who is on the ward from their own record by now is counted there.
  const temporary=()=>memo('temporary',async()=>{
    const [{rows},on]=await Promise.all([fetchAll('handover_temporary_patients',q=>q.is('removed_at',null).order('created_at',{ascending:true}),'id,first_name,surname,id_card,ward,bed,created_at'),ward()]);
    const known=new Set(on.rows.map(x=>normCard(x.p.id_card)).filter(Boolean));
    return rows.filter(r=>!known.has(normCard(r.id_card))).map(r=>({id:r.id,name:[r.first_name,r.surname].filter(Boolean).join(' '),ward:wardName(r.ward)||'',bed:r.bed||'',days:days(maltaDay(r.created_at),today())||0}));
  });
  const historyIndex=()=>memo('historyIndex',async()=>fetchAll('patient_history_entries',null,'patient_id,category,entry_date'));
  const recordIndex=()=>memo('recordIndex',async()=>fetchAll('clinical_records',q=>q.gte('record_date',addDays(today(),-760)),'patient_id,kind,title,detail,record_date,appliances'));
  // Encounters without their text; the one-line Schedule 5 notes are not reviews.
  const encounterIndex=()=>memo('encounterIndex',async()=>{
    const from=addDays(today(),-760);
    const [all,permit]=await Promise.all([fetchAll('encounters',q=>q.gte('encounter_date',from),'id,patient_id,encounter_date'),
      fetchAll('encounters',q=>q.gte('encounter_date',from).ilike('nursing_report','schedule%permit%'),'id,nursing_report')]);
    const skip=new Set(permit.rows.filter(e=>isPermitNote(e.nursing_report)).map(e=>String(e.id)));
    return {rows:all.rows.filter(e=>!skip.has(String(e.id))),missing:all.missing};
  });
  // The patients on the Handover now, by its own rule (loadHandover): marked as an
  // inpatient or with an admission still open. `due` is their next flange change.
  const ward=()=>memo('ward',async()=>{
    const [{rows:P},r]=await Promise.all([patients(),fetchAll('clinical_records',q=>q.eq('kind','episode').eq('is_current',true),'id,patient_id,record_date,discharge_date,appliances')]);
    if(r.missing)throw new Error('The admissions could not be read');
    const open=new Map();
    r.rows.filter(e=>e.patient_id&&!e.discharge_date).sort((a,b)=>String(a.record_date||'').localeCompare(String(b.record_date||''))||String(a.id||'').localeCompare(String(b.id||'')))
      .forEach(e=>{const k=String(e.patient_id);open.set(k,(open.get(k)||[]).concat([e]));});
    return {rows:P.filter(p=>(p.is_inpatient||open.has(String(p.id)))&&!p._offWard).map(p=>({p,due:flangeDue(p,open.get(String(p.id))||[])}))};
  });
  // Everything for one patient (their workspace).
  function patientDetail(pid){
    return memo('patient:'+pid,async()=>{
      // A part that cannot be read is named on the page, never shown as "none".
      const unread=[];
      const one=(label,t,b,cols)=>fetchAll(t,q=>b(q.eq('patient_id',pid)),cols).then(r=>{if(r.missing)unread.push(label);return r;},e=>{if(String(e.message)==='stale')throw e;unread.push(label);return {rows:[]};});
      const [rec,hist,letters,comms,appts,enc]=await Promise.all([
        one('admissions and appliances','clinical_records',q=>q.order('record_date',{ascending:false})),
        one('hospital records','patient_history_entries',q=>q.order('entry_date',{ascending:false})),
        one('discharge letters','patient_discharge_letters',q=>q.order('created_at',{ascending:false}),'id,patient_id,created_at,created_by_name'),
        one('correspondence','patient_communications',q=>q.order('communication_date',{ascending:false})),
        one('appointments','appointments',q=>q.order('appt_date',{ascending:false})),
        one('Encounters','encounters',q=>q.order('encounter_date',{ascending:false}),'id,patient_id,episode_id,encounter_date,created_at,created_by_name,nursing_report,assessment')]);
      const visits=appts.rows.filter(a=>!legacyPlaceholder(a));
      return {records:rec.rows,history:hist.rows,letters:letters.rows,comms:comms.rows,appts:visits,encounters:enc.rows.map(encounterOf),appliances:applianceHistory(rec.rows,visits),unread};
    });
  }
  /* ---------- appliances, wards and Encounters, as the current version stores them ---------- */
  // An admission keeps one entry per stoma per change in clinical_records.appliances;
  // a clinic visit keeps its own in appointments.stoma_appliances. Some products
  // were renamed (RENAMED_ACCESSORIES).
  const RENAMED={'filler paste':'Filler Paste with Alcohol','welland xpop513':'Lentell 201150/ XPOP513','welland nds13':'Salts NDS13'};
  const listOf=v=>{if(typeof v==='string'){const t=v.trim();if(!t)return [];if(/^[[{]/.test(t)){try{v=JSON.parse(t);}catch(e){}}if(typeof v==='string')v=t.split(/\s*[;,\n]\s*/);}return v==null?[]:Array.isArray(v)?v:[v];};
  const namesOf=v=>[...new Set(listOf(v).map(x=>String(x==null?'':x).trim()).map(x=>RENAMED[x.toLowerCase()]||x).filter(x=>x&&x!=='None'))];
  const applianceRows=v=>(typeof v==='string'&&!/^\s*[[{]/.test(v)?[]:listOf(v)).filter(x=>x&&typeof x==='object');
  const itemsOf=x=>[...new Set(namesOf(x&&x.appliances).concat(namesOf(x&&x.accessories)))];
  // Every appliance entry of one patient, newest first.
  function applianceHistory(records,appts){
    const out=[],add=(date,x,where)=>{const items=itemsOf(x);if(items.length)out.push({d:iso(date),items,where,stoma:[x.stoma_short,x.short,x.label,x.stoma_type].map(v=>String(v||'').trim()).find(v=>v&&!/^(no stoma recorded|stoma not yet recorded.*)$/i.test(v))||''});};
    records.forEach(r=>{
      const rows=applianceRows(r.appliances);
      if(r.kind==='episode')rows.forEach(x=>add(x.changed_on||r.record_date,x,x.ward||'Ward'));
      else if(r.kind==='appliance'){if(rows.length)rows.forEach(x=>add(x.changed_on||r.record_date,x,'Correspondence'));else add(r.record_date,{appliances:r.title,accessories:r.detail},'Ward');}
    });
    appts.filter(a=>a.status==='attended').forEach(a=>{const rows=applianceRows(a.stoma_appliances);if(rows.length)rows.forEach(x=>add(a.appt_date,x,'Clinic'));else add(a.appt_date,a,'Clinic');});
    return out.sort((a,b)=>b.d.localeCompare(a.d));
  }
  // The products of one ward record or attended clinic visit dated from … to, each once.
  function productsOf(r,from,to){
    const inside=d=>{d=iso(d);return !!d&&d>=from&&d<=to;},out=new Set(),put=x=>itemsOf(x).forEach(n=>out.add(n));
    if(r.kind){
      const rows=applianceRows(r.appliances);
      if(rows.length)rows.forEach(x=>{if(inside(x.changed_on||r.record_date))put(x);});
      else if(r.kind==='appliance'&&inside(r.record_date))put({appliances:r.title,accessories:r.detail});
    }else if(r.status==='attended'&&inside(r.appt_date)){
      const rows=applianceRows(r.stoma_appliances);
      if(rows.length)rows.forEach(put);else put(r);
    }
    return [...out];
  }
  // Wonderland is written W/Land and "SW 2" is SW2, as in the current version (wardName in index.html).
  function wardName(w){return /^\W*W(?:ONDER|\W*)LAND\W*$/i.test(String(w||''))?'W/Land':typeof w==='string'?w.trim().replace(/^(SW|MW|SAU|URO|MAU|MIU|ORTO)[\s.-]+(\d+)$/i,(m,a,n)=>a.toUpperCase()+n):w;}
  // "Ward SW4, Bed 3" as the admission was opened, else the ward of its latest appliance entry.
  function wardOf(r){
    const m=/Ward\s*([^,]+?)(?:,\s*Bed\s*(.+))?$/i.exec(String(r&&r.detail||''));
    if(m&&m[1].trim())return wardName(m[1])+(m[2]?' · bed '+m[2].trim():'');
    const w=applianceRows(r&&r.appliances).filter(x=>x.ward);return w.length?String(w[w.length-1].ward):'';
  }
  // The one-line note the app writes by itself when a Schedule 5 step is ticked.
  const isPermitNote=t=>/^schedule\s*(?:5|v)\s*permit\b[^\n]*$/i.test(String(t||'').trim());
  function encounterOf(e){
    let a=e.assessment;if(typeof a==='string'){try{a=JSON.parse(a);}catch(x){a=null;}}
    const versions=J(a&&a.versions).length;
    return {id:e.id,date:iso(e.encounter_date||e.created_at),by:String(e.created_by_name||'').trim(),versions:Math.max(1,versions),
      permit:!versions&&!(a&&a.snapshot)&&isPermitNote(e.nursing_report),
      text:String(e.nursing_report||'').replace(/\{\/?(?:red|orange|green|blue|purple)\}/g,'').replace(/\*\*|__/g,'').replace(/\s+/g,' ').trim()};
  }
  // The two-piece products of the appliance catalogue (index.html, system 'two'); a test keeps the lists the same.
  const TWO_PIECE=['Hollister 24730','Hollister 25300','Hollister 25760','Hollister 27300','Hollister 27420','Hollister 27830','Hollister 34200',
    'Closed Bag 45mm','Closed Bag 57mm','Closed Bag 70mm','Drainable Bag 45mm','Drainable Bag 57mm','Drainable Bag 70mm','Drainable Bag 100mm',
    'Uro/transparent Bag 45mm','Uro/transparent Bag 57mm','Uro/transparent Bag 70mm','Microporous 45mm','Microporous 57mm','Microporous 70mm',
    'Deep Convexity 45/22mm','Deep Convexity 57/41mm','Deep Convexity Flange 45/25mm','Deep Convexity Flange 45/28mm','Deep Convexity Flange 45/32mm','Deep Convexity Flange 45/35mm',
    'Deep Convexity Flange 57/38mm','Deep Convexity Flange 57/45mm','Stomahesive Flange 45mm','Stomahesive Flange 57mm','Stomahesive Flange 70mm','Stomahesive Flange 100mm'];
  const twoPiece=t=>/flange|deep\s*convex|microporous/i.test(t)||TWO_PIECE.some(n=>t.includes(n));
  /* The next flange change of a patient on the Handover: the date on the flange chip
     (patients.flange_due), as long as the appliance in use is a two-piece — the rule
     of the current version's bell (flangeReminderTargets). `eps` are the patient's
     open admissions, oldest first. */
  function flangeDue(p,eps){
    const due=iso(p.flange_due);if(!due)return '';
    const all=worn(p),now=wearing(p),history=J(p.stoma_operation_history).length>0,own=s=>s.kind!=='refashion'&&s.kind!=='later';
    const rows=eps.flatMap(e=>applianceRows(e.appliances).map(x=>({uid:String(x.stoma_uid||''),on:String(x.changed_on||e.record_date||''),items:namesOf(x.appliances)})));
    // The stoma of an entry; one saved before the stoma had its own id is matched by its old id.
    const link=uid=>{
      if(!uid||uid==='unassigned')return '';
      if(all.some(s=>s.uid===uid))return uid;
      const m=all.filter(s=>s.oldId===uid&&(s.kind==='initial'||s.formed));return m.length===1?m[0].uid:uid;
    };
    // The newest entry decides, also when it was cleared: first for each id an entry
    // was saved with, then for each stoma (one saved without an id belongs to the only stoma).
    const newest=list=>list.reduce((a,r)=>!a||r.on>=a.on?r:a,null),two=r=>!!r&&twoPiece(r.items.join(', '));
    const byId=new Map();rows.forEach(r=>{const k=r.uid||'unassigned';byId.set(k,newest([byId.get(k),r].filter(Boolean)));});
    const last=[...byId.values()];
    if(last.length&&all.length)return now.some(s=>{
      const r=newest(last.filter(x=>link(x.uid)===s.uid).concat(own(s)&&now.length===1?last.filter(x=>!link(x.uid)):[]));
      return two(r)&&(link(r.uid)===s.uid||all.length===1);
    })?due:'';
    if(last.length)return last.some(two)?due:'';
    // Nothing selected in this admission yet: the appliance line typed on the Handover.
    const typed=!history&&now.every(own);
    return typed&&twoPiece(String(p.inpatient_notes||'').replace(/\s*-\s*flange due[^,;·]*/gi,''))?due:'';
  }
  // The nurse an appointment is booked with (a staff nurse or a bank nurse).
  const nurseOf=a=>String(a&&(a.assigned_to||a.bank_staff_id)||'');
  // Two or more bookings at the same time for the same nurse, from today on.
  function doubleBookings(A){
    const t=today(),m=new Map();
    A.filter(x=>x.status!=='cancelled'&&iso(x.appt_date)>=t).forEach(x=>{const w=nurseOf(x);if(!w||!x.appt_slot)return;const k=iso(x.appt_date)+'|'+x.appt_slot+'|'+w;m.set(k,(m.get(k)||[]).concat([x]));});
    return [...m.values()].filter(v=>v.length>1);
  }
  // Phone / community follow-ups are not clinic visits (withoutTeleAppointments in the reports).
  const isTele=a=>!!a&&a.community_followup===true;

  /* ---------- worklists counted with the current version's own rules ---------- */
  // Follow-up status, nurse owner and fistula test exactly as the current
  // version normalises them (normaliseFollowupStatus / normaliseFollowupOwner).
  const FU_STATUSES=['active','awaiting_feedback','paused','relocated_overseas','discharged_gozo','reversed','deceased'];
  const FU_ALIASES={reversal:'reversed',discharged_to_gozo:'discharged_gozo',gozo:'discharged_gozo',discharged_gozo:'discharged_gozo',
    relocated_abroad:'relocated_overseas',overseas:'relocated_overseas',abroad:'relocated_overseas',relocated:'relocated_overseas'};
  function fuStatus(s){let st=String(s||'active').trim().toLowerCase().replace(/\s+/g,'_');st=FU_ALIASES[st]||st;return FU_STATUSES.includes(st)?st:'active';}
  const OWNERS=['Common','Jacqueline','Jason','Lorraine','Tracey'];
  function fuOwner(o){
    const low=String(o||'Common').trim().toLowerCase();
    if(low.includes('jason'))return 'Jason';
    if(low.includes('jacqueline')||low.includes('jacklyn'))return 'Jacqueline';
    if(low.includes('lorraine'))return 'Lorraine';
    if(low.includes('tracey')||low.includes('galea')||low.includes('bartolo'))return 'Tracey';
    return 'Common';
  }
  // Every appointment of these patients, all dates, read 100 ids at a time
  // (as the current version does, so a long list never makes an over-long request).
  async function apptsOf(ids,cols){
    const rows=[];
    for(let i=0;i<ids.length;i+=100){const r=await fetchAll('appointments',q=>q.in('patient_id',ids.slice(i,i+100)),cols);if(r.missing)return {rows:[],missing:true};rows.push(...r.rows);}
    return {rows,missing:false};
  }
  const followupKey=p=>{const m=Number(p.followup_due_month),y=Number(p.followup_year);return m>=1&&m<=12&&y>2000?y*100+m:0;};
  // Follow-ups to book: the Follow-up Planning booking list for this month
  // (bcDuePatientsFor) — active follow-up, review month this month or carried
  // over from an earlier month, and no booked appointment from today on. An archived
  // record is never offered.
  const followupWorklist=()=>memo('followupWorklist',async()=>{
    const [{rows:P},{rows:A}]=await Promise.all([patients(),appointments()]);
    const t=today(),nowKey=+t.slice(0,4)*100+ +t.slice(5,7);
    const booked=new Set(A.filter(a=>/^\d{4}-\d{2}-\d{2}$/.test(String(a.appt_date||''))&&String(a.appt_date)>=t&&a.status==='booked').map(a=>String(a.patient_id)));
    const rows=P.filter(p=>p.archived!==true&&fuStatus(p.followup_status)==='active'&&followupKey(p)&&followupKey(p)<=nowKey&&!booked.has(String(p.id)))
      .map(p=>({p,key:followupKey(p),overdue:followupKey(p)<nowKey,owner:fuOwner(p.followup_owner)}))
      .sort((a,b)=>a.key-b.key||String(a.p._name||'').localeCompare(String(b.p._name||''),'en',{sensitivity:'base'}));
    return {rows,nowKey};
  });
  // Postop discharges still waiting for a first follow-up booking: the Postop
  // Discharges worklist (loadPostopDischarges). Read only — the current page
  // also repairs a missed discharge record when it opens; that stays there.
  const POSTOP_LEFT=new Set(['relocated_overseas','discharged_gozo','deceased']);
  const extraStatuses=p=>{let a=p&&p.extra_statuses;if(typeof a==='string'){try{a=JSON.parse(a);}catch(e){a=null;}}return Array.isArray(a)?a.map(fuStatus):[];};
  const isDeceased=p=>!!p&&(fuStatus(p.followup_status)==='deceased'||!!p.deceased_date||extraStatuses(p).includes('deceased'));
  const normCard=v=>String(v||'').trim().toUpperCase().replace(/\s+/g,'').replace(/^0+(?=\d)/,'');
  const jsonHas=v=>{if(Array.isArray(v))return v.length>0;if(v&&typeof v==='object')return Object.keys(v).length>0;if(typeof v!=='string'||!v.trim())return false;
    try{const p=JSON.parse(v);return Array.isArray(p)?p.length>0:!!(p&&typeof p==='object'&&Object.keys(p).length);}catch(e){return v.trim()!=='[]'&&v.trim()!=='{}';}};
  const LEGACY_FROM=Date.parse('2026-09-21T21:44:18Z'),LEGACY_TO=Date.parse('2026-09-22T16:15:00Z');
  // A batch of "attended" rows written by an old administration tool (isLegacyAdminAppliancePlaceholder).
  function legacyPlaceholder(a){
    if(!a||String(a.status||'')!=='attended'||String(a.appt_slot||'').slice(0,5)!=='09:00'||a.assigned_to||a.bank_staff_id)return false;
    const s=Date.parse(String(a.outcome_recorded_at||''));
    if(!Number.isFinite(s)||s<LEGACY_FROM||s>=LEGACY_TO||String(a.appt_date||'')!==String(a.outcome_recorded_at||'').slice(0,10))return false;
    return jsonHas(a.stoma_appliances)||jsonHas(a.appliances)||jsonHas(a.accessories);
  }
  const maltaDay=t=>{try{return new Date(t).toLocaleDateString('en-CA',{timeZone:'Europe/Malta'});}catch(e){return String(t).slice(0,10);}};
  // Booked after the discharge was recorded (postopBookedAfter).
  function bookedAfter(a,ep){
    if(!a||!a.created_at)return true;
    const day=String(ep&&ep.discharge_date||'').slice(0,10);
    let at=ep&&ep.postop_discharged_at;
    if(!at&&ep&&ep.updated_at&&maltaDay(ep.updated_at)===day)at=ep.updated_at;
    const after=x=>at?new Date(x).getTime()>new Date(at).getTime():maltaDay(x)>=day;
    if(a.rescheduled_at&&after(a.rescheduled_at))return true;
    return after(a.created_at);
  }
  const hasAppliance=e=>{let a=e&&e.appliances;if(typeof a==='string'){try{a=JSON.parse(a);}catch(_){a=null;}}return a&&(Array.isArray(a)?a:[a]).some(r=>r&&typeof r==='object')?1:0;};
  const postopWorklist=()=>memo('postopWorklist',async()=>{
    const {rows:P}=await patients();
    const t=today(),EP='id,patient_id,record_date,discharge_date,appliances,updated_at';
    let r=await fetchAll('clinical_records',q=>q.eq('kind','episode'),EP+',postop_discharged_at');
    if(r.missing)r=await fetchAll('clinical_records',q=>q.eq('kind','episode'),EP);
    const all=r.rows.filter(x=>x.discharge_date).sort((a,b)=>String(b.discharge_date).localeCompare(String(a.discharge_date)));
    if(!all.length)return {rows:[]};
    // "Set follow-up & remove" marks, read on their own (the column may not exist yet).
    try{const m=await fetchAll('clinical_records',q=>q.eq('kind','episode'),'id,postop_followup_set_at');
      const set=new Map(m.rows.filter(x=>x.postop_followup_set_at).map(x=>[String(x.id),x.postop_followup_set_at]));
      all.forEach(x=>{if(set.has(String(x.id)))x.postop_followup_set_at=set.get(String(x.id));});}catch(e){if(String(e.message)==='stale')throw e;}
    const byId=new Map(P.map(p=>[String(p.id),p]));
    // The latest discharge per person (latestPostopEpisodes: one row per ID card).
    const latest=new Map(),rank=x=>String(x.discharge_date||'')+'|'+hasAppliance(x)+'|'+String(x.record_date||'')+'|'+String(x.id||'');
    all.forEach(ep=>{const card=normCard((byId.get(String(ep.patient_id))||{}).id_card);
      const k=card?'card:'+card:(ep.patient_id?'patient:'+ep.patient_id:'episode:'+ep.id),cur=latest.get(k);
      if(!cur||rank(ep)>rank(cur))latest.set(k,ep);});
    // Appointments on a duplicate record (same ID card) count for the same person.
    const ids=[...new Set(all.map(e=>e.patient_id).filter(Boolean).map(String))];
    const pidByCard={};ids.forEach(pid=>{const c=normCard((byId.get(pid)||{}).id_card);if(c)pidByCard[c]=pid;});
    const variants=new Set(ids.map(pid=>String((byId.get(pid)||{}).id_card||'').trim()).filter(Boolean)
      .flatMap(c=>{const n=normCard(c);return [c,n,'0'+n,'00'+n].flatMap(v=>[v,v.toLowerCase()]);}));
    const apptIds=new Set(ids),aliasTo={};
    P.forEach(x=>{if(x.id_card==null||!variants.has(String(x.id_card)))return;const own=pidByCard[normCard(x.id_card)];
      if(own&&String(x.id)!==own){apptIds.add(String(x.id));aliasTo[String(x.id)]=own;}});
    const COLS='patient_id,appt_date,appt_slot,status,assigned_to,bank_staff_id,outcome_recorded_at,appliances,accessories,stoma_appliances,created_at';
    let ap=await apptsOf([...apptIds],COLS+',rescheduled_at');
    if(ap.missing)ap=await apptsOf([...apptIds],COLS);
    const follow=new Map();
    ap.rows.forEach(a0=>{
      if(!a0||!a0.patient_id||!a0.appt_date)return;
      const own=aliasTo[String(a0.patient_id)],a=own?Object.assign({},a0,{patient_id:own}):a0;
      if(legacyPlaceholder(a)||!['booked','attended','cancelled','did_not_attend'].includes(String(a.status||'')))return;
      const k=String(a.patient_id);if(!follow.has(k))follow.set(k,[]);follow.get(k).push(a);
    });
    const state=ep=>{
      const pt=byId.get(String(ep.patient_id))||{};
      if(pt.archived===true)return 'archived';
      if(String(pt.patient_kind||'').trim().toLowerCase()==='fistula')return 'fistula';
      if(pt.is_inpatient===true)return 'inpatient';
      if(ep.postop_followup_set_at)return 'set-followup';
      const since=String(ep.record_date||ep.discharge_date||'').slice(0,10),onOrAfter=v=>{const d=String(v||'').slice(0,10);return !!d&&d>=since;};
      if(POSTOP_LEFT.has(fuStatus(pt.followup_status))||isDeceased(pt)||extraStatuses(pt).some(x=>POSTOP_LEFT.has(x))
        ||onOrAfter(pt.discharged_gozo_date)||onOrAfter(pt.relocated_overseas_date))return 'left';
      const rev=String(pt.reversal_date||'').slice(0,10);
      if(fuStatus(pt.followup_status)==='reversed'||extraStatuses(pt).includes('reversed')||(rev&&rev>=since))return 'reversed';
      const after=(follow.get(String(ep.patient_id))||[]).filter(a=>String(a.appt_date)>=String(ep.discharge_date));
      if(after.some(a=>String(a.status)==='booked'&&(bookedAfter(a,ep)||String(a.appt_date||'').slice(0,10)<=t)))return 'booked';
      if(after.some(a=>String(a.status)==='attended'))return 'completed';
      if(after.some(a=>String(a.status)==='did_not_attend'))return 'dntu';
      return 'waiting';
    };
    const rows=[...latest.values()].filter(ep=>state(ep)==='waiting').map(ep=>({ep,p:byId.get(String(ep.patient_id))||null}))
      .sort((a,b)=>String(a.ep.discharge_date).localeCompare(String(b.ep.discharge_date)));
    return {rows};
  });

  /* ---------- roster, attendance, rotation, orders (V2) ---------- */
  const pad=n=>String(n).padStart(2,'0');
  // One month of the roster with the same reads as the current version's
  // renderRoster() (active staff, roster rows, bank staff assignments with the
  // bank nurse's name, overtime / TIL leave records with the staff name).
  function rosterMonth(y,m){
    const s1=y+'-'+pad(m+1)+'-01',s2=y+'-'+pad(m+1)+'-'+pad(new Date(y,m+1,0).getDate());
    return memo('roster:'+s1,async()=>{
      const [st,ro,bk,ot,ho]=await Promise.all([
        fetchAll('staff',q=>q.eq('is_active',true)),
        fetchAll('roster',q=>q.gte('roster_date',s1).lte('roster_date',s2)),
        fetchAll('bank_staff_assignments',q=>q.gte('work_date',s1).lte('work_date',s2),'*, bank_staff(full_name)'),
        fetchAll('leave_records',q=>q.eq('leave_type','overtime').gte('start_date',s1).lte('start_date',s2),'*, staff(full_name)'),
        fetchAll('public_holidays').catch(()=>({rows:[]}))]);
      return {staff:st.rows,roster:ro.rows,bank:bk.rows,overtime:ot.rows,holidays:ho.rows,missing:st.missing||ro.missing};
    });
  }
  const attendance=date=>memo('attendance:'+date,async()=>fetchAll('daily_attendance',q=>q.eq('attendance_date',date).order('staff_name',{ascending:true})));
  async function one(table,build,cols){
    const my=epoch;const {data,error}=await build(SB.from(table).select(cols||'*')).maybeSingle();
    if(my!==epoch)throw new Error('stale');
    if(error){if(isMissing(error))return null;throw error;}
    return data||null;
  }
  const rotation=()=>memo('rotation',()=>one('surgical_rotation_current',q=>q.eq('id',1),'data,updated_at'));
  const order=week=>memo('order:'+week,()=>one('clinic_orders',q=>q.eq('week_ending',week),'week_ending,status,updated_at'));
  return {init,wipe,ownerId,patients,appointments,staff,bankStaff,sitings,historyIndex,recordIndex,encounterIndex,patientDetail,
    rosterMonth,attendance,rotation,order,followupWorklist,postopWorklist,OWNERS,fuOwner,
    ward,temporary,registered,doubleBookings,wardOf,productsOf,isTele,_flangeDue:flangeDue,_norm:norm,_TWO_PIECE:TWO_PIECE,_RENAMED:RENAMED,
    util:{today,iso,addDays,days,fmt,J}};
})();
