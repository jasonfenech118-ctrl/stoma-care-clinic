// Daily Clinic 🗑 deletes a booking, including one whose earlier cancellation was
// undone; a booking that is cancelled right now is kept. Synthetic data only.
// Run: node tools/tests/delete-appointment-history.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8807,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const iso=n=>{const x=new Date(Date.now()+n*864e5);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const TODAY=iso(0);
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  try{
    const db=fixtures(TODAY);
    db.patients.push({id:'pd01',first_name:'Test',surname:'Deletable',id_card:'9000801T',followup_status:'active',created_at:iso(-20)+'T10:00:00Z'});
    const ap=(id,extra)=>Object.assign({id,patient_id:'pd01',appt_date:iso(2),appt_slot:'09:00',status:'booked',cancellation_history:[],cancellation_revision:0},extra);
    db.appointments=db.appointments||[];
    db.appointments.push(ap('ad01'),ap('ad02',{appt_slot:'09:30',cancellation_history:[{status:'cancelled',undone_at:iso(-1)}],cancellation_revision:2}),ap('ad03',{appt_slot:'10:00',status:'cancelled',cancellation_source:'clinic',cancellation_reason:'other'}));
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));
    let answer=true;page.on('dialog',dl=>{dialogs.push(dl.message());answer?dl.accept():dl.dismiss();});
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>typeof delApp==='function'&&typeof SB!=='undefined',null,{timeout:20000});
    await page.evaluate(()=>{window.__cancelOpened=[];window.openCancellationForm=id=>{window.__cancelOpened.push(id);};window.refreshAppointmentViews=()=>{};});
    const has=id=>page.evaluate(id=>window.__DB.appointments.some(a=>a.id===id),id);

    // 1. Plain booking: confirm, then deleted.
    await page.evaluate(()=>delApp('ad01'));
    assert.match(dialogs.at(-1),/Delete this appointment\?/);assert.equal(await has('ad01'),false,'plain booking deleted');n++;
    // 2. Booked with an undone cancellation: one confirm that says so, then deleted (no cancel form).
    dialogs.length=0;await page.evaluate(()=>delApp('ad02'));
    assert.equal(dialogs.length,1);assert.match(dialogs[0],/Delete this appointment\?/);assert.match(dialogs[0],/cancelled once before/);
    assert.equal(await has('ad02'),false,'booking with history deleted');
    assert.deepEqual(await page.evaluate(()=>window.__cancelOpened),[],'cancel form never opened');n++;
    // 3. Declining keeps the booking.
    await page.evaluate(()=>window.__DB.appointments.push({id:'ad05',patient_id:'pd01',appt_date:'2099-01-02',appt_slot:'09:00',status:'booked',cancellation_history:[]}));
    answer=false;dialogs.length=0;await page.evaluate(()=>delApp('ad05'));
    assert.equal(await has('ad05'),true,'kept on Cancel');n++;
    // 4. Cancelled right now: explained, kept, no delete confirm.
    answer=true;dialogs.length=0;await page.evaluate(()=>delApp('ad03'));
    assert.equal(dialogs.length,1);assert.match(dialogs[0],/Undo cancellation/);assert.equal(await has('ad03'),true);n++;
    // 5. Before the SQL is run the database refuses: the message names the SQL file.
    await page.evaluate(()=>{const real=SB.from.bind(SB);SB.from=t=>{const b=real(t);if(t!=='appointments')return b;b.delete=()=>({eq:async()=>({error:{message:'Cancellation history is retained. Use Undo cancellation to correct an error.'}})});return b;};});
    dialogs.length=0;await page.evaluate(()=>delApp('ad05'));
    assert.ok(dialogs.some(d=>/allow-delete-booked-appointment\.sql/.test(d)));assert.equal(await has('ad05'),true);n++;
    assert.deepEqual(errors,[],'no page errors');n++;
    console.log('delete-appointment-history: '+n+' checks passed');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
