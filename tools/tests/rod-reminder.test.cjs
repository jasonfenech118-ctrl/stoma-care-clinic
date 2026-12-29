// The bell and the daily pop-up chase a planned rod removal until the rod is
// recorded as removed — but never for a patient who has died, nor once the stoma
// the rod was on has been reversed. The other reminders the app makes by itself
// (planned reversal, siting, Schedule 5 permit) leave the same patients out.
// Made-up records only; the real rules are read from index.html.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
// A function of the app: on one line of its own, or up to the brace that closes it.
const starts=new Map([...html.matchAll(/^(?:async )?function (\w+)\(/gm)].map(m=>[m[1],m.index]));
const source=name=>{
  const from=starts.get(name);if(from===undefined)return '';
  const line=html.slice(from,html.indexOf('\n',from));
  return line.split('{').length===line.split('}').length?line:html.slice(from,html.indexOf('\n}',from)+2);
};
const constant=name=>{const i=html.indexOf('\nconst '+name+'=');assert.ok(i>0,name);return html.slice(i+1,html.indexOf(';\n',i)+1).replace(/^const /,'var ');};
const TODAY='2026-12-29';

// The functions asked for and every one of the app's own functions they call.
function app(extra={}){
  const c=vm.createContext({TODAY,console,...extra}),have=new Set(Object.keys(extra)),want=['rodStillDue','getSitingReminders','buildHandoverDueReminders'];
  while(want.length){
    const n=want.pop();if(have.has(n))continue;const s=source(n);if(!s)continue;have.add(n);vm.runInContext(s,c);
    for(const m of s.matchAll(/\b([a-zA-Z_]\w+)\b(?=\()/g))want.push(m[1]);
  }
  for(const n of ['FOLLOWUP_STATUSES','FOLLOWUP_STATUS_ALIASES','NO_REVERSAL_PLAN_STATUSES','HANDOVER_REMINDER_COLS'])vm.runInContext(constant(n),c);
  return c;
}
const LOOP={stoma_type:'Loop Ileostomy',stoma_location:'RIF',surgery_date:'2026-12-20'};
const base=x=>({id:'p1',first_name:'Test',surname:'Rodder',id_card:'7000001M',followup_status:'active',...LOOP,rod_stoma_uid:'base',rod_removal_date:TODAY,rod_removed_date:null,...x});
const later=(uid,type,formed,more)=>({uid,type,location:'LIF',formed_date:formed,...more});
const closed=(uid,more)=>[{id:'ev1',kind:'reversal',date:null,date_unknown:true,affected:[{uid,state:'reversed'}],...more}];

test('the rod is chased for a patient who still has the stoma it is on',()=>{
  const c=app();
  for(const [why,p] of Object.entries({
    'today':base(),
    'overdue':base({rod_removal_date:'2026-12-20'}),
    'a year cut off, to be typed again':base({rod_removal_date:'0020-12-29'}),
    'moved to Gozo':base({followup_status:'discharged_gozo'}),
    'paused':base({followup_status:'paused'}),
    'an older rod saved without its stoma':base({rod_stoma_uid:null}),
    'a reversal planned for later':base({reversal_date:'2027-02-01'}),
    'another stoma was reversed, not this one':base({extra_stomas:JSON.stringify([later('n1','End Colostomy','2026-01-10',{reversal_date:'2026-12-20'})])}),
    'a new rod on the stoma formed after a reversal':base({reversal_date:'2025-06-01',surgery_date:'2025-01-10',rod_stoma_uid:'n1',extra_stomas:JSON.stringify([later('n1','Loop Colostomy','2026-12-20')])}),
    'the same, the first reversal without a date':base({surgery_date:'2025-01-10',rod_stoma_uid:'n1',extra_stomas:JSON.stringify([later('n1','Loop Colostomy','2026-12-20')]),stoma_operation_history:JSON.stringify(closed('base'))}),
    'one of two loop stomas reversed, the rod saved without its stoma':base({rod_stoma_uid:null,extra_stomas:JSON.stringify([later('n1','Loop Colostomy','2026-12-20',{reversal_date:'2026-12-27'})])}),
    'a rod whose stoma is not on the record':base({rod_stoma_uid:'gone'})
  }))assert.equal(c.rodStillDue(p),true,why);
});

test('it is never chased for a patient who has died',()=>{
  const c=app();
  for(const [why,p] of Object.entries({
    'marked deceased, with the date':base({followup_status:'deceased',deceased_date:'2026-12-27'}),
    'marked deceased at a visit, no date yet':base({followup_status:'deceased'}),
    'only the date of death':base({deceased_date:'2026-12-27'}),
    'deceased beside another status':base({followup_status:'discharged_gozo',extra_statuses:['deceased']}),
    'overdue':base({rod_removal_date:'2026-12-20',followup_status:'deceased'}),
    'reversed, and has died since':base({followup_status:'reversed',reversal_date:'2026-12-24',reversed_deceased_date:'2026-12-27'}),
    'reversed and died: another stoma still on the record':base({reversed_deceased_date:'2026-12-27',extra_stomas:JSON.stringify([later('n1','Loop Colostomy','2026-12-20')])})
  }))assert.equal(c.rodStillDue(p),false,why);
});

test('it is never chased after a reversal',()=>{
  const c=app();
  for(const [why,p] of Object.entries({
    'the only stoma':base({followup_status:'reversed',reversal_date:'2026-12-27'}),
    'today':base({followup_status:'reversed',reversal_date:TODAY}),
    'the stoma alone, before the status follows':base({reversal_date:'2026-12-27'}),
    'date not known':base({followup_status:'reversed',stoma_operation_history:JSON.stringify(closed('base'))}),
    'marked Reversed at a visit, the date still to be added':base({followup_status:'reversed'}),
    'the rod’s stoma, another one still there':base({reversal_date:'2026-12-27',extra_stomas:JSON.stringify([later('n1','End Colostomy','2026-12-20')])}),
    'the rod’s stoma, date not known, another one still there':base({stoma_operation_history:JSON.stringify(closed('base')),extra_stomas:JSON.stringify([later('n1','End Colostomy','2026-12-20')])}),
    'a later stoma with the rod':base({rod_stoma_uid:'n1',extra_stomas:JSON.stringify([later('n1','Loop Colostomy','2026-12-20',{reversal_date:'2026-12-27'})])}),
    'an older rod saved without its stoma: the only loop stoma was reversed':base({rod_stoma_uid:null,reversal_date:'2026-12-27',extra_stomas:JSON.stringify([later('n1','End Colostomy','2026-12-20')])}),
    'both loop stomas reversed, the rod saved without its stoma':base({rod_stoma_uid:null,reversal_date:'2026-12-27',extra_stomas:JSON.stringify([later('n1','Loop Colostomy','2026-12-20',{reversal_date:'2026-12-27'}),later('n2','End Colostomy','2026-12-20')])})
  }))assert.equal(c.rodStillDue(p),false,why);
});

test('nothing to chase without a planned date or once the rod is out; a record that cannot be read is still chased',()=>{
  const c=app();
  for(const p of [null,undefined,{},base({rod_removal_date:null}),base({rod_removed_date:'2026-12-28'})])assert.equal(c.rodStillDue(p),false);
  c.patientStomaList=()=>{throw Error('unreadable');};assert.equal(c.rodStillDue(base()),true);
});

// The bell as it reads the database: columns it does not have are dropped one by one.
function db(tables,{lacks=[],fails=''}={}){
  const read=[];
  const from=table=>{
    let cols=[],tests=[];const q={
      select:v=>{cols=String(v).split(',');return q;},order:()=>q,range:()=>q,
      lte:(k,v)=>{cols.push(k);tests.push(r=>r[k]!=null&&String(r[k])<=v);return q;},
      eq:(k,v)=>{tests.push(r=>r[k]===v);return q;},in:(k,v)=>{tests.push(r=>v.includes(r[k]));return q;},
      then:(a,b)=>{
        read.push({table,cols});const missing=table==='patients'&&cols.find(k=>lacks.includes(k));
        const error=missing?{message:'column patients.'+missing+' does not exist'}:fails&&cols.includes(fails)?{message:'canceling statement due to statement timeout'}:null;
        return Promise.resolve(error?{data:null,error}:{data:(tables[table]||[]).filter(r=>tests.every(t=>t(r))).map(r=>JSON.parse(JSON.stringify(r))),error:null}).then(a,b);}};
    return q;};
  return {from,read};
}
const PROFILE='id,first_name,surname,id_card,followup_status,extra_statuses,deceased_date,reversal_date,reversed_deceased_date';
const bell=(tables,how)=>{const SB=db(tables,how);return app({SB,SUPABASE_PAGE_SIZE:1000,getMmlOrderReminder:async()=>[],fetchPatientsSelect:build=>build(PROFILE)}).getSitingReminders().then(r=>({...r,read:SB.read}));};
const list=r=>Array.from(r.items,x=>x.kind+' '+x.id).sort();

test('the bell: rods, planned reversals and sitings of a patient who has died or was reversed are left out',async()=>{
  const patients=[
    base({id:'alive'}),base({id:'died',followup_status:'deceased',deceased_date:'2026-12-27'}),base({id:'rev',followup_status:'reversed',reversal_date:'2026-12-27'}),
    base({id:'plan',rod_removal_date:null,proposed_reversal_date:TODAY}),
    base({id:'plandied',rod_removal_date:null,proposed_reversal_date:TODAY,deceased_date:'2026-12-27'}),
    base({id:'plandone',rod_removal_date:null,proposed_reversal_date:'2026-12-28',reversal_date:'2026-12-28'}),
    base({id:'future',rod_removal_date:'2027-01-05'}),
    {id:'s-died',id_card:'7000010M',followup_status:'deceased'},{id:'s-diedlater',id_card:'7000011M',followup_status:'reversed',reversal_date:'2025-01-01',reversed_deceased_date:'2026-12-20'},
    {id:'s-rev',id_card:'7000012M',followup_status:'reversed',reversal_date:'2025-01-01'}];
  const siting_sessions=[
    {id:'t1',id_card:'7000010M',status:'booked',session_date:TODAY},{id:'t2',id_card:'7000010M',status:'seen',session_date:'2026-12-10',surgery_date:TODAY},{id:'t3',id_card:'7000010M',status:'seen',session_date:'2026-12-10'},
    {id:'t4',id_card:'7000011M',status:'booked',session_date:TODAY},
    // Reversed long ago and coming for a new siting; and one who is not in the registry yet.
    {id:'t5',id_card:'7000012M',status:'booked',session_date:TODAY},{id:'t6',id_card:'7000099M',status:'booked',session_date:TODAY}];
  const r=await bell({patients,siting_sessions});
  assert.deepEqual(list(r),['reversal plan','rod alive','siting t5','siting t6']);
  assert.equal(r.error,null);assert.equal(r.total,4);assert.equal(r.today,4);
});

test('columns the database does not have yet do not stop the reminders; a reading that fails is told, never taken for "nothing due"',async()=>{
  const patients=[base({id:'alive'}),base({id:'died',followup_status:'deceased'})],tables={patients,siting_sessions:[]};
  let r=await bell(tables,{lacks:['rod_stoma_uid','reversed_deceased_date','extra_statuses','fistula_category']});
  assert.deepEqual([list(r),r.error],[['rod alive'],null],'read without them');
  // The planned dates themselves are not there: nobody has one, and that is not a failure.
  r=await bell(tables,{lacks:['rod_removal_date','proposed_reversal_date']});assert.deepEqual([list(r),r.error],[[],null]);
  r=await bell(tables,{fails:'rod_removal_date'});assert.deepEqual([list(r),r.error.message],[[],'canceling statement due to statement timeout']);
  r=await bell(tables,{fails:'proposed_reversal_date'});assert.deepEqual([list(r),r.error.message],[['rod alive'],'canceling statement due to statement timeout'],'the other list still comes');
});

test('the Schedule 5 reminder: kept after a discharge, not for a patient who has died or has no stoma left after a reversal',()=>{
  const c=app(),waiting=x=>base({rod_removal_date:null,schedule_five_permit:'in_ward',schedule_five_left_date:'2026-12-20',is_inpatient:false,...x});
  const kinds=p=>Array.from(c.buildHandoverDueReminders([p],[]),x=>x.kind);
  assert.deepEqual(kinds(waiting()),['schedule-five']);
  for(const x of [{followup_status:'deceased'},{deceased_date:'2026-12-27'},{reversal_date:'2026-12-27',followup_status:'reversed'}])assert.deepEqual(kinds(waiting(x)),[],JSON.stringify(x));
  assert.deepEqual(kinds(waiting({reversal_date:'2026-12-27',extra_stomas:JSON.stringify([later('n1','End Colostomy','2026-12-20')])})),['schedule-five'],'another stoma is still there');
});

test('the Handover chip, the patient profile and the discharge letter say the same',()=>{
  const c=app({htmlSafe:v=>String(v??''),jsSafe:v=>String(v??'')});for(const n of ['cutYear','fmtShortDate','daysUntilDate','flangeDueMeta','rodNewStomaCandidates','rodCardLine','rodProfileFieldHTML','handoverRodPrintCarrier','dischargeLetterRodData'])vm.runInContext(source(n),c);
  const here=base({is_inpatient:true}),died=base({followup_status:'deceased',deceased_date:'2026-12-27'}),
    two=base({is_inpatient:true,reversal_date:'2026-12-27',extra_stomas:JSON.stringify([later('n1','End Colostomy','2026-12-20')])});   // the rod's stoma reversed, still on the ward with the other one
  const say=p=>{const st=c.patientStomaList(p).find(s=>s.uid==='base');
    return [/hv-rodchip/.test(c.handoverRodPrintCarrier(p)),(c.rodProfileFieldHTML(p,st).match(/pd-rod-value">([^<]*)</)||[])[1],c.rodCardLine(p,st).replace(/<[^>]*>/g,''),{...c.dischargeLetterRodData(p)}];};
  assert.deepEqual(say(here),[true,'In place · removal due 29 Dec 2026','🩹 Rod due 29 Dec 2026',{state:'present',due:TODAY,removed:''}]);
  for(const p of [died,two])assert.deepEqual(say(p),[false,'Removal was planned for 29 Dec 2026','🩹 Rod removal was planned for 29 Dec 2026',{state:'none',due:'',removed:''}]);
  assert.match(c.rodProfileFieldHTML(died,c.patientStomaList(died)[0]),/openRodEditor\('p1'\)"[^>]*>Edit</,'it can still be corrected');
  assert.doesNotMatch(c.rodProfileFieldHTML(two,c.patientStomaList(two)[0]),/pd-rod-late|overdue/);
});
