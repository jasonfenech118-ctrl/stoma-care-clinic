// Full-application check of the Holistic Summary inside index.html (real
// modules: Hospital records, stoma list, appliances, letters), with a
// synthetic Supabase stand-in. Includes patient switching confidentiality.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import openSharedPages from '../tests/open-shared-pages.cjs';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const PORT=Number(process.env.HS_TEST_PORT||8792),BASE='http://127.0.0.1:'+PORT;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
const browser=await chromium.launch();
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};const eq0=(v,m)=>{assert.equal(v,0,m);n++;};
const JASON_ID='dd084e24-e851-4243-883d-f6404299585c';
const D=k=>{const d=new Date();d.setDate(d.getDate()+k);return d.toISOString().slice(0,10);};
const db={patients:[
  {id:'pa',first_name:'Test',surname:'Alpha',id_card:'9100001T',sex:'Female',date_of_birth:'1950-01-01',stoma_type:'End Colostomy',stoma_location:'LIF',surgery_date:D(-300),procedure_performed:"Hartmann's procedure",consultant:'Mr Test',followup_status:'active',
    extra_stomas:[{uid:'u2',type:'Loop Ileostomy',location:'RIF',formed_date:D(-20)},{uid:'u3',type:'Mucus Fistula',location:'Midline',formed_date:D(-300),reversal_date:D(-200)}],
    complications:JSON.stringify([{text:'Anastomotic leak',date:D(-12),status:'open'}])},
  {id:'pb',first_name:'Test',surname:'Beta',id_card:'9100002T',sex:'Male',date_of_birth:'1960-01-01',stoma_type:'Urostomy',stoma_location:'RIF',surgery_date:D(-100),procedure_performed:'Cystectomy and ileal conduit',consultant:'Ms Test',followup_status:'active'}],
  patient_history_entries:[
    {id:'a1',patient_id:'pa',category:'consult',entry_date:D(-300),title:"Hartmann's procedure",result:'§ Indications\nPerforated diverticulitis\n§ Operation findings\nFaecal peritonitis\n§ Procedure\nSigmoid colectomy. End colostomy fashioned in LIF.'},
    {id:'a2',patient_id:'pa',category:'consult',entry_date:D(-20),title:'Anterior resection',result:'§ Indications\nRectal tumour\n§ Procedure\nDefunctioning loop ileostomy fashioned in RIF.'},
    {id:'a3',patient_id:'pa',category:'doc_icm',entry_date:D(-60),title:'Oncology',result:'Completed long-course chemoradiotherapy.'},
    {id:'a4',patient_id:'pa',category:'surgery',entry_date:D(-500),title:'Open inguinal hernia repair',source:'Ms Other'},
    {id:'b1',patient_id:'pb',category:'consult',entry_date:D(-100),title:'Cystectomy',result:'§ Indications\nBladder tumour\n§ Procedure\nIleal conduit fashioned in RIF.'}],
  staff:[],clinical_records:[],appointments:[],audit_log:[],localities:[],firms:[],complication_types:[],leave_records:[],roster:[],public_holidays:[],
  // On a Saturday the weekly stores order opens by itself until it is sent, and would cover the patient: it is sent.
  clinic_orders:[{week_ending:D(0),status:'sent'}]};
try{
  for(const [W,H] of [[1300,900],[390,844]]){
    const ctx=await browser.newContext({viewport:{width:W,height:H}});await openSharedPages(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'research/app-stub.js'),contentType:'text/javascript'});return r.abort();});
    // The new Holistic summary is being tested behind the Stoma Roster 2027
    // button: Jason's account, with 2027 chosen (testing mode), on ?stay=1.
    await ctx.addInitScript(([d,id])=>{window.__DB=JSON.parse(JSON.stringify(d));window.__AUTH={user:{id,email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}}};
      try{localStorage.setItem('sr2027-pref:'+id,JSON.stringify({version:'2027',at:Date.now()}));}catch(e){}},[db,JASON_ID]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
    ok(await page.isVisible('#sr-testing-banner'),W+' testing strip shown in testing mode');
    await page.evaluate(()=>openPatientRecord('pa'));await page.waitForTimeout(2500);
    await page.evaluate(()=>{const d=document.getElementById('psm-holistic').closest('details');d.open=true;HolisticSummary.render();});
    await page.waitForSelector('.hs-rationale');
    const r=await page.locator('.hs-rationale').innerText();
    ok(/the patient underwent Hartmann's procedure.*perforated diverticulitis \(documented\)/i.test(r),W+' index operation with its documented indication');
    ok(/^.*Background: earlier surgery: Open inguinal hernia repair/m.test(r),W+' earlier unrelated surgery in the background');
    ok(/Anterior resection.*rectal tumour \(documented\)/i.test(r),W+' second operation with its documented indication');
    ok(/Anastomotic leak recorded \d+ days after/.test(r)&&/\(temporal association only\)/.test(r),W+' complication as temporal association');
    ok(/radiotherapy \(completed\)/.test(r),W+' oncology mention');
    ok(/Currently 2 stomas/.test(r),W+' two present stomas');
    ok(await page.locator('.hs-stoma.is-present').count()===2,W+' two present stoma blocks');
    await page.locator('summary',{hasText:'Historical stomas'}).click();
    ok(/mucus fistula/i.test(await page.locator('.hs-stoma.is-closed').first().innerText()),W+' closed stoma under Historical stomas');
    const rel=page.locator('details.hs-block').filter({has:page.locator(':scope > summary',{hasText:'Related operations'})});
    if(await rel.count()){await rel.locator(':scope > summary').click();ok(/inguinal hernia repair/i.test(await rel.innerText()),W+' related operation');}
    await page.locator('.hs-stoma.is-present h4 .hs-link').first().click();await page.waitForTimeout(600);
    ok(/Stoma/.test(await page.locator('#mb .sm-gold-title').innerText()),W+' stoma title opens the stoma window');
    await page.evaluate(()=>{modalCloseGuard=null;closeModal();});
    ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),W+' no sideways scroll');
    // Switching to another patient leaves nothing of the first.
    await page.evaluate(()=>openPatientRecord('pb'));await page.waitForTimeout(2500);
    await page.evaluate(()=>{const d=document.getElementById('psm-holistic').closest('details');d.open=true;HolisticSummary.render();});
    await page.waitForSelector('.hs-rationale');
    const r2=await page.locator('#psm-holistic').innerText();
    ok(/Cystectomy/.test(r2)&&/bladder tumour/i.test(r2),W+' second patient story');
    ok(!/Hartmann|Rectal tumour|Anastomotic leak|Mucus Fistula|chemoradiotherapy/i.test(r2),W+' nothing of the first patient');
    await page.evaluate(()=>HolisticSummary.print());await page.waitForSelector('#hs-pr-preview');
    const pv=await page.locator('#hs-pr-preview').innerText();
    ok(/Test Beta/.test(pv)&&!/Test Alpha|Hartmann/.test(pv),W+' letter only for the open patient');
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],W+' page errors');
    await ctx.close();
  }
  // Until the launch, everyone else — and Jason after "Return to the current version" — keeps the current summary.
  for(const who of [{id:'00000000-0000-4000-8000-0000000000aa',pref:null},{id:JASON_ID,pref:'current'}]){
    const ctx=await browser.newContext({viewport:{width:1300,height:900}});await openSharedPages(ctx);
    await ctx.clock.setFixedTime(new Date('2026-12-20T10:00:00Z'));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'research/app-stub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([d,w])=>{window.__DB=JSON.parse(JSON.stringify(d));window.__AUTH={user:{id:w.id,email:'someone@example.test',user_metadata:{full_name:'Test Nurse'}}};
      if(w.pref)try{localStorage.setItem('sr2027-pref:'+w.id,JSON.stringify({version:w.pref,at:Date.now()}));}catch(e){}},[db,who]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
    await page.evaluate(()=>openPatientRecord('pa'));await page.waitForTimeout(2500);
    await page.evaluate(()=>{const d=document.getElementById('psm-holistic').closest('details');d.open=true;HolisticSummary.render();});
    await page.waitForSelector('#psm-holistic .hs-block');
    ok(await page.evaluate(()=>window.HolisticSummary!==window.HolisticSummaryNext),(who.pref||'nurse')+': the current summary module');
    eq0(await page.$$eval('#psm-holistic .hs-evb',x=>x.length),(who.pref||'nurse')+': no evidence labels of the new summary');
    ok(await page.isHidden('#sr-testing-banner'),(who.pref||'nurse')+': no testing strip');
    ok(await page.isHidden('#research-btn'),(who.pref||'nurse')+': no research button');
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    await ctx.close();
  }
  console.log('Full-application holistic checks passed ('+n+' assertions)');
}finally{await browser.close();server.kill();}
