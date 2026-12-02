import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch({headless:true});
try {
 const page=await browser.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<main id="host"></main><div id="mb"></div>');
 await page.evaluate(()=>{
 window.TODAY='2026-12-01';
 window.clrState={patient:{id:'synthetic',first_name:'Demo',surname:'Patient'},rows:[],appts:[],encounters:[]};
 window.patientStomaList=()=>[];
 window.ClinicalHistory={entries:()=>[
 {id:'1',category:'surgery',entry_date:'2026-01-01',title:'Small bowel resection'},
 {id:'2',category:'consult',entry_date:'2026-02-01',title:'Re-laparotomy',result:'§ Indications\nAnastomotic leak\n§ Operation findings\nPeritonitis'},
 {id:'3',category:'consult',entry_date:'2026-03-01',title:'Radiotherapy planned',result:'Routine oncology review'}
 ]};
 });
 await page.addScriptTag({path:'assets/holistic-summary.js'});
 await page.evaluate(()=>window.HolisticSummary.mount(document.querySelector('#host'),window.clrState.patient));
 const rationale=await page.locator('.hs-block').filter({has:page.getByRole('heading',{name:'Clinical rationale — the story so far',exact:true})}).first().innerText();
 assert.match(rationale,/Small bowel resection/);
 assert.match(rationale,/Anastomotic leak/);
 assert.match(rationale,/Peritonitis/);
 assert.match(rationale,/Treatment delivery, timing and any relationship to complications require confirmation/);
 assert.doesNotMatch(rationale,/underwent Radiotherapy planned/);
 assert.equal(await page.getByText('Current stoma status',{exact:true}).count(),1);
 const details=page.locator('details').filter({has:page.locator('summary').getByText('Clinical intelligence & supporting evidence',{exact:true})}).first();
 await details.locator('summary').first().click();
 assert.equal(await details.evaluate(e=>e.open),true);
 assert.deepEqual(errors,[]);
 console.log('Synthetic browser integration checks passed');
} finally {await browser.close();}
