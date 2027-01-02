// Stoma Roster 2027 V2 — browser tests (real Chromium via Playwright).
// Synthetic data only (tests/workspace-2027/fixtures.js). Supabase is replaced
// by tests/workspace-2027/sbstub.js; nothing reaches the real database.
//   node tests/workspace-2027/run.cjs            (needs: npm i playwright; the Connect
//   accessibility test also needs axe-core on NODE_PATH)
// Covers the current preview and the Classic app with synthetic records.
'use strict';
const {chromium}=require('playwright');
const fs=require('fs'),vm=require('vm'),zlib=require('zlib');
const path=require('path'),http=require('http'),{spawn}=require('child_process');
const ROOT=path.resolve(__dirname,'../..');
const PORT=Number(process.env.WS_TEST_PORT||8790);
const BASE='http://127.0.0.1:'+PORT;
const STUB=path.join(__dirname,'sbstub.js');
const fixtures=require('./fixtures.js'),{SCHEMA,BEFORE_SQL,unknown}=require('./schema.js');
const localToday=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const TODAY=localToday();
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
const BEFORE_LAUNCH='2026-12-20T10:00:00Z',AFTER_LAUNCH='2027-01-01T08:00:00Z';
const OTHER={id:'00000000-0000-4000-8000-000000000099',email:'nurse.test@example.test',user_metadata:{full_name:'Test Nurse'}};
const PAGE=BASE+'/prototypes/workspace-2027.html';
const PREF='sr2027-pref:'+JASON.id;
const ROUTES=['overview','patients','appointments','care','roster','inventory','analytics','admin'];
const SHOTS=process.env.WS_SHOTS||'';

/* ---------- tiny harness ---------- */
const results=[];let browser,server,refused=[];
const only=process.env.WS_ONLY?new RegExp(process.env.WS_ONLY,'i'):null;
// WS_SHARD=1/4 … 4/4 runs every fourth test: start the parts together, each with its own WS_TEST_PORT.
const [shard,shards]=(process.env.WS_SHARD||'1/1').split('/').map(Number);let seen=0;
async function test(name,fn){
  if(only&&!only.test(name))return;
  if(seen++%shards!==shard-1)return;
  const t0=Date.now();refused=[];
  // The 2027 page may ask only for columns the real tables have: a wrong name is an empty list to the nurse.
  try{await fn();if(refused.length)throw new Error([...new Set(refused)].join('; '));results.push({name,ok:true});console.log('PASS',name,'('+(Date.now()-t0)+' ms)');}
  catch(e){results.push({name,ok:false,err:e});console.log('FAIL',name,'\n   ',String(e&&e.stack||e).split('\n').slice(0,4).join('\n    '));}
}
function assert(c,msg){if(!c)throw new Error(msg||'assertion failed');}
function eq(a,b,msg){if(JSON.stringify(a)!==JSON.stringify(b))throw new Error((msg||'not equal')+': got '+JSON.stringify(a)+', want '+JSON.stringify(b));}
async function until(fn,ms,msg){const end=Date.now()+(ms||5000);let last;while(Date.now()<end){try{last=await fn();if(last)return last;}catch(e){last=e;}await new Promise(r=>setTimeout(r,50));}throw new Error((msg||'timed out')+(last instanceof Error?': '+last.message:''));}

async function newPage(opt={}){
  const ctx=await (opt.browser||browser).newContext({viewport:opt.viewport||{width:1280,height:800},reducedMotion:opt.motion||'reduce',hasTouch:!!opt.touch,isMobile:!!opt.mobile,
    timezoneId:opt.timezone||'Europe/Malta',locale:opt.locale||'en-GB',acceptDownloads:!!opt.downloads});
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{const u=r.request().url();if(/supabase-js/.test(u))return r.fulfill({path:STUB,contentType:'text/javascript'});return r.abort();});
  if(!opt.closed)await require('../open-shared-pages.cjs')(ctx);   // closed: the old version closed, as it is live
  const db=fixtures(TODAY);
  if(opt.tweak)opt.tweak(db);   // extra synthetic records for one test
  const wrong=unknown(db);if(wrong.length)throw new Error('The made-up records use columns the real tables do not have: '+wrong.join(', '));
  await ctx.addInitScript(([db,user,delay,first,schema])=>{
    window.__DB=db;
    if(/\/workspace-2027\.html$/.test(location.pathname))window.__SCHEMA=schema;
    // The signed-in account survives reloads within a test (like a real session).
    let u;try{const s=sessionStorage.getItem('__testUser');u=s?JSON.parse(s):undefined;}catch(e){}
    window.__AUTH={user:u===undefined?user:u};
    window.__DELAY=delay||0;
    if(first)for(const [k,v] of Object.entries(first)){try{if(!sessionStorage.getItem('__seeded'))localStorage.setItem(k,v);}catch(e){}}
    try{sessionStorage.setItem('__seeded','1');}catch(e){}
  },[db,opt.user===undefined?JASON:opt.user,opt.delay||0,opt.storage||null,SCHEMA]);
  // Launch (1 Jan 2027 00:01 Malta): tests about who may use 2027 pin the clock
  // before or after it, so they keep meaning the same thing on any date.
  if(opt.at)await ctx.clock.setFixedTime(new Date(opt.at));
  const page=await ctx.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&/^refused: column /.test(m.text()))refused.push(m.text());
    if(m.type()==='error'&&!/Failed to load resource|net::ERR/.test(m.text()))errors.push('console: '+m.text());});
  return {ctx,page,errors,db};
}
async function openWs(page,url){
  await page.goto(url||PAGE);await page.waitForSelector('#v2-h1',{timeout:8000});
  if(!url||!/#/.test(url))await page.waitForSelector('[data-metric="appointments"]',{timeout:8000});
}
const mobileView=page=>page.evaluate(()=>matchMedia('(max-width:760px)').matches);
const ROUTE_PAGES={patients:'patients',appointments:'appointments',care:'handover',roster:'roster',inventory:'ordering',analytics:'analytics',admin:'admin'};
// Daily Clinic, Monthly Roster, Weekly MML and Patient Registry open the original pages from the menu;
// the 2027 summary views behind them are still tested directly.
const SUMMARY_ROUTES=['patients','appointments','roster','inventory'];
async function go(page,id){
  if(SUMMARY_ROUTES.includes(id)){await page.evaluate(r=>WS2027._openSummary(r),id);return;}
  const mobile=await mobileView(page),shortcut=page.locator('#v2-bottom [data-nav="'+id+'"]');
  if(mobile&&await shortcut.count())await shortcut.click();
  else{
    if(mobile)await page.click('#v2-menu-btn');
    if(id==='overview')await page.click('#v2-nav [data-area="today"]');
    else{
      const item=page.locator('#v2-nav [data-area-page="'+ROUTE_PAGES[id]+'"]');
      const group=item.locator('xpath=ancestor::div[contains(@class,"v2-area-group")]').locator('[data-area]');
      if(await group.getAttribute('aria-expanded')==='false')await group.click();
      await item.click();
    }
  }
  // The care route is only an address: it opens the Handover of the current version, inside 2027.
  await until(()=>page.evaluate(id=>window.WS2027._state().current===id,id==='care'?'page':id),4000,'open '+id);
}
const noHScroll=page=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
const bodyText=page=>page.evaluate(()=>document.body.innerText);
const wsText=page=>page.textContent('#workspace');
const shot=async(page,name)=>{if(SHOTS){await page.waitForTimeout(300);await page.screenshot({path:path.join(SHOTS,name+'.png')});}};
async function touchDrag(page,from,to,steps,cancel){
  const c=await page.context().newCDPSession(page);
  const pt=(x,y)=>[{x:Math.round(x),y:Math.round(y),id:1}];
  await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pt(from.x,from.y)});
  for(let i=1;i<=steps;i++)await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:pt(from.x+(to.x-from.x)*i/steps,from.y+(to.y-from.y)*i/steps)});
  await c.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
  await page.waitForTimeout(150);
}
const center=async(page,sel)=>{const b=await page.locator(sel).boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2};};
const nodePos=(page,id)=>page.$eval('[data-node="'+id+'"]',el=>({x:el.offsetLeft,y:el.offsetTop}));
const pref=page=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)||'{}'),PREF);
// The same roster rules as the page, run here in Node on the fixtures.
const addDay=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*864e5).toISOString().slice(0,10);
// Follow-ups to book, written out from the Follow-up Planning rule (not the page's code):
// active, review month this month or earlier, and no booked appointment from today on.
function expectedFollowups(db,today){
  const now=+today.slice(0,4)*100+ +today.slice(5,7);
  const booked=new Set(db.appointments.filter(a=>a.appt_date>=today&&a.status==='booked').map(a=>a.patient_id));
  return db.patients.filter(p=>!p.archived&&(p.followup_status||'active')==='active'&&p.followup_due_month&&p.followup_year&&p.followup_year*100+p.followup_due_month<=now&&!booked.has(p.id))
    .map(p=>({id:p.id,owner:p.followup_owner||'Common',overdue:p.followup_year*100+p.followup_due_month<now}));
}
function rosterModule(){const ctx={window:{}};vm.runInNewContext(fs.readFileSync(path.join(ROOT,'assets/workspace-2027/roster.js'),'utf8'),ctx);return ctx.window.WSRoster;}

/* ---------- server ---------- */
function startServer(){
  return new Promise((resolve,reject)=>{
    server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
    const t0=Date.now();
    (function ping(){http.get(BASE+'/build.json',r=>{r.resume();resolve();}).on('error',()=>{if(Date.now()-t0>10000)reject(new Error('server did not start'));else setTimeout(ping,150);});})();
  });
}

(async()=>{
  await startServer();
  const LAUNCH=process.env.WS_CHROMIUM_PATH?{executablePath:process.env.WS_CHROMIUM_PATH}:{};
  browser=await chromium.launch(LAUNCH);
  // Dates typed by hand, key by key, as a nurse does: in a browser set to day, month, year like the clinic's computers.
  // (Filling a field from a test sets the whole date at once, which never shows a fault of typing.)
  let british;
  const typingPage=async opt=>{
    british=british||await chromium.launch({...LAUNCH,env:{...process.env,LANGUAGE:'en_GB',LC_ALL:'en_GB.UTF-8'}});
    const r=await newPage({...opt,browser:british}),probe=await r.ctx.newPage();
    await probe.setContent('<input type="date" id="d">');await probe.focus('#d');await probe.keyboard.type('01022026');
    const got=await probe.inputValue('#d');await probe.close();
    assert(['2026-02-01','2026-01-02'].includes(got),'a date can be typed here: '+got);const dayFirst=got==='2026-02-01';
    const dm=d=>dayFirst?d.slice(8,10)+d.slice(5,7):d.slice(5,7)+d.slice(8,10);
    // where: the page or the frame inside it; year: how much of the year is typed (4, 2 for "26", or fewer digits left unfinished).
    r.typeDate=async(where,sel,iso,{year=4,delay=45}={})=>{await where.focus(sel);await r.page.keyboard.type(dm(iso)+(year===2?iso.slice(2,4):iso.slice(0,year)),{delay});};
    r.focused=where=>where.evaluate(()=>{const a=document.activeElement;return a.dataset.field||a.id||a.name||a.className||a.tagName;});
    r.notes=where=>where.evaluate(()=>[...document.querySelectorAll('.date-note')].map(x=>x.textContent));
    return r;
  };

  /* ===== access and sessions ===== */
  await test('loads for Jason without errors; the overview shows the real figures',async()=>{
    const {page,errors,ctx,db}=await newPage();await openWs(page);
    eq(await page.locator('#v2-nav [data-area]').count(),12,'all sidebar sections (incl. Stoma Library and the owner-only Stoma Vision)');
    const fig=id=>page.textContent('[data-metric="'+id+'"] strong');
    eq(await fig('appointments'),String(db.appointments.filter(a=>a.appt_date===TODAY&&a.status!=='cancelled').length),'appointments today');
    eq(await fig('inpatients'),String(db.patients.filter(p=>p.is_inpatient).length),'inpatient reviews');
    eq(await fig('tomorrow'),String(db.appointments.filter(a=>a.appt_date===addDay(TODAY,1)&&a.status!=='cancelled').length),'booked for tomorrow');
    eq(await page.locator('[data-metric="awaiting"]').count(),0,'follow-ups are counted once, in To do');
    const R=rosterModule(),y=+TODAY.slice(0,4),m=+TODAY.slice(5,7)-1;
    const duty=R.onDuty(R.month(y,m,{staff:db.staff,roster:db.roster,bank:db.bank_staff_assignments,overtime:db.leave_records,holidays:[]},{isAdmin:true}),TODAY).length;
    eq(await page.getAttribute('[data-metric="duty"]','data-count'),String(duty),'staff on duty (same rules as the current roster)');
    assert(/Test Person08/.test(await page.textContent('[data-widget="clinic"]')),"today's clinic lists the patient");
    await shot(page,'desktop-overview');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('another nurse is refused, loads no data and is sent back to the current version',async()=>{
    const {page,ctx}=await newPage({user:OTHER,at:BEFORE_LAUNCH});
    await page.route(/index\.html/,r=>r.fulfill({body:'<!doctype html><title>current</title><p>current version</p>',contentType:'text/html'}));
    await page.goto(PAGE);
    await until(()=>page.textContent('#ws-gate').then(t=>/Returning to Stoma Roster/.test(t)),4000,'refusal shown');
    eq(await page.$$eval('#v2-nav [data-nav]',c=>c.length),0,'no navigation built');
    assert(!/2027|preview/i.test((await page.title())+' '+await bodyText(page)),'no preview branding');
    eq(await page.evaluate(()=>window.__queries.length),0,'no database query made');
    await page.waitForURL(/index\.html\?stay=1/,{timeout:5000});await ctx.close();
  });
  await test('signed out: asks to sign in and loads nothing',async()=>{
    const {page,ctx}=await newPage({user:null});await page.goto(PAGE);
    await until(()=>page.textContent('#ws-gate').then(t=>/signed out/i.test(t)),4000,'sign-in prompt');
    eq(await page.evaluate(()=>window.__queries.length),0,'no query');
    assert(await page.isHidden('#ws-app'),'app hidden');await ctx.close();
  });
  await test('session expiry wipes the page (server says the token expired)',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await go(page,'patients');
    await until(()=>wsText(page).then(t=>/Test Person01/.test(t)),4000,'patients shown');
    await page.evaluate(()=>{window.__AUTH.expired=true;return WS2027._recheck();});
    await until(()=>page.textContent('#ws-gate').then(t=>/signed out/i.test(t)),3000,'locked');
    assert(!/Test Person/.test(await bodyText(page)),'no patient left on the page');
    eq(await page.evaluate(()=>WSData.patients().then(()=>'loaded',e=>e.message)),'Not signed in','data layer closed');await ctx.close();
  });
  await test('offline is not treated as signed out',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    await page.evaluate(()=>{window.__AUTH.offline=true;return WS2027._recheck();});
    await page.waitForTimeout(200);
    assert(await page.isVisible('#ws-app'),'still open');assert(/Offline/.test(await page.textContent('#status')),'offline note');await ctx.close();
  });
  await test('sign-out event and sign-out in another tab both lock the page',async()=>{
    let {page,ctx}=await newPage();await openWs(page);
    await page.evaluate(()=>window.__authEmit('SIGNED_OUT',null));
    await until(()=>page.isHidden('#ws-app'),2000,'locked after sign-out');
    assert(!/Test Person/.test(await page.textContent('#workspace')),'workspace cleared');await ctx.close();
    ({page,ctx}=await newPage());await openWs(page);
    await page.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{key:'sb-gkixdimdmechujeqzfkl-auth-token',newValue:null})));
    await until(()=>page.isHidden('#ws-app'),2000,'locked after other-tab sign-out');await ctx.close();
  });
  await test('another account signing in on the same device closes the preview',async()=>{
    const {page,ctx}=await newPage({at:BEFORE_LAUNCH});await page.route(/index\.html/,r=>r.fulfill({body:'ok',contentType:'text/html'}));await openWs(page);
    await page.evaluate(()=>document.getElementById('v2-search').click());await page.waitForSelector('#v2-palette[open]');
    await page.evaluate(o=>window.__authEmit('SIGNED_IN',{user:o}),OTHER);
    await until(()=>page.textContent('#ws-gate').then(t=>/Returning to Stoma Roster/.test(t)),2000,'closed for other account');
    assert(!/Test Person/.test(await bodyText(page)),'no data left');eq(await page.evaluate(()=>document.getElementById('v2-palette').open),false,'search closed');await ctx.close();
  });
  await test('data that arrives after sign-out is discarded',async()=>{
    const {page,ctx}=await newPage({delay:600});await page.goto(PAGE);
    await page.waitForSelector('#v2-h1');
    await page.evaluate(()=>window.__authEmit('SIGNED_OUT',null));
    await page.waitForTimeout(1500);
    assert(!/Test Person|\b61\b/.test(await page.textContent('#workspace')),'late results not shown');await ctx.close();
  });

  /* ===== navigation ===== */
  await test('opens every workspace from the sidebar: heading focused, breadcrumbs, current page marked',async()=>{
    const {page,errors,ctx}=await newPage();await openWs(page);
    for(const id of ROUTES.slice(1)){
      await go(page,id);
      eq(await page.evaluate(()=>document.activeElement&&document.activeElement.id),'v2-h1','focus on the workspace heading');
      eq(await page.getAttribute('#v2-nav [aria-current="page"]','data-area-page'),ROUTE_PAGES[id],'current page marked');
      assert(!/Workspace \//.test(await page.evaluate(()=>document.body.innerText)),'no "Workspace / …" wording above the title');
      eq(await page.$$eval('#workspace > .v2-page',x=>x.length),1,'one page on screen');
    }
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Back and browser back keep each page as it was',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await go(page,'patients');
    await page.fill('input[aria-label="Search patients"]','Person0');await page.selectOption('select[aria-label="Follow-up status"]','Active follow-up');
    const count=await page.textContent('#workspace .v2-page [role=status]');
    await page.click('.ws-row >> nth=0');await page.waitForSelector('text=Open the full record');
    await page.click('.v2-back');await page.waitForSelector('input[aria-label="Search patients"]');
    eq(await page.inputValue('input[aria-label="Search patients"]'),'Person0','search kept');
    eq(await page.textContent('#workspace .v2-page [role=status]'),count,'filtered list kept');
    await go(page,'care');await page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');
    await page.goBack();await page.waitForSelector('input[aria-label="Search patients"]');
    eq(await page.inputValue('input[aria-label="Search patients"]'),'Person0','kept after browser back');
    await page.goBack();await until(()=>page.evaluate(()=>WS2027._state().current==='overview'),3000,'one more Back reaches the overview');
    await ctx.close();
  });
  await test('repeated navigation stays stable (no errors, no piled-up pages)',async()=>{
    const {page,errors,ctx}=await newPage();await openWs(page);
    for(let i=0;i<4;i++)for(const id of ['patients','care','appointments','analytics','roster']){await go(page,id);}
    eq(await page.$$eval('#workspace > *',x=>x.length),1,'one page');assert((await page.evaluate(()=>WS2027._state().stack.length))<=50,'bounded history');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('direct links (V2 and old V1) open a workspace with the overview underneath',async()=>{
    // Registry and Monthly Roster links open the original pages inside 2027.
    for(const [hash,want,tab] of [['#patients','page','patients'],['#registry','page','patients'],['#holistic=p5','patient'],['#roster','page','roster']]){
      const {page,ctx}=await newPage();await page.goto(PAGE+hash);
      await until(()=>page.evaluate(w=>WS2027._state().current===w,want),5000,hash);
      if(tab)await page.waitForSelector('iframe.v2-embed-frame[data-page="'+tab+'"]',{timeout:5000});
      await page.goBack();await until(()=>page.evaluate(()=>WS2027._state().current==='overview'),3000,'Back reaches the overview from '+hash);await ctx.close();
    }
  });
  await test('phone: bottom navigation and left drawer (no scaled-down desktop)',async()=>{
    const {page,ctx,errors}=await newPage({viewport:{width:390,height:844},mobile:true,touch:true});await openWs(page);
    assert(await page.isHidden('.v2-side'),'no sidebar on a phone');assert(await page.isVisible('#v2-bottom'),'bottom navigation');
    eq(await page.$$eval('#v2-bottom button',b=>b.map(x=>x.textContent.trim())),['Today','Patients','Appointments','Handover','Stoma Vision','Menu'],'bottom items (Stoma Vision is the owner-only camera shortcut)');
    await page.click('#v2-menu-btn');await page.waitForSelector('#v2-sidebar[aria-modal="true"]');
    eq(await page.getAttribute('#v2-menu-btn','aria-expanded'),'true','menu expanded');
    await page.keyboard.press('Escape');await until(()=>page.isHidden('#v2-sidebar'),2000,'Escape closes the drawer');
    eq(await page.evaluate(()=>document.activeElement.id),'v2-menu-btn','focus back on Menu');
    await go(page,'roster');
    assert(await page.isHidden('#v2-sidebar'),'drawer closes on selection');
    eq(await page.getAttribute('#v2-menu-btn','aria-current'),'page','Menu is marked on pages without a shortcut');
    assert(await page.isVisible('.v2-daycard'),'roster keeps the existing day view on a phone');
    await shot(page,'mobile-roster');
    await go(page,'overview');await shot(page,'mobile-overview');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('sidebar collapses to icons and remembers it for the account',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    await page.click('#v2-collapse');assert(await page.evaluate(()=>document.documentElement.classList.contains('v2-collapsed')),'collapsed');
    eq(await page.getAttribute('#v2-collapse','aria-expanded'),'false','state announced');
    eq(await page.$eval('#v2-nav [data-area="patients"]',b=>b.textContent.trim()),'Registry','label still the accessible name');
    await page.reload();await page.waitForSelector('#v2-h1');assert(await page.evaluate(()=>document.documentElement.classList.contains('v2-collapsed')),'remembered');await ctx.close();
  });

  /* ===== search, theme, alerts, quick actions ===== */
  await test('Classic subgroups expand in the left pane with every original destination and a clear selection',async()=>{
    const source=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
    const spec=source.slice(source.indexOf('const TAB_GROUPS=['),source.indexOf('const TAB_LABELS='));
    const classic=vm.runInNewContext(spec+'; TAB_GROUPS');
    for(const device of [{viewport:{width:980,height:850}},{viewport:{width:390,height:844},touch:true,mobile:true}]){
      const {page,ctx}=await newPage(device);await openWs(page);
      const side=page.locator('#v2-sidebar'),bar=side.locator('#v2-nav');
      const group=id=>bar.locator('[data-area="'+id+'"]');
      const item=id=>bar.locator('[data-area-page="'+id+'"]');
      const openMenu=async()=>{if(device.mobile)await page.click('#v2-menu-btn');};
      const expand=async id=>{if(await group(id).getAttribute('aria-expanded')==='false')await group(id).click();};
      await openMenu();
      eq(Math.round((await side.boundingBox()).x),0,'navigation opens from the left');
      eq(await page.locator('.v2-main [data-area]').count(),0,'no duplicate tabs across the top');
      eq(await bar.locator('[data-area]').evaluateAll(t=>t.map(x=>x.dataset.area)),['today',...classic.map(g=>g.key),'library','vision','admin'],'Classic order, then Stoma Library, the owner-only Stoma Vision, then Administration');
      const hues=await bar.locator('.v2-area-group').evaluateAll(g=>g.map(x=>x.style.getPropertyValue('--area-color').trim()));
      eq(new Set(hues).size,hues.length,'every menu area has its own colour');
      await expand('appointments');
      assert(await item('appointments').isVisible(),'Daily Clinic expands inside Appointments');
      await item('appointments').click();
      eq(await page.textContent('#v2-area-current'),'Appointments / Daily Clinic','named current page');
      await openMenu();
      eq(await item('appointments').getAttribute('aria-current'),'page','the exact active page is highlighted');
      const active=await group('appointments').evaluate(e=>getComputedStyle(e).backgroundColor);
      const inactive=await group('patients').evaluate(e=>getComputedStyle(e).backgroundColor);
      assert(active!==inactive,'active and inactive fills differ');
      for(const section of classic){
        await expand(section.key);
        const drop=bar.locator('#v2-group-'+section.key);
        assert(await drop.isVisible(),section.label+' expands in the left pane');
        for(const entry of section.pages){
          const option=drop.locator('[data-area-page="'+entry.tab+'"]');
          eq(await option.count(),1,entry.label+' is discoverable');
          assert((await option.textContent()).includes(entry.label),'original label: '+entry.label);
          if(await option.evaluate(e=>e.tagName==='A'))
            eq(await option.getAttribute('href'),'../index.html?stay=1#tab='+entry.tab,'correct Classic path');
        }
        eq(await group('appointments').getAttribute('aria-current'),'location','browsing another group does not change location');
        await group(section.key).click();
        assert(await drop.isHidden(),'group collapses on second press');
      }
      await expand('appointments');
      await item('awaiting').click();
      eq(await page.textContent('#v2-area-current'),'Appointments / Awaiting an appointment','current subpage shown');
      await until(()=>page.evaluate(()=>/^Total: \d+ patients?/.test((document.querySelector('.ws-list .ws-total')||{}).textContent||'')),15000,'the list, with its total above it');
      eq([await page.textContent('#v2-h1'),await page.locator('#workspace details').count()],['Awaiting an appointment',0],'the list on its own, under its own title');
      await page.goBack();
      eq(await page.textContent('#v2-area-current'),'Appointments / Daily Clinic','back restores location');
      await openMenu();await expand('surgical-rotation');await item('surgical-rotation').click();
      await page.waitForSelector('iframe.v2-embed-frame[data-page="surgical-rotation"]');
      eq(await group('surgical-rotation').getAttribute('aria-current'),'location','rotation highlighted separately');
      await ctx.close();
    }
  });
  await test('Today on mobile: slim figures, then To do, clinic and ward; one search; Handover opens the inpatient list directly',async()=>{
    const {page,ctx}=await newPage({viewport:{width:390,height:844},touch:true,mobile:true,at:TODAY+'T06:30:00Z'});await openWs(page);
    eq(await page.textContent('#v2-h1'),'Today','Today heading');
    assert(/\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)\b/.test(await page.textContent('.v2-page>.v2-lede')),'the date sits under the title');
    eq(await page.$$eval('#workspace [data-widget]',w=>w.map(x=>x.dataset.widget)),['kpis','priority','clinic','inpatients','recent'],'figures, then daily work');
    assert(await page.isHidden('[data-widget="recent"]'),'no empty Recent box');
    eq(await page.locator('[data-widget="pathway"],#v2-find-patient').count(),0,'no layout-only pathway and no second search');
    eq(await page.textContent('[data-widget="priority"] h2'),'To do','clear name');
    eq(await page.textContent('[data-widget="clinic"] h2'),'Today’s clinic','today’s bookings');
    await page.waitForSelector('[data-widget="priority"] [data-todo]');await shot(page,'mobile-today');
    await until(()=>page.$$eval('[data-widget="clinic"] .v2-appt',r=>r.map(x=>[x.querySelector('.v2-appt-time').textContent,x.querySelector('.v2-today-name').textContent,x.querySelector('.v2-appt-nurse').textContent]))
      .then(r=>JSON.stringify(r)===JSON.stringify([['09:00','Test Person08','Test Nurse One'],['09:30','Test Person09','Test Nurse Two']])),5000,'each booking: time, patient and its nurse');
    eq(await page.evaluate(()=>{const S=[{id:'s1',full_name:'Test Nurse One'}],B=[{id:'b1',full_name:'Test Bank Nurse'}];
      return [WSViews.apptNurse({assigned_to:'s1'},S,B),WSViews.apptNurse({bank_staff_id:'b1'},S,B),WSViews.apptNurse({},S,B),WSViews.apptNurse({assigned_to:'zz'},S,B)];}),
      ['Test Nurse One','Test Bank Nurse','Common','Assigned nurse'],'nurse from staff, bank staff or the Common list');
    assert(await page.isVisible('#v2-search'),'the one search box is there on the phone too');
    await page.click('#v2-search');await page.waitForSelector('#v2-palette[open]');
    await page.fill('#v2-q','9000005T');await until(()=>page.textContent('#v2-results').then(t=>/Test Person05/.test(t)),3000,'patient found by ID card');
    eq(await page.$$eval('#v2-results .v2-kind',x=>[...new Set(x.map(y=>y.textContent))]),['Patient'],'only the patient matches');
    assert(await noHScroll(page),'no sideways scrolling');
    await page.getByRole('button',{name:'Close search'}).click();await until(()=>page.isHidden('#v2-palette'),2000,'close search');
    await page.click('#v2-bottom [data-nav="care"]');
    await page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');
    eq(await page.getAttribute('#v2-bottom [data-nav="care"]','aria-current'),'page','Handover shortcut marked');
    await ctx.close();
  });
  await test('Today shows upcoming bookings in order, then tomorrow’s clinic once the last one has passed',async()=>{
    const tomorrow=addDay(TODAY,1);
    const {page,ctx}=await newPage({tweak:db=>{db.appointments.push({id:'a-tm1',patient_id:'p30',appt_date:tomorrow,appt_slot:'10:30',assigned_to:'s2',status:'booked'},
      {id:'a-tm2',patient_id:'p31',appt_date:tomorrow,appt_slot:'09:00',assigned_to:'s1',status:'booked'},{id:'a-tm3',patient_id:'p33',appt_date:tomorrow,appt_slot:'11:00',assigned_to:'s1',status:'cancelled'});}});
    await page.clock.setFixedTime(new Date(TODAY+'T06:30:00Z'));await openWs(page);
    const clinic=page.locator('[data-widget="clinic"]');
    eq(await clinic.locator('h2').textContent(),'Today’s clinic','today first');
    eq(await clinic.locator('.v2-item button').allTextContents(),['Test Person08','Test Person09'],'first two booked slots, in time order');
    eq(await page.textContent('[data-metric="tomorrow"] strong'),'2','tomorrow: two booked (the cancelled one is not counted)');
    await page.clock.setFixedTime(new Date(TODAY+'T12:00:00Z'));await page.reload();
    await clinic.getByText('Today’s clinic is finished').waitFor();
    eq(await clinic.locator('h2').textContent(),'Tomorrow’s clinic','switches to tomorrow');
    eq(await clinic.locator(':scope .v2-card > .v2-item button').allTextContents(),['Test Person31','Test Person30'],'tomorrow in time order, cancelled left out');
    assert(!(await clinic.locator('details').getAttribute('open')),'today’s appointments are folded');
    await clinic.locator('summary').click();
    eq(await clinic.locator('details .v2-item button').allTextContents(),['Test Person08','Test Person09'],'today’s patients remain available');
    // Print tomorrow’s list: the Daily Clinic opens on that day with its Print button ready.
    await clinic.getByRole('button',{name:'Print tomorrow’s list'}).click();
    const frame=await (await page.waitForSelector('iframe.v2-embed-frame')).getAttribute('src');
    assert(frame.endsWith('#tab=appointments&date='+tomorrow+'&print=1'),'opens the Daily Clinic on tomorrow: '+frame);
    const f=page.frameLocator('iframe.v2-embed-frame');
    await until(()=>f.locator('#appt-date').inputValue().then(v=>v===tomorrow),10000,'the Daily Clinic shows tomorrow');
    await until(()=>f.locator('#dc-print-btn.dc-print-ready').count().then(n=>n===1),10000,'the Print button is highlighted');
    eq(await f.locator('#dc-print-btn').evaluate(b=>document.activeElement===b),true,'and focused, one tap prints');
    await ctx.close();
  });
  await test('Today To do: each count follows its stated rule, most urgent first; follow-ups split by month and nurse owner, as on the current pages',async()=>{
    const tw=db=>{
      const d=n=>addDay(TODAY,n);
      db.patients.push({id:'p62',first_name:'Test',surname:'Carried',id_card:'9000062T',followup_status:'active',followup_due_month:+d(-70).slice(5,7),followup_year:+d(-70).slice(0,4),followup_owner:'Lorraine'});
      db.patients.push({...db.patients[db.patients.length-1],id:'p63',surname:'Archived',id_card:'9000063T',archived:true});   // never offered for booking
      db.clinical_records.push({id:'r5',patient_id:'p21',kind:'episode',record_date:d(-9),discharge_date:d(-6),is_current:false,updated_at:d(-6)+'T10:00:00Z'},
        {id:'r6',patient_id:'p22',kind:'episode',record_date:d(-5),discharge_date:d(-3),is_current:false,updated_at:d(-3)+'T10:00:00Z'});
      db.appointments.push({id:'a-po',patient_id:'p22',appt_date:d(12),appt_slot:'11:30',assigned_to:'s2',status:'booked',created_at:d(-2)+'T09:00:00Z'});
      db.siting_sessions.push({id:'ss2',first_name:'Test',surname:'SitingToday',session_date:TODAY,status:'booked'},
        {id:'ss3',first_name:'Test',surname:'SitingTomorrow',session_date:d(1),status:'booked'},{id:'ss4',first_name:'Test',surname:'SitingOff',session_date:d(1),status:'cancelled'});
    };
    const {page,ctx,db,errors}=await newPage({tweak:tw,at:TODAY+'T12:00:00Z'});await openWs(page);
    await page.waitForSelector('[data-widget="priority"] [data-todo]');
    const tag=async id=>await page.locator('[data-todo="'+id+'"]').count()?Number(await page.locator('[data-todo="'+id+'"] .v2-tag').textContent()):0;
    const inp=db.patients.filter(p=>p.is_inpatient);
    eq(await page.$$eval('[data-widget="priority"] .v2-today-lines [data-todo]',b=>b.map(x=>x.dataset.todo)),
      ['doubles','flange','unmarked','sched5','letters','postop','siting-today','siting-tomorrow'],'most urgent first; complications are on each patient’s profile, not here');
    eq(await tag('doubles'),1,'double booking: same day, slot and nurse');
    eq(await tag('flange'),1,'flange change due or overdue');
    eq(await tag('unmarked'),2,'today’s two bookings: time passed, still Booked');
    eq(await tag('sched5'),inp.filter(p=>!p.schedule_five_permit).length,'Schedule V permits not done');
    eq(await tag('letters'),inp.filter(p=>!p.discharge_letter).length,'discharge letters not done');
    eq(await tag('postop'),1,'postop: one waiting; the other was booked after the discharge');
    eq(await tag('siting-today'),1,'siting today');eq(await tag('siting-tomorrow'),1,'siting tomorrow (the cancelled one is not counted)');
    // Follow-ups to book: overdue months and this month, by nurse owner.
    const fu=expectedFollowups(db,TODAY),split=rows=>[rows.filter(r=>r.overdue).length,rows.filter(r=>!r.overdue).length];
    const shown=async()=>[await tag('fu-overdue'),await tag('fu-month')];
    assert(fu.some(r=>r.overdue)&&fu.some(r=>!r.overdue),'the fixtures cover both');
    eq(await shown(),split(fu),'everyone: overdue and due this month');
    await page.selectOption('#v2-fu-owner','Lorraine');
    const mine=fu.filter(r=>r.owner==='Lorraine');
    eq(await shown(),split(mine),'Lorraine’s only');
    await page.reload();await page.waitForSelector('#v2-fu-owner');
    eq(await page.inputValue('#v2-fu-owner'),'Lorraine','the choice is remembered for this account');
    eq(await shown(),split(mine),'still Lorraine’s after a reload');
    // The current version's own pages show the same numbers.
    await page.click('[data-todo="fu-overdue"]');await page.waitForSelector('iframe.v2-embed-frame[data-page="staff-audit"]');
    const fp=page.frameLocator('iframe.v2-embed-frame');
    await fp.locator('.followup-owner-card',{hasText:'Lorraine'}).first().click({timeout:15000});
    await until(()=>fp.locator('#recall-worklist-count').textContent().then(t=>/· Lorraine$/.test(t.trim())),15000,'Follow-up Planning lists Lorraine’s');
    eq(Number((await fp.locator('#recall-worklist-count').textContent()).trim().split(' ')[0]),mine.length,'Follow-up Planning: same number to book');
    await page.goBack();await page.waitForSelector('[data-todo="postop"]');
    await page.click('[data-todo="postop"]');await page.waitForSelector('iframe.v2-embed-frame[data-page="postop"]');
    await until(()=>page.frameLocator('iframe.v2-embed-frame').locator('#postop-table tbody tr.postop-row').count().then(n=>n===1),15000,'Postop Discharges: the same one patient');
    await page.goBack();await page.waitForSelector('[data-todo="siting-today"]');
    await page.click('[data-todo="siting-today"]');await page.waitForSelector('iframe.v2-embed-frame[data-page="siting"]');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Today: staff on duty by name, inpatients with what each still needs, Recent only once used',async()=>{
    // A time-in-lieu shift today, whatever the date (the fixture's own TIL-In falls on a fixed day of the month).
    const {page,ctx,db}=await newPage({tweak:db=>db.leave_records.push({id:'lr-til-today',staff_id:'s8',leave_type:'overtime',start_date:TODAY,notes:'TIL-In [09:00–13:00]',staff:{full_name:'Test Helper'}})});await openWs(page);
    const R=rosterModule(),y=+TODAY.slice(0,4),m=+TODAY.slice(5,7)-1;
    const duty=R.onDuty(R.month(y,m,{staff:db.staff,roster:db.roster,bank:db.bank_staff_assignments,overtime:db.leave_records,holidays:[]},{isAdmin:true}),TODAY);
    const dutyText=await page.textContent('[data-metric="duty"]'),dutyLabel=await page.getAttribute('[data-metric="duty"]','aria-label');
    assert(duty.length>3,'the fixtures have more than three on duty, so the "+N more" path is shown');
    duty.forEach(x=>assert(dutyLabel.includes(x.name),'everyone on duty is named for screen readers: '+x.name));
    duty.slice(0,3).forEach(x=>assert(dutyText.includes(x.name),'shown by name: '+x.name));
    assert(dutyText.includes('+'+(duty.length-3)+' more'),'and how many more, never a cut-off name');
    assert(/time in lieu/.test(dutyLabel),'time in lieu is named');
    const ward=page.locator('[data-widget="inpatients"]');
    await ward.locator('.v2-inpt').first().waitFor();
    eq(await ward.locator('.v2-inpt').count(),db.patients.filter(p=>p.is_inpatient).length,'every inpatient listed');
    const rowOf=name=>ward.locator('.v2-inpt',{hasText:name});
    eq(await rowOf('Test Person01').locator('.ws-chip').allTextContents(),['Flange overdue','Letter not done'],'flange overdue and letter missing');
    eq(await rowOf('Test Person02').locator('.ws-chip').allTextContents(),['Schedule V not done'],'Schedule V missing');
    eq(await rowOf('Test Person04').locator('.ws-chip').allTextContents(),['Schedule V not done','Letter not done'],'both missing');
    assert(await page.isHidden('[data-widget="recent"]'),'no Recent box before a patient is opened');
    await rowOf('Test Person03').locator('button').click();
    await until(()=>page.evaluate(()=>WS2027._state().current==='patient'),3000,'opens the patient');
    await go(page,'overview');
    await until(()=>page.isVisible('[data-widget="recent"]'),3000,'Recent appears');
    assert(/Test Person03/.test(await page.textContent('[data-widget="recent"]')),'with the patient just opened');
    await shot(page,'desktop-today');
    await ctx.close();
  });
  await test('Today keeps itself up to date: a few minutes after a change, every 10 minutes at the latest, never mid-choice',async()=>{
    const t0=Date.parse(TODAY+'T07:00:00Z');
    const {page,ctx}=await newPage({at:new Date(t0).toISOString()});await openWs(page);
    const n=()=>page.textContent('[data-metric="appointments"] strong');
    eq(await n(),'2','two today');
    const add=(id,pid,slot)=>page.evaluate(([id,pid,slot,d])=>window.__DB.appointments.push({id,patient_id:pid,appt_date:d,appt_slot:slot,assigned_to:'s1',status:'booked'}),[id,pid,slot,TODAY]);
    await add('a-new','p40','14:00');
    await ctx.clock.setFixedTime(new Date(t0+2*60e3));await page.evaluate(()=>{WS2027._changed();WS2027._autoTick();});
    await page.waitForTimeout(400);eq(await n(),'2','not within 3 minutes of the last read');
    await ctx.clock.setFixedTime(new Date(t0+4*60e3));await page.evaluate(()=>WS2027._autoTick());
    await until(()=>n().then(v=>v==='3'),4000,'read again after a change');
    await add('a-new2','p41','15:00');
    await ctx.clock.setFixedTime(new Date(t0+9*60e3));await page.evaluate(()=>WS2027._autoTick());
    await page.waitForTimeout(400);eq(await n(),'3','no change signal: waits');
    await page.waitForSelector('#v2-fu-owner');await page.focus('#v2-fu-owner');
    await ctx.clock.setFixedTime(new Date(t0+15*60e3));await page.evaluate(()=>WS2027._autoTick());
    await page.waitForTimeout(400);eq(await n(),'3','left alone while the owner list has focus');
    await page.focus('#v2-h1');await page.evaluate(()=>WS2027._autoTick());
    await until(()=>n().then(v=>v==='4'),4000,'read again at the 10-minute mark');
    await ctx.close();
  });
  await test('search: Ctrl+K, patients by ID card, staff, product codes and pages; arrow keys and Enter; nothing in the address bar',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    await page.focus('#v2-search');await page.keyboard.press('Control+k');await page.waitForSelector('#v2-palette[open]');
    eq(await page.evaluate(()=>document.activeElement.id),'v2-q','focus in the search box');
    await page.keyboard.type('9000005T');await until(()=>page.textContent('#v2-results').then(t=>/Test Person05/.test(t)),3000,'patient by ID card');
    await page.fill('#v2-q','Test Nurse Two');await until(()=>page.textContent('#v2-results').then(t=>/Staff/.test(t)),3000,'staff found');
    await page.fill('#v2-q','P2019');await until(()=>page.textContent('#v2-results').then(t=>/ALCOHOL WIPES/.test(t)),3000,'product code found');
    await page.fill('#v2-q','roster');await until(()=>page.textContent('#v2-results').then(t=>/Staff roster/.test(t)),3000,'page found');
    eq(await page.$$eval('#v2-results [aria-selected=true]',x=>x.length),1,'one option selected');
    await page.fill('#v2-q','Test Person1');await page.waitForTimeout(150);
    await page.keyboard.press('ArrowDown');eq(await page.getAttribute('#v2-q','aria-activedescendant'),'v2-opt-1','arrow moves the selection');
    const label=await page.textContent('#v2-opt-1 span');
    await page.keyboard.press('Enter');await until(()=>page.evaluate(()=>WS2027._state().current==='patient'),3000,'Enter opens the patient');
    await until(()=>page.textContent('#v2-h1').then(t=>t.trim()!=='Patient'&&label.startsWith(t.trim())),3000,'the chosen patient ('+label+')');
    assert(!/Test|9000|q=/.test(decodeURIComponent(page.url().split('#')[0])),'no search text in the address');
    await page.keyboard.press('/');await page.waitForSelector('#v2-palette[open]');await page.keyboard.press('Escape');
    await until(()=>page.evaluate(()=>!document.getElementById('v2-palette').open),2000,'Escape closes');await ctx.close();
  });
  await test('theme switch: dark tokens and remembered',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    await page.click('#v2-theme');eq(await page.evaluate(()=>document.documentElement.dataset.theme),'dark','dark');
    eq(await page.getAttribute('#v2-theme','aria-pressed'),'true','pressed state');
    eq(await page.evaluate(()=>getComputedStyle(document.body).backgroundColor),'rgb(15, 23, 38)','dark canvas');
    await page.reload();await page.waitForSelector('#v2-h1');eq(await page.evaluate(()=>document.documentElement.dataset.theme),'dark','remembered');
    await shot(page,'desktop-overview-dark');await ctx.close();
  });
  await test('alerts: badge, drawer, items computed from the records, open and close',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    await until(()=>page.isVisible('#v2-alert-count'),4000,'badge');const n=+await page.textContent('#v2-alert-count');
    await page.click('#v2-alerts');await page.waitForSelector('.v2-alert-item');
    // The bell's number: the alerts, with the reminders and to-dos of the current version's bell. A flange change is in both, counted once.
    const total=await page.evaluate(()=>{const a=[...document.querySelectorAll('.v2-alert-item')],r=document.querySelector('#v2-rem .v2-tag');
      return a.length+(r?Math.max(0,+r.textContent-a.filter(x=>/Flange change (overdue|due)/.test(x.textContent)).length):0);});
    eq(+await page.textContent('#v2-alert-count'),total,'badge equals the alerts and the other reminders (was '+n+')');
    const t=await page.textContent('#v2-alerts-drawer');
    assert(/Flange change overdue/.test(t)&&/Schedule V permit not done/.test(t)&&/Discharge letter not done/.test(t)&&/Possible double booking/.test(t)&&/Follow-ups to book/.test(t),'alert kinds');
    assert(/Urgent:/.test(t),'urgent ones say so in words');
    eq(await page.evaluate(()=>[...document.querySelectorAll('.v2-alert-item')].some(x=>x.getAnimations().length)),false,'alerts are not animated');
    await page.keyboard.press('Escape');await until(()=>page.isHidden('#v2-alerts-drawer'),2000,'Escape closes');
    eq(await page.evaluate(()=>document.activeElement.id),'v2-alerts','focus restored');
    await page.click('#v2-alerts');await page.click('.v2-alert-item:has-text("Possible double booking") >> text=Open →');
    await until(()=>page.evaluate(()=>WS2027._state().current==='appointments'),3000,'alert opens the appointments view');
    const sec=page.locator('#workspace .ws-list');await sec.waitFor();
    eq([await page.textContent('#v2-h1'),await sec.locator('.ws-total').textContent()],['Possible double bookings','Total: 1 double booking'],'the double bookings are open');
    await until(()=>sec.evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.top<innerHeight;}),3000,'and in view');
    const clash=sec.locator('tbody tr');eq(await clash.count(),1,'one clash');
    const ct=await clash.textContent();
    assert(/10:00/.test(ct)&&/Test Nurse One/.test(ct)&&/Test Person11/.test(ct)&&/Test Person13/.test(ct),'names the time, nurse and both patients: '+ct);
    await clash.getByRole('button',{name:'Open that day’s Daily Clinic'}).click();
    await page.waitForSelector('iframe.v2-embed-frame[data-page="appointments"][data-date="'+addDay(TODAY,3)+'"]',{timeout:5000});
    const f=page.frameLocator('iframe.v2-embed-frame');
    await until(()=>f.locator('#appt-date').inputValue().then(v=>v===addDay(TODAY,3)),10000,'the Daily Clinic opens on the day of the clash');
    await ctx.close();
  });
  await test('Saturday: the weekly order is a line on Today until it is sent; a newer version is offered',async()=>{
    for(const [status,want] of [['draft',true],['sent',false]]){
      const {page,ctx}=await newPage({at:'2026-12-19T09:00:00Z',tweak:Function('db','db.clinic_orders=[{week_ending:"2026-12-19",status:"'+status+'"}];')});
      if(want)await page.route('**/build.json*',r=>r.fulfill({json:{build:'2099.01.01-9999'}}));
      await openWs(page);await page.waitForSelector('[data-widget="priority"] h2');await page.waitForTimeout(1500);
      eq(await page.isVisible('[data-todo="order"]'),want,status);
      if(want){
        await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await until(()=>page.isVisible('#v2-newer'),12000,'the bar');if(SHOTS)await shot(page,'newer');
        await page.click('#v2-newer >> text=Not now');eq(await page.isVisible('#v2-newer'),false,'put away');
        await page.click('[data-todo="order"]');await until(()=>page.textContent('#v2-h1').then(t=>t==='Weekly MML'),8000,'opens Weekly MML');
      }else eq(await page.isVisible('#v2-newer'),false,'no bar when the build is the same');
      await ctx.close();
    }
  });
  await test('New: quick actions open the editable page inside 2027',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    await page.click('#v2-new');eq(await page.getAttribute('#v2-new','aria-expanded'),'true','expanded (plus turns into a cross)');
    eq(await page.$$eval('#v2-new-menu [role=menuitem]',a=>a.map(x=>x.textContent.trim())),['Add a patient','Book an appointment','Siting session','Handover review','Overtime or TIL entry','Weekly order','To-do or reminder'],'actions');
    eq(await page.locator('#v2-new-menu a').count(),0,'no link leaves 2027');
    eq(await page.evaluate(()=>document.activeElement.closest('#v2-new-menu')!==null),true,'focus moves into the menu');
    await page.keyboard.press('ArrowDown');await page.keyboard.press('Escape');
    await until(()=>page.isHidden('#v2-new-menu'),2000,'Escape closes');eq(await page.evaluate(()=>document.activeElement.id),'v2-new','focus restored');
    await page.click('#v2-new');await page.click('#v2-new-menu [role=menuitem]:has-text("Add a patient")');
    await page.waitForSelector('iframe.v2-embed-frame');
    eq(await page.textContent('#v2-h1'),'Add Patient','opens Add Patient in 2027');
    eq(await page.getAttribute('iframe.v2-embed-frame','data-page'),'add-patient','embedded editable page');
    assert(/^\.\.\/index\.html\?stay=1&embed=1(#|$)/.test(await page.getAttribute('iframe.v2-embed-frame','src')),'the page of the current version');
    await ctx.close();
  });
  await test('"in Classic" pages run inside 2027 without the Classic bars',async()=>{
    const {page,ctx}=await newPage();
    // Watch every frame: the default roster must never be visible while a chosen page is opening.
    await page.addInitScript(()=>{if(!/embed=1/.test(location.search))return;window.__rosterSeen=false;const tick=()=>{const r=document.querySelector('#page-roster.active');if(r&&getComputedStyle(r).visibility==='visible'&&r.getBoundingClientRect().height>0)window.__rosterSeen=true;if(!window.__stopWatch)requestAnimationFrame(tick);};requestAnimationFrame(tick);});
    await openWs(page);
    eq(await page.locator('.v2-classic-tag').count(),0,'no page is marked "in Classic"');
    eq(await page.locator('#v2-nav a.v2-area-choice').count(),0,'no menu entry leaves 2027');
    await page.click('[data-area="handover"]');await page.click('[data-area-page="postop"]');
    await page.waitForSelector('iframe.v2-embed-frame');
    eq(await page.textContent('#v2-h1'),'Postop Discharges','title');
    eq(await page.$$eval('.v2-top .v2-back,.v2-refresh',b=>b.map(x=>x.textContent.trim())),['Back','Refresh data'],'Refresh data sits beside Back, once');
    assert(!await page.isVisible('.v2-area-location')||await page.$eval('.v2-area-location',e=>e.getBoundingClientRect().height<=1),'no visible Current tab line');
    assert(!/Refresh data/.test(await page.textContent('#ws-data-note')),'no second Refresh button by the data time');
    eq(await page.getAttribute('[data-area-page="postop"]','aria-current'),'page','menu marks the page');
    const frame=page.frameLocator('iframe.v2-embed-frame');
    await frame.locator('#page-postop').waitFor({state:'attached',timeout:15000});
    const fr=page.frames().find(f=>/embed=1/.test(f.url()));
    await fr.waitForFunction(()=>document.querySelector('.page.active')?.id==='page-postop',null,{timeout:15000});
    await fr.waitForFunction(()=>!document.documentElement.classList.contains('ws-deep-pending'),null,{timeout:15000});
    eq(await fr.evaluate(()=>{window.__stopWatch=true;return window.__rosterSeen;}),false,'no flash of the roster while the page opens');
    const inside=await fr.evaluate(()=>({embed:document.documentElement.classList.contains('ws-embed'),bar:getComputedStyle(document.querySelector('.topbar')).display,tabs:getComputedStyle(document.getElementById('tabs-primary')).display,active:document.querySelector('.page.active')?.id}));
    eq(inside,{embed:true,bar:'none',tabs:'none',active:'page-postop'},'Classic page shown alone inside 2027');
    assert(/#page=postop$/.test(page.url()),'address remembers the page');
    await page.reload();await page.waitForSelector('iframe.v2-embed-frame');eq(await page.textContent('#v2-h1'),'Postop Discharges','reload keeps the page');
    await ctx.close();
  });

  /* ===== one page of the current version kept open inside 2027 (build 1104) ===== */
  const innerFrame=async page=>(await page.waitForSelector('#ws-frame-host iframe',{state:'attached',timeout:15000})).contentFrame();
  const innerReady=async page=>{const f=await innerFrame(page);await f.waitForFunction(()=>window.wsEmbed&&wsEmbed.ready,null,{timeout:20000});return f;};
  const menuPage=(page,tab)=>page.evaluate(t=>{[...document.querySelectorAll('#v2-nav [data-area-page]')].find(x=>x.dataset.areaPage===t).click();},tab);
  const innerShown=(page,tab)=>page.waitForSelector('#ws-frame-host.is-shown:not(.is-loading) iframe[data-page="'+tab+'"]',{timeout:15000});
  const titled=(page,t,msg)=>until(async()=>await page.textContent('#v2-h1')===t,8000,(msg||'title')+': '+t);
  const inside=f=>f.evaluate(()=>document.querySelector('.page.active')?.id);
  const ASKS='You have typed something here that is not saved. Leave without saving it?';
  for(const phone of [false,true])await test('Reminders and Help are pages of 2027'+(phone?' on a phone':'')+': count on the bell, add, tick, half-typed text asked about',async()=>{
    const tweak=db=>{db.clinic_pending_tasks=[{id:'t1',task_text:'Order test bags',is_completed:false,created_at:'2026-09-20T08:00:00Z',created_by_name:'Test Nurse One',completed_on:null}];
      db.clinic_dated_reminders=[{id:'d1',reminder_text:'Test meeting',reminder_date:'2026-01-05',is_completed:false,completed_on:null,created_by_name:'Test Nurse One'}];};
    const {page,ctx,errors}=await newPage({tweak,...(phone?{viewport:{width:390,height:844},mobile:true,touch:true}:{})});await openWs(page);
    const asked=[];page.on('dialog',d=>{asked.push(d.message());d.dismiss();});
    await until(()=>page.isVisible('.v2-today-rem [data-todo="reminders"]'),20000,'a line on Today');
    const count=async()=>+await page.textContent('.v2-today-rem [data-todo="reminders"] .v2-tag');const n=await count();assert(n>=2,'the to-do and the overdue reminder are counted: '+n);
    await page.click('#v2-alerts');eq(+await page.textContent('#v2-rem .v2-tag'),n,'the same number in the bell');if(SHOTS)await shot(page,'reminders-bell'+(phone?'-phone':''));
    await page.click('#v2-rem');const f=await innerReady(page);await until(()=>f.evaluate(()=>document.querySelector('.page.active').id==='page-bell'),10000,'the Reminders page');
    eq(await page.textContent('#v2-h1'),'Reminders','title');
    await until(()=>f.isVisible('#pending-reminder-input'),8000,'the box to add a to-do');
    eq(await f.evaluate(()=>[getComputedStyle(document.getElementById('bell-panel')).position,document.documentElement.scrollWidth<=innerWidth]),['static',true],'part of the page, nothing sideways');
    eq(await f.locator('#page-bell .rem-tab').count(),6,'the bell’s six lists');
    if(SHOTS)await shot(page,'reminders'+(phone?'-phone':''));
    // Half-typed text stays through a new reading, and leaving asks first.
    await f.fill('#dated-reminder-input','Half written');await f.locator('#pending-reminder-input').pressSequentially('Call the test ward');
    await f.evaluate(()=>refreshReminders());await page.waitForTimeout(100);
    eq(await f.evaluate(()=>['pending-reminder-input','dated-reminder-input'].map(id=>document.getElementById(id).value)),['Call the test ward','Half written'],'kept');
    await f.click('#pending-reminder-add');await until(()=>f.evaluate(()=>window.__DB.clinic_pending_tasks.length===2),5000,'added');
    await until(()=>f.evaluate(()=>document.getElementById('pending-reminder-input').value===''&&document.getElementById('dated-reminder-input').value==='Half written'),5000,'its box is empty again, the other one is kept');
    await until(()=>f.isEnabled('#pending-reminder-add'),5000,'ready for the next one');
    await page.click('#v2-help');await page.waitForTimeout(300);eq(asked.length,1,'asked before leaving');eq(await page.textContent('#v2-h1'),'Reminders','still there');
    await f.fill('#dated-reminder-input','');
    // A tick saves and lowers the number.
    await f.evaluate(()=>switchReminderTab('tasks'));await f.locator('#task-input-body .pending-task-row:has-text("Order test bags") input').click();
    await until(()=>f.evaluate(()=>window.__DB.clinic_pending_tasks.find(t=>t.id==='t1').is_completed),5000,'ticked');
    // Help
    await page.click('#v2-help');await until(()=>page.textContent('#v2-h1').then(t=>t==='Help'),8000,'Help opens');
    await until(()=>f.isVisible('#man-search'),8000,'with its search');if(SHOTS)await shot(page,'help'+(phone?'-phone':''));
    eq(await f.evaluate(()=>[...document.querySelectorAll('.man-sec-head')].filter(x=>x.parentElement.clientHeight<x.offsetHeight).length),0,'every section can be read in full');
    const titles=await f.evaluate(()=>manualAllPages().map(x=>x.pg.id));
    for(const id of ['basics-2027','reminders-2027','today-2027'])assert(titles.includes(id),'has '+id);
    for(const id of ['basics','usingmanual','helper','reminders'])assert(!titles.includes(id),'not '+id+', which describes the current version');
    await f.fill('#man-search','to-do');await f.waitForSelector('#man-results button');await f.press('#man-search','Enter');
    eq(await f.textContent('.man-h1'),'Reminders and to-dos','the search finds the page');
    eq(await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'nothing sideways');if(SHOTS)await shot(page,'help-page'+(phone?'-phone':''));
    await page.click('.v2-top .v2-back');await until(()=>page.textContent('#v2-h1').then(t=>t==='Reminders'),8000,'Back returns to the page before');
    eq(asked.length,1,'nothing else was asked');eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });
  await test('one page kept open: the next page is there at once; Back, Forward, a reload and a link keep the nurse’s place, on a computer and a phone',async()=>{
    for(const device of [{},{viewport:{width:390,height:844},mobile:true,touch:true}]){
      const {page,ctx,errors}=await newPage(device);await openWs(page);let f=await innerReady(page);
      eq(await page.evaluate(()=>{const h=document.getElementById('ws-frame-host');return [h.classList.contains('is-shown'),h.inert,h.getAttribute('aria-hidden'),getComputedStyle(h).visibility,h.getBoundingClientRect().right<=0,h.getBoundingClientRect().width>300];}),
        [false,true,'true','hidden',true,true],'it gets ready out of sight and out of the Tab order, at its real size');
      assert(await noHScroll(page),'no sideways scrolling because of it');
      await f.evaluate(()=>{window.__same=1;});
      await menuPage(page,'handover');await innerShown(page,'handover');await titled(page,'Handover');await f.waitForSelector('#hv-table tbody tr');
      assert(await noHScroll(page),'the page fits');
      await menuPage(page,'patients');await innerShown(page,'patients');await titled(page,'Patient Registry');eq(await inside(f),'page-patients','the Registry, in the same page');
      await f.evaluate(()=>openPatientRecord('p5'));await titled(page,'Patient record','a record opened there');
      eq(await page.evaluate(()=>[location.hash,document.querySelector('#v2-nav [data-area="patients"]').getAttribute('aria-current')]),['#page=record%3Ap5','location'],'the address and the menu follow it');
      await until(()=>f.evaluate(()=>/Test Person05/.test(document.getElementById('page-patient-record').textContent)),8000,'the record');
      await page.click('.v2-back');await titled(page,'Patient Registry','Back leads to the list it was opened from');eq(await inside(f),'page-patients','the list');
      await f.evaluate(()=>openPatientRecord('p5'));await titled(page,'Patient record');await page.goBack();await titled(page,'Patient Registry','the browser’s Back does the same');
      await page.goBack();await titled(page,'Handover');eq(await inside(f),'page-handover','then the page before it');
      await page.goForward();await titled(page,'Patient Registry','Forward');eq(await inside(f),'page-patients','the Registry again');
      // Through an Encounter to the admission page: Back takes the same way in reverse.
      await menuPage(page,'handover');await titled(page,'Handover');await f.waitForSelector('#hv-table tbody tr');await f.evaluate(()=>openEncounter('p1'));await titled(page,'Encounter');
      await f.locator('#page-jason-encounters [data-action="admission"]').first().click();await titled(page,'Inpatient admission');
      await page.click('.v2-back');await titled(page,'Patient record','from the admission');await page.click('.v2-back');await titled(page,'Handover','where the Encounter was opened');await page.click('.v2-back');await titled(page,'Patient Registry');
      eq(await f.evaluate(()=>window.__same),1,'one and the same page all along');
      await f.evaluate(()=>openPatientRecord('p5'));await titled(page,'Patient record');await page.waitForTimeout(150);
      await page.reload();await titled(page,'Patient record','a reload keeps the record');f=await innerReady(page);
      await until(()=>f.evaluate(()=>/Test Person05/.test(document.getElementById('page-patient-record').textContent)),8000,'the record after a reload');
      await page.click('.v2-back');await titled(page,'Patient Registry','and Back from it still leads to the list');
      while(await page.textContent('#v2-h1')!=='Today'){const was=await page.textContent('#v2-h1');await page.click('.v2-back');await until(async()=>await page.textContent('#v2-h1')!==was,5000,'Back from '+was);}
      eq(await page.evaluate(()=>[WS2027._state().current,document.getElementById('ws-frame-host').classList.contains('is-shown')]),['overview',false],'Today at the end, the page at rest');
      eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
    }
  });
  await test('a bookmark or a typed address opens its page in the tab where 2027 is already open; the skip link stays on the page',async()=>{
    const {page,ctx,errors}=await newPage();const asked=[];let yes=false;page.on('dialog',d=>{asked.push(d.message());yes?d.accept():d.dismiss();});
    const link=x=>page.evaluate(x=>{location.hash=x;},x),hash=()=>page.evaluate(()=>location.hash);
    await openWs(page);const f=await innerReady(page);
    await link('#page=handover');await innerShown(page,'handover');await titled(page,'Handover');
    await page.focus('.skip-link');await page.keyboard.press('Enter');await page.waitForTimeout(150);
    eq([await page.textContent('#v2-h1'),await hash(),await page.evaluate(()=>document.activeElement.id)],['Handover','#page=handover','v2-h1'],'the skip link moves to the page’s heading, and stays there');
    await link('#page=record:p5');await titled(page,'Patient record');eq(await inside(f),'page-patient-record','a record by its address');
    await link('#library');await titled(page,'Stoma Library');await page.goBack();await titled(page,'Patient record','Back');await page.goBack();await titled(page,'Handover');await page.goBack();await titled(page,'Today');
    // No such page, or a malformed one: nothing changes.
    for(const bad of ['#nowhere','#page=%E0%A4%A']){await link(bad);await page.waitForTimeout(200);eq([await page.textContent('#v2-h1'),await hash()],['Today',''],bad);}
    // Something typed is asked about here too.
    await link('#page=siting-book');await innerShown(page,'siting-book');await f.click('#sit-idcard');await page.keyboard.type('0000998D');
    await link('#page=roster');await page.waitForTimeout(250);eq([asked.splice(0),await page.textContent('#v2-h1'),await hash(),await f.inputValue('#sit-idcard')],[[ASKS],'Book Siting Session','#page=siting-book','0000998D'],'staying');
    yes=true;await link('#page=roster');await titled(page,'Monthly Roster');eq(asked.length,1,'leaving');await page.click('.v2-back');await titled(page,'Book Siting Session');eq(await f.inputValue('#sit-idcard'),'','what was left is gone');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });
  await test('nothing typed is lost without a question: Encounter, forms, weekly order; none once it is saved or for an email; a save on its way is waited for',async()=>{
    const {page,ctx,errors}=await newPage();const asked=[];let yes=false;
    page.on('dialog',d=>{asked.push(d.type()==='beforeunload'?'leave page':d.message().slice(0,90));yes||d.type()==='alert'?d.accept():d.dismiss();});
    const took=()=>asked.splice(0),title=()=>page.textContent('#v2-h1');
    await openWs(page);let f=await innerReady(page);
    // An Encounter: the menu, the browser's Back and Refresh data all ask; staying keeps the text.
    await menuPage(page,'handover');await innerShown(page,'handover');await f.waitForSelector('#hv-table tbody tr');
    await f.evaluate(()=>openEncounter('p1'));await f.waitForFunction(()=>document.body.classList.contains('jenc-open'));await titled(page,'Encounter');
    const note=f.locator('#page-jason-encounters textarea:visible').first();await note.click();await page.keyboard.type('Made-up note');
    await menuPage(page,'patients');await page.waitForTimeout(120);eq([took().length,await title()],[1,'Encounter'],'the menu asks');
    await page.goBack();await page.waitForTimeout(300);eq([took().length,await title(),await page.evaluate(()=>location.hash)],[1,'Encounter','#page=handover'],'the browser’s Back asks, and the address stays right');
    await page.click('.v2-refresh');await page.waitForTimeout(300);eq([took().length,await title(),await note.inputValue()],[1,'Encounter','Made-up note'],'Refresh data asks; the text is still there');
    yes=true;await page.click('[data-area="today"]');await titled(page,'Today','leaving it');eq(took().length,1,'asked once');yes=false;
    await page.click('.v2-back');await titled(page,'Handover');eq([took(),await inside(f)],[[],'page-handover'],'Back leads to the page under it, with no more questions');
    // A form: asked while typed in, not for an email link, not once it is booked.
    await menuPage(page,'siting-book').catch(()=>{});await f.evaluate(()=>openSitingBooking?.()).catch(()=>{});
    await page.evaluate(()=>{const a=document.createElement('a');a.href='../index.html?stay=1#tab=siting-book';document.getElementById('workspace').append(a);a.click();a.remove();});
    await innerShown(page,'siting-book');await f.waitForSelector('#sit-idcard');await f.click('#sit-idcard');await page.keyboard.type('0000998D');
    await menuPage(page,'patients');await page.waitForTimeout(120);eq([took(),await title()],[[ASKS],'Book Siting Session'],'a half-filled booking');
    await f.evaluate(()=>openMailtoLink('mailto:nobody@example.test?subject=Synthetic'));await page.waitForTimeout(400);eq(took(),[],'opening an email is not leaving');
    await f.fill('#sit-first','Made');await f.fill('#sit-surname','Upperson');await f.locator('.sit-for-ck').first().check();
    await f.locator('#page-siting-book button:has-text("Pick")').first().click();await f.click('#siting-book-body .btn-save');await f.waitForSelector('#siting-book-done:has-text("Booked")');
    await menuPage(page,'ordering');await innerShown(page,'ordering');eq(took(),[],'nothing is asked once it is booked');
    // The weekly order knows itself what is not saved.
    const qty=f.locator('#page-ordering input[type=number]').first();await qty.waitFor();await qty.fill('77');
    await menuPage(page,'patients');await page.waitForTimeout(120);eq([took(),await title(),await qty.inputValue()],[[ASKS],'Weekly MML','77'],'quantities typed');
    yes=true;await menuPage(page,'patients');await titled(page,'Patient Registry');eq(took().length,1,'left without saving');yes=false;
    // Change of Duty stays filled in while the nurse looks elsewhere; only when the whole page goes is it asked about.
    await menuPage(page,'cod');await innerShown(page,'cod');await f.waitForFunction(()=>document.querySelectorAll('#cod-n-staff option').length>1);await f.click('#cod-n-notes');await page.keyboard.type('Made-up swap');
    await menuPage(page,'patients');await titled(page,'Patient Registry');eq(took(),[],'another page: nothing lost, nothing asked');
    await f.evaluate(()=>{window.__same=1;});await page.click('.v2-refresh');await page.waitForTimeout(350);eq([took(),await f.evaluate(()=>window.__same)],[[ASKS],1],'Refresh data asks');
    await menuPage(page,'cod');await innerShown(page,'cod');eq(await f.inputValue('#cod-n-notes'),'Made-up swap','still filled in');
    await f.waitForFunction(()=>document.querySelectorAll('#cod-n-staff option').length>1);await page.waitForTimeout(150);await f.selectOption('#cod-n-staff',{index:1});await f.fill('#cod-n-off','2027-02-02');await f.fill('#cod-n-work','2027-02-04');
    await f.click('#page-cod .btn-record >> nth=0');await until(()=>asked.some(x=>/Change of duty recorded/.test(x)),4000,'recorded');took();
    const old=await page.$('#ws-frame-host iframe');await page.click('.v2-refresh');await until(async()=>!await old.evaluate(e=>e.isConnected),4000,'Refresh data goes on once it is recorded');eq(took(),[],'without a question');
    // A Handover note saves as its box is left: Refresh data pressed at once waits until it has arrived.
    f=await innerReady(page);let arrived=0;await ctx.route(/slow\.example\.test/,async r=>{await new Promise(x=>setTimeout(x,900));arrived=Date.now();await r.fulfill({status:204,body:'',headers:{'access-control-allow-origin':'*'}});});
    await menuPage(page,'handover');await innerShown(page,'handover');await f.waitForSelector('#hv-table textarea.hv-note');
    await f.evaluate(()=>{document.querySelector('#hv-table textarea.hv-note').addEventListener('change',()=>{window.__order=['typed'];fetch('https://slow.example.test/rest/v1/patients',{method:'POST',body:'{}'}).then(()=>window.__order.push('arrived'));});
      const was=window.loadHandover;window.loadHandover=function(){(window.__order=window.__order||[]).push('read again');return was.apply(this,arguments);};});
    await f.click('#hv-table textarea.hv-note');await page.keyboard.type('Synthetic');await page.click('.v2-refresh');
    // (A live update of the clinic may read the list as well, at any time: Refresh data is the one after the note.)
    await until(()=>f.evaluate(()=>/^typed,(read again,)?arrived,read again/.test((window.__order||[]).join())),8000,'the list is read again after the note had arrived');
    assert(arrived>0&&await page.evaluate(()=>/Data refreshed/.test(document.getElementById('v2-island').textContent)),'and it says so');eq(took(),[],'and it needs no question');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });
  await test('Stoma Care Connect inside 2027: a reply being typed is asked about before the page is left',async()=>{
    const {page,ctx,errors}=await newPage();await ctx.addInitScript(()=>{window.__RPC={connect_me:()=>({data:{role:'stoma_admin',is_owner:true},error:null})};});
    const asked=[];let yes=false;page.on('dialog',d=>{asked.push(d.message());yes?d.accept():d.dismiss();});
    await openWs(page);await page.click('#v2-connect');const c=await (await page.waitForSelector('#workspace iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await c.waitForFunction(()=>window.ConnectUI&&ConnectUI.unsaved,null,{timeout:15000});await c.waitForSelector('#cx-nav button',{timeout:15000});
    await menuPage(page,'patients');await innerShown(page,'patients');eq(asked,[],'nothing typed: nothing asked');await page.click('.v2-back');
    const c2=await (await page.waitForSelector('#workspace iframe.v2-embed-frame',{timeout:15000})).contentFrame();await c2.waitForSelector('#cx-nav button',{timeout:15000});
    await c2.selectOption('#cx-mode','demo');await c2.click('#cx-nav button:has-text("New referral")');
    await c2.selectOption('[data-form=refer] [name=patientId]','dp1');const box=c2.locator('#cx-main textarea:visible').first();await box.click();await page.keyboard.type('Made-up words');
    await menuPage(page,'patients');await page.waitForTimeout(150);eq([asked.splice(0),await box.inputValue()],[[ASKS],'Made-up words'],'staying keeps the words');
    yes=true;await menuPage(page,'patients');await innerShown(page,'patients');eq(asked.length,1,'asked once more, and left');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });
  await test('signing out from 2027: the page is wiped and the sign-in screen opens; Administration shows the reports to everyone and the audit pages to the owner; opening the app is recorded',async()=>{
    const {page,ctx,errors}=await newPage({user:OTHER,at:AFTER_LAUNCH});await ctx.addInitScript(()=>{window.__access=0;window.__RPC={record_clinic_app_access:()=>{window.__access++;return {data:null,error:null};}};});
    await openWs(page);eq(await page.evaluate(()=>window.__access),1,'the App Access Audit has this opening');
    eq(await page.textContent('#v2-side-user'),'Test Nurse','who is signed in, in the side menu');
    await go(page,'admin');const t=await wsText(page);
    assert(/Annual Report/.test(t)&&/Data Analysis/.test(t)&&/My Profile/.test(t)&&!/Audit Trail|App Access Audit/.test(t),'reports and profile, no audit pages: '+t.slice(0,300));
    eq(await page.locator('#v2-nav [data-area-page="audit-trail"]').count(),0,'nor in the menu');
    await innerReady(page);
    await page.evaluate(()=>sessionStorage.setItem('__testUser','null'));   // the next page finds nobody signed in, as after a real sign-out
    await page.click('#v2-signout');await page.waitForURL(/\/index\.html$/,{timeout:10000});
    await until(()=>page.isVisible('#login-screen'),10000,'the sign-in screen, for the next nurse');assert(!/Test Person/.test(await bodyText(page)),'no patient left on screen');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
    for(const tab of ['audit-trail','login-audit']){
      const n=await newPage({user:OTHER,at:AFTER_LAUNCH});await n.page.goto(PAGE+'#page='+tab);
      await until(()=>n.page.textContent('#workspace').then(x=>/This page is not available for this account/.test(x)),15000,tab+' by its address, for another nurse');
      eq(await n.page.evaluate(()=>document.getElementById('ws-frame-host').classList.contains('is-shown')),false,'and nothing of it on screen');await n.ctx.close();
    }
    const j=await newPage();await openWs(j.page);await go(j.page,'admin');assert(/Audit Trail/.test(await wsText(j.page))&&/App Access Audit/.test(await wsText(j.page)),'the owner has both');await j.ctx.close();
  });
  await test('launch: record and page links, the Handover’s own tab and the two phone apps open where they should, before and after 00:01',async()=>{
    const phone={viewport:{width:390,height:844},mobile:true,touch:true},pref={['sr2027-pref:'+JASON.id]:JSON.stringify({version:'2027',at:Date.parse('2026-12-10T10:00:00Z')})};
    const list=[
      [{user:OTHER,at:AFTER_LAUNCH},'/index.html#patient=p5',/workspace-2027\.html#page=record%3Ap5$/,'Patient record'],
      [{user:OTHER,at:AFTER_LAUNCH},'/index.html#tab=roster',/workspace-2027\.html#page=roster$/,'Monthly Roster'],
      [{user:OTHER,at:AFTER_LAUNCH},'/index.html#handover',/\/index\.html\?stay=1&look=2027#handover$/],
      [{user:OTHER,at:AFTER_LAUNCH,...phone},'/quick-look/',/\/quick-look\/$/],
      [{user:OTHER,at:AFTER_LAUNCH,...phone},'/surgical-rotation/',/\/surgical-rotation\/$/],
      [{user:JASON,at:BEFORE_LAUNCH,...phone,storage:pref},'/quick-look/',/\/quick-look\/$/],
      [{user:JASON,at:BEFORE_LAUNCH,storage:pref},'/index.html#patient=p5',/workspace-2027\.html#page=record%3Ap5$/,'Patient record'],
      [{user:JASON,at:BEFORE_LAUNCH,storage:pref},'/index.html?stay=1#tab=ordering',/\/index\.html\?stay=1#tab=ordering$/],
      [{user:OTHER,at:BEFORE_LAUNCH},'/index.html#patient=p5',/\/index\.html#patient=p5$/]];
    await Promise.all([0,1,2].map(async k=>{for(const [opt,url,want,name] of list.filter((x,i)=>i%3===k)){
      const {page,ctx}=await newPage(opt);await page.goto(BASE+url);
      if(name){await page.waitForURL(want,{timeout:20000});await titled(page,name,url);}
      else{   // stays there, with the app open in it
        await until(()=>page.evaluate(()=>[window,...[...document.querySelectorAll('iframe')].map(x=>x.contentWindow)].some(w=>{try{return w.document.getElementById('app')?.style.display==='block';}catch(e){return false;}})),20000,'opened '+url);
        await page.waitForTimeout(700);assert(want.test(page.url()),url+' at '+opt.at+' opened '+page.url());
      }
      await ctx.close();
    }}));
  });
  await test('the 4 pm copy of the Handover is saved with only Today on screen: in the current look until the launch, then in the new one',async()=>{
    for(const [at,day,look] of [['2026-12-23T15:05:00Z','2026-12-23',false],['2027-01-04T15:05:00Z','2027-01-04',true]]){
      const {page,ctx,errors}=await newPage({at,user:at<'2027'?JASON:OTHER});await openWs(page);const f=await innerReady(page);
      const row=await until(()=>f.evaluate(async()=>{const r=(window.__DB.handover_snapshots||[])[0];return r?{day:r.snapshot_date,by:r.created_by,n:r.inpatient_count,html:await dischargeDecompress(r.html_data)}:null;}),12000,'a copy at '+at);
      eq([row.day,row.by,row.n],[day,'4pm auto',await f.evaluate(()=>window.__DB.patients.filter(p=>p.is_inpatient).length)],'one copy, by itself, with every inpatient');
      eq(/font-family:Arial/.test(row.html.split('</style>')[0]),!look,'its look at '+at);assert(!await page.evaluate(()=>document.getElementById('ws-frame-host').classList.contains('is-shown')),'Today stays on screen');
      eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
    }
  });
  await test('a page that cannot be fetched says so and Try again opens it; a new day starts the kept page afresh, but not over something typed',async()=>{
    const a=await newPage();let down=true;await a.ctx.route(/\/index\.html\?stay=1&embed=1/,r=>down?r.abort('connectionfailed'):r.continue());
    await openWs(a.page);await menuPage(a.page,'handover');await a.page.waitForSelector('#workspace [role=alert]:has-text("could not be loaded")',{timeout:8000});
    down=false;await a.page.click('#workspace button:has-text("Try again")');await innerShown(a.page,'handover');await (await innerReady(a.page)).waitForSelector('#hv-table tbody tr');
    eq(await a.page.locator('#workspace [role=alert]').count(),0,'the message is gone');await a.ctx.close();
    const {page,ctx,errors}=await newPage({at:'2026-12-23T20:00:00Z'});await openWs(page);let f=await innerReady(page);await f.evaluate(()=>{window.__same=1;});
    await menuPage(page,'cod');await innerShown(page,'cod');await f.click('#cod-n-notes');await page.keyboard.type('Made-up');
    await ctx.clock.setFixedTime(new Date('2026-12-24T06:00:00Z'));
    await menuPage(page,'handover');await innerShown(page,'handover');eq(await f.evaluate(()=>window.__same),1,'something is typed on Change of Duty: the same page');
    await menuPage(page,'cod');await innerShown(page,'cod');await f.fill('#cod-n-notes','');await menuPage(page,'handover');
    f=await innerReady(page);await innerShown(page,'handover');await f.waitForSelector('#hv-table tbody tr');eq(await f.evaluate(()=>[window.__same===1,TODAY]),[false,'2026-12-24'],'otherwise a fresh one, on the new day');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  /* ===== workspaces (read-only, synthetic) ===== */
  /* ===== 2027 reads what the current version saves (build 1101) ===== */
  await test('the made-up records and the stand-in database use the real columns, and every 2027 view asks only for those',async()=>{
    // The columns no SQL file adds are the ones the current version itself reads or saves.
    const text=[fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),...fs.readdirSync(path.join(ROOT,'assets')).filter(f=>f.endsWith('.js')).map(f=>fs.readFileSync(path.join(ROOT,'assets',f),'utf8'))].join('\n');
    for(const [t,cols] of Object.entries(BEFORE_SQL)){
      const near=[...text.matchAll(new RegExp("from\\(['\"]"+t+"['\"]\\)",'g'))].map(m=>text.slice(m.index,m.index+700).split(/\n\s*\n/)[0]).join('\n')
        +(t==='bank_staff_assignments'?[...text.matchAll(/saveBankStaffDayAssignment\([^)]*\)/g)].map(m=>m[0]).join('\n'):'');
      eq(cols.filter(c=>!new RegExp('\\b'+c+'\\b').test(near)),[],t+': columns the current version uses');
    }
    // A wrong name is refused, as by the real database, so it can never pass as "nothing recorded" again.
    const {page,ctx,errors}=await newPage();await openWs(page);
    const r=await page.evaluate(async()=>{const c=window.supabase.createClient(),out=[];
      for(const q of [c.from('appointments').select('id,staff_id'),c.from('clinical_records').select('*').order('ward'),c.from('patients').select('*').eq('phone','1'),c.from('appointments').select('id,assigned_to').gte('appt_date','2000-01-01').limit(1),c.from('leave_records').select('*, staff(full_name)').limit(1)])out.push(await q.then(x=>x.error?x.error.message:'read'));
      window.__refused.length=0;return out;});
    eq(r,['column appointments.staff_id does not exist','column clinical_records.ward does not exist','column patients.phone does not exist','read','read'],'unknown columns are refused');
    refused=[];errors.length=0;
    // Every analytics category, the service page and the roster's attendance; the other tests open the rest.
    await go(page,'analytics');await page.waitForSelector('.ws-metric');
    for(const cat of await page.$$eval('[role=tab][data-cat]',t=>t.map(x=>x.dataset.cat))){
      await page.click('[role=tab][data-cat="'+cat+'"]');await until(()=>page.evaluate(()=>!!document.querySelector('.ws-metric,.ws-inactive')&&!document.querySelector('.ws-loading,.v2-skel')),5000,cat+' shown');
      eq(await page.$$eval('.ws-metric .ws-note',n=>n.map(x=>x.textContent).filter(x=>/could not be/i.test(x))),[],cat+': every figure could be worked out');
    }
    eq(await page.evaluate(()=>window.__refused),[],'nothing refused');eq(errors,[],'page errors');await ctx.close();
  });
  await test('2027 follows the current version’s own rules for stomas, the Handover list and flange changes (600 made-up patients)',async()=>{
    const {page,ctx}=await newPage();await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>typeof patientStomaList==='function'&&typeof buildHandoverDueReminders==='function',null,{timeout:20000});
    await page.addScriptTag({url:BASE+'/assets/workspace-2027/data.js'});await page.addScriptTag({url:BASE+'/assets/workspace-2027/views.js'});
    const r=await page.evaluate(first=>{
      let seed=first;const rnd=()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return ((t^t>>>14)>>>0)/4294967296;};
      const pick=a=>a[Math.floor(rnd()*a.length)],some=p=>rnd()<p,n=k=>Math.floor(rnd()*k);
      const day=k=>new Date(Date.parse(TODAY+'T12:00:00Z')+k*864e5).toISOString().slice(0,10),past=()=>day(-1-n(500)),near=()=>day(n(9)-6);
      const TYPES=['Loop Ileostomy','End Colostomy','Urostomy','End Ileostomy',''],TWO=['Stomahesive Flange 57mm','Hollister 25300','Drainable Bag 45mm','Microporous 57mm','Deep Convexity 45/22mm'],ONE=['Salts XND1352','Test One Piece','Hollister 3778','Test Pouch'];
      const people=[];
      for(let i=0;i<600;i++){
        const p={id:'rp'+i,first_name:'Test',surname:'Random'+i,id_card:'8'+String(100000+i)+'T',followup_status:pick(['active','active','active','active','active','reversed','deceased','discharged_gozo','paused',null]),is_inpatient:some(.8)};
        if(some(.9)){p.surgery_date=some(.95)?past():day(5);p.stoma_type=pick(TYPES);p.stoma_location=pick(['LIF','RIF','']);}
        if(some(.15))p.reversal_date=some(.85)?day(-n(200)):day(3);
        if(some(.08))p.stoma_superseded_date=past();
        if(some(.05))p.deceased_date=past();
        if(some(.05))p.extra_statuses=JSON.stringify([pick(['deceased','reversed','relocated_overseas'])]);
        const first=[];if(some(.2))first.push({...(some(.8)?{uid:'in'+i}:{}),type:pick(TYPES),location:'MID',...(some(.3)?{mucus_fistula:true}:{}),...(some(.2)?{reversal_date:past()}:{}),...(some(.15)?{superseded_date:past()}:{})});
        if(first.length)p.initial_stomas=some(.5)?JSON.stringify(first):first;
        const later=[];if(some(.25))later.push({...(some(.85)?{uid:'ne'+i}:{}),type:pick(TYPES),location:'LUQ',formed_date:some(.9)?past():null,...(some(.2)?{reversal_date:past()}:{}),...(some(.15)?{superseded_date:past()}:{})});
        if(later.length)p.extra_stomas=JSON.stringify(later);
        const named=['base',...first.map(s=>s.uid),...later.map(s=>s.uid)].filter(Boolean),ref=[];
        for(let k=n(3);k>0&&some(.5);k--)ref.push({...(some(.85)?{uid:'rf'+i+'-'+k}:{}),...(some(.6)?{target_uid:pick(named)}:{}),type:some(.7)?pick(TYPES):'',formed_date:some(.9)?past():null,...(some(.15)?{closure_date:past()}:{}),...(some(.1)?{superseded_date:past()}:{})});
        if(ref.length)p.extra_refashionings=JSON.stringify(ref);
        if(!ref.length&&some(.08)){p.refashion_formed_date=past();if(some(.3))p.refashion_closure_date=past();}
        if(!later.length&&some(.08)){p.newstoma_formed_date=past();p.newstoma_location='LIF';if(some(.3))p.newstoma_closure_date=past();}
        const uids=[...named,...ref.map(s=>s.uid)].filter(Boolean);
        // Not with a stoma from before ids were kept: once an operation is recorded the current version's bell
        // no longer finds that stoma, while 2027 still shows its flange change (the safe side).
        const ids=![...first,...later,...ref].some(s=>!s.uid)&&!p.refashion_formed_date&&!p.newstoma_formed_date;
        if(ids&&some(.2))p.stoma_operation_history=JSON.stringify([{id:'op'+i,date:some(.7)?past():null,...(some(.3)?{date_unknown:true}:{}),affected:uids.filter(()=>some(.6)).map(uid=>({uid,state:pick(['present','reversed','refashioned','replaced'])}))}]);
        if(some(.06)){p.patient_kind='fistula';p.fistula_category=pick(['fistula','bagging']);p.fistula_operation_date=past();if(some(.8)){p.surgery_date=null;p.stoma_type='';p.initial_stomas=p.extra_stomas=p.extra_refashionings=p.stoma_operation_history=null;}uids.push('fistula','fistula');}
        if(some(.85))p.flange_due=near();
        p.inpatient_notes=pick(['','',pick(TWO)+' - flange due 12/12/2026',pick(ONE),pick(TWO)+', Test Paste','Patient reviewed']);
        const eps=[];for(let k=n(3);k>0;k--){const rec=day(-n(20)-1),rows=[];for(let q=n(4);q>0;q--)rows.push({...(some(.9)?{stoma_uid:pick([...uids,...uids,'unassigned','ref:'+(ref[0]&&ref[0].formed_date||'#0')])}:{}),appliances:some(.12)?[]:[pick(some(.6)?TWO:ONE)],accessories:some(.4)?['Test Paste']:[],...(some(.8)?{changed_on:day(-n(20))}:{})});
          eps.push({id:'re'+i+'-'+k,patient_id:p.id,kind:'episode',record_date:rec,is_current:true,discharge_date:null,appliances:some(.5)?JSON.stringify(rows):rows});}
        people.push({p,eps});
      }
      const D=window.WSData,out={stomas:[],until:[],leave:[],flange:[],n:0,due:0,left:0,closed:0},same=(list,a,b,who)=>{if(JSON.stringify(a)!==JSON.stringify(b))list.push({who,now:a,page:b});};
      people.forEach(({p,eps})=>{
        const clone=JSON.parse(JSON.stringify(p)),mine=D._norm(clone),order=eps.slice().sort((a,b)=>a.record_date.localeCompare(b.record_date)||a.id.localeCompare(b.id));
        const list=patientStomaList(p).map(s=>[s.formed_date||'',s.number,!!s.present]),time=stomaTimeline(p).filter(s=>s.origin!=='fistula').map(s=>[s.uid,String(s.ended||''),String(s.type||'').trim()&&!s.mf?String(s.type).trim():s.mf?'Mucus Fistula':'']);
        same(out.stomas,list,mine._stomas.map(s=>[s.formed,s.number,s.present]),p);
        same(out.until,time,mine._stomas.map(s=>[s.uid,s.until,s.type]),p);
        const leave=handoverShouldAutoLeave(p);same(out.leave,leave,mine._offWard,p);
        const bell=buildHandoverDueReminders([p],eps).some(x=>x.kind==='flange'),due=D._flangeDue(mine,order),on=(p.is_inpatient||eps.length>0)&&!mine._offWard&&!!due&&due<=TODAY;
        same(out.flange,bell,on,{p,eps});
        out.n++;if(bell)out.due++;if(leave)out.left++;out.closed+=list.filter(s=>!s[2]).length;
      });
      return {...out,two:[[...TWO_PIECE_NAMES].sort(),[...D._TWO_PIECE].sort()],renamed:[RENAMED_ACCESSORIES,D._RENAMED],
        cancelled:[Object.fromEntries(Object.entries(CANCELLATION_REASONS).filter(([k])=>k!=='unknown').map(([k,v])=>[k,Object.fromEntries(v)])),window.WSViews._CANCELLED],
        tele:[true,false,null,undefined,'true'].map(v=>[isTeleAppointment({community_followup:v}),D.isTele({community_followup:v})])};
    },+(process.env.WS_SEED||20270101));   // WS_SEED=… tries other made-up patients
    for(const k of ['stomas','until','leave','flange'])assert(!r[k].length,k+': '+r[k].length+' of '+r.n+' differ, e.g. '+JSON.stringify(r[k][0]));
    assert(r.due>40&&r.left>60&&r.closed>150,'the made-up patients cover the rules: '+JSON.stringify([r.due,r.left,r.closed]));
    console.log('    same as the current version for '+r.n+' made-up patients: '+r.due+' flange changes due, '+r.left+' off the Handover, '+r.closed+' stomas no longer present');
    eq(r.two[1],r.two[0],'the two-piece products are the same list');eq(r.renamed[1],r.renamed[0],'the renamed accessories too');
    eq(r.cancelled[1],r.cancelled[0],'and the cancellation reasons');r.tele.forEach(([a,b])=>eq(b,!!a,'tele follow-ups'));
    await ctx.close();
  });
  await test('2027 counts and names the same patients as the current version: Handover, Registry, tele follow-ups; what cannot be read is said',async()=>{
    const d=n=>addDay(TODAY,n);
    const tweak=db=>{
      const p=(id,more)=>({id,first_name:'Test',surname:id,id_card:'81000'+id.slice(2)+'T',sex:'Female',date_of_birth:'1950-01-01',stoma_type:'End Colostomy',surgery_date:d(-30),followup_status:'active',created_at:d(-30)+'T10:00:00Z',...more});
      db.patients.push(
        p('mx01',{phone_number:'2100 0001'}),                                                        // an admission still open, no ward mark: on the Handover
        p('mx02',{is_inpatient:true,deceased_date:d(-1),followup_status:'deceased'}),                 // the Handover takes this one off by itself
        p('mx03',{is_inpatient:true,inpatient_ward:'W9',patient_kind:'fistula',fistula_category:'fistula',stoma_type:null,surgery_date:null}),   // on the Handover, not a stoma patient
        p('mx04',{archived:true,archived_at:d(-3)+'T10:00:00Z'}),
        p('mx05',{patient_kind:'fistula',fistula_category:'bagging',stoma_type:null,surgery_date:null}));
      db.clinical_records.push({id:'mxe1',patient_id:'mx01',kind:'episode',title:'Inpatient visit',detail:'Ward W8, Bed 3',status:'Admitted',record_date:d(-4),is_current:true});
      db.appointments.push({id:'mxt1',patient_id:'p30',appt_date:TODAY,appt_slot:'06:41:09',status:'booked',community_followup:true},
        {id:'mxt2',patient_id:'p31',appt_date:d(-3),appt_slot:'06:41:09',status:'attended',community_followup:true},
        {id:'mxc1',patient_id:'p32',appt_date:d(-2),appt_slot:'10:00',status:'cancelled',cancellation_source:'clinic',cancellation_reason:'staff_unavailable'},
        {id:'mxc2',patient_id:'p33',appt_date:d(-2),appt_slot:'10:30',status:'cancelled'});
    };
    const {page,ctx,db,errors}=await newPage({tweak,at:TODAY+'T12:00:00Z'});await openWs(page);await page.waitForSelector('[data-widget="priority"] [data-todo]');
    // The Handover of the current version is the measure.
    await page.click('[data-metric="inpatients"]');const f=page.frameLocator('iframe.v2-embed-frame');
    const names=await until(()=>f.locator('#hv-body').evaluate(b=>{const t=b.innerText;return /Person01|PERSON01/.test(t)?t.toUpperCase():'';}),15000,'the Handover is shown');
    const on=db.patients.filter(p=>names.includes((p.surname||'').toUpperCase())&&/^(p[1-4]|mx0\d)$/.test(p.id)).map(p=>p.id).sort();
    eq(on,['mx01','mx03','p1','p2','p3','p4'],'who the current version has on the Handover');
    await page.goBack();await page.waitForSelector('[data-widget="priority"] [data-todo]');
    eq(await page.textContent('[data-metric="inpatients"] strong'),String(on.length),'Today: the same number of inpatients');
    const ward=await page.textContent('[data-widget="inpatients"]');assert(/Test mx01/.test(ward)&&/Test mx03/.test(ward)&&!/Test mx02/.test(ward),'and the same people');
    // A tele follow-up has no time to wait for: listed as Tele, never "still to come" or "not marked".
    eq(await page.textContent('[data-metric="appointments"] strong'),'3','two clinic visits and the tele follow-up');
    assert(/None still to come/.test(await page.textContent('[data-metric="appointments"]')),'nobody to wait for');
    eq(await page.locator('[data-todo="unmarked"] .v2-tag').textContent(),'2','only the two clinic visits need marking');
    await page.click('[data-widget="clinic"] details summary');
    eq(await page.locator('[data-widget="clinic"] details .v2-appt-time').allTextContents(),['Tele','09:00','09:30'],'Tele in place of a time');
    // Why a clinic visit was cancelled, in the words of the current version.
    await page.evaluate(()=>WS2027._openSummary('appointments'));await page.waitForSelector('summary:has-text("Cancelled in the last 30 days")');
    await page.click('summary:has-text("Cancelled in the last 30 days")');
    const cancelled=await page.locator('details:has(summary:has-text("Cancelled in the last 30 days")) tbody tr').evaluateAll(r=>r.map(x=>[...x.cells].map(c=>c.textContent.trim())));
    const why=name=>(cancelled.find(t=>t[1].includes(name))||[]).at(-1);
    eq([why('Person32'),why('Person33'),why('Person03')],['by the clinic · Staff unavailable','Reason not recorded','by the patient · Transport difficulty · Test note'],'who cancelled and why');
    // Analytics: stoma patients of the Registry, inpatients of the Handover, clinic visits without the tele follow-up.
    await go(page,'analytics');
    const metric=label=>page.locator('.ws-metric',{has:page.locator('h3',{hasText:new RegExp('^'+label+'$')})});
    const value=async(cat,label)=>{await page.click('[role=tab][data-cat="'+cat+'"]');await metric(label).locator('.ws-value').waitFor();return metric(label).locator('.ws-value').textContent();};
    eq(await value('overview','Registered patients'),String(db.patients.length-3),'registered: without the archived record and the two fistula / bagging patients');
    eq(await value('service','Inpatients now'),String(on.length),'inpatients');
    eq(await value('overview','Clinic attendances'),String(db.appointments.filter(a=>a.status==='attended'&&!a.community_followup&&a.appt_date>addDay(TODAY,-364)).length),'attendances');
    const rec=async label=>Number(await metric('Ward and clinic activity').locator('.ws-bar',{hasText:label}).locator('strong').textContent());
    await value('nursing','Ward and clinic activity');
    eq([await rec('Admission'),await rec('Encounter')],[db.clinical_records.length,db.encounters.filter(e=>!/^Schedule/.test(e.nursing_report)).length],'admissions and reviews are counted');
    // Search: by telephone too; an archived or fistula record says so.
    const find=async q=>{await page.keyboard.press('Control+k');await page.waitForSelector('#v2-palette[open]');await page.fill('#v2-q',q);let t=[];await until(async()=>{t=await page.locator('#v2-results [role=option]').allTextContents();return t.length&&t.every(x=>/Test mx/.test(x));},4000,'search '+q);await page.keyboard.press('Escape');return t;};
    eq((await find('2100 0001')).length,1,'found by telephone');
    eq([await find('mx04'),await find('mx05'),await find('mx03')],[['Test mx04 · 8100004T · ArchivedPatient'],['Test mx05 · 8100005T · Bagging advicePatient'],['Test mx03 · 8100003T · Fistula patientPatient']],'labelled');
    // The admissions cannot be read: said on Today and in Alerts, never shown as "nothing due".
    await page.evaluate(()=>{WSData.init(window.supabase.createClient(),'x');window.__FAIL={clinical_records:99};});
    await page.evaluate(()=>WS2027._openSummary('overview'));
    await until(()=>page.locator('[data-todo="flange"]').textContent().then(t=>/Could not be checked here/.test(t)),5000,'Today says so');
    await page.click('#v2-alerts');await until(()=>page.textContent('#v2-alerts-drawer').then(t=>/Flange changes not checked/.test(t)),4000,'Alerts say so');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('analytics: figures match the records, drill-down lists the right patients',async()=>{
    const {page,ctx,db}=await newPage();await openWs(page);await go(page,'analytics');
    const metric=label=>page.locator('.ws-metric',{has:page.locator('h3',{hasText:new RegExp('^'+label+'$')})});
    await page.click('[role=tab][data-cat="quality"]');await page.waitForSelector('.ws-metric');
    eq(await metric('No date of birth').locator('.ws-value').textContent(),String(db.patients.filter(p=>!p.date_of_birth).length),'no date of birth');
    eq(await metric('Possible duplicates').locator('.ws-value').textContent(),'1','duplicate ID found despite spacing / leading zero');
    await metric('Possible duplicates').locator('text=List these patients').click();
    const list=await page.textContent('.ws-drill');assert(/Test Person07/.test(list)&&/Test Duplicate/.test(list),'both duplicates listed');
    await page.click('[role=tab][data-cat="service"]');await page.waitForSelector('.ws-metric');
    eq(await metric('Inpatients now').locator('.ws-value').textContent(),String(db.patients.filter(p=>p.is_inpatient).length),'inpatients');
    await page.click('[role=tab][data-cat="overview"]');await page.waitForSelector('.ws-metric');
    await page.selectOption('select[aria-label="Reporting period"]','all');await page.waitForTimeout(150);
    eq(await metric('Registered patients').locator('.ws-value').textContent(),String(db.patients.length),'registered');
    const allFormed=+await metric('Stomas formed').locator('.ws-value').textContent();
    await page.selectOption('select[aria-label="Reporting period"]','12m');await page.waitForTimeout(150);
    assert(+await metric('Stomas formed').locator('.ws-value').textContent()<allFormed,'period filter narrows the count');
    for(const cat of ['oncology','qol','predictive','research']){
      await page.click('[role=tab][data-cat="'+cat+'"]');
      assert(/Inactive|Not available/.test(await page.textContent('.ws-inactive')),cat+' explains why');
      eq(await page.$$eval('.ws-value',x=>x.length),0,cat+' shows no numbers');
    }
    await page.click('.v2-seg button:has-text("Service activity")');await page.waitForSelector('text=Today and this week');await ctx.close();
  });
  await test('pages from the current version inside 2027 take the 2027 colours and icons; codes, print rules and the current version stay the same',async()=>{
    let {page,ctx,errors}=await newPage();
    const embedFrame=async(tab,ready)=>{
      await page.goto('about:blank');await page.goto(PAGE+'#page='+encodeURIComponent(tab));
      const fr=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:8000})).contentFrame();
      await until(()=>fr.evaluate(ready).catch(()=>false),20000,tab+' shown');
      return fr;
    };
    // The patient record: brand teal is the 2027 purple; emoji in front of buttons are 2027 line icons.
    let fr=await embedFrame('record:p5',()=>!!document.querySelector('#page-patient-record .pd-home-actions .psm-btn-primary')&&!!window.WSIcons&&
      [...document.querySelectorAll('button')].some(b=>/Blood investigations list/.test(b.textContent)&&b.querySelector('svg.wse-ic')));
    // (The record redraws while it loads, so each read retries until its buttons are there.)
    const rec=await until(()=>fr.evaluate(()=>{
      const blood=[...document.querySelectorAll('button')].find(b=>/Blood investigations list/.test(b.textContent));
      if(!blood||!blood.querySelector('svg.wse-ic')||!document.querySelector('#page-patient-record .pd-home-actions .psm-btn-primary'))return null;
      return {embed:document.documentElement.classList.contains('ws-embed'),
        teal:getComputedStyle(document.documentElement).getPropertyValue('--teal').trim().toLowerCase(),
        primary:getComputedStyle(document.querySelector('#page-patient-record .pd-home-actions .psm-btn-primary')).backgroundColor,
        bloodIcon:blood.querySelector('svg.wse-ic').dataset.icon,bloodText:blood.textContent.trim()};
    }),15000,'record read');
    eq(rec,{embed:true,teal:'#7864c5',primary:'rgb(120, 100, 197)',bloodIcon:'flask',bloodText:'Blood investigations list'},'record in the 2027 look');
    // How it behaves, on synthetic markup added to the same page.
    const r=await fr.evaluate(async()=>{
      const tick=()=>new Promise(res=>setTimeout(res,30));
      const box=document.createElement('div');
      box.innerHTML='<button id="wt-a" type="button">🖨️ Print list</button><button id="wt-b" type="button" title="Delete">🗑</button>'+
        '<span id="wt-c" style="background:#0d7377">x</span><span id="wt-g" style="background:#0f766e">x</span><p id="wt-d">🖨 in a sentence</p>';
      document.body.append(box);
      const st=document.createElement('style');st.textContent='#wt-e{color:#0d7377}@media print{#wt-f{color:#0d7377}}';document.head.append(st);
      await tick();
      const a=document.getElementById('wt-a'),b=document.getElementById('wt-b'),bg=id=>getComputedStyle(document.getElementById(id)).backgroundColor;
      const out={a:[a.querySelector('svg.wse-ic')?.dataset.icon,a.textContent.trim()],b:[b.querySelector('svg.wse-ic')?.dataset.icon,b.textContent.trim()],
        added:bg('wt-c'),code:bg('wt-g'),sentence:document.getElementById('wt-d').textContent,
        screen:st.sheet.cssRules[0].cssText.includes('120, 100, 197'),print:st.sheet.cssRules[1].cssText.includes('13, 115, 119')};
      // The page rewrites a label: the old icon goes and one new icon is drawn; no emoji, no icon.
      const t=a.lastChild;t.data='💾 Save list';await tick();
      out.rewritten=[[...a.querySelectorAll('svg.wse-ic')].map(x=>x.dataset.icon),a.textContent.trim()];
      t.data='Saved';await tick();
      out.plain=[a.querySelectorAll('svg.wse-ic').length,a.textContent.trim()];
      box.remove();st.remove();return out;
    });
    eq(r.a,['print','Print list'],'emoji in a button becomes a 2027 icon');
    eq(r.b,['trash','🗑'],'an icon-only button keeps its name for screen readers');
    eq([r.added,r.code],['rgb(120, 100, 197)','rgb(15, 118, 110)'],'markup added later is recoloured; a code colour is not');
    eq(r.sentence,'🖨 in a sentence','emoji in ordinary text are left alone');
    eq([r.screen,r.print],[true,true],'screen rules recoloured, print-only rules untouched (paper copies look the same)');
    eq(r.rewritten,[['save'],'Save list'],'a rewritten label gets one fresh icon');
    eq(r.plain,[0,'Saved'],'and none when the new label has no emoji');
    // Handover: the light 2027 header, with the ward-sheet codes kept; the two purple actions stay apart.
    fr=await embedFrame('handover',()=>!!document.querySelector('.hv-xl thead th.icon')&&!!document.querySelector('.hv-discharge-letters.is-done')&&!!document.querySelector('.hv-discharge-letters:not(.is-done)'));
    const ho=await fr.evaluate(()=>{const c=s=>getComputedStyle(document.querySelector(s));
      return {tick:c('.hv-xl thead th.icon').backgroundColor,head:c('.hv-xl thead tr:not(.hv-bannerrow) th:not(.icon)').backgroundColor,
        done:c('.hv-discharge-letters.is-done').backgroundColor,letters:c('.hv-discharge-letters:not(.is-done)').backgroundColor,
        discharge:c('.hv-actions-cell .hv-discharge-patient').backgroundColor};});
    eq(ho,{tick:'rgb(255, 213, 74)',head:'rgb(240, 243, 248)',done:'rgb(21, 128, 61)',letters:'rgb(255, 255, 255)',discharge:'rgb(120, 100, 197)'},
      'yellow tick columns and the green done letter kept; Discharge letters (outline) apart from Discharge patient (purple)');
    // Overtime Follow-ups: each nurse keeps her own caseload colour.
    fr=await embedFrame('ot-followup',()=>document.querySelectorAll('.otf-owner').length>=5);
    const own=await fr.evaluate(()=>Object.fromEntries([...document.querySelectorAll('.otf-owner')].map(b=>[b.textContent.trim(),getComputedStyle(b).borderTopColor])));
    eq([own.Tracey,own.Jacqueline],['rgb(15, 118, 110)','rgb(124, 58, 237)'],'Tracey teal, Jacqueline purple');
    eq(new Set(['Jacqueline','Jason','Lorraine','Tracey'].map(n=>own[n])).size,4,'four different nurse colours');
    eq(errors,[],'no page errors');
    await ctx.close();
    // The current version itself is unchanged: no recolouring, no icon swap.
    ({page,ctx,errors}=await newPage());await page.goto(BASE+'/index.html?stay=1#patient=p5');
    await page.waitForSelector('#page-patient-record .pd-home-actions .psm-btn-primary',{timeout:20000});
    const cl=await until(()=>page.evaluate(()=>{
      const blood=[...document.querySelectorAll('button')].find(b=>/Blood investigations list/.test(b.textContent));
      if(!blood)return null;
      return {embed:document.documentElement.classList.contains('ws-embed'),icons:document.querySelectorAll('svg.wse-ic').length,
        teal:getComputedStyle(document.documentElement).getPropertyValue('--teal').trim(),blood:blood.textContent.trim()};}),15000,'record drawn');
    eq(cl,{embed:false,icons:0,teal:'#0d7377',blood:'🧪 Blood investigations list'},'the current version keeps its own look');
    await ctx.close();
  });
  await test('clinical care: Handover and Surgical Rotation are separate pages; there is no page for complications',async()=>{
    const {page,ctx,errors}=await newPage();await openWs(page);
    await page.click('#v2-nav [data-area="handover"]');await page.click('#v2-nav [data-area-page="handover"]');
    await page.waitForSelector('iframe.v2-embed-frame');
    eq(await page.getAttribute('iframe.v2-embed-frame','src'),'../index.html?stay=1&embed=1#tab=handover','Classic Handover with its colour codes');
    eq(await page.textContent('#v2-h1'),'Handover','heading');
    await page.goto('about:blank');await page.goto(PAGE+'#care');await page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');   // the old address of this page, in a tab of its own
    eq(await page.textContent('#v2-h1'),'Handover','the old address');
    const rot=page.locator('#v2-nav [data-area="surgical-rotation"]');
    if(await rot.getAttribute('aria-expanded')==='false')await rot.click();
    await page.click('#v2-nav [data-area-page="surgical-rotation"]');
    await page.waitForSelector('iframe.v2-embed-frame[data-page="surgical-rotation"]');
    eq(await page.textContent('#v2-h1'),'Surgical Rotation','its own page');
    const rf=await (await page.$('iframe.v2-embed-frame')).contentFrame();
    await until(()=>rf.evaluate(()=>!!document.querySelector('#page-surgical-rotation.active')).catch(()=>false),15000,'rotation page shown in place');
    assert(/embed=1/.test(rf.url())&&await rf.evaluate(()=>document.documentElement.classList.contains('ws-embed')),'stays inside 2027 (no jump to the phone app)');
    // Complications are on the patient's own profile: no menu entry, nothing found by that name, and a kept link still opens the Handover.
    eq(await page.$$eval('#v2-nav [data-area-page]',x=>x.filter(b=>/complication/i.test(b.dataset.areaPage+b.textContent)).length),0,'not in the menu');
    await page.keyboard.press('Control+k');await page.keyboard.type('complications');await page.waitForTimeout(300);
    assert(!/Open complications/i.test(await bodyText(page)),'not in the search');await page.keyboard.press('Escape');
    await page.evaluate(()=>{location.hash='#care';});await page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');
    await until(async()=>await page.textContent('#v2-h1')==='Handover',4000,'an old link to it opens the Handover');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });
  await test('appointments: clinic day, double booking and awaiting list',async()=>{
    const {page,ctx,db}=await newPage();await openWs(page);await go(page,'appointments');await page.waitForSelector('text=Possible double bookings');
    const t=await wsText(page);
    assert(/Possible double bookings \(1\)/.test(t),'one double booking');
    const awaiting=expectedFollowups(db,TODAY).length;
    assert(awaiting>0,'the fixtures have patients to book');
    assert(new RegExp('Awaiting an appointment \\('+awaiting+'\\)').test(t),'awaiting = '+awaiting);
    const due=await page.locator('details:has(summary:has-text("Awaiting an appointment")) tbody tr td:nth-child(4)').allTextContents();
    assert(due.length===awaiting&&due.every(x=>/(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}/.test(x)),'review month written out: '+due.slice(0,3));
    assert(/2 appointments/.test(t),'today has 2 appointments');await ctx.close();
  });
  await test('patient profile: stomas, timeline, records, letters, link to the full record, favourite',async()=>{
    const {page,ctx}=await newPage();await page.goto(PAGE+'#holistic=p5');await page.waitForSelector('text=Open the full record');
    const t=await wsText(page);
    assert(/Stomas and operations \(2\)/.test(t),'two stomas');assert(/Mucus Fistula/.test(t),'later stoma');
    assert(/Discharge letter/.test(t)&&/Test letter to GP/.test(t),'letters and correspondence');
    assert(/loop ileostomy/i.test(t),'operation note in the clinic wording');
    assert(/Episode Inpatient visit · Admitted · Ward W3 · bed 7 → discharged /.test(t.replace(/\s+/g,' ')),'the ward of the admission');
    assert(/Test review of the new stoma — Test Nurse Two/.test(t),'the review is on the timeline');
    assert(/Test stoma · W3 — Test Bag 57mm, Test Belt/.test(t),'appliance history');
    eq(await page.getAttribute('text=Open the full record','href'),'../index.html?stay=1#patient=p5','link to the full record');
    await page.selectOption('select[aria-label="Show in the timeline"]','Stoma');
    const items=await page.$$eval('.ws-timeline li',l=>l.map(x=>x.textContent));assert(items.length&&items.every(x=>/Stoma/.test(x)),'timeline filter');
    await page.click('.v2-fav');eq(await page.getAttribute('.v2-fav','aria-pressed'),'true','starred');
    await go(page,'overview');await until(()=>page.textContent('[data-widget="recent"]').then(t=>/Test Person05 \(favourite\)/.test(t)),3000,'favourite on the overview');
    eq(await page.locator('[data-widget="recent"] button',{hasText:'Test Person05'}).locator('[data-icon="star"]').count(),1,'marked with a star');
    // Reviews with their versions and nurse; a Schedule 5 step is not a review.
    const see=async id=>{await page.goto('about:blank');await page.goto(PAGE+'#holistic='+id);await page.waitForSelector('text=Open the full record');return (await wsText(page)).replace(/\s+/g,' ');};
    const one=await see('p1');
    assert(/1 episode, 1 review\)/.test(one)&&/version 2 · Test Nurse One/.test(one),'one review, second version');
    assert(/Schedule 5 Schedule 5 permit — Signed/.test(one)&&/Encounter Stoma: Pink and healthy — version 2/.test(one),'the timeline tells them apart');
    // A refashioned stoma is not shown as present; its number stays with the new one.
    const re=await see('p23');
    assert(/Stoma 1 · [^·]+ · LIF Refashioned/.test(re)&&/Stoma 1 · End Ileostomy Present/.test(re),'refashioned: '+re.slice(0,600));
    // A part that cannot be read is named, never shown as "none".
    await page.evaluate(()=>{WSData.init(window.supabase.createClient(),'x');window.__FAIL={encounters:99};});
    await page.evaluate(()=>WS2027._openSummary('patient',{pid:'p1'}));
    await until(()=>wsText(page).then(t=>/could not be read: Encounters/.test(t)),4000,'names what is missing');
    await ctx.close();
  });
  await test('staff roster: every cell matches the current version; week and day views; legend in words',async()=>{
    // The current version renders the same month first.
    let {page,ctx}=await newPage();await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>document.querySelectorAll('#rt tbody tr').length>3,null,{timeout:20000});
    const classic=await page.evaluate(()=>{const out={};let sect='';document.querySelectorAll('#rt tbody tr').forEach(tr=>{if(tr.classList.contains('sr')){sect=tr.textContent.trim().toLowerCase();return;}
      const name=tr.querySelector('.td-name');if(!name)return;
      out[sect+'|'+name.childNodes[0].textContent.trim()]=[...tr.querySelectorAll('td')].slice(2).map(td=>{const c=td.querySelector('.cod-code')||td.querySelector('.dchip');const t=(c&&c.childNodes[0]?c.childNodes[0].textContent:'').trim();return t==='·'?'':t;});});return out;});
    const classicFills=await page.$$eval('#page-roster .legend .ld',xs=>
      Object.fromEntries(xs.map(x=>[x.textContent.trim(),getComputedStyle(x).backgroundColor])));
    eq(Object.keys(classicFills).length,11,'all Classic legend fills sampled');
    await ctx.close();
    ({page,ctx}=await newPage());await openWs(page);await page.evaluate(()=>WS2027._openSummary('roster'));await page.waitForSelector('.v2-roster tbody tr[data-staff]',{timeout:15000});
    const v2=await page.evaluate(()=>{const out={};let sect='';document.querySelectorAll('.v2-roster tbody tr').forEach(tr=>{if(tr.classList.contains('v2-sect')){sect=tr.textContent.trim().toLowerCase();return;}
      out[sect+'|'+tr.dataset.staff]=[...tr.querySelectorAll('td .v2-code')].map(c=>c.dataset.code);});return out;});
    const keys=Object.keys(v2);assert(keys.length>=6,'rows: '+keys.length);
    let cells=0;keys.forEach(k=>{assert(classic[k],'row in the current version: '+k);eq(v2[k],classic[k],'codes for '+k);cells+=v2[k].length;});
    const all=[].concat(...Object.values(v2));['S','L','St','OT','TOL','TIL','R','M','D'].forEach(c=>assert(all.includes(c),'code '+c+' exercised'));
    console.log('    roster parity: '+keys.length+' rows, '+cells+' cells identical');
    assert(await page.$('.v2-code.is-cod'),'change of duty marked');
    const legend=await page.textContent('.v2-legend');['Day','Rest / off','Sick','Annual leave','TIL off','Change of duty in'].forEach(w=>assert(legend.includes(w),'legend '+w));
    eq(await page.$$eval('.v2-roster tbody .v2-code .sr-only',x=>x.every(s=>s.textContent.trim().length>0)),true,'every cell has words, not only colour');
    const colours=()=>page.evaluate(()=>{
      const fill=el=>getComputedStyle(el).backgroundColor;
      const legend=Object.fromEntries([...document.querySelectorAll('.v2-legend .v2-code')].map(el=>[el.dataset.shade,fill(el)]));
      const cells=[...document.querySelectorAll(':is(.v2-roster,.v2-daycard) .v2-code[data-shade]:not([data-shade=""])')];
      const mismatches=cells.filter(el=>legend[el.dataset.shade]!==fill(el)).map(el=>el.dataset.shade);
      return {legend,mismatches};
    });
    eq(await colours(),{legend:classicFills,mismatches:[]},'Classic fills match preview legend and month badges');
    for(const dir of ['in','off'])assert(await page.$('.v2-roster .v2-code[data-shade="COD-'+dir+'"]'),'real fixture exercises both COD fills');
    await page.click('#v2-theme');
    eq(await colours(),{legend:classicFills,mismatches:[]},'Classic colours stay fixed in dark mode');
    await page.click('#v2-theme');
    await shot(page,'desktop-roster');
    await page.click('.v2-seg [data-view="week"]');await until(()=>page.$$eval('.v2-roster thead th',x=>x.length===8),3000,'week shows 7 days');
    eq(await colours(),{legend:classicFills,mismatches:[]},'week badges match');
    await page.click('.v2-seg [data-view="day"]');await page.waitForSelector('.v2-daycard');
    eq(await colours(),{legend:classicFills,mismatches:[]},'day badges match');
    assert(/on duty/.test(await wsText(page)),'on duty count');
    await page.click('summary:has-text("Daily attendance")');await until(()=>wsText(page).then(t=>/Test Nurse OnePresent/.test(t)&&/Test Nurse TwoSick/.test(t)),3000,'daily attendance');
    assert(await page.getAttribute('a:has-text("Edit the roster")','href')==='../index.html?stay=1#tab=roster','edit link');
    await ctx.close();
  });
  await test('inventory: the order catalogue of the current version, filter, this week’s order',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await go(page,'inventory');await page.waitForSelector('#workspace .ws-table');
    const total=await page.evaluate(()=>ClinicOrdering.PART1.length);
    assert(new RegExp(total+' of '+total+' items').test(await wsText(page)),'all Part 1 items');
    await page.fill('input[aria-label="Filter products"]','P2019');await until(()=>page.$$eval('#workspace .ws-table tbody tr',r=>r.length===1),2000,'filter by code');
    await page.click('.v2-seg button:has-text("Cleaning")');assert(/ALUMINIUM FOIL|0 of/.test(await wsText(page)),'Part 2');
    assert(/Not started|Draft|Sent/.test(await wsText(page)),'this week’s order status');await ctx.close();
  });
  await test('administration: account, preview, links to the current version’s audit pages',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await go(page,'admin');
    const t=await wsText(page);assert(/jason\.test@example\.test/.test(t)&&/Administrator/.test(t),'account');
    assert(await page.getAttribute('a:has-text("Audit Trail")','href')==='../index.html?stay=1#tab=audit-trail','audit trail link');
    await ctx.close();
  });
  await test('failure and retry: an error is shown with Try again, and retrying loads it',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await go(page,'patients');await page.waitForSelector('.ws-row');
    await page.evaluate(()=>{WSData.init(window.supabase.createClient(),'x');window.__FAIL={roster:1};});   // nothing cached; the next roster read fails once
    await go(page,'roster');
    await page.waitForSelector('[role=alert]:has-text("Simulated network failure")');
    await page.click('[role=alert] >> text=Try again');await page.waitForSelector('.v2-roster');await ctx.close();
  });

  await test('Designer is removed from navigation, Administration, search and old links; Today has no layout-only pathway',async()=>{
    const {page,ctx}=await newPage();await openWs(page,PAGE+'#designer');
    eq(await page.evaluate(()=>WS2027._state().current),'overview','old link falls back safely');
    await page.waitForSelector('[data-widget="priority"] .v2-today-fu');
    eq(await page.locator('[data-widget="pathway"],.v2-flow').count(),0,'the pathway box is gone');
    eq(await page.locator('[data-nav="designer"]').count(),0,'no desktop tab');
    await go(page,'admin');
    assert(!/layout designer|open the designer/i.test(await wsText(page)),'no admin shortcut');
    await page.click('#v2-search');await page.fill('#v2-q','designer');
    await page.waitForTimeout(300);
    assert(!/Layout designer|Open Designer/i.test(await page.textContent('#v2-results')),'no search shortcut');
    await page.keyboard.press('Escape');
    await ctx.close();
    const mobile=await newPage({viewport:{width:390,height:844},touch:true,mobile:true});await openWs(mobile.page);
    await mobile.page.click('#v2-menu-btn');await mobile.page.waitForSelector('#v2-sidebar[aria-modal="true"]');
    eq(await mobile.page.locator('#v2-sidebar [data-nav="designer"]').count(),0,'no phone tab');
    await mobile.ctx.close();
  });

  /* ===== responsive, keyboard, accessibility, motion ===== */
  await test('no sideways scrolling and no clipped controls at 320–1920 px on every workspace',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    for(const w of [320,360,390,768,1024,1440,1920]){
      await page.setViewportSize({width:w,height:900});
      for(const id of ROUTES){await go(page,id);await page.waitForTimeout(150);assert(await noHScroll(page),id+' at '+w);
        const clipped=await page.evaluate(()=>{const W=innerWidth,out=[];document.querySelectorAll('#ws-app button,#ws-app a,#ws-app input,#ws-app select').forEach(el=>{
          if(!el.offsetParent||el.closest('.ws-table-wrap,.v2-roster-wrap,.v2-canvas,.ws-tabs,.v2-results'))return;const r=el.getBoundingClientRect();if(r.width&&(r.left<-1||r.right>W+1))out.push(el.textContent.trim().slice(0,30)||el.outerHTML.slice(0,60));});return out;});
        eq(clipped,[],'clipped controls on '+id+' at '+w);}
    }
    await ctx.close();
  });
  await test('keyboard only: skip link, sidebar, Escape back, tabs with arrow keys',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    await page.keyboard.press('Tab');eq(await page.evaluate(()=>document.activeElement.className),'skip-link','skip link first');
    await page.focus('#v2-nav [data-area="audit"]');await page.keyboard.press('Enter');
    await page.focus('#v2-nav [data-nav="analytics"]');await page.keyboard.press('Enter');await page.waitForSelector('[role=tab]');
    await page.focus('[role=tab][aria-selected=true]');await page.keyboard.press('ArrowRight');
    eq(await page.getAttribute('[role=tab][aria-selected=true]','data-cat'),'demographics','arrow moves the tab');
    await page.keyboard.press('End');eq(await page.getAttribute('[role=tab][aria-selected=true]','data-cat'),'quality','End');
    await page.keyboard.press('Escape');await until(()=>page.evaluate(()=>WS2027._state().current==='overview'),3000,'Escape goes back');
    await page.focus('#v2-nav [data-area="patients"]');await page.keyboard.press('Enter');
    await page.focus('#v2-nav [data-area-page="patients"]');await page.keyboard.press('Enter');
    await page.waitForSelector('iframe.v2-embed-frame[data-page="patients"]');
    await page.evaluate(()=>WS2027._openSummary('patients'));await page.waitForSelector('.ws-row');await page.focus('.ws-row');await page.keyboard.press('Enter');
    await page.waitForSelector('text=Open the full record');await ctx.close();
  });
  await test('accessibility checks on every view (names, labels, headings, ids, landmarks, touch targets)',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    const audit=()=>page.evaluate(()=>{
      const out=[],vis=el=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
      document.querySelectorAll('button,a[href],[role=tab],[role=button],[role=option]').forEach(el=>{if(!vis(el))return;const n=(el.getAttribute('aria-label')||el.textContent||'').trim();if(!n)out.push('unnamed '+el.outerHTML.slice(0,80));});
      document.querySelectorAll('input,select,textarea').forEach(el=>{if(!vis(el))return;if(!el.getAttribute('aria-label')&&!el.closest('label')&&!(el.id&&document.querySelector('label[for="'+el.id+'"]')))out.push('unlabelled '+el.outerHTML.slice(0,80));});
      const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);ids.filter((x,i)=>ids.indexOf(x)!==i).forEach(x=>out.push('duplicate id '+x));
      document.querySelectorAll('[tabindex]').forEach(el=>{if(+el.getAttribute('tabindex')>0)out.push('positive tabindex');});
      if(document.querySelectorAll('main').length!==1)out.push('main landmark');
      if(document.querySelectorAll('#workspace h1').length!==1)out.push('one h1 per workspace');
      if(!document.documentElement.lang)out.push('lang');
      document.querySelectorAll('#v2-nav button,#v2-bottom button,.v2-top .ws-btn,.v2-node,.v2-metric').forEach(el=>{if(!vis(el))return;const r=el.getBoundingClientRect();if(r.height<43.5)out.push('small target '+el.textContent.trim().slice(0,20)+' '+r.height);});
      return out;});
    for(const id of ROUTES){await go(page,id);await page.waitForTimeout(250);eq(await audit(),[],id);}
    await page.click('#v2-alerts');await page.waitForSelector('.v2-alert-item');eq(await audit(),[],'alerts drawer');await page.keyboard.press('Escape');
    await ctx.close();
  });
  await test('text contrast meets WCAG 2.2 AA (4.5:1) in light and dark themes',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    const check=()=>page.evaluate(()=>{
      const css=getComputedStyle(document.documentElement),v=n=>css.getPropertyValue(n).trim();
      const rgb=hex=>{const m=/^#?([0-9a-f]{6})$/i.exec(hex);if(!m)return null;const n=parseInt(m[1],16);return [(n>>16)&255,(n>>8)&255,n&255];};
      const lum=c=>{const [r,g,b]=c.map(x=>{x/=255;return x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4);});return .2126*r+.7152*g+.0722*b;};
      const ratio=(a,b)=>{const [x,y]=[lum(rgb(a)),lum(rgb(b))].sort((p,q)=>q-p);return (x+.05)/(y+.05);};
      const pairs=[['--ink','--canvas'],['--ink','--surface'],['--muted','--canvas'],['--muted','--surface'],['--muted','--surface-2'],['--accent-ink','--accent'],['--selection-ink','--selection'],['--nav-ink','--nav'],['--nav-muted','--nav'],
        ['--good','--good-soft'],['--warn','--warn-soft'],['--bad','--bad-soft'],['--teal-text','--surface'],['--accent','--surface']];
      return pairs.map(([f,b])=>[f+' on '+b,+ratio(v(f),v(b)).toFixed(2)]).filter(x=>!(x[1]>=4.5));});
    eq(await check(),[],'light theme pairs under 4.5');
    await page.click('#v2-theme');eq(await check(),[],'dark theme pairs under 4.5');await ctx.close();
  });
  await test('reduced motion: nothing animates; otherwise drawers and pages animate',async()=>{
    let {page,ctx}=await newPage({motion:'reduce'});await openWs(page);await page.click('#v2-alerts');await page.waitForSelector('#v2-alerts-drawer:not([hidden])');
    eq(await page.evaluate(()=>document.getAnimations().length),0,'no animation when reduced');await ctx.close();
    ({page,ctx}=await newPage({motion:'no-preference'}));await openWs(page);
    await page.click('#v2-alerts');assert(await page.evaluate(()=>document.getElementById('v2-alerts-drawer').getAnimations().length>0),'drawer slides in');
    await page.keyboard.press('Escape');await go(page,'patients');
    assert(await page.evaluate(()=>document.querySelector('.v2-page').getAnimations().length>0),'page enters');
    await page.waitForTimeout(450);eq(await page.evaluate(()=>getComputedStyle(document.querySelector('.v2-page')).transform),'none','animation ends in place');await ctx.close();
  });
  await test('motion: mobile groups and buttons animate, the clinic mark fades in once, and the device setting is followed',async()=>{
    const {page,ctx}=await newPage({viewport:{width:390,height:844},mobile:true,touch:true,motion:'no-preference'});
    await openWs(page);
    const mark=page.locator('.v2-clinic-mark[data-icon="stomaPouch"]');
    eq(await mark.getAttribute('aria-hidden'),'true','the pouch mark is decorative');
    eq(await mark.evaluate(el=>{const c=getComputedStyle(el);return [c.animationName,c.animationIterationCount];}),['v2-clinic-appear','1'],'one brief clinic mark entrance, no loop');
    await page.locator('#v2-bottom [data-nav="appointments"]').evaluate(el=>el.click());
    eq(await page.textContent('#v2-area-current'),'Appointments / Daily Clinic','page selected immediately');
    assert(await page.locator('#v2-bottom [data-nav="appointments"]').evaluate(el=>getComputedStyle(el).transitionProperty.includes('background-color')),'selected colour eases');
    await page.click('#v2-menu-btn');
    await page.locator('[data-area="calendar"]').evaluate(el=>el.click());
    assert(await page.locator('#v2-group-calendar').evaluate(el=>el.getAnimations().some(a=>a.animationName==='v2-unfold')),'group opens with motion');
    eq(await page.locator('#v2-motion').count(),0,'there is no Motion switch');
    await page.emulateMedia({reducedMotion:'reduce'});
    await until(()=>page.evaluate(()=>document.documentElement.dataset.motion==='off'),2000,'device reduced-motion preference is followed');
    eq(await page.evaluate(()=>document.getAnimations().length),0,'device preference stops all motion');
    await ctx.close();
  });
  await test('Europe/Malta dates and times, whatever the computer’s own time zone',async()=>{
    const {page,ctx}=await newPage({timezone:'Pacific/Auckland',locale:'en-US'});await openWs(page);
    const note=await page.textContent('#ws-data-note');const malta=new Date().toLocaleTimeString('en-MT',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/Malta'});
    assert(note.includes(malta),'data time in Malta time: '+note+' / '+malta);
    await go(page,'patients');await page.waitForSelector('.ws-row');{const tx=await page.innerText('#workspace');assert(/(^|\s)\d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}(\s|$)/m.test(tx),'dates as 02 Dec 2026: '+tx.slice(0,300));}await ctx.close();
  });

  /* ===== safety and performance ===== */
  await test('read-only: browsing everything only ever reads',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    for(const id of ROUTES){await go(page,id);await page.waitForTimeout(250);}
    await go(page,'analytics');for(const c of ['overview','demographics','surgical','complications','appliances','investigations','nursing','service','quality']){await page.click('[role=tab][data-cat="'+c+'"]');await page.waitForTimeout(120);}
    await go(page,'roster');for(const v of ['week','day','month'])await page.click('.v2-seg [data-view="'+v+'"]');
    await go(page,'patients');await page.waitForSelector('.ws-row');await page.click('.ws-row >> nth=4');await page.waitForSelector('text=Open the full record');
    await page.click('#v2-alerts');await page.waitForSelector('.v2-alert-item');await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');await page.keyboard.type('Test');await page.waitForTimeout(300);await page.keyboard.press('Escape');
    const ops=await page.evaluate(()=>[...new Set(window.__queries.map(q=>q.op))]);eq(ops,['select'],'only SELECT queries');
    eq(await page.evaluate(()=>window.__metaWrites||0),0,'no account writes while browsing');await ctx.close();
  });
  await test('kill switch: with the preview switched off nobody can open it',async()=>{
    const off=fs.readFileSync(path.join(ROOT,'assets/roster-version.js'),'utf8').replace('const ENABLED=true;','const ENABLED=false;');
    const {page,ctx}=await newPage();
    await page.route(/roster-version\.js/,r=>r.fulfill({body:off,contentType:'text/javascript'}));
    await page.route(/index\.html/,r=>r.fulfill({body:'ok',contentType:'text/html'}));
    await page.goto(PAGE);
    await until(()=>page.textContent('#ws-gate').then(t=>/Returning to Stoma Roster/.test(t)),4000,'generic return message');
    eq(await page.evaluate(()=>window.__queries.length),0,'no data read');await ctx.close();
  });
  await test('performance: 4,000 patients and 20,000 appointments stay responsive; slow network shows loading',async()=>{
    const {page,ctx}=await newPage();
    await ctx.addInitScript(()=>{
      const base=window.__DB.patients[0],T=Date.now(),d=n=>new Date(T+n*864e5).toISOString().slice(0,10);
      const P=[];for(let i=0;i<4000;i++)P.push(Object.assign({},base,{id:'q'+i,surname:'Load'+i,id_card:String(8000000+i)+'T',surgery_date:d(-(i%2000)),reversal_date:i%7?null:d(-(i%2000)+60),is_inpatient:i<20}));
      const A=[];for(let i=0;i<20000;i++)A.push({id:'b'+i,patient_id:'q'+(i%4000),appt_date:d(-(i%700)+30),appt_slot:'09:00',assigned_to:'s1',status:['attended','booked','cancelled','did_not_attend'][i%4]});
      window.__DB.patients=P;window.__DB.appointments=A;
    });
    const t0=Date.now();await openWs(page);const dash=Date.now()-t0;
    await go(page,'patients');await page.waitForSelector('.ws-row');
    const t1=Date.now();await page.fill('input[aria-label="Search patients"]','Load39');await until(()=>page.textContent('#workspace .v2-page [role=status]').then(t=>/^111 of 4000 /.test(t)),3000,'search result');const search=Date.now()-t1;
    const t2=Date.now();await go(page,'analytics');await page.waitForSelector('.ws-metric');const intel=Date.now()-t2;
    const t3=Date.now();await page.keyboard.press('Control+k');await page.keyboard.type('Load3999');await until(()=>page.textContent('#v2-results').then(t=>/Load3999/.test(t)),3000,'search palette');const pal=Date.now()-t3;
    console.log('    timings: overview '+dash+' ms · registry search '+search+' ms · analytics '+intel+' ms · global search '+pal+' ms');
    assert(dash<6000,'overview '+dash);assert(search<1500,'search '+search);assert(intel<3000,'analytics '+intel);assert(pal<3000,'palette '+pal);await ctx.close();
    const slow=await newPage({delay:800});await slow.page.goto(PAGE);await slow.page.waitForSelector('#v2-h1');
    assert(await slow.page.$('[data-widget="kpis"] .v2-skel'),'loading skeleton while the network is slow');
    await slow.page.waitForSelector('[data-metric="appointments"]',{timeout:8000});await slow.ctx.close();
  });

  /* ===== the current version (regression) ===== */
  const CURRENT=BASE+'/index.html';
  await test('current version: other nurses see no switch and are never redirected',async()=>{
    const {page,errors,ctx}=await newPage({user:OTHER,at:BEFORE_LAUNCH,storage:{['sr2027-pref:'+OTHER.id]:JSON.stringify({version:'2027'})}});
    await page.goto(CURRENT);await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
    await page.waitForTimeout(1500);
    assert(/index\.html/.test(page.url()),'still on the current version');
    eq(await page.evaluate(()=>!!document.getElementById('roster-2027-switch')),false,'no switch button');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });
  // [discharge pages in Help, the old automation card, the 2027 one]: a nurse reads only about the version in use.
  const HELP_DISCHARGE=()=>{const all=manualAllPages().map(x=>x.pg),auto=all.find(p=>p.id==='catalogue').html;
    return [all.map(p=>p.id).filter(id=>/^discharge(-2027)?$/.test(id)),/Community-care discharge gate/.test(auto),/Discharge steps go on by themselves/.test(auto)];};
  await test('Classic Help hides 2027 and testing features from the team; the administrator flag (Jacqueline) gives only the preview switch',async()=>{
    for(const user of [OTHER,{...OTHER,app_metadata:{clinic_admin:true}}]){
      const {page,ctx}=await newPage({user,at:BEFORE_LAUNCH});await page.goto(CURRENT+'?stay=1');
      await page.waitForFunction(()=>document.getElementById('profile-email')?.textContent?.length>0);
      // The administrator flag marks Jacqueline's account: she has the preview switch, nobody else on the team.
      const flagged=!!(user.app_metadata&&user.app_metadata.clinic_admin);
      if(flagged)await page.waitForSelector('#roster-2027-switch',{state:'attached',timeout:8000});
      else{await page.waitForTimeout(800);assert(await page.evaluate(()=>!document.getElementById('roster-2027-switch')),'no switch');}
      assert(await page.isHidden('#sr-testing-banner'),'no banner');
      await page.evaluate(()=>{openManualDock();manualSearch('2027');});
      assert(!/Stoma Roster 2027 preview|Research workspace/.test(await page.textContent('#manual-dock-body')),'no private Help entries or results');
      eq(await page.evaluate(()=>[manualAllPages().some(x=>x.pg.id==='handover-2027'),/2027/.test(MANUAL_META.updated.replace(/^\d+ \w+ \d{4}/,''))]),[false,false],'how the 2027 Handover works is not in their Help, nor in its footer');
      eq(await page.evaluate(HELP_DISCHARGE),[['discharge'],true,false],'the discharge page and card of the version they use');
      await page.evaluate(()=>manualGo('start','roster-2027'));
      assert(!/Switch to Stoma Roster 2027/.test(await page.textContent('#man-main')),'private Help page cannot be opened');
      await ctx.close();
    }
    const {page,ctx}=await newPage();await page.goto(CURRENT+'?stay=1');
    await page.waitForSelector('#roster-2027-switch',{state:'attached'});
    await page.evaluate(()=>openManualDock());
    assert(/Stoma Roster 2027 preview/.test(await page.textContent('#manual-dock-body')),'Jason still sees private Help');
    await page.evaluate(()=>ClinicAccount.clear());
    eq(await page.textContent('#manual-dock-body'),'','Help content cleared on sign-out');
    await ctx.close();
  });
  await test('current version: Jason gets the switch; it remembers 2027 and opens it',async()=>{
    const {page,ctx}=await newPage({at:BEFORE_LAUNCH});await page.goto(CURRENT+'?stay=1');
    await page.waitForFunction(()=>!!document.getElementById('roster-2027-switch'),null,{timeout:15000});
    await page.evaluate(()=>document.getElementById('roster-2027-switch').click());
    await page.waitForURL(/workspace-2027\.html/,{timeout:8000});await page.waitForSelector('#v2-h1');
    eq(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).version,PREF),'2027','preference remembered');
    assert(await page.evaluate(()=>window.__AUTH.user.user_metadata.sr2027&&window.__AUTH.user.user_metadata.sr2027.version==='2027'),'saved on the account');
    await page.goto(CURRENT);await page.waitForURL(/workspace-2027\.html/,{timeout:15000});
    await page.waitForSelector('#ws-return');await page.click('#ws-return');await page.waitForURL(/index\.html\?stay=1/,{timeout:8000});
    eq(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).version,PREF),'current','preference back to current');
    await page.goto(CURRENT);await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
    await page.waitForTimeout(1500);assert(/index\.html/.test(page.url())&&!/workspace-2027/.test(page.url()),'stays on the current version');
    await ctx.close();
  });
  await test('current version: Jacqueline (by her verified sign-in email) gets the switch and the 2027 preview, without the testing features; her name alone is not enough',async()=>{
    const JACKIE={id:'00000000-0000-4000-8000-000000000077',email:'Jacqueline.Sammut@gov.mt',user_metadata:{full_name:'Test Jacqueline'}};
    eq(await (async()=>{const r=await newPage({user:OTHER,at:BEFORE_LAUNCH});await r.page.goto(CURRENT+'?stay=1');
      const v=await r.page.evaluate(()=>['jacklyn.sammut@gov.mt','jacquelinesammut@gov.mt','jacqueline.sammut2@gov.mt','jacqueline.sammut@example.com','nurse@gov.mt'].map(e=>RosterVersion.isPreviewer({id:'x',email:e})).concat(RosterVersion.isPreviewer({id:'4f68b25f-a34d-4b29-9fbf-558a017ba36f',email:'changed@gov.mt'})));
      await r.ctx.close();return v;})(),[true,true,true,false,false,true],'her account id, and her email forms at gov.mt only');
    const {page,ctx}=await newPage({user:JACKIE,at:BEFORE_LAUNCH});await page.goto(CURRENT+'?stay=1');
    await page.waitForFunction(()=>!!document.getElementById('roster-2027-switch'),null,{timeout:15000});
    eq(await page.textContent('#roster-2027-switch'),'Switch to Stoma Roster 2027 (private preview)','switch label');
    await page.evaluate(()=>document.getElementById('roster-2027-switch').click());
    await page.waitForURL(/workspace-2027\.html/,{timeout:8000});await page.waitForSelector('#v2-h1');
    eq(await page.evaluate(()=>[RosterVersion.isOwner(window.__AUTH.user),RosterVersion.testing(window.__AUTH.user)]),[false,false],'no testing, designer or Connect features');
    eq(await page.locator('#v2-connect:visible').count(),0,'no CommCare communication');
    await ctx.close();
    // Someone else named Jacqueline Sammut, on another account: no switch.
    const NAMED={...OTHER,user_metadata:{full_name:'Jacqueline Sammut'}};
    const r=await newPage({user:NAMED,at:BEFORE_LAUNCH});await r.page.goto(CURRENT+'?stay=1');
    await r.page.waitForFunction(()=>document.getElementById('profile-email')?.textContent?.length>0);await r.page.waitForTimeout(800);
    assert(await r.page.evaluate(()=>!document.getElementById('roster-2027-switch')),'the name alone gives no switch');
    await r.page.goto(BASE+'/prototypes/workspace-2027.html');await r.page.waitForTimeout(2500);
    assert(!(await r.page.$('#v2-h1:visible'))||/index\.html/.test(r.page.url()),'and no way into 2027');
    await r.ctx.close();
  });
  await test('Overtime & Time in Lieu has its own page; the roster page inside 2027 no longer repeats it',async()=>{
    const {page,ctx}=await newPage({at:BEFORE_LAUNCH});await openWs(page);
    const grp=page.locator('#v2-nav [data-area="calendar"]');if(await grp.getAttribute('aria-expanded')==='false')await grp.click();
    await page.click('#v2-nav [data-area-page="overtime"]');
    await page.waitForSelector('iframe.v2-embed-frame');
    const fr=await (await page.$('iframe.v2-embed-frame')).contentFrame();
    await fr.waitForFunction(()=>document.querySelector('.page.active')?.id==='page-roster',null,{timeout:15000});
    await until(()=>fr.evaluate(()=>!!document.querySelector('#ot-tbody tr td')&&!/Loading/.test(document.getElementById('ot-tbody').textContent)),15000,'overtime rows loaded');
    eq(await fr.evaluate(()=>[...['roster-ot-list','roster-til-list','roster-ot-bar'].map(id=>getComputedStyle(document.getElementById(id)).display!=='none'),getComputedStyle(document.querySelector('#page-roster .roster-wrap')).display==='none']),[true,true,true,true],'only overtime and TIL shown (admin forms included)');
    eq(await page.textContent('#v2-h1'),'Overtime & Time in Lieu','page title');
    await page.goto(PAGE+'#page=roster');await page.reload();await page.waitForSelector('iframe.v2-embed-frame');
    const fr2=await (await page.$('iframe.v2-embed-frame')).contentFrame();
    await fr2.waitForFunction(()=>document.querySelector('.page.active')?.id==='page-roster',null,{timeout:15000});
    eq(await fr2.evaluate(()=>[getComputedStyle(document.getElementById('roster-ot-list')).display,getComputedStyle(document.querySelector('#page-roster .roster-wrap')).display!=='none']),['none',true],'roster page: grid kept, overtime moved');
    await ctx.close();
  });
  await test('Stoma Library: empty until a book with publishing rights is listed; a listed book has contents, index, search and next/previous',async()=>{
    // No public book is in the repository yet: a nurse sees how one is added; the owner sees the private shelf.
    let {page,ctx}=await newPage({user:OTHER,at:AFTER_LAUNCH});await openWs(page,PAGE+'#library');
    await until(()=>page.textContent('#workspace').then(t=>/No public books yet/.test(t)),6000,'empty library explained');
    assert(!(await page.$('.v2-lib-private-shelf')),'no private shelf for other nurses');await ctx.close();
    ({page,ctx}=await newPage({at:BEFORE_LAUNCH}));await openWs(page,PAGE+'#library');
    await page.waitForSelector('.v2-lib-private-shelf .v2-lib-read',{timeout:6000});await ctx.close();
    // A made-up practice book served only inside this test (not in the repository).
    ({page,ctx}=await newPage({at:BEFORE_LAUNCH}));
    const book={id:'practice-book',title:'Practice Book',authors:'Test Author',year:2026,rights:{basis:'clinic-authored',reference:'Test only',publicWebsite:true},
      chapters:[{id:'c1',title:'1. First chapter',file:'c1.html'},{id:'c2',title:'2. Second chapter',file:'c2.html'}],index:[{term:'Zebra term',ch:'c2',anchor:'z'}]};
    const hidden={...book,id:'no-rights',title:'Book Without Rights',rights:{basis:'publisher-permission',reference:'internal only',publicWebsite:false}};
    await page.route(/assets\/library\/catalogue\.js/,r=>r.fulfill({contentType:'text/javascript',body:'window.StomaLibraryCatalogue={books:'+JSON.stringify([book,hidden])+'};'}));
    await page.route(/assets\/library\/practice-book\/c1\.html/,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>c1</title><h1>First chapter</h1><p>Plain words about pouches.</p><script>window.parent.__ran=1</script>'}));
    await page.route(/assets\/library\/practice-book\/c2\.html/,r=>r.fulfill({contentType:'text/html',body:'<!doctype html><title>c2</title><h1>Second chapter</h1><p id="z">Zebra term explained here, with a flange.</p>'}));
    await openWs(page,PAGE+'#library');
    await page.waitForSelector('[data-book="practice-book"]');
    eq(await page.$$eval('.v2-lib-book',b=>b.length),1,'a book without public-website rights is not shown');
    await page.click('[data-book="practice-book"]');
    const fr=async()=>(await page.$('iframe.v2-lib-frame')).contentFrame();
    await until(async()=>/First chapter/.test(await (await fr()).textContent('body').catch(()=>'')),6000,'first chapter shown');
    eq(await page.evaluate(()=>window.__ran||0),0,'chapter scripts do not run');
    await page.click('.v2-lib-bar button:last-child');
    await until(async()=>/Second chapter/.test(await (await fr()).textContent('body').catch(()=>'')),6000,'next chapter');
    await page.fill('.v2-lib-q','flange');
    await until(()=>page.textContent('.v2-lib-results').then(t=>/2\. Second chapter/.test(t)),6000,'search finds the chapter');
    await page.click('.v2-lib-bar button:first-child');
    await page.click('.v2-lib-index summary');await page.click('.v2-lib-index .v2-lib-link');
    await until(async()=>/Second chapter/.test(await (await fr()).textContent('body').catch(()=>'')),6000,'index opens the right chapter');
    await ctx.close();
  });
  await test('Stoma Library private reader: device copy, resume, highlights and notes, display, search snippets, figures, arrow keys, full screen',async()=>{
    // A synthetic reading copy (made-up words only) in the private reader's format.
    const ids=['foreword','ack','intro','history','ch1','ch2','ch3','ch4','ch5','ch6','a1','a2','a3','a4','a5','reading','index'];
    const JPG='/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=';
    let pg=1;
    const synth={format:'stoma-library-native-v1',chapters:ids.map(id=>({id,pages:[
      {page:pg++,blocks:[{kind:'heading',text:'Heading of '+id},{kind:'text',text:'Opening words for '+id+'. Practice sentence about a pouch.'},{kind:'figure',jpeg:JPG},{kind:'caption',text:'Figure caption for '+id}]},
      {page:pg++,blocks:[{kind:'text',text:'Second page of '+id+'. The quokka term appears here once in '+id+'.'},{kind:'text',text:'Filler paragraph. '.repeat(40)}]}]}))};
    const file=path.join(require('os').tmpdir(),'synthetic-reader-'+process.pid+'.json');fs.writeFileSync(file,JSON.stringify(synth));
    const {page,ctx,errors}=await newPage({at:BEFORE_LAUNCH});
    page.on('dialog',d=>d.accept());
    const openReader=async()=>{await openWs(page,PAGE+'#library');await page.click('.v2-lib-private-shelf button:has-text("Open book")');await page.waitForSelector('.v2-native-article');};
    const loadFile=async()=>{
      await page.evaluate(()=>{document.querySelectorAll('.v2-reader-troubleshoot,.v2-reader-troubleshoot details').forEach(d=>d.open=true);});
      await page.setInputFiles('.v2-native-shell input[type=file]',file);
      await until(()=>page.textContent('.v2-native-article h1').then(t=>!/^$/.test(t)&&page.$('.v2-native-article [data-text]')),6000,'book loaded');
    };
    await openReader();await loadFile();
    eq(await page.textContent('.v2-native-article h1'),'1. Intestinal and urological stomas: surgical aspects','opens on chapter 1 by default');
    eq(await page.getAttribute('.v2-native-article','data-width'),'full','full width by default');
    assert(await page.evaluate(()=>{const a=document.querySelector('.v2-native-article'),c=a.parentElement;return a.getBoundingClientRect().width>=c.getBoundingClientRect().width-40;}),'the chapter fills the reading area');
    // Search: each match is listed with its sentence and jumps to that exact match.
    await page.fill('.v2-native-side .v2-lib-q','quokka');
    await until(()=>page.$$eval('.v2-snip',x=>x.length).then(n=>n===17),6000,'one snippet per chapter');
    assert(/17 matches in 17 chapter/.test(await page.textContent('.v2-atlas-results')),'match count shown');
    assert(/The quokka term appears here once in ch3/.test(await page.textContent('.v2-snip:nth-of-type(7), .v2-atlas-results')),'snippet shows the sentence');
    await page.click('.v2-snip:has-text("once in ch3")');
    await until(()=>page.textContent('.v2-native-article h1').then(t=>/^3\. /.test(t)),6000,'snippet opens its chapter');
    await until(()=>page.$('mark.v2-mark-current'),4000,'the exact match is marked');
    await page.fill('.v2-native-side .v2-lib-q','');await page.waitForTimeout(400);
    // Highlight a few words in one paragraph, then add a note.
    await page.evaluate(()=>{const p=document.querySelector('.v2-native-article p[data-text]');const t=p.firstChild;const r=document.createRange();r.setStart(t,0);r.setEnd(t,13);const s=getSelection();s.removeAllRanges();s.addRange(r);});
    await page.waitForSelector('.v2-hl-bar:not([hidden])',{timeout:4000});
    await page.click('.v2-hl-bar button:has-text("Highlight")');
    await until(()=>page.$('.v2-native-article .v2-hl'),4000,'highlight drawn');
    eq(await page.textContent('.v2-native-article .v2-hl'),'Opening words','highlighted text');
    eq(await page.textContent('.v2-hl-box summary'),'My highlights & notes (1)','listed in the side panel');
    await page.click('.v2-native-article .v2-hl');
    await page.waitForSelector('.v2-note-dialog[open]');await page.fill('.v2-note-dialog textarea','Synthetic note');await page.click('.v2-note-dialog button:has-text("Save note")');
    await until(()=>page.$('.v2-native-article .v2-hl-note'),4000,'note marked on the highlight');
    // Display choices and figures.
    await page.click('.v2-display-box summary');await page.selectOption('.v2-display-select[aria-label="Page colour"]','sepia');
    assert(await page.$('.v2-native-article.v2-t-sepia'),'sepia page colour');
    await page.selectOption('.v2-display-select[aria-label="Text width"]','narrow');
    eq(await page.getAttribute('.v2-native-article','data-width'),'narrow','text width');
    await page.click('.v2-native-title');
    eq(await page.textContent('.v2-native-actions button:has-text("Figures")'),'Figures (1)','figure count');
    await page.click('.v2-native-actions button:has-text("Figures")');
    await page.waitForSelector('.v2-gallery-dialog[open] .v2-gallery-item');
    assert(/Figure caption for ch3/.test(await page.textContent('.v2-gallery-dialog')),'caption beside the figure');
    await page.click('.v2-gallery-dialog button:has-text("Close")');
    // Arrow keys turn chapters.
    await page.keyboard.press('ArrowRight');
    await until(()=>page.textContent('.v2-native-article h1').then(t=>/^4\. /.test(t)),4000,'ArrowRight opens the next chapter');
    await page.keyboard.press('ArrowLeft');
    await until(()=>page.textContent('.v2-native-article h1').then(t=>/^3\. /.test(t)),4000,'ArrowLeft goes back');
    // Full screen reads like an e-reader: no menus, small corner icons, a percentage footer.
    await page.click('.v2-native-actions button:has-text("Full screen")');
    await page.waitForSelector('.v2-reader-focus .v2-k-top');
    eq(await page.evaluate(()=>['.v2-native-side','.v2-native-toolbar','.v2-native-progress'].map(s=>getComputedStyle(document.querySelector(s)).display)),['none','none','none'],'side navigation and menus hidden');
    eq(await page.$$eval('.v2-k-top .v2-k-btn',b=>b.map(x=>x.getAttribute('aria-label'))),['Add a bookmark here','Day or night','Reading brightness','Reading settings','Exit full screen'],'corner icons');
    assert(await page.evaluate(()=>document.querySelector('.v2-native-article').getBoundingClientRect().width>=innerWidth-80),'the text takes the whole screen width');
    assert(await page.evaluate(()=>{const p=document.querySelector('.v2-native-article p[data-text]');return p.getBoundingClientRect().width>=document.querySelector('.v2-native-article').getBoundingClientRect().width-40;}),'paragraphs run the full width in full screen');
    assert(await page.evaluate(()=>{const r=document.querySelector('.v2-k-top').getBoundingClientRect();return r.right>innerWidth-30&&r.top<20;}),'icons sit in the top right corner');
    // 🔖 asks for a colour and a note, e.g. "herniation".
    await page.click('.v2-k-btn[aria-label="Add a bookmark here"]');
    await page.waitForSelector('.v2-k-dialog[open]');
    assert(/Add bookmark/.test(await page.textContent('.v2-k-dialog')),'bookmark form opens');
    await page.click('.v2-k-swatch[data-c="red"]');
    await page.fill('.v2-k-dialog input[aria-label="Bookmark note"]','herniation');
    await page.click('.v2-k-dialog button:has-text("Save")');
    await until(()=>page.textContent('.v2-k-toast').then(t=>/Bookmark added · page/.test(t)),3000,'bookmark toast');
    assert(await page.$('.v2-reader-focus'),'saving a bookmark stays in full screen');
    assert(await page.$('.v2-native-article [data-bmc="red"]'),'a red ribbon marks the bookmarked paragraph');
    assert(/🟥 herniation — /.test(await page.textContent('.v2-bookmark-picker')),'colour and note listed in the side panel picker');
    await page.click('.v2-k-btn[aria-label="Day or night"]');
    eq(await page.getAttribute('.v2-native-shell','data-theme'),'dark','night mode');
    eq(await page.evaluate(()=>getComputedStyle(document.querySelector('.v2-native-shell')).backgroundColor),'rgb(27, 30, 35)','dark page');
    await page.click('.v2-k-btn[aria-label="Reading settings"]');
    await page.waitForSelector('.v2-k-panel:not([hidden])');
    eq(await page.$$eval('.v2-k-seg button[data-k="flow"]',b=>b.map(x=>x.textContent+':'+x.getAttribute('aria-pressed'))),['Swipe pages:true','Scroll chapter:false','Scroll whole book:false'],'page turning choices, swipe pages by default');
    assert(/herniation/.test(await page.textContent('.v2-k-bms'))&&/3\. /.test(await page.textContent('.v2-k-bms')),'bookmark note and place listed in settings');
    assert(await page.$('.v2-k-chip[data-c="red"]'),'colour filter offered');
    await page.fill('.v2-k-panel input[aria-label="Find a bookmark note"]','zzz');
    assert(/No bookmarks match/.test(await page.textContent('.v2-k-bms')),'note search filters');
    await page.fill('.v2-k-panel input[aria-label="Find a bookmark note"]','hern');
    assert(/herniation/.test(await page.textContent('.v2-k-bms')),'note search finds it');
    await page.click('.v2-k-bm button[aria-label="Edit bookmark"]');
    await page.waitForSelector('.v2-k-dialog[open]');
    await page.click('.v2-k-swatch[data-c="green"]');await page.click('.v2-k-dialog button:has-text("Save")');
    assert(await page.$('.v2-native-article [data-bmc="green"]'),'colour can be changed');
    await page.click('.v2-k-seg button:has-text("Sepia")');
    eq(await page.getAttribute('.v2-native-shell','data-theme'),'sepia','page colour from settings');
    await page.click('.v2-native-article h1');
    assert(await page.$('.v2-k-panel[hidden]'),'settings close on a tap outside');
    // Kindle-style pages on a phone: tap right = next page, tap left = back, tap middle = icons; nothing closes full screen by mistake.
    await page.evaluate(()=>document.fullscreenElement&&document.exitFullscreen());await page.waitForTimeout(300);
    assert(await page.$('.v2-reader-focus'),'leaving the browser full screen (back gesture) keeps the reader in full screen');
    await page.setViewportSize({width:390,height:760});await page.waitForTimeout(300);
    const st=()=>page.evaluate(()=>document.querySelector('.v2-native-shell').scrollTop);
    eq(await st(),0,'starts at the top of the chapter');
    await page.mouse.click(370,400);await page.waitForTimeout(150);
    const s1=await st();assert(s1>300,'tap on the right turns to the next page ('+s1+')');
    assert(await page.$('.v2-reader-focus.v2-k-hide'),'icons hide while reading');
    await page.mouse.click(195,400);await page.waitForTimeout(150);
    assert(await page.$('.v2-reader-focus:not(.v2-k-hide)'),'tap in the middle shows the icons');
    await page.mouse.click(195,400);await page.mouse.click(195,300);await page.waitForTimeout(150);
    assert(await page.$('.v2-reader-focus'),'stray taps never leave full screen');
    await page.mouse.click(20,400);await page.waitForTimeout(150);
    eq(await st(),0,'tap on the left turns back a page');
    await page.keyboard.press('ArrowRight');await page.waitForTimeout(150);
    assert(await st()>300,'arrow key turns the page in full screen');
    assert(/^3\. /.test(await page.textContent('.v2-native-article h1')),'still the same chapter');
    await page.evaluate(()=>document.querySelector('.v2-native-shell').scrollTop=0);
    eq(await page.evaluate(()=>getComputedStyle(document.querySelector('.v2-native-shell')).overflowY),'hidden','swipe pages: no free scrolling');
    await page.waitForTimeout(400);await page.mouse.move(195,400);await page.mouse.wheel(0,300);await page.waitForTimeout(200);
    assert(await st()>0&&/^3\. /.test(await page.textContent('.v2-native-article h1')),'mouse wheel turns a page in swipe-pages mode');
    await page.setViewportSize({width:1280,height:800});
    // Scroll whole book: free scrolling that carries on into the next chapter.
    await page.mouse.click(640,400);await page.waitForSelector('.v2-reader-focus:not(.v2-k-hide)');
    await page.click('.v2-k-btn[aria-label="Reading settings"]');
    await page.click('.v2-k-seg button:has-text("Scroll whole book")');
    eq(await page.getAttribute('.v2-native-shell','data-flow'),'book','scroll whole book chosen');
    eq(await page.evaluate(()=>getComputedStyle(document.querySelector('.v2-native-shell')).overflowY),'auto','scrolling allowed');
    eq(await st(),0,'back to the top of the chapter');
    await page.click('.v2-native-article h1');
    await page.waitForTimeout(1000);
    await page.mouse.move(400,400);
    for(let i=0;i<40&&/^3\. /.test(await page.textContent('.v2-native-article h1'));i++){await page.mouse.wheel(0,1500);await page.waitForTimeout(120);}
    await until(()=>page.textContent('.v2-native-article h1').then(t=>/^4\. /.test(t)),4000,'scrolling past the end continues into the next chapter');
    await page.mouse.wheel(0,200);await page.waitForTimeout(300);
    assert(/% of book · \d+% of chapter/.test(await page.textContent('.v2-k-foot')),'reading percentage at the foot');
    assert(await page.isVisible('.v2-k-foot'),'footer visible');
    await page.waitForTimeout(1000);
    await page.mouse.click(640,400);
    await page.waitForSelector('.v2-reader-focus:not(.v2-k-hide)');
    await page.click('.v2-k-btn[aria-label="Exit full screen"]');
    assert(!await page.$('.v2-reader-focus'),'X leaves full screen');
    assert(await page.isVisible('.v2-native-side'),'side panel back');
    await page.keyboard.press('ArrowLeft');
    await until(()=>page.textContent('.v2-native-article h1').then(t=>/^3\. /.test(t)),4000,'back to chapter 3');
    // Continue reading returns to the last saved paragraph, in full screen.
    await page.waitForTimeout(1000);
    assert(/Continue reading/.test(await page.textContent('.v2-resume-btn')),'continue reading button');
    await page.click('.v2-resume-btn');
    await page.waitForSelector('.v2-reader-focus');
    assert(/^3\. /.test(await page.textContent('.v2-native-article h1')),'continues at the last saved paragraph');
    await page.click('.v2-k-btn[aria-label="Exit full screen"]');
    assert(!await page.$('.v2-reader-focus'),'back out of full screen');
    // Remember on this device, scroll down, keep a copy on the device.
    await page.check('.v2-reader-pref:has-text("Remember") input');
    await page.check('.v2-reader-pref:has-text("Keep the book") input');
    await until(()=>page.textContent('.v2-native-side').then(t=>/copy is kept on this device/.test(t)),6000,'device copy kept');
    await page.evaluate(()=>document.querySelectorAll('.v2-native-article [data-p="1"][data-b="1"]')[0].scrollIntoView({block:'start'}));
    await page.waitForTimeout(1200);
    // After a reload the book opens from the device with no file chosen, at the same paragraph,
    // with the highlight, note and display choices kept.
    await page.goto('about:blank');await openReader();
    await until(()=>page.$('.v2-native-article [data-text]'),8000,'book opened from the device copy');
    assert(/opened from this device/.test(await page.textContent('.v2-native-shell')),'says it opened from this device');
    assert(/^3\. /.test(await page.textContent('.v2-native-article h1')),'resumed in the same chapter');
    assert(await page.evaluate(()=>{const el=document.querySelector('.v2-native-article [data-p="1"][data-b="1"]');const r=el.getBoundingClientRect();return r.bottom>0&&r.top<innerHeight;}),'resumed at the same paragraph');
    assert(await page.$('.v2-native-article .v2-hl-note'),'highlight and note kept');
    assert(await page.$('.v2-native-article.v2-t-sepia[data-width="narrow"]'),'display choices kept');
    // Nothing of the book text is in the saved preferences.
    const saved=await page.evaluate(id=>localStorage.getItem('sr2027-atlas-prefs:'+id),JASON.id);
    assert(saved&&!/Opening words|quokka/.test(saved)&&/Synthetic note/.test(saved),'preferences hold positions and the note, not book text');
    // Removing the device copy works.
    await page.uncheck('.v2-reader-pref:has-text("Keep the book") input');
    await until(()=>page.textContent('.v2-native-side').then(t=>/copy was removed/.test(t)),4000,'device copy removed');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');
    await ctx.close();fs.unlinkSync(file);
  });
  await test('Stoma Vision: free AI checks gauge, no confirmation tick box or quota wording',async()=>{
    const {page,ctx,errors}=await newPage({at:BEFORE_LAUNCH});
    const open=async()=>{await page.goto('about:blank');await openWs(page,PAGE+'#vision');await page.waitForSelector('.v2-quota',{timeout:10000});};
    await open();
    const txt=await page.textContent('.v2-quota');
    assert(/Free AI checks left today/.test(txt)&&/0 used today/.test(txt),'gauge shown before any check');
    assert(!/Cloudflare does not report|checks used today on this device/.test(txt),'no explanation text under the gauge');
    assert(/Resets at \d\d:\d\d \(Malta time\)/.test(await page.getAttribute('.v2-quota','title')),'reset time kept as a tooltip');
    const body=await page.textContent('body');
    assert(!/Cloudflare free-plan quota applies|Non-patient images only|Take or upload a demonstration image/.test(body),'old wording removed');
    eq(await page.$$eval('.v2-vision-atlas ~ * input[type=checkbox], dialog input[type=checkbox]',x=>x.length),0,'no confirmation tick box');
    const key='sr2027-vision-quota:'+JASON.id;
    await page.evaluate(([k])=>localStorage.setItem(k,JSON.stringify({day:new Date().toISOString().slice(0,10),used:3,cap:10})),[key]);
    await open();
    assert(/about 7 of 10/.test(await page.textContent('.v2-quota-figure')),'estimate once the daily allowance is known');
    eq(await page.$eval('.v2-quota-meter',m=>[m.value,m.max]),[7,10],'gauge level');
    await page.evaluate(([k])=>localStorage.setItem(k,JSON.stringify({day:new Date().toISOString().slice(0,10),used:10,cap:10,out:true})),[key]);
    await open();
    eq(await page.textContent('.v2-quota-figure'),'0 left','run out');
    eq(await page.getAttribute('.v2-quota','data-level'),'empty','shown in red');
    await page.evaluate(([k])=>localStorage.setItem(k,JSON.stringify({day:'2000-01-01',used:10,cap:10,out:true})),[key]);
    await open();
    assert(/about 10 of 10/.test(await page.textContent('.v2-quota-figure')),'a new day starts full');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');
    await ctx.close();
  });
  /* ===== launch for every nurse: 1 January 2027 00:01 Malta ===== */
  const appShown=page=>page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
  await test('launch: the switch moment is 00:01 on 1 January 2027, Malta time',async()=>{
    const {page,ctx}=await newPage({user:OTHER,at:BEFORE_LAUNCH});await page.goto(CURRENT+'?stay=1');await appShown(page);
    eq(await page.evaluate(()=>new Date(RosterVersion.LAUNCH_AT).toLocaleString('en-GB',{timeZone:'Europe/Malta'})),'01/01/2027, 00:01:00','launch time');
    eq(await page.evaluate(()=>[RosterVersion.launched(Date.UTC(2026,11,31,23,0,59)),RosterVersion.launched(Date.UTC(2026,11,31,23,1,0))]),[false,true],'00:00:59 not yet, 00:01 yes');
    await ctx.close();
  });
  await test('launch: after 00:01 another nurse signing in lands in 2027, as a nurse, with no testing features',async()=>{
    const {page,errors,ctx}=await newPage({user:OTHER,at:AFTER_LAUNCH,
      storage:{['sr2027-pref:'+OTHER.id]:JSON.stringify({version:'current',at:Date.parse(BEFORE_LAUNCH)})}});
    await page.goto(CURRENT);await page.waitForURL(/workspace-2027\.html/,{timeout:15000});await page.waitForSelector('[data-metric="appointments"]',{timeout:10000});
    assert(await page.$$eval('#v2-nav [data-nav],#v2-nav [data-area]',c=>c.length)>3,'navigation built');
    eq(await page.textContent('#v2-side-tag'),'','no Preview tag after launch');
    assert(!/Preview ·/.test(await page.textContent('#ws-data-note')),'no Preview data note');
    await go(page,'admin');
    await until(()=>page.textContent('#workspace').then(t=>/Role\s*Nurse/.test(t)),4000,'shown as a nurse, not an administrator');
    eq(await page.evaluate(()=>RosterVersion.testing(window.__AUTH.user)),false,'no testing mode for another nurse');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });
  await test('launch: inside the current version another nurse gets the switch and the public Help page, never the private ones',async()=>{
    const {page,ctx}=await newPage({user:OTHER,at:AFTER_LAUNCH});await page.goto(CURRENT+'?stay=1');await appShown(page);
    await page.waitForSelector('#roster-2027-switch',{state:'attached',timeout:8000});
    eq(await page.textContent('#roster-2027-switch'),'Switch to Stoma Roster 2027','switch label');
    assert(await page.isHidden('#sr-testing-banner'),'no testing banner');
    assert(await page.evaluate(()=>getComputedStyle(document.getElementById('research-btn')).display==='none'),'no research button');
    await page.evaluate(()=>{openManualDock();manualSearch('2027');});
    const t=await page.textContent('#manual-dock-body');
    assert(/Stoma Roster 2027/.test(t)&&!/Stoma Roster 2027 preview|Research workspace/.test(t),'public 2027 Help only');
    eq(await page.evaluate(()=>manualAllPages().some(x=>x.pg.id==='handover-2027')),true,'with the page about the 2027 Handover');
    eq(await page.evaluate(HELP_DISCHARGE),[['discharge-2027'],false,true],'and the 2027 discharge steps in place of the old ones');
    await ctx.close();
  });
  await test('launch: 2027 is official — no Return button, and an earlier "current" choice does not hold anyone back',async()=>{
    for(const user of [OTHER,JASON]){
      const {page,ctx}=await newPage({user,at:AFTER_LAUNCH,storage:{['sr2027-pref:'+user.id]:JSON.stringify({version:'current',at:Date.parse(AFTER_LAUNCH)})}});
      await page.goto(CURRENT);await page.waitForURL(/workspace-2027\.html/,{timeout:15000});await page.waitForSelector('#v2-h1');
      assert(await page.isHidden('#ws-return'),'no Return button in the side menu');
      await go(page,'admin');
      assert(!/Return to the current version/.test(await page.textContent('#workspace')),'no Return button on Administration');
      await ctx.close();
    }
    const {page,ctx}=await newPage({at:BEFORE_LAUNCH});await openWs(page);
    assert(await page.isVisible('#ws-return'),'Return button still there before launch');await ctx.close();
  });
  await test('the old version is closed: every address of it opens 2027 at the same page or patient; what 2027 shows inside, its Handover tab and the emergency switch still work',async()=>{
    for(const user of [OTHER,JASON])for(const [from,to] of [['?stay=1',/workspace-2027\.html(#|$)/],['?embed=1',/workspace-2027\.html(#|$)/],['?stay=1&look=2027',/workspace-2027\.html(#|$)/],['?stay=1#tab=patients',/workspace-2027\.html#page=patients$/],['?stay=1#patient=p5',/workspace-2027\.html#page=record(:|%3A)p5$/]]){
      const {page,errors,ctx}=await newPage({user,closed:true});
      await page.goto(CURRENT+from);await page.waitForURL(/workspace-2027\.html/,{timeout:15000});await page.waitForSelector('#v2-h1',{timeout:10000});
      assert(to.test(page.url()),from+' → '+page.url());
      if(/#/.test(from)){const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
        await until(()=>f.evaluate(()=>/Person05/.test(document.querySelector('.page.active')?.innerText||'')),15000,'the page shows inside 2027: '+from);
        assert(/workspace-2027/.test(page.url()),'and stays there');}
      eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
    }
    // The two tools whose button was only in the old top bar: in 2027, under Administration.
    for(const user of [JASON,OTHER]){
      const t=await newPage({user,closed:true,at:AFTER_LAUNCH});await openWs(t.page);await go(t.page,'admin');
      eq(await t.page.evaluate(()=>/Tools being tested/.test(document.getElementById('workspace').innerText)),user===JASON,'on Administration for an administrator only');
      if(user===JASON){
        await t.page.click('#workspace a:has-text("Open the tools")');
        const f=await (await t.page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
        await f.waitForSelector('#page-tools.active #email-inbox-btn',{state:'visible',timeout:20000});
        // Shown by the workspace itself to a member of a study; here as if it had been.
        eq(await f.evaluate(()=>[document.getElementById('research-btn').parentElement.id,document.getElementById('research-btn').innerText||document.getElementById('research-btn').textContent]),['tools-body','🔬 Research workspace'],'the Research button');
        if(SHOTS)await t.page.screenshot({path:path.join(SHOTS,'tools-2027.png')});
        await f.click('#email-inbox-btn');await until(()=>f.evaluate(()=>/emails?/i.test(document.querySelector('.mo.open')?.innerText||'')),8000,'the Unfiled emails tray');
      }
      await t.ctx.close();
    }
    const {page,ctx}=await newPage({user:OTHER,closed:true});await page.goto(CURRENT+'?stay=1&look=2027#handover');
    await until(()=>page.evaluate(()=>!!document.querySelector('#page-handover.active')),15000,'the Handover in a tab of its own');await page.waitForTimeout(1000);
    assert(/index\.html/.test(page.url()),'which stays');await ctx.close();
    // Emergency: 2027 switched off, and the clinic still has the app.
    const off=fs.readFileSync(path.join(ROOT,'assets/roster-version.js'),'utf8').replace('const ENABLED=true;','const ENABLED=false;');
    const e=await newPage({user:OTHER,closed:true});await e.page.route(/roster-version\.js/,r=>r.fulfill({body:off,contentType:'text/javascript'}));
    await e.page.goto(CURRENT);await appShown(e.page);await e.page.waitForTimeout(1000);assert(!/workspace-2027/.test(e.page.url()),'the old version opens again');await e.ctx.close();
  });
  await test('launch: a page left open over 00:01 offers 2027 without jumping away',async()=>{
    const launch=Date.UTC(2026,11,31,23,1,0);
    // A siting on 1 January: the new day's reminders open in front, and the bar waits behind them.
    const {page,ctx}=await newPage({user:OTHER,at:new Date(launch-4000).toISOString(),tweak:db=>db.siting_sessions.push({id:'ny1',first_name:'Test',surname:'Newyear',id_card:'7000301M',session_date:'2027-01-01',session_slot:'09:00',status:'booked'})});await page.goto(CURRENT);await appShown(page);
    assert(!/workspace-2027/.test(page.url()),'not redirected before launch');
    assert(!(await page.$('#sr2027-launch-bar')),'no bar before launch');
    await ctx.clock.setFixedTime(new Date(launch+1000));
    await page.waitForSelector('#sr2027-launch-bar',{timeout:9000});
    assert(!/workspace-2027/.test(page.url()),'did not jump away by itself');
    await until(()=>page.evaluate(()=>/Reminders today[\s\S]*Newyear/.test(document.querySelector('.mo.open')?.innerText||'')),9000,'the reminders of the new day');
    await page.keyboard.press('Escape');await until(()=>page.evaluate(()=>!document.querySelector('.mo.open')),4000,'closed');
    await page.click('#sr2027-launch-bar .nbb-go');await page.waitForURL(/workspace-2027\.html/,{timeout:8000});await ctx.close();
  });
  await test('launch: before 00:01 Jason keeps the private preview; other nurses are untouched',async()=>{
    const {page,ctx}=await newPage({user:OTHER,at:BEFORE_LAUNCH});await page.goto(CURRENT);await appShown(page);await page.waitForTimeout(1500);
    assert(!/workspace-2027/.test(page.url())&&!(await page.$('#roster-2027-switch')),'no switch or redirect before launch');
    await ctx.close();
  });
  await test('current version: still loads and opens a patient record without errors; #tab= links open that page',async()=>{
    let {page,errors,ctx}=await newPage({user:OTHER});await page.goto(CURRENT+'?stay=1');
    await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
    await page.waitForTimeout(1500);
    await page.evaluate(()=>openPatientRecord('p5'));await page.waitForTimeout(2500);
    assert(/Test Person05/.test(await page.textContent('#page-patient-record')),'patient record shows');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
    ({page,ctx}=await newPage({user:OTHER}));await page.goto(CURRENT+'?stay=1#tab=inventory-nope');
    await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});await page.waitForTimeout(1500);
    ({page,ctx}=await newPage({user:OTHER}));await page.goto(CURRENT+'?stay=1#tab=ordering');
    await until(()=>page.evaluate(()=>document.getElementById('page-ordering')&&document.getElementById('page-ordering').classList.contains('active')),15000,'Weekly MML opened by #tab=ordering');await ctx.close();
  });

  await test('annual report: years from this year back to the first record; every cell matches hand-counted synthetic data',async()=>{
    const {page,errors,ctx}=await newPage({user:OTHER});
    // Synthetic records only. Every expected number below was counted by hand.
    await ctx.addInitScript(()=>{
      const P=(id,o)=>Object.assign({id,first_name:'Test',surname:'Annual'+id,id_card:'9'+id+'M',sex:'Male',date_of_birth:'1950-01-01',followup_status:'active'},o);
      window.__DB.patients=[
        P('ar1',{stoma_type:'Loop Ileostomy',surgery_date:'2025-03-10'}),
        P('ar2',{stoma_type:'End colostomy',surgery_date:'2025-03-31',reversal_date:'2025-09-15'}),
        P('ar3',{stoma_type:'Ileal conduit',surgery_date:'2025-07-01',reversal_date:'2025-08-01'}),   // urostomy: never a reversal
        P('ar4',{stoma_type:'Colostomy',surgery_date:'2024-12-31',reversal_date:'2025-03-05'}), // formed 2024, reversed 2025
        P('ar5',{stoma_type:'Ileostomy',surgery_date:'2025-05-05',reversal_date:'2025-06-06',archived:true}),             // archived
        P('ar6',{stoma_type:'Ileostomy',surgery_date:'2025-05-05',patient_kind:'fistula'}),    // fistula, not a stoma
        P('ar7',{stoma_type:'Ileostomy',surgery_date:'2025-01-15',reversal_date:'2025-12-01',
          extra_stomas:[{uid:'s2',type:'Colostomy',formed_date:'2025-11-20'}],
          extra_refashionings:[{uid:'r1',type:'Ileostomy',formed_date:'2025-06-01'}]}),          // refashion not counted
        P('ar8',{stoma_type:'',surgery_date:'2025-02-02'})                                      // type not recorded
      ];
      const A=(id,date,status,o)=>Object.assign({id,patient_id:'ar1',appt_date:date,appt_slot:'09:00',status},o);
      window.__DB.appointments=[
        A('x1','2025-01-07','attended'),A('x2','2025-01-21','attended'),A('x3','2025-01-28','did_not_attend'),
        A('x4','2025-04-01','cancelled',{cancellation_source:'patient'}),A('x5','2025-04-08','cancelled',{cancellation_source:'patient'}),
        A('x6','2025-04-15','cancelled',{cancellation_source:'clinic'}),A('x7','2025-04-22','cancelled'),
        A('x8','2025-04-29','booked'),
        A('x9','2025-04-10','attended',{community_followup:true}),                              // telephone, not outpatient
        A('x10','2024-12-31','attended'),A('x11','2026-01-01','attended')                       // other years
      ];
      const S=(id,date,status,o)=>Object.assign({id,first_name:'Test',surname:'Siting'+id,id_card:'8'+id+'M',session_date:date,status},o);
      window.__DB.siting_sessions=[
        S('t1','2025-02-03','seen'),
        S('t2','2025-02-10','done',{surgery_performed:true,stoma_formed:true}),
        S('t3','2025-02-17','done',{surgery_performed:true,stoma_formed:false}),
        S('t4','2025-03-03','did_not_attend'),S('t5','2025-03-10','booked'),S('t6','2025-03-17','cancelled'),
        S('t7','2025-03-24','seen',{surgery_performed:false}),
        S('t8','2024-12-20','seen')
      ];
    });
    await page.goto(CURRENT+'?stay=1#tab=annual-report');
    await page.waitForSelector('#annual-report-print',{timeout:15000});
    const curYear=String(new Date().getFullYear());
    const years=await page.$$eval('#annual-year option',o=>o.map(x=>x.value));
    const want=[];for(let y=Number(curYear);y>=2024;y--)want.push(String(y));
    eq(years,want,'this year first, back to the first record (2024)');
    eq(await page.inputValue('#annual-year'),curYear,'opens on the current year');
    eq(await page.evaluate(()=>['annual-by','annual-from-month','annual-to-month','annual-to-year'].map(i=>document.getElementById(i).value)),['month','01','12',curYear],'opens on January to December');
    await page.selectOption('#annual-year','2025');
    await until(()=>page.evaluate(()=>/Annual Report 2025/.test(document.querySelector('#annual-report-print h1')?.textContent||'')),8000,'2025 loaded');
    const grid=await page.evaluate(()=>{const out={};document.querySelectorAll('[data-annual]').forEach(t=>{const s=out[t.dataset.annual]={};
      t.querySelectorAll('td[data-col]').forEach(td=>{(s[td.dataset.month]=s[td.dataset.month]||{})[td.dataset.col]=Number(td.textContent);});});return out;});
    const z=(keys,o)=>Object.fromEntries(keys.map(k=>[k,(o&&o[k])||0]));
    const SK=['Ileostomy','Colostomy','Urostomy','Other','total','revIleo','revColo','revTotal'];
    eq(z(SK,grid.stomas['01']),z(SK,{Ileostomy:1,total:1}),'January stomas');
    eq(z(SK,grid.stomas['02']),z(SK,{Other:1,total:1}),'February stomas (type not recorded)');
    eq(z(SK,grid.stomas['03']),z(SK,{Ileostomy:1,Colostomy:1,total:2,revColo:1,revTotal:1}),'March stomas (31st counted) + reversal of a 2024 colostomy');
    eq(z(SK,grid.stomas['05']),z(SK,{}),'May: archived and fistula left out');
    eq(z(SK,grid.stomas['06']),z(SK,{}),'June: refashioning is not a new stoma; archived reversal left out');
    eq(z(SK,grid.stomas['08']),z(SK,{}),'August: a urostomy is never a reversal');
    eq(z(SK,grid.stomas['09']),z(SK,{revColo:1,revTotal:1}),'September colostomy reversal');
    eq(z(SK,grid.stomas['12']),z(SK,{revIleo:1,revTotal:1}),'December ileostomy reversal');
    eq(z(SK,grid.stomas['07']),z(SK,{Urostomy:1,total:1}),'July urostomy');
    eq(z(SK,grid.stomas['11']),z(SK,{Colostomy:1,total:1}),'November later stoma');
    eq(z(SK,grid.stomas.year),z(SK,{Ileostomy:2,Colostomy:2,Urostomy:1,Other:1,total:6,revIleo:1,revColo:2,revTotal:3}),'year stomas and reversals');
    const kpis=await page.$$eval('.annual-top .annual-kpi',k=>k.map(x=>x.getBoundingClientRect().top));
    eq(kpis.length,7,'seven boxes including Reversals');assert(kpis.every(t=>Math.abs(t-kpis[0])<2),'all boxes on one line');
    assert(/Reversals\s*3/.test(await page.textContent('.annual-top')),'Reversals box shows 3');
    const RK=['newCase','followUp','seen','dntu','cancelledPatient','cancelledClinic','cancelledUnrecorded','cancelled','booked','total'];
    eq(z(RK,grid.reviews['01']),z(RK,{followUp:2,seen:2,dntu:1,total:3}),'January reviews');
    eq([z(RK,grid.reviews['02']),z(RK,grid.reviews['03'])],[z(RK,{newCase:3,seen:3,total:3}),z(RK,{newCase:1,seen:1,total:1})],'the sitings done are the new cases');
    eq(z(RK,grid.reviews['04']),z(RK,{cancelledPatient:2,cancelledClinic:1,cancelledUnrecorded:1,cancelled:4,booked:1,total:5}),'April reviews (telephone left out)');
    eq(z(RK,grid.reviews['12']),z(RK,{}),'December: other years left out');
    eq(z(RK,grid.reviews.year),z(RK,{newCase:4,followUp:2,seen:6,dntu:1,cancelledPatient:2,cancelledClinic:1,cancelledUnrecorded:1,cancelled:4,booked:1,total:12}),'year reviews');
    const TK=['planned','done','formed','notFormed','outcomePending'];
    eq(Object.keys(grid.siting.year),TK,'Did not turn up and Still booked are not in the sitings table');
    eq(z(TK,grid.siting['02']),z(TK,{planned:3,done:3,formed:1,notFormed:1,outcomePending:1}),'February sitings');
    eq(z(TK,grid.siting['03']),z(TK,{planned:3,done:1,notFormed:1}),'March sitings (cancelled left out)');
    eq(z(TK,grid.siting.year),z(TK,{planned:6,done:4,formed:1,notFormed:2,outcomePending:1}),'year sitings');
    // A stoma recorded against a siting never marked seen still counts as done + formed.
    const edge=await page.evaluate(()=>{const r=computeAnnualReport(2025,{sitings:[{session_date:'2025-05-02',status:'booked',stoma_formed:true},{session_date:'2025-05-09',status:'booked'}]}).siting[4];return [r.planned,r.done,r.formed,r.awaiting];});
    eq(edge,[2,1,1,1],'a booked siting with a stoma formed counts as done and formed');
    // The year row is always the sum of its months, in every column.
    for(const [sec,rows] of Object.entries(grid))for(const col of Object.keys(rows.year)){
      let s=0;for(let m=1;m<=12;m++)s+=(rows[String(m).padStart(2,'0')]||{})[col]||0;
      eq(s,rows.year[col],sec+' '+col+' year = sum of months');
    }
    const text=await page.textContent('#annual-report-print');
    assert(/1 cancelled in 2025/.test(text),'cancelled sitings noted');
    assert(/Ileostomy/.test(text)&&/Colostomy/.test(text)&&/Urostomy/.test(text),'stoma type headings');
    // Switching back to a year with no data shows zeros, not the previous year.
    await page.selectOption('#annual-year','2024');
    await until(()=>page.evaluate(()=>/Annual Report 2024/.test(document.querySelector('#annual-report-print h1')?.textContent||'')),8000,'2024 loaded');
    eq(await page.textContent('[data-annual="stomas"] td[data-month="year"][data-col="total"]'),'1','2024: one colostomy');
    eq(await page.textContent('[data-annual="reviews"] td[data-month="year"][data-col="total"]'),'2','2024: one siting, and one visit of a patient whose first stoma was formed ten weeks later');
    eq(await page.textContent('[data-annual="siting"] td[data-month="year"][data-col="done"]'),'2','2024: both are sitings done');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');
    if(SHOTS){await page.selectOption('#annual-year','2025');await page.waitForTimeout(800);await page.screenshot({path:path.join(SHOTS,'annual-report.png'),fullPage:true});}
    await ctx.close();
  });

  /* Annual Report: shared helpers. Synthetic people only. */
  const arOpen=async(seed,o={})=>{
    const x=await newPage({user:OTHER,...o});await x.ctx.addInitScript(seed);
    await x.page.goto(CURRENT+'?stay=1#tab=annual-report');await x.page.waitForSelector('#annual-report-print',{timeout:15000});
    await until(()=>x.page.evaluate(()=>!document.getElementById('annual-status').textContent),8000,'report settled');return x;
  };
  const arPick=async(page,o)=>{for(const [id,v] of Object.entries(o))await page.selectOption('#annual-'+id,v);
    await until(()=>page.evaluate(()=>!document.getElementById('annual-body').classList.contains('ar-busy')),8000,'period shown');};
  const arCell=(page,t,c,m='year')=>page.textContent(`[data-annual="${t}"] td[data-month="${m}"][data-col="${c}"]`).then(v=>Number(v));
  const arClick=async(page,t,c,m='year')=>{await page.click(`[data-annual="${t}"] td[data-month="${m}"][data-col="${c}"] button`);await page.waitForSelector('#annual-list');};
  const arNames=page=>page.$$eval('#annual-list tr[data-row] .ar-name,#annual-list tr[data-row] strong',b=>b.map(x=>x.textContent));
  const arErrors=errors=>errors.filter(e=>!/supabase|realtime|channel/i.test(e));
  const arSeed=()=>{
    const P=(id,o)=>Object.assign({id,first_name:'Test',surname:'Report'+id,id_card:'70'+id.replace(/\D/g,'')+'M',sex:'Male',date_of_birth:'1950-06-15',followup_status:'active',stoma_care_links:{}},o);
    window.__DB.patients=[
      P('r1',{stoma_type:'Loop Ileostomy',surgery_date:'2025-01-31',procedure_performed:'Formation of loop ileostomy due to rectal cancer'}),
      P('r2',{sex:'Female',date_of_birth:'1990-03-02',stoma_type:'End colostomy',surgery_date:'2025-03-01',reversal_date:'2025-10-09',procedure_performed:'Hartmanns procedure for perforated diverticulitis'}),
      P('r3',{sex:'Female',date_of_birth:'1960-12-20',stoma_type:'Ileal conduit',surgery_date:'2025-12-19',procedure_performed:'Cystectomy and ileal conduit'}),
      P('r4',{sex:'',date_of_birth:null,stoma_type:'End Ileostomy',surgery_date:'2024-11-05',procedure_performed:'Subtotal colectomy, ulcerative colitis',
        extra_stomas:[{uid:'m1',type:'Mucus Fistula',formed_date:'2024-11-05'}]}),
      P('r5',{stoma_type:'Loop colostomy',surgery_date:'2026-02-10',procedure_performed:'',operated_abroad:true}),
      // The same person in the registry twice: one stoma, with what either record says.
      P('r6',{id_card:'00555A',sex:'',date_of_birth:null,stoma_type:'End colostomy',surgery_date:'2025-05-05'}),
      P('r7',{id_card:'555M',sex:'Female',date_of_birth:'1970-05-06',stoma_type:'End colostomy',surgery_date:'2025-05-05',procedure_performed:'Formation of end colostomy due to anal cancer'}),
      P('r8',{stoma_type:'Loop Ileostomy',surgery_date:null}),
      P('r9',{stoma_type:'Ileostomy',surgery_date:'2025-05-05',patient_kind:'fistula'})];
    const A=(id,pid,d,status,o)=>Object.assign({id,patient_id:pid,appt_date:d,appt_slot:'09:00',status},o);
    window.__DB.appointments=[A('a1','r1','2025-02-04','attended'),A('a2','r2','2025-06-10','did_not_attend'),A('a3','r9','2025-02-05','attended'),
      A('a4','r1','2024-12-31','attended'),A('a5','r1','2026-01-02','booked')];
    window.__DB.siting_sessions=[{id:'t1',patient_id:'r1',first_name:'Test',surname:'Reportr1',id_card:'701M',session_date:'2025-01-20',session_slot:'09:00',status:'seen',surgery_performed:true,stoma_formed:true},
      {id:'t2',patient_id:null,first_name:'Test',surname:'Onlysited',id_card:'99991M',session_date:'2025-01-21',session_slot:'10:00',status:'seen'}];
  };

  await test('annual report months: From and To in months or years, every number follows, ends never cross, only a new year is read',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);
    await arPick(page,{year:'2025'});
    eq(await arCell(page,'stomas','total'),4,'2025: four stomas, a person entered twice counts once');
    await arPick(page,{'from-month':'03','to-month':'06'});
    eq(await page.textContent('#annual-report-print h1'),'MDH Stoma Care Clinic — Annual Report: March to June 2025');
    eq([await arCell(page,'stomas','total'),await arCell(page,'reviews','total'),await arCell(page,'siting','planned'),await arCell(page,'sex','Female')],[2,1,0,2],'March to June');
    eq(await page.$$eval('[data-annual="stomas"] tbody tr',r=>r.length),5,'four months and the total');
    assert(/Stomas formed\s*2/.test(await page.textContent('.annual-top')),'the boxes follow too');
    // From after To: To follows.
    await arPick(page,{'from-month':'09'});
    eq(await page.evaluate(()=>['from-month','to-month'].map(i=>document.getElementById('annual-'+i).value)),['09','09'],'To moves with From');
    // Across two years, one more year is read and nothing else.
    await page.evaluate(()=>{window.__q0=window.__queries.length;});
    await arPick(page,{'to-year':'2026','to-month':'03'});
    eq(await arCell(page,'stomas','total'),1,'September 2025 to March 2026; the one formed outside MDH is not counted');
    await page.click('#annual-body [data-ar^="outside"]');eq(await arNames(page),['Test Reportr5'],'it is listed apart');await page.evaluate(()=>closeModal());
    const read=await page.evaluate(()=>JSON.stringify(window.__queries.slice(window.__q0)));
    assert(!/"patients"/.test(read),'the patients are not read again');
    // A long period turns to years; the first year is partly covered and says so.
    await arPick(page,{year:'2024'});
    eq(await page.inputValue('#annual-by'),'month','19 months stay in months');
    await arPick(page,{'to-month':'12'});await until(()=>page.evaluate(()=>document.getElementById('annual-by').value==='year'),4000,'by year');
    assert(/shown by year/.test(await page.textContent('#annual-status')),'said why');
    eq(await page.$$eval('[data-annual="stomas"] tbody tr td:first-child',t=>t.map(x=>x.textContent)),['2024 (September to December)','2025','2026','Total']);
    eq([await arCell(page,'stomas','total','2024'),await arCell(page,'stomas','total','2025'),await arCell(page,'stomas','total','2026'),await arCell(page,'stomas','total')],[2,4,0,6],'per year');
    eq(await arCell(page,'stomas','Mucus fistula','2024'),1,'a mucus fistula is a type of its own');
    await arPick(page,{by:'month'});eq(await page.$$eval('[data-annual="stomas"] tbody tr',r=>r.length)>13,true,'back in months as they were left');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: a slow first reading is not lost when the period is changed meanwhile; a failed reading says so',async()=>{
    const x=await newPage({user:OTHER});await x.ctx.addInitScript(arSeed);await x.ctx.addInitScript(()=>{window.__DELAY=700;});
    await x.page.goto(CURRENT+'?stay=1#tab=annual-report');await x.page.waitForSelector('#annual-by option',{state:'attached'});
    await until(()=>x.page.evaluate(()=>/Loading/.test(document.getElementById('annual-body').textContent)),15000,'first reading under way');
    await x.page.selectOption('#annual-from-month','02');
    await until(()=>x.page.evaluate(()=>!!document.getElementById('annual-report-print')),15000,'the report still arrives');
    assert(/February to December/.test(await x.page.textContent('#annual-report-print h1')),'with the period chosen meanwhile');
    await x.page.evaluate(()=>{window.__DELAY=0;window.__FAIL={appointments:9};loadAnnualReport();});
    await until(()=>x.page.evaluate(()=>/Could not refresh/.test(document.getElementById('annual-status').textContent)),9000,'the failure is said');
    assert(await x.page.isVisible('#annual-report-print'),'the earlier numbers stay');await x.ctx.close();
  });

  await test('annual report: a number opens its patients, their profile, Back to the same list, Edit and the list again',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);await arPick(page,{year:'2025'});
    await arClick(page,'stomas','total');
    eq(await page.textContent('#annual-list-title'),'Stomas formed · 2025');eq(await page.textContent('#annual-list-count'),'4 stomas · 4 patients');
    eq((await arNames(page)).length,4,'four lines');
    await page.click('#annual-list .ar-name >> text="Test Reportr2"');
    await until(()=>page.evaluate(()=>document.getElementById('page-patient-record').classList.contains('active')&&/Reportr2/.test(document.getElementById('page-patient-record').textContent)),9000,'the profile opens');
    eq(await page.evaluate(()=>document.getElementById('mo').classList.contains('open')),false,'the list is out of the way');
    await page.evaluate(()=>navBack());
    await until(()=>page.evaluate(()=>!!document.getElementById('annual-list')&&document.getElementById('mo').classList.contains('open')),9000,'Back opens the list again');
    eq(await page.textContent('#annual-list-title'),'Stomas formed · 2025','the same list');
    // Edit the stoma, save, and the list and the numbers follow.
    await page.click('#annual-list button[aria-label="Edit Test Reportr2"]');await page.waitForSelector('#sm-operation');
    await page.evaluate(()=>closeModal());
    await until(()=>page.evaluate(()=>!!document.getElementById('annual-list')&&document.getElementById('mo').classList.contains('open')),6000,'closing Edit returns to the list');
    await page.click('#annual-list button[aria-label="Edit Test Reportr2"]');await page.waitForSelector('#sm-operation');
    await page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='r2');p.surgery_date='2025-04-01';closeModal();});
    await until(()=>arCell(page,'stomas','total','04').then(v=>v===1),6000,'the number moved to April');eq(await arCell(page,'stomas','total','03'),0);
    await page.click('#annual-list .btn-cancel >> text="Close"');await page.waitForTimeout(700);
    eq(await page.evaluate(()=>document.getElementById('mo').classList.contains('open')),false,'Close really closes');
    // Sitings of somebody who is not in the registry; a zero is not a button.
    await arClick(page,'siting','outcomePending');assert(/Onlysited/.test((await arNames(page)).join()),'sited, not in the registry');
    assert(/not in the registry/.test(await page.textContent('#annual-list')),'said so');await page.evaluate(()=>closeModal());
    eq(await page.$$eval('#annual-body td.ar-zero button',b=>b.length),0,'nothing to open behind a zero');
    // No date: listed, in no month.
    await page.click('#annual-body [data-ar^="undated"]');eq(await arNames(page),['Test Reportr8']);
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: sex, age at the operation and reason; the reason can be chosen and goes back to the wording',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);await arPick(page,{year:'2025'});
    eq([await arCell(page,'sex','Female'),await arCell(page,'sex','Male'),await arCell(page,'sex','Not recorded')],[3,1,0],'sex, filled from the second record');
    // 74, 34, 64 (birthday the next day), 54 (birthday the next day).
    eq(await page.$$eval('[data-annual="age"] td[data-month="year"]',t=>t.map(x=>Number(x.textContent))),[1,1,1,1,0,0,0,4],'age bands');
    assert(/Median age 59 \(youngest 34, oldest 74\)/.test(await page.textContent('#annual-body')),'median');
    const reasons=()=>page.$$eval('[data-annual="reason"] tbody tr',r=>r.map(x=>[x.querySelector('th').textContent,Number(x.querySelector('td[data-month="year"]').textContent)]));
    eq(await reasons(),[['Cancer / tumour',2],['Diverticular disease',1],['Total',3]],'only real reasons are in the table');
    assert(/The reason is recorded for 3 of 4 stomas/.test(await page.textContent('#annual-body')),'what is missing is said');
    // An operation that does not say why: the nurse is asked, with a suggestion that is not counted before it is saved.
    eq((await page.textContent('.ar-need')).trim(),'1 stoma needs its reason from a nurse.Choose now');
    await page.click('.ar-need button');await page.waitForSelector('#annual-list');
    assert(/Cystectomy and ileal conduit/.test(await page.textContent('#annual-list')),'the recorded words are shown');
    eq([await page.inputValue('#annual-list select'),await page.textContent('#annual-list [data-take]'),await page.textContent('#annual-list .ar-sug small')],['','✓ Cancer / tumour','Usual for “cystectomy”.'],'a suggestion with what it comes from: nothing is chosen for the nurse');
    await page.click('#ar-need-save');assert(/Choose a reason first/.test(await page.textContent('#ar-list-error')),'Save alone counts nothing');
    await page.click('#annual-list [data-take]');eq([await page.inputValue('#annual-list select'),await page.isVisible('#annual-list .ar-sug')],['Cancer / tumour',false],'one press takes it');
    await page.selectOption('#annual-list select','');eq(await page.isVisible('#annual-list .ar-sug'),true,'and it can be taken back');
    await page.selectOption('#annual-list select','Bladder problem (not cancer)');
    eq(await page.evaluate(()=>window.__DB.patients.find(x=>x.id==='r3').stoma_care_links),{},'nothing is saved before the button');
    await page.click('#ar-need-save');await until(()=>page.evaluate(()=>!document.getElementById('mo').classList.contains('open')),6000,'saved, and the window closes when nothing is left');
    await page.waitForTimeout(700);assert(/1 reason saved. Every stoma has its reason/.test(await page.textContent('#annual-status')),'said, and still there after the page refreshed itself');eq(await page.locator('.ar-need').count(),0,'nothing more is asked');
    const row=await page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='r3');return {words:p.procedure_performed,reason:p.stoma_care_links.formation_reasons.base.reason};});
    eq(row,{words:'Cystectomy and ileal conduit',reason:'Bladder problem (not cancer)'},'kept on the record, wording untouched');
    eq(await reasons(),[['Cancer / tumour',2],['Diverticular disease',1],['Bladder problem (not cancer)',1],['Total',4]],'the table follows');
    assert(/4 stomas formed in 4 patients/.test(await page.textContent('section[aria-labelledby="ar-h-reason"] .report-note')),'complete');
    await arClick(page,'reason','Bladder problem (not cancer)');await page.selectOption('#annual-list select','');
    await until(()=>page.evaluate(()=>/Read from the records again/.test(document.querySelector('#annual-list .ar-saved').textContent)),6000,'back to the wording');
    eq([await arCell(page,'reason','total'),await page.locator('.ar-need').count()],[3,1],'asked again');
    // A save that fails says so and puts the choice back.
    await page.evaluate(()=>{window.updatePatientTolerant=async()=>({error:{message:'no connection'},dropped:[]});});
    await page.selectOption('#annual-list select','Injury');
    await until(()=>page.evaluate(()=>/Not saved: no connection/.test(document.querySelector('#annual-list .ar-saved').textContent)),6000,'failure said');
    eq(await page.inputValue('#annual-list select'),'','choice put back');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: the reason beside Operation and findings in the stoma form, saved without touching other links',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);
    await page.evaluate(()=>{window.__DB.patients.find(x=>x.id==='r3').stoma_care_links={hosp_ops:{a:1}};return openStomaModal('r3','base');});await page.waitForSelector('#sm-reason');
    eq(await page.$eval('#sm-reason option',o=>o.textContent),'Choose the reason (Cancer / tumour?)','usual for that operation: only suggested');
    await page.fill('#sm-operation','Cystectomy and ileal conduit due to bladder cancer');
    eq(await page.$eval('#sm-reason option',o=>o.textContent),'From the wording: Cancer / tumour','follows the typing');
    await page.selectOption('#sm-reason','Injury');await page.evaluate(()=>saveStomaModal());
    await until(()=>page.evaluate(()=>!!(window.__DB.patients.find(x=>x.id==='r3').stoma_care_links.formation_reasons||{}).base),6000,'saved with the stoma');
    const p=await page.evaluate(()=>window.__DB.patients.find(x=>x.id==='r3'));
    eq([p.stoma_care_links.formation_reasons.base.reason,p.stoma_care_links.hosp_ops,p.procedure_performed],['Injury',{a:1},'Cystectomy and ileal conduit due to bladder cancer']);
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: the reason in the new patient form and the new stoma form; what the wording says',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);
    await page.evaluate(()=>switchTab('add-patient'));await page.waitForSelector('#ap-reason',{state:'attached'});
    eq(await page.evaluate(()=>{const t=document.getElementById('ap-procedure');t.value='Loop ileostomy due to rectal cancer';t.dispatchEvent(new Event('input',{bubbles:true}));return document.querySelector('#ap-reason option').textContent;}),'From the wording: Cancer / tumour');
    eq(await page.evaluate(()=>'stoma_care_links' in readPatientForm('ap')),false,'nothing extra is saved when the wording says it');
    eq(await page.evaluate(()=>{document.getElementById('ap-reason').value='Injury';return readPatientForm('ap').stoma_care_links.formation_reasons.base.reason;}),'Injury');
    await page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='r1');p.stoma_operation_history=[];p.extra_stomas=[];p.stoma_care_links={hosp_ops:{k:2}};return openStomaOperation('r1','new');});
    await page.waitForSelector('#so-reason',{state:'attached'});
    await page.evaluate(()=>{const set=(i,v)=>{const e=document.getElementById(i);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));};
      set('so-date','2026-10-10');{const t=document.getElementById('so-type');set('so-type',[...t.options].find(o=>/colostomy/i.test(o.value)).value);}set('so-findings','Formation of loop colostomy');const c=document.getElementById('so-care-choice');if(c)c.value='fresh';reviewStomaOperation();});
    const said=()=>page.evaluate(()=>{const e=document.getElementById('so-error');return e.hidden?'':e.textContent;});
    assert(/Choose the reason for stoma formation/.test(await said()),'a new stoma is not saved without its reason');
    await page.evaluate(()=>{const e=document.getElementById('so-reason');e.value='Bowel obstruction / adhesions';e.dispatchEvent(new Event('input',{bubbles:true}));reviewStomaOperation();});
    eq(await said(),'','the form is accepted');
    await page.evaluate(()=>saveStomaOperation());
    await until(()=>page.evaluate(()=>(window.__DB.patients.find(x=>x.id==='r1').extra_stomas||[]).length===1),8000,'saved');
    eq(await page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='r1'),x=patientStomaList(p).find(y=>y.kind==='later');return [AnnualReport.reasonOf(p,x).label,p.stoma_care_links.hosp_ops,x.operation||x.comments];}),['Bowel obstruction / adhesions',{k:2},'Formation of loop colostomy'],'kept beside that stoma');
    // Operated outside MDH: the stoma is not counted here, so nobody is asked why it was formed.
    await page.evaluate(()=>{closeModal();return openStomaOperation('r5','new');});await page.waitForSelector('#so-reason',{state:'attached'});
    eq(await page.evaluate(()=>{const set=(i,v)=>{const e=document.getElementById(i);e.value=v;e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));};
      set('so-date','2026-10-10');set('so-type',[...document.getElementById('so-type').options].find(o=>/ileostomy/i.test(o.value)).value);set('so-findings','Formation of loop ileostomy');const c=document.getElementById('so-care-choice');if(c)c.value='fresh';reviewStomaOperation();
      const e=document.getElementById('so-error');return [e.hidden?'':e.textContent,document.getElementById('so-review').hidden];}),['',false],'accepted without a reason');
    const read={'Laparotomy due to large bowel obstruction secondary to rectal cancer':'Cancer / tumour','Hartmanns for perforated diverticulitis':'Diverticular disease','Loop ileostomy, no evidence of malignancy, due to obstruction':'Bowel obstruction / adhesions',
      'Re-laparotomy due to anastamotic leak':'Anastomotic leak / surgical complication','Subtotal colectomy, UC':'Inflammatory bowel disease','Loop ileostomy, UC in situ':'','Hartmanns procedure':'','':'',
      'End ileostomy and mucous fistula due to caecal volvulus':'Volvulus','Defunctioning ileostomy to protect anastomosis, rectal tumour':'Cancer / tumour','Colectomy for ischaemic colitis':'Ischaemic bowel','? malignancy, large bowel obstruction':'Bowel obstruction / adhesions'};
    eq(await page.evaluate(t=>t.map(x=>StomaReasons.read(x).reason),Object.keys(read)),Object.values(read),'read from the wording');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: a new patient is not saved without the reason; what the siting already says is not asked again',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);
    const fill=(pre,o)=>page.evaluate(([pre,o])=>{for(const [k,v] of Object.entries(o)){const e=document.getElementById(pre+'-'+k);
      if(e.tagName==='SELECT'&&v===true)e.value=[...e.options].find(x=>x.value&&x.value!=='__add__').value;else if(e.type==='checkbox')e.checked=v;else e.value=v;
      e.dispatchEvent(new Event('input',{bubbles:true}));if(e.type!=='checkbox')e.dispatchEvent(new Event('change',{bubbles:true}));}},[pre,o]);
    const who=n=>({first:'Test',surname:'Newcomer'+n,idcard:'76'+n+'M',sex:'Female',locality:true,dob:'1961-04-05',consultant:true});
    const made=n=>page.evaluate(n=>window.__DB.patients.find(p=>p.id_card==='76'+n+'M')||null,n),said=pre=>page.textContent('#'+pre+'-error');
    const why=id=>page.evaluate(async id=>{await loadAnnualReport();const p=window.__DB.patients.find(x=>x.id===id),r=AnnualReport.reasonOf(p,patientStomaList(p)[0]);return [r.label,r.say,r.chosen];},id);
    // The page Add Patient: page 1, Next, page 2, Add Patient.
    await page.evaluate(()=>{firmList=['Mr Test A'];if(!localityList.length)localityList=['Test town'];switchTab('add-patient');});await page.waitForSelector('#ap-reason',{state:'attached'});
    await fill('ap',who(1));await page.click('#ap-next');await fill('ap',{stoma:true,surgery:'2025-06-10',procedure:'Formation of loop ileostomy'});
    await page.click('#ap-savebtn');await page.waitForFunction(()=>document.getElementById('ap-reason').classList.contains('pf-miss'));
    eq([(await said('ap')).trim(),await made(1)],['Please fill in the required field: Reason for stoma formation.',null],'said, and nothing saved');
    await page.selectOption('#ap-reason','Volvulus');eq(await page.$eval('#ap-reason',e=>e.classList.contains('pf-miss')),false,'the mark goes once it is chosen');
    await page.click('#ap-savebtn');await until(async()=>!!await made(1),8000,'saved');
    eq((await made(1)).stoma_care_links.formation_reasons.base.reason,'Volvulus');
    eq([(await made(1)).discharge_date,await page.evaluate(p=>pickPostopDischargePatch(p,'2025-06-18'),await made(1))],[null,{discharge_date:'2025-06-18'}],'not asked when added: the Postop discharge on the Handover fills it in');
    // Not asked: the operation says it, or the stoma was formed outside MDH.
    await page.waitForFunction(()=>!document.getElementById('ap-surname').value);
    await fill('ap',who(2));await page.click('#ap-next');await fill('ap',{stoma:true,surgery:'2025-06-11',procedure:'Hartmanns due to perforated diverticulitis'});await page.click('#ap-savebtn');
    await until(async()=>!!await made(2),8000,'saved');eq((await made(2)).stoma_care_links,undefined,'read from the operation, nothing extra kept');
    await page.waitForFunction(()=>!document.getElementById('ap-surname').value);
    await fill('ap',{...who(3),abroad:true});await page.click('#ap-next');await fill('ap',{stoma:true,surgery:'2025-06-12',procedure:'Formation of end colostomy'});await page.click('#ap-savebtn');
    await until(async()=>!!await made(3),8000,'saved');eq((await made(3)).operated_abroad,true);
    // Stoma formed at the operation of a sited patient: the siting may say why.
    const sited=async(n,op)=>{await page.evaluate(()=>{closeModal();sitingStomaCtx=null;switchTab('siting');});await page.waitForFunction(()=>!/Loading/.test(document.getElementById('siting-body').textContent)&&!document.querySelector('#siting-body .pf-newop'));
      await page.evaluate(([n,op])=>{const s={id:'sited'+n,id_card:'76'+n+'M',first_name:'Test',surname:'Newcomer'+n,consultant:'',siting_for:'Loop ileostomy',proposed_operation:op,notes:'',session_date:'2025-06-20',session_slot:'09:00',status:'seen',surgery_date:'2025-06-25'};
        window.__DB.siting_sessions.push(s);return beginSitingStomaPatient({...s},'2025-06-25');},[n,op]);};
    await sited(4,'Anterior resection for rectal cancer');await page.waitForSelector('#sop-reason',{state:'attached'});
    eq(await page.$eval('#sop-reason option',o=>o.textContent),'From the siting: Cancer / tumour');
    await fill('sop',who(4));await page.click('#sop-next');await fill('sop',{stoma:true,surgery:'2025-06-25',procedure:'Formation of loop ileostomy'});
    eq(await page.$eval('#sop-reason option',o=>o.textContent),'From the siting: Cancer / tumour','also after the operation is typed');
    await page.click('#sop-savebtn');await until(async()=>!!await made(4),8000,'saved without asking');
    await until(()=>page.evaluate(()=>window.__DB.siting_sessions.find(s=>s.id==='sited4').status==='done'),8000,'the siting is linked');
    const p4=await made(4);eq(p4.stoma_care_links,undefined);
    // The siting does not say why: asked.
    await page.waitForSelector('#mo.open');await sited(5,'Defunctioning stoma');await page.waitForFunction(()=>document.getElementById('sop-idcard')?.value==='765M');
    eq(await page.$eval('#sop-reason option',o=>o.textContent),'Choose the reason');
    await fill('sop',who(5));await page.click('#sop-next');await fill('sop',{stoma:true,surgery:'2025-06-25',procedure:'Formation of loop ileostomy'});await page.click('#sop-savebtn');
    await page.waitForFunction(()=>document.getElementById('sop-reason').classList.contains('pf-miss'));
    eq([/Reason for stoma formation/.test(await said('sop')),await made(5)],[true,null],'asked, and nothing saved');
    // A patient already in the registry, whose siting says why: the new stoma form does not ask either.
    await page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='r1');p.reversal_date=null;const s={id:'sited6',id_card:p.id_card,patient_id:'r1',first_name:p.first_name,surname:p.surname,siting_for:'End colostomy',proposed_operation:'Hartmanns for sigmoid volvulus',session_date:'2025-06-20',session_slot:'09:00',status:'seen',surgery_date:'2025-06-25'};
      window.__DB.siting_sessions.push(s);closeModal();return beginSitingStomaPatient({...s},'2025-06-25');});
    await page.waitForSelector('[data-sxo-new]');await page.click('[data-sxo-stoma="0"] [data-v="present"]');await page.click('[data-sxo-new] [data-v="yes"]');
    await page.evaluate(()=>sxoContinue());await page.waitForSelector('#so-reason',{state:'attached'});
    await page.waitForFunction(()=>/siting/.test(document.querySelector('#so-reason option').textContent));eq(await page.$eval('#so-reason option',o=>o.textContent),'From the siting: Volvulus');
    // And the report counts what the siting says, as it promised.
    await page.evaluate(()=>{closeModal();sitingOpCtx=null;});
    eq(await page.evaluate(async id=>{switchTab('annual-report');AnnualReport.test.state.month={by:'month',from:'2025-01',to:'2025-12'};AnnualReport.test.state.by='month';await loadAnnualReport();return id;},p4.id),p4.id);
    await until(async()=>(await why(p4.id))[0]==='Cancer / tumour',8000,'counted under cancer');eq(await why(p4.id),['Cancer / tumour','siting',false]);
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: every number equals a separate recount of 400 random people, over many periods',async()=>{
    const {page,ctx}=await arOpen(()=>{
      let seed=20261228;const R=n=>{seed=(seed*48271)%2147483647;return Math.floor(seed/2147483647*n);};
      const pad=n=>String(n).padStart(2,'0'),day=()=>`${2022+R(5)}-${pad(1+R(12))}-${pad(1+R(28))}`;
      const T=['Loop Ileostomy','End Ileostomy','End colostomy','Loop colostomy','Ileal conduit','Mucus Fistula',''];
      window.__DB.patients=Array.from({length:400},(_,i)=>{const s=day()>'2026-12-20'?'2026-01-01':day();
        return {id:'q'+i,first_name:'Rnd',surname:'Person'+i,id_card:(100000+i)+'M',sex:['Male','Female',''][R(3)],date_of_birth:R(9)?`${1930+R(75)}-${pad(1+R(12))}-${pad(1+R(28))}`:null,
          stoma_type:T[R(6)],surgery_date:s>'2026-12-20'?'2026-11-11':s,reversal_date:R(4)?null:'2026-12-1'+R(9),archived:!R(20),followup_status:'active'};});
      window.__DB.appointments=Array.from({length:2500},(_,i)=>({id:'b'+i,patient_id:'q'+R(400),appt_date:day(),appt_slot:'09:00',status:['attended','did_not_attend','cancelled','booked'][R(4)],cancellation_source:['patient','clinic',null][R(3)],community_followup:!R(9)}));
      window.__DB.appointments.push(...window.__DB.appointments.filter(a=>a.status==='attended').slice(0,40).map(a=>({...a,id:'again'+a.id,appt_slot:'11:00'})));
      const M=['January','February','March','April','May','June','July','August','September','October','November','December'];
      // Some sitings have an operation before the siting day, some are on the day of a Seen visit, some were entered twice, some have only their month.
      window.__DB.siting_sessions=Array.from({length:300},(_,i)=>{const op=R(3),q=R(400);return {id:'c'+i,patient_id:'q'+q,first_name:'Rnd',surname:'Person'+q,id_card:(100000+q)+'M',session_date:day(),status:['seen','done','cancelled','booked','did_not_attend'][R(5)],
        surgery_performed:op?op===1:null,stoma_formed:op===1?!!R(2):null,surgery_date:op===1&&R(2)?day():null};});
      window.__DB.siting_sessions.push(...window.__DB.siting_sessions.slice(0,30).map(x=>({...x,id:'again'+x.id})),
        ...window.__DB.appointments.filter(a=>a.status==='attended').slice(50,80).map((a,i)=>({id:'d'+i,patient_id:a.patient_id,id_card:(100000+ +a.patient_id.slice(1))+'M',session_date:a.appt_date,status:'seen'})),
        ...Array.from({length:40},(_,i)=>{const q=R(400);return {id:'e'+i,patient_id:'q'+q,id_card:(100000+q)+'M',session_date:null,status:'done',surgery_performed:true,stoma_formed:true,notes:`From the appointments record: siting in ${M[R(12)]} ${2022+R(5)}, day not written.`};}));
      // Visits a nurse put right in the list.
      window.__DB.appointments.filter(a=>a.status==='attended').slice(100,140).forEach((a,i)=>{const p=window.__DB.patients[+a.patient_id.slice(1)];
        p.stoma_care_links={visit_kinds:{...((p.stoma_care_links||{}).visit_kinds||{}),[a.id]:{kind:i%3?'new_case':'follow_up'}}};});
    });
    let seen=0,twice=0,found=0,corrected=0,again=0;
    for(const [f,t,by] of [['2026-01','2026-12','month'],['2025-07','2026-02','month'],['2024-02','2024-02','month'],['2022-01','2026-12','year'],['2023-05','2025-04','year']]){
      const r=await page.evaluate(async([f,t,by])=>{
        const AR=AnnualReport.test;AR.state.by=by;AR.state[by]={by,from:f,to:t};await loadAnnualReport();
        const DB=window.__DB,inside=d=>d&&d.slice(0,7)>=f&&d.slice(0,7)<=t,want={},add=(k,d)=>{const m=by==='year'?d.slice(0,4):d.slice(0,7);want[k+'|'+m]=(want[k+'|'+m]||0)+1;want[k+'|total']=(want[k+'|total']||0)+1;};
        const age=(b,d)=>{let a=+d.slice(0,4)-+b.slice(0,4);if(+d.slice(5,7)*100+ +d.slice(8,10)<+b.slice(5,7)*100+ +b.slice(8,10))a--;return a;};
        DB.patients.filter(p=>!p.archived).forEach(p=>{
          const c=/ileostomy/i.test(p.stoma_type)?'Ileostomy':/colostomy/i.test(p.stoma_type)?'Colostomy':/conduit/i.test(p.stoma_type)?'Urostomy':/fistula/i.test(p.stoma_type)?'Mucus fistula':'Other';
          if(inside(p.surgery_date)){add('stomas|total',p.surgery_date);add('stomas|'+c,p.surgery_date);add('sex|'+(p.sex||'Not recorded'),p.surgery_date);
            const a=p.date_of_birth&&p.date_of_birth<=p.surgery_date?age(p.date_of_birth,p.surgery_date):null;
            add('age|'+(a==null?'Not recorded':a<40?'Under 40':a<55?'40–54':a<65?'55–64':a<75?'65–74':a<85?'75–84':'85 and over'),p.surgery_date);}
          if(inside(p.reversal_date)&&(c==='Ileostomy'||c==='Colostomy')){add('stomas|revTotal',p.reversal_date);add('stomas|'+(c==='Ileostomy'?'revIleo':'revColo'),p.reversal_date);}
        });
        // New cases: the sitings done, one a day for each patient; and a first visit up to 180 days before the first stoma when no siting of that operation is recorded.
        const M=['January','February','March','April','May','June','July','August','September','October','November','December'],gap=(a,b)=>Math.round((new Date(b)-new Date(a))/864e5),came={},who=x=>x.patient_id;
        const words=x=>/siting in (\w+) (\d{4})/.exec(x.notes||''),when=x=>{const m=words(x);return x.session_date||(m?m[2]+'-'+String(M.indexOf(m[1])+1).padStart(2,'0')+'-01':'');};
        const op=x=>(DB.patients.find(p=>p.id===x.patient_id)||{}).surgery_date||'',result=x=>x.stoma_formed?'formed':x.surgery_performed!=null?'notFormed':op(x)>=when(x)&&gap(when(x),op(x))<=366?'formed':'outcomePending';let sitedTwice=0;
        DB.siting_sessions.forEach(x=>{
          const d=when(x);if(!d||x.status==='cancelled')return;
          const late=x.surgery_performed&&x.status!=='seen'&&x.session_date&&x.surgery_date&&x.surgery_date<x.session_date,done=!late&&(x.status==='seen'||x.status==='done'||x.surgery_performed);
          if(done){const k=who(x)+'|'+(x.session_date||d.slice(0,7));if(came[k]){sitedTwice++;return;}came[k]=result(x);}
          if(!inside(d))return;
          add('siting|planned',d);if(done){add('siting|done',d);add('siting|'+result(x),d);add('reviews|newCase',d);add('reviews|seen',d);add('reviews|total',d);}
        });
        const days=p=>Object.keys(came).filter(k=>k.split('|')[0]===p.id).map(k=>k.split('|')[1]).map(d=>d.length===7?d+'-01':d);
        const kinds=p=>(p.stoma_care_links||{}).visit_kinds||{},seenDays={};let twice=0,found=0,corrected=0;
        DB.appointments.filter(a=>!a.community_followup&&a.status==='attended').forEach(a=>{const k=a.patient_id+'|'+a.appt_date;(seenDays[k]=seenDays[k]||[]).push(a);});
        const firstDay={};Object.keys(seenDays).forEach(k=>{const [p,d]=k.split('|');if(!firstDay[p]||d<firstDay[p])firstDay[p]=d;});
        Object.keys(seenDays).forEach(k=>{
          const [pid,d]=k.split('|'),rows=seenDays[k],p=DB.patients.find(x=>x.id===pid);if(!inside(d))return;
          if(came[k])return;                       // sited that day: already counted
          if(rows.length>1)twice++;
          const said=rows.map(a=>kinds(p)[a.id]).filter(Boolean)[0],op=p.surgery_date;if(said)corrected++;
          const alone=firstDay[pid]===d&&d<op&&gap(d,op)<=180&&!days(p).some(x=>x<=op&&gap(x,op)<=366);
          const fresh=said?said.kind==='new_case':alone;if(fresh&&!said)found++;
          add('reviews|'+(fresh?'newCase':'followUp'),d);add('reviews|seen',d);add('reviews|total',d);
          if(fresh){add('siting|planned',d);add('siting|done',d);add('siting|'+(op>=d&&gap(d,op)<=366?'formed':'outcomePending'),d);}
        });
        DB.appointments.filter(a=>!a.community_followup&&a.status!=='attended'&&inside(a.appt_date)).forEach(a=>{
          add('reviews|total',a.appt_date);add('reviews|'+{did_not_attend:'dntu',booked:'booked',cancelled:'cancelled'}[a.status],a.appt_date);
          if(a.status==='cancelled')add('reviews|'+({patient:'cancelledPatient',clinic:'cancelledClinic'}[a.cancellation_source]||'cancelledUnrecorded'),a.appt_date);});
        const bad=[];let count=0;const totals=AR.periodRows({by,from:f,to:t}).map(x=>[x.mark,x.k]).concat([['year','total']]);
        document.querySelectorAll('#annual-body [data-annual]').forEach(tb=>{if(tb.dataset.annual==='reason')return;tb.querySelectorAll('td[data-col]').forEach(td=>{
          const id=(tb.dataset.annual!=='reviews'&&tb.dataset.annual!=='siting'&&td.dataset.col==='total'?'stomas':tb.dataset.annual)+'|'+td.dataset.col+'|'+totals.find(x=>x[0]===td.dataset.month)[1];
          count++;if(Number(td.textContent)!==(want[id]||0))bad.push([id,td.textContent,want[id]||0]);});});
        return {bad:bad.slice(0,5),count,all:want['stomas|total|total'],fresh:want['reviews|newCase|total']||0,same:(want['reviews|newCase|total']||0)===(want['siting|done|total']||0),twice,found,corrected,sitedTwice};
      },[f,t,by]);
      eq(r.bad,[],`${f} to ${t} by ${by}`);seen+=r.count;assert((r.all>0&&r.fresh>0)||f===t,'something to count');assert(r.same,'the new cases are the sitings done');twice+=r.twice;found+=r.found;corrected+=r.corrected;again=r.sitedTwice;
    }
    assert(seen>900,'cells compared: '+seen);assert(twice>0&&found>0&&corrected>0&&again>0,'marked Seen twice, sited in an appointment, put right by a nurse, entered twice: '+[twice,found,corrected,again]);
    // Over a thousand appointments are all read, and a long list opens in parts.
    await arPick(page,{year:'2022','to-year':'2026'});const all=await arCell(page,'reviews','total');assert(all>1000,'more than one page of rows: '+all);
    await arClick(page,'reviews','total');eq((await page.$$eval('#annual-list tr[data-row]',r=>r.length)),300);
    await page.click('#annual-list [data-more]');eq((await page.$$eval('#annual-list tr[data-row]',r=>r.length)),600,'Show more');await ctx.close();
  });

  // Synthetic people whose operation does not say why the stoma was formed.
  const whySeed=()=>{
    const P=(id,day,words,o)=>Object.assign({id,first_name:'Test',surname:'Why'+id,id_card:'81'+id.slice(1)+'M',sex:'Female',date_of_birth:'1955-02-03',followup_status:'active',stoma_type:'End colostomy',surgery_date:day,procedure_performed:words,stoma_care_links:{}},o);
    window.__DB.patients=[P('w1','2025-03-10','Loop ileostomy formation'),P('w2','2025-04-10','Hartmanns procedure'),P('w3','2025-05-10','Hartmanns procedure'),
      P('w4','2025-06-10','',{extra_stomas:[{uid:'e',type:'Loop Ileostomy',formed_date:'2025-06-10',operation:'Loop ileostomy due to Crohns disease'}]}),
      P('w5','2025-07-10','Loop colostomy formation'),P('w6','2025-08-10','Hartmanns due to perforated sigmoid'),P('w7','2025-09-10','Subtotal colectomy due to ulcerative colitis'),
      P('w8','2025-10-10','Abdominoperineal resection and end colostomy'),P('w9','2025-11-10','Hartmanns due to perforated sigmoid ? malignancy')];
    const S=(id,pid,day,op,o)=>Object.assign({id,patient_id:pid,first_name:'Test',surname:'Why',id_card:'81'+pid.slice(1)+'M',session_date:day,session_slot:'09:00',status:'seen',surgery_performed:true,stoma_formed:true,proposed_operation:op},o);
    window.__DB.siting_sessions=[S('s1','w1','2025-03-01','Anterior resection for rectal cancer'),S('s6','w6','2025-08-01','Hartmanns for sigmoid tumour'),S('s7','w7','2025-09-01','Anterior resection for rectal cancer'),
      // After the operation, more than a year before it, or only the ticks of the siting form: they say nothing about it.
      S('s5','w5','2025-07-20','Reversal, rectal cancer'),S('s4','w5','2024-06-01','Resection for rectal cancer'),S('s3','w5','2025-07-01','',{notes:'[[CHECKLIST]]{"why":"rectal cancer"}'})];
    const H=(id,pid,cat,day,title,result)=>({id,patient_id:pid,category:cat,entry_date:day,title,result});
    window.__DB.patient_history_entries=[H('h2','w2','consult','2025-04-10','Hartmanns procedure','§ Indications\nPerforated diverticulitis\n§ Diagnosis\nPerforated diverticulitis\n§ Operation findings\nPus in the pelvis'),
      H('h3','w3','case','2025-05-08','Sigmoid volvulus','§ Dates\nDischarged 20/05/2025'),H('h5','w5','consult','2023-02-02','Hemicolectomy','§ Indications\nCaecal cancer'),H('h7','w7','case','2025-09-08','Rectal cancer','§ Dates\nDischarged 20/09/2025')];
  };
  const whyTable=page=>page.$$eval('[data-annual="reason"] tbody tr',r=>Object.fromEntries(r.map(x=>[x.querySelector('th').textContent,Number(x.querySelector('td[data-month="year"]').textContent)])));

  await test('annual report: a reason the operation does not give is read from the siting, the hospital note, the case summary or the other stoma of that day',async()=>{
    const {page,errors,ctx}=await arOpen(whySeed);await arPick(page,{year:'2025'});
    eq(await whyTable(page),{'Inflammatory bowel disease':3,'Cancer / tumour':2,'Diverticular disease':1,'Volvulus':1,'Bowel perforation / abdominal sepsis':1,Total:8},'each illness from the record that says it; the operation itself comes first');
    assert(!/not clear|not recorded/i.test(await page.textContent('section[aria-labelledby="ar-h-reason"]')),'no unclear line');
    await arClick(page,'reason','total');
    const from=await page.$$eval('#annual-list tr[data-row]',r=>r.map(x=>[x.querySelector('.ar-name').textContent.slice(-2),x.querySelector('select option').textContent]));
    eq(from,[['w1','From the siting: Cancer / tumour'],['w2','From the hospital note: Diverticular disease'],['w3','From the case summary: Volvulus'],['w4','From the other stoma of that day: Inflammatory bowel disease'],['w4','From the wording: Inflammatory bowel disease'],
      ['w6','From the siting: Cancer / tumour'],['w7','From the wording: Inflammatory bowel disease'],['w9','From the wording: Bowel perforation / abdominal sepsis']],'and the list says which record');
    // The other stoma of that day: one operation has one reason, also when a nurse chooses it.
    await page.locator('#annual-list tr[data-row]').nth(4).locator('select').selectOption('Fistula');
    await until(()=>whyTable(page).then(t=>t.Fistula===2&&!('Injury' in t)),6000,'both stomas of that operation');
    await page.evaluate(()=>closeModal());
    // Three stomas are left for a nurse: one with nothing, one usual for cancer, one written with a question mark (counted as the emergency it was).
    eq((await page.textContent('.ar-need')).trim(),'2 stomas need their reason from a nurse, and 1 reason needs checking.Choose now');
    assert(/The reason is recorded for 8 of 10 stomas/.test(await page.textContent('section[aria-labelledby="ar-h-reason"] .report-note')),'the same two are missing in the note');
    await page.click('.ar-need button');await page.waitForSelector('#ar-need-save');
    eq(await page.$$eval('#annual-list tr[data-row]',r=>r.map(x=>[x.querySelector('.ar-name').textContent.slice(-2),x.querySelector('select').value,...['button[data-take]','small'].map(q=>(x.querySelector('td:nth-child(4) '+q)||{textContent:''}).textContent)])),
      [['w5','','',''],['w8','','✓ Cancer / tumour','Usual for “abdominoperineal resection”.'],['w9','','✓ Cancer / tumour','Written with a question mark. Counted now as: Bowel perforation / abdominal sepsis.']],'suggested, never decided');
    for(const i of [1,2])await page.locator('#annual-list tr[data-row]').nth(i).locator('[data-take]').click();
    // One of them cannot be saved: it stays in the list and is named; the other is saved.
    await page.evaluate(()=>{const real=window.updatePatientTolerant;window.__real=real;window.updatePatientTolerant=async(id,p)=>id==='w9'?{error:{message:'no connection'},dropped:[]}:real(id,p);});
    await page.click('#ar-need-save');await until(()=>page.evaluate(()=>!document.getElementById('ar-list-error').hidden),6000,'the failure is said');
    eq([await page.textContent('#annual-list-status'),await page.textContent('#ar-list-error'),(await arNames(page)).length],['1 reason saved.','Not saved: Test Whyw9: no connection',2]);
    await page.evaluate(()=>{window.updatePatientTolerant=window.__real;});
    eq(await page.$$eval('#annual-list select',s=>s.map(x=>x.value)),['','Cancer / tumour'],'what could not be saved is still chosen');
    // A choice that was not saved is not lost by a wrong press.
    let asks=0;page.on('dialog',d=>{asks++;d.dismiss();});
    await page.locator('#annual-list tr[data-row]').nth(0).locator('select').selectOption('Volvulus');await page.click('#annual-list .btn-cancel');
    eq([asks,await page.locator('#annual-list').count()],[1,1],'asked before closing');
    await page.click('#ar-need-save');await until(()=>page.evaluate(()=>!document.getElementById('mo').classList.contains('open')),6000,'saved and closed');
    eq([await page.locator('.ar-need').count(),(await whyTable(page)).Total],[0,10],'every stoma has its reason');
    eq(await page.evaluate(()=>window.__DB.patients.filter(p=>p.procedure_performed&&/Reason|cancer|tumour/i.test(p.procedure_performed)).length),0,'the recorded operations are untouched');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: a very long list of stomas without a reason keeps what was chosen when more are shown',async()=>{
    const {page,errors,ctx}=await arOpen(()=>{window.__DB.siting_sessions=[];window.__DB.patients=Array.from({length:310},(_,i)=>({id:'n'+i,first_name:'Test',surname:'Long'+String(i).padStart(3,'0'),id_card:(200000+i)+'M',sex:'Male',date_of_birth:'1950-01-01',
      followup_status:'active',stoma_type:'End colostomy',surgery_date:'2025-05-05',procedure_performed:'Formation of end colostomy',stoma_care_links:{}}));});
    await arPick(page,{year:'2025'});await page.click('.ar-need button');await page.waitForSelector('#annual-list');
    const row=i=>page.locator('#annual-list tr[data-row]').nth(i).locator('select');await row(2).selectOption('Volvulus');await page.click('#annual-list [data-more]');
    eq([await page.locator('#annual-list tr[data-row]').count(),await row(2).inputValue(),await row(3).inputValue()],[310,'Volvulus','']);
    await row(309).selectOption('Injury');await page.click('#ar-need-save');await until(async()=>/2 reasons saved/.test(await page.textContent('#annual-list-status')),8000,'saved');
    eq(await page.evaluate(()=>window.__DB.patients.filter(p=>p.stoma_care_links.formation_reasons).map(p=>[p.surname,p.stoma_care_links.formation_reasons.base.reason])),[['Long002','Volvulus'],['Long309','Injury']]);
    eq((await page.textContent('#annual-list-count')).trim(),'308 stomas · 308 patients');eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: when the other records cannot be read the page still opens, and says which stomas need their reason',async()=>{
    const {page,ctx}=await arOpen(()=>{window.__MISSING={patient_history_entries:true};});
    await page.evaluate(whySeed);await page.evaluate(()=>loadAnnualReport());await arPick(page,{year:'2025'});
    let t=await whyTable(page);eq([t.Total,t['Diverticular disease'],t['Cancer / tumour']],[6,undefined,2],'without the hospital notes: what the sitings say');
    eq(await page.$$eval('.ar-need b',b=>b.map(x=>x.textContent)),['4 stomas','1 reason']);
    // Only the patients who need it are looked up, once, with light columns.
    await page.evaluate(()=>{window.__MISSING={};return loadAnnualReport();});t=await whyTable(page);eq([t.Total,t['Diverticular disease']],[8,1],'read again with Refresh');
    const reads=()=>page.evaluate(()=>window.__queries.filter(q=>q.table==='patient_history_entries').length);const before=await reads();
    await arPick(page,{sex:'Female'});await arPick(page,{sex:''});await arPick(page,{'from-month':'02'});eq(await reads(),before,'not read again for every change');
    eq((await page.evaluate(()=>window.__refused)).filter(x=>/^(siting_sessions|patient_history)/.test(x)),[]);await ctx.close();
  });

  await test('annual report reviews: New cases (N/C) are the sitings done, Follow-ups (F/U) every other patient seen; a wrong one is corrected in the list, and the list prints',async()=>{
    const {page,errors,ctx}=await arOpen(()=>{
      const P=(id,day,o)=>Object.assign({id,first_name:'Test',surname:'Visit'+id,id_card:'82'+id.slice(1)+'M',locality:'Mosta',sex:'Male',date_of_birth:'1950-01-01',followup_status:'active',followup_type:'follow_up',stoma_type:'End colostomy',surgery_date:day,procedure_performed:'Hartmanns due to sigmoid cancer',stoma_care_links:{hosp_ops:{k:1}}},o);
      window.__DB.patients=[P('n1','2025-04-20'),P('n2','2025-05-02'),P('n3','2025-05-12'),P('n4','2025-04-01'),P('n5','2019-05-05',{operated_abroad:true}),P('n6','2010-01-01'),P('n7','2025-12-10')];
      let i=0;const A=(pid,day,status)=>window.__DB.appointments.push({id:'v'+(++i),patient_id:pid,appt_date:day,appt_slot:'09:00',status:status||'attended'});window.__DB.appointments=[];
      const S=(pid,day,status,o)=>{const p=window.__DB.patients.find(x=>x.id===pid)||{};window.__DB.siting_sessions.push({id:'s'+(++i),patient_id:p.id||null,id_card:p.id_card||'99123M',first_name:'Test',surname:p.surname||'Onlysited',session_date:day,session_slot:'09:00',status,surgery_performed:null,stoma_formed:null,surgery_date:null,...o});};window.__DB.siting_sessions=[];
      const op={surgery_performed:true,stoma_formed:true};
      S('n1','2025-04-03','done',{...op,surgery_date:'2025-04-20'});A('n1','2025-05-06');A('n1','2025-06-10');A('n1','2025-07-01','did_not_attend');   // sited, operated, then followed
      A('n2','2025-04-15');A('n2','2025-05-20');            // sited in a normal appointment: found by itself
      S('n3','2025-04-22','seen');A('n3','2025-04-22');     // a siting and a Seen visit of the same day: one patient
      S('n4','2025-04-24','done',{...op,surgery_date:'2025-04-01'});   // operated before the siting day: the patient never came for it
      S('n4','2025-04-25','cancelled');S('n4','2025-04-28','did_not_attend');
      A('n5','2025-04-05');                                 // operated outside MDH: already had the stoma
      A('n6','2025-04-08');A('n6','2025-04-08');           // marked Seen twice on the same day
      A('n7','2025-02-03');                                 // seen ten months before the stoma: not its siting
      S('','2025-04-29','seen');                            // not in the registry, awaiting the operation
    });
    await arPick(page,{year:'2025'});
    const row=async m=>[await arCell(page,'reviews','newCase',m),await arCell(page,'reviews','followUp',m),await arCell(page,'reviews','seen',m)];
    const sat=async m=>Promise.all(['planned','done','formed','notFormed','outcomePending'].map(c=>arCell(page,'siting',c,m)));
    eq([await row('02'),await row('04'),await row('05'),await row('06'),await row('year')],[[0,1,1],[4,2,6],[0,2,2],[0,1,1],[4,6,10]],'N/C, F/U and total');
    eq(await sat('04'),[6,4,3,0,1],'the sitings done are the same four; the registry says a stoma was formed after the one with no result');
    eq(await page.$$eval('[data-annual="reviews"] thead th',h=>h.slice(0,5).map(x=>x.textContent)),['Month','Seen','Did not turn up','Cancelled','Still booked']);
    assert(/New cases \(N\/C\)\s*Follow-ups \(F\/U\)\s*Total/.test(await page.textContent('[data-annual="reviews"] thead')),'the same words as the paper record');
    const under=await page.textContent('section[aria-labelledby="ar-h-reviews"]');
    assert(/New cases \(N\/C\) are the patients who came for a siting; follow-ups \(F\/U\) are all the other patients seen/.test(under)&&/1 patient marked Seen twice on the same day is counted once/.test(under),'said under the table');
    assert(/4 new cases · 6 follow-ups/.test(await page.textContent('.annual-top')),'in the box');
    // The clinic's own list of the month.
    const rows=()=>page.$$eval('#annual-list tr[data-row]',r=>r.map(x=>[x.querySelector('.ar-name,strong').textContent,x.querySelector('[data-l="Locality"]').textContent,(x.querySelector('select')||{}).value||x.querySelector('[data-l="Visit"]').textContent]));
    await arClick(page,'reviews','seen','04');
    eq(await rows(),[['Test Visitn1','Mosta','New case: sitingStoma formed'],['Test Visitn5','Mosta','followUp'],['Test Visitn6','Mosta','followUp'],['Test Visitn2','Mosta','newCase'],['Test Visitn3','Mosta','New case: sitingStoma formed'],['Test Onlysited','','New case: sitingAwaiting operation · not in the registry']]);
    eq(await page.textContent('#annual-list-count'),'6 visits · 6 patients');assert(/Seen before the stoma was formed/.test(await page.textContent('#annual-list')),'why a visit is a new case');
    // A wrong one put right, both ways: the sitings follow.
    const said=i=>page.locator('#annual-list .ar-saved').nth(i).textContent();
    await page.locator('#annual-list select').nth(2).selectOption('followUp');await until(()=>row('04').then(r=>r[0]===3),6000,'the table follows');
    eq([await row('04'),await sat('04'),await said(2)],[[3,3,6],[5,3,2,0,1],'Saved ✓']);
    await page.locator('#annual-list select').nth(0).selectOption('newCase');await until(()=>row('04').then(r=>r[0]===4),6000,'and back');
    eq([await row('04'),await sat('04')],[[4,2,6],[6,4,2,0,2]]);
    eq(await page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='n5');return [p.stoma_care_links.hosp_ops,Object.values(p.stoma_care_links.visit_kinds).map(v=>v.kind),p.followup_type];}),[{k:1},['new_case'],'follow_up'],'kept beside that visit, nothing else touched');
    const [pop]=await Promise.all([ctx.waitForEvent('page'),page.click('#ar-list-print')]);await pop.waitForLoadState('load');
    eq(await pop.$$eval('thead th',h=>h.map(x=>x.textContent)),['No.',"Patient's name and surname",'Locality','ID card','Date','F/U or N/C']);
    eq([await pop.$$eval('tbody tr',r=>r.map(x=>x.lastElementChild.textContent)),await pop.textContent('.sum'),await pop.$$eval('button,select',b=>b.length)],[['N/C','N/C','F/U','F/U','N/C','N/C'],'New cases: 4 · Follow-ups: 2 · Total: 6',0]);
    eq(await pop.$$eval('tbody tr:last-child td',c=>c.map(x=>x.textContent)),['6','Test Onlysited','','99123M','29 Apr 2025','N/C']);await pop.close();
    // Not saved: said, and the choice goes back.
    await page.evaluate(()=>{window.updatePatientTolerant=async()=>({error:{message:'no connection'},dropped:[]});});
    await page.locator('#annual-list select').nth(1).selectOption('newCase');await until(()=>said(1).then(t=>/Not saved: no connection/.test(t)),6000,'failure said');
    eq([await page.locator('#annual-list select').nth(1).inputValue(),await row('04')],['followUp',[4,2,6]],'nothing changed');
    // The corrections are still there after a new reading, and in the list of missed visits there is nothing to correct.
    await page.evaluate(()=>closeModal());await page.evaluate(()=>loadAnnualReport());eq([await row('04'),await row('year')],[[4,2,6],[4,6,10]],'kept');
    await arClick(page,'reviews','dntu');eq([await page.locator('#annual-list select').count(),/Did not turn up/.test(await page.textContent('#annual-list tbody'))],[0,true]);await page.evaluate(()=>closeModal());
    await arClick(page,'siting','done','04');assert(/Awaiting operation · booked as an appointment/.test(await page.textContent('#annual-list tbody')),'the same visit in the list of the sitings');
    // In every month and year the new cases are the sitings done.
    for(const m of ['01','02','03','04','05','06','07','08','09','10','11','12','year'])eq(await arCell(page,'reviews','newCase',m),await arCell(page,'siting','done',m),'N/C = sitings done, '+m);
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  const paperSeed=()=>{
    const P=(id,card,day,o)=>Object.assign({id,first_name:'Test',surname:'Paper'+id,id_card:card,locality:'Mosta',sex:'Male',date_of_birth:'1950-01-01',followup_status:'active',followup_type:'follow_up',stoma_type:'End colostomy',surgery_date:day,procedure_performed:'Hartmanns due to sigmoid cancer',stoma_care_links:{}},o);
    window.__DB.patients=[P('p1','612001M','2025-07-20'),P('p2','612002M','2015-01-01'),P('p3','612003G','2025-08-08'),P('p4','612003M',null,{stoma_type:''}),P('p5','612005M','2025-09-01'),P('p6',"612009M",'2025-07-02',{surname:"O'Paper"})];
    window.__DB.appointments=[{id:'a1',patient_id:'p5',appt_date:'2025-07-09',appt_slot:'09:00',status:'attended'},{id:'a2',patient_id:'p2',appt_date:'2025-07-14',appt_slot:'09:00',status:'attended'},{id:'a3',patient_id:'p2',appt_date:'2025-02-14',appt_slot:'09:00',status:'attended'}];
    window.__DB.siting_sessions=[{id:'t1',patient_id:'p3',id_card:'612003G',first_name:'Test',surname:'Paperp3',session_date:'2025-08-01',session_slot:'09:00',status:'done',surgery_performed:true,stoma_formed:true,surgery_date:'2025-08-08'}];
  };
  await test('annual report: a siting that is only on paper is added from the number under N/C with the ID card alone, never twice, and can be removed',async()=>{
    const {page,errors,ctx}=await arOpen(paperSeed);await arPick(page,{year:'2025'});
    const row=async m=>[await arCell(page,'reviews','newCase',m),await arCell(page,'reviews','followUp',m)],sat=async m=>Promise.all(['planned','done','formed','notFormed','outcomePending'].map(c=>arCell(page,'siting',c,m)));
    const db=()=>page.evaluate(()=>window.__DB.siting_sessions.length),last=()=>page.evaluate(()=>{const {id,created_at,updated_at,...r}=window.__DB.siting_sessions.at(-1);return r;});
    const card=async t=>{await page.fill('#ar-add-card','');await page.type('#ar-add-card',t);},add=()=>page.click('#ar-add-go'),wrong=()=>page.textContent('#ar-add-error');
    const under=()=>page.textContent('section[aria-labelledby="ar-h-reviews"]');
    assert(/The app has siting sessions from August 2025; before that, only a siting booked as a normal appointment is counted\./.test(await under())&&/To add a siting that is only on paper, click the number under New cases \(N\/C\)/.test(await under()),'the empty months are explained');
    eq(await page.$$eval('[data-annual="reviews"] td.ar-zero',c=>c.some(x=>x.dataset.col==='newCase')),false,'a 0 under N/C can be pressed');
    eq(await page.$$eval('[data-annual="reviews"] button.ar-zero',c=>[...new Set(c.map(x=>x.dataset.ar.split('|')[1]))]),['newCase'],'no other 0 can');
    // A month with none: the form is there at once, and the ID card is enough (the letter may be left out).
    await arClick(page,'reviews','newCase','06');
    eq([await page.textContent('#annual-list-title'),await page.evaluate(()=>document.activeElement.id),await page.isVisible('#ar-add-month'),await page.isVisible('#ar-add-names'),await page.isVisible('#ar-add-after')],['New cases (N/C) · June 2025','ar-add-card',false,false,false]);
    assert(/No siting of June 2025 is in the app/.test(await page.textContent('#annual-list')),'said');
    await card('612001');eq(await page.textContent('#ar-add-who'),'✓ Test Paperp1 · 612001M · stoma formed 20 Jul 2025');
    await page.keyboard.press('Enter');await until(()=>db().then(n=>n===2),6000,'added');
    eq(await last(),{id_card:'612001M',first_name:'Test',surname:'Paperp1',consultant:null,session_date:null,patient_id:'p1',status:'done',surgery_performed:true,stoma_formed:true,surgery_date:'2025-07-20',notes:'From the appointments record: siting in June 2025, day not written.'},'what is saved');
    await until(()=>page.evaluate(()=>/Added: Test Paperp1\./.test(document.getElementById('annual-list-status').textContent)),4000,'said');
    eq([await row('06'),await sat('06'),await arCell(page,'reviews','seen','06')],[[1,0],[1,1,1,0,0],1],'both tables follow');
    eq([await page.evaluate(()=>[document.activeElement.id,document.activeElement.value]),await page.textContent('#annual-list tr[data-row] td:nth-child(2)')],[['ar-add-card',''],'June 2025'],'ready for the next one');
    // The same patient again in that month.
    await card('0612001m');await add();eq([await wrong(),await db()],['This patient is already a new case in June 2025.',2]);
    // Two patients with the same number: the nurse chooses. No stoma on record: the result is asked.
    await card('612003');await page.keyboard.press('Enter');eq([await wrong(),/Which patient\?/.test(await page.textContent('#ar-add-who')),await page.isVisible('#ar-add-names')],['Choose the patient.',true,false]);
    await page.click('[data-near="612003M"]');eq([await page.inputValue('#ar-add-card'),await page.isVisible('#ar-add-after')],['612003M',true]);assert(/no stoma recorded after this siting/.test(await page.textContent('#ar-add-who')));
    await add();eq(await wrong(),'Choose what happened after the siting.');
    await page.selectOption('#ar-add-out','notFormed');await add();await until(()=>db().then(n=>n===3),6000,'added');eq([await row('06'),await sat('06')],[[2,0],[2,2,1,1,0]]);
    // One number different from a patient of the registry: offered. Not in the registry: the name is written.
    await card('612008M');eq(await page.$$eval('#ar-add-who [data-near]',b=>b.map(x=>x.textContent)),['Test Paperp1 · 612001M','Test Paperp2 · 612002M','Test Paperp4 · 612003M'],'near ones offered');
    await card('799001M');await page.keyboard.press('Tab');eq([await page.isVisible('#ar-add-names'),await page.isVisible('#ar-add-after')],[true,true]);await add();eq(await wrong(),'Write the name and surname.');
    await page.type('#ar-add-first','test');await page.type('#ar-add-last','unlisted');await page.selectOption('#ar-add-out','waiting');await add();assert(/Write the day of the siting too/.test(await wrong()),'a patient still waiting needs the day');
    await page.fill('#ar-add-day','31');await add();eq(await wrong(),'That day is not right.');await page.fill('#ar-add-day','5');
    // Not saved: said, and what was written stays.
    await page.evaluate(()=>{window.__FAIL={siting_sessions:1};});await add();await until(()=>wrong().then(t=>/Not added: Simulated network failure/.test(t)),6000,'failure said');eq([await page.inputValue('#ar-add-last'),await db()],['Unlisted',3]);
    await add();await until(()=>db().then(n=>n===4),6000,'added');const l=await last();eq([l.id_card,l.first_name,l.surname,l.patient_id,l.session_date,l.status,l.notes],['799001M','Test','Unlisted',null,'2025-06-05','seen','From the appointments record.']);
    eq([await row('06'),await sat('06')],[[3,0],[3,3,1,1,1]]);eq(await page.$$eval('#annual-list tr[data-row] td:nth-child(2)',c=>c.map(x=>x.textContent)),['05 Jun 2025','June 2025','June 2025']);
    // The page reads the records again while the nurse is writing: nothing is lost, and the caret stays.
    await card('6120');await page.evaluate(()=>{const e=document.getElementById('ar-add-card');e.setSelectionRange(2,2);window.__form=document.getElementById('ar-add');return loadAnnualReport();});
    eq(await page.evaluate(()=>{const e=document.activeElement;return [e.id,e.value,e.selectionStart,document.getElementById('ar-add')===window.__form];}),['ar-add-card','6120',2,true]);
    // Printed like the paper record, with the month when the day is not known.
    const [pop]=await Promise.all([ctx.waitForEvent('page'),page.click('#ar-list-print')]);await pop.waitForLoadState('load');
    eq(await pop.$$eval('tbody tr',r=>r.map(x=>[...x.children].slice(3).map(c=>c.textContent).join(' '))),['799001M 05 Jun 2025 N/C','612001M June 2025 N/C','612003M June 2025 N/C']);await pop.close();
    // Removed: only after Yes, and only what was added here can be.
    const drop=async yes=>{page.once('dialog',d=>yes?d.accept():d.dismiss());await page.click('#annual-list tr[data-row]:nth-child(3) [data-drop]');};
    await drop(false);eq(await db(),4,'kept');await drop(true);await until(()=>db().then(n=>n===3),6000,'removed');await until(()=>row('06').then(r=>r[0]===2),4000,'the table follows');
    await page.evaluate(()=>closeModal());await arClick(page,'reviews','newCase','08');eq([await page.locator('#annual-list tr[data-row]').count(),await page.locator('[data-drop]').count(),await page.isVisible('#ar-add')],[1,0,false],'a siting booked in the app has no Remove here');
    // The other patient with that number is not the one already in the list.
    await page.click('#ar-add-open');await card('612003G');await add();eq(await wrong(),'This patient is already a new case in August 2025.');
    await card('612003M');await page.selectOption('#ar-add-out','none');await add();await until(()=>row('08').then(r=>r[0]===2),6000,'another patient');eq(await sat('08'),[2,2,1,1,0]);
    // A visit already in the list as a follow-up that was the siting; one found by itself is not added again.
    await page.evaluate(()=>closeModal());eq(await row('07'),[1,1]);await arClick(page,'reviews','newCase','07');assert(/Seen before the stoma was formed/.test(await page.textContent('#annual-list')));
    await page.click('#ar-add-open');eq(await page.evaluate(()=>document.activeElement.id),'ar-add-card');
    await card('612005M');await add();eq(await wrong(),'This patient is already a new case in July 2025.');
    await card('612002M');assert(/Seen on 14 Jul 2025 as a follow-up/.test(await page.textContent('#ar-add-who')));await page.click('[data-was]');await until(()=>row('07').then(r=>r[0]===2&&r[1]===0),6000,'that visit is the new case');
    eq([await db(),await page.evaluate(()=>window.__DB.patients.find(p=>p.id==='p2').stoma_care_links.visit_kinds.a2.kind)],[4,'new_case']);await page.evaluate(()=>closeModal());
    // From the total the month is asked; a name with an apostrophe is not a trap.
    await page.click('[data-annual="reviews"] td[data-month="year"][data-col="newCase"] button');await page.waitForSelector('#annual-list');await page.click('#ar-add-open');
    await card('612009M');await add();eq(await wrong(),'Choose the month.');eq(await page.$$eval('#ar-add-month option',o=>[o.length,o[1].textContent,o[12].textContent]),[13,'January 2025','December 2025']);
    await page.selectOption('#ar-add-month','2025-05');assert(/Test O'Paper · 612009M · stoma formed 02 Jul 2025/.test(await page.textContent('#ar-add-who')));await add();await until(()=>row('05').then(r=>r[0]===1),6000,'added in May');
    eq(await page.inputValue('#ar-add-month'),'2025-05','the month stays for the next one');
    // The patient's profile: a siting without its day says so, and never hides one with a day.
    eq(await page.evaluate(async()=>{window.__DB.siting_sessions.push({id:'zz',patient_id:'p1',id_card:'612001M',session_date:'2025-06-20',status:'done'});return (await fetchPatientSiting('p1','612001M')).id;}),'zz');
    await page.evaluate(()=>closeModal());await page.evaluate(()=>openPatientSitingSessions('p6','612009M','x'));await until(()=>page.evaluate(()=>/May 2025/.test((document.getElementById('patient-siting-body')||{}).textContent||'')),6000,'the month in the siting history');
    // With a filter on, nothing is added: the patient might not be in the list.
    await page.evaluate(()=>closeModal());await arPick(page,{sex:'Female'});eq([await page.locator('[data-annual="reviews"] button.ar-zero').count(),/To add a siting/.test(await under())],[0,false]);
    eq([await page.evaluate(()=>window.__refused),arErrors(errors).filter(e=>!/Simulated/.test(e))],[[],[]],'every column is in the table; no page errors');await ctx.close();
  });

  await test('annual report print: one table with its own settings, remembered, and the whole report',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);await ctx.addInitScript(()=>{window.print=()=>{window.__printed=true;};});
    await arPick(page,{year:'2025'});
    eq(await page.$$eval('#annual-body .ar-print',b=>b.map(x=>x.dataset.print)),['stomas','sex','age','reason','reviews','siting'],'each table has its own');
    await page.click('.ar-print[data-print="stomas"]');await page.waitForSelector('#annual-print');
    await page.check('input[name="ar-paper"][value="landscape"]');await page.check('input[name="ar-size"][value="large"]');
    await page.uncheck('input[name="ar-cat"][value="Urostomy"]');await page.check('#ar-skip');await page.uncheck('#ar-note');
    let [pop]=await Promise.all([ctx.waitForEvent('page'),page.click('#ar-print-go')]);await pop.waitForLoadState('load');
    eq(await pop.$$eval('table',t=>t.length),1,'that table alone');const txt=await pop.textContent('body');
    assert(!/Urostomy/.test(txt)&&!/refashioning/.test(txt)&&!/February/.test(txt)&&/January/.test(txt),'column, explanation and empty months left out');
    assert(/A4 landscape/.test(await pop.content()),'landscape');await pop.close();
    await page.click('.ar-print[data-print="stomas"]');
    eq(await page.evaluate(()=>[document.querySelector('input[name="ar-size"]:checked').value,document.getElementById('ar-skip').checked,document.querySelector('input[name="ar-cat"][value="Urostomy"]').checked]),['large',true,false],'remembered');
    await page.$$eval('input[name="ar-cat"]',b=>b.forEach(x=>{x.checked=false;}));await page.click('#ar-print-go');
    assert(/at least one column/.test(await page.textContent('#ar-print-error')),'nothing ticked is said');await page.evaluate(()=>closeModal());
    await page.click('.ar-print[data-print="sex"]');eq(await page.inputValue('input[name="ar-size"]:checked'),'normal','another table has its own settings');await page.evaluate(()=>closeModal());
    [pop]=await Promise.all([ctx.waitForEvent('page'),page.click('#annual-actions button:has-text("Print / PDF")')]);await pop.waitForLoadState('load');
    eq(await pop.$$eval('table',t=>t.length),6,'the whole report');assert(/Urostomy/.test(await pop.textContent('body')),'table settings do not change it');
    eq(await pop.$$eval('button',b=>b.length),0,'numbers only');await pop.close();
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report filters: sex, age, stoma type and reason narrow every table, box, list and print; Clear shows all',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);await arPick(page,{year:'2025'});
    await arPick(page,{sex:'Female'});
    eq([await arCell(page,'stomas','total'),await arCell(page,'stomas','revTotal'),await arCell(page,'reviews','total'),await arCell(page,'siting','planned'),await arCell(page,'sex','Male')],[3,1,1,0,0],'women');
    assert(/Only: Female/.test(await page.textContent('.annual-head')),'said in the heading');assert(/Stomas formed\s*3/.test(await page.textContent('.annual-top')),'boxes');
    await arClick(page,'stomas','total');eq((await arNames(page)).length,3,'the list');assert(/Only: Female/.test(await page.textContent('#annual-list')));await page.evaluate(()=>closeModal());
    await arPick(page,{age:'Under 40'});eq([await arCell(page,'stomas','total'),await arCell(page,'reviews','total')],[1,1],'and under 40');
    await arPick(page,{sex:'',age:'',type:'Ileostomy',reason:'Cancer / tumour'});
    eq([await arCell(page,'stomas','total'),await arCell(page,'reviews','total'),await arCell(page,'siting','planned')],[1,2,1],'an ileostomy for cancer, with the reviews and sitings of those patients; the siting is a new case seen');
    assert(/only the patients who have such a stoma/.test(await page.textContent('#annual-body')),'explained');
    await page.click('#annual-clear');await until(()=>arCell(page,'stomas','total').then(v=>v===4),4000,'everybody again');eq(await page.isVisible('#annual-clear'),false);
    // The parts always add up to the whole.
    for(const [k,vals] of [['sex',['Female','Male','Not recorded']],['age',['Under 40','40–54','55–64','65–74','75–84','85 and over','Not recorded']]]){
      const all=await arCell(page,'reviews','total'),sit=await arCell(page,'siting','planned'),st=await arCell(page,'stomas','total');let a=0,b=0,c=0;
      for(const v of vals){await arPick(page,{[k]:v});a+=await arCell(page,'reviews','total');b+=await arCell(page,'siting','planned');c+=await arCell(page,'stomas','total');}
      eq([a,b,c],[all,sit,st],k+' parts add up');await arPick(page,{[k]:''});}
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report charts: the graph buttons beside each table, the same numbers, a click opens the patients, and it prints',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed,{downloads:true});await ctx.addInitScript(()=>{window.print=()=>{};});await arPick(page,{year:'2025'});
    eq(await page.$$eval('#annual-body [data-kind]',b=>b.map(x=>x.dataset.kind)),['stomas|columns','stomas|lines','sex|bars','sex|pie','age|bars','age|pie','reason|bars','reason|pie','reviews|columns','reviews|lines','siting|columns','siting|lines']);
    eq(await page.$$eval('.ar-chart svg',b=>b.length),0,'closed until asked');
    const parts=id=>page.$$eval(`.ar-chart[data-of="${id}"] [data-tip]`,g=>g.map(x=>x.dataset.tip));
    await page.click('[data-kind="stomas|columns"]');
    eq(await parts('stomas'),['January 2025: 1 Ileostomy','March 2025: 1 Colostomy','May 2025: 1 Colostomy','December 2025: 1 Urostomy','October 2025: 1 Colostomy'],'columns: stomas, then reversals');
    await page.click('[data-kind="stomas|lines"]');eq((await parts('stomas')).length,5,'the same numbers as lines');
    await page.hover('.ar-chart[data-of="stomas"] [data-tip^="March"]');eq(await page.textContent('#ar-tip'),'March 2025: 1 Colostomy','the words beside the pointer');
    await page.click('.ar-chart[data-of="stomas"] [data-tip^="March"]');await page.waitForSelector('#annual-list');eq(await arNames(page),['Test Reportr2']);await page.evaluate(()=>closeModal());await page.waitForTimeout(500);
    for(const id of ['sex|bars','age|bars','reason|bars','reviews|columns','siting|columns'].map(k=>k.split('|')[0])){await page.click(`[data-kind^="${id}|"]`);assert((await parts(id)).length>0,id+' drawn');}
    eq((await parts('sex')),['Female: 3 (75%)','Male: 1 (25%)']);await page.click('[data-kind="sex|pie"]');eq(await parts('sex'),['Female: 3 (75%)','Male: 1 (25%)'],'the same as a pie');
    // The chart follows the period and the filters, and stays open.
    await arPick(page,{sex:'Female'});eq(await parts('sex'),['Female: 3 (100%)']);await arPick(page,{sex:''});
    await page.click('[data-kind="age|bars"]');eq(await page.isVisible('.ar-chart[data-of="age"]'),false,'the same button closes it');
    await page.click('.ar-print[data-print="sex"]');eq(await page.isChecked('#ar-with-chart'),true,'an open chart is printed');
    let [pop]=await Promise.all([ctx.waitForEvent('page'),page.click('#ar-print-go')]);await pop.waitForLoadState('load');eq(await pop.$$eval('svg',x=>x.length),1);await pop.close();
    await page.focus('.ar-chart[data-of="sex"] g[data-ar]');await page.keyboard.press('Enter');await page.waitForSelector('#annual-list');eq((await arNames(page)).length,3,'with the keyboard too');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report Save: a table or graph on its own, or kept in My annual report and taken as one Word file or print; numbers only',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed,{downloads:true});await ctx.addInitScript(()=>{window.print=()=>{};});await page.evaluate(()=>{window.__MISSING={annual_report_saved:true};});await ctx.addInitScript(()=>{window.__MISSING={annual_report_saved:true};});await arPick(page,{year:'2025'});
    const unzip=b=>{const out={};let i=0;while(b.readUInt32LE(i)===0x04034b50){const n=b.readUInt32LE(i+18),l=b.readUInt16LE(i+26),name=b.slice(i+30,i+30+l).toString();out[name]=b.slice(i+30+l,i+30+l+n);i+=30+l+n;}return out;};
    const word=async sel=>{const [d]=await Promise.all([page.waitForEvent('download'),page.click(sel)]);const b=fs.readFileSync(await d.path());if(SHOTS)fs.writeFileSync(path.join(SHOTS,d.suggestedFilename()),b);return {name:d.suggestedFilename(),z:unzip(b)};};
    const keep=async(id,...what)=>{await page.click(`[data-save="${id}"]`);await page.waitForSelector('#annual-save');for(const w of ['table','columns','lines','bars','pie'])if(await page.$(`#annual-save input[value="${w}"]`))await page.setChecked(`#annual-save input[value="${w}"]`,what.includes(w));};
    // One section, straight to a file.
    await keep('reason','bars');let f=await word('#ar-save-word');eq(f.name,'reason-for-stoma-formation-january-to-december-2025.docx');
    assert(!/<w:tbl>/.test(f.z['word/document.xml'])&&f.z['word/media/chart1.png'].slice(1,4).toString()==='PNG','the graph alone');
    // Nothing ticked is said, not saved.
    await page.waitForFunction(()=>!document.getElementById('mo').classList.contains('open'));await keep('sex');await page.click('#ar-save-go');assert(/Tick the table/.test(await page.textContent('#ar-save-error')));await page.evaluate(()=>closeModal());
    const put=async()=>{await page.click('#ar-save-go');await page.waitForFunction(()=>!document.getElementById('mo').classList.contains('open'));};
    await keep('stomas','table','columns');await put();await keep('sex','pie');await put();await keep('sex','pie');await put();
    await arPick(page,{sex:'Female'});await keep('reviews','table');await put();
    eq((await page.textContent('#annual-saved')).trim(),'📁 My annual report (3)','the same section again takes the place of the old one');
    await page.reload();await page.waitForFunction(()=>/\(3\)/.test(document.getElementById('annual-saved').textContent));
    await page.click('#annual-saved');await page.waitForSelector('.ar-mine');assert(/Kept on this computer only/.test(await page.textContent('#annual-mine')));const names=()=>page.$$eval('.ar-mine strong',b=>b.map(x=>x.textContent));eq(await names(),['Stomas formed by type and reversals','Stomas formed by sex','Outpatient reviews']);
    assert(/Only: Female/.test(await page.textContent('.ar-mine li:nth-child(3)')),'says which filter it had');
    await page.click('[data-mine="up|1"]');await until(()=>names().then(n=>n[0]==='Stomas formed by sex'),4000,'put in order');
    const [pop]=await Promise.all([ctx.waitForEvent('page'),page.click('[data-mine^="print"]')]);await pop.waitForLoadState('load');eq([await pop.$$eval('section',x=>x.length),await pop.$$eval('svg',x=>x.length),await pop.$$eval('table',x=>x.length)],[3,2,2]);await pop.close();
    f=await word('[data-mine^="word"]');eq(f.name,'stoma-care-annual-report.docx');const doc=f.z['word/document.xml'].toString();
    eq([(doc.match(/<w:tbl>/g)||[]).length,(doc.match(/<w:drawing>/g)||[]).length,Object.keys(f.z).filter(n=>/media/.test(n)).length],[2,2,2]);
    eq(await page.evaluate(d=>new DOMParser().parseFromString(d,'application/xml').querySelectorAll('parsererror').length,doc),0,'a well made file');
    const kept=await page.evaluate(()=>Object.entries(localStorage).filter(e=>/annual-report-saved/.test(e[0])).map(e=>e[1]).join());
    assert(kept.length>100&&!/Reportr|70\dM|r\d\b.*Reportr/.test(kept+doc),'no patient in what is kept or in the file');
    await page.waitForFunction(()=>!document.getElementById('mo').classList.contains('open'));await page.click('#annual-saved');await page.click('[data-mine="remove|0"]');await until(()=>names().then(n=>n.length===2),4000,'removed');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('My annual report follows the login: kept in the table for that nurse only, what was in the browser moves up, a failure is said and loses nothing',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);await arPick(page,{year:'2025'});
    const rows=()=>page.evaluate(()=>(window.__DB.annual_report_saved||[]).map(r=>r.section.title+'|'+(r.owner===window.__AUTH.user.id)));
    const names=()=>page.$$eval('.ar-mine strong',b=>b.map(x=>x.textContent)),shut=()=>page.waitForFunction(()=>!document.getElementById('mo').classList.contains('open'));
    const put=async id=>{await page.click(`[data-save="${id}"]`);await page.click('#ar-save-go');};
    await page.evaluate(()=>{window.__DB.annual_report_saved=[{id:'x9',owner:'someone-else',key:'k',position:1,section:{title:'A colleague',svgs:[],notes:[]}}];});
    await put('stomas');await shut();await put('sex');await shut();await put('sex');await shut();
    eq(await rows(),['A colleague|false','Stomas formed by type and reversals|true','Stomas formed by sex|true'],'one row each');eq(await page.evaluate(()=>Object.keys(localStorage).filter(k=>/annual-report-saved/.test(k)).length),0,'nothing in the browser');
    eq(await page.textContent('#annual-saved'),'📁 My annual report (2)');
    await page.click('#annual-saved');await page.waitForSelector('.ar-mine');eq(await names(),['Stomas formed by type and reversals','Stomas formed by sex'],'not the colleague’s');assert(!/this computer only/.test(await page.textContent('#annual-mine')));
    await page.click('[data-mine="up|1"]');await until(()=>names().then(n=>n[0]==='Stomas formed by sex'),4000,'moved up');
    await page.evaluate(()=>{window.__FAIL={annual_report_saved:1};});await page.click('[data-mine="remove|0"]');await page.waitForSelector('#ar-mine-error:not([hidden])');assert(/Not removed/.test(await page.textContent('#ar-mine-error')));eq((await names()).length,2);
    await page.click('[data-mine="remove|0"]');await until(()=>names().then(n=>n.length===1),4000,'removed');eq((await rows()).length,2,'only that one');await page.evaluate(()=>closeModal());await shut();
    await page.evaluate(()=>{window.__FAIL={annual_report_saved:9};});await put('age');await page.waitForSelector('#ar-save-error:not([hidden])');assert(/Not saved: the connection/.test(await page.textContent('#ar-save-error')));
    await page.evaluate(()=>{window.__FAIL={};});await page.click('#ar-save-go');await shut();eq((await rows()).length,3,'saved the second time');
    // Saved in this browser before the table was there.
    await page.evaluate(()=>{localStorage.setItem('annual-report-saved:'+window.__AUTH.user.id,JSON.stringify([{key:'old',title:'From before',when:'2024',what:'Table',saved:'2026-12-28',html:'',svgs:[],notes:[]}]));});
    await page.click('#annual-saved');await until(()=>names().then(n=>n.length===3&&n[2]==='From before'),4000,'moved up');eq(await page.evaluate(()=>localStorage.getItem('annual-report-saved:'+window.__AUTH.user.id)),null);
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report: a caecostomy, a jejunostomy and a mucous fistula are types of their own, not "Other / not recorded"',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed);await arPick(page,{year:'2025'});const heads=()=>page.$$eval('[data-annual="stomas"] thead th',b=>b.map(x=>x.textContent.trim()));
    assert(!(await heads()).includes('Caecostomy'),'no empty column');const all=await arCell(page,'stomas','total');
    await page.evaluate(()=>{const P=(id,t,o)=>({id,first_name:'Test',surname:'Rare'+id,id_card:'90'+id+'M',sex:'Male',date_of_birth:'1960-01-01',followup_status:'active',stoma_type:t,surgery_date:'2025-03-05',procedure_performed:'Formation',stoma_care_links:{},...o});
      window.__DB.patients.push(P('1','Caecostomy'),P('2','Jejunostomy',{reversal_date:'2025-06-10'}),P('3','Mucus Fistula'),P('4',''));return loadAnnualReport();});
    await until(()=>arCell(page,'stomas','total').then(v=>v===all+4),6000,'counted');
    eq([await arCell(page,'stomas','Caecostomy'),await arCell(page,'stomas','Jejunostomy'),await arCell(page,'stomas','Mucus fistula'),await arCell(page,'stomas','Other'),await arCell(page,'stomas','revJejunostomy')],[1,1,1,1,1]);
    assert(/1 caecostomy/.test(await page.textContent('.annual-top')),'in the box');
    await arClick(page,'stomas','Caecostomy');eq(await arNames(page),['Test Rare1']);assert(/^Caecostomies formed/.test(await page.textContent('#annual-list h2')));await page.evaluate(()=>closeModal());
    await arPick(page,{type:'Caecostomy'});eq(await arCell(page,'stomas','total'),1,'a filter too');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  /* Annual Report: the Power BI file. Everything the app keeps, on a few made-up people; whatever says SECRET must not be in it. */
  const biSeed=()=>{
    const J=JSON.stringify,D=window.__DB,P=(id,o)=>({id,first_name:'Test',surname:'Power'+id,id_card:'88'+id.slice(1).padStart(3,'0')+'M',sex:'Male',date_of_birth:'1950-06-15',locality:'Mosta',consultant:'Mr Test A',followup_status:'active',followup_type:'follow_up',
      followup_owner:'Jason',stoma_care_links:{},created_at:'2025-02-01T09:00:00Z',phone_number:'99000111',address:'1, SECRET Street',...o});
    D.patients=[
      // Registered at 23:30 UTC, which is the next day in Malta. The operation was typed with the name and the ID card.
      P('b1',{surname:'Għawdxi',created_at:'2025-01-20T23:30:00Z',stoma_type:'Loop Ileostomy',stoma_location:'RIF',surgery_date:'2025-02-10',discharge_date:'2025-02-17',reversal_date:'2025-08-10',procedure_performed:'Anterior resection of test GHAWDXI (88001 M) due to rectal cancer',
        community_care:'yes',community_care_date:'2025-02-17',comcare_plan_sent_date:'2025-02-18',schedule_five_permit:'signed',schedule_five_left_date:'2025-02-12',schedule_five_signed_date:'2025-02-14',discharge_letter:'done',discharge_letter_done_date:'2025-02-16',
        rod_removal_date:'2025-02-15',rod_removed_date:'2025-02-16',rod_stoma_uid:'base',extra_statuses:J(['discharged_gozo']),
        complications:J([{id:'c1',text:'Mucocutaneous separation',stoma_uid:'base',date:'2025-02-14',status:'resolved',resolved_date:'2025-03-06',source:'Encounter'},{id:'c2',text:'Parastomal hernia',date:'2025-05-06',status:'open',source:'Follow-up visit'}]),
        support_referrals:J([{profession:'Dietitian',referred_on:'2025-02-13',referred_by:'Test Nurse One',seen:true,seen_on:'2025-02-15'},{profession:'Psychologist',referred_on:'2025-05-06',seen:false}]),
        treatment:J({items:[{key:'insulin',on:true,details:'SECRET 8 units'},{key:'steroid',on:false,details:'stopped'}],other:'SECRET treatment',updated_at:'2025-05-06T10:00:00Z'})}),
      // Refashioned; the birthday is the day after the first operation.
      P('b2',{sex:'Female',date_of_birth:'1990-03-02',stoma_type:'End colostomy',stoma_location:'LIF',surgery_date:'2025-03-01',procedure_performed:'Hartmanns procedure for perforated diverticulitis',followup_type:'tele',followup_due_month:3,followup_year:2027,
        extra_refashionings:J([{uid:'rf',target_uid:'base',type:'End colostomy',location:'LIF',formed_date:'2025-06-01',consultant:'Ms Test B'}]),is_inpatient:true,inpatient_ward:'SW 2',inpatient_since:'2025-06-01',flange_due:'2025-06-10'}),
      P('b3',{patient_kind:'fistula',surname:'Onlybagging',stoma_type:'Ileostomy',surgery_date:'2025-02-10'}),
      P('b4',{surname:'Għawdxi',id_card:'088001M',archived:true}),   // the double record of b1
      P('b5',{stoma_type:'Ileal conduit',surgery_date:'1995-04-04',followup_status:'deceased',followup_status_effective_date:'2025-09-09',operated_abroad:true,operated_abroad_hospital:'Test Hospital',operated_abroad_country:'Italy',consultant:null}),
      P('b6',{stoma_type:'Loop colostomy',surgery_date:'2024-01-10',reversal_date:'2024-06-10',reversed_deceased_date:'2025-06-14',followup_status:'reversed'}),   // died the day before the birthday
      P('b7',{stoma_type:'',surgery_date:null,upcoming_surgery_date:'2027-01-20',locality:null,consultant:null,sex:null,date_of_birth:null,followup_status:'paused',followup_status_effective_date:'2025-10-01'})];
    const A=(id,pid,d,status,o)=>({id,patient_id:pid,appt_date:d,appt_slot:'09:30:00',status,assigned_to:'s1',...o});
    D.appointments=[
      A('a1','b1','2025-05-06','attended',{followup_action:'review-month',followup_due_month:8,followup_year:2025,stoma_appliances:J([{uid:'base',stoma_type:'Loop Ileostomy',appliances:['Test Bag 60mm'],accessories:['Test Paste']}]),
        stoma_assessment:J({current:[{uid:'base',type:'Loop Ileostomy',colour:'Healthy pink',output:['Liquid stools'],skin:{status:'Not healthy',problems:['Irritation']},notes:'SECRET visit note'}],versions:[]})}),
      A('a2','b4','2025-05-20','did_not_attend',{assigned_to:null,rescheduled_at:'2025-05-12T22:30:00Z'}),
      A('a3','b1','2025-06-03','cancelled',{cancellation_source:'patient',cancellation_reason:'transport',cancellation_date:'2025-06-02',cancellation_note:'SECRET cancel note'}),
      A('a4','b2','2025-07-01','attended',{community_followup:true,assigned_to:null,bank_staff_id:'bs1',comcare_email_sent_date:'2025-06-25',comcare_feedback_date:'2025-06-30',comcare_feedback:'SECRET feedback'}),
      A('a5','b3','2025-02-20','attended'),A('a6','b2','2026-12-29','booked')];
    const worn=(on,appliances,accessories,o)=>({stoma_uid:'base',stoma_type:'Loop Ileostomy',appliances,accessories,changed_on:on,ward:'SW 2',changed_by:'Test Nurse One',...o});
    D.clinical_records=[
      {id:'e1',patient_id:'b1',kind:'episode',title:'Inpatient visit',detail:'Ward SW 2, Bed 4',status:'Discharged',record_date:'2025-02-09',discharge_date:'2025-02-17',is_current:false,notes:'SECRET episode note',
        appliances:J([worn('2025-02-10',['Test Flange 57mm','Test Bag 57mm'],[],{flange_due:'2025-02-13'}),worn('2025-02-13',['Test Flange 57mm','Test Bag 57mm'],['Test Belt','Test Paste'])])},
      {id:'e2',patient_id:'b2',kind:'episode',title:'Inpatient visit',detail:'Ward SW 2, Bed 5',status:'Admitted',record_date:'2025-06-01',is_current:true,appliances:'[]'},
      {id:'k1',patient_id:'b2',kind:'appliance',title:'Correspondence',record_date:'2025-08-01',appliances:J([{stoma_uid:'rf',stoma_type:'End colostomy',appliances:['Test Closed Bag'],accessories:[],changed_on:'2025-08-01',communication_id:'m1'}])}];
    const E=(id,pid,on,o)=>({id,patient_id:pid,encounter_date:on,created_by_name:'Test Nurse One',created_at:on+'T09:00:00Z',assessment:null,...o});
    D.encounters=[
      E('n1','b1','2025-02-12',{episode_id:'e1',nursing_report:'SECRET report',assessment:{versions:[{version:1,snapshot:{stomas:[]}},{version:2,snapshot:{stomas:[{uid:'base',type:'Loop Ileostomy',colour:'Dusky',output:['Bilious effluent','Flatus present'],skin:{status:'Healthy',problems:[]},
        rod:{status:'In place',due:'2025-02-15'},notes:'SECRET stoma note'}],infection:{status:'Infection',organism:'MRSA'},teaching_plan:{items:[{key:'Able to remove old bag',level:'Independent',done:true},{key:'Able to clean stoma',level:'With help'}]},next_review:{plan:'tomorrow',due:'2025-02-13'}}}]}}),
      E('n2','b1','2025-02-14',{episode_id:'e1',nursing_report:'Schedule 5 permit — Signed'}),   // written by the app, not a review
      E('n3','b2','2025-06-03',{episode_id:'e2',nursing_report:'SECRET older review'}),E('n4','b3','2025-02-20',{nursing_report:'Bagging advice'})];
    const T=(id,d,slot,o)=>({id,patient_id:null,id_card:'99991M',first_name:'Test',surname:'Onlysited',session_date:d,session_slot:slot,...o});
    const survey=o=>({items:Array.from({length:10},(_,i)=>({n:i+1,status:i===5?'unmet':i===9?'noted':'met',sites:i===8?['LIF','RIF']:[],note:'SECRET survey note'})),other:'SECRET other issue',...o});
    D.siting_sessions=[
      T('t1','2025-02-05','10:00:00',{patient_id:'b1',id_card:'88001M',surname:'Għawdxi',nurse_id:'s2',consultant:'Mr Test A',status:'done',siting_for:'Ileostomy',proposed_operation:'Anterior resection for Ghawdxi',surgery_performed:true,stoma_formed:true,surgery_date:'2025-02-10',notes:'SECRET siting note'}),
      T('t2','2025-03-10','11:00',{status:'cancelled',cancellation_reason:'patient',cancellation_note:'SECRET',cancelled_at:'2025-03-08T23:30:00Z'}),
      // The survey as it was kept before its column existed, signed with the patient's own name by mistake.
      T('t3','2025-03-17','11:00',{id_card:'99991 M',status:'seen',notes:'[[CHECKLIST]]'+J(survey({items:[{n:1,status:'met'},{n:2,status:'met'},{n:8,status:'met'}].concat(Array(4).fill({})).concat({n:8,site:'RIF',status:'met'}),stoma_types:undefined,stoma_type:'colostomy',stoma_marks:undefined,stoma_mark:{x:.4,y:.6},signed_name:'test onlysited',signed_date:'2025-03-18'}))}),
      T('t4','2025-04-07','09:00',{id_card:'99992M',surname:'Nostoma',status:'done',surgery_performed:true,stoma_formed:false}),
      // The same day entered twice: the survey is on the second entry.
      T('t5','2025-02-05','10:30',{patient_id:'b1',id_card:'88001M',surname:'Għawdxi',status:'seen',checklist:survey({stoma_types:['colostomy','ileostomy'],stoma_marks:[{x:.4,y:.6},{x:.6,y:.6}],signed_name:'Test Nurse Two',signed_date:'2025-02-04'})})];
    D.operations_no_stoma=[{id:'o1',siting_session_id:'t4',id_card:'99992M',first_name:'Test',surname:'Nostoma',surgery_date:'2025-04-09',operation:'Anterior resection for Nostoma',findings:'Primary anastomosis',notes:'SECRET operation note'}];
    const N=(id,pid,on,o)=>({id,patient_id:pid,episode_id:'e1',kind:'not_seen',note_date:on,note_to:null,category:'Declined',body:'',created_by_name:'Test Nurse Two',created_at:on+'T10:00:00Z',...o});
    D.encounter_notes=[N('w1','b1','2025-02-15',{note_to:'2025-02-16',category:'In theatre',body:'SECRET reason'}),N('w2','b2','2025-06-04'),N('w3','b2','2025-06-04',{kind:'entered_in_error',corrects_id:'w2',category:'',body:'SECRET mistake'}),
      N('w4','b1','2025-02-20',{kind:'addendum',category:'Lab result',body:'SECRET addendum'}),N('w5','b3','2025-02-21')];
    const C=(id,pid,on,o)=>({id,patient_id:pid,kind:'community',service:'CommCare',communication_date:on,method:'Telephone',direction:'Incoming',status:'Recorded',subject:'SECRET subject',notes:'SECRET contact note',...o});
    D.patient_communications=[
      C('m1','b2','2025-08-01',{communication_time:'10:15:00',method:'Email',status:'Completed',resolved_at:'2025-08-03T22:30:00Z',followup_date:'2025-08-08',contact_name:'SECRET contact'}),
      C('m2','b2','2025-08-02',{parent_id:'m1',direction:'Outgoing'}),C('m3','b1','2025-04-01',{kind:'patient',service:'Ghawdxi daughter'}),C('m4','b3','2025-04-01',{kind:'patient'})];
    // The reason of an operation of another year than the one on the page.
    D.patient_history_entries=[{id:'h1',patient_id:'b6',category:'consult',entry_date:'2024-01-10',title:'Loop colostomy',result:'§ Indications\nPerforated diverticulitis\n§ Operation findings\nSECRET pasted words'}];
  };
  // The parts of a Word or an Excel file by the list at its end, each one whole (its size and its checksum).
  const arUnzip=b=>{
    const out={};let at=b.readUInt32LE(b.length-6);
    for(let n=b.readUInt16LE(b.length-12);n>0;n--){
      const l=b.readUInt16LE(at+28),name=b.toString('utf8',at+46,at+46+l),from=b.readUInt32LE(at+42),start=from+30+b.readUInt16LE(from+26)+b.readUInt16LE(from+28),raw=b.slice(start,start+b.readUInt32LE(at+20));
      out[name]=b.readUInt16LE(at+10)===8?zlib.inflateRawSync(raw):raw;eq([out[name].length,zlib.crc32(out[name])],[b.readUInt32LE(at+24),b.readUInt32LE(at+16)],name+' is whole');
      at+=46+l+b.readUInt16LE(at+30)+b.readUInt16LE(at+32);
    }
    return out;
  };
  // Every line of every sheet as {column: value}, a day as YYYY-MM-DD.
  const arExcel=b=>{
    const z=arUnzip(b),text=n=>z[n].toString(),sheets={},words=[...text('xl/sharedStrings.xml').matchAll(/<si><t>([^<]*)<\/t><\/si>/g)].map(m=>m[1].replace(/&(lt|gt|quot|#39|apos|amp);/g,(e,n)=>({lt:'<',gt:'>',quot:'"',amp:'&'})[n]||"'"));
    for(const [,name,i] of text('xl/workbook.xml').matchAll(/<sheet name="([^"]+)" sheetId="(\d+)"/g)){
      const xml=text(`xl/worksheets/sheet${i}.xml`),lines=[...xml.matchAll(/<row [^>]*>(.*?)<\/row>/gs)].map(r=>Object.fromEntries([...r[1].matchAll(/<c r="([A-Z]+)\d+"([^>]*)><v>([^<]*)<\/v>/g)]
        .map(([,c,a,v])=>[c,/t="s"/.test(a)?words[+v]:/s="1"/.test(a)?new Date(Date.UTC(1899,11,30)+v*864e5).toISOString().slice(0,10):+v])));
      const head=lines.shift();sheets[name]={cols:Object.values(head),rows:lines.map(l=>Object.fromEntries(Object.entries(l).map(([c,v])=>[head[c],v]))),size:/<dimension ref="([^"]+)"/.exec(xml)[1],end:Object.keys(head).pop()+(lines.length+1)};
    }
    return {sheets,words:words.join('\n'),all:Object.values(z).map(String).join('\n')};
  };
  const arBi=async(page,f=page,names=false)=>{
    await f.locator('#annual-powerbi').click();await f.locator('#annual-bi').waitFor();if(names)await f.locator('#ar-bi-names').check();
    const [d]=await Promise.all([page.waitForEvent('download'),f.locator('#ar-bi-go').click()]);const b=fs.readFileSync(await d.path());if(SHOTS)fs.writeFileSync(path.join(SHOTS,(names?'names-':'')+d.suggestedFilename()),b);
    return {name:d.suggestedFilename(),...arExcel(b)};
  };
  await test('annual report Power BI: one Excel file with a table for each kind of record of every patient, each line with its real dates',async()=>{
    const {page,errors,ctx}=await arOpen(biSeed,{downloads:true});const f=await arBi(page),S=f.sheets;eq(f.name,'stoma-care-power-bi.xlsx');
    eq(Object.keys(S),['Patients','Surgery','Appointments','Appliances','Sitings','Admissions','Stoma reviews','Not seen on the ward','Complications','Treatment','Referrals','Correspondence','Annual Report']);
    for(const [n,s] of Object.entries(S)){eq(s.size,'A1:'+s.end,n+': Power BI reads no further than the size written in the file');eq(new Set(s.cols).size,s.cols.length,n+': no column twice');eq(s.cols[0],'Patient',n+' is joined by the patient');}
    const lines=(sheet,...cols)=>{cols.forEach(c=>assert(S[sheet].cols.includes(c),sheet+' has no column '+c));return S[sheet].rows.map(r=>cols.map(c=>r[c]??'').join(' | ')).sort();};
    eq(lines('Patients','Patient','Registered on','Status','Status since','First operation on','Stomas formed','Stomas now','Type of stoma now','Operated at','Planned operation on','Rod removed on','Deceased on'),[
      'PB1 | 2025-01-21 | Reversed |  | 2025-02-10 | 1 | 0 |  | MDH |  | 2025-02-16 | ','PB2 | 2025-02-01 | Active |  | 2025-03-01 | 1 | 1 | End Colostomy | MDH |  |  | ',
      'PB5 | 2025-02-01 | Deceased | 2025-09-09 | 1995-04-04 | 1 | 0 |  | Outside MDH |  |  | 2025-09-09','PB6 | 2025-02-01 | Reversed |  | 2024-01-10 | 1 | 0 |  | MDH |  |  | 2025-06-14',
      'PB7 | 2025-02-01 | Paused | 2025-10-01 |  | 0 | 0 |  | MDH | 2027-01-20 |  | '],'the day in Malta; no bagging patient, and a double record is not a second patient');
    eq(lines('Patients','Patient','Status','Other status','On the ward now','On the ward since'),['PB1 | Reversed | Discharged to Gozo | No | ','PB2 | Active |  | Yes | 2025-06-01','PB5 | Deceased |  | No | ','PB6 | Reversed | Deceased | No | ','PB7 | Paused |  | No | ']);
    eq(S.Patients.rows.filter(r=>r['Deceased on']).map(r=>[r.Patient,r.Age,r['Age group']]).sort(),[['PB5',75,'75–84'],['PB6',74,'65–74']],'the age at death');
    const one=S.Patients.rows.find(r=>r.Patient==='PB1');eq(['Community care decided on','Care plan sent on','Discharge letter done on','Permit left on','Permit signed on','Rod removal due'].map(c=>one[c]),['2025-02-17','2025-02-18','2025-02-16','2025-02-12','2025-02-14','2025-02-15']);
    eq(lines('Surgery','Patient','Age','Operation date','What was done','Stoma type in detail','Reason','Firm','Went home on','Stoma now','Reversed on','Days to reversal','Refashioned or replaced on'),[
      'PB1 | 74 | 2025-02-10 | New stoma | Loop Ileostomy | Cancer / tumour | Mr Test A | 2025-02-17 | Reversed | 2025-08-10 | 181 | ','PB2 | 34 | 2025-03-01 | New stoma | End Colostomy | Diverticular disease | Mr Test A |  | Refashioned |  |  | 2025-06-01',
      'PB2 | 35 | 2025-06-01 | Stoma refashioned | End Colostomy |  | Ms Test B |  | Present |  |  | ','PB5 | 44 | 1995-04-04 | New stoma | Ileal conduit | Not recorded | Not recorded |  | Present until death |  |  | ',
      'PB6 | 73 | 2024-01-10 | New stoma | Loop Colostomy | Diverticular disease | Mr Test A |  | Reversed | 2024-06-10 | 152 | '],'the age on that day; the reason also when only the hospital note says it');
    eq(lines('Appointments','Patient','Appointment date','Time','Kind','Nurse','Result','Reason for cancelling','Cancelled on','ComCare answered on','Next review month'),[
      'PB1 | 2025-05-06 | 09:30 | Clinic visit | Test Nurse One | Seen |  |  |  | 2025-08-01','PB1 | 2025-05-20 | 09:30 | Clinic visit | Common | Did not turn up |  |  |  | ','PB1 | 2025-06-03 | 09:30 | Clinic visit | Test Nurse One | Cancelled by the patient | Transport difficulty | 2025-06-02 |  | ',
      'PB2 | 2025-07-01 | 09:30 | Tele follow-up | Test Bank Nurse | Seen |  |  | 2025-06-30 | ','PB2 | 2026-12-29 | 09:30 | Clinic visit | Test Nurse One | Still booked |  |  |  | '],'the visit of the double record is with the patient');
    eq(S.Appointments.rows.filter(r=>r['Rescheduled on']).map(r=>[r['Appointment date'],r['Rescheduled on']]),[['2025-05-20','2025-05-13']],'moved after midnight in Malta');
    eq(lines('Appliances','Patient','Recorded on','Kind','Item','Change','In use now','Where'),[
      'PB1 | 2025-02-10 | Appliance | Test Bag 57mm | First recorded | No | Ward','PB1 | 2025-02-10 | Appliance | Test Flange 57mm | First recorded | No | Ward','PB1 | 2025-02-13 | Accessory | Test Belt | New | No | Ward','PB1 | 2025-02-13 | Accessory | Test Paste | New | No | Ward',
      'PB1 | 2025-02-13 | Appliance | Test Bag 57mm | No change | No | Ward','PB1 | 2025-02-13 | Appliance | Test Flange 57mm | No change | No | Ward','PB1 | 2025-05-06 | Accessory | Test Belt | Stopped | No | Clinic visit','PB1 | 2025-05-06 | Accessory | Test Paste | No change | No | Clinic visit',
      'PB1 | 2025-05-06 | Appliance | Test Bag 57mm | Replaced | No | Clinic visit','PB1 | 2025-05-06 | Appliance | Test Bag 60mm | New | No | Clinic visit','PB1 | 2025-05-06 | Appliance | Test Flange 57mm | Replaced | No | Clinic visit',
      'PB2 | 2025-08-01 | Appliance | Test Closed Bag | First recorded | Yes | Correspondence'],'each appliance and each change; none is in use after the reversal');
    eq(lines('Sitings','Patient','Siting date','Time','Nurse','Result','Reason for cancelling','Operated on','In the registry'),['PB1 | 2025-02-05 | 10:00 | Test Nurse Two | Stoma formed |  | 2025-02-10 | Yes','ST2 | 2025-03-10 | 11:00 |  | Cancelled | due to patient |  | No','ST2 | 2025-03-17 | 11:00 |  | Awaiting operation |  |  | No','ST4 | 2025-04-07 | 09:00 |  | No stoma formed |  | 2025-04-09 | No'],'a person who was only sited keeps one number');
    eq(lines('Sitings','Patient','Cancelled on','Date of survey','Assessed by','Stoma type marked','Site chosen','Positions marked','Items met','Items unmet','Operation without a stoma'),['PB1 |  | 2025-02-04 | Test Nurse Two | Colostomy + Ileostomy | LIF/RIF | 2 | 8 | 1 | ',
      'ST2 |  | 2025-03-18 | … … | Colostomy | RIF | 1 | 4 | 0 | ','ST2 | 2025-03-09 |  |  |  |  |  |  |  | ','ST4 |  |  |  |  |  |  |  |  | Anterior resection for …. Primary anastomosis'],'the survey, also from an older form and from the second entry of the same day');
    eq(lines('Admissions','Patient','Admitted on','Discharged on','Days in hospital','Still on the ward','Ward','Reviews on the ward'),['PB1 | 2025-02-09 | 2025-02-17 | 8 | No | SW2 | 1','PB2 | 2025-06-01 |  |  | Yes | SW2 | 1']);
    eq(lines('Stoma reviews','Patient','Review date','Where','Days after the operation','Colour','Output','Skin','Rod','Infection','Skills to learn','Skills done alone'),['PB1 | 2025-02-12 | Ward | 2 | Dusky | Bilious effluent, Flatus present | Healthy | In place | MRSA · Infection | 8 | 1',
      'PB1 | 2025-05-06 | Clinic visit | 85 | Healthy pink | Liquid stools | Irritation |  |  |  | ','PB2 | 2025-06-03 | Ward | 2 |  |  |  |  |  |  | '],'the last wording of a review; the days since the latest operation');
    const unseen=lines('Not seen on the ward','Patient','Not seen on','Until','Days','Reason','Nurse');eq([lines('Stoma reviews','Patient','Review date','Next review on')[0],unseen.slice(0,4)],['PB1 | 2025-02-12 | 2025-02-13',['PB1 | 2025-02-15 | 2025-02-16 | 2 | In theatre | Test Nurse Two','PB2 | 2025-06-07 | 2025-06-07 | 1 | Sette Giugno | ','PB2 | 2025-06-08 | 2025-06-08 | 1 | Sunday | ','PB2 | 2025-06-15 | 2025-06-15 | 1 | Sunday | ']],
      'the reason of a nurse, then the feasts and Sundays of each admission by themselves; not a day entered in error, an addendum, a bagging patient or a day before the first review');
    assert(unseen.includes('PB2 | 2025-12-25 | 2025-12-25 | 1 | Christmas Day | ')&&unseen.slice(1).every(l=>/^PB2 \| .* \| $/.test(l)),'nobody is named as the nurse of a Sunday or a feast');
    eq(lines('Complications','Patient','Complication','Noted on','Noted in','Status','Resolved on','Days until resolved','Stoma'),['PB1 | Mucocutaneous separation | 2025-02-14 | Ward | Resolved | 2025-03-06 | 20 | Stoma 1','PB1 | Parastomal hernia | 2025-05-06 | Clinic visit | Open |  |  | Stoma 1']);
    eq([lines('Treatment','Patient','Treatment','Recorded on'),lines('Referrals','Patient','Referred to','Referred on','Seen','Seen on')],[['PB1 | Insulin | 2025-05-06'],['PB1 | Dietitian | 2025-02-13 | Yes | 2025-02-15','PB1 | Psychologist | 2025-05-06 | No | ']]);
    eq(lines('Correspondence','Patient','Contact date','With','Method','Contact','Status','Follow-up on','Closed on'),['PB1 | 2025-04-01 | Patient or relative | Telephone | First contact | Open |  | ','PB2 | 2025-08-01 | Community | Email | First contact | Closed | 2025-08-08 | 2025-08-04','PB2 | 2025-08-02 | Community | Telephone | Later contact |  |  | ']);
    // A patient is a number: nothing that names a person, nothing typed, and none of the app's codes, which carry the ID card.
    const typed=/SECRET|99000111|STO-|EP0|bagging/i;
    assert(!typed.test(f.all)&&!/G[ħh]awdxi|Powerb|Onlysited|Nostoma|88\d{3}\s?M|9999\d/i.test(f.all),'nobody is named');assert(!f.all.includes('1950-06-15')&&!S.Patients.cols.includes('Date of birth'));
    eq(S.Surgery.rows.find(r=>r.Patient==='PB1')['Operation and findings'],'Anterior resection of … … (…) due to rectal cancer','also when the name and the ID card were typed with the operation');
    // With the tick.
    const n=await arBi(page,page,true),who=(s,...cols)=>n.sheets[s].rows.map(r=>cols.map(c=>r[c]??'').join(' ')).sort();
    eq(who('Patients','Patient','ID card','First name','Surname','Date of birth').slice(0,2),['PB1 88001M Test Għawdxi 1950-06-15','PB2 88002M Test Powerb2 1990-03-02'],'the same numbers, with the names');
    eq(who('Sitings','Patient','ID card','First name','Surname')[1],'ST2 99991 M Test Onlysited');assert(!typed.test(n.all),'typed notes, telephones, addresses and codes never are');
    eq(Object.keys(n.sheets),Object.keys(S));eq(n.sheets.Appointments.rows,S.Appointments.rows,'the other tables stay the same');
    eq(await page.evaluate(()=>window.__DB.audit_log.filter(a=>a.action==='export').map(a=>a.patient_name+': '+a.summary)),['All patients: Downloaded the Power BI file without names and ID cards','All patients: Downloaded the Power BI file with names and ID cards'],'who took the file is on record');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report Power BI: the Annual Report table gives the numbers of the page again, whatever the page is showing',async()=>{
    const {page,errors,ctx}=await arOpen(arSeed,{downloads:true});await arPick(page,{year:'2025'});
    const want=await Promise.all([['stomas','total'],['stomas','revTotal'],['reviews','newCase'],['reviews','followUp'],['reviews','dntu'],['siting','planned'],['siting','done'],['sex','Female'],['reason','total']].map(([t,c])=>arCell(page,t,c)));
    // The file is about everybody and all years, also while the page shows only some; the first eight letters of two records may be the same.
    await arPick(page,{year:'2024',sex:'Male'});await page.evaluate(()=>['1','2'].forEach(n=>window.__DB.patients.push({...window.__DB.patients[0],id:'aaaaaaaa-'+n,id_card:'7777'+n+'M',surname:'Twin'+n})));
    const f=await arBi(page),rows=f.sheets['Annual Report'].rows.filter(r=>r.Date.startsWith('2025')&&!/^PAAAA/.test(r.Patient)),count=o=>rows.filter(r=>Object.entries(o).every(([k,v])=>r[k]===v)).length,news=count({Record:'Stoma siting','Visit type':'New case'});
    eq([count({Record:'Stoma formed'}),count({Record:'Reversal'}),news,count({Record:'Outpatient review','Visit type':'Follow-up'}),count({Record:'Outpatient review',Result:'Did not turn up'}),
      count({Record:'Stoma siting'})-count({Record:'Stoma siting',Result:'Cancelled'}),count({Record:'Stoma siting','Visit type':'New case'}),count({Record:'Stoma formed',Sex:'Female'}),rows.filter(r=>r.Record==='Stoma formed'&&r.Reason!=='Not recorded').length],want);
    assert(want.every(n=>n>0),'numbers to compare');const ids=f.sheets.Patients.rows.map(r=>r.Patient);eq(new Set(ids).size,ids.length,'each patient has a number of their own');eq(ids.filter(i=>/^PAAAA/.test(i)).sort(),['PAAAAAAAA1','PAAAAAAAA2']);
    const known=new Set(ids);assert(Object.values(f.sheets).every(s=>s.rows.every(r=>!r.Patient||/^S/.test(r.Patient)||known.has(r.Patient))),'every line finds its patient');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('annual report Power BI: a reading that fails gives no file and says so, a closed window stops it, and it works on a phone and in 2027',async()=>{
    const {page,errors,ctx}=await arOpen(biSeed,{downloads:true,viewport:{width:390,height:844}});let files=0;page.on('download',()=>files++);
    const lines=()=>page.evaluate(()=>(window.__DB.audit_log||[]).filter(a=>a.action==='export').length),text=s=>page.textContent(s);
    await page.click('#annual-powerbi');await page.waitForSelector('#annual-bi');eq(await page.evaluate(()=>{const m=document.getElementById('mb');return m.scrollWidth<=m.clientWidth+1&&document.documentElement.scrollWidth<=innerWidth+1;}),true,'nothing slides sideways on a phone');
    for(const [table,what] of [['clinical_records','admissions and appliances'],['patient_communications','correspondence'],['operations_no_stoma','operations without a stoma'],['encounter_notes','the days not seen on the ward']]){
      await page.evaluate(t=>{window.__FAIL={[t]:1};},table);await page.click('#ar-bi-go');await page.waitForSelector('#ar-bi-error:not([hidden])');
      assert(new RegExp('^Nothing was downloaded\\. Could not read '+what+': .+\\. Try again\\.$').test(await text('#ar-bi-error')),await text('#ar-bi-error'));eq([await page.isEnabled('#ar-bi-go'),await page.isEnabled('#ar-bi-names'),await page.isVisible('#ar-bi-wait')],[true,true,false],'ready to try again');
    }
    // Closed while it is reading: no file comes later, and nothing says that one did.
    await page.evaluate(()=>{window.__DELAY=400;});await page.click('#ar-bi-go');await page.waitForSelector('#ar-bi-wait:not([hidden])');eq(await page.isEnabled('#ar-bi-go'),false,'not twice');
    await page.evaluate(()=>closeModal());await page.waitForTimeout(1600);eq([files,await lines()],[0,0]);await page.evaluate(()=>{window.__DELAY=0;});
    eq((await arBi(page)).sheets.Patients.rows.length,5,'the next time it works');eq([files,await lines()],[1,1]);assert(/The Power BI file is in Downloads\.$/.test(await text('#annual-status')),await text('#annual-status'));
    await page.evaluate(()=>{window.__MISSING={encounter_notes:true};});const older=(await arBi(page)).sheets;eq([older['Not seen on the ward'].rows.filter(r=>r.Nurse).length,older['Not seen on the ward'].rows.some(r=>r.Reason==='Christmas Day'),older.Sitings.rows.length],[0,true,4],'a database without the reasons of the nurses still gives the file, with the Sundays and feasts');await page.evaluate(()=>{window.__MISSING={};});
    // One record that cannot be read does not stop the file, and it is said.
    await page.evaluate(()=>{window.__DB.patients.find(p=>p.id==='b7').extra_stomas='[null]';});const odd=(await arBi(page)).sheets;eq([odd.Patients.rows.find(r=>r.Patient==='PB7')['Planned operation on'],odd.Appliances.rows.length],['2027-01-20',12]);
    assert(/in Downloads\. The records of 1 patient could not be read in full\.$/.test(await text('#annual-status')),await text('#annual-status'));
    eq(arErrors(errors),[],'no page errors');await ctx.close();
    const x=await newPage({downloads:true});await x.ctx.addInitScript(biSeed);await x.page.goto(PAGE+'#page=annual-report');const f=x.page.frameLocator('iframe.v2-embed-frame');await f.locator('#annual-report-print').waitFor({timeout:15000});
    await until(()=>f.locator('#annual-status').textContent().then(t=>!t),8000,'report settled in 2027');eq((await arBi(x.page,f)).sheets.Appliances.rows.length,12,'the same file in 2027');eq(arErrors(x.errors),[],'no page errors in 2027');await x.ctx.close();
  });

  await test('annual report on a phone and in 2027: the page never slides sideways, the list is cards, Back asks nothing',async()=>{
    const {page,ctx}=await arOpen(arSeed,{viewport:{width:390,height:844}});await arPick(page,{year:'2025'});
    eq(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'no sideways page on a phone');
    await arClick(page,'reason','total');eq(await page.evaluate(()=>{const m=document.getElementById('mb');return m.scrollWidth<=m.clientWidth+1;}),true,'the list fits');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'ar-phone-list.png')});await ctx.close();
    const x=await newPage();await x.ctx.addInitScript(arSeed);await x.page.goto(PAGE+'#page=annual-report');
    const f=x.page.frameLocator('iframe.v2-embed-frame');await f.locator('#annual-report-print').waitFor({timeout:15000});
    await f.locator('#annual-year').selectOption('2025');await f.locator('[data-annual="reason"] td[data-month="year"][data-col="total"] button').click();
    await f.locator('#annual-list .ar-name').first().click();
    await until(()=>f.locator('#page-patient-record.active').count().then(n=>n===1),9000,'the profile in 2027');
    await x.page.waitForTimeout(600);await x.page.locator('.v2-back').first().click();
    await until(()=>f.locator('#mo.open #annual-list').count().then(n=>n===1),9000,'Back shows the list again, with no question');
    eq(await f.locator('#annual-year').inputValue(),'2025','and the same period');
    // Leaving with the list open asks nothing: nothing in it is unsaved.
    await x.page.evaluate(()=>{location.hash='#page=today';});
    await until(()=>x.page.evaluate(()=>!document.querySelector('#ws-frame-host.is-shown')),9000,'left without a question');
    eq(arErrors(x.errors),[],'no page errors');await x.ctx.close();
  });

  await test('annual report: a siting is added on a phone and in 2027, where nothing slides sideways',async()=>{
    const fits=()=>{const m=document.getElementById('mb'),b=document.getElementById('ar-add').getBoundingClientRect();return document.documentElement.scrollWidth<=innerWidth+1&&m.scrollWidth<=m.clientWidth+1&&b.left>=0&&b.right<=innerWidth+1&&[...document.querySelectorAll('#ar-add input,#ar-add select,#ar-add button')].filter(e=>e.offsetParent).every(e=>{const r=e.getBoundingClientRect();return r.left>=b.left-1&&r.right<=b.right+1&&r.height>=36;});};
    const {page,errors,ctx}=await arOpen(paperSeed,{viewport:{width:390,height:844}});await arPick(page,{year:'2025'});
    await arClick(page,'reviews','newCase','06');eq(await page.evaluate(fits),true,'the form fits a phone');
    await page.type('#ar-add-card','799001M');await page.keyboard.press('Tab');eq([await page.isVisible('#ar-add-names'),await page.evaluate(fits)],[true,true],'also with the name and the result');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'ar-add-phone.png')});
    await page.fill('#ar-add-card','');await page.type('#ar-add-card','612001');await page.tap?.('#ar-add-go').catch(()=>page.click('#ar-add-go'));await until(()=>arCell(page,'reviews','newCase','06').then(n=>n===1),6000,'added on a phone');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
    const x=await newPage();await x.ctx.addInitScript(paperSeed);await x.page.goto(PAGE+'#page=annual-report');
    const f=x.page.frameLocator('iframe.v2-embed-frame');await f.locator('#annual-report-print').waitFor({timeout:15000});await f.locator('#annual-year').selectOption('2025');
    await f.locator('[data-annual="reviews"] td[data-month="06"][data-col="newCase"] button').click();
    await f.locator('#ar-add-card').fill('612001m');await f.locator('#ar-add-card').press('Enter');
    await until(()=>f.locator('[data-annual="reviews"] td[data-month="06"][data-col="newCase"]').textContent().then(t=>t.trim()==='1'),9000,'added in 2027');
    eq(await f.locator('#annual-list tr[data-row]').count(),1);eq(arErrors(x.errors),[],'no page errors');await x.ctx.close();
  });

  await test('new case in follow-up: operated outside MDH, and a newly formed stoma, until the next visit is Seen',async()=>{
    const {page,errors,ctx}=await arOpen(()=>{
      const P=(id,o)=>Object.assign({id,first_name:'Test',surname:'Case'+id,id_card:'50'+id.slice(1)+'M',sex:'Male',date_of_birth:'1950-01-01',locality:'Mosta',consultant:'Mr T',stoma_type:'End Ileostomy',followup_status:'active',followup_type:'follow_up',stoma_operation_history:[],extra_stomas:[]},o);
      window.__DB.patients=[P('n1',{surgery_date:'2015-01-01'}),P('n2',{surgery_date:'2024-01-01'}),P('n3',{surgery_date:'2024-01-01'}),P('n4',{surgery_date:'2020-01-01',followup_type:'tele'})];
      window.__DB.appointments=[{id:'v1',patient_id:'n2',appt_date:'2024-03-01',status:'attended'},{id:'v2',patient_id:'n3',appt_date:'2026-12-10',status:'attended'}];window.__DB.siting_sessions=[];
    });
    // Which visits were a siting: the first one Seen, up to 180 days before the first stoma, unless a siting of that operation is recorded; as a nurse corrected it.
    eq(await page.evaluate(()=>{const A=(id,d,s,o)=>({id,patient_id:'x',appt_date:d,status:s||'attended',...o}),run=(p,a,sited)=>[...newCaseAppointmentIds(a,{x:{id:'x',stoma_type:'End Ileostomy',...p}},sited&&new Map([['x',sited]]))];
      const v=[A('1','2026-01-05','did_not_attend'),A('2','2026-02-05'),A('3','2026-06-05')],op={surgery_date:'2026-03-01'};
      return {before:run(op,v),long:run({surgery_date:'2026-09-01'},v),sameDay:run({surgery_date:'2026-02-05'},v),outside:run({...op,operated_abroad:true},v),none:run({},v),recorded:run(op,v,['2026-02-20']),older:run(op,v,['2024-01-01']),
        phone:run(op,[A('t','2026-02-01','attended',{community_followup:true}),...v]),corrected:run({...op,stoma_care_links:{visit_kinds:{2:{kind:'follow_up'},3:{kind:'new_case'}}}},v)};}),
      {before:['2'],long:[],sameDay:[],outside:[],none:[],recorded:[],older:['2'],phone:['2'],corrected:['3']});
    const type=id=>page.evaluate(id=>window.__DB.patients.find(p=>p.id===id).followup_type,id);
    const mark=id=>page.evaluate(async id=>{const d=document.createElement('div');d.innerHTML='<input id="ab-idcard" data-patient-id="'+id+'"><input id="ab-date" value="2015-01-01">';document.body.appendChild(d);try{await saveAbroadForExisting();}finally{d.remove();}},id);
    await mark('n1');eq(await type('n1'),'new_case','marked outside MDH, never seen here: New case');
    await mark('n4');eq(await type('n4'),'tele','a tele patient stays Tele');
    const stoma=async(id,date)=>{await page.evaluate(id=>openStomaOperation(id,'new'),id);await page.waitForSelector('#so-type',{state:'attached'});
      const e=await page.evaluate(date=>{const set=(i,v)=>{const x=document.getElementById(i);x.value=v;x.dispatchEvent(new Event('input',{bubbles:true}));x.dispatchEvent(new Event('change',{bubbles:true}));};
        set('so-date',date);const t=document.getElementById('so-type');set('so-type',[...t.options].find(o=>/colostomy/i.test(o.value)).value);set('so-findings','Formation of loop colostomy due to injury');const c=document.getElementById('so-care-choice');if(c)c.value='fresh';reviewStomaOperation();return document.getElementById('so-error').textContent;},date);
      eq(e,'','accepted');await page.evaluate(()=>saveStomaOperation());await until(()=>page.evaluate(id=>window.__DB.patients.find(p=>p.id===id).extra_stomas.length>0,id),8000,'stoma saved');await page.evaluate(()=>closeModal());};
    await stoma('n2','2026-12-01');eq(await type('n2'),'new_case','a newly formed stoma: New case again');
    await stoma('n3','2026-12-01');eq(await type('n3'),'follow_up','already seen since that operation: stays Follow-up');
    eq(arErrors(errors),[],'no page errors');await ctx.close();
  });

  await test('New Patients: two stomas of the same operation are not a later stoma; a stoma of another day is',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    await ctx.addInitScript(()=>{const P=(id,o)=>Object.assign({id,first_name:'Test',surname:'Two'+id,id_card:'60'+id+'M',sex:'Male',stoma_type:'End Ileostomy',surgery_date:'2026-12-03',followup_status:'active'},o);
      window.__DB.patients=[P('1',{extra_stomas:[{uid:'a',type:'Mucus Fistula',formed_date:'2026-12-03'}]}),P('2',{extra_stomas:[{uid:'b',type:'Loop colostomy',formed_date:'2026-12-20'}]})];});
    await page.goto(CURRENT+'?stay=1#tab=new-patients');await page.waitForSelector('#np-body table.np');
    eq(await page.$$eval('#np-body tbody tr',r=>r.map(x=>[x.querySelector('.np-date').textContent.trim(),/later stoma/i.test(x.textContent)])),[['20 Dec 2026',true],['03 Dec 2026',false],['03 Dec 2026',false]]);
    await page.selectOption('#np-kind','first');eq(await page.$$eval('#np-body tbody tr',r=>r.length),2,'both in the plain new-patient list');
    await page.evaluate(()=>openPatientRecord('1'));await until(()=>page.evaluate(()=>/Same operation/.test(document.getElementById('page-patient-record').textContent)),9000,'the profile says Same operation');
    assert(!/Later stoma/.test(await page.textContent('#page-patient-record')),'not Later stoma');await ctx.close();
  });

  await test('annual report in 2027: opens from Audit & Reports in the 2027 frame, one Refresh data button, boxes on one line',async()=>{
    const {page,errors,ctx}=await newPage();
    await page.goto(PAGE+'#page=annual-report');
    await page.waitForSelector('iframe.v2-embed-frame[data-page="annual-report"]',{timeout:8000});
    const f=page.frameLocator('iframe.v2-embed-frame');
    await f.locator('#annual-report-print').waitFor({timeout:15000});
    eq(await f.locator('#annual-year').inputValue(),String(new Date().getFullYear()),'current year');
    eq(await f.locator('#page-annual-report .ws-refresh').evaluateAll(b=>b.filter(x=>x.offsetWidth).length),0,'Refresh data at the top replaces the Refresh of the page');
    assert(await f.locator('#annual-actions button:has-text("Print / PDF")').isVisible(),'Print / PDF kept');
    assert(await page.locator('.v2-refresh').isVisible(),'Refresh data beside Back');
    for(const sec of ['stomas','reviews','siting'])assert(await f.locator('[data-annual="'+sec+'"]').count()===1,sec+' table in 2027');
    const cols=await f.locator('.annual-top').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
    eq(cols,7,'seven boxes on one line');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });

  await test('daily clinic print: each booked patient has CPAS / Grey file / Appt book tick boxes and a blank Notes space, empty slots none, on one page',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    await page.goto(CURRENT+'?stay=1#tab=appointments');
    await until(()=>page.evaluate(()=>window._dailyClinicPrint&&window._dailyClinicPrint.appts&&window._dailyClinicPrint.appts.some(a=>a.status!=='cancelled')),15000,'clinic list loaded');
    const [pop]=await Promise.all([ctx.waitForEvent('page'),page.evaluate(()=>{window._dailyClinicPrint.appts.forEach((a,k)=>{if(a.patients)a.patients.phone_number='7900'+String(1000+k);});printDailyClinic();})]);
    await pop.waitForLoadState('load');await pop.waitForTimeout(400);
    // The tick boxes are not writing lines, so their squares are left out of the line count.
    const cells=await pop.$$eval('td.pt',tds=>tds.map(td=>({notes:td.querySelectorAll('.nt').length,space:td.querySelectorAll('.sp').length,text:td.textContent,
      lines:[...td.querySelectorAll('*')].filter(e=>!e.closest('.tk')&&parseFloat(getComputedStyle(e).borderBottomWidth)>0).length})));
    assert(cells.length>=1,'booked patients printed');
    cells.forEach(c=>{eq([c.notes,c.space,c.lines],[1,1,0],'one Notes label, a blank space, no writing lines');
      assert(/Notes/.test(c.text)&&!/Due month|Appliance changes|Seen|DNTU/.test(c.text),'Notes and the tick boxes only');});
    // Every booked patient: one row of three empty square boxes, each label on
    // one line beside its box, along the bottom under Notes and its blank space.
    const ticks=await pop.$$eval('.pp',pps=>pps.map(pp=>{const row=pp.querySelectorAll('.tks'),items=[...pp.querySelectorAll('.tk')],nt=pp.querySelector('.nt');
      return {rows:row.length,labels:items.map(t=>t.textContent.trim()),
        boxes:items.map(t=>{const i=t.querySelector('i'),b=i.getBoundingClientRect();return {w:b.width,h:b.height,line:t.getBoundingClientRect().height,border:parseFloat(getComputedStyle(i).borderTopWidth),empty:i.textContent===''};}),
        atBottom:!!(row[0]&&nt&&pp.lastElementChild===row[0]&&(nt.compareDocumentPosition(row[0])&Node.DOCUMENT_POSITION_FOLLOWING))};}));
    assert(ticks.length>=1,'booked patients printed');
    ticks.forEach(t=>{eq(t.rows,1,'one tick-box row');eq(t.labels,['CPAS','Grey file','Appt book'],'the three tick boxes');
      assert(t.boxes.every(b=>b.w>=8&&Math.abs(b.w-b.h)<0.5&&b.border>0&&b.empty&&b.line<b.h*1.6),'empty square boxes, label beside each: '+JSON.stringify(t.boxes));
      assert(t.atBottom,'the tick boxes sit at the bottom, under Notes');});
    eq(await pop.locator('td.free .tk').count(),0,'empty slots have no tick boxes');
    eq(await pop.locator('.tk').count(),3*(await pop.locator('.pp').count()+await pop.locator('td .k').count()),'tick boxes for booked patients only');
    eq(await pop.locator('td.free .nt').count(),0,'empty slots have no Notes');
    const rowsOk=await pop.evaluate(()=>[...document.querySelectorAll('tbody tr')].every(tr=>tr.querySelector('.pp,.k')||[...tr.children].length<document.querySelectorAll('thead th').length));
    assert(rowsOk,'every printed time row has a booking (or continues a siting)');
    assert(/\d{4}/.test(await pop.textContent('h1 .dt')),'the date is on the title line');
    eq(await pop.textContent('h1 span:first-child'),'Follow-up Clinic','title');
    // The phone icon always sits on the same line as the number.
    const phones=await pop.$$eval('.pp .ph',els=>els.map(e=>{const r=document.createRange();r.selectNodeContents(e);return r.getClientRects().length;}));
    assert(phones.length>=1&&phones.every(n=>n===1),'☎ stays beside the number: '+JSON.stringify(phones));
    // Only nurses with a patient get a column, and the time never wraps.
    const colsOk=await pop.evaluate(()=>{const n=document.querySelectorAll('thead th').length-1;const used=new Set();
      document.querySelectorAll('tbody tr').forEach(tr=>{let c=0;[...tr.children].slice(1).forEach(td=>{if(td.querySelector('.pp,.k'))used.add(c);c+=td.colSpan||1;});});
      return [n,used.size];});
    assert(colsOk[0]>=1&&colsOk[1]===colsOk[0],'every printed nurse column has a patient: '+JSON.stringify(colsOk));
    const lh=await pop.evaluate(()=>[...document.querySelectorAll('tbody th.t')].every(th=>{const r=document.createRange();r.selectNodeContents(th);return r.getClientRects().length===1;}));
    assert(lh,'each time stays on one line');
    // Two patients in one slot both print.
    const [pop2]=await Promise.all([ctx.waitForEvent('page'),page.evaluate(()=>{const d=window._dailyClinicPrint;const a=d.appts.find(x=>x.status!=='cancelled');
      d.appts.push(Object.assign({},a,{id:'dup1',patients:Object.assign({},a.patients,{first_name:'Second',surname:'Booking'})}));printDailyClinic();})]);
    await pop2.waitForLoadState('load');
    assert(/Second Booking/.test(await pop2.textContent('table')),'a second patient in the same slot prints');
    eq(await pop2.locator('.pp:has-text("Second Booking") .tk').count(),3,'the second patient has their own tick boxes');
    // A siting session is a booked patient too, so it gets the boxes (fictional siting).
    const [pop3]=await Promise.all([ctx.waitForEvent('page'),page.evaluate(()=>{const d=window._dailyClinicPrint;const n=d.nurses.find(x=>!['absent','ot-booked'].includes(x.type))||d.nurses[0];
      d.sitingHost[String(n.id)+'|12:30']={first_name:'Test',surname:'Siting',id_card:'0000001T',session_slot:'12:30',status:'booked'};d.sitingCover.add(String(n.id)+'|13:00');printDailyClinic();})]);
    await pop3.waitForLoadState('load');
    eq(await pop3.locator('td:has(.k:has-text("Siting")) .tk').allTextContents(),['CPAS','Grey file','Appt book'],'a siting cell has the three tick boxes');
    const buf=await pop.pdf({format:'A4',landscape:true});
    eq((buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)||[]).length,1,'one page');
    await ctx.close();
  });

  await test('Date of birth: an impossible or future date is flagged and blocks saving',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    await page.goto(CURRENT+'?stay=1#tab=registry');
    await until(()=>page.evaluate(()=>typeof dobProblem==='function'),15000,'app ready');
    const r=await page.evaluate(t=>{
      const P=(value,badInput)=>dobProblem({value,validity:{badInput:!!badInput}});
      document.body.insertAdjacentHTML('beforeend','<input type="date" id="zz-dob" min="1900-01-01" max="'+t+'"><div id="zz-dob-error" hidden></div>');
      const el=document.getElementById('zz-dob');el.value='2099-01-01';
      const fut=dobFormProblem('zz'),shown=!document.getElementById('zz-dob-error').hidden;
      el.value='1946-12-30';const good=dobFormProblem('zz'),hidden=document.getElementById('zz-dob-error').hidden;
      return {typedBad:/not a real date/.test(P('',true)),feb31:/not a real date/.test(P('2000-02-31')),month13:/not a real date/.test(P('2000-13-01')),
        day32:/not a real date/.test(P('2000-01-32')),old:/1900/.test(P('1899-05-05')),bigYear:/not a real date/.test(P('21946-03-01')),
        fut:/future/.test(fut),shown,good,hidden,leap:P('2000-02-29'),empty:P('')};
    },TODAY);
    eq(r,{typedBad:true,feb31:true,month13:true,day32:true,old:true,bigYear:true,fut:true,shown:true,good:'',hidden:true,leap:'',empty:''},'date of birth checks');
    await ctx.close();
  });

  await test('Locality: a saved spelling variant picks the proper town, with no stray entry',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    await page.goto(CURRENT+'?stay=1#tab=registry');
    await until(()=>page.evaluate(()=>typeof localityOptions==='function'),15000,'app ready');
    const r=await page.evaluate(()=>{const o=localityOptions('Ghajnsielem.');return {sel:(o.match(/<option selected>([^<]*)/)||[])[1],stray:/Ghajnsielem\./.test(o),z:normaliseLocality('zabbar'),keep:normaliseLocality('Some Street 12')};});
    eq(r,{sel:'Għajnsielem',stray:false,z:'Żabbar',keep:'Some Street 12'},'locality matching');
    await ctx.close();
  });

  await test('ROD: after the old rod is removed, a new rod can be recorded for a newer loop stoma',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    const plus=n=>{const d=new Date(TODAY+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
    await ctx.addInitScript(([formed,removed])=>{
      window.__DB.patients.push({id:'rod1',first_name:'Test',surname:'Rodder',id_card:'7000003M',stoma_type:'End Colostomy',surgery_date:'2026-06-01',followup_status:'active',
        is_inpatient:true,inpatient_ward:'SW4',inpatient_bed:'10',inpatient_since:formed,
        rod_removal_date:'2026-09-20',rod_removed_date:removed,
        extra_stomas:JSON.stringify([{uid:'n1',type:'Loop Ileostomy',location:'LIF',formed_date:formed}])});
    },[plus(-2),'2026-09-24']);
    page.on('dialog',d=>d.accept());
    await page.goto(CURRENT+'?stay=1#tab=handover');
    await until(()=>page.evaluate(()=>typeof openComplicationPicker==='function'&&typeof fetchPatientById==='function'),15000,'app ready');
    eq(await page.evaluate(()=>fetchPatientById('rod1').then(r=>patientRodApplies(r.data))),true,'a rod is offered again for the new loop ileostomy');
    await until(()=>page.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="rod1"]')),15000,'handover row');
    eq(await page.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="rod1"] .hv-rod-print, #hv-table tr[data-pid="rod1"] .hv-rod-ask')),false,'no rod recorded: no rod chip or date on the Handover');
    await page.evaluate(()=>openComplicationPicker('rod1','test'));
    await page.waitForSelector('.cmp-rod-new #rod-date',{timeout:10000});
    assert(/Rod removed on/.test(await page.evaluate(()=>document.getElementById('cmp-rod-body').innerText)),'old removal still shown');
    await page.fill('.cmp-rod-new #rod-date',plus(5));
    await page.click('.cmp-rod-new .pf-add-btn');
    await until(()=>page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='rod1');return !p.rod_removed_date&&!!p.rod_removal_date;}),10000,'new rod saved');
    const p=await page.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='rod1');return [p.rod_removal_date,p.rod_removed_date||null,p.rod_stoma_uid];});
    eq(p,[plus(5),null,'n1'],'new rod: due date, not removed, tied to the new stoma');
    await until(()=>page.evaluate(()=>!document.querySelector('.cmp-rod-new')),10000,'ROD box repainted');
    eq(await page.evaluate(()=>/Rod present: Yes/.test(document.getElementById('cmp-rod-body').innerText)),true,'ROD box now shows the new rod');
    assert(/STO-7000003M-\d{8}-I/.test(await page.evaluate(()=>document.getElementById('cmp-rod-body').innerText)),'rod named by its stoma code');
    await until(()=>page.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="rod1"] .hv-rod-print')),10000,'Rod due chip on the Handover');
    assert(/STO-7000003M/.test(await page.evaluate(()=>document.querySelector('#hv-table tr[data-pid="rod1"] .hv-rod-print').innerText)),'chip shows the stoma code');
    await ctx.close();
  });

  await test('Complications and the rod: no Complications button on the Handover; the rod chip opens the Encounter; the profile shows the rod with Edit',async()=>{
    const {page,ctx,errors}=await newPage({user:OTHER});
    const plus=n=>{const d=new Date(TODAY+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
    await ctx.addInitScript(([formed,due,yday])=>{
      const base={followup_status:'active',is_inpatient:true,inpatient_ward:'SW4',inpatient_since:formed,surgery_date:formed};
      window.__DB.patients.push(
        // loop ileostomy, rod in place, an open complication recorded in an Encounter
        Object.assign({},base,{id:'rod2',first_name:'Test',surname:'Loopy',id_card:'7000004M',stoma_type:'Loop Ileostomy',inpatient_bed:'11',
          rod_stoma_uid:'base',rod_removal_date:due,rod_removed_date:null,
          complications:JSON.stringify([{id:'c1',text:'Mucocutaneous separation',stoma:'base',stoma_uid:'base',date:yday,status:'open',source:'Encounter',
            events:[{id:'e1',date:yday,trend:'noted',note:'',by:'Test Nurse',source:'Encounter'}]}])}),
        // inpatient loop colostomy, no rod recorded yet
        Object.assign({},base,{id:'rod3',first_name:'Test',surname:'Norod',id_card:'7000005M',stoma_type:'Loop Colostomy',inpatient_bed:'12',rod_stoma_uid:null,rod_removal_date:null,rod_removed_date:null}),
        // outpatient loop ileostomy formed long ago, no rod: nothing to show
        {id:'rod4',first_name:'Test',surname:'Oldloop',id_card:'7000006M',stoma_type:'Loop Ileostomy',surgery_date:'2019-03-01',followup_status:'active',is_inpatient:false,rod_stoma_uid:null,rod_removal_date:null,rod_removed_date:null},
        // end colostomy: never a rod
        Object.assign({},base,{id:'rod5',first_name:'Test',surname:'Endcol',id_card:'7000007M',stoma_type:'End Colostomy',inpatient_bed:'13',rod_stoma_uid:null,rod_removal_date:null,rod_removed_date:null}));
    },[plus(-3),plus(2),plus(-1)]);
    const said=[];page.on('dialog',d=>{said.push(d.message());d.accept();});
    await page.goto(CURRENT+'?stay=1#tab=handover');
    await until(()=>page.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="rod2"]')),20000,'handover row');
    const row=await page.evaluate(()=>{const tr=document.querySelector('#hv-table tr[data-pid="rod2"]');const chip=tr.querySelector('.hv-rodchip');const line=tr.querySelector('.hv-cmp-line');
      return {cmpBtn:document.querySelectorAll('#hv-table .hv-cmp-btn').length,manager:/openComplicationsManager/.test(document.getElementById('hv-table').innerHTML),
        enc:!!tr.querySelector('.hv-enc-btn'),line:line&&line.textContent.trim(),lineClick:!!(line&&(line.getAttribute('onclick')||line.closest('button'))),
        chip:!!chip,role:chip&&chip.getAttribute('role'),tab:chip&&chip.getAttribute('tabindex'),print:chip&&chip.dataset.rodprint};});
    eq(row.cmpBtn,0,'no Complications / ROD button on any handover row');
    eq(row.manager,false,'the handover does not open the complications manager');
    eq(row.enc,true,'the Encounter button stays');
    assert(/Mucocutaneous separation/.test(row.line||''),'the open complication from the Encounter is listed on the row: '+row.line);
    eq(row.lineClick,false,'the complications line is information only');
    eq([row.chip,row.role,row.tab],[true,'button','0'],'the rod due chip is a keyboard-reachable control');
    assert(/^rod due /.test(row.print||''),'the chip still carries the printed "rod due" line');
    if(SHOTS)await page.locator('#hv-table tr[data-pid="rod2"]').screenshot({path:path.join(SHOTS,'rod-handover-row.png')});
    // The chip opens the Encounter (by tap and by keyboard).
    await page.evaluate(()=>{window.__enc=[];window.openEncounter=pid=>{window.__enc.push(pid);};});
    await page.click('#hv-table tr[data-pid="rod2"] .hv-rodchip');
    await page.focus('#hv-table tr[data-pid="rod2"] .hv-rodchip');await page.keyboard.press('Enter');
    eq(await page.evaluate(()=>window.__enc),['rod2','rod2'],'tapping the rod chip, or Enter on it, opens that patient’s Encounter');
    eq(await page.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="rod3"] .hv-rodchip, #hv-table tr[data-pid="rod5"] .hv-rodchip')),false,'no chip without a rod');
    // The patient profile: the rod sits on its stoma in Surgical details, with Edit.
    const due=await page.evaluate(d=>fmtShortDate(d),plus(2)),today=await page.evaluate(d=>fmtShortDate(d),TODAY);
    await page.evaluate(()=>openPatientRecord('rod2'));
    await until(()=>page.evaluate(()=>!!document.querySelector('#page-patient-record .pd-identity-clinical .pd-rod-field')),20000,'rod line on the profile');
    const line=await page.evaluate(()=>{const f=document.querySelector('#page-patient-record .pd-rod-field');return {dt:f.querySelector('dt').textContent,value:f.querySelector('.pd-rod-value').textContent,btn:f.querySelector('button').textContent,n:document.querySelectorAll('#page-patient-record .pd-rod-field').length};});
    eq(line,{dt:'Rod',value:'In place · removal due '+due,btn:'Edit',n:1},'the profile shows the rod in place with its removal date');
    if(SHOTS)await page.locator('#page-patient-record .pd-identity-clinical').screenshot({path:path.join(SHOTS,'rod-profile-in.png')});
    await page.click('#page-patient-record .pd-rod-field .pd-rod-edit');
    await page.waitForSelector('#mb #cmp-rod-body',{timeout:10000});
    const dlg=await page.evaluate(()=>({h:document.querySelector('#mb h2').textContent,cmp:!!document.querySelector('#mb #cmp-mgr-body'),body:document.getElementById('cmp-rod-body').innerText}));
    eq([dlg.h,dlg.cmp],['🩹 Rod',false],'Edit opens the rod on its own, without the complications');
    assert(/Rod present: Yes/.test(dlg.body),'the rod editor shows the rod in place');
    if(SHOTS)await page.locator('#mb').screenshot({path:path.join(SHOTS,'rod-editor.png')});
    await page.click('#cmp-rod-body button[onclick^="markRodRemoved"]');
    await until(()=>page.evaluate(()=>window.__DB.patients.find(x=>x.id==='rod2').rod_removed_date),10000,'removal saved');
    eq(await page.evaluate(()=>window.__DB.patients.find(x=>x.id==='rod2').rod_removed_date),TODAY,'removed today');
    await until(()=>page.evaluate(t=>{const v=document.querySelector('#page-patient-record .pd-rod-field .pd-rod-value');return v&&v.textContent==='Removed '+t;},today),10000,'profile rod line repainted');
    eq(await page.evaluate(()=>document.querySelector('#page-patient-record .pd-rod-field .pd-rod-edit').textContent),'Edit','a removed rod can still be corrected');
    // The day it was removed, corrected: never after today nor before the operation.
    await page.waitForSelector('#rod-out');eq(await page.evaluate(()=>{const e=document.getElementById('rod-out');return [e.value,e.min,e.max,e.closest('.cmp-rod-out').innerText.replace(/\s+/g,' ').trim()];}),[TODAY,plus(-3),TODAY,'Change the day Save'],'the day, open to change');
    for(const d of [plus(1),plus(-4),plus(-1)]){await page.fill('#rod-out',d);await page.click('.cmp-rod-out button');await page.waitForTimeout(80);}
    await until(()=>page.evaluate(d=>window.__DB.patients.find(x=>x.id==='rod2').rod_removed_date===d,plus(-1)),10000,'the day corrected');
    eq(said.slice(-2),['This day is after today. Check the date.','This day is before the operation ('+await page.evaluate(d=>fmtShortDate(d),plus(-3))+'). Check the date.'],'and only a day that can be right');
    await until(()=>page.evaluate(d=>document.querySelector('#page-patient-record .pd-rod-field .pd-rod-value')?.textContent==='Removed '+fmtShortDate(d),plus(-1)),10000,'the profile shows the day chosen');
    if(SHOTS)await page.locator('#mb').screenshot({path:path.join(SHOTS,'rod-editor-out.png')});
    await page.evaluate(()=>closeModal());
    if(SHOTS){await page.waitForTimeout(700);await page.locator('#page-patient-record .pd-identity-clinical').screenshot({path:path.join(SHOTS,'rod-profile-out.png')});
      await page.setViewportSize({width:390,height:844});await page.waitForTimeout(400);
      await page.locator('#page-patient-record .pd-identity-clinical').screenshot({path:path.join(SHOTS,'rod-profile-phone.png')});
      await page.setViewportSize({width:1280,height:800});}
    // An inpatient loop stoma with no rod recorded offers Add; an old outpatient loop and an end colostomy show nothing.
    for(const [pid,name,want] of [['rod3','Norod',{value:'Not recorded',btn:'Add'}],['rod4','Oldloop',null],['rod5','Endcol',null]]){
      await page.evaluate(id=>openPatientRecord(id),pid);
      await until(()=>page.evaluate(([id,nm])=>{const pg=document.querySelector('#page-patient-record');return !!pg&&!!pg.querySelector('.pd-identity-clinical')&&pg.querySelector('.pd-patient-details').textContent.includes(nm)&&(typeof clrState!=='undefined'&&clrState.patient&&clrState.patient.id===id);},[pid,name]),20000,pid+' profile');
      await page.waitForTimeout(300);
      const got=await page.evaluate(()=>{const f=document.querySelector('#page-patient-record .pd-rod-field');return f?{value:f.querySelector('.pd-rod-value').textContent,btn:f.querySelector('button').textContent}:null;});
      eq(got,want,pid+': rod line');
      if(SHOTS&&want)await page.locator('#page-patient-record .pd-identity-clinical').screenshot({path:path.join(SHOTS,'rod-profile-add.png')});
    }
    // After the removal the Handover, opened again from the menu, no longer shows the rod chip.
    await page.evaluate(()=>{document.querySelector('#hv-table tr[data-pid="rod2"]').remove();switchTab('handover');});
    await until(()=>page.evaluate(()=>!!document.querySelector('#page-handover.active #hv-table tr[data-pid="rod2"]')),20000,'handover row again');
    eq(await page.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="rod2"] .hv-rodchip')),false,'a removed rod leaves the Handover');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');
    await ctx.close();
  });

  for(const in2027 of [true,false])await test('a rod removal date typed by hand is saved whole; one saved earlier with its year cut off is not "overdue" and asks to be typed again ('+(in2027?'2027':'current version')+')',async()=>{
    const plus=n=>addDay(TODAY,n),due=plus(6),cut='0002'+due.slice(4);
    const {page,ctx,errors,typeDate,focused,notes}=await typingPage({user:in2027?JASON:OTHER,tweak:db=>{
      const base={sex:'Male',date_of_birth:'1958-04-11',followup_status:'active',is_inpatient:true,inpatient_ward:'SW2',stoma_type:'Loop Ileostomy',surgery_date:plus(-2),inpatient_since:plus(-3)};
      db.patients.push({...base,id:'rod9',first_name:'Test',surname:'Typed',id_card:'7000091M',inpatient_bed:'9',rod_stoma_uid:null,rod_removal_date:null,rod_removed_date:null},
        {...base,id:'rod10',first_name:'Test',surname:'Cutyear',id_card:'7000092M',inpatient_bed:'10',rod_stoma_uid:'base',rod_removal_date:cut,rod_removed_date:null});
      for(const id of ['rod9','rod10'])db.clinical_records.push({id:id+'e',patient_id:id,kind:'episode',record_date:plus(-3),is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW2'});
    }});
    // The save service, as it answers: the encounter as sent, and the rod on the patient.
    await ctx.addInitScript(()=>{window.__saved=[];window.__RPC={save_jason_encounter:a=>{window.__saved.push(a);const at=new Date().toISOString();
      Object.assign(window.__DB.patients.find(p=>p.id===a.p_patient_id),a.p_impact.patient_patch);
      const row={id:'enc'+window.__saved.length,patient_id:a.p_patient_id,episode_id:a.p_episode_id,encounter_date:new Date().toLocaleDateString('en-CA'),created_at:at,created_by_name:'Test Nurse',created_by_email:'nurse.test@example.test',nursing_report:a.p_report,
        assessment:{schema:2,current_version:1,snapshot:a.p_snapshot,versions:[{version:1,saved_at:at,author_name:'Test Nurse',author_email:'nurse.test@example.test',snapshot:a.p_snapshot,report:a.p_report}]}};
      (window.__DB.encounters=window.__DB.encounters||[]).push(row);return {data:row,error:null};}};});
    page.on('dialog',d=>d.accept());
    let f=page;if(in2027){await openWs(page);f=await innerReady(page);await menuPage(page,'handover');await innerShown(page,'handover');}else await page.goto(CURRENT+'?stay=1#tab=handover');
    const chip=id=>f.evaluate(id=>{const c=document.querySelector('#hv-table tr[data-pid="'+id+'"] .hv-rodchip');return c&&[c.querySelector('.hv-flange-note').textContent,c.dataset.rodprint,c.title];},id);
    const short=await until(()=>f.evaluate(d=>document.querySelector('#hv-table tr[data-pid="rod10"]')&&fmtShortDate(d),due),20000,'the Handover');
    const dayMon=short.replace(/ \d{4}$/,'');
    if(SHOTS)await shot(page,'rod-cut-year'+(in2027?'-2027':''));
    // 1. Saved earlier with the year cut off: no thousands of days overdue, on the Handover, its print, the reminders and the profile.
    let c=await chip('rod10');eq(c.slice(0,2),[dayMon+' (year missing) · Type the date again','rod due '+dayMon+' (year missing)'],'the chip and the print');assert(/Tap to open the Encounter and type the date again/.test(c[2]),c[2]);
    const bell=()=>f.evaluate(async()=>{await refreshReminders();const d=document.createElement('div');d.innerHTML=renderSitingReminderList((sitingReminders.items||[]).filter(r=>r.id==='rod10'));return d.textContent.replace(/\s+/g,' ').trim();});
    const b=await bell();assert(b.includes('CHECK DATE')&&b.includes('remove rod '+dayMon+' (year missing) Type the date again.')&&b.includes('Edit date')&&!/OVERDUE|TODAY|Yes, removed|Not yet/.test(b),'the reminder: '+b);
    await f.evaluate(()=>openPatientRecord('rod10'));await until(()=>f.evaluate(()=>{const v=document.querySelector('#page-patient-record .pd-rod-value');return v&&/\(year missing\)/.test(v.textContent);}),20000,'the profile');
    eq(await f.textContent('#page-patient-record .pd-rod-value'),'In place · removal due '+dayMon+' (year missing)','the profile');
    // 2. Typed in the Encounter: the cursor stays, the whole date is kept.
    await f.evaluate(()=>switchTab('handover'));await f.evaluate(()=>openEncounter('rod9'));await f.waitForSelector('[data-kind="rod"][data-field="present"]',{timeout:15000});await f.check('[data-kind="rod"][data-field="present"]');
    const D='[data-kind="rod"][data-field="due"]',kept=()=>f.evaluate(()=>JasonEncounters.state.draft.stomas[0].rod.due),saves=()=>f.evaluate(()=>window.__saved.length);
    await f.waitForSelector(D);await typeDate(f,D,due);
    eq([await f.inputValue(D),await focused(f)],[due,'due'],'all of the date, and the cursor still in it');
    await until(async()=>await kept()===due,3000,'kept after a short pause');eq(await focused(f),'due','the page did not move away from the field');assert((await f.textContent('#jenc-report')).includes(due),'the report has it');
    if(SHOTS)await shot(page,'rod-typed'+(in2027?'-2027':''));
    // Only the day, then a year of two digits.
    await f.evaluate(()=>document.activeElement.blur());await f.focus(D);
    await typeDate(f,D,plus(7),{year:0,delay:300});await until(async()=>await kept()===plus(7).slice(0,8)+plus(7).slice(8)||(await kept()).slice(5)===plus(7).slice(5),3000,'the day and month changed');
    await f.evaluate(()=>document.activeElement.blur());await typeDate(f,D,due,{year:2});await f.evaluate(()=>document.activeElement.blur());
    eq([await f.inputValue(D),await kept()],[due,due],'"'+due.slice(2,4)+'" is '+due.slice(0,4));
    // Half a year is never kept: back to the date before, and it says so. With no date before, nothing can be saved.
    await typeDate(f,D,plus(8),{year:3});await f.click('#jenc-report');eq([await f.inputValue(D),await kept(),await notes(f)],[due,due,['The date typed was not complete, so it was not changed.']],'an unfinished year');
    await f.fill(D,'');await typeDate(f,D,due,{year:2+1});await f.click('#jenc-save');await page.waitForTimeout(200);
    eq([await f.inputValue(D),await saves()],['',0],'nothing saved');assert(/Choose the planned rod removal date/.test(await f.textContent('#jenc-message')),'the Encounter asks for it');
    eq(await f.evaluate(()=>{const e=document.querySelector('.jenc-actions .jenc-error'),a=e.getBoundingClientRect(),b=document.getElementById('jenc-save').getBoundingClientRect();return [e.textContent,e.getAttribute('role'),document.querySelectorAll('#page-jason-encounters [role=alert]:not(.date-note)').length,b.top-a.bottom>=0&&b.top-a.bottom<40];}),['Choose the planned rod removal date.','alert',1,true],'the reason stands beside the Save button');
    if(SHOTS)await shot(page,'rod-half-typed'+(in2027?'-2027':''));
    // Save pressed straight after the last digit: one press, the whole date.
    await typeDate(f,D,due);await f.click('#jenc-save');await until(async()=>await saves()===1,5000,'saved by one press');
    eq(await f.evaluate(()=>[window.__saved[0].p_impact.patient_patch.rod_removal_date,window.__saved[0].p_snapshot.stomas[0].rod.due,document.querySelectorAll('.jenc-actions .jenc-error').length]),[due,due,0],'saved whole, and the reason is gone');
    // 3. The patient with the year cut off: the Encounter does not save it on; typed again, all is as it should be.
    await f.evaluate(()=>openEncounter('rod10'));await f.waitForFunction(()=>JasonEncounters.state&&JasonEncounters.state.patient&&JasonEncounters.state.patient.id==='rod10');await f.waitForSelector(D);
    await f.fill('#page-jason-encounters textarea[data-note=""]','Made-up note.');await f.click('#jenc-save');await page.waitForTimeout(200);
    eq(await saves(),1,'not saved');assert(/The year of the planned rod removal date is not complete\. Type the date again\./.test(await f.textContent('#jenc-message')),'and it says why');
    await typeDate(f,D,due);await f.click('#jenc-save');await until(async()=>await saves()===2,5000,'saved');
    eq(await f.evaluate(()=>window.__DB.patients.find(p=>p.id==='rod10').rod_removal_date),due,'corrected');
    await f.evaluate(()=>switchTab('handover'));await until(async()=>{const x=await chip('rod10'),y=await chip('rod9');return x&&y&&x[1]==='rod due '+short&&y[1]==='rod due '+short;},15000,'both chips');
    c=await chip('rod10');eq(c[0],short+' · Due in 6 days','the chip counts the days again');eq(await bell(),'No reminders.','no reminder before the day');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const in2027 of [true,false])await test('a rod removal is never announced for a patient who has died, nor after the stoma was reversed; nor the permit, a planned reversal or a siting ('+(in2027?'2027':'current version')+')',async()=>{
    const plus=n=>addDay(TODAY,n),J=JSON.stringify,yday=plus(-1);
    const {page,ctx,errors}=await newPage({user:in2027?JASON:OTHER,viewport:{width:1360,height:900},tweak:db=>{
      const rod=(id,surname,x)=>db.patients.push({id,first_name:'Test',surname,id_card:'70010'+String(db.patients.length).padStart(2,'0')+'M',sex:'Male',date_of_birth:'1958-04-11',followup_status:'active',is_inpatient:false,
        stoma_type:'Loop Ileostomy',stoma_location:'RIF',surgery_date:plus(-9),rod_stoma_uid:'base',rod_removal_date:TODAY,rod_removed_date:null,...x});
      const end=x=>J([{uid:'n1',type:'End Colostomy',location:'LIF',formed_date:plus(-9),...x}]);
      // These still have the rod: today, late, another stoma reversed, and a new rod after an old reversal.
      rod('rk1','Living',{is_inpatient:true,inpatient_ward:'SW2',inpatient_bed:'9',inpatient_since:plus(-10)});rod('rk2','Later',{rod_removal_date:plus(-2)});
      rod('rk3','Otherone',{extra_stomas:end({reversal_date:yday})});
      rod('rk4','Newstoma',{surgery_date:plus(-400),reversal_date:plus(-200),rod_stoma_uid:'n1',extra_stomas:J([{uid:'n1',type:'Loop Colostomy',location:'LIF',formed_date:plus(-9)}])});
      // These do not.
      rod('rx1','Died',{followup_status:'deceased',deceased_date:yday,is_inpatient:true,inpatient_ward:'SW2',inpatient_bed:'10'});rod('rx2','Dateonly',{deceased_date:yday});rod('rx3','Alsodied',{followup_status:'discharged_gozo',extra_statuses:['deceased']});
      rod('rx4','Reversed',{followup_status:'reversed',reversal_date:yday});rod('rx5','Unknownday',{followup_status:'reversed',stoma_operation_history:J([{id:'ev1',kind:'reversal',date:null,date_unknown:true,affected:[{uid:'base',state:'reversed'}]}])});
      rod('rx6','Rodstoma',{reversal_date:yday,extra_stomas:end(),is_inpatient:true,inpatient_ward:'SW2',inpatient_bed:'11',inpatient_since:plus(-10)});rod('rx7','Lateandgone',{rod_removal_date:plus(-20),followup_status:'deceased'});rod('rx12','Markedonly',{followup_status:'reversed'});   // marked at a visit, the date still to be added
      // The other reminders the app makes by itself.
      const none={rod_stoma_uid:null,rod_removal_date:null};
      rod('rk5','Permit',{...none,schedule_five_permit:'in_ward',schedule_five_left_date:plus(-8)});rod('rx8','Permitdied',{...none,schedule_five_permit:'in_ward',schedule_five_left_date:plus(-8),followup_status:'deceased',deceased_date:yday});
      rod('rk6','Plan',{...none,proposed_reversal_date:TODAY});rod('rx9','Plandied',{...none,proposed_reversal_date:TODAY,deceased_date:yday});
      rod('rx10','Sitingdied',{...none,id_card:'7001099M',followup_status:'deceased',deceased_date:yday});
      db.siting_sessions=[{id:'rk7',first_name:'Test',surname:'Sitinghere',id_card:'7001098M',session_date:TODAY,session_slot:'09:00',status:'booked'},{id:'rx11',first_name:'Test',surname:'Sitingdied',id_card:'7001099M',session_date:TODAY,session_slot:'09:30',status:'booked'}];
      for(const id of ['rk1','rx6'])db.clinical_records.push({id:id+'e',patient_id:id,kind:'episode',record_date:plus(-10),is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW2'});
    }});
    page.on('dialog',d=>d.accept());
    let f=page;
    const names=text=>[...String(text).matchAll(/Test ([A-Z][a-z]+)/g)].map(m=>m[1]).filter(n=>!/^(Person|Nurse)/.test(n)).sort(),DUE=['Later','Living','Newstoma','Otherone','Permit','Plan','Sitinghere'];
    if(in2027){
      await openWs(page);await page.click('#v2-alerts');await page.click('#v2-rem');f=await innerReady(page);await until(()=>f.evaluate(()=>document.querySelector('.page.active').id==='page-bell'),10000,'the Reminders page');
    }else{
      // The box that opens by itself in the morning: only what is due today.
      await page.goto(CURRENT+'?stay=1');await page.waitForSelector('#mo.open #mb .rem-popup-scroll',{timeout:20000});
      eq(names(await page.textContent('#mb')),['Living','Newstoma','Otherone','Plan','Sitinghere'],'the pop-up');
      assert(/1 siting appointment and 1 reversal and 3 ROD removals due today\./.test(await page.textContent('#mb .msub')),'its line: '+await page.textContent('#mb .msub'));
      if(SHOTS)await shot(page,'rod-died-popup');
      await page.click('#mb .btn-cancel');await page.click('#bell-btn');
    }
    // The bell, on the list with everything.
    const listed=()=>f.evaluate(()=>{const d=document.createElement('div');d.innerHTML=renderSitingReminderList(sitingReminders.items||[]);return [...d.querySelectorAll('.clinical-reminder-heading')].map(x=>x.textContent.replace(/\s+/g,' ').trim());});
    await until(async()=>(await listed()).length,15000,'the reminders');eq(names((await listed()).join(' ')),DUE,'the bell');
    eq(await f.evaluate(()=>[sitingReminders.items.filter(r=>r.kind!=='flange').length,sitingReminders.handoverError]),[DUE.length,''],'nobody else, and nothing failed');   // the flange of the made-up ward patient is always there
    const seen=names(await f.evaluate(()=>document.getElementById('bell-panel').innerText));assert(!seen.some(n=>/died|Dateonly|^Reversed|Unknownday|Rodstoma|gone|Markedonly/i.test(n)),'on the page: '+seen);
    if(SHOTS)await shot(page,'rod-died-bell'+(in2027?'-2027':''));
    // The one with another stoma stays on the Handover, without the rod.
    if(in2027){await menuPage(page,'handover');await innerShown(page,'handover');}else await f.evaluate(()=>{closeReminderPanel();switchTab('handover');});
    await until(()=>f.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="rk1"] .hv-rodchip')),20000,'the Handover');
    eq(await f.evaluate(()=>['rk1','rx6','rx1'].map(id=>{const r=document.querySelector('#hv-table tr[data-pid="'+id+'"]');return r?!!r.querySelector('.hv-rodchip'):null;})),[true,false,null],'the Rod due chip');
    // Recorded on the profile as a nurse does it: the reminder goes at once, and the line no longer says it is in place.
    const line=()=>f.evaluate(()=>document.querySelector('#page-patient-record .pd-rod-value')?.textContent||''),day=await f.evaluate(d=>fmtShortDate(d),TODAY);
    // An open profile loads again by itself just after a save ("Loading patient card…"): a press then finds no button, so wait and press again.
    const outcome=sel=>until(async()=>{
      if(!await f.evaluate(()=>{if(patientRecordLoading)return false;switchPatientPanel('outcomes');return true;}))return false;
      await f.locator(sel).first().click({timeout:1500});await f.click('#cro-confirm .pf-sc-yes',{timeout:1500});return true;},20000,'the Outcome buttons');
    await f.evaluate(()=>openPatientRecord('rk1'));await until(async()=>await line()==='In place · removal due '+day,20000,'the profile');
    await outcome('.pf-sbtns button:has-text("Deceased")');await f.fill('#cro-date',yday);await f.click('#cro-confirm .pf-sc-ok');
    await until(()=>f.evaluate(()=>window.__DB.patients.find(p=>p.id==='rk1').followup_status==='deceased'),10000,'saved');
    await until(async()=>!names((await listed()).join(' ')).includes('Living'),10000,'the reminder is gone');eq(names((await listed()).join(' ')),DUE.filter(n=>n!=='Living'),'the others stay');
    await until(async()=>await line()==='Removal was planned for '+day,10000,'the line on the profile');
    eq(await f.evaluate(()=>window.__DB.patients.find(p=>p.id==='rk1').rod_removal_date),TODAY,'nothing is wiped from the record');
    // And after a reversal.
    await f.evaluate(()=>openPatientRecord('rk2'));await until(async()=>/overdue$/.test(await line()),20000,'the profile of the second patient');
    await outcome('.pf-sbtn-rev');await f.fill('#cro-date',yday);await f.click('#cro-confirm .pf-sc-ok');
    await until(()=>f.evaluate(d=>window.__DB.patients.find(p=>p.id==='rk2').reversal_date===d,yday),10000,'the reversal saved');
    await until(async()=>!names((await listed()).join(' ')).includes('Later'),10000,'this reminder is gone too');
    // The patient page of 2027 says the same.
    if(in2027)for(const [id,name,want] of [['rk3','Otherone','In place · removal due '],['rx1','Died','Removal was planned for '],['rx6','Rodstoma','Removal was planned for '],['rx5','Unknownday','Removal was planned for '],['rx12','Markedonly','Removal was planned for ']]){
      await page.evaluate(id=>{location.hash='#patient='+id;},id);await until(()=>page.evaluate(n=>(document.querySelector('#workspace')?.textContent||'').includes('Test '+n),name),15000,name);
      eq(await page.evaluate(()=>[...document.querySelectorAll('#workspace .ws-stoma dt')].filter(x=>x.textContent==='Rod').map(x=>x.nextElementSibling.textContent)),[want+day],name+' on the patient page');
    }
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const in2027 of [true,false])await test('Follow-up Planning in January: opens on the new year, and the patients of December are carried over ('+(in2027?'2027':'current version')+')',async()=>{
    for(const at of ['2027-01-04T09:00:00Z','2029-01-04T09:00:00Z']){
      const y=+at.slice(0,4),{page,ctx,errors}=await newPage({user:in2027?JASON:OTHER,at,tweak:db=>{
        db.patients=[['Dec',12,y-1],['Jan',1,y],['Feb',2,y]].map(([surname,m,yr],i)=>({id:'ny'+i,first_name:'Test',surname,id_card:'72000'+i+'M',followup_status:'active',followup_owner:'Common',followup_due_month:m,followup_year:yr}));db.appointments=[];
      }});
      let f=page;if(in2027){await page.goto(PAGE+'#page=staff-audit');f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();}else await page.goto(CURRENT+'?stay=1#tab=staff-audit');
      await until(()=>f.evaluate(()=>/to book/.test(document.getElementById('recall-worklist-count').textContent)).catch(()=>false),20000,'the booking list');
      eq(await f.evaluate(()=>[document.getElementById('followup-year').value,document.getElementById('followup-month').value]),[String(y),'1'],'January of this year');
      eq(await f.evaluate(()=>[...document.querySelectorAll('.bc-list-pat')].map(x=>x.dataset.id)),['ny0','ny1'],'December carried over and first, then January');
      // Another year stays chosen.
      await f.selectOption('#followup-year',String(y-1));await f.selectOption('#followup-month','12');await f.evaluate(()=>loadStaffAudit());
      eq(await f.inputValue('#followup-year'),String(y-1),'the year chosen by the nurse stays');
      eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
    }
  });

  for(const size of [{width:1440,height:900},{width:390,height:844}])await test('Registry: the Sex filter, alone and with Year and a status ('+size.width+' wide)',async()=>{
    const {page,errors,ctx}=await newPage({viewport:size,tweak:db=>{db.patients=[['a','Female','2026'],['b','F','2026'],['c','female ','2025'],['d','Male','2026'],['e','m','2025'],['f',null,'2026'],['g','','2025']]
      .map(([k,sex,y],i)=>({id:'sx'+k,first_name:'Test',surname:'Sex'+k,id_card:'82000'+i+'M',sex,stoma_type:'End Colostomy',surgery_date:y+'-03-01',followup_status:k==='b'?'reversed':'active',reversal_date:k==='b'?'2026-10-01':null}));}});
    await page.goto(PAGE+'#page=patients');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>patientDirectoryRows.length===7).catch(()=>false),20000,'the registry');
    const listed=()=>f.evaluate(()=>[...document.querySelectorAll('#pd-tbody tr')].map(r=>(r.textContent.match(/Sex([a-g])/)||[])[1]).filter(Boolean).sort().join(''));
    const pick=async(id,v)=>{await f.selectOption('#'+id,v);return listed();};
    await until(async()=>await listed()==='abcdefg',10000,'everybody');eq(await pick('pd-sex','Female'),'abc','however it was typed');
    assert(/^3 of 7 /.test(await f.textContent('#pd-count')),'the count follows');
    eq(await pick('pd-year','2026'),'ab','with the year');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'registry-sex-'+size.width+'.png')});
    await f.click('#page-patients .pd-qf[data-qf="active"]');eq(await listed(),'a','and a status');
    eq(await pick('pd-sex','Male'),'d','male');await f.click('#page-patients .pd-qf[data-qf="all"]');await pick('pd-year','all');
    eq([await pick('pd-sex','Male'),await pick('pd-sex','Not recorded'),await pick('pd-sex','all')],['de','fg','abcdefg'],'nobody is lost');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const size of [{width:1100,height:800},{width:390,height:844}])await test('Registry: the titles and the total stay on top while the list is scrolled, in every status ('+size.width+' wide)',async()=>{
    const {page,errors,ctx}=await newPage({viewport:size,tweak:db=>{db.patients=Array.from({length:130},(_,i)=>({id:'fz'+i,first_name:'Test',surname:'Row'+String(i).padStart(3,'0'),id_card:(830000+i)+'M',sex:i%2?'Male':'Female',date_of_birth:'1950-02-03',stoma_type:'End Colostomy',surgery_date:'2026-03-01',
      procedure_performed:'Laparotomy and a long made-up name',findings:'Made-up findings of a fair length',followup_status:i<50?'active':i<90?'deceased':'reversed',deceased_date:i>=50&&i<90?'2026-1'+(i%3)+'-05':null,reversal_date:i>=90?'2026-10-01':null}));}});
    await page.goto(PAGE+'#page=patients');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>/^Total: 130 patients$/.test(document.getElementById('pd-total').textContent)).catch(()=>false),20000,'the total');
    eq(await f.evaluate(()=>+getComputedStyle(document.getElementById('pd-total')).fontWeight>=700),true,'in bold');
    await f.selectOption('#pd-sex','Male');eq(await f.textContent('#pd-total'),'Total: 65 patients','it follows the filters');await f.selectOption('#pd-sex','all');
    // Where the frozen titles are, beside the real columns under them.
    const look=()=>f.evaluate(()=>{const b=document.getElementById('pd-frozen');if(b.hidden)return null;
      const t=[...b.querySelectorAll('th')].map(x=>x.getBoundingClientRect()),r=[...document.querySelectorAll('#pd-table thead th')].map(x=>x.getBoundingClientRect());
      return {top:Math.round(b.firstElementChild.getBoundingClientRect().top),n:t.length===r.length,off:Math.max(...t.map((x,i)=>Math.abs(x.left-r[i].left)+Math.abs(x.width-r[i].width))),total:b.querySelector('.pd-total').textContent,same:b.querySelector('thead').textContent===document.querySelector('#pd-table thead').textContent};});
    for(const [status,total] of [['all',130],['active',50],['deceased',40],['reversed',40]]){
      await f.evaluate(()=>scrollTo(0,0));await f.click('#page-patients .pd-qf[data-qf="'+status+'"]');
      await until(async()=>await look()===null,3000,'not doubled at the start: '+status);
      await f.evaluate(()=>scrollTo(0,document.getElementById('pd-table').getBoundingClientRect().top+scrollY+600));
      const l=await until(look,3000,'titles on top: '+status);
      eq([l.top,l.n,l.off<1.5,l.total,l.same],[0,true,true,'Total: '+total+' patients',true],status+' '+JSON.stringify(l)+(l.off<1.5?'':await f.evaluate(()=>JSON.stringify([...document.querySelectorAll('#pd-frozen th,#pd-table thead th')].map(x=>[x.getBoundingClientRect().left,x.getBoundingClientRect().width].map(Math.round))))));
      const wide=await f.evaluate(()=>{const b=document.getElementById('pd-scroll');b.scrollLeft=150;return b.scrollLeft;});
      if(wide)await until(async()=>(await look()).off<1.5,2000,'they move sideways with the list: '+status);
      if(SHOTS)await page.screenshot({path:path.join(SHOTS,'frozen-'+status+'-'+size.width+'.png')});
      await f.evaluate(()=>{document.getElementById('pd-scroll').scrollLeft=0;});
    }
    // A title on top still sorts.
    await f.evaluate(()=>scrollTo(0,0));await f.click('#page-patients .pd-qf[data-qf="all"]');await f.evaluate(()=>scrollTo(0,document.getElementById('pd-table').getBoundingClientRect().top+scrollY+400));
    await until(look,3000,'on top');await f.click('#pd-frozen th:first-child');
    await until(()=>f.evaluate(()=>/Row129/.test(document.querySelector('#pd-tbody tr').textContent)),3000,'sorted Z to A');
    // So does the Sort button there.
    await f.evaluate(()=>scrollTo(0,document.getElementById('pd-table').getBoundingClientRect().top+scrollY+400));await until(()=>f.evaluate(()=>document.querySelector('#pd-frozen .pd-sort-btn b')?.textContent==='Surname Z–A'&&document.getElementById('pd-frozen').getClientRects().length>0),3000,'the Sort button on top says the order');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'frozen-sort-'+size.width+'.png')});
    await f.selectOption('#pd-frozen .pd-sort-btn select','name:asc');await until(()=>f.evaluate(()=>!/Row129/.test(document.querySelector('#pd-tbody tr').textContent)&&document.getElementById('pd-order-now').textContent==='Surname A–Z'),3000,'sorted A to Z from the top');
    await f.evaluate(()=>scrollTo(0,document.body.scrollHeight));eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const size of [{width:1440,height:900},{width:390,height:844}])await test('Registry: every list is alphabetical by surname, and the Sort button sits beside the total ('+size.width+' wide)',async()=>{
    // [first name, surname]: made-up names with capitals, accents, Maltese letters, an apostrophe, spaces, the same surname twice and no surname.
    const P=[['Zoe','Żeta'],['Ann','zammit'],['Carl','Borg'],['anna','Borg '],['Bea','D\'Amato'],['Dan','Damato'],['Eva','Ħili'],['Finn','Hyzler'],['Gina','Ċini'],['Hugo','Abela'],['Ian',''],['Jo','ABELA']];
    const AZ=['Abela, Hugo','ABELA, Jo','Borg, anna','Borg, Carl','Ċini, Gina','D\'Amato, Bea','Damato, Dan','Ħili, Eva','Hyzler, Finn','zammit, Ann','Żeta, Zoe','Ian'];
    const {page,errors,ctx}=await newPage({viewport:size,tweak:db=>{db.patients=P.map(([first_name,surname],i)=>({id:'az'+i,first_name,surname,id_card:'81000'+i+'M',sex:'Female',stoma_type:'End Colostomy',surgery_date:'2026-03-'+String(28-i).padStart(2,'0'),followup_status:'active'}))
      .concat([['Una','Vella','2026-10-02'],['Max','Abela','2026-10-20'],['Kim','Borg','2026-11-01']].map(([first_name,surname,d],i)=>({id:'dz'+i,first_name,surname,id_card:'81100'+i+'M',stoma_type:'End Colostomy',surgery_date:'2025-03-01',followup_status:'deceased',deceased_date:d})));}});
    await page.goto(PAGE+'#page=patients');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>patientDirectoryRows.length===15).catch(()=>false),20000,'the registry');
    const names=()=>f.evaluate(()=>[...document.querySelectorAll('#pd-tbody .patient-name-avatar-copy>strong')].map(x=>x.textContent)),now=()=>f.evaluate(()=>document.getElementById('pd-order-now').textContent);
    await f.click('#page-patients .pd-qf[data-qf="active"]');eq([await now(),await names()],['Surname A–Z',AZ],'by surname from the start');
    const at=await f.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),t=r('#pd-total'),b=r('.pd-sort-btn'),s=r('#pd-order');return [Math.abs((t.top+t.bottom)/2-(b.top+b.bottom)/2)<4,b.left>t.right&&b.left-t.right<30,s.width>=b.width-3&&s.height>=b.height-3,document.querySelectorAll('.pd-toolbar #pd-order').length,document.documentElement.scrollWidth<=innerWidth];});
    eq(at,[true,true,true,0,true],'beside the total, pressed anywhere on it, and not among the filters');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'sort-'+size.width+'.png')});
    await f.selectOption('#pd-order','name:desc');eq([await now(),await names()],['Surname Z–A',AZ.slice(0,11).reverse().concat('Ian')],'Z to A, no surname still last');
    await f.selectOption('#pd-order','firstname:asc');eq([await now(),(await names()).slice(0,4)],['First name A–Z',['Ann zammit','anna Borg','Bea D\'Amato','Carl Borg']],'by first name, written first');
    await f.click('#pd-table th[title="Sort by Surgery Date"]');eq([await now(),(await names())[0]],['Surgery Date ▲','ABELA, Jo'],'a title says itself on the button');
    await f.click('#pd-table th[title="Sort by Surgery Date"]');eq([await now(),(await names())[0],await f.evaluate(()=>document.querySelectorAll('#pd-order option').length)],['Surgery Date ▼','Żeta, Zoe',5],'and its direction');
    await f.selectOption('#pd-order','name:asc');eq([await names(),await f.evaluate(()=>document.querySelectorAll('#pd-order option').length)],[AZ,4],'back to surname');
    await f.click('#page-patients .pd-qf[data-qf="all"]');eq((await names()).slice(0,4),['Abela, Hugo','ABELA, Jo','Abela, Max','Borg, anna'],'All Patients together, in one order');
    await f.click('#page-patients .pd-qf[data-qf="deceased"]');eq(await names(),['Borg, Kim','Abela, Max','Vella, Una'],'Deceased: inside each month');
    await f.selectOption('#pd-order','name:desc');eq(await names(),['Borg, Kim','Vella, Una','Abela, Max'],'and Sort works there too');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const [w,hi] of [[1680,900],[1536,730],[1280,800],[1100,800],[820,1100],[390,844]])await test('every page: Back and Refresh data in the top bar beside the search, Back in its own colour; the title with the time beside it ('+w+' wide)',async()=>{
    const {page,errors,ctx}=await newPage({viewport:{width:w,height:hi}});await openWs(page);
    eq(await page.isVisible('.v2-back'),false,'the first page has nothing to go back to');eq(await page.isVisible('.v2-refresh'),true,'Refresh data on Today');
    for(const at of ['#page=patients','#page=handover','#page=annual-report','#appointments']){
      await page.evaluate(h=>{location.hash=h;},at);await until(()=>page.evaluate(()=>!document.getElementById('v2-back').hidden),8000,'Back shows '+at);await page.waitForTimeout(500);
      const l=await page.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),mid=x=>(x.top+x.bottom)/2,near=(a,b)=>Math.abs(mid(a)-mid(b))<8,h=r('.v2-pagehead h1'),b=r('.v2-back'),f=r('.v2-refresh'),n=r('#ws-data-note'),s=r('#v2-search'),t=r('#v2-theme'),w=r('#v2-new'),top=r('.v2-top'),main=document.querySelector('main').getBoundingClientRect(),c=getComputedStyle(document.querySelector('.v2-back'));
        return {bar:[s,b,f,t,w].every(x=>near(x,b)),order:s.right<=b.left&&b.right<=f.left&&f.right<=t.left,tall:[b,f].every(x=>Math.round(x.height)===Math.round(t.height)),room:Math.round(s.width),inside:w.right<=innerWidth,
          phone:[f,t,w].every(x=>near(x,b))&&b.right<=f.left&&b.width>=70&&s.top>=b.bottom&&s.width>=innerWidth-50&&s.height<52,title:near(h,n)&&n.left>h.right&&n.left-h.right<=30,near:h.top-top.bottom<32,colour:c.backgroundColor,words:c.color,other:getComputedStyle(document.querySelector('.v2-refresh')).backgroundColor!==c.backgroundColor,
          said:document.querySelector('.v2-refresh').getAttribute('aria-label'),one:[document.querySelectorAll('.v2-back').length,document.querySelectorAll('.v2-refresh').length,document.querySelectorAll('.v2-datanote').length].join(),
          note:/^Data loaded \d\d:\d\d$/.test(document.getElementById('ws-data-note').textContent),wide:document.documentElement.scrollWidth<=innerWidth,crumb:/Workspace \//.test(document.body.innerText)};});
      eq([l.title,l.near,l.colour,l.words,l.other,l.said,l.one,l.note,l.wide,l.crumb],[true,true,'rgb(194, 65, 12)','rgb(255, 255, 255)',true,'Refresh data','1,1,1',true,true,false],at+' '+JSON.stringify(l));
      if(w<=400)eq(l.phone,true,'Back, Refresh data and the other buttons on one line, the search under them: '+at);
      else eq([l.bar,l.order,l.tall,l.inside,l.room>=(w>=1500?480:w>=1100?250:110)],[true,true,true,true,true],'search, Back, Refresh data, then the other buttons, on one line: '+at+' '+JSON.stringify(l));
      if(w>=1100&&at==='#page=patients')eq(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight+1),true,'the page fits the screen: only the list scrolls');
      if(SHOTS)await page.screenshot({path:path.join(SHOTS,'head-'+at.replace(/\W/g,'')+'-'+w+'.png')});
    }
    // They work from there: Back to the page before, Refresh data reads the page again.
    await page.click('.v2-back');await titled(page,'Annual Report');await page.click('.v2-refresh');await until(()=>page.evaluate(()=>/Data refreshed/.test(document.body.innerText)),8000,'read again');eq(await page.textContent('#v2-h1'),'Annual Report','the same page');
    eq(errors,[],'page errors');await ctx.close();
  });

  for(const [w,lines] of [[1680,1],[1440,1],[1280,2],[390,4]])await test('Registry: the number boxes come first, in one line on a computer ('+w+' wide)',async()=>{
    const {page,ctx}=await newPage({viewport:{width:w,height:900},tweak:db=>{db.patients.forEach((p,i)=>{if(i===3)p.followup_status='paused';if(i===4)Object.assign(p,{followup_status:'discharged_gozo',deceased_date:'2026-11-02'});});}});
    await page.goto(PAGE+'#page=patients');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>/^Total: /.test(document.getElementById('pd-total').textContent)).catch(()=>false),20000,'the registry');
    const l=await f.evaluate(()=>{const s=document.getElementById('pd-summary'),k=[...s.querySelectorAll('.annual-kpi')],r=k.map(x=>x.getBoundingClientRect());
      return {n:k.length,lines:new Set(r.map(x=>Math.round(x.top))).size,top:Math.round(r[0].top)<=24,
        over:k.filter(x=>x.scrollWidth>x.clientWidth+1||[...x.querySelectorAll('.ak-label,.ak-value')].some(y=>y.scrollWidth>y.clientWidth+1)).map(x=>x.textContent.trim()),
        said:k.every(x=>x.title&&x.title===x.querySelector('.ak-sub').textContent),numberFirst:k.every(x=>x.querySelector('.ak-value').getBoundingClientRect().top<x.querySelector('.ak-label').getBoundingClientRect().top),
        wide:document.documentElement.scrollWidth<=innerWidth,note:/recorded as having died/.test(document.getElementById('pd-status-note').textContent),
        order:['pd-summary','pd-search','pd-status-note','pd-total'].map(i=>document.getElementById(i).getBoundingClientRect().top).every((t,i,a)=>!i||t>a[i-1]),imports:document.querySelectorAll('#page-patients .pd-import').length};});
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'boxes-'+w+'.png')});
    eq(l,{n:11,lines,top:true,over:[],said:true,numberFirst:true,wide:true,note:true,order:true,imports:1},'the boxes');
    const head=await page.evaluate(()=>{const a=document.getElementById('v2-h1').getBoundingClientRect(),b=document.getElementById('ws-data-note').getBoundingClientRect();return Math.abs((a.top+a.bottom)/2-(b.top+b.bottom)/2)<12;});
    eq(head,true,'the title and the time the data was read on one line');
    await f.click('.pd-import');await until(()=>f.evaluate(()=>/import/i.test(document.getElementById('mb').textContent)),4000,'Import from file opens');await ctx.close();
  });

  for(const [w,rows] of [[1440,1],[1280,1],[1100,2],[390,5]])await test('Registry: the filters are in one neat row ('+w+' wide)',async()=>{
    const {page,ctx}=await newPage({viewport:{width:w,height:900}});
    await page.goto(PAGE+'#page=patients');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>/^Total: /.test(document.getElementById('pd-total').textContent)).catch(()=>false),20000,'the registry');
    const l=await f.evaluate(()=>{const bar=document.querySelector('#page-patients .pd-one-row'),b=bar.getBoundingClientRect(),c=[...bar.querySelectorAll('input,select')],r=c.map(x=>x.getBoundingClientRect());
      return {n:c.length,rows:new Set(r.map(x=>Math.round(x.top))).size,inside:r.every(x=>x.left>=b.left&&x.right<=b.right+1),names:[...bar.querySelectorAll('label')].map(x=>x.textContent),
        cut:[...bar.querySelectorAll('label')].filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.textContent)};});
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'one-row-'+w+'.png')});
    eq(l,{n:8,rows,inside:true,names:['Search','Owner','Locality','Stoma type','Year','Sex','Age','Records'],cut:[]},'the filters');await ctx.close();
  });

  await test('Registry: every outcome list shows the operation of the profile, without Findings',async()=>{
    const OUT=[['deceased','deceased_date'],['reversed','reversal_date'],['discharged_gozo','discharged_gozo_date'],['relocated_overseas','relocated_overseas_date']];
    const LONG='Neonatal made-up operation with a long description that must be readable in the list too';
    const {page,errors,ctx}=await newPage({viewport:{width:1440,height:900},tweak:db=>{db.patients=OUT.flatMap(([status,day],i)=>{
      const closed=status==='reversed'?{reversal_date:'2026-12-01'}:{};
      const P=(n,o)=>({id:'op'+i+n,first_name:'Test',surname:'Op'+i+n,id_card:(840000+i*10+n)+'M',sex:'Female',date_of_birth:'1950-02-03',stoma_type:'End Colostomy',surgery_date:'2026-03-01',followup_status:status,[day]:'2026-12-01',...o});
      return [P(0,{procedure_performed:'Made-up top field'}),P(1,{findings:'Made-up older field'}),
        P(2,{surgery_date:null,stoma_type:null,extra_stomas:[{uid:'x'+i,type:'End colostomy',formed_date:'2026-03-01',...closed,operation:LONG}]}),
        P(3,{extra_stomas:[{uid:'y'+i,type:'Loop ileostomy',formed_date:'2026-05-01',...closed,operation:'Made-up later stoma'},{uid:'z'+i,type:'End ileostomy',formed_date:'2026-03-01',...closed,operation:'Made-up same day'}]}),P(4,{})];});}});
    await page.goto(PAGE+'#page=patients');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>/20 patients/.test(document.getElementById('pd-total').textContent)).catch(()=>false),20000,'the registry');
    for(const [i,[status]] of OUT.entries()){
      await f.evaluate(s=>{const b=document.querySelector('#page-patients .pd-qf[data-qf="'+s+'"]');if(b)b.click();else{const e=document.getElementById('pd-status');e.value=s;e.dispatchEvent(new Event('change',{bubbles:true}));}},status);
      const seen=await until(()=>f.evaluate(()=>{const th=[...document.querySelectorAll('#pd-table thead th')].map(x=>x.textContent.replace(/[⇅▲▼]/g,'').trim()),at=th.indexOf('Operation Performed'),rows=[...document.querySelectorAll('#pd-tbody tr.pd-click-row')];
        return at>0&&rows.length===5&&{find:th.some(t=>/Findings/.test(t)),cells:rows.every(r=>r.cells.length===th.length),
          ops:Object.fromEntries(rows.map(r=>[r.textContent.match(/Op\d(\d)/)[1],r.cells[at].textContent.trim()])),wide:Math.max(...rows.map(r=>r.cells[at].querySelector('.pd-op')).filter(Boolean).map(e=>e.scrollHeight-e.clientHeight))};}),5000,'the list '+status);
      eq(seen,{find:false,cells:true,ops:{0:'Made-up top field',1:'Made-up older field',2:LONG,3:'Made-up later stoma',4:'—'},wide:0},status);
      if(SHOTS)await page.screenshot({path:path.join(SHOTS,'operation-'+status+'.png')});
      if(!i){await f.fill('#pd-search','neonatal');await until(()=>f.evaluate(()=>document.querySelectorAll('#pd-tbody tr.pd-click-row').length===1),4000,'found by its operation');await f.fill('#pd-search','');}
    }
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  await test('Registry: the list shows the latest surgery, the same as the top of the patient profile',async()=>{
    const S=(uid,type,formed_date,operation,o)=>({uid,type,formed_date,operation,...o});
    const first={surgery_date:'2013-08-24',stoma_type:'End ileostomy',procedure_performed:'Made-up first'};
    const P=[['la0',{...first}],
      ['la1',{...first,reversal_date:'2026-06-11',extra_stomas:[S('n1','Loop Colostomy','2026-06-11','Made-up latest')]}],
      ['la2',{...first,extra_refashionings:[{uid:'r2',type:'End ileostomy',formed_date:'2025-05-05',operation:'Made-up refashioning'}]}],
      ['la3',{...first,extra_stomas:[S('n3','Loop Colostomy','2018-01-02','Made-up second',{reversal_date:'2019-03-04'})]}],
      ['la4',{...first,reversal_date:'2014-01-01',extra_stomas:[S('n4','Loop ileostomy','2024-01-10','Made-up again',{reversal_date:'2024-03-10'})],followup_status:'reversed'}],
      ['la5',{...first,reversal_date:'2014-01-01',extra_stomas:[S('n5','End Colostomy','2026-01-01','Made-up last')],followup_status:'deceased',deceased_date:'2026-01-31'}]];
    const {page,errors,ctx}=await newPage({viewport:{width:1440,height:900},tweak:db=>{db.patients=P.map(([id,o],i)=>({id,first_name:'Test',surname:id.toUpperCase(),id_card:'86000'+i+'M',sex:'Female',date_of_birth:'1950-02-03',followup_status:'active',...o}));}});
    await page.goto(PAGE+'#page=patients');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>patientDirectoryRows.length===6).catch(()=>false),20000,'the registry');
    const list=()=>f.evaluate(()=>{const th=[...document.querySelectorAll('#pd-table thead th')].map(x=>x.textContent.replace(/[⇅▲▼]/g,'').trim());
      return Object.fromEntries([...document.querySelectorAll('#pd-tbody tr')].filter(r=>/LA\d/.test(r.textContent)).map(r=>[r.textContent.match(/LA\d/)[0],Object.fromEntries(th.map((t,i)=>[t,r.cells[i]?.textContent.trim()]))]));});
    const all=await list();
    eq(Object.fromEntries(Object.entries(all).map(([k,v])=>[k,[v['Surgery Date'],v['Stoma Type']]])),{LA0:['24 Aug 2013','End ileostomy'],LA1:['11 Jun 2026','Loop Colostomy'],LA2:['05 May 2025','End ileostomy'],LA3:['24 Aug 2013','End ileostomy'],LA4:['10 Jan 2024','Loop ileostomy'],LA5:['01 Jan 2026','End Colostomy']},'the latest surgery');
    // Filters and order follow what the list shows.
    await f.selectOption('#pd-year','2026');eq(Object.keys(await list()),['LA1','LA5'],'Year');eq(await f.evaluate(()=>[...document.querySelectorAll('#pd-year option')].map(o=>o.value)),['all','2026','2025','2024','2013'],'the years of the list');
    await f.selectOption('#pd-stomagroup','Ileostomy');eq(Object.keys(await list()),[],'Year and Stoma type of the same surgery');await f.selectOption('#pd-year','all');await f.selectOption('#pd-stomagroup','all');
    await f.click('#pd-table th[title="Sort by Surgery Date"]');await f.click('#pd-table th[title="Sort by Surgery Date"]');eq(Object.keys(await list()).slice(0,4),['LA1','LA5','LA2','LA4'],'newest surgery first');await f.selectOption('#pd-order','name:asc');
    await f.click('#page-patients .pd-qf[data-qf="reversed"]');const r=(await list()).LA4;
    eq([r['Surgery Date'],r['Operation Performed'],r['Reversal Date'],r['Age at stoma'],r['Stoma days']],['10 Jan 2024','Made-up again','10 Mar 2024','73','60'],'Reversal: one surgery across the row');
    await f.click('#page-patients .pd-qf[data-qf="deceased"]');const d=(await list()).LA5;
    eq([d['Surgery Date'],d['Operation Performed'],d['Stoma Type'],d['Age at stoma'],d['Stoma days']],['01 Jan 2026','Made-up last','End Colostomy','75','30'],'Deceased: one surgery across the row');
    await f.click('#page-patients .pd-qf[data-qf="all"]');
    // The profile says the same.
    for(const [id] of P){
      await f.evaluate(id=>openPatientRecord(id),id);
      const top=await until(()=>f.evaluate(id=>{const b=[...document.querySelectorAll('#page-patient-record .pd-identity-clinical .pd-identity-surgery:not(.pd-latest-op)')].filter(x=>!x.closest('.pd-earlier-stomas'))[0];if(!b||String(clrState.patient?.id)!==id)return false;
        const v=n=>[...b.querySelectorAll('.pd-identity-field')].find(x=>x.querySelector('dt').textContent===n)?.querySelector('dd').textContent.trim();return [v('Surgery date (performed)'),v('Stoma type'),v('Operation performed')];},id).catch(()=>false),15000,'the profile '+id);
      eq(top.slice(0,2),[all[id.toUpperCase()]['Surgery Date'],all[id.toUpperCase()]['Stoma Type']],'the same as the profile '+id);
      eq(top[2],await f.evaluate(id=>registryOperationText(patientDirectoryRows.find(p=>p.id===id)),id),'and the operation '+id);
    }
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  await test('New Patients and Operated Outside MDH: the operation of the profile, without a findings column',async()=>{
    const {page,errors,ctx}=await newPage({viewport:{width:1440,height:900},tweak:db=>{db.patients=[false,true].flatMap((out,i)=>{
      const P=(n,o)=>({id:'nw'+i+n,first_name:'Test',surname:'Nw'+i+n,id_card:(850000+i*10+n)+'M',sex:'Female',date_of_birth:'1950-02-03',stoma_type:'End Colostomy',surgery_date:'2026-03-01',followup_status:'active',operated_abroad:out,...o});
      return [P(0,{procedure_performed:'Made-up operation',findings:'Made-up findings'}),P(1,{findings:'Made-up older field'}),
        P(2,{surgery_date:null,stoma_type:null,extra_stomas:[{uid:'x'+i,type:'End colostomy',formed_date:'2026-03-01',operation:'Made-up on the stoma'}]}),
        P(3,{initial_stomas:[{uid:'m'+i,type:'Loop ileostomy',operation:'Made-up on the second stoma'}]}),
        P(4,{stoma_operation_history:[{uid:'e'+i,kind:'new',date:'2026-03-01',operation:'Made-up in the history'}]}),
        P(5,{procedure_performed:'Made-up first',extra_refashionings:[{uid:'r'+i,type:'End colostomy',formed_date:'2026-06-01',operation:'Made-up refashioning'}]}),P(6,{})];});}});
    for(const [i,tab] of ['new-patients','operated-outside-mdh'].entries()){
      await page.goto('about:blank');await page.goto(PAGE+'#page='+tab);const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
      const body=i?'#np-outside-body':'#np-body';
      const seen=await until(()=>f.evaluate(body=>{const th=[...document.querySelectorAll(body+' table.np thead th')].map(x=>x.textContent.trim()),rows=[...document.querySelectorAll(body+' table.np tbody tr')],at=th.indexOf('Operation Performed');
        return rows.length===7&&{last:th.at(-1),cells:rows.every(r=>r.cells.length===th.length),ops:Object.fromEntries(rows.map(r=>[r.textContent.match(/Nw\d(\d)/)[1],r.cells[at].textContent.trim()]))};},body).catch(()=>false),20000,'the list '+tab);
      eq([seen.last,seen.cells],['Stoma Type',true],'no findings or comments column');
      const five=seen.ops[5];delete seen.ops[5];
      eq(seen.ops,{0:'Made-up operation — Made-up findings',1:'Made-up older field',2:'Made-up on the stoma',3:'Made-up on the second stoma',4:'Made-up in the history',6:'—'},tab);
      eq(/Made-up refashioning/.test(five)&&/Made-up first/.test(five),true,'a refashioning shows its own operation: '+five);
      if(SHOTS)await page.screenshot({path:path.join(SHOTS,tab+'.png')});
    }
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const in2027 of [true,false])await test('Palliative care & referrals: recorded on the profile, listed in the Registry while the patient is active ('+(in2027?'2027':'current version')+')',async()=>{
    const ref=(profession,o)=>({id:'r-'+profession,profession,referred_on:'2026-11-02',referred_by:'Test Nurse',seen:false,seen_on:'',seen_by:'',...o}),PAL=ref('Palliative care',{seen:true,seen_on:'2026-11-05'});
    const {page,errors}=await newPage({user:in2027?JASON:OTHER,viewport:{width:1360,height:900},tweak:db=>{
      const P=(id,o)=>db.patients.push({id,first_name:'Test',surname:id,id_card:id.replace(/\D/g,'')+'M',sex:'Male',locality:'Mosta',date_of_birth:'1950-02-03',consultant:'Mr. T. Sample',surgery_date:'2025-03-01',stoma_type:'End Colostomy',procedure_performed:'Made-up operation',followup_status:'active',is_inpatient:false,...o});
      P('Pal81001',{support_referrals:[ref('Dietitian')]});P('Pal81002',{support_referrals:JSON.stringify([PAL])});
      P('Pal81003',{support_referrals:[PAL],followup_status:'deceased',deceased_date:'2026-12-01'});P('Pal81004',{support_referrals:[PAL],followup_status:'reversed',reversal_date:'2026-12-01'});
      P('Pal81005',{support_referrals:[PAL],followup_status:'discharged_gozo'});P('Pal81006',{support_referrals:[PAL],followup_status:'paused'});
      P('Pal81007',{support_referrals:[ref('Psychologist')]});P('Pal81008',{support_referrals:[PAL],followup_status:'relocated_overseas'});
    }});
    let f=page;if(in2027){await page.goto(PAGE+'#page=patients');f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();}else await page.goto(CURRENT+'?stay=1#tab=patients');
    await until(()=>f.evaluate(()=>patientDirectoryRows.length>0&&!!window.JasonEncounters?.palliative).catch(()=>false),20000,'the registry');
    const listed=()=>f.evaluate(()=>[...document.querySelectorAll('#pd-tbody tr')].map(r=>(r.textContent.match(/Pal\d+/)||[''])[0]).filter(Boolean));
    eq(await f.evaluate(()=>[...document.querySelectorAll('#page-patients .pd-qf')].slice(0,4).map(b=>b.textContent.trim())),['All Patients','Active','Palliative care','Reversal'],'the button is beside Active');
    // One look for every filter button: outline and words in its own colour, filled when chosen.
    eq(await f.evaluate(()=>{const b=[...document.querySelectorAll('#page-patients .pd-qf')];b.forEach(x=>x.style.transition='none');const c=b.map(x=>{const s=getComputedStyle(x);return [s.borderTopColor,x.classList.contains('active')?s.backgroundColor:s.color];});return [b.length,c.every(x=>x[0]===x[1]),new Set(c.map(x=>x[0])).size];}),[8,true,8],'eight buttons, eight colours, one look');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'filters'+(in2027?'-2027':'')+'.png')});
    // Filters set before do not count in the Palliative care list, where the whole box is gone; they come back after.
    await f.fill('#pd-search','Pal81007');await f.selectOption('#pd-owner','Lorraine');await f.selectOption('#pd-age','0-17');
    await f.click('.pd-qf[data-qf="palliative"]');eq(await listed(),['Pal81002'],'only the active patient');
    eq(await f.evaluate(()=>[document.querySelector('#pd-tbody .pd-pal-tag').textContent,/Set due/.test(document.getElementById('pd-tbody').textContent)]),['Seen by palliative team',false],'referred or seen: no date and no due month');
    eq(await f.isVisible('#page-patients .pd-toolbar'),false,'no filters');
    await f.click('#page-patients .pd-qf[data-qf="all"]');eq([await f.isVisible('#page-patients .pd-toolbar'),await f.inputValue('#pd-search')],[true,'Pal81007'],'the filters are back');
    await f.fill('#pd-search','');await f.selectOption('#pd-owner','all');await f.selectOption('#pd-age','all');
    // Each patient who left the list keeps the tag on the profile.
    for(const id of ['Pal81003','Pal81004','Pal81005','Pal81006','Pal81008']){await f.evaluate(id=>openPatientRecord(id),id);
      await until(()=>f.evaluate(id=>!patientRecordLoading&&clrState.patient?.id===id&&/Seen by palliative team/.test(document.querySelector('.pd-referral-chip.is-palliative')?.textContent||''),id).catch(()=>false),15000,id+' keeps the tag');}
    // On the profile: one window for all referrals.
    const ready=()=>until(()=>f.evaluate(()=>!patientRecordLoading&&!!document.querySelector('.pd-referral-open')).catch(()=>false),20000,'the profile');
    await f.evaluate(()=>openPatientRecord('Pal81001'));await ready();
    await f.click('.pd-referral-open');await f.waitForSelector('.prf-row');
    eq(await f.evaluate(()=>[...document.querySelectorAll('.prf-pick')].map(b=>b.textContent.replace('＋ ',''))),['Psychiatrist','Psychologist','Doctor / surgeon','Social worker'],'who we refer to: not the dietitian, still waiting, and never palliative care');
    await f.click('[data-prf-add="Psychiatrist"]');
    eq(await f.evaluate(()=>{const r=document.querySelector('.prf-row.is-palliative');return [r.querySelectorAll('input[type=date]').length,[...r.querySelectorAll('.prf-seen')].map(x=>x.textContent.trim()).join('|'),r.querySelector('input:checked').value];}),[0,'No|Referred by the doctors|Seen by palliative team',''],'two choices and no dates');
    await f.check('.prf-row.is-palliative input[value="referred"]');await f.check('.prf-row.is-palliative input[value="seen"]');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'palliative-window'+(in2027?'-2027':'')+'.png')});
    await f.fill('.prf-row:nth-of-type(3) [data-f="referred_on"]','');await f.click('#prf-save');
    eq(/choose the day of the referral/.test(await f.textContent('#prf-msg')),true,'a date is needed');
    await f.fill('.prf-row:nth-of-type(3) [data-f="referred_on"]',TODAY);
    // Another nurse ticks the dietitian Seen meanwhile: it is kept.
    await f.evaluate(()=>{const p=window.__DB.patients.find(x=>x.id==='Pal81001');p.support_referrals=[{...p.support_referrals[0],seen:true,seen_on:'2026-11-09'}];});
    await f.click('#prf-save');await until(()=>f.evaluate(()=>!document.getElementById('mo').classList.contains('open')),8000,'saved');
    eq(await f.evaluate(()=>window.__DB.patients.find(x=>x.id==='Pal81001').support_referrals.map(r=>[r.profession,r.seen,!!r.referred_by])).then(x=>x.sort()),[['Dietitian',true,true],['Palliative care',true,false],['Psychiatrist',false,true]],'what is kept');
    // The profile loads again after a save, so everything is read in one go.
    await until(()=>f.evaluate(()=>{const e=document.querySelector('.psm-identity-row button[onclick*="openPatientDatesModal"]'),b=e?.nextElementSibling,c=b?.nextElementSibling;
      if(patientRecordLoading||!b?.matches('.pd-referral-open')||!c?.matches('.pd-referral-chips')||c.children.length!==3)return false;
      const bg=x=>getComputedStyle(c.querySelector(x)).backgroundColor;
      return c.querySelector('.is-palliative').textContent==='⚑ Seen by palliative team'&&bg('.is-palliative.is-seen')==='rgb(250, 232, 255)'&&bg('.is-seen:not(.is-palliative)')==='rgb(254, 226, 226)'&&bg(':scope > :not(.is-seen)')==='rgb(220, 38, 38)';}),10000,'Edit details, the button, then three tags, palliative care in its own colour');
    await f.waitForSelector('.pd-referral-chip.is-palliative');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'palliative-profile'+(in2027?'-2027':'')+'.png')});
    await f.evaluate(()=>{switchTab('patients');setPatientQuickFilter('palliative');});
    await until(async()=>JSON.stringify(await listed())==='["Pal81001","Pal81002"]',15000,'now listed');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'palliative-list'+(in2027?'-2027':'')+'.png')});
    // Any other status takes the patient off; the referral stays on record.
    await f.evaluate(async()=>{await updatePatientTolerant('Pal81002',{followup_status:'deceased',deceased_date:TODAY});await loadPatientDirectory();});
    await until(async()=>JSON.stringify(await listed())==='["Pal81001"]',15000,'the deceased patient leaves');
    eq(await f.evaluate(()=>String(window.__DB.patients.find(x=>x.id==='Pal81002').support_referrals).includes('Palliative')),true,'the referral is kept');
    await f.evaluate(()=>openPatientRecord('Pal81002'));await until(()=>f.evaluate(()=>!patientRecordLoading&&clrState.patient?.id==='Pal81002'&&!!document.querySelector('.pd-referral-chip')).catch(()=>false),20000,'the closed record');
    eq(await f.evaluate(()=>!!document.querySelector('.pd-referral-open')),false,'a closed record has no button');
    // Entered by mistake: removed, on a phone too.
    await page.setViewportSize({width:390,height:844});
    await f.evaluate(()=>openPatientRecord('Pal81001'));await until(()=>f.evaluate(()=>clrState.patient?.id==='Pal81001'&&!patientRecordLoading&&!!document.querySelector('.pd-referral-open')).catch(()=>false),20000,'the profile again');
    await f.click('.pd-referral-open');await f.waitForSelector('.prf-row');
    eq(await f.evaluate(()=>{const m=document.getElementById('mb');return m.scrollWidth<=m.clientWidth+1;}),true,'fits a phone');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'palliative-phone'+(in2027?'-2027':'')+'.png')});
    await f.check('.prf-row.is-palliative input[value=""]');await f.click('#prf-save');
    await until(()=>f.evaluate(()=>window.__DB.patients.find(x=>x.id==='Pal81001').support_referrals.length===2),8000,'removed');
    await f.evaluate(()=>{switchTab('patients');setPatientQuickFilter('palliative');});await until(async()=>(await listed()).length===0,15000,'off the list');
    eq(errors,[],'no errors');
  });
  for(const in2027 of [true,false])await test('Incomplete records: what is missing is filled in and saved on the list itself ('+(in2027?'2027':'current version')+')',async()=>{
    const {page,ctx,errors}=await newPage({user:in2027?JASON:OTHER,tweak:db=>{
      db.firms=[{id:'f1',name:'Mr. T. Sample'},{id:'f2',name:'Ms. A. Example'}];
      db.patients.forEach(p=>Object.assign(p,{sex:p.sex||'Female',locality:p.locality||'Mosta',date_of_birth:p.date_of_birth||'1950-01-01',consultant:p.consultant||'Mr. T. Sample',surgery_date:p.surgery_date||'2024-01-01',stoma_type:p.stoma_type||'End Colostomy',procedure_performed:p.procedure_performed||'Made-up operation'}));
      const P=(id,o)=>db.patients.push({id,first_name:'Test',surname:id,id_card:id.replace(/\D/g,'')+'M',sex:'Male',locality:'Mosta',date_of_birth:'1950-02-03',consultant:'Mr. T. Sample',surgery_date:'2019-03-01',stoma_type:'End Colostomy',procedure_performed:'Made-up operation',followup_status:'active',is_inpatient:false,...o});
      P('Inc71001',{consultant:null});P('Inc71002',{consultant:null,procedure_performed:null,surgery_date:'2019-04-01'});
      P('Inc71003',{date_of_birth:null,surgery_date:'2019-05-01'});P('Inc71004',{consultant:null,surgery_date:'2019-06-01'});
      P('Inc71005',{sex:null,locality:null,surgery_date:'2019-07-01'});
    }});
    let f=page;if(in2027){await page.goto(PAGE+'#page=data-analysis');f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();}else await page.goto(CURRENT+'?stay=1#tab=data-analysis');
    await until(()=>f.evaluate(()=>dataAnalysisRows.length>0&&firmList.length>0).catch(()=>false),20000,'the registry');
    await f.evaluate(()=>openIncompleteList('year',2019));
    const row=id=>`[data-inc-patient="${id}"]`,ids=()=>f.evaluate(()=>[...document.querySelectorAll('[data-inc-patient]')].map(r=>r.dataset.incPatient));
    const rec=(id,keys)=>f.evaluate(([id,keys])=>{const p=window.__DB.patients.find(x=>x.id===id);return keys.map(k=>p[k]??null);},[id,keys]);
    eq(await ids(),['Inc71001','Inc71002','Inc71003','Inc71004','Inc71005'],'the patients of 2019');
    eq(await f.evaluate(()=>[...document.querySelectorAll('[data-inc-patient]')].map(r=>[...r.querySelectorAll('[data-inc-field]')].map(x=>x.dataset.incField).join())),['consultant','consultant,procedure_performed','date_of_birth','consultant','sex,locality'],'a box only for what is missing');
    eq(await f.isDisabled(row('Inc71001')+' .inc-save'),true,'nothing to save yet');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'incomplete'+(in2027?'-2027':'')+'.png')});
    // On a phone nothing sticks out sideways.
    const size=page.viewportSize();await page.setViewportSize({width:390,height:844});
    eq(await f.evaluate(()=>{const l=document.querySelector('.inc-list-scroll');return l.scrollWidth<=l.clientWidth+1;}),true,'fits a phone');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'incomplete-phone'+(in2027?'-2027':'')+'.png')});
    await page.setViewportSize(size);
    // Copy ID copies that patient's number and nothing else happens.
    await f.evaluate(()=>{Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async t=>{window.__copied=t;}}});});
    await f.click(row('Inc71003')+' .pd-id-copy');
    eq([await f.evaluate(()=>window.__copied),await f.textContent(row('Inc71003')+' .pd-id-copy'),(await ids()).length],['71003M','Copied ✓',5],'Copy ID');
    // A firm chosen on one line stays while another line is saved and the list is refreshed behind it.
    await f.selectOption(row('Inc71004')+' select','Ms. A. Example');
    const before=ctx.pages().length;
    await f.selectOption(row('Inc71001')+' select','Mr. T. Sample');await f.click(row('Inc71001')+' .inc-save');
    await until(async()=>!(await ids()).includes('Inc71001'),8000,'the line leaves the list');
    eq(await rec('Inc71001',['consultant','surname','surgery_date','stoma_type']),['Mr. T. Sample','Inc71001','2019-03-01','End Colostomy'],'saved, nothing else changed');
    await f.evaluate(()=>loadDataAnalysis({background:true}));
    eq(await f.inputValue(row('Inc71004')+' select'),'Ms. A. Example','the choice not saved yet is kept');
    eq([ctx.pages().length,await f.textContent('#inc-left')],[before,'4'],'no profile opened, one fewer to do');
    // One of two details: the line stays with the other one.
    await f.selectOption(row('Inc71002')+' select','Mr. T. Sample');await f.click(row('Inc71002')+' .inc-save');
    await until(()=>f.evaluate(()=>document.querySelectorAll('[data-inc-patient="Inc71002"] [data-inc-field]').length===1),8000,'one box left');
    await f.fill(row('Inc71002')+' input','Test formation');await f.click(row('Inc71002')+' .inc-save');
    await until(async()=>!(await ids()).includes('Inc71002'),8000,'the second detail saved');
    eq(await rec('Inc71002',['consultant','procedure_performed']),['Mr. T. Sample','Test formation'],'both saved');
    // A date of birth after the operation is refused; a right one is saved.
    await f.fill(row('Inc71003')+' input','2020-01-01');await f.click(row('Inc71003')+' .inc-save');
    await until(()=>f.evaluate(()=>/before the date of birth/.test(document.querySelector('[data-inc-patient="Inc71003"] .inc-row-msg').textContent)),8000,'the wrong date is refused');
    eq(await rec('Inc71003',['date_of_birth']),[null],'not saved');
    await f.fill(row('Inc71003')+' input','1948-09-10');await f.click(row('Inc71003')+' .inc-save');
    await until(async()=>!(await ids()).includes('Inc71003'),8000,'the right date');eq(await rec('Inc71003',['date_of_birth']),['1948-09-10'],'date of birth');
    // Filled in by another nurse in the meantime: theirs stays.
    await f.evaluate(()=>{window.__DB.patients.find(x=>x.id==='Inc71004').consultant='Mr. T. Sample';});
    await f.click(row('Inc71004')+' .inc-save');await until(async()=>!(await ids()).includes('Inc71004'),8000,'already done');
    eq([await rec('Inc71004',['consultant']),/already been filled in/.test(await f.textContent('#inc-done'))],[['Mr. T. Sample'],true],'the first one kept');
    await f.evaluate(()=>{document.activeElement?.blur();return loadDataAnalysis({background:true});});
    eq(/already been filled in/.test(await f.textContent('#inc-done')),true,'the message stays when the list refreshes by itself');
    // A failed save keeps what was chosen; closing asks first.
    await f.selectOption(row('Inc71005')+' [data-inc-field=sex]','Female');await f.selectOption(row('Inc71005')+' [data-inc-field=locality]','Mosta');
    let asked='';page.once('dialog',d=>{asked=d.message();d.dismiss();});await f.click('#mb .btn-cancel');
    eq([/not saved/.test(asked),(await ids()).length],[true,1],'Close asks first');
    await f.evaluate(()=>{window.__FAIL={patients:1};});await f.click(row('Inc71005')+' .inc-save');
    await until(()=>f.evaluate(()=>/\S/.test(document.querySelector('[data-inc-patient] .inc-row-msg').textContent)),8000,'the failure is told');
    eq(await f.inputValue(row('Inc71005')+' [data-inc-field=sex]'),'Female','still chosen');
    await f.evaluate(()=>{window.__FAIL={};});await f.click(row('Inc71005')+' .inc-save');
    await until(()=>f.evaluate(()=>/Nothing to fill in/.test(document.getElementById('mb').textContent)),8000,'the list is done');
    eq(await rec('Inc71005',['sex','locality']),['Female','Mosta'],'both saved');
    eq(errors.filter(e=>!/supabase|realtime|channel|Simulated/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const in2027 of [true,false])await test('Needs Checking: a different ID card is a different patient; only the same or nearly the same record is listed ('+(in2027?'2027':'current version')+')',async()=>{
    const {page,ctx,errors}=await newPage({user:in2027?JASON:OTHER,tweak:db=>{
      const P=(id_card,first_name,surname,surgery_date)=>db.patients.push({id:'nc'+id_card,first_name,surname,id_card,surgery_date:surgery_date||null,stoma_type:'End Colostomy',followup_status:'active',is_inpatient:false});
      P('71462A','Test','Letterone');P('71462G','Test','Lettertwo');                                        // one number, two letters, two people
      P('083161M','Test','Manynames','2015-03-02');P('831619M','Test','Manynames','2015-04-05');            // one digit apart
      P('294077M','Test','Manynames','2011-01-01');P('550318M','Test','Manynames');P('667204M','Test','Manynames');   // namesakes
      P('3305518M','Test','Onlyletter');P('3305518P','Onlyletter','Test');                                  // the same person, the letter mistyped
      P('418820M','Test','Sameday','2020-02-02');P('905513M','Test','Sameday','2020-02-02');
      P('0772913M','Test','Zeroone');P('772913M','Test','Zero-One/ Married');                               // the same card
      P('612907M','Test','Digitname');P('6129070M','Other','Digitperson');                                  // one digit apart, another name
    }});
    let f=page;if(in2027){await page.goto(PAGE+'#page=duplicates');f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();}else await page.goto(CURRENT+'?stay=1#tab=duplicates');
    await until(()=>f.evaluate(()=>!!document.querySelector('#dup-body .dup-group')).catch(()=>false),20000,'the list');
    const list=()=>f.evaluate(()=>[...document.querySelectorAll('#dup-body .dup-group')].map(g=>[g.querySelector('.dup-reason').textContent.trim(),...[...g.querySelectorAll('tbody tr td:first-child')].map(td=>td.textContent.trim())].join(' | ')).filter(x=>/71462|83161|294077|550318|667204|3305518|418820|905513|772913|612907/.test(x)));
    eq(await list(),['same name, one extra digit | 083161M | 831619M','same name and number, different letter | 3305518M | 3305518P','same name and surgery date | 418820M | 905513M','same ID card entered twice | 0772913M | 772913M'],'only the likely ones, without their namesakes');
    eq(await f.evaluate(()=>[/Same name only/.test(document.getElementById('dup-body').textContent),document.querySelectorAll('#dup-body input[type=checkbox]').length]),[false,0],'no list of namesakes');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'needs-checking'+(in2027?'-2027':'')+'.png')});
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const in2027 of [true,false])await test('a nurse can add an encounter when the sign-in check was slow as the app opened, or is slow now; a press never does nothing ('+(in2027?'2027':'current version')+')',async()=>{
    const {page,ctx,errors}=await newPage({user:in2027?JASON:OTHER,viewport:{width:1360,height:900},tweak:db=>{
      db.patients.push({id:'sl1',first_name:'Test',surname:'Slowsign',id_card:'6215340M',sex:'Male',date_of_birth:'1958-04-11',stoma_type:'End Colostomy',surgery_date:addDay(TODAY,-3),followup_status:'active',is_inpatient:true,inpatient_ward:'SW2',inpatient_bed:'9',inpatient_since:addDay(TODAY,-4)});
      db.clinical_records.push({id:'sle',patient_id:'sl1',kind:'episode',record_date:addDay(TODAY,-4),is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW2'});}});
    await ctx.addInitScript(()=>{window.__saved=[];window.__RPC=Object.assign(window.__RPC||{},{save_jason_encounter:a=>{window.__saved.push(JSON.parse(JSON.stringify(a)));const at=new Date().toISOString();
      const row={id:'sln',patient_id:a.p_patient_id,episode_id:a.p_episode_id,encounter_date:new Date().toLocaleDateString('en-CA'),created_at:at,created_by_name:'Test Nurse',created_by_email:'nurse.test@example.test',nursing_report:a.p_report,
        assessment:{schema:2,current_version:1,snapshot:a.p_snapshot,versions:[{version:1,saved_at:at,author_name:'Test Nurse',author_email:'nurse.test@example.test',snapshot:a.p_snapshot,report:a.p_report}]}};
      (window.__DB.encounters=window.__DB.encounters||[]).push(row);return {data:JSON.parse(JSON.stringify(row)),error:null};}});
      // The sign-in service stops answering the moment the app opens (several tabs open at once).
      window.__AUTH.locked=()=>!window.__answers&&document.getElementById('app')?.style.display==='block';});
    page.on('dialog',d=>d.accept());
    let f=page;if(in2027){await openWs(page);await menuPage(page,'handover');f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();}else await page.goto(CURRENT+'?stay=1#tab=handover');
    const button=f.locator('#hv-table tr[data-pid="sl1"] .hv-enc-btn');await button.waitFor({timeout:30000});
    // Still no answer: it says so, and Back leads to the Handover.
    await button.click();await until(()=>f.evaluate(()=>/Your sign-in could not be checked/.test(document.body.innerText)),12000,'said, not silent');
    await f.evaluate(()=>{window.__answers=true;window.__AUTH.hang=true;});   // the sign-in kept on the device is there; the service itself still does not answer
    await f.evaluate(()=>openEncounter('sl1'));await f.waitForSelector('#jenc-notes',{timeout:12000});
    await f.fill('#jenc-notes','Made-up review.');await f.click('#jenc-save');await until(()=>f.evaluate(()=>window.__saved.length===1),12000,'saved');
    eq(await f.evaluate(()=>[window.__saved[0].p_patient_id,window.__saved[0].p_snapshot.notes]),['sl1','Made-up review.'],'the encounter');
    await until(()=>f.evaluate(()=>/saved · V1/.test(document.body.innerText)),8000,'said saved');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const in2027 of [true,false])await test('a sited patient whose surgery year was typed wrong: marked in Siting Session, questioned when saved, and on the Handover from the siting day, beside the planned reversal ('+(in2027?'2027':'current version')+')',async()=>{
    const {page,ctx,errors}=await newPage({user:in2027?JASON:OTHER,tweak:db=>{
      const S=(id,surname,card,day)=>db.siting_sessions.push({id,first_name:'Test',surname,id_card:card,consultant:'Mr. Sample',session_date:id==='yr2'?addDay(TODAY,18):addDay(TODAY,-2),session_slot:'08:30',status:'booked',siting_for:'Colostomy',surgery_date:day});
      S('yr1','Wrongyear','8135792M',(+TODAY.slice(0,4)+3)+addDay(TODAY,-1).slice(4));S('yr2','Nextmonth','2468013M',addDay(TODAY,19));S('yr3','Duetoday','5791346M',TODAY);S('yr6','Nodateyet','4417826M',null);S('yr7','Nodateyet','4417826M',null);S('yr8','Missedit','5528937M',null);db.siting_sessions.at(-1).status='did_not_attend';
      S('yr9','Sitedagain','9913504M',addDay(TODAY,9));S('yr10','Oldreversal','8802461M',addDay(TODAY,-300));db.siting_sessions.at(-1).session_date=addDay(TODAY,-301);
      const P=(id,surname,id_card,day)=>db.patients.push({id,first_name:'Test',surname,id_card,stoma_type:'Loop Ileostomy',surgery_date:'2026-01-10',followup_status:'active',is_inpatient:false,proposed_reversal_date:day});
      P('yr11','Sitedagain','9913504M',null);P('yr12','Oldreversal','8802461M',null);db.patients.slice(-2).forEach(p=>Object.assign(p,{surgery_date:'2024-01-10',reversal_date:addDay(TODAY,-100),followup_status:'reversed'}));
      P('yr4','Reversaltoday','3904857M',TODAY);P('yr5','Reversallater','6672190M',addDay(TODAY,30));
    }});
    let ok=false;const said=[];page.on('dialog',d=>{said.push(d.message());ok?d.accept():d.dismiss();});
    let f=page;const go=async tab=>{if(in2027){await page.goto('about:blank');await page.goto(PAGE+'#page='+tab);f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();}
      else{if(!/index\.html/.test(page.url())&&page.url()==='about:blank')await page.goto(CURRENT+'?stay=1');await until(()=>page.evaluate(()=>typeof switchTab==='function'),15000,'app');await page.evaluate(t=>switchTab(t),tab);}
      await until(()=>f.evaluate(t=>!!document.querySelector(t==='handover'?'#hv-table':'#siting-table'),tab).catch(()=>false),20000,tab);};
    const top=()=>f.evaluate(()=>[...document.querySelectorAll('#hv-table tr.hv-awaiting')].map(r=>[r.querySelector('.hv-await-badge').textContent.trim(),(/Wrongyear|Nextmonth|Duetoday|Nodateyet|Missedit|Sitedagain|Oldreversal|Reversaltoday|Reversallater/.exec(r.textContent)||[''])[0]]).filter(x=>x[1]).map(x=>x.join(': ')));
    const S0='Awaiting surgery: ',R0='Awaiting reversal: Reversaltoday';
    await go('handover');eq(await top(),[S0+'Duetoday',S0+'Sitedagain',S0+'Wrongyear',S0+'Nodateyet',R0],'everyone sited who still waits, once each; not the siting still to come, the one who did not come, nor an old siting before a reversal');
    const row=n=>f.evaluate(n=>[...document.querySelectorAll('#hv-table tr.hv-awaiting')].find(r=>r.textContent.includes(n)).querySelector('[data-label^="Appliance"]').textContent.trim(),n);
    assert(/⚠ Check the year$/.test(await row('Wrongyear')),'the wrong year is pointed out');assert(/surgery date not set$/.test(await row('Nodateyet')),'no date is said');assert(!/Check the year/.test(await row('Sitedagain')),'a right date is not');
    await go('siting');
    const marked=()=>f.evaluate(()=>[...document.querySelectorAll('#siting-table tbody tr')].filter(r=>r.querySelector('.sit-year')).map(r=>/Wrongyear|Nextmonth|Duetoday/.exec(r.textContent)?.[0]));
    eq(await marked(),['Wrongyear'],'only the wrong year is marked');if(SHOTS)await page.screenshot({path:path.join(SHOTS,'siting-year'+(in2027?'-2027':'')+'.png')});
    // The question: Cancel saves nothing; the corrected year is saved without one.
    const saved=()=>f.evaluate(()=>window.__DB.siting_sessions.find(s=>s.id==='yr1').surgery_date);const was=await saved();
    await f.evaluate(()=>openSitingEdit('yr1'));await f.waitForSelector('#sit-surgdate');
    await until(()=>f.evaluate(()=>{if(!sitingChosenSlot)return false;return true;}),15000,'the booked hour');
    await f.evaluate(()=>{window.refreshSitingSlotAvail=async()=>{};});   // the hours of a day gone by are not what is tested
    await f.click('#mb .btn-save');await until(()=>said.length===1,8000,'asked');assert(/^Check the year: the surgery date is /.test(said[0]),said[0]);eq(await saved(),was,'nothing saved');
    await f.fill('#sit-surgdate',addDay(TODAY,-1));await f.evaluate(()=>document.activeElement.blur());await f.click('#mb .btn-save');await until(async()=>await saved()===addDay(TODAY,-1),8000,'corrected');eq(said.length,1,'not asked again');
    if(in2027)await f.evaluate(()=>switchTab('handover'));else await go('handover');
    await until(async()=>(await top())[0]===S0+'Wrongyear',10000,'corrected');eq(await top(),[S0+'Wrongyear',S0+'Duetoday',S0+'Sitedagain',S0+'Nodateyet',R0],'in order of the surgery day');assert(!/Check the year/.test(await row('Wrongyear')),'mark gone');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'siting-handover'+(in2027?'-2027':'')+'.png')});
    // The other places that save a planned day ask too; a year or less does not.
    eq(await f.evaluate(([far,near])=>[plannedDateTooFar(far),plannedDateTooFar(near),plannedDateTooFar(''),plannedDateConfirmed(near,'surgery')],[addDay(TODAY,367),addDay(TODAY,365)]),[true,false,false,true],'more than a year');
    await f.evaluate(d=>saveSurgeryDate('yr5',d),addDay(TODAY,800));eq([said.length,await f.evaluate(()=>window.__DB.patients.find(p=>p.id==='yr5').upcoming_surgery_date||null)],[2,null],'the profile’s surgery date asks');
    ok=true;await f.evaluate(d=>saveSurgeryDate('yr5',d),addDay(TODAY,800));eq(await f.evaluate(()=>window.__DB.patients.find(p=>p.id==='yr5').upcoming_surgery_date),addDay(TODAY,800),'OK keeps it');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const in2027 of [true,false])await test('an ID card ending in A has the Return of Foreign Patients form on the profile: the patient’s details filled in and the rest blank, printed like the paper, not saved ('+(in2027?'2027':'current version')+')',async()=>{
    const {page,ctx,errors}=await newPage({user:in2027?JASON:OTHER,tweak:db=>{
      // On a Saturday the current version opens the weekly order at launch until it is sent.
      db.clinic_orders=[{week_ending:TODAY,status:'sent'}];
      const P=(id,surname,id_card,more)=>db.patients.push({id,first_name:'Test',surname,id_card,stoma_type:'Loop Ileostomy',surgery_date:addDay(TODAY,-4),procedure_performed:'Laparotomy and loop ileostomy',followup_status:'active',...more});
      P('fp1','Traveller','7000101A',{date_of_birth:'1960-01-01',address:'1 Test Street',locality:'Msida',is_inpatient:true,inpatient_ward:'SW4',inpatient_bed:'9',inpatient_since:addDay(TODAY,-5)});
      P('fp2','Local','7000102M');P('fp3','Lowercase','7000103 a',{surgery_date:'2020-01-01'});P('fp4','Middle','A700010L');
    }});
    const said=[];let agree=true;page.on('dialog',d=>{said.push(d.message());agree?d.accept():d.dismiss();});
    const at=id=>page.goto('about:blank').then(()=>page.goto(in2027?PAGE+'#page='+encodeURIComponent('record:'+id):CURRENT+'?stay=1'));
    let f=page;
    const profile=async(id,name)=>{await at(id);f=in2027?await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame():page;
      if(!in2027){await until(()=>f.evaluate(()=>typeof openPatientRecord==='function'&&!!window.ForeignReturn),15000,'app');await f.evaluate(id=>openPatientRecord(id),id);}
      await until(()=>f.evaluate(n=>{const r=document.querySelector('#page-patient-record');return !!r&&r.textContent.includes(n)&&!!r.querySelector('.pd-home-actions .psm-btn-primary');},name).catch(()=>false),20000,name);};
    const has=()=>f.evaluate(()=>document.querySelectorAll('#pd-foreign-return').length);
    await profile('fp2','Local');eq(await has(),0,'not for an ID ending in M');
    await profile('fp4','Middle');eq(await has(),0,'nor with the A elsewhere');
    await profile('fp3','Lowercase');eq(await has(),1,'a small a counts');
    await profile('fp1','Traveller');eq(await has(),1,'the button');
    if(SHOTS)await page.screenshot({path:path.join(SHOTS,'foreign-profile'+(in2027?'-2027':'')+'.png')});
    const before=await f.evaluate(()=>JSON.stringify(window.__DB.patients.find(p=>p.id==='fp1')));
    const open=async()=>{await f.click('#pd-foreign-return');await f.waitForSelector('#fr-form');};await open();
    const v=k=>f.inputValue('#fr-'+k);
    const me=(await f.evaluate(()=>getDischargeSigner())).toUpperCase();assert(/^[A-Z]+ [A-Z ]+$/.test(me),'a name and surname: '+me);
    const all=()=>f.evaluate(()=>Object.fromEntries([...document.querySelectorAll('#fr-form input')].filter(x=>x.value).map(x=>[x.id.slice(3),x.value])));
    eq(await all(),{name:'Test Traveller',age:String(TODAY.slice(0,4)-1960),file:'7000101A',malta1:'1 Test Street, Msida',staff1:me},'the patient’s details and the nurse signed in, in block letters; the ward, the dates and the treatment are left blank');
    if(SHOTS){const [q]=await Promise.all([ctx.waitForEvent('page'),f.click('#mb .btn-save')]);await until(()=>q.evaluate(()=>!!document.querySelector('.p svg')),10000,'the paper');await q.setViewportSize({width:820,height:1200});await q.locator('.p').screenshot({path:path.join(SHOTS,'foreign-ready'+(in2027?'-2027':'')+'.png')});await q.close();}
    // Closing at once asks nothing; after typing it asks first.
    await f.click('#mb .btn-cancel');eq(said,[],'nothing typed, nothing asked');await open();
    await f.fill('#fr-passport','TEST12345');agree=false;await f.click('#mb .btn-cancel');eq([said.length,await v('passport')],[1,'TEST12345'],'asked, and kept');agree=true;
    await f.fill('#fr-citizenship','Testland');await f.fill('#fr-issued','2024-05-06');
const KIN='Sample Relative <b>, 22 A Very Long Avenue Name, Second Building Behind The Old Station, Sampletown, Northern Province, Testland 12345, telephone 000 111 222 333';
    await f.click('#fr-kin1');await page.keyboard.type(KIN);   // typed without stopping: it runs on to the next lines
    const kin=[await v('kin1'),await v('kin2'),await v('kin3')];eq([kin.map(x=>x.trim()).filter(Boolean).join(' '),kin[1].length>0],[KIN,true],'on the lines of the paper: '+JSON.stringify(kin));
    await f.fill('#fr-overseas1','5 Home Road, Sampletown, Testland');await f.fill('#fr-cas','CAS-2026-000123456789-ANNABELLE-SAMPLEWORTH');
    eq(await f.evaluate(()=>[...document.querySelectorAll('#fr-form input')].map(x=>x.id.slice(3))),['name','cas','age','citizenship','file','malta1','malta2','passport','place','issued','arrival','kin1','kin2','kin3','overseas1','overseas2','overseas3','insurance1','insurance2','policy','staff1'],'a follow-up: nothing to type for the ward, the receipt or the treatment');
    await f.fill('#fr-staff1','sample nurse');eq(await v('staff1'),'SAMPLE NURSE','corrected by hand, still in block letters');await f.fill('#fr-staff1',me);
    eq(await f.evaluate(()=>document.querySelectorAll('#mb .pf-bar').length),0,'no spelling check on names and addresses');
    if(SHOTS){await f.evaluate(()=>{document.activeElement.blur();});await page.screenshot({path:path.join(SHOTS,'foreign-window'+(in2027?'-2027':'')+'.png')});}
    // The window is the paper: the same wording in the same places as the printed sheet.
    const words=()=>[...document.querySelectorAll('svg[viewBox="0 0 1588 2246"] text:not(.v)')].map(t=>[t.textContent,t.getAttribute('x'),t.getAttribute('y')].join('|'));
    const onScreen=await f.evaluate(words);
    const [pop]=await Promise.all([ctx.waitForEvent('page'),f.click('#mb .btn-save')]);await until(()=>pop.evaluate(()=>!!document.querySelector('.p svg')),10000,'the paper');
    const paper=await pop.evaluate(()=>{const p=document.querySelector('.p').getBoundingClientRect(),val=[...document.querySelectorAll('text.v')];
      const lines=[...document.querySelectorAll('.p svg line')].map(l=>+l.getAttribute('x2'));
      return {v:Object.fromEntries(val.map(t=>[t.dataset.k,t.textContent])),logo:/^data:image/.test(document.querySelector('image').getAttribute('href')),
        over:val.filter(t=>{const x=+t.getAttribute('x'),b=t.getBBox();const l=[...document.querySelectorAll('.p svg line')].find(l=>+l.getAttribute('x1')===x-6&&Math.abs(+l.getAttribute('y1')-+t.getAttribute('y')-6)<1);return !l||b.x+b.width>+l.getAttribute('x2')+4;}).map(t=>t.textContent),
        out:[...document.querySelectorAll('.p text')].filter(t=>{const r=t.getBoundingClientRect();return r.bottom>p.bottom||r.right>p.right;}).length};});
    eq(await pop.evaluate(words),onScreen,'the same form on the screen and on paper');
    eq(onScreen.map(x=>x.split('|')[0]),['ACCIDENT & EMERGENCY DEPARTMENT','Mater Dei Hospital','Msida MSD 2090','TEL. NO. 2545 4030','RETURN OF FOREIGN PATIENTS','NAME AND SURNAME','CAS. No.','AGE','CITIZENSHIP','FILE No','TEMPORARY ADDRESS IN MALTA','PASSPORT NUMBER','PLACE OF ISSUE','DATE OF ISSUE','DATE OF ARRIVAL IN MALTA',
      'NAME AND PERMANENT ADDRESS OF NEXT OF KIN','PERMANENT ADDRESS OF PATIENT OVERSEAS','IF INSURED: NAME AND ADDRESS OF INSURANCE','POLICY NUMBER','ADMITTED TO WARD','ON','DISCHARGED ON','RECEIPT NO.','DATE OF RECEIPT','DIAGNOSIS','TREATMENT GIVEN',
      'Signature (Staff filling Particulars)','Name in Block Letters','Signature (Staff filling Treatment given)','Name in Block Letters','Data Protection Statement','All personal data is processed in accordance with the Data Protection Act, and as permitted by law.  Further information','about your data can be obtained on request.','AES/0043/01.1'],'the wording and the order of the hospital form');
    eq([paper.logo,paper.over,paper.out],[true,[],0],'the logo, every answer on its line, all on the sheet');
    eq([paper.v.name,paper.v.file,paper.v.passport,paper.v.issued,paper.v.citizenship,Object.keys(paper.v).length,paper.v.staff1,paper.v.kin1,paper.v.kin2],['Test Traveller','7000101A','TEST12345','06/05/2024','Testland',kin[2].trim()?13:12,me,kin[0].trim(),kin[1].trim()],'the answers');
    if(SHOTS)await pop.locator('.p').screenshot({path:path.join(SHOTS,'foreign-paper'+(in2027?'-2027':'')+'.png')});
    const pdf=(await pop.pdf({preferCSSPageSize:true,printBackground:true})).toString('latin1');eq((pdf.match(/\/Type\s*\/Page\b/g)||[]).length,1,'one sheet of A4');await pop.close();
    eq(await v('passport'),'TEST12345','still there to correct after printing');
    eq(await f.evaluate(()=>JSON.stringify(window.__DB.patients.find(p=>p.id==='fp1'))),before,'nothing was saved');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const in2027 of [true,false])await test('the Encounter has Rod removed beside Rod present, with the day it was removed; the Handover, the bell, the profile, the letter and the admission summary follow ('+(in2027?'2027':'current version')+')',async()=>{
    const plus=n=>addDay(TODAY,n),R=x=>'[data-kind="rod"][data-field="'+x+'"]';
    const {page,ctx,errors,typeDate,focused}=await typingPage({user:in2027?JASON:OTHER,viewport:{width:1360,height:900},tweak:db=>{
      const base={sex:'Male',date_of_birth:'1958-04-11',followup_status:'active',is_inpatient:true,inpatient_ward:'SW2',stoma_type:'Loop Ileostomy',surgery_date:plus(-5),inpatient_since:plus(-6),procedure_performed:'Test anterior resection'};
      const snap=(rod,asked)=>({stomas:[{uid:'base',number:'S1',type:'Loop Ileostomy',colour:'Healthy pink',output:['Liquid stools'],skin:{status:'Healthy',problems:[]},complications:[],appliances:['Test Bag 57mm'],accessories:[],notes:'',rod,rod_asked:asked}],scope:['base'],notes:'Made-up note.',referrals:[]});
      const add=(id,surname,card,bed,rod,x)=>{db.patients.push({...base,id,first_name:'Test',surname,id_card:card,inpatient_bed:bed,rod_stoma_uid:null,rod_removal_date:null,rod_removed_date:null,...x});
        db.clinical_records.push({id:id+'e',patient_id:id,kind:'episode',record_date:plus(-6),is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW2'});
        const at=plus(-4)+'T09:00:00Z',s=snap(rod,true);(db.encounters=db.encounters||[]).push({id:id+'r',patient_id:id,episode_id:id+'e',encounter_date:plus(-4),nursing_report:'Made-up.',created_by_name:'Test Nurse One',created_by_email:'one.test@example.test',created_at:at,assessment:{schema:2,current_version:1,snapshot:s,versions:[{version:1,saved_at:at,author_name:'Test Nurse One',author_email:'one.test@example.test',snapshot:s,report:'Made-up.'}]}});};
      add('rr1','Rodday','7000095M','21',{status:'In place',due:TODAY,removed:''},{rod_stoma_uid:'base',rod_removal_date:TODAY});   // due today
      add('rr2','Rodmissed','7000096M','22',{status:'Not recorded',due:'',removed:''},{});                                       // nobody ticked it at the first review
    }});
    await ctx.addInitScript(()=>{window.__saved=[];window.__RPC={save_jason_encounter:a=>{window.__saved.push(JSON.parse(JSON.stringify(a)));const at=new Date().toISOString();
      Object.assign(window.__DB.patients.find(p=>p.id===a.p_patient_id),a.p_impact.patient_patch);
      const row={id:'enc'+window.__saved.length,patient_id:a.p_patient_id,episode_id:a.p_episode_id,encounter_date:new Date().toLocaleDateString('en-CA'),created_at:at,created_by_name:'Test Nurse',created_by_email:'nurse.test@example.test',nursing_report:a.p_report,
        assessment:{schema:2,current_version:1,snapshot:a.p_snapshot,versions:[{version:1,saved_at:at,author_name:'Test Nurse',author_email:'nurse.test@example.test',snapshot:a.p_snapshot,report:a.p_report}]}};
      window.__DB.encounters.push(row);return {data:JSON.parse(JSON.stringify(row)),error:null};}};});
    page.on('dialog',d=>d.accept());
    let f=page;if(in2027){await openWs(page);f=await innerReady(page);await menuPage(page,'handover');await innerShown(page,'handover');}else await page.goto(CURRENT+'?stay=1#tab=handover');
    const chip=()=>f.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="rr1"] .hv-rodchip')),short=d=>f.evaluate(d=>fmtShortDate(d),d),day=d=>f.evaluate(d=>JasonEncounters.dayLabel(d),d);
    const bell=()=>f.evaluate(async()=>{await refreshReminders();const d=document.createElement('div');d.innerHTML=renderSitingReminderList((sitingReminders.items||[]).filter(r=>r.id==='rr1'));return d.textContent.replace(/\s+/g,' ').trim();});
    const saves=()=>f.evaluate(()=>window.__saved.length),rodOn=id=>f.evaluate(id=>{const p=window.__DB.patients.find(x=>x.id===id);return [p.rod_stoma_uid,p.rod_removal_date,p.rod_removed_date];},id);
    const boxes=()=>f.evaluate(()=>[...document.querySelectorAll('.jenc-rod .jenc-check')].map(l=>[l.textContent.trim(),l.querySelector('input').checked]).concat([...document.querySelectorAll('.jenc-rod input[type=date]')].map(d=>[d.getAttribute('aria-label'),d.value])));
    const open=async id=>{await f.evaluate(id=>openEncounter(id),id);await f.waitForFunction(id=>JasonEncounters.state&&JasonEncounters.state.patient&&JasonEncounters.state.patient.id===id&&document.getElementById('jenc-notes'),id,{timeout:15000});};
    await until(chip,20000,'the Rod due chip');assert(/Rod removed\? ✓ Yes, removed today Not yet Edit date/.test(await bell()),'the bell asks: '+await bell());
    // 1. Both boxes, one answer at a time; the day is today at first and an earlier one can be typed.
    await open('rr1');eq(await boxes(),[['Rod present',true],['Rod removed',false],['Planned removal date',TODAY]],'in place');
    await f.click(R('out'));eq([await boxes(),await focused(f)],[[['Rod present',false],['Rod removed',true],['Rod removed on',TODAY]],'out'],'Rod removed: today, and the keyboard stays there');
    if(SHOTS)await shot(page,'rod-removed'+(in2027?'-2027':''));
    if(in2027){await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);
      const b=await f.evaluate(()=>{const r=[...document.querySelectorAll('.jenc-rod .jenc-check')].map(x=>x.getBoundingClientRect());return [r[0].top===r[1].top,r[1].right<=document.documentElement.clientWidth,Math.min(r[0].height,r[1].height)>=36,document.documentElement.scrollWidth<=document.documentElement.clientWidth];});
      eq(b,[true,true,true,true],'side by side on a phone');if(SHOTS){await f.evaluate(()=>document.querySelector('.jenc-rod').scrollIntoView({block:'center'}));await shot(page,'rod-removed-phone');}await page.setViewportSize({width:1360,height:900});}
    await f.evaluate(()=>document.activeElement.blur());await typeDate(f,R('removed'),plus(-1));
    eq([await f.inputValue(R('removed')),await focused(f)],[plus(-1),'removed'],'typed by hand, whole');await until(()=>f.evaluate(d=>JasonEncounters.state.draft.stomas[0].rod.removed===d,plus(-1)),3000,'kept');
    // 2. A day that cannot be right is refused.
    for(const [d,why] of [[plus(1),'The day the rod was removed is after today. Check the date.'],[plus(-6),'The day the rod was removed is before the operation ('+await f.evaluate(d=>{const t=new Date(d+'T12:00:00Z');return t.getUTCDate()+' '+['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][t.getUTCMonth()]+' '+t.getUTCFullYear();},plus(-5))+'). Check the date.'],['','Choose the day the rod was removed.']]){
      await f.fill(R('removed'),d);await f.evaluate(()=>document.activeElement.blur());await f.click('#jenc-save');await until(async()=>(await f.evaluate(()=>document.querySelector('.jenc-actions .jenc-error')?.textContent||''))===why,3000,'refused: '+why);}
    eq(await saves(),0,'nothing saved');
    // 3. Saved: the patient, the report, the Handover, the bell.
    await f.fill(R('removed'),plus(-1));await f.evaluate(()=>document.activeElement.blur());await f.click('#jenc-save');await until(async()=>await saves()===1,8000,'saved');
    eq([await rodOn('rr1'),await f.evaluate(()=>window.__saved[0].p_report.includes('rod removed '+window.__saved[0].p_impact.patient_patch.rod_removed_date))],[['base',TODAY,plus(-1)],true],'the day is on the patient and in the report');
    await until(()=>f.evaluate(()=>/Removed/.test(document.getElementById('jenc-report')?.textContent||'')&&!document.getElementById('jenc-save')),8000,'the saved encounter');
    eq(await bell(),'No reminders.','the bell stops');await f.evaluate(()=>switchTab('handover'));await until(async()=>!await chip(),15000,'the chip is gone');
    // 4. The profile, its rod window, the letter and the admission summary.
    const line=()=>f.evaluate(()=>document.querySelector('#page-patient-record .pd-rod-value')?.textContent||'');
    await f.evaluate(()=>openPatientRecord('rr1'));await until(async()=>await line()==='Removed '+await short(plus(-1)),20000,'the profile');
    await f.click('#page-patient-record .pd-rod-edit');await f.waitForSelector('#rod-out');await f.evaluate(()=>document.activeElement.blur());await typeDate(f,'#rod-out',plus(-2));await f.click('.cmp-rod-out button');
    await until(async()=>(await rodOn('rr1'))[2]===plus(-2),8000,'corrected');await until(async()=>await line()==='Removed '+await short(plus(-2)),8000,'and shown');if(SHOTS)await shot(page,'rod-window'+(in2027?'-2027':''));await f.evaluate(()=>closeModal());
    eq(await f.evaluate(()=>fetchPatientById('rr1').then(r=>JSON.parse(JSON.stringify(dischargeLetterRodData(r.data))))),{state:'removed',due:'',removed:plus(-2)},'the discharge letter');
    await f.evaluate(()=>openCareEpisode('rr1e','rr1'));const S='#page-care-episode [data-adm="rod"] li';await f.waitForSelector(S,{timeout:15000,state:'attached'});
    eq((await f.$$eval(S,x=>x.map(e=>e.textContent))).at(-1),'Removed '+await day(plus(-2))+' (POD 3)','the admission summary has the corrected day');
    // 5. Nobody recorded it at the first review: both boxes, empty; the removal can still be put in.
    await f.evaluate(()=>switchTab('handover'));await open('rr2');eq(await boxes(),[['Rod present',false],['Rod removed',false]],'never recorded');
    await f.click(R('out'));await f.fill(R('removed'),plus(-3));await f.evaluate(()=>document.activeElement.blur());await f.click('#jenc-save');await until(async()=>await saves()===2,8000,'saved');
    eq(await rodOn('rr2'),['base',null,plus(-3)],'with its day');
    // 6. 2027: the patient page has the rod on its stoma.
    if(in2027){await page.evaluate(([a,b])=>{Object.assign(window.__DB.patients.find(p=>p.id==='rr2'),{rod_stoma_uid:'base',rod_removed_date:a});location.hash='#patient=rr1';},[plus(-3)]);
      const rod=()=>page.evaluate(()=>{const dt=[...document.querySelectorAll('#workspace .ws-stoma dt')].find(x=>x.textContent==='Rod');return dt&&dt.nextElementSibling.textContent;}),named=n=>until(()=>page.evaluate(n=>(document.querySelector('#workspace')?.textContent||'').includes(n),n),15000,n);
      await named('Rodday');eq(await rod(),'In place · removal due '+await short(TODAY),'in place');
      await page.evaluate(()=>{location.hash='#patient=rr2';});await named('Rodmissed');await page.click('text=Refresh data');await until(async()=>/^Removed /.test(await rod()||''),15000,'removed');eq(await rod(),'Removed '+await short(plus(-3)),'the day it was removed');
      if(SHOTS){await page.evaluate(()=>document.querySelector('#workspace .ws-stoma').scrollIntoView({block:'center'}));await shot(page,'rod-patient-page');}
    }
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  await test('dates typed by hand elsewhere: the flange on the Handover, the Daily Clinic, a missed appointment, a date of birth and the rod window',async()=>{
    const plus=n=>addDay(TODAY,n);
    const {page,ctx,errors,typeDate,focused,notes}=await typingPage({user:OTHER,tweak:db=>{
      const base={first_name:'Test',sex:'Male',date_of_birth:'1958-04-11',followup_status:'active',is_inpatient:true,inpatient_ward:'SW2',surgery_date:plus(-5),inpatient_since:plus(-6)};
      db.patients.push({...base,id:'fl9',surname:'Flange',id_card:'7000093M',stoma_type:'End Ileostomy',inpatient_bed:'11',inpatient_notes:'Ileo: SH flange 70mm, transparent Bag 70mm',flange_due:plus(2)},
        {...base,id:'rod11',surname:'Rodwindow',id_card:'7000094M',stoma_type:'Loop Ileostomy',inpatient_bed:'12',rod_stoma_uid:'base',rod_removal_date:'0020'+plus(5).slice(4),rod_removed_date:null});
      db.clinical_records.push({id:'fl9e',patient_id:'fl9',kind:'episode',record_date:plus(-6),is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW2'});
      db.appointments.push({id:'dn9',patient_id:'fl9',appt_date:plus(-1),appt_slot:'09:00',status:'booked'});
    }});
    const said=[];page.on('dialog',d=>{said.push(d.message());d.accept();});
    await page.goto(CURRENT+'?stay=1#tab=handover');const F='#hv-table tr[data-pid="fl9"] .hv-flange-date';await page.waitForSelector(F,{timeout:20000});
    const saved=()=>page.evaluate(()=>window.__DB.patients.find(p=>p.id==='fl9').flange_due);
    // Handover: one save for the whole date, not one for each digit of the year.
    await page.evaluate(()=>{window.__w=[];const was=window.saveHandoverField;window.saveHandoverField=(...a)=>{window.__w.push(a.slice(1));return was(...a);};});
    await typeDate(page,F,plus(5));await until(async()=>await saved()===plus(5),3000,'the flange date');
    eq([await page.evaluate(()=>window.__w),/hv-flange-date/.test(await focused(page))],[[['flange_due',plus(5)]],true],'saved once, the cursor still there');
    await page.keyboard.press('Backspace');await page.waitForTimeout(900);await page.evaluate(()=>document.activeElement.blur());
    eq([await page.inputValue(F),await page.evaluate(()=>window.__w.length),await notes(page)],[plus(5),1,['The date typed was not complete, so it was not changed.']],'a part deleted and left like that changes nothing');
    // Daily Clinic: the day is loaded once; at once with Enter or from the calendar.
    await page.evaluate(()=>switchTab('appointments'));await page.waitForSelector('#appt-date');
    await page.evaluate(()=>{window.__l=[];const was=window.loadAppts;window.loadAppts=(...a)=>{window.__l.push(document.getElementById('appt-date').value);return was(...a);};});
    const loads=()=>page.evaluate(()=>window.__l);
    await typeDate(page,'#appt-date',plus(6));await until(async()=>(await loads()).length,3000,'the day loads');eq(await loads(),[plus(6)],'once, and the right day');
    await page.evaluate(()=>document.activeElement.blur());await typeDate(page,'#appt-date',plus(7));await page.keyboard.press('Enter');eq(await loads(),[plus(6),plus(7)],'Enter');
    await page.evaluate(()=>document.activeElement.blur());await page.fill('#appt-date',plus(8));eq((await loads()).at(-1),plus(8),'picked');
    // A missed appointment: an earlier one typed in; the page counts it without leaving the field.
    await page.evaluate(()=>openDntuNurseModal('dn9'));await page.waitForSelector('#dw-save',{timeout:8000});await page.click('.dw-addbtn');await page.waitForSelector('#dw-past-0');
    await typeDate(page,'#dw-past-0',plus(-30));eq([await page.inputValue('#dw-past-0'),await focused(page)],[plus(-30),'dw-past-0'],'the whole date');
    await until(async()=>/2nd missed appointment/.test(await page.textContent('.dw-count')),3000,'counted');eq([await focused(page),(await page.textContent('#dw-save')).trim()],['dw-past-0','Save as 2nd DNTU'],'still in the field');
    await page.click('#dw-save');await until(()=>page.evaluate(()=>window.__DB.appointments.find(a=>a.id==='dn9').status==='did_not_attend'),5000,'saved');
    eq(await page.evaluate(()=>window.__DB.appointments.filter(a=>a.patient_id==='fl9').map(a=>[a.appt_date,a.status]).sort()),[[plus(-30),'did_not_attend'],[plus(-1),'did_not_attend']],'both, with whole dates');
    // The rod window (patient profile, Edit).
    await page.evaluate(()=>openRodEditor('rod11'));await page.waitForSelector('#rod-date');await typeDate(page,'#rod-date',plus(5));await page.click('#cmp-rod-body .pf-add-btn');
    await until(()=>page.evaluate(d=>window.__DB.patients.find(p=>p.id==='rod11').rod_removal_date===d,plus(5)),5000,'the rod window saves the whole date');await page.evaluate(()=>closeModal());
    // A date of birth: "58" is asked about by its own check, not guessed.
    await page.evaluate(()=>switchTab('add-patient'));const B=await until(()=>page.evaluate(()=>{const x=[...document.querySelectorAll('input[id$="-dob"]')].find(x=>x.offsetParent);return x&&'#'+x.id;}),8000,'the date of birth field');
    await typeDate(page,B,'1958-03-15',{year:2});await page.evaluate(()=>document.activeElement.blur());
    eq((await page.textContent(B+'-error')).trim(),'The year of birth must be 1900 or later.','asked');
    await typeDate(page,B,'1958-03-15');await page.evaluate(()=>document.activeElement.blur());eq([await page.inputValue(B),await page.isHidden(B+'-error')],['1958-03-15',true],'typed in full');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const [w,hi] of [[1536,730],[1280,720],[390,844]])await test('Encounter page layout: one title, patient and buttons on one line, the report wide, Previous reviews whole on the screen ('+w+' wide)',async()=>{
    const {page,ctx,errors}=await newPage({viewport:{width:w,height:hi},at:'2027-01-02T12:30:00Z',tweak:db=>{
      const snap=(rod,x)=>({stomas:[{uid:'base',number:'S1',type:'Loop Ileostomy',colour:'',output:[],skin:{status:'',problems:[]},appliances:['Stomahesive Flange 70mm','Uro/transparent Bag 70mm'],accessories:[],complications:[],notes:'',rod,rod_asked:true}],scope:['base'],notes:'',referrals:[],...x});
      db.patients.push({id:'ly1',first_name:'Test',surname:'Layout',id_card:'7000031M',sex:'Male',date_of_birth:'1959-04-11',stoma_type:'Loop Ileostomy',surgery_date:'2026-12-22',followup_status:'active',is_inpatient:true,inpatient_ward:'SW4',inpatient_bed:'19',inpatient_since:'2026-12-21',rod_stoma_uid:null,rod_removal_date:null,rod_removed_date:'2027-01-02'});
      db.clinical_records.push({id:'lye1',patient_id:'ly1',kind:'episode',record_date:'2026-12-21',is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW4, Bed 19'});
      const rec=(n,day,time,s)=>{const at=day+'T'+time+':00Z';return {id:'lyv'+n,patient_id:'ly1',episode_id:'lye1',encounter_date:day,created_at:at,created_by_name:'Test Nurse',created_by_email:'nurse.test@example.test',nursing_report:'',assessment:{schema:2,current_version:1,snapshot:s,versions:[{version:1,saved_at:at,author_name:'Test Nurse',author_email:'nurse.test@example.test',snapshot:s,report:''}]}};};
      db.encounters=[rec(1,'2026-12-24','16:10',snap({status:'In place',due:'0002-12-30',removed:''},{next_review:'2026-12-26'})),rec(2,'2026-12-26','07:05',snap({status:'In place',due:'2026-12-30',removed:''},{next_review:'2026-12-28'})),
        rec(3,'2026-12-30','08:20',snap({status:'In place',due:'2027-01-02',removed:''})),
        {id:'lys5',patient_id:'ly1',episode_id:'lye1',encounter_date:'2026-12-28',created_at:'2026-12-28T11:16:00Z',created_by_name:'one.test@example.test',created_by_email:'one.test@example.test',nursing_report:'Schedule 5 permit — Left in ward on 28 Dec 2026.'},rec(4,'2027-01-02','12:24',snap({status:'Removed',due:'',removed:'2027-01-02'}))];
      db.public_holidays=[{holiday_date:'2026-12-25',name:'Christmas Day'}];
    }});
    page.on('dialog',d=>d.accept());await page.goto(PAGE+'#page=handover');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="ly1"]')).catch(()=>false),20000,'the handover');
    await f.evaluate(()=>openEncounter('ly1'));await f.waitForSelector('.jenc-document',{timeout:15000});await page.waitForTimeout(600);
    await shot(page,'enc-layout-'+w);
    const box=sel=>f.evaluate(s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return r.width&&r.height?{l:Math.round(r.left),t:Math.round(r.top),r:Math.round(r.right),b:Math.round(r.bottom)}:null;},sel);
    const view=()=>f.evaluate(()=>({h:innerHeight,w:document.documentElement.clientWidth,over:document.documentElement.scrollWidth-document.documentElement.clientWidth}));
    const oneLine=(a,b)=>Math.abs((a.t+a.b)/2-(b.t+b.b)/2)<=3,v=await view(),wide=w>=1500,phone=w<760;
    eq(await page.textContent('#v2-h1'),'Encounter','the title at the top');eq(await box('.jenc-page-title'),null,'not written a second time');eq(v.over,0,'nothing wider than the page');
    assert(!/Recorded automatically from/.test(await f.textContent('#page-jason-encounters')),'the signature is under the report');
    eq((await f.textContent('#page-jason-encounters')).split('EP01-7000031M ').length-1,0,'the episode is not repeated beside the name');
    const name=await box('.jenc-identity'),meta=await box('.jenc-header-meta'),btns=await box('.jenc-toolbar-right'),doc=await box('.jenc-document'),pane=await box('.jenc-split-side .jenc-prev');
    if(!phone){assert(oneLine(name,meta)&&oneLine(name,btns),'the patient, the ward and the buttons on one line: '+JSON.stringify([name,meta,btns]));assert(oneLine(await box('.jenc-document>header h3'),await box('.jenc-document-date')),'the title of the report and its day on one line');
      const hostB=await page.evaluate(()=>innerHeight-document.querySelector('.v2-embed-frame').getBoundingClientRect().bottom);assert(hostB>=0&&hostB<=20,'no empty strip under the page: '+hostB);}
    if(wide){
      assert(pane.t<=name.t+6&&pane.b<=v.h&&pane.b>=v.h-40,'Previous reviews stands beside the patient and is whole on the screen: '+JSON.stringify([pane,v]));
      assert(pane.l-doc.r>=10&&pane.l-doc.r<=24&&doc.l<=name.l+2&&v.w-pane.r<=12,'the report takes all the room beside it: '+JSON.stringify([doc,pane,v]));
      await f.evaluate(()=>document.scrollingElement.scrollTo(0,99999));await page.waitForTimeout(200);const end=await box('.jenc-split-side .jenc-prev'),foot=await box('.jenc-prev-foot');
      assert(end.t>=0&&foot.b<=v.h,'scrolled to the end it is still whole: '+JSON.stringify([end,foot,v]));await f.evaluate(()=>document.scrollingElement.scrollTo(0,0));
    }else assert(pane.b<=doc.t&&doc.r-doc.l>=v.w-12,'the report is as wide as the page, under Previous reviews: '+JSON.stringify([pane,doc,v]));
    // A rod date saved with half a year, and an entry the app wrote with the email of the nurse.
    const said=(await f.textContent('.jenc-prev-scroll')).replace(/\s+/g,' ');assert(said.includes('Rod present · removal 30 Dec (year not complete)')&&!/0002/.test(said),said);
    assert(said.includes('Schedule 5 permit — Left in ward')&&said.includes('· One Test')&&!said.includes('one.test@'),'the name of the nurse, not the email: '+said);
    // The summary, a correction and the history keep the same shape.
    for(const go of ['summary','summary-back','edit'])await f.evaluate(a=>document.querySelector('#page-jason-encounters [data-action="'+a+'"]').click(),go);
    await f.waitForSelector('#jenc-notes');eq((await view()).over,0,'the form fits');if(wide){const p2=await box('.jenc-split-side .jenc-prev'),form=await box('.jenc-split-main');assert(p2.t<=10&&p2.b<=v.h&&form.r<p2.l,'the form beside Previous reviews');}
    // Whole admission: one Back and one title, those at the top; the patient and the print buttons on one line.
    await f.evaluate(()=>document.querySelector('#page-jason-encounters [data-action="admission"]').click());await f.waitForSelector('.care-episode-page .care-episode-print',{timeout:15000});await titled(page,'Inpatient admission');await shot(page,'adm-layout-'+w);
    eq([await box('#page-care-episode .psm-back'),await box('.care-episode-page>h2')],[null,null],'no second Back or title');eq((await view()).over,0,'the admission fits');
    const who=await box('.care-episode-page .psm-head h2'),pr=await box('.care-episode-print');if(!phone)assert(pr.t<who.b&&pr.b>who.t&&pr.l>who.r&&pr.b-pr.t<=50,'the patient and the print buttons on one line: '+JSON.stringify([who,pr]));
    await page.click('.v2-back');await titled(page,'Patient record');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  for(const [w,hi] of [[1680,940],[1536,730],[1280,720],[820,1100],[390,844]])await test('Add Patient: Search beside Copy ID, and the page layout ('+w+' wide)',async()=>{
    const {page,ctx,errors}=await newPage({viewport:{width:w,height:hi}});
    await page.goto(PAGE+'#page=add-patient');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await f.waitForSelector('#ap-idcard',{timeout:20000});await page.waitForTimeout(700);
    eq(await f.evaluate(()=>document.scrollingElement.scrollTop),0,'the page opens at its top');
    const box=sel=>f.evaluate(sel=>{const r=document.querySelector(sel).getBoundingClientRect();return{x:Math.round(r.left),y:Math.round(r.top),r:Math.round(r.right),b:Math.round(r.bottom),w:Math.round(r.width),h:Math.round(r.height)};},sel);
    const SEARCH='#ap-idsearch',COPY='.ap-idrow .btn-cancel',said=()=>f.evaluate(()=>{const n=document.getElementById('ap-dup-note');return n.hidden||!n.offsetParent?'':n.textContent.replace(/\s+/g,' ').trim();});
    await shot(page,'add-1-'+w);
    // Layout: the ID card first, Search and Copy ID beside it, the tick beside its words, one row of buttons.
    const id=await box('#ap-idcard'),se=await box(SEARCH),co=await box(COPY),first=await box('#ap-first'),sur=await box('#ap-surname'),card=await box('#page-add-patient .ap-card');
    assert(se.r<=co.x&&Math.abs(se.y-co.y)<=1&&se.h===co.h,'Search is beside Copy ID');
    const fw=await f.evaluate(()=>document.documentElement.clientWidth);
    assert(fw>=520?se.y===id.y&&se.x>=id.r:se.y>=id.b,'and beside the ID card box (under it on a phone)');assert(id.w>=100,'room for an ID card number: '+id.w);
    if(fw>=960)assert(id.r<first.x&&first.r<sur.x&&Math.abs(id.y-first.y)<=2&&Math.abs(first.y-sur.y)<=2,'three to a row');else{assert(first.y>se.b,'the ID card on its own row');eq(Math.abs(first.y-sur.y)<=2&&first.r<sur.x,fw>=520,'then two to a row, one on a phone');}
    assert(card.w>fw-60,'the card uses the width: '+card.w+' of '+fw);
    eq(await f.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0,'nothing is cut off at the side');
    const tick=await box('#ap-abroad'),words=await box('.pf-where-abroad span');assert(tick.r<=words.x&&tick.w<=20&&tick.y-words.y<8,'the tick is beside its words');
    const clear=await box('.pf-nav>.btn-cancel'),next=await box('#ap-next');assert(Math.abs(clear.y+clear.h/2-next.y-next.h/2)<=4&&clear.r<next.x&&clear.w<160,'Clear form and Next on one row');
    if(w>=1536)assert(next.b<await f.evaluate(()=>innerHeight),'the whole first page fits without scrolling');
    // Search always answers.
    await f.evaluate(()=>{const real=findRegistryPatientsByIdCard;window.__off=false;findRegistryPatientsByIdCard=async(k,o)=>window.__off?{matches:[],error:{message:'offline'}}:real(k,o);});
    await f.click(SEARCH);eq(await said(),'Type the ID card first, then press Search.');eq(await f.evaluate(()=>document.activeElement.id),'ap-idcard');
    await f.fill('#ap-idcard','0098 7601m');await f.click(SEARCH);await until(async()=>/not in the/.test(await said()),8000,'answered');
    eq([await said(),await f.inputValue('#ap-idcard')],['987601M is not in the Patient Registry. You can add this patient.','987601M']);await shot(page,'add-new-'+w);
    await f.type('#ap-idcard','X');eq(await said(),'','the answer goes when the number is changed');
    await f.fill('#ap-idcard','987601');await f.press('#ap-idcard','Enter');await until(async()=>/letter at the end is missing/.test(await said()),8000,'a number without its letter');
    await f.evaluate(()=>{window.__off=true;});await f.fill('#ap-idcard','987601M');await f.click(SEARCH);await until(async()=>/could not be searched/.test(await said()),8000,'no connection is not "not in the Registry"');
    await f.evaluate(()=>{window.__off=false;});
    const on=await f.evaluate(async()=>{const r=await SB.from('patients').select('id,first_name,surname,id_card');return r.data.find(p=>/^\d+[A-Z]$/.test(p.id_card||'')&&p.first_name&&p.surname);});
    await f.fill('#ap-idcard','00'+on.id_card.toLowerCase());await f.click(SEARCH);await until(async()=>/Already in the registry/.test(await said()),8000,'on file');
    assert((await said()).includes('Already in the registry as '+on.first_name+' '+on.surname)&&/Open that patient/.test(await said()),await said());
    eq(await f.evaluate(()=>document.getElementById('ap-idcard').classList.contains('pf-dup-idcard')),true);await shot(page,'add-found-'+w);
    await f.click('#ap-dup-note .ncb-btn');await f.waitForSelector('#mb #pcd-idcard, #mb [id$="-idcard"]',{timeout:8000});await f.evaluate(()=>closeModal());
    // Next can be pressed (nothing over it) and says what is missing; then page 2.
    await f.click('#ap-next',{timeout:5000});assert(/Before moving on, fill in: First name, Surname, Sex/.test(await f.textContent('#ap-steperr')),'Next says what is missing');
    await f.evaluate(()=>{pfShowStep('ap',2);});await page.waitForTimeout(400);eq((await f.textContent('#ap-pane-2 .pf-head')).trim(),'Stoma 1');
    eq(await f.$$eval('#ap-pane-2 .fg label',x=>x.filter(y=>y.offsetParent).map(y=>y.firstChild.textContent.trim())),['Stoma type *','Date of surgery *','Stoma location','Operation performed and findings *','Reason for stoma formation *'],'no date of discharge');await shot(page,'add-2-'+w);
    const c2=await box('.pf-nav>.btn-cancel'),back=await box('#ap-back'),save=await box('#ap-savebtn');assert(c2.r<=back.x&&back.r<save.x&&Math.abs(back.y-save.y)<=3,'Clear form, Back and Add Patient on one row');
    await f.click('.pf-nav>.btn-cancel');eq(await f.evaluate(()=>[document.getElementById('ap-wiz').dataset.step,document.getElementById('ap-idcard').value]),['1',''],'Clear form starts again');
    eq(errors.filter(e=>!/favicon|ERR_/.test(String(e))),[],'no page errors');await ctx.close();
  });

  await test('Encounter notes in 2027: Not seen today and Undo, a day without a record, Add reason, and an addendum on a saved review',async()=>{
    // Monday 28 Dec 2026, 09:30 in Malta. One review, on Wed 23; nothing on Thu 24; a public holiday, a Saturday with a reason and a Sunday.
    const {page,ctx,db,errors}=await newPage({viewport:{width:1366,height:768},at:'2026-12-28T08:30:00Z',tweak:db=>{
      const snap={stomas:[{uid:'base',number:'S1',type:'Loop Ileostomy',colour:'Healthy pink',output:['Flatus present'],skin:{status:'Healthy',problems:[]},appliances:['Test Bag 57mm'],accessories:[],complications:[],notes:''}],scope:['base'],notes:'First review.',referrals:[]},at='2026-12-23T09:05:00Z';
      db.patients.push({id:'nt1',first_name:'Test',surname:'Noted',id_card:'7000021M',sex:'Female',date_of_birth:'1958-04-11',stoma_type:'Loop Ileostomy',surgery_date:'2026-12-22',followup_status:'active',is_inpatient:true,inpatient_ward:'SW4',inpatient_bed:'11',inpatient_since:'2026-12-21'});
      db.clinical_records.push({id:'nte1',patient_id:'nt1',kind:'episode',record_date:'2026-12-21',is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW4, Bed 11'});
      db.encounters=[{id:'ntv1',patient_id:'nt1',episode_id:'nte1',encounter_date:'2026-12-23',created_at:at,created_by_name:'Test Nurse Two',created_by_email:'two@example.test',nursing_report:'First review.',assessment:{schema:2,current_version:1,snapshot:snap,versions:[{version:1,saved_at:at,author_name:'Test Nurse Two',author_email:'two@example.test',snapshot:snap,report:'First review.'}]}}];
      db.encounter_notes=[{id:'ntn1',patient_id:'nt1',episode_id:'nte1',encounter_id:null,kind:'not_seen',note_date:'2026-12-26',note_to:null,note_time:'',category:'Declined',from_who:'',body:'',corrects_id:null,created_at:'2026-12-26T09:15:00Z',created_by_name:'Test Nurse Two',created_by_email:'two@example.test'}];
      db.public_holidays=[{holiday_date:'2026-12-25',name:'Christmas Day'}];
    }});
    let s=5;const later=()=>ctx.clock.setFixedTime(new Date(Date.parse('2026-12-28T08:30:00Z')+(s+=5)*1000));   // the dialog ignores the second half of a double tap
    page.on('dialog',d=>d.accept());
    await page.goto(PAGE);await page.waitForSelector('#v2-h1');await page.goto(PAGE+'#care');await page.reload();
    await page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');
    const f=await (await page.$('iframe.v2-embed-frame')).contentFrame();
    const slot='.hv-notseen-slot[data-pid="nt1"]',notes=()=>f.evaluate(()=>window.__DB.encounter_notes.map(n=>[n.kind,n.note_date,n.category||'',n.encounter_id||'']));
    await f.waitForSelector(slot+' button',{timeout:20000});
    eq(await f.textContent(slot),'Not seen today','offered while there is no review today');
    await f.click(slot+' button');await f.waitForSelector('#mb .enote-reasons');later();
    eq(await f.$$eval('#mb .enote-reason svg.wse-ic',x=>x.length),7,'every reason has its 2027 line icon');
    if(SHOTS)await shot(page,'notes-not-seen');
    await f.click('#mb [data-reason="In theatre"]');await f.waitForSelector(slot+' .is-set');
    assert(/Not seen: in theatre · 09:30/.test(await f.textContent(slot)),'the Handover shows the reason and the time');
    eq((await notes()).slice(1),[['not_seen','2026-12-28','In theatre','']],'one note saved');
    await f.click('.enote-toast button');await until(async()=>await f.textContent(slot)==='Not seen today',8000,'undone');
    eq((await notes()).map(n=>n[0]),['not_seen','not_seen','entered_in_error'],'Undo adds a mark; nothing is removed');
    // The Encounter: only Thu 24 is a day with no record.
    await f.evaluate(()=>openEncounter('nt1'));await until(()=>f.evaluate(()=>/No record/.test(document.querySelector('.jenc-prev-scroll')?.textContent||'')),15000,'the pane says No record');
    const lines=()=>f.evaluate(()=>[...document.querySelectorAll('.jenc-prev-scroll .jenc-tl-quiet')].map(x=>x.textContent.replace(/\s+/g,' ').trim()));
    const before=(await lines()).join('\n');
    assert(/Thu 24 Dec ?POD 2 ?No record — no review or reason saved ?Add reason/.test(before),'Thu 24: '+before);
    eq((before.match(/No record/g)||[]).length,1,'not the holiday, the day with a reason or the Sunday');
    await f.evaluate(()=>{const b=document.querySelector('.jenc-prev');if(!b.classList.contains('is-open'))b.querySelector('[data-action="prev-toggle"]').click();});
    await f.click('.jenc-prev [data-enote="explain"]');await f.waitForSelector('#mb .enote-reasons');later();
    await f.click('#mb [data-reason="Off the ward (scan, test, outpatients)"]');
    await until(async()=>/Thu 24 Dec ?POD 2 ?.*Not seen — Off the ward/.test((await lines()).join('\n')),8000,'the reason takes the place of No record');
    assert(!/No record/.test((await lines()).join('\n')),'no day is left without a record');
    // The saved review: an addendum goes under it; the review itself stays as it was.
    const saved=await f.evaluate(()=>JSON.stringify(window.__DB.encounters));
    await f.evaluate(()=>openEncounter('nt1','ntv1'));await f.waitForSelector('#jenc-add-slot button',{timeout:15000});await f.click('#jenc-add-slot button');await f.waitForSelector('#enote-body');
    await f.click('#mb .enote-pill:has(input[value="CT or other imaging"])');await f.fill('#enote-who','test registrar');await f.fill('#enote-body','CT: no leak.');
    if(SHOTS)await shot(page,'notes-addendum');
    await f.click('#enote-save');await until(()=>f.evaluate(()=>/CT or other imaging · test registrar/.test(document.querySelector('.jenc-document')?.textContent||'')),10000,'shown under the review');
    eq((await notes()).pop(),['addendum','2026-12-28','CT or other imaging','ntv1'],'saved with the review it belongs to');
    eq(await f.evaluate(()=>JSON.stringify(window.__DB.encounters)),saved,'the saved review is not changed');
    // The admission page tells the whole story.
    await f.evaluate(()=>openCareEpisode('nte1','nt1'));await until(()=>f.evaluate(()=>/CT: no leak\./.test(document.querySelector('#page-care-episode')?.textContent||'')),15000,'admission page');
    const adm=await f.evaluate(()=>document.querySelector('#page-care-episode').textContent.replace(/\s+/g,' '));
    for(const want of ['Not seen — Christmas Day','Not seen — Declined','Not seen — Sunday','Not seen — Off the ward','CT: no leak.'])assert(adm.includes(want),'the admission page shows: '+want);
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');
    await ctx.close();
  });
  // Two patients in hospital since 24 December: one never reviewed, one reviewed once. Every Sunday and feast says by itself that nobody visited.
  const offDays=db=>{
    const snap={stomas:[{uid:'base',number:'S1',type:'Loop Ileostomy',colour:'Healthy pink',output:['Flatus present'],skin:{status:'Healthy',problems:[]},appliances:['Test Bag 57mm'],accessories:[],complications:[],notes:''}],scope:['base'],notes:'Made-up review.',referrals:[]},at='2026-12-28T09:05:00Z';
    [['of1','Unseen','7000041M'],['of2','Seenonce','7000042M']].forEach(([id,surname,card],i)=>{
      db.patients.push({id,first_name:'Test',surname,id_card:card,sex:'Female',date_of_birth:'1958-04-11',stoma_type:'Loop Ileostomy',surgery_date:'2026-12-24',followup_status:'active',is_inpatient:true,inpatient_ward:'SW4',inpatient_bed:String(11+i),inpatient_since:'2026-12-24'});
      db.clinical_records.push({id:'ofe'+(i+1),patient_id:id,kind:'episode',record_date:'2026-12-24',is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW4, Bed '+(11+i),episode_ref:'EP0'+(i+1)});});
    db.encounters=[{id:'ofv',patient_id:'of2',episode_id:'ofe2',encounter_date:'2026-12-28',created_at:at,created_by_name:'Test Nurse Two',created_by_email:'two@example.test',nursing_report:'Made-up review.',assessment:{schema:2,current_version:1,snapshot:snap,versions:[{version:1,saved_at:at,author_name:'Test Nurse Two',author_email:'two@example.test',snapshot:snap,report:'Made-up review.'}]}}];
    db.encounter_notes=[];db.handover_temporary_patients=[{id:'tmp1',first_name:'Test',surname:'Shortstay',id_card:'7000043M',ward:'SW4',bed:'14',created_at:'2026-12-24T09:00:00Z'}];
  };
  for(const [day,label,size] of [['2027-01-03','Sunday',{viewport:{width:1536,height:730}}],['2027-01-01','New Year\u2019s Day (1 January)',{viewport:{width:1536,height:730}}],['2027-01-03','Sunday',{viewport:{width:390,height:844},touch:true,mobile:true}]])
  await test('Not seen on '+day+(size.mobile?' on a phone':'')+': every patient on the Handover says so by itself, an Encounter takes its place, and the days stay with the admission',async()=>{
    const {page,ctx,errors}=await newPage({...size,at:day+'T08:30:00Z',tweak:offDays});page.on('dialog',d=>d.accept());
    await ctx.addInitScript(()=>{window.__RPC=Object.assign(window.__RPC||{},{save_jason_encounter:a=>{const at=new Date().toISOString(),by={author_name:'Test Nurse',author_email:'nurse.test@example.test'},snapshot=JSON.parse(JSON.stringify(a.p_snapshot));
      const row={id:'ofn',patient_id:a.p_patient_id,episode_id:a.p_episode_id,encounter_date:new Date().toLocaleDateString('en-CA'),created_at:at,created_by_name:by.author_name,created_by_email:by.author_email,nursing_report:a.p_report,assessment:{schema:2,current_version:1,snapshot,versions:[{version:1,saved_at:at,...by,snapshot,report:a.p_report}]}};
      window.__DB.encounters.push(row);return {data:JSON.parse(JSON.stringify(row)),error:null};}});});
    await page.goto(PAGE);await page.waitForSelector('#v2-h1');await page.goto(PAGE+'#page=handover');await page.reload();await page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');
    const f=await (await page.$('iframe.v2-embed-frame')).contentFrame(),slot=id=>'.hv-notseen-slot[data-pid="'+id+'"]',says=async id=>(await f.textContent(slot(id))).replace(/'/g,'\u2019').replace(/\s+/g,' ').trim();
    await f.waitForSelector(slot('of2')+' .hv-notseen',{timeout:20000});
    for(const id of ['of1','of2']){assert((await says(id)).endsWith('Not seen: '+label),id+': '+await says(id));eq(await f.$$eval(slot(id)+' button',x=>x.length),0,'nothing to press');}
    const box=await f.$eval(slot('of1')+' .hv-notseen',e=>{const r=e.getBoundingClientRect(),c=e.closest('td').getBoundingClientRect();return [r.left>=c.left&&r.right<=c.right+1,r.width>60];});eq(box,[true,true],'inside its column');
    if(SHOTS)await shot(page,'off-handover-'+day+(size.mobile?'-phone':''));
    // Seen after all: the review takes its place on the Handover and in the admission.
    await f.evaluate(()=>openEncounter('of1'));await f.waitForSelector('#jenc-notes',{timeout:15000});
    eq([await f.$$eval('#page-jason-encounters [data-step]',x=>x.map(e=>e.dataset.step)),await f.$$eval('#page-jason-encounters [data-kind="referral"],#page-jason-encounters [data-action="add-referral"]',x=>x.length)],[['review','appliances','report','infection'],0],'no referral part');
    const pane=await f.evaluate(()=>document.querySelector('.jenc-prev-scroll').textContent.replace(/\s+/g,' '));assert(/Fri 25 Dec.*Not seen — Christmas Day.*Sun 27 Dec.*Not seen — Sunday/.test(pane),'the days before are read beside the form: '+pane);
    if(SHOTS)await shot(page,'off-encounter-'+day+(size.mobile?'-phone':''));
    await f.fill('#jenc-notes','Made-up visit on a day off.');await f.click('#jenc-save');await until(()=>f.evaluate(()=>/saved · V1/.test(document.getElementById('jenc-message')?.textContent||'')),15000,'saved');
    await f.evaluate(()=>switchTab('handover'));await until(()=>f.evaluate(s=>{const e=document.querySelector(s);return !!e&&e.dataset.done==='1'&&!e.textContent;},slot('of1')),15000,'the patient was seen');assert((await says('of2')).endsWith('Not seen: '+label),'the other patient still says it');
    const adm=async(ep,id)=>{await f.evaluate(([ep,id])=>openCareEpisode(ep,id),[ep,id]);await until(()=>f.evaluate(()=>/Christmas Day/.test(document.querySelector('#page-care-episode.active .jenc-adm-tl')?.textContent||'')),15000,'the admission');return f.evaluate(()=>[...document.querySelectorAll('#page-care-episode .jenc-tl-novisit')].map(x=>x.textContent.replace(/\s+/g,' ').replace(/'/g,'\u2019').replace(/POD \d+/,'').replace(/\s+/g,' ').trim()));};
    const all=['Fri 25 Dec|Christmas Day','Sun 27 Dec|Sunday','Fri 1 Jan|New Year\u2019s Day'].concat(day.endsWith('03')?['Sun 3 Jan|Sunday']:[]),have=l=>l.map(x=>x.replace(/^(\w+ \d+ \w+)(?: \d{4})? ?\D*?Not seen — /,'$1|'));
    eq(have(await adm('ofe2','of2')),all,'each day off of the admission, the first review included');eq(have(await adm('ofe1','of1')),all.slice(0,-1),'without the day the patient was seen');
    if(SHOTS)await shot(page,'off-admission-'+day+(size.mobile?'-phone':''));
    // The patient's profile keeps them with that admission, in one row that opens it.
    await f.evaluate(()=>openPatientRecord('of2'));const row='#page-patient-record .pd-notseen';await f.waitForSelector(row,{state:'attached',timeout:20000});
    const line=await f.$eval(row,e=>{const tr=e.closest('tr,.pd-row,article,li')||e.parentElement;return [e.textContent.replace(/\s+/g,' ').replace(/'/g,'\u2019').trim(),/Open admission/.test(tr.textContent)];});
    assert(all.every(d=>{const [when,why]=d.split('|');return new RegExp(when+'(?: \\d{4})? — '+why.replace(/[()]/g,'.')).test(line[0]);}),'the days and why: '+line[0]);eq([line[1],await f.$$eval(row,x=>x.length)],[true,1],'one row for the admission');
    eq(await f.evaluate(()=>{const d=document.getElementById('pd-search-type').closest('details');if(d)d.open=true;const [q,t,o]=['pd-search-q','pd-search-type','pd-sort'].map(id=>document.getElementById(id).getBoundingClientRect());return [q.width>200,t.width>100,o.width>100,Math.abs(t.top-o.top)<2,innerWidth>480===(Math.abs(q.top-t.top)<6)];}),[true,true,true,true,true],'the search of the profile: one line on a computer, two on a phone');
    if(SHOTS){await f.evaluate(()=>{const e=document.querySelector('.pd-notseen');for(let d=e.closest('details');d;d=d.parentElement.closest('details'))d.open=true;e.scrollIntoView({block:'center'});});await page.waitForTimeout(300);await shot(page,'off-profile-'+day+(size.mobile?'-phone':''));}
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });
  await test('A Handover left open at midnight from Saturday to Sunday reads Not seen: Sunday by itself, every feast has its name, and a note being typed is not touched',async()=>{
    const {page,ctx,errors}=await newPage({viewport:{width:1366,height:768},at:'2027-01-02T22:58:00Z',tweak:offDays});
    await page.goto(PAGE);await page.waitForSelector('#v2-h1');await page.goto(PAGE+'#page=handover');await page.reload();await page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');
    const f=await (await page.$('iframe.v2-embed-frame')).contentFrame(),slot='.hv-notseen-slot[data-pid="of2"]',note='#hv-table tr[data-pid="of1"] .hv-note';
    await f.waitForSelector(slot+' button',{timeout:20000});eq(await f.textContent(slot),'Not seen today','on the Saturday a nurse says why');
    eq(await f.evaluate(()=>['2026-12-25','2027-01-01','2027-02-10','2027-03-19','2027-03-26','2027-03-31','2027-05-01','2027-08-15','2027-12-13','2027-01-04'].map(d=>holidays[d]||'-')),
      ['Christmas Day',"New Year's Day","Feast of St Paul's Shipwreck",'Feast of St Joseph','Good Friday','Freedom Day',"Worker's Day",'Feast of the Assumption','Republic Day','-'],'the names of the feasts');
    await f.evaluate(()=>{const s=window.setInterval;window.setInterval=(fn,ms,...a)=>s(fn,ms===60000?150:ms,...a);startDateRolloverWatch();window.setInterval=s;});   // the watch looks once a minute
    await f.focus(note);await page.keyboard.type('Made-up half');await ctx.clock.setFixedTime(new Date('2027-01-02T23:01:00Z'));await page.waitForTimeout(1200);
    eq(await f.$eval(note,e=>[e.value,document.activeElement===e]),['Made-up half',true],'the note being typed stays');
    await page.keyboard.type(' note');await f.evaluate(()=>document.activeElement.blur());
    await until(async()=>/Not seen: Sunday/.test(await f.textContent(slot).catch(()=>'')),15000,'the new day is read by itself');eq(await f.$$eval(slot+' button',x=>x.length),0,'nothing to press');
    eq(await f.$eval(note,e=>e.value),'Made-up half note','and the note is saved');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });
  await test('The care-plan email to Comcare writes the latest surgery, the same as the profile',async()=>{
    const {page,errors,ctx}=await newPage({tweak:db=>{db.patients=[{id:'cm1',first_name:'Test',surname:'Mailed',id_card:'870001M',sex:'Female',date_of_birth:'1950-02-03',surgery_date:'2013-08-24',stoma_type:'End ileostomy',procedure_performed:'Made-up first',reversal_date:'2026-12-11',
      extra_stomas:[{uid:'n1',type:'Loop Colostomy',formed_date:'2026-12-11',operation:'Made-up latest'}],followup_status:'active',is_inpatient:true,inpatient_ward:'W1',inpatient_bed:'1',community_care:'yes'}];}});
    await page.goto(PAGE+'#page=patients');const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();
    await until(()=>f.evaluate(()=>patientDirectoryRows.length===1).catch(()=>false),20000,'the registry');
    await f.evaluate(()=>{window.__mail=[];openMailtoLink=h=>window.__mail.push(h);window.alert=()=>{};return openVerifyCarePlan('cm1');});
    await f.click('#mb button:has-text("Email care plan to Comcare")');
    const mail=new URL((await until(()=>f.evaluate(()=>window.__mail),4000,'the email'))[0]),body=mail.searchParams.get('body');
    assert(body.includes('Ms Test Mailed (870001M) underwent Made-up latest on 11 Dec 2026 and was discharged on '),body);
    assert(!/Made-up first|2013/.test(body),'not the first surgery');assert(/twice daily \(BD\) for the colostomy/.test(body),'the visits are for the stoma the patient has now');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  await test('Discharge in 2027: one question at a time, the Comcare letter first when it is needed, then Postop Discharges; Undo; nothing behind the phone’s bottom bar',async()=>{
    const dc=more=>({surname:'Borg-Example',first_name:'Mary',sex:'Female',date_of_birth:'1958-04-11',stoma_type:'Loop Ileostomy',stoma_location:'RIF',surgery_date:'2026-12-21',inpatient_since:'2026-12-20',followup_status:'active',
      is_inpatient:true,inpatient_ward:'SW4',inpatient_bed:'11',consultant:'Mr. Alex Example',procedure_performed:'Test resection with loop ileostomy',schedule_five_permit:'collected',discharge_date:null,extra_stomas:null,...more});
    const people=db=>{
      db.patients.push(dc({id:'dc1',id_card:'7000031M',community_care:'yes',comcare_plan_sent_date:null}),dc({id:'dc2',id_card:'7000032M',surname:'Letterdone',inpatient_bed:'12',community_care:'no',community_care_date:'2026-11-02'}));
      ['dc1','dc2'].forEach(id=>db.clinical_records.push({id:'dce-'+id,patient_id:id,kind:'episode',record_date:'2026-12-20',is_current:true,discharge_date:null,status:'Admitted',title:'Inpatient visit',detail:'Ward SW4, Bed 11',
        appliances:JSON.stringify([{stoma_uid:'base',appliances:['Hollister 25300','Hollister 25760'],accessories:[],flange_due:'2026-12-31'}])}));
      db.patient_discharge_letters=[{id:'dcl2',patient_id:'dc2',created_at:'2026-12-27T09:00:00Z',created_by_name:'Test Nurse Two',letter_date:'27th December 2026',filename:'x',stoma_uids:['base'],
        letter_html:'<html><head></head><body><div class="WordSection1"><p>Dear Community Nurses,</p><p>Synthetic letter.</p></div></body></html>'}];
    };
    const start=async size=>{
      const o=await newPage({...size,at:'2026-12-28T08:30:00Z',tweak:people});let s=0;
      const later=()=>o.ctx.clock.setFixedTime(new Date(Date.parse('2026-12-28T08:30:00Z')+(s+=5)*1000));   // the steps ignore the second half of a double tap
      o.page.on('dialog',d=>d.accept());
      await o.page.goto(PAGE);await o.page.waitForSelector('#v2-h1');await o.page.goto(PAGE+'#page=handover');await o.page.reload();
      await o.page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');
      const f=await (await o.page.$('iframe.v2-embed-frame')).contentFrame(),row=id=>'#hv-table tr[data-pid="'+id+'"]';
      await f.waitForSelector(row('dc1')+' .hv-discharge-patient',{timeout:20000});
      const says=(want,ms)=>until(()=>f.evaluate(w=>document.querySelector('#mo.open #mb .ds-body')?.innerText.replace(/\s+/g,' ').includes(w),want),ms||6000,'the window says: '+want);
      const tap=async act=>{await later();await f.click('#mb [data-ds="'+act+'"]');};
      const rec=id=>f.evaluate(id=>{const p=window.__DB.patients.find(x=>x.id===id),e=window.__DB.clinical_records.find(x=>x.id==='dce-'+id);return [p.is_inpatient,p.community_care,p.community_care_date||null,p.discharge_date||null,e.is_current];},id);
      return {...o,f,row,says,tap,rec};
    };
    const a=await start({viewport:{width:1366,height:768}}),{f,page,ctx}=a;
    const look=await f.evaluate(sel=>{const tr=document.querySelector(sel);return [/hv-comm-pending/.test(tr.className),/Comcare/.test(tr.textContent)];},a.row('dc1'));
    eq(look,[false,false],'a community care patient keeps their own row colour, with no flag and no Verify button');
    eq(await f.evaluate(HELP_DISCHARGE),[['discharge-2027'],false,true],'Help inside 2027 describes these steps only');
    await f.click(a.row('dc1')+' .hv-discharge-patient');await a.says('How is Mary Borg-Example leaving?');
    if(SHOTS)await shot(page,'discharge-1');
    await a.tap('pick:postop');await a.says('Are you sure you want to discharge Mary Borg-Example?');
    await a.tap('to:care');await a.says('Is a community care referral needed?');
    const [letter]=await Promise.all([ctx.waitForEvent('page'),a.tap('care:yes')]);letter.on('dialog',d=>d.accept());
    await a.says('A Comcare discharge letter is needed first');
    await letter.waitForSelector('#record-colour',{timeout:15000});
    eq(await letter.inputValue('.fld-salutation'),'Dear Community Nurses,','the letter is addressed to the community nurses');
    await a.says('The Comcare discharge letter is not finished yet',15000);await a.says('Peristomal skin');
    if(SHOTS)await shot(page,'discharge-2-letter');
    await letter.evaluate(()=>{recordSetAssessment('colour','healthy pink');recordSetAssessment('function','functioning well');recordSetAssessment('skin','intact');WZ.teaching='yes';WZ.teachingWith='patient';applyRecordedLetter();
      document.querySelector('.fld-salutation').dispatchEvent(new Event('change',{bubbles:true}));});
    await a.says('signed by Test Jason',15000);await a.says('Are you sure you want to discharge Mary Borg-Example?');
    if(SHOTS)await shot(page,'discharge-3-sure');
    eq(await a.rec('dc1'),[true,'yes',null,null,true],'nothing is recorded before the last Yes');
    await a.tap('commit');await a.says('Mary Borg-Example is now in Postop Discharges',15000);
    if(SHOTS)await shot(page,'discharge-4-done');
    eq(await a.rec('dc1'),[false,'yes','2026-12-28','2026-12-28',false],'discharged, with the community care answer');
    eq(await f.evaluate(sel=>!!document.querySelector(sel),a.row('dc1')),false,'off the Handover');
    eq(await f.evaluate(()=>postopNotListedReason('dc1')===''),true,'and really on that list');
    await a.tap('postop');
    await until(()=>page.evaluate(()=>document.querySelector('#v2-h1').textContent==='Postop Discharges'),6000,'the 2027 page opens Postop Discharges');
    await page.waitForSelector('iframe.v2-embed-frame[data-page="postop"]',{timeout:8000});   // each frame of a test starts with its own copy of the records
    eq(a.errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
    // On a phone: every button of the window can be reached, and Undo puts everything back.
    const b=await start({viewport:{width:390,height:844},touch:true,mobile:true});
    const clear=async(name)=>{const box=await (await b.f.waitForSelector('#mb .ds-acts button:last-child')).boundingBox(),bar=await b.page.locator('#v2-bottom').boundingBox();
      assert(box&&bar&&box.y>=0&&box.y+box.height<=bar.y,name+': the last button is above the bottom bar ('+JSON.stringify([box,bar])+')');};
    await b.f.evaluate(sel=>document.querySelector(sel).click(),b.row('dc2')+' .hv-discharge-patient');await b.says('How is Mary Letterdone leaving?');
    await b.tap('pick:old');await b.says('Are you sure');await clear('Are you sure');
    await b.tap('to:care');await b.says('community care referral');
    await b.tap('care:yes');await b.says('signed by Test Nurse Two');await clear('last question');   // the letter is already there: no stop
    eq(b.ctx.pages().length,1,'no letter opened');
    await b.tap('commit');await b.says('This was not a postop discharge',15000);await clear('done');
    eq(await b.rec('dc2'),[false,'yes','2026-12-28',null,false]);
    await b.tap('undo');await until(()=>b.f.evaluate(sel=>!document.querySelector('#mo.open')&&!!document.querySelector(sel),b.row('dc2')),15000,'back on the Handover');
    eq(await b.rec('dc2'),[true,'no','2026-11-02',null,true],'as before the discharge');
    eq(b.errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors on the phone');await b.ctx.close();
  });

  await test('A stoma corrected from Mucus Fistula to End Ileostomy reads Ileo on the Handover; the other stays MF',async()=>{
    const tw=db=>{const base={id_card:'9000071T',first_name:'Test',is_inpatient:true,inpatient_ward:'W5',inpatient_bed:'1',followup_status:'active',surgery_date:addDay(TODAY,-3),stoma_type:'Mucus Fistula',stoma_location:'RIF'};
      const ep=(id,pid)=>({id,patient_id:pid,kind:'episode',status:'Admitted',record_date:addDay(TODAY,-3),is_current:true,discharge_date:null,appliances:JSON.stringify([{stoma_uid:'base',stoma_short:'MF RIF',appliances:['Lentell 100mm'],changed_on:addDay(TODAY,-1)},{stoma_uid:'st2',stoma_short:'MF LIF',appliances:['Lentell 100mm'],changed_on:addDay(TODAY,-1)}])});
      // mf1: both entered as a mucus fistula. mf2: the type was corrected before this fix and the old mark stayed. mf3: a real one, made from an ileostomy.
      db.patients.push({...base,id:'mf1',surname:'Both',initial_stomas:[{uid:'st2',type:'Mucus Fistula',location:'LIF',mucus_fistula:true}]},
        {...base,id:'mf2',id_card:'9000072T',surname:'Stuck',inpatient_bed:'2',initial_stomas:[{uid:'st2',type:'End Ileostomy',location:'LIF',mucus_fistula:true}]},
        {...base,id:'mf3',id_card:'9000073T',surname:'Real',inpatient_bed:'3',stoma_type:'End Ileostomy',initial_stomas:[{uid:'st2',type:'Loop Ileostomy',location:'LIF',mucus_fistula:true}]});
      db.clinical_records.push(ep('mfe1','mf1'),ep('mfe2','mf2'),ep('mfe3','mf3'));};
    const {page,ctx}=await newPage({tweak:tw});await page.goto(CURRENT+'?stay=1#tab=handover');await page.waitForSelector('#hv-table tr[data-pid="mf3"]',{timeout:20000});
    const line=id=>page.evaluate(async id=>{const r=(await fetchPatientById(id)).data;const rows=[r];await attachHandoverApplianceLines(rows);return rows[0]._applianceLine;},id);
    eq((await line('mf1')).match(/MF|Ileo/g),['MF','MF'],'as entered');
    // The old mark is recognised by itself, everywhere, and editing the patient never writes the wrong name.
    eq((await line('mf2')).match(/MF|Ileo/g).sort(),['Ileo','MF'],'corrected earlier: right without touching it');
    eq(await page.evaluate(()=>fetchPatientById('mf2').then(r=>[patientStomaList(r.data).map(stomaTypeName),/<option selected>End Ileostomy/.test(initialStomaRowHTML(parseInitialStomas(r.data)[0]))])),[['Mucus Fistula','End Ileostomy'],true],'profile and form');
    eq((await line('mf3')).match(/MF|Ileo/g).sort(),['Ileo','MF'],'beside a working stoma, a marked one stays a fistula');
    eq(await page.evaluate(()=>{const B={surgery_date:'2026-01-01',stoma_type:'Mucus Fistula'},m=(t,x)=>({type:t,mucus_fistula:true,...x}),f=p=>parseInitialStomas(p).concat(parseStomas(p)).filter(s=>s.mucus_fistula).length;
      return [f({...B,initial_stomas:[m('End Ileostomy'),m('End Colostomy')]}),f({...B,reversal_date:'2026-02-01',initial_stomas:[m('End Ileostomy')]}),f({...B,initial_stomas:[m('End Ileostomy')],extra_refashionings:[{type:'Loop Ileostomy'}]}),f({...B,initial_stomas:[m('Mucus Fistula')]}),f({...B,extra_stomas:JSON.stringify([m('End Ileostomy')])})];}),[2,1,1,1,0],'any doubt: left as recorded');
    for(const id of ['mf1']){
      await page.evaluate(id=>openStomaModal(id,'initial:st2'),id);await page.waitForSelector('#sm-type');
      eq(await page.inputValue('#sm-type'),'Mucus Fistula','the window says what the Handover says');
      await page.selectOption('#sm-type','End Ileostomy');await page.evaluate(()=>{const y=document.querySelector('input[name="sm-present"][value=yes]');if(!y.checked)y.click();});await page.evaluate(()=>saveStomaModal());
      await until(()=>page.evaluate(id=>fetchPatientById(id).then(r=>{const s=parseInitialStomas(r.data)[0];return s.type==='End Ileostomy'&&s.mucus_fistula===false;}),id),8000,'saved without the old mark '+id);
      eq((await line(id)).match(/MF|Ileo/g).sort(),['Ileo','MF'],'one ileostomy, one mucous fistula');
      await page.evaluate(()=>closeModal());
    }
    // Saved without touching the type: still a mucus fistula, and what it was made from is kept.
    await page.evaluate(()=>openStomaModal('mf3','initial:st2'));await page.waitForSelector('#sm-type');await page.evaluate(()=>{const y=document.querySelector('input[name="sm-present"][value=yes]');if(!y.checked)y.click();});await page.evaluate(()=>saveStomaModal());await page.waitForTimeout(400);
    eq(await page.evaluate(()=>fetchPatientById('mf3').then(r=>{const s=parseInitialStomas(r.data)[0];return [s.type,s.mucus_fistula];})),['Loop Ileostomy',true],'left as it was');
    await ctx.close();
    const n=await newPage({tweak:tw});await openWs(n.page);
    eq(await n.page.evaluate(async()=>{const {rows}=await WSData.patients();return ['mf1','mf2','mf3'].map(id=>rows.find(p=>p.id===id)._stomas.map(s=>s.type).sort());}),
      [['Mucus Fistula','Mucus Fistula'],['End Ileostomy','Mucus Fistula'],['End Ileostomy','Mucus Fistula']],'2027 reads them the same way');await n.ctx.close();
  });
  await test('Current version: the date in the top bar never runs under the buttons, whatever the width',async()=>{
    const {page,ctx}=await newPage({viewport:{width:1366,height:800}});await page.goto(CURRENT+'?stay=1#tab=handover');await page.waitForSelector('#hv-table, .report-note, #tb-date',{timeout:20000});await page.waitForTimeout(500);
    const read=()=>page.evaluate(()=>{document.getElementById('nav-back').style.display='';for(const id of ['email-inbox-btn','connect-btn','research-btn'])document.getElementById(id).style.display='';   // the fullest bar
      const seen=el=>el.offsetParent&&el.getBoundingClientRect(),d=seen(document.getElementById('tb-date')),l=seen(document.querySelector('.topbar .tb-logo')),b=[...document.querySelectorAll('.topbar>button,.topbar>.bell-wrap')].map(seen).filter(Boolean),left=Math.min(...b.map(r=>r.left));
      return [!d||d.right<=left+.5,!l||l.right<=left+.5,Math.max(...b.map(r=>r.right))<=innerWidth+.5];});
    for(const w of [1366,1100,980,923,860,800,769,700,390]){await page.setViewportSize({width:w,height:800});await page.waitForTimeout(80);eq(await read(),[true,true,true],'date, name and buttons apart at '+w+' '+await page.evaluate(()=>[...document.querySelectorAll('.topbar>*,.tb-identity>*')].filter(e=>e.offsetParent).map(e=>(e.id||e.className)+':'+Math.round(e.getBoundingClientRect().left)+'-'+Math.round(e.getBoundingClientRect().right)).join(' ')));if(SHOTS&&w===923)await shot(page,'topbar-923');}
    await ctx.close();
  });
  await test('Handover: \"SW 2\" and \"SW2\" are one ward: one grey or white block, by bed, on screen and in print, in both versions',async()=>{
    const list=[['NMW','18'],['ORTHO 2','5'],['SW 2','11'],['SW2','16'],['SW2','3'],['SW4','1'],['SW4','3']];
    const tweak=db=>{db.patients=list.map(([w,b],i)=>({id:'wb'+i,first_name:'Test',surname:'Block'+i,id_card:String(7300000+i)+'M',followup_status:'active',is_inpatient:true,inpatient_since:'2026-12-20',surgery_date:'2026-12-21',stoma_type:'Loop Ileostomy',inpatient_ward:w,inpatient_bed:b}));db.clinical_records=[];db.encounters=[];db.siting_sessions=[];};
    const read=fr=>fr.evaluate(()=>{const doc=new DOMParser().parseFromString(handoverSheetDocHTML({autoPrint:false,look:''}),'text/html');
      return {rows:[...document.querySelectorAll('#hv-table tbody tr')].map(tr=>[tr.querySelector('.hv-ward').value,tr.querySelector('.hv-bed').value,/wg-odd/.test(tr.className)?'grey':'white']),paper:[...doc.querySelectorAll('tbody tr')].filter(tr=>/wg-/.test(tr.className)).map(tr=>/wg-odd/.test(tr.className)?'grey':'white')};});
    const want=[['NMW','18','grey'],['ORTHO 2','5','white'],['SW2','3','grey'],['SW2','11','grey'],['SW2','16','grey'],['SW4','1','white'],['SW4','3','white']];
    const now=await newPage({user:OTHER,tweak});await now.page.goto(CURRENT+'?stay=1#tab=handover');await now.page.waitForSelector('#hv-table tr[data-pid="wb6"]',{timeout:20000});
    const a=await read(now.page);eq(a.rows,want,'the current version');eq(a.paper.slice(0,7),want.map(r=>r[2]),'its print');
    if(SHOTS)await shot(now.page,'ward-blocks');await now.ctx.close();
    const {page,ctx}=await newPage({tweak});await page.goto(PAGE+'#page=handover');
    const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();await f.waitForSelector('#hv-table tr[data-pid="wb6"]',{timeout:20000});
    eq((await read(f)).rows,want,'2027');await ctx.close();
  });

  await test('The Handover in the 2027 look: same rows, words and colour coding; its own tab and its printed sheet; the current version keeps its own',async()=>{
    // One patient for each colour code, and a ward name too long for its column.
    const seed=db=>{
      const base={followup_status:'active',is_inpatient:true,inpatient_since:'2026-12-20',surgery_date:'2026-12-21',sex:'Female',date_of_birth:'1958-04-11',consultant:'Mr. Alex Example',procedure_performed:'Synthetic operation with loop ileostomy',stoma_type:'Loop Ileostomy'};
      const list=[['Orange','MAU1','3',{inpatient_nurse_notes:'For discharge after review. Daughter visits at four.'}],['Red','SAU1','12',{schedule_five_permit:'in_ward',schedule_five_left_date:'2026-12-20'}],
        ['Infected','SW2','4',{inpatient_nurse_notes:'MRSA +ve, side room',discharge_letter:'done',discharge_letter_done_date:'2026-12-27'}],['Reviewed','SW4','11',{schedule_five_permit:'signed',schedule_five_left_date:'2026-12-20',schedule_five_signed_date:'2026-12-23'}],
        ['Fistula','SW4','14',{patient_kind:'fistula',stoma_type:null,fistula_category:'fistula',schedule_five_permit:'collected',schedule_five_collected_date:'2026-12-27'}],['Farward','WONDERLAND','12',{}]];
      db.patients=list.map(([surname,ward,bed,more],i)=>({...base,id:'lk'+i,first_name:'Test',surname,id_card:String(7200000+i)+'M',inpatient_ward:ward,inpatient_bed:bed,...more})).concat(
        {...base,id:'lkr',first_name:'Test',surname:'Reversal',id_card:'7200020M',is_inpatient:false,inpatient_since:null,proposed_reversal_date:'2026-12-28',surgery_date:'2026-03-02'});
      db.clinical_records=list.map((x,i)=>({id:'lke'+i,patient_id:'lk'+i,kind:'episode',record_date:'2026-12-20',is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward '+x[1]+', Bed '+x[2],appliances:i%2?'[]':JSON.stringify([{stoma_uid:'base',appliances:['Test Bag 57mm'],accessories:[],flange_due:''}])}));
      db.encounters=[{id:'lkv',patient_id:'lk3',episode_id:'lke3',encounter_date:'2026-12-28',created_at:'2026-12-28T07:40:00Z',nursing_report:'Reviewed.',assessment:{}}];db.siting_sessions=[];
    };
    const opt={viewport:{width:1366,height:900},at:'2026-12-28T08:30:00Z',tweak:seed};
    const read=fr=>fr.evaluate(()=>{
      const say=el=>[...el.querySelectorAll('input,textarea')].reduce((t,x)=>t+' '+x.value,el.textContent).replace(/\p{Extended_Pictographic}|\uFE0F/gu,'').replace(/\s+/g,' ').trim();
      const paint=(tr,sel)=>{const el=tr.querySelector(sel);if(!el)return null;const c=getComputedStyle(el);return [c.backgroundColor,c.color].join(' / ');};
      const t=document.getElementById('hv-table'),h=t.querySelector('thead tr:not(.hv-bannerrow) th'),c=getComputedStyle(h),bin=t.querySelector('tr[data-pid="lk5"] .hv-wbin');
      return {heads:[...t.querySelectorAll('thead tr:not(.hv-bannerrow) th')].map(say),rows:[...t.querySelectorAll('tbody tr')].map(tr=>[...tr.children].map(say)),
        codes:[...t.querySelectorAll('tbody tr')].map(tr=>[tr.className,getComputedStyle(tr.children[0]).backgroundColor,getComputedStyle(tr.children[0]).boxShadow,tr.querySelector('.hv-inf')&&getComputedStyle(tr.querySelector('.hv-inf')).backgroundColor,paint(tr,'.hv-appl'),paint(tr,'.hv-note:not(:placeholder-shown)'),paint(tr,'.hs-btn'),paint(tr,'td:nth-child(7) .hs-btn'),paint(tr,'.hv-await-badge'),paint(tr,'.fistula-tag')]),
        tick:getComputedStyle(t.querySelector('th.icon')).backgroundColor,look:{letters:getComputedStyle(t).fontFamily.split(',')[0],head:c.backgroundColor},
        ward:[bin,...bin.children].every(x=>x.scrollWidth<=x.clientWidth+1)};});
    const now=await newPage({...opt,user:OTHER});await now.page.goto(CURRENT+'?stay=1#tab=handover');await now.page.waitForSelector('#hv-table tr[data-pid="lk5"]',{timeout:20000});await now.page.waitForTimeout(400);
    const a=await read(now.page);
    eq(a.look,{letters:'Inter',head:'rgb(0, 0, 0)'},'the current version keeps its black header');
    eq(await now.page.inputValue('#hv-table tr[data-pid="lk5"] .hv-ward'),'W/Land','Wonderland, saved with its whole name, is written W/Land');
    const inside=()=>now.page.evaluate(()=>{const td=document.querySelector('#hv-table tr[data-pid="lk5"] td.hv-wb'),r=td.getBoundingClientRect();return [...td.querySelectorAll('.hv-inp')].every(x=>{const b=x.getBoundingClientRect();return b.right<=r.right+1&&x.scrollWidth<=x.clientWidth+1;});});
    const typeWard=v=>now.page.evaluate(v=>{const el=document.querySelector('#hv-table tr[data-pid="lk5"] .hv-ward');el.value=v;fitWardBed(el);},v);
    for(const size of [null,16]){await now.page.evaluate(v=>setHandoverFont(v),size);
      for(const w of ['W/Land','DISNEYLAND','PALLIATIVE CARE']){await typeWard(w);eq(await inside(),true,w+' and the bed stay inside the Ward column, letters '+(size||'Auto'));}}
    if(SHOTS){await now.page.evaluate(()=>setHandoverFont(null));await now.page.locator('#hv-table tr[data-pid="lk5"]').scrollIntoViewIfNeeded();await shot(now.page,'handover-now');await typeWard('DISNEYLAND');await shot(now.page,'handover-now-long');}
    await now.page.evaluate(()=>setHandoverFont(null));await now.page.fill('#hv-table tr[data-pid="lk5"] .hv-ward','wonderland');await now.page.press('#hv-table tr[data-pid="lk5"] .hv-ward','Tab');
    await until(()=>now.page.evaluate(()=>window.__DB.patients.find(p=>p.id==='lk5').inpatient_ward==='W/Land'),5000,'typed in full, it is saved as W/Land');
    const paper=await now.page.evaluate(()=>handoverSheetDocHTML({autoPrint:false,look:document.documentElement.classList.contains('ws-embed')?'2027':''}));
    assert(/font-family:Arial/.test(paper)&&!/Inter/.test(paper.split('</style>')[0])&&!/class="hv-mark/.test(paper),'and its own printed sheet');
    await now.ctx.close();
    const {page,ctx,errors}=await newPage(opt);await page.goto(PAGE+'#page=handover');
    const f=await (await page.waitForSelector('iframe.v2-embed-frame',{timeout:15000})).contentFrame();await f.waitForSelector('#hv-table tr[data-pid="lk5"]',{timeout:20000});await page.waitForTimeout(400);
    const b=await read(f);
    eq(b.look,{letters:'Inter',head:'rgb(240, 243, 248)'},'the 2027 look');
    eq([b.heads,b.rows],[a.heads,a.rows],'the same columns and patients, in the same order, with the same words');
    eq([b.codes,b.tick],[a.codes,a.tick],'the same colour coding');
    eq(b.ward,true,'a long ward name stays inside its cell');
    if(SHOTS)await shot(page,'handover-2027');
    // "Open handover page": a tab of its own that stays on the Handover, in the same look (also for the person who is sent to 2027).
    const [tab]=await Promise.all([ctx.waitForEvent('page'),f.click('button[onclick="openHandoverInNewTab()"]')]);
    await tab.waitForURL(/index\.html\?stay=1&look=2027#handover$/,{timeout:15000});await tab.waitForSelector('#hv-table tr[data-pid="lk5"]',{timeout:20000});await tab.waitForTimeout(400);
    const own=await read(tab);eq([own.look,own.rows,own.codes],[b.look,b.rows,b.codes],'the same table in its own tab');
    eq(await tab.evaluate(()=>[document.documentElement.className.includes('ws-own-tab'),document.documentElement.scrollWidth<=innerWidth,document.body.classList.contains('ho-only')]),[true,true,true],'the sheet only, with nothing cut off');
    // The printed sheet: two pages, both sides line up, and nothing is cut.
    const sheet=await tab.evaluate(async()=>handoverSheetDocHTML({autoPrint:false,rotation:await window.SurgicalRotation?.handoverDirectory?.(SB),look:'2027'}));
    await ctx.route(BASE+'/sheet-2027.html',r=>r.fulfill({body:sheet,contentType:'text/html; charset=utf-8'}));
    const p=await ctx.newPage();await p.goto(BASE+'/sheet-2027.html');await p.waitForFunction(()=>document.documentElement.dataset.handoverReady==='1',null,{timeout:15000});
    if(SHOTS)await p.screenshot({path:path.join(SHOTS,'handover-2027-sheet.png'),fullPage:true});
    await p.emulateMedia({media:'print'});
    const print=await p.evaluate(()=>{
      const pages=[...document.querySelectorAll('.handover-page')],tops=pg=>{const t=pg.querySelector('table').getBoundingClientRect().top;return [...pg.querySelectorAll('tbody tr')].map(tr=>tr.getBoundingClientRect().bottom-t);},[x,y]=pages.map(tops);
      return {pages:pages.length,apart:Math.max(...x.map((v,i)=>Math.abs(v-y[i]))),inside:pages.every(pg=>pg.querySelector('.handover-content').getBoundingClientRect().bottom<=pg.getBoundingClientRect().bottom+1),
        cut:[...document.querySelectorAll('tbody td')].filter(c=>c.scrollWidth>c.clientWidth+1).map(c=>c.textContent.trim()),rows:[...pages[0].querySelectorAll('tbody tr:not(.wgblank)')].map(tr=>tr.children[2].textContent.replace(/\s+/g,' ').trim())};});
    eq([print.pages,print.inside,print.cut],[2,true,[]],'one sheet, two sides, no word cut off');assert(print.apart<1,'a patient is on the same line on both sides: '+print.apart);
    eq(print.rows,['Reversal','Orange','Red','Infected','Reviewed','Fistula FISTULA','Farward'],'in the order of the screen');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');
    await ctx.close();
    // From the launch an old bookmark of handover.html opens the same page for every nurse; before it, the current look.
    for(const [at,cls] of [[BEFORE_LAUNCH,false],[AFTER_LAUNCH,true]]){
      const n=await newPage({...opt,user:OTHER,at});await n.page.goto(BASE+'/handover.html');await n.page.waitForSelector('#page-handover.active #hv-table tr[data-pid="lk5"]',{timeout:20000});
      eq(await n.page.evaluate(()=>[location.hash,document.documentElement.classList.contains('ws-embed')]),['#handover',cls],'a bookmarked Handover at '+at);await n.ctx.close();
    }
  });
  // The Handover with two made-up inpatients of the same ward, and what each test adds.
  const TEMP='handover_temporary_patients',tempAt='2026-12-28T08:30:00Z';
  const tempRow=more=>({id:'t1',surname:'Visitor',first_name:'Test',id_card:'',ward:'SW4',bed:'12',notes:'',created_at:'2026-12-28T07:00:00Z',created_by_name:'Example Nurse',removed_at:null,removed_by_name:'',removed_reason:'',...more});
  const wardOfTwo=more=>db=>{
    const base={followup_status:'active',is_inpatient:true,inpatient_since:'2026-12-20',surgery_date:'2026-12-21',sex:'Female',date_of_birth:'1958-04-11',consultant:'Mr. Alex Example',procedure_performed:'Synthetic operation',stoma_type:'Loop Ileostomy',inpatient_ward:'SW4',first_name:'Test'};
    db.patients=[{...base,id:'w1',surname:'Early',id_card:'7300001M',inpatient_bed:'3'},{...base,id:'w2',surname:'Late',id_card:'7300002M',inpatient_bed:'20'},{...base,id:'w3',surname:'Home',id_card:'7300003M',is_inpatient:false,inpatient_ward:null}];
    db.clinical_records=['w1','w2'].map(id=>({id:'e-'+id,patient_id:id,kind:'episode',record_date:'2026-12-20',is_current:true,discharge_date:null,title:'Inpatient visit',detail:'Ward SW4',appliances:'[]'}));
    db.encounters=[];db.siting_sessions=[];db.firms=[{id:'fi1',name:'Mr. Alex Example'}];db[TEMP]=[];if(more)more(db);
  };
  // The Handover in one of the looks: the current version, inside 2027, or either on a phone.
  async function openHandover(look,more){
    const x=await newPage({at:tempAt,user:look.v2027?JASON:OTHER,tweak:wardOfTwo(more),...(look.phone?{viewport:{width:390,height:844},mobile:true,touch:true}:{viewport:{width:1366,height:900}})});
    x.page.setDefaultTimeout(10000);await x.page.goto(look.v2027?PAGE+'#page=handover':CURRENT+'?stay=1#tab=handover');x.f=look.v2027?await innerReady(x.page):x.page;
    await x.f.waitForSelector('#hv-table tr[data-pid="w2"]',{timeout:20000});await x.page.waitForTimeout(300);
    x.tap=async sel=>look.phone?x.f.tap(sel):x.f.click(sel);
    x.rows=()=>x.f.evaluate(()=>[...document.querySelectorAll('#hv-table tbody tr')].map(tr=>tr.querySelector('[data-label="Surname"]').textContent.replace(/\s+/g,' ').trim()));
    x.win=()=>x.f.evaluate(()=>{const m=document.getElementById('mo');return m.classList.contains('open')?document.getElementById('mb').innerText.replace(/\s+/g,' ').trim():'';});
    x.db=t=>x.f.evaluate(t=>JSON.parse(JSON.stringify(window.__DB[t]||[])),t);x.dialogs=[];x.page.on('dialog',d=>{x.dialogs.push(d.message());d.accept();});
    x.end=async msg=>{eq(x.errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],msg+': page errors');await x.ctx.close();};return x;
  }
  await test('A temporary patient on the Handover: a short window that says so, the same row, print and Undo in the current version, in 2027 and on a phone; never in the registry',async()=>{
    await Promise.all([{name:'current'},{name:'2027',v2027:true},{name:'2027 phone',v2027:true,phone:true}].map(async look=>{
      const x=await openHandover(look),{f,page}=x,at=look.name;
      await x.tap('#hv-temp-add');await f.waitForSelector('#hvt-surname');
      assert(/^Temporary inpatient ⚠?️? ?TEMPORARY: not in the Patient Registry For inpatients only\. They show on the Handover, with no patient record and no follow-up\. ID card \(if known\) Surname \* First name Ward \*/.test(await x.win()),at+': '+await x.win());
      eq(await f.evaluate(()=>{const mb=document.getElementById('mb');return [mb.scrollWidth<=mb.clientWidth+1,document.documentElement.scrollWidth<=innerWidth+1,mb.querySelectorAll('input,select,textarea').length];}),[true,true,6],at+': fits, six boxes');
      // An ID card that is in the registry is not a temporary patient, told before the rest is typed.
      await f.fill('#hvt-idcard','7300003m');await x.tap('#hvt-surname');await f.waitForSelector('#hvt-msg:not([hidden])');
      assert(/This ID card is in the registry: Test Home\. They are not a temporary patient: open their record and press ＋ Open inpatient visit\. Open their record/.test(await f.textContent('#hvt-msg').then(t=>t.replace(/\s+/g,' '))),at+': '+await f.textContent('#hvt-msg'));
      await f.fill('#hvt-idcard','');await f.fill('#hvt-surname','visitor');await f.fill('#hvt-first','test');await f.selectOption('#hvt-ward','SW4');await f.fill('#hvt-bed','12');await f.fill('#hvt-notes','Synthetic note, two-piece');
      if(SHOTS)await shot(page,'temporary-'+at.replace(' ','-')+'-window');
      await x.tap('#hvt-save');await until(async()=>!await x.win()&&(await x.rows()).length===3,5000,at+': saved');
      eq(await x.rows(),['Early','Visitor TEMPORARY','Late'],at+': in its place on the ward');
      const row='#hv-table tr.hv-temp';
      eq(await f.evaluate(s=>{const tr=document.querySelector(s);return [tr.querySelector('.hv-note').value,[...tr.querySelectorAll('.hv-actions-cell button')].map(b=>b.textContent.replace(/[^\w ]/g,'').trim()),document.querySelector('.hv-count').textContent];},row),['Synthetic note, two-piece',['Edit','Take off'],'2 inpatients · 1 temporary'],at+': the row');
      eq([(await x.db('patients')).length,(await x.db(TEMP)).length],[3,1],at+': the registry is as it was');
      // The printed sheet and the saved daily copy read the row as the screen shows it.
      const sheet=await f.evaluate(look=>{const d=new DOMParser().parseFromString(handoverSheetDocHTML({autoPrint:false,look}),'text/html');return [...d.querySelectorAll('.handover-page')].map(p=>[...p.querySelectorAll('tbody tr')].map(tr=>tr.textContent.replace(/\s+/g,' ').trim()).filter(t=>/Visitor|Temporary/i.test(t)));},look.v2027?'2027':'');
      assert(sheet[0].length===1&&/SW4 ?- ?12.*Visitor TEMPORARY.*Synthetic note, two-piece/.test(sheet[0][0]),at+': front '+JSON.stringify(sheet));
      assert(sheet[1].length===1&&/Temporary patient — not in the registry/.test(sheet[1][0])&&!/Loop Ileostomy/.test(sheet[1][0]),at+': back '+JSON.stringify(sheet));
      // Another nurse adds one: it comes up by itself. The ward and the note save from the row.
      await f.evaluate(([t,r])=>{window.__DB[t].push(r);queueClinicRealtime(t);},[TEMP,tempRow({id:'t9',surname:'Second',ward:'MW5',bed:'1'})]);await until(async()=>(await x.rows()).includes('Second TEMPORARY'),6000,at+': a colleague’s, without a refresh');
      await f.fill('#hv-table tr[data-temp-id="t9"] .hv-note','Seen on the ward');await f.evaluate(()=>document.activeElement.blur());await until(async()=>(await x.db(TEMP)).find(r=>r.id==='t9').notes==='Seen on the ward',4000,at+': the note is saved');
      // Edit: the same window, with what is known.
      await x.tap(row+':has-text("Visitor") [data-hvt="edit"]');await f.waitForSelector('#hvt-surname');eq([await f.inputValue('#hvt-surname'),await f.inputValue('#hvt-bed')],['Visitor','12'],at);await f.fill('#hvt-bed','25');await x.tap('#hvt-save');
      await until(async()=>(await x.rows()).filter(r=>r!=='Second TEMPORARY').join()==='Early,Late,Visitor TEMPORARY',5000,at+': moved to the new bed');
      // Take off, then Undo.
      await x.tap(row+':has-text("Visitor") [data-hvt="off"]');await f.waitForSelector('[data-hvt="off-yes"]');assert(/Their details stay in Temporary Patients\./.test(await x.win()),at+': '+await x.win());
      await x.tap('[data-hvt="off-yes"]');await until(async()=>!(await x.rows()).includes('Visitor TEMPORARY'),5000,at+': off');eq((await x.db(TEMP)).length,2,at+': kept in the database');
      await x.tap('.hs-undo button');await until(async()=>(await x.rows()).includes('Visitor TEMPORARY'),5000,at+': back');
      // Nowhere else: not in the registry, not in the search.
      await f.evaluate(()=>{switchTab('patients');});await f.waitForFunction(()=>/Home/.test(document.getElementById('page-patients').textContent),null,{timeout:10000});
      eq(await f.evaluate(()=>/Visitor|Second/.test(document.getElementById('page-patients').textContent)),false,at+': the registry');eq(x.dialogs,[],at+': no question was needed');
      await x.end(at);
    }));
  });
  await test('Temporary Patients, a page of its own: everyone ever added is kept there and can be searched, in the current version, in 2027 and on a phone',async()=>{
    await Promise.all([{name:'current'},{name:'2027',v2027:true},{name:'2027 phone',v2027:true,phone:true}].map(async look=>{
      const off={removed_at:'2026-12-26T14:00:00Z',removed_by_name:'Second Nurse',removed_reason:'taken_off'};
      const x=await openHandover(look,db=>{db[TEMP]=[tempRow({id:'t1',created_at:'2026-12-24T09:00:00Z'}),tempRow({id:'t2',surname:'Gone',id_card:'7400001M',ward:'MW5',bed:'3',notes:'High output, two-piece',created_at:'2026-12-25T10:00:00Z',...off}),tempRow({id:'t3',surname:'Home',id_card:'07300003M',created_at:'2026-11-02T10:00:00Z',...off,removed_at:'2026-11-05T10:00:00Z',removed_reason:'registered'})];}),{f,page}=x,at=look.name;
      const list=()=>f.evaluate(()=>[...document.querySelectorAll('#temporary-table tbody tr')].map(tr=>['Patient','Taken off'].map(l=>tr.querySelector('[data-label="'+l+'"]').innerText.replace(/\s+/g,' ').trim())));
      assert(/Temporary for 4 days, added by Example Nurse\. If the clinic is following them, add them to the Patient Registry\./.test(await f.textContent('.hv-temp-note')),at+': the reminder');
      await x.tap('#hv-table tr.hv-temp [data-hvt="off"]');await x.tap('[data-hvt="off-yes"]');await until(async()=>(await x.rows()).length===2,5000,at+': off');
      if(look.v2027){await menuPage(page,'temporary');await titled(page,'Temporary Patients',at);await innerShown(page,'temporary');}
      else{await f.click('.subtabs :text("Temporary Patients")');await f.waitForSelector('#page-temporary.active');}
      await f.waitForSelector('#temporary-table');const all=await list();
      eq(all.map(r=>r[0]),['Visitor Test','Gone Test','Home Test'],at+': everyone, the last taken off first');
      assert(/^28 Dec 2026 /.test(all[0][1])&&/^26 Dec 2026 15:00, Second Nurse$/.test(all[1][1])&&/^Admitted from their own record 05 Nov 2026/.test(all[2][1]),at+': '+JSON.stringify(all));
      eq(await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,at+': no sideways scrolling');if(SHOTS)await shot(page,'temporary-'+at.replace(' ','-')+'-list');
      await f.fill('#temporary-search','high OUTPUT');eq((await list()).map(r=>r[0]),['Gone Test'],at+': found by the note');await f.fill('#temporary-search','');
      // A colleague's change comes up by itself.
      await f.evaluate(([t,r])=>{document.activeElement.blur();window.__DB[t].push(r);queueClinicRealtime(t);},[TEMP,tempRow({id:'t9',surname:'Second',ward:'MW5',bed:'1'})]);await until(async()=>(await list()).some(r=>r[0]==='Second Test'&&r[1]==='On the Handover now'),6000,at+': a colleague’s, without a refresh');
      eq([(await x.db('patients')).length,x.dialogs],[3,[]],at+': the registry is as it was');await x.end(at);
    }));
  });
  await test('2027 Today: temporary patients are shown beside the inpatients, never counted with them, and named in To do after 3 days; without the table everything works as before',async()=>{
    const a=await newPage({at:tempAt,tweak:wardOfTwo(db=>{db[TEMP]=[tempRow({id:'t1'}),tempRow({id:'t2',surname:'Longer',ward:'MW5',bed:'',created_at:'2026-12-25T10:00:00Z'}),tempRow({id:'t3',surname:'Gone',removed_at:'2026-12-27T10:00:00Z',removed_reason:'taken_off'}),tempRow({id:'t4',surname:'Early',id_card:'07300001M'})];})});await openWs(a.page);
    await a.page.waitForSelector('[data-temporary]');eq(await a.page.textContent('[data-metric="inpatients"] strong'),'2','the figure is the registry’s');
    assert(/2 temporary/.test(await a.page.textContent('[data-metric="inpatients"]')),await a.page.textContent('[data-metric="inpatients"]'));
    const card=a.page.locator('[data-widget="inpatients"]');eq(await card.locator('.v2-card-head .v2-tag').textContent(),'2 + 2 temporary');
    eq(await card.locator('[data-temporary]').evaluateAll(l=>l.map(x=>x.innerText.replace(/\s+/g,' ').trim())),['Test Longer MW5 Temporary','Test Visitor SW4 · bed 12 Temporary'],'not the one taken off, nor the one who is an inpatient by now');
    const line=a.page.locator('[data-todo="temporary"]');assert(/Temporary patients for 3 days or more ?Add them to the registry if the clinic follows them ?1/.test((await line.textContent())),await line.textContent());
    if(SHOTS)await shot(a.page,'temporary-today');
    await card.locator('[data-temporary] button').first().click();await titled(a.page,'Handover');await innerShown(a.page,'handover');
    eq(a.errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await a.ctx.close();
    // The SQL was not run yet, then a list that cannot be read.
    for(const [flag,note] of [['__MISSING',false],['__FAIL',true]]){
      const b=await newPage({at:tempAt,tweak:wardOfTwo()});await b.ctx.addInitScript(([k,t])=>{window[k]={[t]:99};},[flag,TEMP]);await openWs(b.page);await b.page.waitForSelector('[data-widget="inpatients"] .v2-inpt');
      eq([await b.page.locator('.v2-inpt').count(),/temporary patients could not be read here/.test(await b.page.textContent('[data-widget="inpatients"]'))],[2,note],flag);
      await menuPage(b.page,'handover');const f=await innerReady(b.page);await f.waitForSelector('#hv-table tr[data-pid="w2"]');eq(await f.locator('.hv-temp-warning').count(),note?1:0,flag+': the Handover');
      if(!note){await f.click('#hv-temp-add');await f.waitForSelector('#mo.open');assert(/Run sql\/add-handover-temporary-patients\.sql once in Supabase/.test(await f.innerText('#mb')),'what is missing');}
      eq(b.errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await b.ctx.close();
    }
  });
  await test('The form of a stoma formed at a sited patient’s operation is kept when a colleague saves something, and 2027 asks before it is left',async()=>{
    for(const v2027 of [false,true]){
      const {page,ctx,errors}=await newPage({user:v2027?JASON:OTHER});page.setDefaultTimeout(10000);await page.goto(v2027?PAGE+'#page=siting':CURRENT+'?stay=1#tab=siting');const f=v2027?await innerReady(page):page;
      await f.waitForFunction(()=>document.querySelector('#page-siting.active')&&typeof beginSitingStomaPatientForm==='function'&&!/Loading/.test(document.getElementById('siting-body').textContent),null,{timeout:15000});
      const asked=[];let yes=false;page.on('dialog',d=>{asked.push(d.message());yes?d.accept():d.dismiss();});
      const begin=()=>f.evaluate(d=>beginSitingStomaPatientForm({id:'zz1',id_card:'7500001M',first_name:'Test',surname:'Sited',consultant:'',siting_for:'Colostomy'},d),TODAY),open=()=>f.evaluate(()=>!!document.querySelector('#siting-body .pf-newop'));
      const colleague=()=>f.evaluate(()=>{document.activeElement&&document.activeElement.blur();queueClinicRealtime('patients');});
      await begin();await f.click('#sop-address');await page.keyboard.type('Made-up street');await colleague();await page.waitForTimeout(900);
      eq([await open(),await open()&&await f.inputValue('#sop-address')],[true,'Made-up street'],(v2027?'2027':'current')+': still there');
      if(v2027){
        await menuPage(page,'handover');await page.waitForTimeout(200);eq([asked.splice(0),await open()],[[ASKS],true],'asked, and stayed');
        yes=true;await menuPage(page,'handover');await titled(page,'Handover');eq(asked.splice(0),[ASKS],'left on purpose');
        await menuPage(page,'siting');await titled(page,'Siting Session');await f.waitForFunction(()=>!document.querySelector('#siting-body .pf-newop'));await menuPage(page,'handover');await titled(page,'Handover');eq(asked,[],'and not asked again');
      }else{await f.click('#siting-body button[onclick="cancelSitingStomaForm()"]');await f.waitForFunction(()=>!document.querySelector('#siting-body .pf-newop'));await colleague();await page.waitForTimeout(900);eq(await open(),false,'closed: the list refreshes as usual');}
      eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
    }
  });
  await test('Tablets: every column of the Handover, Siting Sessions and Cancelled lists can be read',async()=>{
    const plus=n=>addDay(TODAY,n);
    const {page,ctx}=await newPage({user:OTHER,viewport:{width:768,height:1024},tweak:db=>{db.siting_sessions.push(
      {id:'tb1',first_name:'Test',surname:'Longsurname',id_card:'7100001M',session_date:plus(1),session_slot:'09:00',status:'booked',siting_for:'Loop ileostomy',consultant:'Mr Test A',surgery_date:plus(6)},
      {id:'tb2',first_name:'Test',surname:'Cancelled',id_card:'7100002M',session_date:plus(-3),session_slot:'10:00',status:'cancelled',siting_for:'Colostomy',consultant:'Mr Test B',cancellation_reason:'patient_unwell',cancellation_note:'Admitted elsewhere, to be booked again when back home.',cancelled_at:TODAY+'T09:00:00Z',cancelled_by:'Test Nurse'});}});
    const measure=(fr,sel)=>fr.evaluate(sel=>{const t=document.querySelector(sel),heads=[...t.querySelectorAll('thead tr:last-child th')].map(h=>h.textContent.trim());
      return {cut:t.scrollWidth-t.closest('.roster-wrap').clientWidth,cols:[...t.querySelector('tbody tr:last-child').children].map((c,i)=>[heads[i]||'buttons',Math.round(c.getBoundingClientRect().width)])};},sel);
    const readable=(r,main,min,where)=>{const w=Object.fromEntries(r.cols);assert(w[main]>=min,where+': '+main+' is '+w[main]+'px of at least '+min);
      assert(r.cols.every(c=>c[1]>=36),where+': a column is too narrow: '+JSON.stringify(r.cols));assert(r.cut<=1,where+': '+r.cut+'px cut off on the right');};
    await page.goto(CURRENT+'?stay=1#tab=handover');await page.waitForSelector('#hv-table tr[data-pid]',{timeout:20000});
    for(const w of [768,820,1024]){
      await page.setViewportSize({width:w,height:1024});
      for(const [tab,sel,main,min] of [['handover','#hv-table','Appliance + notes',150],['siting','#siting-table','Surgery',60],['siting-cancelled','#siting-cancelled-table','Reason / note',90]]){
        await page.evaluate(t=>switchTab(t),tab);await page.waitForSelector(sel+' tbody td',{timeout:15000});
        readable(await measure(page,sel),main,min,tab+' at '+w);
      }
    }
    // Wide screens keep the ward sheet's own column widths.
    await page.setViewportSize({width:1366,height:768});await page.evaluate(()=>switchTab('handover'));await page.waitForSelector('#hv-table tr[data-pid]');
    eq((await measure(page,'#hv-table')).cols.slice(0,4).map(c=>c[1]),[128,98,112,112],'unchanged on a wide screen');
    await ctx.close();
    // The same list beside the 2027 menu on a 1024 px tablet.
    const n=await newPage({viewport:{width:1024,height:768}});
    await n.page.goto(PAGE);await n.page.waitForSelector('#v2-h1');await n.page.goto(PAGE+'#care');await n.page.reload();await n.page.waitForSelector('iframe.v2-embed-frame[data-page="handover"]');
    const f=await (await n.page.$('iframe.v2-embed-frame')).contentFrame();await f.waitForSelector('#hv-table tr[data-pid]',{timeout:20000});
    readable(await measure(f,'#hv-table'),'Appliance + notes',130,'2027 Handover at 1024');
    await n.ctx.close();
  });

  await test('An inpatient booked for siting is flagged on the Handover and in the bell (two-session siting)',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    const plus=n=>{const d=new Date(TODAY+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
    await ctx.addInitScript(([today,earlier,later])=>{
      // p1 and p3 are inpatients in the fixtures. p1: first session seen earlier,
      // second session today. p3: a siting later this week.
      window.__DB.siting_sessions.push(
        {id:'hs1',first_name:'Test',surname:'Person01',id_card:'9000001T',session_date:earlier,session_slot:'09:30',status:'seen'},
        {id:'hs2',first_name:'Test',surname:'Person01',id_card:'9000001T',session_date:today,session_slot:'08:30',status:'booked'},
        {id:'hs3',first_name:'Test',surname:'Person03',id_card:'9000003T',session_date:later,session_slot:'10:30',status:'booked'});
    },[TODAY,plus(-7),plus(2)]);
    await page.goto(CURRENT+'?stay=1#tab=handover');
    await until(()=>page.evaluate(()=>document.querySelectorAll('#hv-table .hv-siting-badge').length>=2),15000,'siting badges');
    const b=await page.evaluate(()=>[...document.querySelectorAll('#hv-table tr[data-pid]')].map(tr=>{const x=tr.querySelector('.hv-siting-badge');return x?tr.dataset.pid+':'+x.classList.contains('is-due')+':'+x.textContent.trim():null;}).filter(Boolean).sort());
    eq(b.length,2,'two inpatients flagged: '+JSON.stringify(b));
    assert(/^p1:true:📍 For siting today · 08:30/.test(b[0]),'today, due: '+b[0]);
    assert(/^p3:false:📍 For siting /.test(b[1])&&!/today/.test(b[1]),'later, not due: '+b[1]);
    const rem=await page.evaluate(()=>getSitingReminders().then(r=>r.items.filter(i=>i.kind==='siting').map(i=>i.id)));
    eq(rem,['hs2'],'bell reminds about today’s siting even though the patient is on the ward');
    await ctx.close();
  });

  await test('Siting list keeps a future siting of a patient already on the ward, and restores one wrongly marked done',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    const plus=n=>{const d=new Date(TODAY+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
    await ctx.addInitScript(([a,b,c,past])=>{
      // Patient p1 is an inpatient in the fixtures (ID 9000001T).
      window.__DB.siting_sessions.push(
        {id:'sw1',first_name:'Test',surname:'OnWardFuture',id_card:'9000001T',session_date:a,session_slot:'08:30',status:'booked'},
        {id:'sw2',first_name:'Test',surname:'WronglyDone',id_card:'9000002T',session_date:b,session_slot:'09:30',status:'done',stoma_formed:true,surgery_performed:true,surgery_date:b,patient_id:'p2'},
        {id:'sw3',first_name:'Test',surname:'Operated',id_card:'9000003T',session_date:past,session_slot:'10:30',status:'booked',surgery_date:past});
    },[plus(1),plus(2),plus(3),plus(-2)]);
    await page.goto(CURRENT+'?stay=1#tab=siting');
    await until(()=>page.evaluate(()=>/OnWardFuture/.test((document.getElementById('siting-body')||{}).innerText||'')),15000,'siting list');
    const txt=await page.evaluate(()=>document.getElementById('siting-body').innerText);
    assert(/OnWardFuture/.test(txt),'future siting of an inpatient is listed');
    assert(/WronglyDone/.test(txt),'wrongly completed future siting is back on the list');
    assert(!/Operated/.test(txt),'a past siting whose surgery day has passed, patient on the ward, is still completed');
    const db=await page.evaluate(()=>window.__DB.siting_sessions.filter(r=>/^sw/.test(r.id)).map(r=>r.id+':'+r.status+':'+(r.surgery_date||'-')));
    eq(db,['sw1:booked:-','sw2:booked:-','sw3:done:'+plus(-2)],'stored rows');
    await ctx.close();
  });

  await test('Siting: a list that arrives late never takes the place of the form a nurse has opened; Cancel and Refresh show the list',async()=>{
    const {page,errors,ctx}=await newPage({user:OTHER});
    await ctx.addInitScript(on=>{window.__DB.siting_sessions.push({id:'late1',first_name:'Test',surname:'Latelist',id_card:'7700001M',session_date:on,session_slot:'09:00',status:'seen',siting_for:'Loop ileostomy',proposed_operation:'Anterior resection'});},TODAY);
    const form=()=>page.locator('#siting-body .pf-newop').count(),listed=()=>page.evaluate(()=>/Latelist/.test(document.querySelector('#siting-body #siting-table')?.innerText||''));
    const open=()=>page.evaluate(on=>{window.__DELAY=350;loadSitingSessions();beginSitingStomaPatientForm({...window.__DB.siting_sessions.find(s=>s.id==='late1')},on);},TODAY);
    await page.goto(CURRENT+'?stay=1#tab=siting');await until(listed,15000,'siting list');
    // The list is asked for, the form opens, the list arrives: also when it could not be read, or there is nothing in it.
    for(const what of ['','fail','empty']){
      await page.evaluate(w=>{window.__FAIL=w==='fail'?{siting_sessions:1}:{};if(w==='empty')window.__DB.siting_sessions.forEach(s=>{s.was=s.status;s.status='cancelled';});},what);
      await open();await page.fill('#sop-first','Typedname');await page.waitForTimeout(1900);
      eq([await form(),await page.inputValue('#sop-first')],[1,'Typedname'],'the form is still there: '+(what||'a full list'));
      await page.evaluate(()=>{window.__DELAY=0;window.__FAIL={};window.__DB.siting_sessions.forEach(s=>{if(s.was){s.status=s.was;delete s.was;}});cancelSitingStomaForm();});
      await until(async()=>await listed()&&!await form(),6000,'Cancel shows the list');
    }
    await open();await page.waitForTimeout(1900);eq(await form(),1);await page.evaluate(()=>{window.__DELAY=0;return loadSitingSessions();});eq([await form(),await listed()],[0,true],'the Refresh of the page still shows the list');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });

  await test('pharmacy Changes follows the day picked on the Daily Clinic, not only today',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    const d=new Date(TODAY+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-1);const DAY=d.toISOString().slice(0,10);
    await ctx.addInitScript(day=>{
      window.__DB.patients.push({id:'chg2',first_name:'Test',surname:'Earlier',id_card:'7000002M',stoma_type:'End Ileostomy',surgery_date:'2025-09-18',followup_status:'active'});
      window.__DB.clinical_records.push({id:'chgrec2',patient_id:'chg2',kind:'appliance',title:'Salts XND1352',detail:'',record_date:'2025-12-28',created_at:'2025-12-28T10:00:00Z'});
      window.__DB.appointments.push({id:'chgappt2',patient_id:'chg2',appt_date:day,appt_slot:'10:00',status:'attended',appliances:'Salts NAL1390',accessories:''});
    },DAY);
    await page.goto(CURRENT+'?stay=1#tab=appointments');
    await until(()=>page.evaluate(()=>typeof openClinicChanges==='function'&&!!window._dailyClinicPrint),15000,'app ready');
    await page.evaluate(day=>{const i=document.getElementById('appt-date');i.value=day;i.dispatchEvent(new Event('change'));},DAY);
    await page.evaluate(()=>openClinicChanges());
    await until(()=>page.evaluate(()=>!!(window.clinicChangesState||(typeof clinicChangesState!=='undefined'&&clinicChangesState))),10000,'changes read');
    eq(await page.evaluate(()=>clinicChangesState.date),DAY,'Changes date');
    const txt=await page.evaluate(()=>document.getElementById('mb').innerText);
    assert(/Earlier/.test(txt),'the earlier day’s change is listed: '+txt.slice(0,300));
    await ctx.close();
  });

  await test('pharmacy Changes: a change from an appliance recorded outside an admission is listed (not taken as a first recording)',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    await ctx.addInitScript(today=>{
      window.__DB.patients.push({id:'chg1',first_name:'Test',surname:'Changer',id_card:'7000001M',stoma_type:'End Ileostomy',surgery_date:'2025-09-18',followup_status:'active'});
      // Earlier appliance saved on its own (kind "appliance"), with a belt.
      window.__DB.clinical_records.push({id:'chgrec1',patient_id:'chg1',kind:'appliance',title:'Salts XND1352',detail:'Stoma Belt',record_date:'2025-12-28',created_at:'2025-12-28T10:00:00Z'});
      // Today's attended visit switches the bag and drops the belt.
      window.__DB.appointments.push({id:'chgappt',patient_id:'chg1',appt_date:today,appt_slot:'10:00',status:'attended',appliances:'Salts NAL1390',accessories:''});
    },TODAY);
    await page.goto(CURRENT+'?stay=1#tab=appointments');
    await until(()=>page.evaluate(()=>typeof gatherClinicChanges==='function'&&!!window._dailyClinicPrint),15000,'app ready');
    const rows=await page.evaluate(d=>gatherClinicChanges(d).then(r=>r.map(x=>({id:String(x.patient.id),changes:x.changes.map(c=>c.from.join('+')+' > '+c.to.join('+')),stopped:x.stopped}))),TODAY);
    const me=rows.find(r=>r.id==='chg1');
    assert(me,'patient is on the Changes list: '+JSON.stringify(rows));
    eq(me.changes,['Salts XND1352 > Salts NAL1390'],'previous appliance > new appliance');
    assert(me.stopped.some(x=>/stoma belt/i.test(x)),'belt no longer needed');
    eq(await page.evaluate(()=>{const d=changesDefaultQty({name:'Stoma Belt',accessory:true});return d.qty+' '+d.unit;}),'1 per 2 months','stoma belt default');
    await ctx.close();
  });

  await test('siting booking: the nurse picked is saved and the Daily Clinic shows the siting in her column',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    page.on('dialog',d=>d.accept());
    await page.goto(CURRENT+'?stay=1#tab=appointments');
    await until(()=>page.evaluate(()=>!!window._dailyClinicPrint&&typeof openSitingBooking==='function'),15000,'app ready');
    await page.evaluate(d=>{window.__DB.siting_sessions=window.__DB.siting_sessions||[];openSitingBooking(d);},TODAY);
    await page.waitForSelector('#sit-slot-avail td[data-sit-nurse] button.sit-pick',{timeout:15000});
    // Pick a free hour under the SECOND free nurse of that row (not the first, which auto-placement would take).
    const pick=await page.evaluate(()=>{for(const tr of document.querySelectorAll('#sit-slot-avail tr')){const free=[...tr.querySelectorAll('td[data-sit-nurse]')];
      if(free.length>=2)return{nurse:free[1].dataset.sitNurse,other:free[0].dataset.sitNurse,row:[...tr.parentNode.children].indexOf(tr)};}return null;});
    assert(pick,'an hour with two free nurses');
    await page.locator('#sit-slot-avail tr').nth(pick.row).locator('td[data-sit-nurse="'+pick.nurse+'"] button').click();
    await until(()=>page.evaluate(n=>sitingChosenNurse===n&&!!document.querySelector('#sit-slot-avail td[data-sit-nurse="'+n+'"] button')?.textContent.includes('✓'),pick.nurse),5000,'nurse picked');
    eq(await page.locator('#sit-slot-avail button.sit-pick:has-text("✓")').count(),1,'exactly one cell selected');
    const slot=await page.evaluate(()=>sitingChosenSlot);
    await page.fill('#sit-idcard','7000002M');await page.fill('#sit-first','Test');await page.fill('#sit-surname','Siter');
    await page.locator('.sit-for-ck').first().check();
    await page.evaluate(()=>saveSitingSession());
    await until(()=>page.evaluate(()=>(window.__DB.siting_sessions||[]).some(r=>r.id_card==='7000002M')),8000,'siting saved');
    const row=await page.evaluate(()=>window.__DB.siting_sessions.find(r=>r.id_card==='7000002M'));
    eq([String(row.nurse_id),row.session_slot],[pick.nurse,slot],'nurse and hour saved');
    await page.evaluate(()=>loadAppts());
    await until(()=>page.evaluate(k=>!!(window._dailyClinicPrint&&window._dailyClinicPrint.sitingHost[k]),pick.nurse+'|'+slot),8000,'siting in the chosen nurse column: '+pick.nurse+'|'+slot);
    // A second siting the same hour with the other nurse who is free then shows too (one per nurse).
    const other=pick.other;
    await page.evaluate(([o,sl,d])=>{window.__DB.siting_sessions.push({id:'sit2',id_card:'7000003M',first_name:'Second',surname:'Siting',session_date:d,session_slot:sl,status:'booked',nurse_id:String(o)});return loadAppts();},[other,slot,TODAY]);
    await until(()=>page.evaluate(([a,b])=>{const h=window._dailyClinicPrint.sitingHost;return h[a]&&h[b]&&h[b].id==='sit2';},[pick.nurse+'|'+slot,String(other)+'|'+slot]),8000,'both sitings shown');
    await ctx.close();
  });

  // A full made-up clinic day: three nurses, every outcome, a cancelled booking beside its replacement and one in a free slot, a siting.
  const clinicDay=db=>{
    const none=l=>l.filter(r=>(r.roster_date||r.start_date||r.appt_date)!==TODAY);let n=0;
    db.roster=none(db.roster);db.leave_records=none(db.leave_records);db.appointments=none(db.appointments);
    for(const s of db.staff)db.roster.push({id:'cd'+s.id,staff_id:s.id,roster_date:TODAY,status:['s1','s2'].includes(s.id)?'working':'off'});
    db.leave_records.push({id:'cdot',staff_id:'s6',leave_type:'overtime',start_date:TODAY,notes:'Clinic cover [07:00–15:00]',staff:{full_name:'Test Tracey'}});
    const names=['Testina Samplename','Testo Mockman','Testa Longersurname Example','Testu Short','Test Maria Theresa Mocksurname'],st=['attended','attended','booked','booked','did_not_attend','attended'];
    const put=(slot,nurse,status,x,p)=>{const id='cdp'+(++n),nm=names[n%5].split(' ');
      db.patients.push({id,first_name:nm.slice(0,-1).join(' '),surname:nm.at(-1),id_card:String(7300000+n)+'T',sex:n%2?'Male':'Female',date_of_birth:'1950-01-01',phone_number:'2100'+(1000+n),stoma_type:'End Colostomy',followup_status:'active',...p});
      db.appointments.push({id:'cda'+n,patient_id:id,appt_date:TODAY,appt_slot:slot,assigned_to:nurse,status,...x});};
    ['08:30','09:00','09:30','10:00','10:30','11:00','11:30','12:00','12:30','13:00','13:30'].forEach((slot,i)=>['s1','s2','s6'].forEach((nurse,k)=>{
      if(!(nurse==='s2'&&(i===8||i===9))&&!(nurse==='s6'&&i>=9))put(slot,nurse,st[(i*3+k)%6],{},nurse==='s1'&&i===7?{followup_status:'reversed',reversal_date:TODAY}:{});}));
    put('11:30','s2','cancelled',{cancellation_source:'patient',cancellation_reason:'transport'});put('13:00','s6','cancelled',{cancellation_source:'patient',cancellation_reason:'transport'});
    db.siting_sessions=[{id:'cds',id_card:'7399001T',first_name:'Testy',surname:'Sitingname',session_date:TODAY,session_slot:'12:30',status:'booked',nurse_id:'s2',consultant:'Mr Test A'}];
  };
  for(const in2027 of [false,true])await test('Daily Clinic: wording that can be read from the desk, and every nurse can be reached on a phone and a tablet '+(in2027?'(2027)':'(current version)'),async()=>{
    for(const width of [1920,1366,820,390]){const touch=width<900;
      const {page,ctx,errors}=await newPage({user:in2027?JASON:OTHER,tweak:clinicDay,viewport:{width,height:touch?844:900},touch,mobile:touch});let f=page;
      if(in2027){await openWs(page);await menuPage(page,'appointments');f=await innerReady(page);await innerShown(page,'appointments');}else await page.goto(CURRENT+'?stay=1#tab=appointments');
      await f.waitForSelector('#slots-container .appt-cell-card',{timeout:20000});await page.waitForTimeout(300);
      const m=await f.evaluate(()=>{
        const grid=document.querySelector('.daily-appt-grid'),px=e=>parseFloat(getComputedStyle(e).fontSize),least=s=>Math.min(...[...grid.querySelectorAll(s)].map(px)),words=[];
        const w=document.createTreeWalker(grid,NodeFilter.SHOW_TEXT);while(w.nextNode()){const e=w.currentNode.parentElement;if(w.currentNode.data.trim()&&!e.closest('style,script,svg,.wse-sr,.patient-avatar-ui'))words.push([px(e),w.currentNode.data.trim().slice(0,30)]);}
        const card=[...grid.querySelectorAll('.appt-cell-card.booked')].find(c=>c.querySelector('.appt-contact-row')),at=s=>Math.round(card.querySelector(s).getBoundingClientRect().top),box=document.getElementById('slots-container');
        return {name:least('.appt-patient-name'),id:least('.appt-contact-value'),state:least('.appt-state'),button:least('.appt-action-row button'),time:least('.appt-time-cell'),nurse:least('thead th:not(:first-child)'),small:words.filter(x=>x[0]<12).map(x=>x[1]),
          press:Math.min(...[...grid.querySelectorAll('.appt-action-row button')].map(b=>Math.min(b.offsetWidth,b.offsetHeight))),
          order:['.cell-time-badge','.appt-patient-name','.appt-contact-row','.appt-state','.appt-action-row'].map(at).every((y,i,a)=>!i||y>a[i-1]),
          cut:[...grid.querySelectorAll('td,th')].filter(e=>e.scrollWidth>e.clientWidth+1).length,wide:box.scrollWidth-box.clientWidth,page:document.documentElement.scrollWidth<=innerWidth+1,
          top:['#hban-appt .hban','#patient-rebook-search','.patient-search-empty','#appt-slot-summary','#dc-print-btn'].map(s=>px(document.querySelector(s)))};});
      const at=(in2027?'2027 ':'')+width+' px: ';
      eq([m.name,m.id,m.state,m.button,m.time,m.nurse],[17,15,13,14,17,16],at+'name, ID and telephone, status, buttons, time, nurse');
      eq(m.small,[],at+'no word smaller than 12 px');assert(Math.min(...m.top)>=14,at+'the top of the page too: '+m.top);
      assert(m.press>=24,at+'buttons easy to press: '+m.press);assert(m.order,at+'the order on the card is as before');eq([m.cut,m.page],[0,true],at+'nothing cut, the page does not move sideways');
      if(!touch)eq(m.wide,0,at+'all the nurses fit');
      else{
        // A finger brings the last nurse; the page itself stays where it is, and still scrolls down.
        await f.evaluate(()=>document.querySelector('.daily-appt-grid tbody tr:nth-child(2)').scrollIntoView({block:'center'}));await page.waitForTimeout(200);
        for(let i=0;i<4;i++)await touchDrag(page,{x:width*.85,y:430},{x:width*.15,y:430},10);
        await until(()=>f.evaluate(()=>{const r=[...document.querySelectorAll('.daily-appt-grid thead th')].at(-1).getBoundingClientRect();return r.right<=innerWidth+1;}),4000,at+'the last nurse is reached with a finger');
        eq(await f.evaluate(()=>document.documentElement.scrollLeft),0,at+'the page stays');
        const y=await f.evaluate(()=>document.querySelector('.daily-appt-grid').getBoundingClientRect().top);await touchDrag(page,{x:width/2,y:600},{x:width/2,y:300},10);
        await until(()=>f.evaluate(y=>document.querySelector('.daily-appt-grid').getBoundingClientRect().top<y-100,y),4000,at+'a finger on the list still scrolls down');
      }
      await shot(page,'daily-clinic-'+(in2027?'2027-':'')+width);
      eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],at+'page errors');await ctx.close();
    }
  });

  await test('dispensary changes print: header and footer on every page, Page X of Y, From / Change to / Started labels',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    await page.goto(CURRENT+'?stay=1#tab=appointments');
    await until(()=>page.evaluate(()=>typeof clinicChangesPrint==='function'&&!!window._dailyClinicPrint),15000,'app ready');
    const [pop]=await Promise.all([ctx.waitForEvent('page'),page.evaluate(()=>{
      const pts=[];
      for(let i=0;i<14;i++)pts.push({patient:{id:'d'+i,first_name:'Test',surname:'Patient'+i,id_card:'70000'+(10+i)+'M',date_of_birth:'1950-01-0'+(1+i%9),phone_number:'79000000'},
        changes:i%3===0?[{stomaType:'End _ Ileostomy',from:['Brand A 1'],to:['Brand B 2'],first:false,fromText:'Brand A 1',trial:i===3}]:i%3===1?[{stomaType:'End colostomy',from:[],to:['Brand C 3'],first:true,trial:false}]:[],
        items:[{name:i%3===0?'Brand B 2':i%3===1?'Brand C 3':'Protective Wipes',qty:'60',unit:'per month',accessory:i%3===2},{name:'Stoma Belt',qty:'1',unit:'per 2 months',accessory:true}],
        stopped:i%3===0?['Seal Ring']:[]});
      clinicChangesState={date:'2026-12-13',patients:pts};clinicChangesPrint();})]);
    await pop.waitForLoadState('load');
    await until(()=>pop.evaluate(()=>+document.body.getAttribute('data-pages')>0),5000,'paged');
    const info=await pop.evaluate(()=>{const ps=[...document.querySelectorAll('.s5-page')];return{n:ps.length,
      heads:ps.map(p=>p.querySelectorAll('.s5-head img').length),logoOk:ps.map(p=>{const i=p.querySelector('.s5-head img');return i.complete&&i.naturalWidth>0&&/^data:image\/png/.test(i.src);}),titleSize:parseFloat(getComputedStyle(document.querySelector('.cc-title')).fontSize),titles:ps.map(p=>/Pharmacy Dispensary — Appliance & Accessory Changes.*13 December 2026/.test(p.querySelector('.s5-head').textContent)),foots:ps.map(p=>/Mater Dei Hospital/.test(p.querySelector('.s5-foot').textContent)),
      pg:ps.map(p=>p.querySelector('.s5-pg').textContent),pgSize:parseFloat(getComputedStyle(ps[0].querySelector('.s5-pg')).fontSize),logos:ps.map(p=>p.querySelector('.s5-head img').getBoundingClientRect().height),blocks:document.querySelectorAll('.cc-block').length,
      overflow:ps.some(p=>{const b=p.querySelector('.s5-body');return b.scrollHeight>b.clientHeight+1;}),
      first:document.querySelectorAll('.cc-block')[0].textContent,second:document.querySelectorAll('.cc-block')[1].textContent,
      third:document.querySelectorAll('.cc-block')[2].textContent,arrows:document.body.innerHTML.includes('→')||document.body.innerHTML.includes('&rarr;')};});
    assert(info.n>=2,'more than one page: '+info.n);
    eq(info.heads,Array(info.n).fill(1),'logo header on every page');
    eq(info.titles,Array(info.n).fill(true),'title and date in the header of every page');
    eq(info.logoOk,Array(info.n).fill(true),'the Mater Dei logo is embedded and shows on every page');
    assert(info.titleSize>=20,'title in a big font: '+info.titleSize);
    eq(info.foots,Array(info.n).fill(true),'footer on every page');
    eq(info.pg,Array.from({length:info.n},(_,i)=>'Page '+(i+1)+' of '+info.n),'page numbers');
    assert(info.pgSize>=15,'page number in a larger font: '+info.pgSize);
    eq(info.blocks,14,'every patient printed once');
    assert(info.logos.every(h=>h>80),'logo has its full height on every page: '+info.logos);
    assert(!info.overflow,'no page body overflows');
    assert(!info.arrows,'no arrows');
    assert(/Stoma:End ileostomy/.test(info.first)&&/From:Brand A 1/.test(info.first)&&/Change to:Brand B 2 \(trial\)|Change to:Brand B 2/.test(info.first)&&/Started:Stoma Belt/.test(info.first)&&/Discontinued:Seal Ring/.test(info.first),'swap block: '+info.first);
    assert(/Started:Brand C 3 \(End colostomy\), Stoma Belt/.test(info.second)&&!/From:/.test(info.second)&&(info.second.match(/Started:/g)||[]).length===1,'first appliance and new accessory on one Started line: '+info.second);
    assert(/Started:Protective Wipes, Stoma Belt/.test(info.third),'accessories Started: '+info.third);
    const buf=await pop.pdf({preferCSSPageSize:true});
    eq((buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)||[]).length,info.n,'PDF pages match the laid-out pages');
    await ctx.close();
  });

  await test('startup: the app still opens when the sign-in check never answers and the Help stylesheet fails',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    await ctx.addInitScript(()=>{window.__AUTH.hang=true;});
    await page.route(/assets\/manual\.css/,r=>r.abort());
    await page.goto(CURRENT+'?stay=1');
    await until(()=>page.evaluate(()=>(document.getElementById('mlbl')||{}).textContent.trim().length>0),15000,'roster month shown');
    await until(async()=>await page.locator('#roster-table td, #page-roster td').count()>50,5000,'roster grid drawn');   // drawn just after the month's name
    assert(await page.evaluate(()=>document.getElementById('jump-date').value===TODAY),'date boxes filled with today');
    assert(await page.evaluate(()=>!!document.querySelector('#tabs-primary .tab')),'section tabs drawn');
    eq(await page.evaluate(()=>getComputedStyle(document.getElementById('manual-dock')).display),'none','Help panel hidden');
    await ctx.close();
  });

  await test('2027 phone: every embedded Classic page opens without script errors or sideways scrolling',async()=>{
    const source=fs.readFileSync(path.join(ROOT,'index.html'),'utf8');
    const spec=source.slice(source.indexOf('const TAB_GROUPS=['),source.indexOf('const TAB_LABELS='));
    const tabs=[...new Set(vm.runInNewContext(spec+'; TAB_GROUPS').flatMap(g=>g.pages.map(p=>p.tab)))];
    const bad=[];
    const visit=async list=>{
      // A fixed 390 px window (as inside the 2027 frame); phone emulation would zoom out and hide overflow.
      const {page,ctx,errors}=await newPage({viewport:{width:390,height:844}});
      for(const tab of list){
        const before=errors.length;
        // The page's name before the # too: with only the # changed the app would not load again and the first page would stay.
        await page.goto(BASE+'/index.html?stay=1&embed=1&page='+tab+'#tab='+tab);
        // Measured twice: parts of a page (e.g. the siting hour picker) fill in after it opens.
        const measure=()=>page.evaluate(()=>({ovf:document.documentElement.scrollWidth-document.documentElement.clientWidth,active:(document.querySelector('.page.active')||{}).id||''}));
        await page.waitForTimeout(900);const r1=await measure();
        await page.waitForTimeout(1600);const r=await measure();r.ovf=Math.max(r.ovf,r1.ovf);
        if(r.ovf>2||r.active!=='page-'+tab||errors.length>before)bad.push(tab+': '+JSON.stringify({...r,errors:errors.slice(before)}));
      }
      await ctx.close();
    };
    // Three windows side by side: nearly all of the time goes on waiting for each page to fill in.
    await Promise.all([0,1,2].map(k=>visit(tabs.filter((_,i)=>i%3===k))));
    eq(bad.sort(),[],'pages with problems');
  });

  await test('Book Siting Session fits a 390 px phone screen with the nurse picker shown',async()=>{
    // Early morning, so the day still has free hours and the picker has buttons.
    const {page,ctx,errors}=await newPage({viewport:{width:390,height:844},at:TODAY+'T05:30:00Z'});
    await page.goto(BASE+'/index.html?stay=1&embed=1#tab=siting-book');
    await page.waitForSelector('#sit-slot-avail button',{timeout:15000});
    const r=await page.evaluate(()=>({ovf:document.documentElement.scrollWidth-document.documentElement.clientWidth,picks:document.querySelectorAll('#sit-slot-avail button').length}));
    eq(r.picks>0,true,'nurse picker has buttons');
    eq(Math.max(0,r.ovf-2),0,'sideways scroll in px');
    eq(errors,[],'script errors');
    await ctx.close();
  });

  /* ===== Stoma Care Connect prototype (fictional records only) ===== */
  const CONNECT=BASE+'/prototypes/stoma-care-connect.html';
  await test('Connect: another nurse is refused before anything loads; signed-out sees the sign-in link',async()=>{
    let {page,ctx}=await newPage({user:OTHER,at:AFTER_LAUNCH});
    await page.route(/index\.html/,r=>r.fulfill({body:'<!doctype html><title>current</title><p>current version</p>',contentType:'text/html'}));
    await page.goto(CONNECT);
    await until(()=>page.textContent('#cx-gate').then(t=>/Returning to Stoma Roster/.test(t)),4000,'refusal shown');
    assert(await page.locator('#cx-app').isHidden(),'app hidden');
    assert(!/Connect|COM-|Demo/i.test((await page.title())+' '+await bodyText(page)),'nothing of the prototype shown');
    await until(()=>/index\.html/.test(page.url()),4000,'sent back to the current version');
    await ctx.close();
    ({page,ctx}=await newPage({user:null}));
    await page.goto(CONNECT);
    await until(()=>page.textContent('#cx-gate').then(t=>/signed out/i.test(t)),4000,'signed-out gate');
    assert(await page.locator('#cx-app').isHidden(),'app hidden when signed out');
    await ctx.close();
  });
  await test('Connect: Jason runs a full closed loop across the two views; CommCare never sees internal notes',async()=>{
    const {page,ctx,errors}=await newPage();
    await page.goto(CONNECT);await page.waitForSelector('#cx-app:not([hidden]) .cx-today');
    const as=async id=>{await page.selectOption('#cx-user',id);await page.waitForSelector('.cx-today');};
    eq(await page.$$eval('#cx-user option',o=>o.map(x=>x.value+' '+x.textContent)),['demo-sn1 Stoma Care Team','demo-chn CommCare'],'the demo offers two views');
    // CommCare opens a ticket from the ID card search: the patient's details, then Yes.
    const openFor=async idc=>{await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q',idc);await page.waitForSelector('.cx-found-card');
      await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');};
    // CommCare (North charge nurse): the RED pathway is never blocked by an empty form.
    await as('demo-chn');
    await openFor('0000101D');
    eq(await page.locator('.cx-refer [name=patientId]').count(),0,'CommCare: the patient comes from the ID card search, not a list');
    await page.check('[name=prob-bleeding]');
    await page.check('[name=ans-bleedAmount][value=heavy]');
    await page.waitForSelector('.cx-alert-red');
    await page.click('button[value=save]');
    await page.waitForSelector('h1 .cx-st-red');
    assert(/RED — urgent pathway/.test(await page.textContent('#cx-main')),'urgent banner on the episode');
    // Duplicate prevention: a second open leakage episode for Joseph Sample is refused.
    await openFor('0000102D');await page.check('[name=prob-leakage]');
    await page.click('button[value=save]');
    await until(()=>page.textContent('.cx-refer .cx-err').then(t=>/already exists.*COM-/.test(t)),3000,'duplicate refused');
    // Acknowledge the waiting instructions on the leakage episode, then record the intervention.
    const leak=await page.evaluate(()=>ConnectUI._state().S.episodes.find(e=>e.category==='leakage'&&e.patientId==='dp2').id);
    await page.click('.cx-refer .cx-err [data-ep]');
    await page.waitForSelector('[data-act=ack]');
    assert(!/Internal: likely needs convexity/.test(await page.textContent('#cx-main')),'internal note hidden from CommCare');
    await page.click('[data-act=ack]');
    await page.waitForSelector('[data-act=ack]',{state:'detached'});
    await page.selectOption('[data-form=entry] [name=type]','implemented');
    await page.fill('[data-form=entry] [name=text]','Convex applied at visit');
    await page.click('[data-form=entry] button');
    await until(()=>page.textContent('.cx-timeline').then(t=>/Convex applied at visit/.test(t)),3000,'intervention on the timeline');
    // Move to monitoring: reason, next action, owner and reassessment are required.
    await page.click('[data-status=monitoring]');
    await page.fill('#cx-dialog [name=reason]','Applied');await page.fill('#cx-dialog [name=nextAction]','Check seal');
    const later=await page.evaluate(()=>{const d=new Date(Date.now()+86400000);return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);});
    await page.fill('#cx-dialog [name=reassessAt]',later);
    await page.click('#cx-dialog button[value=ok]');
    await page.waitForSelector('h1 .cx-st-green');
    // Stoma nurse sees the internal note, and cannot resolve before an outcome.
    await as('demo-sn1');
    await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+leak+'"]');
    assert(/Internal: likely needs convexity/.test(await page.textContent('#cx-main')),'internal note visible to the Stoma Care Team');
    await page.click('[data-status=resolved]');await page.fill('#cx-dialog [name=reason]','Done');await page.click('#cx-dialog button[value=ok]');
    await until(()=>page.textContent('#cx-dialog .cx-err').then(t=>/Confirm the clinical outcome/.test(t)),3000,'resolve blocked without outcome');
    await page.click('#cx-dialog [data-close]');
    await page.selectOption('[data-form=entry] [name=type]','outcome');
    await page.fill('[data-form=entry] [name=text]','No leaks for 72 h');await page.click('[data-form=entry] button');
    await page.waitForSelector('text=No leaks for 72 h');
    await page.click('[data-status=resolved]');await page.fill('#cx-dialog [name=reason]','Outcome confirmed');await page.click('#cx-dialog button[value=ok]');
    await page.waitForSelector('h1 .cx-st-done');
    // Auditor (no longer a demo view; Live reaches it through the database role): read-only, no actions.
    eq(await page.evaluate(()=>ConnectUI._as('demo-aud')),true,'test hook acts as the auditor');await page.waitForSelector('.cx-today');
    await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+leak+'"]');
    eq(await page.locator('[data-status],[data-form=entry],[data-form=photo]').count(),0,'auditor has no actions');
    // Care plan comparison for the patient.
    await page.click('.cx-sub [data-pt]');await page.click('[data-act=plan-diff]');
    assert(/Cut to 32 mm|32 mm/.test(await page.textContent('#cx-dialog')),'care plan diff shows the change');
    await page.click('#cx-dialog [data-close]');
    // The saved demo state survives a reload and lives under Jason's id only.
    await page.reload();await page.waitForSelector('#cx-app:not([hidden])');
    eq(await page.evaluate(id=>ConnectUI._state().S.episodes.find(e=>e.id===id).status,leak),'resolved','state kept after reload');
    eq(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('scc-proto')).length),1,'one demo store');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Connect: fits a 390 px phone screen',async()=>{
    const {page,ctx,errors}=await newPage({viewport:{width:390,height:844},mobile:true,touch:true});
    await page.goto(CONNECT);await page.waitForSelector('#cx-app:not([hidden]) .cx-today');
    const bad=[];
    for(const v of ['dash','eps','pts','refer','audit','uat']){
      await page.click('#cx-nav [data-go="'+v+'"]');await page.waitForTimeout(150);
      if(!await noHScroll(page))bad.push(v);
    }
    await page.click('#cx-nav [data-go="eps"]');await page.click('.cx-ep >> nth=0');await page.waitForTimeout(150);
    if(!await noHScroll(page))bad.push('episode');
    // CommCare: Home, Open a ticket (details and the question), the form it opens.
    await page.selectOption('#cx-user','demo-chn');await page.waitForSelector('.cx-home');
    if(!await noHScroll(page))bad.push('commcare home');
    const tall=await page.$$eval('.cx-home-btn',b=>b.map(x=>x.getBoundingClientRect().height));
    assert(tall.length===3&&tall.every(h=>h>=88),'three big home buttons: '+tall);
    await page.click('.cx-home [data-act=open-ticket]');await page.fill('#cx-find-q','0000102D');await page.waitForSelector('.cx-found-card');
    if(!await noHScroll(page))bad.push('open a ticket');
    await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');
    if(!await noHScroll(page))bad.push('commcare referral');
    eq(bad,[],'views with sideways scroll');eq(errors,[],'page errors');await ctx.close();
  });

  /* ----- Connect Phase 2 verification ----- */
  const openConnect=async(opt)=>{const r=await newPage(opt);await r.page.goto(CONNECT);await r.page.waitForSelector('#cx-app:not([hidden]) .cx-today');return r;};
  const cxAs=async(page,id)=>{await page.selectOption('#cx-user',id);await page.waitForSelector('.cx-today');};
  // Roles the demo picker no longer offers (community nurse, South, auditor) are still checked: the CommCare
  // Power App and the database roles follow the same rules. The hook works in demo mode only.
  const cxRole=async(page,id)=>{if(['demo-sn1','demo-chn'].includes(id))return cxAs(page,id);
    eq(await page.evaluate(id=>ConnectUI._as(id),id),true,'act as '+id);await page.waitForSelector('.cx-today');};
  // Visit every screen the simulated user can reach and return the text shown.
  async function cxSweep(page){
    const seen=[];const grab=async l=>seen.push(l+'\n'+await page.textContent('#cx-app'));
    // Every clinical screen. The 🧪 Test script page is tester tooling (its steps quote
    // fictional ID cards) and not part of the CommCare interface, so it is not scanned here.
    for(const v of ['dash','eps','pts','refer','open','audit']){
      if(!await page.locator('#cx-nav [data-go="'+v+'"]').count())continue;
      await page.click('#cx-nav [data-go="'+v+'"]');await grab(v);
    }
    const st=await page.evaluate(()=>{const {S,me}=ConnectUI._state();return {eps:S.episodes.filter(e=>ConnectCore.episodeView(me,e,S)).map(e=>e.id),pts:S.patients.filter(p=>ConnectCore.canSeePatient(me,p)&&(!ConnectCore.isCommCare(me)||ConnectCore.isActivePatient(p))).map(p=>p.id)};});
    for(const id of st.eps){
      await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+id+'"]');await grab('ep '+id);}
    for(const id of st.pts){await page.click('#cx-nav [data-go="pts"]');await page.click('[data-pt="'+id+'"]');
      for(const d of await page.locator('#cx-main details').all())await d.evaluate(x=>x.open=true);
      await grab('pt '+id);}
    await page.click('#cx-bell');await seen.push('bell\n'+await page.textContent('#cx-dialog'));await page.click('#cx-dialog [data-close]');
    return seen;
  }
  await test('Connect P2: CommCare screens never show internal notes, other services or unreferred patients',async()=>{
    const {page,ctx,errors}=await openConnect();
    // Add more internal material through the engine, as the Stoma Care Team would.
    await page.evaluate(()=>{const {S}=ConnectUI._state(),sn={id:'demo-sn1',name:'Demo Stoma Nurse A',role:'stoma_nurse'};
      S.episodes.forEach(ep=>{try{ConnectCore.addEvent(S,sn,ep,'message',{text:'ZZINTERNAL '+ep.ref,channel:'internal'},Date.now());}catch(e){}});});
    const leaks=[];
    const internal=/ZZINTERNAL|likely needs convexity|Internal Stoma Care note|Demo ward review|Demo handover text|Internal — Stoma Care Team only/;
    for(const [id,service] of [['demo-chn','North'],['demo-ccn','North'],['demo-chs','South'],['demo-ccs','South']]){
      await cxRole(page,id);
      const other=await page.evaluate(svc=>ConnectUI._state().S.patients.filter(p=>p.service!==svc).map(p=>p.idCard),service);
      for(const text of await cxSweep(page)){
        const where=id+' / '+text.split('\n')[0];
        if(internal.test(text))leaks.push(where+': internal text');
        other.forEach(c=>{if(text.includes(c))leaks.push(where+': other patient '+c);});
      }
      eq(await page.locator('#cx-nav [data-go="audit"]').count(),0,'no Audit for CommCare');
      // Open a ticket: every patient's ID card typed in turn. Their own patients show details;
      // anyone else (another service, or not referred) gets no details at all.
      const pts=await page.evaluate(()=>{const {S,me}=ConnectUI._state();return S.patients.map(p=>({idCard:p.idCard,name:p.surname,mine:ConnectCore.canSeePatient(me,p),inactive:ConnectCore.canSeePatient(me,p)&&!ConnectCore.isActivePatient(p)}));});
      for(const p of pts){
        await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q',p.idCard);
        // Jason's demo also looks the number up in the (synthetic) Stoma Roster: the in-between
        // “Looking…” line must not leak either, and the checks below read the settled answer.
        const early=await page.textContent('#cx-found');
        if(!p.mine&&(early.includes(p.name)||await page.locator('.cx-found-card').count()))leaks.push(id+' / open '+p.idCard+': details while looking');
        await page.waitForFunction(()=>!document.querySelector('#cx-found .cx-looking'),null,{timeout:5000});
        const box=await page.textContent('#cx-found'),found=await page.locator('.cx-found-card').count();
        // Their own patient who is deceased or reversed: just the status, never the details.
        if(p.inactive){if(found||box.includes(p.name)||!(await page.locator('#cx-found .cx-inactive').count()))leaks.push(id+' / open '+p.idCard+': inactive patient shows details');continue;}
        if(p.mine){if(!found)leaks.push(id+': own patient '+p.idCard+' not found');if(internal.test(box))leaks.push(id+' / open '+p.idCard+': internal text');}
        else{if(found||box.includes(p.name))leaks.push(id+' / open '+p.idCard+': details of a patient not referred to '+service);
          if(!/Not on your list/.test(box))leaks.push(id+' / open '+p.idCard+': no not-found message');}
      }
    }
    eq(leaks,[],'leaks');
    // The Stoma Care Team does see its internal material.
    await cxAs(page,'demo-sn1');
    assert((await cxSweep(page)).some(t=>/ZZINTERNAL/.test(t)),'Stoma Care Team sees internal notes');
    eq(errors,[],'page errors');await ctx.close();
  });
  // A healthy stoma with its usual output, and the four checks all answered as not right (the output first: gas is asked of stool only).
  const fourWrong=async page=>{for(const [k,v] of [['colourNow','healthy'],['outputType','t6'],['outputAmount','same'],['opening','wide'],['belt','no'],['third','no'],['gas','yes']])await page.check('[name=ans-'+k+'][value='+v+']');};
  await test('Connect P2: hostile text typed into any field is shown as plain text',async()=>{
    const {page,ctx,errors}=await openConnect();
    const evil='<img src=x onerror="window.__xss=1"><script>window.__xss=2<\/script>"\'><b>';
    await page.evaluate(evil=>{const {S}=ConnectUI._state(),C=ConnectCore,now=Date.now();
      const sn={id:'demo-sn1',name:evil,role:'stoma_nurse'},cc={id:'demo-chn',name:evil,role:'cc_charge',service:'North'};
      const ep=S.episodes.find(e=>e.patientId==='dp1');
      C.addEvent(S,sn,ep,'message',{text:evil},now);C.addEvent(S,cc,ep,'message',{text:evil},now);
      C.addPhoto(S,cc,ep,{category:'skin',takenAt:now-1000,description:evil,src:'javascript:window.__xss=3'},now);
      C.issueCarePlan(S,sn,'dp1',{summary:evil,sections:{[evil]:evil}},now);
      C.recordIndependence(S,cc,'dp1',Object.fromEntries(Object.keys(C.IND_TASKS).map(k=>[k,'independent'])),evil,now);
      S.patients[0].firstName=evil;ep.answers.ask=evil;ep.nextAction=evil;ep.answers.appliance=evil+'x';ep.answers.applianceFile=evil;
      S.patients[0].appliances=[];S.patients[0].onFile=[{i:0,bags:[evil],extras:['Stoma Belt '+evil],on:evil,system:'one'}];
    },evil);
    for(const who of ['demo-sn1','demo-chn','demo-aud']){await cxRole(page,who);await cxSweep(page);}
    // The ID card search shows the (hostile) name as text too.
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000101D');await page.waitForSelector('.cx-found-card');
    await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');await page.check('[name=prob-leakage]');await fourWrong(page);assert(/A stoma belt is on file for/.test(await page.textContent('[data-q=belt]')),'the belt on file is named');
    assert((await page.textContent('.cx-appl-now')).includes(evil),'the bag on file, as text');await page.click('[data-act=appl-change]');
    await page.selectOption('[name=appl-add]','other');await page.fill('[name=appl-other]',evil+' typed');await page.keyboard.press('Enter');
    eq(await page.$$eval('[name=appl-on]',x=>x.map(y=>y.value)),[evil,evil+' typed'],'and as an answer');
    eq([await page.evaluate(()=>window.__xss),await page.locator('#cx-app img[src="x"], #cx-app script').count()],[undefined,0],'nothing injected: the form with its checks');
    await page.click('#cx-nav [data-go="pts"]');await page.click('[data-pt="dp1"]');await page.click('[data-act=plan-diff]');
    await page.click('#cx-dialog [data-close]');
    const clean=async l=>eq([await page.evaluate(()=>window.__xss),await page.locator('#cx-app img[src="x"], #cx-dialog img[src="x"], #cx-app script').count()],[undefined,0],'nothing injected: '+l);
    // Two stomas: their names and places on the form, in the message of a part that is empty, and on the tickets.
    await page.evaluate(evil=>{const p=ConnectUI._state().S.patients.find(x=>x.id==='dp10');p.firstName=evil;p.stomas[0].type='Colostomy '+evil;p.stomas[0].location=evil;p.stomas[1].location='';},evil);
    await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000110D');await page.waitForSelector('.cx-found-card');await clean('two stomas, found');
    await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-many');for(const n of [0,1])await page.locator('[name=which]').nth(n).check();
    await page.check('[name=prob-skin]');await page.click('button[value=save]');await until(()=>page.textContent('.cx-refer .cx-err').then(t=>/untick it at the top/.test(t)),3000,'the empty part is named');await clean('two stomas, the form');
    await page.check('[name=prob-skin]');await page.click('button[value=save]');await page.waitForSelector('.cx-form-card');assert((await page.textContent('.cx-form-card')).includes('Colostomy '+evil),'the stoma, as text');await clean('two stomas, the ticket');
    // A patient added by hand: the form, the ticket, the patient's page and both windows of the check.
    const np=await page.evaluate(evil=>{const {S}=ConnectUI._state();S.patients.find(p=>p.id==='dp4').surname=evil;
      const e=ConnectCore.createEpisode(S,{id:'demo-chn',name:evil,role:'cc_charge',service:'North'},{form:2,newPatient:{idCard:'0000104D',firstName:evil,surname:evil,address:evil,stoma:'colostomy'},answers:{problems:'other'},flags:{deterioration:true}},Date.now());
      const e2=ConnectCore.createEpisode(S,{id:'demo-chn',name:evil,role:'cc_charge',service:'North'},{form:2,newPatient:{idCard:'0000129D',firstName:evil,surname:evil,address:evil,stoma:'colostomy'},answers:{problems:'other'},flags:{deterioration:true}},Date.now());
      return [e.id,e.patientId,e2.id];},evil);
    await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000120D');await page.click('[data-act=add-patient]');
    for(const k of ['firstName','surname','address'])await page.fill('[name=np-'+k+']',evil);for(const k of ['colostomy','urostomy'])await page.check('[name=np-stoma][value='+k+']');await page.check('[name=which][value=Colostomy]');await page.check('[name=prob-skin]');
    await page.fill('[name=np-idCard]','0000101D');assert(await page.locator('[data-np-note]').isVisible(),'the note names the (hostile) patient');await clean('the form');
    for(const who of ['demo-chn','demo-sn1']){await cxAs(page,who);await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+np[0]+'"]');await clean('the ticket, '+who);
      await page.click('#cx-nav [data-go="pts"]');await clean('the list, '+who);await page.click('[data-pt="'+np[1]+'"]');await clean('the patient, '+who);}
    await page.click('[data-act=np-link]');await clean('link');await page.click('#cx-dialog [data-close]');
    await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+np[2]+'"]');await page.click('[data-act=np-new]');await clean('add to the register');await page.click('#cx-dialog [data-close]');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Connect P2: signing out or changing account while open closes the prototype at once',async()=>{
    let {page,ctx}=await openConnect();
    await page.route(/index\.html/,r=>r.fulfill({body:'<!doctype html><title>current</title>',contentType:'text/html'}));
    await page.evaluate(u=>{window.__AUTH.user=u;window.__authEmit('SIGNED_IN',{user:u});},OTHER);
    await until(()=>page.textContent('#cx-gate').then(t=>/Returning to Stoma Roster/.test(t)),3000,'other account refused');
    eq(await page.textContent('#cx-main'),'','records cleared from the page');
    assert(await page.locator('#cx-app').isHidden(),'app hidden');
    await ctx.close();
    ({page,ctx}=await openConnect());
    await page.evaluate(()=>window.__authEmit('SIGNED_OUT',null));
    await until(()=>page.textContent('#cx-gate').then(t=>/signed out/i.test(t)),3000,'signed-out gate');
    eq(await page.textContent('#cx-main'),'','records cleared on sign-out');
    await ctx.close();
  });
  await test('Connect P2: no serious accessibility problems on any screen (axe-core), light and dark',async()=>{
    let axePath;try{axePath=require.resolve('axe-core/axe.min.js');}catch(e){throw new Error('axe-core is not installed — run with NODE_PATH pointing at a folder with axe-core');}
    const found=[];
    for(const scheme of ['light','dark']){
      const {page,ctx}=await openConnect();await page.emulateMedia({colorScheme:scheme});
      const scan=async label=>{await page.addScriptTag({path:axePath});
        const r=await page.evaluate(async()=>(await axe.run(document,{resultTypes:['violations']})).violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>v.id+' ×'+v.nodes.length+' '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' | ')));
        r.forEach(x=>found.push(scheme+' '+label+': '+x));};
      for(const who of ['demo-sn1','demo-chn']){
        await cxAs(page,who);
        for(const v of who==='demo-chn'?['dash','eps','pts','open','uat']:['dash','eps','pts','refer','uat']){await page.click('#cx-nav [data-go="'+v+'"]');
          if(v==='refer'){await page.selectOption('[name=patientId]',{index:1});await page.check('[name=prob-leakage]');await fourWrong(page);await page.check('[name=ans-colourNow][value=black]');}
          if(v==='open'){await page.fill('#cx-find-q','0000104D');await page.waitForSelector('.cx-notfound');await scan(who+' open (not found)');
            await page.fill('#cx-find-q','0000111D');await page.click('[data-act=open-yes]');await page.waitForSelector('[data-wait]');await scan(who+' three stomas, none ticked');
            for(const n of ['End Ileostomy','Mucus Fistula','Urostomy'])await page.check('[name=which][value="'+n+'"]');await page.click('[data-act=part][data-stoma=Urostomy]');await page.check('[name=ans-colourNow][value=black]');await scan(who+' three stomas');
            await page.click('#cx-nav [data-go="open"]');
            await page.fill('#cx-find-q','0000101D');await page.waitForSelector('.cx-found-card');await scan(who+' open (found)');
            await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');
            await page.check('[name=prob-leakage]');await fourWrong(page);await page.check('[name=ans-colourNow][value=black]');
            await page.click('[data-act=appl-change]');await page.selectOption('[name=appl-add]','other');await page.check('[name=ans-system][value=two]');await scan(who+' referral');
            await page.check('[name=ans-colourNow][value=healthy]');eq(await page.locator('.cx-fix.is-easy').count(),1,'an easy problem');await scan(who+' easy problem');
            await page.click('button[value=fixed]');await page.waitForSelector('.cx-not-right');await scan(who+' fixed');continue;}
          await scan(who+' '+v);}
        await page.click('#cx-nav [data-go="eps"]');await page.click('.cx-ep >> nth=0');await scan(who+' episode');
        await page.click('#cx-nav [data-go="pts"]');await page.click('[data-pt] >> nth=0');await scan(who+' patient');
        await page.click('#cx-bell');await scan(who+' notifications');await page.click('#cx-dialog [data-close]');
      }
      await ctx.close();
    }
    eq(found,[],'accessibility violations');
  });
  await test('Connect P2: keyboard only — dialogs open, trap focus and close with Escape',async()=>{
    const {page,ctx}=await openConnect();
    await page.focus('#cx-bell');await page.keyboard.press('Enter');
    await page.waitForSelector('#cx-dialog[open]');
    assert(await page.evaluate(()=>document.getElementById('cx-dialog').contains(document.activeElement)),'focus moved into the dialog');
    await page.keyboard.press('Escape');
    await until(()=>page.evaluate(()=>!document.getElementById('cx-dialog').open),2000,'Escape closes');
    eq(await page.evaluate(()=>document.activeElement&&document.activeElement.id),'cx-bell','focus returns to the bell');
    await ctx.close();
  });

  await test('Connect P2: every scenario in the clinical test script works as written',async()=>{
    const {page,ctx,errors}=await openConnect();
    const main=()=>page.textContent('#cx-main');
    const openPt=async idc=>{await page.click('#cx-nav [data-go="pts"]');await page.fill('[name=idq]',idc);await page.click('[data-form=idsearch] button');};
    const statusTo=async(to,extra)=>{await page.click('[data-status='+to+']');await page.fill('#cx-dialog [name=reason]','Test');
      if(await page.locator('#cx-dialog [name=nextAction]').count())await page.fill('#cx-dialog [name=nextAction]','Next');
      if(await page.locator('#cx-dialog [name=reassessAt]').count())await page.fill('#cx-dialog [name=reassessAt]',await page.evaluate(()=>{const d=new Date(Date.now()+86400000);return new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);}));
      await page.click('#cx-dialog button[value=ok]');};
    const entry=async(type,text,channel)=>{await page.selectOption('[data-form=entry] [name=type]',type);if(channel)await page.selectOption('[data-form=entry] [name=channel]',channel);
      await page.fill('[data-form=entry] [name=text]',text);await page.click('[data-form=entry] button');await page.waitForSelector('.cx-timeline >> text='+text);};
    const roles=await page.evaluate(()=>ConnectData.TEST_SCRIPT.map(t=>t.as));
    eq(roles.length,30,'30 scenarios');
    eq([...new Set(roles.filter(Boolean))].sort(),['demo-chn','demo-sn1'],'every scenario uses one of the two views');
    const png={name:'test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64')};
    const ymd=k=>page.evaluate(k=>{const d=new Date(Date.now()+k*86400000);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');},k);
    const fromHome=async()=>{await page.click('#cx-nav [data-go="dash"]');await page.waitForSelector('.cx-home');};
    const openTicket=async idc=>{await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q',idc);};
    const found=()=>page.textContent('#cx-found');
    // 1
    await cxAs(page,'demo-chn');await openPt('0000103D');await page.click('[data-pt]');await page.click('[data-act=ack-ref]');
    assert(/Acknowledged by Demo Charge Nurse \(North\)/.test(await main()),'1: acknowledged with name');
    // 2
    await fromHome();await page.click('.cx-home [data-act=open-ticket]');await page.fill('#cx-find-q','0000104D');await page.waitForSelector('.cx-notfound');
    eq(await page.locator('.cx-found-card').count(),0,'2: no details for a South patient');
    assert(/No patient with ID card 0000104D is on the CommCare North list/.test(await found())&&/Check the number against the patient’s ID card/.test(await found()),'2: not on the list, check the number');
    assert(!/Paul|Example|never/i.test(await found()),'2: nothing about the South patient, and no claim they were never seen');
    // 3
    await fromHome();await page.click('.cx-home [data-act=open-ticket]');await page.fill('#cx-find-q','0000101D');await page.waitForSelector('.cx-found-card');
    assert(/Anna Demo/.test(await found())&&/Are you sure you want to open a ticket for Anna Demo\?/.test(await found()),'3: details appear by themselves, then the question');
    await page.click('[data-act=open-yes]');await page.check('[name=prob-bleeding]');
    await page.check('[name=ans-bleedAmount][value=heavy]');await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-red');assert(/RED — urgent pathway/.test(await main()),'3: RED banner');
    // 4
    await openTicket('0000102D');await page.waitForSelector('.cx-found-card');
    assert(/Already open for this patient:.*Leaking/s.test(await page.textContent('.cx-found-card')),'4: the open leakage ticket is listed before Yes');
    await page.click('[data-act=open-yes]');await page.check('[name=prob-leakage]');
    await page.click('button[value=save]');await until(()=>page.textContent('.cx-refer .cx-err').then(t=>/already exists/.test(t)),3000,'4: duplicate refused');
    // 5
    await fromHome();await page.click('.cx-home [data-go2=eps]');
    const leak=await page.evaluate(()=>ConnectUI._state().S.episodes.find(e=>e.category==='leakage'&&e.patientId==='dp2').id);
    await page.click('[data-ep="'+leak+'"]');await page.click('[data-act=ack]');await page.waitForSelector('[data-act=ack]',{state:'detached'});
    await entry('implemented','Applied convex');
    await page.click('[data-status=monitoring]');
    for(const n of ['reason','nextAction','nextOwner','reassessAt'])assert(await page.locator('#cx-dialog [name='+n+']').count(),'5: asks for '+n);
    await page.click('#cx-dialog [data-close]');await statusTo('monitoring');await page.waitForSelector('h1 .cx-st-green');
    // 6
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+leak+'"]');
    await statusTo('resolved');await until(()=>page.textContent('#cx-dialog .cx-err').then(t=>/clinical outcome/.test(t)),3000,'6: resolve refused');await page.click('#cx-dialog [data-close]');
    // 7
    await entry('outcome','Seal holding');await statusTo('resolved');await page.waitForSelector('h1 .cx-st-done');
    // 8
    await openPt('0000102D');await page.click('[data-pt]');await page.click('[data-act=plan-diff]');
    assert(await page.locator('#cx-dialog .cx-del').count()&&await page.locator('#cx-dialog .cx-add').count(),'8: removed and added lines');await page.click('#cx-dialog [data-close]');
    // 9
    await openPt('0000107D');await page.click('[data-pt]');assert(/On the ward/.test(await main()),'9: George is on the ward');
    await page.click('[data-act=discharge]');const dlg=()=>page.textContent('#cx-dialog');
    assert(/Are you sure\?/.test(await dlg())&&/Does George Mockup need CommCare/.test(await dlg()),'9: are you sure, and does he need CommCare');
    await page.click('#cx-dialog button[value=ok]');
    await until(()=>page.textContent('#cx-dialog .cx-err').then(t=>/does George Mockup need CommCare/.test(t)),3000,'9: the CommCare question must be answered');
    await page.check('#cx-dialog [name=cc][value=yes]');eq(await page.inputValue('#cx-dialog [name=service]'),'North','9: North offered first');
    assert(/discharge letter will be available to CommCare North/.test(await dlg())&&/CommCare North will be notified/.test(await dlg()),'9: the letter is shared and CommCare notified');
    eq((await page.textContent('#cx-dialog button[value=ok]')).trim(),'Discharge and refer','9: the button says what happens');
    await page.click('#cx-dialog button[value=ok]');
    await until(()=>page.textContent('#cx-dialog .cx-err').then(t=>/I am sure/.test(t)),3000,'9: must be sure');
    await page.check('#cx-dialog [name=sure]');await page.click('#cx-dialog button[value=ok]');
    await until(()=>main().then(t=>/Referred at discharge by/.test(t)),3000,'9: discharged and referred');
    assert(!/On the ward/.test(await main()),'9: no longer on the ward');
    await cxAs(page,'demo-chn');
    assert(await page.evaluate(()=>{const st=ConnectUI._state();return ConnectCore.attention(st.S,st.me,Date.now()).patientsToAct.some(n=>n.kind==='referral'&&n.patientId==='dp7');}),'9: CommCare are notified');
    await openTicket('0000107D');await page.waitForSelector('.cx-found-card');assert(/George/.test(await found()),'9: George now comes up for CommCare');
    // 10
    await page.click('#cx-nav [data-go="eps"]');
    const draft=await page.evaluate(()=>ConnectUI._state().S.episodes.find(e=>e.status==='draft'&&e.patientId==='dp3').id);
    await page.click('[data-ep="'+draft+'"]');await page.click('[data-go2=refer]');
    assert(await page.isChecked('[name=prob-other]'),'10: the draft opens with its problem ticked');
    await page.fill('[name=ans-noticed]',await ymd(-1));await page.check('[name=ans-colourNow][value=healthy]');await page.check('[name=ans-urineLook][value=clear]');await page.check('[name=ans-outputAmount][value=same]');
    await page.check('[name=ans-opening][value=right]');await page.check('[name=ans-belt][value=none]');await page.check('[name=ans-third][value=yes]');
    await page.check('[name=ans-leaking][value=no]');assert(/Demo 1-piece urostomy/.test(await page.textContent('.cx-appl-now')),'10: the bag on file is said, so nothing to choose');
    await page.setInputFiles('[data-slot=nobag]',png);await page.waitForSelector('[data-slot-kind=nobag].is-filled');
    await page.setInputFiles('[data-slot=window]',png);await page.waitForSelector('[data-slot-kind=window].is-filled');
    await page.click('button[value=submit]');await page.waitForSelector('h1 .cx-st-blue');
    // 11
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+draft+'"]');await entry('message','UATSECRET','internal');
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+draft+'"]');
    assert(!/UATSECRET/.test(await main()),'11: internal message hidden');
    // 12
    await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+draft+'"]');   // an open ticket: closed ones take no new photographs
    await page.click('.cx-addphoto summary');
    await page.setInputFiles('[data-form=photo] [name=file]',png);
    await page.evaluate(()=>{const i=document.querySelector('[data-form=photo] [name=takenAt]');i.removeAttribute('max');const d=new Date(Date.now()+86400000);i.value=new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);});
    const before=await page.evaluate(id=>ConnectUI._state().S.episodes.find(e=>e.id===id).photos.length,draft);
    await page.click('[data-form=photo] button');await until(()=>page.textContent('[data-form=photo] .cx-err').then(t=>/future/.test(t)),3000,'12: future photo refused');
    eq(await page.evaluate(id=>ConnectUI._state().S.episodes.find(e=>e.id===id).photos.length,draft),before,'12: not stored');
    // 13
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+leak+'"]');
    await page.click('#cx-nav [data-go="audit"]');const audit=await main();
    assert(/episode\.status/.test(audit)&&/Demo Charge Nurse \(North\)/.test(audit)&&/Demo Stoma Nurse A/.test(audit),'13: the audit lists every action and who did it');
    // 15
    await cxAs(page,'demo-chn');await openTicket('0000106D');await page.waitForSelector('.cx-found-card');await page.click('[data-act=open-yes]');await page.check('[name=prob-skin]');
    await page.click('[data-act=appl-change]');await page.check('[name=ans-system][value=two]');
    assert(await page.locator('[data-slot-kind=flange] .cx-guide-svg').count()===1&&/do not clip the bag on/.test(await page.textContent('[data-slot-kind=flange]')),'15: two-piece asks for the flange, with its outline');
    await page.check('[name=ans-system][value=one]');
    assert(await page.locator('[data-slot-kind=window] .cx-guide-svg').count()===1&&!await page.locator('[data-slot-kind=flange]').count(),'15: one-piece asks for the inspection window instead');
    await page.click('button[value=submit]');await page.waitForSelector('h1 .cx-st-grey');
    assert(/Saved as a draft/.test(await page.textContent('#cx-status'))&&/Stoma with the bag off/.test(await page.textContent('.cx-col-side')),'15: kept as a draft, photographs listed as still missing');
    // 16
    const n16=await page.evaluate(()=>ConnectUI._state().S.episodes.length);
    await openTicket('0000106D');await page.waitForSelector('.cx-found-card');await page.click('[data-act=open-no]');
    eq([await page.inputValue('#cx-find-q'),(await found()).trim(),await page.evaluate(()=>document.activeElement.id)],['','','cx-find-q'],'16: nothing opened, the box is empty and ready');
    eq(await page.evaluate(()=>ConnectUI._state().S.episodes.length),n16,'16: no ticket created');
    // 17
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+draft+'"]');
    await page.fill('[data-form=entry] [name=text]','CCREPLY with a picture');
    await page.setInputFiles('[data-form=entry] [name=pics]',png);await page.waitForSelector('[data-pics] .cx-pend');
    await page.click('[data-form=entry] .cx-send');await page.waitForSelector('.cx-timeline >> text=CCREPLY with a picture');
    assert(await page.locator('.cx-ev.is-cc .cx-ev-pic img').count()>=1,'17: the picture shows with the CommCare reply');
    await page.click('.cx-ev.is-cc .cx-ev-pic');await page.waitForSelector('#cx-dialog .cx-viewer img');await page.click('#cx-dialog [data-close]');
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+draft+'"]');
    assert(/CCREPLY with a picture/.test(await main()),'17: the Stoma Care Team see the CommCare reply');
    await page.fill('[data-form=entry] [name=text]','SCREPLY back');await page.setInputFiles('[data-form=entry] [name=pics]',png);await page.waitForSelector('[data-pics] .cx-pend');
    await page.click('[data-form=entry] .cx-send');await page.waitForSelector('.cx-timeline >> text=SCREPLY back');
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+draft+'"]');
    assert(/SCREPLY back/.test(await main())&&await page.locator('.cx-ev.is-sc .cx-ev-pic img').count()>=1,'17: CommCare see the Stoma Care reply and its picture');
    // 18
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-group=closed]');await page.click('[data-ep="'+leak+'"]');
    assert(/Referral form/.test(await main())&&/kept here for reference/.test(await main()),'18: the closed ticket can be read and is kept for reference');
    eq(await page.locator('[data-form=entry],[data-form=photo]').count(),0,'18: no reply box and no new photographs on a closed ticket');
    // 19
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="pts"]');
    assert(/Our patients/.test(await main())&&/Carmel/.test(await main()),'19: Carmel is on the CommCare list');
    await page.click('[data-pt=dp6]');await page.click('[data-act=stop-service]');
    const stopTxt=await page.textContent('#cx-dialog');
    assert(/COM-\d{4}-\d{6}.* still open — (it stays|they stay) with the Stoma Care Team to close/.test(stopTxt),'19: the open tickets are named: '+stopTxt.slice(-200));
    await page.check('#cx-dialog [name=reason][value=independent]');await page.click('#cx-dialog button[value=ok]');
    await until(()=>main().then(t=>/Our patients/.test(t)&&!/Carmel/.test(t)),3000,'19: Carmel has left the CommCare list');
    await openTicket('0000106D');await page.waitForSelector('.cx-notfound');eq(await page.locator('.cx-found-card').count(),0,'19: her number no longer comes up');
    await cxAs(page,'demo-sn1');assert(/CommCare North stopped the service: Independent with stoma care/.test(await main()),'19: the Stoma Care Team are told under Needs you');
    await openPt('0000106D');await page.click('[data-pt]');await page.click('[data-act=stop-noted]');
    await until(()=>main().then(t=>/Noted by Demo Stoma Nurse A/.test(t)),3000,'19: noted');
    eq(await page.locator('[data-act=refer-cc]').count(),1,'19: she can be referred again');
    // Her open ticket cannot wait on CommCare any more: the Stoma Care Team close it here.
    await page.click('.cx-card [data-ep]:has(.cx-st-red)');await page.click('[data-act=close-stopped]');
    await page.fill('#cx-dialog [name=outcome]','Reviewed in clinic (demo)');await page.click('#cx-dialog button[value=ok]');
    await until(()=>main().then(t=>/Reviewed in clinic \(demo\)/.test(t)&&/kept here for reference/.test(t)),3000,'19: the ticket is closed and kept');
    // 20
    const letterCard=page.locator('[data-letter]'),letterOf=async who=>{await cxAs(page,who);await page.click('#cx-nav [data-go="pts"]');await page.click('[data-pt=dp2]');await letterCard.locator(':scope > summary').click();return letterCard.textContent();};
    let ltr=await letterOf('demo-chn');
    assert(/Demo Stoma Nurse B/.test(ltr)&&/Updated since the referral/.test(ltr)&&/updated discharge letter for Joseph Sample, after the leakage review/.test(ltr),'20: CommCare read the latest letter: '+ltr);
    assert(!/Earlier|DEMO discharge letter|Write an updated/.test(ltr),'20: and are not told of another one: '+ltr);
    ltr=await letterOf('demo-sn1');
    assert(/Earlier letters \(1\) — CommCare do not see these/.test(ltr)&&/DEMO discharge letter for Joseph Sample/.test(ltr),'20: the Stoma Care Team can still read the first one');
    await letterCard.locator('.cx-issue > summary').click();await page.fill('[data-form=letter] [name=text]','THIRDLETTER after today’s visit');await page.click('[data-form=letter] button');
    await until(()=>letterCard.textContent().then(t=>/Earlier letters \(2\)/.test(t)&&/Demo Stoma Nurse A/.test(t)),3000,'20: the updated letter is the one shown');
    ltr=await letterOf('demo-chn');
    assert(/THIRDLETTER/.test(ltr)&&!/leakage review|Earlier/.test(ltr),'20: CommCare see that one instead: '+ltr);
    // 21
    const addBy=async(idc,first,last,stoma)=>{await cxAs(page,'demo-chn');await openTicket(idc);await page.waitForSelector('.cx-notfound');assert(!/regist|known/i.test(await page.evaluate(()=>{const c=document.querySelector('.cx-notfound').cloneNode(true);c.querySelectorAll('.cx-real-note').forEach(x=>x.remove());return c.textContent;})),idc+': CommCare are not told whether the team know the number');
      await page.click('[data-act=add-patient]');await page.waitForSelector('.cx-np');eq(await page.inputValue('[name=np-idCard]'),idc,'the number is already there');
      await page.fill('[name=np-firstName]',first);await page.fill('[name=np-surname]',last);await page.check('[name=np-stoma][value='+stoma+']');await page.check('[name=ans-colourNow][value=black]');};
    const newest=()=>page.evaluate(()=>{const {S}=ConnectUI._state();const e=S.episodes[S.episodes.length-1];return {id:e.id,ref:e.ref,status:e.status,p:e.patientId};});
    await addBy('0000120D','Newly','Invented','ileostomy');
    await page.click('button[value=save]');await page.waitForSelector('#np-err-address:not([hidden])');
    assert(/Type the patient’s address/.test(await page.textContent('#np-err-address')),'21: the address is asked for');
    await page.fill('[name=np-address]','1, Demo Street, Testville');await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-red');
    const t21=await newest();eq(t21.status,'escalated','21: escalated at once');
    await cxAs(page,'demo-sn1');assert(/New patient to check/.test(await page.textContent('.cx-today [data-ep="'+t21.id+'"]')),'21: the Stoma Care Team are told');
    await page.click('.cx-today [data-ep="'+t21.id+'"]');await page.click('[data-act=np-new]');await page.click('#cx-dialog button[value=ok]');await page.waitForSelector('.cx-newpt',{state:'detached'});
    for(const who of ['demo-sn1','demo-chn']){await cxAs(page,who);await page.click('#cx-nav [data-go="eps"]');await page.click('[data-group=all]');await page.click('[data-ep="'+t21.id+'"]');assert(/Patient checked/.test(await page.textContent('.cx-timeline')),'21: both sides read Patient checked');}
    // 22
    await addBy('0000104D','Paul','Example','ileostomy');await page.fill('[name=np-address]','2, Demo Street, Testville');await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-red');
    const t22=await newest();await cxAs(page,'demo-sn1');await page.click('.cx-today [data-ep="'+t22.id+'"]');
    assert(/This ID card is on the register: Paul Example/.test(await page.textContent('.cx-newpt')),'22: found on the register');
    await page.click('[data-act=np-link]');assert(/With CommCare South now: linking moves the patient to CommCare North/.test(await page.textContent('#cx-dialog')),'22: the move is said first');
    await page.click('#cx-dialog button[value=ok]');await page.waitForSelector('.cx-newpt',{state:'detached'});
    eq((await newest()).p,'dp4','22: the ticket is on his record');
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="pts"]');assert(/Paul Example/.test(await main()),'22: on CommCare North’s list');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Connect P2: the test-script page records results, survives a demo reset and exports them',async()=>{
    const {page,ctx,errors}=await openConnect();
    await page.click('#cx-nav [data-go="uat"]');
    eq(await page.locator('.cx-uat-item').count(),30,'30 scenarios listed');
    assert(/View: CommCare/.test(await page.textContent('[data-uat="3"]'))&&/Switch to this view/.test(await page.textContent('[data-uat="3"]')),'each scenario names its view');
    await page.fill('[name=tester]','Test Tester');await page.click('[data-form=uat-tester] button');
    await page.click('[data-uat="3"] [data-act=uat-as]');
    eq(await page.inputValue('#cx-user'),'demo-chn','view switched from the scenario');
    await page.check('[data-uat="3"] [value=pass]');await page.click('[data-uat="3"] [data-form=uat] button');
    await page.check('[data-uat="4"] [value=fail]');await page.fill('[data-uat="4"] [name=comment]','Link was hard to see, "quotes", commas');await page.click('[data-uat="4"] [data-form=uat] button');
    await until(()=>page.textContent('.cx-uat-sum').then(t=>/Pass 1/.test(t)&&/Fail 1/.test(t)&&/Not tried 28/.test(t)),3000,'summary counts');
    page.once('dialog',d=>d.accept());await page.click('#cx-reset');await page.waitForSelector('.cx-today');
    await page.reload();await page.waitForSelector('#cx-app:not([hidden])');await page.click('#cx-nav [data-go="uat"]');
    assert(await page.isChecked('[data-uat="4"] [value=fail]'),'result kept after reset and reload');
    const txt=await page.evaluate(()=>ConnectUI._uatText());
    assert(/Tester: Test Tester/.test(txt)&&/Pass 1 · Fail 1 · Not tried 28/.test(txt)&&/Comment: Link was hard to see/.test(txt),'copied text');
    const csv=await page.evaluate(()=>ConnectUI._uatCSV());
    eq(csv.split('\r\n').length,31,'CSV header + 30 rows');
    assert(csv.startsWith('Scenario,View,')&&csv.includes('"3","CommCare",'),'CSV names the view');
    assert(csv.includes('"Link was hard to see, ""quotes"", commas"'),'CSV quoting');
    page.once('dialog',d=>d.accept());await page.click('[data-act=uat-clear]');
    await until(()=>page.textContent('.cx-uat-sum').then(t=>/Not tried 30/.test(t)),3000,'cleared');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Connect: Today lists each ticket once, a Stoma Care nurse takes a ticket, search finds names, a plain-words referral keeps its guided photographs',async()=>{
    const {page,ctx,errors}=await openConnect({at:BEFORE_LAUNCH});
    const st=()=>page.evaluate(()=>{const {S,me}=ConnectUI._state();return {S,me};});
    await cxAs(page,'demo-sn1');
    // Every open ticket appears exactly once across Needs you / Waiting / Monitoring; the unallocated RED one leads.
    const ids=await page.locator('.cx-today [data-ep]').evaluateAll(b=>b.map(x=>x.dataset.ep));
    const open=await page.evaluate(()=>{const {S,me}=ConnectUI._state();return S.episodes.filter(e=>e.status!=='resolved'&&ConnectCore.episodeView(me,e,S)).map(e=>e.id).sort();});
    eq(ids.slice().sort(),open,'each open ticket listed once');
    const red=(await st()).S.episodes.find(e=>e.ref==='COM-2026-000003');
    eq(ids[0],red.id,'unallocated RED ticket first');
    // Take it, then a colleague takes it over (asked first); CommCare sees who has it.
    await page.click('.cx-today [data-ep="'+red.id+'"]');
    assert(/Take this ticket/.test(await page.textContent('[data-act=take]')),'take button');
    await page.click('[data-act=take]');await page.waitForSelector('[data-act=take]',{state:'detached'});
    eq((await st()).S.episodes.find(e=>e.id===red.id).stomaOwner,'Demo Stoma Nurse A','taken');
    assert(/Stoma Care nurse: Demo Stoma Nurse A\./.test(await page.textContent('.cx-timeline')),'allocation shown in the conversation');
    // A colleague (Demo Stoma Nurse B, on their own device) takes it; taking it back asks first.
    await page.evaluate(id=>{const {S}=ConnectUI._state();ConnectCore.allocate(S,{id:'demo-sn2',name:'Demo Stoma Nurse B',role:'stoma_nurse'},S.episodes.find(e=>e.id===id),Date.now());},red.id);
    await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+red.id+'"]');
    assert(/Take over this ticket/.test(await page.textContent('[data-act=take]')),'take-over button');
    let asked='';page.once('dialog',d=>{asked=d.message();d.accept();});
    await page.click('[data-act=take]');await page.waitForSelector('[data-act=take]',{state:'detached'});
    assert(/with Demo Stoma Nurse B/.test(asked),'asks before taking over');
    eq((await st()).S.episodes.find(e=>e.id===red.id).stomaOwner,'Demo Stoma Nurse A','taken over');
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+red.id+'"]');
    assert(/taken over from Demo Stoma Nurse B/.test(await page.textContent('.cx-timeline')),'CommCare sees who has it');
    eq(await page.locator('[data-act=take]').count(),0,'CommCare cannot take tickets');
    // Search by name; the groups match the Roster's Needs review / Pending / Closed.
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="eps"]');
    await page.fill('[data-form=filters] [name=text]','rita');await page.click('[data-form=filters] button.cx-btn');
    const rows=await page.locator('.cx-ep').allTextContents();
    assert(rows.length===1&&/Rita Placeholder/.test(rows[0]),'name search: '+JSON.stringify(rows));
    await page.click('[data-act=clear-filters]');
    await page.click('[data-group=closed]');
    eq(await page.locator('.cx-ep').count(),await page.locator('.cx-ep .cx-st-done').count(),'Closed shows resolved only');
    assert(await page.locator('.cx-ep').count()>0,'a closed ticket is listed');
    await page.click('[data-group=review]');
    const rev=await page.locator('.cx-ep').evaluateAll(b=>b.map(x=>x.dataset.ep));
    const S1=(await st()).S;
    assert(rev.length>0&&rev.every(id=>['submitted','escalated','reopened'].includes(S1.episodes.find(e=>e.id===id).status)),'Needs review groups');
    // One-page referral in plain words: two photographs taken to match faint outlines (the second follows the bag type),
    // extra photographs, a future time refused; everything is saved with the ticket.
    const openFor=async idc=>{await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q',idc);await page.waitForSelector('.cx-found-card');
      await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');};
    await cxAs(page,'demo-chn');await openFor('0000101D');
    // 0000101D has a one-piece bag on file, so photograph 2 is the one-piece outline from the start.
    eq(await page.locator('.cx-slot.is-wait').count(),0,'no waiting: the bag on file decides');
    eq([await page.locator('[name=ans-system]').count(),/Demo 1-piece closed, flat · one-piece/.test(await page.textContent('.cx-appl-now'))],[0,true],'one-piece from the bag on file: said, not asked');
    await page.click('[data-act=appl-change]');eq(await page.isChecked('[name=ans-system][value=one]'),true,'and chosen when the part is opened');
    await page.check('[name=prob-bulge]');await page.check('[name=prob-skin]');
    await page.fill('[name=ans-ask]','Please advise on a support garment');
    await page.check('[name=ans-system][value=two]');
    eq(await page.locator('[data-slot-kind=flange] .cx-guide-svg').count(),1,'two-piece: the flange outline');
    await page.check('[name=ans-system][value=one]');
    eq(await page.locator('[data-slot-kind=window] .cx-guide-svg').count(),1,'one-piece: the inspection-window outline');
    assert(/Photograph: New one-piece bag on/.test(await page.textContent('.cx-missing')),'the missing list names the window photograph');
    const png={name:'test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=','base64')};
    await page.setInputFiles('[data-slot=nobag]',png);await page.waitForSelector('[data-slot-kind=nobag].is-filled');
    await page.setInputFiles('[data-slot=window]',png);await page.waitForSelector('[data-slot-kind=window].is-filled');
    await page.selectOption('[name=ph-extra-kind]','abdomen');
    assert(/from the side/.test(await page.textContent('[data-tip-mini]')),'the extra-photograph guide follows the choice');
    await page.setInputFiles('[data-slot="+extra"]',png);
    await until(()=>page.locator('.cx-attached li').count().then(c=>c===1),3000,'extra photograph added');
    await page.selectOption('[name=ph-extra-kind]','extra');await page.setInputFiles('[data-slot="+extra"]',png);
    await until(()=>page.locator('.cx-attached li').count().then(c=>c===2),3000,'second extra added');
    await page.click('.cx-attached li:nth-child(2) [data-act=detach-photo]');
    await until(()=>page.locator('.cx-attached li').count().then(c=>c===1),3000,'one removed');
    eq(await page.inputValue('[name=ans-ask]'),'Please advise on a support garment','typed details kept while adding photographs');
    // A "Taken" time in the future is refused when saving, and nothing is saved.
    const setTaken=ms=>page.evaluate(ms=>{const i=document.querySelector('[data-slot-kind=window] input[type=datetime-local]');i.removeAttribute('max');
      const d=new Date(Date.now()+ms);i.value=new Date(d-d.getTimezoneOffset()*60000).toISOString().slice(0,16);},ms);
    await setTaken(86400000);await page.click('button[value=save]');
    await until(()=>page.textContent('.cx-refer .cx-err').then(t=>/future/.test(t)),3000,'future photograph time refused');
    eq((await st()).S.episodes.filter(e=>e.patientId==='dp1'&&e.category==='bulge').length,0,'nothing saved');
    await setTaken(-3600000);await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-grey');
    const made=(await st()).S.episodes.find(e=>e.patientId==='dp1'&&e.category==='bulge');
    eq([made.form,made.answers.problems,made.answers.system],[2,'bulge,skin','one'],'saved on the plain-words form, most serious problem first');
    eq(made.photos.map(p=>p.category).sort(),['abdomen','nobag','window'],'photographs saved with the referral');
    assert(made.photos.every(p=>/^data:image\/jpeg/.test(p.src)&&p.byName==='Demo Charge Nurse (North)'),'photographs reduced and signed');
    eq(made.answers.ask,'Please advise on a support garment','details saved');
    assert(/Photograph uploaded/.test(await page.textContent('.cx-timeline')),'photographs in the conversation');
    assert(/Bulge or swelling · Sore skin/.test(await page.textContent('.cx-sub')),'the ticket names both problems');
    assert(/still missing/.test(await page.textContent('.cx-next')),'a draft lists what it still needs');
    // No "Is it urgent?" part: an aubergine stoma (stored as black), or heavy bleeding, makes the ticket RED by itself; another answer takes it back.
    await openFor('0000101D');
    await page.check('[name=ans-colourNow][value=black]');
    await page.waitForSelector('.cx-refer .cx-alert-red');assert(/get urgent medical help now/.test(await page.textContent('.cx-refer .cx-alert-red')),'says what to do');
    const whole=await page.textContent('.cx-refer');assert(!/Is it urgent|urgent box/.test(whole)&&/RED/.test(await page.textContent('.cx-send')),'the part is gone, the level is RED');
    eq(await page.$$eval('.cx-refer .cx-step',x=>x.map(y=>y.textContent)),['1','2','3','4','5','6','7','8','9'],'numbered without a gap');
    assert(/From the answers above: Colour change\./.test(await page.textContent('[data-found]')),'a colour change follows from the answer');
    await page.check('[name=ans-colourNow][value=dusky]');eq([await page.locator('.cx-refer .cx-alert-red').count(),await page.locator('[data-found]').count(),/RED/.test(await page.textContent('.cx-send'))],[0,0,false],'a dusky stoma is not urgent, and is no problem by itself');
    await page.check('[name=ans-colourNow][value=pale]');eq(await page.locator('.cx-refer .cx-alert-red').count(),0,'a pale stoma is not urgent by itself');
    await page.check('[name=ans-colourNow][value=healthy]');eq(await page.locator('[data-found]').count(),0,'a healthy stoma has not changed');
    await page.check('[name=ans-outputType][value=none]');assert(/tummy pain, swelling or vomiting, get urgent medical help now/.test(await page.textContent('.cx-refer')),'advice beside no output');
    assert(/Output change/.test(await page.textContent('[data-found]')),'an output change follows from the answer');eq(await page.locator('[name=ans-outputAmount]').count(),0,'and no amount is asked of nothing');
    if(SHOTS){await page.check('[name=ans-colourNow][value=black]');await page.setViewportSize({width:923,height:1500});await shot(page,'connect-no-urgent');}
    eq(errors,[],'page errors');await ctx.close();
  });

  await test('Connect: CommCare Home has Open a ticket and Opened tickets in the middle; the ID card brings up the patient and asks before opening',async()=>{
    const {page,ctx,errors}=await openConnect();
    const found=()=>page.textContent('#cx-found');
    const count=()=>page.evaluate(()=>ConnectUI._state().S.episodes.length);
    // Someone saved under an older demo user lands in the view for their side.
    const store=async me=>{await page.evaluate(me=>{const k=Object.keys(localStorage).find(x=>x.startsWith('scc-proto'));const v=JSON.parse(localStorage.getItem(k));v.me=me;localStorage.setItem(k,JSON.stringify(v));},me);
      await page.reload();await page.waitForSelector('#cx-app:not([hidden]) .cx-today');return page.inputValue('#cx-user');};
    await page.selectOption('#cx-user','demo-chn');await page.waitForSelector('.cx-home');
    eq(await store('demo-ccs'),'demo-chn','a South community nurse → CommCare');
    eq(await store('demo-aud'),'demo-sn1','the auditor → Stoma Care Team');
    eq(await store('demo-sn2'),'demo-sn1','Stoma Nurse B → Stoma Care Team');
    // The Stoma Care Team keeps Today and ＋ New referral.
    eq(await page.textContent('#cx-main h1'),'Today','Stoma Care Team: Today');
    eq([await page.locator('#cx-nav [data-go="refer"]').count(),await page.locator('#cx-nav [data-go="open"]').count()],[1,0],'Stoma Care Team: New referral');
    // CommCare: Home with the two buttons side by side in the middle.
    await cxAs(page,'demo-chn');await page.waitForSelector('.cx-home');
    eq(await page.textContent('#cx-main h1'),'Home','CommCare: Home');
    eq(await page.$$eval('#cx-nav .cx-tab',b=>b.map(x=>x.textContent).slice(0,3)),['Home','Opened tickets','Our patients'],'CommCare tabs');
    eq([await page.locator('#cx-nav [data-go="refer"]').count(),await page.locator('#cx-nav [data-go="open"]').count()],[0,1],'CommCare: ＋ Open a ticket, no patient list to pick from');
    const box=await page.evaluate(()=>{const m=document.getElementById('cx-main').getBoundingClientRect(),b=[...document.querySelectorAll('.cx-home-btn')].map(x=>x.getBoundingClientRect());
      return {n:b.length,mid:Math.abs((b[0].left+b[b.length-1].right)/2-(m.left+m.right)/2),sameRow:b.length===3&&b.every(x=>Math.abs(x.top-b[0].top)<1),tall:Math.min(...b.map(x=>x.height)),labels:[...document.querySelectorAll('.cx-home-btn b')].map(x=>x.textContent)};});
    eq([box.n,box.sameRow,box.labels],[3,true,['Open a ticket','Opened tickets','Our patients']],'three buttons on one row');
    assert(box.mid<2&&box.tall>=150,'centred and large: '+JSON.stringify(box));
    // Open a ticket: the cursor waits in the ID card box; nothing shows while the number is incomplete.
    await page.click('.cx-home [data-act=open-ticket]');
    eq(await page.evaluate(()=>document.activeElement.id),'cx-find-q','the cursor is in the ID card box');
    await page.type('#cx-find-q','0000101');eq((await found()).trim(),'','nothing while typing');
    await page.type('#cx-find-q','d');await page.waitForSelector('.cx-found-card');
    const card=await page.textContent('.cx-found-card');
    for(const t of ['Anna Demo','0000101D','Born','14 Mar 1950','Colostomy','Bag on file','DEMO-1001','North','Care plan','Are you sure you want to open a ticket for Anna Demo?'])assert(card.includes(t),'details show '+t);
    // Spaces and small letters still match; No opens nothing and clears the box.
    await page.fill('#cx-find-q',' 0000 101d ');await page.waitForSelector('.cx-found-card');
    const n0=await count();await page.click('[data-act=open-no]');
    eq([await page.inputValue('#cx-find-q'),(await found()).trim(),await count()],['','',n0],'No: nothing opened, the box is cleared');
    assert(/No ticket opened/.test(await page.textContent('#cx-status')),'No is confirmed');
    // A patient not on this service's list — South, or not referred at all — gets the same neutral answer.
    const answers=[];
    for(const id of ['0000104D','0000107D']){await page.fill('#cx-find-q',id);await page.waitForSelector('.cx-notfound');
      eq(await page.locator('.cx-found-card').count(),0,id+': no details');answers.push((await found()).replace(id,'#'));}
    eq(answers[0],answers[1],'the same answer whether another service has the patient or nobody referred them');
    assert(!/never|Paul|George|Example|Mockup/i.test(answers[0]),'it names nobody and never says the patient was never seen');
    await page.fill('#cx-find-q','12');eq((await found()).trim(),'','a short number is still being typed');
    await page.click('[data-form=find-pt] button');await page.waitForSelector('.cx-notfound');
    // Yes opens the referral with the patient fixed; Change patient goes back to the search.
    await page.fill('#cx-find-q','0000102D');await page.waitForSelector('.cx-found-card');
    assert(/Already open for this patient:.*COM-2026-000001.*Leaking/s.test(await found()),'open tickets listed before the question');
    await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');
    assert(/Joseph Sample/.test(await page.textContent('.cx-chosen'))&&!await page.locator('.cx-refer select[name=patientId]').count(),'the form has the chosen patient, no list');
    await page.click('.cx-chosen [data-act=open-ticket]');await page.waitForSelector('#cx-find-q');eq(await page.inputValue('#cx-find-q'),'','Change patient: a fresh search');
    // Opened tickets: CommCare North's tickets only; a ticket leads back to Opened tickets.
    await page.click('#cx-nav [data-go="dash"]');await page.click('.cx-home [data-go2=eps]');
    eq(await page.textContent('#cx-main h1'),'Opened tickets','Opened tickets page');
    const svc=await page.evaluate(()=>{const {S}=ConnectUI._state();return [...document.querySelectorAll('.cx-ep')].map(b=>S.patients.find(p=>p.id===S.episodes.find(e=>e.id===b.dataset.ep).patientId).service);});
    assert(svc.length>0&&svc.every(x=>x==='North'),'North tickets only: '+svc);
    await page.click('.cx-ep >> nth=0');eq((await page.textContent('.cx-crumb')).trim(),'← Opened tickets','back link');
    // From a patient's page: ＋ Open a ticket for this patient asks the same question.
    await page.click('#cx-nav [data-go="pts"]');await page.click('[data-pt="dp2"]');await page.click('[data-act=open-for]');
    await page.waitForSelector('.cx-found-card');eq(await page.inputValue('#cx-find-q'),'0000102D','the ID card is filled in');
    assert(/Are you sure you want to open a ticket for Joseph Sample\?/.test(await found()),'asks first');
    // The 🔔 shortcut on Home opens what needs CommCare.
    await page.click('#cx-nav [data-go="dash"]');
    if(await page.locator('.cx-home [data-act=needs]').count()){await page.click('.cx-home [data-act=needs]');await page.waitForSelector('#cx-dialog[open]');await page.click('#cx-dialog [data-close]');}
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Connect: Jason finds real Stoma Roster patients by ID card in the demo’s CommCare view; nothing about them is kept',async()=>{
    const {page,ctx,errors}=await openConnect();
    const real=()=>page.evaluate(()=>ConnectUI._state().S.patients.filter(p=>p._real).map(p=>p.surname));
    const stored=()=>page.evaluate(()=>Object.keys(localStorage).map(k=>k+'='+localStorage.getItem(k)).join('\n'));
    const storedEps=()=>page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('scc-proto')))).state.episodes.length);
    await cxAs(page,'demo-chn');await page.waitForSelector('.cx-home');
    await page.click('.cx-home [data-act=open-ticket]');
    // A demo patient still comes first, and is not labelled real.
    await page.type('#cx-find-q','0000101D');await page.waitForSelector('.cx-found-card');
    eq(await page.locator('.cx-real, .cx-real-tag').count(),0,'a demo patient is not labelled real');
    // Synthetic Roster record p7 (9000007T) and its messy duplicate p61 (" 09000007t"): the Roster's own matching rule.
    await page.fill('#cx-find-q','9000007t');await page.waitForSelector('.cx-found-card.cx-real');
    const card=await page.textContent('.cx-found-card');
    for(const t of ['Real patient from the Stoma Roster','Test Person07','9000007T','Born','Stoma','not a real referral','2 Stoma Roster records have this ID card',
      'Are you sure you want to open a ticket for Test Person07?','is not saved'])assert(card.includes(t),'the card shows '+t);
    await page.click('[data-act=open-no]');eq(await real(),[],'No brings nobody in');
    const before=await storedEps();
    // Yes: the patient comes into this tab only, under a blue banner, and the whole CommCare flow works.
    await page.fill('#cx-find-q','09000007T');await page.waitForSelector('.cx-found-card.cx-real');
    await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer .cx-chosen');
    assert(/Test Person07/.test(await page.textContent('.cx-chosen')),'the form has the real patient');
    assert(/real patient test/i.test(await page.textContent('#cx-banner'))&&(await page.getAttribute('#cx-strip','class')).includes('is-real'),'the banner says a real patient is open');
    await page.check('[data-form=refer] [name=prob-other]');await page.click('[data-form=refer] button[value=save]');
    const ref=await until(()=>page.evaluate(()=>{const {S}=ConnectUI._state(),e=S.episodes.find(x=>S.patients.some(p=>p.id===x.patientId&&p._real));return e&&e.ref;}),5000,'a ticket for the real patient');
    const ls=await stored();
    assert(!/Person07|9000007|Duplicate/i.test(ls)&&!ls.includes(ref),'nothing about the real patient is written to this browser');
    eq(await storedEps(),before,'the demo keeps only its own tickets');
    await page.click('#cx-nav [data-go="eps"]');assert((await page.textContent('#cx-main')).includes(ref),'listed under Opened tickets while the tab is open');
    await cxAs(page,'demo-sn1');assert((await page.textContent('#cx-main')).includes('Person07'),'the Stoma Care Team view sees it too');
    // Accessibility of the real-patient banner and card, light and dark.
    const axePath=require.resolve('axe-core/axe.min.js');
    await cxAs(page,'demo-chn');await page.click('.cx-home [data-act=open-ticket]');await page.fill('#cx-find-q','9000007T');await page.waitForSelector('.cx-found-card.cx-real');
    for(const scheme of ['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.addScriptTag({path:axePath});
      eq(await page.evaluate(async()=>(await axe.run(document,{resultTypes:['violations']})).violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>v.id+' '+v.nodes.slice(0,2).map(n=>n.target.join(' ')).join(' | '))),[],'axe '+scheme);}
    await page.emulateMedia({colorScheme:'light'});
    // Reload: gone, and the demo banner is back.
    await page.reload();await page.waitForSelector('#cx-app:not([hidden]) .cx-today');
    eq(await real(),[],'gone after a reload');
    assert(/fictional records only/.test(await page.textContent('#cx-banner')),'the demo banner is back');
    // A number in neither list: CommCare's answer, plus a note that only Jason sees.
    await cxAs(page,'demo-chn');await page.click('.cx-home [data-act=open-ticket]');
    await page.type('#cx-find-q','7654321X');await page.waitForSelector('.cx-notfound .cx-real-note');
    assert(/Not in the Stoma Roster either/.test(await page.textContent('#cx-found')),'Jason is told the Roster has no such number');
    // The Stoma Care Team view has no Open a ticket, so no lookup from there.
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Connect: CommCare sees active patients only — deceased and reversed show just that, no details, no ticket',async()=>{
    const {page,ctx,errors}=await openConnect();
    await cxAs(page,'demo-chn');await page.waitForSelector('.cx-home');
    await page.click('.cx-home [data-act=open-ticket]');
    for(const [id,label,name] of [['0000108D','Deceased','Formerdemo'],['0000109D','Reversed','Reverseddemo']]){
      await page.fill('#cx-find-q',id);await page.waitForSelector('.cx-inactive');
      const t=await page.textContent('#cx-found');
      assert(t.includes(label)&&t.includes('No ticket can be opened'),'demo '+id+' reads '+label);
      assert(!t.includes(name)&&!/Born|Stoma|Bag on file/.test(t),'no details for '+label);
      eq(await page.locator('#cx-found [data-act=open-yes]').count(),0,'no Yes button');
    }
    // Synthetic Roster records looked up for Jason: p15 is deceased, p10 reversed.
    for(const [id,label] of [['9000015T','Deceased'],['9000010T','Reversed']]){
      await page.fill('#cx-find-q',id);await page.waitForFunction(l=>{const c=document.querySelector('#cx-found .cx-inactive');return c&&c.textContent.includes(l);},label,{timeout:10000});
      assert(!/Person1[05]|Born/.test(await page.textContent('#cx-found')),'no Roster details for '+label);
    }
    // An active Roster record still comes up in full.
    await page.fill('#cx-find-q','9000011T');await page.waitForSelector('.cx-found-card.cx-real');
    // Patients list: active only; a searched inactive number shows just its status.
    await page.click('#cx-nav [data-go="pts"]');await page.waitForSelector('#cx-idq');
    let main=await page.textContent('#cx-main');
    assert(!/Formerdemo|Reverseddemo/.test(main)&&/\(active patients only\)/.test(main),'the list holds active patients only');
    await page.fill('#cx-idq','0000108D');await page.press('#cx-idq','Enter');await page.waitForSelector('#cx-main .cx-inactive');
    main=await page.textContent('#cx-main');assert(main.includes('Deceased')&&!main.includes('Formerdemo'),'search shows just Deceased');
    // The Stoma Care Team still sees them in full.
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="pts"]');await page.waitForSelector('#cx-idq');
    assert(/Formerdemo/.test(await page.textContent('#cx-main')),'the Stoma Care Team list is unchanged');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect: the referral is worded for the home-care nurse passing on what was seen, and the bag-on photo outline follows the patient’s bag',async()=>{
    const {page,ctx,errors}=await openConnect();
    await cxAs(page,'demo-chn');await page.waitForSelector('.cx-home');
    const start=async id=>{await page.click('#cx-nav [data-go="dash"]');await page.click('.cx-home [data-act=open-ticket]');await page.fill('#cx-find-q',id);
      await page.waitForSelector('.cx-found-card');await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer .cx-chosen');};
    // 0000102D has a two-piece bag on file: two-piece is chosen and the second photo is the flange outline.
    await start('0000102D');
    const form=await page.textContent('#cx-main');
    for(const t of ['Stoma assessment','Stoma output','What does the stool look like?','What else has been noticed?','Description of problem','When was it noticed?','Healthmark'])assert(form.includes(t),'the form says '+t);
    for(const t of ['Describe what was noticed','Something else','Since then','Urine (urostomy)','What have you noticed?','When did you first notice','Anything else you noticed','optional</span>Describe'])assert(!form.includes(t),'old wording gone: '+t);
    eq(await page.getAttribute('[name=ans-describe]','required'),'','the description is required');
    assert(/On file for Joseph\. If something else is on, press Change\./.test(await page.textContent('.cx-appl'))&&/two-piece/.test(await page.textContent('.cx-appl-now')),'two-piece from the bag on file, and says so');
    await page.waitForSelector('.cx-slot[data-slot-kind="flange"]');eq(await page.locator('.cx-slot[data-slot-kind="window"]').count(),0,'no one-piece outline');
    if(SHOTS)await page.locator('.cx-slot[data-slot-kind="flange"]').screenshot({path:path.join(SHOTS,'connect-slot-flange.png')});
    // The description must be given before the referral is complete.
    assert(/Description of problem — at least 50 characters/.test(await page.textContent('.cx-missing')),'missing until described');
    // 0000101D has a one-piece bag: one-piece, and the outline of the new bag on.
    await start('0000101D');
    assert(/one-piece/.test(await page.textContent('.cx-appl-now')),'one-piece from the bag on file');
    await page.waitForSelector('.cx-slot[data-slot-kind="window"]');
    // The nurse can still change it, and their choice stands.
    await page.click('[data-act=appl-change]');await page.check('[name=ans-system][value=two]');await page.waitForSelector('.cx-slot[data-slot-kind="flange"]');
    await page.fill('[name=ans-describe]','Red skin at 6 o\'clock');
    eq(await page.textContent('#cx-describe-count'),'At least 50 characters — 21 so far','counted as it is typed');await page.locator('[name=ans-describe]').blur();assert(/21 so far/.test(await page.textContent('.cx-missing')),'and still missing');
    await page.locator('[name=ans-describe]').pressSequentially(', about two centimetres wide, for three days');await page.locator('[name=ans-describe]').blur();
    assert(/^✓/.test(await page.textContent('#cx-describe-count'))&&!/Description of problem/.test(await page.textContent('.cx-missing')),'long enough');
   await page.check('[name=prob-skin]');
    eq([await page.isChecked('[name=ans-system][value=two]'),await page.isChecked('[name=appl-on]')],[true,false],'the nurse’s choice is kept, and the one-piece bag on file is not the one on');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect: a urostomy is asked about the urine, not the consistency of stool',async()=>{
    const {page,ctx,errors}=await openConnect();await cxAs(page,'demo-chn');
    await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000120D');await page.waitForSelector('.cx-notfound');await page.click('[data-act=add-patient]');await page.waitForSelector('.cx-np');
    const asked=()=>page.evaluate(()=>[!!document.querySelector('[name=ans-outputType]'),!!document.querySelector('[name=ans-outputType][value=urine]'),!!document.querySelector('[name=ans-urineLook]')]);
    // Tick boxes: the patient may have more than one type. Here one at a time.
    const pick=async k=>{await page.check('[name=np-stoma][value='+k+']');for(const o of await page.$$eval('[name=np-stoma]:checked',x=>x.map(y=>y.value)))if(o!==k)await page.uncheck('[name=np-stoma][value='+o+']');};
    const wait=await page.textContent('[data-wait]');eq([await asked(),/Choose the type of stoma first\. These open here:/.test(wait),/Stoma output: stool \(colostomy or ileostomy\) or urine \(urostomy\)/.test(wait)],[[false,false,false],true,true],'not asked before the stoma is known, and the form says what comes');
    await pick('unsure');eq(await asked(),[true,true,false],'not known: the nurse chooses');
    await page.check('[name=ans-outputType][value=urine]');eq(await asked(),[true,true,true],'urine chosen: what it looks like');
    await pick('urostomy');eq(await asked(),[false,false,true],'urostomy: the urine only');
    eq((await page.locator('[name=ans-urineLook] ~ span:not(.cx-pic)').allTextContents()),['Clear','Pale yellow','Dark yellow','Orange or brown','Cloudy','With mucus (white threads)','Pink or red (blood)','Another colour','No urine']);
    assert(/What the urine looks like/.test(await page.textContent('.cx-missing')),'needed');await page.check('[name=ans-urineLook][value=cloudy]');
    assert(!/What the urine looks like|consistency/.test(await page.textContent('.cx-missing')),'answered');
    if(SHOTS){await page.locator('[name=ans-urineLook][value=cloudy]').scrollIntoViewIfNeeded();await shot(page,'connect-urine');await page.locator('[name=ans-describe]').scrollIntoViewIfNeeded();await shot(page,'connect-describe');}
    await pick('ileostomy');eq(await asked(),[true,false,false],'ileostomy: the stool only');
    assert(/The consistency of the output/.test(await page.textContent('.cx-missing')),'and it is asked again');
    const steps=await page.$$eval('.cx-refer .cx-step+span',x=>x.map(y=>y.textContent));eq(steps.slice(2,5),['Stoma assessment','Stoma output','What else has been noticed?'],'a step of its own, after the assessment');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect: the output question waits for the patient, then follows the stomas they have now in the Registry',async()=>{
    const {page,ctx,errors}=await openConnect();await cxAs(page,'demo-sn1');
    await page.click('#cx-nav [data-go="refer"]');await page.waitForSelector('.cx-refer [name=patientId]');
    const asked=()=>page.evaluate(()=>[!!document.querySelector('[data-wait]'),!!document.querySelector('[name=ans-outputType]'),[...document.querySelectorAll('[name=ans-urineLook]~span:not(.cx-pic)')].map(x=>x.textContent)]);
    const urine=['Clear','Pale yellow','Dark yellow','Orange or brown','Cloudy','With mucus (white threads)','Pink or red (blood)','Another colour','No urine'];
    eq([await asked(),/Choose the patient first\./.test(await page.textContent('[data-wait]')),await page.locator('.cx-send').count()],[[true,false,[]],true,0],'no patient yet');
    if(SHOTS){await page.locator('[data-wait]').scrollIntoViewIfNeeded();await shot(page,'connect-output-wait');}
    const maria=await page.evaluate(()=>ConnectUI._state().S.patients.find(p=>p.idCard==='0000103D').id);
    await page.selectOption('[name=patientId]',maria);eq(await asked(),[false,false,urine],'a urostomy: the urine only');
    await page.selectOption('[name=patientId]','dp1');eq((await asked()).map((x,i)=>i<2?x:x.length),[false,true,0],'another stoma: the stool only');
    // Two stomas: the ones with a problem are ticked first; another patient starts with none ticked.
    page.on('dialog',d=>d.accept());await page.check('[name=prob-skin]');await page.selectOption('[name=patientId]','dp10');eq([(await asked())[0],await page.locator('[name=which]:checked').count()],[true,0],'two stomas: which one first');
    await page.check('[name=which][value=Urostomy]');eq(await asked(),[false,false,urine],'the urostomy of a patient with two');
    await page.selectOption('[name=patientId]','dp11');eq([(await asked())[0],await page.$$eval('[name=which]',x=>x.map(y=>y.checked))],[true,[false,false,false]],'another patient: none ticked');
    const kinds=await page.evaluate(()=>{const k=r=>ConnectCore.outputKind({stomas:ConnectLive.currentStomas(r)}),I={stoma_type:'Loop Ileostomy',surgery_date:'2026-01-01'},U={type:'Urostomy',uid:'u'};
      return [k({stoma_type:'Urostomy'}),k({...I,reversal_date:'2026-05-01',extra_stomas:[U]}),k({...I,extra_stomas:JSON.stringify([U])}),k({...I,extra_stomas:[{...U,reversal_date:'2026-06-01'}]}),
        k({...I,stoma_operation_history:[{affected:[{uid:'base',state:'reversed'}]}],extra_stomas:[U]}),k({stoma_type:'Urostomy',initial_stomas:[{type:'End Colostomy',mucus_fistula:true}]}),k({stoma_type:'Mucus Fistula',initial_stomas:[{type:'End Ileostomy',mucus_fistula:true}]}),k({...I,reversal_date:'2026-05-01'})];});
    eq(kinds,['urine','urine','','stool','urine','urine','stool','stool'],'first, later, both, a reversed urostomy, closed in the history, with a fistula, an old fistula mark, all reversed');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect test script 23: a urostomy patient and a description that is too short',async()=>{
    const {page,ctx,errors}=await openConnect();await cxAs(page,'demo-chn');const n=()=>page.evaluate(()=>ConnectUI._state().S.episodes.filter(e=>e.status!=='draft').length),before=await n();
    await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000103D');await page.getByRole('button',{name:/Yes, open a ticket/}).click();
    await page.locator('label',{hasText:'Sore skin'}).first().click();
    eq([await page.locator('[name=ans-urineLook]').count()>0,await page.locator('[name=ans-outputType]').count()],[true,0],'urine only');
    assert(/Description of problem/.test(await page.textContent('.cx-refer')),'the name of the box');
    await page.fill('[name=ans-describe]','Skin is red');assert(/11/.test(await page.textContent('.cx-chars')),'counted');
    await page.getByRole('button',{name:/Save and submit/}).click();await page.waitForTimeout(200);
    eq(await n(),before,'not submitted');const why=await page.locator('#cx-app').innerText();assert(/50 characters/.test(why),'says why: '+why.slice(0,1800));
    eq(errors,[]);await ctx.close();
  });
  /* A patient with two or three stomas (24 Dec 2026): each one that has a problem has questions of its own, and becomes a ticket of its own. */
  const flat=t=>String(t).replace(/\s+/g,' ').trim();
  const stomaForm=page=>({
    open:async id=>{await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q',id);await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');},
    ticks:()=>page.$$eval('[name=which]',l=>l.map(x=>(x.checked?'✓ ':'– ')+[...x.closest('label').querySelectorAll('span:not(.cx-pic),small')].map(y=>y.textContent).join(' — '))),
    tick:(n,on)=>page.locator('[name=which][value="'+n+'"]').setChecked(on!==false),
    // The part that is open, and what it asks: the stool (outputType), the urine (urineLook), where the stoma is.
    now:()=>page.evaluate(()=>{const q=s=>document.querySelector(s),h=q('.cx-part.is-open h2');return [h?h.textContent.replace(/\s+/g,' ').trim():'',['outputType','urineLook','where'].filter(k=>q('[name=ans-'+k+']')).join('+')];}),
    others:()=>page.$$eval('.cx-part:not(.is-open) button',l=>l.map(x=>x.textContent.replace(/\s+/g,' ').trim())),
    part:n=>page.click('[data-act=part][data-stoma="'+n+'"]'),
    say:async list=>{for(const [k,v] of Object.entries(list))await page.check('[name=ans-'+k+'][value="'+v+'"]');},
    save:async()=>{await page.click('button[value=save]');await page.waitForSelector('.cx-refer',{state:'detached'});},
    refused:async re=>{await page.click('button[value=save]');await until(()=>page.textContent('.cx-refer .cx-err').then(t=>re.test(t)),3000,'refused: '+re);},
    eps:pid=>page.evaluate(pid=>ConnectUI._state().S.episodes.filter(e=>e.patientId===pid).map(e=>[e.answers.stoma||'',e.answers.where||'',e.status,e.level,e.answers.problems]),pid),
    said:async()=>flat(await page.textContent('#cx-status')).replace(/COM-\d{4}-\d{6}/g,'COM')
  });
  await test('Connect test script 24: two stomas — the form says so and where each one is, each has its own questions, and each becomes a ticket',async()=>{
    const {page,ctx,errors}=await openConnect();await cxAs(page,'demo-chn');const f=stomaForm(page);
    await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000110D');await page.waitForSelector('.cx-found-card');
    assert(/2 stomas: End Colostomy \(patient’s left side.*Urostomy \(patient’s right side/.test(flat(await page.textContent('.cx-found-card'))),'said before the ticket is opened: '+flat(await page.textContent('.cx-found-card')));
    await f.open('0000110D');eq(flat(await page.textContent('.cx-many')),'Nina has 2 stomas.','the form says how many');
    eq(await f.ticks(),['– 1. End Colostomy — Patient’s left side','– 2. Urostomy — Patient’s right side'],'and where each one is');
    eq([await page.locator('[name^=ans-],[name^=prob-]').count(),/Tick the stoma that has a problem first\./.test(await page.textContent('[data-wait]')),await page.locator('.cx-send').count()],[0,true,0],'nothing is asked before one is ticked');
    await f.tick('End Colostomy');eq([await f.now(),await f.others()],[['Stoma 1 of 2 End Colostomy Patient’s left side','outputType'],[]],'the stool of the colostomy');
    await f.tick('Urostomy');eq([(await f.now())[0],await f.others()],['Stoma 1 of 2 End Colostomy Patient’s left side',['Stoma 2 of 2 Urostomy Patient’s right side Not filled in yet Open']],'a part for each, one open at a time');
    // The assessment, what is noticed and the description of the first one.
    const text='The bag of the colostomy leaks at the lower edge after every meal.';
    await f.say({colourNow:'healthy',outputType:'t4',outputAmount:'same'});await page.check('[name=prob-leakage]');await page.fill('[name=ans-describe]',text);
    if(SHOTS){await page.locator('[data-which-stoma]').scrollIntoViewIfNeeded();await shot(page,'connect-two-stomas');}
    // The second one starts empty, with its own appliance and the urine.
    await f.part('Urostomy');eq(await f.now(),['Stoma 2 of 2 Urostomy Patient’s right side','urineLook'],'the urine of the urostomy');
    eq([await page.locator('.cx-refer [name^=ans-]:checked,.cx-refer [name^=prob-]:checked').count(),await page.inputValue('[name=ans-describe]')],[0,''],'nothing is carried over from the other stoma');
    assert(/Demo 1-piece urostomy/.test(await page.textContent('.cx-appl-now')),'its own appliance');
    eq(await page.evaluate(()=>document.activeElement===document.querySelector('.cx-part.is-open h2')),true,'the cursor goes to its heading');
    await f.say({colourNow:'dusky',urineLook:'cloudy',outputAmount:'same'});assert(/From the answers above: Output change\./.test(await page.textContent('[data-found]')),'the urine, not the dusky colour');
    const left=flat(await page.textContent('.cx-send'));assert(/One ticket for each stoma: 2 tickets\.\s*End Colostomy GREEN \d+ still missing.*Urostomy GREEN \d+ still missing/.test(left),'what each one still needs: '+left);
    await f.part('End Colostomy');eq([await page.isChecked('[name=ans-outputType][value=t4]'),await page.isChecked('[name=prob-leakage]'),await page.inputValue('[name=ans-describe]')],[true,true,text],'kept while the other one was open');
    assert(/^Stoma 2 of 2 Urostomy Patient’s right side \d+ still missing Open$/.test((await f.others())[0]),'and the other one says what is missing: '+await f.others());
    await f.save();
    eq(await f.eps('dp10'),[['End Colostomy','left','draft','green','leakage'],['Urostomy','right','draft','green','output']],'a ticket for each stoma');eq(await f.said(),'COM and COM saved.');
    // Each ticket says how many stomas there are, which one it is about, and leads to the other.
    const line=async()=>flat(await page.textContent('.cx-many'));
    assert(/^Nina has 2 stomas\. This ticket is about stoma 1 of 2: End Colostomy, patient’s left side\. Also open: COM-\d{4}-\d{6} — Urostomy: Output change\.?$/.test(await line()),'the first ticket: '+await line());
    const rows=async()=>Object.fromEntries(await page.$$eval('.cx-form-card .cx-facts>div',l=>l.map(x=>{const v=x.querySelector('dd').cloneNode(true);v.querySelectorAll('[aria-hidden]').forEach(y=>y.remove());return [x.querySelector('dt').textContent,v.textContent.trim()];})));   // without the small drawings
    let r=await rows();eq([r['Which stoma'],r['Where it is'],r['What was noticed'],r['Description of problem'],r['Colour now'],r['Urine']],['End Colostomy (stoma 1 of 2)','Patient’s left side','Leaking',text,'Healthy',undefined],'its own answers');
    await page.click('.cx-many [data-ep]');await page.waitForFunction(()=>/stoma 2 of 2/.test(document.querySelector('.cx-many').textContent));
    r=await rows();eq([r['Which stoma'],r['Where it is'],r['What was noticed'],r['Colour now'],r['Urine'],r['Description of problem']],['Urostomy (stoma 2 of 2)','Patient’s right side','Output change','Dusky','Cloudy',undefined],'the second ticket');
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="eps"]');const list=flat(await page.textContent('#cx-main'));assert(/End Colostomy: Leaking/.test(list)&&/Urostomy: Output change/.test(list),'the Stoma Care Team read the stoma in the list');
    // The same problem on the same stoma is not opened twice, and nothing is half saved: the message names the stoma and its part opens.
    await cxAs(page,'demo-chn');await f.open('0000110D');await f.tick('Urostomy');await f.tick('End Colostomy');await page.check('[name=prob-shape]');await f.part('End Colostomy');await page.check('[name=prob-leakage]');await f.part('Urostomy');
    const n=(await f.eps('dp10')).length;await f.refused(/^End Colostomy: An open ticket already exists for this problem: COM-/);eq([(await f.now())[0].slice(0,12),(await f.eps('dp10')).length],['Stoma 1 of 2',n],'its part is open, and neither was saved');
    // One stoma: there is nothing to tick.
    await f.open('0000101D');eq([await page.locator('.cx-many,[name=which],.cx-part').count(),/Colostomy \(patient’s left side\)/.test(await page.textContent('.cx-refer'))],[0,true],'one stoma: not asked, its place is said');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect test script 28: a dusky stoma is not urgent, and a hole cut too tight is put right without a ticket',async()=>{
    const {page,ctx,errors}=await openConnect();await cxAs(page,'demo-chn');const f=stomaForm(page);await f.open('0000101D');
    await f.say({colourNow:'dusky',outputType:'t4',outputAmount:'same'});
    eq([await page.locator('.cx-refer .cx-alert-red,[data-found]').count(),/RED/.test(await page.textContent('.cx-refer'))],[0,false],'dusky: not urgent, and no problem by itself');
    await page.check('[name=prob-leakage]');await f.say({opening:'right',belt:'none',third:'yes',gas:'no'});assert(/✓ The basics are right/.test(await page.textContent('[data-fix]')),'a gap of 1 to 2 mm is right');
    await f.say({opening:'tight'});const tip=flat(await page.textContent('[data-q=opening] .cx-tip4'));
    assert(/Do you think it is being cut too tight\?.*bottling.*Cut the next hole 1 to 2 mm wider than the stoma all round, and adjust the cutting template\./.test(tip),'asked, with what to do: '+tip);
    assert(/This looks easy to fix: the hole is cut too tight\./.test(await page.textContent('[data-fix]')),'offered');
    await f.say({opening:'wide'});assert(/being cut too wide\?.*with a gap of 1 to 2 mm all round/.test(await page.textContent('[data-q=opening] .cx-tip4')),'too wide: the same gap');await f.say({opening:'tight'});
    if(SHOTS){await page.locator('[data-q=opening]').scrollIntoViewIfNeeded();await shot(page,'connect-too-tight');}
    await page.click('button[value=fixed]');await page.waitForSelector('h1 .cx-st-done');const t=flat(await page.textContent('#cx-main'));
    assert(/Fixed by CommCare\. The hole was cut too tight\. Nothing was sent to the Stoma Care Team\./.test(t)&&/Colour now\s*Dusky/.test(t),'the record: '+t.slice(0,500));
    eq(await page.$$eval('.cx-not-right',x=>x.map(y=>y.textContent.trim())),['⚠Not right: No, too tight — it touches or presses on the stoma'],'what was not right');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect test script 29: three stomas — a place that is not on file is asked, and only mucus is normal for a mucus fistula',async()=>{
    const {page,ctx,errors}=await openConnect({viewport:{width:390,height:844},mobile:true,touch:true});await cxAs(page,'demo-chn');const f=stomaForm(page);await f.open('0000111D');
    eq([flat(await page.textContent('.cx-many')),await f.ticks()],['Leo has 3 stomas.',['– 1. End Ileostomy — Patient’s right side','– 2. Mucus Fistula — Patient’s left side','– 3. Urostomy — Where it is: not on file']]);
    await f.tick('Urostomy');eq(await f.now(),['Stoma 3 of 3 Urostomy','urineLook+where'],'where it is, is asked');assert(/Where the stoma is/.test(await page.textContent('.cx-missing')),'and needed');
    await f.say({where:'right'});eq([(await f.ticks())[2],/Where the stoma is/.test(await page.textContent('.cx-missing')),await page.evaluate(()=>document.activeElement.value)],['✓ 3. Urostomy — Patient’s right side',false,'right'],'shown at the top, and the cursor stays');
    if(SHOTS){await page.locator('.cx-part.is-open').scrollIntoViewIfNeeded();await shot(page,'connect-three-stomas-phone');}
    await f.tick('Urostomy',false);assert(/Tick the stoma that has a problem first\./.test(await page.textContent('[data-wait]')),'unticked: nothing is open');
    await f.tick('Mucus Fistula');eq([await f.now(),flat(await page.textContent('[data-q=outputType] .cx-choice'))],[['Stoma 2 of 3 Mucus Fistula Patient’s left side','outputType'],'Only mucusNormal for a mucus fistula'],'only mucus comes first');
    await f.say({outputType:'none'});const note=await page.textContent('[data-q=outputType]');assert(/Nothing, or only mucus, is normal for a mucus fistula\./.test(note)&&!/urgent/.test(note),'nothing at all is normal too');
    await f.say({outputType:'mucus'});eq([await page.locator('[name=ans-outputAmount],[data-found]').count(),await page.locator('[data-q=gas]').count()],[0,0],'no amount is asked, nothing has changed, and there is no question about gas');
    // Ticked again: the answer about the urostomy is still there. Both are saved, the fistula first.
    await f.tick('Urostomy');eq((await f.ticks())[2],'✓ 3. Urostomy — Patient’s right side','kept');await page.check('[name=prob-bleeding]');await f.say({bleedAmount:'spots',colourNow:'healthy'});
    await f.part('Urostomy');await f.say({colourNow:'pale',urineLook:'clear'});assert(await noHScroll(page),'no sideways scrolling on a phone');await f.save();
    eq(await f.eps('dp11'),[['Mucus Fistula','left','draft','green','bleeding'],['Urostomy','right','draft','green','colour']]);assert(await noHScroll(page),'nor on the ticket');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect test script 30: a patient typed in by hand with two stomas — one patient, and a ticket for each stoma that has a problem',async()=>{
    const {page,ctx,errors}=await openConnect();await cxAs(page,'demo-chn');const f=stomaForm(page);
    await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000121D');await page.click('[data-act=add-patient]');await page.waitForSelector('.cx-np');
    for(const [k,v] of [['firstName','Newly'],['surname','Twofold'],['address','6, Demo Street, Testville']])await page.fill('[name=np-'+k+']',v);
    await page.check('[name=np-stoma][value=colostomy]');eq(await page.locator('.cx-many').count(),0,'one type: nothing to tick');await page.check('[name=np-stoma][value=urostomy]');
    eq([flat(await page.textContent('.cx-many')),await f.ticks()],['This patient has 2 stomas.',['– 1. Colostomy — Where it is: not on file','– 2. Urostomy — Where it is: not on file']]);
    await f.tick('Urostomy');eq(await f.now(),['Stoma 2 of 2 Urostomy','urineLook+where'],'the urostomy only');await f.say({where:'left',colourNow:'healthy',urineLook:'cloudy',outputAmount:'same'});
    await f.tick('Colostomy');await f.part('Colostomy');await f.say({where:'right',colourNow:'healthy',outputType:'t4',outputAmount:'same'});await page.check('[name=prob-skin]');await f.save();
    const made=await page.evaluate(()=>{const {S}=ConnectUI._state(),p=S.patients.filter(x=>x.idCard==='0000121D');return [p.length,p[0].id];});
    eq([made[0],await f.eps(made[1])],[1,[['Colostomy','right','draft','amber','skin'],['Urostomy','left','draft','green','output']]],'one patient, two tickets, each with its own level');
    assert(/This patient has 2 stomas\.|Newly has 2 stomas\./.test(await page.textContent('.cx-many'))&&/stoma 1 of 2: Colostomy, patient’s right side/.test(flat(await page.textContent('.cx-many'))),'said on the ticket');
    assert(/Colostomy, Urostomy/.test(await page.textContent('.cx-col-main')),'both types among the details');
    // The draft of one of them, with the surname put right: the other ticket has the right name too, and is not opened twice.
    await page.click('[data-go2=refer]');await page.waitForSelector('.cx-np');eq([await f.ticks(),(await f.now())[0]],[['✓ 1. Colostomy — Patient’s right side','– 2. Urostomy — Where it is: not on file'],'Stoma 1 of 2 Colostomy Patient’s right side'],'the draft opens on its own stoma');
    await page.fill('[name=np-surname]','Twofold-Smith');await f.save();eq((await f.eps(made[1])).length,2);
    eq(await page.evaluate(id=>ConnectUI._state().S.episodes.filter(e=>e.patientId===id).map(e=>e.newPatient.surname),made[1]),['Twofold-Smith','Twofold-Smith'],'on both tickets');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect: a patient with two stomas — an empty part is refused, an urgent one never waits, an unticked one is not saved, and Fixed is about one of them',async()=>{
    const {page,ctx,errors}=await openConnect({viewport:{width:390,height:844},mobile:true,touch:true});await cxAs(page,'demo-chn');const f=stomaForm(page),n=async()=>(await f.eps('dp10')).length;
    // Fixed: the colostomy is put right, and the form goes on with the urostomy, whose answers are still there.
    await f.open('0000110D');await f.tick('End Colostomy');await f.tick('Urostomy');await f.part('Urostomy');await f.say({colourNow:'pale',urineLook:'blood'});await f.part('End Colostomy');
    await f.say({colourNow:'healthy',outputType:'t4',outputAmount:'same'});await page.check('[name=prob-skin]');await f.say({skinLook:'red',opening:'tight',belt:'none',third:'yes',gas:'no'});
    await page.click('button[value=fixed]');await until(async()=>(await f.now())[0].startsWith('Stoma 2 of 2'),3000,'on to the urostomy');
    eq([await f.said(),await f.ticks(),await page.isChecked('[name=ans-urineLook][value=blood]')],['✓ End Colostomy: fixed. Nothing was sent. Carry on with the Urostomy.',['– 1. End Colostomy — Patient’s left side','✓ 2. Urostomy — Patient’s right side'],true]);
    eq(await page.evaluate(()=>ConnectUI._state().S.episodes.filter(e=>e.patientId==='dp10').map(e=>[e.answers.stoma,!!e.fixed])),[['End Colostomy',true]],'only the one that was put right is recorded');
    // An empty part: said, opened, and nothing is saved until it is filled in or unticked.
    await f.tick('End Colostomy');await f.refused(/^End Colostomy: Tick what you have noticed\. If this stoma has no problem, untick it at the top\.$/);
    eq([(await f.now())[0].slice(0,12),await n(),await noHScroll(page)],['Stoma 1 of 2',1,true]);await f.tick('End Colostomy',false);await f.save();
    eq((await f.eps('dp10')).slice(1),[['Urostomy','right','draft','green','colour,output']],'the unticked one is not saved');
    // Urgent: it goes at once, whatever is still empty on the other one.
    await f.open('0000110D');await f.tick('Urostomy');await f.tick('End Colostomy');await page.check('[name=prob-bleeding]');await f.say({bleedAmount:'heavy'});await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-red');
    eq([(await f.eps('dp10')).slice(2),await f.said()],[[['Urostomy','right','escalated','red','bleeding']],'COM raised as RED — escalated. End Colostomy: no problem was ticked, so no ticket was made.'],'the urgent one alone');
    // A draft from before 24 Dec 2026 (“More than one, or not sure”): which one is asked, and the first one ticked keeps the ticket.
    const old=await page.evaluate(()=>{const {S}=ConnectUI._state(),u={id:'demo-chn',name:'Demo Charge Nurse (North)',role:'cc_charge',service:'North'};
      return ConnectCore.createEpisode(S,u,{form:2,patientId:'dp10',answers:{problems:'shape',stoma:'More than one, or not sure'},flags:{}},Date.now()).id;});
    await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+old+'"]');await page.click('[data-go2=refer]');await page.waitForSelector('[data-wait]');eq((await f.ticks()).map(x=>x[0]),['–','–'],'which one: asked');
    await f.tick('Urostomy');eq(await page.isChecked('[name=prob-shape]'),true,'its answers are there');await f.tick('End Colostomy');await f.part('End Colostomy');await page.check('[name=prob-bulge]');await f.save();
    eq(await page.evaluate(old=>{const l=ConnectUI._state().S.episodes.slice(-2);return [l[0].id===old,...l.map(e=>e.answers.stoma+' '+e.answers.problems)];},old),[true,'Urostomy shape','End Colostomy bulge'],'the old draft is the urostomy’s; the other has a ticket of its own');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect: nothing filled in about one patient, or one stoma, is ever kept for another — changing the patient asks first, then the form starts again',async()=>{
    const {page,ctx,errors}=await openConnect();await cxAs(page,'demo-sn1');const f=stomaForm(page),asks=[];let yes=false;page.on('dialog',d=>{asks.push(d.message());yes?d.accept():d.dismiss();});
    const png={name:'test.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC','base64')},who=()=>page.inputValue('[name=patientId]'),pick=id=>page.selectOption('[name=patientId]',id);
    const given=async()=>[await page.$$eval('.cx-refer [name^=ans-]:checked,.cx-refer [name^=prob-]:checked,.cx-refer [name^=flag-]:checked',l=>l.map(x=>x.name.replace(/^ans-/,'')+(/^ans-/.test(x.name)?'='+x.value:'')).filter(x=>!/^system=/.test(x)).join(' ')),await page.inputValue('[name=ans-describe]'),await page.locator('.cx-slot.is-filled').count()];
    await page.click('#cx-nav [data-go="refer"]');await page.waitForSelector('.cx-refer');
    await pick('dp1');await pick('dp3');await pick('dp1');eq([asks,await given()],[[],['','',0]],'nothing filled in yet: nothing asked');
    const words='Made-up words about Anna, with photograph',anna=['prob-skin opening=tight',words,1];
    await page.check('[name=prob-skin]');await f.say({opening:'tight'});await page.fill('[name=ans-describe]',words);await page.setInputFiles('[data-slot=nobag]',png);await page.waitForSelector('[data-slot-kind=nobag].is-filled');
    await pick('dp10');eq([asks.splice(0),await who(),await given()],[['Change the patient?\n\nWhat you filled in about Anna Demo will be cleared.'],'dp1',anna],'Cancel: still Anna, and nothing is lost');
    yes=true;await pick('dp10');eq([asks.splice(0).length,await who(),await f.ticks()],[1,'dp10',['– 1. End Colostomy — Patient’s left side','– 2. Urostomy — Patient’s right side']]);
    await f.tick('End Colostomy');eq(await given(),['','',0],'nothing about Anna on Nina’s form: no answers, words or photograph');
    await f.say({colourNow:'healthy',outputType:'t4',outputAmount:'same'});await page.check('[name=prob-leakage]');await f.save();
    eq(await page.evaluate(()=>{const e=ConnectUI._state().S.episodes.filter(x=>x.patientId==='dp10').pop();return [e.answers.problems,e.answers.opening||'',e.answers.describe||'',e.photos.length];}),['leakage','','',0],'nor on Nina’s ticket');
    // CommCare: “Change patient” asks the same, and the form of the next patient is empty.
    await cxAs(page,'demo-chn');await f.open('0000101D');await page.check('[name=prob-bleeding]');await page.fill('[name=ans-describe]',words);
    yes=false;await page.click('.cx-chosen [data-act=open-ticket]');eq([asks.splice(0).length,await given()],[1,['prob-bleeding',words,0]],'Cancel: the form is still there');
    yes=true;await page.click('.cx-chosen [data-act=open-ticket]');await page.waitForSelector('#cx-find-q');eq([asks.splice(0).length,await page.evaluate(()=>ConnectUI.unsaved())],[1,false],'cleared: nothing left to ask about');
    await f.open('0000102D');eq([asks,await given()],[[],['','',0]],'the next patient starts empty');
    // Typed in by hand with two types of stoma: when one is unticked, the other keeps its own answers.
    await page.click('.cx-chosen [data-act=open-ticket]');await page.fill('#cx-find-q','0000121D');await page.click('[data-act=add-patient]');await page.waitForSelector('.cx-np');
    await page.check('[name=np-stoma][value=colostomy]');await page.check('[name=np-stoma][value=urostomy]');
    await f.tick('Colostomy');await f.say({colourNow:'healthy',outputType:'t4'});await page.check('[name=prob-skin]');await f.tick('Urostomy');await f.part('Urostomy');await f.say({colourNow:'pale',urineLook:'cloudy'});
    await page.uncheck('[name=np-stoma][value=urostomy]');eq([await page.locator('.cx-many').count(),await given()],[0,['colourNow=healthy outputType=t4 prob-skin','',0]],'the colostomy’s own, not those of the urostomy');
    // A type that is only put right is still the same stoma.
    await page.uncheck('[name=np-stoma][value=colostomy]');assert(/Choose the type of stoma first\./.test(await page.textContent('[data-wait]')));await page.check('[name=np-stoma][value=ileostomy]');eq((await given())[0],'colourNow=healthy outputType=t4 prob-skin','an ileostomy after all: the answers stay');
    await page.fill('[name=np-firstName]','Newly');yes=false;await page.click('.cx-newpt [data-act=open-ticket]');eq([asks.splice(0),await page.inputValue('[name=np-firstName]')],[['Change the patient?\n\nWhat you filled in will be cleared.'],'Newly'],'searching for another number asks too');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect: a large picture above every choice — stoma colours with Dusky and Aubergine, the stool chart, the urine chart and the bag, on a computer and a phone',async()=>{
    for(const o of [{},{viewport:{width:390,height:844},mobile:true,touch:true}]){
      const {page,ctx,errors}=await openConnect(o),phone=!!o.viewport;await cxAs(page,'demo-chn');
      const open=async id=>{await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q',id);await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');};
      const chart=k=>page.evaluate(k=>{const l=[...document.querySelectorAll('[data-q='+k+'] .cx-choice')],box=x=>x.getBoundingClientRect();return {words:l.map(x=>[...x.querySelectorAll('span:not(.cx-pic),small')].map(y=>y.textContent).join(' — ')),
        pics:new Set(l.map(x=>x.querySelector('.cx-pic svg')?x.querySelector('.cx-pic').innerHTML:'')).size,above:l.every(x=>[...x.querySelectorAll('span:not(.cx-pic),small')].every(y=>box(x.querySelector('.cx-pic')).bottom<=box(y).top+1)),
        inside:l.every(x=>x.scrollWidth<=x.clientWidth+1),row:l.filter(x=>Math.abs(box(x).top-box(l[0]).top)<2).length,wide:Math.round(Math.min(...l.map(x=>box(x.querySelector('.cx-pic svg')).width))),part:Math.min(...l.map(x=>box(x.querySelector('.cx-pic svg')).width/box(x).width))};},k);
      const check=async(k,words,where,row,wide)=>{const c=await chart(k);eq(c.words,words,where);eq([c.pics,c.above,c.inside,c.row],[words.length,true,true,phone?row[1]:row[0]],where+': each with its own picture, above the words, so many in a row');assert(c.wide>=(phone?wide[1]:wide[0])&&c.part>.85,where+': large, as wide as its box: '+c.wide+', '+c.part);};
      await open('0000101D');
      await check('colourNow',['Healthy — Pink or red, and moist','Dusky','Aubergine — Or darker','Very pale','Another colour'],'stoma colours',[5,2],[170,130]);
      await check('opening',['Yes — A gap of 1 to 2 mm all round','No, too wide — More than 2 mm of skin shows','No, too tight — It touches or presses on the stoma'],'the cut hole',[3,1],[280,270]);
      assert(/#41133b/i.test(await page.innerHTML('label:has([value=black])')),'Aubergine is coloured aubergine');assert(!/\bblack\b/i.test(await page.textContent('.cx-refer')),'the word “black” is not on the form');
      for(const t of ['Purple or dusky','Dark red'])assert(!(await page.textContent('.cx-refer')).includes(t),'no longer offered: '+t);
      await check('outputType',['Type 1 — Small hard balls','Type 2 — Hard and lumpy','Type 3 — Firm, with cracks','Type 4 — Soft and smooth','Type 5 — Soft pieces','Type 6 — Loose, like porridge','Type 7 — Watery, like water','Only gas','Nothing'],'stool chart',[5,2],[170,130]);
      // The bag on file, and the two kinds when the part is opened: large, above the words.
      assert((await page.locator('.cx-appl-now svg').boundingBox()).width>=230,'the bag on file is a large drawing');await page.click('[data-act=appl-change]');
      const bags=await page.$$eval('.cx-bag',l=>l.map(x=>{const p=x.querySelector('.cx-bag-pic svg').getBoundingClientRect(),w=x.querySelector('b').getBoundingClientRect();return [Math.round(p.width),p.bottom<=w.top+1];}));
      assert(bags.length===2&&bags.every(([w,above])=>w>=(phone?120:290)&&above),'one-piece and two-piece: '+JSON.stringify(bags));await page.click('[data-act=appl-file]');
      // Aubergine is as urgent as it was under its old name, and the picture is chosen with the keyboard like any answer.
      await page.focus('[name=ans-colourNow][value=healthy]');await page.keyboard.press('ArrowRight');await page.keyboard.press('ArrowRight');
      eq([await page.isChecked('[name=ans-colourNow][value=black]'),await page.evaluate(()=>document.activeElement.value)],[true,'black'],'chosen with the arrow keys, and the cursor stays');
      assert(/Urgent:.*get urgent medical help now/.test(await page.textContent('[data-q=colourNow]'))&&/RED/.test(await page.textContent('.cx-send')),'urgent');
      if(SHOTS){await page.locator('[data-q=colourNow]').scrollIntoViewIfNeeded();await shot(page,'connect-colours'+(phone?'-phone':''));}
      await noHScroll(page).then(ok=>assert(ok,'no sideways scrolling'));
      await open('0000103D');
      await check('urineLook',['Clear','Pale yellow','Dark yellow','Orange or brown','Cloudy','With mucus (white threads)','Pink or red (blood)','Another colour','No urine'],'urine chart',[5,2],[170,130]);
      if(SHOTS){await page.locator('[data-q=urineLook]').scrollIntoViewIfNeeded();await shot(page,'connect-urine-chart'+(phone?'-phone':''));}
      eq(await page.locator('[data-q=gas]').count(),0,'a urostomy is not asked about gas');assert(await noHScroll(page),'no sideways scrolling');
      eq(errors,[]);await ctx.close();
    }
  });
  await test('Connect test scripts 25 and 26: an easy problem is put right without a ticket; when it is back, the ticket is sent',async()=>{
    const {page,ctx,errors}=await openConnect();
    const bell=()=>page.evaluate(()=>{const {S}=ConnectUI._state(),a=ConnectCore.attention(S,{id:'demo-sn1',name:'Demo Stoma Nurse A',role:'stoma_nurse'},Date.now());return [a.mine,a.waiting,a.monitoring,a.patientsToAct].map(x=>x.length);});
    const count=()=>page.evaluate(()=>ConnectUI._state().S.episodes.length),four=()=>page.textContent('.cx-first4');
    const open=async()=>{await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000102D');await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');};
    const say=async(k,v)=>page.check('[name=ans-'+k+'][value='+v+']');
    await cxAs(page,'demo-chn');const before=await bell(),n0=await count();await open();
    eq(await page.locator('[data-fix] *').count(),0,'nothing to say before the checks are answered');
    assert(/A stoma belt is on file for Joseph/.test(await page.textContent('[data-q=belt]')),'the belt on file is said');
    await say('colourNow','healthy');await page.check('[name=prob-skin]');await say('skinLook','red');await say('outputType','t6');await say('opening','wide');
    assert(/Do you think it is being cut too wide\? The skin that shows is wet with loose stool from the ileostomy, and that makes it red and sore\./.test(await page.textContent('[data-q=opening]')),'asked at once, beside the answer');
    await say('belt','no');assert(/Put the stoma belt on, and keep it on at all times, especially at bedtime/.test(await page.textContent('[data-q=belt]')),'the belt');
    await say('third','yes');eq(await page.locator('[data-q=third] .cx-tip4').count(),0,'nothing to say about what is right');
    eq(await page.locator('button[value=fixed]').count(),0,'not before all four are answered');await say('gas','no');
    eq([await page.locator('button[value=fixed]').count(),/The amount compared with usual/.test(await four())],[0,true],'nor before the assessment is complete: '+await four());await say('outputAmount','same');
    assert(/This looks easy to fix: the hole is cut too wide and the stoma belt is not on\./.test(await four()),'what is wrong, in words: '+await four());
    // A wrong answer put right takes its advice away; other problems are the Stoma Care Team’s.
    await say('belt','none');assert(/A stoma belt is on file for this patient\. Check that there is one at home/.test(await page.textContent('[data-q=belt]')),'no belt, although one is on file');
    await say('belt','no');await say('outputAmount','more');eq(await page.locator('button[value=fixed]').count(),0,'a change of output is not an easy problem');
    assert(/and send the ticket as well.*The output is more than usual/.test(await four()),'and the form says why: '+await four());await say('outputAmount','same');
    await say('colourNow','pale');assert(/need to know about: Colour change/.test(await four()),'nor a change of colour: '+await four());await say('colourNow','healthy');
    // A problem that already has an open ticket: add to that one.
    await page.check('[name=prob-leakage]');await page.uncheck('[name=prob-skin]');assert(/Put this right now \(the hole is cut too wide and the stoma belt is not on\)\..*COM-2026-000001/.test(await four())&&!/send the ticket as well/.test(await four()),'the open ticket is named: '+await four());
    await page.check('[name=prob-skin]');await page.uncheck('[name=prob-leakage]');
    if(SHOTS){await page.locator('.cx-first4').scrollIntoViewIfNeeded();await shot(page,'connect-check-first');}
    // Enter in a box never presses Fixed; the button does, with no description and no photograph.
    await page.focus('[name=ans-outputTimes]');await page.keyboard.press('Enter');await page.waitForTimeout(60);eq(await count(),n0,'Enter presses nothing');
    await page.click('button[value=fixed]');await page.waitForSelector('h1 .cx-st-done');
    const ref=await page.evaluate(()=>ConnectUI._state().S.episodes.slice(-1)[0].ref),t=await page.textContent('#cx-main');
    assert(/Fixed by CommCare\. The hole was cut too wide and the stoma belt was not on\. Nothing was sent to the Stoma Care Team\./.test(t),'the record: '+t.slice(0,400));
    eq([await count(),await bell()],[n0+1,before],'one record; nothing waits for the Stoma Care Team');assert(!/GREEN|AMBER|RED/.test(await page.textContent('#cx-main h1')),'no level: it is not a ticket');
    // The Stoma Care Team can read it under Closed, with what was wrong marked; nobody replies on it.
    await cxAs(page,'demo-sn1');assert(!(await page.textContent('.cx-today')).includes(ref),'not on Today');
    await page.click('#cx-nav [data-go="eps"]');for(const g of ['review','pending']){await page.click('[data-group='+g+']');assert(!(await page.textContent('#cx-main')).includes(ref),'not among the tickets to do: '+g);}
    await page.click('[data-group=closed]');await page.click('.cx-ep:has-text("'+ref+'")');
    eq(await page.$$eval('.cx-not-right',x=>x.map(y=>y.textContent.trim())),['⚠Not right: No, too wide — more than 2 mm of skin shows','⚠Not right: No — one is on file'],'what was not right, also for a screen reader');
    eq(await page.locator('[data-form=entry],[data-form=photo],[data-status]').count(),0,'read only');
    // Back within two weeks: the same answers send the ticket this time.
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-group=closed]');await page.click('.cx-ep:has-text("'+ref+'")');
    await page.click('[data-act=open-for]');await page.waitForSelector('.cx-found-card');eq(await page.inputValue('#cx-find-q'),'0000102D','＋ Open a ticket, from the record');await page.click('[data-act=open-yes]');
    await page.check('[name=prob-skin]');for(const [k,v] of [['colourNow','healthy'],['skinLook','red'],['outputType','t6'],['outputAmount','same'],['opening','wide'],['belt','no'],['third','yes'],['gas','no']])await say(k,v);
    eq(await page.locator('button[value=fixed]').count(),0,'Fixed is not offered twice');
    assert(new RegExp('and send the ticket as well\\..*It was put right on .*'+ref+'.*and it is back').test(await four()),'why: '+await four());
    await page.click('[data-fix] .cx-link');await page.waitForSelector('h1:has-text("'+ref+'")');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect test script 27: the appliance and the stoma belt on file are on the form; the nurse changes it to what they found, and the ticket shows both',async()=>{
    const {page,ctx,errors}=await openConnect();
    const part=()=>page.textContent('.cx-appl'),now=()=>page.textContent('.cx-appl-now'),ticks=()=>page.$$eval('[name=appl-on]',x=>x.map(y=>(y.checked?'✓ ':'– ')+y.value)),
      kind=()=>page.evaluate(()=>{const x=document.querySelector('[name=ans-system]:checked');return [x&&x.value,[...document.querySelectorAll('.cx-slot')].map(y=>y.dataset.slotKind).join('+')];}),at=()=>page.evaluate(()=>document.activeElement.name||document.activeElement.dataset.act||''),
      open=async id=>{await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q',id);await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer');};
    const two='Demo 2-piece drainable, convex',seal='Demo seal ring';
    // The Stoma Care Team’s form: it waits for the patient, then says the bag, the accessories and the belt on file.
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="refer"]');await page.waitForSelector('.cx-refer');
    assert(/Choose the patient first\. These open here:.*Appliance/.test(await page.textContent('[data-wait]')),'no patient yet');eq(await page.locator('.cx-appl').count(),0,'nothing to fill in yet');
    await page.selectOption('[name=patientId]','dp2');eq((await now()).replace(/\s+/g,' ').trim(),'Bag'+two+' · two-pieceAccessories'+seal+'Stoma beltYes, on file','what is on file for Joseph');
    assert(/A stoma belt is on file for Joseph\./.test(await page.textContent('[data-q=belt]')),'and beside the belt question');
    await page.click('[data-act=appl-change]');await page.selectOption('[name=appl-add]','Powder');
    page.once('dialog',d=>d.accept());await page.selectOption('[name=patientId]','dp1');assert(/Demo 1-piece closed, flat · one-piece/.test(await now())&&/Stoma belt\s*None on file/.test(await now())&&!/Powder/.test(await part()),'another patient starts from their own file');
    assert(/No stoma belt is on file for Anna\./.test(await page.textContent('[data-q=belt]')),'no belt: said too');
    // CommCare: Change opens the list. A one-piece bag takes the place of the two-piece, and the photograph asked for follows.
    await cxAs(page,'demo-chn');await open('0000102D');eq((await kind())[1],'nobag+flange');
    await page.click('[data-act=appl-change]');eq([await ticks(),await at(),(await kind())[0]],[['✓ '+two,'✓ '+seal],'appl-on','two'],'opened: everything on file is ticked');
    eq(await page.$$eval('[name=appl-add] optgroup',x=>x.map(y=>y.label)),['One-piece bags','Two-piece: the flange (the part on the skin)','Two-piece: the bag','Accessories','Dressings'],'the clinic’s own list');
    await page.selectOption('[name=appl-add]','Salts NDS13');eq([await ticks(),await kind()],[['– '+two,'✓ '+seal,'✓ Salts NDS13'],['one','nobag+window']],'what the nurse found');
    assert(/One-piece · found now/.test(await part())&&/Two-piece · on file/.test(await part()),'what is on file and what was found are told apart');
    // A name that is not on the list is typed. Enter adds it and saves nothing.
    const n=()=>page.evaluate(()=>ConnectUI._state().S.episodes.length),n0=await n();
    await page.selectOption('[name=appl-add]','other');eq(await at(),'appl-other','the cursor goes to the new box');await page.keyboard.type('Some <other> bag; small');await page.keyboard.press('Enter');
    eq([await ticks(),await n()],[['– '+two,'✓ '+seal,'✓ Salts NDS13','✓ Some <other> bag, small'],n0],'typed in');
    // The drawing says otherwise: the bag that does not fit it is not on.
    await page.check('[name=ans-system][value=two]');eq([await ticks(),await kind()],[['– '+two,'✓ '+seal,'✓ Some <other> bag, small'],['two','nobag+flange']],'the nurse chooses the drawing');
    await page.click('[name=appl-on][value="Some <other> bag, small"]');eq([await ticks(),await at()],[['– '+two,'✓ '+seal],'appl-add'],'unticked: gone, unless it is on file');
    await page.click('[data-act=appl-file]');eq([await page.locator('[name=appl-on]').count(),await at(),(await kind())[1]],[0,'appl-change','nobag+flange'],'back to what is on file');
    // Found and saved: the ticket shows both, marked; the patient’s own list stays as it was.
    await page.click('[data-act=appl-change]');await page.selectOption('[name=appl-add]','Salts NDS13');await page.check('[name=prob-other]');await page.check('[name=ans-colourNow][value=healthy]');
    if(SHOTS){await page.locator('.cx-appl').scrollIntoViewIfNeeded();await shot(page,'connect-appliance');}
    const was=await page.evaluate(()=>JSON.stringify(ConnectUI._state().S.patients.find(p=>p.id==='dp2').appliances));
    await page.click('button[value=save]');await page.waitForSelector('.cx-form-card');
    const rows=()=>page.$$eval('.cx-form-card .cx-facts>div',l=>l.map(x=>[x.querySelector('dt').textContent,x.querySelector('dd').textContent.trim()]).filter(x=>/^Appliance/.test(x[0])));
    eq(await rows(),[['Appliance that is on','⚠Not as on file: Salts NDS13 + '+seal],['Appliance on file',two+' + '+seal]],'the ticket: what is on, and what is on file');
    eq(await page.evaluate(()=>JSON.stringify(ConnectUI._state().S.patients.find(p=>p.id==='dp2').appliances)),was,'nothing is changed on the patient');
    const ref=await page.evaluate(()=>ConnectUI._state().S.episodes.slice(-1)[0].id);
    await page.click('[data-go2=refer]');await page.waitForSelector('.cx-refer');eq([await ticks(),(await kind())[0]],[['– '+two,'✓ '+seal,'✓ Salts NDS13'],'one'],'the draft opens with what the nurse found');
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="eps"]');await page.click('[data-ep="'+ref+'"]');await page.waitForSelector('.cx-form-card');eq((await rows()).length,2,'the Stoma Care Team see both');
    // Two stomas: the appliance of the one that has the problem, also in a browser that kept its demo from before this was told apart.
    // A file that cannot be read is not “none on file”.
    await page.evaluate(()=>{const k=Object.keys(localStorage).find(x=>x.startsWith('scc-proto')),v=JSON.parse(localStorage.getItem(k));v.state.patients.find(p=>p.id==='dp10').appliances.forEach(a=>{delete a.i;});localStorage.setItem(k,JSON.stringify(v));});
    await page.reload();await page.waitForSelector('#cx-app:not([hidden]) .cx-today');eq(await page.evaluate(id=>ConnectUI._state().S.episodes.some(e=>e.id===id),ref),true,'the demo’s own tickets are still there');
    await cxAs(page,'demo-chn');await open('0000110D');assert(/Tick the stoma that has a problem first\./.test(await page.textContent('[data-wait]')),'which stoma first');
    await page.check('[name=which][value=Urostomy]');assert(/Demo 1-piece urostomy/.test(await now())&&!/closed, flat/.test(await now()),'of the urostomy');
    await page.click('[data-act=appl-change]');await page.selectOption('[name=appl-add]','Hollister 29500');await page.check('[name=which][value="End Colostomy"]');await page.click('[data-act=part][data-stoma="End Colostomy"]');assert(/closed, flat/.test(await now())&&!/Hollister/.test(await now()),'of the colostomy, from its own file');
    await page.click('[data-act=part][data-stoma=Urostomy]');assert((await ticks()).includes('✓ Hollister 29500'),'what was found on the urostomy is still there');
    await page.evaluate(()=>{const p=ConnectUI._state().S.patients.find(x=>x.id==='dp4');p.service='North';p.referral={status:'published',issuedAt:Date.now(),ackAt:Date.now()};p.appliances=[];p.onFileError=true;});
    await open('0000104D');assert(/What is on file for Paul could not be read just now\./.test(await part())&&!/None on file|none on file/.test(await page.textContent('.cx-refer'))&&!/belt is on file/.test(await page.textContent('[data-q=belt]')),'not read: nothing is claimed: '+await part());
    eq(await page.locator('.cx-bag').count(),2,'the kind of bag is asked');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect: the checks for a patient typed in by hand, and in the Stoma Care Team’s own form',async()=>{
    const {page,ctx,errors}=await openConnect();const n=()=>page.evaluate(()=>{const {S}=ConnectUI._state();return [S.patients.length,S.episodes.length,S.audit.length];});
    const answer=async()=>{await page.check('[name=prob-leakage]');for(const [k,v] of [['colourNow','healthy'],['outputType','t5'],['outputAmount','same'],['opening','right'],['belt','none'],['third','no'],['gas','no']])await page.check('[name=ans-'+k+'][value='+v+']');};
    // Not on the list: the advice is the same; when it is fixed there is nothing to send, and nothing is kept.
    await cxAs(page,'demo-chn');const before=await n();await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000120D');await page.waitForSelector('.cx-notfound');await page.click('[data-act=add-patient]');await page.waitForSelector('.cx-np');
    await page.check('[name=np-stoma][value=ileostomy]');await answer();
    assert(/Empty the bag when it is 1\/3 full/.test(await page.textContent('[data-q=third]'))&&/This looks easy to fix: /.test(await page.textContent('[data-fix]')),'the same advice');
    await page.click('button[value=fixed]');await page.waitForSelector('.cx-home');
    assert(/Nothing was sent, and nothing was saved/.test(await page.textContent('#cx-status')),'said so');eq(await n(),before,'nothing kept');
    // The Stoma Care Team’s ＋ New referral has the same checks, but putting it right is CommCare’s to say.
    await cxAs(page,'demo-sn1');await page.click('#cx-nav [data-go="refer"]');await page.waitForSelector('.cx-refer');
    await page.selectOption('[name=patientId]','dp6');await answer();
    assert(/CommCare can put it right themselves, without a ticket/.test(await page.textContent('[data-fix]')),'said to the team');eq(await page.locator('button[value=fixed]').count(),0,'no button');
    eq(errors,[]);await ctx.close();
  });
  await test('Connect: "When was it noticed?" typed by hand stays whole',async()=>{
    const {page,ctx,errors,typeDate,focused,notes}=await typingPage();
    await page.goto(CONNECT);await page.waitForSelector('#cx-app:not([hidden]) .cx-today');await cxAs(page,'demo-chn');await page.waitForSelector('.cx-home');
    await page.click('.cx-home [data-act=open-ticket]');await page.fill('#cx-find-q','0000102D');await page.waitForSelector('.cx-found-card');await page.click('[data-act=open-yes]');await page.waitForSelector('.cx-refer .cx-chosen');
    const N='[name=ans-noticed]',day=addDay(TODAY,-1);
    await typeDate(page,N,day);await page.waitForTimeout(900);eq([await page.inputValue(N),await focused(page)],[day,'ans-noticed'],'whole, and still in the field');
    await typeDate(page,N,day,{year:3});await page.keyboard.press('Tab');await page.keyboard.press('Tab');await page.evaluate(()=>document.activeElement.blur());
    eq([await page.inputValue(N),await notes(page)],[day,['The date typed was not complete, so it was not changed.']],'an unfinished year is not kept');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Connect: a patient not on CommCare’s list is added by hand — the same form with five needed details on top',async()=>{
    const {page,ctx,errors}=await openConnect();
    const n=()=>page.evaluate(()=>{const {S}=ConnectUI._state();return [S.patients.length,S.episodes.length];}),at=()=>page.evaluate(()=>{const a=document.activeElement;return (a.name||a.id||a.tagName)+(/^(radio|checkbox)$/.test(a.type)?'='+a.value:'');});
    const start=async idc=>{await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q',idc);await page.waitForSelector('.cx-notfound');await page.click('[data-act=add-patient]');await page.waitForSelector('.cx-np');};
    await cxAs(page,'demo-chn');const before=await n();
    // From the search: the number is already filled in and the cursor is on the name.
    await start(' 0000 120d ');
    eq([await page.inputValue('[name=np-idCard]'),await at()],['0000120D','np-firstName'],'number filled in, cursor on the name');
    eq(await page.$$eval('.cx-np .cx-q>span,.cx-np-stoma legend',x=>x.map(y=>y.textContent)),['ID card number','Name','Surname','Address','Type of stoma tick each one the patient has'],'the five details');
    eq(await page.$$eval('.cx-np-stoma b',x=>x.map(y=>y.textContent)),['Colostomy','Ileostomy','Urostomy','Not sure'],'types of stoma');
    const parts=()=>page.$$eval('.cx-refer>.cx-card>h2>span:last-child',x=>x.map(y=>y.textContent));eq([await parts(),await page.locator('[data-wait] li').count()],[['Patient’s details'],8],'the rest opens once the type of stoma is chosen');
    // Every one is needed, said beside it; nothing is saved meanwhile.
    await page.click('button[value=save]');await page.waitForSelector('#np-err-firstName:not([hidden])');
    eq(await page.$$eval('.cx-np-err:not([hidden])',x=>x.map(y=>y.id.slice(7))),['firstName','surname','address','stoma'],'each missing detail has its message');
    eq([await at(),await page.getAttribute('[name=np-firstName]','aria-invalid')],['np-firstName','true'],'the cursor goes to the first one');
    eq(await n(),before,'nothing saved');
    // Enter goes on to the next detail and never saves; a corrected detail loses its message.
    await page.keyboard.type('Newly');assert(await page.locator('#np-err-firstName').isHidden(),'the message goes as it is put right');
    await page.keyboard.press('Enter');eq(await at(),'np-surname');await page.keyboard.type('Invented');await page.keyboard.press('Enter');eq(await at(),'np-address');
    await page.keyboard.type('1, Demo Street, Testville');await page.keyboard.press('Enter');eq(await at(),'np-stoma=colostomy');
    await page.check('[name=np-stoma][value=unsure]');eq(await at(),'np-stoma=unsure','the cursor stays where it was');
    eq(await parts(),['Patient’s details','Appliance','Stoma assessment','Stoma output','What else has been noticed?','Check these first','Description of problem','Photographs','Anything else?'],'the same form underneath');
    assert(/nothing is on file/.test(await page.textContent('.cx-appl'))&&!/belt/i.test(await page.textContent('.cx-appl')),'nothing is claimed about their bag or belt');
    assert(!/Patient:/.test(await page.textContent('.cx-missing')),'the list of what is missing keeps up');await page.check('[name=prob-other]');
    for(const f of ['[name=np-address]','[name=np-stoma][value=unsure]','[name=ans-outputTimes]']){await page.focus(f);await page.keyboard.press('Enter');}
    await page.waitForTimeout(60);eq([await n(),await page.locator('.cx-np').count()],[before,1],'all five filled in: Enter still saves nothing');
    // A number already on the list is said while typing, refused, and leads to that patient.
    await page.fill('[name=np-idCard]','0000102d');assert(/already on your list: Joseph Sample/.test(await page.textContent('[data-np-note]')),'already on the list');
    await page.check('[name=prob-skin]');eq(await page.inputValue('[name=np-surname]'),'Invented','what was typed stays when the form changes');
    await page.click('button[value=save]');await page.waitForSelector('#np-err-idCard:not([hidden])');eq(await n(),before,'not added twice');
    await page.fill('[name=np-idCard]','0000108D');assert(/deceased\. No ticket can be opened/.test(await page.textContent('[data-np-note]')),'a deceased patient');
    await page.fill('[name=np-idCard]','0000120D');assert(await page.locator('[data-np-note]').isHidden(),'nothing to say about a new number');
    await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-grey');
    eq(await n(),before.map(x=>x+1),'one patient and one ticket');
    const form=await page.textContent('.cx-form-card, .cx-col-main');for(const t of ['as CommCare typed them','0000120D','Newly','Invented','1, Demo Street, Testville','Not sure'])assert(form.includes(t),'the ticket shows '+t);
    // Still a draft: the details can be corrected; the Stoma Care Team are not asked yet.
    await page.click('[data-go2=refer]');await page.waitForSelector('.cx-np');eq(await page.inputValue('[name=np-surname]'),'Invented');
    await page.fill('[name=np-surname]','Invented-Smith');await page.uncheck('[name=np-stoma][value=unsure]');await page.check('[name=np-stoma][value=urostomy]');await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-grey');
    await page.click('#cx-nav [data-go="pts"]');await page.click('#cx-main [data-pt]:has-text("Invented-Smith")');
    let pt=await page.textContent('#cx-main');assert(/not been sent yet/.test(pt)&&/Urostomy/.test(pt)&&!/Care plan|Independence|Discharge letter|Stop the service/.test(pt),'the patient’s page: only what is known: '+pt.slice(0,300));
    await cxAs(page,'demo-sn1');assert(!/New patient to check/.test(await page.textContent('.cx-today')),'a draft is not for the team to check yet');
    // A second ticket for the same patient starts from the ID card like for anybody.
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000120D');await page.waitForSelector('.cx-found-card');
    const card=await page.textContent('.cx-found-card');assert(/Newly Invented-Smith/.test(card)&&/being checked by the Stoma Care Team/.test(card)&&!/Born/.test(card),'found, with who added them: '+card);
    // CommCare South: nobody has told them, and the number is as unknown as any other.
    await cxRole(page,'demo-chs');assert(!/Invented/.test(await page.textContent('#cx-app')),'another service sees nothing');
    // The demo keeps a made-up number; any other stays in this tab only.
    await cxAs(page,'demo-chn');await start('7654321X');assert(/Demo: use made-up details/.test(await page.textContent('.cx-newpt')),'says so');
    await page.fill('[name=np-firstName]','Tabonly');await page.fill('[name=np-surname]','Person');await page.fill('[name=np-address]','3, Demo Street, Testville');await page.check('[name=np-stoma][value=colostomy]');await page.check('[name=prob-bleeding]');await page.check('[name=ans-bleedAmount][value=heavy]');
    await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-red');
    const ls=await page.evaluate(()=>Object.keys(localStorage).map(k=>localStorage.getItem(k)).join('\n'));
    assert(/Invented-Smith/.test(ls)&&!/Tabonly|7654321X|3, Demo Street/.test(ls),'only the demo’s own number is kept');
    assert(/in this tab only and is not saved/.test(await page.textContent('#cx-banner')),'the banner says so');
    await cxAs(page,'demo-sn1');await page.click('.cx-today [data-ep]:has-text("Tabonly")');await page.click('[data-act=np-link]');
    await page.fill('#cx-dialog [name=idc]','0000103D');await page.click('[data-cand-find]');await page.click('#cx-dialog button[value=ok]');await page.waitForSelector('.cx-newpt',{state:'detached'});
    const ls2=await page.evaluate(()=>Object.keys(localStorage).map(k=>localStorage.getItem(k)).join('\n'));
    assert(!/Tabonly|7654321X|3, Demo Street/.test(ls2),'nor once the ticket is linked to a patient the demo keeps');
    // Nor when the Stoma Care Team put a demo number on it: the name could still be somebody real.
    await cxAs(page,'demo-chn');await start('7654322X');await page.fill('[name=np-firstName]','Tabtwo');await page.fill('[name=np-surname]','Person');await page.fill('[name=np-address]','3, Demo Street, Testville');await page.check('[name=np-stoma][value=colostomy]');await page.check('[name=prob-bleeding]');await page.check('[name=ans-bleedAmount][value=heavy]');
    await page.click('button[value=save]');await page.waitForSelector('h1 .cx-st-red');await cxAs(page,'demo-sn1');await page.click('.cx-today [data-ep]:has-text("Tabtwo")');await page.click('[data-act=np-new]');
    await page.fill('#cx-dialog [name=np-idCard]','0000126D');await page.click('#cx-dialog button[value=ok]');await page.waitForSelector('.cx-newpt',{state:'detached'});
    assert(!/Tabtwo|7654322X|0000126D/.test(await page.evaluate(()=>Object.keys(localStorage).map(k=>localStorage.getItem(k)).join('\n'))),'nor when the number is corrected to a demo one');
    await page.reload();await page.waitForSelector('#cx-app:not([hidden]) .cx-today');
    eq(await page.evaluate(()=>ConnectUI._state().S.patients.filter(p=>p.added).map(p=>p.surname)),['Invented-Smith'],'after a reload');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Connect: the Stoma Care Team check who a patient added by CommCare is — link or add to the register, on a computer and a phone',async()=>{
    const axePath=require.resolve('axe-core/axe.min.js');
    const add=(page,np,flag)=>page.evaluate(([np,flag])=>{const {S}=ConnectUI._state();const u={id:'demo-chn',name:'Demo Charge Nurse (North)',role:'cc_charge',service:'North'};
      const e=ConnectCore.createEpisode(S,u,{form:2,newPatient:np,answers:{problems:'other'},flags:flag?{deterioration:true}:{}},Date.now());return [e.id,e.patientId];},[np,flag]);
    for(const o of [{},{viewport:{width:390,height:844}}]){
      const {page,ctx,errors}=await openConnect(o),phone=!!o.viewport;
      const scan=async label=>{for(const scheme of phone?['light']:['light','dark']){await page.emulateMedia({colorScheme:scheme});await page.addScriptTag({path:axePath});
        eq(await page.evaluate(async()=>(await axe.run(document,{resultTypes:['violations']})).violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>v.id+' '+v.nodes.slice(0,2).map(x=>x.target.join(' ')).join(' | '))),[],label+' '+scheme);}await page.emulateMedia({colorScheme:'light'});};
      const fits=async label=>{await noHScroll(page,label);if(await page.locator('#cx-dialog[open]').count())eq(await page.evaluate(()=>{const b=document.querySelector('.cx-dlg-body');return b.scrollWidth<=b.clientWidth;}),true,label+': the window fits');};
      // The form itself.
      await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="open"]');await page.fill('#cx-find-q','0000120D');await page.click('[data-act=add-patient]');await page.waitForSelector('.cx-np');
      await page.click('button[value=save]');await page.waitForSelector('#np-err-address:not([hidden])');await fits('the form');await scan('the form with its messages');
      await cxAs(page,'demo-sn1');
      // Same name, another number: said as such; the number box finds anybody else and Enter there never links.
      const [e1]=await add(page,{idCard:'0000124D',firstName:'example',surname:'PAUL',address:'4, Demo Street',stoma:'colostomy'},true);
      await page.click('#cx-nav [data-go="eps"]');assert(/New patient to check/.test(await page.textContent('[data-ep="'+e1+'"]')),'tag in the ticket list');await page.click('[data-ep="'+e1+'"]');
      assert(/not on the register, but the same name is: Paul Example 0000104D/.test(await page.textContent('.cx-newpt')),'the same name, another number');
      await fits('the ticket');await scan('the ticket');
      await page.click('[data-act=np-link]');await fits('link');await scan('link');
      let d=await page.textContent('#cx-dialog');assert(/Different from what CommCare typed: the ID card number, the type of stoma/.test(d)&&/With CommCare South now: linking moves the patient to CommCare North, and South no longer see them\./.test(d),'what differs, and what linking does: '+d);
      await page.fill('#cx-dialog [name=idc]','0000199D');await page.press('#cx-dialog [name=idc]','Enter');assert(/Nobody on the register has that ID card number/.test(await page.textContent('[data-cand-none]')),'not found is said');
      await page.fill('#cx-dialog [name=idc]','101d');await page.press('#cx-dialog [name=idc]','Enter');
      eq([await page.locator('#cx-dialog[open]').count(),await page.evaluate(()=>document.activeElement.value)],[1,'dp1'],'found by number and chosen, nothing linked yet');
      await page.fill('#cx-dialog [name=idc]','0000108D');await page.click('[data-cand-find]');assert(await page.isDisabled('#cx-dialog [name=to][value=dp8]'),'a deceased patient cannot be chosen');
      await page.check('#cx-dialog [name=to][value=dp1]');await page.click('#cx-dialog button[value=ok]');await page.waitForSelector('.cx-newpt',{state:'detached'});
      assert(/Anna Demo/.test(await page.textContent('.cx-sub'))&&/Patient checked/.test(await page.textContent('.cx-timeline'))&&/PAUL/.test(await page.textContent('.cx-col-main')),'on Anna’s record, with what was typed');
      // Nobody on the register: added, with a detail corrected; from the patient’s page.
      const [,p2]=await add(page,{idCard:'0000125D',firstName:'Newly',surname:'Invnted',address:'5, Demo Street',stoma:'unsure'},true);
      await page.click('#cx-nav [data-go="pts"]');await page.click('[data-pt="'+p2+'"]');
      assert(/Nobody on the register has this ID card or this name/.test(await page.textContent('.cx-newpt')),'nobody known');await fits('the patient’s page');await scan('the patient’s page');
      await page.click('[data-act=np-new]');await fits('add to the register');await scan('add to the register');
      await page.fill('#cx-dialog [name=np-surname]','');await page.click('#cx-dialog button[value=ok]');assert(/Type the patient’s surname/.test(await page.textContent('#cx-dialog #np-err-surname')),'needed here too');
      await page.fill('#cx-dialog [name=np-surname]','Invented');await page.check('#cx-dialog [name=np-stoma][value=ileostomy]');
      await page.fill('#cx-dialog [name=np-idCard]','0000104D');await page.click('#cx-dialog button[value=ok]');assert(/already on the register: Paul Example/.test(await page.textContent('#cx-dialog .cx-err')),'a number on the register is not added again');
      await page.fill('#cx-dialog [name=np-idCard]','0000125D');await page.click('#cx-dialog button[value=ok]');await page.waitForSelector('.cx-newpt',{state:'detached'});
      const pg=await page.textContent('#cx-main');assert(/Newly Invented/.test(pg)&&/Ileostomy/.test(pg)&&/added this patient themselves today at/.test(pg)&&/Care plan/.test(pg),'now a patient like any other');
      eq(errors,[],'page errors');await ctx.close();
    }
  });

  /* ===== Complications (2027): asked about where they are written, kept on the patient's profile (assets/complication-flow.js) ===== */
  const CF=require(path.join(ROOT,'assets/complication-flow.js')),cfDay=n=>CF.day(addDay(TODAY,n));
  // Made-up patients. cf1: one stoma, a visit today, two open complications and a resolved one. cf2: on the ward with two stomas, and an older complication whose stoma was not recorded.
  const cfPeopleOn=today=>db=>{
    const d=n=>addDay(today,n),ev=(id,n,trend,source,by)=>({id,date:d(n),trend,note:'',by:by||'Test Nurse One',source});
    db.patients.push({id:'cf1',first_name:'Test',surname:'Flow',id_card:'7100001T',sex:'Female',date_of_birth:'1958-04-02',phone_number:'2100 0001',stoma_type:'Loop Ileostomy',stoma_location:'RIF',surgery_date:d(-24),discharge_date:d(-14),
        procedure_performed:'Test anterior resection',consultant:'Mr Test A',followup_status:'active',followup_owner:'Lorraine',created_at:d(-24)+'T10:00:00Z',complications:JSON.stringify([
          {id:'k1',text:'Mucocutaneous separation',stoma:'initial',stoma_uid:'base',date:d(-20),status:'open',source:'Encounter',by:'Test Nurse One',events:[ev('v1',-20,'noted','Encounter')]},
          {id:'k2',text:'Skin redness',stoma:'initial',stoma_uid:'base',date:d(-7),status:'open',source:'Appointment',by:'Test Nurse Two',events:[ev('v3',-7,'noted','Appointment','Test Nurse Two')]},
          {id:'k3',text:'High output',stoma:'initial',stoma_uid:'base',date:d(-19),status:'resolved',resolved_date:d(-15),source:'Encounter',by:'Test Nurse One',events:[ev('v4',-19,'noted','Encounter'),ev('v5',-15,'resolved','Encounter')]}])},
      {id:'cf2',first_name:'Test',surname:'Twostomas',id_card:'7100002T',sex:'Male',date_of_birth:'1949-09-12',stoma_type:'End Ileostomy',stoma_location:'RIF',surgery_date:d(-6),is_inpatient:true,inpatient_ward:'SW4',inpatient_bed:'9',inpatient_since:d(-6),
        extra_stomas:JSON.stringify([{uid:'x2',type:'Mucus Fistula',location:'LIF',formed_date:d(-6)}]),procedure_performed:'Test colectomy',consultant:'Ms Test B',followup_status:'active',created_at:d(-6)+'T10:00:00Z',
        complications:JSON.stringify([{id:'k4',text:'Bleeding',stoma:'',date:d(-3),status:'open',source:'Appointment',by:'Test Nurse Two',events:[ev('v6',-3,'noted','Appointment','Test Nurse Two')]}])});
    db.appointments.push({id:'cfa',patient_id:'cf1',appt_date:today,appt_slot:'08:30',assigned_to:'s1',status:'booked'});
    const ap=(uid,type)=>JSON.stringify([{stoma_uid:uid,stoma_type:type,appliances:['Stomahesive Flange 57mm','Drainable Bag 57mm'],accessories:[],changed_on:d(-5),ward:'SW4',bed:'9'}]);
    db.clinical_records.push({id:'cfr1',patient_id:'cf1',kind:'episode',title:'Inpatient visit',detail:'Ward SW4, Bed 3',status:'Discharged',record_date:d(-24),discharge_date:d(-14),is_current:false,appliances:ap('base','Loop Ileostomy')},
      {id:'cfr2',patient_id:'cf2',kind:'episode',title:'Inpatient visit',detail:'Ward SW4, Bed 9',status:'Admitted',record_date:d(-6),is_current:true,appliances:ap('base','End Ileostomy')});
    db.complication_types.push(...['Skin redness','Prolapse','Bleeding'].map((name,i)=>({name,scope:'all',display_order:(i+1)*10,active:true})));
  };
  const cfPeople=cfPeopleOn(TODAY);
  const cfLines=(f,sel)=>f.$$eval(sel,x=>x.filter(h=>!h.hidden).map(h=>h.innerText.replace(/\s+/g,' ').trim()).filter(Boolean).join(' / '));
  const cfSay=async(f,sel,want,msg)=>{let got;await until(async()=>(got=await cfLines(f,sel))===want,5000).catch(()=>eq(got,want,msg));};
  const cfList=(f,id)=>f.evaluate(id=>{const v=window.__DB.patients.find(x=>x.id===id).complications;return (typeof v==='string'?JSON.parse(v):v).map(c=>[c.text,c.stoma_uid,c.status,c.source].join('|'));},id);
  const cfTap=(f,box,kind,more)=>f.locator(box+' [data-cf="'+kind+'"]'+(more||'')).first().click();
  // In Help: the page about it, its card under Automations, and the footer note is at most two sentences.
  const cfHelp=()=>{window.cfHelp=()=>{const all=manualAllPages().map(x=>x.pg);return [all.some(p=>p.id==='complications-2027'),all.some(p=>p.html.includes('Complications asked about as you write')),MANUAL_META.updated.split(/[.?!]”?\s+(?=[A-Z])/).length<=2];};};
  const cfErrors=errors=>eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
  await test('Complications: a word written in a Seen visit is asked about; the answer is saved with the visit and nothing is asked twice',async()=>{
    const {page,ctx,errors}=await newPage({tweak:cfPeople,at:TODAY+'T08:00:00Z'});const asked=[];page.on('dialog',d=>{asked.push(d.message());d.dismiss();});
    await ctx.addInitScript(cfHelp);await openWs(page);const f=await innerReady(page);await menuPage(page,'appointments');await innerShown(page,'appointments');
    eq(await f.evaluate(()=>cfHelp()),[true,true,true],'Help says how it works');
    const visit=async()=>{await f.evaluate(()=>openOutcomeFollowupModal('cfa','attended'));await f.waitForSelector('.vsr-rich',{state:'attached',timeout:15000});await f.evaluate(()=>esGoStep(2));await f.waitForSelector('.vsr-rich',{state:'visible'});};
    await visit();
    const sep='Mucocutaneous separation is on the patient’s profile since '+cfDay(-20)+' Resolved',later='when you save the visit';
    await cfSay(f,'.vsr-cf',sep+' Skin redness is on the patient’s profile since '+cfDay(-7)+' Resolved','what is on the profile now');
    // An answer by itself counts as something not saved.
    await cfTap(f,'.vsr-cf','resolve','[data-cf-id="k2"]');await menuPage(page,'handover');await until(()=>asked.length===1,4000,'asked before leaving');eq(asked,[ASKS],'an answer is not lost by leaving');
    await f.locator('.vsr-rich').first().click();await page.keyboard.type('Small bleeding around the stoma. No prolapse. granuloma at 3 o clock',{delay:3});
    const red='✓ Skin redness resolved '+later+' Undo';
    await cfSay(f,'.vsr-cf','Bleeding — is this a complication? Yes No Granuloma — is this a complication? Yes No '+sep+' '+red,'one question for each word; “No prolapse” is not asked');
    await shot(page,'complications-visit');
    await cfTap(f,'.vsr-cf','yes','[data-cf-word="Bleeding"]');await cfTap(f,'.vsr-cf','no','[data-cf-word="Granuloma"]');
    await cfSay(f,'.vsr-cf','✓ Bleeding will show on the patient’s profile '+later+' Undo '+sep+' '+red+' Not a complication: Granuloma Change','the answers');
    // A word written last is asked about once more on the review, before saving.
    await f.locator('.vsr-rich').first().click();await page.keyboard.press('Control+End');await page.keyboard.type('. Retraction seen',{delay:3});
    await f.evaluate(()=>{esResume={apptId:'cfa',app:'unchanged',rows:[{uid:'base',label:'Loop Ileostomy',appliances:['Test bag'],accessories:['None'],kept:true}]};const m=document.getElementById('of-app-review');if(m){m.value='unchanged';m.checked=true;}esGoStep(5);});
    await cfSay(f,'#es-cf-ask .cf-lines','Retraction — is this a complication? Yes No','what nobody answered yet');
    await cfTap(f,'#es-cf-ask','yes');await until(()=>f.evaluate(()=>/Retraction:\s*new, on the patient’s profile/.test(document.getElementById('es-cf-card').innerText)),3000,'and what will be saved');
    eq((await cfList(f,'cf1')).length,3,'nothing is on the profile before the visit is saved');
    await f.evaluate(()=>saveOutcomeFollowup('cfa','cf1'));await until(async()=>(await cfList(f,'cf1')).length===5,8000,'saved');
    eq(await cfList(f,'cf1'),['Mucocutaneous separation|base|open|Encounter','Skin redness|base|resolved|Appointment','High output|base|resolved|Encounter','Bleeding|base|open|Follow-up visit','Retraction|base|open|Follow-up visit'],'the patient’s profile');
    eq(await f.evaluate(()=>{const a=window.__DB.appointments.find(x=>x.id==='cfa');return [a.complication_review,a.stoma_assessment.current[0].complications_no];}),['Bleeding (new); Retraction (new); Skin redness (resolved)',['Granuloma']],'what the visit keeps');
    await until(()=>f.evaluate(()=>(window.__DB.audit_log||[]).some(a=>a.summary==='Complications: Bleeding (new); Retraction (new); Skin redness (resolved) — Follow-up visit')),4000,'in the access record');
    // Opened again to correct it: what was answered is not asked again.
    await until(()=>f.evaluate(()=>!document.getElementById('mo').classList.contains('open')),8000,'the window is closed');await visit();
    await until(async()=>/Not a complication: Granuloma/.test(await cfLines(f,'.vsr-cf')),5000,'the No is remembered');
    const again=await cfLines(f,'.vsr-cf');assert(!/is this a complication/.test(again)&&/Bleeding is on the patient’s profile since/.test(again)&&/Retraction is on the patient’s profile since/.test(again),'nothing asked again: '+again);
    // Closed right after the last letter: the lines that follow the typing find no visit any more.
    await f.locator('.vsr-rich').first().click();await f.evaluate(()=>{document.execCommand('insertText',false,' stenosis');VisitStomaReview.clear();});await page.waitForTimeout(700);
    cfErrors(errors);await ctx.close();
  });
  await test('Complications: the Encounter asks under the report, for the stoma it is about; saved after the encounter, resolved in a correction',async()=>{
    const {page,ctx,errors}=await newPage({tweak:cfPeople,at:TODAY+'T08:00:00Z',viewport:{width:1360,height:900}});page.on('dialog',d=>d.accept());
    await ctx.addInitScript(()=>{window.__saved=[];window.__RPC=Object.assign(window.__RPC||{},{save_jason_encounter:a=>{window.__saved.push(JSON.parse(JSON.stringify(a)));
      const at=new Date().toISOString(),pat=window.__DB.patients.find(p=>p.id===a.p_patient_id);Object.assign(pat,a.p_impact.patient_patch);
      const list=window.__DB.encounters=window.__DB.encounters||[];let row=list.find(r=>r.id===a.p_encounter_id);
      if(!row){row={id:'cfe1',patient_id:a.p_patient_id,episode_id:a.p_episode_id,encounter_date:new Date().toLocaleDateString('en-CA'),created_at:at,created_by_name:'Test Nurse',created_by_email:'nurse.test@example.test',assessment:{schema:2,versions:[]}};list.push(row);}
      const n=row.assessment.versions.length+1;row.nursing_report=a.p_report;row.assessment.current_version=n;row.assessment.snapshot=a.p_snapshot;row.assessment.versions.push({version:n,saved_at:at,author_name:'Test Nurse',author_email:'nurse.test@example.test',snapshot:a.p_snapshot,report:a.p_report});
      return {data:JSON.parse(JSON.stringify(row)),error:null};}});});
    await openWs(page);const f=await innerReady(page);await menuPage(page,'handover');await innerShown(page,'handover');
    await f.evaluate(()=>openEncounter('cf2'));await f.waitForSelector('#jenc-notes',{timeout:20000});
    await cfSay(f,'.jenc-cf-loose','Bleeding stoma not recorded is on the patient’s profile since '+cfDay(-3)+' Resolved','the older one, under the stomas');
    eq(await f.$$eval('[data-section^="complications:"]',x=>x.length),0,'no list to fill in for each stoma');
    await f.click('#jenc-notes');await page.keyboard.type('Retraction seen, no prolapse. Bleeding again. High output today',{delay:3});
    await cfSay(f,'#jenc-cf-report','Retraction — is this a complication? Yes, End Ileostomy Yes, Mucus Fistula No High output — is this a complication? Yes, End Ileostomy Yes, Mucus Fistula No '+
      'Bleeding is on the patient’s profile since '+cfDay(-3)+' — which stoma? End Ileostomy Mucus Fistula Resolved','under the report');
    eq(await f.$$eval('.jenc-note-mirror .vsr-hl, .jenc-note-mirror mark, .jenc-note-mirror span',x=>[...new Set(x.map(y=>y.textContent))]).then(l=>['Retraction','Bleeding','High output'].every(w=>l.includes(w))),true,'the words are underlined in the report');
    await cfTap(f,'#jenc-cf-report','yes','[data-cf-word="Retraction"][data-cf-uid="base"]');await cfTap(f,'#jenc-cf-report','no','[data-cf-word="High output"]');await cfTap(f,'#jenc-cf-report','yes','[data-cf-word="Bleeding"][data-cf-uid="x2"]');
    const L='when you save the encounter';
    await cfSay(f,'.jenc-cf[data-uid="base"]','✓ Retraction will show on the patient’s profile '+L+' Undo','under its own stoma');
    await cfSay(f,'.jenc-cf[data-uid="x2"]','✓ Bleeding will show on the patient’s profile '+L+' Undo','and the other one');await cfSay(f,'.jenc-cf-loose','','its stoma is known now');
    await f.evaluate(()=>document.querySelector('#jenc-cf-report').scrollIntoView({block:'center'}));await shot(page,'complications-encounter');
    await f.click('#jenc-save');await until(async()=>(await cfList(f,'cf2')).length===2,10000,'saved');
    eq(await cfList(f,'cf2'),['Bleeding|x2|open|Appointment','Retraction|base|open|Encounter'],'the profile: the older one has its stoma, the new one is there');
    eq(await f.evaluate(()=>[window.__saved.length,'complications' in window.__saved[0].p_impact.patient_patch,window.__saved[0].p_snapshot.complications_no,/Retraction: active/.test(window.__saved[0].p_report)]),[1,false,['High output'],true],'the encounter itself');
    // Corrected the same day.
    await until(()=>f.evaluate(()=>!!document.querySelector('#page-jason-encounters [data-action="edit"]')),8000,'saved and shown');await f.click('[data-action="edit"]');
    await cfSay(f,'.jenc-cf[data-uid="x2"]','Bleeding is on the patient’s profile since '+cfDay(-3)+' Resolved','read again from the profile');await cfTap(f,'.jenc-cf[data-uid="x2"]','resolve');
    await f.click('#jenc-save');await until(async()=>(await cfList(f,'cf2'))[0]==='Bleeding|x2|resolved|Appointment',10000,'resolved with the correction');
    eq((await cfList(f,'cf2')).length,2,'listed once');cfErrors(errors);await ctx.close();
  });
  await test('Complications: a correspondence and an addendum ask too; the answers wait while the appliance is chosen',async()=>{
    const {page,ctx,errors}=await newPage({tweak:cfPeople,at:TODAY+'T08:00:00Z',viewport:{width:1360,height:900}});const asked=[];let yes=false;page.on('dialog',d=>{asked.push(d.message());yes?d.accept():d.dismiss();});
    await ctx.addInitScript(()=>{window.__RPC=Object.assign(window.__RPC||{},{save_patient_communication:a=>{const list=window.__DB.patient_communications;let r=list.find(x=>x.id===a.p_record_id);
      if(!r){r={id:a.p_record_id,patient_id:a.p_patient_id,kind:a.p_kind,version:0,created_at:new Date().toISOString()};list.push(r);}
      const {parent_version,...p}=a.p_payload;Object.assign(r,p,{parent_id:p.parent_id||null,version:(r.version||0)+1});return {data:JSON.parse(JSON.stringify(r)),error:null};}});});
    await openWs(page);const f=await innerReady(page);await menuPage(page,'handover');await innerShown(page,'handover');
    await f.evaluate(()=>openPatientRecord('cf2'));await f.waitForSelector('.pd-cf-list .cf-profile',{timeout:20000});
    await f.evaluate(()=>PatientCommunications.open('patient'));await f.waitForSelector('#pc-notes-rich');
    await f.fill('#pc-form [name=subject]','Retraction seen by the family');await f.click('#pc-notes-rich');await page.keyboard.type('Necrosis and bleeding, no prolapse',{delay:3});
    await cfSay(f,'#pc-cf','Retraction — is this a complication? Yes, End Ileostomy Yes, Mucus Fistula No Necrosis — is this a complication? Yes, End Ileostomy Yes, Mucus Fistula No '+
      'Bleeding is on the patient’s profile since '+cfDay(-3)+' — which stoma? End Ileostomy Mucus Fistula Resolved','the subject and the text');
    eq(await f.evaluate(()=>[...(CSS.highlights.get('pc-complication')||[])].map(r=>r.toString())),['Necrosis','bleeding','prolapse'],'underlined as in a visit');
    await cfTap(f,'#pc-cf','yes','[data-cf-word="Retraction"][data-cf-uid="x2"]');await cfTap(f,'#pc-cf','no','[data-cf-word="Necrosis"]');await cfTap(f,'#pc-cf','resolve');
    const said='✓ Retraction Mucus Fistula will show on the patient’s profile when you save this record Also End Ileostomy Undo ✓ Bleeding stoma not recorded resolved when you save this record Undo Not a complication: Necrosis Change';
    await cfSay(f,'#pc-cf',said,'the answers');await f.evaluate(()=>document.querySelector('#pc-cf').scrollIntoView({block:'center'}));await shot(page,'complications-correspondence');
    // To the appliance and back.
    await f.click('.pc-appliance-fields .psm-btn');await f.waitForFunction(()=>!document.querySelector('#pc-form'));await f.click('#mb button.btn-cancel');await f.waitForSelector('#pc-notes-rich');
    await page.waitForTimeout(500);await cfSay(f,'#pc-cf',said,'the same after choosing the appliance');
    await f.evaluate(()=>PatientCommunications.cancel());eq(asked,['Discard the changes to this communication record?'],'leaving asks');yes=true;
    await f.click('#pc-save');await until(async()=>(await cfList(f,'cf2')).length===2,8000,'saved');
    eq(await cfList(f,'cf2'),['Bleeding||resolved|Appointment','Retraction|x2|open|Communication'],'the profile');
    await until(async()=>/Retraction Mucus Fistula Communication Since/.test(await cfLines(f,'.pd-cf-list')),6000,'and the record on screen shows it');
    // An addendum to the admission.
    await f.evaluate(()=>{const b=document.createElement('button');Object.assign(b.dataset,{enote:'addendum',pid:'cf2',ep:'cfr2',name:'Test Twostomas',label:'this admission'});document.body.appendChild(b);b.click();b.remove();});
    await f.waitForSelector('#enote-body');await f.fill('#enote-body','CT shows a parastomal hernia');
    await cfSay(f,'#enote-cf','Parastomal hernia — is this a complication? Yes, End Ileostomy Yes, Mucus Fistula No','the addendum');
    await cfTap(f,'#enote-cf','yes','[data-cf-uid="base"]');await f.evaluate(()=>document.querySelector('#mb input[name="enote-source"][value="CT or other imaging"]').click());
    await f.click('#enote-save');await until(()=>f.evaluate(()=>/Addendum saved. Complications: Parastomal hernia \(new\)\./.test(document.querySelector('.enote-toast')?.innerText||'')),8000,'saved and said');
    eq((await cfList(f,'cf2'))[2],'Parastomal hernia|base|open|Encounter','on the profile');cfErrors(errors);await ctx.close();
  });
  await test('Complications: a CommCare ticket asks the Stoma Care Team, and only them; Yes is saved at once and can be undone',async()=>{
    const open=async(page,ref)=>{await page.click('#cx-nav [data-go="eps"]');await page.click('.cx-ep:has-text("'+ref+'")');await page.waitForSelector('.cx-next');};
    // The demo: nothing leaves this browser.
    let {page,ctx,errors}=await openConnect({at:BEFORE_LAUNCH});await cxAs(page,'demo-sn1');await open(page,'COM-2026-000003');
    await cfSay(page,'#cx-cf','Necrosis — is this a complication? Yes No','the demo ticket');assert(await page.locator('.cf-word').count()>0,'underlined on the ticket');
    await cfTap(page,'#cx-cf','no');await cfSay(page,'#cx-cf','Not a complication: Necrosis Change','answered');
    await page.reload();await page.waitForSelector('.cx-today');await open(page,'COM-2026-000003');await cfSay(page,'#cx-cf','Not a complication: Necrosis Change','kept on the ticket');
    await cxAs(page,'demo-chn');await page.click('#cx-nav [data-go="eps"]');await page.click('.cx-ep');await page.waitForSelector('.cx-next');
    eq([await page.locator('#cx-cf').count(),await page.locator('.cf-word').count(),/Not a complication|is this a complication/i.test(await page.textContent('#cx-main'))],[0,0,false],'CommCare see none of it');cfErrors(errors);await ctx.close();
    // Live: the made-up patient with two stomas, a ticket about one of them.
    const demo=require(path.join(ROOT,'assets/connect/connect-data.js')).build(Date.now()).state.episodes[1],{id,ref,patientId,status,...rec}=JSON.parse(JSON.stringify(demo));
    const tweak=db=>{cfPeople(db);Object.assign(db,{connect_members:[{user_id:JASON.id,display_name:'Test Jason',role:'stoma_admin',pilot:false,active:true}],connect_settings:[{id:1,rollout:'pilot'}],connect_audit:[],
      connect_patient_files:[{patient_id:'cf2',version:1,record:{service:'North',referral:{status:'published',service:'North',at:Date.now()-864e5}}}],
      connect_episodes:[{id:'50000000-0000-4000-8000-000000000002',ref:'COM-2026-000002',patient_id:'cf2',status:'under_review',version:1,record:{...rec,stomaChoices:['End Ileostomy','Mucus Fistula'],answers:{...rec.answers,stoma:'Mucus Fistula'},
        events:rec.events.concat({id:'cfev',type:'message',by:'x',byName:'Test Community Nurse',role:'commcare_nurse',at:Date.now()-6e5,text:'There is some retraction and **bleeding** now, no prolapse.',channel:'shared'})}}]});};
    ({page,ctx,errors}=await newPage({tweak,storage:{['scc-mode:'+JASON.id]:'live'}}));
    await ctx.addInitScript(()=>{window.__RPC=Object.assign(window.__RPC||{},{connect_me:()=>({data:{role:'stoma_admin',is_owner:true,display_name:'Test Jason',rollout:'pilot'},error:null})});});
    await page.goto(CONNECT);await page.waitForFunction(()=>document.getElementById('cx-mode')?.value==='live'&&!!document.querySelector('#cx-nav [data-go]'),null,{timeout:15000});await open(page,'COM-2026-000002');
    const at='Mucus Fistula',bleed='Bleeding is on the patient’s profile since '+cfDay(-3)+' — which stoma? '+at+' Resolved';
    await until(async()=>(await cfLines(page,'#cx-cf')).includes('Retraction '+at+' — is this a complication? Yes No'),5000,'for the stoma of the ticket');assert((await cfLines(page,'#cx-cf')).includes(bleed),'the older one: '+await cfLines(page,'#cx-cf'));
    assert(!/Prolapse/.test(await cfLines(page,'#cx-cf')),'“no prolapse” is not asked');await shot(page,'complications-ticket');
    await cfTap(page,'#cx-cf','yes','[data-cf-word="Retraction"]');await until(async()=>(await cfList(page,'cf2')).length===2,4000,'saved at once');
    eq((await cfList(page,'cf2'))[1],'Retraction|x2|open|CommCare','on the profile, from CommCare');assert(/Retraction is on the patient’s profile\./.test(await page.textContent('#cx-toast')),'said');
    await cfTap(page,'#cx-cf','undo-yes','[data-cf-word="Retraction"]');await until(async()=>(await cfList(page,'cf2')).length===1,4000,'Undo takes it back');
    // The save is refused: said, and asked again.
    await page.evaluate(()=>{window.__FAIL={patients:5};});await cfTap(page,'#cx-cf','resolve');await until(async()=>/^Not saved: /.test(await page.textContent('#cx-toast')),4000,'said when it is not saved');
    await page.evaluate(()=>{window.__FAIL=null;});assert((await cfLines(page,'#cx-cf')).includes(bleed),'still to answer');
    await cfTap(page,'#cx-cf','resolve');await until(async()=>(await cfList(page,'cf2'))[0]==='Bleeding||resolved|Appointment',4000,'resolved');
    assert(await page.evaluate(()=>window.__DB.connect_audit.some(a=>/complication/.test(a.action))),'in the audit');cfErrors(errors);await ctx.close();
  });
  for(const phone of [false,true])await test('Complications: the patient’s profile lists them, with Resolved and Remove — in the full record and on the 2027 page'+(phone?' (phone)':''),async()=>{
    const {page,ctx,errors}=await newPage({tweak:cfPeople,at:TODAY+'T08:00:00Z',...(phone?{viewport:{width:390,height:844},mobile:true,touch:true}:{})});const asked=[];let yes=false;page.on('dialog',d=>{asked.push(d.message());yes?d.accept():d.dismiss();});
    await openWs(page);await page.evaluate(()=>{location.hash='#patient=cf1';});await page.waitForSelector('#workspace .cf-profile');
    const box='#workspace .cf-profile',sep='Mucocutaneous separation Encounter Since '+cfDay(-20)+' Test Nurse One Resolved Remove',red='Skin redness Follow-up visit Since '+cfDay(-7)+' Test Nurse Two Resolved Remove';
    const tidy=async sel=>(await page.textContent(sel)).replace(/\s+/g,' ').trim();
    eq(await page.$$eval('#workspace .ws-section > summary',x=>x.slice(0,2).map(y=>y.textContent)),['Patient','Complications (2)'],'right under the patient');
    await cfSay(page,box,red+' '+sep+' Resolved (1)','the newest first, the resolved ones folded away');assert(await noHScroll(page),'fits the screen');
    if(phone)eq(await page.$$eval(box+' .cf-btn',x=>x.filter(b=>b.offsetParent&&b.getBoundingClientRect().height<43.5).map(b=>b.textContent)),[],'buttons a finger can tap');
    eq(await page.evaluate(()=>{document.querySelector('#workspace .cf-profile [data-cf="resolve"][data-cf-id="k2"]').click();return [...document.querySelectorAll('#workspace .cf-profile button')].every(b=>b.disabled);}),true,'while it is saved, no second tap');
    await cfSay(page,box,'Skin redness is resolved. '+sep+' Resolved (2)','resolved');eq(await tidy('#workspace .ws-section:nth-of-type(2) > summary'),'Complications (1)','counted');
    eq((await cfList(page,'cf1'))[1],'Skin redness|base|resolved|Appointment','saved');
    await page.click(box+' .cf-old > summary');await cfTap(page,box,'reopen','[data-cf-id="k2"]');await until(async()=>/^Skin redness is back on the list\. Skin redness Patient record Since/.test(await cfLines(page,box)),4000,'Not resolved puts it back');
    await cfTap(page,box,'remove','[data-cf-id="k1"]');await page.waitForSelector('#v2-confirm[open]');assert(/Remove Mucocutaneous separation from the patient’s profile\? If it was there and has healed, press Resolved instead/.test(await page.textContent('#v2-confirm')),'asked first');
    await page.click('#v2-confirm button[value="no"]');await page.waitForTimeout(150);eq((await cfList(page,'cf1')).length,3,'Cancel keeps it');
    await cfTap(page,box,'remove','[data-cf-id="k1"]');await page.click('#v2-confirm button[value="yes"]');await until(async()=>(await cfList(page,'cf1')).length===2,4000,'removed');assert(/^Mucocutaneous separation is removed\./.test(await cfLines(page,box)),'said');
    await page.evaluate(()=>{window.__FAIL={patients:5};});await cfTap(page,box,'resolve','[data-cf-id="k2"]');await until(async()=>/^Not saved: /.test(await cfLines(page,box)),4000,'a refused save is said');await page.evaluate(()=>{window.__FAIL=null;});
    assert(/Skin redness Patient record Since/.test(await cfLines(page,box)),'and nothing changes on screen');
    // The full record.
    const f=await innerReady(page);await page.evaluate(()=>{location.hash='#page=handover';});await innerShown(page,'handover');await f.evaluate(()=>openPatientRecord('cf2'));await f.waitForSelector('.pd-cf-list .cf-profile',{timeout:20000});
    const rec='.pd-cf-list',bleed='Bleeding Follow-up visit Since '+cfDay(-3)+' Test Nurse Two Resolved Remove';await cfSay(f,rec,bleed,'under the patient’s details');
    if(!phone)eq(await f.evaluate(()=>{const c=document.querySelector('.pd-cf').getBoundingClientRect(),d=document.querySelector('.pd-identity-contact').getBoundingClientRect(),s=document.querySelector('.pd-identity-clinical').getBoundingClientRect();return [c.top>=d.bottom,Math.abs(c.left-d.left)<2,c.right<=s.left];}),[true,true,true],'below them, beside the surgical details');
    else assert(await f.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.querySelector('.pd-cf').getBoundingClientRect().width>innerWidth*.75),'the full width');
    await f.evaluate(()=>document.querySelector('.pd-cf').scrollIntoView({block:'center'}));await shot(page,'complications-profile'+(phone?'-phone':''));
    eq(await f.evaluate(()=>{document.querySelector('.pd-cf-list [data-cf="resolve"]').click();return [...document.querySelectorAll('.pd-cf-list button')].map(b=>b.disabled);}),[true,true],'while it is saved, no second tap');
    await cfSay(f,rec,'Bleeding is resolved. No complications now. Resolved (1)','resolved');
    await f.click(rec+' .cf-old > summary');await cfTap(f,rec,'reopen');await until(async()=>/^Bleeding is back on the list\. Bleeding Patient record Since/.test(await cfLines(f,rec)),5000,'back on the list');
    await cfTap(f,rec,'remove');eq(asked.length,1,'asked first');eq((await cfList(f,'cf2')).length,1,'No keeps it');yes=true;
    await cfTap(f,rec,'remove');await cfSay(f,rec,'Bleeding is removed. No complications now.','removed');eq(await cfList(f,'cf2'),[],'saved');
    cfErrors(errors);await ctx.close();
  });
  await test('Complications: the current version stays as it was — nothing is asked, and its own Complications windows are there',async()=>{
    const {page,ctx,errors}=await newPage({user:OTHER,tweak:cfPeopleOn(BEFORE_LAUNCH.slice(0,10)),at:BEFORE_LAUNCH});page.on('dialog',d=>d.accept());await ctx.addInitScript(cfHelp);
    await page.goto(CURRENT+'?stay=1#tab=handover');await until(()=>page.evaluate(()=>!!document.querySelector('#hv-table tr[data-pid="cf2"]')),20000,'the Handover');
    await page.evaluate(()=>openEncounter('cf2'));await page.waitForSelector('#jenc-notes',{timeout:20000});await page.click('#jenc-notes');await page.keyboard.type('Retraction seen, bleeding again',{delay:3});await page.waitForTimeout(700);
    eq([await page.locator('.cf-lines').count(),await page.locator('[data-section^="complications:"]').count()],[0,2],'the Encounter: a list for each stoma, no question');
    await page.evaluate(()=>openPatientRecord('cf2'));await until(()=>page.evaluate(()=>/Twostomas/.test(document.querySelector('.pd-patient-details')?.textContent||'')),20000,'the record');await page.waitForTimeout(400);
    eq(await page.locator('.pd-cf').count(),0,'the record: no new list');
    await page.evaluate(()=>PatientCommunications.open('patient'));await page.waitForSelector('#pc-notes-rich');await page.click('#pc-notes-rich');await page.keyboard.type('Bleeding',{delay:3});await page.waitForTimeout(700);
    eq(await page.evaluate(()=>[document.querySelector('#pc-cf').innerHTML,[...(CSS.highlights.get('pc-complication')||[])].length]),['',0],'a correspondence: nothing under it');
    await page.evaluate(()=>{PatientCommunications.cancel();openComplicationsManager('cf2','Encounter');});await page.waitForSelector('#cmp-mgr-body');
    eq(await page.evaluate(()=>cfHelp()),[false,false,true],'Help: nothing about it for them');cfErrors(errors);await ctx.close();
  });

  /* ===== Staff access: Jason ticks what each person may open ===== */
  const SA=(()=>{const c={window:{},Date};vm.runInNewContext(fs.readFileSync(path.join(ROOT,'assets/staff-access.js'),'utf8'),c);return c.window.StaffAccess;})();
  const areaKeys=id=>[...SA.AREAS.find(a=>a[0]===id)[2].map(p=>p[0])];
  // Somebody Jason added on the Staff access page, with these ticks (an account made after staff access opens nothing by itself).
  const added=(ticks,extra)=>({...OTHER,created_at:'2026-12-27T09:00:00Z',app_metadata:{clinic_2027:true,clinic_pages:[...SA.toSave(ticks)]},...extra});
  const NONCORE=[...areaKeys('appointments'),...areaKeys('handover'),...areaKeys('patients')];
  const openLimited=async(page,url)=>{await page.goto(url||PAGE);await page.waitForSelector('#v2-h1',{timeout:8000});};
  const menuOf=page=>page.evaluate(()=>[...document.querySelectorAll('#v2-nav [data-area]')].map(x=>x.dataset.area));
  const pagesOf=page=>page.evaluate(()=>[...document.querySelectorAll('#v2-nav [data-area-page],#v2-nav [data-area="today"]')].map(x=>x.dataset.areaPage||'overview'));
  const toastOf=page=>page.textContent('#v2-island');
  const reads=w=>w.evaluate(()=>[...new Set(window.__queries.map(q=>q.table))].sort());

  for(const phone of [false,true])await test('Staff access: a nurse with only Appointments, Handover and Registry — nothing else in the menu, the search, Today or by a link'+(phone?' (phone)':''),async()=>{
    const {page,ctx,errors,db}=await newPage({user:added(NONCORE),at:BEFORE_LAUNCH,...(phone?{viewport:{width:390,height:844},mobile:true,touch:true}:{})});
    await openLimited(page);
    // 2027 opens at once, before the launch, on their first page: the Daily Clinic.
    await innerShown(page,'appointments');const f=await innerReady(page);
    eq(await menuOf(page),['appointments','handover','patients','admin'],'the areas in the menu');
    eq((await pagesOf(page)).sort(),[...NONCORE,'admin','profile'].sort(),'the pages in the menu');
    assert(await page.isHidden('#v2-alerts'),'no bell: Alerts, reminders and to-dos are not ticked');
    if(phone){
      eq(await page.evaluate(()=>[...document.querySelectorAll('#v2-bottom button')].map(b=>b.dataset.nav).filter(Boolean)),['patients','appointments','care'],'the phone bar');
      await shot(page,'staff-limited-phone');
    }else await shot(page,'staff-limited');
    await page.click('#v2-new');
    eq(await page.evaluate(()=>[...document.querySelectorAll('[role=menuitem]')].filter(x=>x.offsetParent).map(x=>x.textContent.trim())),['Add a patient','Book an appointment','Handover review'],'+ New');
    await page.keyboard.press('Escape');
    // Work: the Handover, a record, back again.
    await menuPage(page,'handover');await innerShown(page,'handover');
    await until(async()=>/Person02/.test(await f.textContent('#hv-table')),6000,'patients on the Handover');
    // Search: patients and their own pages only.
    await page.evaluate(()=>document.getElementById('v2-search').click());await page.waitForSelector('#v2-palette[open]');
    const find=async q=>{await page.fill('#v2-palette input',q);await page.waitForTimeout(250);return page.evaluate(()=>[...document.querySelectorAll('#v2-palette [role=option]')].map(x=>x.textContent).join('\n'));};
    assert(/Test Person01/.test(await find('person01')),'a patient is found');
    for(const q of ['weekly mml','monthly roster','data analysis','reminders','library','today','nurse one'])assert(!/MML|Roster|Analysis|Reminders|Library|Today|Nurse One/i.test(await find(q)),'not found: '+q+' → '+await find(q));
    await page.keyboard.press('Escape');
    // A link to a page that is not ticked says so and stays.
    for(const tab of ['ordering','roster','data-analysis']){
      await page.evaluate(t=>{location.hash='#page='+t;},tab);
      await until(async()=>/not open for your account/.test(await toastOf(page)),4000,'said for '+tab);
      eq(await page.evaluate(()=>WS2027._state().current),'page','still on a page');assert(await page.locator('#ws-frame-host.is-shown iframe[data-page="handover"],#ws-frame-host.is-shown iframe[data-page="appointments"]').count(),'one that is theirs');
    }
    // Inside: what is not theirs is refused there too, and no patient can be deleted.
    await f.evaluate(()=>switchTab('ordering'));assert(await f.evaluate(()=>!document.getElementById('page-ordering').classList.contains('active')),'the weekly order stays closed');
    assert(/not open for your account/.test(await f.textContent('#sa-note')),'and says so');
    await f.evaluate(()=>confirmArchivePatient('p1','Test Person01'));
    assert(!/Delete permanently/.test(await f.textContent('#mb')),'no delete button');
    await f.evaluate(()=>{closeModal();return executeDeletePatient('p1','Test Person01');});
    eq(await f.evaluate(()=>window.__queries.filter(q=>q.op==='delete').length),0,'and nothing is deleted by any other way');
    // Nothing was read that these pages do not use.
    for(const t of ['clinic_orders','surgical_rotation_current'])assert(!(await reads(page)).includes(t),'2027 did not read '+t);
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });
  await test('Staff access: every page can be the only one a person has — 2027 opens on it, with nothing else in the menu',async()=>{
    const {page,ctx,errors}=await newPage({user:added(['overview']),at:AFTER_LAUNCH});await openLimited(page);
    const classic=[];
    for(const key of SA.KEYS){
      const u=added([key]);
      await page.evaluate(u=>{window.__AUTH.user=u;return WS2027._recheck();},u);
      if(['bell','phone','delete-patient'].includes(key)){   // not a page: nothing to show
        await until(()=>page.textContent('#ws-gate').then(t=>/No pages are open for your account yet/.test(t)),3000,key+' alone');
        await page.evaluate(u=>{window.__AUTH.user=u;},added(['overview']));await openLimited(page);continue;
      }
      eq((await pagesOf(page)).sort(),[key,'admin','profile'].sort(),'the menu with only '+key);
      const at=await page.evaluate(()=>({id:WS2027._state().current,hash:location.hash,title:document.getElementById('v2-h1').textContent,gate:document.getElementById('ws-gate').offsetParent!==null}));
      assert(!at.gate&&at.title&&at.id,'something is on screen for '+key+': '+JSON.stringify(at));
      const own={overview:'overview',awaiting:'appointments',cancelled:'appointments',analytics:'analytics',library:'library'}[key]||'page';
      eq(at.id,own,'first page with only '+key);
      if(own==='page')classic.push(key),assert(at.hash.includes('='+key),'on '+key+': '+at.hash);
    }
    assert(classic.length>25,'the pages of the current version: '+classic.length);
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });
  await test('Staff access: the pages shown inside 2027 open alone too, without an error',async()=>{
    for(const key of ['overtime','cod','siting','siting-book','postop','ordering','printing-press','fistulas','annual-report','surgical-rotation']){
      const {page,ctx,errors}=await newPage({user:added([key]),at:AFTER_LAUNCH});await openLimited(page);
      await innerShown(page,key);const f=await innerReady(page);
      eq(await f.evaluate(()=>document.querySelector('.page.active')?.id),'page-'+(key==='overtime'?'roster':key),'inside, with only '+key);
      eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors with only '+key);await ctx.close();
    }
  });
  await test('Staff access: Today shows only what leads to a ticked page',async()=>{
    const {page,ctx,errors}=await newPage({user:added(['overview','bell','appointments']),at:AFTER_LAUNCH});await openWs(page);
    eq(await page.evaluate(()=>[...document.querySelectorAll('[data-metric]')].filter(x=>x.offsetParent).map(x=>x.dataset.metric)),['appointments','tomorrow'],'the figures');
    await until(()=>page.evaluate(()=>!!document.querySelector('[data-widget="clinic"]')?.offsetParent),4000,'today’s clinic');
    assert(!await page.evaluate(()=>document.querySelector('[data-widget="inpatients"]')?.offsetParent),'no inpatients');
    assert(!/flange|Schedule 5|letter|complication|post-op|siting|follow-up/i.test(await wsText(page)),'To do has nothing of the closed pages: '+(await wsText(page)).slice(0,400));
    assert(await page.isVisible('#v2-alerts'),'the bell is ticked');await shot(page,'staff-today-limited');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Staff access: the Appointments summary of 2027 shows only the lists that are ticked',async()=>{
    const {page,ctx,errors}=await newPage({user:added(['awaiting']),at:AFTER_LAUNCH});await openLimited(page);
    await until(()=>page.evaluate(()=>/^Total: /.test((document.querySelector('.ws-list .ws-total')||{}).textContent||'')),15000,'the list opens');
    eq([await page.textContent('#v2-h1'),await page.locator('.v2-pagehead button').count()],['Awaiting an appointment',0],'the waiting list on its own, with no button to a closed page');
    assert(!/Book or change appointments|Open Follow-up Planning/.test(await wsText(page)),'no way to the closed pages');
    // The ticks change while a list is on screen: one that is still ticked takes its place.
    const tick=ticks=>page.evaluate(u=>{window.__AUTH.user=u;return WS2027._recheck();},added(ticks));
    await tick(['cancelled','siting']);await until(async()=>await page.textContent('#v2-h1')==='Cancelled appointments',5000,'the list that is ticked now');
    // The summary has the lists that are ticked, and is drawn again by itself when the ticks change.
    const lists=()=>until(()=>page.$$eval('#workspace .ws-section > summary',x=>x.map(s=>s.textContent.replace(/ \(.*/,''))).then(x=>x.length&&x),5000,'the lists');
    for(const [ticks,want] of [[['appointments','awaiting','cancelled','siting'],['Clinic day','Awaiting an appointment','Cancelled in the last 30 days','Possible double bookings','Siting sessions ahead']],
        [['appointments','siting'],['Clinic day','Possible double bookings','Siting sessions ahead']],[['appointments','awaiting'],['Clinic day','Awaiting an appointment','Possible double bookings']]]){
      await tick(ticks);if(ticks.length===4)await page.evaluate(()=>WS2027._openSummary('appointments'));
      let got;await until(async()=>(got=await lists()).join()===want.join(),5000,'the lists with '+ticks).catch(()=>{});eq(got,want,'the lists with '+ticks);
      if(!ticks.includes('staff-audit'))assert(!/Open Follow-up Planning/.test(await wsText(page)),'no way to Follow-up Planning, which is closed');
    }
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('Staff access: nothing ticked yet — 2027 and the current version say so, and Sign out works',async()=>{
    const none={...OTHER,created_at:'2026-12-27T09:00:00Z',app_metadata:{}};   // an account somebody made by themselves
    let {page,ctx}=await newPage({user:none,at:AFTER_LAUNCH});await page.goto(PAGE);
    await until(()=>page.textContent('#ws-gate').then(t=>/No pages are open for your account yet/.test(t)),4000,'2027 says so');
    eq(await page.evaluate(()=>[window.__queries.length,document.querySelectorAll('#v2-nav [data-area]').length]),[0,0],'nothing read, no menu');await ctx.close();
    ({page,ctx}=await newPage({user:none,at:BEFORE_LAUNCH}));await page.goto(CURRENT);
    await page.waitForSelector('#sa-block',{timeout:15000});assert(/No pages are open for your account yet/.test(await page.textContent('#sa-block')),'the current version says so');
    assert(!(await reads(page)).includes('patients'),'no patient read');
    await page.evaluate(()=>sessionStorage.setItem('__testUser','null'));await page.click('#sa-block .sa-out');   // signed out, also after the page starts again
    await page.waitForFunction(()=>{const l=document.getElementById('login-screen');return !!l&&getComputedStyle(l).display!=='none'&&!document.getElementById('sa-block');},null,{timeout:8000});await ctx.close();
    // An account from before staff access, without ticks, keeps everything.
    ({page,ctx}=await newPage({user:{...OTHER,created_at:'2025-03-01T09:00:00Z'},at:AFTER_LAUNCH}));await openWs(page);
    assert((await menuOf(page)).length>=10,'everything, as before');await ctx.close();
  });
  await test('Staff access: the ticks change while 2027 is open — the menu follows, a closed page is left, nothing ticked locks',async()=>{
    const {page,ctx,errors}=await newPage({user:added(NONCORE),at:AFTER_LAUNCH});await openLimited(page);
    await menuPage(page,'handover');await innerShown(page,'handover');let f=await innerReady(page);
    const now=ticks=>page.evaluate(u=>{window.__AUTH.user=u;return WS2027._recheck();},added(ticks));
    await now([...NONCORE,'ordering']);
    assert((await pagesOf(page)).includes('ordering'),'one more page in the menu');eq(await page.getAttribute('#ws-frame-host iframe','data-page'),'handover','still on the Handover');
    eq(await f.evaluate(()=>StaffAccess.may('ordering')),true,'the page inside knows too');
    await now(areaKeys('appointments'));
    await until(async()=>/not open for your account/.test(await toastOf(page)),4000,'said');
    await innerShown(page,'appointments');assert(!(await pagesOf(page)).includes('handover'),'the Handover is gone from the menu');
    assert(!/Person0/.test(await page.evaluate(()=>[...document.querySelectorAll('#ws-frame-host iframe')].map(i=>i.contentDocument.getElementById('hv-table')?.textContent||'').join(''))),'and from the screen');
    // Closed while something is being typed there: asked first, and again at the next check.
    await now(NONCORE);await menuPage(page,'handover');await innerShown(page,'handover');f=await innerReady(page);
    const asked=[];let leave=false;page.on('dialog',d=>{asked.push(d.message());leave?d.accept():d.dismiss();});
    await f.click('#hv-temp-add');const field=f.locator('#mb input[type=text]:visible').first();await field.pressSequentially('Half typed');
    await now(areaKeys('appointments'));await page.waitForTimeout(200);
    eq([asked.length,await page.evaluate(()=>WS2027._state().current),(await field.inputValue()).toLowerCase()],[1,'page','half typed'],'asked: what was typed is still there');
    assert(!(await pagesOf(page)).includes('handover'),'the menu has changed already');
    leave=true;await now(areaKeys('appointments'));eq(asked.length,2,'asked again at the next check');await innerShown(page,'appointments');
    await now([]);await until(()=>page.textContent('#ws-gate').then(t=>/No pages are open/.test(t)),3000,'nothing ticked');
    eq(await page.locator('#ws-frame-host iframe').count(),0,'nothing is left open');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });

  // The database's own functions (sql/staff-access.sql, tested in tools/tests/staff-access-sql.test.cjs) as they answer Jason, with made-up people.
  const PEOPLE=[{id:JASON.id,email:JASON.email,full_name:'Test Jason',pages:null,created_at:'2025-01-01T08:00:00Z',last_sign_in_at:'2026-12-24T08:00:00Z'},
    {id:'00000000-0000-4000-8000-0000000000a1',email:'anna.test@example.test',full_name:'Anna Test',pages:null,created_at:'2025-02-01T08:00:00Z',last_sign_in_at:'2026-12-20T09:15:00Z'},
    {id:'00000000-0000-4000-8000-0000000000a2',email:'ben.o-test@example.test',full_name:'',pages:['appointments','handover','postop','patient-records'],created_at:'2026-12-26T08:00:00Z',last_sign_in_at:null},
    {id:'00000000-0000-4000-8000-0000000000a3',email:'cleo.test@example.test',full_name:'Cleo Test',pages:null,created_at:'2026-12-27T08:00:00Z',last_sign_in_at:null}];
  const staffPage=async opt=>{
    const r=await newPage(opt);
    await r.page.addInitScript(people=>{
      if(window.top!==window)return;
      window.__CALLS=[];window.__PEOPLE=people;
      const refuse=()=>window.__REFUSE?{data:null,error:{message:window.__REFUSE}}:null;
      window.__RPC={staff_access_list:async()=>refuse()||{data:{people:window.__PEOPLE.map(p=>({...p})),rules:window.__RULES===undefined?37:window.__RULES},error:null},
        staff_access_save:async a=>{window.__CALLS.push(a);const no=refuse();if(no)return no;window.__PEOPLE.find(p=>p.id===a.p_user).pages=a.p_pages;return {data:a.p_pages,error:null};},
        staff_access_add:async a=>{window.__CALLS.push(a);const no=refuse();if(no)return no;const id='00000000-0000-4000-8000-0000000000b1';
          window.__PEOPLE.push({id,email:a.p_email.toLowerCase(),full_name:a.p_name,pages:a.p_pages,created_at:'2026-12-28T08:00:00Z',last_sign_in_at:null});return {data:id,error:null};}};
    },PEOPLE);
    r.calls=()=>r.page.evaluate(()=>window.__CALLS);
    r.says=t=>until(async()=>new RegExp(t).test(await r.page.textContent('.v2-staff-says')),4000,t);
    r.box=k=>r.page.locator('.v2-staff [data-page="'+k+'"]');r.area=k=>r.page.locator('.v2-staff [data-area="'+k+'"]');r.all=r.page.locator('.v2-staff .is-all input');
    return r;
  };
  for(const phone of [false,true])await test('Staff access: Jason chooses a person, ticks what they can open and saves'+(phone?' (phone)':''),async()=>{
    const r=await staffPage({at:BEFORE_LAUNCH,...(phone?{viewport:{width:390,height:844},mobile:true,touch:true}:{})}),{page,ctx,errors,calls,says,box,area,all}=r;
    const asked=[];let answer=false;page.on('dialog',d=>{asked.push(d.message());answer?d.accept():d.dismiss();});
    await openWs(page);await go(page,'admin');await page.click('text=Open Staff access');await page.waitForSelector('#v2-staff-pick option:nth-child(2)',{state:'attached'});   // the people are loaded
    await titled(page,'Staff access');
    eq(await page.$$eval('#v2-staff-pick option',o=>o.map(x=>x.textContent)),['Choose a person','Anna Test · Everything','Ben O Test · 3 ticks','Cleo Test · Nothing yet'],'the people, without Jason');
    // Everything → without Orders.
    await page.selectOption('#v2-staff-pick',PEOPLE[1].id);
    assert(await all.isChecked()&&await box('ordering').isChecked()&&await box('delete-patient').isChecked(),'everything is ticked');
    const save=page.locator('.v2-staff-save button').first();assert(await save.isDisabled(),'nothing to save yet');
    assert(/anna\.test@example\.test/.test(await wsText(page))&&/20 Dec 2026/.test(await wsText(page)),'email and last sign-in');
    await area('ordering').uncheck();
    eq([await box('ordering').isChecked(),await box('esrf').isChecked(),await box('handover').isChecked()],[false,false,true],'the area takes its pages with it');
    eq(await all.evaluate(x=>[x.checked,x.indeterminate]),[false,true],'not everything any more');await says('Not saved yet');
    await shot(page,'staff-access'+(phone?'-phone':''));
    // Not saved: asked before leaving, and before choosing somebody else.
    await page.evaluate(()=>{[...document.querySelectorAll('#v2-nav [data-area-page]')].find(x=>x.dataset.areaPage==='library').click();});await page.waitForTimeout(150);
    eq([asked.length,await page.evaluate(()=>WS2027._state().current)],[1,'staff'],'asked, and stays');
    await page.selectOption('#v2-staff-pick',PEOPLE[2].id);eq([asked.length,await page.inputValue('#v2-staff-pick')],[2,PEOPLE[1].id],'asked here too: still Anna');
    // Refused by the database: said, nothing lost, then saved.
    await page.evaluate(()=>{window.__REFUSE='This account is not there any more. Open the page again.';});await save.click();await says('not there any more');assert(await save.isEnabled(),'can be tried again');
    await page.evaluate(()=>{window.__REFUSE='';});await save.click();await says('Saved');
    const sent=(await calls()).pop();eq(sent.p_user,PEOPLE[1].id,'for Anna');
    eq([...sent.p_pages].sort(),[...SA.KEYS].filter(k=>!areaKeys('ordering').includes(k)).concat('patient-records').sort(),'every page but the Orders');
    assert(/Anna Test · \d+ ticks/.test(await page.textContent('#v2-staff-pick option:checked')),'the list follows');
    await all.check();await save.click();await says('Saved');eq((await calls()).pop().p_pages,['all'],'everything again');
    // Somebody with a few pages: one page more; the area is half ticked.
    await page.selectOption('#v2-staff-pick',PEOPLE[2].id);eq(asked.length,2,'saved: nothing to ask');
    eq(await page.$$eval('.v2-staff [data-page]:checked',x=>x.map(b=>b.dataset.page)),['appointments','handover','postop'],'what Ben has');
    eq(await area('handover').evaluate(x=>[x.checked,x.indeterminate]),[false,true],'Handover in part');
    await area('patients').check();await save.click();await says('Saved');
    eq([...(await calls()).pop().p_pages].sort(),['appointments','handover','postop','patient-records',...areaKeys('patients')].sort(),'with the Registry');
    // Pages without patients do not bring the patient records with them.
    await page.selectOption('#v2-staff-pick',PEOPLE[3].id);await box('esrf').check();await save.click();await says('Saved');eq((await calls()).pop().p_pages,['esrf'],'only ESRF');
    assert(await noHScroll(page),'no sideways scrolling');
    const axePath=require.resolve('axe-core/axe.min.js');
    for(const theme of phone?['light']:['light','dark']){
      await page.evaluate(t=>{document.documentElement.dataset.theme=t;},theme);await page.addScriptTag({path:axePath});await page.waitForTimeout(250);
      eq(await page.evaluate(async()=>(await axe.run('#workspace',{resultTypes:['violations']})).violations.filter(v=>v.impact==='serious'||v.impact==='critical').map(v=>v.id+' '+v.nodes.slice(0,2).map(x=>x.target.join(' ')).join(','))),[],'accessibility, '+theme);
      if(theme==='dark')await shot(page,'staff-access-dark');
    }
    eq(errors,[],'page errors');await ctx.close();
  });
  for(const phone of [false,true])await test('Staff access: Jason adds a staff member'+(phone?' (phone)':'')+' — name, email, first password and ticks; the lines to give them',async()=>{
    const r=await staffPage({at:BEFORE_LAUNCH,...(phone?{viewport:{width:390,height:844},mobile:true,touch:true}:{})}),{page,ctx,errors,calls,says,area}=r;
    // From the button on the Administration page (phone: from the Staff access page itself).
    if(phone){await openWs(page,PAGE+'#staff');await page.click('#v2-staff-add');}
    else{await openWs(page);await go(page,'admin');await page.click('.v2-page >> text=Add a staff member');}
    await page.waitForSelector('.v2-staff-form');await until(()=>page.evaluate(()=>document.activeElement?.closest('label')?.textContent==='Name and surname'),2000,'ready to type the name');
    const name=page.getByLabel('Name and surname'),email=page.getByLabel('Email'),pass=page.getByLabel('First password'),addBtn=page.locator('.v2-staff-form button.ws-btn-primary');
    const first=await pass.inputValue();assert(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/.test(first),'a first password is ready: '+first);
    eq(await page.$$eval('.v2-staff input[type=checkbox]:checked',x=>x.length),0,'nothing is ticked by itself');
    await addBtn.click();eq((await calls()).length,0,'the name is needed');
    await name.fill('Dora Test');await email.fill('Dora.Test@example.test');await addBtn.click();await says('Tick what they can open');eq((await calls()).length,0,'and a tick');
    for(const a of ['appointments','handover','patients'])await area(a).check();
    await shot(page,'staff-add'+(phone?'-phone':''));
    await page.evaluate(()=>{window.__REFUSE='There is already an account with this email. Choose the name in the list instead.';});
    await addBtn.click();await says('already an account with this email');eq(await name.inputValue(),'Dora Test','what was typed stays');
    await page.evaluate(()=>{window.__REFUSE='';});await addBtn.click();await page.waitForSelector('.v2-staff-added');
    const sent=(await calls()).pop();eq([sent.p_name,sent.p_email,sent.p_password],['Dora Test','Dora.Test@example.test',first],'sent to the database');
    eq([...sent.p_pages].sort(),[...NONCORE,'patient-records'].sort(),'with the three areas');assert(!sent.p_pages.includes('delete-patient'),'the Registry does not bring deleting with it');
    const lines=await page.textContent('.v2-staff-added pre');
    assert(lines.includes(BASE+'/')&&/Email: dora\.test@example\.test/.test(lines)&&lines.includes('First password: '+first),'the lines to give them: '+lines);
    await shot(page,'staff-added'+(phone?'-phone':''));
    assert(!(await page.evaluate(()=>JSON.stringify([{...localStorage},{...sessionStorage}]))).includes(first),'the password is not kept on this computer');
    await page.click('text=See what they can open');eq(await page.textContent('#v2-staff-pick option:checked'),'Dora Test · '+NONCORE.length+' ticks','in the list');
    assert(await noHScroll(page),'no sideways scrolling');eq(errors,[],'page errors');await ctx.close();
  });
  await test('Staff access: the SQL not run yet, or run without its rules, is said in plain words; only Jason has the page',async()=>{
    let {page,ctx}=await staffPage({});await openWs(page);
    await page.click('#v2-search');await page.fill('#v2-palette input','add user');
    await until(async()=>/Staff access/.test(await page.textContent('#v2-palette')),3000,'Jason finds it by “add user”');await page.keyboard.press('Escape');
    await page.evaluate(()=>{window.__REFUSE='Could not find the function public.staff_access_list without parameters in the schema cache';});
    await go(page,'admin');await page.click('text=Open Staff access');
    await until(async()=>/Run the staff access SQL in Supabase once/.test(await wsText(page)),4000,'said');
    await page.evaluate(()=>{window.__REFUSE='';window.__RULES=0;});await page.click('.v2-refresh');
    await until(async()=>/the rules in the database are missing/.test(await page.evaluate(()=>[...document.querySelectorAll('.v2-staff .ws-alert')].filter(x=>!x.hidden).map(x=>x.textContent).join(''))),6000,'the menus only');await ctx.close();
    for(const user of [OTHER,{...OTHER,app_metadata:{clinic_admin:true}},added(NONCORE)]){
      ({page,ctx}=await staffPage({user,at:AFTER_LAUNCH}));await openLimited(page,PAGE+'#staff');await page.waitForTimeout(300);
      assert(await page.evaluate(()=>WS2027._state().current!=='staff'&&!document.querySelector('[data-area-page="staff"]')),'no page and no menu entry');
      await page.evaluate(()=>document.getElementById('v2-search').click());await page.fill('#v2-palette input','staff access');await page.waitForTimeout(250);
      assert(!/Staff access/.test(await page.evaluate(()=>[...document.querySelectorAll('#v2-palette [role=option]')].map(x=>x.textContent).join('\n'))),'not in the search');await ctx.close();
    }
  });
  await test('Staff access: Help — only Jason has the page about it; every nurse reads why a page can be missing, and about the first password',async()=>{
    for(const [user,mine] of [[JASON,true],[OTHER,false]]){
      const {page,ctx}=await newPage({user,at:BEFORE_LAUNCH});await page.goto(CURRENT+'?stay=1');await page.waitForFunction(()=>window.clinicStarted,null,{timeout:20000});
      const seen=await page.evaluate(()=>{const all=manualAllPages().map(x=>x.pg);return {staff:all.some(p=>p.id==='staff-access'),text:all.map(p=>p.title+' '+p.html).join(' '),foot:MANUAL_META.updated};});
      eq(seen.staff,mine,'the page about Staff access');eq(/Staff access/.test(seen.text),mine,'and its name anywhere else in Help');
      assert(/Some accounts open only the pages they need/.test(seen.text)&&/Choose your own password/.test(seen.text)&&/Only the pages of your account/.test(seen.text),'said in everybody’s Help');
      assert(!/2027|Staff access|Connect/.test(seen.foot.replace(/^\d+ \w+ \d{4}/,'')),'the note at the foot is for everybody');
      if(mine){await page.evaluate(()=>{openManualDock();manualSearch('add user');});assert(/Staff access: add staff/.test(await page.textContent('#manual-dock-body')),'found by “add user”');}
      await ctx.close();
    }
  });
  await test('Staff access: the first time, a new staff member chooses their own password — in 2027 and in the current version',async()=>{
    const fresh=added(NONCORE,{user_metadata:{full_name:'Test Nurse',first_password:true}});
    for(const [url,at] of [[PAGE,BEFORE_LAUNCH],[CURRENT+'?stay=1',BEFORE_LAUNCH]]){
      const {page,ctx,errors}=await newPage({user:fresh,at});
      await page.goto(url);await page.waitForSelector('#sa-first[open]',{timeout:15000});
      eq(await page.locator('#sa-first').count(),1,'asked once, not again by the page inside');
      await page.keyboard.press('Escape');await page.waitForTimeout(100);assert(await page.isVisible('#sa-first'),'Escape does not close it');
      if(url===PAGE)await shot(page,'staff-first-password');
      const say=()=>page.textContent('#sa-first [role=alert]');
      await page.fill('#sa-new','short');await page.fill('#sa-again','short');await page.click('.sa-go');assert(/at least 8/.test(await say()),'too short');
      await page.fill('#sa-new','my-own-pass-1');await page.fill('#sa-again','my-own-pass-2');await page.click('.sa-go');assert(/not the same/.test(await say()),'not the same');
      eq(await page.evaluate(()=>window.__PASSWORDS),undefined,'nothing sent yet');
      await page.fill('#sa-again','my-own-pass-1');await page.evaluate(()=>{window.__PWREFUSE='New password should be different from the old password.';});await page.click('.sa-go');await until(async()=>/not the first one/.test(await say()),3000,'the first password again');
      await page.evaluate(()=>{window.__PWREFUSE='';});await page.click('.sa-go');await page.waitForSelector('#sa-first',{state:'detached'});
      eq(await page.evaluate(()=>window.__PASSWORDS),[{password:'my-own-pass-1',data:{first_password:null}}],'saved once');
      await page.reload();await page.waitForFunction(()=>document.querySelector('#v2-h1')||window.clinicStarted,null,{timeout:15000});await page.waitForTimeout(300);
      eq(await page.locator('#sa-first').count(),0,'not asked again');
      eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
    }
  });

  /* The current version follows the same ticks. */
  const openCurrent=async(opt,hash)=>{const r=await newPage({at:BEFORE_LAUNCH,...opt});r.dialogs=[];r.page.on('dialog',d=>{r.dialogs.push(d.message());d.accept();});
    await r.page.goto(CURRENT+'?stay=1'+(hash||''));await r.page.waitForFunction(()=>window.clinicStarted||document.getElementById('sa-block')||document.getElementById('sa-first'),null,{timeout:20000});return r;};
  const noted=page=>until(async()=>/not open for your account/.test(await page.textContent('#sa-note').catch(()=>'')),3000,'said on screen');
  for(const phone of [false,true])await test('Staff access: the current version shows only the ticked pages'+(phone?' (phone)':'')+', starts on the first one, and never deletes a patient without the tick',async()=>{
    const {page,ctx,errors,dialogs}=await openCurrent({user:added(NONCORE),...(phone?{viewport:{width:390,height:844},mobile:true,touch:true}:{})});
    const active=()=>page.evaluate(()=>document.querySelector('.page.active')?.id);
    eq(await active(),'page-appointments','starts on the Daily Clinic');
    if(phone){eq(await page.textContent('#mob-current-tab'),'Daily Clinic','named at the top');await page.click('.mob-ham');
      eq(await page.$$eval('#mob-drawer-nav [data-tab]',x=>x.map(t=>t.dataset.tab)),NONCORE.filter(k=>!['awaiting','cancelled'].includes(k)),'the phone menu');await page.evaluate(()=>closeMobileNav());
    }else{
      eq(await page.$$eval('#tabs-primary [data-group]',x=>x.map(t=>t.dataset.group)),['appointments','handover','patients'],'the areas');
      eq(await page.$$eval('#tabs-sub [data-tab]',x=>x.map(t=>t.dataset.tab)),['appointments','staff-audit','ot-followup'],'the pages of the area');
      await page.click('#tabs-primary [data-group="handover"]');eq(await active(),'page-handover','another area opens');
      eq(await page.$$eval('#tabs-sub [data-tab]',x=>x.map(t=>t.dataset.tab)),['handover','postop','temporary','snapshots'],'its pages');
      await shot(page,'staff-current');
    }
    eq([await page.isVisible('#bell-btn'),await page.isVisible('#task-btn')],[false,false],'no reminders');
    eq(await page.locator('#mo.open').count(),0,'and no morning reminder');
    for(const tab of ['roster','ordering','data-analysis','audit-trail','phone']){const was=await active();await page.evaluate(t=>{document.getElementById('sa-note')?.remove();switchTab(t);},tab);await noted(page);eq(await active(),was,tab+' stays closed');}
    // A patient's record opens; it cannot be deleted from anywhere.
    await page.evaluate(()=>openPatientRecord('p1'));await page.waitForFunction(()=>/Person01/.test(document.getElementById('page-patient-record').textContent),null,{timeout:8000});eq(await active(),'page-patient-record','the record');
    await page.evaluate(()=>confirmArchivePatient('p1','Test Person01'));eq(await page.locator('#mb button').count(),2,'Archive: Cancel and Archive only');assert(!/Delete/.test(await page.textContent('#mb')),'no delete');
    await page.evaluate(async()=>{closeModal();confirmDeletePatient('p1','x');await executeDeletePatient('p1','x');confirmDeleteFistulaPatient('p1','x');await executeDeleteFistulaPatient('p1','x');});
    eq(await page.evaluate(()=>[window.__queries.filter(q=>q.op==='delete').length,document.getElementById('mo').classList.contains('open')]),[0,false],'nothing deleted, no question');
    await page.evaluate(()=>switchTab('fistulas'));await page.waitForTimeout(400);assert(!/🗑 Delete/.test(await page.textContent('#page-fistulas')),'no delete on Fistulas & Bagging');
    // My Profile is always there; the menu keeps to what is ticked.
    await page.evaluate(()=>switchTab('profile'));eq(await active(),'page-profile','My Profile');
    if(!phone)eq(await page.$$eval('#tabs-primary [data-group]',x=>x.map(t=>t.dataset.group)),['appointments','handover','patients'],'the same areas');
    eq(dialogs,[],'no error window');eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');await ctx.close();
  });
  await test('Staff access: with “Delete a patient” ticked, or without any ticks, the current version deletes as before',async()=>{
    for(const user of [added([...NONCORE,'delete-patient']),OTHER]){
      const {page,ctx}=await openCurrent({user});
      await page.evaluate(()=>confirmArchivePatient('p1','Test Person01'));await page.click('text=Delete permanently instead');await page.click('text=Yes, delete');
      await until(()=>page.evaluate(()=>window.__queries.some(q=>q.op==='delete'&&q.table==='patients')),4000,'deleted');await ctx.close();
    }
  });
  await test('Staff access: the current version — direct links, the Handover in its own tab, Quick Look, and pages only 2027 has',async()=>{
    const say=async(opt,hash)=>{const r=await openCurrent(opt,hash);const at=await r.page.evaluate(()=>[document.querySelector('.page.active')?.id||'',document.getElementById('sa-note')?.textContent||'',document.getElementById('sa-block')?.textContent||'',document.body.className]);await r.ctx.close();return at;};
    let at=await say({user:added(['ordering','esrf'])},'#tab=handover');eq(at[0],'page-ordering','a link to a closed page: their first page');assert(/not open/.test(at[1]),'said');
    at=await say({user:added(['ordering','esrf'])},'#handover');eq(at[0],'page-ordering','the Handover tab too');assert(/not open/.test(at[1])&&!/ho-only/.test(at[3]),'with the menu still there');
    at=await say({user:added(['ordering'])},'#patient=p1');eq(at[0],'page-ordering','and a patient’s record');assert(/not open/.test(at[1]),'said');
    at=await say({user:added(['handover'])},'#handover');eq(at[0],'page-handover','ticked: it opens');assert(/ho-only/.test(at[3]),'in its own tab');
    at=await say({user:added(['overtime'])});eq(at[0],'page-roster','Overtime is part of the Monthly Roster here');
    at=await say({user:added(['library','analytics'])});eq(at[0],'page-profile','only pages of 2027: My Profile');
    // Quick Look on a phone, with and without the tick (its page is inside a frame of its own).
    const phone={viewport:{width:390,height:844},mobile:true,touch:true};
    for(const [keys,open] of [[['handover','phone'],true],[['handover'],false],[['phone'],true]]){
      const {page,ctx}=await newPage({user:added(keys),at:BEFORE_LAUNCH,...phone});await page.goto(BASE+'/quick-look/');
      const f=await until(()=>page.frames().find(x=>/index\.html\?phoneFrame=quick-look/.test(x.url())),12000,'the frame');
      await f.waitForFunction(()=>document.getElementById('sa-block')||document.querySelector('#page-phone.active #pl-body input,#page-phone.active input'),null,{timeout:15000});
      eq(await f.evaluate(()=>!!document.getElementById('sa-block')),!open,'Quick Look with '+keys);
      if(!open)assert(/not open for your account/.test(await f.textContent('#sa-block')),'said');await ctx.close();
    }
  });
  await test('Staff access: the ticks change while the current version is open — the menu follows within five minutes, a closed page is left',async()=>{
    const {page,ctx}=await newPage({user:added(NONCORE)});await page.clock.install({time:new Date(BEFORE_LAUNCH)});
    await page.goto(CURRENT+'?stay=1');await page.waitForFunction(()=>window.clinicStarted,null,{timeout:20000});
    await page.evaluate(()=>switchTab('handover'));
    const give=async ticks=>{await page.evaluate(u=>{window.__AUTH.user=u;sessionStorage.setItem('__testUser',JSON.stringify(u));},added(ticks));await page.clock.runFor(5*60*1000+500);};
    await give([...NONCORE,'ordering']);
    await until(()=>page.evaluate(()=>!!document.querySelector('#tabs-primary [data-group="ordering"]')),4000,'one more area');eq(await page.evaluate(()=>document.querySelector('.page.active')?.id),'page-handover','still on the Handover');
    await page.evaluate(()=>{window.__before=true;});await give(['appointments']);
    await page.waitForFunction(()=>!window.__before&&window.clinicStarted,null,{timeout:20000});   // started again
    await until(()=>page.evaluate(()=>document.querySelector('.page.active')?.id==='page-appointments'),6000,'their first page');await noted(page);
    eq(await page.$$eval('#tabs-primary [data-group]',x=>x.map(t=>t.dataset.group)),['appointments'],'only that area');await ctx.close();
    // Somebody with fewer pages signs in on a computer where another nurse worked: nothing of theirs is left.
    const two=await openCurrent({user:OTHER});await two.page.evaluate(u=>{sessionStorage.setItem('__testUser',JSON.stringify(u));window.__before=true;},added(['ordering']));
    await two.page.evaluate(async()=>{await doLogout();window.__AUTH.user=JSON.parse(sessionStorage.getItem('__testUser'));document.getElementById('li-email').value='x@example.test';document.getElementById('li-pass').value='x';doLogin();});
    await two.page.waitForFunction(()=>!window.__before&&window.clinicStarted,null,{timeout:20000});
    eq(await two.page.evaluate(()=>document.querySelector('.page.active')?.id),'page-ordering','started again, on their page');await two.ctx.close();
  });

  /* ===== Every page is set out in the same order (build 1160) ===== */
  // One title line with the page's own buttons beside it, one scroll bar, nothing off the side, nothing twice, no blank button.
  const SIZES=[[1536,730],[1280,720],[860,900],[390,844]];
  const layoutDb=db=>{const t=i=>db.patients.find(p=>p.id==='p'+i),W=['SAU2','SW2','Ortho 2','W/Land','ITU','MAU'];
    for(let i=5;i<=10;i++){Object.assign(t(i),{followup_status:'active',deceased_date:null,reversal_date:null,is_inpatient:true,inpatient_ward:W[i-5],inpatient_bed:String(i),inpatient_since:addDay(TODAY,-3),surgery_date:addDay(TODAY,-3),inpatient_nurse_notes:'A made-up note that takes more than one line in the column of the appliance',discharge_letter:''});
      db.clinical_records.push({id:'ly'+i,patient_id:'p'+i,kind:'episode',title:'Inpatient episode',record_date:addDay(TODAY,-3),is_current:true,discharge_date:null,created_at:addDay(TODAY,-3)+'T08:00:00Z'});}
    db.clinic_orders=[{week_ending:TODAY,status:'sent'}];};
  const allTabs=()=>{const source=fs.readFileSync(path.join(ROOT,'index.html'),'utf8'),spec=source.slice(source.indexOf('const TAB_GROUPS=['),source.indexOf('const TAB_LABELS='));
    return [...new Set(vm.runInNewContext(spec+'; TAB_GROUPS').flatMap(g=>g.pages.map(p=>p.tab)))].filter(t=>!['help','bell','profile','phone','home','connect'].includes(t)).concat('overtime');};
  for(const [w,hi] of SIZES)await test('every page is set out in the same order, in the whole window: one title line, one scroll bar, nothing cut off ('+w+' wide)',async()=>{
    const bad=[],tabs=allTabs();assert(tabs.length>=28,'the pages of the app: '+tabs.length);
    const visit=async(list,n)=>{
      const {page,ctx,errors}=await newPage({viewport:{width:w,height:hi},tweak:layoutDb});await openWs(page);
      for(const tab of list){
        const before=errors.length;await page.evaluate(h=>{location.hash=h;},'#page='+tab);
        const shown=await page.waitForSelector('#ws-frame-host.is-shown:not(.is-loading) iframe',{timeout:15000}).then(x=>x.contentFrame(),()=>null);
        if(!shown){bad.push(tab+': did not open');continue;}
        await innerReady(page);await until(()=>page.evaluate(t=>(document.querySelector('#ws-frame-host iframe').dataset.page||'')===t,tab),8000,tab).catch(()=>{});
        await shown.waitForSelector('.page.active',{state:'attached',timeout:8000}).catch(()=>{});await page.waitForTimeout(650);
        const outer=await page.evaluate(()=>{const h=document.querySelector('#v2-h1').getBoundingClientRect(),fr=document.querySelector('#ws-frame-host iframe').getBoundingClientRect(),d=document.documentElement;
          return {side:d.scrollWidth-innerWidth,down:d.scrollHeight-innerHeight,line:document.getElementById('ws-frame-host').classList.contains('is-line'),title:document.querySelector('#v2-h1').textContent,h1:Math.round(h.height),top:Math.round(fr.top),headTop:Math.round(h.top)};});
        const inner=await shown.evaluate(()=>{
          const d=document.documentElement,p=document.querySelector('.page.active'),on=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility==='visible'&&+s.opacity>0;};
          const head=p.querySelector('.phdr,.ord-topbar'),buttons=[...p.querySelectorAll('button')].filter(on);
          const rgb=c=>{const m=/rgba?\(([^)]+)\)/.exec(c);return m?m[1].split(',').map(Number):[255,255,255,0];};
          const back=e=>{for(;e;e=e.parentElement){const c=rgb(getComputedStyle(e).backgroundColor);if(c.length<4||c[3]>.5)return c;if(getComputedStyle(e).backgroundImage!=='none')return null;}return [255,255,255];};
          const lum=c=>{const f=c.slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4);});return .2126*f[0]+.7152*f[1]+.0722*f[2];};
          const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
          const blank=buttons.filter(b=>{const t=b.textContent.trim();if(!t||b.querySelector('svg,img')&&!/\w/.test(t))return false;const bg=back(b);return bg&&ratio(rgb(getComputedStyle(b).color),bg)<2;}).map(b=>b.textContent.trim().slice(0,24));
          const inHead=head?[...head.querySelectorAll('button')].filter(on):[],names=inHead.map(b=>b.textContent.replace(/\s+/g,' ').trim()).filter(x=>/[a-z]{4}/i.test(x));
          const mids=inHead.map(b=>{const r=b.getBoundingClientRect();return Math.round((r.top+r.bottom)/2);});
          const off=[...p.querySelectorAll('button,input,select,textarea')].filter(on).filter(e=>{const r=e.getBoundingClientRect();if(r.left>=-1&&r.right<=innerWidth+1)return false;
            for(let x=e.parentElement;x&&x!==p;x=x.parentElement){const o=getComputedStyle(x).overflowX;if((o==='auto'||o==='scroll')&&x.scrollWidth>x.clientWidth+1)return false;}return true;}).map(e=>(e.textContent||e.id||e.type||'').trim().slice(0,24));
          // One size for the boxes of a page, no button with its words cut, and none behind the edge of a part that moves sideways (only the wide grids may do that).
          const words=e=>(e.textContent||e.id||e.type||'').replace(/\s+/g,' ').trim().slice(0,24);
          const sizes=innerWidth<480?[]:[...p.querySelectorAll('input:not([type=checkbox],[type=radio],[type=file],[type=hidden]),select')].filter(on).filter(e=>!e.closest('tbody')&&e.id!=='pd-order'&&Math.abs(e.getBoundingClientRect().height-38)>1).map(e=>(e.id||words(e))+' '+Math.round(e.getBoundingClientRect().height));
          const cut=buttons.filter(b=>b.scrollWidth>b.clientWidth+1).map(words);
          const behind=/page-(patients|roster|appointments|siting-book|annual-report)$/.test(p.id)?[]:buttons.filter(b=>{const r=b.getBoundingClientRect();for(let x=b.parentElement;x&&x!==p;x=x.parentElement){if(/auto|scroll|hidden/.test(getComputedStyle(x).overflowX)&&r.right>x.getBoundingClientRect().right+1)return true;}return false;}).map(words);
          return {side:d.scrollWidth-d.clientWidth,page:p.id,blank,off,sizes,cut,behind,head:head&&on(head)?Math.round(head.getBoundingClientRect().height):0,
            refresh:buttons.filter(b=>/^(↻|⟳)?\s*Refresh( data)?$/i.test(b.textContent.trim())).length,twice:names.filter((x,i)=>names.indexOf(x)!==i),lines:new Set(mids.map(m=>Math.round(m/12))).size};}).catch(e=>({error:String(e).slice(0,120)}));
        const wrong=[];
        if(inner.error)wrong.push(inner.error);
        if(outer.side>0||inner.side>2)wrong.push('sideways '+outer.side+'/'+inner.side);
        if(w>=761&&outer.down>1)wrong.push('a second scroll bar: '+outer.down);
        if(w>=1200&&outer.line&&outer.headTop<outer.top-4)wrong.push('the title is not on the line of its buttons');
        if(w>=1536&&inner.head>60)wrong.push('the title line is '+inner.head+' high');
        if(w>=1536&&inner.lines>1)wrong.push('the buttons of the title line are on '+inner.lines+' lines');
        if((inner.blank||[]).length)wrong.push('words that cannot be read: '+inner.blank);
        if((inner.off||[]).length)wrong.push('off the screen: '+inner.off.slice(0,4));
        if((inner.sizes||[]).length)wrong.push('a box of another size: '+inner.sizes.slice(0,4));
        if((inner.cut||[]).length)wrong.push('words cut: '+inner.cut.slice(0,4));
        if((inner.behind||[]).length)wrong.push('behind the edge: '+inner.behind.slice(0,4));
        if(inner.refresh)wrong.push('a second Refresh');
        if((inner.twice||[]).length)wrong.push('twice: '+inner.twice);
        if(errors.length>before)wrong.push('error '+errors.slice(before));
        if(wrong.length)bad.push(tab+': '+wrong.join('; '));
      }
      await ctx.close();
    };
    // Three windows side by side: nearly all of the time goes on waiting for each page to fill in.
    await Promise.all([0,1,2].map(k=>visit(tabs.filter((_,i)=>i%3===k),k)));
    eq(bad.sort(),[],'pages to put in order');
  });
  await test('Monthly Roster: the whole month is on the screen of a computer; on a phone the names stay and the buttons of the day’s patients can be reached',async()=>{
    for(const [w,hi] of [[1536,730],[1280,720]]){
      const {page,ctx}=await newPage({viewport:{width:w,height:hi},tweak:layoutDb});await openWs(page);await menuPage(page,'roster');const f=await innerReady(page);await innerShown(page,'roster');await f.waitForSelector('.rt .td-name');
      const r=await f.evaluate(()=>{const x=document.querySelector('.rt').closest('.roster-wrap')||document.querySelector('.rt').parentElement,last=[...document.querySelectorAll('.rt thead tr:first-child th,.rt thead th')].map(e=>e.getBoundingClientRect().right);
        return {wide:x.scrollWidth-x.clientWidth,last:Math.round(Math.max(...last)),inner:innerWidth,names:[...document.querySelectorAll('.rt .td-name')].slice(0,3).map(e=>e.textContent.trim()),role:getComputedStyle(document.querySelector('.rt .td-name[data-role]'),'::after').content};});
      assert(r.wide<=1&&r.last<=r.inner,w+' px: every day of the month is on the screen: '+JSON.stringify(r));assert(/Nurse|Manager/.test(r.role),'the role is under the name: '+r.role);await ctx.close();
    }
    const {page,ctx}=await newPage({viewport:{width:390,height:844},tweak:layoutDb});await openWs(page);await menuPage(page,'roster');const f=await innerReady(page);await innerShown(page,'roster');await f.waitForSelector('.rt .td-name');
    await f.evaluate(()=>{const b=document.querySelector('.rt').closest('.roster-wrap')||document.querySelector('.rt').parentElement;b.scrollLeft=300;});await page.waitForTimeout(150);
    assert(await f.evaluate(()=>{const r=document.querySelector('.rt tbody .td-name').getBoundingClientRect();return r.left>=-1&&r.right>60;}),'the names stay in view');
    await f.waitForSelector('.pt-row',{timeout:10000}).catch(()=>{});
    const out=await f.evaluate(()=>[...document.querySelectorAll('.pt-row button,.pt-row .pt-nurse')].filter(e=>e.offsetWidth).filter(e=>{const r=e.getBoundingClientRect();return r.left<-1||r.right>innerWidth+1;}).length);eq(out,0,'nothing of the day’s patients runs off the screen');
    await ctx.close();
  });
  await browser.close();if(british)await british.close();server.kill();
  const failed=results.filter(r=>!r.ok);
  console.log('\n'+(results.length-failed.length)+' passed, '+failed.length+' failed, '+results.length+' total');
  process.exit(failed.length?1:0);
})().catch(e=>{console.error(e);try{server&&server.kill();}catch(_){}process.exit(1);});
