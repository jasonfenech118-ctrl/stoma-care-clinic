// Temporary patients on the Handover (assets/handover-temporary.js): people who are
// not in the registry. The rows, the window that says so, the look in the registry
// before anyone is added, the way to the registry, the row that goes by itself once the
// patient is admitted, and the page where everyone ever added is kept. Synthetic people only.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');
const html=read('index.html'),script=read('assets/handover-temporary.js'),stub=read('tests/workspace-2027/sbstub.js');
function source(name){const m=html.match(new RegExp('\\n(?:async )?function '+name+'\\('));assert(m,name);const from=m.index+1,line=html.slice(from,html.indexOf('\n',from));
  return /\}\s*$/.test(line)&&line.split('{').length===line.split('}').length?line:html.slice(from,html.indexOf('\n}',from)+2);}
const between=(a,b)=>{const i=html.indexOf(a);assert(i>0,a);return html.slice(i,html.indexOf(b,i));};
const SHARED=['jsSafe','htmlSafe','fmtShortDate','normaliseIdCard','normalisePatientName','formatPatientIdentityInput','findRegistryPatientsByIdCard','optionAdd','wardsAlphabetical','wardOptions',
  'wardHospitalLabel','wardBlockOf','wardBlockStyle','wardBlockTitle','handoverIdCellHTML','hvIsInfectionNote','hsUndoToast','closeModalGuarded','emptyStateHTML'];
const T='handover_temporary_patients',NOW='2026-12-28T08:30:00Z';
let seq=0;
const temp=more=>({id:'temp-'+(++seq),surname:'Visitor',first_name:'Test',id_card:'',ward:'SW4',bed:'12',notes:'',created_at:'2026-12-27T09:00:00Z',created_by_name:'Example Nurse',removed_at:null,removed_by_name:'',removed_reason:'',...more});
const patient=(id,more)=>({id,surname:'Sample',first_name:'Alex',id_card:'1000001M',followup_status:'active',is_inpatient:false,inpatient_ward:null,inpatient_bed:null,inpatient_nurse_notes:null,...more});

async function setup(t,{temps=[],patients=[],signedIn=true,late=false,missing=false}={}){
  const dom=new JSDOM('<div id="app"><section id="page-handover" class="page active"><div id="handover-body"></div></section><section id="page-add-patient" class="page"><div id="ap-body"></div></section><section id="page-temporary" class="page"><div id="temporary-toolbar" hidden><input id="temporary-search"/><select id="temporary-show"><option value="all"></option><option value="on"></option><option value="off"></option><option value="out"></option><option value="in"></option></select></div><div id="temporary-body"></div></section></div><div id="mo"><div id="mb" class="mb"></div></div>',{runScripts:'outside-only',url:'https://example.test/'});
  t.after(()=>dom.window.close());const w=dom.window;w.alerts=[];w.alert=m=>w.alerts.push(m);w.asked=[];w.confirm=m=>{w.asked.push(m);return w.answer!==false;};w.prompt=()=>w.typedWard||'';
  w.matchMedia=()=>({matches:false});w.HTMLElement.prototype.scrollIntoView=()=>{};w.scrollTo=()=>{};if(!w.crypto.randomUUID)w.crypto.randomUUID=()=>'new-'+(++seq);
  w.eval(`(()=>{const D=Date;const now=D.parse('${NOW}');window.moved=0;window.Date=class extends D{constructor(...a){super(...(a.length?a:[now+window.moved]));}static now(){return now+window.moved;}};})();`);
  w.__AUTH={user:signedIn?{id:'u1',email:'test.nurse@example.test'}:null};w.__DB={[T]:temps,patients,clinical_records:[]};if(missing)w.__MISSING={[T]:true};
  w.eval(stub);
  w.eval('var SB=supabase.createClient(),TODAY="2026-12-28",modalCloseGuard=null,ivWizard=null,handoverLoadVersion='+(late?1:0)+',calls=[];const fixText=v=>v;var cleared=[],sbReadCache={clear(t){cleared.push(t);}};'
    +between('const WARD_MAP={','function wardHospitalLabel').replace(/const /g,'var ')+between("const WARDS=['SW1'",'function wardsAlphabetical').replace(/const /g,'var ')+SHARED.map(source).join('\n')
    +'function openMo(){document.getElementById("mo").classList.add("open");}function closeModal(){document.getElementById("mo").classList.remove("open");document.getElementById("mb").className="mb";}'
    +'function handoverMissingHTML(m){return "<div class=\\"psm-missing\\">"+m+"</div>";}async function fetchAllRows(q){const r=await q();return {rows:r.data||[],error:r.error};}async function fetchPatientById(id){return SB.from("patients").select("*").eq("id",id).maybeSingle();}'
    +'function openPatientRecord(id){calls.push(["record",id]);}'
    +'function switchTab(name){calls.push(["tab",name]);document.querySelectorAll(".page").forEach(p=>p.classList.toggle("active",p.id==="page-"+name));if(name==="add-patient")document.getElementById("ap-body").innerHTML=\'<div class="ap-card"><input id="ap-idcard"/><input id="ap-surname"/><input id="ap-first"/></div>\';if(name==="handover")return loadHandover();if(name==="temporary")return HandoverTemporary.page();}'
    +'async function openInpatientVisitFor(pid,pat,day){calls.push(["visit",pid,pat&&pat.surname,day]);ivWizard={pid,ward:"",bed:""};}function renderInpatientStep(){calls.push(["step",ivWizard.ward,ivWizard.bed]);}'
    // the Handover as index.html draws it: the inpatients on the sheet, the temporary rows, and the source record on each row
    +'async function loadHandover(){const r=await SB.from("patients").select("*").eq("is_inpatient",true);const temp=typeof HandoverTemporary==="undefined"?[]:await HandoverTemporary.load(r.data||[]);const all=(r.data||[]).concat(temp);'
    +'document.getElementById("handover-body").innerHTML=(typeof HandoverTemporary==="undefined"?"":HandoverTemporary.warningHTML())+"<table id=\\"hv-table\\"><tbody>"+all.map(p=>p._temporary?HandoverTemporary.rowHTML(p,"wg-odd"):"<tr data-pid=\\""+p.id+"\\"><td>"+p.surname+"</td></tr>").join("")+"</tbody></table>";'
    +'document.querySelectorAll("#hv-table tbody tr").forEach((tr,i)=>{tr._handoverPrintPatient=all[i];});return all;}');
  if(late)await w.eval('loadHandover()');
  w.eval(script);if(!late)await w.eval('loadHandover()');await settle();return w;
}
const settle=async(n=40)=>{for(let i=0;i<n;i++)await new Promise(r=>setTimeout(r,0));};
const $=(w,s)=>w.document.querySelector(s),$$=(w,s)=>[...w.document.querySelectorAll(s)];
const text=el=>{const out=[];(function walk(n){for(const c of n.childNodes)c.nodeType===3?out.push(c.data):walk(c);})(el);return out.join(' ').replace(/\s+/g,' ').trim();};
const press=async(w,s)=>{const el=typeof s==='string'?$(w,s):s;assert.ok(el,String(s));el.click();await settle();};
const row=(w,id)=>$(w,`tr[data-temp-id="${id}"]`),rowNames=w=>$$(w,'#hv-table tr').map(tr=>tr.dataset.tempId?'temp:'+text(tr.querySelector('[data-label="Surname"] strong')):text(tr));
const isOpen=w=>$(w,'#mo').classList.contains('open'),message=w=>$(w,'#hvt-msg').hidden?'':text($(w,'#hvt-msg'));
const fill=(w,values)=>Object.entries(values).forEach(([k,v])=>{$(w,'#hvt-'+k).value=v;});
const db=(w,name=T)=>w.__DB[name];
const openForm=async w=>{await w.HandoverTemporary.open();await settle();};

test('a temporary patient is a row in the Handover\'s own columns, marked TEMPORARY, with nothing of the page in the text',async t=>{
  const w=await setup(t,{temps:[temp({id:'a',surname:'O<b>x</b>',first_name:'"Test"',id_card:'9000001M',ward:'ONC1',notes:'MRSA +ve <script>1</script>'}),temp({id:'b',ward:'',bed:'',first_name:''})]});
  const a=row(w,'a');assert.deepEqual([...a.children].map(td=>td.dataset.label||''),['Ward','ID number','Surname','First name','Appliance + notes','Discharge letter','Schedule 5 permit','']);
  assert.ok(a.classList.contains('hv-temp')&&!a.dataset.pid,'never taken for a registry patient');
  assert.equal(text(a.querySelector('[data-label="Surname"]')),'O<b>x</b> TEMPORARY');assert.equal(a.querySelector('.hv-note').value,'MRSA +ve <script>1</script>');
  assert.ok(a.querySelector('td.hv-inf'),'an infection is red here too');assert.match(text(a.querySelector('.hv-wb')),/Sir Anthony Mamo Oncology Centre/);assert.match(a.querySelector('.hv-wb').getAttribute('style'),/#7c3aed/);
  assert.equal(text(a.querySelector('.hv-temp-line')),'Not in the registry · added 27 Dec 2026 by Example Nurse');
  assert.deepEqual([...a.querySelectorAll('.hv-actions-cell button')].map(text),['✏️ Edit','👤 Add to registry','✕ Take off']);
  assert.equal(text(row(w,'b').querySelector('[data-label="ID number"]')),'—');assert.equal(w.document.querySelectorAll('script,b').length,0);
});

test('a row that stays temporary for three days reminds the team to register the patient',async t=>{
  const w=await setup(t,{temps:[temp({id:'two',created_at:'2026-12-26T09:00:00Z'}),temp({id:'three',created_at:'2026-12-24T23:30:00Z'})]});
  assert.match(text(row(w,'two')),/Not in the registry · added 26 Dec 2026/);
  assert.match(text(row(w,'three')),/⚠️ Temporary for 3 days, added by Example Nurse\. If the clinic is following them, press Add to registry\./,'counted in Malta days: 25 December there');
  assert.equal(row(w,'three').querySelector('.hv-temp-line'),null);
});

test('the window is short and says plainly that this is a temporary patient; only the surname and the ward are needed',async t=>{
  const w=await setup(t);await openForm(w);
  assert.ok(isOpen(w));assert.equal(text($(w,'#mb h2')),'Temporary patient');assert.match(text($(w,'.hvt-banner')),/^⚠️ TEMPORARY: not in the Patient Registry They show on the Handover, with no patient record and no follow-up\. Their details are kept separately, in Temporary Patients\. Clinic patient\? Add to the registry instead$/);
  assert.deepEqual($$(w,'#mb label').map(text),['ID card (if known)','Surname *','First name','Ward *','Bed','Note']);assert.equal(text($(w,'#hvt-save')),'Add as temporary');
  await press(w,'#hvt-save');assert.equal(message(w),'Write the surname.');fill(w,{surname:'Visitor'});await press(w,'#hvt-save');assert.equal(message(w),'Choose the ward.');assert.equal(db(w).length,0);
  fill(w,{ward:'SW4',bed:' 7 ',first:'Test',idcard:' 0900 0001m ',notes:' Two-piece '});
  $(w,'#hvt-save').click();$(w,'#hvt-save').click();assert.ok($(w,'#hvt-save').disabled);await settle();
  assert.equal(isOpen(w),false);assert.equal(db(w).length,1,'pressed twice, added once');
  const {surname,first_name,id_card,ward,bed,notes}=db(w)[0];assert.deepEqual([surname,first_name,id_card,ward,bed,notes],['Visitor','Test','9000001M','SW4','7','Two-piece'],'the ID card as the registry writes it');
  assert.deepEqual(rowNames(w),['temp:Visitor']);assert.equal(db(w,'patients').length,0,'nothing is added to the registry');
});

test('a save that did not get through is told, keeps what was typed, and does not add the person twice when tried again',async t=>{
  const w=await setup(t);await openForm(w);fill(w,{surname:'Visitor',ward:'SW4',idcard:'9000001M'});
  // The first save reaches the database and its answer is lost; the second finds the id taken, as the real database says.
  const from=w.eval('SB.from');let inserts=0;
  w.eval('SB').from=name=>{const q=from(name);if(name===T){const insert=q.insert;q.insert=r=>({select:async()=>{
    if(++inserts===1){await insert(r);return {data:null,error:{message:'Failed to fetch'}};}
    return {data:null,error:{code:'23505',message:'duplicate key value violates unique constraint'}};}});}return q;};
  await press(w,'#hvt-save');assert.equal(message(w),'⚠️ Not saved. Failed to fetch');assert.equal($(w,'#hvt-surname').value,'Visitor');assert.equal($(w,'#hvt-save').disabled,false);
  fill(w,{bed:'5'});await press(w,'#hvt-save');assert.equal(isOpen(w),false,'never asked whether they are somebody else');assert.equal(inserts,2);
  assert.deepEqual(db(w).map(r=>[r.surname,r.bed]),[['Visitor','5']],'one row, with what was typed last');
});

test('typed text is not lost by accident: Cancel and Escape ask first',async t=>{
  const w=await setup(t);await openForm(w);await press(w,'#mb [data-hvt="cancel"]');assert.equal(isOpen(w),false);assert.deepEqual(w.asked,[],'nothing typed, nothing asked');
  await openForm(w);fill(w,{notes:'Something'});w.answer=false;await press(w,'#mb [data-hvt="cancel"]');assert.ok(isOpen(w));assert.equal(w.eval('closeModalGuarded()'),false,'Escape');assert.equal(w.asked.length,2);
  w.answer=true;await press(w,'#mb [data-hvt="cancel"]');assert.equal(isOpen(w),false);assert.equal(w.eval('modalCloseGuard'),null);
});

test('an ID card that is in the registry is never added as temporary: their record is a button away',async t=>{
  const w=await setup(t,{patients:[patient('p1',{surname:'Known',id_card:'0700 0001M'}),patient('p2',{surname:'Ward',id_card:'8000001M',is_inpatient:true,inpatient_ward:'MW5',inpatient_bed:'3'})],temps:[temp({id:'a',surname:'Already',id_card:'9000001M'})]});await openForm(w);
  // told as soon as the number is written, before the rest is typed
  fill(w,{idcard:'7000001m'});$(w,'#hvt-idcard').dispatchEvent(new w.Event('change'));await w.HandoverTemporary.idTyped();
  assert.match(message(w),/^⚠️ This ID card is in the registry: Alex Known \. They are not a temporary patient: open their record and press ＋ Open inpatient visit\. Open their record$/);
  fill(w,{surname:'Known',ward:'SW4'});await press(w,'#hvt-save');await press(w,'#hvt-save');assert.match(message(w),/is in the registry/);assert.equal(db(w).length,1,'however often it is pressed');
  fill(w,{idcard:'8000001M'});await press(w,'#hvt-save');assert.match(message(w),/Alex Ward \(MW5 - 3\) has this ID card and is already on the Handover\. Write the note on their own row\./);
  fill(w,{idcard:'09000001M'});await press(w,'#hvt-save');assert.match(message(w),/Test Already \(SW4 - 12\) is already on the Handover as a temporary patient/);
  fill(w,{idcard:'7000001M'});await press(w,'#hvt-save');await press(w,'#mb [data-hvt="record"]');assert.deepEqual([...w.eval('calls')].map(c=>[...c]),[['record','p1']]);assert.equal(isOpen(w),false);
});

test('without an ID card the name is looked for, on the sheet and in the registry; it can still be another person',async t=>{
  const w=await setup(t,{patients:[patient('p1',{surname:'Known',first_name:'Test'})],temps:[temp({id:'a',surname:'Éxample',first_name:'Mary-Ann'})]});await openForm(w);
  fill(w,{surname:'Known',first:'test',ward:'SW4'});await press(w,'#hvt-save');
  assert.match(message(w),/The registry has Test Known , ID card 1000001M\. Write the ID card to be sure this is not the same person\. Open their record$/);assert.equal(db(w).length,1);
  assert.equal(text($(w,'#hvt-save')),'Add anyway');await press(w,'#hvt-save');assert.equal(db(w).length,2);
  await openForm(w);fill(w,{surname:'example',first:'Mary Ann',ward:'MW5'});await press(w,'#hvt-save');assert.match(message(w),/Mary-Ann Éxample \(SW4 - 12\) is already on the Handover, added by Example Nurse\. Is this another person\?/);
  assert.ok(w.eval('cleared').includes(T),'read as it is now: a colleague may have added them a moment ago');
  // another name after the question is looked for again
  w.__FAIL={patients:9};fill(w,{surname:'New',idcard:'5000001M'});await press(w,'#hvt-save');assert.equal(message(w),'⚠️ The registry could not be checked for this ID card.');assert.equal(db(w).length,2);
  w.__FAIL={};await press(w,'#hvt-save');assert.equal(db(w).length,3);
});

test('a clinic patient: "Add to the registry instead" takes along what was typed, up to their inpatient visit',async t=>{
  const w=await setup(t);await openForm(w);fill(w,{idcard:'5000001M',surname:'New',first:'Alex',ward:'SW4',bed:'9',notes:'Flange tomorrow'});await press(w,'#mb [data-hvt="instead"]');
  assert.equal(isOpen(w),false);assert.deepEqual(w.asked,[]);assert.deepEqual(['idcard','surname','first'].map(f=>$(w,'#ap-'+f).value),['5000001M','New','Alex']);assert.match(text($(w,'#ap-temp')),/^Adding to the Patient Registry , from the Handover\. Once added, their inpatient visit opens with the ward and bed filled in/);
  assert.equal(db(w).length,0,'no temporary row is left behind');
  db(w,'patients').push(patient('made',{surname:'New',id_card:'5000001M'}));await w.HandoverTemporary.registered('made',{surname:'New',first_name:'Alex',id_card:'5000001M'});
  assert.deepEqual([...w.eval('calls')].map(c=>[...c]),[['tab','add-patient'],['visit','made','New','2026-12-28'],['step','SW4','9']]);assert.equal(db(w,'patients')[0].inpatient_nurse_notes,'Flange tomorrow');
  await w.HandoverTemporary.registered('made',{});assert.equal(w.eval('calls').length,3,'used once');
  await press(w,'#ap-temp [data-hvt="handover"]');assert.deepEqual([...w.eval('calls').at(-1)],['tab','handover']);
});

test('the same button in the Edit window keeps the corrections typed there',async t=>{
  const w=await setup(t,{temps:[temp({id:'a',surname:'Mistyped',notes:'Old'})]});await press(w,row(w,'a').querySelector('[data-hvt="edit"]'));
  fill(w,{surname:''});await press(w,'#mb [data-hvt="instead"]');assert.equal(message(w),'Write the surname.');
  fill(w,{surname:'Correct',idcard:'5000001M',bed:'9',notes:'New'});w.__FAIL={[T]:1};await press(w,'#mb [data-hvt="instead"]');assert.match(message(w),/⚠️ Not saved\./);assert.ok(isOpen(w));
  await press(w,'#mb [data-hvt="instead"]');assert.equal(isOpen(w),false);assert.deepEqual(['idcard','surname'].map(f=>$(w,'#ap-'+f).value),['5000001M','Correct']);
  assert.deepEqual([db(w)[0].surname,db(w)[0].bed,db(w)[0].notes],['Correct','9','New'],'also on the row, if Add Patient is left without adding them');
  // admitted: the note of the row is the corrected one, so the old one is never added to it
  db(w,'patients').push(patient('made',{surname:'Correct',id_card:'5000001M'}));await w.HandoverTemporary.registered('made',{surname:'Correct',first_name:'Test',id_card:'5000001M'});
  db(w,'patients')[0].is_inpatient=true;await w.eval('loadHandover()');assert.deepEqual(rowNames(w),['Correct']);assert.equal(db(w,'patients')[0].inpatient_nurse_notes,'New');
});

test('"Add to registry" on the row does the same, and once they are admitted the temporary row goes and its note stays',async t=>{
  const w=await setup(t,{temps:[temp({id:'a',surname:'Mistyped',notes:'Sore skin',created_at:'2026-12-26T09:00:00Z'})]});
  await press(w,row(w,'a').querySelector('[data-hvt="register"]'));assert.equal($(w,'#ap-surname').value,'Mistyped');
  db(w,'patients').push(patient('made',{surname:'Correct',id_card:'5000001M'}));await w.HandoverTemporary.registered('made',{surname:'Correct',first_name:'Alex',id_card:'5000001M'});
  assert.deepEqual([...w.eval('calls')[1]],['visit','made','Correct','2026-12-26'],'admitted from the day they were added');assert.deepEqual([db(w)[0].surname,db(w)[0].id_card,db(w)[0].removed_at],['Correct','5000001M',null],'still on the sheet until the visit is open');
  Object.assign(db(w,'patients')[0],{is_inpatient:true,inpatient_ward:'SW4'});await w.eval('loadHandover()');await settle();
  assert.deepEqual(rowNames(w),['Correct']);assert.equal(db(w)[0].removed_reason,'registered');assert.equal(db(w,'patients')[0].inpatient_nurse_notes,'Sore skin','once, not twice');assert.match(text($(w,'.hs-undo')),/is on the Handover as an inpatient now/);
});

test('admitted from their own record since: the note moves to that row, never to another person\'s',async t=>{
  const inpatient=more=>patient('p1',{surname:'Borg-Test',id_card:'9000001M',is_inpatient:true,inpatient_nurse_notes:'Diet started',...more});
  const same=await setup(t,{patients:[inpatient()],temps:[temp({id:'a',surname:'borg test',id_card:'09000001M',notes:'Sore skin'})]});
  assert.deepEqual(rowNames(same),['Borg-Test']);assert.equal(db(same,'patients')[0].inpatient_nurse_notes,'Diet started\nSore skin');assert.equal(db(same)[0].removed_reason,'registered');
  const other=await setup(t,{patients:[inpatient()],temps:[temp({id:'a',surname:'Different',id_card:'9000001M',notes:'Private'})]});
  assert.deepEqual(rowNames(other),['Borg-Test','temp:Different']);assert.equal(db(other,'patients')[0].inpatient_nurse_notes,'Diet started');assert.match(text(row(other,'a')),/⚠️ Alex Borg-Test on this sheet has the same ID card — check the number\./);
  const none=await setup(t,{patients:[inpatient({id_card:null})],temps:[temp({id:'a',surname:'Borg-Test'})]});assert.equal(rowNames(none).length,2,'two rows without an ID card are never taken for one person');
  // the note could not be moved: the row stays, and is tried again
  const w=await setup(t,{patients:[inpatient({is_inpatient:false})],temps:[temp({id:'a',surname:'Borg-Test',id_card:'9000001M',notes:'Sore skin'})]});db(w,'patients')[0].is_inpatient=true;
  const from=w.eval('SB.from');let broken=true;w.eval('SB').from=name=>{const q=from(name);if(name==='patients'&&broken)q.update=()=>({eq:async()=>({data:null,error:{message:'offline'}})});return q;};
  await w.eval('loadHandover()');assert.deepEqual(rowNames(w),['Borg-Test','temp:Borg-Test']);assert.equal(db(w)[0].removed_at,null);
  broken=false;await w.eval('loadHandover()');assert.deepEqual(rowNames(w),['Borg-Test']);assert.equal(db(w,'patients')[0].inpatient_nurse_notes,'Diet started\nSore skin');
});

test('ward, bed and note are saved from the row; a row a colleague took off is not written to',async t=>{
  const w=await setup(t,{temps:[temp({id:'a'})]}),r=row(w,'a');
  const type=(s,v)=>{const el=r.querySelector(s);el.value=v;return el;};
  assert.equal(await w.HandoverTemporary.field(type('.hv-ward',' mw5 '),'ward'),true);await w.HandoverTemporary.field(type('.hv-bed','4'),'bed');await w.HandoverTemporary.field(type('.hv-note','Line one\nline two '),'notes');
  assert.deepEqual([db(w)[0].ward,db(w)[0].bed,db(w)[0].notes],['MW5','4','Line one\nline two']);
  db(w)[0].removed_at='2026-12-28T08:00:00Z';assert.equal(await w.HandoverTemporary.field(type('.hv-note','Late'),'notes'),false);await settle();
  assert.match(w.alerts[0],/no longer on the Handover: a colleague took them off/);assert.equal(db(w)[0].notes,'Line one\nline two');assert.deepEqual(rowNames(w),[]);
});

test('Edit opens the same window; the registry is asked again only when who they are is changed',async t=>{
  const w=await setup(t,{temps:[temp({id:'a',id_card:'9000001M',notes:'Old'})],patients:[patient('p1',{surname:'Known',id_card:'7000001M'})]});await press(w,row(w,'a').querySelector('[data-hvt="edit"]'));
  assert.equal(text($(w,'#mb h2')),'Edit temporary patient');assert.ok($(w,'.hvt-banner'));assert.deepEqual(['idcard','surname','first','ward','bed','notes'].map(f=>$(w,'#hvt-'+f).value),['9000001M','Visitor','Test','SW4','12','Old']);
  const asked=()=>w.__queries.filter(q=>q.table==='patients').length,before=asked();fill(w,{bed:'14'});await press(w,'#hvt-save');assert.equal(db(w)[0].bed,'14');assert.equal(asked()-before,1,'only the sheet itself was read');
  await press(w,row(w,'a').querySelector('[data-hvt="edit"]'));fill(w,{idcard:'7000001M'});await press(w,'#hvt-save');assert.match(message(w),/is in the registry: Alex Known/);assert.equal(db(w)[0].id_card,'9000001M');
});

test('Take off asks first, keeps the row in the database, and Undo puts it back',async t=>{
  const w=await setup(t,{temps:[temp({id:'a'})]});await press(w,row(w,'a').querySelector('[data-hvt="off"]'));
  assert.equal(text($(w,'#mb h2')),'Take Test Visitor off the Handover?');assert.match(text($(w,'.msub')),/They are not in the Patient Registry \. If the clinic will follow them, keep them and press Add to registry on their row\. Their details stay in Temporary Patients \./);
  await press(w,'#mb [data-hvt="cancel"]');assert.equal(rowNames(w).length,1);
  await press(w,row(w,'a').querySelector('[data-hvt="off"]'));await press(w,'#mb [data-hvt="off-yes"]');assert.deepEqual(rowNames(w),[]);assert.equal(db(w)[0].removed_reason,'taken_off');assert.equal(isOpen(w),false);
  assert.match(text($(w,'.hs-undo')),/^Test Visitor was taken off the Handover\. Their details are kept in Temporary Patients\. Undo$/);
  await press(w,'.hs-undo button');assert.deepEqual(rowNames(w),['temp:Visitor']);assert.equal(db(w)[0].removed_at,null);
  await press(w,row(w,'a').querySelector('[data-hvt="off"]'));await press(w,'#mb [data-hvt="off-yes"]');assert.ok($(w,'.hs-undo'));await openForm(w);assert.equal($(w,'.hs-undo'),null,'never over the buttons of the next window');
  await press(w,'#mb [data-hvt="cancel"]');db(w)[0].removed_at=null;await w.eval('loadHandover()');
  w.__FAIL={[T]:1};await press(w,row(w,'a').querySelector('[data-hvt="off"]'));await press(w,'#mb [data-hvt="off-yes"]');assert.match(message(w),/⚠️ Not done\. Simulated network failure/);assert.equal(db(w)[0].removed_at,null);
});

test('before the table is in the database the Handover works as it did, and the button says what is needed',async t=>{
  const w=await setup(t,{missing:true,patients:[patient('p2',{surname:'Ward',is_inpatient:true})]});assert.deepEqual(rowNames(w),['Ward']);assert.equal($(w,'.hv-temp-warning'),null);
  const asked=()=>w.__queries.filter(q=>q.table===T).length,first=asked();await w.eval('loadHandover()');assert.equal(asked(),first,'not asked on every refresh');w.moved=6*60000;await w.eval('loadHandover()');assert.equal(asked(),first+1);
  await openForm(w);assert.match(text($(w,'#mb')),/not switched on yet .*Run sql\/add-handover-temporary-patients\.sql once in Supabase/);assert.equal($(w,'#hvt-save'),null);
  w.__MISSING={};await press(w,'#mb [data-hvt="cancel"]');await openForm(w);assert.ok($(w,'#hvt-save'),'at once after the SQL was run');
});

test('a list that cannot be read is said on the sheet, never shown as an empty one',async t=>{
  const w=await setup(t,{temps:[temp({id:'a'})]});w.__FAIL={[T]:1};await w.eval('loadHandover()');
  assert.deepEqual(rowNames(w),['temp:Visitor'],'what was read before stays');assert.match(text($(w,'.hv-temp-warning')),/could not be refreshed, so they may have changed\. Press Refresh to try again\./);
  await w.eval('loadHandover()');assert.equal($(w,'.hv-temp-warning'),null);
  const cold=await setup(t,{temps:[temp({id:'a'})]});cold.__authEmit('SIGNED_OUT',null);cold.__FAIL={[T]:1};await cold.eval('loadHandover()');assert.deepEqual(rowNames(cold),[],'nothing is kept after signing out');assert.match(text($(cold,'.hv-temp-warning')),/could not be loaded/);
});

test('a Handover drawn before this file arrived (a slow connection) is drawn again with them',async t=>{
  const w=await setup(t,{late:true,temps:[temp({id:'a'})]});assert.deepEqual(rowNames(w),['temp:Visitor']);
});

// ── The page Temporary Patients ──
const openPage=async w=>{w.eval('switchTab("temporary")');await settle();};
const kept=w=>$$(w,'#temporary-table tbody tr'),cellOf=(tr,label)=>text(tr.querySelector(`[data-label="${label}"]`));
const off=more=>temp({removed_at:'2026-12-27T14:00:00Z',removed_by_name:'Second Nurse',removed_reason:'taken_off',...more});
const show=async(w,value)=>{$(w,'#temporary-show').value=value;w.HandoverTemporary.draw();return kept(w).map(tr=>tr.dataset.tempId);};
const search=(w,value)=>{$(w,'#temporary-search').value=value;w.HandoverTemporary.draw();return kept(w).map(tr=>tr.dataset.tempId);};

test('Temporary Patients keeps everyone ever added: where, the note, who added them and who took them off, and who is in the registry by now',async t=>{
  const w=await setup(t,{patients:[patient('p1',{surname:'Known',id_card:'0700 0001M'})],temps:[
    temp({id:'now',surname:'Now',id_card:'9000001M'}),temp({id:'long',surname:'Long',created_at:'2026-12-22T09:00:00Z'}),
    off({id:'gone',surname:'Gone<i>',first_name:'',id_card:'9000002M',notes:'High output\n<b>two-piece</b>'}),
    off({id:'moved',surname:'Known',id_card:'7000001M',ward:'ONC1',bed:'',removed_at:'2026-12-20T14:00:00Z',removed_reason:'registered'})]});
  await openPage(w);assert.deepEqual(kept(w).map(tr=>tr.dataset.tempId),['now','long','gone','moved'],'on the Handover now first, then the ones taken off last');
  assert.deepEqual($$(w,'#temporary-table thead tr:last-child th').map(text),['Ward','ID number','Patient','Appliance + notes','Added','Handover','Patient Registry']);
  assert.match(text($(w,'.hv-bannerrow')),/Temporary Patients 4 in all · 2 on the Handover now/);
  const [now,long,gone,moved]=kept(w);
  assert.deepEqual(['Ward','Patient','Added','Handover','Patient Registry'].map(x=>cellOf(now,x)),['SW4 - 12','Now Test','27 Dec 2026 10:00, Example Nurse','On it now Show','Not in the registry 👤 Add to registry']);
  assert.equal(cellOf(long,'Handover'),'On it now, 6 days Show');assert.equal(cellOf(long,'Patient Registry'),'No ID card to check 👤 Add to registry');
  assert.equal(cellOf(gone,'Handover'),'Taken off 27 Dec 2026 15:00, Second Nurse ➕ Add again');assert.equal(cellOf(gone,'Patient'),'Gone<i>');assert.equal(gone.querySelector('.hvt-text').textContent,'High output\n<b>two-piece</b>','the whole note, as it was typed');
  assert.equal(cellOf(moved,'Handover'),'Moved to their own record 20 Dec 2026 15:00, Second Nurse','nothing to add again');assert.equal(cellOf(moved,'Patient Registry'),'In the registry Open their record');
  assert.equal(w.document.querySelectorAll('i,b').length,0,'nothing typed becomes part of the page');
  assert.ok(!w.__queries.some(q=>q.table===T&&q.op==='delete'));await press(w,moved.querySelector('[data-hvt="record"]'));assert.deepEqual([...w.eval('calls').at(-1)],['record','p1']);
});

test('Temporary Patients: the search and the Show list',async t=>{
  const w=await setup(t,{patients:[patient('p1',{id_card:'7000001M'})],temps:[temp({id:'a',surname:'Żammit-Test',id_card:'9000001M',ward:'MW5'}),off({id:'b',surname:'Sample',first_name:'Maria',id_card:'7000001M',notes:'Lentell 100mm'}),off({id:'c',surname:'Other',removed_by_name:'Third Nurse'})]});
  await openPage(w);assert.deepEqual(search(w,'zammit'),['a']);assert.deepEqual(search(w,'test mw5'),['a']);assert.deepEqual(search(w,'09000001m'),['a'],'an ID card with a zero in front');assert.deepEqual(search(w,'maria LENTELL'),['b']);assert.deepEqual(search(w,'third'),['c']);
  assert.match(text($(w,'.hv-count')),/^1 of 3 · 1 on the Handover now$/);assert.deepEqual(search(w,'nobody'),[]);assert.match(text($(w,'#temporary-body')),/Nobody matches/);search(w,'');
  assert.deepEqual([await show(w,'on'),await show(w,'off'),await show(w,'out'),await show(w,'in'),await show(w,'all')],[['a'],['b','c'],['a','c'],['b'],['a','b','c']]);
  // a colleague's change is read again without losing what was searched for
  search(w,'other');db(w)[2].notes='Changed';await openPage(w);assert.deepEqual(kept(w).map(tr=>cellOf(tr,'Appliance + notes')),['Changed']);
});

test('Temporary Patients: Add again goes through the same window and its checks, as a new row',async t=>{
  const w=await setup(t,{patients:[patient('p1',{surname:'Known',id_card:'7000001M'})],temps:[off({id:'before',surname:'Before',id_card:'9000001M',notes:'Two-piece'}),off({id:'today',surname:'Today',ward:'MW5',bed:'3',removed_at:'2026-12-28T06:00:00Z'})]});
  await openPage(w);await press(w,'tr[data-temp-id="before"] [data-hvt="again"]');assert.ok($(w,'#page-handover').classList.contains('active'),'on the Handover, where the row will be');
  assert.equal(text($(w,'#mb h2')),'Temporary patient');assert.ok($(w,'.hvt-banner'));assert.deepEqual(['idcard','surname','first','ward','bed','notes'].map(f=>$(w,'#hvt-'+f).value),['9000001M','Before','Test','','','Two-piece'],'where they were days ago is not taken over');
  await press(w,'#hvt-save');assert.equal(message(w),'Choose the ward.');fill(w,{ward:'SW1'});await press(w,'#hvt-save');assert.equal(isOpen(w),false);assert.deepEqual(rowNames(w),['temp:Before']);
  assert.deepEqual(db(w).map(r=>[r.surname,!!r.removed_at]),[['Before',true],['Today',true],['Before',false]],'the earlier stay is kept as it was');
  await openPage(w);await press(w,'tr[data-temp-id="today"] [data-hvt="again"]');assert.deepEqual(['ward','bed'].map(f=>$(w,'#hvt-'+f).value),['MW5','3'],'taken off by mistake today: everything is there');
  fill(w,{idcard:'7000001M'});await press(w,'#hvt-save');assert.match(message(w),/This ID card is in the registry: Alex Known/);w.answer=true;await press(w,'#mb [data-hvt="cancel"]');
  // Show: the Handover at their row
  await openPage(w);const id=db(w)[2].id;await press(w,`tr[data-temp-id="${id}"] [data-hvt="show"]`);assert.ok($(w,'#page-handover').classList.contains('active')&&$(w,`#hv-table tr[data-temp-id="${id}"]`).classList.contains('hv-temp-new'));
});

test('Temporary Patients: somebody no longer on the ward is added to the registry without an inpatient visit, and is known there afterwards',async t=>{
  const w=await setup(t,{temps:[off({id:'a',surname:'Mistyped',notes:'Sore <b>skin</b>'})]});await openPage(w);await press(w,'tr[data-temp-id="a"] [data-hvt="register"]');
  assert.equal($(w,'#ap-surname').value,'Mistyped');assert.match(text($(w,'#ap-temp')),/^Adding to the Patient Registry , from Temporary Patients\. Their note there: Sore <b>skin<\/b> Back to Temporary Patients$/);
  db(w,'patients').push(patient('made',{surname:'Correct',id_card:'5000001M'}));const before=w.eval('calls').length;await w.HandoverTemporary.registered('made',{surname:'Correct',first_name:'Alex',id_card:'5000001M'});
  assert.equal(w.eval('calls').length,before,'no visit is opened');assert.equal(db(w,'patients')[0].inpatient_nurse_notes,null);assert.deepEqual([db(w)[0].surname,db(w)[0].id_card,db(w)[0].removed_reason],['Correct','5000001M','taken_off']);
  await press(w,'#ap-temp [data-hvt="list"]');assert.equal(cellOf(kept(w)[0],'Patient Registry'),'In the registry Open their record');
  // in the registry already, under this ID card
  const known=await setup(t,{patients:[patient('p1',{surname:'Known',id_card:'7000001M'})],temps:[off({id:'a',id_card:'7000001M'})]});
  known.__FAIL={patients:1};await openPage(known);await press(known,'tr[data-temp-id="a"] [data-hvt="register"]');assert.match(text($(known,'#mb')),/Already in the registry This ID card belongs to Alex Known \. Nothing needs to be added\./);
});

test('Temporary Patients: empty, before the SQL was run, and when something cannot be read, it says so',async t=>{
  const none=await setup(t);await openPage(none);assert.match(text($(none,'#temporary-body')),/No temporary patients yet .*also after they are taken off/);assert.ok($(none,'#temporary-toolbar').hidden);
  const before=await setup(t,{missing:true});await openPage(before);assert.match(text($(before,'#temporary-body')),/not switched on yet\. Run sql\/add-handover-temporary-patients\.sql once in Supabase, then press Refresh\./);
  const w=await setup(t,{temps:[temp({id:'a',id_card:'9000001M'})],patients:[patient('p1')]});w.__FAIL={[T]:1};await openPage(w);assert.match(text($(w,'#temporary-body')),/could not be loaded\. Nothing is lost: press Refresh to try again\. Simulated network failure/);assert.equal(kept(w).length,0);
  w.__FAIL={patients:1};await openPage(w);assert.equal(cellOf(kept(w)[0],'Patient Registry'),'Could not be checked 👤 Add to registry','never said to be missing from a registry that was not read');
  w.__authEmit('SIGNED_OUT',null);await press(w,'tr[data-temp-id="a"] [data-hvt="register"]');assert.equal($(w,'#ap-temp'),null,'nothing about them stays in memory after signing out');
});

test('index.html and Stoma Roster 2027: Temporary Patients is a page of its own beside the Handover, with live updates',()=>{
  const group=html.slice(html.indexOf("{key:'handover'"),html.indexOf("{key:'ordering'"));assert.deepEqual([...group.matchAll(/label:'([^']+)'/g)].map(m=>m[1]),['Handover','Handover','Postop Discharges','Temporary Patients','Archived Handover']);
  assert.match(read('assets/workspace-2027/app.js'),/\['postop','Postop Discharges'\],\['temporary','Temporary Patients'\],\['snapshots','Archived Handover'\]/);
  const page=between('<div class="page" id="page-temporary">','<div class="page" id="page-snapshots">');for(const id of ['temporary-toolbar','temporary-search','temporary-show','temporary-body'])assert.ok(page.includes('id="'+id+'"'),id);
  assert.deepEqual([...page.matchAll(/HandoverTemporary\.(\w+)\(/g)].map(m=>m[1]).sort(),['addNew','draw','draw','page']);assert.match(html,/\.pd-toolbar\[hidden\]\{display:none;\}/);
  assert.match(html,/if\(name==='temporary'&&window\.HandoverTemporary\)HandoverTemporary\.page\(\);/);assert.match(html,new RegExp("\\n    temporary:new Set\\(\\['"+T+"'\\]\\)"));
});

test('index.html: the button on the Handover page, the row in ward order, live updates, and the print',()=>{
  assert.match(html,/id="hv-temp-add" onclick="window\.HandoverTemporary&&HandoverTemporary\.open\(\)"[^>]*>➕ Temporary patient<\/button>/);
  const live=html.slice(html.indexOf('const CLINIC_REALTIME_TABLES='),html.indexOf(']);',html.indexOf('const CLINIC_REALTIME_TABLES=')));assert.ok(live.includes("'"+T+"'"));assert.match(html,new RegExp("\\n    handover:new Set\\(\\[[^\\]]*'"+T+"'"));
  const reminders=html.match(/const CLINIC_REMINDER_TABLES=[^;]*;/)[0];assert.ok(!reminders.includes(T),'no bell reminder is read again for them');
  for(const f of ['sql/enable-clinic-realtime.sql','sql/add-audit-restore.sql'])assert.ok(read(f).includes("'"+T+"'"),f);
  const load=source('loadHandover');assert.match(load,/rows\.concat\(temporary\)\.sort\(handoverByWard\)/);assert.match(load,/printPatients=\[\.\.\.awaiting,\.\.\.revDue,\.\.\.surgDue,\.\.\.onWard\]/);
  // nothing else in the app reads the table: not the registry, a search, a count or a report
  const others=fs.readdirSync(path.join(__dirname,'../../assets')).filter(f=>/\.js$/.test(f)&&f!=='handover-temporary.js');others.forEach(f=>assert.ok(!read('assets/'+f).includes(T),f));
});
