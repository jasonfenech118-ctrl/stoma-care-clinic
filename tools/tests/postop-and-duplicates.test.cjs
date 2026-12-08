const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');

const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');

function sourceBetween(startText,endText){
  const start=html.indexOf(startText);
  const end=html.indexOf(endText,start);
  assert.ok(start>=0&&end>start,`Source block not found: ${startText}`);
  return html.slice(start,end);
}

test('legacy admin appliance rows are not treated as real appointments',()=>{
  const source=sourceBetween('const LEGACY_ADMIN_APPT_START=','function uniqueNonEmpty');
  const context=vm.createContext({Date,JSON,Object,Array,Number,String});
  vm.runInContext(source,context);
  const base={
    status:'attended',appt_date:'2026-09-22',appt_slot:'09:00:00',
    assigned_to:null,bank_staff_id:null,
    outcome_recorded_at:'2026-09-22T15:45:00.000Z',
    appliances:['Lentell 70mm'],accessories:[],stoma_appliances:[]
  };
  assert.equal(context.isLegacyAdminAppliancePlaceholder(base),true);
  assert.equal(context.isLegacyAdminAppliancePlaceholder({...base,status:'booked'}),false);
  assert.equal(context.isLegacyAdminAppliancePlaceholder({...base,assigned_to:'nurse-1'}),false);
  assert.equal(context.isLegacyAdminAppliancePlaceholder({...base,outcome_recorded_at:'2026-09-23T10:00:00.000Z'}),false);
  assert.equal(context.isLegacyAdminAppliancePlaceholder({...base,appliances:[]}),false);
});

test('Needs Checking flags two registry rows with the exact same ID card',()=>{
  const source=sourceBetween('function dupNameKey(p){','function importSplitName(')
    +sourceBetween('function computeDuplicateGroups(){','function renderDuplicates(){');
  const context=vm.createContext({
    duplicateRows:[
      {id:'one',id_card:'25605M',first_name:'Catherine',surname:'Zammit'},
      {id:'two',id_card:'25605m ',first_name:'Catherine',surname:'Zammit'}
    ],
    importNameKey:p=>`${p.first_name}|${p.surname}`.toLowerCase(),
    normaliseIdCard:v=>String(v||'').trim().toUpperCase().replace(/\s+/g,'')
  });
  vm.runInContext(source,context);
  const groups=vm.runInContext('computeDuplicateGroups()',context);
  assert.equal(groups.length,1);
  assert.equal(groups[0].strong,true);
  assert.equal(groups[0].reason,'same ID card entered twice');
  assert.equal(groups[0].members.length,2);
});

test('normaliseIdCard ignores leading zeros so 0153391C matches 153391C',()=>{
  const source=sourceBetween('function normaliseIdCard(v){','function normalisePatientName(');
  const context=vm.createContext({String});
  vm.runInContext(source,context);
  const n=context.normaliseIdCard;
  assert.equal(n('0153391C'),'153391C');
  assert.equal(n('153391C'),'153391C');
  assert.equal(n('00123m '),'123M');     // multiple leading zeros, lower case, trailing space
  assert.equal(n('10203M'),'10203M');    // a zero inside the number is kept
  assert.equal(n('0153391C'),n('153391C'));
});

test('Needs Checking flags a leading-zero ID duplicate even when the names differ',()=>{
  // Uses the real normaliseIdCard, which drops the leading zero — so the two
  // spellings collapse to one ID and the pair reads as the same card twice,
  // caught by the ID link even though the two names are spelled differently.
  const source=sourceBetween('function normaliseIdCard(v){','function normalisePatientName(')
    +sourceBetween('function duplicateIdReason(a,b){','/* ---- handover')
    +sourceBetween('function dupNameKey(p){','function importSplitName(')
    +sourceBetween('function computeDuplicateGroups(){','function renderDuplicates(){');
  const context=vm.createContext({
    Number,String,Math,Set,Object,Array,
    duplicateRows:[
      {id:'a',id_card:'153391C',first_name:'Emma Maria',surname:'Potirniche',surgery_date:'2026-10-24'},
      {id:'b',id_card:'0153391C',first_name:'Emma',surname:'Potirniche/ Fenech',surgery_date:'2026-10-24'}
    ]
  });
  vm.runInContext(source,context);
  const groups=vm.runInContext('computeDuplicateGroups()',context);
  assert.equal(groups.length,1);
  assert.equal(groups[0].strong,true);
  assert.equal(groups[0].reason,'same ID card entered twice');
  assert.equal(groups[0].members.length,2);
});

test('postop worklist counts only real booked or attended follow-ups',()=>{
  assert.match(html,/if\(!\['booked','attended','cancelled','did_not_attend'\]\.includes\(String\(a\.status\|\|''\)\)\)return;/);
  // The banner shows only the patients still awaiting a booking.
  assert.match(html,/<span class="hv-count">\$\{rows\.length\} awaiting<\/span>/);
  assert.doesNotMatch(html,/\$\{waiting\} already booked/);
});

test('postop worklist keeps only the latest discharge for one patient or ID card',()=>{
  const source=sourceBetween('function latestPostopEpisodes(','/* ------------------------------------------------------------------------- *\n * Siting sessions');
  const context=vm.createContext({
    normaliseIdCard:v=>String(v||'').trim().toUpperCase().replace(/\s+/g,''),
    parseEpisodeApplianceRows:e=>Array.isArray(e&&e.appliances)?e.appliances:[]
  });
  vm.runInContext(source,context);
  const rows=[
    {id:'ep-old',patient_id:'p1',record_date:'2026-09-01',discharge_date:'2026-09-07'},
    {id:'ep-new',patient_id:'p2',record_date:'2026-09-12',discharge_date:'2026-09-19'},
    {id:'ep-other',patient_id:'p3',record_date:'2026-09-17',discharge_date:'2026-09-20'}
  ];
  const patients={
    p1:{id_card:'25605M'},
    p2:{id_card:'25605m '},
    p3:{id_card:'999M'}
  };
  const result=context.latestPostopEpisodes(rows,patients);
  assert.deepEqual(Array.from(result,r=>r.id).sort(),['ep-new','ep-other']);
});

test('on the same discharge date the episode carrying the appliance wins (so a blank correction episode never hides it)',()=>{
  const source=sourceBetween('function latestPostopEpisodes(','/* ------------------------------------------------------------------------- *\n * Siting sessions');
  const context=vm.createContext({
    normaliseIdCard:v=>String(v||'').trim().toUpperCase().replace(/\s+/g,''),
    parseEpisodeApplianceRows:e=>Array.isArray(e&&e.appliances)?e.appliances:[]
  });
  vm.runInContext(source,context);
  // One patient, two admissions both discharged 12 Oct: an empty one (created by
  // correcting an old-case discharge) and the real admission with the appliance.
  const rows=[
    {id:'ep-blank',patient_id:'p1',record_date:'2026-10-11',discharge_date:'2026-10-12',appliances:[]},
    {id:'ep-real', patient_id:'p1',record_date:'2026-10-10',discharge_date:'2026-10-12',appliances:[{stoma_short:'Colo',appliances:['micro 70mm']}]}
  ];
  const result=context.latestPostopEpisodes(rows,{p1:{id_card:'126960M'}});
  assert.deepEqual(Array.from(result,r=>r.id),['ep-real']);
});
