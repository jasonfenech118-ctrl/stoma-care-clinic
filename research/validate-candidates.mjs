// Review-only validation. Never promotes a candidate to a verified finding.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const kinds=new Set(['clinical_event','treatment_exposure','complication','nursing_intervention','outcome','laboratory']);
const sources=new Set(['patients','clinical_records','patient_history_entries','encounters','appointments','siting_sessions']);
export function validateCandidates({studyId,subjectId,asOf,candidates,knownStomaUids=[]}){
 if(!uuid(studyId)||!uuid(subjectId)||!day(asOf)||!Array.isArray(candidates))throw Error('Invalid review scope');
 const groups=new Map(), rejected=[], review=[], duplicateEvents=new Map();
 for(const c of candidates){
  const errors=[], warnings=[];
  if(!c||typeof c!=='object'){rejected.push({reason:'invalid_candidate'});continue;}
  if(c.study_id!==studyId||c.subject_id!==subjectId){rejected.push({reason:'scope_mismatch'});continue;}
  if(!kinds.has(c.kind)||typeof c.code!=='string'||!c.code.trim())errors.push('invalid_classification');
  if(typeof c.candidate_key!=='string'||!c.candidate_key)errors.push('missing_candidate_key');
  if(c.verification!=='unverified')errors.push('unexpected_verification_status');
  const e=c.evidence;
  if(!e||!sources.has(e.source_table)||!uuid(e.source_id)||typeof e.source_version!=='string'||!Number.isFinite(Date.parse(e.source_version))||!e.extraction_rule)errors.push('invalid_evidence');
  for(const field of ['event_date','record_date'])if(c[field]!=null&&(!day(c[field])||c[field]>asOf))errors.push('invalid_'+field);
  if(!c.event_date)warnings.push('event_date_unknown');
  if(c.event_date&&c.date_precision!=='day')warnings.push('date_precision_review');
  if(c.event_date&&c.record_date&&c.event_date>c.record_date)warnings.push('event_after_record_review');
  if(c.kind==='laboratory'&&(!Number.isFinite(c.numeric_value)||typeof c.unit!=='string'||!c.unit.trim()))errors.push('invalid_lab_value_or_unit');
  if(c.kind==='complication'||c.kind==='treatment_exposure'||String(c.code).endsWith('_mention'))warnings.push('confirm_actual_occurrence_and_negation');
  if(c.stoma_uid!=null&&!knownStomaUids.includes(c.stoma_uid))warnings.push('unknown_stoma_identifier');
  if(c.stoma_uid==null&&['complication','nursing_intervention'].includes(c.kind))warnings.push('stoma_attribution_review');
  if(errors.length){rejected.push({candidate_key:c.candidate_key,errors});continue;}
  const canonical=JSON.stringify([c.kind,c.code,c.event_date??null,c.record_date??null,c.date_precision??null,c.stoma_uid??null,c.numeric_value??null,c.unit??null,e.source_table,e.source_id,e.source_version,e.extraction_rule]);
  const key=JSON.stringify([studyId,subjectId,e.source_table,e.source_id,e.source_version,e.extraction_rule,c.kind,c.code,c.stoma_uid??null]);
  if(!groups.has(key))groups.set(key,new Map());
  groups.get(key).set(canonical,{candidate:c,warnings});
 }
 for(const variants of groups.values()){
  if(variants.size>1){for(const x of variants.values())rejected.push({candidate_key:x.candidate.candidate_key,errors:['conflicting_source_values']});continue;}
  const x=variants.values().next().value,c=x.candidate;
  review.push(x);
  if(c.event_date){
   const key=JSON.stringify([c.kind,c.code,c.event_date,c.stoma_uid??null]);
   if(!duplicateEvents.has(key))duplicateEvents.set(key,[]);
   duplicateEvents.get(key).push(x);
  }
 }
 for(const xs of duplicateEvents.values())if(xs.length>1)for(const x of xs)x.warnings.push('possible_cross_source_duplicate');
 return {review,rejected};
}
