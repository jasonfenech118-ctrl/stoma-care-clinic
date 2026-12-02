// Release 1 — Holistic Summary: clinical rationale with evidence classes,
// oncology history, current situation, multiple stomas, copy / letter
// consistency, refresh and mobile layout. Synthetic records only.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
let passed=0;const ok=(cond,msg)=>{assert.ok(cond,msg);passed++;};
try{
  const page=await browser.newPage({viewport:{width:1280,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://synthetic.invalid/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html lang="en"><body><main><details open><summary>Holistic summary</summary><div id="host"></div></details></main><div id="mb"></div></body></html>'}));
  await page.goto('https://synthetic.invalid/');
  await page.evaluate(()=>{
    window.TODAY='2026-12-01';
    const lab=(id,date,title,result,unit,flag)=>({id,category:'lab',entry_date:date,title,result,lab_unit:unit,lab_flag:flag||''});
    window.clrState={patient:{id:'syn-1',first_name:'Synthetic',surname:'Person',sex:'Female',is_inpatient:true,inpatient_ward:'Ward S1',inpatient_since:'2026-11-20',
      complications:JSON.stringify([{text:'Anastomotic leak',date:'2026-11-18',status:'open'},{text:'Wound infection',date:'2026-11-25',status:'open'}])},rows:[],appts:[],encounters:[]};
    window.parseComplications=p=>JSON.parse(p.complications||'[]').map(x=>({events:[],stoma:'',stoma_uid:'',note:'',resolved_date:'',...x}));
    window.patientStomaList=()=>[
      {uid:'s1',slot:'base',number:1,type:'End Colostomy',location:'LIF',present:true,formed_date:'2026-03-10'},
      {uid:'s2',slot:'later:s2',number:2,type:'Loop Ileostomy',location:'RIF',present:true,formed_date:'2026-11-10'},
      {uid:'s3',slot:'later:s3',number:3,type:'Mucus Fistula',location:'Midline',present:false,formed_date:'2026-03-10',reversal_date:'2026-06-01'}];
    window.stomaApplianceHistory=()=>new Map([['s1',[{date:'2026-11-01',appliances:['Synthetic closed bag'],accessories:['Synthetic seal']}]],['s2',[{date:'2026-11-12',appliances:['Synthetic drainable bag'],accessories:[]}]]]);
    window.ClinicalHistory={entries:()=>[
      {id:'case1',category:'case',entry_date:'2026-03-05',title:'Synthetic admission',result:'§ Dates\nAdmitted 05/03/2026 · Discharged 20/03/2026\n§ Past medical history\nType 2 diabetes\nHypertension'},
      {id:'op1',category:'consult',entry_date:'2026-03-10',title:"Hartmann's procedure",result:'§ Indications\nPerforated sigmoid diverticulitis\n§ Operation findings\nFaecal peritonitis'},
      {id:'onc1',category:'doc_icm',entry_date:'2026-05-01',title:'Oncology review',result:'Completed long-course chemoradiotherapy.\nPlanned adjuvant FOLFOX.'},
      {id:'onc2',category:'consult',entry_date:'2026-06-15',title:'Clinic',result:'Chemotherapy declined by the patient.'},
      {id:'onc3',category:'case',entry_date:'2026-07-01',title:'Other',result:'No previous chemotherapy before 2026.'},
      {id:'poyc1',category:'poyc',entry_date:'2026-10-01',title:'Capecitabine 500mg',result:''},
      {id:'op2',category:'consult',entry_date:'2026-11-10',title:'Anterior resection',result:'§ Indications\nRectal tumour\n§ Operation findings\nTumour at 10 cm'},
      {id:'op3',category:'consult',entry_date:'2026-11-26',title:'Re-laparotomy',result:'§ Indications\n?Anastomotic leak\n§ Operation findings\nSmall defect at anastomosis'},
      lab('crp1','2026-11-24','CRP','180','mg/L','H'),lab('crp0','2026-11-08','CRP','10','mg/L','')],
      reveal:id=>{(window.revealed=window.revealed||[]).push(id);return true;}};
  });
  await page.addScriptTag({path:'assets/holistic-summary-next.js'});await page.evaluate(()=>{window.HolisticSummary=window.HolisticSummaryNext;});
  await page.evaluate(()=>window.HolisticSummary.mount(document.querySelector('#host'),window.clrState.patient));
  const story=page.locator('.hs-rationale');
  const t=await story.innerText();
  // Two paragraphs (course, now) + the legend.
  ok(await story.locator('p.hs-story-p').count()===2,'two story paragraphs');
  ok(/In March 2026 \(10\/03\/2026\), the patient underwent Hartmann's procedure for Perforated sigmoid diverticulitis \(documented\), with formation of Stoma 1 \(End Colostomy, LIF\) and Stoma 3 \(Mucus Fistula, Midline\)/.test(t),'index operation with documented indication and the stomas formed: '+t.slice(0,260));
  ok(/3 months later, closure of Stoma 3 \(Mucus Fistula, Midline\)\./.test(t),'a stoma-only event is described, not "underwent"');
  ok(!/before \?Anastomotic leak/.test(t),'a suspicion is never used as an outcome');
  ok(/for \?Anastomotic leak \(clinical suspicion\)/.test(t),'a tentative indication is marked as suspicion');
  ok(/Anastomotic leak recorded 8 days after Anterior resection\.\s*\(temporal association only\)/.test(t),'complication after an operation is temporal only');
  ok(/possible contributing factor/.test(t),'recognised association shown as possible contributing factor');
  ok(/Treatment delivery, timing and any relationship to complications require confirmation/.test(t),'oncology caveat');
  ok(/Currently 2 stomas: End Colostomy \(LIF\).*Synthetic closed bag.*Loop Ileostomy \(RIF\).*Synthetic drainable bag/.test(t),'each present stoma with its own appliance');
  ok(!/Mucus Fistula/.test(t.split('Currently')[1]||''),'closed stoma not in the current situation');
  ok(/Inpatient on Ward S1 since 20\/11\/2026 \(day 12\)/.test(t),'inpatient day');
  ok(/Open problems: Anastomotic leak \(since 18\/11\/2026\); Wound infection/.test(t),'open problems');
  ok(/Recent flagged bloods: CRP 180 mg\/L \(H, 24\/11\/2026\)/.test(t),'flagged bloods');
  // Oncology: statuses, and only exposure counts.
  const section=name=>page.locator('details').filter({has:page.locator(':scope > summary',{hasText:name})});
  await section('Clinical intelligence & supporting evidence').locator(':scope > summary').click();
  const onc=section('Oncology treatment history');
  await onc.locator(':scope > summary').click();
  const ot=await onc.innerText();
  ok(/radiotherapy: completed/.test(ot),'chemoradiotherapy completed');
  ok(/chemotherapy: planned/.test(ot),'FOLFOX planned');
  ok(/chemotherapy: declined/.test(ot),'chemotherapy declined');
  ok(/chemotherapy: negated/.test(ot),'no previous chemotherapy = negated');
  ok(/chemotherapy: on the POYC medicines list/.test(ot),'POYC capecitabine');
  ok(/radiotherapy \(record of 01\/05\/2026, completed\) before Anastomotic leak/.test(ot),'completed radiotherapy before the leak is a possible association');
  ok(!/\(record of 01\/05\/2026, planned\)/.test(ot),'planned treatment is never an exposure');
  // Relationships grouped by class.
  const rel=section('Clinical relationships & evidence');
  await rel.locator(':scope > summary').click();
  const rt=await rel.innerText();
  ok(/Documented[\s\S]*Clinical suspicion[\s\S]*Possible contributing factor[\s\S]*Temporal association only/.test(rt),'all four classes, in order');
  ok(/Background \(Type 2 diabetes\) and Wound infection: diabetes is a recognised risk factor/.test(rt),'background risk factor association');
  // Every clause links to its source; the link opens that record only.
  const srcs=await story.locator('[data-src]').evaluateAll(els=>els.map(e=>e.dataset.src));
  ok(srcs.includes('ch:op1')&&srcs.includes('ch:op3')&&srcs.includes('ch:case1'),'story clauses link to their records');
  await story.locator('[data-src="ch:op3"]').first().click();
  ok(JSON.stringify(await page.evaluate(()=>window.revealed))==='["op3"]','clicking opens that record');
  // Copy and letter carry the same story and evidence labels.
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async x=>{window.copied=x;}}}));
  await page.evaluate(()=>window.HolisticSummary.copy());
  const copied=await page.evaluate(()=>window.copied);
  ok(/CLINICAL RATIONALE[\s\S]*Hartmann's procedure[\s\S]*\(documented\)[\s\S]*\(clinical suspicion\)/.test(copied),'copy has the story with evidence labels');
  await page.evaluate(()=>window.HolisticSummary.print());
  const pv=await page.locator('#hs-pr-preview').innerText();
  ok(/Clinical rationale[\s\S]*Hartmann's procedure[\s\S]*\(clinical suspicion\)[\s\S]*Currently 2 stomas/.test(pv),'letter has the same story');
  await page.evaluate(()=>{document.getElementById('mb').replaceChildren();});
  // Long histories stay concise: first operation + last three.
  await page.evaluate(()=>{const e=window.ClinicalHistory.entries();const more=[];for(let i=0;i<8;i++)more.push({id:'x'+i,category:'consult',entry_date:'2025-0'+(i+1)+'-10',title:'Synthetic operation '+i,result:'§ Indications\nSynthetic reason '+i});
    window.ClinicalHistory.entries=()=>e.concat(more);document.dispatchEvent(new Event('clinical-history:changed'));});
  await page.waitForTimeout(250);
  const t2=await story.innerText();
  ok(/Background: Type 2 diabetes; Hypertension; earlier surgery: Synthetic operation 5 \(June 2025\); Synthetic operation 6 \(July 2025\); Synthetic operation 7 \(August 2025\)\./.test(t2),'earlier unrelated surgery summarised in the background (three most recent)');
  ok(!/Synthetic operation [0-4]\b/.test(t2),'older operations left to the full timeline');
  ok(t2.split('\n').join(' ').length<2600,'story stays concise ('+t2.length+' chars)');
  // Auto refresh picks up a new record.
  await page.evaluate(()=>{const e=window.ClinicalHistory.entries();window.ClinicalHistory.entries=()=>e.concat([{id:'op9',category:'consult',entry_date:'2026-11-30',title:'Synthetic washout',result:'§ Indications\nSynthetic collection'}]);document.dispatchEvent(new Event('clinical-history:changed'));});
  await page.waitForTimeout(250);
  ok(/Synthetic washout/.test(await story.innerText()),'refreshes when records change');
  // Mobile.
  await page.setViewportSize({width:375,height:800});
  ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'no sideways scroll at 375 px');
  assert.deepEqual(errors,[]);
  console.log('Release 1 holistic checks passed ('+passed+' assertions)');
}finally{await browser.close();}
