/* ═══════════════════════════════════════════════════════════════════════════
   Research workspace (Release 2) — shown ONLY to signed-in members of a
   research study (public.research_my_memberships). Everything goes through
   the research_* database functions, which check the member's role on the
   server; this screen only hides what a role cannot use.

   • Verification — find candidate findings in the open patient's record (the
     pure extractor in research/pipeline.mjs, on this device), send them to the
     study, and verify / reject each one with a written rationale. Evidence is
     read live from the source record, never copied into the research store.
   • Relationships — propose and review links between two findings.
   • Grounded theory — codebook (open → focused → axial → theoretical),
     excerpts and coding, constant comparison, categories and their
     relationships, memos, negative cases, theoretical sampling, propositions
     with evidence. Automated suggestions are labelled and count for nothing
     until a researcher accepts them. No outside AI service is used.
   • Clinical Intelligence — research/intelligence.mjs over the pseudonymised,
     verified dataset; denominators, intervals, q-values and suppression.
   • Power BI & exports, Audit & members.
   Closing the workspace, signing out or switching user clears everything.
   ═══════════════════════════════════════════════════════════════════════════ */
(function(){
'use strict';
const KIND={clinical_event:'Clinical event',treatment_exposure:'Treatment exposure',complication:'Complication',nursing_intervention:'Nursing intervention',outcome:'Outcome',laboratory:'Laboratory',risk_factor:'Risk factor',appliance_change:'Appliance change',pathway_step:'Pathway step'};
const REL={temporal:'Temporal association only',documented_indication:'Documented indication',documented_causation:'Documented causation',clinical_suspicion:'Clinical suspicion',potential_contributing_factor:'Possible contributing factor',hypothesis:'Research hypothesis'};
const STAGES={initial:'Open (initial) coding',focused:'Focused coding',axial:'Axial coding',theoretical:'Theoretical coding'};
const RELATIONS={condition:'is a condition for',context:'is the context of',action_strategy:'is an action / strategy in',consequence:'is a consequence of',property_of:'is a property of',associated:'is associated with'};
const MEMO_KINDS={analytic:'Analytic',theoretical:'Theoretical',methodological:'Methodological',negative_case:'Negative case',sampling:'Sampling'};
const PROP_STATUS={emerging:'Emerging',tentative:'Tentative',supported:'Supported',refuted:'Refuted',set_aside:'Set aside'};
const ROLE_LABEL={reviewer:'Reviewer',analyst:'Analyst',qualitative:'Qualitative researcher',administrator:'Administrator'};
const SUGGESTION='Automated suggestion — needs researcher verification';
const TABS=[
  {id:'verify',label:'Verification',icon:'✅',ok:()=>isRole('reviewer')},
  {id:'relations',label:'Relationships',icon:'🔗',ok:()=>isRole('reviewer')},
  {id:'gt',label:'Grounded theory',icon:'🧩',ok:()=>isRole('qualitative')||isRole('analyst')},
  {id:'ci',label:'Clinical Intelligence',icon:'📈',ok:()=>isRole('analyst')},
  {id:'bi',label:'Power BI & exports',icon:'📤',ok:()=>isRole('analyst')},
  {id:'admin',label:'Audit & members',icon:'🛡',ok:()=>isRole('administrator')}];

let cfg={},members=[],study=null,tab=null,userId=null,lastFocus=null,gen=0;
let queue={status:'unverified',rows:[],selected:[]},prepared=null,gt=null,ci=null;

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const words=c=>String(c||'').replace(/_/g,' ');
const num=(x,d=2)=>x==null||x===''||!Number.isFinite(+x)?'—':(+x).toFixed(d);
const pct=x=>x==null||!Number.isFinite(+x)?'—':(100*x).toFixed(1)+'%';
const ci95=o=>o&&o.lower!=null?pct(o.p)+' ('+pct(o.lower)+'–'+pct(o.upper)+')':'—';
const pv=p=>p==null?'—':p<0.001?'<0.001':(+p).toFixed(3);
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');};
const isRole=r=>!!study&&(study.role==='administrator'||study.role===r);
const $=s=>document.querySelector('#rw-overlay '+s);
function friendly(e){
  const code=e&&e.code,msg=String((e&&e.message)||e||'');
  if(code==='42501'||/access denied/i.test(msg))return 'You do not have access to this part of the study.';
  if(code==='PGRST202'||/could not find the function|function .* does not exist/i.test(msg))return 'The research platform is not installed on the database yet (sql/research-platform.sql).';
  return msg||'Something went wrong.';
}
async function rpc(name,args){const {data,error}=await cfg.db.rpc(name,args||{});if(error)throw error;return data;}
function say(text,bad){const s=$('#rw-status');if(s){s.textContent=text||'';s.classList.toggle('is-bad',!!bad);}}
function moduleURL(path){return new URL(path+'?v='+encodeURIComponent(typeof APP_BUILD!=='undefined'?APP_BUILD:'1'),document.baseURI).href;}
// A cell starting with = + - @ (or a tab / return) would run as a formula in Excel: prefix it with ' (CSV injection).
function csvCell(v){const s=String(v??'');return /^[=+\-@\t\r]/.test(s)&&!/^-?\d+(\.\d+)?$/.test(s)?"'"+s:s;}
function download(name,rows){
  const csv=rows.map(r=>r.map(v=>{const s=csvCell(v);return /[",\n]/.test(s)?'"'+s.replace(/"/g,'""')+'"':s;}).join(',')).join('\n');
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['﻿'+csv],{type:'text/csv'}));a.download=name;document.body.appendChild(a);a.click();
  setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove();},500);
}
const tbl=(head,rows,cls)=>`<div class="rw-tw"><table class="rw-table ${cls||''}"><thead><tr>${head.map(h=>`<th scope="col">${esc(h)}</th>`).join('')}</tr></thead><tbody>${rows.length?rows.map(r=>`<tr>${r.map(c=>`<td>${c}</td>`).join('')}</tr>`).join(''):`<tr><td colspan="${head.length}" class="rw-muted">Nothing to show.</td></tr>`}</tbody></table></div>`;

/* ───────── membership, button, sign-in changes ───────── */
async function init(o){
  cfg=Object.assign({},o||{});
  try{const s=await cfg.db.auth.getSession();userId=s&&s.data&&s.data.session&&s.data.session.user?s.data.session.user.id:null;}catch(e){}
  await refresh();
  try{cfg.db.auth.onAuthStateChange((ev,session)=>{
    const id=session&&session.user?session.user.id:null;
    if(ev==='SIGNED_OUT'||id!==userId){userId=id;close();members=[];study=null;showButton();if(id)refresh();}
  });}catch(e){}
}
async function refresh(){
  const my=++gen;let list=[];
  try{const d=await rpc('research_my_memberships');list=Array.isArray(d)?d:[];}catch(e){list=[];}
  if(my!==gen)return;
  members=list;if(study&&!members.some(m=>m.study_id===study.study_id))study=null;
  showButton();
}
function showButton(){const b=document.getElementById('research-btn');if(b)b.style.display=members.length?'':'none';}

/* ───────── shell ───────── */
function open(t){
  if(!members.length)return;
  if(!study)study=members[0];
  lastFocus=document.activeElement;
  let ov=document.getElementById('rw-overlay');
  if(!ov){
    ov=document.createElement('div');ov.id='rw-overlay';ov.className='rw-overlay';
    ov.setAttribute('role','dialog');ov.setAttribute('aria-modal','true');ov.setAttribute('aria-labelledby','rw-title');
    ov.addEventListener('click',onClick);ov.addEventListener('submit',onSubmit);ov.addEventListener('change',onChange);
    document.body.appendChild(ov);
  }
  document.body.classList.add('rw-open');
  document.addEventListener('keydown',onKey,true);
  const allowed=TABS.filter(x=>x.ok()).map(x=>x.id);
  tab=allowed.includes(t)?t:allowed.includes(tab)?tab:allowed[0];
  shell();
  const h=$('#rw-title');if(h)h.focus();
}
function shell(){
  const ov=document.getElementById('rw-overlay');if(!ov)return;
  const tabs=TABS.filter(x=>x.ok());
  ov.innerHTML=`<div class="rw-shell">
    <header class="rw-head">
      <h2 id="rw-title" tabindex="-1">🔬 Research workspace</h2>
      <label class="rw-study">Study <select data-ch="study" aria-label="Study">${members.map(m=>`<option value="${esc(m.study_id)}"${study&&m.study_id===study.study_id?' selected':''}>${esc(m.title)}</option>`).join('')}</select></label>
      <span class="rw-role">${esc(ROLE_LABEL[study.role]||study.role)}</span>
      <button type="button" class="rw-close" data-act="close" aria-label="Close the research workspace">✕</button>
    </header>
    <p class="rw-gov">Synthetic or pseudonymised data only leaves this screen. Extracted findings are <b>candidates</b> until a reviewer verifies them; associations are not causes; nothing here predicts for an individual patient.</p>
    <nav class="rw-tabs" role="tablist" aria-label="Research areas">${tabs.map(x=>`<button type="button" role="tab" id="rw-tab-${x.id}" aria-selected="${x.id===tab}" aria-controls="rw-body" data-act="tab" data-tab="${x.id}" class="rw-tab${x.id===tab?' is-on':''}"><span aria-hidden="true">${x.icon}</span> ${esc(x.label)}</button>`).join('')}</nav>
    <div id="rw-status" class="rw-status" role="status" aria-live="polite"></div>
    <main id="rw-body" class="rw-body" role="tabpanel" aria-labelledby="rw-tab-${tab}"></main>
  </div>`;
  renderTab();
}
// Escape closes the workspace wherever the focus is (a re-drawn list can drop it to the page).
function onKey(e){if(e.key==='Escape'&&document.getElementById('rw-overlay')){e.preventDefault();e.stopPropagation();close();}}
function close(){
  document.removeEventListener('keydown',onKey,true);
  const ov=document.getElementById('rw-overlay');if(ov)ov.remove();
  document.body.classList.remove('rw-open');
  queue={status:'unverified',rows:[],selected:[]};prepared=null;gt=null;ci=null;gtOpen=null;
  if(lastFocus&&lastFocus.focus&&document.body.contains(lastFocus))try{lastFocus.focus();}catch(e){}
  lastFocus=null;
}
function renderTab(){
  const body=$('#rw-body');if(!body)return;
  ({verify:renderVerify,relations:renderRelations,gt:renderGT,ci:renderCI,bi:renderBI,admin:renderAdmin}[tab]||(()=>{body.innerHTML='<p>No research areas for this role.</p>';}))(body);
}

/* ───────── verification ───────── */
function renderVerify(body){
  body.innerHTML=`<section class="rw-card"><h3>Progress</h3><div id="rw-progress" class="rw-muted">Loading…</div></section>
    <section class="rw-card"><h3>Find candidates in the open patient's record</h3><div id="rw-extract"></div></section>
    <section class="rw-card"><div class="rw-row"><h3>Review queue</h3>
      <label class="rw-inline">Show <select data-ch="qstatus">${['unverified','uncertain','verified','rejected','all'].map(s=>`<option value="${s}"${s===queue.status?' selected':''}>${s==='all'?'All':s[0].toUpperCase()+s.slice(1)}</option>`).join('')}</select></label></div>
      <div id="rw-relate"></div><div id="rw-queue" class="rw-muted">Loading…</div></section>`;
  loadProgress();renderExtract();loadQueue();
}
async function loadProgress(){
  const host=$('#rw-progress');if(!host)return;
  try{
    const rows=await rpc('research_progress',{p_study:study.study_id})||[];
    const by={unverified:0,uncertain:0,verified:0,rejected:0};rows.forEach(r=>{by[r.verification]=(by[r.verification]||0)+(+r.observations||0);});
    const total=Object.values(by).reduce((a,b)=>a+b,0);
    host.classList.remove('rw-muted');
    host.innerHTML=total?`<div class="rw-bar" role="img" aria-label="${esc(Object.entries(by).map(([k,v])=>v+' '+k).join(', '))}">${Object.entries(by).filter(([,v])=>v).map(([k,v])=>`<span class="rw-bar-${k}" style="flex:${v}"></span>`).join('')}</div>
      <p class="rw-legend">${Object.entries(by).map(([k,v])=>`<span class="rw-dot rw-bar-${k}" aria-hidden="true"></span>${esc(k)} ${v}`).join(' · ')} — ${total} candidates</p>`:'<p>No candidates in this study yet.</p>';
  }catch(e){host.textContent=friendly(e);}
}
function renderExtract(){
  const host=$('#rw-extract');if(!host)return;
  const p=cfg.getPatient&&cfg.getPatient();
  if(!isRole('reviewer')){host.innerHTML='<p class="rw-muted">Reviewers only.</p>';return;}
  if(!p){host.innerHTML='<p>Open a patient record first, then come back here. Only that patient\'s records are read, on this device.</p>';return;}
  const name=[p.first_name,p.surname].filter(Boolean).join(' ')||'this patient';
  if(prepared&&prepared.patientId===String(p.id)){
    const r=prepared.result,kinds={},warn={},rej={};
    r.review.forEach(x=>{kinds[x.candidate.kind]=(kinds[x.candidate.kind]||0)+1;x.warnings.forEach(w=>warn[w]=(warn[w]||0)+1);});
    r.rejected.forEach(x=>(x.errors||[x.reason]).forEach(e=>rej[e]=(rej[e]||0)+1));
    host.innerHTML=`<p><b>${r.review.length}</b> candidate${r.review.length===1?'':'s'} found in ${esc(name)}'s record${r.rejected.length?`; ${r.rejected.length} failed validation and will not be sent`:''}.</p>
      ${Object.keys(kinds).length?`<p class="rw-chips">${Object.entries(kinds).map(([k,n])=>`<span class="rw-chip">${esc(KIND[k]||k)} ${n}</span>`).join('')}</p>`:''}
      ${Object.keys(warn).length?`<p class="rw-small">To check while reviewing: ${Object.entries(warn).map(([w,n])=>esc(words(w))+' ('+n+')').join(', ')}.</p>`:''}
      ${Object.keys(rej).length?`<p class="rw-small">Not sent: ${Object.entries(rej).map(([w,n])=>esc(words(w))+' ('+n+')').join(', ')}.</p>`:''}
      <div class="rw-actions"><button type="button" class="rw-btn rw-primary" data-act="submit-candidates"${r.review.length?'':' disabled'}>Send ${r.review.length} to the review queue</button>
      <button type="button" class="rw-btn" data-act="extract">Search again</button></div>`;
    return;
  }
  host.innerHTML=`<p>Open record: <b>${esc(name)}</b>. The app reads this patient's hospital records, clinical reviews, encounters and appointments and lists possible findings. Nothing is sent until you choose to.</p>
    <div class="rw-actions"><button type="button" class="rw-btn rw-primary" data-act="extract">Find candidates in ${esc(name)}'s record</button></div>`;
}
async function extract(){
  const p=cfg.getPatient&&cfg.getPatient();if(!p)return renderExtract();
  say('Reading the record…');
  try{
    const pid=String(p.id),read=async(t,col)=>{const {data,error}=await cfg.db.from(t).select('*').eq(col||'patient_id',pid);if(error)throw error;return data||[];};
    const [pat,history,clinicalRecords,encounters,appointments,mod]=await Promise.all([read('patients','id'),read('patient_history_entries'),read('clinical_records'),read('encounters'),read('appointments'),import(moduleURL('research/pipeline.mjs'))]);
    const patient=pat[0];if(!patient)throw new Error('The patient record could not be read.');
    let stomas=[];try{stomas=(typeof patient.extra_stomas==='string'?JSON.parse(patient.extra_stomas):patient.extra_stomas)||[];}catch(e){}
    const result=mod.prepareReview({studyId:study.study_id,subjectId:'00000000-0000-4000-8000-000000000000',patientId:pid,asOf:today(),patient,history,clinicalRecords,encounters,appointments,knownStomaUids:(Array.isArray(stomas)?stomas:[]).map(s=>s&&s.uid).filter(Boolean)});
    prepared={patientId:pid,result};say('');renderExtract();
  }catch(e){say(/scope/i.test(String(e&&e.message))?'This record cannot be used for research extraction (its identifiers are not in the expected form).':friendly(e),true);}
}
async function submitCandidates(){
  if(!prepared)return;
  const items=prepared.result.review.map(x=>{const c=x.candidate;return {kind:c.kind,code:c.code,event_date:c.event_date||null,record_date:c.record_date||null,date_precision:c.date_precision||'unknown',
    numeric_value:Number.isFinite(c.numeric_value)?c.numeric_value:null,unit:c.unit||null,stoma_uid:c.stoma_uid||null,
    evidence:{source_table:c.evidence.source_table,source_id:c.evidence.source_id,source_version:c.evidence.source_version,extraction_rule:c.evidence.extraction_rule}};});
  say('Sending…');let n=0,d=0,b=0;
  try{
    for(let i=0;i<items.length;i+=500){const r=await rpc('research_submit_candidates',{p_study:study.study_id,p_patient:prepared.patientId,p_candidates:items.slice(i,i+500)})||{};n+=+r.new||0;d+=+r.duplicates||0;b+=+r.rejected||0;}
    prepared=null;renderExtract();say(n+' added to the queue'+(d?', '+d+' already there':'')+(b?', '+b+' refused by the server':'')+'.');loadProgress();loadQueue();
  }catch(e){say(friendly(e),true);}
}
async function loadQueue(){
  const host=$('#rw-queue');if(!host)return;
  try{queue.rows=await rpc('research_review_queue',{p_study:study.study_id,p_status:queue.status,p_limit:200})||[];queue.selected=queue.selected.filter(id=>queue.rows.some(r=>r.observation_id===id));drawQueue();}
  catch(e){host.textContent=friendly(e);}
}
function drawQueue(){
  const host=$('#rw-queue');if(!host)return;host.classList.remove('rw-muted');
  host.innerHTML=queue.rows.length?queue.rows.map(r=>`<article class="rw-obs" data-obs="${esc(r.observation_id)}">
    <header class="rw-obs-h"><label class="rw-sel"><input type="checkbox" data-act="select" value="${esc(r.observation_id)}"${queue.selected.includes(r.observation_id)?' checked':''} aria-label="Select this finding to relate it to another"> <b>${esc(r.research_code)}</b></label>
      <span class="rw-chip">${esc(KIND[r.kind]||r.kind)}</span><span class="rw-code">${esc(words(r.code))}</span>
      ${r.origin==='ai_suggestion'?`<span class="rw-sugg">${SUGGESTION}</span>`:''}<span class="rw-state rw-st-${esc(r.verification)}">${esc(r.verification)}</span></header>
    <p class="rw-small">${r.event_date?'Event '+esc(r.event_date):'Event date unknown'} · recorded ${esc(r.record_date||'—')}${r.numeric_value!=null?' · '+esc(r.numeric_value)+' '+esc(r.unit||''):''} · rule ${esc(r.extraction_rule||'—')} · ${esc(words(r.source_table||''))}${r.revision?` · revision ${r.revision}: ${esc(r.latest_decision)} — “${esc(r.latest_rationale)}”`:''}</p>
    <div class="rw-actions"><button type="button" class="rw-btn" data-act="evidence">Show evidence</button><button type="button" class="rw-btn" data-act="decide">Review</button>
      <button type="button" class="rw-btn" data-act="history">History</button><button type="button" class="rw-btn" data-act="open-record">Open record</button></div>
    <div class="rw-slot"></div></article>`).join(''):'<p class="rw-muted">Nothing in this list.</p>';
  drawRelate();
}
function drawRelate(){
  const host=$('#rw-relate');if(!host)return;
  const sel=queue.selected.map(id=>queue.rows.find(r=>r.observation_id===id)).filter(Boolean);
  if(sel.length!==2){host.innerHTML=sel.length===1?'<p class="rw-small">Select one more finding of the same subject to propose a relationship.</p>':'';return;}
  if(sel[0].research_code!==sel[1].research_code){host.innerHTML='<p class="rw-small rw-bad">A relationship joins two findings of the same subject.</p>';return;}
  host.innerHTML=`<form class="rw-form rw-relate" data-form="relate"><b>Propose a relationship (${esc(sel[0].research_code)})</b>
    <p>${esc(words(sel[0].code))} <select name="kind" aria-label="Relationship">${Object.entries(REL).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select> → ${esc(words(sel[1].code))}</p>
    <label>Rationale (what in the record supports it)<textarea name="rationale" required minlength="3" rows="2"></textarea></label>
    <div class="rw-actions"><button class="rw-btn rw-primary">Propose</button><button type="button" class="rw-btn" data-act="swap">Swap direction</button></div></form>`;
}
async function showEvidence(card,r){
  const slot=card.querySelector('.rw-slot');slot.innerHTML='<p class="rw-muted">Reading the source record…</p>';
  try{
    const {data,error}=await cfg.db.from(r.source_table).select('*').eq('id',r.source_id).maybeSingle();if(error)throw error;
    if(!data){slot.innerHTML='<p class="rw-bad">The source record no longer exists — reject or mark uncertain.</p>';return;}
    const F={patients:['surgery_date','procedure_performed','stoma_type','reversal_date'],patient_history_entries:['entry_date','title','result'],clinical_records:['record_date','title','detail','notes'],encounters:['encounter_date','nursing_report'],appointments:['appt_date','outcome','notes']}[r.source_table]||[];
    const term=words(r.code).replace(/ mention$/,'').trim(),re=term?new RegExp('('+term.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+')','ig'):null;
    const rows=F.filter(f=>data[f]!=null&&data[f]!=='').map(f=>{let v=String(typeof data[f]==='object'?JSON.stringify(data[f]):data[f]);if(v.length>1200)v=v.slice(0,1200)+'…';let h=esc(v);if(re)h=h.replace(re,'<mark>$1</mark>');return `<dt>${esc(words(f))}</dt><dd>${h}</dd>`;});
    if(r.source_table==='appointments'&&data.stoma_appliances)rows.push(`<dt>appliances</dt><dd>${esc(Object.keys(data.stoma_appliances).join(', '))}</dd>`);
    slot.innerHTML=`<dl class="rw-evidence">${rows.join('')||'<dt>record</dt><dd>No text fields.</dd>'}</dl><p class="rw-small">Read live from ${esc(words(r.source_table))}; not stored in the research database.</p>`;
  }catch(e){slot.innerHTML=`<p class="rw-bad">${esc(friendly(e))}</p>`;}
}
function decideForm(card,r){
  const slot=card.querySelector('.rw-slot'),code=String(r.code||'').replace(/_mention$/,'');
  slot.innerHTML=`<form class="rw-form" data-form="decide" data-obs="${esc(r.observation_id)}">
    <fieldset><legend>Decision</legend>${['verified','rejected','uncertain'].map(d=>`<label class="rw-inline"><input type="radio" name="decision" value="${d}" required> ${d[0].toUpperCase()+d.slice(1)}</label>`).join('')}</fieldset>
    <div class="rw-grid"><label>Clinical code<input name="code" value="${esc(code)}" pattern="[a-z][a-z0-9_]{1,79}" title="lower-case words joined by _ (e.g. parastomal_hernia)"></label>
    <label>Event date<input type="date" name="event_date" value="${esc(r.event_date||'')}" max="${today()}"></label>
    <label>Stoma<input name="stoma" value="${esc(r.stoma_uid||'')}" placeholder="optional"></label></div>
    <label>Rationale (required)<textarea name="rationale" required minlength="3" rows="2" placeholder="What in the source confirms or rules this out?"></textarea></label>
    <p class="rw-small">Verified needs a specific clinical code (not a “mention”). Your decision is added as a new revision; earlier ones are kept.</p>
    <div class="rw-actions"><button class="rw-btn rw-primary">Save decision</button></div></form>`;
  const f=slot.querySelector('input[name=decision]');if(f)f.focus();
}
async function showHistory(card,r){
  const slot=card.querySelector('.rw-slot');
  try{const rows=await rpc('research_observation_history',{p_study:study.study_id,p_observation:r.observation_id})||[];
    slot.innerHTML=rows.length?tbl(['Revision','Decision','Code','Event date','Rationale','When'],rows.map(h=>[esc(h.revision),esc(h.decision),esc(words(h.corrected_code||'')),esc(h.corrected_event_date||''),esc(h.rationale),esc(String(h.reviewed_at||'').slice(0,16).replace('T',' '))])):'<p class="rw-muted">No decisions yet.</p>';
  }catch(e){slot.innerHTML=`<p class="rw-bad">${esc(friendly(e))}</p>`;}
}

/* ───────── relationships ───────── */
let relStatus='unverified';
async function renderRelations(body){
  body.innerHTML=`<section class="rw-card"><div class="rw-row"><h3>Relationships between findings</h3>
    <label class="rw-inline">Show <select data-ch="relstatus">${['unverified','uncertain','verified','rejected','all'].map(s=>`<option value="${s}"${s===relStatus?' selected':''}>${s==='all'?'All':s[0].toUpperCase()+s.slice(1)}</option>`).join('')}</select></label></div>
    <p class="rw-small">Propose one from the Verification queue (select two findings of the same subject). A documented causation or possible contributing factor can be verified only after both findings are verified.</p><div id="rw-rels" class="rw-muted">Loading…</div></section>`;
  const host=$('#rw-rels');
  try{const rows=await rpc('research_relationships',{p_study:study.study_id,p_status:relStatus})||[];host.classList.remove('rw-muted');
    host.innerHTML=rows.length?rows.map(r=>`<article class="rw-obs"><header class="rw-obs-h"><b>${esc(r.research_code)}</b><span class="rw-chip">${esc(REL[r.kind]||r.kind)}</span><span class="rw-state rw-st-${esc(r.verification)}">${esc(r.verification)}</span></header>
      <p>${esc(words(r.from_code))} <span class="rw-muted">(${esc(r.from_date||'undated')}, ${esc(r.from_kind)})</span> → ${esc(words(r.to_code))} <span class="rw-muted">(${esc(r.to_date||'undated')}, ${esc(r.to_kind)})</span></p>
      <p class="rw-small">Proposed because: ${esc(r.rationale)}</p>
      <form class="rw-form rw-inline-form" data-form="relreview" data-rel="${esc(r.relationship_id)}">${['verified','rejected','uncertain'].map(d=>`<label class="rw-inline"><input type="radio" name="decision" value="${d}" required> ${d}</label>`).join('')}
        <input name="rationale" required minlength="3" placeholder="Rationale" aria-label="Rationale"><button class="rw-btn">Save</button></form></article>`).join(''):'<p class="rw-muted">Nothing in this list.</p>';
  }catch(e){host.textContent=friendly(e);}
}

/* ───────── grounded theory ───────── */
const STOP=new Set('the a an and or but of to in on at for with from by is are was were be been being it its this that these those as he she they them his her their i we you me my our your not no yes so if then than very also just about into over after before during more most less much many some any all can could would should will may might do does did have has had there here what when where which who why how patient nurse stoma'.split(' '));
function suggestCodes(excerpts,existing){
  const df=new Map(),have=new Set(existing.map(s=>s.toLowerCase()));
  excerpts.forEach(e=>{const w=String(e.body||'').toLowerCase().replace(/[^a-z\s'-]/g,' ').split(/\s+/).filter(x=>x.length>2&&!STOP.has(x)),seen=new Set();
    for(let i=0;i+1<w.length;i++)seen.add(w[i]+' '+w[i+1]);seen.forEach(b=>df.set(b,(df.get(b)||0)+1));});
  return [...df].filter(([b,n])=>n>=2&&!have.has(b)).sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).slice(0,5).map(([b,n])=>({label:b,n}));
}
async function loadGT(){gt=await rpc('research_gt_snapshot',{p_study:study.study_id})||{};}
async function renderGT(body){
  body.innerHTML='<p class="rw-muted">Loading…</p>';
  try{await loadGT();}catch(e){body.innerHTML=`<p class="rw-bad">${esc(friendly(e))}</p>`;return;}
  drawGT(body);
}
let gtOpen=null;      // which grounded theory sections are open (kept across saves)
function drawGT(body){
  body=body||$('#rw-body');if(!body||!gt)return;
  const was=body.querySelectorAll('details.rw-gt');if(was.length)gtOpen=new Set([...was].filter(d=>d.open).map(d=>d.id));
  const scrollY=(document.getElementById('rw-overlay')||{}).scrollTop||0;
  const ro=!isRole('qualitative'),G=k=>Array.isArray(gt[k])?gt[k]:[];
  const codes=G('codes'),excerpts=G('excerpts'),assign=G('assignments'),cats=G('categories'),links=G('links'),memos=G('memos'),neg=G('negative_cases'),samp=G('sampling'),props=G('propositions'),revs=G('code_revisions');
  const codeById=Object.fromEntries(codes.map(c=>[c.id,c])),catById=Object.fromEntries(cats.map(c=>[c.id,c])),exById=Object.fromEntries(excerpts.map(e=>[e.id,e]));
  const usable=codes.filter(c=>c.status==='active'||c.status==='suggested');
  const codeOpts=usable.map(c=>`<option value="${esc(c.id)}">${esc(c.label)}${c.status==='suggested'?' (suggestion)':''}</option>`).join('');
  const catOpts=cats.map(c=>`<option value="${esc(c.id)}">${esc(c.label)}</option>`).join('');
  const exOpts=excerpts.map(e=>`<option value="${esc(e.id)}">${esc((e.research_code||e.source_label||'Excerpt')+': '+String(e.body).slice(0,60))}</option>`).join('');
  const badge=o=>o.origin==='ai_suggestion'?`<span class="rw-sugg">${o.status==='suggested'||o.status==='emerging'?SUGGESTION:'Automated suggestion — accepted by a researcher'}</span>`:'';
  const codeCard=c=>{const n=assign.filter(a=>a.code_id===c.id&&a.status!=='rejected').length,rv=revs.filter(r=>r.code_id===c.id).length;
    return `<li class="rw-code-item"><div class="rw-row"><b>${esc(c.label)}</b> <span class="rw-small">v${esc(c.version)} · ${esc(c.status)} · ${n} excerpt${n===1?'':'s'}${rv?' · '+rv+' earlier version'+(rv===1?'':'s'):''}</span>${badge(c)}</div>
      ${c.definition?`<p class="rw-small">${esc(c.definition)}</p>`:''}${c.inclusion||c.exclusion?`<p class="rw-small">${c.inclusion?'Include: '+esc(c.inclusion):''}${c.exclusion?' · Exclude: '+esc(c.exclusion):''}</p>`:''}
      ${ro?'':`<div class="rw-actions">${c.status==='suggested'?`<button type="button" class="rw-btn rw-primary" data-act="gt-accept" data-id="${esc(c.id)}">Accept</button><button type="button" class="rw-btn" data-act="gt-reject" data-id="${esc(c.id)}">Reject</button>`:''}
        <button type="button" class="rw-btn" data-act="gt-revise" data-id="${esc(c.id)}">Revise</button><button type="button" class="rw-btn" data-act="gt-compare" data-id="${esc(c.id)}">Compare excerpts</button></div><div class="rw-slot"></div>`}</li>`;};
  const sec=(id,title,count,inner,openIt)=>`<details class="rw-card rw-gt" id="rw-gt-${id}"${(gtOpen?gtOpen.has('rw-gt-'+id):openIt)?' open':''}><summary><h3>${esc(title)} <span class="rw-count">${count}</span></h3></summary>${inner}</details>`;
  const F=(entity,inner,btn)=>ro?'':`<form class="rw-form" data-form="gt" data-entity="${entity}">${inner}<div class="rw-actions"><button class="rw-btn rw-primary">${esc(btn||'Save')}</button></div></form>`;
  body.innerHTML=`${ro?'<p class="rw-small">Read-only for analysts.</p>':''}
  ${sec('codes','Codebook',codes.length,`${Object.entries(STAGES).map(([s,l])=>{const list=codes.filter(c=>c.stage===s&&c.status!=='rejected');return `<h4>${esc(l)} (${list.length})</h4><ul class="rw-list">${list.map(codeCard).join('')||'<li class="rw-muted">None yet.</li>'}</ul>`;}).join('')}
    ${codes.some(c=>c.status==='rejected')?`<p class="rw-small">Rejected: ${codes.filter(c=>c.status==='rejected').map(c=>esc(c.label)).join(', ')}</p>`:''}
    ${F('code',`<b>New code</b><div class="rw-grid"><label>Label<input name="label" required minlength="2" maxlength="120"></label><label>Stage<select name="stage">${Object.entries(STAGES).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select></label></div>
      <label>Definition<textarea name="definition" rows="2"></textarea></label><div class="rw-grid"><label>Include when<input name="inclusion"></label><label>Exclude when<input name="exclusion"></label></div>`,'Add code')}
    <div class="rw-actions">${ro?'':`<button type="button" class="rw-btn" data-act="gt-suggest">Suggest codes from recurring wording</button>`}<button type="button" class="rw-btn" data-act="gt-codebook">Download codebook (CSV)</button></div>
    <p class="rw-small">Suggestions are made on this device from words that recur across excerpts (no outside AI service). They are stored as suggestions and are not used until a researcher accepts them.</p>`,true)}
  ${sec('excerpts','Excerpts and coding',excerpts.length,`${F('excerpt',`<b>Add an excerpt</b> <span class="rw-small">— pseudonymised text only; ID card numbers, e-mail addresses and phone numbers are refused.</span>
      <label>Source (e.g. “Interview 3, nurse”)<input name="source_label" maxlength="200"></label><label>Text<textarea name="body" required minlength="3" rows="3"></textarea></label>`,'Add excerpt')}
    <ul class="rw-list">${excerpts.map(e=>{const a=assign.filter(x=>x.excerpt_id===e.id&&x.status!=='rejected');return `<li class="rw-ex"><p class="rw-small">${esc(e.research_code||'')} ${esc(e.source_label||'')}</p><blockquote>${esc(e.body)}</blockquote>
      <p class="rw-chips">${a.map(x=>`<span class="rw-chip${x.status==='suggested'?' rw-chip-sugg':''}">${esc((codeById[x.code_id]||{}).label||'code')}${x.status==='suggested'?' — suggestion':''}</span>`).join('')||'<span class="rw-muted">Not coded yet</span>'}</p>
      ${ro||!usable.length?'':`<form class="rw-form rw-inline-form" data-form="gt" data-entity="assignment"><input type="hidden" name="excerpt_id" value="${esc(e.id)}"><select name="code_id" aria-label="Code">${codeOpts}</select><button class="rw-btn">Apply code</button></form>`}</li>`;}).join('')||'<li class="rw-muted">No excerpts yet.</li>'}</ul>`)}
  ${sec('compare','Constant comparison',usable.length,`<label class="rw-inline">Code <select data-ch="compare" aria-label="Code to compare"><option value="">Choose…</option>${codeOpts}</select></label><div id="rw-compare"></div>`)}
  ${sec('categories','Categories and their relationships (axial coding)',cats.length+links.length,`<ul class="rw-list">${cats.map(c=>`<li><b>${esc(c.label)}</b>${c.properties?` <span class="rw-small">properties: ${esc(c.properties)}</span>`:''}${c.dimensions?` <span class="rw-small">dimensions: ${esc(c.dimensions)}</span>`:''}
      <p class="rw-chips">${(c.codes||[]).map(id=>`<span class="rw-chip">${esc((codeById[id]||{}).label||'code')}</span>`).join('')||'<span class="rw-muted">No codes yet</span>'}</p></li>`).join('')||'<li class="rw-muted">No categories yet.</li>'}</ul>
    <h4>Relationships</h4><ul class="rw-list">${links.map(l=>`<li>${esc((catById[l.from_category]||{}).label)} <i>${esc(RELATIONS[l.relation]||l.relation)}</i> ${esc((catById[l.to_category]||{}).label)}${l.note?` <span class="rw-small">— ${esc(l.note)}</span>`:''}</li>`).join('')||'<li class="rw-muted">None yet.</li>'}</ul>
    ${F('category',`<b>New category</b><div class="rw-grid"><label>Label<input name="label" required minlength="2" maxlength="120"></label><label>Properties<input name="properties"></label><label>Dimensions<input name="dimensions"></label></div>`,'Add category')}
    ${cats.length&&usable.length?F('category_code',`<b>Put a code in a category</b><div class="rw-grid"><label>Code<select name="code_id">${codeOpts}</select></label><label>Category<select name="category_id">${catOpts}</select></label></div>`,'Add to category'):''}
    ${cats.length>1?F('category_link',`<b>Relate two categories</b><div class="rw-grid"><label>Category<select name="from">${catOpts}</select></label><label>Relationship<select name="relation">${Object.entries(RELATIONS).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select></label><label>Category<select name="to">${catOpts}</select></label></div><label>Note<input name="note"></label>`,'Add relationship'):''}`)}
  ${sec('memos','Memos',memos.length,`<ul class="rw-list">${memos.map(m=>`<li><b>${esc(m.title)}</b> <span class="rw-small">${esc(MEMO_KINDS[m.kind]||m.kind)} · ${esc(String(m.created_at||'').slice(0,10))}</span><p>${esc(m.body)}</p></li>`).join('')||'<li class="rw-muted">No memos yet.</li>'}</ul>
    ${F('memo',`<b>New memo</b><div class="rw-grid"><label>Title<input name="title" required minlength="2" maxlength="200"></label><label>Kind<select name="kind">${Object.entries(MEMO_KINDS).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select></label></div><label>Memo<textarea name="body" required minlength="3" rows="3"></textarea></label>`,'Save memo')}`)}
  ${sec('negative','Negative cases',neg.length,`<ul class="rw-list">${neg.map(n=>`<li>${esc(n.note)} <span class="rw-small">— excerpt: “${esc(String((exById[n.excerpt_id]||{}).body||'').slice(0,80))}”${n.category_id?' · category: '+esc((catById[n.category_id]||{}).label):''}</span></li>`).join('')||'<li class="rw-muted">None recorded.</li>'}</ul>
    ${excerpts.length?F('negative_case',`<b>Record a negative case</b><div class="rw-grid"><label>Excerpt<select name="excerpt_id">${exOpts}</select></label><label>Category it challenges<select name="category_id"><option value="">—</option>${catOpts}</select></label></div><label>Why it does not fit<textarea name="note" required minlength="3" rows="2"></textarea></label>`,'Save negative case'):''}`)}
  ${sec('sampling','Theoretical sampling',samp.length,`<ul class="rw-list">${samp.map(s=>`<li><b>${esc(s.category_gap)}</b><p class="rw-small">${esc(s.rationale)}${s.criteria?' · criteria: '+esc(s.criteria):''}</p></li>`).join('')||'<li class="rw-muted">No sampling decisions yet.</li>'}</ul>
    ${F('sampling',`<b>Sampling decision</b><label>Gap in a category<input name="category_gap" required minlength="3"></label><label>Rationale<textarea name="rationale" required minlength="3" rows="2"></textarea></label><label>Who to sample next (criteria)<input name="criteria"></label>`,'Save decision')}`)}
  ${sec('props','Propositions',props.length,`<ul class="rw-list">${props.map(p=>{const ev=p.evidence||[];return `<li class="rw-prop"><div class="rw-row"><b>${esc(p.statement)}</b><span class="rw-state">${esc(PROP_STATUS[p.status]||p.status)}</span>${badge(p)}</div>
      <p class="rw-small">${['supports','contradicts','qualifies'].map(s=>ev.filter(e=>e.stance===s).length+' '+s).join(' · ')}${p.limitations?' · limitations: '+esc(p.limitations):''}</p>
      <ul class="rw-ev">${ev.map(e=>`<li><i>${esc(e.stance)}</i>: ${e.excerpt_id?'“'+esc(String((exById[e.excerpt_id]||{}).body||'').slice(0,100))+'”':'memo: '+esc((memos.find(m=>m.id===e.memo_id)||{}).title||'')}${e.note?' — '+esc(e.note):''}</li>`).join('')}</ul>
      ${ro?'':`<form class="rw-form rw-inline-form" data-form="gt" data-entity="proposition"><input type="hidden" name="id" value="${esc(p.id)}"><select name="status" aria-label="Status">${Object.entries(PROP_STATUS).map(([k,v])=>`<option value="${k}"${k===p.status?' selected':''}>${esc(v)}</option>`).join('')}</select><input name="limitations" placeholder="Limitations" aria-label="Limitations" value="${esc(p.limitations||'')}"><button class="rw-btn">Update</button></form>
      ${excerpts.length||memos.length?`<form class="rw-form rw-inline-form" data-form="gt" data-entity="proposition_evidence"><input type="hidden" name="proposition_id" value="${esc(p.id)}"><select name="stance" aria-label="Stance"><option value="supports">supports</option><option value="contradicts">contradicts</option><option value="qualifies">qualifies</option></select>
        <select name="source" aria-label="Evidence">${excerpts.map(e=>`<option value="excerpt:${esc(e.id)}">Excerpt: ${esc(String(e.body).slice(0,50))}</option>`).join('')}${memos.map(m=>`<option value="memo:${esc(m.id)}">Memo: ${esc(m.title)}</option>`).join('')}</select><input name="note" placeholder="Note" aria-label="Note"><button class="rw-btn">Add evidence</button></form>`:''}`}</li>`;}).join('')||'<li class="rw-muted">No propositions yet.</li>'}</ul>
    ${F('proposition',`<b>New proposition</b><label>Statement<textarea name="statement" required minlength="5" rows="2"></textarea></label><label>Limitations<input name="limitations"></label>`,'Add proposition')}`)}
  <p class="rw-small">Every save is recorded in the study's audit trail with who and when; code changes keep every earlier version.</p>`;
  const ov=document.getElementById('rw-overlay');if(ov&&scrollY)ov.scrollTop=scrollY;
}
function compare(codeId){
  const host=$('#rw-compare');if(!host||!gt)return;if(!codeId){host.innerHTML='';return;}
  const ex=(gt.assignments||[]).filter(a=>a.code_id===codeId&&a.status!=='rejected').map(a=>(gt.excerpts||[]).find(e=>e.id===a.excerpt_id)).filter(Boolean);
  const cats=(gt.categories||[]).filter(c=>(c.codes||[]).includes(codeId)).map(c=>c.id);
  const neg=(gt.negative_cases||[]).filter(n=>cats.includes(n.category_id));
  host.innerHTML=`<div class="rw-compare">${ex.map(e=>`<blockquote><span class="rw-small">${esc(e.research_code||e.source_label||'')}</span><br>${esc(e.body)}</blockquote>`).join('')||'<p class="rw-muted">No excerpts carry this code yet.</p>'}</div>
    ${neg.length?`<p class="rw-small"><b>Negative cases in its categories:</b> ${neg.map(n=>esc(n.note)).join(' · ')}</p>`:''}
    <p class="rw-small">Compare each excerpt with the others and with the definition: what is the same, what differs, and does the code need splitting, merging or redefining? Record the thinking as a memo.</p>`;
}
async function gtSave(entity,payload,done){
  try{await rpc('research_gt_save',{p_study:study.study_id,p_entity:entity,p_payload:payload});await loadGT();drawGT();say(done||'Saved.');}
  catch(e){say(friendly(e),true);}
}

/* ───────── Clinical Intelligence ───────── */
async function renderCI(body){
  body.innerHTML='<p class="rw-muted">Loading the verified, pseudonymised dataset…</p>';
  try{
    const [rows,progress,mod]=await Promise.all([rpc('research_analysis_dataset',{p_study:study.study_id}),rpc('research_progress',{p_study:study.study_id}).catch(()=>[]),import(moduleURL('research/intelligence.mjs'))]);
    ci=mod.buildIntelligence(rows||[],{authorised:!!study.predictive_models_authorised,progress:progress||[]});
  }catch(e){body.innerHTML=`<p class="rw-bad">${esc(friendly(e))}</p>`;return;}
  drawCI(body);
}
function kmSVG(curve){
  if(!curve.length)return '';
  const W=640,H=220,L=44,R=12,T=12,B=30,maxX=Math.max(...curve.map(c=>c.day),30),x=d=>L+(W-L-R)*d/maxX,y=s=>T+(H-T-B)*(1-s);
  let path=`M${x(0)},${y(1)}`,band='';const pts=[{day:0,survival:1,lower:1,upper:1}].concat(curve);
  for(let i=1;i<pts.length;i++){path+=` H${x(pts[i].day).toFixed(1)} V${y(pts[i].survival).toFixed(1)}`;}
  const up=pts.map((p,i)=>`${i?'H'+x(p.day).toFixed(1)+' ':''}V${y(p.upper??p.survival).toFixed(1)}`).join(' '),lo=pts.slice().reverse().map(p=>`V${y(p.lower??p.survival).toFixed(1)} H${x(p.day).toFixed(1)}`).join(' ');
  band=`M${x(0)},${y(1)} ${up} H${x(maxX)} ${lo} Z`;
  const ticks=[0,0.25,0.5,0.75,1].map(t=>`<line x1="${L}" x2="${W-R}" y1="${y(t)}" y2="${y(t)}" class="rw-grid-l"/><text x="${L-6}" y="${y(t)+4}" text-anchor="end">${t*100}%</text>`).join('');
  const xt=[0,maxX/2,maxX].map(d=>`<text x="${x(d)}" y="${H-10}" text-anchor="middle">${Math.round(d)} d</text>`).join('');
  return `<svg class="rw-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Complication-free proportion against days from the index operation">${ticks}${xt}<path d="${band}" class="rw-band"/><path d="${path}" class="rw-line"/>
    ${curve.map(c=>`<circle cx="${x(c.day)}" cy="${y(c.survival)}" r="8" class="rw-hit"><title>Day ${c.day}: ${pct(c.survival)} complication-free (${pct(c.lower)}–${pct(c.upper)}), ${c.atRisk} at risk</title></circle>`).join('')}</svg>`;
}
function pChartSVG(spc){
  const P=spc.points,W=640,H=220,L=44,R=12,T=12,B=34,maxY=Math.max(...P.map(p=>Math.max(p.ucl,p.p)),0.05),x=i=>L+(W-L-R)*(P.length>1?i/(P.length-1):0.5),y=v=>T+(H-T-B)*(1-v/maxY);
  const line=P.map((p,i)=>(i?'L':'M')+x(i).toFixed(1)+','+y(p.p).toFixed(1)).join(' '),ucl=P.map((p,i)=>(i?'L':'M')+x(i).toFixed(1)+','+y(p.ucl).toFixed(1)).join(' ');
  return `<svg class="rw-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly proportion of active subjects with a complication, with control limits">
    ${[0,maxY/2,maxY].map(t=>`<line x1="${L}" x2="${W-R}" y1="${y(t)}" y2="${y(t)}" class="rw-grid-l"/><text x="${L-6}" y="${y(t)+4}" text-anchor="end">${(t*100).toFixed(0)}%</text>`).join('')}
    <line x1="${L}" x2="${W-R}" y1="${y(spc.centre)}" y2="${y(spc.centre)}" class="rw-centre"/><path d="${ucl}" class="rw-limit"/><path d="${line}" class="rw-line"/>
    ${P.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p.p)}" r="${p.signals.length?6:4}" class="${p.signals.length?'rw-signal':'rw-pt'}"><title>${esc(p.period)}: ${pct(p.p)} of ${p.n}${p.signals.length?' — '+esc(p.signals.join('; ')):''}</title></circle>`).join('')}
    <text x="${L}" y="${H-10}">${esc(P[0].period)}</text><text x="${W-R}" y="${H-10}" text-anchor="end">${esc(P[P.length-1].period)}</text></svg>`;
}
function drawCI(body){
  body=body||$('#rw-body');if(!body||!ci)return;
  const c=ci,card=(t,inner,note)=>`<section class="rw-card"><h3>${esc(t)}</h3>${note?`<p class="rw-small">${note}</p>`:''}${inner}</section>`;
  const gate=`<section class="rw-card rw-gate"><h3>Predictive and prescriptive analytics — inactive</h3><ul>${c.predictive.reasons.map(r=>`<li>${esc(r)}</li>`).join('')}</ul><p class="rw-small">${esc(c.predictive.prescriptiveReason)}</p></section>`;
  if(c.insufficient){body.innerHTML=card('Not enough verified data',`<p>${esc(c.insufficient)}</p>`)+gate;return;}
  const d=c.descriptive,cellv=x=>x.shown==null?(x.suppressed?'<5':'—'):esc(x.shown);
  body.innerHTML=
  card('Who is included',`<div class="rw-tiles"><div class="rw-tile"><b>${d.subjects}</b><span>subjects (denominator)</span></div><div class="rw-tile"><b>${d.findings}</b><span>verified findings</span></div>
      <div class="rw-tile"><b>${num(d.followupDays.median,0)}</b><span>median follow-up, days (IQR ${num(d.followupDays.q1,0)}–${num(d.followupDays.q3,0)})</span></div><div class="rw-tile"><b>${num(d.findingsPerSubject.median,0)}</b><span>median findings per subject</span></div></div>
    <div class="rw-grid">${tbl(['Finding type','Subjects'],d.byKind.map(x=>[esc(x.label),cellv(x)]))}${tbl(['Age band at first surgery','Subjects'],d.ageBands.map(x=>[esc(x.label),cellv(x)]))}${tbl(['Sex','Subjects'],d.sex.map(x=>[esc(x.label),cellv(x)]))}</div>`,
    'Verified findings only. Missing: '+c.missing.undatedFindings+' undated findings ('+pct(c.missing.undatedShare)+'), '+c.missing.noFollowup+' subjects without follow-up time, '+c.missing.ageNotRecorded+' without age, '+c.missing.sexNotRecorded+' without sex.')+
  card('Complications and outcomes — how often',tbl(['Finding','Subjects','Period prevalence (95% CI)','New after day 0','Rate per 100 person-months (95% CI)'],c.incidence.map(x=>x.suppressed?[esc(x.label),'<5','withheld','—','—']:[esc(x.label),esc(x.subjects)+' / '+esc(x.denominator),ci95(x.prevalence),esc(x.newEvents),x.ratePer100PersonMonths?num(x.ratePer100PersonMonths.rate)+' ('+num(x.ratePer100PersonMonths.lower)+'–'+num(x.ratePer100PersonMonths.upper)+')':'—'])),
    'Denominator: all '+d.subjects+' subjects. Prevalence = recorded at any time during follow-up; rate = first occurrence after the index operation per 100 person-months of follow-up.')+
  card('Time to first complication',c.survival.status!=='ok'?`<p>${esc(c.survival.reason)}</p>`:`${kmSVG(c.survival.curve)}
    ${tbl(['Day','Complication-free (95% CI)','At risk'],c.survival.milestones.map(m=>[esc(m.day),ci95({p:m.survival,lower:m.lower,upper:m.upper}),esc(m.atRisk)]))}
    <p class="rw-small">${c.survival.subjects} subjects, ${c.survival.events} complications, ${c.survival.censored} censored at their last follow-up. Median: ${c.survival.medianDays==null?'not reached':c.survival.medianDays+' days'}. Kaplan–Meier with log-log 95% intervals; steps with fewer than 5 at risk are not drawn.</p>
    ${tbl(['Comparison (log-rank)','Groups','χ²','p','q'],c.survival.comparisons.map(x=>[esc(x.name),x.groupA+' vs '+x.groupB,num(x.chi2),pv(x.p),pv(x.q)]))}`)+
  card('Exposures, risk factors and outcomes',tbl(['Exposure / risk factor','Outcome','Odds ratio (95% CI)','Risk ratio','p (Fisher)','q (BH)'],c.associations.rows.map(a=>a.withheld?[esc(a.exposure),esc(a.outcome),'withheld — a cell under 5','—','—','—']:[esc(a.exposure),esc(a.outcome),num(a.oddsRatio)+' ('+num(a.lower)+'–'+num(a.upper)+')',num(a.riskRatio),pv(a.p),pv(a.q)])),
    esc(c.associations.note)+' '+c.associations.tests+' comparisons; read q-values, not p-values.')+
  card('Adjusted associations (logistic regression)',c.regression.length?c.regression.map(m=>m.status!=='ok'?`<p><b>${esc(m.outcome)}:</b> not estimated — ${esc(m.reason)}</p>`:`<p><b>${esc(m.outcome)}</b> (${m.n} subjects, ${m.events} with the outcome; ${m.excludedForMissing} left out for missing age or sex)</p>${tbl(['Term','Odds ratio (95% CI)','p'],m.coefficients.slice(1).map(k=>[esc(k.name),num(k.oddsRatio)+' ('+num(k.lower)+'–'+num(k.upper)+')',pv(k.p)]))}`).join(''):'<p>No outcome is common enough.</p>',
    'Associations adjusted for age, sex and the listed exposures only; not a prediction model. Needs 10 events per term.')+
  card('Laboratory markers',`${tbl(['Marker','Subjects','Median (IQR)'],c.correlations.markers.map(m=>[esc(m.marker),esc(m.subjects),num(m.values.median)+' ('+num(m.values.q1)+'–'+num(m.values.q3)+')']))}
    ${tbl(['Marker','Marker','Subjects','Spearman ρ','p','q'],c.correlations.rows.map(r=>[esc(r.x),esc(r.y),esc(r.n),num(r.rho),pv(r.p),pv(r.q)]))}
    ${c.anomalies.length?`<p class="rw-small">Improbable values (check the unit or the entry): ${c.anomalies.map(a=>esc(a.marker)+' '+a.outliers+' of '+a.values).join(' · ')}.</p>`:''}`,'Subject means; pairs need 10 subjects with both markers.')+
  card('Pathways',`${tbl(['From','Then','Subjects','Median days between'],c.pathways.edges.map(e=>[esc(e.from),esc(e.to),esc(e.count),num(e.medianDays,0)]))}
    ${c.pathways.sequences.length?tbl(['Common sequence (gaps allowed)','Subjects','Share'],c.pathways.sequences.map(s=>[esc(s.pattern),esc(s.subjects),pct(s.share)])):''}`,'Directly-follows map of dated, verified findings'+(c.pathways.hiddenEdges?'; '+c.pathways.hiddenEdges+' transitions seen in fewer than 5 subjects are hidden':'')+'.')+
  card('Monthly complication rate (statistical process control)',c.spc.status!=='ok'?`<p>${esc(c.spc.reason)}</p>`:`${pChartSVG(c.spc)}${tbl(['Month','Subjects','With a complication','Proportion','Upper limit','Signal'],c.spc.points.map(p=>[esc(p.period),esc(p.n),p.events==null?'<5':esc(p.events),pct(p.p),pct(p.ucl),esc(p.signals.join('; '))]))}`,c.spc.note?esc(c.spc.note)+' Signals: beyond 3σ, 8 in a row on one side, 6 rising or falling.':'')+
  card('Nursing interventions and appliances',tbl(['Intervention','Subjects','Followed 90 days','Complication within 90 days (95% CI)'],c.interventions.map(x=>[esc(x.intervention),esc(x.subjects),esc(x.followed90),x.proportion?ci95(x.proportion):(x.complication90==null?'<5':'—')])),
    'Descriptive only: there is no comparison group, and sicker patients receive more interventions (confounding by indication).')+
  card('Quality indicators and service use',tbl(['Indicator','Value'],[['Complications attributed to a specific stoma',c.quality.stomaAttributedShare?ci95(c.quality.stomaAttributedShare):'—'],['Findings with an exact date',c.quality.datedShare?ci95(c.quality.datedShare):'—'],['Nursing encounters per 100 person-months',c.quality.encountersPer100PersonMonths?num(c.quality.encountersPer100PersonMonths.rate)+' ('+num(c.quality.encountersPer100PersonMonths.lower)+'–'+num(c.quality.encountersPer100PersonMonths.upper)+')':'—']]))+
  card('Groups of similar patients (exploratory)',c.clusters.status!=='ok'?`<p>${esc(c.clusters.reason)}</p>`:`${tbl(['Group','Subjects'].concat(Object.keys(c.clusters.profiles[0].meanFindings).map(k=>'Mean '+k.toLowerCase())),c.clusters.profiles.map(p=>[esc(p.cluster),esc(p.subjects)].concat(Object.values(p.meanFindings).map(v=>num(v,1)))))}<p class="rw-small">k-means on standardised counts, k = ${c.clusters.k}, silhouette ${num(c.clusters.silhouette)}. ${esc(c.clusters.note)}</p>`)+
  card('Hypotheses to test',c.hypotheses.length?`<ul>${c.hypotheses.map(h=>`<li>${esc(h.text)} <span class="rw-sugg">${esc(h.status)}</span></li>`).join('')}</ul>`:'<p>No association passed the screening threshold (q &lt; 0.2).</p>','Generated by screening many comparisons; each needs a pre-specified, adjusted analysis before it means anything.')+
  gate+
  card('Read before using these numbers',`<ul>${c.caveats.map(x=>`<li>${esc(x)}</li>`).join('')}</ul>`)+
  `<div class="rw-actions"><button type="button" class="rw-btn" data-act="ci-refresh">Recalculate</button></div>`;
}

/* ───────── Power BI and exports ───────── */
const DICTIONARY=[
  ['dim_study','study_id','uuid','Study identifier'],['dim_study','title','text','Study title'],['dim_study','methodology','text','quantitative / qualitative / mixed'],
  ['dim_subject','subject_id','uuid','Pseudonymised subject (no link to the patient outside the database)'],['dim_subject','research_code','text','Display code S-XXXXXXXX'],
  ['dim_subject','age_band_at_first_surgery','text','10-year band, e.g. 60–69; Not recorded'],['dim_subject','sex','text','Female / Male / Not recorded'],
  ['dim_code','kind','text','Finding type (clinical_event, complication, treatment_exposure, risk_factor, nursing_intervention, appliance_change, laboratory, outcome, pathway_step)'],
  ['dim_code','code','text','Standard code, lower_case_with_underscores (verified codes only)'],['dim_code','label','text','Readable label'],
  ['fact_observation','study_id / subject_id','uuid','Keys to dim_study and dim_subject'],['fact_observation','kind / code','text','Keys to dim_code'],
  ['fact_observation','event_month','date','First day of the month of the event (exact dates are not released)'],['fact_observation','numeric_value / unit','numeric / text','Laboratory value and unit'],
  ['fact_observation','stoma_attributed','boolean','Finding linked to a specific stoma'],['dim_month','month_start','date','Key to fact_observation.event_month'],
  ['agg_findings_by_year','subjects','integer','Distinct subjects; null where suppressed'],['agg_findings_by_year','suppressed','boolean','True when fewer than 5 subjects']];
function renderBI(body){
  body.innerHTML=`<section class="rw-card"><h3>Power BI</h3>
    <p>Power BI reads the database directly through the read-only <code>stoma_research_bi</code> views — never this page, never the patient tables. Only verified findings are included, subjects are pseudonymised, dates are months, and the yearly aggregate withholds counts under 5.</p>
    <ol class="rw-steps"><li>The database owner creates a login that is a member of <code>stoma_research_bi_reader</code> (strong password, SSL required).</li><li>Power BI Desktop → Get data → PostgreSQL → the database host, Import mode, that login.</li>
      <li>Load <code>dim_study</code>, <code>dim_subject</code>, <code>dim_code</code>, <code>dim_month</code>, <code>fact_observation</code> and <code>agg_findings_by_year</code>; relate them as in the data dictionary (one-to-many from each dimension to the fact table).</li>
      <li>Publish to a restricted workspace; schedule refresh through an on-premises or cloud gateway; share aggregates only.</li></ol>
    <p class="rw-small">Full guide, measures, denominators and Dataverse notes: <code>docs/research/power-bi.md</code> in the repository.</p>
    <div class="rw-actions"><button type="button" class="rw-btn" data-act="bi-dictionary">Download the data dictionary (CSV)</button><button type="button" class="rw-btn rw-primary" data-act="bi-export">Download verified counts (CSV, cells under 5 withheld)</button></div></section>
    <section class="rw-card"><h3>Data dictionary</h3>${tbl(['View','Column','Type','Meaning'],DICTIONARY.map(r=>r.map(esc)))}</section>`;
}

/* ───────── administrators ───────── */
async function renderAdmin(body){
  body.innerHTML=`<section class="rw-card"><h3>Members</h3><div id="rw-members" class="rw-muted">Loading…</div>
    <form class="rw-form" data-form="member"><b>Add or change a member</b><div class="rw-grid"><label>User id (from Supabase Authentication)<input name="user" required pattern="[0-9a-fA-F-]{36}"></label>
    <label>Role<select name="role">${Object.entries(ROLE_LABEL).map(([k,v])=>`<option value="${k}">${esc(v)}</option>`).join('')}</select></label><label class="rw-inline"><input type="checkbox" name="active" checked> Active</label></div>
    <div class="rw-actions"><button class="rw-btn rw-primary">Save member</button></div></form></section>
    <section class="rw-card"><h3>Audit trail</h3><p class="rw-small">Append-only: entries cannot be changed or deleted.</p><div id="rw-audit" class="rw-muted">Loading…</div></section>`;
  try{const m=await rpc('research_members',{p_study:study.study_id})||[];const h=$('#rw-members');if(h){h.classList.remove('rw-muted');h.innerHTML=tbl(['Member','Role','Active','Since'],m.map(x=>[esc(x.email||String(x.user_id).slice(0,8)+'…'),esc(ROLE_LABEL[x.role]||x.role),x.active?'Yes':'No',esc(String(x.added_at||'').slice(0,10))]));}}
  catch(e){const h=$('#rw-members');if(h)h.textContent=friendly(e);}
  try{const a=await rpc('research_audit_log',{p_study:study.study_id,p_limit:300})||[];const h=$('#rw-audit');if(h){h.classList.remove('rw-muted');h.innerHTML=tbl(['When','Who','Action','Object','Details'],a.map(x=>[esc(String(x.occurred_at||'').slice(0,19).replace('T',' ')),esc(String(x.actor_id||'').slice(0,8)),esc(x.action),esc((x.object_type||'')+' '+String(x.object_id||'').slice(0,8)),esc(JSON.stringify(x.details||{}))]));}}
  catch(e){const h=$('#rw-audit');if(h)h.textContent=friendly(e);}
}

/* ───────── events ───────── */
function onChange(e){
  const t=e.target,ch=t.getAttribute&&t.getAttribute('data-ch');
  if(ch==='study'){study=members.find(m=>m.study_id===t.value)||study;queue={status:'unverified',rows:[],selected:[]};prepared=null;gt=null;ci=null;open(tab);}
  else if(ch==='qstatus'){queue.status=t.value;queue.selected=[];loadQueue();}
  else if(ch==='relstatus'){relStatus=t.value;renderRelations($('#rw-body'));}
  else if(ch==='compare')compare(t.value);
  else if(t.matches&&t.matches('input[data-act=select]')){const id=t.value;queue.selected=t.checked?queue.selected.filter(x=>x!==id).concat(id).slice(-2):queue.selected.filter(x=>x!==id);
    document.querySelectorAll('#rw-overlay input[data-act=select]').forEach(b=>{b.checked=queue.selected.includes(b.value);});drawRelate();}
}
async function onClick(e){
  const b=e.target.closest&&e.target.closest('[data-act]');if(!b)return;
  const act=b.getAttribute('data-act');if(act==='select')return;
  const card=b.closest('.rw-obs'),row=card?queue.rows.find(r=>r.observation_id===card.getAttribute('data-obs')):null;
  if(act==='close')close();
  else if(act==='tab'){tab=b.getAttribute('data-tab');say('');shell();const t=$('#rw-tab-'+tab);if(t)t.focus();}
  else if(act==='extract'){prepared=null;extract();}
  else if(act==='submit-candidates')submitCandidates();
  else if(act==='evidence'&&row)showEvidence(card,row);
  else if(act==='decide'&&row)decideForm(card,row);
  else if(act==='history'&&row)showHistory(card,row);
  else if(act==='open-record'&&row){const id=row.patient_id;close();if(cfg.openPatient)cfg.openPatient(id);}
  else if(act==='swap'){queue.selected.reverse();drawRelate();}
  else if(act==='gt-accept'||act==='gt-reject')gtSave('accept_code',{id:b.getAttribute('data-id'),accept:act==='gt-accept'},act==='gt-accept'?'Accepted — now part of the codebook.':'Rejected.');
  else if(act==='gt-revise'){const c=(gt.codes||[]).find(x=>x.id===b.getAttribute('data-id')),slot=b.closest('li').querySelector('.rw-slot');if(!c||!slot)return;
    slot.innerHTML=`<form class="rw-form" data-form="gt" data-entity="code"><input type="hidden" name="id" value="${esc(c.id)}"><div class="rw-grid"><label>Label<input name="label" value="${esc(c.label)}" required minlength="2" maxlength="120"></label>
      <label>Stage<select name="stage">${Object.entries(STAGES).map(([k,v])=>`<option value="${k}"${k===c.stage?' selected':''}>${esc(v)}</option>`).join('')}</select></label><label>Status<select name="status">${['active','merged','retired'].map(s=>`<option${s===c.status?' selected':''}>${s}</option>`).join('')}</select></label></div>
      <label>Definition<textarea name="definition" rows="2">${esc(c.definition)}</textarea></label><div class="rw-grid"><label>Include when<input name="inclusion" value="${esc(c.inclusion)}"></label><label>Exclude when<input name="exclusion" value="${esc(c.exclusion)}"></label></div>
      <div class="rw-actions"><button class="rw-btn rw-primary">Save new version</button></div></form>`;}
  else if(act==='gt-compare'){const s=$('select[data-ch=compare]');if(s){s.value=b.getAttribute('data-id');const d=$('#rw-gt-compare');if(d)d.open=true;compare(s.value);d&&d.scrollIntoView({block:'nearest'});}}
  else if(act==='gt-suggest'){const sug=suggestCodes(gt.excerpts||[],(gt.codes||[]).map(c=>c.label));if(!sug.length){say('No recurring wording found yet — add more excerpts.');return;}
    try{for(const s of sug)await rpc('research_gt_save',{p_study:study.study_id,p_entity:'code',p_payload:{label:s.label,definition:'Automated suggestion: the wording “'+s.label+'” recurs in '+s.n+' excerpts.',stage:'initial',origin:'ai_suggestion'}});
      await loadGT();drawGT();say(sug.length+' suggestion'+(sug.length===1?'':'s')+' added — each needs a researcher to accept or reject it.');}catch(err){say(friendly(err),true);}}
  else if(act==='gt-codebook'&&gt)download('codebook.csv',[['label','stage','status','origin','version','definition','inclusion','exclusion']].concat((gt.codes||[]).map(c=>[c.label,c.stage,c.status,c.origin==='ai_suggestion'?'automated suggestion':'researcher',c.version,c.definition,c.inclusion,c.exclusion])));
  else if(act==='ci-refresh')renderCI($('#rw-body'));
  else if(act==='bi-dictionary')download('stoma-research-data-dictionary.csv',[['view','column','type','meaning']].concat(DICTIONARY));
  else if(act==='bi-export'){try{const r=await rpc('research_export_counts',{p_study:study.study_id,p_min_cell:5})||[];download('verified-counts.csv',[['kind','code','subjects']].concat(r.map(x=>[x.kind,x.code,x.subject_count])));say(r.length+' rows exported (each 5 subjects or more).');}catch(err){say(friendly(err),true);}}
}
async function onSubmit(e){
  const f=e.target.closest&&e.target.closest('form[data-form]');if(!f)return;
  e.preventDefault();
  const kind=f.getAttribute('data-form'),v=Object.fromEntries(new FormData(f).entries());
  const btn=f.querySelector('button:not([type=button])');if(btn)btn.disabled=true;
  try{
    if(kind==='decide'){
      if(v.decision==='verified'&&(!v.code||/_mention$/.test(v.code))){say('To verify, give the specific clinical code (not a mention).',true);return;}
      const r=await rpc('research_record_review',{p_study:study.study_id,p_observation:f.getAttribute('data-obs'),p_decision:v.decision,p_code:v.code||null,p_event_date:v.event_date||null,p_stoma:v.stoma||null,p_rationale:v.rationale});
      say('Saved as revision '+(r&&r.revision)+'.');loadProgress();loadQueue();
    }else if(kind==='relate'){
      const [a,b]=queue.selected;await rpc('research_propose_relationship',{p_study:study.study_id,p_from:a,p_to:b,p_kind:v.kind,p_rationale:v.rationale});
      queue.selected=[];say('Relationship proposed — review it under Relationships.');drawQueue();
    }else if(kind==='relreview'){
      await rpc('research_review_relationship',{p_study:study.study_id,p_relationship:f.getAttribute('data-rel'),p_decision:v.decision,p_rationale:v.rationale});say('Saved.');renderRelations($('#rw-body'));
    }else if(kind==='member'){
      await rpc('research_set_member',{p_study:study.study_id,p_user:v.user.trim(),p_role:v.role,p_active:!!v.active});say('Member saved.');renderAdmin($('#rw-body'));
    }else if(kind==='gt'){
      const entity=f.getAttribute('data-entity');let p={...v};
      if(entity==='proposition_evidence'){const [t,id]=String(v.source||'').split(':');p={proposition_id:v.proposition_id,stance:v.stance,note:v.note||'',[t==='memo'?'memo_id':'excerpt_id']:id};}
      Object.keys(p).forEach(k=>{if(p[k]===''&&!['definition','inclusion','exclusion','note','properties','dimensions','limitations','criteria'].includes(k))delete p[k];});
      await gtSave(entity,p);
    }
  }catch(err){say(friendly(err),true);}
  finally{if(btn&&document.body.contains(btn))btn.disabled=false;}
}

window.ResearchWorkspace={init,open,close,refresh,_suggestCodes:suggestCodes,_csvCell:csvCell};
})();
