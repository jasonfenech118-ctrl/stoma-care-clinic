// Standalone candidate extractor; no database access or clinical inference.
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const rules=[['anastomotic_leak',/\banastomotic leak\b/i],['bowel_perforation',/\b(?:bowel|intestinal|small bowel) perforation\b/i],['parastomal_hernia',/\bparastomal hernia\b/i],['enterocutaneous_fistula',/\benterocutaneous fistula\b/i],['peristomal_skin_damage',/\bperistomal skin (?:damage|breakdown|deterioration)\b/i]];
const permitEntry=/^schedule\s*(?:5|v)\s*permit\b[^\n]*$/i;
export function extractClinical({studyId,subjectId,patientId,patient,clinicalRecords=[],encounters=[],appointments=[],asOf}){
 if(![studyId,subjectId,patientId].every(uuid)||!day(asOf))throw Error('Invalid scope');
 const rows=new Map(), conflicts=new Set();
 function add(table,r,field,kind,code,eventDate,stomaUid=null){
  if(!uuid(r.id))return;
  const version=r.updated_at||r.created_at;
  if(typeof version!=='string'||!Number.isFinite(Date.parse(version)))return;
  const d=day(eventDate)&&eventDate<=asOf?eventDate:null;
  if(eventDate&&!d)return;
  const key=JSON.stringify([studyId,subjectId,table,r.id,version,field,kind,code,stomaUid]);
  const row={study_id:studyId,subject_id:subjectId,kind,code,event_date:d,record_date:day(version.slice(0,10))?version.slice(0,10):null,date_precision:d?'day':'unknown',stoma_uid:stomaUid,verification:'unverified',candidate_key:key,evidence:{source_table:table,source_id:r.id,source_version:version,extraction_rule:'clinical-v1:'+field}};
  if(conflicts.has(key))return;
  if(rows.has(key)&&JSON.stringify(rows.get(key))!==JSON.stringify(row)){rows.delete(key);conflicts.add(key);return;}
  rows.set(key,row);
 }
 if(patient?.id===patientId){
  for(const [field,code] of [['surgery_date','index_surgery'],['reversal_date','reversal_recorded'],['refashion_formed_date','refashion_formation'],['newstoma_formed_date','additional_stoma_formation']]){
   if(patient[field])add('patients',patient,field,'clinical_event',code,patient[field]);
  }
 }
 for(const r of clinicalRecords){
  if(r?.patient_id!==patientId||!day(r.record_date)||r.record_date>asOf)continue;
  const s=[r.title,r.detail,r.notes].filter(x=>typeof x==='string').join(' ');
  for(const [code,re] of rules)if(re.test(s))add('clinical_records',r,'text','complication',code+'_mention',null);
  if(/\b(?:laparotomy|resection|stoma formation|adhesiolysis|reversal)\b/i.test(s))add('clinical_records',r,'text','clinical_event','surgery_mention',null);
 }
 for(const r of encounters){
  if(r?.patient_id!==patientId||!day(r.encounter_date)||r.encounter_date>asOf)continue;
  // The app's own one-line Schedule 5 permit entry is not a nursing encounter.
  if(permitEntry.test(String(r.nursing_report||'').trim()))continue;
  add('encounters',r,'encounter_date','nursing_intervention','encounter_recorded',r.encounter_date);
  const s=typeof r.nursing_report==='string'?r.nursing_report:'';
  if(/\b(?:appliance|pouch|flange)\b/i.test(s))add('encounters',r,'nursing_report','nursing_intervention','appliance_mention',null);
  for(const [code,re] of rules)if(re.test(s))add('encounters',r,'nursing_report','complication',code+'_mention',null);
 }
 for(const r of appointments){
  if(r?.patient_id!==patientId||!day(r.appt_date)||r.appt_date>asOf)continue;
  if(r.stoma_appliances&&typeof r.stoma_appliances==='object'&&Object.keys(r.stoma_appliances).length)add('appointments',r,'stoma_appliances','nursing_intervention','appliance_documentation',null);
 }
 return {candidates:[...rows.values()],conflicts:conflicts.size};
}
