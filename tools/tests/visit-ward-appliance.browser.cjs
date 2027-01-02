// An appliance recorded only on the ward (an inpatient episode, with no stoma
// link — like older records) must show as the current appliance on Complete
// visit: in the header and as "Keep current appliance" on the Appliances step.
// Synthetic data only. Run: node tools/tests/visit-ward-appliance.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8804,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const d=new Date(),TODAY=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  try{
    const db=fixtures(TODAY);
    db.patients.push({id:'pw1',first_name:'Test',surname:'Wardonly',id_card:'9000091T',sex:'Male',date_of_birth:'1948-07-01',
      stoma_type:'End colostomy',stoma_location:'LIF',surgery_date:'2014-07-19',procedure_performed:'Test operation',followup_status:'active',
      is_inpatient:false,created_at:'2014-07-19T10:00:00Z'});
    db.clinical_records.push({id:'rw1',patient_id:'pw1',kind:'episode',record_date:'2025-12-20',is_current:false,discharge_date:'2025-12-30',
      appliances:JSON.stringify([{appliances:['Test Flange 57mm','Test Closed Bag 57mm'],accessories:['Test Belt'],changed_on:'2025-12-28'}])});
    db.appointments.push({id:'aw1',patient_id:'pw1',appt_date:TODAY,appt_slot:'09:30',assigned_to:null,bank_staff_id:null,status:'booked'});
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',dl=>dl.accept());
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>typeof openOutcomeFollowupModal==='function'&&document.querySelectorAll('#rt tbody tr').length>3,null,{timeout:20000});
    await page.evaluate(()=>openOutcomeFollowupModal('aw1'));
    await page.waitForFunction(()=>{const e=document.getElementById('es-summary-appliance');return e&&!['…',''].includes(e.textContent.trim());},null,{timeout:10000});
    assert.equal((await page.textContent('#es-summary-appliance')).trim(),'Test Flange 57mm, Test Closed Bag 57mm, Test Belt','header shows the ward appliance');n++;
    // Attendance → Clinical review → Appliances
    await page.evaluate(()=>{const s=document.getElementById('of-status');s.value='attended';s.dispatchEvent(new Event('change',{bubbles:true}));
      window.VisitStomaReview&&(VisitStomaReview.validate=()=>true);esGoStep(3);});
    await page.waitForSelector('input[name="es-appliance-choice"]',{timeout:10000});
    assert.match(await page.textContent('#es-pane-3'),/Test Flange 57mm, Test Closed Bag 57mm/,'Appliances step offers the ward appliance to keep');n++;
    assert.equal(await page.locator('input[name="es-appliance-choice"][value="unchanged"]').count(),1);n++;
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    console.log('Visit ward-appliance checks passed ('+n+' assertions)');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
