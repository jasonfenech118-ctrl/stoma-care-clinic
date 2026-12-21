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
  const fmt=v=>{const d=iso(v);if(!d)return '';const [y,m,dd]=d.split('-');return dd+' '+MON[+m-1]+' '+y;};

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
  // The patient's stomas, from the same fields as the current version's stoma
  // list: the first stoma, second stomas formed with it, refashionings and
  // later new stomas. Present = not closed and not replaced.
  function stomasOf(p){
    const out=[];
    if(p.surgery_date||String(p.stoma_type||'').trim())out.push({slot:'base',kind:'first',type:p.stoma_type||'',location:p.stoma_location||'',formed:iso(p.surgery_date),discharge:iso(p.discharge_date),
      reversal:iso(p.reversal_date),superseded:iso(p.stoma_superseded_date),operation:p.procedure_performed||p.findings||''});
    J(p.initial_stomas).forEach(s=>out.push({slot:'initial:'+(s.uid||''),kind:'initial',type:s.type||'',location:s.location||'',formed:iso(p.surgery_date),discharge:iso(s.discharge_date),
      reversal:iso(s.reversal_date),superseded:iso(s.superseded_date),operation:s.operation||''}));
    J(p.extra_refashionings).forEach(r=>out.push({slot:'refashion:'+(r.uid||''),kind:'refashion',type:r.type||'',location:r.location||'',formed:iso(r.formed_date),discharge:iso(r.discharge_date),
      reversal:iso(r.closure_date),superseded:'',operation:r.operation||r.findings||''}));
    J(p.extra_stomas).forEach(s=>out.push({slot:'later:'+(s.uid||''),kind:'later',type:s.type||'',location:s.location||'',formed:iso(s.formed_date),discharge:iso(s.discharge_date),
      reversal:iso(s.reversal_date||s.closure_date),superseded:iso(s.superseded_date),operation:s.operation||s.findings||''}));
    out.sort((a,b)=>(a.formed||'9999').localeCompare(b.formed||'9999'));
    out.forEach((x,i)=>{x.number=i+1;x.present=!x.reversal&&!x.superseded;});
    return out;
  }
  function complicationsOf(p){
    return J(p.complications).filter(x=>x&&(x.text||x.name)).map(x=>({text:String(x.text||x.name).trim(),stoma:String(x.stoma||''),date:iso(x.date||x.on),
      status:x.status==='resolved'?'resolved':'open',resolved:iso(x.resolved_date)}));
  }
  const STATUS={active:'Active follow-up',reversed:'Reversed',ever_reversed:'Reversed',deceased:'Deceased',discharged:'Discharged',gozo:'Discharged to Gozo',overseas:'Relocated overseas'};
  function statusOf(p){
    if(iso(p.deceased_date)||p.followup_status==='deceased')return 'Deceased';
    const s=String(p.followup_status||'active');return STATUS[s]||s.replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
  }
  function ageOf(p){
    const b=iso(p.date_of_birth);if(!b)return null;
    const end=iso(p.deceased_date)||today();
    let a=+end.slice(0,4)-+b.slice(0,4);if(end.slice(5)<b.slice(5))a--;return a>=0&&a<130?a:null;
  }
  function norm(p){
    const name=[p.first_name,p.surname].filter(Boolean).join(' ').trim()||'Unnamed patient';
    return Object.assign({},p,{_name:name,_stomas:stomasOf(p),_comp:complicationsOf(p),_status:statusOf(p),_age:ageOf(p),
      _search:(name+' '+(p.id_card||'')+' '+(p.consultant||'')+' '+(p.locality||'')).toLowerCase()});
  }
  const patients=()=>memo('patients',async()=>{const r=await fetchAll('patients',q=>q.order('surname',{ascending:true}));return {rows:r.rows.map(norm),missing:r.missing};});
  const appointments=()=>memo('appointments',async()=>fetchAll('appointments',q=>q.gte('appt_date',addDays(today(),-760)).order('appt_date',{ascending:true})));
  const staff=()=>memo('staff',async()=>fetchAll('staff'));
  const bankStaff=()=>memo('bankStaff',async()=>fetchAll('bank_staff'));
  const sitings=()=>memo('sitings',async()=>fetchAll('siting_sessions',q=>q.gte('session_date',addDays(today(),-400))));
  // Lighter tables, read only when a workspace needs them.
  const historyIndex=()=>memo('historyIndex',async()=>fetchAll('patient_history_entries',null,'patient_id,category,entry_date'));
  const applianceIndex=()=>memo('applianceIndex',async()=>fetchAll('clinical_records',q=>q.gte('record_date',addDays(today(),-760)),'patient_id,kind,record_date,stoma_appliances'));
  const records=ids=>memo('records:'+ids.slice().sort().join(','),async()=>ids.length?fetchAll('clinical_records',q=>q.in('patient_id',ids).order('record_date',{ascending:false})):{rows:[],missing:false});
  // Everything for one patient (their workspace).
  function patientDetail(pid){
    return memo('patient:'+pid,async()=>{
      const one=(t,b)=>fetchAll(t,q=>b(q.eq('patient_id',pid))).catch(e=>{if(String(e.message)==='stale')throw e;return {rows:[],missing:false,error:e};});
      const [rec,hist,letters,comms,appts]=await Promise.all([
        one('clinical_records',q=>q.order('record_date',{ascending:false})),
        one('patient_history_entries',q=>q.order('entry_date',{ascending:false})),
        one('patient_discharge_letters',q=>q.order('created_at',{ascending:false})),
        one('patient_communications',q=>q.order('communication_date',{ascending:false})),
        one('appointments',q=>q.order('appt_date',{ascending:false}))]);
      return {records:rec.rows,history:hist.rows,letters:letters.rows,comms:comms.rows,appts:appts.rows};
    });
  }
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
  // over from an earlier month, and no booked appointment from today on.
  const followupWorklist=()=>memo('followupWorklist',async()=>{
    const [{rows:P},{rows:A}]=await Promise.all([patients(),appointments()]);
    const t=today(),nowKey=+t.slice(0,4)*100+ +t.slice(5,7);
    const booked=new Set(A.filter(a=>/^\d{4}-\d{2}-\d{2}$/.test(String(a.appt_date||''))&&String(a.appt_date)>=t&&a.status==='booked').map(a=>String(a.patient_id)));
    const rows=P.filter(p=>fuStatus(p.followup_status)==='active'&&followupKey(p)&&followupKey(p)<=nowKey&&!booked.has(String(p.id)))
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
  return {init,wipe,ownerId,patients,appointments,staff,bankStaff,sitings,historyIndex,applianceIndex,records,patientDetail,stomasOf,complicationsOf,
    rosterMonth,attendance,rotation,order,followupWorklist,postopWorklist,OWNERS,fuOwner,
    util:{today,iso,addDays,days,fmt,J}};
})();
