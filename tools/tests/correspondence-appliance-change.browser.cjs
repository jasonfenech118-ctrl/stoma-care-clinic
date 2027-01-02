// Correspondence → 🩹 Appliance: keep or change — the entry is saved as a dated appliance
// entry linked to the correspondence, shows inside it, and becomes the stoma's
// current appliance in its history. Synthetic data only; Supabase stubbed.
// Run: node tools/tests/correspondence-appliance-change.browser.cjs
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const ROOT=path.resolve(__dirname,'../..'),PORT=8802,BASE='http://127.0.0.1:'+PORT;
const fixtures=require(path.join(ROOT,'tests/workspace-2027/fixtures.js'));
const d=new Date(),TODAY=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const JASON={id:'dd084e24-e851-4243-883d-f6404299585c',email:'jason.test@example.test',user_metadata:{full_name:'Test Jason'}};
(async()=>{
  const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
  await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
  const browser=await chromium.launch();let n=0;
  try{
    const db=fixtures(TODAY);
    const who={created_by:JASON.id,created_by_email:JASON.email,created_by_name:'Test Jason',updated_by:JASON.id,updated_by_email:JASON.email,updated_by_name:'Test Jason',created_at:TODAY+'T08:00:00Z',updated_at:TODAY+'T08:00:00Z',version:1,versions:[]};
    db.patient_communications=[{id:'c1',patient_id:'p2',kind:'community',communication_date:TODAY,communication_time:'08:07',method:'Email',direction:'Outgoing',contact_name:'Test Comm Care',service:'Comm Care',subject:'Test leakages',notes:'Test note',status:'Completed',followup_action:'',followup_date:null,parent_id:null,reminder_enabled:false,...who},
      // An edited record: V2 with the V1 wording kept in its versions.
      {id:'c2',patient_id:'p2',kind:'patient',communication_date:TODAY,communication_time:'07:00',method:'Telephone',direction:'Outgoing',contact_name:'Test Person',service:'',subject:'Test edited',notes:'Keep this **Monday** added',status:'Completed',followup_action:'',followup_date:null,parent_id:null,reminder_enabled:false,...who,
        version:2,updated_by_name:'Test Jason',versions:[{version:1,author_name:'Test Jason',saved_at:TODAY+'T07:00:00Z',snapshot:{notes:'Keep this removedword Monday'}}]}];
    db.clinical_records=db.clinical_records||[];
    db.appointments.push({id:'a-old',patient_id:'p2',appt_date:new Date(Date.now()-10*864e5).toISOString().slice(0,10),appt_slot:'09:00',staff_id:'s1',status:'attended',appliances:['Test Old Bag'],accessories:[]});
    const ctx=await browser.newContext({viewport:{width:1400,height:900}});await require('../../tests/open-shared-pages.cjs')(ctx);
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'tests/workspace-2027/sbstub.js'),contentType:'text/javascript'});return r.abort();});
    await ctx.addInitScript(([db,user])=>{window.__DB=db;window.__AUTH={user};},[db,JASON]);
    const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.goto(BASE+'/index.html?stay=1');
    await page.waitForFunction(()=>typeof openPatientRecord==='function'&&document.querySelectorAll('#rt tbody tr').length>3,null,{timeout:20000});
    await page.evaluate(()=>openPatientRecord('p2'));
    await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>/Appliance: keep or change/.test(b.textContent)),null,{timeout:20000});
    n++;// the button is on the correspondence
    await page.evaluate(()=>[...document.querySelectorAll('button')].find(b=>/Appliance: keep or change/.test(b.textContent)).click());
    await page.waitForFunction(()=>typeof visitWizard!=='undefined'&&visitWizard&&visitWizard.pending.mode==='correspondence',null,{timeout:10000});
    assert.equal(await page.evaluate(()=>visitWizard.pending.communicationId),'c1');n++;
    // Keep same appliance, through the wizard's own buttons: saved as a
    // confirmation entry (same appliance, dated today, linked to the issue).
    await page.locator('#mb button:has-text("Keep same appliance"), #mb label:has-text("Keep same appliance"), #mb .vw-opt:has-text("Keep same appliance")').first().click();
    await page.waitForFunction(()=>(window.__DB.clinical_records||[]).some(r=>r.kind==='appliance'),null,{timeout:10000});
    await page.waitForFunction(()=>!document.getElementById('mo')?.classList.contains('open'),null,{timeout:10000});
    const kept=await page.evaluate(()=>window.__DB.clinical_records.find(r=>r.kind==='appliance'));
    assert.deepEqual(kept.appliances[0].appliances,['Test Old Bag'],'kept the same appliance');assert.equal(kept.appliances[0].communication_id,'c1');assert.equal(kept.appliances[0].kept,true);n++;
    assert.ok(/kept the same/.test(await page.evaluate(()=>correspondenceApplianceHTML('c1'))),'shown as kept');n++;
    await page.evaluate(()=>{window.__DB.clinical_records=[];return loadClinicalRecords('p2');});
    await page.evaluate(()=>openCorrespondenceAppliance('c1','',''));
    await page.waitForFunction(()=>typeof visitWizard!=='undefined'&&visitWizard&&visitWizard.pending.mode==='correspondence',null,{timeout:10000});
    // Pick the new appliance for the stoma and save (as the wizard's Save does).
    await page.evaluate(()=>{const st=visitWizard.stomas[0];visitWizard.rows[st.uid]={uid:st.uid,code:st.code,short:st.shortLabel||'',stoma_type:st.typeLabel||'',appliances:['Test New Bag'],accessories:['Test Seal'],flange_due:''};return commitVisitFromWizard();});
    await page.waitForFunction(()=>(window.__DB.clinical_records||[]).some(r=>r.kind==='appliance'),null,{timeout:10000});
    const rec=await page.evaluate(()=>window.__DB.clinical_records.find(r=>r.kind==='appliance'));
    assert.equal(rec.patient_id,'p2');assert.equal(rec.record_date,new Date().toLocaleDateString('en-CA'));
    assert.equal(rec.appliances[0].communication_id,'c1');assert.deepEqual(rec.appliances[0].appliances,['Test New Bag']);n++;
    // History: current appliance is the new one, marked as from correspondence.
    await page.waitForFunction(()=>{const h=stomaApplianceHistory(clrState.patient,clrState.rows,clrState.appts);const first=[...h.values()][0];return first&&first[0]&&first[0].source==='correspondence';},null,{timeout:10000});
    const latest=await page.evaluate(()=>{const h=stomaApplianceHistory(clrState.patient,clrState.rows,clrState.appts);const e=[...h.values()][0][0];return{a:e.appliances,acc:e.accessories,added:e.added,stopped:e.stopped,was:e.was};});
    // A replaced appliance is a change, not "no longer needed"; it stays under Before.
    assert.deepEqual(latest.a,['Test New Bag']);assert.deepEqual(latest.stopped,[]);assert.deepEqual(latest.was,['Test Old Bag']);n++;
    assert.ok(/Correspondence/.test(await page.evaluate(()=>appliancesPanelHTML(clrState.patient))),'history says Correspondence');n++;
    // Every row's Where shows its episode code, whatever the kind of episode.
    await page.waitForFunction(()=>window.EpisodeCodes&&EpisodeCodes.cached(clrState.patient.id),null,{timeout:10000}).catch(()=>{});
    {const where=await page.evaluate(()=>{const box=document.createElement('div');box.innerHTML=appliancesPanelHTML(clrState.patient);return [...box.querySelectorAll('tbody tr')].map(tr=>tr.cells[4].textContent);});
      assert.ok(where.some(w=>/^Correspondence EP\d+-\w+-\d+-CC/.test(w)),'correspondence code: '+where.join(' | '));
      assert.ok(where.some(w=>/^Clinic visit EP\d+-\w+-\d+-F/.test(w)),'clinic visit code: '+where.join(' | '));n++;}
    // Shown inside the correspondence.
    assert.ok(/Test New Bag/.test(await page.evaluate(()=>correspondenceApplianceHTML('c1'))),'listed in the correspondence');n++;
    // The Appointments & episodes table shows it in the correspondence row.
    // (the app re-opens the profile after saving when it is on screen; here it is not, so open it)
    await page.evaluate(async()=>{await openPatientRecord('p2');document.querySelectorAll('.page').forEach(p=>p.classList.toggle('active',p.id==='page-patient-record'));patientDashboardOpen('history');});
    await page.waitForFunction(()=>[...document.querySelectorAll('.pd-pathway-table tr')].some(tr=>/Correspondence/.test(tr.cells[0]?.innerText||'')&&/Now using:.*Test New Bag/.test(tr.innerText)),null,{timeout:10000});n++;
    // …in the same Appliance change box as a ward change.
    {const txt=await page.evaluate(()=>[...document.querySelectorAll('.pd-pathway-table tr')].find(tr=>/Correspondence/.test(tr.cells[0]?.innerText||'')).innerText);
      assert.match(txt,/APPLIANCE CHANGE|Appliance change/i);assert.match(txt,/Before: Test Old Bag/);assert.doesNotMatch(txt,/No longer needed/,"a swapped appliance is a change, not no longer needed");assert.match(txt,/Now using: Test New Bag new, Test Seal new/);n++;}
    // An edited correspondence shows V2 and an Earlier versions dropdown listing
    // only V1, which opens to show the words taken out in V2 crossed through.
    {const v=await page.evaluate(()=>{const tr=[...document.querySelectorAll('.pd-pathway-table tr')].find(t=>/Test edited/.test(t.innerText));if(!tr)return null;
      const del=[...tr.querySelectorAll('.jenc-deleted')].map(x=>x.textContent.trim());
      return {ver:tr.querySelector('.pd-ver')?.textContent,del,bold:!!tr.querySelector('.pd-diff strong, .pd-diff b'),
        items:[...tr.querySelectorAll('.clr-enc-vers .clr-enc-vitem')].map(x=>x.querySelector('.clr-enc-v').textContent),
        inDropdown:!!tr.querySelector('.clr-enc-vers .vrv-item .jenc-deleted'),button:[...tr.querySelectorAll('button.clr-mini')].map(b=>b.textContent.trim()),
        strike:getComputedStyle(tr.querySelector('.jenc-deleted')).textDecorationLine};});
      assert.ok(v,'edited row shown');assert.equal(v.ver,'V2');assert.ok(v.del.some(x=>/removedword/.test(x)),'removed word crossed: '+v.del);assert.ok(!v.del.some(x=>/Monday/.test(x)),'a word only made bold is not crossed out: '+v.del);
      assert.equal(v.strike,'line-through');assert.ok(v.bold,'formatting kept');assert.deepEqual(v.items,['V1'],'only the earlier version is listed');
      assert.ok(v.inDropdown,'the crossed-out words are inside the V1 dropdown');assert.ok(v.button.includes('Edit review')&&!v.button.includes('Open correspondence'),'Edit review button: '+v.button);n++;}
    // …with its episode code under "Correspondence", like the other rows.
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.pd-pathway-table tr')].some(tr=>/Correspondence/.test(tr.cells[0]?.innerText||'')&&/EP\d+-9000002T-\d+-CC/.test(tr.cells[0].innerText))),'correspondence row shows its episode code');n++;
    // The next clinic visit's appliance step starts from the new appliance.
    await page.evaluate(()=>{closeModal();return openVisitApplianceWizard({patientId:'p2',apptId:null,date:TODAY,slot:'',mode:'encounter'},clrState.patient);});
    assert.deepEqual(await page.evaluate(()=>Object.values(visitWizard.prev)[0].appliances),['Test New Bag'],'carried forward');n++;
    // Inside the correspondence form: the Appliance button, choice kept with the
    // form (typed text survives), saved and linked when the form is saved.
    await page.evaluate(()=>{closeModal();window.__DB.clinical_records=[];
      SB.rpc=async(name,args)=>{if(name!=='save_patient_communication')return{data:null,error:null};
        const row=PatientCommunications.historyRows().find(r=>r.id===args.p_record_id);
        return{data:{...row,...args.p_payload,parent_id:null,version:(row.version||1)+1,id:args.p_record_id,patient_id:args.p_patient_id,kind:args.p_kind},error:null};};
      return loadClinicalRecords('p2');});
    await page.evaluate(()=>PatientCommunications.open('community','c1'));
    await page.fill('#pc-notes-rich','Edited note before the appliance');
    await page.click('#pc-form button:has-text("keep or change")');
    await page.waitForFunction(()=>typeof visitWizard!=='undefined'&&visitWizard&&visitWizard.pending.onDone,null,{timeout:10000});
    await page.click('#mb button:has-text("Keep same appliance")');
    await page.waitForSelector('#pc-form',{timeout:10000});
    assert.equal(await page.textContent('#pc-notes-rich'),'Edited note before the appliance','typed text kept');n++;
    assert.ok(/kept the same/.test(await page.textContent('#pc-appliance-summary')),'choice shown in the form');n++;
    assert.equal((await page.evaluate(()=>window.__DB.clinical_records.length)),0,'nothing saved before the form');n++;
    await page.click('#pc-save');
    await page.waitForFunction(()=>(window.__DB.clinical_records||[]).some(r=>r.kind==='appliance'),null,{timeout:10000});
    assert.equal(await page.evaluate(()=>window.__DB.clinical_records[0].appliances[0].communication_id),'c1','linked to the issue');n++;
    await page.waitForFunction(()=>!document.getElementById('mo')?.classList.contains('open'),null,{timeout:10000});
    // Correcting it the same day from the same correspondence replaces the entry.
    await page.evaluate(()=>loadClinicalRecords('p2'));
    await page.evaluate(()=>PatientCommunications.open('community','c1'));
    assert.ok(/Already recorded/.test(await page.textContent('#pc-appliance-summary')),'form shows what is recorded');n++;
    await page.click('#pc-form button:has-text("keep or change")');
    await page.waitForFunction(()=>typeof visitWizard!=='undefined'&&visitWizard&&visitWizard.pending.onDone,null,{timeout:10000});
    await page.evaluate(()=>{const st=visitWizard.stomas[0];visitWizard.rows[st.uid]={uid:st.uid,code:st.code,short:st.shortLabel||'',stoma_type:st.typeLabel||'',appliances:['Test Corrected Bag'],accessories:[],flange_due:''};return commitVisitFromWizard();});
    await page.waitForSelector('#pc-form',{timeout:10000});
    await page.fill('#pc-notes-rich','Second edit');
    await page.click('#pc-save');
    await page.waitForFunction(()=>window.__DB.clinical_records[0].appliances.some(e=>e.appliances.includes('Test Corrected Bag')),null,{timeout:10000});
    assert.equal(await page.evaluate(()=>window.__DB.clinical_records.filter(r=>r.kind==='appliance').length),1,'one entry, not two');
    assert.equal(await page.evaluate(()=>window.__DB.clinical_records[0].appliances.length),1,'one row per stoma');n++;
    await page.waitForFunction(()=>!document.getElementById('mo')?.classList.contains('open'),null,{timeout:10000});
    // Back from the wizard returns to the form without saving anything.
    await page.evaluate(()=>{window.__DB.clinical_records=[];return PatientCommunications.open('community','c1');});
    await page.click('#pc-form button:has-text("keep or change")');
    await page.waitForFunction(()=>typeof visitWizard!=='undefined'&&visitWizard&&visitWizard.pending.onBack,null,{timeout:10000});
    await page.click('#mb button:has-text("Back to correspondence")');
    await page.waitForSelector('#pc-form',{timeout:10000});n++;
    await page.evaluate(()=>PatientCommunications.cancel());
    // Bold / italic / underline / colour in the communication text: shown
    // formatted in the editor, saved as markers, shown formatted afterwards.
    let saved=null;
    await page.evaluate(()=>{const rpc=SB.rpc;SB.rpc=async(name,args)=>{if(name==='save_patient_communication')window.__savedNotes=args.p_payload.notes;return rpc(name,args);};});
    await page.evaluate(()=>PatientCommunications.open('community','c1'));
    assert.equal(await page.locator('.pc-rich-toolbar .pc-fmt').count(),3,'B I U buttons');
    assert.equal(await page.locator('.pc-rich-toolbar .pc-swatch').count(),6,'colour swatches');n++;
    await page.fill('#pc-notes-rich','Plain start ');
    const sel=async text=>page.evaluate(t=>{const ed=document.getElementById('pc-notes-rich');ed.focus();
      const walker=document.createTreeWalker(ed,NodeFilter.SHOW_TEXT);let node;while((node=walker.nextNode())){const i=node.nodeValue.indexOf(t);if(i>=0){const r=document.createRange();r.setStart(node,i);r.setEnd(node,i+t.length);const s=getSelection();s.removeAllRanges();s.addRange(r);return true;}}return false;},text);
    await page.click('#pc-notes-rich');await page.keyboard.press('End');
    await page.keyboard.type('bold words italic words underlined words red words');
    assert.ok(await sel('bold words'));await page.click('.pc-rich-toolbar [data-pc-cmd=bold]');
    assert.ok(await sel('italic words'));await page.click('.pc-rich-toolbar [data-pc-cmd=italic]');
    assert.ok(await sel('underlined words'));await page.click('.pc-rich-toolbar [data-pc-cmd=underline]');
    assert.ok(await sel('red words'));await page.click('.pc-rich-toolbar .pc-swatch[aria-label="Red text"]');
    const store=await page.evaluate(()=>document.querySelector('#pc-form textarea[name=notes]').value);
    assert.ok(/\*\*bold words\*\*/.test(store),'bold stored: '+store);
    assert.ok(/(^|[^*])\*italic words\*/.test(store),'italic stored: '+store);
    assert.ok(/__underlined words__/.test(store),'underline stored: '+store);
    assert.ok(/\{red\}red words\{\/red\}/.test(store),'colour stored: '+store);n++;
    assert.ok(!/\*\*|__|\{red\}/.test(await page.textContent('#pc-notes-rich')),'no markers visible in the editor');n++;
    await page.click('#pc-save');
    await page.waitForFunction(()=>!!window.__savedNotes,null,{timeout:10000});
    saved=await page.evaluate(()=>window.__savedNotes);
    assert.ok(/\*\*bold words\*\*/.test(saved)&&/\{red\}red words\{\/red\}/.test(saved),'saved with formatting');n++;
    await page.waitForFunction(()=>!document.getElementById('mo')?.classList.contains('open'),null,{timeout:10000});
    await page.evaluate(()=>{PatientCommunications.focus&&PatientCommunications.focus('c1');});
    const shown=await page.evaluate(()=>{const n=[...document.querySelectorAll('.pc-notes')].map(x=>x.innerHTML).find(h=>/bold words/.test(h));return n||'';});
    assert.ok(/<b>bold words<\/b>/.test(shown)&&/<i>italic words<\/i>/.test(shown)&&/<u>underlined words<\/u>/.test(shown)&&/color:\s*#dc2626|rgb\(220, 38, 38\)/.test(shown),'shown formatted: '+shown);n++;
    // Reopening shows formatting, not markers, and does not count as a change.
    await page.evaluate(()=>PatientCommunications.open('community','c1'));
    assert.ok(await page.locator('#pc-notes-rich b').count()>=1,'reopened formatted');
    page.once('dialog',dl=>{throw new Error('unexpected discard prompt: '+dl.message());});
    await page.evaluate(()=>PatientCommunications.cancel());n++;
    assert.deepEqual(errors.filter(e=>!/supabase|realtime|channel/i.test(e)),[],'page errors');
    console.log('Correspondence appliance change checks passed ('+n+' assertions)');
  }finally{await browser.close();server.kill();}
})().catch(e=>{console.error(e);process.exit(1);});
