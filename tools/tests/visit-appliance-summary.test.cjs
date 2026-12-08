// The Complete-visit header fills the Appliance (and Last follow-up) from the
// patient's appointment history. It must work even when the appointment's joined
// patient object came back without an id (a cold-open enrich miss) — using the
// appointment's own patient_id — so the appliance no longer shows "None recorded"
// until the patient profile is opened.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');

const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
function slice(){
  const s=html.indexOf('async function esFillSummaryExtras(');
  const e=html.indexOf('/* ── The Edit-appointment stepper',s);
  assert.ok(s>=0&&e>s,'esFillSummaryExtras not found');
  return html.slice(s,e);
}

// A chainable Supabase stub. The appliance query selects the appliance columns
// and ends in .limit(); the last-follow-up query selects '*'. Both are keyed by
// patient_id, which we capture to prove the right id was used.
function makeSB(captured){
  const builder=()=>{
    const b={_cols:'',_pid:''};
    b.select=c=>{b._cols=c;return b;};
    b.eq=(k,v)=>{if(k==='patient_id'){b._pid=v;captured.pid=v;}return b;};
    b.neq=()=>b;
    b.order=()=>b;
    b.limit=()=>{
      const appliance=b._cols.includes('stoma_appliances')&&b._cols.startsWith('appt_date');
      if(appliance&&b._pid==='P1')return Promise.resolve({data:[{appliances:['Lentell 201102M (70mm)'],accessories:['Filler Paste']}]});
      return Promise.resolve({data:[]});
    };
    return b;
  };
  return {from:()=>builder()};
}

function run(p,appt){
  const dom=new JSDOM('<body><span id="es-summary-lastfu">…</span><span id="es-summary-appliance">…</span></body>');
  const captured={};
  const ctx=vm.createContext({
    document:dom.window.document,
    SB:makeSB(captured),
    parseNameList:v=>Array.isArray(v)?v.map(x=>String(x).trim()).filter(Boolean):String(v==null?'':v).split(/[,\n]/).map(s=>s.trim()).filter(Boolean),
    fmtShortDate:s=>s,
    esLastOutcomeLabel:()=>'Seen',
    esResume:null,esState:null,console
  });
  vm.runInContext(slice()+'\n;globalThis.__run=esFillSummaryExtras;',ctx);
  return ctx.__run(p,[],appt).then(()=>({doc:dom.window.document,captured}));
}

test('appliance loads from appt.patient_id when the joined patient has no id',async()=>{
  const {doc,captured}=await run({},{id:'A1',patient_id:'P1'});
  assert.equal(captured.pid,'P1','queried by the appointment’s patient_id');
  assert.equal(doc.getElementById('es-summary-appliance').textContent,'Lentell 201102M (70mm), Filler Paste');
});

test('appliance still loads when the joined patient has an id',async()=>{
  const {doc}=await run({id:'P1'},{id:'A1',patient_id:'P1'});
  assert.equal(doc.getElementById('es-summary-appliance').textContent,'Lentell 201102M (70mm), Filler Paste');
});

test('with no patient id anywhere it shows None recorded (no crash)',async()=>{
  const {doc}=await run({},{id:'A1'});
  assert.equal(doc.getElementById('es-summary-appliance').textContent,'None recorded');
});

// Two present stomas: the header's Appliance shows one line per stoma, headed by
// its type, even when each stoma's appliance was last recorded on a different visit.
test('two stomas show their appliances on separate lines',async()=>{
  const dom=new JSDOM('<body><span id="es-summary-lastfu">…</span><span id="es-summary-appliance">…</span></body>');
  const helper=html.slice(html.indexOf('function wardApplianceLatestByStoma('),html.indexOf('async function esFillSummaryExtras('));
  const SB={from:()=>{const b={_cols:''};b.select=c=>{b._cols=c;return b;};b.eq=()=>b;b.neq=()=>b;b.order=()=>b;
    b.limit=()=>Promise.resolve({data:b._cols.includes('stoma_appliances')?[
      {appt_date:'2026-11-01',stoma_appliances:[{uid:'s2',stoma_type:'Double-barrel ileostomy',appliances:['Little Ones'],accessories:['None']}]},
      {appt_date:'2026-10-01',stoma_appliances:[{uid:'s1',stoma_type:'Transverse colostomy',appliances:['Microporous 70mm','Drainable Bag 70mm'],accessories:[]}]}]:[]});return b;}};
  const ctx=vm.createContext({document:dom.window.document,SB,
    parseNameList:v=>Array.isArray(v)?v.filter(Boolean):String(v||'').split(',').map(s=>s.trim()).filter(Boolean),
    fmtShortDate:s=>s,esLastOutcomeLabel:()=>'Seen',esResume:null,esState:null,console,
    htmlSafe:v=>String(v??''),
    patientStomaList:()=>[{uid:'s1',type:'Transverse colostomy',present:true},{uid:'s2',type:'Double-barrel ileostomy',present:true}]});
  vm.runInContext(helper+slice()+'\n;globalThis.__run=esFillSummaryExtras;',ctx);
  await ctx.__run({id:'P2'},[],{id:'A9',patient_id:'P2'});
  const lines=[...dom.window.document.querySelectorAll('#es-summary-appliance .es-sum-app-line')].map(d=>d.textContent);
  assert.deepEqual(lines,['Transverse colostomy: Microporous 70mm, Drainable Bag 70mm','Double-barrel ileostomy: Little Ones']);
});

// An appliance recorded only on the ward (inpatient episode) — never at a clinic
// visit — still shows in the visit header instead of "None recorded", and a ward
// change newer than the last clinic visit wins.
function runWard(appts,records){
  const dom=new JSDOM('<body><span id="es-summary-lastfu">…</span><span id="es-summary-appliance">…</span></body>');
  const helper=html.slice(html.indexOf('function wardApplianceLatestByStoma('),html.indexOf('async function esFillSummaryExtras('));
  const peaSrc=(()=>{const i=html.indexOf('function parseEpisodeApplianceRows(');return html.slice(i,html.indexOf('\n}',i)+2);})();
  const SB={from:t=>{const b={_cols:''};b.select=c=>{b._cols=c;return b;};b.eq=()=>b;b.neq=()=>b;b.order=()=>b;
    b.in=()=>Promise.resolve({data:t==='clinical_records'?records:[]});
    b.limit=()=>Promise.resolve({data:t==='appointments'&&b._cols.includes('stoma_appliances')?appts:[]});return b;}};
  const ctx=vm.createContext({document:dom.window.document,SB,
    parseNameList:v=>Array.isArray(v)?v.filter(Boolean):String(v||'').split(',').map(s=>s.trim()).filter(Boolean),
    fmtShortDate:s=>s,esLastOutcomeLabel:()=>'Seen',esResume:null,esState:null,console,htmlSafe:v=>String(v??''),
    patientStomaList:()=>[{uid:'base',type:'End colostomy',present:true}]});
  vm.runInContext(helper+peaSrc+slice()+'\n;globalThis.__run=esFillSummaryExtras;',ctx);
  return ctx.__run({id:'P3'},[],{id:'A3',patient_id:'P3'}).then(()=>dom.window.document.getElementById('es-summary-appliance').textContent);
}
const wardEp=[{kind:'episode',record_date:'2025-12-20',appliances:JSON.stringify([{stoma_uid:'base',appliances:['Stomahesive Flange 57mm','Closed Bag 57mm'],accessories:['Stoma Belt'],changed_on:'2025-12-28'}])}];
test('an appliance recorded only on the ward shows in the visit header',async()=>{
  assert.equal(await runWard([],wardEp),'Stomahesive Flange 57mm, Closed Bag 57mm, Stoma Belt');
});
test('a ward change newer than the last clinic visit wins; an older one does not',async()=>{
  assert.equal(await runWard([{id:'X',appt_date:'2025-06-01',appliances:['Salts XNL1352'],accessories:[]}],wardEp),'Stomahesive Flange 57mm, Closed Bag 57mm, Stoma Belt');
  assert.equal(await runWard([{id:'X',appt_date:'2026-06-01',appliances:['Salts XNL1352'],accessories:[]}],wardEp),'Salts XNL1352');
});
