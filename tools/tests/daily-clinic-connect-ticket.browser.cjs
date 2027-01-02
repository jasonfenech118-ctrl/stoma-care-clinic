// Daily Clinic: a 💬 button opens the patient's open Stoma Care Connect ticket;
// none for a resolved ticket, none when the Connect table is missing. Synthetic data only.
// Run: node tools/tests/daily-clinic-connect-ticket.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8810,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const iso=n=>{const x=new Date(Date.now()+n*864e5);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const TODAY=iso(0),DAY=iso(29),EP='30000000-0000-4000-8000-000000000001';
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  async function open(withTable){
    const db=fixtures(TODAY);
    db.patients.push({id:'pt01',first_name:'Test',surname:'Ticketone',id_card:'9001101T',followup_status:'active',created_at:iso(-20)+'T10:00:00Z'},
      {id:'pt02',first_name:'Test',surname:'Tickettwo',id_card:'9001102T',followup_status:'active',created_at:iso(-20)+'T10:00:00Z'});
    db.appointments=db.appointments||[];
    db.appointments.push({id:'at01',patient_id:'pt01',appt_date:DAY,appt_slot:'09:00',status:'booked'},{id:'at02',patient_id:'pt02',appt_date:DAY,appt_slot:'09:30',status:'booked'});
    if(withTable)db.connect_episodes=[{id:EP,ref:'COM-2027-000007',patient_id:'pt01',status:'awaiting_info',updated_at:'2027-01-01T10:00:00Z'},
      {id:'30000000-0000-4000-8000-000000000002',ref:'COM-2027-000003',patient_id:'pt02',status:'resolved',updated_at:'2027-01-01T10:00:00Z'}];
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>/supabase-js/.test(r.request().url())?r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'}):r.abort());
    await ctx.addInitScript(([db,user,fail])=>{window.__DB=db;window.__AUTH={user};if(fail)window.__FAIL={connect_episodes:99};},[db,JASON,!withTable]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    await page.goto(BASE+'/index.html?stay=1#tab=appointments');
    await page.waitForFunction(()=>typeof openLatestBookingDay==='function'&&document.getElementById('appt-date'),null,{timeout:20000});
    // Let the first (today's) clinic load finish so it cannot paint over the chosen day.
    await page.waitForSelector('#slots-container .daily-appt-grid, #slots-container table',{state:'attached',timeout:20000}).catch(()=>{});await page.waitForTimeout(800);
    await page.evaluate(d=>openLatestBookingDay(d,'at01'),DAY);
    await page.waitForSelector('td[data-appt-id="at01"]',{state:'attached'});
    return {page,ctx,errors};
  }
  try{
    {const {page,ctx,errors}=await open(true);
      const btn=page.locator('td[data-appt-id="at01"] .connect-ticket-btn');
      await btn.waitFor({state:'attached',timeout:5000});
      assert.match(await btn.textContent(),/💬 COM-2027-000007/);n++;
      assert.equal(await page.locator('td[data-appt-id="at02"] .connect-ticket-btn').count(),0,'resolved ticket: no button');n++;
      const [pop]=await Promise.all([ctx.waitForEvent('page'),btn.evaluate(b=>b.click())]);
      assert.match(pop.url(),new RegExp('stoma-care-connect\\.html#ep='+EP));n++;
      // Redrawing the day does not add a second button.
      await page.evaluate(()=>loadAppts());await page.waitForTimeout(400);
      assert.equal(await page.locator('td[data-appt-id="at01"] .connect-ticket-btn').count(),1);n++;
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    {const {page,ctx,errors}=await open(false);await page.waitForTimeout(600);
      assert.equal(await page.locator('.connect-ticket-btn').count(),0,'no Connect table: nothing shown');
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    console.log('daily-clinic-connect-ticket: '+n+' checks passed');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
