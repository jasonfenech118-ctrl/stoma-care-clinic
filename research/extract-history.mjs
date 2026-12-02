// Pure extraction prototype. No network, persistence, or clinical decisions.
const uuid = v => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0,10)===v ? v : null;
const markers = [['crp',/^(crp|c.reactive protein)$/i],['creatinine',/^creatinine$/i],['haemoglobin',/^(haemoglobin|hemoglobin|hb)$/i],['sodium',/^sodium$/i],['potassium',/^potassium$/i],['urea',/^urea$/i],['albumin',/^albumin$/i],['egfr',/^egfr$/i],['wcc',/^(wcc|wbc)$/i],['lactate',/^lactate$/i]];
export function extractHistory({studyId,subjectId,patientId,records,asOf}){
 if (![studyId,subjectId,patientId].every(uuid)||!date(asOf)||!Array.isArray(records)) throw new Error('Invalid extraction scope');
 const found=new Map(), conflicts=new Set(); let skipped=0;
 for(const r of records){
  if(!r||!uuid(r.id)||r.patient_id!==patientId||typeof r.updated_at!=='string'||!r.updated_at||!Number.isFinite(Date.parse(r.updated_at))){skipped++;continue;}
  const d=date(r.entry_date);
  if(!d||d>asOf){skipped++;continue;}
  const candidates=[];
  if(r.category==='lab'){
   const m=markers.find(([,re])=>re.test(String(r.title||'').trim()));
   const raw=String(r.result??'').trim(),unit=String(r.lab_unit||'').trim();
   if(m&&/^[+-]?\d+(?:\.\d+)?$/.test(raw)&&Number.isFinite(Number(raw))&&unit&&unit.length<=40){
    candidates.push({kind:'laboratory',code:m[0],numeric_value:Number(raw),unit,event_date:r.date_precision==='day'?d:null,record_date:d,date_precision:r.date_precision==='day'?'day':'unknown'});
   }
  } else if(['case','consult','doc_icm'].includes(r.category)){
   for(const [code,re] of [['radiotherapy',/\b(radiotherapy|radiation therapy)\b/i],['chemotherapy',/\bchemotherapy\b/i],['immunotherapy',/\bimmunotherapy\b/i]]){
    if(re.test(String(r.title||'')+' '+String(r.result||'')))candidates.push({kind:'treatment_exposure',code:code+'_mention',event_date:null,record_date:d,date_precision:'unknown'});
   }
  }
  for(const c of candidates){
   const key=JSON.stringify([studyId,subjectId,r.id,r.updated_at,c.kind,c.code,'history-v1']);
   const row={...c,study_id:studyId,subject_id:subjectId,verification:'unverified',candidate_key:key,evidence:{source_table:'patient_history_entries',source_id:r.id,source_version:r.updated_at,extraction_rule:'history-v1'}};
   if(conflicts.has(key))continue;
   if(found.has(key)&&JSON.stringify(found.get(key))!==JSON.stringify(row)){found.delete(key);conflicts.add(key);continue;}
   found.set(key,row);
  }
 }
 return {candidates:[...found.values()],skipped,conflicts:conflicts.size};
}
