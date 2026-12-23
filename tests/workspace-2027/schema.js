// The columns the real database has, for the tables the 2027 page reads: read from
// this project's SQL files, plus the columns the tables already had before the first
// of those files (each of them is used by the current version's own code; a test
// checks that). The browser tests use this list twice: made-up records may only use
// real columns, and the stand-in database refuses a column that does not exist, as
// the real one does. Without it a wrong name reads as "nothing recorded".
'use strict';
const fs=require('fs'),path=require('path');
const ROOT=path.resolve(__dirname,'../..');
const BEFORE_SQL={
  patients:['id','first_name','surname','id_card','phone_number','followup_owner','followup_due_month','followup_year','followup_status','followup_type'],
  appointments:['id','patient_id','appt_date','appt_slot','assigned_to','bank_staff_id','status','created_at','outcome_recorded_at'],
  staff:['id','full_name','role','is_active'],
  bank_staff:['id','full_name','role'],
  bank_staff_assignments:['id','bank_staff_id','work_date','shift_start','shift_end','status','notes'],
  leave_records:['id','staff_id','leave_type','start_date','end_date','total_days','notes'],
  roster:['id','staff_id','roster_date','status','notes'],
  public_holidays:['holiday_date','name']};
// Rows of another table that a read brings along: select('*, staff(full_name)').
const JOINED={leave_records:['staff'],bank_staff_assignments:['bank_staff']};
const READ=['patients','appointments','clinical_records','encounters','siting_sessions','patient_communications','patient_history_entries','patient_discharge_letters',
  'daily_attendance','staff','bank_staff','bank_staff_assignments','leave_records','roster','public_holidays','surgical_rotation_current','clinic_orders','handover_temporary_patients'];

function fromSql(){
  const T={},put=(t,c)=>{t=t.replace(/"/g,'').replace(/^public\./i,'').toLowerCase();(T[t]=T[t]||new Set()).add(c.replace(/"/g,'').toLowerCase());};
  const dirs=['sql','supabase/migrations'];
  dirs.flatMap(d=>fs.readdirSync(path.join(ROOT,d)).filter(f=>f.endsWith('.sql')).map(f=>path.join(ROOT,d,f))).forEach(f=>{
    const s=fs.readFileSync(f,'utf8').replace(/--[^\n]*/g,'').replace(/\/\*[\s\S]*?\*\//g,'');
    for(const m of s.matchAll(/create table\s+(?:if not exists\s+)?([\w."]+)\s*\(/gi)){
      let depth=1,j=m.index+m[0].length,cur='';const parts=[];
      for(;depth&&j<s.length;j++){const ch=s[j];if(ch==='(')depth++;if(ch===')')depth--;if(!depth)break;if(ch===','&&depth===1){parts.push(cur);cur='';}else cur+=ch;}
      parts.push(cur);parts.map(x=>x.trim().split(/\s+/)[0]).filter(w=>w&&!/^(constraint|primary|unique|check|foreign|exclude)$/i.test(w)).forEach(w=>put(m[1],w));
    }
    for(const m of s.matchAll(/alter table\s+(?:if exists\s+)?(?:only\s+)?([\w."]+)([^;]*);/gi))
      for(const c of m[2].matchAll(/add column\s+(?:if not exists\s+)?([\w"]+)/gi))put(m[1],c[1]);
  });
  return T;
}
const SQL=fromSql();
const SCHEMA=Object.fromEntries(READ.map(t=>[t,[...new Set([...(BEFORE_SQL[t]||[]),...(SQL[t]||[])])].sort()]));
// Every made-up record that uses a column the real table does not have: ['table.column', …].
function unknown(db){
  const bad=new Set();
  READ.forEach(t=>(db[t]||[]).forEach(r=>Object.keys(r).forEach(k=>{if(!SCHEMA[t].includes(k)&&!(JOINED[t]||[]).includes(k))bad.add(t+'.'+k);})));
  return [...bad].sort();
}
module.exports={SCHEMA,BEFORE_SQL,JOINED,unknown};
