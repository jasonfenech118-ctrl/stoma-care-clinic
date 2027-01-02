// The current version when a sign-in ends by itself (signed out on another computer, away for long): the page is
// covered, the same nurse signs in again on the spot and nothing typed is lost. Synthetic data only.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8806,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const d=new Date(),TODAY=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const NURSE={id:'00000000-0000-4000-8000-0000000000a1',email:'nurse.one@example.test',user_metadata:{full_name:'Nurse One'}};
const OTHER={id:'00000000-0000-4000-8000-0000000000a2',email:'nurse.two@example.test',user_metadata:{full_name:'Nurse Two'}};
const SHOTS=process.env.SHOTS;
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch(),errors=[];let checks=0;
  const ok=(v,m)=>{assert.ok(v,m);checks++;},eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;};
  async function open({size={width:1300,height:850},auth={},ready=true}={}){
    const ctx=await browser.newContext({viewport:size});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.route(/\/rest\/v1\//,r=>r.fulfill({status:401,contentType:'application/json',body:'{"code":"42501","message":"permission denied for table patients"}'}));
    await ctx.addInitScript(([db,auth])=>{window.__DB=db;window.__AUTH=auth;},[fixtures(TODAY),{user:NURSE,...auth}]);
    const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
    await page.goto(BASE+'/index.html?stay=1');
    if(ready)await page.waitForFunction(()=>document.querySelectorAll('#rt tbody tr').length>3&&document.getElementById('profile-email').textContent&&clinicHandoverPoll,null,{timeout:20000});   // open, and its own live updates started
    // The sign-in service of this test: one right password.
    await page.evaluate(u=>{window.__opened='this page';window.__live=0;SB.realtime={setAuth:async()=>{window.__live++;}};
      SB.auth.signInWithPassword=async({email,password})=>{window.__asked=email;if(password==='no connection')return {data:{},error:{name:'AuthRetryableFetchError',message:'Failed to fetch'}};
        if(password!=='right')return {data:{},error:{message:'Invalid login credentials'}};window.__AUTH.user=u;return {data:{user:u,session:{user:u}},error:null};};},NURSE);
    return page;
  }
  const lost=p=>p.evaluate(()=>{window.__AUTH.user=null;window.__authEmit('SIGNED_OUT',null);});
  const box=p=>p.evaluate(()=>{const b=document.getElementById('signin-again');return b&&b.open?b.innerText.replace(/\s+/g,' ').trim():'';});
  const shown=(p,id)=>p.evaluate(x=>getComputedStyle(document.getElementById(x)).display!=='none',id);
  try{
    // 1. The same nurse carries on; what was typed is still there.
    let p=await open();
    await p.evaluate(()=>switchTab('profile'));await p.fill('#profile-name','Typed but not saved');
    await lost(p);
    eq(await box(p),'You have been signed out Sign in again to carry on. What you typed is still here. Sign In Open the sign-in page instead','the box says what happened');
    if(SHOTS)await p.screenshot({path:SHOTS+'/box.png'});
    eq(await p.inputValue('#sa-email'),'nurse.one@example.test','for the nurse who was signed in');
    ok(await p.evaluate(()=>document.activeElement.id==='sa-pass'),'ready for the password');
    ok(await p.evaluate(()=>[[30,30],[200,120],[1200,800]].every(([x,y])=>{const e=document.elementFromPoint(x,y);return !e||e.id==='signin-again'||e===document.documentElement;})),'nothing behind it can be pressed');
    ok(await p.evaluate(()=>/gradient/.test(getComputedStyle(document.getElementById('signin-again'),'::backdrop').backgroundImage)),'and the page behind it cannot be read');
    await p.keyboard.press('Escape');await p.keyboard.press('Escape');await p.waitForTimeout(150);
    ok(await box(p),'Escape does not close it');
    await p.fill('#sa-pass','wrong');await p.click('#signin-again .btn-li');
    await p.waitForFunction(()=>document.getElementById('sa-err').textContent==='Wrong password. Try again.');
    await p.fill('#sa-pass','no connection');await p.keyboard.press('Enter');
    await p.waitForFunction(()=>document.getElementById('sa-err').textContent==='Not signed in. Check the connection and try again.');
    await lost(p);eq(await p.locator('#signin-again').count(),1,'one box, however often it is told');
    await p.fill('#sa-pass','right');await p.keyboard.press('Enter');
    await p.waitForFunction(()=>!document.getElementById('signin-again'));
    eq(await p.evaluate(()=>[window.__opened,document.getElementById('profile-name').value,document.querySelector('.page.active').id,window.__asked]),['this page','Typed but not saved','page-profile','nurse.one@example.test'],'same page, same text');
    eq(await p.evaluate(()=>window.__live),1,'live updates start again');
    // 2. Signed in again in another tab: this one opens by itself. Somebody else: a fresh page, never this nurse's.
    await lost(p);ok(await box(p));
    await p.evaluate(u=>{window.__AUTH.user=u;window.__authEmit('SIGNED_IN',{user:u});},NURSE);eq(await p.locator('#signin-again').count(),0,'signed in in another tab');
    eq(await p.evaluate(()=>window.__opened),'this page');
    await lost(p);
    await Promise.all([p.waitForNavigation(),p.evaluate(u=>window.__authEmit('SIGNED_IN',{user:u}),OTHER)]);
    eq(await p.evaluate(()=>[window.__opened||'',!!document.getElementById('signin-again')]),['',false],'another nurse starts with a fresh page');
    await p.context().close();
    // 3. Sign Out: the ordinary sign-in screen, no box.
    p=await open();
    await p.evaluate(()=>doLogout());
    eq([await box(p),await shown(p,'login-screen'),await shown(p,'app')],['',true,false],'Sign Out shows the sign-in screen');
    await lost(p);eq(await box(p),'','and nothing more afterwards');
    await p.context().close();
    // 4. The sign-in was already gone while the app was opening: the sign-in screen, not an empty app.
    p=await open({auth:{hang:true},ready:false});
    await p.waitForFunction(()=>getComputedStyle(document.getElementById('app')).display!=='none');
    await lost(p);
    eq([await box(p),await shown(p,'login-screen'),await shown(p,'app')],['',true,false],'the sign-in screen');
    await p.context().close();
    // 5. The database refuses a request because no sign-in is left. A connection that is only down does not ask.
    p=await open({size:{width:390,height:800}});
    const refused=()=>p.evaluate(u=>sbReadCache.fetch(u).then(r=>r.status),BASE+'/rest/v1/patients?select=id');
    eq(await refused(),401);await p.waitForTimeout(100);eq(await box(p),'','still signed in: no box');
    await p.evaluate(()=>{window.__getSession=SB.auth.getSession;SB.auth.getSession=async()=>({data:{session:null},error:{name:'AuthRetryableFetchError',message:'Failed to fetch'}});});
    await refused();await p.waitForTimeout(100);eq(await box(p),'','no connection: no box');
    await p.evaluate(()=>{SB.auth.getSession=async()=>({data:{session:null},error:{name:'AuthApiError',message:'Invalid Refresh Token'}});});
    eq(await p.evaluate(u=>sbReadCache.fetch(u,{method:'POST',body:'{}'}).then(r=>r.status),BASE+'/rest/v1/patients'),401);
    await p.waitForFunction(()=>document.getElementById('signin-again')?.open);
    ok(await p.evaluate(()=>{const r=document.querySelector('#signin-again .lc').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;}),'fits a phone');
    if(SHOTS)await p.screenshot({path:SHOTS+'/box-phone.png'});
    await Promise.all([p.waitForNavigation(),p.click('#signin-again .sa-other')]);
    await p.context().close();
    // 6. Inside Stoma Roster 2027 the outer page asks; the Handover in a tab of its own asks here.
    p=await open();
    await p.evaluate(()=>document.documentElement.classList.add('ws-embed'));await lost(p);eq(await box(p),'','the 2027 page asks');
    await p.evaluate(()=>document.documentElement.classList.add('ws-own-tab'));await lost(p);ok(await box(p),'no page around it');
    await p.context().close();
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    console.log('Sign in again: '+checks+' checks passed');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
