// TEST ONLY. An in-memory stand-in for the research_* database functions
// (sql/research-platform.sql), with the same role checks and refusals, so the
// browser tests can drive the Research workspace without a database. Synthetic
// data only. The real functions are tested on PostgreSQL by run-sql-tests.sh.
//   window.__RD = {studies:[{id,title,methodology,predictive_models_authorised}],
//                  members:[{study_id,user_id,role,active}], dataset:[...]}
(function(){
  const RD=window.__RD=window.__RD||{studies:[],members:[],dataset:[]};
  const S=RD.state={obs:[],decisions:[],rels:[],relDecisions:[],audit:[],subjects:[],gt:{codes:[],code_revisions:[],excerpts:[],assignments:[],categories:[],links:[],memos:[],negative_cases:[],sampling:[],propositions:[]}};
  let n=1;const id=()=>'ab000000-0000-4000-8000-'+String(n++).padStart(12,'0');
  const err=(code,message)=>({data:null,error:{code,message}});
  const me=()=>window.__AUTH&&window.__AUTH.user&&window.__AUTH.user.id;
  function role(study,roles){
    const m=RD.members.find(x=>x.study_id===study&&x.user_id===me()&&x.active!==false);
    if(!m||!(m.role==='administrator'||roles.includes(m.role)))throw {code:'42501',message:'Research access denied'};
    return m.role;
  }
  const audit=(study,action,type,oid,details)=>S.audit.push({study_id:study,occurred_at:new Date().toISOString(),actor_id:me(),action,object_type:type,object_id:oid,details:details||{}});
  const DB=()=>window.__DB||{};
  function belongs(t,sid,pid){const rows=DB()[t]||[];return rows.some(r=>String(r.id)===String(sid)&&(t==='patients'?String(r.id)===String(pid):String(r.patient_id)===String(pid)));}
  function subject(study,pid){let s=S.subjects.find(x=>x.study_id===study&&x.patient_id===pid);if(!s){s={study_id:study,id:id(),patient_id:pid,research_code:'S-'+Math.random().toString(16).slice(2,10).toUpperCase()};S.subjects.push(s);}return s;}
  const latest=o=>S.decisions.filter(d=>d.observation_id===o.id).sort((a,b)=>b.revision-a.revision)[0];
  const ident=t=>/\b[0-9]{3,7}[a-z]\b/i.test(t)||/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(t)||/\b(\+?356)?\s?[279][0-9]{7}\b/.test(t);
  const F={
    research_my_memberships(){return RD.members.filter(m=>m.user_id===me()&&m.active!==false).map(m=>{const s=RD.studies.find(x=>x.id===m.study_id);return {study_id:s.id,title:s.title,role:m.role,methodology:s.methodology,predictive_models_authorised:!!s.predictive_models_authorised};});},
    research_progress(a){role(a.p_study,['reviewer','analyst','qualitative']);const g={};S.obs.filter(o=>o.study_id===a.p_study).forEach(o=>{const k=o.kind+'|'+o.verification;g[k]=g[k]||{kind:o.kind,verification:o.verification,observations:0,subjects:new Set()};g[k].observations++;g[k].subjects.add(o.subject_id);});return Object.values(g).map(x=>({...x,subjects:x.subjects.size}));},
    research_submit_candidates(a){role(a.p_study,['reviewer']);if(!Array.isArray(a.p_candidates)||a.p_candidates.length>500)throw {code:'22023',message:'Send between 0 and 500 candidates'};
      if(!(DB().patients||[]).some(p=>String(p.id)===String(a.p_patient)))throw {code:'22023',message:'Unknown patient'};
      const s=subject(a.p_study,a.p_patient);let nw=0,dup=0,bad=0;
      a.p_candidates.forEach(c=>{const e=c.evidence||{};
        if(!belongs(e.source_table,e.source_id,a.p_patient)||!/^[a-z][a-z0-9_]{1,79}$/.test(c.code||'')||!e.source_version||!e.extraction_rule||(c.event_date&&c.event_date>new Date().toISOString().slice(0,10))){bad++;return;}
        const key=[a.p_study,s.id,e.source_table,e.source_id,e.source_version,e.extraction_rule,c.kind,c.code,c.stoma_uid||''].join('|');
        if(S.obs.some(o=>o.study_id===a.p_study&&o.key===key)){dup++;return;}
        S.obs.push({id:id(),study_id:a.p_study,subject_id:s.id,key,kind:c.kind,code:c.code,event_date:c.event_date||null,record_date:c.record_date||null,stoma_uid:c.stoma_uid||null,numeric_value:c.numeric_value??null,unit:c.unit||null,origin:c.origin==='ai_suggestion'?'ai_suggestion':'extraction',verification:'unverified',source_table:e.source_table,source_id:e.source_id,extraction_rule:e.extraction_rule,created:n});nw++;});
      audit(a.p_study,'import','subject',s.id,{new:nw,duplicates:dup,rejected:bad});return {subject:s.id,new:nw,duplicates:dup,rejected:bad};},
    research_review_queue(a){role(a.p_study,['reviewer']);return S.obs.filter(o=>o.study_id===a.p_study&&(a.p_status==='all'||o.verification===a.p_status)).map(o=>{const s=S.subjects.find(x=>x.id===o.subject_id),d=latest(o);
      return {observation_id:o.id,research_code:s.research_code,kind:o.kind,code:o.code,event_date:o.event_date,record_date:o.record_date,stoma_uid:o.stoma_uid,numeric_value:o.numeric_value,unit:o.unit,origin:o.origin,verification:o.verification,revision:d?d.revision:0,latest_decision:d?d.decision:null,latest_rationale:d?d.rationale:null,source_table:o.source_table,source_id:o.source_id,patient_id:s.patient_id,extraction_rule:o.extraction_rule,excerpt:null};});},
    research_record_review(a){role(a.p_study,['reviewer']);const o=S.obs.find(x=>x.id===a.p_observation&&x.study_id===a.p_study);if(!o)throw {code:'42501',message:'Research access denied'};
      if(!['verified','rejected','uncertain'].includes(a.p_decision))throw {code:'22023',message:'Choose verified, rejected or uncertain'};
      if(a.p_decision==='verified'&&(!a.p_code||/_mention$/.test(a.p_code)))throw {code:'22023',message:'Verify a specific clinical code, not a mention'};
      if(!a.p_rationale||a.p_rationale.trim().length<3)throw {code:'23514',message:'new row violates check constraint (rationale)'};
      const rev=S.decisions.filter(d=>d.observation_id===o.id).length+1;S.decisions.push({observation_id:o.id,revision:rev,decision:a.p_decision,corrected_code:a.p_code||null,corrected_event_date:a.p_event_date||null,corrected_stoma_uid:a.p_stoma||null,rationale:a.p_rationale,reviewer_id:me(),reviewed_at:new Date().toISOString()});
      o.verification=a.p_decision;audit(a.p_study,'review','observation',o.id,{revision:rev,decision:a.p_decision});return {decision_id:id(),revision:rev};},
    research_observation_history(a){role(a.p_study,['reviewer','analyst']);return S.decisions.filter(d=>d.observation_id===a.p_observation).sort((x,y)=>x.revision-y.revision);},
    research_propose_relationship(a){role(a.p_study,['reviewer']);const x=S.obs.find(o=>o.id===a.p_from),y=S.obs.find(o=>o.id===a.p_to);if(!x||!y||x.subject_id!==y.subject_id)throw {code:'22023',message:'Both observations must belong to the same subject in this study'};
      const r={id:id(),study_id:a.p_study,subject_id:x.subject_id,from:x,to:y,kind:a.p_kind,rationale:a.p_rationale,verification:'unverified',created_at:new Date().toISOString()};S.rels.push(r);audit(a.p_study,'propose_relationship','relationship',r.id,{kind:a.p_kind});return r.id;},
    research_relationships(a){role(a.p_study,['reviewer']);return S.rels.filter(r=>r.study_id===a.p_study&&(a.p_status==='all'||r.verification===a.p_status)).map(r=>({relationship_id:r.id,research_code:S.subjects.find(s=>s.id===r.subject_id).research_code,kind:r.kind,from_kind:r.from.kind,from_code:r.from.code,from_date:r.from.event_date,to_kind:r.to.kind,to_code:r.to.code,to_date:r.to.event_date,rationale:r.rationale,verification:r.verification,created_at:r.created_at}));},
    research_review_relationship(a){role(a.p_study,['reviewer']);const r=S.rels.find(x=>x.id===a.p_relationship);if(!r)throw {code:'42501',message:'Research access denied'};
      if(a.p_decision==='verified'&&['documented_causation','potential_contributing_factor'].includes(r.kind)&&(r.from.verification!=='verified'||r.to.verification!=='verified'))throw {code:'22023',message:'Verify both findings before verifying this relationship'};
      const rev=S.relDecisions.filter(d=>d.rel===r.id).length+1;S.relDecisions.push({rel:r.id,revision:rev});r.verification=a.p_decision;audit(a.p_study,'review_relationship','relationship',r.id,{revision:rev});return rev;},
    research_gt_save(a){role(a.p_study,['qualitative']);const p=a.p_payload||{},G=S.gt,o=p.origin||'researcher',now=new Date().toISOString();let rid;
      if(a.p_entity==='code'){if(p.id){const c=G.codes.find(x=>x.id===p.id);G.code_revisions.push({...c,code_id:c.id});Object.assign(c,Object.fromEntries(['label','definition','inclusion','exclusion','stage','status'].filter(k=>p[k]!=null).map(k=>[k,p[k]])));c.version++;rid=c.id;}
        else{if(!p.label||p.label.trim().length<2)throw {code:'23514',message:'label too short'};if(G.codes.some(c=>c.label===p.label))throw {code:'23505',message:'duplicate key value violates unique constraint'};
          rid=id();G.codes.push({id:rid,label:p.label,definition:p.definition||'',inclusion:p.inclusion||'',exclusion:p.exclusion||'',stage:p.stage||'initial',origin:o,status:o==='ai_suggestion'?'suggested':'active',version:1,created_at:now});}}
      else if(a.p_entity==='accept_code'){const c=G.codes.find(x=>x.id===p.id&&x.status==='suggested');if(!c)throw {code:'22023',message:'Only a suggested code can be accepted or rejected'};G.code_revisions.push({...c,code_id:c.id});c.status=p.accept?'active':'rejected';c.version++;rid=c.id;}
      else if(a.p_entity==='excerpt'){if(ident(p.body||'')||ident(p.source_label||''))throw {code:'22023',message:'Text appears to contain an identifier (ID card, e-mail or phone). Pseudonymise it first.'};rid=id();G.excerpts.push({id:rid,research_code:null,source_label:p.source_label||null,body:p.body,created_at:now});}
      else if(a.p_entity==='assignment'){rid=id();const ex=G.assignments.find(x=>x.excerpt_id===p.excerpt_id&&x.code_id===p.code_id);if(ex)ex.status=o==='ai_suggestion'?ex.status:(p.status||'applied');else G.assignments.push({id:rid,excerpt_id:p.excerpt_id,code_id:p.code_id,origin:o,status:o==='ai_suggestion'?'suggested':(p.status||'applied')});}
      else if(a.p_entity==='category'){rid=id();G.categories.push({id:rid,label:p.label,properties:p.properties||'',dimensions:p.dimensions||'',codes:[]});}
      else if(a.p_entity==='category_code'){const c=G.categories.find(x=>x.id===p.category_id);if(!c.codes.includes(p.code_id))c.codes.push(p.code_id);rid=c.id;}
      else if(a.p_entity==='category_link'){if(p.from===p.to)throw {code:'23514',message:'violates check constraint'};rid=id();G.links.push({id:rid,from_category:p.from,to_category:p.to,relation:p.relation,note:p.note||''});}
      else if(a.p_entity==='memo'){if(ident(p.body||''))throw {code:'22023',message:'Text appears to contain an identifier (ID card, e-mail or phone). Pseudonymise it first.'};rid=id();G.memos.push({id:rid,title:p.title,body:p.body,kind:p.kind||'analytic',created_at:now});}
      else if(a.p_entity==='negative_case'){rid=id();G.negative_cases.push({id:rid,excerpt_id:p.excerpt_id,category_id:p.category_id||null,note:p.note});}
      else if(a.p_entity==='sampling'){rid=id();G.sampling.push({id:rid,category_gap:p.category_gap,rationale:p.rationale,criteria:p.criteria||'',created_at:now});}
      else if(a.p_entity==='proposition'){if(p.id){const x=G.propositions.find(y=>y.id===p.id);if(p.status)x.status=p.status;if(p.limitations!=null)x.limitations=p.limitations;rid=x.id;}else{rid=id();G.propositions.push({id:rid,statement:p.statement,status:'emerging',origin:o,limitations:p.limitations||'',created_at:now,evidence:[]});}}
      else if(a.p_entity==='proposition_evidence'){const x=G.propositions.find(y=>y.id===p.proposition_id);rid=id();x.evidence.push({id:rid,excerpt_id:p.excerpt_id||null,memo_id:p.memo_id||null,stance:p.stance,note:p.note||''});}
      else throw {code:'22023',message:'Unknown grounded theory object'};
      audit(a.p_study,'gt_'+a.p_entity,a.p_entity,rid,{origin:o});return rid;},
    research_gt_snapshot(a){role(a.p_study,['qualitative','analyst']);return JSON.parse(JSON.stringify(S.gt));},
    research_analysis_dataset(a){role(a.p_study,['analyst']);audit(a.p_study,'analysis_read','dataset',null,{});return RD.dataset||[];},
    research_export_counts(a){role(a.p_study,['analyst']);if(a.p_min_cell<5)throw {code:'22023',message:'The smallest cell that can be released is 5'};audit(a.p_study,'export','aggregate',null,{min_cell:a.p_min_cell});
      const g={};(RD.dataset||[]).forEach(r=>{const k=r.kind+'|'+r.code;(g[k]=g[k]||new Set()).add(r.research_code);});return Object.entries(g).filter(([,s])=>s.size>=a.p_min_cell).map(([k,s])=>({kind:k.split('|')[0],code:k.split('|')[1],subject_count:s.size}));},
    research_audit_log(a){role(a.p_study,['administrator']);return S.audit.filter(x=>x.study_id===a.p_study).slice().reverse();},
    research_members(a){role(a.p_study,['administrator']);return RD.members.filter(m=>m.study_id===a.p_study).map(m=>({user_id:m.user_id,email:m.email||null,role:m.role,active:m.active!==false,added_at:'2026-11-01T00:00:00Z'}));},
    research_set_member(a){role(a.p_study,['administrator']);if(a.p_user===me()&&!a.p_active)throw {code:'22023',message:'You cannot remove your own access'};
      const m=RD.members.find(x=>x.study_id===a.p_study&&x.user_id===a.p_user);if(m){m.role=a.p_role;m.active=a.p_active;}else RD.members.push({study_id:a.p_study,user_id:a.p_user,role:a.p_role,active:a.p_active});audit(a.p_study,'membership_change','user',a.p_user,{role:a.p_role});return null;}
  };
  window.__RPC=async(name,args)=>{
    window.__rpcCalls=(window.__rpcCalls||[]);window.__rpcCalls.push(name);
    if(!me())return err('PGRST301','JWT expired');
    if(RD.notInstalled)return err('PGRST202','Could not find the function public.'+name);
    if(!F[name])return err('PGRST202','Could not find the function public.'+name);
    try{return {data:F[name](args||{}),error:null};}catch(e){return err(e.code||'P0001',e.message||String(e));}
  };
})();
