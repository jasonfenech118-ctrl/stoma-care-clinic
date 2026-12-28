// Run with Node 22+ from the repository root. Uses fictional records only.
const assert=require('node:assert/strict');
const empty=()=>[],identity=v=>v;
Object.assign(globalThis,{window:globalThis,TODAY:'2026-12-28',STOMA_TYPE_OPTIONS:['Loop Ileostomy'],
  patientStomaList:p=>p.stomas,daSexLabel:()=> 'Female',normaliseFollowupStatus:identity,patientIsDeceased:()=>false,
  followupStatusText:identity,derivedFollowupStatus:()=> 'active',normaliseFollowupType:identity,
  registrySurgeryDate:p=>p.stomas[0].formed_date,parseComplications:empty,patientTreatment:()=>({}),
  JasonEncounters:{patientReferrals:empty},VisitStomaReview:{rowsOf:empty},EncounterNotes:{resolve:empty},isTeleAppointment:()=>false,
  isLegacyAdminAppliancePlaceholder:()=>false,stomaApplianceHistory:()=>new Map()});
require('./assets/annual-word.js');
require('./assets/annual-powerbi.js');
async function run(){
  const p={id:'12345678-1000-4000-8000-000000000001',first_name:'PRIVATE',id_card:'PRIVATE',consultant:'PRIVATE',date_of_birth:'1962-01-01',
    stomas:[{number:1,formed_date:'2026-01-01'},{number:2,formed_date:'2026-02-01',kind:'refashion'}]};
  const q={...p,id:'12345678-1000-4000-8000-000000000002',date_of_birth:'1961-01-01'};
  const d={pats:[p,q],came:[],appts:[{patient_id:p.id,appt_date:'2026-02-20',status:'attended'}],records:[],encounters:[],contacts:[],counted:[],staff:new Map(),
    rules:{realDay:v=>v||'',pastDay:v=>v||'',idMap:l=>new Map(l.map(x=>[x.id,x])),personKey:x=>x.id,isFistula:()=>false,
      ageOn:(dob,date)=>date?Number(date.slice(0,4))-Number(dob.slice(0,4)):null,ageBand:()=> '60–69',typeName:identity,
      typeOf:()=>({col:'Ileostomy',type:'Loop Ileostomy'}),reasonOf:()=>({label:'PRIVATE'}),reasons:[],REVIEW:{seen:'Seen'}}};
  const {sheets,unread}=await AnnualPowerBi.analysis(d);
  assert.equal(unread,0);
  assert.equal(sheets.length,13);
  function rows(all,name){const t=all.find(s=>s.name===name);return t.rows.map(row=>Object.fromEntries(t.cols.map(([c],i)=>[c,row[i]])));}
  const surgery=rows(sheets,'Surgery'),patients=rows(sheets,'Patients');
  assert.equal(surgery.length,4);
  assert.equal(new Set(surgery.map(r=>r.Patient)).size,2);
  assert.deepEqual(surgery.filter(r=>r['Year formed']===2026).map(r=>r['Age group at formation']),['50–64','65–74']);
  assert.equal(rows(sheets,'Appointments')[0].Patient,patients[0].Patient);
  assert.equal(rows((await AnnualPowerBi.analysis({...d,pats:[p]})).sheets,'Patients')[0].Patient,patients[0].Patient);
  assert.doesNotMatch(JSON.stringify(sheets),/PRIVATE|12345678-1000|1962-01-01|Date of birth|Operation and findings/);
  await assert.rejects(AnnualPowerBi.analysis({...d,pats:[{...p,id:'PRIVATE'}]}),/random registry key/);
  const blob=await AnnualPowerBi.workbook(sheets);
  assert.ok(blob.size>1000);
  if(process.argv[2])require('node:fs').writeFileSync(process.argv[2],Buffer.from(await blob.arrayBuffer()));
  console.log('Patient group checks passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;});