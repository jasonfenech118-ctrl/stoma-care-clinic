/* The ward encounter workspace (for every signed-in nurse; it began as Jason's). Standard findings are dropdowns; notes stay
   editable. A server transaction appends revisions and publishes current care. */
(function(){
  'use strict';
  const JASON_EMAIL='jason.fenech@gov.mt';
  const COLOURS=['Healthy pink','Dusky','Aubergine colour','Necrotic'];
  const OUTPUTS=['Nil','Flatus present','Bilious effluent','Liquid stools','Semi-formed stools','Blood','Hemoserous fluid'];
  // Peristomal skin: "Healthy skin" stands alone; every other finding is a skin
  // problem and is also recorded as a complication of that stoma. "Not assessed
  // — flange in situ" also stands alone, for a two-piece appliance whose flange
  // was left on (not due): the skin could not be seen, so it is neither healthy
  // nor a problem, and any skin complication already on record is left untouched.
  const HEALTHY_SKIN='Healthy skin';
  const SKIN_NOT_ASSESSED='Not assessed — flange in situ';
  const SKIN=[HEALTHY_SKIN,'Irritation','Excoriation','Fungal infection','Psoriasis','Eczema','Dermatitis','Metaplasia','Ulcerated','Varices','Bluish discolouration'];
  // Earlier skin wording, still recognised on records saved with it.
  const LEGACY_SKIN=['Erythema / redness','Irritant dermatitis (leakage)','Excoriation / erosion','Mucocutaneous separation','Allergic dermatitis','Folliculitis','Hypergranulation','Pressure ulcer / MARSI','Pyoderma gangrenosum'];
  // Findings Jason adds himself ("+ Add other…") join these lists for good:
  // shared through the assessment_options table, and kept on this device too.
  const BASE_OPTIONS={colour:COLOURS,output:OUTPUTS,skin:SKIN},OPTION_STORE='jenc-assessment-options';
  const lower=x=>String(x||'').trim().toLowerCase();
  // Runs while the module loads, before the shared helpers below exist.
  function readLocalOptions(){const arr=x=>Array.isArray(x)?x.filter(y=>typeof y==='string'&&y.trim()):[];
    try{const v=JSON.parse(localStorage.getItem(OPTION_STORE)||'{}')||{};return {colour:arr(v.colour),output:arr(v.output),skin:arr(v.skin)};}catch(_){return {colour:[],output:[],skin:[]};}}
  let customOptions=readLocalOptions(),optionsLoad=null,warnedLocal=false;
  function writeLocalOptions(){try{localStorage.setItem(OPTION_STORE,JSON.stringify(customOptions));}catch(_){}}
  function options(field){const out=[];list(BASE_OPTIONS[field]).concat(list(customOptions[field])).forEach(x=>{if(!out.some(y=>lower(y)===lower(x)))out.push(x);});return out;}
  function loadOptions(force=false){
    if(optionsLoad&&!force)return optionsLoad;
    optionsLoad=(async()=>{try{
      const {data,error:e}=await SB.from('assessment_options').select('field,name').order('created_at');if(e)return false;let changed=false;
      list(data).forEach(r=>{if(!r||!customOptions[r.field]||!String(r.name||'').trim())return;if(!options(r.field).some(x=>lower(x)===lower(r.name))){customOptions[r.field].push(String(r.name).trim());changed=true;}});
      if(changed)writeLocalOptions();return changed;}catch(_){return false;}})();
    return optionsLoad;
  }
  async function addOption(field,raw,by){
    const name=String(raw||'').trim().replace(/\s+/g,' ');if(!name||!BASE_OPTIONS[field])return '';
    const existing=options(field).find(x=>lower(x)===lower(name));if(existing)return existing;
    customOptions[field].push(name);writeLocalOptions();
    let shared=false;try{const {error:e}=await SB.from('assessment_options').insert({field,name,created_by:String(by||ctx?.who?.name||'')||null});shared=!e||/duplicate|unique/i.test(String(e.message||''));}catch(_){}
    if(!shared&&!warnedLocal){warnedLocal=true;try{window.alert('“'+name+'” was added on this computer only. Run sql/add-assessment-options.sql once in Supabase so added options are shared on every computer.');}catch(_){}}
    return name;
  }
  const skinName=t=>options('skin').concat(LEGACY_SKIN).find(k=>lower(k)===lower(t))||'';
  const isSkinProblem=t=>!!skinName(t)&&lower(t)!==lower(HEALTHY_SKIN);
  // A rod is only ever used with a loop stoma — never an end stoma or a urostomy.
  const rodCapable=type=>typeof stomaTypeCanHaveRod==='function'?stomaTypeCanHaveRod(type):/loop|transverse/i.test(String(type||''));
  // Infection status is deliberately just two states: it is either an active
  // Infection (note the organism alongside) or Resolved. Leaving it on the
  // blank "— choose —" means nothing to record. Older notes that used the wider
  // wording (Colonisation, Recorded, …) fold into Infection when re-opened.
  const INFECTION_STATUS=['Infection','Resolved'];
  const ORGANISMS=['CRE','VRE','MRSA','C. difficile','ESBL','Other'];
  const PALLIATIVE='Palliative care',isPalliative=r=>/palliat/i.test(String(r?.profession||''));
  // Palliative care is not ours to refer to: the doctors do. Nurses only record it, on the patient profile.
  const PROFESSIONS=['Dietitian','Psychiatrist','Psychologist','Doctor / surgeon','Social worker'];
  // Support referrals belong to the PATIENT, not one episode: who they were
  // referred to (when, by whom) and, later, ticked Seen (with the date). They
  // carry over to every later encounter and clinic visit. Older encounters kept
  // a status per episode; those still read (Seen/Completed = seen, Declined = gone).
  function normReferral(r){
    if(!r||!String(r.profession||'').trim()||r.status==='Declined')return null;
    // No id on an older entry: derive a stable one so it is matched, not duplicated.
    const id=r.id||('ref-'+String(r.profession).toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+String(r.referred_on||''));
    const dated=!isPalliative(r);   // palliative care is only Referred by the doctors or Seen by palliative team: no dates
    return {id:String(id),profession:String(r.profession),referred_on:dated?String(r.referred_on||''):'',referred_by:dated?String(r.referred_by||''):'',
      seen:typeof r.seen==='boolean'?r.seen:['Seen','Completed'].includes(r.status),seen_on:dated?String(r.seen_on||''):'',seen_by:String(r.seen_by||'')};
  }
  function patientReferrals(p){let v=p?.support_referrals;if(typeof v==='string'){try{v=JSON.parse(v);}catch(_){v=null;}}return list(v).map(normReferral).filter(Boolean);}
  // Saved while its year was still being typed: the day and the month only, never "0002".
  const noYear=d=>/^0\d{3}-\d\d-\d\d$/.test(String(d||''))?Number(String(d).slice(8))+' '+MONTHS[Number(String(d).slice(5,7))-1]+' (year not complete)':'';
  const showDay=d=>d?noYear(d)||(typeof fmtShortDate==='function'?fmtShortDate(d):d):'';
  const referralText=r=>isPalliative(r)?(r.seen?'Seen by palliative team':'Referred to palliative care by the doctors'):r.seen?'Seen by '+r.profession+(r.seen_on?' · '+showDay(r.seen_on):''):'Referred to '+r.profession+(r.referred_on?' · '+showDay(r.referred_on):'');
  function referralChipsHTML(rows){
    const l=list(rows).map(normReferral).filter(Boolean);if(!l.length)return '';
    return '<span class="jenc-ref-chips">'+l.map(r=>'<span class="jenc-ref-chip '+(r.seen?'seen':'referred')+(isPalliative(r)?' is-palliative':'')+'">'+(r.seen?'✅ ':'↗ ')+esc(referralText(r))+'</span>').join('')+'</span>';
  }
  // The patient's list after this encounter: earlier entries removed here go,
  // everything in the draft is added or updated by its id.
  function mergedReferrals(patientList,baseRows,draftRows){
    const draftNorm=list(draftRows).map(normReferral).filter(Boolean),ids=new Set(draftNorm.map(r=>r.id));
    const removed=new Set(list(baseRows).map(normReferral).filter(Boolean).map(r=>r.id).filter(id=>!ids.has(id)));
    const out=list(patientList).filter(r=>!removed.has(r.id)&&!ids.has(r.id));
    return out.concat(draftNorm);
  }
  // Saves only what was changed here, on top of the patient's newest list, so a
  // referral another nurse made or ticked Seen meanwhile is never undone.
  async function keepReferrals(patient,baseRows,draftRows){
    const norm=v=>list(v).map(normReferral).filter(Boolean),base=norm(baseRows),draft=norm(draftRows),known=patientReferrals(patient);
    const changed=draft.filter(r=>!known.some(k=>k.id===r.id)||!same(base.find(b=>b.id===r.id),r)),gone=base.filter(b=>!draft.some(r=>r.id===b.id));
    if(!changed.length&&!gone.length)return {unchanged:true,rows:known};
    let now=known;
    if(typeof fetchPatientById==='function'){const fresh=await boundedRequest(()=>fetchPatientById(patient.id));if(fresh?.error)return {error:fresh.error};if(fresh?.data)now=patientReferrals(fresh.data);}
    const rows=mergedReferrals(now,gone,changed),r=await boundedRequest(()=>updatePatientTolerant(patient.id,{support_referrals:rows}));
    return {error:r?.error||null,missing:list(r?.dropped).includes('support_referrals'),rows};
  }
  let ctx=null,request=0;
  const latestByPatient=new Map();
  const copy=x=>JSON.parse(JSON.stringify(x));
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const list=x=>Array.isArray(x)?x:[];
  // Any signed-in nurse may record encounters; each version is signed with their name.
  const signedIn=u=>!!String(u?.email||'').trim();
  const isJason=u=>String(u?.email||'').trim().toLowerCase()===JASON_EMAIL;
  const enabled=()=>typeof isEncounterUser==='function'&&isEncounterUser();
  const signedName=u=>typeof attDisplayName==='function'?(attDisplayName(u)||u.email):u.email;
  const stamp=x=>{try{return new Date(x).toLocaleString('en-GB',{timeZone:'Europe/Malta',dateStyle:'medium',timeStyle:'short'});}catch(_){return String(x||'');}};
  function assessment(e){let a=e?.assessment||{};if(typeof a==='string'){try{a=JSON.parse(a);}catch(_){a={};}}return a;}
  function versions(e){
    const a=assessment(e);
    if(Array.isArray(a.versions)&&a.versions.length)return a.versions;
    return [{version:1,saved_at:e.created_at,author_name:e.created_by_name,author_email:e.created_by_email,
      snapshot:{notes:[a.notes,e.nursing_report].filter(Boolean).join('\n\n'),scope:[],stomas:[],infection:{status:'',organism:''},referrals:[]},
      report:e.nursing_report||'',legacy_assessment:copy(a)}];
  }
  function currentVersion(e){return versions(e).slice(-1)[0];}
  // The app writes a one-line entry by itself when a Schedule 5 permit step is
  // ticked. That is a note of the event, not a review of the patient: it never
  // opens as today's encounter, is never counted as a review and cannot be edited.
  const PERMIT_ENTRY=/^schedule\s*(?:5|v)\s*permit\b[^\n]*$/i;
  function autoEntry(r){const a=assessment(r);return !!r&&!a.snapshot&&!list(a.versions).length&&PERMIT_ENTRY.test(String(r.nursing_report||'').trim());}
  // ── Continuity of care: post-op day, the days with no ward visit, and the
  //    patient's whole record in date order (the Encounter's Previous reviews and
  //    the admission page). Days are 'YYYY-MM-DD'; the arithmetic runs at midday
  //    UTC, so a clock change never loses or doubles a day. ──
  const isoDay=x=>{const d=String(x||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)?d:'';};
  const addDays=(d,n)=>{const v=new Date(isoDay(d)+'T12:00:00Z');v.setUTCDate(v.getUTCDate()+n);return v.toISOString().slice(0,10);};
  const daysBetween=(a,b)=>Math.round((Date.parse(isoDay(b)+'T12:00:00Z')-Date.parse(isoDay(a)+'T12:00:00Z'))/864e5);
  const WEEKDAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'],MONTHS=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  // "Tue 22 Dec" (with the year when it is not this year): the weekday tells who was on duty.
  function dayLabel(d){const x=isoDay(d);if(!x)return '';if(noYear(x))return noYear(x);const v=new Date(x+'T12:00:00Z');
    return WEEKDAYS[v.getUTCDay()]+' '+v.getUTCDate()+' '+MONTHS[v.getUTCMonth()]+(x.slice(0,4)!==String(typeof TODAY!=='undefined'?TODAY:'').slice(0,4)?' '+x.slice(0,4):'');}
  // An entry the app wrote keeps the sign-in email of the nurse: shown as the name.
  const nurseName=by=>String(by||'').includes('@')&&typeof attDisplayName==='function'?attDisplayName({name:by})||by:by;
  const timeLabel=x=>{if(!x)return '';try{return new Date(x).toLocaleTimeString('en-GB',{timeZone:'Europe/Malta',hour:'2-digit',minute:'2-digit'});}catch(_){return '';}};
  // The app's public-holiday list once loaded (Supabase), else Malta's fixed holidays.
  function holidayName(d){
    const x=isoDay(d);if(!x)return '';
    try{if(typeof holidays!=='undefined'&&holidays&&holidays[x])return String(holidays[x]);}catch(_){}
    try{if(typeof generatedHolidaysForYear==='function'){const g=generatedHolidaysForYear(x.slice(0,4))||{};if(g[x])return String(g[x]);}}catch(_){}
    return '';
  }
  // The stoma nurses do not visit the wards on Sundays or public holidays (the nurse-led clinic runs then).
  function noVisitReason(d){const x=isoDay(d);if(!x)return '';const h=holidayName(x);if(h)return 'public holiday ('+h+')';return new Date(x+'T12:00:00Z').getUTCDay()===0?'Sunday':'';}
  const nextVisitDay=d=>{let x=isoDay(d);for(let i=0;i<21&&x&&noVisitReason(x);i++)x=addDays(x,1);return x;};
  // When the patient is to be seen again. Long stays are often reviewed weekly, or
  // only when the ward asks; the days in between then read "Not due", not missed.
  const NEXT_REVIEW=[['tomorrow','Tomorrow',1],['2-3 days','In 2–3 days',2],['next week','Next week',7],['when asked','Only when asked',0]];
  const nextReviewLabel=plan=>(NEXT_REVIEW.find(x=>x[0]===plan)||[])[1]||'';
  function nextReviewDue(from,plan){const p=NEXT_REVIEW.find(x=>x[0]===plan);return p&&p[2]&&isoDay(from)?nextVisitDay(addDays(from,p[2])):'';}
  const nextReviewWhy=plan=>plan==='tomorrow'?'':' ('+nextReviewLabel(plan).toLowerCase()+')';
  function nextReviewText(n){if(!n||!nextReviewLabel(n.plan))return '';return n.plan==='when asked'?'Only when asked':(n.due?dayLabel(n.due)+nextReviewWhy(n.plan):nextReviewLabel(n.plan));}
  // The operations on record, oldest first: each stoma formed, refashioned or
  // closed that day, with the operation's own wording (fistula records excluded).
  function operationsOf(p){
    let timeline=[];try{timeline=typeof stomaTimeline==='function'?list(stomaTimeline(p)):[];}catch(_){timeline=[];}
    const byDay=new Map(),at=d=>{if(!byDay.has(d))byDay.set(d,{date:d,formed:[],closed:[],texts:[]});return byDay.get(d);};
    const name=s=>titleCase(String(s.typeLabel||s.type||'Stoma'))+(s.location?' ('+s.location+')':'');
    timeline.forEach(s=>{
      if(!s||s.origin==='fistula')return;
      const f=isoDay(s.formed);
      if(f){const o=at(f);o.formed.push(name(s)+(s.origin==='refashion'?' — refashioned':''));
        (s.origin==='base'||s.origin==='initial'?[p?.procedure_performed,s.findings]:[s.findings]).forEach(t=>{t=String(t||'').trim();if(t&&!o.texts.includes(t))o.texts.push(t);});}
      const e=isoDay(s.ended);
      if(e&&!s.endedUnknown&&!['replaced','refashioned'].includes(s.endedBy))at(e).closed.push(name(s));
    });
    return [...byDay.values()].sort((a,b)=>a.date.localeCompare(b.date));
  }
  // Post-op day: days since the latest operation on or before that day. Shown for
  // six months after it, as in the Holistic summary; none without an operation.
  function podOn(d,ops){const x=isoDay(d);if(!x)return null;const last=list(ops).filter(o=>o.date<=x).pop();if(!last)return null;const n=daysBetween(last.date,x);return n>=0&&n<=180?n:null;}
  const podChip=n=>n==null?'':'<span class="jenc-pod" title="Post-operative day">POD '+n+'</span>';
  function sitingChecklist(ss){try{return typeof sitingChecklistOf==='function'?sitingChecklistOf(ss):null;}catch(_){return null;}}
  // A siting the patient did not attend marked nothing, so it is left out.
  function sitingDay(ss){if(!ss||ss.status==='did_not_attend'||ss.status==='cancelled')return '';return isoDay(ss.session_date)||isoDay(sitingChecklist(ss)?.signed_date);}
  const sitingBy=ss=>String(sitingChecklist(ss)?.signed_name||ss?.created_by||'').trim();
  // The notes beside the encounters (assets/encounter-notes.js): addenda and "not seen" reasons.
  const EN=()=>window.EncounterNotes||null;
  // Consecutive days with no review and the same reason read as one line. A day a
  // nurse has explained (opts.explained) has its own line; opts.claim says which
  // of the others may be called "No record".
  function quietRuns(from,to,reviews,opts={}){
    const out=[];if(!isoDay(from)||!isoDay(to)||from>to)return out;
    const explained=opts.explained||(()=>false),claim=opts.claim||(()=>false);
    const days=new Set(reviews.map(r=>r.date));let i=0,last=null,run=null;
    for(let d=from,n=0;d<=to&&n<400;d=addDays(d,1),n++){
      while(i<reviews.length&&reviews[i].date<d){last=reviews[i];i++;}
      if(days.has(d)||explained(d)){run=null;continue;}
      const plan=last?.ver?.snapshot?.next_review||null,why=noVisitReason(d);
      const due=plan?.plan==='when asked'?'Not due — review only when asked':plan?.due&&d<plan.due?'Not due — next review planned for '+dayLabel(plan.due):'';
      const text=why?'No visit — '+why:due||(claim(d)?'No record — no review or reason saved':'');
      if(!text){run=null;continue;}
      if(run&&run.text===text&&run.to===addDays(d,-1)){run.to=d;continue;}
      run={kind:'quiet',date:d,to:d,text,tone:why?'novisit':due?'notdue':'norecord'};
      // It can be explained later, for any of the days between the two reviews.
      if(run.tone==='norecord'){const next=reviews[i],end=next?addDays(next.date,-1):to;run.min=last?addDays(last.date,1):from;run.max=end<TODAY?end:addDays(TODAY,-1);}
      out.push(run);
    }
    return out;
  }
  /* Everything on record about the patient's care, oldest first: the
     pre-operative siting, each admission, operations, every review (its latest
     version), discharges, and the days with no visit. cutoff leaves out what was
     recorded on or after that day (the encounter being written); current is the
     record open now; episodeId keeps one admission only. notes are the patient's
     addenda and "not seen" reasons: only when they are known (an array) is a past
     day with neither a review nor a reason called "No record". */
  function journey(o){
    const p=o.patient||{},ops=operationsOf(p),cut=isoDay(o.cutoff),current=o.current||null;
    const eps=list(o.episodes).filter(e=>!o.episodeId||String(e.id)===String(o.episodeId));
    // On the cut-off day: everything saved so far, for a new review; for a saved one, only what was saved before it.
    const before=(d,at)=>!cut||d<cut||(d===cut&&(!current||(!!at&&String(at)<String(current.created_at||''))));
    const mine=list(o.rows).filter(r=>(!o.episodeId||String(r.episode_id)===String(o.episodeId))&&(!current||String(r.id)!==String(current.id)));
    const reviews=mine.filter(r=>!autoEntry(r))
      .map(r=>({kind:'review',date:recordDay(r),at:String(r.created_at||''),row:r,ver:currentVersion(r)})).filter(x=>x.date&&before(x.date,x.at))
      .sort((a,b)=>a.date.localeCompare(b.date)||a.at.localeCompare(b.at));
    const events=mine.filter(autoEntry).map(r=>({kind:'event',date:recordDay(r),at:String(r.created_at||''),text:'📋 '+String(r.nursing_report||'').trim().replace(/\s+on\s+[^\n]*$/i,''),by:String(r.created_by_name||'')})).filter(x=>x.date&&before(x.date,x.at));
    const items=reviews.concat(events),end=cut?addDays(cut,-1):'',active=String(o.activeEpisodeId||o.episodeId||'');
    const api=EN(),notes=api&&Array.isArray(o.notes)?api.resolve(o.notes).filter(n=>!o.episodeId||String(n.episode_id)===String(o.episodeId)):null;
    const unseen=list(notes).filter(n=>n.kind==='not_seen'),opened=new Map(reviews.map(r=>[String(r.row.id),r])),saved=new Set(list(o.rows).map(r=>String(r.id)));
    unseen.forEach(n=>{const d=isoDay(n.note_date);if(d&&before(d,n.created_at))items.push({kind:'notseen',date:d,to:api.lastDay(n),at:String(n.created_at||''),note:n});});
    list(notes).filter(n=>n.kind==='addendum').forEach(n=>{
      const review=n.encounter_id&&opened.get(String(n.encounter_id)),d=isoDay(n.note_date);
      if(review){
        (review.addenda=review.addenda||[]).push(n);
        // Added on a later day: a line on that day too, so reading from the latest review back does not miss it.
        const w=api.localStamp(n.created_at).slice(0,10);if(!n.mark&&w>review.date&&before(w,n.created_at))items.push({kind:'pointer',date:w,at:String(n.created_at||''),note:n,to:review.date});
        return;
      }
      if(n.encounter_id&&saved.has(String(n.encounter_id)))return;   // its review is the one open now, or a later one
      if(d&&before(d,n.created_at))items.push({kind:'note',date:d,at:String(n.created_at||''),note:n});
    });
    const quiet={explained:d=>unseen.some(n=>!n.mark&&api.covers(n,d)),claim:d=>!!notes&&d<TODAY&&d>=api.since};
    eps.forEach(e=>{
      const s=isoDay(e.record_date),dch=isoDay(e.discharge_date);
      if(s&&(!cut||s<=cut))items.push({kind:'admission',date:s,ep:e});
      if(dch&&(!cut||dch<cut))items.push({kind:'discharge',date:dch,ep:e});
      const own=reviews.filter(r=>String(r.row.episode_id)===String(e.id));
      if(own.length){let to=dch?addDays(dch,-1):(String(e.id)===active&&end)||own[own.length-1].date;if(end&&to>end)to=end;quietRuns(addDays(own[0].date,1),to,own,quiet).forEach(q=>items.push({...q,episodeId:String(e.id)}));}
    });
    // One admission: its own operations (allowing for a record opened just after
    // surgery); withLastOperation adds the operation a readmission follows.
    const one=o.episodeId?eps[0]:null,lo=one&&isoDay(one.record_date)?addDays(one.record_date,-7):'',hi=one?(isoDay(one.discharge_date)||cut||''):cut;
    const inWindow=d=>(!lo||d>=lo)&&(!hi||d<=hi),follows=one&&o.withLastOperation&&lo?ops.filter(op=>op.date<lo).pop():null;
    const shown=ops.filter(op=>inWindow(op.date)||op===follows);
    shown.forEach(op=>items.push({kind:'operation',date:op.date,op}));
    // For one admission, the siting belongs if it was done in the six months before one of its operations.
    const sd=o.siting?sitingDay(o.siting):'';
    if(sd&&(!cut||sd<=cut)&&(!one||shown.some(op=>sd<=op.date&&daysBetween(sd,op.date)<=183)))items.push({kind:'siting',date:sd,siting:o.siting});
    const rank={siting:0,admission:1,operation:2,quiet:3,notseen:4,review:4,event:4,note:4,pointer:4,discharge:5};
    // Within a day, by the clock; an addendum on the admission by when it happened.
    items.forEach(i=>{i.clock=i.kind==='note'&&i.note.note_time?i.date+' '+i.note.note_time:api&&i.at?api.localStamp(i.at):String(i.at||'');});
    items.sort((a,b)=>a.date.localeCompare(b.date)||rank[a.kind]-rank[b.kind]||a.clock.localeCompare(b.clock)||String(a.at||'').localeCompare(String(b.at||'')));
    items.forEach(i=>{i.pod=i.kind==='siting'?null:podOn(i.date,ops);});
    return items;
  }
  const authorsOf=r=>versions(r).map(v=>lower(v.author_email)).concat(lower(r?.created_by_email)).filter(Boolean);
  const skillName=k=>{const s=String(k||'').replace(/\s*\(.*?\)\s*/g,' ').replace(/\s+/g,' ').trim();return /^patient has seen/i.test(s)?'Seen the stoma and first change':s.replace(/^able to\s+/i,'').replace(/^./,c=>c.toUpperCase());};
  // What one review recorded, compact: the findings of each stoma, what changed
  // since the review before it, and the written report in full (brief: shortened).
  function reviewBodyHTML(snap,prev,opts={}){
    const stomas=list(snap?.stomas),out=[];
    stomas.forEach(x=>{
      const o=list(prev?.stomas).find(v=>v.uid===x.uid),bits=[];
      if(!isFistulaCol(x)&&String(x.colour||'').trim())bits.push('Colour: '+x.colour);
      if(list(x.output).length)bits.push('Output: '+x.output.join(', '));
      const sk=summarySkinText(x.skin);if(sk)bits.push('Skin: '+sk);
      if(x.rod_asked!==false&&x.rod?.status==='In place')bits.push('Rod present'+(x.rod.due?' · removal '+dayLabel(x.rod.due):''));
      if(x.rod_asked!==false&&x.rod?.status==='Removed')bits.push('Rod removed'+(x.rod.removed?' '+dayLabel(x.rod.removed):''));
      out.push('<div class="jenc-tl-stoma"><b>'+esc(stomaName(x,stomas))+'</b> '+esc(bits.join(' · ')||'No findings recorded')+'</div>');
      const comps=list(x.complications).filter(c=>c.text),active=comps.filter(c=>c.status!=='resolved');
      const resolved=comps.filter(c=>c.status==='resolved'&&list(o?.complications).some(v=>v.id===c.id&&v.status!=='resolved'));
      if(active.length||resolved.length)out.push('<div class="jenc-tl-comp">'+active.map(c=>'⚠️ '+esc(c.text)+' — active').concat(resolved.map(c=>'✓ '+esc(c.text)+' — resolved')).join('<br>')+'</div>');
      if(list(x.appliances).length&&(!o||!same(setupKey(x),setupKey(o))))out.push('<div class="jenc-tl-appl">'+(o?'Appliance changed: ':'Appliance: ')+esc([list(x.appliances).join(', '),list(x.accessories).filter(a=>a&&a!=='None').join(', '),x.flange_due?'flange due '+dayLabel(x.flange_due):''].filter(Boolean).join(' · '))+'</div>');
      if(String(x.notes||'').trim())out.push('<p class="jenc-tl-notes">'+esc(x.notes)+'</p>');
    });
    const notes=String(snap?.notes||'').trim();
    if(notes)out.push('<p class="jenc-tl-notes">'+esc(opts.brief&&notes.length>280?notes.slice(0,260).trim()+'…':notes)+'</p>');
    const inf=snap?.infection;
    if(inf?.status&&inf.status!=='Not recorded'&&!same(inf,prev?.infection))out.push('<div class="jenc-tl-extra">🦠 Infection status: '+esc([inf.organism,inf.status].filter(Boolean).join(' · '))+'</div>');
    const was=list(prev?.referrals).map(normReferral).filter(Boolean),refs=list(snap?.referrals).map(normReferral).filter(Boolean)
      .filter(r=>{const b=was.find(v=>v.id===r.id);return !b||(r.seen&&!b.seen);});
    if(refs.length)out.push('<div class="jenc-tl-extra">↗ '+esc(refs.map(referralText).join(' · '))+'</div>');
    const tp=snap?.teaching_plan;
    if(tp){const before=key=>teachLevel(list(prev?.teaching_plan?.items).find(i=>i&&i.key===key)||{key});
      const moved=teachingItems(tp).filter(i=>teachLevel(i)!==before(i.key)).map(i=>skillName(i.key)+' → '+levelLabel(teachLevel(i)).toLowerCase());
      if(moved.length)out.push('<div class="jenc-tl-extra">🎓 Teaching: '+esc(moved.join(' · '))+'</div>');}
    if(snap?.discharge_plan&&!same(snap.discharge_plan,prev?.discharge_plan))out.push('<div class="jenc-tl-extra">📦 Discharge preparation updated</div>');
    const next=nextReviewText(snap?.next_review);if(next)out.push('<div class="jenc-tl-extra">📅 Next review: '+esc(next)+'</div>');
    return out.join('');
  }
  // Siting fields, as the patient record's siting card names them.
  function sitingBodyHTML(ss){
    const cl=sitingChecklist(ss);
    const types=cl&&cl.stoma_types?(Array.isArray(cl.stoma_types)?cl.stoma_types:[cl.stoma_types]).filter(Boolean).join(', '):'';
    const marks=cl&&Array.isArray(cl.stoma_marks)?cl.stoma_marks.length:0;
    let notes='';try{notes=typeof sitingCleanNotes==='function'?sitingCleanNotes(ss):String(ss?.notes||'').startsWith('[[CHECKLIST]]')?'':String(ss?.notes||'').trim();}catch(_){}
    const facts=[ss?.consultant?'Firm: '+ss.consultant:'',ss?.siting_for?'Sited for: '+ss.siting_for:'',types?'Stoma type(s) marked: '+types:'',ss?.proposed_operation?'Proposed operation: '+ss.proposed_operation:'',marks?marks+' position'+(marks>1?'s':'')+' marked on the abdomen':''].filter(Boolean);
    let status='';try{status=typeof sitingStatusLabel==='function'?sitingStatusLabel(ss):'';}catch(_){}
    return (facts.length?'<div class="jenc-tl-stoma">'+esc(facts.join(' · '))+'</div>':'')+(notes?'<p class="jenc-tl-notes">'+esc(notes)+'</p>':'')+(status?'<div class="jenc-meta">'+esc(status)+'</div>':'');
  }
  /* The record as a list: opts.openButtons adds "Open encounter" to each review
     (the admission page), opts.brief shortens long reports (printed summary),
     opts.markerAfter marks "Since you last saw this patient" after that item,
     opts.newNotes are the ids of addenda added since. opts.notes adds the buttons
     of the notes: {pid,name,min} with add, error and explain. */
  function journeyListHTML(items,opts={}){
    let prev=null;const lastReview=[...items].reverse().find(i=>i.kind==='review'),nb=opts.notes||null,api=EN();
    const addendum=(n,day)=>api.addendumHTML(n,{day,buttons:!!nb?.error,isNew:!!opts.newNotes?.has(String(n.id))});
    return items.map(i=>{
      const head=(label,extra='')=>'<header class="jenc-tl-head"><span class="jenc-tl-day">'+esc(dayLabel(i.date))+'</span>'+podChip(i.pod)+(label?'<span class="jenc-tl-kind">'+label+'</span>':'')+extra+'</header>';
      let html='';
      if(i.kind==='siting')html='<article class="jenc-tl-item jenc-tl-siting">'+head('📍 Pre-operative siting',sitingBy(i.siting)?'<span class="jenc-meta">'+esc(sitingBy(i.siting))+'</span>':'')+sitingBodyHTML(i.siting)+'</article>';
      else if(i.kind==='operation')html='<article class="jenc-tl-item jenc-tl-op">'+head('🏥 Operation')+(i.op.formed.length?'<div class="jenc-tl-stoma"><b>Formed</b> '+esc(i.op.formed.join(', '))+'</div>':'')+(i.op.closed.length?'<div class="jenc-tl-stoma"><b>Closed</b> '+esc(i.op.closed.join(', '))+'</div>':'')+i.op.texts.map(t=>'<p class="jenc-tl-notes">'+esc(opts.brief&&t.length>280?t.slice(0,260).trim()+'…':t)+'</p>').join('')+'</article>';
      else if(i.kind==='admission'){const where=[i.ep?.ward||'',String(i.ep?.detail||'').split(' · ')[0]].map(x=>String(x||'').trim()).filter(Boolean)[0]||'';
        html='<div class="jenc-tl-sep"><span>Admitted '+esc(dayLabel(i.date))+(where?' · '+esc(where):'')+' · '+esc(episodeCodeOf(i.ep))+'</span></div>';}
      else if(i.kind==='discharge')html='<div class="jenc-tl-sep"><span>Discharged '+esc(dayLabel(i.date))+'</span></div>';
      else if(i.kind==='quiet')html='<div class="jenc-tl-quiet jenc-tl-'+i.tone+'"><span class="jenc-tl-day">'+esc(dayLabel(i.date))+(i.to!==i.date?' – '+esc(dayLabel(i.to)):'')+'</span>'+(i.to===i.date?podChip(i.pod):'')+'<span>'+esc(i.text)+'</span>'+(i.tone==='norecord'&&nb?.explain?api.explainButton({pid:nb.pid,ep:i.episodeId,name:nb.name,from:i.date,to:i.to,min:i.min,max:i.max}):'')+'</div>';
      else if(i.kind==='notseen')html='<div class="jenc-tl-quiet jenc-tl-notseen'+(i.note.mark?' is-error':'')+'" data-note-id="'+esc(i.note.id)+'"><span class="jenc-tl-day">'+esc(dayLabel(i.date))+(i.to!==i.date?' – '+esc(dayLabel(i.to)):'')+'</span>'+(i.to===i.date?podChip(i.pod):'')+'<span class="enote-text">🚫 Not seen — '+esc(api.reasonText(i.note))+'</span><span class="jenc-meta">'+esc(api.writtenBy(i.note,i.to,'written later: '))+'</span>'+api.markHTML(i.note)+(nb?.error?api.errorButton(i.note):'')+'</div>';
      else if(i.kind==='pointer')html='<div class="jenc-tl-quiet jenc-tl-event"><span class="jenc-tl-day">'+esc(dayLabel(i.date))+'</span>'+podChip(i.pod)+'<span>📎 Addendum to the review of '+esc(dayLabel(i.to))+' — '+esc([api.sourceText(i.note),i.note.body.length>90?i.note.body.slice(0,80).trim()+'…':i.note.body].filter(Boolean).join(': '))+'</span><span class="jenc-meta">'+esc(api.writtenBy(i.note,i.date))+'</span></div>';
      else if(i.kind==='note')html='<article class="jenc-tl-item jenc-tl-note">'+head('')+addendum(i.note,i.date)+'</article>';
      else if(i.kind==='event')html='<div class="jenc-tl-quiet jenc-tl-event"><span class="jenc-tl-day">'+esc(dayLabel(i.date))+'</span>'+podChip(i.pod)+'<span>'+esc(i.text)+'</span><span class="jenc-meta">'+esc([timeLabel(i.at),nurseName(i.by)].filter(Boolean).join(' · '))+'</span></div>';
      else if(i.kind==='review'){
        const v=i.ver||{},snap=v.snapshot||{},vs=versions(i.row),who=v.author_name||v.author_email||i.row.created_by_name||i.row.created_by_email||'';
        const meta='<span class="jenc-meta">'+esc([timeLabel(v.saved_at||i.row.created_at),who].filter(Boolean).join(' · '))+'</span>'+(vs.length>1?'<span class="jenc-tl-tag">V'+esc(v.version)+'</span>':'')+(i===lastReview&&opts.tagLatest?'<span class="jenc-tl-tag jenc-tl-latest">Latest</span>':'')+(opts.episodeId&&String(i.row.episode_id)!==String(opts.episodeId)?'<span class="jenc-tl-tag">'+esc(episodeCodeOf(list(opts.episodes).find(e=>String(e.id)===String(i.row.episode_id))||{id:i.row.episode_id,episode_ref:i.row.episode_ref}))+'</span>':'');
        const body=list(snap.stomas).length?reviewBodyHTML(snap,prev,opts):'<p class="jenc-tl-notes">'+esc(v.report||i.row.nursing_report||'Clinical encounter')+'</p>';
        const open=opts.openButtons&&opts.patientId?'<button type="button" class="psm-btn jenc-tl-open" onclick="openEncounter(\''+String(opts.patientId).replace(/[^a-z0-9-]/gi,'')+'\',\''+String(i.row.id).replace(/[^a-z0-9-]/gi,'')+'\')">Open encounter</button>':'';
        const add=nb?.add?api.addButton({pid:nb.pid,ep:i.row.episode_id,enc:i.row.id,name:nb.name,label:'the review of '+dayLabel(i.date),min:nb.min&&nb.min<i.date?nb.min:i.date},'＋ Addendum','psm-btn jenc-tl-open'):'';
        html='<article class="jenc-tl-item jenc-tl-review'+(opts.me&&authorsOf(i.row).includes(opts.me)?' is-mine':'')+(i===lastReview?' is-latest':'')+'" data-encounter-id="'+esc(i.row.id)+'">'+head('',meta)+body+list(i.addenda).map(n=>addendum(n,i.date)).join('')+open+add+'</article>';
        if(list(snap.stomas).length)prev=snap;
      }
      return html+(opts.markerAfter&&i===opts.markerAfter?'<div class="jenc-tl-marker" role="separator"><span>Since you last saw this patient</span></div>':'');
    }).join('');
  }
  /* The Encounter's "Previous reviews": this admission in date order — the
     siting and the operation at the top, the latest review at the bottom, where
     it opens — with earlier admissions on request. It is a reading pane beside
     the form on a wide screen and a bar fixed under the page header on a narrow
     one, with its own scrollbar, so earlier reviews can be read while writing. */
  const PREV_WIDE=1100;
  const NOTES_FAILED='Addenda and “not seen” reasons could not be loaded. Open this page again to try once more.';
  const nameOf=p=>[p?.first_name,p?.surname].filter(Boolean).join(' ');
  const prevWide=()=>{const host=document.getElementById('page-jason-encounters');return ((host&&host.parentElement&&host.parentElement.clientWidth)||0)>=PREV_WIDE;};
  function previousReviewsHTML(){
    if(!ctx||!ctx.patient)return '';
    const cutoff=ctx.record?recordDay(ctx.record):TODAY,epId=ctx.episode?.id,scoped=!ctx.prevAll&&!!epId;
    const items=journey({patient:ctx.patient,episodes:scoped?[ctx.episode]:ctx.episodes,rows:ctx.rows,siting:ctx.siting,cutoff,current:ctx.record,activeEpisodeId:epId,episodeId:scoped?epId:null,withLastOperation:scoped,notes:ctx.notes});
    const has=k=>items.some(i=>i.kind===k);
    // Reviews from the patient's other admissions, offered at the top of this one's list.
    const others=scoped?list(ctx.rows).filter(r=>!autoEntry(r)&&String(r.episode_id)!==String(epId)&&(!ctx.record||String(r.id)!==String(ctx.record.id))&&recordDay(r)&&recordDay(r)<=cutoff).length:0;
    if(!has('review')&&!has('operation')&&!has('siting')&&!has('notseen')&&!has('note')&&!others)return '';
    const me=lower(ctx.who?.email),reviews=items.filter(i=>i.kind==='review'),latest=reviews[reviews.length-1];
    const mine=[...reviews].reverse().find(i=>authorsOf(i.row).includes(me));
    const since=mine?reviews.slice(reviews.indexOf(mine)+1).filter(i=>!authorsOf(i.row).includes(me)):[];
    // Addenda colleagues wrote after my last review was saved.
    const lastSaw=mine?Math.max(...versions(mine.row).filter(v=>lower(v.author_email)===me).map(v=>Date.parse(v.saved_at)||0),Date.parse(mine.at)||0):0;
    const fresh=mine?reviews.flatMap(i=>list(i.addenda)).concat(items.filter(i=>i.kind==='note').map(i=>i.note)).filter(n=>!n.mark&&lower(n.created_by_email)!==me&&(Date.parse(n.created_at)||0)>lastSaw):[];
    const newNotes=new Set(fresh.map(n=>String(n.id))),addenda=fresh.length?fresh.length+' addend'+(fresh.length===1?'um':'a'):'';
    const after=mine&&(since.length||items.slice(items.indexOf(mine)+1).some(i=>(i.kind==='note'||i.kind==='pointer')&&newNotes.has(String(i.note.id))));
    const latestBy=latest?(latest.ver?.author_name||latest.row.created_by_name||latest.ver?.author_email||''):'';
    const sub=latest?'Last review '+esc(dayLabel(latest.date))+(latest.pod!=null?' · POD '+latest.pod:'')+(latestBy?' · '+esc(latestBy):'')+
      (since.length||addenda?' · <strong>'+(!addenda?since.length:[since.length?since.length+' review'+(since.length===1?'':'s'):'',addenda].filter(Boolean).join(' and '))+' by colleagues since you last saw this patient ('+esc(dayLabel(mine.date))+')</strong>':!mine&&reviews.length?' · you have not reviewed this patient before':''):
      'No earlier review '+(scoped?'in this admission':'yet')+([has('operation')?'operation':'',has('siting')?'siting':''].filter(Boolean).length?' — the '+[has('operation')?'operation':'',has('siting')?'siting':''].filter(Boolean).join(' and ')+' can be read here':'');
    // Open beside the form on a wide screen; on a narrow one, open while writing when there is a review to read.
    const open=ctx.prevOpen??(prevWide()||(!!ctx.editable&&reviews.length>0));
    const topLabel=has('siting')?'⤒ Siting &amp; operation':has('operation')?'⤒ Operation':'⤒ First review';
    const more=scoped&&others?'<button type="button" class="jenc-prev-more" data-action="prev-all">↑ Show earlier admissions ('+others+' review'+(others>1?'s':'')+')</button>':!scoped&&epId?'<button type="button" class="jenc-prev-more" data-action="prev-all">Show this admission only</button>':'<div class="jenc-tl-start">Start of the record</div>';
    return '<section class="jenc-prev jenc-no-print'+(open?' is-open':'')+'" aria-label="Previous reviews">'+
      '<button type="button" class="jenc-prev-head" data-action="prev-toggle" aria-expanded="'+open+'" aria-controls="jenc-prev-body"><span class="jenc-prev-title">🕘 Previous reviews <span class="jenc-prev-count">'+reviews.length+'</span><span class="jenc-prev-scope">'+(scoped?'this admission':'all admissions')+'</span></span><span class="jenc-prev-sub">'+sub+'</span><span class="jenc-prev-chev" aria-hidden="true"></span></button>'+
      '<div class="jenc-prev-body" id="jenc-prev-body"'+(open?'':' hidden')+'>'+(ctx.notesFailed?'<p class="jenc-prev-warn" role="status">'+NOTES_FAILED+'</p>':'')+'<div class="jenc-prev-scroll" tabindex="0" role="region" aria-label="Previous reviews, oldest at the top: scroll up for earlier reviews, the operation and the siting">'+more+
      journeyListHTML(items,{me,markerAfter:after?mine:null,newNotes,tagLatest:true,episodeId:epId,episodes:ctx.episodes,notes:{pid:ctx.patient.id,name:nameOf(ctx.patient),explain:true}})+'</div>'+
      '<div class="jenc-prev-foot"><button type="button" class="jenc-prev-jump" data-action="prev-jump" data-to="top">'+topLabel+'</button><span class="jenc-prev-hint">Scroll up to read earlier · nothing is copied into today’s review</span><button type="button" class="jenc-prev-jump" data-action="prev-jump" data-to="latest">⤓ Latest</button></div></div></section>';
  }
  // The pane is the first column of the form's layout: <aside> before the form, so
  // on a narrow screen it sits on top; on a wide one it is the right-hand column.
  const splitHTML=main=>'<div class="jenc-split"><aside class="jenc-split-side" id="jenc-prev-slot">'+previousReviewsHTML()+'</aside><div class="jenc-split-main">'+main+'</div></div>';
  function stickyTop(){let top=0;try{document.querySelectorAll('.topbar,.tabs,.subtabs').forEach(el=>{const cs=getComputedStyle(el);if(cs.position!=='fixed'||cs.display==='none'||cs.visibility==='hidden')return;const r=el.getBoundingClientRect();if(r.height>0&&r.top<160)top=Math.max(top,r.bottom);});}catch(_){}return Math.round(top);}
  // Wide or narrow is decided by the room the page has (the Help panel docked
  // beside it counts), and checked again when that changes.
  function layoutPrevious(){
    const host=document.getElementById('page-jason-encounters');if(!host)return;
    const box=host.querySelector('.jenc-split-side .jenc-prev'),apply=()=>{
      const pane=host.querySelector('.jenc-split-side .jenc-prev');
      host.classList.toggle('jenc-has-prev',!!pane);host.classList.toggle('jenc-wide',!!pane&&((host.parentElement&&host.parentElement.clientWidth)||0)>=PREV_WIDE);
      host.classList.toggle('jenc-prev-collapsed',!!pane&&!pane.classList.contains('is-open'));const top=stickyTop()+8;host.style.setProperty('--jenc-top',top+'px');
      // Pinned above the form (narrow screen): a field being typed in is kept below the pane.
      const side=host.querySelector('.jenc-split-side'),pinned=!!pane&&host.classList.contains('active')&&!(host.classList.contains('jenc-wide')&&pane.classList.contains('is-open'));
      try{document.documentElement.style.scrollPaddingTop=pinned&&side?(top+side.offsetHeight+12)+'px':'';}catch(_){}};
    apply();
    if(box&&typeof ResizeObserver==='function'&&!host._jencResize){try{host._jencResize=new ResizeObserver(()=>apply());host._jencResize.observe(host.parentElement||host);}catch(_){}}
  }
  const placePrevious=scroll=>{scroll.scrollTop=ctx&&ctx.prevScroll!=null?ctx.prevScroll:scroll.scrollHeight;};
  // After each render the list opens at the latest review (the bottom), or where it was left.
  function restorePreviousReviews(){
    layoutPrevious();
    const box=document.querySelector('#jenc-prev-slot .jenc-prev'),scroll=box?.querySelector('.jenc-prev-scroll');if(!box||!scroll)return;
    if(box.classList.contains('is-open'))placePrevious(scroll);
    scroll.addEventListener('scroll',()=>{if(ctx)ctx.prevScroll=scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<4?null:scroll.scrollTop;},{passive:true});
  }
  // Redraws only the pane (the siting arriving, earlier admissions shown or hidden).
  function refreshPrevious(){const slot=document.getElementById('jenc-prev-slot');if(!slot)return;slot.innerHTML=previousReviewsHTML();restorePreviousReviews();}
  /* Addenda and "not seen" reasons (assets/encounter-notes.js) are read once the
     page is shown, and only their own parts are redrawn: a review being written
     is never touched. A saved review lists its addenda under its text. */
  function loadNotes(target){
    const api=EN();if(!api||!target?.patient)return;
    Promise.resolve(api.load(target.patient.id)).then(r=>{
      if(ctx!==target)return;
      ctx.notes=r.state==='ready'?r.rows:null;ctx.notesFailed=r.state==='failed';refreshPrevious();refreshAddenda();
    }).catch(()=>{});
  }
  function addendaHTML(rec,full){
    const api=EN();if(!api||!rec)return '';
    if(ctx.notesFailed)return full?'<p class="jenc-meta">'+NOTES_FAILED+'</p>':'';
    const rows=Array.isArray(ctx.notes)?api.resolve(ctx.notes).filter(n=>n.kind==='addendum'&&String(n.encounter_id||'')===String(rec.id)):[];
    return rows.length?'<section class="jenc-document-support enote-section"><h4>Addend'+(rows.length===1?'um':'a')+'</h4>'+rows.map(n=>api.addendumHTML(n,{day:recordDay(rec),buttons:full})).join('')+'</section>':'';
  }
  // full: the saved review itself, where a wrong addendum can be marked.
  const addendaSlot=(rec,full)=>rec&&!autoEntry(rec)?'<div class="jenc-addenda" data-enc="'+esc(rec.id)+'"'+(full?' data-full="1"':'')+'>'+addendaHTML(rec,full)+'</div>':'';
  function addendumButton(){
    const api=EN(),rec=ctx?.record;if(!api||!rec||ctx.editable||autoEntry(rec)||!api.available())return '';
    return api.addButton({pid:ctx.patient.id,ep:rec.episode_id,enc:rec.id,name:nameOf(ctx.patient),label:'the review of '+dayLabel(recordDay(rec)),min:isoDay(ctx.episode?.record_date)},'＋ Addendum','jenc-btn');
  }
  function refreshAddenda(){
    if(!ctx)return;
    document.querySelectorAll('#page-jason-encounters .jenc-addenda').forEach(el=>{const rec=ctx.rows.find(r=>String(r.id)===el.dataset.enc);if(rec)el.innerHTML=addendaHTML(rec,!!el.dataset.full);});
    const slot=document.getElementById('jenc-add-slot');if(slot)slot.innerHTML=addendumButton();
  }
  window.addEventListener('encounter-note-saved',e=>{
    const n=e.detail?.note;if(!ctx||!n||String(n.patient_id)!==String(ctx.patient?.id))return;
    if(!Array.isArray(ctx.notes)){loadNotes(ctx);return;}   // the others are not known yet
    ctx.notes=ctx.notes.filter(x=>String(x.id)!==String(n.id)).concat(n);refreshPrevious();refreshAddenda();
  });
  // The review before this one in the same admission, for the "Last review" hints.
  function lastReviewSnapshot(){
    if(!ctx?.episode)return null;const cutoff=ctx.record?recordDay(ctx.record):TODAY;
    const items=journey({patient:ctx.patient,episodes:[ctx.episode],rows:ctx.rows,cutoff,current:ctx.record,episodeId:ctx.episode.id});
    const r=[...items].reverse().find(i=>i.kind==='review'&&list(i.ver?.snapshot?.stomas).length);
    return r?{date:r.date,snapshot:r.ver.snapshot}:null;
  }
  // A grey line under a finding: what the last review recorded. Reference only —
  // nothing is copied, so today's review records what is seen today.
  function lastTimeHTML(uid,field){
    if(!ctx?.editable||ctx.mode!=='form')return '';
    if(ctx._last===undefined)ctx._last=lastReviewSnapshot();const last=ctx._last;if(!last)return '';
    const s=list(last.snapshot.stomas).find(x=>x.uid===uid);if(!s)return '';
    const value=field==='colour'?s.colour:field==='output'?list(s.output).join(', '):field==='skin'?summarySkinText(s.skin):field==='rod'?(s.rod_asked!==false&&['In place','Removed'].includes(s.rod?.status)?(s.rod.status==='In place'?'Present'+(s.rod.due?' · removal '+dayLabel(s.rod.due):''):'Removed'+(s.rod.removed?' '+dayLabel(s.rod.removed):'')):''):'';
    if(field==='rod'&&!value)return '';
    return '<div class="jenc-lasttime">Last review ('+esc(dayLabel(last.date))+'): '+esc(String(value||'').trim()||'not recorded')+'</div>';
  }
  /* Every appliance set or changed during THIS episode (admission), newest
     first: date, stoma, appliance, accessories, flange due, ward/bed and who. */
  // A one-piece is changed every day, so it has no flange date: it reads "Daily".
  function flangeDueCell(r){
    let two=false;try{two=(typeof applianceRowIsTwoPiece==='function'&&applianceRowIsTwoPiece(r))||(typeof applianceLineIsTwoPiece==='function'&&applianceLineIsTwoPiece(r.appliances.join(', ')));}catch(_){}
    if(!two&&r.appliances.length)return '<span class="jenc-ah-daily">Daily</span>';
    return esc(r.flange_due?(typeof fmtShortDate==='function'?fmtShortDate(r.flange_due):r.flange_due):'—');
  }
  // The episode's appliance history, grouped by stoma — each under its full
  // name (Loop Ileostomy, End Colostomy, Urostomy …), newest first.
  const FULL_TYPE={ileo:'Ileostomy',colo:'Colostomy',uro:'Urostomy',jejuno:'Jejunostomy',mf:'Mucous Fistula',fistula:'Fistula'};
  function fullStomaName(r){
    const t=String(r.stoma_type||'').replace(/\s*-\s*/g,' ').trim();
    if(t)return titleCase(t.toLowerCase());
    const k=String(r.stoma_short||'').trim().toLowerCase().replace(/[^a-z]/g,'');
    return FULL_TYPE[k]||titleCase(r.stoma_short||'Stoma');
  }
  function episodeApplianceHistoryHTML(ep,stomas){
    let rows=[];try{rows=typeof parseEpisodeApplianceRows==='function'?parseEpisodeApplianceRows(ep):[];}catch(_){rows=[];}
    rows=rows.filter(r=>r.appliances.length||r.accessories.length)
      .sort((a,b)=>String(b.changed_at||b.changed_on||'').localeCompare(String(a.changed_at||a.changed_on||'')));
    const when=r=>{const d=String(r.changed_on||r.changed_at||'').slice(0,10);return d&&typeof fmtShortDate==='function'?fmtShortDate(d):d||'—';};
    const all=list(stomas);
    const kindOf=x=>String(x||'').toLowerCase().replace(/end|loop|double[\s-]*barrel(l)?ed|\(.*\)|[^a-z]/g,'');
    // Which stoma a row belongs to: its own id, else the only stoma of that type.
    const stomaOf=r=>{
      const byId=r.stoma_uid&&all.find(x=>String(x.uid)===String(r.stoma_uid));if(byId)return byId;
      const k=kindOf(fullStomaName(r)),same=all.filter(x=>kindOf(x.type)===k);return same.length===1?same[0]:null;
    };
    const groups=new Map();
    rows.forEach(r=>{const st=stomaOf(r),key=st?'uid:'+st.uid:'type:'+fullStomaName(r).toLowerCase();
      if(!groups.has(key))groups.set(key,{name:st?stomaName(st,all):fullStomaName(r),order:st?all.indexOf(st):99,rows:[]});groups.get(key).rows.push(r);});
    const ordered=[...groups.values()].sort((a,b)=>a.order-b.order||String(b.rows[0].changed_at||b.rows[0].changed_on||'').localeCompare(String(a.rows[0].changed_at||a.rows[0].changed_on||'')));
    const rowHTML=(r,i)=>'<tr'+(i===0?' class="jenc-ah-latest"':'')+'><td>'+esc(when(r))+(i===0?' <span class="jenc-ah-tag">Latest</span>':'')+'</td><td>'+esc(r.appliances.join(', ')||'—')+'</td><td>'+esc(r.accessories.join(', ')||'None')+'</td><td>'+flangeDueCell(r)+'</td><td>'+esc([r.ward,r.bed].filter(Boolean).join(' · ')||'—')+'</td><td>'+esc(r.changed_by||'—')+'</td></tr>';
    const body=rows.length?'<div class="jenc-ah-wrap"><table class="jenc-ah"><thead><tr><th>Date</th><th>Appliance</th><th>Accessories</th><th>Flange due</th><th>Ward / bed</th><th>By</th></tr></thead>'+
      ordered.map(g=>'<tbody class="jenc-ah-group"><tr class="jenc-ah-group-head"><th colspan="6">'+esc(g.name)+' <span class="jenc-ah-count">'+g.rows.length+'</span></th></tr>'+g.rows.map(rowHTML).join('')+'</tbody>').join('')+
      '</table></div>':'<p class="jenc-meta">No appliance has been recorded for this episode yet.</p>';
    return '<details class="jenc-ah-box"'+(rows.length?'':' ')+'><summary>Appliance history · this episode <span class="jenc-ah-count">'+rows.length+'</span></summary>'+body+'</details>';
  }
  // EP02-12345M for an admission, and its number (1 = the first episode).
  function codesFor(ep){try{return window.EpisodeCodes&&EpisodeCodes.cached(ep?.patient_id||ctx?.patient?.id);}catch(_){return null;}}
  function episodeCodeOf(ep){const c=codesFor(ep);return (c&&c.episodeCode(ep))||ep?.episode_ref||String(ep?.id||'').slice(0,8);}
  function episodeNumberOf(ep){const c=codesFor(ep);const n=c?c.episodeNumber(ep):0;return n||1;}
  // Stomas are shown by type ("End Ileostomy"), never by S-number; two of the
  // same type are told apart as (1) and (2).
  const titleCase=x=>String(x||'Stoma').replace(/(^|[\s\-\/(])([a-z])/g,(m,a,b)=>a+b.toUpperCase());
  // ENC-<ID card>-<DDMMYY>. There is one encounter per patient per day: later
  // changes that day become V2, V3 of the same code. Two same-day records saved
  // before that rule are told apart with -2.
  function encounterCode(rec,patient,rows){
    // EP02-12345M-03-I (assets/episode-codes.js) once the codes are loaded.
    try{const c=window.EpisodeCodes&&EpisodeCodes.cached(patient?.id||rec?.patient_id);const k=c&&rec?.id?c.encounterCode(rec):'';if(k)return k;}catch(_){}
    const id=String(patient?.id_card||'').replace(/\s+/g,'').toUpperCase()||'NOID';
    const day=String(rec?.encounter_date||rec?.created_at||'').slice(0,10),[y,m,d]=day.split('-');
    const twins=list(rows).filter(r=>String(r.encounter_date||r.created_at||'').slice(0,10)===day)
      .sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.id).localeCompare(String(b.id)));
    const n=twins.findIndex(r=>String(r.id)===String(rec?.id));
    return 'ENC-'+id+(y&&m&&d?'-'+d+m+y.slice(2):'')+(n>0?'-'+(n+1):'');
  }
  // A fistula patient's fistula has a column of its own: no colour and no rod.
  const isFistulaCol=s=>s?.uid==='fistula'||String(s?.type||'').trim().toLowerCase()==='fistula';
  function stomaName(s,all){const t=titleCase(s?.type),twins=list(all).filter(x=>titleCase(x.type)===t);return twins.length>1?t+' ('+(twins.indexOf(s)+1)+')':t;}
  function nilExclusive(values,changed){return changed==='Nil'?['Nil']:values.filter(v=>v!=='Nil');}
  function diffHTML(before,after,removed=false){
    before=String(before||'');after=String(after||'');if(before===after)return esc(after);
    const a=before.match(/\s+|\S+/g)||[],b=after.match(/\s+|\S+/g)||[];
    // Bound comparison work for a long report; common edges still remain plain.
    if(a.length*b.length>250000){let p=0,q=0;while(p<a.length&&p<b.length&&a[p]===b[p])p++;
      while(q<a.length-p&&q<b.length-p&&a[a.length-1-q]===b[b.length-1-q])q++;
      return esc(b.slice(0,p).join(''))+(removed&&a.length-p-q?'<del class="jenc-deleted">'+esc(a.slice(p,a.length-q).join(''))+'</del>':'')+
        '<span class="jenc-change">'+esc(b.slice(p,b.length-q).join(''))+'</span>'+esc(q?b.slice(-q).join(''):'');}
    const d=Array.from({length:a.length+1},()=>new Uint16Array(b.length+1));
    for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)d[i][j]=a[i]===b[j]?1+d[i+1][j+1]:Math.max(d[i+1][j],d[i][j+1]);
    let i=0,j=0,out='';while(i<a.length||j<b.length){
      if(i<a.length&&j<b.length&&a[i]===b[j]){out+=esc(b[j++]);i++;}
      else if(j<b.length&&(i===a.length||d[i][j+1]>d[i+1][j]))out+='<span class="jenc-change">'+esc(b[j++])+'</span>';
      else{if(removed)out+='<del class="jenc-deleted">'+esc(a[i])+'</del>';i++;}
    }return out;
  }
  function report(s){
    const lines=[],stomas=list(s.stomas);
    stomas.forEach(x=>{
      const parts=[],skinWord=isFistulaCol(x)?'skin around the fistula':'peristomal skin';if(x.colour)parts.push('colour / appearance: '+x.colour.toLowerCase());
      if(x.output?.length)parts.push((isFistulaCol(x)?'output: ':'function / output: ')+x.output.join(', '));
      if(x.skin?.status==='Healthy')parts.push(skinWord+': healthy');
      if(x.skin?.status==='Not assessed')parts.push(skinWord+': not assessed (flange in situ)');
      if(x.skin?.status==='Not healthy')parts.push(skinWord+': not healthy'+(list(x.skin.problems).length?' ('+x.skin.problems.join(', ')+')':''));
      if(x.appliances?.length)parts.push('appliance: '+x.appliances.join(', '));
      if(x.accessories?.length)parts.push('accessories: '+x.accessories.join(', '));
      if(x.flange_due)parts.push('flange due: '+x.flange_due);
      list(x.complications).filter(c=>c.text).forEach(c=>parts.push(c.text+': '+(c.status==='resolved'?'resolved':'active')));
      if(x.rod_asked!==false&&x.rod?.status==='In place')parts.push('rod present'+(x.rod.due?' (planned removal '+x.rod.due+')':''));
      if(x.rod_asked!==false&&x.rod?.status==='Removed')parts.push('rod removed'+(x.rod.removed?' '+x.rod.removed:''));
      const name=stomaName(x,stomas);
      lines.push(name+' — '+(parts.join('; ')||'No assessment recorded')+'.');
      if(String(x.notes||'').trim())lines.push(name+' notes: '+x.notes);
    });
    if(s.infection?.status&&s.infection.status!=='Not recorded')lines.push('Infection status: '+[s.infection.organism,s.infection.status].filter(Boolean).join(' · ')+'.');
    list(s.referrals).map(normReferral).filter(Boolean).forEach(r=>lines.push(isPalliative(r)?referralText(r)+'.':r.seen?'Seen by '+r.profession+(r.seen_on?' on '+r.seen_on:'')+'.':'Referred to '+r.profession+(r.referred_on?' on '+r.referred_on:'')+'.'));
    if(String(s.notes||'').trim())lines.push('Written report: '+s.notes);
    if(nextReviewLabel(s.next_review?.plan))lines.push('Next review: '+(s.next_review.plan==='when asked'||!s.next_review.due?nextReviewLabel(s.next_review.plan).toLowerCase():showDay(s.next_review.due)+nextReviewWhy(s.next_review.plan))+'.');
    return lines.join('\n');
  }
  // The system, baseplate and pouch follow from the appliances themselves.
  function setupFields(ap){
    const item=n=>APPLIANCE_CATALOGUE.find(c=>c.name===n);ap=list(ap);
    const baseplate=ap.find(n=>item(n)?.part==='flange')||'';
    return {system:ap.some(n=>item(n)?.system==='two')?'two':(item(ap[0])?.system||(ap.length?'one':'')),baseplate,pouch:ap.find(n=>n!==baseplate)||''};
  }
  const seedComplications=own=>own.map(c=>({id:c.id,text:c.text,status:c.status}));
  // One stoma's complications on the patient's list; one saved without a stoma belongs to the only stoma.
  function ownComplications(p,uid,count){
    const legacy=patientStomaList(p).find(t=>t.uid===uid);
    return parseComplications(p).filter(c=>c.stoma_uid===uid||c.stoma===legacy?.slot||c.stoma===String(legacy?.number)||(!c.stoma&&count===1));
  }
  function stomaSeed(p,ep,date){
    const timeline=stomaTimeline(p),all=stomasPresentOn(p,date).filter(s=>!s.ended||String(s.ended)>date);
    const rows=parseEpisodeApplianceRows(ep);
    return all.map(s=>{
      const number=s.code||('S'+(timeline.findIndex(t=>t.uid===s.uid)+1));
      const legacy=patientStomaList(p).find(t=>t.uid===s.uid);
      let candidates=rows.filter(r=>applianceStomaUid(r,timeline)===s.uid&&(!r.changed_on||r.changed_on<=date));
      if(all.length===1&&!['new','refashion'].includes(s.origin))candidates=candidates.concat(rows.filter(r=>!applianceStomaUid(r,timeline)&&(!r.changed_on||r.changed_on<=date)));
      const row=candidates.reduce((a,b)=>!a||String(b.changed_on||'')>=String(a.changed_on||'')?b:a,null);
      const ap=row?.appliances||[],ac=row?.accessories||[],{system,baseplate:flange,pouch}=setupFields(ap);
      const own=ownComplications(p,s.uid,all.length);
      const loops=all.filter(x=>rodCapable(x.typeLabel||x.type));
      // An older rod saved without its stoma, removed before this stoma was formed,
      // belonged to an earlier stoma — this (newer) stoma starts with no rod.
      const oldRod=!p.rod_stoma_uid&&p.rod_removed_date&&s.formed&&String(p.rod_removed_date).slice(0,10)<String(s.formed).slice(0,10);
      const rodOwn=rodCapable(s.typeLabel||s.type)&&!oldRod&&(p.rod_stoma_uid===s.uid||(!p.rod_stoma_uid&&(all.length===1||(loops.length===1&&loops[0].uid===s.uid))));
      return {uid:s.uid,number,type:s.typeLabel||s.type||'Stoma',short:s.shortLabel||s.short||'',legacy_ref:legacy?.slot||String(legacy?.number||''),
        colour:'',output:[],notes:'',system,baseplate:flange,pouch,appliances:copy(ap),accessories:copy(ac),flange_due:row?.flange_due||'',
        complications:seedComplications(own),
        skin:(()=>{const open=[...new Set(own.filter(c=>c.status!=='resolved'&&isSkinProblem(c.text)).map(c=>skinName(c.text)))];return {status:open.length?'Not healthy':'',problems:open};})(),
        rod:{status:rodOwn?(p.rod_removed_date?'Removed':p.rod_removal_date?'In place':'Not recorded'):'Not recorded',
          due:rodOwn?(p.rod_removal_date||''):'',removed:rodOwn?(p.rod_removed_date||''):''}};
    });
  }
  function infectionSeed(p){
    const text=String(p.inpatient_nurse_notes||'').trim(),value=text.replace(/^Infection status:\s*/i,'');
    const status=INFECTION_STATUS.find(v=>v.toLowerCase()===value.toLowerCase());
    if(status)return {status,organism:''};
    const parts=text.split(/\s*·\s*/),organism=ORGANISMS.find(o=>o.toLowerCase()===parts[0]?.toLowerCase());
    const recorded=INFECTION_STATUS.find(v=>v.toLowerCase()===parts[1]?.toLowerCase());
    if(parts.length===2&&organism&&recorded)return {status:recorded,organism};
    // Legacy ward notes can mention an organism, but unrelated words such as
    // "secretion" must never be treated as CRE or as an infection assessment.
    const org=ORGANISMS.filter(o=>o!=='Other').find(o=>new RegExp('\\b'+o.replaceAll('.','\\.')+'\\b','i').test(text))||'';
    return {status:org?'Infection':'',organism:org};
  }
  function seed(p,ep,date){
    const stomas=stomaSeed(p,ep,date);
    const recent=ctx?.rows?.find(r=>String(r.episode_id)===String(ep.id)&&assessment(r).snapshot);
    const saved=recent?assessment(recent).snapshot:null;
    // A stoma whose rod is not the patient's recorded rod (that rod is tied to
    // another stoma) keeps the rod its last encounter saw. With no rod tied on the
    // patient, the patient's own fields are newer than any snapshot ("No rod").
    stomas.forEach(s=>{const prior=saved?.stomas?.find(v=>v.uid===s.uid);if(prior?.rod&&p.rod_stoma_uid&&p.rod_stoma_uid!==s.uid)s.rod=copy(prior.rod);s.rod_asked=firstAssessmentOf(s.uid)||s.rod?.status==='In place';});
    // Referrals come from the patient record; an older episode's own list fills in only where the patient has
    // no list yet, so one removed on the profile does not come back.
    const fromPatient=patientReferrals(p);
    const legacy=p.support_referrals!=null?[]:list(saved?.referrals).map(normReferral).filter(r=>r&&!fromPatient.some(x=>x.id===r.id||(!x.seen&&x.profession===r.profession)));
    // The plan for the next review carries on from the last review of this admission (Tomorrow at first).
    const plan=nextReviewLabel(saved?.next_review?.plan)?saved.next_review.plan:'tomorrow';
    return {stomas,scope:stomas.map(s=>s.uid),notes:'',infection:infectionSeed(p),referrals:fromPatient.concat(legacy),
      teaching_plan:saved&&saved.teaching_plan?normalizeTeaching(copy(saved.teaching_plan)):null,discharge_plan:saved&&saved.discharge_plan?copy(saved.discharge_plan):null,
      next_review:{plan,due:nextReviewDue(date,plan)}};
  }
  // A rod is only placed at surgery, so a loop stoma is asked about it at its FIRST
  // encounter (the first post-op review) and at every later one while it is in place.
  // For six weeks after the operation, or after the removal, the two boxes stay on
  // the form: a rod nobody ticked at first can still be recorded, and the day it was
  // removed can be seen and corrected. `rod_asked` says whether this review speaks of
  // it: an unchanged older removal is not written again in every report.
  const earlierOf=rec=>list(ctx?.rows).filter(r=>!rec||(String(r.id)!==String(rec.id)&&String(r.created_at||'')<String(rec.created_at||'')));
  function firstAssessmentOf(uid){
    return !earlierOf(ctx?.record).some(r=>list(assessment(r).snapshot?.stomas).some(x=>x.uid===uid));
  }
  const rodInPlaceAtStart=s=>((ctx?.baseline?.stomas||[]).find(x=>x.uid===s?.uid)?.rod||s?.rod||{}).status==='In place';
  const rodAsked=s=>rodCapable(s?.type)&&(s?.rod_asked??(firstAssessmentOf(s?.uid)||rodInPlaceAtStart(s)));
  const formedOn=uid=>{try{return isoDay(list(stomaTimeline(ctx.patient)).find(x=>x.uid===uid)?.formed);}catch(_){return '';}};
  const rodRecent=s=>[formedOn(s.uid),isoDay(s.rod?.removed)].some(d=>{const n=d?daysBetween(d,TODAY):-1;return n>=0&&n<=42;});
  const rodShown=s=>rodAsked(s)||(rodCapable(s?.type)&&rodRecent(s));
  function changedAppliances(base,draft){return list(draft.stomas).filter(s=>{
    const old=list(base.stomas).find(x=>x.uid===s.uid);return !old||!same([s.appliances,s.accessories,s.flange_due],[old.appliances,old.accessories,old.flange_due]);
  }).map(s=>({stoma_uid:s.uid,stoma_code:s.number,stoma_short:s.short,stoma_type:s.type,
    appliances:s.appliances,accessories:s.accessories,flange_due:s.flange_due||''}));}
  function parentPage(){let el=document.getElementById('page-jason-encounters');if(!el){el=document.createElement('section');el.id='page-jason-encounters';el.className='page';document.querySelector('#app .main').append(el);
    el.addEventListener('click',click);el.addEventListener('change',change);el.addEventListener('input',input);}return el;}
  // The reason stands at the top and beside Save: on a long form the top is out of sight when Save is pressed.
  function error(message){
    const el=document.getElementById('jenc-message'),bar=document.getElementById('jenc-save')?.closest('.jenc-actions');
    const says=alert=>'<div class="jenc-error"'+(alert?' role="alert"':'')+'>'+esc(message)+'</div>';
    if(el)el.innerHTML=says(!bar);clearRefusal();
    if(bar)bar.insertAdjacentHTML('afterbegin',says(true));
  }
  function clearRefusal(){document.querySelectorAll('.jenc-actions .jenc-error').forEach(x=>x.remove());}
  function dirty(){return !!ctx&&ctx.editable&&!same(ctx.draft,ctx.baseline);}
  function editableSnapshot(snapshot){const value=copy(snapshot);delete value.save_request_id;return value;}
  // Bound the entire wait, including a fetch that ignores cancellation. A lost
  // response is not proof of a failed write: its request ID is retained for retry.
  function boundedRequest(build,ms=8000){
    const controller=new AbortController();
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{controller.abort();const e=new Error('The clinic server did not respond in time.');e.code='CLIENT_TIMEOUT';reject(e);},ms);
      Promise.resolve().then(()=>build(controller.signal)).then(resolve,reject).finally(()=>clearTimeout(timer));
    });
  }
  function cancellable(query,signal){return typeof query?.abortSignal==='function'?query.abortSignal(signal):query;}
  async function confirmSave(target,pending){
    const result=await boundedRequest(signal=>cancellable(SB.from('encounters').select('*')
      .eq('patient_id',String(target.patient.id)).eq('episode_id',String(target.episode.id))
      .contains('assessment',{versions:[{snapshot:{save_request_id:pending.payload.p_snapshot.save_request_id}}]})
      .order('created_at',{ascending:false}).limit(1),signal));
    if(result.error)throw result.error;
    return list(result.data)[0]||null;
  }
  function canLeave(){if(ctx?.saving)return false;return !dirty()||window.confirm('Discard the unsaved encounter changes?');}
  function dismiss(force=false){if(!force&&!canLeave())return false;request++;ctx=null;document.body.classList.remove('jenc-open');try{document.documentElement.style.scrollPaddingTop='';}catch(_){}document.getElementById('page-jason-encounters')?.classList.remove('active');return true;}
  // The app's top-left Back while an encounter page is open: leave a plan or
  // summary page for the encounter, else leave the encounter.
  function topBack(){
    const page=document.getElementById('page-jason-encounters');
    const inner=page&&(page.querySelector('[data-action="plan-back"]')||page.querySelector('[data-action="summary-back"]'));
    if(inner){inner.click();return;}
    back();
  }
  async function back(){if(!canLeave())return;const pos=ctx?.returnScroll||0,pid=ctx?.patient.id,origin=ctx?.returnPage||'page-handover';dismiss(true);document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    if(origin==='page-care-episode'&&typeof openCareEpisode==='function'&&careEpisodeView?.episodeId)await openCareEpisode(careEpisodeView.episodeId);
    else if(origin==='page-patient-record'&&typeof openPatientRecord==='function')await openPatientRecord(pid);
    else{document.getElementById('page-handover')?.classList.add('active');await loadHandover();}window.scrollTo(0,pos);}
  // Leaves the encounter (asking first about unsaved changes) for the admission
  // page, opened from the patient's record so its Back returns there.
  async function openAdmission(){
    if(!ctx?.episode||typeof openCareEpisode!=='function'||!canLeave())return;
    const pid=ctx.patient.id,episodeId=ctx.episode.id;dismiss(true);
    document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
    if(typeof openPatientRecord==='function')await openPatientRecord(pid);
    await openCareEpisode(episodeId,pid);
  }
  async function open(pid,recordId=null,versionNumber=null){
    if(!enabled())return;
    if(ctx&&!canLeave())return;
    const token=++request,returnScroll=window.scrollY,returnPage=ctx?.returnPage||document.querySelector('.main > .page.active')?.id||'page-handover';ctx=null;
    const page=parentPage();document.body.classList.add('jenc-open');
    loadOptions().then(changed=>{if(changed&&ctx&&ctx.mode==='form')render();});
    document.querySelectorAll('.main > .page.active').forEach(el=>el.classList.remove('active'));
    page.classList.add('active');page.innerHTML='<div class="jenc-card">Loading encounter…</div>';window.scrollTo(0,0);closeModal();
    try{
      // A sign-in service that is slow or does not answer: the sign-in kept on this device is used. Never a press that does nothing.
      const user=typeof authUserQuick==='function'?await authUserQuick():(await SB.auth.getUser())?.data?.user;if(token!==request)return;
      if(!signedIn(user))throw new Error('Your sign-in could not be checked. Check the connection and press Encounter again; if it stays the same, sign out and sign in.');
      const [patientResult,episodeResult,encResult]=await Promise.all([
        fetchPatientById(pid),SB.from('clinical_records').select('*').eq('patient_id',pid).eq('kind','episode').order('record_date',{ascending:false}),
        fetchAllRows(()=>SB.from('encounters').select('*').eq('patient_id',String(pid)).order('created_at',{ascending:false}).order('id'))]);
      if(token!==request)return;
      const p=patientResult.data;if(patientResult.error||!p)throw new Error('Could not load this patient.');
      if(episodeResult.error||encResult.error)throw new Error(episodeResult.error?.message||encResult.error?.message);
      let episodes=episodeResult.data||[];const rows=encResult.rows||[];
      // On the handover but no admission record yet (an older entry): open one,
      // exactly as the patient record does, so the encounter has its episode.
      if(p.is_inpatient&&!episodes.some(e=>e.is_current&&!e.discharge_date)&&typeof createInpatientEpisodeFor==='function'){
        const made=await createInpatientEpisodeFor(pid,p.inpatient_since||TODAY);if(token!==request)return;
        if(made?.data)episodes=[made.data].concat(episodes);
      }
      try{if(window.EpisodeCodes)await EpisodeCodes.load(pid,{force:true});}catch(_){}
      if(token!==request)return;
      // A permit step kept beside its admission (by its reference only) reads under it.
      rows.forEach(r=>{if(r.episode_id||!r.episode_ref||!autoEntry(r))return;const e=episodes.find(x=>x.episode_ref===r.episode_ref);if(e)r.episode_id=String(e.id);});
      const openEpisode=episodes.find(e=>e.is_current&&!e.discharge_date);
      const ep=openEpisode||episodes.find(e=>rows.some(r=>String(r.episode_id)===String(e.id)));
      if(!ep)throw new Error('There are no saved encounters or open inpatient episodes. Open an inpatient visit from the patient record first.');
      ctx={patient:p,episode:ep,episodes,rows,who:{email:user.email,name:signedName({email:user.email})},returnScroll,returnPage,mode:'form',historyFilter:String(ep.id),compare:true,openSections:new Set()};
      const todays=openEpisode&&rows.find(r=>String(r.episode_id)===String(openEpisode.id)&&!autoEntry(r)&&String(r.encounter_date||'').slice(0,10)===TODAY);
      if(recordId&&rows.some(r=>String(r.id)===String(recordId))){
        // A version number may be passed to open a specific saved version (the
        // patient profile lists them newest-first); otherwise the latest opens.
        let idx=null;
        if(versionNumber!=null){const vs=versions(rows.find(r=>String(r.id)===String(recordId)));const i=vs.findIndex(v=>String(v.version)===String(versionNumber));if(i>=0)idx=i;}
        selectRecord(recordId,idx);
      }
      else if(todays){
        // Saved encounters open for reading. Starting a revision is a separate,
        // deliberate action; simply reopening the handover button changes nothing.
        selectRecord(todays.id);
        ctx.message='Today’s encounter '+encounterCode(todays,p,rows)+' is saved and opens read only. Choose Edit report as V'+(ctx.expectedVersion+1)+' to make changes.';render();
      }else if(openEpisode)newEncounter(true);else{ctx.mode='history';ctx.editable=false;ctx.historyFilter='all';render();}
      loadSiting(ctx);loadNotes(ctx);
      if(CF()&&typeof loadComplicationTypes==='function')Promise.resolve(loadComplicationTypes()).then(()=>{if(token===request&&ctx){drawComplications();refreshReport();}}).catch(()=>{});
    }catch(e){if(token!==request)return;page.innerHTML='<div class="jenc-card"><h2>Encounters</h2><p>'+esc(e.message)+'</p><button class="jenc-btn" data-action="back">Back to handover</button></div>';}
  }
  // The pre-operative siting joins Previous reviews when it arrives; only that panel is redrawn.
  function loadSiting(target){
    if(typeof fetchPatientSiting!=='function'||!target?.patient)return;
    Promise.resolve(fetchPatientSiting(target.patient.id,target.patient.id_card)).then(ss=>{
      if(ctx!==target||!ss)return;ctx.siting=ss;refreshPrevious();
    }).catch(()=>{});
  }
  function newEncounter(force=false){
    if(!ctx||(!force&&!canLeave()))return;
    const ep=ctx.episodes.find(e=>e.is_current&&!e.discharge_date);if(!ep)return error('This inpatient episode has closed. Open a saved encounter from History.');
    ctx.episode=ep;ctx.record=null;ctx.viewVersion=null;ctx.editable=true;ctx.mode='form';ctx.expectedVersion=0;ctx.comparison=null;ctx.comparisonReport=null;ctx.openSections=new Set();
    ctx.prevOpen=undefined;ctx.prevScroll=null;ctx.prevAll=false;ctx._last=undefined;
    ctx.draft=seed(ctx.patient,ep,TODAY);ctx.baseline=copy(ctx.draft);ctx.message='';render();
  }
  // An encounter can be edited (making V2, V3 …) only on the day it was recorded.
  function recordDay(rec){const d=String(rec?.encounter_date||'').slice(0,10);if(d)return d;try{return new Date(rec?.created_at).toLocaleDateString('en-CA',{timeZone:'Europe/Malta'});}catch(_){return '';}}
  const editableToday=rec=>!!rec&&recordDay(rec)===TODAY;
  function selectRecord(id,index=null,edit=false){
    if(!ctx||!canLeave())return;const rec=ctx.rows.find(r=>String(r.id)===String(id));if(!rec)return;
    if(edit&&(!editableToday(rec)||autoEntry(rec)))edit=false;
    const vs=versions(rec),v=index===null?vs.slice(-1)[0]:vs[index];if(!v)return;
    const ep=ctx.episodes.find(e=>String(e.id)===String(rec.episode_id));if(!ep)return error('The linked episode could not be loaded.');
    ctx.episode=ep;ctx.record=rec;ctx.viewVersion=v;ctx.expectedVersion=vs.slice(-1)[0].version;ctx.editable=edit;ctx.compare=edit;ctx.mode='form';ctx.openSections=new Set();ctx.message='';
    ctx.prevOpen=undefined;ctx.prevScroll=null;ctx.prevAll=false;ctx._last=undefined;
    ctx.draft=editableSnapshot(v.snapshot);if(!ctx.draft.stomas?.length){const legacy=seed(ctx.patient,ep,String(rec.encounter_date));ctx.draft={...legacy,notes:v.snapshot.notes||''};}
    // Every stoma is assessed on one screen, so an encounter always covers them all.
    ctx.draft.scope=list(ctx.draft.stomas).map(x=>x.uid);
    list(ctx.draft.stomas).forEach(x=>{if(!x.skin)x.skin={status:'',problems:[]};});
    if(ctx.draft.teaching_plan)normalizeTeaching(ctx.draft.teaching_plan);
    ctx.draft.referrals=list(ctx.draft.referrals).map(normReferral).filter(Boolean);
    // Correcting today's encounter starts from the patient's current referrals,
    // so one ticked Seen elsewhere since is not quietly undone on save.
    if(edit&&ctx.patient.support_referrals!=null)ctx.draft.referrals=patientReferrals(ctx.patient);
    // So does its rod: one marked as removed, or corrected, on the profile since is shown that way (the rule of seed).
    if(edit){const now=stomaSeed(ctx.patient,ep,recordDay(rec)),tied=ctx.patient.rod_stoma_uid;
      list(ctx.draft.stomas).forEach(x=>{const n=now.find(v=>v.uid===x.uid);if(n&&(!tied||tied===x.uid))x.rod={...x.rod,...n.rod};});}
    // 2027: so do its complications — one resolved or removed on the profile since stays that way.
    if(edit&&CF()){list(ctx.draft.stomas).forEach(x=>{x.complications=seedComplications(ownComplications(ctx.patient,x.uid,ctx.draft.stomas.length));});delete ctx.draft.complications_resolved;}
    const idx=vs.indexOf(v);
    ctx.compare=edit||idx>0;ctx.baseline=copy(ctx.draft);ctx.comparison=edit?copy(ctx.baseline):(idx>0?copy(vs[idx-1].snapshot):null);
    // A saved version is compared with the report as it was saved, not re-worded.
    ctx.comparisonReport=!edit&&idx>0?String(vs[idx-1].report||''):null;
    render();
  }
  function oldStoma(uid){return ctx?.comparison?.stomas?.find(s=>s.uid===uid);}
  // Puts a hint inside a field's own box, after its control.
  const withHint=(html,hint)=>hint?html.replace(/<\/div>$/,hint+'</div>'):html;
  function attrs(kind,field,extra=''){return 'data-kind="'+kind+'" data-field="'+field+'" '+extra;}
  function select(label,value,choices,kind,field,extra='',old){
    const ch=choices.map(c=>Array.isArray(c)?c:[c,c]);if(value&&!ch.some(c=>c[0]===value))ch.push([value,value]);
    const changed=ctx.compare&&ctx.comparison&&kind!=='history'&&!same(old??'',value);
    return '<div class="jenc-field"><label>'+esc(label)+'</label><select '+attrs(kind,field,extra)+(ctx.editable||kind==='history'?'':' disabled')+(changed?' class="jenc-changed"':'')+' aria-label="'+esc(label)+'"><option value="">— '+(['Colour / appearance','Peristomal skin'].includes(label)?'not recorded':'choose')+' —</option>'+ch.map(c=>{const val=c[0],txt=c[1];return '<option value="'+esc(val)+'"'+(val===value?' selected':'')+'>'+esc(txt)+'</option>';}).join('')+'</select>'+(changed?'<div class="jenc-previous">Previously: '+esc(old||'not recorded')+'</div>':'')+'</div>';
  }
  function multi(label,values,choices,kind,field,extra='',old=[],addField=''){
    values=list(values);const options=[...new Set(choices.concat(values))];
    const add=ctx.editable&&addField?'<button type="button" class="jenc-add-opt" data-action="add-option" data-option="'+esc(addField)+'" '+extra+'>＋ Add other…</button>':'';
    const text=values.length?values.map(v=>ctx.compare&&!old.includes(v)&&ctx.comparison?'<span class="jenc-change">'+esc(v)+'</span>':esc(v)).join(', '):'— not recorded —';
    return '<div class="jenc-field"><label>'+esc(label)+'</label><details class="jenc-multi"><summary>'+text+'</summary><div class="jenc-menu">'+options.map(v=>'<label><input type="checkbox" '+attrs(kind,field,extra)+' value="'+esc(v)+'"'+(values.includes(v)?' checked':'')+(ctx.editable?'':' disabled')+'>'+esc(v)+'</label>').join('')+add+'</div></details></div>';
  }
  function accordion(key,title,summary,body){return '<details class="jenc-accordion" data-section="'+esc(key)+'"'+(ctx.openSections.has(key)?' open':'')+'><summary>'+esc(title)+'<span class="jenc-summary">'+summary+'</span></summary><div class="jenc-body">'+body+'</div></details>';}
  // Two boxes: "Rod present" with the planned removal date, "Rod removed" with the day
  // it was removed (today at first). Ticking one takes the other off.
  const rodText=r=>r?.status==='In place'?'Present'+(r.due?' · removal '+r.due:''):r?.status==='Removed'?'Removed'+(r.removed?' '+r.removed:''):'Not present';
  // "Show changes": the rod's red mark follows its date without drawing the field again.
  function markRod(el,s){
    const box=el.closest('.jenc-rod');if(!box)return;
    const old=list(ctx.comparison?.stomas).find(x=>x.uid===s.uid)?.rod,changed=!!(ctx.compare&&ctx.comparison)&&!same(rodText(old),rodText(s.rod));
    box.classList.toggle('jenc-changed',changed);box.querySelector('.jenc-previous')?.remove();
    if(changed){const was=document.createElement('div');was.className='jenc-previous';was.textContent='Previously: '+rodText(old);box.append(was);}
  }
  // A year that starts with 0 was cut off while it was typed (before build 1122).
  const cutYear=d=>/^0/.test(String(d||''));
  function rodHTML(s,extra,old){
    const r=s.rod||{},on=r.status==='In place',out=r.status==='Removed',lock=ctx.editable?'':' disabled',made=formedOn(s.uid);
    const changed=ctx.compare&&ctx.comparison&&!same(rodText(old?.rod),rodText(r));
    const box=(field,ticked,text)=>'<label class="jenc-check jenc-rod-'+field+'"><input type="checkbox" '+attrs('rod',field,extra)+(ticked?' checked':'')+lock+'> '+text+'</label>';
    const day=(field,label,value,range)=>'<div class="jenc-field"><label>'+label+' *</label><input type="date" '+attrs('rod',field,extra)+' aria-label="'+label+'" value="'+esc(value||'')+'"'+range+lock+'></div>';
    return '<div class="jenc-rod'+(changed?' jenc-changed':'')+'"><div class="jenc-rod-boxes" role="group" aria-label="Rod">'+box('present',on,'Rod present')+box('out',out,'Rod removed')+'</div>'+
      (on?day('due','Planned removal date',r.due,''):out?day('removed','Rod removed on',r.removed,(made?' min="'+esc(made)+'"':'')+' max="'+esc(TODAY)+'"'):'')+
      (changed?'<div class="jenc-previous">Previously: '+esc(rodText(old?.rod))+'</div>':'')+'</div>';
  }
  const startStoma=uid=>list(ctx.baseline?.stomas).find(x=>x.uid===uid);
  // Was a rod on record before this encounter? While today's encounter is corrected, an earlier one says so.
  const hasRod=x=>['In place','Removed'].includes(x?.rod?.status);
  const rodKnown=uid=>ctx.record?earlierOf(ctx.record).some(r=>list(assessment(r).snapshot?.stomas).some(x=>x.uid===uid&&hasRod(x))):hasRod(startStoma(uid));
  // This review speaks of the rod once it is answered or corrected here; put back as it was, it is as before.
  function rodAnswered(st){const was=startStoma(st.uid);if(was&&same(st.rod,was.rod)){if('rod_asked' in was)st.rod_asked=was.rod_asked;else delete st.rod_asked;}else st.rod_asked=true;}
  const skinValues=k=>k?.status==='Healthy'?[HEALTHY_SKIN]:k?.status==='Not assessed'?[SKIN_NOT_ASSESSED]:list(k?.problems);
  // Offered on every stoma; a hint points to it when the appliance is two-piece,
  // where the flange is often left in situ and the skin cannot be seen.
  const skinChoices=()=>options('skin').concat(SKIN_NOT_ASSESSED);
  function skinHTML(s,extra,old){
    const hint=(s.system==='two'&&!isFistulaCol(s))?'<p class="jenc-skin-hint">Two-piece system — if the flange was left in situ (not due), tick <b>Not assessed — flange in situ</b>.</p>':'';
    return '<div class="jenc-fields jenc-skin">'+withHint(multi(isFistulaCol(s)?'Skin around the fistula':'Peristomal skin',skinValues(s.skin),skinChoices(),'skin','pick',extra,skinValues(old?.skin),'skin'),lastTimeHTML(s.uid,'skin'))+hint+'</div>';
  }
  // "Healthy skin" and "Not assessed — flange in situ" each stand alone; ticking
  // one clears the others, and ticking any finding clears both.
  function applySkin(st,values,value,checked){
    const standalone=[HEALTHY_SKIN,SKIN_NOT_ASSESSED];
    let v=checked&&standalone.includes(value)?[value]:list(values).filter(x=>!standalone.includes(x));
    st.skin=v.includes(HEALTHY_SKIN)?{status:'Healthy',problems:[]}
      :v.includes(SKIN_NOT_ASSESSED)?{status:'Not assessed',problems:[]}
      :{status:v.length?'Not healthy':'',problems:v};
    linkSkin(st);
  }
  function colourSelect(s,extra,old){
    const html=select('Colour / appearance',s.colour,options('colour'),'stoma','colour',extra,old?.colour);
    return ctx.editable?html.replace('</select>','<option value="__add__">＋ Add other…</option></select>'):html;
  }
  // Skin problems are complications too: each one ticked joins the stoma's
  // complications; "Healthy" resolves the skin complications already on record.
  function linkSkin(st){
    const base=list(ctx.baseline.stomas.find(x=>x.uid===st.uid)?.complications),k=st.skin||{status:'',problems:[]};
    const want=k.status==='Not healthy'?list(k.problems):[],wanted=t=>want.some(w=>w.toLowerCase()===String(t||'').trim().toLowerCase());
    st.complications=list(st.complications).filter(c=>!isSkinProblem(c.text)||wanted(c.text)||base.some(b=>b.id===c.id));
    st.complications.forEach(c=>{const b=base.find(x=>x.id===c.id);if(!b||!isSkinProblem(c.text))return;
      c.status=wanted(c.text)?'open':k.status==='Healthy'?'resolved':b.status;});
    want.forEach(w=>{if(!st.complications.some(c=>String(c.text||'').trim().toLowerCase()===w.toLowerCase()))st.complications.push({id:crypto.randomUUID(),text:w,status:'open'});});
  }
  // The appliance setup reads as it stands, with no dropdowns. "Keep same
  // appliance" leaves it as recorded; "Modify appliance" opens the same picker
  // pages as an appointment, and what is picked comes back into this encounter.
  const setupKey=x=>[list(x?.appliances),list(x?.accessories),x?.flange_due||''];
  function applianceHTML(s,extra,old){
    const base=ctx.baseline?.stomas?.find(x=>x.uid===s.uid)||{},changed=!same(setupKey(s),setupKey(base)),had=list(base.appliances).length>0;
    // Red marks what differs from the setup on record (or, on a saved version, from the one before).
    const ref=!ctx.compare?null:ctx.editable?base:ctx.comparison?(old||{}):null;
    // Whole items are marked, so an appliance name is never split by the highlight.
    const row=(label,now,was,empty)=>{const items=list(now).map(v=>ref&&!list(was).includes(v)?'<span class="jenc-change">'+esc(v)+'</span>':esc(v));
      return '<div class="jenc-setup-row"><span class="jenc-setup-label">'+esc(label)+'</span><span>'+(items.join(', ')||esc(empty))+'</span></div>';};
    const moved=ref&&!same(setupKey(s),setupKey(ref));
    let html='<div class="jenc-setup'+(moved?' jenc-setup-changed':'')+'">'+row('Appliance',s.appliances,ref?.appliances,'No appliance recorded')+row('Accessories',s.accessories,ref?.accessories,'None recorded');
    if(s.flange_due||ref?.flange_due)html+=row('Flange due',[s.flange_due].filter(Boolean),[ref?.flange_due].filter(Boolean),'Not set');
    if(moved)html+='<div class="jenc-previous">Previously: '+esc([list(ref.appliances).join(', ')||'No appliance recorded',list(ref.accessories).join(', '),ref.flange_due?'flange due '+ref.flange_due:''].filter(Boolean).join(' · '))+'</div>';
    html+='<div class="jenc-meta">'+(!ctx.editable?'Saved setup':changed?'Changed in this encounter'+(had?' — Keep same appliance puts it back':''):had?'Same appliance as before — no change':'No appliance set yet')+'</div>';
    // Keep same is offered only when there is an appliance on record to keep.
    if(ctx.editable){
      html+='<div class="jenc-setup-actions">'+(had?'<button type="button" class="jenc-btn jenc-keep'+(changed?'':' is-kept')+'" data-action="keep-appliance" '+extra+' aria-pressed="'+(!changed)+'">'+(changed?'↺ ':'✓ ')+'Keep same appliance</button>':'')+
        '<button type="button" class="jenc-btn" data-action="modify-appliance" '+extra+'>✏️ '+(had?'Modify appliance':'Set appliance')+'</button></div>';
    }
    return html+'</div>';
  }
  function modifyAppliance(st){
    if(typeof openEncounterApplianceWizard!=='function')return error('The appliance picker is not available. Reload the page and try again.');
    const target=ctx,uid=st.uid;
    openEncounterApplianceWizard({patient:ctx.patient,uid,type:st.type,short:st.short,code:st.number,
      current:{appliances:copy(list(st.appliances)),accessories:copy(list(st.accessories)),flange_due:st.flange_due||''},
      onDone:picked=>{
        if(ctx!==target||!ctx.editable)return;const s=ctx.draft.stomas.find(x=>x.uid===uid);if(!s)return;
        const ap=list(picked?.appliances).slice(),f=setupFields(ap);
        Object.assign(s,{appliances:ap,accessories:list(picked?.accessories).slice(),flange_due:picked?.flange_due||'',system:picked?.system||f.system,baseplate:f.baseplate,pouch:f.pouch});
        render();
      }});
  }
  /* 2027: a complication word in the written report asks "is this a complication?" under the report
     (assets/complication-flow.js). Yes joins that stoma's complications of this encounter, so the report, the summary
     and the saved version show it, and the patient's profile gets it when the encounter is saved. The current version
     keeps the list with its own choices under each stoma. */
  const CF=()=>{const f=window.ComplicationFlow;return f&&f.asks()?f:null;};
  const sameWord=(a,b)=>String(a||'').trim().toLowerCase()===String(b||'').trim().toLowerCase();
  const stomaRefs=p=>patientStomaList(p).map(s=>({uid:s.uid,slot:s.slot,number:s.number}));
  const baseComplications=uid=>list(list(ctx.baseline?.stomas).find(b=>b.uid===uid)?.complications);
  // Open on the profile with no stoma recorded, for a patient who has more than one.
  const looseOnes=()=>ctx.draft.stomas.length>1?parseComplications(ctx.patient).filter(c=>c.status!=='resolved'&&CF().loose(c)):[];
  // This encounter's complications: new ones, those on the profile, and those of them resolved now.
  function complicationsHere(){
    const all=parseComplications(ctx.patient),since=id=>{const c=all.find(x=>String(x.id)===String(id));return c?CF().noted(c).date:'';};
    const here={yes:[],open:[],resolved:list(ctx.draft.complications_resolved).map(String)},used=new Set();
    ctx.draft.stomas.forEach(s=>{
      const ticked=s.skin?.status==='Not healthy'?list(s.skin.problems):[];
      list(s.complications).filter(c=>c.text).forEach(c=>{
        const was=baseComplications(s.uid).find(b=>b.id===c.id);
        if(!was||was.status==='resolved'){
          if(c.status!=='resolved'){used.add(String(c.id));here.yes.push({text:c.text,uid:s.uid,why:ticked.some(t=>sameWord(t,c.text))?'ticked under Peristomal skin':''});}
          return;
        }
        here.open.push({id:String(c.id),text:c.text,uid:s.uid,date:since(c.id)});if(c.status==='resolved')here.resolved.push(String(c.id));
      });
    });
    looseOnes().filter(c=>!used.has(String(c.id))).forEach(c=>here.open.push({id:String(c.id),text:c.text,uid:'',date:CF().noted(c).date}));
    return here;
  }
  function drawComplications(){
    const page=document.getElementById('page-jason-encounters');if(!CF()||!page||!ctx?.editable||ctx.mode!=='form')return;
    const here=complicationsHere(),stomas=ctx.draft.stomas.map(s=>({uid:s.uid,label:stomaName(s,ctx.draft.stomas)}));
    const common={later:'when you save the encounter',act:answerComplication},of=(uid,more)=>({...common,words:[],everyOpen:true,open:here.open.filter(c=>c.uid===uid),a:{yes:here.yes.filter(y=>y.uid===uid),no:[],resolved:here.resolved},...more});
    page.querySelectorAll('.jenc-cf[data-uid]').forEach(place=>CF().draw(place,of(place.dataset.uid,{stomas:stomas.filter(s=>s.uid===place.dataset.uid)})));
    const loose=page.querySelector('.jenc-cf-loose');if(loose)CF().draw(loose,of('',{stomas}));
    const names=window.VisitStomaReview?.terms?VisitStomaReview.terms():[],text=[ctx.draft.notes,...ctx.draft.stomas.map(s=>s.notes)].filter(Boolean).join('\n');
    const under=page.querySelector('#jenc-cf-report');
    if(under)CF().draw(under,{...common,words:CF().words(text,names),mentioned:CF().mentioned(text,names),stomas,open:here.open,inText:true,a:{yes:here.yes,no:list(ctx.draft.complications_no),resolved:here.resolved}});
  }
  function answerComplication(kind,x){
    if(!ctx?.editable||ctx.saving)return;
    const d=ctx.draft,st=d.stomas.find(s=>s.uid===x.uid),keep=(key,values)=>{if(values.length)d[key]=values;else delete d[key];};
    const no=list(d.complications_no).filter(n=>!sameWord(n,x.text)),gone=list(d.complications_resolved).filter(id=>id!==x.id);
    if(kind==='yes'&&st){
      // One that was resolved before is opened again; one without a stoma on the profile is this stoma's from now on.
      const old=list(st.complications).filter(c=>sameWord(c.text,x.text)).pop(),free=looseOnes().find(c=>sameWord(c.text,x.text)&&!d.stomas.some(s=>list(s.complications).some(v=>v.id===c.id)));
      if(old)old.status='open';else st.complications=list(st.complications).concat({id:free?free.id:crypto.randomUUID(),text:x.text,status:'open'});
      keep('complications_no',no);
    }
    if(kind==='undo-yes'&&st){
      const base=baseComplications(st.uid);
      st.complications=list(st.complications).filter(c=>!sameWord(c.text,x.text)||base.some(b=>b.id===c.id));
      st.complications.forEach(c=>{const b=sameWord(c.text,x.text)&&base.find(v=>v.id===c.id);if(b)c.status=b.status;});
    }
    if(kind==='resolve'||kind==='undo-resolve'){
      const c=d.stomas.flatMap(s=>list(s.complications)).find(v=>String(v.id)===x.id);
      if(c)c.status=kind==='resolve'?'resolved':'open';else keep('complications_resolved',kind==='resolve'?gone.concat(x.id):gone);
    }
    if(kind==='no')keep('complications_no',no.concat(x.text));
    if(kind==='change')keep('complications_no',[]);
    drawComplications();refreshReport();
  }
  /* What this encounter changes on the patient's list. It is saved right after the encounter, by the rules every page
     shares, on the list as it is then: what a colleague changed meanwhile is kept and never stops the encounter.
     `list` is how it will read, for a correction made straight away. null when nothing changes. */
  function complicationChange(){
    const change={add:[],resolve:list(ctx.draft.complications_resolved).slice(),reopen:[]};
    ctx.draft.stomas.forEach(s=>list(s.complications).filter(c=>c.text).forEach(c=>{
      const was=baseComplications(s.uid).find(b=>b.id===c.id);
      if(!was){if(c.status!=='resolved')change.add.push({text:c.text,uid:s.uid,id:c.id});}
      else if(was.status!==c.status)(c.status==='resolved'?change.resolve:change.reopen).push(c.id);
    }));
    const next=CF().apply(parseComplications(ctx.patient),change,{date:TODAY,by:ctx.who.name,source:'Encounter',stomas:stomaRefs(ctx.patient)});
    return next.changed?{change,list:next.list}:null;
  }
  function stomaHTML(s){
    const extra='data-uid="'+esc(s.uid)+'"',old=oldStoma(s.uid);
    let compBody=list(s.complications).map((c,i)=>{
      const o=old?.complications?.find(v=>v.id===c.id),ref=extra+' data-index="'+i+'"';
      const choices=complicationCatalogue.filter(v=>v.active!==false&&(v.scope==='all'||v.scope===complicationScopeForStoma(s.type))).map(v=>v.name);
      return '<div class="jenc-comp">'+select('Complication',c.text,choices,'comp','text',ref,o?.text)+select('Status',c.status,[['open','Active'],['resolved','Resolved']],'comp','status',ref,o?.status)+(ctx.editable?'<button class="jenc-remove" data-action="remove-comp" '+extra+' data-index="'+i+'" aria-label="Remove this complication from the encounter">×</button>':'')+'</div>';
    }).join('');
    if(ctx.editable)compBody+='<button class="jenc-btn" data-action="add-comp" '+extra+'>+ Add complication</button>';
    const careSummary=x=>list(x?.complications).filter(c=>c.text).map(c=>c.text+' · '+(c.status==='resolved'?'resolved':'active')).join('\n')||'No complication recorded';
    const compSummary=ctx.compare&&ctx.comparison?diffHTML(careSummary(old),careSummary(s),true):esc(careSummary(s));
    return {
      review:'<div class="jenc-fields">'+(isFistulaCol(s)?'':withHint(colourSelect(s,extra,old),lastTimeHTML(s.uid,'colour')))+withHint(multi(isFistulaCol(s)?'Output':'Function / output',s.output,options('output'),'stoma','output',extra,old?.output||[],'output'),lastTimeHTML(s.uid,'output'))+'</div>'+
        skinHTML(s,extra,old)+(rodShown(s)?withHint(rodHTML(s,extra,old),lastTimeHTML(s.uid,'rod')):'')+(CF()?'<div class="jenc-field jenc-cf-field"><label>Complications</label><div class="jenc-cf" data-uid="'+esc(s.uid)+'"></div><p class="jenc-cf-none">None. Write it in the report below and answer the question.</p></div>'
          :accordion('complications:'+s.uid,'Complications',compSummary,compBody)),
      appliances:applianceHTML(s,extra,old)
    };
  }
  // ── Teaching plan & Discharge preparation (Mater Dei stoma care forms) ──
  // Both ride inside the encounter snapshot, so each saved version is signed
  // automatically with the nurse's name. The teaching plan carries forward from
  // the previous encounter. Each skill moves Not yet → Shown (the nurse showed
  // it) → With help → Independent (done alone, watched by the nurse), or N/A (not
  // needed, e.g. emptying a closed bag); every step keeps its date and nurse, so
  // the plan shows how teaching progressed. "Has seen the stoma and first change"
  // is one event: Not yet or Seen. An older plan's ticks read as Independent/Seen.
  const TEACHING_ITEMS=['Patient has seen stoma and first flange and bag change','Able to assemble items needed','Able to remove old bag','Able to remove flange','Able to clean stoma','Able to empty bag (applicable for drainable pouches)','Able to apply new bag with flange','Able to apply flange','Able to dispose of waste'];
  const TEACH_LEVELS=['','Shown','With help','Independent','N/A'],SEEN_LEVELS=['','Seen'];
  const isSeenItem=key=>/^patient has seen/i.test(String(key||''));
  function levelLabel(l){return l==='N/A'?'Not applicable':l||'Not yet';}
  const levelClass=l=>({'':'none','Shown':'shown','With help':'help','Independent':'independent','N/A':'na','Seen':'independent'})[l||'']||'none';
  function teachLevel(it){if(it&&typeof it.level==='string')return it.level;return it&&it.done?(isSeenItem(it.key)?'Seen':'Independent'):'';}
  function teachSteps(it){const s=list(it&&it.steps).filter(x=>x&&typeof x.level==='string').map(x=>({level:x.level,date:String(x.date||''),by:String(x.by||'')}));if(s.length||Array.isArray(it?.steps))return s;const l=teachLevel(it);return l?[{level:l,date:String(it.date||''),by:String(it.by||'')}]:[];}
  function newTeachingPlan(){return {note:'',learner:'',learner_relation:'',items:TEACHING_ITEMS.map(key=>({key,level:'',steps:[],done:false,date:'',by:''})),by:'',updated:''};}
  function newDischargePlan(){return {appliance_dispensing:'',schedule_v:'',home_supply:'',info_literature:'',community_nurse:'',stoma_clinic_followup:'',comments:'',by:'',updated:''};}
  // Every item in its current form; "done", "date" and "by" stay filled for older readers.
  function teachingItems(tp){const prev=list(tp&&tp.items);return TEACHING_ITEMS.map(key=>{const o=prev.find(x=>x&&x.key===key)||{key},level=teachLevel(o),steps=teachSteps(o),last=steps[steps.length-1]||{};
    return {key,level,steps,done:level==='Independent'||level==='Seen',date:last.date||(level?String(o.date||''):''),by:last.by||(level?String(o.by||''):'')};});}
  function normalizeTeaching(tp){if(!tp)return tp;tp.items=teachingItems(tp);['note','learner','learner_relation'].forEach(k=>{if(typeof tp[k]!=='string')tp[k]='';});return tp;}
  function teachingProgress(items){
    const all=list(items),skills=all.filter(i=>!isSeenItem(i.key)&&teachLevel(i)!=='N/A'),n=l=>skills.filter(i=>teachLevel(i)===l).length;
    return {total:skills.length,independent:n('Independent'),help:n('With help'),shown:n('Shown'),notyet:n(''),na:all.filter(i=>teachLevel(i)==='N/A').length};
  }
  function progressText(pr){return pr.independent+' of '+pr.total+' skills independent'+(pr.help?' · '+pr.help+' with help':'')+(pr.shown?' · '+pr.shown+' shown':'')+(pr.notyet?' · '+pr.notyet+' not yet':'')+(pr.na?' · '+pr.na+' not applicable':'');}
  // "Shown Mon 21 Dec (POD 1) · nurse → With help Tue 22 Dec (POD 2) · nurse"
  function stepsText(steps,ops){return list(steps).map(st=>{const pod=st.date?podOn(st.date,ops):null;return levelLabel(st.level)+(st.date?' '+dayLabel(st.date)+(pod!=null?' (POD '+pod+')':''):'')+(st.by?' · '+st.by:'');}).join(' → ');}
  // A step taken in this encounter is replaced if changed again, never stacked;
  // the steps saved before it are kept as they were.
  function setTeachLevel(it,level){
    const base=teachingItems(ctx.baseline?.teaching_plan).find(x=>x.key===it.key)||{level:'',steps:[]};
    const steps=copy(list(base.steps));
    if(level!==base.level)steps.push({level,date:TODAY,by:ctx.who.name});
    const last=steps[steps.length-1]||{};
    Object.assign(it,{level,steps,done:level==='Independent'||level==='Seen',date:level?last.date||'':'',by:level?last.by||'':''});
  }
  const LEARNERS=[['','— choose —'],['Patient','The patient'],['Relative or carer','A relative or carer'],['Patient and relative or carer','The patient and a relative or carer']];
  const learnerText=tp=>tp&&tp.learner?(LEARNERS.find(x=>x[0]===tp.learner)||[,tp.learner])[1]+(/relative/i.test(tp.learner)&&String(tp.learner_relation||'').trim()?' ('+String(tp.learner_relation).trim()+')':''):'';
  function teachingPlanSectionHTML(tp){
    normalizeTeaching(tp);const ed=ctx.editable,dis=ed?'':' disabled',ops=operationsOf(ctx.patient);
    const head='<div class="jenc-teach-head"><div class="jenc-field"><label for="jenc-learner">Who is learning</label><select id="jenc-learner" data-kind="teach" data-field="learner"'+dis+'>'+LEARNERS.map(([v,l])=>'<option value="'+esc(v)+'"'+(tp.learner===v?' selected':'')+'>'+esc(l)+'</option>').join('')+'</select></div>'+
      (/relative/i.test(tp.learner)?'<div class="jenc-field"><label for="jenc-learner-rel">Relative or carer</label><input id="jenc-learner-rel" type="text" data-kind="teach" data-field="learner_relation" value="'+esc(tp.learner_relation)+'" placeholder="Relationship, e.g. daughter"'+dis+'></div>':'')+
      '<div class="jenc-field jenc-field-wide"><label>Teaching note (e.g. “Done with wife”)</label><input type="text" data-kind="teach" data-field="note" value="'+esc(tp.note||'')+'"'+dis+' placeholder="Who it was done with, progress…"></div></div>';
    const pr=teachingProgress(tp.items),pct=pr.total?Math.round(100*pr.independent/pr.total):0;
    const progress='<div class="jenc-teach-progress"><div class="jenc-teach-bar" aria-hidden="true"><span style="width:'+pct+'%"></span></div><strong>'+esc(progressText(pr))+'</strong></div>';
    const legend='<p class="jenc-teach-legend"><b>Shown</b> the nurse showed it · <b>With help</b> done with help or prompting · <b>Independent</b> done alone, watched by the nurse · <b>N/A</b> not needed (e.g. emptying, for a closed bag)</p>';
    const rows=tp.items.map((it,i)=>{
      const pills=(isSeenItem(it.key)?SEEN_LEVELS:TEACH_LEVELS).map(l=>'<label class="jenc-level jenc-level-'+levelClass(l)+(it.level===l?' is-on':'')+'"><input type="radio" name="jenc-teach-'+i+'" data-kind="teach-level" data-index="'+i+'" value="'+esc(l)+'"'+(it.level===l?' checked':'')+dis+'><span>'+esc(l||'Not yet')+'</span></label>').join('');
      return '<div class="jenc-teach-item jenc-level-row-'+levelClass(it.level)+'"><div class="jenc-teach-skill">'+esc(it.key)+'</div><div class="jenc-teach-levels" role="radiogroup" aria-label="'+esc(it.key)+'">'+pills+'</div>'+(it.steps.length?'<div class="jenc-teach-path">'+esc(stepsText(it.steps,ops))+'</div>':'')+'</div>';
    }).join('');
    const sign='<div class="jenc-signature">'+(ed?'Each step is signed automatically with the date · editing as '+esc(ctx.who.name):(tp.by?'Last updated by: '+esc(tp.by)+(tp.updated?' · '+esc(showDay(tp.updated)):''):'Signed automatically'))+'</div>';
    return '<div class="jenc-teach">'+head+progress+legend+'<div class="jenc-teach-list">'+rows+'</div>'+sign+'</div>';
  }
  function dischargePlanSectionHTML(dp){
    const ed=ctx.editable;
    const yn=(label,field)=>'<div class="jenc-field"><label>'+esc(label)+'</label><select data-kind="discharge" data-field="'+field+'"'+(ed?'':' disabled')+'><option value="">—</option><option value="Yes"'+(dp[field]==='Yes'?' selected':'')+'>Yes</option><option value="No"'+(dp[field]==='No'?' selected':'')+'>No</option></select></div>';
    const comm='<div class="jenc-field"><label>Referral for community nurse</label><select data-kind="discharge" data-field="community_nurse"'+(ed?'':' disabled')+'>'+['','Daily','BD','No'].map(v=>'<option value="'+esc(v)+'"'+(dp.community_nurse===v?' selected':'')+'>'+(v||'—')+'</option>').join('')+'</select></div>';
    const comments='<div class="jenc-field jenc-field-wide"><label>Additional comments or unmet outcomes</label><textarea rows="3" data-kind="discharge" data-field="comments"'+(ed?'':' readonly')+' placeholder="Anything not yet met, or notes for discharge…">'+esc(dp.comments||'')+'</textarea></div>';
    const sign='<div class="jenc-signature">'+(ed?'Signed automatically · editing as '+esc(ctx.who.name):(dp.by?'Signed by: '+esc(dp.by)+(dp.updated?' · '+esc(showDay(dp.updated)):''):'Signed automatically'))+'</div>';
    return '<div class="jenc-discharge"><div class="jenc-discharge-grid">'+yn('Discussed appliance dispensing procedure','appliance_dispensing')+yn('Schedule V application & prescriptions for home supply given','schedule_v')+yn('Home supply brought','home_supply')+yn('Patient information / literature & clinic contacts given','info_literature')+comm+yn('To be followed up in Stoma Clinic','stoma_clinic_followup')+'</div>'+comments+sign+'</div>';
  }
  // Read-only versions for the saved document and the encounter summary.
  function teachingDocHTML(tp,ops){
    if(!tp)return '';
    const items=teachingItems(tp),pr=teachingProgress(items);ops=ops||(ctx?operationsOf(ctx.patient):[]);const who=learnerText(tp);
    return '<section class="jenc-document-support"><h4>Teaching plan</h4>'+(who?'<p><strong>Learning:</strong> '+esc(who)+'</p>':'')+(tp.note?'<p><em>'+esc(tp.note)+'</em></p>':'')+'<p class="jenc-teach-progress-doc"><strong>'+esc(progressText(pr))+'</strong></p><ul class="jenc-doc-teach">'+items.map(it=>'<li><span class="jenc-level-badge jenc-level-'+levelClass(it.level)+'">'+esc(levelLabel(it.level))+'</span> '+esc(it.key)+(it.steps.length?' <span class="jenc-meta">('+esc(stepsText(it.steps,ops))+')</span>':'')+'</li>').join('')+'</ul>'+(tp.by?'<p class="jenc-meta">Last updated by '+esc(tp.by)+(tp.updated?' · '+esc(showDay(tp.updated)):'')+'</p>':'')+'</section>';
  }
  function dischargeDocHTML(dp){
    if(!dp)return '';
    const f=(label,value)=>'<div class="jenc-document-field"><dt>'+esc(label)+'</dt><dd><strong>'+esc(String(value||'').trim()||'—')+'</strong></dd></div>';
    return '<section class="jenc-document-support"><h4>Discharge preparation</h4><dl>'+f('Discussed appliance dispensing',dp.appliance_dispensing)+f('Schedule V / home supply prescriptions given',dp.schedule_v)+f('Home supply brought',dp.home_supply)+f('Information / literature & contacts given',dp.info_literature)+f('Referral for community nurse',dp.community_nurse)+f('To be followed up in Stoma Clinic',dp.stoma_clinic_followup)+'</dl>'+(dp.comments?'<p>'+esc(dp.comments)+'</p>':'')+(dp.by?'<p class="jenc-meta">Signed by '+esc(dp.by)+(dp.updated?' · '+esc(showDay(dp.updated)):'')+'</p>':'')+'</section>';
  }
  // ── The admission page (index.html careEpisodePageHTML): one admission's own
  //    record, day by day from the siting and the operation to discharge, and
  //    what it led to. Printed as a Summary or as the Full record. ──
  const dayLabelFull=d=>{const x=isoDay(d);if(!x)return '';const v=new Date(x+'T12:00:00Z');return WEEKDAYS[v.getUTCDay()]+' '+v.getUTCDate()+' '+MONTHS[v.getUTCMonth()]+' '+x.slice(0,4);};
  function admission(p,ep,encounters,extra={}){
    p=p||{};ep=ep||{};
    const start=isoDay(ep.record_date),end=isoDay(ep.discharge_date)||TODAY,ops=operationsOf(p);
    const items=journey({patient:p,episodes:[ep],rows:encounters,siting:extra.siting,episodeId:ep.id,cutoff:addDays(TODAY,1),notes:extra.notes});
    const reviews=items.filter(i=>i.kind==='review'),snaps=reviews.map(i=>i.ver?.snapshot).filter(s=>s&&list(s.stomas).length);
    const latestWith=key=>[...snaps].reverse().find(s=>s[key])||null;
    const opsIn=items.filter(i=>i.kind==='operation'),sitings=items.filter(i=>i.kind==='siting');
    const nurses=[...new Set(reviews.map(i=>i.ver?.author_name||i.row.created_by_name||i.ver?.author_email||'').filter(Boolean))];
    const fact=(k,v)=>v?'<div class="jenc-adm-fact"><dt>'+esc(k)+'</dt><dd>'+v+'</dd></div>':'';
    const los=start?daysBetween(start,end):null;
    const facts='<dl class="jenc-adm-facts">'+fact('Admitted',esc(dayLabelFull(start)||'Not recorded'))+fact('Ward / bed',esc(extra.ward||''))+
      fact(ep.discharge_date?'Discharged':'Status',esc(ep.discharge_date?dayLabelFull(ep.discharge_date):'Still in hospital'))+
      fact(ep.discharge_date?'Length of stay':'In hospital',los==null||los<0?'':esc(los+' day'+(los===1?'':'s')+(ep.discharge_date?'':' so far')))+
      fact(opsIn.length>1?'Operations':'Operation',opsIn.map(i=>esc(dayLabelFull(i.date))+' — '+esc([i.op.formed.length?i.op.formed.join(', ')+' formed':'',i.op.closed.length?i.op.closed.join(', ')+' closed':''].filter(Boolean).join('; ')||'operation')).join('<br>'))+
      fact('Pre-operative siting',sitings.map(i=>esc(dayLabelFull(i.date))+(i.siting?.consultant?' · '+esc(i.siting.consultant):'')).join('<br>'))+
      fact('Reviews',reviews.length?esc(reviews.length+' · '+nurses.join(', ')):'')+'</dl>';
    // Complications during the admission: noted in it, or still open when it began.
    let comps=[],tl=[];
    try{comps=typeof parseComplications==='function'?list(parseComplications(p)):[];}catch(_){comps=[];}
    try{tl=typeof stomaTimeline==='function'?list(stomaTimeline(p)):[];}catch(_){tl=[];}
    const stomaOf=c=>{const s=tl.find(x=>x.uid===c.stoma_uid);return s?titleCase(String(s.typeLabel||s.type||'')):'';};
    const during=comps.filter(c=>{const d=isoDay(c.date),r=isoDay(c.resolved_date);return d&&d<=end&&(d>=start||c.status!=='resolved'||(r&&r>=start));})
      .sort((a,b)=>String(a.date).localeCompare(String(b.date)));
    const compHTML=during.length?'<ul class="jenc-adm-list">'+during.map(c=>{const pod=podOn(c.date,ops);
      return '<li><strong>'+esc(c.text||'Complication')+'</strong>'+(stomaOf(c)?' · '+esc(stomaOf(c)):'')+' · noted '+esc(dayLabel(c.date))+(pod!=null?' (POD '+pod+')':'')+' · '+(c.status==='resolved'?'resolved'+(c.resolved_date?' '+esc(dayLabel(c.resolved_date)):''):'<span class="jenc-adm-active">active</span>')+'</li>';}).join('')+'</ul>':'<p class="jenc-meta">No complication recorded during this admission.</p>';
    // The rod, as the reviews of this admission recorded it (or the record, if corrected there).
    let rodIn=null,rodOut=null;
    snaps.forEach(s=>list(s.stomas).forEach(x=>{if(x.rod_asked===false)return;
      if(x.rod?.status==='In place'){rodIn={due:x.rod.due,name:stomaName(x,s.stomas)};if(rodOut?.uid===x.uid)rodOut=null;}
      if(x.rod?.status==='Removed'&&x.rod.removed)rodOut={date:x.rod.removed,uid:x.uid,name:stomaName(x,s.stomas)};}));
    const recRemoved=isoDay(p.rod_removed_date),sameRod=!rodOut||String(p.rod_stoma_uid||'')===String(rodOut.uid);
    if(recRemoved&&recRemoved>=start&&sameRod&&(rodIn||rodOut))rodOut={...rodOut,date:recRemoved};
    else if(rodOut&&sameRod&&isoDay(p.rod_removal_date)&&!recRemoved)rodOut=null;
    const rodPod=rodOut?podOn(rodOut.date,ops):null;
    const rodHTML=rodIn||rodOut?'<ul class="jenc-adm-list">'+(rodIn?'<li>In place'+(rodIn.name?' ('+esc(rodIn.name)+')':'')+(rodIn.due?' · planned removal '+esc(dayLabel(rodIn.due)):'')+'</li>':'')+
      (rodOut?'<li>Removed '+esc(dayLabel(rodOut.date))+(rodPod!=null?' (POD '+rodPod+')':'')+'</li>':ep.discharge_date?'':'<li>Not yet removed</li>')+'</ul>':'';
    const lastSnap=snaps[snaps.length-1]||null;
    const refs=list(lastSnap?.referrals).map(normReferral).filter(Boolean).filter(r=>{const a=isoDay(r.referred_on),b=isoDay(r.seen_on);return isPalliative(r)||(a&&a>=start&&a<=end)||(r.seen&&b&&b>=start&&b<=end);});
    const tp=latestWith('teaching_plan')?.teaching_plan||null,dp=latestWith('discharge_plan')?.discharge_plan||null;
    return {items,reviews,facts,compHTML,rodHTML,refs,tp,dp,ops,lastSnap,
      applianceHTML:episodeApplianceHistoryHTML(ep,list(lastSnap?.stomas))};
  }
  // The page's own sections, under the day-by-day record.
  function admissionHTML(p,ep,encounters,extra={}){
    const a=admission(p,ep,encounters,extra),api=EN(),known=!!api&&Array.isArray(extra.notes);
    const buttons=known?{pid:p?.id,name:nameOf(p),min:isoDay(ep?.record_date),add:true,error:true,explain:true}:null;
    const sec=(key,title,body,open=true)=>body?'<details class="pd-section jenc-adm-sec" data-adm="'+key+'"'+(open?' open':'')+'><summary>'+esc(title)+'</summary><section>'+body+'</section></details>':'';
    const tl=a.items.length?'<div class="jenc-tl jenc-adm-tl">'+(a.reviews.length>3?'<button type="button" class="psm-btn jenc-adm-jump" onclick="this.parentNode.querySelector(\'.jenc-tl-review.is-latest\')?.scrollIntoView({behavior:\'smooth\',block:\'center\'})">↓ Latest review</button>':'')+
      journeyListHTML(a.items,{openButtons:true,patientId:p?.id,tagLatest:true,notes:buttons})+(extra.notesFailed?'<p class="jenc-meta" role="status">'+NOTES_FAILED+'</p>':'')+
      (known?'<div class="enote-admission">'+api.addButton({pid:p?.id,ep:ep?.id,name:nameOf(p),label:'this admission',min:isoDay(ep?.record_date)},'＋ Addendum to this admission')+'<span class="jenc-meta">For something learnt that belongs to no single review'+(ep?.discharge_date?', also after the discharge':'')+'.</span></div>':'')+'</div>':'';
    return {facts:a.facts,timeline:tl,count:a.reviews.length,
      sections:sec('complications','Complications during this admission',a.compHTML)+sec('rod','Rod',a.rodHTML)+
        sec('teaching','Teaching progress',a.tp?teachingDocHTML(a.tp,a.ops):'')+sec('referrals','Support / referrals',a.refs.length?referralChipsHTML(a.refs):'',false)+
        sec('discharge','Discharge preparation',a.dp?dischargeDocHTML(a.dp):'',!!a.dp)+'<div class="jenc-adm-appl">'+a.applianceHTML+'</div>'};
  }
  const ADMISSION_PRINT_CSS='table.ap-wrap{width:100%;border-collapse:collapse}table.ap-wrap>thead{display:table-header-group}table.ap-wrap>tfoot{display:table-footer-group}table.ap-wrap td{padding:0;vertical-align:top}'+
    '.ap-run{font-size:10.5px;color:#56708a;border-bottom:1px solid #cbd5e1;padding:0 0 4px;margin:0 0 10px}.ap-foot{font-size:10px;color:#64748b;border-top:1px solid #e2e8f0;padding:4px 0 0;margin-top:10px}'+
    '.jenc-adm-facts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px 18px;margin:0 0 12px}.jenc-adm-fact dt{font-size:10px;text-transform:uppercase;letter-spacing:.04em;color:#64748b}.jenc-adm-fact dd{margin:0;font-weight:700}'+
    '.jenc-tl-item{border:1px solid #dbe3ea;border-left:4px solid #0d747a;border-radius:6px;padding:6px 10px;margin:6px 0;break-inside:avoid}.jenc-tl-siting{border-left-color:#b7791f}.jenc-tl-op{border-left-color:#6b46c1}'+
    '.jenc-tl-head{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;margin-bottom:2px}.jenc-tl-day{font-weight:800}.jenc-pod,.jenc-tl-tag{font-size:10px;border:1px solid #94a3b8;border-radius:8px;padding:0 6px}.jenc-tl-kind{font-weight:700}'+
    '.jenc-tl-notes{white-space:pre-wrap;margin:4px 0}.jenc-tl-quiet{font-size:11px;color:#64748b;font-style:italic;padding:2px 10px;display:flex;align-items:baseline;gap:8px}.jenc-tl-quiet .jenc-tl-day,.jenc-tl-quiet .jenc-meta,.jenc-pod{white-space:nowrap;flex:none}.jenc-tl-sep{text-align:center;font-size:11px;font-weight:700;color:#334155;margin:10px 0 4px;border-top:1px solid #cbd5e1;padding-top:4px}'+
    '.jenc-meta{color:#64748b;font-size:11px}.jenc-tl-comp{color:#9a3412}.jenc-level-badge{display:inline-block;font-size:10px;font-weight:700;border:1px solid #94a3b8;border-radius:8px;padding:0 6px}'+
    '.jenc-adm-list{margin:4px 0 8px 18px;padding:0}.jenc-ref-chip{display:inline-block;margin:2px 6px 2px 0}.jenc-ah{width:100%;border-collapse:collapse;font-size:11px}.jenc-ah th,.jenc-ah td{border:1px solid #e2e8f0;padding:3px 5px;text-align:left}'+
    '.enote-add{border:1px solid #dbe3ea;border-left:3px solid #b7791f;border-radius:6px;padding:4px 8px;margin:6px 0;break-inside:avoid}.enote-head{display:flex;flex-wrap:wrap;gap:8px;align-items:baseline;font-size:11px}.enote-text{white-space:pre-wrap;margin:3px 0}.is-error .enote-text{text-decoration:line-through}.enote-mark{font-size:11px;font-weight:700}.jenc-no-print{display:none}'+
    '.jenc-document-support h4{margin:10px 0 4px}.jenc-document-field{display:grid;grid-template-columns:240px 1fr;gap:6px}.jenc-document-field dt{color:#64748b}.jenc-document-field dd{margin:0}.jenc-tl-open,.jenc-adm-jump,.jenc-tl-start{display:none}';
  // Summary: short reports and the key sections. Full record: every review and section in full.
  function admissionPrintHTML(p,ep,encounters,extra={},mode='summary',printedBy=''){
    const a=admission(p,ep,encounters,extra),full=mode==='full';
    const name=[p?.first_name,p?.surname].filter(Boolean).join(' ')||'Patient';
    const run=esc(name)+' · ID '+esc(p?.id_card||'—')+' · Inpatient admission '+esc(episodeCodeOf(ep))+(extra.ward?' · '+esc(extra.ward):'');
    const sec=(title,body)=>body?'<h2>'+esc(title)+'</h2>'+body:'';
    const teaching=a.tp?(full?teachingDocHTML(a.tp,a.ops):'<p><strong>'+esc(progressText(teachingProgress(teachingItems(a.tp))))+'</strong>'+(learnerText(a.tp)?' · learning: '+esc(learnerText(a.tp)):'')+'</p>'):'';
    const body=a.facts+'<h2>Day by day</h2>'+(a.items.length?journeyListHTML(a.items,{brief:!full}):'<p>No encounters recorded for this admission yet.</p>')+(extra.notesFailed?'<p><strong>Addenda and “not seen” reasons could not be loaded when this was printed.</strong></p>':'')+
      sec('Complications during this admission',a.compHTML)+sec('Rod',a.rodHTML)+sec('Teaching progress',teaching)+sec('Support / referrals',a.refs.length?referralChipsHTML(a.refs):'')+
      sec('Discharge preparation',a.dp?dischargeDocHTML(a.dp):'')+(full?sec('Appliance changes',a.applianceHTML.replace('<details class="jenc-ah-box"','<details class="jenc-ah-box" open')):'');
    return '<style>'+ADMISSION_PRINT_CSS+'</style><table class="ap-wrap"><thead><tr><td><div class="ap-run">'+run+'</div></td></tr></thead><tbody><tr><td>'+body+'</td></tr></tbody>'+
      '<tfoot><tr><td><div class="ap-foot">'+(full?'Full record':'Summary')+' · printed '+esc(dayLabelFull(TODAY))+(printedBy?' by '+esc(printedBy):'')+'</div></td></tr></tfoot></table>';
  }
  function render(){
    if(!ctx)return;const page=parentPage(),p=ctx.patient,rec=ctx.record,ver=ctx.viewVersion;
    page.classList.remove('jenc-has-prev','jenc-wide','jenc-prev-collapsed');   // set again by the pages that have the reading pane
    try{document.documentElement.style.scrollPaddingTop='';}catch(_){}
    const episodeLabel=episodeCodeOf(ctx.episode);
    const planPage=ctx.mode==='teaching'||ctx.mode==='discharge';
    // Teaching plan and Discharge preparation (Schedule V) belong to the first
    // episode — the new case (EP01). From EP02 they are hidden, unless this
    // encounter already carries one (so saved work is never hidden).
    const firstEpisode=episodeNumberOf(ctx.episode)<=1;
    const topPlanBtns=ctx.mode==='form'?(((firstEpisode&&ctx.editable)||ctx.draft?.teaching_plan?'<button class="jenc-btn" data-action="add-teaching">'+(ctx.draft?.teaching_plan?(()=>{const pr=teachingProgress(teachingItems(ctx.draft.teaching_plan));return 'Teaching plan · '+pr.independent+'/'+pr.total;})():'+ Add teaching plan')+'</button>':'')+((firstEpisode&&ctx.editable)||ctx.draft?.discharge_plan?'<button class="jenc-btn" data-action="add-discharge">'+(ctx.draft?.discharge_plan?'Discharge preparation':'+ Add discharge preparation')+'</button>':'')):'';
    // Back is the top-left Back button of the app (see navBack), not a button here.
    // The episode is left out where the line under it already names it (a saved encounter, the summary).
    const named=ctx.mode==='summary'||(ctx.mode==='form'&&!!rec);
    const top='<div class="jenc-head"><div class="jenc-who"><h2 class="jenc-page-title">Encounters</h2><div class="jenc-identity">'+esc((p.first_name||'')+' '+(p.surname||''))+' <span class="jenc-id">ID: '+esc(p.id_card||'—')+'</span></div><div class="jenc-meta jenc-header-meta"><span>'+esc([typeof wardName==='function'?wardName(p.inpatient_ward):p.inpatient_ward,p.inpatient_bed].filter(Boolean).join(' · '))+'</span>'+(named?'':'<span class="jenc-episode">'+esc(episodeLabel)+'</span>')+podChip(podOn(rec?recordDay(rec):TODAY,operationsOf(p)))+'</div>'+referralChipsHTML(ctx.mode==='form'&&ctx.editable?ctx.draft?.referrals:patientReferrals(p))+'</div><div class="jenc-toolbar jenc-toolbar-right"><button class="jenc-btn '+(ctx.mode==='summary'?'primary':'')+'" data-action="summary">Encounter summary</button>'+(ctx.episode&&typeof openCareEpisode==='function'?'<button class="jenc-btn" data-action="admission" title="This admission day by day, from the siting and the operation, with Print summary / Print full record">🗂 Whole admission</button>':'')+(CF()?'':'<button class="jenc-btn" data-action="complications" title="Record a complication outcome — Improving / Unchanged / Worsening / Resolved — saved against this encounter">⚠️ Complications</button>')+topPlanBtns+'</div></div><div id="jenc-message">'+(ctx.message?'<div class="jenc-success" role="status">'+esc(ctx.message)+'</div>':'')+'</div>';
    if(planPage){
      const teaching=ctx.mode==='teaching',title=teaching?'Teaching plan':'Discharge preparation';
      const content=teaching?teachingPlanSectionHTML(ctx.draft.teaching_plan):dischargePlanSectionHTML(ctx.draft.discharge_plan);
      page.innerHTML=top+'<section class="jenc-card" data-plan-page="'+ctx.mode+'"><h3>'+title+'</h3>'+content+'</section><div class="jenc-actions"><button class="jenc-btn" data-action="plan-back">← Back to encounter</button>'+(ctx.editable?'<button class="jenc-btn primary" id="jenc-save" data-action="save">Save encounter</button>':'')+'</div>';
      if(ctx.saving)page.querySelectorAll('select,input,textarea,button').forEach(el=>el.disabled=true);
      return;
    }
    if(ctx.mode==='history'){
      const choices=[['all','All episodes'],...ctx.episodes.map(e=>[String(e.id),episodeCodeOf(e)+' · '+e.record_date])];
      const rows=ctx.rows.filter(r=>ctx.historyFilter==='all'||String(r.episode_id)===ctx.historyFilter);
      page.innerHTML=top+'<div class="jenc-card">'+select('Episode',ctx.historyFilter,choices,'history','filter')+'</div>'+rows.map(e=>{const v=currentVersion(e),prior=versions(e).slice(-2,-1)[0];return '<article class="jenc-history-card"><h3>'+esc(encounterCode(e,p,ctx.rows))+' · V'+v.version+'</h3><div class="jenc-meta">'+esc(stamp(e.created_at))+' · '+esc(e.created_by_name||e.created_by_email||'')+' · Episode '+esc(e.episode_ref||String(e.episode_id).slice(0,8))+'</div><div class="jenc-history-report">'+documentReport({...v.snapshot,legacy_assessment:v.legacy_assessment},v.report,prior&&prior!==v?prior.snapshot:null,prior?.report)+'</div>'+addendaSlot(e,false)+'<button class="jenc-btn" data-action="view" data-id="'+esc(e.id)+'">Open encounter</button></article>';}).join('')+(rows.length?'':'<div class="jenc-card">No encounters saved for this episode.</div>');return;
    }
    if(ctx.mode==='summary'){
      const snap=(rec&&ver)?ver.snapshot:ctx.draft;
      const stomas=list(snap?.stomas);
      const allFistula=stomas.length&&stomas.every(isFistulaCol);
      const codeLabel=rec&&ver?encounterCode(rec,p,ctx.rows)+' · V'+ver.version:'New encounter · not yet saved';
      const dateStr=rec?showDay(recordDay(rec)):showDay(TODAY);
      const signLine=rec&&ver?'Signed by: '+esc(ver.author_name||ver.author_email||'')+' · '+esc(stamp(ver.saved_at)):'Will be signed by: '+esc(ctx.who.name);
      const perNotes=stomas.filter(x=>String(x.notes||'').trim()).map(x=>'<p><strong>'+esc(stomaName(x,stomas))+':</strong> '+esc(x.notes)+'</p>').join('');
      const inf=snap?.infection;
      const infHTML=inf?.status&&inf.status!=='Not recorded'?'<section class="jenc-summary-sec"><h4>Infection status</h4><p><strong>'+esc([inf.organism,inf.status].filter(Boolean).join(' · '))+'</strong></p></section>':'';
      const refs=list(snap?.referrals).map(normReferral).filter(Boolean);
      const refHTML=refs.length?'<section class="jenc-summary-sec"><h4>Support / referrals</h4>'+refs.map(r=>'<p><strong>'+esc(referralText(r))+'</strong></p>').join('')+'</section>':'';
      page.innerHTML=top+'<article class="jenc-document jenc-summary" aria-labelledby="jenc-summary-title"><header><h3 id="jenc-summary-title">Encounter summary</h3><p class="jenc-document-date">'+esc(codeLabel)+' · '+esc(dateStr)+' · Episode '+esc(episodeLabel)+'</p></header>'+
        '<section class="jenc-summary-sec"><h4>'+(allFistula?'Fistula assessment':'Stoma assessment')+'</h4>'+stomaAssessmentTableHTML(stomas)+'</section>'+
        (perNotes?'<section class="jenc-summary-sec"><h4>Stoma clinical notes</h4>'+perNotes+'</section>':'')+
        '<section class="jenc-summary-sec"><h4>Appliances &amp; accessories</h4>'+applianceSummaryTableHTML(stomas)+'</section>'+
        '<section class="jenc-summary-sec"><h4>Written report</h4><p class="jenc-document-notes">'+esc(String(snap?.notes||'').trim()||'No written notes recorded.')+'</p></section>'+
        infHTML+refHTML+
        (snap?.teaching_plan?'<section class="jenc-summary-sec">'+teachingDocHTML(snap.teaching_plan)+'</section>':'')+
        (snap?.discharge_plan?'<section class="jenc-summary-sec">'+dischargeDocHTML(snap.discharge_plan)+'</section>':'')+
        '<footer class="jenc-signature">'+signLine+'</footer>'+(rec?addendaSlot(rec,false):'')+'</article>'+
        '<div class="jenc-actions jenc-no-print"><button class="jenc-btn" data-action="summary-back">← Back to encounter</button><button class="jenc-btn" data-action="print">Print / PDF</button><button class="jenc-btn muted" data-action="history">Version / encounter history</button></div>';
      return;
    }
    const d=ctx.draft,n=ctx.expectedVersion;
    const automatic=!!rec&&autoEntry(rec);
    const editReport=rec&&!ctx.editable&&editableToday(rec)&&!automatic?'<button type="button" class="jenc-btn primary jenc-no-print" data-action="edit">Edit report as V'+(n+1)+'</button>':'';
    const versionBar=rec?'<div class="jenc-version"><strong>'+esc(encounterCode(rec,p,ctx.rows))+' · '+(ctx.editable?'Editing V'+(n+1):'V'+ver.version)+'</strong>'+(!ctx.editable?'<span class="jenc-state">Read only</span>':'')+'<div class="jenc-meta">Original: '+esc(stamp(rec.created_at))+'</div><div class="jenc-toolbar jenc-version-btns">'+editReport+versions(rec).map((v,i)=>'<button class="jenc-btn muted" data-action="version" data-index="'+i+'">V'+v.version+'</button>').join('')+(ctx.comparison?'<label class="jenc-meta"><input type="checkbox" data-kind="compare"'+(ctx.compare?' checked':'')+'> Show changes'+(ctx.editable?' from V'+n:' from previous version')+'</label>':'')+'</div></div>':'';
    if(rec&&!ctx.editable){
      page.innerHTML=top+versionBar+splitHTML('<article class="jenc-document" aria-labelledby="jenc-document-title"><header><h3 id="jenc-document-title">Clinical encounter report</h3><p class="jenc-document-date">'+esc(showDay(recordDay(rec)))+' · Episode '+esc(episodeLabel)+'</p></header><div id="jenc-report" class="jenc-report"></div><footer class="jenc-signature">Signed by: '+esc(ver.author_name||ver.author_email||'')+' · '+esc(stamp(ver.saved_at))+'</footer>'+addendaSlot(rec,true)+'</article><div class="jenc-actions jenc-no-print">'+(automatic?'<span class="jenc-locked">Written by the app when the Schedule 5 permit step was ticked — not a review. Write the review with 📝 Encounter on the Handover.</span>':!editableToday(rec)?'<span class="jenc-locked">Recorded '+esc(recordDay(rec))+' — an encounter can be edited only on the day it was recorded.</span>':'')+'<span id="jenc-add-slot">'+addendumButton()+'</span><button class="jenc-btn" data-action="print">Print / PDF</button><button class="jenc-btn muted" data-action="history">Version / encounter history</button></div>');
      refreshReport();restorePreviousReviews();return;
    }
    const inf=d.infection||{status:'',organism:''};
    const infectionText=x=>[x?.organism,x?.status].filter(Boolean).join(' · ')||'Not recorded';
    const infectionSummary=ctx.compare&&ctx.comparison?diffHTML(infectionText(ctx.comparison.infection),infectionText(inf),true):esc(infectionText(inf));
    const infBody='<div class="jenc-fields">'+select('Status',inf.status,INFECTION_STATUS,'infection','status','',ctx.comparison?.infection?.status)+select('Organism',inf.organism,ORGANISMS,'infection','organism','',ctx.comparison?.infection?.organism)+'</div>';
    const previousRefs=list(ctx.comparison?.referrals).map(normReferral).filter(Boolean);
    const referrals=list(d.referrals).map((r,i)=>{
      const old=previousRefs.find(v=>v.id===r.id),isNew=!list(ctx.baseline?.referrals).some(v=>v.id===r.id),lock=ctx.editable?'':' disabled';
      const changed=ctx.compare&&ctx.comparison&&(!old||old.seen!==r.seen||old.seen_on!==r.seen_on||old.profession!==r.profession);
      const open=PROFESSIONS.filter(x=>x===r.profession||!list(d.referrals).some(y=>y!==r&&y.profession===x&&!y.seen));
      const who=r.profession&&!isNew?'<div class="jenc-ref-name">'+esc(r.profession)+'</div>':select('Refer to',r.profession,open,'referral','profession','data-index="'+i+'"',old?.profession);
      const pal=isPalliative(r),meta='<div class="jenc-meta">Referred '+(pal?'by the doctors':esc(showDay(r.referred_on||TODAY)))+(r.referred_by?' by '+esc(r.referred_by):'')+'</div>';
      let seen='<label class="jenc-check"><input type="checkbox" data-kind="referral" data-field="seen" data-index="'+i+'"'+(r.seen?' checked':'')+lock+'> Seen'+(pal?' by palliative team':r.profession?' by '+esc(r.profession):'')+'</label>';
      if(r.seen&&!pal)seen+='<div class="jenc-field"><label>Seen on</label><input type="date" data-kind="referral" data-field="seen_on" data-index="'+i+'" value="'+esc(r.seen_on||TODAY)+'" max="'+esc(TODAY)+'"'+lock+'></div>'+(r.seen_by?'<div class="jenc-meta">Recorded by '+esc(r.seen_by)+'</div>':'');
      const remove=ctx.editable&&isNew?'<button class="jenc-remove" data-action="remove-referral" data-index="'+i+'" aria-label="Remove this referral">×</button>':'';
      return '<div class="jenc-referral-row'+(changed?' jenc-changed':'')+'"><div>'+who+meta+'</div><div class="jenc-ref-seen">'+seen+'</div>'+remove+'</div>';
    }).join('')||'<div class="jenc-meta">No referrals on record for this patient.</div>';
    // One column per stoma, side by side, so nothing is hidden behind a tab.
    const panels=d.stomas.map(v=>({stoma:v,name:stomaName(v,d.stomas),...stomaHTML(v)}));
    const grid=cols=>'<div class="jenc-stoma-grid" style="--jenc-cols:'+Math.min(Math.max(panels.length,1),3)+'">'+cols+'</div>';
    const column=(name,body)=>'<div class="jenc-stoma-col"><h4 class="jenc-stoma-title">'+esc(name)+'</h4>'+body+'</div>';
    const noteBox=(key,label,value,id)=>'<div class="jenc-note-col"><label class="jenc-notes-label" for="'+id+'">'+esc(label)+'</label><div class="jenc-notebox"><div class="jenc-note-mirror" aria-hidden="true"></div><textarea id="'+id+'" data-note="'+esc(key)+'" aria-label="'+esc(label)+'" placeholder="Write your observations, care provided or patient concerns…"'+(ctx.editable?'':' readonly')+'>'+esc(value||'')+'</textarea></div><div class="jenc-note-diff jenc-previous"></div></div>';
    // Patient-wide observations have their own box on every encounter. Reuse
    // the versioned notes field so older episode notes are preserved as well.
    // ONE written report for the whole encounter, however many stomas there
    // are. A per-stoma box shows only on an older encounter that already holds
    // notes for that stoma, so nothing saved is hidden.
    const legacyNotes=panels.filter(x=>String(x.stoma.notes||'').trim());
    const notesHTML=(legacyNotes.length?grid(legacyNotes.map((x,i)=>noteBox(x.stoma.uid,x.name+' — earlier clinical notes',x.stoma.notes,'jenc-notes-'+i)).join('')):'')+
      '<div class="jenc-general-notes">'+noteBox('','Report (all stomas)',d.notes,'jenc-notes')+(CF()?'<div id="jenc-cf-report"></div>':'')+'</div>';
    const heading=(number,title,id,badge='')=>'<h3 class="jenc-step-heading" id="'+id+'"><span class="jenc-step-number" aria-hidden="true">'+number+'</span>'+title+(badge?'<span class="jenc-state">'+badge+'</span>':'')+'</h3>';
    const review='<section class="jenc-card jenc-step" data-step="review" aria-labelledby="jenc-review-heading">'+heading(1,panels.length&&panels.every(x=>isFistulaCol(x.stoma))?'Fistula review':'Stoma review','jenc-review-heading')+(panels.length?grid(panels.map(x=>column(x.name,x.review)).join(''))+(CF()&&panels.length>1?'<div class="jenc-cf-loose"></div>':''):'<p>No stoma is recorded for this episode. Add its details in the patient record first.</p>')+'</section>';
    const appliances='<section class="jenc-card jenc-step" data-step="appliances" aria-labelledby="jenc-appliances-heading">'+heading(2,'Appliances &amp; accessories','jenc-appliances-heading')+(panels.length?grid(panels.map(x=>column(x.name,x.appliances)).join('')):'<p>Record the stoma details before choosing its appliance setup.</p>')+episodeApplianceHistoryHTML(ctx.episode,d.stomas)+'</section>';
    const nr=d.next_review||{};
    const nextHTML='<div class="jenc-next" role="radiogroup" aria-labelledby="jenc-next-label"><span class="jenc-next-label" id="jenc-next-label">Next review</span>'+NEXT_REVIEW.map(([v,l])=>'<label class="jenc-level'+(nr.plan===v?' is-on':'')+'"><input type="radio" name="jenc-next" data-kind="next" value="'+esc(v)+'"'+(nr.plan===v?' checked':'')+(ctx.editable?'':' disabled')+'><span>'+esc(l)+'</span></label>').join('')+
      '<span class="jenc-next-due">'+esc(nr.plan==='when asked'?'Until the ward asks, the days read “Not due”':nr.due?'→ '+dayLabel(nr.due)+' · Sundays and public holidays are skipped':'')+'</span></div>';
    const writtenReport='<section class="jenc-card jenc-step" data-step="report" aria-labelledby="jenc-report-heading"><div class="jenc-form-content">'+heading(3,'Written report','jenc-report-heading',esc(episodeLabel))+notesHTML+nextHTML+'<div class="jenc-meta">One report covers every stoma; it is saved with this episode.</div></div><div class="jenc-preview"><h4>Report'+(ctx.editable?' preview':'')+'</h4><div id="jenc-report" class="jenc-report"></div><div class="jenc-signature">'+(ctx.editable?'Signature will be recorded automatically: ':'Signed by: ')+esc(ctx.editable?ctx.who.name:(ver.author_name||ver.author_email||''))+(ctx.editable?'':' · '+esc(stamp(ver.saved_at)))+'</div></div></section>';
    const infection='<section class="jenc-card jenc-step" data-step="infection" aria-labelledby="jenc-infection-heading">'+heading(4,'Infection status','jenc-infection-heading','Patient')+accordion('infection','Recorded status',infectionSummary,infBody)+'</section>';
    const support='<section class="jenc-card jenc-step" data-step="support" aria-labelledby="jenc-support-heading">'+heading(5,'Support / referrals','jenc-support-heading','Patient · every episode')+referrals+(ctx.editable?'<button class="jenc-btn" data-action="add-referral">+ Add referral</button>':'')+'</section>';
    page.innerHTML=top+versionBar+splitHTML(addendaSlot(rec,false)+'<div class="jenc-form-content">'+review+appliances+'</div>'+writtenReport+'<div class="jenc-form-content">'+infection+support+'</div><div class="jenc-actions jenc-no-print">'+(ctx.editable?'<button class="jenc-btn primary" id="jenc-save" data-action="save">'+(rec?'Save as V'+(n+1):'Save encounter')+'</button><button class="jenc-btn muted" data-action="cancel">Cancel'+(rec?' edit':'')+'</button>':(!editableToday(rec)?'<span class="jenc-locked">🔒 Recorded '+esc(recordDay(rec))+' — an encounter can be edited only on the day it was recorded.</span>':'')+'<button class="jenc-btn" data-action="print">Print / PDF</button>')+'<button class="jenc-btn muted" data-action="history">Version / encounter history</button></div>');
    page.querySelectorAll('details[data-section]').forEach(el=>el.addEventListener('toggle',()=>{if(el.open)ctx?.openSections.add(el.dataset.section);else ctx?.openSections.delete(el.dataset.section);}));
    page.querySelectorAll('textarea[data-note]').forEach(ta=>ta.addEventListener('scroll',()=>{const mirror=ta.parentNode.querySelector('.jenc-note-mirror');if(mirror){mirror.scrollTop=ta.scrollTop;mirror.scrollLeft=ta.scrollLeft;}}));refreshReport();drawComplications();restorePreviousReviews();
    if(ctx.saving){const saveButton=page.querySelector('#jenc-save');if(saveButton)saveButton.textContent=ctx.savePhase||'Saving…';page.querySelectorAll('select,input,textarea,button').forEach(el=>el.disabled=true);}
  }
  // Use the selected version's snapshot, never the patient's current care setup.
  // Text-only older records retain their original saved report as readable prose.
  function documentReport(snapshot,text,previous=null,previousText=null){
    const stomas=list(snapshot?.stomas);
    if(!stomas.length&&text&&(!snapshot?.notes||snapshot?.legacy_assessment))return '<div class="jenc-document-legacy">'+(previous?diffHTML(previousText??report(previous),text):esc(text))+'</div>';
    const field=(label,value,fallback='Not recorded')=>'<div class="jenc-document-field"><dt>'+esc(label)+'</dt><dd><strong>'+esc(String(value||'').trim()||fallback)+'</strong></dd></div>';
    const notes=value=>'<h5 class="jenc-document-notes-title">Notes</h5><p class="jenc-document-notes">'+esc(String(value||'').trim()||'No written notes recorded.')+'</p>';
    const skin=s=>s?.status==='Healthy'?'Healthy':s?.status==='Not assessed'?'Not assessed — flange in situ':s?.status==='Not healthy'?'Not healthy'+(list(s.problems).length?' — '+s.problems.join(', '):''):'';
    const sections=stomas.map((x,i)=>{
      const comps=list(x.complications).filter(c=>c.text).map(c=>c.text+' — '+(c.status==='resolved'?'Resolved':'Active')).join('\n');
      let review=(isFistulaCol(x)?'':field('Colour / appearance',x.colour))+field(isFistulaCol(x)?'Output':'Function / output',list(x.output).join(', '))+field(isFistulaCol(x)?'Skin around the fistula':'Peristomal skin',skin(x.skin));
      if(comps)review+=field('Complications',comps);
      if(x.rod_asked!==false&&['In place','Removed'].includes(x.rod?.status))review+=field('Rod',x.rod.status==='In place'?'Present'+(x.rod.due?' — planned removal '+showDay(x.rod.due):''):'Removed'+(x.rod.removed?' — '+showDay(x.rod.removed):''));
      return '<section data-stoma-uid="'+esc(x.uid)+'" class="jenc-document-stoma jenc-document-tone-'+(i%3)+'"><h4>'+esc(stomaName(x,stomas))+'</h4><dl>'+review+'</dl>'+notes(x.notes)+'<h5 class="jenc-document-appliances-title">Appliances &amp; accessories</h5><dl>'+field('Appliances',list(x.appliances).join(', '),'No appliance recorded')+field('Accessories',list(x.accessories).join(', '),'No accessories recorded')+(x.flange_due?field('Flange change due',showDay(x.flange_due)):'')+'</dl></section>';
    }).join('');
    const general='<section class="jenc-document-general"><h4>Written report</h4><p class="jenc-document-notes">'+esc(String(snapshot?.notes||'').trim()||'No written notes recorded.')+'</p></section>';
    const infection=snapshot?.infection;
    const infectionHTML=infection?.status&&infection.status!=='Not recorded'?'<section class="jenc-document-support"><h4>Infection status</h4><p><strong>'+esc([infection.organism,infection.status].filter(Boolean).join(' · '))+'</strong></p></section>':'';
    const refs=list(snapshot?.referrals).map(normReferral).filter(Boolean);
    const support=refs.length?'<section class="jenc-document-support"><h4>Support / referrals</h4>'+refs.map(r=>'<p><strong>'+esc(referralText(r))+'</strong></p>').join('')+'</section>':'';
    const html=sections+general+infectionHTML+support+teachingDocHTML(snapshot?.teaching_plan)+dischargeDocHTML(snapshot?.discharge_plan);
    if(!previous)return html;
    // Compare signed values within their original sections, keeping the saved document layout.
    const current=document.createElement('div'),before=document.createElement('div');
    current.innerHTML=html;before.innerHTML=documentReport(previous,previousText||'');
    current.querySelectorAll('section').forEach(section=>{
      const uid=section.dataset.stomaUid;
      const oldSection=Array.from(before.querySelectorAll('section')).find(old=>uid?old.dataset.stomaUid===uid:old.className===section.className&&old.querySelector('h4')?.textContent===section.querySelector('h4')?.textContent);
      section.querySelectorAll('dd strong, p').forEach(value=>{
        const label=value.closest('.jenc-document-field')?.querySelector('dt')?.textContent;
        const oldValue=label?Array.from(oldSection?.querySelectorAll('.jenc-document-field')||[]).find(field=>field.querySelector('dt')?.textContent===label)?.querySelector('dd strong'):Array.from(oldSection?.querySelectorAll('p')||[])[Array.from(section.querySelectorAll('p')).indexOf(value)];
        value.innerHTML=diffHTML(oldValue?.textContent||'',value.textContent);
      });
    });
    return current.innerHTML;
  }
  // The stoma assessment shown as a table — one row per stoma — for the
  // read-only encounter summary. Mirrors the on-screen Stoma review fields.
  function summarySkinText(sk){return sk?.status==='Healthy'?'Healthy':sk?.status==='Not assessed'?'Not assessed — flange in situ':sk?.status==='Not healthy'?'Not healthy'+(list(sk.problems).length?' — '+sk.problems.join(', '):''):'';}
  function stomaAssessmentTableHTML(stomas){
    if(!stomas.length)return '<p class="jenc-meta">No stoma is recorded for this encounter.</p>';
    const anyRod=stomas.some(x=>x.rod_asked!==false&&['In place','Removed'].includes(x.rod?.status));
    const allFistula=stomas.every(isFistulaCol);
    const row=x=>{
      const comps=list(x.complications).filter(c=>c.text).map(c=>c.text+' ('+(c.status==='resolved'?'resolved':'active')+')').join('; ')||'—';
      const rod=(x.rod_asked!==false&&['In place','Removed'].includes(x.rod?.status))?(x.rod.status==='In place'?'Present'+(x.rod.due?' · removal '+showDay(x.rod.due):''):'Removed'+(x.rod.removed?' · '+showDay(x.rod.removed):'')):'—';
      return '<tr><th scope="row">'+esc(stomaName(x,stomas))+'</th>'+
        '<td>'+esc(isFistulaCol(x)?'—':(String(x.colour||'').trim()||'Not recorded'))+'</td>'+
        '<td>'+esc(list(x.output).join(', ')||'Not recorded')+'</td>'+
        '<td>'+esc(summarySkinText(x.skin)||'Not recorded')+'</td>'+
        '<td>'+esc(comps)+'</td>'+
        (anyRod?'<td>'+esc(rod)+'</td>':'')+'</tr>';
    };
    return '<div class="jenc-table-wrap"><table class="jenc-assess-table"><thead><tr><th scope="col">Stoma</th>'+
      '<th scope="col">'+(allFistula?'Appearance':'Colour / appearance')+'</th>'+
      '<th scope="col">'+(allFistula?'Output':'Function / output')+'</th>'+
      '<th scope="col">'+(allFistula?'Skin around the fistula':'Peristomal skin')+'</th>'+
      '<th scope="col">Complications</th>'+(anyRod?'<th scope="col">Rod</th>':'')+'</tr></thead><tbody>'+
      stomas.map(row).join('')+'</tbody></table></div>';
  }
  function applianceSummaryTableHTML(stomas){
    if(!stomas.length)return '';
    return '<div class="jenc-table-wrap"><table class="jenc-assess-table"><thead><tr><th scope="col">Stoma</th><th scope="col">Appliance</th><th scope="col">Accessories</th><th scope="col">Flange change due</th></tr></thead><tbody>'+
      stomas.map(x=>'<tr><th scope="row">'+esc(stomaName(x,stomas))+'</th><td>'+esc(list(x.appliances).join(', ')||'No appliance recorded')+'</td><td>'+esc(list(x.accessories).join(', ')||'None')+'</td><td>'+esc(x.flange_due?showDay(x.flange_due):'—')+'</td></tr>').join('')+
      '</tbody></table></div>';
  }
  function refreshReport(){
    if(!ctx||ctx.mode!=='form')return;const old=ctx.comparison,showDiff=!!(ctx.compare&&old);
    document.querySelectorAll('#page-jason-encounters textarea[data-note]').forEach(ta=>{
      const key=ta.dataset.note,box=ta.closest('.jenc-note-col');
      const notes=String((key?ctx.draft.stomas.find(x=>x.uid===key)?.notes:ctx.draft.notes)||'');
      const before=String((key?list(old?.stomas).find(x=>x.uid===key)?.notes:old?.notes)||'');
      const mirror=box?.querySelector('.jenc-note-mirror');if(mirror)mirror.innerHTML=(showDiff?diffHTML(before,notes):CF()&&window.VisitStomaReview?.highlighted?VisitStomaReview.highlighted(notes):esc(notes))+'\n';
      const diff=box?.querySelector('.jenc-note-diff');if(diff)diff.innerHTML=showDiff&&before!==notes?'Changes: '+diffHTML(before,notes,true):'';
    });
    const r=document.getElementById('jenc-report');if(r){const now=ctx.record&&!ctx.editable&&ctx.viewVersion?.report?ctx.viewVersion.report:report(ctx.draft);
      const was=!ctx.editable&&ctx.comparisonReport!=null?ctx.comparisonReport:(old?report(old):'');r.classList.toggle('jenc-document-prose',!ctx.editable);r.innerHTML=ctx.editable?(showDiff?diffHTML(was,now,true):esc(now)):documentReport({...ctx.viewVersion.snapshot,legacy_assessment:ctx.viewVersion.legacy_assessment},now,showDiff?old:null,was);}
  }
  function input(e){
    if(!ctx?.editable)return;
    const el=e.target,dk=el.dataset?.kind,df=el.dataset?.field;
    if(dk==='teach'&&['note','learner_relation'].includes(df)&&ctx.draft.teaching_plan){ctx.draft.teaching_plan[df]=el.value;ctx.draft.teaching_plan.by=ctx.who.name;ctx.draft.teaching_plan.updated=TODAY;return;}
    if(dk==='discharge'&&df==='comments'&&ctx.draft.discharge_plan){ctx.draft.discharge_plan.comments=el.value;ctx.draft.discharge_plan.by=ctx.who.name;ctx.draft.discharge_plan.updated=TODAY;return;}
    const key=el.dataset?.note;if(el.tagName!=='TEXTAREA'||key===undefined)return;
    if(key)(ctx.draft.stomas.find(x=>x.uid===key)||{}).notes=el.value;else ctx.draft.notes=el.value;refreshReport();
    const under=CF()&&document.getElementById('jenc-cf-report');if(under)CF().soon(under,drawComplications);
  }
  function change(e){
    if(!ctx)return;const el=e.target,kind=el.dataset.kind,field=el.dataset.field;
    if(kind==='compare'){ctx.compare=el.checked;render();return;}
    if(kind==='history'){ctx.historyFilter=el.value;render();return;}
    if(!ctx.editable)return;
    if(kind==='teach-level'){const tp=ctx.draft.teaching_plan,it=tp&&list(tp.items)[Number(el.dataset.index)];if(it&&el.checked){setTeachLevel(it,el.value);tp.by=ctx.who.name;tp.updated=TODAY;}render();return;}
    if(kind==='teach'&&['note','learner','learner_relation'].includes(field)){const tp=ctx.draft.teaching_plan;if(tp){tp[field]=el.value;if(field==='learner'&&!/relative/i.test(el.value))tp.learner_relation='';tp.by=ctx.who.name;tp.updated=TODAY;}if(field==='learner')render();return;}
    // Next review: when the patient is to be seen again (the due day skips Sundays and public holidays).
    if(kind==='next'){ctx.draft.next_review={plan:el.value,due:nextReviewDue(ctx.record?recordDay(ctx.record):TODAY,el.value)};render();return;}
    if(kind==='discharge'){const dp=ctx.draft.discharge_plan;if(dp){dp[field]=el.value;dp.by=ctx.who.name;dp.updated=TODAY;}return;}
    if(!kind)return;
    let obj;
    if(kind==='global')obj=ctx.draft;
    if(kind==='infection')obj=ctx.draft.infection;
    if(kind==='referral')obj=ctx.draft.referrals[Number(el.dataset.index)];
    if(kind==='referral'&&field==='seen'&&obj){obj.seen=el.checked;obj.seen_on=el.checked&&!isPalliative(obj)?(obj.seen_on||TODAY):'';obj.seen_by=el.checked?ctx.who.name:'';render();return;}
    const st=ctx.draft.stomas.find(s=>s.uid===el.dataset.uid);
    if(kind==='rod'&&['present','out'].includes(field)&&st){
      // A rod that was on record before this encounter is in place or removed: taking one box off ticks the other, so a
      // rod is never dropped by accident. One recorded here first can be taken off again: both boxes empty, no rod.
      const was=startStoma(st.uid)?.rod||{},due=st.rod?.due||was.due||'';
      const [answer,other]=field==='present'?['In place','Removed']:['Removed','In place'],now=el.checked?answer:rodKnown(st.uid)?other:'';
      st.rod={...was,...(now==='In place'?{status:now,due,removed:''}:now==='Removed'?{status:now,due,removed:was.removed||TODAY}:{status:'Not recorded',due:'',removed:''})};
      rodAnswered(st);render();
      [...parentPage().querySelectorAll('[data-kind="rod"][data-field="'+field+'"]')].find(x=>x.dataset.uid===st.uid)?.focus({preventScroll:true});
      return;
    }
    if(kind==='stoma'&&field==='colour'&&el.value==='__add__'&&st){addOptionFlow('colour',st);return;}
    if(kind==='skin'&&field==='pick'&&st){
      const v=skinValues(st.skin).filter(x=>x!==el.value);if(el.checked)v.push(el.value);applySkin(st,v,el.value,el.checked);
      render();return;   // the picker closes on each choice; reopen it to add another
    }
    if(kind==='skin'&&st&&!st.skin)st.skin={status:'',problems:[]};
    if(kind==='stoma')obj=st;if(kind==='rod')obj=st?.rod;if(kind==='skin')obj=st?.skin;if(kind==='comp')obj=st?.complications[Number(el.dataset.index)];if(!obj)return;
    if(el.type==='checkbox'){
      let v=list(obj[field]).filter(x=>x!==el.value);if(el.checked)v.push(el.value);
      if(field==='output')v=nilExclusive(v,el.checked?el.value:'');obj[field]=v;
    }else obj[field]=el.value;
    // A date changes nothing else on the form. Drawing it all again took the cursor out of the field while the year was
    // being typed, so "2" or "20" was kept as the year.
    if(el.type==='date'){if(kind==='rod'){rodAnswered(st);markRod(el,st);}refreshReport();return;}
    if(kind==='skin'){if(field==='status'&&st.skin.status!=='Not healthy')st.skin.problems=[];linkSkin(st);}
    // The multi-select picker collapses on each choice (reopen it to add another).
    render();
  }
  async function click(e){
    const btn=e.target.closest('[data-action]');if(!btn)return;const action=btn.dataset.action;
    if(action==='back'){await back();return;}if(!ctx)return;
    // The Previous reviews pane: open or close it, show earlier admissions, jump to the top or the latest.
    if(action==='prev-toggle'){const box=btn.closest('.jenc-prev');if(!box)return;const open=!box.classList.contains('is-open');ctx.prevOpen=open;box.classList.toggle('is-open',open);btn.setAttribute('aria-expanded',String(open));
      const body=box.querySelector('.jenc-prev-body');if(body)body.hidden=!open;layoutPrevious();if(open){const sc=box.querySelector('.jenc-prev-scroll');if(sc)placePrevious(sc);}return;}
    if(action==='prev-all'){ctx.prevAll=!ctx.prevAll;ctx.prevOpen=true;ctx.prevScroll=ctx.prevAll?0:null;refreshPrevious();return;}
    if(action==='prev-jump'){const sc=btn.closest('.jenc-prev')?.querySelector('.jenc-prev-scroll');if(sc){sc.scrollTop=btn.dataset.to==='top'?0:sc.scrollHeight;if(ctx)ctx.prevScroll=btn.dataset.to==='top'?0:null;}return;}
    
    if(action==='plan-back'){ctx.mode='form';render();return;}
    if(action==='add-teaching'||action==='add-discharge'){const teaching=action==='add-teaching',key=teaching?'teaching_plan':'discharge_plan';if(!ctx.draft[key]){if(!ctx.editable)return;ctx.draft[key]=teaching?newTeachingPlan():newDischargePlan();}ctx.mode=teaching?'teaching':'discharge';render();return;}
    if(action==='summary'){ctx._prevMode=ctx.mode==='summary'?(ctx._prevMode||'form'):ctx.mode;ctx.mode='summary';render();return;}
    if(action==='admission'){openAdmission();return;}
    if(action==='complications'){if(typeof window.openComplicationsManager==='function')window.openComplicationsManager(ctx.patient.id,'Encounter');return;}
    if(action==='summary-back'){ctx.mode=ctx._prevMode||'form';render();return;}
    if(action==='history'){if(!canLeave())return;ctx.mode='history';ctx.editable=false;render();return;}
    if(action==='view'){selectRecord(btn.dataset.id);return;}
    if(action==='version'){selectRecord(ctx.record.id,Number(btn.dataset.index));return;}
    if(action==='edit'){selectRecord(ctx.record.id,null,true);return;}
    if(action==='cancel'){if(!canLeave())return;if(ctx.record){ctx.editable=false;selectRecord(ctx.record.id);}else await back();return;}
    if(action==='print'){window.print();return;}
    if(!ctx.editable)return;
    const st=ctx.draft.stomas.find(s=>s.uid===btn.dataset.uid);
    if(action==='add-option'&&st){await addOptionFlow(btn.dataset.option,st);return;}
    // Keep same: the recorded setup goes back exactly as it was (an older snapshot may lack some fields).
    if(action==='keep-appliance'&&st){const b=ctx.baseline.stomas.find(x=>x.uid===st.uid);
      if(b)['system','baseplate','pouch','appliances','accessories','flange_due'].forEach(k=>{if(k in b)st[k]=copy(b[k]);else delete st[k];});render();return;}
    if(action==='modify-appliance'&&st){modifyAppliance(st);return;}
    if(action==='add-comp'&&st){st.complications.push({id:crypto.randomUUID(),text:'',status:'open'});ctx.openSections.add('complications:'+st.uid);render();}
    if(action==='remove-comp'&&st){st.complications.splice(Number(btn.dataset.index),1);render();}
    if(action==='add-referral'){ctx.draft.referrals.push({id:crypto.randomUUID(),profession:'',referred_on:TODAY,referred_by:ctx.who.name,seen:false,seen_on:'',seen_by:''});render();}
    if(action==='remove-referral'){ctx.draft.referrals.splice(Number(btn.dataset.index),1);render();}
    if(action==='save')await save();
  }
  // "+ Add other…": the new wording joins the list for good and is chosen here.
  async function addOptionFlow(field,st){
    const label={colour:'colour / appearance',output:'function / output',skin:'peristomal skin finding'}[field];if(!label)return;
    let raw='';try{raw=window.prompt('Add another '+label+' to the list:')||'';}catch(_){}
    const name=await addOption(field,raw);
    if(name&&ctx?.editable&&st){
      if(field==='colour')st.colour=name;
      if(field==='output')st.output=nilExclusive(list(st.output).filter(x=>x!==name).concat(name),name);
      if(field==='skin')applySkin(st,skinValues(st.skin).filter(x=>x!==name).concat(name),name,true);
    }
    render();
  }
  function impact(){
    const patch={},expected={},p=ctx.patient,base=ctx.baseline,draft=ctx.draft;
    const changes=CF()?[]:draft.stomas.filter(s=>!same(s.complications,base.stomas.find(b=>b.uid===s.uid)?.complications));
    if(changes.length){let comps=parseComplications(p);changes.forEach(s=>{
      const existing=comps.filter(c=>c.stoma_uid===s.uid||c.stoma===s.legacy_ref||(!c.stoma&&draft.stomas.length===1));
      // Removal from a saved selection resolves the clinical item; history survives.
      const selected=new Set(s.complications.map(c=>c.id));existing.forEach(c=>{if(!selected.has(c.id)){c.status='resolved';c.resolved_date=TODAY;c.events.push({id:crypto.randomUUID(),date:TODAY,trend:'resolved',note:'Resolved through encounter',by:ctx.who.name});}});
      s.complications.forEach(c=>{let item=comps.find(x=>x.id===c.id);if(!item){item={id:c.id,text:c.text,stoma:s.legacy_ref,stoma_uid:s.uid,date:TODAY,status:c.status,events:[],source:'Encounter',by:ctx.who.name};comps.push(item);}
        if(!same(existing.find(v=>v.id===c.id)?.status,c.status)||!existing.some(v=>v.id===c.id&&v.text===c.text))item.events.push({id:crypto.randomUUID(),date:TODAY,trend:c.status==='resolved'?'resolved':'noted',note:c.text,by:ctx.who.name});item.text=c.text;item.status=c.status;if(c.status==='resolved')item.resolved_date=TODAY;});
    });patch.complications=JSON.stringify(comps);expected.complications=p.complications??null;}
    const rodChanges=draft.stomas.filter(s=>!same(s.rod,base.stomas.find(b=>b.uid===s.uid)?.rod));
    if(rodChanges.some(s=>s.rod?.status==='In place'&&!s.rod.due))throw new Error('Choose the planned rod removal date.');
    if(draft.stomas.some(s=>s.rod?.status==='In place'&&cutYear(s.rod.due)))throw new Error('The year of the planned rod removal date is not complete. Type the date again.');
    const out=rodChanges.filter(s=>s.rod?.status==='Removed');
    if(out.some(s=>!s.rod.removed))throw new Error('Choose the day the rod was removed.');
    if(draft.stomas.some(s=>s.rod?.status==='Removed'&&cutYear(s.rod.removed)&&rodShown(s)))throw new Error('The year of the day the rod was removed is not complete. Type the date again.');
    if(out.some(s=>s.rod.removed>TODAY))throw new Error('The day the rod was removed is after today. Check the date.');
    const early=out.find(s=>formedOn(s.uid)&&s.rod.removed<formedOn(s.uid));
    if(early)throw new Error('The day the rod was removed is before the operation ('+showDay(formedOn(early.uid))+'). Check the date.');
    const rod=rodChanges.length?(draft.stomas.filter(s=>s.rod?.status==='In place').sort((a,b)=>a.rod.due.localeCompare(b.rod.due))[0]||out[0]||rodChanges[0]):null;
    if(rod){
      Object.assign(patch,{rod_stoma_uid:rod.uid,rod_removal_date:rod.rod.due||null,rod_removed_date:rod.rod.status==='Removed'?rod.rod.removed:null});
      ['rod_stoma_uid','rod_removal_date','rod_removed_date'].forEach(k=>expected[k]=p[k]??null);}
    if(!same(draft.infection,base.infection)){patch.inpatient_nurse_notes=!draft.infection.status?'':draft.infection.status==='Resolved'?'Infection status: Resolved':[draft.infection.organism,draft.infection.status].filter(Boolean).join(' · ');expected.inpatient_nurse_notes=p.inpatient_nurse_notes??null;}
    const appliances=changedAppliances(base,draft);
    const merged=parseEpisodeApplianceRows(ctx.episode).concat(appliances.map(a=>({...a,changed_on:ctx.record?.encounter_date||TODAY})));
    const current=currentApplianceNoteRows(p,merged).concat(looseApplianceRows(p,merged));
    return {appliances,expected_appliances:ctx.episode.appliances??null,ward_note:episodeApplianceNote(current),flange_due:episodeFlangeDueDate(current),patient_patch:patch,expected_patient:expected};
  }
  async function save(){
    if(!ctx?.editable||ctx.saving||!enabled())return;
    if(ctx.record&&!editableToday(ctx.record))return error('This encounter was recorded on '+recordDay(ctx.record)+' and can no longer be edited.');
    if(!dirty())return error(ctx.record?'There are no changes to save.':'Record a finding, care change, referral or clinical note before saving.');
    if(!ctx.draft.scope.length||ctx.draft.scope.some(uid=>!ctx.draft.stomas.some(s=>s.uid===uid)))return error('Record the patient’s stoma in the patient record before saving an encounter.');
    const noSkin=ctx.draft.stomas.filter(s=>s.skin?.status==='Not healthy'&&!list(s.skin.problems).length);
    if(noSkin.length)return error('Choose the peristomal skin problem for '+noSkin.map(s=>stomaName(s,ctx.draft.stomas)).join(', ')+'.');
    if(ctx.draft.stomas.some(s=>s.complications.some(c=>!c.text)))return error('Choose a complication or remove the empty row.');
    if(ctx.draft.referrals.some(r=>!r.profession))return error('Choose who the patient is referred to, or remove the empty referral.');
    let updates;try{updates=impact();}catch(e){return error(e.message);}
    const empty=ctx.draft.stomas.filter(s=>updates.appliances.some(a=>a.stoma_uid===s.uid&&!list(a.appliances).length));
    if(empty.length)return error('Choose the appliance for '+empty.map(s=>stomaName(s,ctx.draft.stomas)).join(', ')+' — press Modify appliance, or Keep same appliance.');
    const savedCtx=ctx,owner={};ctx.saveOwner=owner;ctx.saving=true;ctx.savePhase='Saving…';const button=document.getElementById('jenc-save');if(button){button.textContent=ctx.savePhase;}
    const message=document.getElementById('jenc-message');if(message)message.innerHTML='';clearRefusal();
    parentPage().querySelectorAll('select,input,textarea,button').forEach(el=>el.disabled=true);
    let pending=ctx.pendingSave;
    try{
      const user=typeof authUserQuick==='function'?await authUserQuick():(await boundedRequest(()=>SB.auth.getUser(),10000))?.data?.user;if(ctx!==savedCtx)return;
      if(!signedIn(user))throw new Error('Sign in to save this encounter.');
      if(!pending){
        pending={draft:copy(ctx.draft),baseline:copy(ctx.baseline),complications:CF()?complicationChange():null,payload:{p_patient_id:ctx.patient.id,p_episode_id:ctx.episode.id,p_encounter_id:ctx.record?.id||null,
          p_expected_version:ctx.expectedVersion,p_snapshot:{...copy(ctx.draft),save_request_id:crypto.randomUUID()},p_report:report(ctx.draft),p_impact:updates}};
        ctx.pendingSave=pending;
      }
      // A retry uses the exact same payload. The database returns the original
      // result if this request committed before its response was interrupted.
      let data;
      try{
        const result=await boundedRequest(signal=>{
          let query=SB.rpc('save_jason_encounter',pending.payload);
          if(typeof query?.retry==='function')query=query.retry(false);
          return cancellable(query,signal);
        },25000);
        if(result.error)throw Object.assign(new Error(result.error.message||'Could not save the encounter.'),{code:result.error.code});
        if(!result.data?.id)throw new Error('The saved encounter was not returned.');
        data=result.data;
      }catch(saveError){
        if(ctx!==savedCtx)return;
        ctx.savePhase='Checking save…';const checkButton=document.getElementById('jenc-save');if(checkButton)checkButton.textContent=ctx.savePhase;
        try{data=await confirmSave(savedCtx,pending);}catch(_){}
        if(!data){
          // Validation/conflict errors are definite failures, unlike a timeout.
          if(['40001','42501','P0001','22023','22P02'].includes(saveError.code))ctx.pendingSave=null;
          throw saveError;
        }
      }
      if(ctx!==savedCtx)return;
      const currentIndex=ctx.rows.findIndex(r=>r.id===data.id);if(currentIndex<0)ctx.rows.unshift(data);else ctx.rows[currentIndex]=data;
      const localDraft=copy(ctx.draft),hasLaterChanges=!same(localDraft,pending.draft);
      ctx.pendingSave=null;ctx.editable=false;ctx.compare=false;ctx.baseline=copy(ctx.draft);ctx.saving=false;
      if(pending.complications)ctx.patient={...ctx.patient,complications:pending.complications.list};
      try{if(window.EpisodeCodes)await EpisodeCodes.load(ctx.patient.id,{force:true});}catch(_){}
      if(ctx!==savedCtx)return;
      selectRecord(data.id,null,hasLaterChanges);
      if(hasLaterChanges)ctx.draft=localDraft;
      const success='Encounter '+encounterCode(data,ctx.patient,ctx.rows)+' saved · V'+currentVersion(data).version+'.'+
        // Never silent: the database keeps a correction as history only when the admission holds a later entry.
        (currentVersion(data).published_current_care===false&&ctx.episode?.is_current&&!ctx.episode.discharge_date&&(updates.appliances.length||Object.keys(updates.patient_patch).length)?' ⚠️ A later entry exists in this admission, so the patient’s current appliance and alerts were not changed — check them on the Handover.':'');
      ctx.message=success+(hasLaterChanges?' Your later changes remain unsaved below. Press Save as V'+(ctx.expectedVersion+1)+' to record them.':'');render();
      hvEncounteredToday.add(String(ctx.patient.id));latestByPatient.set(String(ctx.patient.id),data);
      // Show the confirmed save immediately. Optional refreshes and the patient
      // referral sync must never hold the Save button or disguise a committed write.
      const savedVersion=ctx.expectedVersion;
      // 2027: the answers to "Is this a complication?" go to the patient's profile.
      if(pending.complications)await keepComplicationAnswers('The encounter',savedCtx.patient.id,pending.complications.change,{date:isoDay(data.encounter_date)||TODAY,source:'Encounter',ref:{kind:'encounter',id:data.id}});
      // Referrals live on the patient so they carry to later episodes and visits.
      let refNote='';
      if(typeof updatePatientTolerant==='function'){
        try{const r=await keepReferrals(savedCtx.patient,pending.baseline.referrals,pending.draft.referrals);
          if(r.error)refNote=' Referrals could not be saved to the patient: '+(r.error.message||r.error)+'.';
          else if(r.missing)refNote=' Referrals were kept in this encounter only — run sql/add-support-referrals.sql once in Supabase so they carry over to later episodes and visits.';
        }catch(e){refNote=' Referrals could not be saved to the patient.';}
      }
      if(ctx!==savedCtx||ctx.expectedVersion!==savedVersion||ctx.saveOwner!==owner)return;
      const results=await Promise.allSettled([boundedRequest(()=>fetchPatientById(ctx.patient.id)),boundedRequest(signal=>cancellable(SB.from('clinical_records').select('*').eq('patient_id',ctx.patient.id).eq('kind','episode').order('record_date',{ascending:false}),signal))]);
      if(ctx!==savedCtx||ctx.expectedVersion!==savedVersion||ctx.saveOwner!==owner)return;
      if(results[0].status==='fulfilled'&&results[0].value.data)ctx.patient=results[0].value.data;
      if(results[1].status==='fulfilled'&&results[1].value.data)ctx.episodes=results[1].value.data;
      if(refNote)ctx.message+=refNote;render();
      if(typeof refreshReminders==='function')Promise.resolve(refreshReminders()).catch(()=>{});
    }catch(e){if(ctx===savedCtx&&ctx.saveOwner===owner){ctx.saving=false;render();const retry=ctx.pendingSave?' The save has not been confirmed. Press Save again to check or retry the same encounter.':'';error((e.message||'Could not reach the clinic server.')+retry+' Your changes remain on this screen.');}}
    finally{if(ctx===savedCtx&&ctx.saveOwner===owner){ctx.saving=false;ctx.saveOwner=null;}}
  }
  async function attach(rows){
    if(!enabled()||!rows.length)return;const ids=rows.map(p=>String(p.id));
    const {rows:records,error:readError}=await fetchAllRows(()=>SB.from('encounters').select('id,patient_id,episode_id,assessment,created_at').in('patient_id',ids).order('created_at',{ascending:false}).order('id'));
    if(readError)throw readError;latestByPatient.clear();
    for(const r of records||[])if(!latestByPatient.has(String(r.patient_id)))latestByPatient.set(String(r.patient_id),r);
  }
  function handoverCell(p,line){
    const comp=handoverComplicationLine(p),rod=rodStillDue(p)?'In place · removal '+p.rod_removal_date:'';
    const text=String(p.inpatient_nurse_notes||'');
    const due=p.flange_due?String(p.flange_due).slice(0,10):'';
    const flange=typeof applianceLineIsTwoPiece==='function'&&applianceLineIsTwoPiece(line)?'<div class="hv-flangebox"><span class="hv-flange-cap">Flange due</span><span class="jenc-meta">'+esc(due||'Not recorded')+'</span><input type="hidden" class="hv-flange-date" value="'+esc(due)+'"></div>':'';
    return '<span class="hv-appl jenc-handover-appliance" data-appliance="'+esc(line)+'">'+esc(line||'Awaiting first review')+'</span>'+flange+handoverRodPrintCarrier(p)+
      '<div class="jenc-handover-summary">'+(comp?'<div><strong>Complication:</strong> <span class="hv-cmp-line">'+esc(comp)+'</span></div>':'')+(rod?'<div><strong>Rod:</strong> '+esc(rod)+'</div>':'')+(text?'<div>'+esc(text)+'</div>':'')+'</div><input type="hidden" class="hv-note hv-nnote" value="'+esc(text)+'">'+
      '<button type="button" class="ncb-btn hv-enc-btn'+(hvEncounteredToday.has(String(p.id))?' is-done':'')+'" onclick="openEncounter(\''+String(p.id).replace(/[^a-z0-9-]/gi,'')+'\')">📝 Encounter'+(hvEncounteredToday.has(String(p.id))?' ✓':'')+'</button>';
  }
  /* Patient profile › Palliative care & referrals: the same list as step 5 of an encounter, without opening one. */
  async function openReferrals(patientId){
    const res=await fetchPatientById(patientId),p=res?.data,mb=document.getElementById('mb');
    if(!p||!mb){alert('The patient could not be loaded. Try again.');return;}
    let email='';try{email=(await SB.auth.getUser()).data?.user?.email||'';}catch(_){}
    const who=signedName({email}),base=patientReferrals(p);let draft=copy(base),busy=false;
    const nm=((p.first_name||'')+' '+(p.surname||'')).trim();
    const say=t=>{const m=document.getElementById('prf-msg');if(m)m.innerHTML=t?'<div class="registry-lookup-note error" role="alert">'+esc(t)+'</div>':'';};
    const draw=()=>{
      const box=document.getElementById('prf-body');if(!box)return;
      const day=(r,i,f,label)=>'<label class="prf-day">'+label+' <input type="date" data-prf="'+i+'" data-f="'+f+'" value="'+esc(isoDay(r[f]))+'" max="'+esc(TODAY)+'"></label>';
      const pal=draft.find(isPalliative);
      box.innerHTML='<div class="prf-row is-palliative" role="radiogroup" aria-label="Palliative care"><strong>Palliative care</strong>'
        +[['','No'],['referred','Referred by the doctors'],['seen','Seen by palliative team']].map(([v,l])=>'<label class="prf-seen"><input type="radio" name="prf-pal" value="'+v+'"'+((pal?(pal.seen?'seen':'referred'):'')===v?' checked':'')+'> '+l+'</label>').join('')+'</div>'
        +'<h3 class="prf-head">Our referrals</h3>'
        +(draft.map((r,i)=>isPalliative(r)?'':'<div class="prf-row"><strong>'+esc(r.profession)+'</strong>'+day(r,i,'referred_on','Referred on')
          +'<label class="prf-seen"><input type="checkbox" data-prf="'+i+'" data-f="seen"'+(r.seen?' checked':'')+'> Seen</label>'+(r.seen?day(r,i,'seen_on','Seen on'):'')
          +'<button type="button" class="prf-remove" data-prf-remove="'+i+'" aria-label="Remove '+esc(r.profession)+'">Remove</button></div>').join('')||'<p class="report-note">No referrals yet.</p>')
        +'<div class="prf-add" role="group" aria-label="Add a referral">'+PROFESSIONS.filter(x=>!draft.some(r=>r.profession===x&&!r.seen)).map(x=>'<button type="button" class="prf-pick" data-prf-add="'+esc(x)+'">＋ '+esc(x)+'</button>').join('')+'</div>';
    };
    const valid=()=>{for(const r of draft){const a=isoDay(r.referred_on),b=isoDay(r.seen_on),ok=d=>/^(19|20)\d\d-/.test(d)&&d<=TODAY;
      const was=base.find(x=>x.id===r.id);if(isPalliative(r)||was&&same(was,r))continue;
      if(!ok(a))return r.profession+': choose the day of the referral, not later than today.';
      if(r.seen&&!ok(b))return r.profession+': choose the day the patient was seen, not later than today.';
      if(r.seen&&b<a)return r.profession+': the day seen is before the day of the referral.';}return '';};
    const store=async()=>{
      if(busy)return;const wrong=valid();if(wrong){say(wrong);return;}
      if(same(base,draft)){modalCloseGuard=null;closeModal();return;}
      busy=true;say('');const b=document.getElementById('prf-save');b.disabled=true;b.textContent='Saving…';
      let r;try{r=await keepReferrals(p,base,draft);}catch(e){r={error:e};}
      busy=false;
      if(r.error||r.missing){b.disabled=false;b.textContent='Save';say(r.missing?'The database has no place for referrals yet. Run sql/add-support-referrals.sql once in Supabase, then try again.':'Not saved: '+(r.error.message||r.error)+'. Try again.');return;}
      modalCloseGuard=null;closeModal();
      const row=typeof patientDirectoryRows!=='undefined'&&list(patientDirectoryRows).find(x=>String(x.id)===String(p.id));if(row)row.support_referrals=r.rows;
      if(typeof renderPatientDirectory==='function')renderPatientDirectory();
      if(typeof clrState!=='undefined'&&String(clrState.patient?.id)===String(p.id))openPatientRecord(p.id,{fromBack:true});
    };
    mb.className='mb mb-wide prf-modal';
    mb.innerHTML='<h2>Palliative care &amp; referrals</h2><p class="prf-who">'+esc(nm)+(p.id_card?' · ID '+esc(p.id_card):'')+'</p><div id="prf-body"></div><div id="prf-msg"></div>'
      +'<div class="mact"><button type="button" class="btn-cancel" onclick="closeModalGuarded()">Cancel</button><button type="button" class="btn-save" id="prf-save">Save</button></div>';
    draw();document.getElementById('prf-save').onclick=store;
    const body=document.getElementById('prf-body');
    body.onclick=e=>{const a=e.target.closest('[data-prf-add]'),x=e.target.closest('[data-prf-remove]');if(busy||(!a&&!x))return;
      if(a)draft.push(normReferral({id:crypto.randomUUID(),profession:a.dataset.prfAdd,referred_on:TODAY,referred_by:who,seen:false}));else draft.splice(Number(x.dataset.prfRemove),1);say('');draw();};
    body.onchange=e=>{
      if(e.target.name==='prf-pal'){
        const v=e.target.value,old=draft.findIndex(isPalliative);if(busy)return;
        if(!v)draft=draft.filter(r=>!isPalliative(r));
        else{if(old<0)draft.push(normReferral({id:crypto.randomUUID(),profession:PALLIATIVE,seen:false}));const r=draft.find(isPalliative);r.seen=v==='seen';r.seen_by=r.seen?who:'';}
        say('');return;
      }
      const r=draft[Number(e.target.dataset.prf)],f=e.target.dataset.f;if(busy||!r||!f)return;
      if(f==='seen'){r.seen=e.target.checked;r.seen_on=r.seen?TODAY:'';r.seen_by=r.seen?who:'';draw();}else r[f]=e.target.value;say('');};
    modalCloseGuard=()=>!busy&&(same(base,draft)||confirm('Close without saving the referrals?'));
    openMo();
  }
  window.JasonEncounters={autoEntry,open,save,back,topBack,dismiss,saving:()=>!!ctx?.saving,attach,handoverCell,isJason,signedIn,versions,report,diffHTML,applianceHistoryHTML:episodeApplianceHistoryHTML,nilExclusive,changedAppliances,code:encounterCode,stomaName,patientReferrals,referralChipsHTML,normReferral,mergedReferrals,palliative:p=>patientReferrals(p).filter(isPalliative).pop()||null,isPalliative,referralText,openReferrals,setupFields,isFistulaCol,professions:PROFESSIONS,
    get state(){return ctx;},colours:COLOURS,outputs:OUTPUTS,skinProblems:SKIN,healthySkin:HEALTHY_SKIN,rodCapable,options,addOption,loadOptions,isSkinProblem,skinName,
    admission:admissionHTML,admissionPrintHTML,journey,operationsOf,podOn,noVisitReason,nextReviewDue,dayLabel,teachingItems,teachingProgress,progressText,teachLevel};
  window.openEncounter=open;
  const priorSwitch=window.switchTab;
  if(priorSwitch)window.switchTab=function(name){if(name!=='manual'&&document.body.classList.contains('jenc-open')&&!dismiss())return;return priorSwitch.apply(this,arguments);};
  const priorLogout=window.doLogout;
  if(priorLogout)window.doLogout=async function(){if(!dismiss())return;latestByPatient.clear();return priorLogout();};
  window.addEventListener('beforeunload',e=>{if(dirty()){e.preventDefault();e.returnValue='';}});
})();
