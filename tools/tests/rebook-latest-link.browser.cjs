// Search Patient & Rebook: the "Latest:" line opens the Daily Clinic on that
// booking's date and highlights the booking. Synthetic data only.
// Run: node tools/tests/rebook-latest-link.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8808,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const iso=n=>{const x=new Date(Date.now()+n*864e5);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const TODAY=iso(0),LATER=iso(29);
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  try{
    const db=fixtures(TODAY);
    db.patients.push({id:'pl01',first_name:'Test',surname:'Latestlink',id_card:'9000901T',phone_number:'21000000',followup_status:'active',followup_owner:'Common',created_at:iso(-20)+'T10:00:00Z'});
    db.appointments=db.appointments||[];
    db.appointments.push({id:'al01',patient_id:'pl01',appt_date:iso(-30),appt_slot:'09:00',status:'attended',nurse_name:'Common'},
                         {id:'al02',patient_id:'pl01',appt_date:LATER,appt_slot:'09:00',status:'booked',nurse_name:'Common'});
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    await page.goto(BASE+'/index.html?stay=1#tab=appointments');
    await page.waitForFunction(()=>typeof searchPatientsForRebook==='function'&&document.getElementById('patient-rebook-search'),null,{timeout:20000});
    await page.evaluate(()=>{if(typeof initAppts==='function')initAppts();});
    await page.fill('#patient-rebook-search','9000901');
    await page.evaluate(()=>searchPatientsForRebook());
    const link=page.locator('#patient-rebook-results .patient-search-result',{hasText:'Latestlink'}).locator('.ps-latest-link');
    await link.waitFor({timeout:10000});
    assert.match(await link.textContent(),new RegExp(LATER),'latest is the newest booking');n++;
    await link.click();
    await page.waitForFunction(d=>document.getElementById('appt-date').value===d,LATER,{timeout:10000});n++;
    await page.waitForFunction(()=>document.querySelector('td[data-appt-id="al02"]'),null,{timeout:10000});
    assert.ok(await page.evaluate(()=>document.querySelector('td[data-appt-id="al02"]').classList.contains('appt-flash')),'booking highlighted');n++;
    assert.deepEqual(errors,[],'no page errors');n++;
    console.log('rebook-latest-link: '+n+' checks passed');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
