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
 await page.addScriptTag({path:'assets/holistic-summary-next.js'});await page.evaluate(()=>{window.HolisticSummary=window.HolisticSummaryNext;});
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
 await page.evaluate(()=>{
 window.patientStomaList=()=>[
 {uid:'a',slot:1,number:1,type:'End colostomy',present:true,formed_date:'2026-01-01'},
 {uid:'b',slot:2,number:2,type:'Urostomy',present:true,formed_date:'2026-01-01'},
 {uid:'c',slot:3,number:3,type:'Loop ileostomy',present:false,formed_date:'2026-02-01',reversal_date:'2026-06-01'},
 {uid:'d',slot:4,number:4,type:'End ileostomy',present:false,formed_date:'2026-02-01',superseded_date:'2026-07-01'},
 {uid:'e',slot:5,number:5,type:'End ileostomy',kind:'refashion',present:true,formed_date:'2026-07-01'}
 ];
 window.stomaApplianceHistory=()=>new Map([['a',[{appliances:['Synthetic pouch A'],accessories:[],date:'2026-11-01'}]],['b',[{appliances:['Synthetic pouch B'],accessories:[],date:'2026-11-02'}]]]);
 window.HolisticSummary.render();
 });
 assert.equal(await page.locator('.hs-stoma.is-present').count(),3);
 assert.equal(await page.locator('.hs-stoma.is-closed').count(),2);
 assert.match(await page.locator('.hs-stoma.is-present').nth(0).innerText(),/Synthetic pouch A/);
 assert.doesNotMatch(await page.locator('.hs-stoma.is-present').nth(0).innerText(),/Synthetic pouch B/);
 assert.match(await page.locator('.hs-stoma.is-present').nth(1).innerText(),/Synthetic pouch B/);
 assert.match(await page.locator('.hs-stoma.is-present').nth(2).innerText(),/Refashioned/);
 assert.equal(await page.locator('.hs-stoma.is-closed:visible').count(),0);
 await page.getByText('Historical stomas',{exact:true}).click();
 assert.equal(await page.locator('.hs-stoma.is-closed:visible').count(),2);
 await page.evaluate(()=>{
 window.patientStomaList=()=>[];
 window.ClinicalHistory.entries=()=>[
 {id:'a',category:'surgery',entry_date:'2026-04-01',title:'Pelvic exenteration'},
 {id:'b',category:'consult',entry_date:'2026-05-01',title:'Chemotherapy declined',result:'Oncology review'},
 {id:'c',category:'consult',entry_date:'2026-06-01',title:'Small bowel resection',result:'§ Indications\nEnterocutaneous fistula'},
 {id:'d',category:'consult',entry_date:'2026-06-08',title:'Re-laparotomy',result:'§ Indications\nAnastomotic leak'},
 {id:'e',category:'surgery',entry_date:'2027-01-01',title:'Future operation'}
 ];
 window.HolisticSummary.render();
 });
 const clinical=await page.locator('.hs-block').filter({has:page.getByRole('heading',{name:'Clinical rationale — the story so far',exact:true})}).first().innerText();
 assert.ok(clinical.indexOf('Pelvic exenteration')<clinical.indexOf('Small bowel resection'));
 assert.ok(clinical.indexOf('Small bowel resection')<clinical.indexOf('Re-laparotomy'));
 assert.match(clinical,/Enterocutaneous fistula/);
 assert.match(clinical,/Anastomotic leak/);
 assert.doesNotMatch(clinical,/Future operation|underwent Chemotherapy declined/);
 assert.match(clinical,/Treatment delivery, timing and any relationship to complications require confirmation/);
 await page.evaluate(()=>{
 window.patientStomaList=()=>[{uid:'a',slot:1,number:1,type:'End ileostomy',present:true,formed_date:'2026-01-01'}];
 window.stomaApplianceHistory=()=>new Map([['a',[{date:'2026-11-10',appliances:['New pouch'],accessories:[],added:['New pouch'],stopped:['Old pouch']}]]]);
 window.VisitStomaReview={rowsOf:x=>x};
 window.clrState.appts=[
 {id:'baseline',status:'attended',appt_date:'2026-11-08',stoma_assessment:[{uid:'a',skin:{status:'Not healthy'}}]},
 {id:'unlinked',status:'attended',appt_date:'2026-11-11',stoma_assessment:[{type:'a',skin:{status:'Not healthy'}}]},
 {id:'followup',status:'attended',appt_date:'2026-11-12',stoma_assessment:[{uid:'a',skin:{status:'Healthy'}}]}
 ];
 window.HolisticSummary.render();
 });
 const nursing=page.locator('details').filter({has:page.locator('summary').getByText('Nursing interventions & observed outcomes',{exact:true})}).last();
 const nursingText=await nursing.textContent();
 assert.match(nursingText,/08\/11\/2026 not healthy/);
 assert.match(nursingText,/12\/11\/2026 healthy/);
 assert.doesNotMatch(nursingText,/11\/11\/2026 not healthy/);
 await page.evaluate(()=>{
 window.patientStomaList=()=>[];
 window.clrState.appts=[];
 window.stomaApplianceHistory=()=>new Map();
 const lab=(id,date,result,unit)=>({id,category:'lab',entry_date:date,title:'CRP',result,lab_unit:unit});
 window.ClinicalHistory.entries=()=>[
 {id:'op',category:'surgery',entry_date:'2026-11-10',title:'Small bowel resection'},
 lab('pre','2026-11-08','20','mg/L'),
 lab('qualified','2026-11-09','<5','mg/L'),
 lab('same','2026-11-10','999','mg/L'),
 lab('wrongunit','2026-11-11','3','mg/dL'),
 lab('missing','2026-11-11','888',''),
 lab('post','2026-11-12','50','mg/L'),
 lab('future','2027-01-01','777','mg/L')
 ];
 window.HolisticSummary.render();
 });
 const biochemical=page.locator('details').filter({has:page.locator('summary').getByText('Biochemical changes around clinical events',{exact:true})}).last();
 const bioText=await biochemical.textContent();
 assert.match(bioText,/20 mg\/L/);
 assert.match(bioText,/50 mg\/L/);
 assert.match(bioText,/change \+30 mg\/L/);
 assert.doesNotMatch(bioText,/999|888|777|<5|3 mg\/dL/);
 await page.route('https://synthetic.invalid/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<main id="host"></main><div id="mb"></div>'}));
 await page.goto('https://synthetic.invalid/');
 await page.evaluate(()=>{
 window.TODAY='2026-12-01';
 window.clrState={patient:{id:'print-demo',first_name:'Synthetic',surname:'Patient'},rows:[],appts:[],encounters:[]};
 window.patientStomaList=()=>[];
 window.ClinicalHistory={entries:()=>[{id:'op',category:'consult',entry_date:'2026-11-10',title:'Re-laparotomy',result:'§ Indications\nAnastomotic leak'}]};
 });
 await page.addScriptTag({path:'assets/holistic-summary-next.js'});await page.evaluate(()=>{window.HolisticSummary=window.HolisticSummaryNext;});
 await page.evaluate(()=>window.HolisticSummary.mount(document.querySelector('#host'),window.clrState.patient));
 await page.evaluate(()=>window.HolisticSummary.print());
 const preview=page.locator('#hs-pr-preview');
 assert.match(await preview.textContent(),/Clinical rationale/);
 assert.match(await preview.textContent(),/Anastomotic leak/i);
 await page.locator('input[name="hs-pr-kind"][value="referral"]').check();
 await page.locator('#hs-pr-to').fill('Synthetic dietitian');
 await page.locator('#hs-pr-why').fill('Synthetic referral reason');
 assert.match(await preview.textContent(),/Synthetic dietitian/);
 assert.match(await preview.textContent(),/Synthetic referral reason/);
 assert.match(await preview.textContent(),/Anastomotic leak/i);
 await page.locator('#hs-pr-story').uncheck();
 assert.equal(await preview.getByRole('heading',{name:'Clinical rationale',exact:true}).count(),0);
 await page.locator('#hs-pr-story').check();
 await page.evaluate(()=>{
 Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.copiedLetter=t;}}});
 window.openMailtoLink=url=>{window.draftUrl=url;};
 });
 await page.evaluate(()=>window.HolisticSummary._prCopy());
 assert.match(await page.evaluate(()=>window.copiedLetter),/Anastomotic leak/i);
 await page.evaluate(()=>window.HolisticSummary._prEmail());
 const draft=await page.evaluate(()=>window.draftUrl);
 assert.match(decodeURIComponent(draft),/Stoma care referral/);
 assert.match(decodeURIComponent(draft),/Synthetic dietitian/);
 const popupPromise=page.waitForEvent('popup');
 await page.evaluate(()=>window.HolisticSummary._prPrint());
 const popup=await popupPromise;
 assert.match(await popup.locator('body').innerText(),/Anastomotic leak/i);
 await popup.close();
 await page.evaluate(()=>{
 window.clrState.patient={id:'second-demo',first_name:'Second',surname:'Synthetic'};
 window.HolisticSummary.mount(document.querySelector('#host'),{id:'third-demo'});
 });
 assert.match(await page.locator('#host').innerText(),/summary unavailable/i);
 assert.doesNotMatch(await page.locator('#host').innerText(),/Anastomotic leak/);
 assert.equal(await page.locator('#hs-pr-preview').count(),0);
 await page.evaluate(()=>{
 window.clrState.patient={id:'third-demo',first_name:'Third',surname:'Synthetic'};
 window.ClinicalHistory.entries=()=>[
 {id:'new-op',patient_id:'third-demo',category:'surgery',entry_date:'2026-11-20',title:'End colostomy formation'},
 {id:'foreign-op',patient_id:'print-demo',category:'surgery',entry_date:'2026-11-21',title:'Foreign operation sentinel'}];
 window.clrState.rows=[{id:'foreign-row',patient_id:'print-demo',kind:'admission',title:'Foreign admission sentinel',record_date:'2026-11-22'}];
 window.clrState.appts=[{id:'foreign-appt',patient_id:'print-demo',appt_date:'2026-11-23',status:'attended',notes:'Foreign appointment sentinel'}];
 document.dispatchEvent(new Event('clinical-history:changed'));
 });
 await page.getByText('End colostomy formation',{exact:false}).first().waitFor();
 assert.doesNotMatch(await page.locator('#host').innerText(),/Anastomotic leak/);
 await page.evaluate(()=>window.HolisticSummary.print());
 assert.doesNotMatch(await page.locator('#hs-pr-preview').innerText(),/Synthetic dietitian|Anastomotic leak/);
 assert.match(await page.locator('#hs-pr-preview').innerText(),/Third Synthetic/);
 assert.doesNotMatch(await page.locator('#host').textContent(),/Foreign (operation|admission|appointment) sentinel/);
 assert.doesNotMatch(await page.locator('#hs-pr-preview').textContent(),/Foreign (operation|admission|appointment) sentinel/);
 await page.evaluate(()=>{
 window.revealedSources=[];
 window.ClinicalHistory.reveal=id=>{window.revealedSources.push(id);return true;};
 window.HolisticSummary.openSource('ch:new-op');
 window.HolisticSummary.openSource('ch:op');
 window.HolisticSummary.openSource('ch:foreign-op');
 window.clrState.patient={id:'different-patient'};
 window.HolisticSummary.openSource('ch:new-op');
 });
 assert.deepEqual(await page.evaluate(()=>window.revealedSources),['new-op']);
 assert.deepEqual(errors,[]);
 console.log('Synthetic browser integration checks passed');
} finally {await browser.close();}
