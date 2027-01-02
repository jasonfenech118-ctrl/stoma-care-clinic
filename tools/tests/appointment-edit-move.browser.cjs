// Edit on a booked appointment opens a small "change date / time" window that
// moves the same appointment — not the outcome wizard. Synthetic data only.
// Run: node tools/tests/appointment-edit-move.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8803,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const d=new Date(),TODAY=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const plus=n=>{const x=new Date(Date.now()+n*864e5);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  try{
    const db=fixtures(TODAY);
    // Two booked appointments in the Common column, on a Monday-to-Saturday day.
    let day=1;while(new Date(plus(day)+'T12:00:00').getDay()===0)day++;
    const D=plus(day);
    db.appointments.push({id:'mv1',patient_id:'p2',appt_date:D,appt_slot:'12:00',assigned_to:null,bank_staff_id:null,status:'booked'});
    db.appointments.push({id:'mv2',patient_id:'p3',appt_date:D,appt_slot:'12:30',assigned_to:null,bank_staff_id:null,status:'booked'});
    // A fistula patient has no nurse owner.
    db.patients.find(p=>p.id==='p4').patient_kind='fistula';
    db.appointments.push({id:'mv3',patient_id:'p4',appt_date:D,appt_slot:'14:00',assigned_to:null,bank_staff_id:null,status:'booked'});
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',dl=>dl.accept());
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>typeof editAppointment==='function'&&document.querySelectorAll('#rt tbody tr').length>3,null,{timeout:20000});
    await page.evaluate(()=>editAppointment('mv1'));
    await page.waitForSelector('#mv-date',{timeout:10000});
    assert.equal(await page.locator('#mb h2').textContent(),'Change appointment date / time');
    assert.equal(await page.locator('#of-date').count(),0,'not the outcome wizard');n++;
    assert.equal(await page.inputValue('#mv-date'),D);assert.equal(await page.inputValue('#mv-slot'),'12:00');n++;
    // An occupied time in the same column is refused.
    await page.selectOption('#mv-slot','12:30');
    await page.click('#mv-save');
    await page.waitForFunction(()=>getComputedStyle(document.getElementById('mv-error')).display!=='none',null,{timeout:5000});
    assert.match(await page.textContent('#mv-error'),/already booked/);
    assert.equal(await page.evaluate(()=>window.__DB.appointments.find(a=>a.id==='mv1').appt_slot),'12:00','not moved onto a taken slot');n++;
    // Nurse owner: shows the patient's current owner and can be changed in the same window.
    const was=await page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='p2');return normaliseFollowupOwner(p.followup_owner||'Common');});
    assert.equal(await page.inputValue('#mv-owner'),was,'the current nurse owner is shown');n++;
    const opts=await page.$$eval('#mv-owner option',o=>o.map(x=>x.value));
    const to=opts.find(v=>v!==was);
    assert.ok(opts.length>=2&&to,'other owners to choose from');
    await page.selectOption('#mv-owner',to);
    // A free time saves on the same appointment.
    await page.selectOption('#mv-slot','13:00');
    await page.click('#mv-save');
    await page.waitForFunction(()=>window.__DB.appointments.find(a=>a.id==='mv1').appt_slot==='13:00',null,{timeout:10000});
    const a=await page.evaluate(()=>window.__DB.appointments.find(a=>a.id==='mv1'));
    assert.equal(a.status,'booked');assert.equal(a.appt_date,D);
    assert.equal(await page.evaluate(d=>window.__DB.appointments.filter(x=>x.patient_id==='p2'&&x.appt_date===d).length,D),1,'moved, not duplicated');n++;
    await page.waitForFunction(to=>window.__DB.patients.find(x=>x.id==='p2').followup_owner===to,to,{timeout:10000});n++;
    // Unchanged owner: the patient record is not written.
    const p3Before=await page.evaluate(()=>JSON.stringify(window.__DB.patients.find(x=>x.id==='p3')));
    await page.evaluate(()=>editAppointment('mv2'));await page.waitForSelector('#mv-owner',{timeout:10000});
    await page.selectOption('#mv-slot','13:30');await page.click('#mv-save');
    await page.waitForFunction(()=>window.__DB.appointments.find(a=>a.id==='mv2').appt_slot==='13:30',null,{timeout:10000});
    assert.equal(await page.evaluate(()=>JSON.stringify(window.__DB.patients.find(x=>x.id==='p3'))),p3Before,'owner untouched when not changed');n++;
    // Fistula: no owner to choose, just the note.
    await page.evaluate(()=>editAppointment('mv3'));await page.waitForSelector('#mv-date',{timeout:10000});
    assert.equal(await page.locator('#mv-owner').count(),0);assert.match(await page.textContent('#mb'),/no nurse owner/);n++;
    await page.evaluate(()=>closeModal());
    // Record outcome… still reaches the full wizard.
    await page.evaluate(()=>editAppointment('mv2'));
    await page.waitForSelector('#mv-date',{timeout:10000});
    await page.click('#mb button:has-text("Record outcome")');
    await page.waitForSelector('#of-date',{timeout:10000});n++;
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    console.log('Appointment edit (move) checks passed ('+n+' assertions)');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
