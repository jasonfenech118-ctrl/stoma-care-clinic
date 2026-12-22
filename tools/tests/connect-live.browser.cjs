// Stoma Care Connect live mode (Phase 3–5) against the in-memory Supabase stub.
// Synthetic patients only (made-up names / ID cards). Checks the access gate,
// live saving with UUIDs and versions, recording for CommCare, conflict reload,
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
    const ctx=await browser.newContext({viewport:{width:1300,height:900},acceptDownloads:true});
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
    await page.waitForFunction(()=>!!document.querySelector('#cx-strip.is-live'));
    assert.equal(await page.evaluate(()=>{const b=document.getElementById('cx-banner');return !b||b.hidden||!b.textContent.trim();}),true,'the Live strip carries no wording');n++;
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

    // 5. Record for CommCare: a phoned-in referral, saved with a UUID and both names.
    await page.click('#cx-relay');
    await page.fill('#cx-dialog [name=name]','Test Charge Nurse');await page.selectOption('#cx-dialog [name=service]','North');
    await page.check('#cx-dialog [name=charge]');await page.click('#cx-dialog button[type=submit]');
    assert.match(await page.textContent('#cx-relay'),/For Test Charge Nurse \(CommCare North\)/);
    // Recording for CommCare shows what CommCare sees: ＋ Open a ticket finds the patient by the ID card read out on the phone.
    assert.equal(await page.locator('#cx-nav [data-go="refer"]').count(),0,'no patient list to pick from');
    await page.click('#cx-nav [data-go="open"]');
    // CommCare's rule holds in Live: a Roster patient who is not referred to them is not on their list,
    // and the number is not looked up in the Stoma Roster (that is only Jason's demo test).
    const rosterReads=()=>page.evaluate(()=>window.__queries.filter(q=>q.table==='patients').length);
    const reads0=await rosterReads();
    await page.fill('#cx-find-q','9000702L');await page.waitForSelector('.cx-notfound');await page.waitForTimeout(300);
    assert.equal(await page.locator('.cx-real, .cx-real-note, .cx-looking').count(),0,'no Roster lookup in Live');
    assert.doesNotMatch(await page.textContent('#cx-found'),/Livetwo|Testb/);
    assert.equal(await rosterReads(),reads0,'the Stoma Roster was not searched');
    await page.fill('#cx-find-q','9000 701l');await page.waitForSelector('.cx-found-card');
    const found=await page.textContent('.cx-found-card');
    assert.match(found,/Testa Liveone/);assert.match(found,/End colostomy/);assert.match(found,/North · referral not yet acknowledged/);
    assert.match(found,/Are you sure you want to open a ticket for Testa Liveone\?/);
    await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-chosen');
    assert.equal(await page.locator('[data-form=refer] [name=patientId]').count(),0,'the patient is fixed by the search');
    await page.check('[data-form=refer] [name=prob-other]');
    await page.click('[data-form=refer] button[value=save]');
    await page.waitForFunction(()=>window.__DB.connect_episodes.length===1);
    const ep=(await DB(page,'connect_episodes'))[0];
    assert.match(ep.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,'real UUID');
    assert.match(ep.ref,/^COM-\d{4}-000001$/);assert.equal(ep.status,'draft');assert.equal(ep.version,1);
    const ev0=ep.record.events[0];assert.deepEqual([ev0.byName,ev0.relayedByName,ev0.via],['Test Charge Nurse','Test Jason','phone']);
    await page.waitForFunction(()=>window.__DB.connect_audit.some(a=>a.action==='episode.opened'&&a.entry.relayedByName==='Test Jason'));n++;
    // Stop recording for CommCare.
    await page.click('#cx-relay');assert.match(await page.textContent('#cx-relay'),/Record for CommCare/);n++;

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
      await page.waitForFunction(()=>!!document.querySelector('#cx-strip.is-live'),null,{timeout:10000});
      assert.doesNotMatch(await page.textContent('#cx-nav'),/Members/);
      assert.equal(await page.isVisible('#cx-user-wrap'),false);assert.equal(await page.isVisible('#cx-relay'),true);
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
      await page.waitForFunction(()=>!!document.querySelector('#cx-strip.is-live')&&/^Tickets/.test(document.querySelector('#cx-main h1')?.textContent||''),null,{timeout:10000});
      assert.equal(await page.inputValue('#cx-mode'),'live');
      assert.equal(await page.getAttribute('#cx-nav [data-go="eps"]','aria-current'),'page','the Tickets tab is current');
      assert.deepEqual(errors,[]);n++;await ctx.close();}
    console.log('connect-live: '+n+' checks passed');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
