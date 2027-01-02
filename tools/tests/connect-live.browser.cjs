// Stoma Care Connect live mode (Phase 3–5) against the in-memory Supabase stub.
// Synthetic patients only (made-up names / ID cards). Checks the access gate,
// live saving with UUIDs and versions, logging CommCare's emails, conflict reload,
// members & rollout (Jason only) and the Dataverse export.
// Run: node tools/tests/connect-live.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8809,BASE='http://127.0.0.1:'+PORT,URL_=BASE+'/prototypes/stoma-care-connect.html';
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
const NURSE={id:'00000000-0000-4000-8000-0000000000a1',email:'nurse.test@example.test',user_metadata:{full_name:'Test Nurse'}};
const STRANGER={id:'00000000-0000-4000-8000-0000000000a9',email:'x.test@example.test',user_metadata:{}};
const PT='10000000-0000-4000-8000-000000000001';
const PT2='10000000-0000-4000-8000-000000000002';   // on the Stoma Roster, never referred to CommCare
const db=()=>({patients:[{id:PT,first_name:'Testa',surname:'Liveone',id_card:'9000701L',date_of_birth:'1950-01-01',stoma_type:'End colostomy',surgery_date:'2026-11-01'},
    {id:PT2,first_name:'Testb',surname:'Livetwo',id_card:'9000702L',date_of_birth:'1952-01-01',stoma_type:'Loop ileostomy',surgery_date:'2026-11-02'}],
  patient_discharge_letters:[{id:'dl1',patient_id:PT,created_at:'2026-11-20T10:00:00Z'}],
  connect_members:[{user_id:JASON.id,display_name:'Test Jason',role:'stoma_admin',pilot:false,active:true},{user_id:NURSE.id,display_name:'Test Nurse',role:'stoma_nurse',pilot:true,active:true}],
  connect_settings:[{id:1,rollout:'pilot'}],connect_patient_files:[],connect_episodes:[],connect_audit:[]});
const ME={[JASON.id]:{role:'stoma_admin',is_owner:true,display_name:'Test Jason',rollout:'pilot'},[NURSE.id]:{role:'stoma_nurse',is_owner:false,display_name:'Test Nurse',rollout:'pilot'},
  [STRANGER.id]:{role:null,is_owner:false,display_name:null,rollout:'pilot'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  async function open(user,mode,hash,seed){
    const ctx=await browser.newContext({viewport:{width:1300,height:900},acceptDownloads:true});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>/supabase-js/.test(r.request().url())?r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'}):r.abort());
    await ctx.addInitScript(([d,user,me,mode])=>{window.__DB=d;window.__AUTH={user};
      if(mode)try{localStorage.setItem('scc-mode:'+user.id,mode);}catch(e){}
      window.__RPC={connect_me:()=>({data:me,error:null}),
        connect_add_member:(a)=>{window.__added=a;return {data:'x',error:null};}};},[Object.assign(db(),seed||{}),user,ME[user.id],mode||'']);
    const page=await ctx.newPage();const errors=[],dialogs=[];page.on('pageerror',e=>errors.push(e.message));
    page.on('dialog',d=>{dialogs.push(d.message());d.accept();});
    await page.goto(URL_+(hash||''));
    return {page,ctx,errors,dialogs};
  }
  const DB=(page,t)=>page.evaluate(t=>window.__DB[t],t);
  // Live has loaded: no strip, no phone button — the demo's banner and view picker stay in the demo.
  const inLive=async page=>{
    await page.waitForFunction(()=>document.getElementById('cx-mode').value==='live'&&!!document.querySelector('#cx-nav [data-go]'),null,{timeout:10000});
    assert.equal(await page.isVisible('#cx-strip'),false,'no strip in Live');
    assert.equal(await page.locator('#cx-relay').count(),0,'no phone button');
    assert.doesNotMatch(await page.textContent('body'),/📞|Record for CommCare/);
  };
  try{
    // 1. A signed-in account that is not a member never reaches Connect.
    {const {page,ctx}=await open(STRANGER);
      await page.waitForURL(/index\.html\?stay=1/,{timeout:10000});n++;await ctx.close();}

    // 2. Jason: demo by default, switch to Live.
    const {page,ctx,errors,dialogs}=await open(JASON);
    await page.waitForSelector('#cx-app:not([hidden])');
    assert.equal(await page.isVisible('#cx-mode-wrap'),true,'records switch shown');
    assert.equal(await page.inputValue('#cx-mode'),'demo');n++;
    await page.selectOption('#cx-mode','live');
    await inLive(page);n++;
    assert.equal(await page.isVisible('#cx-user-wrap'),false,'no role simulation in live');
    const navTxt=await page.textContent('#cx-nav');assert.doesNotMatch(navTxt,/Test script/);assert.match(navTxt,/Members & rollout/);n++;

    // 3. Search a Roster patient by ID card and issue a care plan → saved live with an audit entry.
    await page.click('#cx-nav [data-go="pts"]');
    await page.fill('[name=idq]','9000701');await page.click('[data-form=idsearch] button.cx-btn');
    await page.click('[data-pt="'+PT+'"]');
    await page.click('.cx-issue summary');
    await page.fill('[name="sec-appliance"]','Test appliance 30 mm');await page.fill('[name=summary]','Initial plan');
    await page.click('[data-form=plan] button.cx-btn-primary');
    await page.waitForFunction(()=>window.__DB.connect_patient_files.length===1);
    let f=(await DB(page,'connect_patient_files'))[0];
    assert.equal(f.patient_id,PT);assert.equal(f.version,1);assert.equal(f.record.carePlans[0].sections.appliance,'Test appliance 30 mm');
    assert.equal(f.record.firstName,undefined,'Roster details are not copied into Connect');
    await page.waitForFunction(()=>window.__DB.connect_audit.some(a=>a.action==='careplan.issued'));n++;

    // 4. Refer to CommCare (needs the discharge letter on file) → version 2. One dialog, no email.
    await page.click('[data-act=refer-cc]');
    await page.selectOption('#cx-dialog [name=service]','North');
    assert.match(await page.textContent('#cx-dialog'),/discharge letter will be available to CommCare North/);
    await page.click('#cx-dialog details summary');
    await page.fill('#cx-dialog [name=independence]','Needs help with changes');
    await page.click('#cx-dialog button[value=ok]');
    await page.waitForFunction(()=>window.__DB.connect_patient_files[0].version===2);
    f=(await DB(page,'connect_patient_files'))[0];assert.equal(f.record.referral.status,'published');assert.equal(f.record.service,'North');n++;

    // 5. New referral from a CommCare email: the form asks who emailed; the draft names both, by email, with a UUID.
    await page.click('#cx-nav [data-go="refer"]');
    assert.match(await page.textContent('#cx-main'),/from the CommCare nurse’s email/);
    // Only patients CommCare look after are offered (Livetwo was never referred).
    const offered=await page.locator('[data-form=refer] [name=patientId]').innerText();
    assert.match(offered,/Testa Liveone/);assert.doesNotMatch(offered,/Livetwo/);
    await page.selectOption('[data-form=refer] [name=patientId]',PT);
    await page.check('[data-form=refer] [name=prob-other]');
    await page.click('[data-form=refer] button[value=submit]');
    assert.match(await page.textContent('[data-form=refer] .cx-err'),/Name the CommCare nurse who emailed/);
    await page.fill('[data-form=refer] [name=ccname]','Test Community Nurse');
    await page.fill('[data-form=refer] [name=ans-outputTimes]','5');
    assert.equal(await page.inputValue('[data-form=refer] [name=ccname]'),'Test Community Nurse','the name stays while the form is filled in');
    await page.click('[data-form=refer] button[value=save]');
    await page.waitForFunction(()=>window.__DB.connect_episodes.length===1);
    const ep=(await DB(page,'connect_episodes'))[0];
    assert.match(ep.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,'real UUID');
    assert.match(ep.ref,/^COM-\d{4}-000001$/);assert.equal(ep.status,'draft');assert.equal(ep.version,1);
    const ev0=ep.record.events[0];assert.deepEqual([ev0.byName,ev0.relayedByName,ev0.via],['Test Community Nurse','Test Jason','email']);
    assert.match(await page.textContent('.cx-timeline'),/Test Community Nurse \(by email, logged by Test Jason\)/);
    assert.match(await page.textContent('.cx-next'),/open Edit the referral to complete and submit it/);
    await page.waitForFunction(()=>window.__DB.connect_audit.some(a=>a.action==='episode.opened'&&a.entry.relayedByName==='Test Jason'&&a.entry.via==='email'));n++;
    // The draft is the Stoma Care Team's to finish, so it is under Needs you.
    await page.click('#cx-nav [data-go="dash"]');
    assert.match(await page.textContent('.cx-sec'),new RegExp(ep.ref));n++;

    // 6. A colleague changed the episode meanwhile: the save is refused and the page reloads.
    await page.evaluate(()=>{window.__DB.connect_episodes[0].version=5;window.__DB.connect_episodes[0].record.answers={latest:'colleague'};});
    await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+ep.id+'"]');
    await page.fill('[data-form=entry] [name=text]','My message');
    await page.click('[data-form=entry] button.cx-btn-primary');
    for(let i=0;i<50&&!dialogs.some(d=>/Someone else changed/.test(d));i++)await page.waitForTimeout(100);
    assert.ok(dialogs.some(d=>/Someone else changed/.test(d)),'conflict reported');
    await page.waitForFunction(()=>window.ConnectUI._state().S.episodes[0]._v===5);
    const kept=(await DB(page,'connect_episodes'))[0];assert.equal(kept.record.answers.latest,'colleague','colleague’s change kept');
    assert.ok(!kept.record.events.some(e=>e.text==='My message'),'stale save not written');n++;

    // 7. Members & rollout: change rollout, add a member, export for Dataverse.
    await page.click('#cx-nav [data-go="admin"]');
    await page.check('[data-form=rollout] [value=all]');await page.click('[data-form=rollout] button');
    await page.waitForFunction(()=>window.__DB.connect_settings[0].rollout==='all');
    assert.ok(dialogs.some(d=>/EVERY active member/.test(d)),'asks before opening to everyone');n++;
    await page.click('details:has([data-form=member]) summary');
    await page.fill('[data-form=member] [name=email]','new.test@example.test');await page.fill('[data-form=member] [name=name]','New Test Nurse');
    await page.click('[data-form=member] button.cx-btn-primary');
    await page.waitForFunction(()=>window.__added);
    assert.deepEqual(await page.evaluate(()=>window.__added),{p_email:'new.test@example.test',p_name:'New Test Nurse',p_role:'stoma_nurse',p_pilot:true});n++;
    const [dl]=await Promise.all([page.waitForEvent('download'),page.click('[data-act=dv-export]')]);
    const json=JSON.parse(require('node:fs').readFileSync(await dl.path(),'utf8'));
    assert.equal(json.stoma_communicationepisode[0].stoma_communicationepisodeid,ep.id,'UUID preserved');
    assert.equal(json.stoma_careplan[0].stoma_patientid,PT);
    assert.ok(Object.keys(json.stoma_communicationepisode[0]).every(k=>k.startsWith('stoma_')));
    await page.waitForFunction(()=>window.__DB.connect_audit.some(a=>a.action==='export.dataverse'));n++;

    // 7b. No serious accessibility problems on the live pages (light and dark).
    {const axePath=require.resolve('axe-core/axe.min.js');
      for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});
        for(const go of ['admin','dash','pts']){await page.click('#cx-nav [data-go="'+go+'"]');await page.addScriptTag({path:axePath});
          const v=await page.evaluate(async()=>(await axe.run(document,{resultTypes:['violations']})).violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>v.id+' '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' | ')));
          assert.deepEqual(v,[],scheme+' '+go);}}
      await page.emulateMedia({colorScheme:'light'});n++;}
    // 8. Back to demo: fictional data and the test script are untouched by live work.
    await page.selectOption('#cx-mode','demo');
    await page.waitForFunction(()=>/fictional records only/.test(document.getElementById('cx-banner').textContent));
    assert.match(await page.textContent('#cx-nav'),/Test script/);
    assert.ok(await page.evaluate(()=>!window.ConnectUI._state().S.patients.some(p=>p.idCard==='9000701L')),'no live patient in the demo');n++;
    assert.deepEqual(errors,[]);await ctx.close();

    // 9. A pilot nurse: straight into Live, no Members & rollout, no demo role switch.
    {const {page,ctx,errors}=await open(NURSE);
      await inLive(page);
      assert.doesNotMatch(await page.textContent('#cx-nav'),/Members/);
      assert.equal(await page.isVisible('#cx-user-wrap'),false);
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    // 9b. A pilot nurse who switches to the demo: CommCare's view never looks numbers up in the Stoma Roster.
    {const {page,ctx,errors}=await open(NURSE,'demo');
      await page.waitForSelector('#cx-app:not([hidden]) .cx-today');
      await page.selectOption('#cx-user','demo-chn');await page.waitForSelector('.cx-home');
      await page.click('.cx-home [data-act=open-ticket]');
      const reads0=await page.evaluate(()=>window.__queries.filter(q=>q.table==='patients').length);
      await page.type('#cx-find-q','9000702L');await page.waitForSelector('.cx-notfound');await page.waitForTimeout(300);
      assert.equal(await page.locator('.cx-real, .cx-real-note, .cx-looking').count(),0,'no Roster lookup for other nurses');
      assert.equal(await page.evaluate(()=>window.__queries.filter(q=>q.table==='patients').length),reads0,'the Stoma Roster was not searched');
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    // 10. The Daily Clinic 💬 link (#ep=<id>) opens that episode in Live, even for Jason (demo by default).
    {const EPID='30000000-0000-4000-8000-0000000000e1';
      const seed={connect_episodes:[{id:EPID,ref:'COM-2027-000042',patient_id:PT,status:'awaiting_info',version:1,
        record:{id:EPID,ref:'COM-2027-000042',patientId:PT,category:'education',status:'awaiting_info',level:'green',priority:'routine',answers:{},flags:{},checklist:{},photos:[],
          events:[{id:'e1',type:'opened',at:Date.now(),by:'x',byName:'Test Charge Nurse',channel:'shared',text:'Episode opened — Patient education.'}],openedAt:Date.now()}}]};
      const {page,ctx,errors}=await open(JASON,'demo','#ep='+EPID,seed);
      await page.waitForFunction(()=>/COM-2027-000042/.test(document.querySelector('#cx-main h1')?.textContent||''),null,{timeout:10000});
      assert.equal(await page.inputValue('#cx-mode'),'live');assert.deepEqual(errors,[]);n++;
      // The episode links back to the patient profile in the Stoma Roster.
      assert.equal(await page.getAttribute('#cx-main .cx-profile','href'),'../index.html?stay=1#patient='+PT);n++;await ctx.close();}
    // 11. The patient profile's 💬 "new ticket" link (#pt=<id>) opens that patient's file in Live, even with no Connect file yet.
    {const {page,ctx,errors}=await open(JASON,'demo','#pt='+PT);
      await page.waitForFunction(()=>/Liveone/.test(document.querySelector('#cx-main h1')?.textContent||''),null,{timeout:10000});
      assert.equal(await page.inputValue('#cx-mode'),'live');
      assert.match(await page.textContent('#cx-main'),/Tickets/,'the patient file is open');
      assert.equal(await page.getAttribute('#cx-main .cx-profile','href'),'../index.html?stay=1#patient='+PT);
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    // 12. The Stoma Roster's 💬 CommCare communication button (#tickets) opens the live ticket list, even for Jason (demo by default).
    {const {page,ctx,errors}=await open(JASON,'demo','#tickets');
      await inLive(page);await page.waitForFunction(()=>/^Tickets/.test(document.querySelector('#cx-main h1')?.textContent||''),null,{timeout:10000});
      assert.equal(await page.inputValue('#cx-mode'),'live');
      assert.equal(await page.getAttribute('#cx-nav [data-go="eps"]','aria-current'),'page','the Tickets tab is current');
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    // 13. A whole ticket in Live from CommCare's emails: submitted, advised, carried out, closed — then the service stops by email.
    {const seed={connect_patient_files:[{patient_id:PT,version:1,record:{service:'North',referral:{status:'published',issuedBy:JASON.id,issuedByName:'Test Jason',issuedAt:Date.now()-864e5,atDischarge:true,
        independenceSummary:'',precautions:'',ackBy:null,ackByName:null,ackAt:null,history:[]},carePlans:[{version:1,summary:'Initial plan',sections:{appliance:'Test appliance'},by:JASON.id,byName:'Test Jason',at:Date.now()-864e5,acks:[],implemented:[]}]}}]};
      const {page,ctx,errors,dialogs}=await open(JASON,'live','#pt='+PT,seed);
      await inLive(page);await page.waitForSelector('.cx-cc-card');
      const png={name:'t.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64')};
      const ok=()=>page.click('#cx-dialog button[value=ok]'),err=()=>page.textContent('#cx-dialog .cx-err');
      const file=async()=>(await DB(page,'connect_patient_files'))[0].record,tick=async()=>(await DB(page,'connect_episodes'))[0];
      const saved=v=>page.waitForFunction(v=>window.__DB.connect_episodes[0]&&window.__DB.connect_episodes[0].version>=v,v);
      // They acknowledged the referral and the care plan by email.
      await page.click('[data-act=mail-ack]');await ok();assert.match(await err(),/Name the CommCare nurse who emailed/);
      await page.fill('#cx-dialog [name=ccname]','Test Community Nurse');await ok();
      await page.waitForFunction(()=>!!window.__DB.connect_patient_files[0].record.referral.ackAt);
      let r=(await file()).referral;assert.deepEqual([r.ackByName,r.ackRelayedByName,r.ackVia],['Test Community Nurse','Test Jason','email']);
      assert.match(await page.textContent('.cx-cc-card'),/Acknowledged by Test Community Nurse \(by email, logged by Test Jason\)/);
      assert.equal(await page.locator('[data-act=mail-ack]').count(),0,'asked once');
      await page.click('[data-act=mail-ack-plan]');assert.equal(await page.inputValue('#cx-dialog [name=ccname]'),'Test Community Nurse','the name is offered again');await ok();
      await page.waitForFunction(()=>window.__DB.connect_patient_files[0].record.carePlans[0].acks.length===1);n++;
      // New referral for this patient, complete, submitted for the nurse who emailed.
      await page.click('[data-go2=refer][data-pid]');
      assert.equal(await page.inputValue('[name=patientId]'),PT);
      await page.fill('[name=ccname]','Test Community Nurse');await page.check('[name=prob-leakage]');
      await page.fill('[name=ans-describe]','Leaking on the left side since yesterday, at every bag change');
      await page.fill('[name=ans-noticed]',await page.evaluate(()=>{const d=new Date(Date.now()-864e5);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}));
      for(const [k,v] of [['colourNow','healthy'],['outputType','t5'],['opening','right'],['belt','none'],['third','yes'],['gas','no'],['outputAmount','same'],['leakFreq','daily'],['wear','1'],['system','one']]){
        const pick=page.locator('[name=ans-'+k+'][value="'+v+'"]');
        if(await page.locator('[name=ans-'+k+']').count())await (await pick.count()?pick:page.locator('[name=ans-'+k+']').first()).check();}
      await page.setInputFiles('[data-slot=nobag]',png);await page.waitForSelector('[data-slot-kind=nobag].is-filled');
      await page.setInputFiles('[data-slot=window]',png);await page.waitForSelector('[data-slot-kind=window].is-filled');
      assert.equal(await page.locator('.cx-missing').count(),0,'complete: '+(await page.locator('.cx-missing').count()?await page.textContent('.cx-missing'):''));
      await page.click('[data-form=refer] button[value=submit]');await page.waitForSelector('h1 .cx-st-blue');
      await page.waitForFunction(()=>window.__DB.connect_episodes[0]&&window.__DB.connect_episodes[0].status==='submitted');
      let t=await tick();const sub=t.record.events.find(e=>e.to==='submitted');
      assert.deepEqual([sub.byName,sub.relayedByName,sub.via,sub.reason],['Test Community Nurse','Test Jason','email','Emailed by CommCare']);
      assert.ok(t.record.photos.length===2&&t.record.photos.every(p=>p.byName==='Test Community Nurse'&&p.channel==='shared'));n++;
      // The Stoma Care Team advises…
      const move=async(to,f)=>{await page.click('[data-status='+to+']');for(const [k,v] of Object.entries(f))await page.fill('#cx-dialog [name='+k+']',v);await ok();await page.waitForFunction(to=>window.__DB.connect_episodes[0].status===to,to);};
      await move('under_review',{reason:'Reading it',nextAction:'Advise'});
      const types=async()=>page.locator('[data-form=entry] [name=type] option').allTextContents();
      assert.deepEqual(await types(),['Reply','Specialist instructions','What they wrote'],'nothing to acknowledge yet');
      await page.selectOption('[data-form=entry] [name=type]','instruction');await page.fill('[data-form=entry] [name=text]','Use a seal ring');await page.check('[name=confirmShare]');
      await page.click('[data-form=entry] .cx-send');await page.waitForSelector('.cx-ev-instruction');
      await move('advice_issued',{reason:'Seal ring advised',nextAction:'Fit the seal ring',reassessAt:await page.evaluate(()=>{const d=new Date(Date.now()+2*864e5);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+'T09:00';})});
      assert.deepEqual(await types(),['Reply','Specialist instructions','What they wrote','They acknowledge the instructions','They carried out the instructions']);
      // …and CommCare email that it is done: one entry says so, and that the instructions arrived.
      const box=page.locator('[data-form=entry]');
      assert.equal(await box.locator('[data-cc-name]').isVisible(),false);assert.equal(await box.locator('[data-channel]').isVisible(),true);
      await page.selectOption('[data-form=entry] [name=type]','cc:implemented');
      assert.equal(await box.locator('[data-cc-name]').isVisible(),true);assert.equal(await box.locator('[data-channel]').isVisible(),false,'an email is always shared');
      assert.equal((await page.textContent('[data-compose-label]')).trim(),'What CommCare wrote in their email');assert.equal((await page.textContent('.cx-send')).trim(),'Add');
      assert.equal(await page.inputValue('[data-form=entry] [name=ccname]'),'Test Community Nurse');
      await page.click('.cx-send');assert.match(await page.textContent('[data-form=entry] .cx-err'),/Write what CommCare said they did/);
      assert.ok(!(await tick()).record.events.some(e=>e.type==='acknowledged'),'nothing half-saved');
      await page.fill('[data-form=entry] [name=text]','Seal ring fitted this morning, no leak since');
      await page.setInputFiles('[data-form=entry] [name=pics]',png);await page.waitForSelector('[data-pics] .cx-pend');
      const v0=(await tick()).version;await page.click('.cx-send');await saved(v0+1);
      t=await tick();const tail=t.record.events.slice(-2);
      assert.deepEqual(tail.map(e=>[e.type,e.byName,e.relayedByName,e.via]),[['acknowledged','Test Community Nurse','Test Jason','email'],['implemented','Test Community Nurse','Test Jason','email']]);
      assert.equal(tail[1].photoIds.length,1);assert.ok(await page.locator('.cx-ev-implemented.is-cc').count(),'shown on CommCare’s side');n++;
      await move('monitoring',{reason:'Carried out',nextAction:'Check it holds',reassessAt:await page.evaluate(()=>{const d=new Date(Date.now()+3*864e5);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')+'T09:00';})});
      await page.selectOption('[data-form=entry] [name=type]','cc:outcome');await page.fill('[data-form=entry] [name=text]','Dry for three days');await page.click('.cx-send');
      await page.waitForFunction(()=>window.__DB.connect_episodes[0].record.events.some(e=>e.type==='outcome'));
      await move('resolved',{reason:'Settled'});assert.match(await page.textContent('.cx-closed'),/kept here for reference/);n++;
      // The service stops by email: named, noted at once, and the patient leaves CommCare's side.
      await page.click('.cx-sub [data-pt]');await page.click('[data-act=mail-stop]');
      assert.match(await page.textContent('#cx-dialog'),/Record what CommCare North emailed/);
      await ok();assert.match(await err(),/Choose why the service stopped/);
      await page.check('#cx-dialog [name=reason][value=independent]');await ok();
      await page.waitForFunction(()=>window.__DB.connect_patient_files[0].record.referral.status==='stopped');
      r=(await file()).referral;assert.deepEqual([r.stoppedByName,r.stoppedRelayedByName,r.stoppedVia,r.stopNotedByName],['Test Community Nurse','Test Jason','email','Test Jason']);
      assert.match(await page.textContent('.cx-stopped'),/Test Community Nurse \(by email, logged by Test Jason\)/);
      await page.click('#cx-nav [data-go="refer"]');assert.match(await page.textContent('.cx-refer'),/No patient is referred to CommCare yet/);
      assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);n++;await ctx.close();}
    // 14. A ticket still open when CommCare stop the service: the Stoma Care Team can close it.
    {const EPID='30000000-0000-4000-8000-0000000000e2',day=new Date(Date.now()-864e5).toISOString().slice(0,10);
      const seed={connect_patient_files:[{patient_id:PT,version:1,record:{service:'North',referral:{status:'stopped',issuedBy:JASON.id,issuedByName:'Test Jason',issuedAt:Date.now()-9*864e5,
          stoppedOn:day,stoppedAt:Date.now()-864e5,stoppedBy:'x',stoppedByName:'Test Community Nurse',stoppedService:'North',stopReason:'carer',stopNote:'',openAtStop:['COM-2027-000043'],stopNotedAt:Date.now(),stopNotedByName:'Test Jason'}}}],
        connect_episodes:[{id:EPID,ref:'COM-2027-000043',patient_id:PT,status:'advice_issued',version:1,record:{id:EPID,ref:'COM-2027-000043',patientId:PT,category:'leakage',status:'advice_issued',level:'amber',priority:'soon',answers:{},flags:{},checklist:{},photos:[],openedAt:Date.now()-5*864e5,
          events:[{id:'e1',type:'opened',at:Date.now()-5*864e5,by:'x',byName:'Test Community Nurse',channel:'shared',text:'Ticket opened.'},{id:'e2',type:'instruction',at:Date.now()-4*864e5,by:JASON.id,byName:'Test Jason',channel:'shared',text:'Use a seal ring'}]}}]};
      const {page,ctx,errors}=await open(JASON,'live','#ep='+EPID,seed);
      await inLive(page);await page.waitForSelector('[data-act=close-stopped]');
      const next=await page.textContent('.cx-next');assert.match(next,/CommCare North stopped the service: A relative or carer now does it/);
      assert.deepEqual(await page.locator('.cx-moves [data-status]').evaluateAll(b=>b.map(x=>x.dataset.status)),['escalated'],'no step that waits on CommCare');
      assert.match(await page.textContent('[data-compose-label]'),/Add a note — CommCare no longer see this ticket/);
      await page.fill('[data-form=entry] [name=text]','Seen in clinic');await page.click('.cx-send');
      await page.waitForFunction(()=>window.__DB.connect_episodes[0].record.events.length===3);
      assert.equal((await DB(page,'connect_episodes'))[0].record.events[2].channel,'internal','CommCare would not see it even after a new referral');
      await page.click('[data-act=close-stopped]');await page.click('#cx-dialog button[value=ok]');assert.match(await page.textContent('#cx-dialog .cx-err'),/Say how it ended/);
      await page.fill('#cx-dialog [name=outcome]','Family manage well');await page.click('#cx-dialog button[value=ok]');
      await page.waitForFunction(()=>window.__DB.connect_episodes[0].status==='resolved');
      assert.match(await page.textContent('.cx-closed'),/kept here for reference/);assert.match(await page.textContent('.cx-next'),/Family manage well/);
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    // 15. The discharge letter itself: one letter, the newest finished one, read from the Stoma Roster only when opened.
    {const packed=html=>'GZ:'+require('node:zlib').gzipSync(html).toString('base64');
      const doc=t=>'<html><head><title>Letter</title></head><body><div class="WordSection1"><p>Dear Community Nurses,</p><p>'+t+'</p></div></body></html>';
      const row=(id,day,text,by)=>({id,patient_id:PT,created_at:'2026-12-'+day+'T10:00:00Z',letter_date:day+' December 2026',created_by_name:by,letter_html:packed(doc(text))});
      const letters=[row('l1','10','FIRSTLETTER 28 mm','Test Nurse'),row('l3','21','THIRDLETTER [stoma size]','Test Nurse'),row('l2','20','SECONDLETTER 32 mm','Other Nurse')];
      const seed={patient_discharge_letters:letters,connect_patient_files:[{patient_id:PT,version:1,record:{service:'North',referral:{status:'published',issuedBy:JASON.id,issuedByName:'Test Jason',issuedAt:Date.parse('2026-12-12T10:00:00Z'),
        atDischarge:true,independenceSummary:'',precautions:'',ackBy:null,ackByName:null,ackAt:null,history:[]},carePlans:[]}}]};
      const {page,ctx,errors}=await open(JASON,'live','#pt='+PT,seed);
      const card=page.locator('[data-letter]'),shown=()=>page.frameLocator('.cx-letter').locator('body').innerText(),says=re=>page.waitForFunction(r=>new RegExp(r).test((document.querySelector('[data-letter]')||{}).textContent||''),re.source);
      await inLive(page);await card.waitFor();
      assert.equal(await card.evaluate(d=>d.open),false);assert.match(await page.textContent('.cx-cc-card'),/They see the latest discharge letter only/);
      const reads=()=>page.evaluate(()=>window.__queries.filter(q=>q.table==='patient_discharge_letters').length),before=await reads();
      await card.locator('summary').click();await page.waitForSelector('.cx-letter');
      assert.match(await shown(),/SECONDLETTER 32 mm/);assert.ok(await reads()>before,'read when opened');
      let t=await card.textContent();
      assert.match(t,/20 December 2026 · Other Nurse/);assert.match(t,/Updated since the referral/);
      assert.match(t,/A newer letter \(21 December 2026 · Test Nurse\) is not finished, so CommCare still see this one\. Still to fill in: stoma size\./);
      assert.match(t,/1 earlier letter is in the Stoma Roster\. CommCare do not see it\./);
      assert.match(await page.getAttribute('.cx-letter','sandbox'),/^allow-same-origin allow-modals$/,'read only: no scripts');n++;
      // The nurse finishes the newer letter in its own tab and comes back: it takes over.
      await page.evaluate(h=>{window.__DB.patient_discharge_letters.find(l=>l.id==='l3').letter_html=h;document.dispatchEvent(new Event('visibilitychange'));},packed(doc('THIRDLETTER 30 mm')));
      await says(/2 earlier letters are in the Stoma Roster/);assert.match(await shown(),/THIRDLETTER 30 mm/);assert.doesNotMatch(await card.textContent(),/not finished/);n++;
      // Something else is recorded on the page: the letter stays open, and never goes into Connect's records.
      await page.click('.cx-issue summary');await page.fill('[name="sec-appliance"]','Test appliance');await page.fill('[name=summary]','Plan');await page.click('[data-form=plan] button.cx-btn-primary');
      await page.waitForFunction(()=>window.__DB.connect_patient_files[0].version===2);
      assert.equal(await card.evaluate(d=>d.open),true);assert.match(await shown(),/THIRDLETTER 30 mm/);
      assert.doesNotMatch(await page.evaluate(()=>JSON.stringify([window.__DB.connect_patient_files,window.__DB.connect_audit,Object.values(localStorage)])),/LETTER|WordSection1/);n++;
      // The connection fails: it says so, and trying again works.
      await page.click('#cx-nav [data-go="pts"]');await page.evaluate(()=>{window.__FAIL={patient_discharge_letters:1};});
      await page.click('[data-pt="'+PT+'"]');await card.locator('summary').click();await says(/The letter could not be opened\. Check the connection and try again\./);
      await page.click('[data-act=letter-again]');await page.waitForSelector('.cx-letter');assert.match(await shown(),/THIRDLETTER 30 mm/);n++;
      // Jason tries this patient in the demo as CommCare: one letter, and no word of another; nothing is kept in the browser.
      await page.evaluate(h=>{window.__DB.patient_discharge_letters.push({id:'l4',patient_id:window.__DB.patients[0].id,created_at:'2026-12-22T08:00:00Z',letter_date:'',created_by_name:'Test Nurse',letter_html:h});},packed(doc('FOURTHLETTER [stoma size]')));
      await page.selectOption('#cx-mode','demo');await page.selectOption('#cx-user','demo-chn');await page.click('.cx-home [data-act=open-ticket]');
      await page.fill('#cx-find-q','9000701L');await page.click('[data-act=open-yes]');await page.click('#cx-nav [data-go="pts"]');await page.click('[data-pt="'+PT+'"]');
      await page.waitForSelector('.cx-letter');t=await card.textContent();
      assert.match(await shown(),/THIRDLETTER 30 mm/);assert.doesNotMatch(t,/newer|earlier|not finished|FOURTH/i,'CommCare are not told of another letter: '+t);
      assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(Object.values(localStorage))),/LETTER|Liveone/);
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    // 16. The stoma belt and the bag come from the Stoma Roster. An easy problem a CommCare nurse wrote about, already put right,
    //     is recorded under their name: closed at once, nothing for the team to do, and the belt is not copied into Connect.
    {const seed={clinical_records:[{id:'c1',patient_id:PT,kind:'episode',record_date:'2026-12-01',created_at:'2026-12-01T09:00:00Z',appliances:[{stoma_uid:'base',appliances:['Salts NDS13'],accessories:['Stoma Belt'],changed_on:'2026-12-01'}]}],
        appointments:[{id:'a1',patient_id:PT,appt_date:'2026-12-10',created_at:'2026-12-01T09:00:00Z',status:'booked',appliances:'Closed Bag 57mm'}],
        connect_patient_files:[{patient_id:PT,version:1,record:{service:'North',referral:{status:'published',issuedBy:JASON.id,issuedByName:'Test Jason',issuedAt:Date.now()-864e5,atDischarge:true,independenceSummary:'',precautions:'',ackBy:null,ackByName:null,ackAt:null,history:[]},carePlans:[]}}]};
      const {page,ctx,errors}=await open(JASON,'live','#pt='+PT,seed);
      await inLive(page);await page.waitForSelector('.cx-cc-card');
      const facts=await page.textContent('#cx-main');assert.match(facts,/Salts NDS13/);assert.match(facts,/Stoma belt\s*On file \(01 Dec 2026\)/);
      await page.click('[data-go2=refer][data-pid]');await page.waitForSelector('.cx-refer');
      const appl=(await page.textContent('.cx-appl-now')).replace(/\s+/g,' ').trim();assert.equal(appl,'BagSalts NDS13 · one-piece (01 Dec 2026)Stoma beltYes, on file (01 Dec 2026)','the bag and the belt on file: '+appl);
      assert.match(await page.textContent('[data-q=belt]'),/A stoma belt is on file for Testa \(01 Dec 2026\)/);
      await page.check('[name=prob-leakage]');for(const [k,v] of [['colourNow','healthy'],['outputType','t5'],['outputAmount','same'],['opening','right'],['belt','no'],['third','yes'],['gas','no']])await page.check('[name=ans-'+k+'][value='+v+']');
      await page.click('button[value=fixed]');await page.waitForFunction(()=>/Name the CommCare nurse who emailed/.test(document.querySelector('.cx-refer .cx-send .cx-err').textContent));
      assert.equal((await DB(page,'connect_episodes')).length,0,'nothing saved without the name');
      await page.fill('[name=ccname]','Test Community Nurse');await page.click('button[value=fixed]');await page.waitForSelector('h1 .cx-st-done');
      await page.waitForFunction(()=>window.__DB.connect_episodes.length===1&&window.__DB.connect_episodes[0].status==='resolved');
      const e=(await DB(page,'connect_episodes'))[0].record;
      assert.deepEqual([e.outcome,e.fixed.causes,e.fixed.byName,e.fixed.relayedByName],['The stoma belt was not on.',['belt'],'Test Community Nurse','Test Jason']);
      // The ticket names the appliance that was on and the one on file; the lists themselves stay in the Stoma Roster.
      assert.deepEqual([e.answers.appliance,e.answers.applianceFile],['Salts NDS13','Salts NDS13']);
      assert.ok(!/onFile|NDS13/.test(JSON.stringify(await DB(page,'connect_patient_files')))&&!/onFile/.test(JSON.stringify(e)),'the bag and belt stay in the Stoma Roster');
      await page.waitForFunction(()=>window.__DB.connect_audit.some(a=>a.action==='episode.fixed'&&a.entry.byName==='Test Community Nurse'));
      await page.click('#cx-nav [data-go="dash"]');assert.ok(!(await page.textContent('#cx-main')).includes(e.ref),'nothing on Today');
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    // 17. A Roster patient with two stomas: the form says so and where each one is (as recorded there). One email about both becomes
    //     two tickets under the CommCare nurse's name: the complete one is submitted, the other one is kept as a draft.
    {const base=db(),seed={patients:[{...base.patients[0],stoma_location:'LIF',extra_stomas:[{uid:'u2',type:'Urostomy',location:'RIF',formed_date:'2026-11-01'}]},base.patients[1]],
        connect_patient_files:[{patient_id:PT,version:1,record:{service:'North',referral:{status:'published',issuedBy:JASON.id,issuedByName:'Test Jason',issuedAt:Date.now()-864e5,atDischarge:true,independenceSummary:'',precautions:'',ackBy:null,ackByName:null,ackAt:null,history:[]},carePlans:[]}}]};
      const {page,ctx,errors}=await open(JASON,'live','#pt='+PT,seed);await inLive(page);await page.waitForSelector('.cx-cc-card');
      assert.match(await page.textContent('#cx-main'),/2 stomas\s*End colostomy \(patient’s left side\)\s*Urostomy \(patient’s right side\)/);
      await page.click('[data-go2=refer][data-pid]');await page.waitForSelector('.cx-refer');assert.equal(await page.textContent('.cx-many'),'Testa has 2 stomas.');
      for(const v of ['End colostomy','Urostomy'])await page.check('[name=which][value="'+v+'"]');
      const say=async l=>{for(const [k,v] of l)await page.check('[name=ans-'+k+'][value="'+v+'"]');};
      await page.check('[name=prob-leakage]');await say([['colourNow','dusky'],['outputType','t4'],['outputAmount','same'],['leakFreq','daily'],['opening','tight'],['belt','none'],['third','yes'],['gas','no'],['system','one']]);
      await page.fill('[name=ans-describe]','The bag of the colostomy leaks at the lower edge every evening.');
      await page.fill('[name=ans-noticed]',await page.evaluate(()=>{const d=new Date(Date.now()-864e5);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');}));
      const png={name:'t.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64')};
      for(const k of ['nobag','window']){await page.setInputFiles('[data-slot='+k+']',png);await page.waitForSelector('[data-slot-kind='+k+'].is-filled');}
      await page.click('[data-act=part][data-stoma=Urostomy]');await say([['colourNow','healthy'],['urineLook','cloudy'],['outputAmount','same']]);
      await page.fill('[name=ccname]','Test Community Nurse');await page.click('[data-form=refer] button[value=submit]');await page.waitForFunction(()=>window.__DB.connect_episodes.length===2);
      const eps=await DB(page,'connect_episodes'),e=eps.map(x=>x.record);
      assert.deepEqual(eps.map((x,i)=>[x.status,x.version,e[i].answers.stoma,e[i].answers.where,e[i].answers.problems,e[i].photos.length,e[i].openedByName]),
        [['submitted',1,'End colostomy','left','leakage',2,'Test Community Nurse'],['draft',1,'Urostomy','right','output',0,'Test Community Nurse']],'one ticket for each stoma');
      assert.ok(new Set(eps.map(x=>x.id)).size===2&&new Set(eps.map(x=>x.ref)).size===2&&eps.every(x=>/^[0-9a-f-]{36}$/.test(x.id)),'each with its own id and number');
      const said=await page.textContent('#cx-status');assert.ok(said.includes(eps[0].ref+' submitted.')&&said.includes(eps[1].ref+' is saved as a draft: what is still missing is listed on the ticket.'),said);
      assert.ok(!/RIF|LIF/.test(JSON.stringify(await DB(page,'connect_patient_files'))),'where a stoma is stays in the Stoma Roster');
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    console.log('connect-live: '+n+' checks passed');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
