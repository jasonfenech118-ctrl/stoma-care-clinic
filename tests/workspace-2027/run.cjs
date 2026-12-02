// Stoma Roster 2027 — browser tests (real Chromium via Playwright).
// Synthetic data only (tests/workspace-2027/fixtures.js). Supabase is replaced
// by tests/workspace-2027/sbstub.js; nothing reaches the real database.
//   node tests/workspace-2027/run.cjs            (needs: npm i playwright)
'use strict';
const {chromium}=require('playwright');
const path=require('path'),http=require('http'),{spawn}=require('child_process');
const ROOT=path.resolve(__dirname,'../..');
const PORT=Number(process.env.WS_TEST_PORT||8790);
const BASE='http://127.0.0.1:'+PORT;
const STUB=path.join(__dirname,'sbstub.js');
const fixtures=require('./fixtures.js');
const localToday=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const TODAY=localToday();
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
const OTHER={id:'00000000-0000-4000-8000-000000000099',email:'nurse.test@example.test',user_metadata:{full_name:'Test Nurse'}};
const PAGE=BASE+'/prototypes/workspace-2027.html';
const PREF='sr2027-pref:'+JASON.id;
const IDS=['registry','handover','appointments','intelligence','holistic','service'];

/* ---------- tiny harness ---------- */
const results=[];let browser,server;
async function test(name,fn){
  const t0=Date.now();
  try{await fn();results.push({name,ok:true});console.log('PASS',name,'('+(Date.now()-t0)+' ms)');}
  catch(e){results.push({name,ok:false,err:e});console.log('FAIL',name,'\n   ',String(e&&e.stack||e).split('\n').slice(0,4).join('\n    '));}
}
function assert(c,msg){if(!c)throw new Error(msg||'assertion failed');}
function eq(a,b,msg){if(JSON.stringify(a)!==JSON.stringify(b))throw new Error((msg||'not equal')+': got '+JSON.stringify(a)+', want '+JSON.stringify(b));}
async function until(fn,ms,msg){const end=Date.now()+(ms||5000);let last;while(Date.now()<end){try{last=await fn();if(last)return last;}catch(e){last=e;}await new Promise(r=>setTimeout(r,50));}throw new Error((msg||'timed out')+(last instanceof Error?': '+last.message:''));}

async function newPage(opt={}){
  const ctx=await browser.newContext({viewport:opt.viewport||{width:1280,height:800},reducedMotion:opt.motion||'reduce',hasTouch:!!opt.touch,isMobile:!!opt.mobile});
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{const u=r.request().url();if(/supabase-js/.test(u))return r.fulfill({path:STUB,contentType:'text/javascript'});return r.abort();});
  const db=fixtures(TODAY);
  await ctx.addInitScript(([db,user,delay,first])=>{
    window.__DB=db;
    // The signed-in account survives reloads within a test (like a real session).
    let u;try{const s=sessionStorage.getItem('__testUser');u=s?JSON.parse(s):undefined;}catch(e){}
    window.__AUTH={user:u===undefined?user:u};
    window.__DELAY=delay||0;
    if(first)for(const [k,v] of Object.entries(first)){try{if(!sessionStorage.getItem('__seeded'))localStorage.setItem(k,v);}catch(e){}}
    try{sessionStorage.setItem('__seeded','1');}catch(e){}
  },[db,opt.user===undefined?JASON:opt.user,opt.delay||0,opt.storage||null]);
  const page=await ctx.newPage();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource|net::ERR/.test(m.text()))errors.push('console: '+m.text());});
  return {ctx,page,errors,db};
}
async function openWs(page,url){await page.goto(url||PAGE);await page.waitForSelector('.ws-card',{timeout:8000});await page.waitForFunction(()=>![...document.querySelectorAll('.ws-kpis')].some(k=>/Loading/.test(k.textContent)),null,{timeout:8000});}
const order=page=>page.$$eval('.ws-card',cs=>cs.map(c=>c.dataset.card));
const noHScroll=page=>page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1);
const bodyText=page=>page.evaluate(()=>document.body.innerText);
async function openCard(page,id){await page.click('[data-card="'+id+'"] .ws-open');await page.waitForSelector('.ws-panel h1');}
async function touchDrag(page,from,to,steps,cancel){
  const c=await page.context().newCDPSession(page);
  const pt=(x,y)=>[{x:Math.round(x),y:Math.round(y),id:1}];
  await c.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:pt(from.x,from.y)});
  for(let i=1;i<=steps;i++)await c.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:pt(from.x+(to.x-from.x)*i/steps,from.y+(to.y-from.y)*i/steps)});
  await c.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:cancel?[]:[]});
  await page.waitForTimeout(150);
}
const center=async(page,sel)=>{const b=await page.locator(sel).boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2};};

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
  browser=await chromium.launch();

  /* ===== access and sessions ===== */
  await test('loads for Jason without errors and shows six cards with live figures',async()=>{
    const {page,errors,ctx}=await newPage();await openWs(page);
    eq((await order(page)).length,6,'cards');
    assert((await page.textContent('[data-card="registry"] .ws-kpis')).includes('61'),'registry count from the database');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('another nurse is refused, loads no data and is sent back to the current version',async()=>{
    const {page,ctx}=await newPage({user:OTHER});
    await page.route(/index\.html/,r=>r.fulfill({body:'<!doctype html><title>current</title><p>current version</p>',contentType:'text/html'}));
    await page.goto(PAGE);
    await until(()=>page.textContent('#ws-gate').then(t=>/Private preview/.test(t)),4000,'refusal shown');
    eq(await page.$$eval('.ws-card',c=>c.length),0,'no cards');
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
    const {page,ctx}=await newPage();await openWs(page);await openCard(page,'registry');
    await until(()=>bodyText(page).then(t=>/Test Person01/.test(t)),4000,'patients shown');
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
    assert(!/Test Person|61/.test(await page.textContent('#workspace')),'workspace cleared');await ctx.close();
    ({page,ctx}=await newPage());await openWs(page);
    await page.evaluate(()=>window.dispatchEvent(new StorageEvent('storage',{key:'sb-gkixdimdmechujeqzfkl-auth-token',newValue:null})));
    await until(()=>page.isHidden('#ws-app'),2000,'locked after other-tab sign-out');await ctx.close();
  });
  await test('another account signing in on the same device closes the preview',async()=>{
    const {page,ctx}=await newPage();await page.route(/index\.html/,r=>r.fulfill({body:'ok',contentType:'text/html'}));await openWs(page);
    await page.evaluate(o=>window.__authEmit('SIGNED_IN',{user:o}),OTHER);
    await until(()=>page.textContent('#ws-gate').then(t=>/Private preview/.test(t)),2000,'closed for other account');
    assert(!/Test Person/.test(await bodyText(page)),'no data left');await ctx.close();
  });
  await test('data that arrives after sign-out is discarded',async()=>{
    const {page,ctx}=await newPage({delay:600});await page.goto(PAGE);
    await page.waitForSelector('.ws-card');
    await page.evaluate(()=>window.__authEmit('SIGNED_OUT',null));
    await page.waitForTimeout(1500);
    assert(!/Test Person|\b61\b/.test(await page.textContent('#workspace')),'late results not shown');await ctx.close();
  });

  /* ===== navigation ===== */
  await test('opens every workspace, returns to the dashboard and restores focus',async()=>{
    const {page,errors,ctx}=await newPage();await openWs(page);
    for(const id of IDS){
      await openCard(page,id);
      eq(await page.evaluate(()=>document.activeElement&&document.activeElement.tagName),'H1','focus on the workspace heading');
      await page.click('text=← Dashboard');await page.waitForSelector('.ws-card');
      eq(await page.evaluate(()=>document.activeElement&&document.activeElement.closest('[data-card]')&&document.activeElement.closest('[data-card]').dataset.card),id,'focus back on the card');
    }
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('previous workspace and browser back keep each page as it was',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await openCard(page,'registry');
    await page.fill('input[aria-label="Search patients"]','Person0');await page.selectOption('select[aria-label="Follow-up status"]','Active follow-up');
    const count=await page.textContent('.ws-panel [role=status]');
    await page.click('.ws-row >> nth=0');await page.waitForSelector('text=Open the full record in the current version');
    await page.click('text=‹ Previous workspace');await page.waitForSelector('input[aria-label="Search patients"]');
    eq(await page.inputValue('input[aria-label="Search patients"]'),'Person0','search kept');
    eq(await page.textContent('.ws-panel [role=status]'),count,'filtered list kept');
    await page.click('.ws-related >> text=Clinical handover');await page.waitForSelector('text=Outstanding nursing actions');
    await page.goBack();await page.waitForSelector('input[aria-label="Search patients"]');
    eq(await page.inputValue('input[aria-label="Search patients"]'),'Person0','kept after browser back');
    await page.goBack();await page.waitForSelector('.ws-card');eq(await page.evaluate(()=>WS2027._state().current),null,'one more Back reaches the dashboard');
    await ctx.close();
  });
  await test('repeated navigation stays stable (no errors, no piled-up pages)',async()=>{
    const {page,errors,ctx}=await newPage();await openWs(page);
    for(let i=0;i<18;i++){const id=IDS[i%6];await openCard(page,id);await page.click('.ws-related button >> nth=0');await page.waitForSelector('.ws-panel h1');await page.click('text=← Dashboard');await page.waitForSelector('.ws-card');}
    eq(await page.$$eval('#workspace > *',x=>x.length),1,'one view in the workspace');
    eq(await page.evaluate(()=>WS2027._state().stack.length),0,'history cleared at the dashboard');
    eq(errors,[],'page errors');await ctx.close();
  });
  await test('a direct link opens a workspace with the dashboard underneath',async()=>{
    const {page,ctx}=await newPage();await page.goto(PAGE+'#holistic=p5');await page.waitForSelector('text=Open the full record in the current version');
    assert(/Test Person05/.test(await page.textContent('.ws-panel h1')),'patient title');
    await page.goBack();await page.waitForSelector('.ws-card');await ctx.close();
  });

  /* ===== layout ===== */
  await test('desktop drag-and-drop reorders and saves the layout',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await page.click('#edit');
    // A real mouse drag: press on the handle, move in steps, release over the target.
    const a=await page.locator('[data-card="registry"] .drag-handle').boundingBox(),t=await page.locator('[data-card="service"]').boundingBox();
    await page.mouse.move(a.x+10,a.y+10);await page.mouse.down();await page.mouse.move(a.x+30,a.y+30,{steps:5});
    await page.mouse.move(t.x+t.width/2,t.y+t.height/2,{steps:12});await page.mouse.up();await page.waitForTimeout(150);
    eq((await order(page))[5],'registry','registry moved to the end');
    const saved=await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).layout.tiles.map(t=>t.id),PREF);eq(saved[5],'registry','saved');
    await page.reload();await openWs(page);eq((await order(page))[5],'registry','kept after reload');await ctx.close();
  });
  await test('touch dragging reorders (press, move, release)',async()=>{
    const {page,ctx}=await newPage({touch:true,mobile:true,viewport:{width:820,height:1180}});await openWs(page);await page.click('#edit');
    await touchDrag(page,await center(page,'[data-card="registry"] .drag-handle'),await center(page,'[data-card="appointments"]'),8);
    eq((await order(page)).indexOf('registry'),2,'registry now third');await ctx.close();
  });
  await test('touch gesture cancelled or too small does not move anything',async()=>{
    const {page,ctx}=await newPage({touch:true,mobile:true,viewport:{width:820,height:1180}});await openWs(page);await page.click('#edit');
    const before=await order(page);
    await touchDrag(page,await center(page,'[data-card="registry"] .drag-handle'),await center(page,'[data-card="appointments"]'),6,true);
    eq(await order(page),before,'cancel leaves the order');
    eq(await page.$$eval('.dragging,.drop-target',x=>x.length),0,'no drag styling left');
    const a=await center(page,'[data-card="registry"] .drag-handle');
    await touchDrag(page,a,{x:a.x+5,y:a.y+4},2);
    eq(await order(page),before,'a 6 px wobble is not a drag');await ctx.close();
  });
  await test('keyboard moves cards (arrow keys, Home, End, Earlier / Later)',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await page.click('#edit');
    await page.focus('[data-card="registry"] .drag-handle');await page.keyboard.press('ArrowRight');
    eq((await order(page)).indexOf('registry'),1,'arrow right');
    eq(await page.evaluate(()=>document.activeElement.closest('[data-card]').dataset.card),'registry','focus follows the card');
    await page.keyboard.press('End');eq((await order(page)).indexOf('registry'),5,'End');
    await page.keyboard.press('Home');eq((await order(page)).indexOf('registry'),0,'Home');
    await page.click('[aria-label="Move Patient registry later"]');eq((await order(page)).indexOf('registry'),1,'Later button');
    assert(/moved to position 2 of 6/.test(await page.textContent('#status')),'announced');await ctx.close();
  });
  await test('cards resize (width and height) and keep their size',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await page.click('#edit');
    await page.click('[data-card="handover"] [data-resize="w"]');eq(await page.getAttribute('[data-card="handover"]','data-size'),'2','medium');
    await page.click('[data-card="handover"] [data-resize="w"]');eq(await page.getAttribute('[data-card="handover"]','data-size'),'4','full width');
    await page.click('[data-card="handover"] [data-resize="h"]');eq(await page.getAttribute('[data-card="handover"]','data-h'),'2','tall');
    const w=(await page.locator('[data-card="handover"]').boundingBox()).width;assert(w>1000,'full width really spans the row ('+w+')');
    await page.reload();await openWs(page);eq(await page.getAttribute('[data-card="handover"]','data-size'),'4','kept');eq(await page.getAttribute('[data-card="handover"]','data-h'),'2','kept');
    await ctx.close();
  });
  await test('layout follows the account to another device',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await page.click('#edit');
    await page.focus('[data-card="service"] .drag-handle');await page.keyboard.press('Home');
    await until(()=>page.evaluate(()=>(window.__metaWrites||0)>0),3000,'account copy written');
    const meta=await page.evaluate(()=>window.__AUTH.user.user_metadata);
    assert(meta.full_name==='Test Jason','existing account details kept');
    await ctx.close();
    const fresh=await newPage({user:Object.assign({},JASON,{user_metadata:meta})});await openWs(fresh.page);
    eq((await order(fresh.page))[0],'service','layout from the account on a new device');await fresh.ctx.close();
  });
  await test('corrupted saved preferences fall back safely',async()=>{
    let {page,errors,ctx}=await newPage({storage:{[PREF]:'{not json'}});await openWs(page);
    eq(await order(page),IDS,'default layout');eq(errors,[],'no errors');await ctx.close();
    ({page,errors,ctx}=await newPage({storage:{[PREF]:JSON.stringify({layout:{version:2,tiles:[{id:'bogus'},{id:'service',w:9,h:7},{id:'service'},{id:'registry',w:2}]}})}}));await openWs(page);
    eq((await order(page)).slice(0,2),['service','registry'],'valid part kept');eq((await order(page)).length,6,'missing cards added');
    eq(await page.getAttribute('[data-card="service"]','data-size'),'1','bad width repaired');
    assert(/repaired/.test(await page.textContent('#status')),'repair announced');eq(errors,[],'no errors');await ctx.close();
    ({page,errors,ctx}=await newPage({storage:{[PREF]:JSON.stringify({layout:{version:99,tiles:'x'}})}}));await openWs(page);
    eq(await order(page),IDS,'unknown version → default');assert(/could not be read/.test(await page.textContent('#status')),'explained');await ctx.close();
  });
  await test('reset layout restores the default',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await page.click('#edit');
    await page.focus('[data-card="registry"] .drag-handle');await page.keyboard.press('End');
    await page.click('#reset');eq(await order(page),IDS,'default order');
    eq(await page.getAttribute('[data-card="intelligence"]','data-size'),'2','default sizes');await ctx.close();
  });

  /* ===== responsive, keyboard, accessibility, motion ===== */
  await test('no sideways scrolling at 320–1920 px, on the dashboard and every workspace',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    for(const w of [320,375,414,768,1024,1366,1920]){
      await page.setViewportSize({width:w,height:900});
      assert(await noHScroll(page),'dashboard at '+w);
      for(const id of IDS){await openCard(page,id);await page.waitForTimeout(150);assert(await noHScroll(page),id+' at '+w);await page.click('text=← Dashboard');await page.waitForSelector('.ws-card');}
    }
    await page.setViewportSize({width:320,height:900});await page.click('#edit');assert(await noHScroll(page),'edit mode at 320');
    await ctx.close();
  });
  await test('keyboard only: skip link, open with Enter, Escape back, tabs with arrow keys',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    await page.keyboard.press('Tab');eq(await page.evaluate(()=>document.activeElement.className),'skip-link','skip link first');
    await page.focus('[data-card="intelligence"] .ws-open');await page.keyboard.press('Enter');await page.waitForSelector('[role=tab]');
    await page.focus('[role=tab][aria-selected=true]');await page.keyboard.press('ArrowRight');
    eq(await page.getAttribute('[role=tab][aria-selected=true]','data-cat'),'demographics','arrow moves the tab');
    await page.keyboard.press('End');eq(await page.getAttribute('[role=tab][aria-selected=true]','data-cat'),'quality','End');
    await page.keyboard.press('Escape');await page.waitForSelector('.ws-card');
    eq(await page.evaluate(()=>document.activeElement.closest('[data-card]').dataset.card),'intelligence','focus restored');
    await openCard(page,'registry');await page.waitForSelector('.ws-row');await page.focus('.ws-row');await page.keyboard.press('Enter');
    await page.waitForSelector('text=Open the full record in the current version');await ctx.close();
  });
  await test('accessibility checks on every view (names, labels, headings, ids, focus order)',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    const audit=()=>page.evaluate(()=>{
      const out=[],vis=el=>!!(el.offsetWidth||el.offsetHeight||el.getClientRects().length);
      document.querySelectorAll('button,a[href],[role=tab],[role=button]').forEach(el=>{if(!vis(el))return;const n=(el.getAttribute('aria-label')||el.textContent||'').trim();if(!n)out.push('unnamed '+el.outerHTML.slice(0,80));});
      document.querySelectorAll('input,select,textarea').forEach(el=>{if(!vis(el))return;if(!el.getAttribute('aria-label')&&!el.closest('label')&&!(el.id&&document.querySelector('label[for="'+el.id+'"]')))out.push('unlabelled '+el.outerHTML.slice(0,80));});
      const ids=[...document.querySelectorAll('[id]')].map(e=>e.id);ids.filter((x,i)=>ids.indexOf(x)!==i).forEach(x=>out.push('duplicate id '+x));
      document.querySelectorAll('[tabindex]').forEach(el=>{if(+el.getAttribute('tabindex')>0)out.push('positive tabindex');});
      if(document.querySelectorAll('main').length!==1)out.push('main landmark');
      if(document.querySelector('.ws-panel')&&document.querySelectorAll('.ws-panel h1').length!==1)out.push('one h1 per workspace');
      if(!document.documentElement.lang)out.push('lang');
      return out;});
    eq(await audit(),[],'dashboard');
    await page.click('#edit');eq(await audit(),[],'edit mode');await page.click('#edit');
    for(const id of IDS){await openCard(page,id);await page.waitForTimeout(250);eq(await audit(),[],id);await page.click('text=← Dashboard');await page.waitForSelector('.ws-card');}
    await ctx.close();
  });
  await test('reduced motion: no animations; otherwise the card grows into the workspace',async()=>{
    let {page,ctx}=await newPage({motion:'reduce'});await openWs(page);await openCard(page,'registry');
    eq(await page.evaluate(()=>document.querySelector('.ws-panel').getAnimations().length),0,'no animation when reduced');await ctx.close();
    ({page,ctx}=await newPage({motion:'no-preference'}));await openWs(page);
    await page.click('[data-card="registry"] .ws-open');
    const n=await page.evaluate(()=>document.querySelector('.ws-panel').getAnimations().length);assert(n>0,'card-to-workspace animation runs');
    await page.waitForTimeout(400);
    eq(await page.evaluate(()=>getComputedStyle(document.querySelector('.ws-panel')).transform),'none','animation ends in place');await ctx.close();
  });

  /* ===== clinical content (read-only, synthetic) ===== */
  await test('clinical intelligence: figures match the records, drill-down lists the right patients',async()=>{
    const {page,ctx,db}=await newPage();await openWs(page);await openCard(page,'intelligence');
    const metric=label=>page.locator('.ws-metric',{has:page.locator('h3',{hasText:new RegExp('^'+label+'$')})});
    await page.click('[role=tab][data-cat="quality"]');await page.waitForSelector('.ws-metric');
    const noDob=db.patients.filter(p=>!p.date_of_birth).length;
    eq(await metric('No date of birth').locator('.ws-value').textContent(),String(noDob),'no date of birth');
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
    await ctx.close();
  });
  await test('handover: outstanding actions from Schedule 5, letters and flange changes',async()=>{
    const {page,ctx}=await newPage();await openWs(page);await openCard(page,'handover');await page.waitForSelector('text=Outstanding nursing actions');
    const t=await page.textContent('.ws-panel');
    assert(/Outstanding nursing actions \(7\)/.test(t),'7 actions');assert(/Flange change due .*\(overdue\)/.test(t),'overdue flange change');
    assert(/Inpatient reviews \(4\)/.test(t),'4 inpatients');await ctx.close();
  });
  await test('appointments: clinic day, double booking and awaiting list',async()=>{
    const {page,ctx,db}=await newPage();await openWs(page);await openCard(page,'appointments');await page.waitForSelector('text=Possible double bookings');
    const t=await page.textContent('.ws-panel');
    assert(/Possible double bookings \(1\)/.test(t),'one double booking');
    const month=TODAY.slice(0,7),booked=new Set(db.appointments.filter(a=>a.appt_date>=TODAY&&a.status==='booked').map(a=>a.patient_id));
    const awaiting=db.patients.filter(p=>p.followup_status==='active'&&!p.deceased_date&&p.followup_due_month&&p.followup_due_month<=month&&!booked.has(p.id)).length;
    assert(new RegExp('Awaiting an appointment \\('+awaiting+'\\)').test(t),'awaiting = '+awaiting);
    assert(/2 appointments/.test(t),'today has 2 appointments');await ctx.close();
  });
  await test('patient workspace: stomas, timeline, records, letters, link to the full record',async()=>{
    const {page,ctx}=await newPage();await page.goto(PAGE+'#holistic=p5');await page.waitForSelector('text=Open the full record in the current version');
    const t=await page.textContent('.ws-panel');
    assert(/Stomas and operations \(2\)/.test(t),'two stomas');assert(/Mucus Fistula/.test(t),'later stoma');
    assert(/Discharge letter/.test(t)&&/Test letter to GP/.test(t),'letters and correspondence');
    assert(/loop ileostomy/i.test(t),'operation note in the clinic wording');
    eq(await page.getAttribute('text=Open the full record in the current version','href'),'../index.html?stay=1#patient=p5','link to the full record');
    await page.selectOption('select[aria-label="Show in the timeline"]','Stoma');
    const items=await page.$$eval('.ws-timeline li',l=>l.map(x=>x.textContent));assert(items.length&&items.every(x=>/Stoma/.test(x)),'timeline filter');
    await ctx.close();
  });
  await test('read-only: browsing everything only ever reads',async()=>{
    const {page,ctx}=await newPage();await openWs(page);
    for(const id of IDS){await openCard(page,id);await page.waitForTimeout(250);await page.click('text=← Dashboard');await page.waitForSelector('.ws-card');}
    await openCard(page,'intelligence');for(const c of ['overview','demographics','surgical','complications','appliances','investigations','nursing','service','quality']){await page.click('[role=tab][data-cat="'+c+'"]');await page.waitForTimeout(120);}
    await page.click('text=← Dashboard');await page.waitForSelector('.ws-card');
    await openCard(page,'registry');await page.waitForSelector('.ws-row');await page.click('.ws-row >> nth=4');await page.waitForSelector('text=Open the full record in the current version');
    const ops=await page.evaluate(()=>[...new Set(window.__queries.map(q=>q.op))]);eq(ops,['select'],'only SELECT queries');await ctx.close();
  });

  await test('kill switch: with the preview switched off nobody can open it',async()=>{
    const fs=require('fs');const off=fs.readFileSync(path.join(ROOT,'assets/roster-version.js'),'utf8').replace('const ENABLED=true;','const ENABLED=false;');
    const {page,ctx}=await newPage();
    await page.route(/roster-version\.js/,r=>r.fulfill({body:off,contentType:'text/javascript'}));
    await page.route(/index\.html/,r=>r.fulfill({body:'ok',contentType:'text/html'}));
    await page.goto(PAGE);
    await until(()=>page.textContent('#ws-gate').then(t=>/switched off/.test(t)),4000,'switched-off message');
    eq(await page.evaluate(()=>window.__queries.length),0,'no data read');await ctx.close();
  });
  await test('performance: 4,000 patients and 20,000 appointments stay responsive',async()=>{
    const {page,ctx}=await newPage();
    await ctx.addInitScript(()=>{
      const base=window.__DB.patients[0],T=Date.now(),d=n=>new Date(T+n*864e5).toISOString().slice(0,10);
      const P=[];for(let i=0;i<4000;i++)P.push(Object.assign({},base,{id:'q'+i,surname:'Load'+i,id_card:String(8000000+i)+'T',surgery_date:d(-(i%2000)),reversal_date:i%7?null:d(-(i%2000)+60),is_inpatient:i<20}));
      const A=[];for(let i=0;i<20000;i++)A.push({id:'b'+i,patient_id:'q'+(i%4000),appt_date:d(-(i%700)+30),appt_slot:'09:00',staff_id:'s1',status:['attended','booked','cancelled','did_not_attend'][i%4]});
      window.__DB.patients=P;window.__DB.appointments=A;
    });
    const t0=Date.now();await openWs(page);const dash=Date.now()-t0;
    await openCard(page,'registry');await page.waitForSelector('.ws-row');
    const t1=Date.now();await page.fill('input[aria-label="Search patients"]','Load39');await until(()=>page.textContent('.ws-panel [role=status]').then(t=>/^111 of 4000 /.test(t)),3000,'search result');const search=Date.now()-t1;
    await page.click('text=← Dashboard');await page.waitForSelector('.ws-card');
    const t2=Date.now();await openCard(page,'intelligence');await page.waitForSelector('.ws-metric');const intel=Date.now()-t2;
    console.log('    timings: dashboard '+dash+' ms · search '+search+' ms · intelligence '+intel+' ms');
    assert(dash<6000,'dashboard '+dash);assert(search<1500,'search '+search);assert(intel<3000,'intelligence '+intel);await ctx.close();
  });

  /* ===== the current version (regression) ===== */
  const CURRENT=BASE+'/index.html';
  await test('current version: other nurses see no switch and are never redirected',async()=>{
    const {page,errors,ctx}=await newPage({user:OTHER,storage:{['sr2027-pref:'+OTHER.id]:JSON.stringify({version:'2027'})}});
    await page.goto(CURRENT);await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
    await page.waitForTimeout(1500);
    assert(/index\.html/.test(page.url()),'still on the current version');
    eq(await page.evaluate(()=>!!document.getElementById('roster-2027-switch')),false,'no switch button');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });
  await test('current version: Jason gets the switch; it remembers 2027 and opens it',async()=>{
    const {page,ctx}=await newPage();await page.goto(CURRENT+'?stay=1');
    await page.waitForFunction(()=>!!document.getElementById('roster-2027-switch'),null,{timeout:15000});
    await page.evaluate(()=>document.getElementById('roster-2027-switch').click());
    await page.waitForURL(/workspace-2027\.html/,{timeout:8000});await page.waitForSelector('.ws-card');
    eq(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).version,PREF),'2027','preference remembered');
    assert(await page.evaluate(()=>window.__AUTH.user.user_metadata.sr2027&&window.__AUTH.user.user_metadata.sr2027.version==='2027'),'saved on the account');
    // Signing in again goes straight to 2027 …
    await page.goto(CURRENT);await page.waitForURL(/workspace-2027\.html/,{timeout:15000});
    // … unless ?stay=1, and "Return to current version" switches the preference back.
    await page.waitForSelector('#ws-return');await page.click('#ws-return');await page.waitForURL(/index\.html\?stay=1/,{timeout:8000});
    eq(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).version,PREF),'current','preference back to current');
    await page.goto(CURRENT);await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
    await page.waitForTimeout(1500);assert(/index\.html/.test(page.url())&&!/workspace-2027/.test(page.url()),'stays on the current version');
    await ctx.close();
  });
  await test('current version: still loads and opens a patient record without errors',async()=>{
    const {page,errors,ctx}=await newPage({user:OTHER});await page.goto(CURRENT);
    await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
    await page.waitForTimeout(1500);
    await page.evaluate(()=>openPatientRecord('p5'));await page.waitForTimeout(2500);
    assert(/Test Person05/.test(await page.textContent('#page-patient-record')),'patient record shows');
    eq(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'no page errors');await ctx.close();
  });

  await browser.close();server.kill();
  const failed=results.filter(r=>!r.ok);
  console.log('\n'+(results.length-failed.length)+' passed, '+failed.length+' failed, '+results.length+' total');
  process.exit(failed.length?1:0);
})().catch(e=>{console.error(e);try{server&&server.kill();}catch(_){}process.exit(1);});
