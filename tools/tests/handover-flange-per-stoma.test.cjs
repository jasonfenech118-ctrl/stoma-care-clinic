// Two stomas on a two-piece each keep their own flange due date on the handover.
// Synthetic patient only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
function source(name){
  const start=html.indexOf('function '+name+'(');
  assert.ok(start>=0,name+' not found');
  const end=html.indexOf('\n}',start);
  return html.slice(html.slice(start-6,start)==='async '?start-6:start,end+2);
}
const STOMAS=[{uid:'ileo',code:'S1',shortLabel:'Ileo',typeLabel:'Loop ileostomy',location:'RIF',origin:'initial'},
  {uid:'mf',code:'S2',shortLabel:'MF',typeLabel:'Mucus fistula',location:'LIF',origin:'initial'}];
function setup(today='2026-12-05'){
  const dom=new JSDOM('<div id="row"></div>');
  const db={episode:{id:'ep-1',appliances:[
    {stoma_uid:'ileo',stoma_short:'Ileo',appliances:['SH flange 70mm'],accessories:[],changed_on:'2026-12-01',flange_due:'2026-12-06'},
    {stoma_uid:'mf',stoma_short:'MF',appliances:['SH flange 57mm'],accessories:[],changed_on:'2026-12-01',flange_due:''}]},
    patient:{id:'p-1',flange_due:'2026-12-06'}};
  const SB={from(table){
    const q={_t:table,_patch:null,
      select(){return q;},eq(){return q;},
      update(patch){q._patch=patch;return q;},
      async maybeSingle(){return {data:JSON.parse(JSON.stringify(db.episode)),error:null};},
      then(res,rej){
        if(q._t==='clinical_records'&&q._patch)Object.assign(db.episode,q._patch);
        if(q._t==='patients'&&q._patch)Object.assign(db.patient,q._patch);
        return Promise.resolve({error:null}).then(res,rej);
      }};
    return q;}};
  const c=vm.createContext({TODAY:today,Date,Map,Set,JSON,document:dom.window.document,SB,alert:m=>{throw new Error(m);},
    console,
    APPLIANCE_CATALOGUE:[{name:'SH flange 70mm',system:'two'},{name:'SH flange 57mm',system:'two'},{name:'Lentell',system:'one'}],
    TWO_PIECE_NAMES:['SH flange 70mm','SH flange 57mm'],
    parseNameList:v=>Array.isArray(v)?v:(v?[v]:[]),
    stomaTimeline:p=>p._stomas||[],stomasPresentOn:p=>p._stomas||[],
    handoverShouldAutoLeave:()=>false,handoverStomaLine:()=>null,
    htmlSafe:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
    fmtShortDate:v=>v,refreshReminders:async()=>{},missingColumnFromError:()=>null,
    daysUntilDate:d=>d?(Date.parse(d)-Date.parse(today))/86400000:null});
  for(const n of ['parseEpisodeApplianceRows','applianceStomaUid','currentApplianceNoteRows','looseApplianceRows',
    'applianceRowIsTwoPiece','applianceLineIsTwoPiece','stripHandoverFlangeDue','cutYear','flangeDueMeta',
    'handoverFlangeStomas','flangeStomaChipHTML','saveFlangeDueStoma','flangeDueChipHTML','saveHandoverField'])
    vm.runInContext(source(n),c);
  const s=html.indexOf('const HANDOVER_REMINDER_COLS='),e=html.indexOf('function renderSitingReminderList(',s);
  vm.runInContext(html.slice(s,e),c);
  const rows=()=>c.parseEpisodeApplianceRows(db.episode).map((r,i)=>({...r,_ep:'ep-1',_idx:i}));
  const p=()=>({...db.patient,is_inpatient:true,first_name:'Test',surname:'Patient',_stomas:STOMAS});
  return {c,dom,db,rows,p};
}

test('two two-piece stomas show one flange date each, labelled by stoma',()=>{
  const {c,dom,rows,p}=setup();
  const pat=p();pat._flangeStomas=c.handoverFlangeStomas(pat,rows());
  assert.equal(pat._flangeStomas.length,2);
  dom.window.document.getElementById('row').innerHTML=c.flangeDueChipHTML(pat,'Ileo: SH flange 70mm · MF: SH flange 57mm');
  const caps=[...dom.window.document.querySelectorAll('.hv-flange-cap')].map(x=>x.textContent);
  assert.deepEqual(caps,['Ileo flange due','MF flange due']);
  const vals=[...dom.window.document.querySelectorAll('.hv-flange-date')].map(x=>x.value);
  // The MF had no date of its own: it shows the shared date it was covered by.
  assert.deepEqual(vals,['2026-12-06','2026-12-06']);
});

test('a single two-piece stoma keeps the one shared chip',()=>{
  const {c,rows,p}=setup();
  const pat={...p(),_stomas:[STOMAS[0]]};
  assert.deepEqual(Array.from(c.handoverFlangeStomas(pat,rows())),[]);
});

test('changing one stoma date leaves the other and publishes the earliest',async()=>{
  const {c,dom,db,rows,p}=setup();
  const pat=p();pat._flangeStomas=c.handoverFlangeStomas(pat,rows());
  dom.window.document.getElementById('row').innerHTML=c.flangeDueChipHTML(pat,'x');
  const inputs=dom.window.document.querySelectorAll('.hv-flange-date');
  inputs[1].value='2026-12-10';
  await c.saveFlangeDueStoma('p-1',inputs[1]);
  assert.equal(db.episode.appliances[0].flange_due,'2026-12-06');
  assert.equal(db.episode.appliances[1].flange_due,'2026-12-10');
  assert.equal(db.patient.flange_due,'2026-12-06');
  inputs[0].value='2026-12-12';
  await c.saveFlangeDueStoma('p-1',inputs[0]);
  assert.equal(db.episode.appliances[0].flange_due,'2026-12-12');
  assert.equal(db.episode.appliances[1].flange_due,'2026-12-10');
  assert.equal(db.patient.flange_due,'2026-12-10');
});

test('the bell names only the stoma whose flange is due',()=>{
  const {c,db}=setup('2026-12-06');
  db.episode.appliances[1].flange_due='2026-12-10';
  const ep={id:'ep-1',patient_id:'p-1',record_date:'2026-12-01',discharge_date:null,appliances:db.episode.appliances};
  const pat={...db.patient,flange_due:'2026-12-06',is_inpatient:true,first_name:'T',surname:'P',_stomas:STOMAS};
  const items=Array.from(c.buildHandoverDueReminders([pat],[ep]));
  assert.equal(items.length,1);
  assert.deepEqual(Array.from(items[0].stoma_labels),['S1 · Loop ileostomy · RIF']);
});
