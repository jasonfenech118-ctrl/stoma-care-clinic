// Research workspace inside the full app (index.html) with a synthetic Supabase
// stand-in and the test-only research_* backend (research-fake-rpc.js).
// Roles, verification, relationships, grounded theory, Clinical Intelligence,
// Power BI export, audit, sign-in changes; desktop and phone widths.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const PORT=Number(process.env.RW_TEST_PORT||8793),BASE='http://127.0.0.1:'+PORT;
const server=spawn('python3',['-m','http.server',String(PORT),'--bind','127.0.0.1','--directory',ROOT],{stdio:'ignore'});
await new Promise((res,rej)=>{const t0=Date.now();(function ping(){http.get(BASE+'/build.json',r=>{r.resume();res();}).on('error',()=>Date.now()-t0>10000?rej(new Error('no server')):setTimeout(ping,150));})();});
const FAKE=fs.readFileSync(path.join(ROOT,'research/research-fake-rpc.js'),'utf8');
const browser=await chromium.launch();
let n=0;const ok=(c,m)=>{assert.ok(c,m);n++;};
const SHOTS=process.env.RW_SHOTS;const shot=async(page,name,W)=>{if(SHOTS)await page.screenshot({path:path.join(SHOTS,name+'-'+W+'.png')});};
const D=k=>{const d=new Date();d.setDate(d.getDate()+k);return d.toISOString().slice(0,10);};
const U=s=>'00000000-0000-4000-8000-0000000000'+s;
const USERS={reviewer:U('b2'),analyst:U('c3'),qualitative:U('d4'),administrator:U('a1'),outsider:U('e5')};
const STUDY='40000000-0000-4000-8000-000000000001',PID='10000000-0000-4000-8000-000000000001';
const ts=D(-1)+'T10:00:00Z';
const db={patients:[{id:PID,first_name:'Test',surname:'Alpha',id_card:'9100001T',sex:'Female',date_of_birth:'1950-01-01',stoma_type:'End Colostomy',stoma_location:'LIF',surgery_date:D(-300),procedure_performed:"Hartmann's procedure",followup_status:'active',updated_at:ts}],
  patient_history_entries:[
    {id:'20000000-0000-4000-8000-000000000001',patient_id:PID,category:'lab',entry_date:D(-290),date_precision:'day',title:'CRP',result:'85',lab_unit:'mg/L',updated_at:ts},
    {id:'20000000-0000-4000-8000-000000000002',patient_id:PID,category:'consult',entry_date:D(-200),title:'Oncology',result:'Completed adjuvant chemotherapy.',updated_at:ts}],
  clinical_records:[{id:'30000000-0000-4000-8000-000000000001',patient_id:PID,record_date:D(-100),title:'Clinic review',detail:'Parastomal hernia noted at review; belt advised.',updated_at:ts}],
  encounters:[{id:'50000000-0000-4000-8000-000000000001',patient_id:PID,encounter_date:D(-99),nursing_report:'Appliance changed to convex; peristomal skin damage improving.',updated_at:ts}],
  appointments:[],staff:[],audit_log:[],localities:[],firms:[],complication_types:[],leave_records:[],roster:[],public_holidays:[]};
function cohort(N){let s=7;const R=()=>{s^=s<<13;s>>>=0;s^=s>>17;s^=s<<5;s>>>=0;return s/4294967296;};const rows=[];
  for(let i=0;i<N;i++){const code='S-'+(0x10000000+i).toString(16).toUpperCase(),b={research_code:code,age_band:['50–59','60–69','70–79'][i%3],sex:i%2?'Male':'Female',followup_days:200+Math.floor(R()*400),stoma_attributed:true,numeric_value:null,unit:null};
    const add=(kind,c,day,x={})=>rows.push({...b,kind,code:c,day_offset:day,event_month:day==null?null:new Date(Date.UTC(2024,i%12,1)).toISOString().slice(0,10),...x});
    add('clinical_event','index_surgery',0);const rt=R()<0.4;if(rt)add('treatment_exposure','radiotherapy',-20);
    if(R()<(rt?0.6:0.15))add('complication','parastomal_hernia',30+Math.floor(R()*150));
    const crp=5+R()*50;add('laboratory','crp',2,{numeric_value:crp,unit:'mg/L'});add('laboratory','albumin',2,{numeric_value:45-crp/3,unit:'g/L'});
    add('nursing_intervention','encounter_recorded',10);if(R()<0.5)add('appliance_change','convex_appliance',20);}
  return rows;}
const RD={studies:[{id:STUDY,title:'Synthetic stoma outcomes study',methodology:'mixed',predictive_models_authorised:false}],
  members:Object.entries(USERS).filter(([r])=>r!=='outsider').map(([role,user_id])=>({study_id:STUDY,user_id,role,email:role+'@example.test'})),dataset:cohort(80)};

async function open(who,W,H,extra){
  const ctx=await browser.newContext({viewport:{width:W,height:H},acceptDownloads:true});
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/,r=>{if(/supabase-js/.test(r.request().url()))return r.fulfill({path:path.join(ROOT,'research/app-stub.js'),contentType:'text/javascript'});return r.abort();});
  await ctx.addInitScript(({d,rd,user,extra})=>{window.__DB=JSON.parse(JSON.stringify(d));window.__RD=JSON.parse(JSON.stringify(rd));if(extra)Object.assign(window.__RD,extra);window.__AUTH={user:{id:user,email:'nurse@example.test',user_metadata:{full_name:'Test Nurse'}}};},{d:db,rd:RD,user:USERS[who],extra:extra||null});
  await ctx.addInitScript(FAKE);
  // While it is being tested the Research workspace appears only in testing mode
  // (an account allowed to use the 2027 preview that has chosen it). Here every
  // synthetic study member is such a tester unless the test says otherwise.
  const tester=!(extra&&extra.notTesting);
  await ctx.route(/assets\/roster-version\.js/,async r=>{const src=fs.readFileSync(path.join(ROOT,'assets/roster-version.js'),'utf8').replace('const OLD_CLOSED=true;','const OLD_CLOSED=false;');
    r.fulfill({contentType:'text/javascript',body:tester?src.replace("user.id===JASON_ID","["+JSON.stringify(Object.values(USERS))+"].flat().includes(user.id)"):src});});
  await ctx.addInitScript(({u,tester})=>{try{localStorage.setItem('sr2027-pref:'+u,JSON.stringify({version:tester?'2027':'current',at:Date.now()}));}catch(e){}},{u:USERS[who],tester});
  const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(BASE+'/index.html?stay=1');
  await page.waitForFunction(()=>document.getElementById('app')&&document.getElementById('app').style.display==='block',null,{timeout:15000});
  await page.waitForTimeout(800);
  return {ctx,page,errors};
}
const btnShown=page=>page.evaluate(()=>{const b=document.getElementById('research-btn');return !!b&&getComputedStyle(b).display!=='none';});
const status=page=>page.locator('#rw-status').innerText();
const noSideways=page=>page.evaluate(()=>{const o=document.getElementById('rw-overlay');return !o||o.scrollWidth<=o.clientWidth+1;});
async function untilStatus(page,re,msg){await page.waitForFunction(r=>new RegExp(r).test(document.getElementById('rw-status').textContent),re.source,{timeout:8000}).catch(()=>{});ok(re.test(await status(page)),msg+' (status: '+await status(page)+')');}
const tabs=page=>page.locator('#rw-overlay .rw-tab').allInnerTexts();

try{
  for(const [W,H] of [[1300,900],[390,844]]){
    // ── outsiders and a database without the platform see nothing ──
    {const {ctx,page,errors}=await open('outsider',W,H);ok(!(await btnShown(page)),W+' no research button for a non-member');
      ok(!errors.filter(e=>!/supabase|realtime|channel/i.test(e)).length,W+' no errors (outsider)');await ctx.close();}
    {const {ctx,page}=await open('reviewer',W,H,{notInstalled:true});ok(!(await btnShown(page)),W+' no button when the platform is not installed');await ctx.close();}
    {const {ctx,page}=await open('reviewer',W,H,{notTesting:true});ok(!(await btnShown(page)),W+' no button for a study member who is not in testing mode');ok(await page.isHidden('#sr-testing-banner'),W+' no testing strip');await ctx.close();}

    // ── reviewer: extract, submit, evidence, review, history, relationship ──
    {const {ctx,page,errors}=await open('reviewer',W,H);
      ok(await btnShown(page),W+' reviewer sees the research button');
      await page.evaluate(pid=>openPatientRecord(pid),PID);await page.waitForTimeout(2000);
      await page.click('#research-btn');await page.waitForSelector('#rw-overlay .rw-tab.is-on');
      const t=await tabs(page);ok(t.length===2&&/Verification/.test(t[0])&&/Relationships/.test(t[1]),W+' reviewer has verification and relationships only: '+t);
      await page.click('[data-act=extract]');await page.waitForSelector('[data-act=submit-candidates]',{timeout:15000});
      const ex=await page.locator('#rw-extract').innerText();ok(/\b\d+\b candidates? found in Test Alpha/.test(ex),W+' candidates listed before sending: '+ex.slice(0,120));
      await page.click('[data-act=submit-candidates]');await untilStatus(page,/added to the queue/,W+' candidates sent');
      await page.waitForSelector('.rw-obs');const cards=await page.locator('.rw-obs').count();ok(cards>=4,W+' queue holds the candidates ('+cards+')');
      const herniaCard=page.locator('.rw-obs',{hasText:'parastomal hernia mention'}).first();
      await herniaCard.locator('[data-act=evidence]').click();await herniaCard.locator('mark').first().waitFor();
      ok(/parastomal hernia/i.test(await herniaCard.locator('mark').first().innerText()),W+' evidence read live with the term highlighted');
      ok(/not stored in the research database/.test(await herniaCard.innerText()),W+' evidence is not copied');
      await herniaCard.locator('[data-act=decide]').click();
      await herniaCard.locator('input[value=verified]').check();await herniaCard.locator('input[name=code]').fill('parastomal_hernia_mention');
      await herniaCard.locator('textarea[name=rationale]').fill('Hernia documented at clinic review');await herniaCard.locator('form button:not([type=button])').click();
      await untilStatus(page,/specific clinical code/,W+' a mention cannot be verified');
      await herniaCard.locator('input[name=code]').fill('parastomal_hernia');await herniaCard.locator('form button:not([type=button])').click();
      await untilStatus(page,/revision 1/,W+' verified as revision 1');
      await shot(page,'verification',W);
      await page.waitForFunction(()=>!/parastomal hernia mention/.test(document.getElementById('rw-queue').textContent));
      ok(true,W+' verified finding leaves the unverified list');
      await page.selectOption('select[data-ch=qstatus]','verified');await page.waitForSelector('.rw-obs');
      await page.locator('.rw-obs').first().locator('[data-act=history]').click();await page.waitForSelector('.rw-obs .rw-table');
      ok(/Hernia documented at clinic review/.test(await page.locator('.rw-obs .rw-table').first().innerText()),W+' history shows the decision and rationale');
      await page.selectOption('select[data-ch=qstatus]','unverified');await page.waitForSelector('.rw-obs');
      const boxes=page.locator('.rw-obs input[data-act=select]');await boxes.nth(0).check();await boxes.nth(1).check();
      await page.waitForSelector('form[data-form=relate]');
      await page.selectOption('form[data-form=relate] select[name=kind]','temporal');await page.fill('form[data-form=relate] textarea','Recorded within weeks of each other');
      await page.click('form[data-form=relate] button.rw-primary');await untilStatus(page,/Relationship proposed/,W+' relationship proposed');
      await page.click('[data-tab=relations]');await page.waitForSelector('#rw-rels .rw-obs');
      ok(/Temporal association only/.test(await page.locator('#rw-rels').innerText()),W+' relationship listed with its class');
      await page.locator('#rw-rels input[value=uncertain]').first().check();await page.locator('#rw-rels input[name=rationale]').first().fill('Order of events unclear');
      await page.locator('#rw-rels form button:not([type=button])').first().click();await untilStatus(page,/Saved/,W+' relationship reviewed');
      ok(await noSideways(page),W+' no sideways scroll (reviewer)');
      await page.keyboard.press('Escape');ok(!(await page.locator('#rw-overlay').count()),W+' Escape closes and clears the workspace');
      // switching to another account closes it and hides the button
      await page.click('#research-btn');await page.waitForSelector('#rw-overlay');
      await page.evaluate(u=>{window.__AUTH.user={id:u,email:'other@example.test',user_metadata:{}};window.__authEmit('SIGNED_IN',{user:window.__AUTH.user});},USERS.outsider);
      await page.waitForFunction(()=>!document.getElementById('rw-overlay'));await page.waitForTimeout(300);
      ok(!(await btnShown(page)),W+' another account: workspace closed and button hidden');
      ok(!errors.filter(e=>!/supabase|realtime|channel/i.test(e)).length,W+' no page errors (reviewer): '+errors.join(' | '));await ctx.close();}

    // ── qualitative researcher: grounded theory ──
    {const {ctx,page,errors}=await open('qualitative',W,H);
      await page.click('#research-btn');await page.waitForSelector('#rw-gt-codes');
      const t=await tabs(page);ok(t.length===1&&/Grounded theory/.test(t[0]),W+' qualitative role sees grounded theory only');
      const exForm=page.locator('form[data-entity=excerpt]');
      await page.locator('#rw-gt-excerpts > summary').click();
      await exForm.locator('textarea[name=body]').fill('Patient 1234567M says the bag leaks at night.');await exForm.locator('button:not([type=button])').click();
      await untilStatus(page,/identifier/,W+' excerpt with an ID card number refused');
      for(const b of ['The bag leaks at night and I wake up wet.','Night leaks make me scared to sleep away from home.','Since the convex bag the leaks at night stopped.']){
        await page.locator('form[data-entity=excerpt] textarea[name=body]').fill(b);await page.locator('form[data-entity=excerpt] input[name=source_label]').fill('Interview, participant');await page.locator('form[data-entity=excerpt] button:not([type=button])').click();await untilStatus(page,/Saved/,W+' excerpt saved');}
      await page.locator('#rw-gt-excerpts > summary').click({trial:true}).catch(()=>{});
      const codeForm=page.locator('form[data-entity=code]').last();
      await codeForm.locator('input[name=label]').fill('Fear of night leaks');await codeForm.locator('textarea[name=definition]').fill('Worry about leakage during sleep');await codeForm.locator('button:not([type=button])').click();
      await untilStatus(page,/Saved/,W+' code added');
      if(!(await page.locator('#rw-gt-excerpts').evaluate(d=>d.open)))await page.locator('#rw-gt-excerpts > summary').click();
      await page.locator('form[data-entity=assignment]').first().locator('button:not([type=button])').click();await untilStatus(page,/Saved/,W+' code applied to an excerpt');
      await page.click('[data-act=gt-suggest]');await untilStatus(page,/suggestions? added/,W+' automated suggestions added');
      ok(/Automated suggestion — needs researcher verification/.test(await page.locator('#rw-gt-codes').innerText()),W+' suggestions clearly labelled');
      await page.locator('[data-act=gt-accept]').first().click();await untilStatus(page,/Accepted/,W+' a suggestion accepted by the researcher');
      await page.locator('[data-act=gt-compare]').first().click();await page.waitForSelector('.rw-compare');
      ok(await page.locator('.rw-compare blockquote').count()>=1,W+' constant comparison shows coded excerpts side by side');
      if(!(await page.locator('#rw-gt-categories').evaluate(d=>d.open)))await page.locator('#rw-gt-categories > summary').click();
      for(const c of ['Night-time vulnerability','Appliance trust']){await page.locator('form[data-entity=category] input[name=label]').fill(c);await page.locator('form[data-entity=category] button:not([type=button])').click();await untilStatus(page,/Saved/,W+' category saved');}
      await page.locator('form[data-entity=category_code] button:not([type=button])').click();await untilStatus(page,/Saved/,W+' code placed in a category');
      await page.locator('form[data-entity=category_link] select[name=to]').selectOption({index:1});await page.locator('form[data-entity=category_link] button:not([type=button])').click();await untilStatus(page,/Saved/,W+' categories related (axial coding)');
      if(!(await page.locator('#rw-gt-memos').evaluate(d=>d.open)))await page.locator('#rw-gt-memos > summary').click();
      await page.locator('form[data-entity=memo] input[name=title]').fill('Night as a threat');await page.locator('form[data-entity=memo] textarea').fill('Leaks at night shape where people are willing to sleep.');await page.locator('form[data-entity=memo] button:not([type=button])').click();await untilStatus(page,/Saved/,W+' memo saved');
      if(!(await page.locator('#rw-gt-negative').evaluate(d=>d.open)))await page.locator('#rw-gt-negative > summary').click();
      await page.locator('form[data-entity=negative_case] textarea').fill('Leaks stopped after a convex appliance, so fear faded.');await page.locator('form[data-entity=negative_case] button:not([type=button])').click();await untilStatus(page,/Saved/,W+' negative case saved');
      if(!(await page.locator('#rw-gt-sampling').evaluate(d=>d.open)))await page.locator('#rw-gt-sampling > summary').click();
      await page.locator('form[data-entity=sampling] input[name=category_gap]').fill('Appliance trust in urostomy');await page.locator('form[data-entity=sampling] textarea').fill('Only colostomy voices so far');await page.locator('form[data-entity=sampling] button:not([type=button])').click();await untilStatus(page,/Saved/,W+' sampling decision saved');
      if(!(await page.locator('#rw-gt-props').evaluate(d=>d.open)))await page.locator('#rw-gt-props > summary').click();
      await page.locator('form[data-entity=proposition]').last().locator('textarea').fill('Trust in the appliance reduces night-time fear.');await page.locator('form[data-entity=proposition]').last().locator('button:not([type=button])').click();await untilStatus(page,/Saved/,W+' proposition saved');
      await page.locator('form[data-entity=proposition_evidence] button:not([type=button])').first().click();await untilStatus(page,/Saved/,W+' evidence linked to the proposition');
      ok(/1 supports/.test(await page.locator('#rw-gt-props').innerText()),W+' proposition shows its supporting evidence');
      await shot(page,'grounded-theory',W);
      await page.locator('form[data-entity=code]').last().locator('input[name=label]').fill('=SUM(1,2)');await page.locator('form[data-entity=code]').last().locator('button:not([type=button])').click();await untilStatus(page,/Saved/,W+' code with a formula-like label saved');
      const dl=page.waitForEvent('download');await page.click('[data-act=gt-codebook]');const cb=await dl;ok(/codebook\.csv$/.test(cb.suggestedFilename()),W+' codebook downloads');
      const cbText=fs.readFileSync(await cb.path(),'utf8');ok(/'=SUM\(1,2\)/.test(cbText)&&!/(^|,)"?=SUM/m.test(cbText),W+' formula-like cells are neutralised in CSV downloads');
      ok(await page.evaluate(()=>ResearchWorkspace._csvCell('-5')==='-5'&&ResearchWorkspace._csvCell('@x')==="'@x"),W+' negative numbers kept, @ cells neutralised');
      ok(await noSideways(page),W+' no sideways scroll (grounded theory)');
      ok(!errors.filter(e=>!/supabase|realtime|channel/i.test(e)).length,W+' no page errors (qualitative): '+errors.join(' | '));await ctx.close();}

    // ── analyst: Clinical Intelligence, Power BI, read-only grounded theory ──
    {const {ctx,page,errors}=await open('analyst',W,H);
      await page.click('#research-btn');await page.waitForSelector('#rw-overlay .rw-tab');
      const t=await tabs(page);ok(t.some(x=>/Clinical Intelligence/.test(x))&&t.some(x=>/Power BI/.test(x))&&!t.some(x=>/Verification/.test(x)),W+' analyst tabs: '+t);
      ok(/Read-only for analysts/.test(await page.locator('#rw-body').innerText())&&!(await page.locator('#rw-body form').count()),W+' grounded theory is read-only for analysts');
      await page.click('[data-tab=ci]');await page.waitForSelector('.rw-tiles',{timeout:15000});
      await shot(page,'intelligence',W);
      const body=await page.locator('#rw-body').innerText();
      ok(/80\s*\n?\s*subjects \(denominator\)/.test(body),W+' denominator shown');
      ok(/Predictive and prescriptive analytics — inactive/.test(body),W+' predictive analytics inactive without governance');
      ok(/Hypothesis only/.test(body)&&/q \(BH\)/.test(body),W+' hypotheses labelled and q-values shown');
      ok(await page.locator('svg.rw-chart').count()>=1,W+' survival chart drawn');
      ok(!/S-1[0-9A-F]{7}/.test(body),W+' no subject codes on the dashboard');
      await page.click('[data-tab=bi]');const dl=page.waitForEvent('download');await page.click('[data-act=bi-export]');
      const file=await dl;const csv=fs.readFileSync(await file.path(),'utf8');
      ok(/kind,code,subjects/.test(csv)&&csv.trim().split('\n').slice(1).every(l=>+l.split(',')[2]>=5),W+' export holds only cells of 5 or more');
      ok(await noSideways(page),W+' no sideways scroll (analyst)');
      ok(!errors.filter(e=>!/supabase|realtime|channel/i.test(e)).length,W+' no page errors (analyst): '+errors.join(' | '));await ctx.close();}

    // ── administrator: audit trail and members ──
    {const {ctx,page,errors}=await open('administrator',W,H);
      await page.click('#research-btn');await page.waitForSelector('#rw-overlay .rw-tab');
      ok((await tabs(page)).length===6,W+' administrator sees every area');
      await page.click('[data-tab=ci]');await page.waitForSelector('.rw-tiles',{timeout:15000});
      await page.click('[data-tab=admin]');await page.waitForSelector('#rw-audit table');
      ok(/analysis_read/.test(await page.locator('#rw-audit').innerText()),W+' dataset reads are in the audit trail');
      ok(/reviewer@example\.test/.test(await page.locator('#rw-members').innerText()),W+' members listed');
      await page.fill('form[data-form=member] input[name=user]',USERS.administrator);await page.locator('form[data-form=member] input[name=active]').uncheck();
      await page.click('form[data-form=member] button:not([type=button])');await untilStatus(page,/cannot remove your own access/,W+' administrator cannot remove their own access');
      ok(!errors.filter(e=>!/supabase|realtime|channel/i.test(e)).length,W+' no page errors (administrator)');await ctx.close();}
  }
  console.log('Research workspace checks passed ('+n+' assertions)');
}finally{await browser.close();server.kill();}
