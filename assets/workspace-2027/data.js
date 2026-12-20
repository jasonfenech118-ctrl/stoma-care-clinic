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
    rosterMonth,attendance,rotation,order,
    util:{today,iso,addDays,days,fmt,J}};
})();
