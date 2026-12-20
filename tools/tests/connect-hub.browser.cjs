// Stoma Roster 💬 CommCare communication hub: shown only for Connect accounts,
// lists tickets as Needs review / Pending / Closed, counts what needs review, and
// raises a live alert for a new ticket or someone else's change (not your own).
// Synthetic data only. Run: node tools/tests/connect-hub.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8811,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const iso=n=>{const x=new Date(Date.now()+n*864e5);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
const OTHER='00000000-0000-4000-8000-0000000000b1';
const ep=(n,status,pid,by)=>({id:'40000000-0000-4000-8000-00000000000'+n,ref:'COM-2027-00000'+n,patient_id:pid,category:'appliance_leakage',status,
  created_at:'2027-01-0'+n+'T09:00:00Z',created_by:by||OTHER,updated_at:'2027-01-0'+n+'T09:00:00Z',updated_by:by||OTHER});
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  async function open(role,url){
    const db=fixtures(iso(0));
    db.patients.push({id:'ph01',first_name:'Test',surname:'Hubone',id_card:'9001201T'},{id:'ph02',first_name:'Test',surname:'Hubtwo',id_card:'9001202T'});
    db.connect_episodes=[ep(1,'submitted','ph01'),ep(2,'awaiting_info','ph02'),ep(3,'resolved','ph01'),ep(4,'escalated','ph02')];
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>/supabase-js/.test(r.request().url())?r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'}):r.abort());
    await ctx.addInitScript(([db,user,role])=>{window.__DB=JSON.parse(sessionStorage.getItem('db')||'null')||db;window.__AUTH={user};window.__RPC={connect_me:()=>({data:{role,is_owner:true},error:null})};},[db,JASON,role]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    await page.goto(BASE+(url||'/index.html?stay=1'));
    if(!url)await page.waitForFunction(()=>window.ConnectHub&&typeof SB!=='undefined',null,{timeout:20000});
    return {page,ctx,errors};
  }
  try{
    {const {page,ctx,errors}=await open(null);await page.waitForTimeout(1500);
      assert.equal(await page.isVisible('#connect-btn'),false,'no Connect access: no button');n++;assert.deepEqual(errors,[]);await ctx.close();}
    const {page,ctx,errors}=await open('stoma_admin');
    await page.waitForFunction(()=>document.getElementById('connect-btn').style.display===''&&document.getElementById('connect-badge').textContent==='2',null,{timeout:10000});
    assert.equal(await page.locator('.connect-alert').count(),0,'first visit: no flood of old alerts');n++;
    await page.click('#connect-btn');await page.waitForSelector('#connect-hub[open]');
    const sums=await page.$$eval('#connect-hub summary',x=>x.map(y=>y.textContent));
    assert.deepEqual(sums,['Needs review (2)','Pending (1)','Closed (1)']);n++;
    assert.match(await page.textContent('#connect-hub .ch-review'),/COM-2027-000001 · Test Hubone · 9001201T/);n++;
    const [pop]=await Promise.all([ctx.waitForEvent('page'),page.click('#connect-hub [data-open$="000004"]')]);
    assert.match(pop.url(),/stoma-care-connect\.html#ep=40000000-0000-4000-8000-000000000004/);n++;await pop.close();
    await page.click('#connect-hub [data-hub-close]');
    // A new ticket from someone else arrives → live alert, badge goes up.
    await page.evaluate(e=>{window.__DB.connect_episodes.push(e);return ConnectHub.refresh();},ep(5,'submitted','ph02'));
    await page.waitForSelector('.connect-alert');
    assert.match(await page.textContent('.connect-alert'),/New CommCare ticket.*COM-2027-000005.*Test Hubtwo/s);n++;
    assert.equal(await page.textContent('#connect-badge'),'3');n++;
    // Someone else changes a ticket → alert; my own change → no alert.
    await page.evaluate(()=>{const e=window.__DB.connect_episodes.find(x=>x.ref==='COM-2027-000002');e.status='monitoring';return ConnectHub.refresh();});
    await page.waitForFunction(()=>/now Monitoring/.test(document.getElementById('connect-alerts').textContent));n++;
    await page.evaluate(id=>{const e=window.__DB.connect_episodes.find(x=>x.ref==='COM-2027-000001');e.status='under_review';e.updated_by=id;return ConnectHub.refresh();},JASON.id);
    assert.doesNotMatch(await page.textContent('#connect-alerts'),/COM-2027-000001/,'own change: no alert');n++;
    // Alerts stay until dismissed; Dismiss removes one.
    const before=await page.locator('.connect-alert').count();await page.locator('.connect-alert .ca-close').first().click();
    assert.equal(await page.locator('.connect-alert').count(),before-1);n++;
    // The alert's 🪪 Profile opens the patient profile, which has its own 💬 button
    // listing only that patient's tickets.
    await page.locator('.connect-alert',{hasText:'COM-2027-000002'}).locator('.ca-pt').click();
    await page.waitForFunction(()=>/Hubtwo/.test((document.querySelector('#page-patient-record .psm-head')||{}).textContent||''),null,{timeout:15000});
    await page.waitForFunction(()=>{const b=document.querySelector('.connect-pt-btn .cpb-n');return b&&!b.hidden&&b.textContent==='3 open';},null,{timeout:10000});n++;
    assert.equal(await page.$eval('.connect-pt-btn .cpb-n',b=>b.classList.contains('is-review')),true,'a ticket needs review: red count');n++;
    await page.click('.connect-pt-btn');await page.waitForSelector('#connect-hub[open]');
    assert.match(await page.textContent('#connect-hub-h'),/Test Hubtwo/);
    assert.deepEqual(await page.$$eval('#connect-hub [data-open]',x=>x.map(y=>y.querySelector('b').textContent).sort()),['COM-2027-000002','COM-2027-000004','COM-2027-000005'],'only this patient');n++;
    const [pnew]=await Promise.all([ctx.waitForEvent('page'),page.click('#connect-hub [data-new]')]);
    assert.match(pnew.url(),/stoma-care-connect\.html#pt=ph02$/);n++;await pnew.close();
    // A ticket change elsewhere updates the profile button live.
    await page.evaluate(()=>{const e=window.__DB.connect_episodes.find(x=>x.ref==='COM-2027-000002');e.status='resolved';e.updated_by='x';return ConnectHub.refresh();});
    await page.waitForFunction(()=>document.querySelector('.connect-pt-btn .cpb-n').textContent==='2 open',null,{timeout:5000});n++;
    await page.waitForFunction(()=>[...document.querySelectorAll('#connect-hub [data-open] b')].length===3&&/Resolved/.test(document.querySelector('#connect-hub .ch-closed').textContent),null,{timeout:5000});n++;
    await page.click('#connect-hub [data-hub-close]');
    // A reload does not repeat alerts already seen.
    await page.locator('.connect-alert .ca-close').evaluateAll(b=>b.forEach(x=>x.click()));
    await page.evaluate(()=>sessionStorage.setItem('db',JSON.stringify(window.__DB)));
    await page.reload();await page.waitForFunction(()=>window.ConnectHub&&document.getElementById('connect-badge').textContent==='2',null,{timeout:10000});
    await page.waitForTimeout(800);assert.equal(await page.locator('.connect-alert').count(),0,'no repeat after reload');n++;
    assert.deepEqual(errors,[]);await ctx.close();
    // Stoma Roster 2027: the entry sits in the left sidebar; hidden without access.
    {const {page,ctx,errors}=await open(null,'/prototypes/workspace-2027.html');
      await page.waitForSelector('#v2-nav .v2-area-tab',{timeout:20000});await page.waitForTimeout(1200);
      assert.equal(await page.isVisible('#v2-connect'),false,'2027 without access: hidden');n++;assert.deepEqual(errors,[]);await ctx.close();}
    {const {page,ctx,errors}=await open('stoma_admin','/prototypes/workspace-2027.html');
      await page.waitForSelector('#v2-connect',{state:'visible',timeout:20000});
      assert.equal(await page.$eval('#v2-connect',b=>!!b.closest('#v2-nav')),true,'in the left navigation');n++;
      await page.waitForFunction(()=>document.getElementById('v2-connect-count').textContent==='2'&&!document.getElementById('v2-connect-count').hidden);n++;
      await page.click('#v2-connect');await page.waitForSelector('#connect-hub[open]');
      const [pop]=await Promise.all([ctx.waitForEvent('page'),page.click('#connect-hub [data-open$="000004"]')]);
      assert.match(pop.url(),/prototypes\/stoma-care-connect\.html#ep=40000000-0000-4000-8000-000000000004/);n++;await pop.close();
      await page.locator('#connect-hub .ch-prof').first().click();
      await page.waitForFunction(()=>!document.querySelector('#connect-hub[open]')&&/Test Hub(one|two)/.test(document.querySelector('.v2-main').textContent),null,{timeout:10000});n++;
      await page.evaluate(e=>{window.__DB.connect_episodes.push(e);return ConnectHub.refresh();},ep(6,'submitted','ph01'));
      await page.waitForSelector('.connect-alert');assert.match(await page.textContent('.connect-alert'),/COM-2027-000006/);n++;
      assert.deepEqual(errors,[]);await ctx.close();}
    console.log('connect-hub: '+n+' checks passed');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
