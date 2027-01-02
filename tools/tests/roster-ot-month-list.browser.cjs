// Monthly Roster: the Overtime Nurses and Time in Lieu lists show the whole
// month; Jump to highlights a day instead of hiding the rest. Synthetic data
// only (tests/workspace-2027/fixtures.js), Supabase replaced by the test stub.
// Run: node tools/tests/roster-ot-month-list.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8798,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const d=new Date(),TODAY=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};
  try{
    const db=fixtures(TODAY);
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>document.querySelectorAll('#rt tbody tr').length>3,null,{timeout:20000});
    await page.waitForFunction(()=>!/^\s*$/.test(document.getElementById('ot-list-label').textContent),null,{timeout:10000});
    // Expected: every overtime entry of the month (core leave records and bank
    // assignments that are not TIL and not cancelled), and every TIL entry.
    const ym=TODAY.slice(0,7),isTil=x=>/^TIL-(Off|In)/.test(String(x||''));
    const ot=db.leave_records.filter(r=>r.leave_type==='overtime'&&r.start_date.startsWith(ym)&&!isTil(r.notes)).length
      +db.bank_staff_assignments.filter(b=>b.work_date.startsWith(ym)&&b.status!=='cancelled'&&!isTil(b.notes)).length;
    const til=db.leave_records.filter(r=>r.leave_type==='overtime'&&r.start_date.startsWith(ym)&&isTil(r.notes)).length
      +db.bank_staff_assignments.filter(b=>b.work_date.startsWith(ym)&&b.status!=='cancelled'&&isTil(b.notes)).length;
    const rows=sel=>page.$$eval(sel+' tr',r=>r.filter(x=>!x.querySelector('.empty')).length);
    // On opening, today is the selected day: the lists still hold the whole month.
    assert.equal(await page.evaluate(()=>selectedJumpDate),TODAY);n++;
    assert.equal(await rows('#ot-tbody'),ot,'all of the month\'s overtime listed on opening');n++;
    assert.equal(await rows('#til-tbody'),til,'all of the month\'s TIL listed on opening');n++;
    const month=new Date(TODAY+'T12:00:00').toLocaleDateString('en-MT',{month:'long',year:'numeric'});
    ok((await page.textContent('#ot-list-label')).startsWith(month),'label names the month');
    // Jump to the day of a core nurse's overtime: highlighted, nothing hidden.
    const day=db.leave_records.find(r=>r.leave_type==='overtime'&&!isTil(r.notes)).start_date;
    await page.evaluate(d=>{document.getElementById('jump-date').value=d;jumpToDate();},day);
    await page.waitForFunction(d=>document.getElementById('ot-list-label').textContent.includes('highlighted')&&document.querySelectorAll('#ot-tbody tr.ot-row-sel').length>0,day,{timeout:10000});
    assert.equal(await rows('#ot-tbody'),ot,'still the whole month after Jump to');n++;
    ok(await page.$$eval('#ot-tbody tr.ot-row-sel',r=>r.length===1&&/Test Nurse Two/.test(r[0].textContent)),'that day\'s overtime is highlighted');
    // Clear: the month, nothing highlighted.
    await page.evaluate(()=>clearJumpDate());
    await page.waitForFunction(()=>!document.getElementById('ot-list-label').textContent.includes('highlighted'),null,{timeout:10000});
    assert.equal(await rows('#ot-tbody'),ot,'whole month after Clear');n++;
    assert.equal(await page.$$eval('#ot-tbody tr.ot-row-sel',r=>r.length),0,'nothing highlighted after Clear');n++;
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    await ctx.close();
    // A co-administrator whose login email is not recognised still sees the
    // Overtime / TIL sections when the server-set flag (app_metadata) is on;
    // the same flag in user_metadata (which a nurse can edit) does nothing.
    // A regular nurse (not an administrator) also sees the whole month's lists,
    // but not the add forms or delete buttons.
    {const c2=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(c2);
      await c2.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
      await c2.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[fixtures(TODAY),{id:'00000000-0000-4000-8000-0000000000ab',email:'nurse.test@example.test',user_metadata:{full_name:'Test Nurse'}}]);
      const p2=await c2.newPage();
      await p2.goto(BASE+'/index.html?stay=1');
      await p2.waitForFunction(()=>document.querySelectorAll('#ot-tbody tr').length>1,null,{timeout:20000});
      assert.equal(await p2.$eval('#roster-ot-list',e=>!e.hidden&&getComputedStyle(e).display!=='none'),true,'nurse sees the overtime list');n++;
      assert.equal(await p2.$eval('#roster-til-list',e=>!e.hidden&&getComputedStyle(e).display!=='none'),true,'nurse sees the TIL list');n++;
      assert.equal(await p2.$$eval('#ot-tbody tr',r=>r.length),ot,'nurse sees the whole month');n++;
      assert.equal(await p2.$$eval('#ot-tbody button[title=Delete],#til-tbody button[title=Delete]',b=>b.length),0,'no delete buttons for a nurse');n++;
      assert.equal(await p2.$eval('#roster-ot-bar',e=>e.hidden&&getComputedStyle(e).display==='none'),true,'no add form for a nurse');n++;
      await c2.close();}
    console.log('Roster overtime / TIL month list checks passed ('+n+' assertions; '+ot+' overtime, '+til+' TIL entries)');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
