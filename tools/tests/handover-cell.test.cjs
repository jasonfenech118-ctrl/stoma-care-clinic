// The Handover keeps its editable appliance cell for every nurse; the Encounter
// button sits beside it rather than replacing it. Complications and the rod are
// recorded in the Encounter, so the row has no Complications button: open
// complications show as a read-only line.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const {fistulaHelpers}=require('./fistula-helpers.cjs');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const fn=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>=0,name);return html.slice(i,html.indexOf('\n}',i)+2);};
function row(encounterUser,done=false,stubs={}){
  const dom=new JSDOM('<table><tbody id="t"></tbody></table>');
  const c=vm.createContext({isEncounterUser:()=>encounterUser,hvEncounteredToday:new Set(done?['p1']:[]),TODAY:'2026-10-01',
    JasonEncounters:{handoverCell:()=>'<span class="replaced-cell"></span>'},window:{},
    htmlSafe:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),jsSafe:v=>String(v??''),
    parseComplications:()=>[],hvIsInfectionNote:()=>false,wardBlockStyle:()=>'',wardBlockTitle:()=>'',wardName:w=>String(w||'').trim(),wardHospitalLabel:()=>'',
    patientRodApplies:()=>false,handoverRodPrintCarrier:()=>'',flangeDueChipHTML:()=>'',handoverDocButtonHTML:()=>'',
    handoverComplicationLine:()=>'',stripHandoverFlangeDue:v=>v,
    handoverSitingBadgeHTML:()=>'',dischargeLettersBtnHTML:()=>'',isBaggingPatient:()=>false,...stubs});
  c.window.JasonEncounters=c.JasonEncounters;
  vm.runInContext(fistulaHelpers,c);
  vm.runInContext(fn('pickPostopDischargePatch'),c);
  vm.runInContext(fn('handoverIdCellHTML'),c);
  vm.runInContext(fn('hvNoteInput'),c);
  vm.runInContext(fn('handoverRowHTML'),c);
  dom.window.document.getElementById('t').innerHTML=c.handoverRowHTML({id:'p1',inpatient_ward:'SW4',inpatient_bed:'3',id_card:'1M',surname:'Ciantar',first_name:'Saviour',inpatient_notes:'Little Ones',inpatient_nurse_notes:'Skin intact'},'');
  return dom.window.document.querySelector('td.hv-appl-cell');
}

test('every nurse can still set the appliance and write notes on the handover, with Encounter beside them and no Complications button',()=>{
  const cell=row(true,true);
  assert.equal(cell.querySelector('.replaced-cell'),null,'the cell is not replaced by a read-only encounter summary');
  assert.match(cell.querySelector('button.hv-appl').getAttribute('onclick'),/openHandoverAppliance\('p1'\)/);
  assert.equal(cell.querySelector('textarea.hv-note').value,'Skin intact');
  assert.equal(cell.querySelector('.hv-cmp-btn'),null,'no Complications button: complications are recorded in the Encounter');
  assert.doesNotMatch(cell.innerHTML,/openComplicationsManager|openComplicationPicker/);
  const enc=cell.querySelector('.hv-enc-btn');assert.match(enc.textContent,/Encounter ✓/);assert.ok(cell.classList.contains('hv-encountered'));
});

test('no Encounter button when nobody is signed in for encounters',()=>{
  const cell=row(false);assert.ok(cell.querySelector('button.hv-appl'));assert.equal(cell.querySelector('.hv-enc-btn'),null);
});

test('open complications from the Encounter show on the row as a read-only line',()=>{
  const cell=row(true,false,{handoverComplicationLine:()=>'Retraction (worsening) · Peristomal irritant dermatitis'});
  const line=cell.querySelector('.hv-cmp-line');
  assert.ok(line,'the open-complications line is shown');
  assert.match(line.textContent,/Retraction \(worsening\) · Peristomal irritant dermatitis/);
  assert.equal(line.getAttribute('onclick'),null);assert.equal(line.closest('button'),null,'information only');
  assert.match(line.getAttribute('title'),/Encounter/);
  assert.equal(row(true,false).querySelector('.hv-cmp-line'),null,'no line without an open complication');
});

test('when the notes file has not arrived yet the row keeps a place for "Not seen today", with the patient it belongs to',()=>{
  const place=done=>row(true,done).querySelector('.hv-enc-acts .hv-notseen-slot');
  assert.deepEqual([{...place(false).dataset},place(false).textContent],[{pid:'p1',name:'Saviour Ciantar'},'']);
  assert.equal(place(true).dataset.done,'1','a saved review is remembered');
  assert.equal(row(false).querySelector('.hv-notseen-slot'),null);
});
