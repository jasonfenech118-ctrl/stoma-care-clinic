// Hospital records wording never replaces Operation and findings text a nurse
// typed; it fills an empty box or updates its own earlier wording only. The
// stoma window offers to put back the wording first entered for a stoma.
// Synthetic data only; Supabase replaced by the test stub.
// Run: node tools/tests/hospital-wording-keeps-nurse-text.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8799,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const TODAY=new Date().toISOString().slice(0,10);
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  try{
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[fixtures(TODAY),JASON]);
    const page=await ctx.newPage();
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>typeof applyHospitalDateFills==='function'&&typeof openStomaModal==='function',null,{timeout:20000});
    const HOSP='Laparotomy with formation of end ileostomy and mucus fistula due to anastomotic leak.';
    // Runs the automation on one synthetic patient; returns the saved patch.
    const run=(stoma,marks)=>page.evaluate(async([stoma,marks,HOSP])=>{
      const pat={id:'p-test',first_name:'Test',surname:'Patient',id_card:'0000000T',stoma_type:'End Ileostomy',surgery_date:'2026-12-03',
        extra_stomas:[stoma],stoma_care_links:marks?{hosp_ops:{['later:'+stoma.uid]:marks}}:{}};
      let saved=null;
      window.fetchPatientById=async()=>({data:JSON.parse(JSON.stringify(pat))});
      window.updatePatientTolerant=async(id,p)=>{saved=p;return{};};
      window.hsUndoToast=()=>{};window.hospRefresh=async()=>{};
      window.ClinicalHistory={...window.ClinicalHistory,stomaDateFills:()=>[],
        stomaWordingFills:()=>[{slot:'later:'+stoma.uid,name:'Stoma 2',sentence:HOSP,type:''}]};
      clrState.patient=pat;await applyHospitalDateFills();
      const s=saved&&saved.extra_stomas&&saved.extra_stomas[0];
      return{op:s?s.operation:null,marks:saved&&saved.stoma_care_links};
    },[stoma,marks,HOSP]);
    const base={uid:'u2',type:'Mucus Fistula',location:'LIF',formed_date:'2026-12-03'};
    // 1. Nurse typed wording (new-stoma form saves it in operation and findings): kept.
    let r=await run({...base,operation:'Nurse wording of the operation',findings:'Nurse wording of the operation'},null);
    assert.notEqual(r.op,HOSP,'nurse wording replaced');n++;
    // 2. Nurse text only in findings, empty operation box: still not replaced.
    r=await run({...base,operation:'',findings:'Nurse wording in findings'},null);
    assert.notEqual(r.op,HOSP,'findings-only nurse wording overridden');n++;
    // 3. Empty stoma: filled from Hospital records.
    r=await run({...base},null);
    assert.equal(r.op,HOSP,'empty box filled');n++;
    // 4. The app's own earlier wording: updated to newer hospital wording.
    r=await run({...base,operation:'Older hospital wording'},{op:'Older hospital wording'});
    assert.equal(r.op,HOSP,'own earlier wording updated');n++;
    // 5. The stoma window offers the first-entered wording and puts it back.
    await page.evaluate(()=>{window.ClinicalHistory={...window.ClinicalHistory,stomaHospitalInfo:()=>null};});
    await page.evaluate(async HOSP=>{
      const pat={id:'p-test',first_name:'Test',surname:'Patient',id_card:'0000000T',stoma_type:'End Ileostomy',surgery_date:'2026-12-03',
        extra_stomas:[{uid:'u2',type:'Mucus Fistula',location:'LIF',formed_date:'2026-12-03',operation:HOSP,findings:'Nurse wording of the operation'}]};
      window.fetchPatientById=async()=>({data:pat});
      await openStomaModal('p-test','later:u2');
    },HOSP);
    assert.equal(await page.inputValue('#sm-operation'),HOSP);n++;
    assert.ok(/Nurse wording of the operation/.test(await page.textContent('#sm-earlier')),'earlier wording shown');n++;
    await page.click('#sm-earlier button');
    assert.equal(await page.inputValue('#sm-operation'),'Nurse wording of the operation','put back');n++;
    console.log('Hospital wording keeps nurse text checks passed ('+n+' assertions)');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
