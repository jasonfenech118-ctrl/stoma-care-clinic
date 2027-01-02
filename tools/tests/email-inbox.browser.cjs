// Unfiled emails tray: an email with a useless subject, whose quoted history
// carries the clinic reference, is matched and filed to the right patient; the
// original email file is kept with it; the patient's address is remembered, so
// their next email (no reference at all) is matched too.
// Synthetic patients and emails only. Run: node tools/tests/email-inbox.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const fs=require('node:fs');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8806,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const iso=n=>{const x=new Date(Date.now()+n*864e5);return x.getFullYear()+'-'+String(x.getMonth()+1).padStart(2,'0')+'-'+String(x.getDate()).padStart(2,'0');};
const TODAY=iso(0);
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
// The same reference the app computes (checked against the app below).
const win={};new Function('window',fs.readFileSync(path.join(ROOT,'assets/email-correspondence.js'),'utf8'))(win);
const PE={id:'eeeeeeee-0001-4000-8000-000000000001',first_name:'Testmail',surname:'Inboxpatient',id_card:'90011A'};
const REF=win.EmailCorrespondence.refCode(PE);
const eml=(id,subject,body)=>['From: "A Relative" <relative.test@example.com>','To: Stoma Care <stomacare.mdh@gov.mt>','Subject: '+subject,
  'Date: Tue, 08 Dec 2026 10:15:00 +0100','Message-ID: <'+id+'@example.com>','MIME-Version: 1.0','Content-Type: text/plain; charset=utf-8','',body,''].join('\r\n');

(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  const dir=fs.mkdtempSync('/tmp/claude-0/-home-user-stoma-care-clinic/ae6639bf-1b00-557a-b789-4d8ec6b62950/scratchpad/eml-');
  try{
    const db=fixtures(TODAY);
    db.patients.push({...PE,sex:'Female',stoma_type:'End colostomy',surgery_date:iso(-90),followup_status:'active',is_inpatient:false,created_at:iso(-90)+'T10:00:00Z'},
      {id:'eeeeeeee-0002-4000-8000-000000000002',first_name:'Other',surname:'Testperson',id_card:'90012B',sex:'Male',followup_status:'active',created_at:iso(-90)+'T10:00:00Z'});
    db.unfiled_emails=[];db.patient_emails=[];db.patient_email_senders=[];db.patient_communications=db.patient_communications||[];
    const f1=path.join(dir,'first.eml'),f2=path.join(dir,'second.eml');
    fs.writeFileSync(f1,eml('first-test','thanks','Thank you, the new bags fit well.\r\n\r\n> From: Stoma Care Clinic\r\n> Stoma Care Clinic reference: '+REF+'\r\n> Please keep this reference'));
    fs.writeFileSync(f2,eml('second-test','question','Is it normal that the skin is a little red?'));
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};
      // The correspondence save, as the database function does it (simplified).
      window.__RPC={save_patient_communication:(a,{tbl,newId})=>{const p=a.p_payload||{};const row={id:a.p_record_id||newId(),patient_id:a.p_patient_id,kind:a.p_kind,version:1,created_at:new Date().toISOString(),...p,parent_id:p.parent_id||null};
        tbl('patient_communications').push(row);return {data:row,error:null};}};
    },[db,JASON]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>d.accept());
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>window.EmailInbox&&window.EmailCorrespondence&&EmailCorrespondence.enabled(),null,{timeout:20000});
    assert.equal(await page.evaluate(p=>EmailCorrespondence.refCode(p),PE),REF,'test and app compute the same reference');
    await page.waitForSelector('#email-inbox-btn',{state:'visible',timeout:5000});n++;
    await page.click('#email-inbox-btn');
    await page.waitForSelector('#ei-drop',{timeout:10000});
    await page.setInputFiles('#ei-drop input[type=file]',f1);
    await page.waitForSelector('.ei-item.is-matched',{timeout:10000});
    assert.match(await page.textContent('.ei-item.is-matched'),/Testmail Inboxpatient[\s\S]*clinic reference/,'matched by the reference in the quoted history');n++;
    assert.equal(await page.evaluate(()=>window.__DB.unfiled_emails.length),1,'kept in the tray');n++;
    const path1=await page.evaluate(()=>window.__DB.unfiled_emails[0].eml_path);
    assert.ok(await page.evaluate(p=>!!window.__FILES['patient-emails/'+p],path1),'original file stored');n++;
    // File it: the patient record opens with the email ready to save.
    await page.click('.ei-item.is-matched .ei-file.is-main');
    await page.waitForSelector('.ec-list .ec-msg',{timeout:15000});
    await page.check('input[name="ec-kind"][value="patient"]');
    await page.waitForFunction(()=>document.querySelector('.ec-kind.is-on input')?.value==='patient');
    await page.click('#ec-save');
    await page.waitForFunction(()=>window.__DB.patient_emails.length===1,null,{timeout:10000});
    const saved=await page.evaluate(()=>({pe:window.__DB.patient_emails[0],uf:window.__DB.unfiled_emails[0],snd:window.__DB.patient_email_senders}));
    assert.equal(saved.pe.patient_id,PE.id,'saved on the right patient');n++;
    assert.equal(saved.pe.eml_path,path1,'the original email file is linked to the saved email');n++;
    assert.equal(saved.uf.status,'filed');assert.equal(saved.uf.filed_patient_id,PE.id);n++;
    assert.deepEqual(saved.snd.map(x=>[x.email,x.patient_id]),[['relative.test@example.com',PE.id]],'relative address remembered');n++;
    // The next email from that address has no reference and a vague subject: still matched.
    await page.evaluate(()=>closeModal());
    await page.click('#email-inbox-btn');
    await page.waitForSelector('#ei-drop',{timeout:10000});
    assert.match(await page.textContent('#mb'),/No unfiled emails/,'filed email left the tray');n++;
    await page.setInputFiles('#ei-drop input[type=file]',f2);
    await page.waitForSelector('.ei-item.is-matched',{timeout:10000});
    assert.match(await page.textContent('.ei-item.is-matched'),/known address relative\.test@example\.com/);n++;
    // Replies carry the reference in the subject.
    assert.match(await page.evaluate(p=>EmailCorrespondence._subjectFor(p),PE),new RegExp('Ref '+REF+'$'));n++;
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    console.log('Email inbox checks passed ('+n+' assertions)');
  }finally{await browser.close();server.kill();fs.rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1);});
