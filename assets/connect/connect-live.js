/* Stoma Care Connect — live storage (Phase 3).
   Loads and saves Connect records in the connect_* tables made by
   sql/connect-live.sql. The workflow rules stay in connect-core.js; this file only
   maps rows to the engine's state and writes back what changed.
   - Patient details (name, ID card, date of birth, stoma) are READ from the Stoma
     Roster patients table and never written back from here.
   - Connect's own details per patient (care plans, independence, referral, notes)
     live in connect_patient_files; episodes in connect_episodes; every action is
     appended to connect_audit.
   - The discharge letter is READ from the Stoma Roster (patient_discharge_letters) when
     somebody opens it, and is never kept in Connect's records (latestLetter).
   - Each row carries a version; a save that lost a race is refused by the database
     and reported as a conflict, so nobody overwrites a colleague's entry.
   - UUIDs are generated here and kept, so the records can move to Dataverse later. */
(function(root,factory){
  const api=factory(root.LetterView||(typeof require==='function'?require('../letter-view.js'):null));
  if(typeof module==='object'&&module.exports)module.exports=api;else root.ConnectLive=api;
})(typeof self!=='undefined'?self:this,function(LetterView){
  'use strict';
  const FILE_KEYS=['service','carePlans','appliances','precautions','independence','referral','internalNotes'];
  const BASIC_COLS='id,first_name,surname,id_card,date_of_birth,stoma_type,surgery_date,followup_status,deceased_date';
  const PATIENT_COLS=BASIC_COLS+',reversal_date,stoma_superseded_date,initial_stomas,extra_stomas,extra_refashionings,stoma_operation_history';
  // A database without one of the stoma columns still gives the first stoma.
  async function readPatients(ask){const r=await ask(PATIENT_COLS);return r.error&&/column|schema/i.test(r.error.message||'')?ask(BASIC_COLS):r;}
  /* The stomas the patient has now, from the Registry: the first one, any formed with
     it, later ones and refashionings, without those reversed or replaced. When all are
     closed, the first one is given. */
  function currentStomas(row){
    const J=v=>{if(typeof v==='string'){try{v=JSON.parse(v);}catch(e){v=null;}}return Array.isArray(v)?v.filter(Boolean):[];};
    const mf=t=>/muc\w*\s*fistula/i.test(String(t||'')),first={uid:'base',type:row.stoma_type,formed_date:row.surgery_date,reversal_date:row.reversal_date,superseded_date:row.stoma_superseded_date};
    const ended=new Set();J(row.stoma_operation_history).filter(e=>!e.reverted_at).forEach(e=>J(e.affected).forEach(a=>{if(a.state!=='present')ended.add(String(a.uid));}));
    let now=[first].concat(J(row.initial_stomas).map(x=>Object.assign({},x,{formed_date:row.surgery_date})),J(row.extra_refashionings),J(row.extra_stomas))
      .filter(x=>String(x.type||'').trim()&&!x.reversal_date&&!x.closure_date&&!x.superseded_date&&!ended.has(String(x.uid)));
    if(!now.length&&row.stoma_type)now=[first];
    // Marked as a mucus fistula it is called one, unless no other stoma is a working one.
    const working=now.some(x=>!x.mucus_fistula&&!mf(x.type));
    return now.map(x=>({code:'',type:x.mucus_fistula&&working?'Mucus Fistula':String(x.type).trim(),formed:x.formed_date||''}));
  }
  const clone=v=>JSON.parse(JSON.stringify(v));
  const normId=v=>String(v||'').trim().toUpperCase().replace(/\s+/g,'').replace(/^0+(?=\d)/,'');
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const conflictError=()=>Object.assign(new Error('Someone else changed this record while you were working. Your last change was not saved — the page will reload the latest version.'),{conflict:true,clinical:true});

  function basePatient(row,letterAt){
    return {id:row.id,idCard:String(row.id_card||''),firstName:row.first_name||'',surname:row.surname||'',dob:row.date_of_birth||null,
      stomas:currentStomas(row),
      dischargeLetter:letterAt?{approved:true,file:true}:null,   // on file; its text is read by latestLetter
      // A recorded date of death counts as deceased whatever the status says.
      followup:row.deceased_date?'deceased':String(row.followup_status||'active'),
      service:'',carePlans:[],appliances:[],precautions:'',independence:[],referral:null,internalNotes:''};
  }
  const fileOf=p=>{const o={};FILE_KEYS.forEach(k=>{o[k]=p[k]===undefined?null:p[k];});return o;};
  const episodeRecord=ep=>{const r=clone(ep);delete r._v;return r;};

  function create(SB,opts){
    const o=opts||{};
    const uuid=o.uuid||(()=>globalThis.crypto.randomUUID());
    let snap=null;               // what the database holds, as last loaded / saved
    const fileVersion={};        // patient id → version of connect_patient_files (0 = none yet)

    async function me(){
      const {data,error}=await SB.rpc('connect_me');
      if(error)return {error:/connect_me|function|schema cache|does not exist/i.test(error.message||'')?'not-installed':'unavailable',message:error.message};
      return data||{};
    }
    async function lettersFor(ids){
      const out={};if(!ids.length)return out;
      const {data}=await SB.from('patient_discharge_letters').select('patient_id,created_at').in('patient_id',ids);
      (data||[]).forEach(r=>{if(!out[r.patient_id]||r.created_at>out[r.patient_id])out[r.patient_id]=r.created_at;});
      return out;
    }
    /* The one letter that counts for a patient: the newest finished one. A newer letter with
       parts still to be filled in is being written, so it takes the place of the last one only
       when it is finished; when none is finished, the newest is given with what is missing.
       newer (that unfinished one) and earlier (how many came before) are for the Stoma Care
       Team only. Resolves to null when the patient has no letter. */
    async function latestLetter(patientId){
      const from=cols=>SB.from('patient_discharge_letters').select(cols).eq('patient_id',patientId);
      const {data,error}=await from('id,created_at,created_by_name,letter_date').order('created_at',{ascending:false});
      if(error)throw new Error('Could not read the discharge letter: '+error.message);
      const rows=data||[];let newest=null;
      for(let i=0;i<Math.min(rows.length,6);i++){
        const r=rows[i],{data:full,error:bad}=await from('letter_html').eq('id',r.id).limit(1);
        if(bad||!full||!full.length)throw new Error('Could not read the discharge letter: '+(bad?bad.message:'it is no longer there.'));
        const html=await LetterView.unpack(full[0].letter_html);
        const L={id:r.id,at:Date.parse(r.created_at)||null,date:String(r.letter_date||'').trim(),byName:String(r.created_by_name||'').trim(),html,blanks:LetterView.blanksIn(html)};
        if(!L.blanks.length)return {letter:L,newer:newest&&{at:newest.at,date:newest.date,byName:newest.byName,blanks:newest.blanks},earlier:rows.length-1-i};
        newest=newest||L;
      }
      return newest&&{letter:newest,newer:null,earlier:rows.length-1};
    }
    async function patientsFor(ids){
      if(!ids.length)return [];
      const [{data,error},letters]=await Promise.all([readPatients(c=>SB.from('patients').select(c).in('id',ids)),lettersFor(ids)]);
      if(error)throw new Error('Could not load patient details: '+error.message);
      return (data||[]).map(r=>basePatient(r,letters[r.id]));
    }
    async function load(){
      const [m,f,e,a]=await Promise.all([
        SB.from('connect_members').select('user_id,display_name,role,pilot,active'),
        SB.from('connect_patient_files').select('patient_id,record,version'),
        SB.from('connect_episodes').select('id,ref,patient_id,status,record,version'),
        SB.from('connect_audit').select('at,user_id,action,target,detail,entry').order('at',{ascending:true}).limit(5000)]);
      const bad=[m,f,e,a].find(x=>x.error);if(bad)throw new Error('Could not load Stoma Care Connect: '+bad.error.message);
      const files=f.data||[],eps=e.data||[];
      const ids=[...new Set(files.map(x=>x.patient_id).concat(eps.map(x=>x.patient_id)))];
      const pts=await patientsFor(ids);
      files.forEach(x=>{fileVersion[x.patient_id]=x.version;const p=pts.find(y=>y.id===x.patient_id);if(p)Object.assign(p,x.record||{});});
      const state={patients:pts,
        episodes:eps.map(x=>Object.assign(x.record||{},{id:x.id,ref:x.ref,patientId:x.patient_id,status:x.status,_v:x.version})),
        audit:(a.data||[]).map(x=>Object.assign({},x.entry||{},{at:Date.parse(x.at)||x.entry&&x.entry.at,by:x.user_id,action:x.action,target:x.target,detail:x.detail||''}))};
      const users=(m.data||[]).map(x=>({id:x.user_id,name:x.display_name,role:x.role,pilot:!!x.pilot,active:!!x.active}));
      snap=clone(state);
      return {state,users};
    }
    /* Stoma Care side only: find a Roster patient by ID card and add them to the
       working set (nothing is saved until a Connect entry is made). */
    async function findPatients(state,idCard){
      const q=String(idCard||'').replace(/[\s%,()]/g,'').toUpperCase();
      if(q.length<3)return [];
      const {data,error}=await readPatients(c=>SB.from('patients').select(c).ilike('id_card','%'+q+'%').limit(20));
      if(error)throw new Error('Could not search patients: '+error.message);
      const rows=data||[],letters=await lettersFor(rows.map(r=>r.id));
      rows.forEach(r=>{if(!state.patients.some(p=>p.id===r.id)){const p=basePatient(r,letters[r.id]);state.patients.push(p);snap.patients.push(clone(p));}});
      return rows.map(r=>r.id);
    }
    /* One Roster patient by id (the patient profile's 💬 link), added to the
       working set the same way; nothing is saved until a Connect entry is made. */
    async function addPatient(state,id){
      if(state.patients.some(p=>p.id===id))return id;
      const {data,error}=await readPatients(c=>SB.from('patients').select(c).eq('id',id).limit(1));
      if(error||!data||!data.length)return null;
      const r=data[0],letters=await lettersFor([r.id]);
      const p=basePatient(r,letters[r.id]);state.patients.push(p);snap.patients.push(clone(p));
      return r.id;
    }
    /* Look a patient up in the Stoma Roster by ID card, read-only, for the demo's
       CommCare "Open a ticket" test (Jason only; the caller checks). The same rule as
       the Roster: spaces, small letters and leading zeros do not matter. Nothing is
       added to Connect's records and nothing is saved. */
    async function lookupIdCard(idCard){
      const key=normId(idCard).replace(/[%_,()\\]/g,'');
      if(key.length<3)return [];
      const m=/^(\d+)(\D*)$/.exec(key),tries=new Set([key]);
      if(m)for(let z=1;m[1].length+z<=9;z++)tries.add('0'.repeat(z)+key);
      // Exact forms first (with leading zeros, small letters); older rows may also hold
      // spaces, so a wider match runs alongside. Both go through the same exact check.
      const [a,b]=await Promise.all([
        readPatients(c=>SB.from('patients').select(c).in('id_card',[...tries].flatMap(v=>[v,v.toLowerCase()])).limit(10)),
        m?readPatients(c=>SB.from('patients').select(c).ilike('id_card','%'+m[1]+'%'+m[2]+'%').limit(25)):{data:[]}]);
      const bad=[a,b].find(x=>x.error);if(bad)throw new Error('Could not search the Stoma Roster: '+bad.error.message);
      const seen=new Set(),rows=(a.data||[]).concat(b.data||[]).filter(r=>normId(r.id_card)===key&&!seen.has(r.id)&&seen.add(r.id));
      if(!rows.length)return [];
      const letters=await lettersFor(rows.map(r=>r.id));
      return rows.slice(0,5).map(r=>basePatient(r,letters[r.id]));
    }
    /* Write what changed since the last load / save. Order: patient files, then
       episodes, then the audit entries describing them. */
    async function save(state){
      if(!snap)throw new Error('Not loaded.');
      const was=Object.fromEntries(snap.patients.map(p=>[p.id,fileOf(p)]));
      for(const p of state.patients){
        const now=fileOf(p);if(same(now,was[p.id]||fileOf(basePatient({id:p.id}))))continue;
        const v=fileVersion[p.id]||0;
        if(!v){
          const {error}=await SB.from('connect_patient_files').insert({patient_id:p.id,record:now,version:1});
          if(error){if(/duplicate|unique|23505/i.test(error.message||''))throw conflictError();throw new Error('Could not save: '+error.message);}
          fileVersion[p.id]=1;
        }else{
          const {data,error}=await SB.from('connect_patient_files').update({record:now,version:v+1}).eq('patient_id',p.id).eq('version',v).select('patient_id');
          if(error){if(/connect_conflict/.test(error.message||''))throw conflictError();throw new Error('Could not save: '+error.message);}
          if(!data||!data.length)throw conflictError();
          fileVersion[p.id]=v+1;
        }
      }
      const old=Object.fromEntries(snap.episodes.map(x=>[x.id,x]));
      for(const ep of state.episodes){
        const prev=old[ep.id];
        if(!prev){
          const {error}=await SB.from('connect_episodes').insert({id:ep.id,ref:ep.ref,patient_id:ep.patientId,category:ep.category,status:ep.status,record:episodeRecord(ep),version:1});
          if(error){if(/duplicate|unique|23505/i.test(error.message||''))throw conflictError();throw new Error('Could not save: '+error.message);}
          ep._v=1;
        }else if(!same(episodeRecord(ep),episodeRecord(prev))){
          const v=prev._v;
          const {data,error}=await SB.from('connect_episodes').update({category:ep.category,status:ep.status,record:episodeRecord(ep),version:v+1}).eq('id',ep.id).eq('version',v).select('id');
          if(error){if(/connect_conflict/.test(error.message||''))throw conflictError();throw new Error('Could not save: '+error.message);}
          if(!data||!data.length)throw conflictError();
          ep._v=v+1;
        }
      }
      const fresh=state.audit.slice(snap.audit.length);
      if(fresh.length){
        const {error}=await SB.from('connect_audit').insert(fresh.map(x=>({action:x.action,target:x.target==null?null:String(x.target),detail:x.detail==null?null:String(x.detail),entry:x})));
        if(error)throw new Error('Saved, but the audit entry could not be written: '+error.message);
      }
      snap=clone(state);
      return true;
    }
    /* Jason only (the database enforces it). */
    async function setRollout(value){
      const {error}=await SB.from('connect_settings').update({rollout:value}).eq('id',1);
      if(error)throw new Error('Could not change the rollout: '+error.message);
    }
    async function addMember(email,name,role,pilot){
      const {error}=await SB.rpc('connect_add_member',{p_email:email,p_name:name,p_role:role,p_pilot:!!pilot});
      if(error)throw new Error(error.message);
    }
    async function updateMember(userId,patch){
      const {error}=await SB.from('connect_members').update(patch).eq('user_id',userId);
      if(error)throw new Error('Could not update the member: '+error.message);
    }
    return {me,load,save,findPatients,addPatient,lookupIdCard,latestLetter,setRollout,addMember,updateMember,newId:()=>uuid(),_snap:()=>snap};
  }

  /* Dataverse-ready export: the same UUIDs, Dataverse-style stoma_ column names.
     Mapping documented in docs/connect/dataverse-mapping.md. */
  function dataverseExport(state,users){
    const iso=ms=>ms?new Date(ms).toISOString():null;
    return {
      format:'stoma-connect-dataverse-v1',exportedAt:new Date().toISOString(),
      stoma_connectpatient:state.patients.filter(p=>FILE_KEYS.some(k=>{const v=p[k];return Array.isArray(v)?v.length:!!v;})).map(p=>({
        stoma_patientid:p.id,stoma_idcard:p.idCard,stoma_service:p.service||null,stoma_precautions:p.precautions||null,
        stoma_referral:p.referral?JSON.stringify(p.referral):null,stoma_independence:JSON.stringify(p.independence||[]),
        stoma_appliances:JSON.stringify(p.appliances||[])})),
      stoma_careplan:[].concat(...state.patients.map(p=>(p.carePlans||[]).map(v=>({stoma_patientid:p.id,stoma_version:v.version,stoma_summary:v.summary,
        stoma_sections:JSON.stringify(v.sections),stoma_issuedby:v.byName,stoma_issuedon:iso(v.at),stoma_acknowledgements:JSON.stringify(v.acks||[])})))),
      stoma_communicationepisode:state.episodes.map(e=>({stoma_communicationepisodeid:e.id,stoma_reference:e.ref,stoma_patientid:e.patientId,
        stoma_category:e.category,stoma_form:e.form||1,stoma_status:e.status,stoma_level:e.level,stoma_priority:e.priority,stoma_openedon:iso(e.openedAt),
        stoma_resolvedon:iso(e.resolvedAt),stoma_nextaction:e.nextAction||null,stoma_nextowner:e.nextOwner||null,stoma_reassesson:iso(e.reassessAt),
        stoma_answers:JSON.stringify(e.answers||{}),stoma_checklist:JSON.stringify(e.checklist||{}),stoma_flags:JSON.stringify(e.flags||{}),
        stoma_stomanurse:e.stomaOwner||null,stoma_commcarenurse:e.commcareOwner||null,stoma_dueon:iso(e.dueBy)})),
      stoma_episodeevent:[].concat(...state.episodes.map(e=>(e.events||[]).map(v=>({stoma_episodeeventid:v.id,stoma_communicationepisodeid:e.id,
        stoma_type:v.type,stoma_channel:v.channel,stoma_on:iso(v.at),stoma_byname:v.byName,stoma_relayedbyname:v.relayedByName||null,stoma_via:v.via||null,
        stoma_text:v.text||null,stoma_from:v.from||null,stoma_to:v.to||null,stoma_reason:v.reason||null})))),
      stoma_auditentry:state.audit.map(a=>({stoma_on:iso(a.at),stoma_userid:a.by,stoma_action:a.action,stoma_target:a.target==null?null:String(a.target),stoma_detail:a.detail||null})),
      stoma_member:(users||[]).map(u=>({stoma_userid:u.id,stoma_name:u.name,stoma_role:u.role}))
    };
  }
  return {create,dataverseExport,basePatient,currentStomas,FILE_KEYS};
});
