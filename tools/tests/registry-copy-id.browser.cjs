// Patient Registry: a Copy ID button under each ID number copies it, without
// opening the patient. Synthetic data only.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8804,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const d=new Date(),TODAY=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();
  try{
    const db=fixtures(TODAY);
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.grantPermissions(['clipboard-read','clipboard-write'],{origin:BASE});
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>typeof renderPatientDirectory==='function'&&document.querySelectorAll('#rt tbody tr').length>3,null,{timeout:20000});
    await page.evaluate(()=>{const b=[...document.querySelectorAll('button,a,.subtab,[onclick]')].find(x=>/Patient Registry/.test(x.textContent||''));b&&b.click();});
    await page.waitForSelector('.pd-id-copy',{timeout:15000});
    const btn=page.locator('.pd-id-copy').first();
    const id=await btn.getAttribute('data-id-number');
    const cellText=await btn.evaluate(b=>b.closest('td').firstChild.textContent.trim());
    assert.equal(cellText,id.trim(),'button sits under the ID number');
    const box=await btn.boundingBox(),num=await btn.evaluate(b=>{const r=document.createRange();r.selectNodeContents(b.closest('td').firstChild);return r.getBoundingClientRect().bottom;});
    assert.ok(box.y>=num-1,'below the number');
    await btn.click();
    await page.waitForFunction(()=>/Copied/.test(document.querySelector('.pd-id-copy').textContent),null,{timeout:5000});
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),id.trim(),'ID copied');
    assert.equal(await page.evaluate(()=>document.getElementById('page-patient-record')?.classList.contains('active')||false),false,'patient card not opened');
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    console.log('Registry Copy ID checks passed');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
