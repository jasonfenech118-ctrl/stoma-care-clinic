// Postop Discharges: "📅 Set follow-up & remove" sets the nurse owner and due
// month and takes that discharge off the list; before the SQL is run it saves the
// owner/month and says the patient stays listed. Synthetic data only.
// Run: node tools/tests/postop-set-followup.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8806,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const iso=n=>{const x=new Date(Date.now()+n*864e5);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const TODAY=iso(0),DIS=iso(-10);
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  try{
    const db=fixtures(TODAY);
    const pat=(id,s)=>({id,first_name:'Test',surname:s,id_card:'90008'+id.slice(-2)+'T',sex:'Female',stoma_type:'End colostomy',surgery_date:iso(-20),followup_status:'active',followup_owner:'Common',is_inpatient:false,created_at:iso(-20)+'T10:00:00Z'});
    const ep=(id,pid)=>({id,patient_id:pid,kind:'episode',record_date:iso(-18),discharge_date:DIS,is_current:false,postop_discharged_at:DIS+'T12:00:00Z',updated_at:DIS+'T12:00:00Z'});
    db.patients.push(pat('ps01','Setfollowup'),pat('ps02','Nocolumn'),pat('ps03','Stayslisted'));
    db.clinical_records.push(ep('es01','ps01'),ep('es02','ps02'),ep('es03','ps03'));
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[],alerts=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',dl=>{alerts.push(dl.message());dl.accept();});
    await page.goto(BASE+'/index.html?stay=1#tab=postop');
    await page.waitForFunction(()=>typeof loadPostopDischarges==='function'&&document.getElementById('postop-body'),null,{timeout:20000});
    await page.evaluate(()=>loadPostopDischarges());
    await page.waitForFunction(()=>typeof postopWhy!=='undefined'&&postopWhy['ps01']?.state==='waiting',null,{timeout:10000});
    const btn=s=>page.locator('#postop-body tr',{hasText:s}).locator('button',{hasText:'Set follow-up'});
    assert.equal(await btn('Setfollowup').count(),1,'button on the row');n++;

    // 1. Full flow: owner + month saved, discharge marked, row gone, reason given, audited.
    await btn('Setfollowup').click();
    await page.locator('#mb',{hasText:'Setfollowup'}).locator('#psf-owner').waitFor();
    await page.selectOption('#psf-owner','Tracey');await page.selectOption('#psf-month','3');
    const y=String(new Date().getFullYear()+1);await page.selectOption('#psf-year',y);
    await page.click('#psf-save');
    await page.waitForFunction(()=>postopWhy['ps01']?.state==='set-followup',null,{timeout:10000});n++;
    const p1=await page.evaluate(()=>window.__DB.patients.find(p=>p.id==='ps01'));
    assert.deepEqual([p1.followup_owner,p1.followup_due_month,Number(p1.followup_year),p1.followup_status],['Tracey',3,Number(y),'active'],'owner and due month saved');n++;
    assert.ok(await page.evaluate(()=>window.__DB.clinical_records.find(r=>r.id==='es01').postop_followup_set_at),'discharge marked');n++;
    let txt=await page.textContent('#postop-body');
    assert.doesNotMatch(txt,/Setfollowup/,'row removed');assert.match(txt,/Stayslisted/,'others stay');n++;
    assert.match(await page.evaluate(()=>postopNotListedReason('ps01')),/Set follow-up & remove/);n++;
    // 2. A new admission and discharge later puts the patient back on the list.
    await page.evaluate(d=>{window.__DB.clinical_records.push({id:'es11',patient_id:'ps01',kind:'episode',record_date:d.adm,discharge_date:d.dis,is_current:false,postop_discharged_at:d.dis+'T12:00:00Z'});},{adm:iso(-3),dis:iso(-1)});
    await page.evaluate(()=>loadPostopDischarges());
    await page.waitForFunction(()=>postopWhy['ps01']?.state==='waiting',null,{timeout:10000});n++;

    // 3. Before the SQL is run: owner/month still saved, clear message, patient stays listed.
    await page.evaluate(()=>{const real=SB.from.bind(SB);SB.from=t=>{const b=real(t);if(t!=='clinical_records')return b;const up=b.update;
      b.update=v=>{if(v&&'postop_followup_set_at' in v)return {eq:async()=>({data:null,error:{message:'Could not find the \'postop_followup_set_at\' column of \'clinical_records\' in the schema cache',code:'PGRST204'}})};return up(v);};return b;};});
    await btn('Nocolumn').click();await page.locator('#mb',{hasText:'Nocolumn'}).locator('#psf-owner').waitFor();
    await page.selectOption('#psf-owner','Jason');await page.click('#psf-save');
    // The alert holds the page, so wait from here rather than inside the page.
    for(let i=0;i<100&&!alerts.some(a=>/add-postop-followup-set/.test(a));i++)await new Promise(r=>setTimeout(r,100));
    assert.equal(await page.evaluate(()=>window.__DB.patients.find(p=>p.id==='ps02').followup_owner),'Jason','owner saved without the column');n++;
    assert.equal(await page.evaluate(()=>postopWhy['ps02']?.state),'waiting','stays listed until the SQL is run');n++;
    assert.ok(alerts.some(a=>/sql\/add-postop-followup-set\.sql/.test(a)),'asks to run the SQL: '+alerts.join(' | '));n++;
    // 4. Booking a postop appointment: the date starts empty (no silent "today"),
    //    the Book button names the chosen day, and that day is what is saved.
    await page.evaluate(()=>closeModal());
    await page.evaluate(()=>openPostopBooking('ps03'));await page.locator('#mb',{hasText:'Stayslisted'}).locator('#pb-date').waitFor();
    assert.equal(await page.inputValue('#pb-date'),'','date starts empty');n++;
    await page.click('#pb-save');
    assert.match(await page.textContent('#pb-msg'),/Pick the appointment date/,'cannot book without a date');n++;
    const day=await page.evaluate(()=>{const d=new Date();d.setDate(d.getDate()+14);while(d.getDay()===0||d.getDay()===6)d.setDate(d.getDate()+1);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');});
    await page.fill('#pb-date',day);
    await page.locator('#pb-slots button').first().waitFor({timeout:10000});
    const label=await page.textContent('#pb-save');
    assert.match(label,new RegExp('Book for .*'+new Date(day+'T12:00:00').toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric'}).replace(/ /g,' ')),'button names the day: '+label);n++;
    await page.locator('#pb-slots button').first().click();await page.waitForTimeout(300);
    await page.click('#pb-save');
    for(let i=0;i<50&&!(await page.evaluate(()=>window.__DB.appointments.some(a=>a.patient_id==='ps03')));i++)await new Promise(r=>setTimeout(r,100));
    assert.equal(await page.evaluate(()=>window.__DB.appointments.find(a=>a.patient_id==='ps03')?.appt_date),day,'saved on the chosen day');n++;
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    console.log('Postop set-follow-up checks passed ('+n+' assertions)');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
