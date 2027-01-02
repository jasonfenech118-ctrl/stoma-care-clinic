// Postop Discharges: an appointment booked BEFORE the discharge does not take the
// patient off the worklist — until that appointment's day arrives, when they are
// being seen. One booked after the discharge takes them off straight away.
// Synthetic data only. Run: node tools/tests/postop-booking-today.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8805,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const iso=n=>{const x=new Date(Date.now()+n*864e5);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const TODAY=iso(0),DIS=iso(-35);
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  try{
    const db=fixtures(TODAY);
    const pat=(id,s)=>({id,first_name:'Test',surname:s,id_card:'90009'+id.slice(-2)+'T',sex:'Female',stoma_type:'End colostomy',surgery_date:iso(-45),followup_status:'active',is_inpatient:false,created_at:iso(-45)+'T10:00:00Z'});
    const ep=(id,pid)=>({id,patient_id:pid,kind:'episode',record_date:iso(-44),discharge_date:DIS,is_current:false,postop_discharged_at:DIS+'T12:00:00Z',updated_at:DIS+'T12:00:00Z'});
    const before=iso(-60)+'T09:00:00Z';
    db.patients.push(pat('pq01','Todaybooked'),pat('pq02','Laterbooked'),pat('pq03','Afterbooked'),pat('pq04','Rescheduled'),pat('pq05','Cancelledfirst'));
    db.clinical_records.push(ep('eq01','pq01'),ep('eq02','pq02'),ep('eq03','pq03'),ep('eq04','pq04'),ep('eq05','pq05'));
    db.appointments.push({id:'aq01',patient_id:'pq01',appt_date:TODAY,appt_slot:'10:30',status:'booked',created_at:before});   // booked before, today → off
    db.appointments.push({id:'aq02',patient_id:'pq02',appt_date:iso(20),appt_slot:'10:30',status:'booked',created_at:before}); // booked before, future → stays
    db.appointments.push({id:'aq03',patient_id:'pq03',appt_date:iso(20),appt_slot:'11:00',status:'booked',created_at:iso(-30)+'T09:00:00Z'}); // booked after → off
    // Booked before the discharge, then moved / rebooked after it (e.g. after a DNTU) → off.
    db.appointments.push({id:'aq04',patient_id:'pq04',appt_date:iso(20),appt_slot:'11:30',status:'booked',created_at:before,rescheduled_at:iso(-10)+'T09:00:00Z'});
    // First appointment booked from the list, then cancelled → back on the list.
    db.appointments.push({id:'aq05',patient_id:'pq05',appt_date:iso(5),appt_slot:'09:00',status:'cancelled',created_at:iso(-20)+'T09:00:00Z'});
    // Appointment booked on a duplicate registry record with the same ID card → off.
    db.patients.push(pat('pq06','Duplicaterec'),{...pat('pq96','Duplicaterec'),id_card:'0'+pat('pq06','x').id_card.toLowerCase()});
    db.clinical_records.push(ep('eq06','pq06'));
    db.appointments.push({id:'aq06',patient_id:'pq96',appt_date:iso(15),appt_slot:'09:30',status:'booked',created_at:iso(-5)+'T09:00:00Z'});
    // Given an appointment but DNTU → off (the DNTU list follows them up).
    db.patients.push(pat('pq07','Dntuonly'),{...pat('pq08','Reversedpt'),followup_status:'reversed',reversal_date:iso(-2)});
    db.clinical_records.push(ep('eq07','pq07'),ep('eq08','pq08'));
    db.appointments.push({id:'aq07',patient_id:'pq07',appt_date:iso(-3),appt_slot:'09:30',status:'did_not_attend',created_at:iso(-20)+'T09:00:00Z'});
    // Gozo / overseas / deceased recorded only as an extra status or a date → off.
    db.patients.push({...pat('pq09','Gozoextra'),extra_statuses:['discharged_gozo']},{...pat('pq10','Overseasdate'),relocated_overseas_date:iso(-1)},{...pat('pq11','Deaddate'),deceased_date:iso(-1)});
    db.clinical_records.push(ep('eq09','pq09'),ep('eq10','pq10'),ep('eq11','pq11'));
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dl=>dl.accept());
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>typeof loadPostopDischarges==='function'&&document.getElementById('postop-body'),null,{timeout:20000});
    await page.evaluate(()=>loadPostopDischarges());
    await page.waitForFunction(()=>window.postopWhy&&postopWhy['pq01'],null,{timeout:10000}).catch(()=>{});
    const why=await page.evaluate(()=>({a:postopWhy['pq01']?.state,b:postopWhy['pq02']?.state,c:postopWhy['pq03']?.state,d:postopWhy['pq04']?.state,e:postopWhy['pq05']?.state}));
    const txt=await page.textContent('#postop-body');
    assert.equal(why.a,'booked','booked before the discharge, appointment today: off the list');n++;
    assert.equal(why.b,'waiting','booked before the discharge, appointment still to come: stays');n++;
    assert.equal(why.c,'booked','booked after the discharge: off the list');n++;
    assert.equal(why.e,'waiting','first appointment cancelled: back on the list');n++;
    assert.match(txt,/Cancelledfirst/);
    assert.equal(await page.evaluate(()=>postopWhy['pq06']?.state),'booked','booked on a duplicate record with the same ID card: off');n++;
    assert.match(txt,/Since discharge: Booked for [^·]*booked before the discharge/,'row says why it is still listed');n++;
    assert.match(txt,/Since discharge: Cancelled/);
    assert.equal(await page.evaluate(()=>postopWhy['pq07']?.state),'dntu','DNTU: off the list');n++;
    assert.equal(await page.evaluate(()=>postopWhy['pq08']?.state),'reversed','stoma reversed: off the list');n++;
    assert.doesNotMatch(txt,/Dntuonly|Reversedpt/);
    assert.deepEqual(await page.evaluate(()=>['pq09','pq10','pq11'].map(k=>postopWhy[k]?.state)),['left','left','left'],'Gozo / overseas / deceased: off');n++;
    assert.doesNotMatch(txt,/Gozoextra|Overseasdate|Deaddate/);
    assert.match(await page.evaluate(()=>postopNotListedReason('pq07')),/did not turn up/);
    assert.equal(why.d,'booked','rescheduled after the discharge: off the list');n++;
    assert.doesNotMatch(txt,/Rescheduled/);
    // Moving pq02's booking now stamps rescheduled_at, which takes them off too.
    await page.evaluate(()=>editAppointment('aq02'));
    await page.waitForSelector('#mv-date',{timeout:10000});
    await page.selectOption('#mv-slot','13:00');
    await page.click('#mv-save');
    await page.waitForFunction(()=>window.__DB.appointments.find(a=>a.id==='aq02').appt_slot==='13:00',null,{timeout:10000});
    assert.ok(await page.evaluate(()=>window.__DB.appointments.find(a=>a.id==='aq02').rescheduled_at),'moving a booking stamps rescheduled_at');n++;
    await page.evaluate(()=>loadPostopDischarges());
    await page.waitForFunction(()=>postopWhy['pq02']?.state==='booked',null,{timeout:10000});n++;
    assert.doesNotMatch(txt,/Todaybooked/);assert.match(txt,/Laterbooked/);assert.doesNotMatch(txt,/Afterbooked/);n++;
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    console.log('Postop booking-day checks passed ('+n+' assertions)');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
