/* Free-text clinical review in Complete visit, one editor per stoma.
   Font size, undo/redo and plain-text lists are retained with each review.
   Complication catalogue terms are underlined as mentions, never diagnoses.
   Legacy colour/output/skin/rod assessments remain readable.
   Saved on the appointment (stoma_assessment) as signed versions V1, V2 … —
   {schema:2,current:[rows],versions:[{version,saved_at,author_name,author_email,
   stomas}]}; older visits hold a plain array. It can be edited only on the day
   it was first recorded; edits show in red against the previous version.
   Rod management stays in handover; existing visit rod history is retained. */
(function(){
  'use strict';

  const layoutStyle=document.createElement('style');
  layoutStyle.textContent=`
    #page-patient-record details.pd-section[hidden]{display:none!important}
    #page-patient-record details.pd-section:has(>#pd-communications)>summary{display:none!important}

    #page-patient-record .psm-upcoming-surgery{display:none!important}
    #page-patient-record .pd-planned-dates{font-size:14px;font-weight:700;color:#0d7377;line-height:1.6;padding-top:10px}

    #page-patient-record .pd-identity-surgery{border-top:0!important;padding-top:0!important}

    #page-patient-record .pd-contact-line{font-size:14px;line-height:1.5;color:#1a2e4a;overflow-wrap:anywhere;font-weight:600}
    #page-patient-record .pd-contact-locality{display:flex;gap:7px;align-items:center}
    @media(max-width:650px){#page-patient-record .pd-contact-line{font-size:12px}}

    #page-patient-record .psm-surg-snapshot{display:none!important}
    #page-patient-record .pd-identity-columns{grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;align-items:start!important}
    #page-patient-record .pd-identity-columns>*{min-width:0!important}
    #page-patient-record .pd-identity-columns .psm-name{font-size:clamp(14px,2vw,22px)!important;overflow-wrap:anywhere!important}

    #page-patient-record .pd-identity-name{width:100%;margin:0 0 4px}
    #page-patient-record .pd-identity-columns{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;width:100%;margin-top:14px;padding-top:14px;border-top:1px solid #e2e8f0}
    #page-patient-record .pd-identity-columns dl{display:grid;gap:11px;margin:0}
    #page-patient-record .pd-identity-heading{margin:0 0 11px;font-size:11px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:#0d7377;padding-bottom:6px;border-bottom:1px solid #e9eef2}
    #page-patient-record .pd-identity-clinical{border-left:1px solid #d6dde5;padding-left:24px;min-width:0}
    #page-patient-record .pd-identity-clinical dl{margin-top:0}
    #page-patient-record .pd-identity-field dt{font-size:11px;font-weight:800;text-transform:uppercase;color:#43566b;margin-bottom:3px}
    #page-patient-record .pd-identity-field.pd-fu-next dd{color:#0d7377}#page-patient-record .pd-identity-field.pd-fu-overdue dd{color:#b91c1c}
    #page-patient-record .pd-identity-field dd{margin:0;font-size:14px;line-height:1.5;font-weight:600;color:#1a2e4a;overflow-wrap:anywhere;white-space:pre-wrap}
    #page-patient-record .pd-rod-field dd{white-space:normal}
    #page-patient-record .pd-rod-field.pd-rod-in .pd-rod-value{color:#9a3412}#page-patient-record .pd-rod-field.pd-rod-late .pd-rod-value{color:#b91c1c}#page-patient-record .pd-rod-field.pd-rod-out .pd-rod-value{color:#15803d}
    #page-patient-record .pd-rod-edit{margin-left:6px;padding:2px 10px;border:1px solid #cbd5e1;border-radius:999px;background:#fff;color:#1a2e4a;font:inherit;font-size:12px;font-weight:700;cursor:pointer;vertical-align:1px}
    #page-patient-record .pd-rod-edit:hover{background:#f1f5f9}#page-patient-record .pd-rod-edit:focus-visible{outline:2px solid #2563eb;outline-offset:2px}
    #page-patient-record .pd-identity-surgery{display:grid;gap:12px;padding-top:12px;border-top:1px solid #e2e8f0}
    #page-patient-record .pd-surg-title{font-size:11px;font-weight:900;letter-spacing:.06em;text-transform:uppercase;color:#0d7377}
    #page-patient-record .pd-latest-op{background:#f0fdfa;border:1px solid #99f6e4;border-radius:10px;padding:10px 12px!important}
    #page-patient-record .pd-earlier-stomas{margin-top:10px}#page-patient-record .pd-earlier-stomas>summary{cursor:pointer;font-weight:800;color:#475569;font-size:12.5px}
    @media(max-width:650px){#page-patient-record .pd-identity-columns{grid-template-columns:minmax(0,1fr) minmax(0,1fr)!important;gap:12px!important}#page-patient-record .pd-identity-clinical{padding-left:12px!important}#page-patient-record .pd-identity-columns .psm-head-main{flex-wrap:wrap!important}#page-patient-record .pd-identity-columns .psm-name{font-size:clamp(14px,3.6vw,20px)!important}#page-patient-record .pd-identity-columns .psm-id{font-size:12px!important}#page-patient-record .pd-identity-field dd{font-size:12px!important}#page-patient-record .pd-identity-field dt{font-size:10px!important}#page-patient-record .pd-identity-columns dl{gap:9px!important}}

    #page-patient-record .pd-page .psm-head{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:16px!important;border:1px solid #d6dde5!important;border-radius:10px!important;padding:16px!important;background:#fff!important}
    #page-patient-record .psm-head>.pd-patient-details{width:100%!important;box-sizing:border-box;min-width:0}
    #page-patient-record .psm-head>.pd-patient-details .psm-sec-head{display:none!important}
    #page-patient-record .psm-head>.pd-patient-details .psm-card{border:0!important;box-shadow:none!important;background:transparent!important;padding:0!important}

    /* Compact, responsive patient details at the top of the dashboard. */
    #page-patient-record .pd-page{padding-top:12px!important}
    #page-patient-record .pd-page .psm{gap:12px!important}
    #page-patient-record .pd-page .psm-head{padding:12px 0!important}
    #page-patient-record .pd-page .psm-head-copy{gap:5px!important}
    #page-patient-record .pd-patient-details .psm-sec-head{margin:0 0 6px!important}
    #page-patient-record .pd-patient-details .psm-card{padding:12px 14px!important;margin:0!important}
    #page-patient-record .pd-patient-details .psm-dgrid-flow{display:grid!important;grid-template-columns:repeat(6,minmax(0,1fr))!important;gap:10px 16px!important;align-items:start!important}
    #page-patient-record .pd-patient-details .psm-ditem{grid-column:auto!important;min-width:0!important;gap:3px!important}
    #page-patient-record .pd-patient-details .psm-ditem.wide:not(.psm-loc-item){grid-column:span 2!important;order:2}
    #page-patient-record .pd-patient-details .psm-ditem dd{margin:0!important;font-size:14px!important;line-height:1.45!important;overflow-wrap:anywhere}
    #page-patient-record .pd-patient-details .psm-loc-item{background:transparent!important;border:0!important;padding:0!important;border-radius:0!important}
    #page-patient-record .pd-patient-details .psm-loc-item .psm-loc-name{font-size:14px!important}
    #page-patient-record .pd-patient-details .psm-loc-val{gap:6px!important}
    #page-patient-record .pd-patient-details .psm-audit{margin-top:8px!important;padding-top:6px!important;font-size:11px!important}
    @media(max-width:1000px){#page-patient-record .pd-patient-details .psm-dgrid-flow{grid-template-columns:repeat(3,minmax(0,1fr))!important}}
    @media(max-width:600px){#page-patient-record .pd-patient-details .psm-dgrid-flow{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px 12px!important}#page-patient-record .pd-page .psm-head-main{gap:10px!important}}

    #mb:has(#es-stepper){box-sizing:border-box!important;width:min(960px,calc(100vw - 24px))!important;max-width:calc(100vw - 24px)!important;min-width:0!important;max-height:calc(100dvh - 24px)!important;overflow:auto!important;padding:clamp(14px,3vw,28px)!important}
    #mb:has(#es-stepper) .es-summary,#mb:has(#es-stepper) .es-pane{min-width:0!important;max-width:100%!important;overflow-wrap:anywhere}
    #es-stepper{display:flex!important;overflow-x:auto!important;max-width:100%!important;gap:8px!important}
    #es-stepper .es-step{flex:0 0 auto!important;min-height:48px}
    #mb:has(#es-stepper) .jenc-stoma-grid{grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))!important;min-width:0!important;gap:16px!important}
    #mb:has(#es-stepper) .jenc-stoma-col{box-sizing:border-box!important;width:100%!important;min-width:0!important}
    #mb:has(#es-stepper) .vsr-rich{width:100%!important;box-sizing:border-box!important}
    #mb:has(#es-stepper) .vsr-toolbar>*{min-width:0!important}
    @media(max-width:600px){#mb:has(#es-stepper) .mact{display:flex!important;flex-wrap:wrap!important;gap:12px!important}#mb:has(#es-stepper) .mact button{flex:1 1 100%!important;min-height:48px!important;margin:0!important}#mb:has(#es-stepper) .es-summary-details{grid-template-columns:minmax(90px,32%) minmax(0,1fr)!important}}
    #mb2.vsr-bible{box-sizing:border-box!important;width:min(560px,calc(100vw - 24px))!important;max-width:calc(100vw - 24px)!important;padding:28px!important;max-height:calc(100dvh - 32px)!important;overflow-y:auto!important}
    #mb2.vsr-bible h2{margin:0 0 22px!important;padding:0 0 18px!important;line-height:1.3!important}
    #mb2.vsr-bible>p{margin:0 0 24px!important;line-height:1.65!important}
    #mb2.vsr-bible .fg{display:flex!important;flex-direction:column!important;gap:12px!important;margin:0 0 24px!important;width:100%!important}
    #mb2.vsr-bible .fg label{display:block!important;margin:0!important;line-height:1.5!important}
    #mb2.vsr-bible input{display:block!important;width:100%!important;min-width:0!important;min-height:52px!important;font-size:16px!important;padding:14px!important;box-sizing:border-box!important}
    #mb2.vsr-bible .mact{display:flex!important;gap:14px!important;margin:24px 0 0!important;padding:0!important;background:transparent!important;flex-wrap:wrap!important}
    #mb2.vsr-bible .mact button{min-height:48px!important;margin:0!important;flex:1!important;padding:12px 20px!important}
    #mb2.vsr-bible #vsr-bible-message:empty{display:none!important}
    .vsr-toolbar{gap:10px!important;margin:14px 0 18px!important}
    .vsr-toolbar button{min-height:42px!important;padding:10px 12px!important}
    @media(max-width:600px){#mb2.vsr-bible{padding:24px!important}.vsr-bible .mact{flex-direction:column!important}.vsr-bible .mact button{width:100%!important;flex:auto!important}.vsr-toolbar{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important}.vsr-toolbar label{grid-column:1/-1!important}.vsr-toolbar button{white-space:normal!important}.jenc-stoma-col{min-width:0!important}}
  `;
  layoutStyle.textContent+=`
    .pd-history-focused .doc-status-card,.pd-history-focused .pd-identity-contact>dl,.pd-history-focused .pd-identity-clinical,.pd-history-focused .pd-patient-details>.psm-audit,.pd-history-focused .pd-patient-details>button,.pd-history-focused .psm-head-copy>.psm-sub,.pd-history-focused .psm-head-copy>.psm-status,.pd-history-focused .pd-planned-dates{display:none!important}
    .pd-history-focused .pd-identity-columns{grid-template-columns:minmax(0,1fr)!important}
    .pd-history-focused .psm-head{padding-top:12px!important;padding-bottom:12px!important}
  `;
  document.head.appendChild(layoutStyle);

  // Integrate demographics into the patient identity header after each page render.
  function integratePatientIdentity(){
    const page=document.querySelector('#page-patient-record .pd-page');
    if(!page)return;
    const head=page.querySelector('.psm-head'),details=page.querySelector('.pd-patient-details');
    page.querySelector('.psm-page-bar')?.remove();
    // Remove only the dashboard summary, retaining saved clinical records.
    const complicationCard=page.querySelector('#psm-cmp-card');
    if(complicationCard){
      const heading=complicationCard.previousElementSibling;
      if(heading?.classList.contains('psm-sec-head'))heading.remove();
      complicationCard.remove();
    }
    page.querySelectorAll('#pd-history .psm-next').forEach(card=>card.closest('.psm-card')?.remove());
    // Planned reversal dates are managed only by the combined planning button.
    const outcome=page.querySelector('#psm-outcomes');
    if(outcome){
      const input=outcome.querySelector('#cro-proprev');
      const card=input?.closest('.psm-card');
      if(card){
        const heading=card.previousElementSibling;
        if(heading?.classList.contains('psm-sec-head')&&heading.textContent.trim()==='Reversal planning')heading.remove();
        card.remove();
      }
      const summary=outcome.closest('details.pd-section')?.querySelector(':scope > summary');
      if(summary&&summary.textContent!=='Outcome')summary.textContent='Outcome';
      outcome.querySelectorAll('h3').forEach(heading=>{
        const text=heading.textContent.trim();
        if(text==='Follow-up status')heading.textContent='Outcome';
        if(text==='Change follow-up status')heading.textContent='Change the outcome';
      });
    }
    page.querySelectorAll('.psm-surg-snapshot,.psm-upcoming-surgery').forEach(el=>el.remove());
    const actions=page.querySelector('.pd-home-actions');
    const correspondence=page.querySelector('#pd-communications');
    const correspondenceGroup=correspondence?.closest('details.pd-section');
    if(actions&&correspondenceGroup&&!page.querySelector('#pd-correspondence-button')){
      const button=document.createElement('button');button.id='pd-correspondence-button';button.type='button';button.className='psm-btn';button.textContent='Patient correspondence';button.setAttribute('aria-controls','pd-communications');button.setAttribute('aria-expanded','false');
      correspondenceGroup.hidden=true;
      button.onclick=()=>{
        const show=correspondenceGroup.hidden;
        correspondenceGroup.hidden=!show;correspondenceGroup.open=show;button.setAttribute('aria-expanded',String(show));
        if(show)correspondence.scrollIntoView({behavior:'smooth',block:'nearest'});
      };
      actions.append(button);actions.after(correspondenceGroup);
    }

    if(actions){
      const hasOpenEpisode=typeof clrState!=='undefined'&&typeof openEpisodeIn==='function'&&!!openEpisodeIn(clrState.rows||[]);
      actions.querySelectorAll('button').forEach(button=>{
        const action=button.getAttribute('onclick')||'';
        if(action.includes('openInpatientVisit()')||action.includes("patientDashboardOpen('history')")||button.dataset.episodeBtn){
          // Never hide this button: while an episode is open it says the patient is
          // admitted (on the Handover) and opens that episode; otherwise it admits.
          button.dataset.episodeBtn='1';button.hidden=false;button.style.display='';
          const label=hasOpenEpisode?'🛏 Admitted · view episode':'Open episode';
          if(button.textContent!==label)button.textContent=label;
          button.setAttribute('onclick',hasOpenEpisode?"patientDashboardOpen('history')":'openInpatientVisit()');
          button.title=hasOpenEpisode?'This patient has an open inpatient episode, so they are on the Handover. Discharge them from the Handover to close it.':'Admit this patient: opens a new inpatient episode and puts them on the Handover.';
        }
      });
    }
    if(actions&&!actions.dataset.combinedDates){
      actions.dataset.combinedDates='1';
      const matches=[...actions.querySelectorAll('button')].filter(btn=>{const action=btn.getAttribute('onclick')||'';return action.includes('openSurgeryDateModal')||action.includes("patientDashboardOpen('outcomes')");});
      const plan=document.createElement('button');plan.type='button';plan.className='psm-btn';plan.textContent='📅 Surgery dates';plan.onclick=()=>openCombinedPlanDate();
      // Put the combined "Surgery dates" button where the separate date buttons
      // were (inline), rather than appended on its own row.
      if(matches.length){matches[0].before(plan);matches.forEach(b=>b.remove());}
      else actions.append(plan);
    }
    const currentPatient=typeof clrState!=='undefined'?clrState.patient:null;
    if(head&&currentPatient){
      const values=[currentPatient.upcoming_surgery_date?'Planned surgery: '+fmtShortDate(currentPatient.upcoming_surgery_date):'',currentPatient.proposed_reversal_date?'Planned reversal: '+fmtShortDate(currentPatient.proposed_reversal_date):''].filter(Boolean).join(' · ');
      let dates=head.querySelector('.pd-planned-dates');
      if(values&&!dates){dates=document.createElement('div');dates.className='pd-planned-dates';head.append(dates);}
      if(dates&&dates.textContent!==values)dates.textContent=values;
      if(dates)dates.hidden=!values;
    }
    const overview=page.querySelector('#psm-demographics');
    if(overview&&!overview.dataset.absorbed){
      const history=page.querySelector('#pd-history'),stomas=page.querySelector('#psm-stomas');
      if(history&&stomas){
        overview.dataset.absorbed='1';
        const next=overview.querySelector('.psm-next')?.closest('.psm-card');
        if(next)next.remove();
        const remaining=document.createElement('div');remaining.className='pd-retained-patient-info';
        while(overview.firstChild)remaining.append(overview.firstChild);
        stomas.append(remaining);
        const group=overview.closest('details.pd-section');
        // Retain the panel ID for existing callers, without another overview group.
        overview.hidden=true;page.querySelector('.psm').append(overview);
        if(group)group.remove();
      }
    }
    if(head&&details&&details.parentElement!==head)head.append(details);
    const letter=page.querySelector('.psm-foot button[onclick*="openDischargeLetterFor"]');
    if(actions&&letter){const near=actions.querySelector('#pd-correspondence-button');if(near)near.after(letter);else actions.append(letter);}
    const edit=page.querySelector('.psm-foot button[onclick*="openPatientDatesModal"]');
    if(details&&edit){edit.lastChild.textContent=' Edit details';(head?.querySelector('.psm-identity-row')||details).append(edit);}
    // Keep the "Switch to tele follow-up" (or "In-person follow-up") button beside
    // Edit details in the header, rather than in the home-actions row below.
    const tele=page.querySelector('.pd-home-actions button[onclick*="switchToTeleFollowup"],.pd-home-actions button[onclick*="revertTeleFollowup"]');
    const idRow=head&&head.querySelector('.psm-identity-row');
    if(tele&&idRow){tele.classList.add('psm-btn');idRow.append(tele);}
    // Support referrals (psychologist, dietitian …) made in an encounter show in
    // red in the header, beside Edit details, so they are seen straight away.
    if(idRow&&currentPatient){
      let refs=[];try{refs=window.JasonEncounters&&JasonEncounters.patientReferrals?JasonEncounters.patientReferrals(currentPatient):[];}catch(_){refs=[];}
      const fmt=d=>d&&typeof fmtShortDate==='function'?fmtShortDate(String(d).slice(0,10)):'';
      const html=refs.map(r=>'<span class="pd-referral-chip'+(r.seen?' is-seen':'')+(JasonEncounters.isPalliative?.(r)?' is-palliative':'')+'" title="'+(JasonEncounters.isPalliative?.(r)?'Palliative care':r.referred_by?'Referred by '+r.referred_by:'Support referral')+'">⚑ '+(JasonEncounters.isPalliative?.(r)?JasonEncounters.referralText(r):
        String(r.profession).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))+' referral'+(r.referred_on?' · '+fmt(r.referred_on):'')+(r.seen?' · seen'+(r.seen_on?' '+fmt(r.seen_on):''):''))+'</span>').join('');
      let box=idRow.querySelector('.pd-referral-chips');
      if(html&&!box){box=document.createElement('span');box.className='pd-referral-chips';idRow.append(box);}
      // Sit right after Edit details.
      const ed=idRow.querySelector('button[onclick*="openPatientDatesModal"]');const after=idRow.querySelector('.pd-referral-open')||ed;if(box&&after&&box.previousElementSibling!==after)after.after(box);
      // The button that records them, straight after Edit details (a deceased patient's record is closed).
      if(ed&&!idRow.querySelector('.pd-referral-open')&&typeof patientIsDeceased==='function'&&!patientIsDeceased(currentPatient)&&window.JasonEncounters?.openReferrals){
        const b=document.createElement('button');b.type='button';b.className='psm-btn pd-referral-open';b.textContent='Palliative care & referrals';
        const pid=currentPatient.id;b.onclick=()=>JasonEncounters.openReferrals(pid);ed.after(b);}
      if(box&&box.innerHTML!==html)box.innerHTML=html;
      if(box)box.hidden=!html;
    }
    const historyGroup=page.querySelector('#pd-history')?.closest('details.pd-section');
    if(historyGroup){const sync=()=>page.classList.toggle('pd-history-focused',historyGroup.open);if(!historyGroup.dataset.compactHeader){historyGroup.dataset.compactHeader='1';historyGroup.addEventListener('toggle',sync);}sync();}
    if(!head||!details||details.dataset.twoColumns)return;
    const p=typeof clrState!=='undefined'?clrState.patient:null;if(!p)return;
    details.dataset.twoColumns='1';
    const identity=head.querySelector('.psm-head-main');
    const field=(label,value)=>'<div class="pd-identity-field"><dt>'+htmlSafe(label)+'</dt><dd>'+htmlSafe(String(value||'Not recorded'))+'</dd></div>';
    const audit=details.querySelector('.psm-audit')?.outerHTML||'';
    let surgeries=[];try{surgeries=patientStomaList(p);}catch(_){}
    // The current appliance & accessories per stoma — the newest recorded entry
    // from the same appliance history the Stomas panel shows.
    let applHist=new Map();
    try{if(typeof stomaApplianceHistory==='function'&&typeof clrState!=='undefined'&&clrState&&clrState.available!==false)applHist=stomaApplianceHistory(p,clrState.rows||[],clrState.appts||[]);}catch(_){}
    const applianceFor=uid=>{const latest=(applHist.get(uid)||[])[0];if(!latest)return '';return [...(latest.appliances||[]),...(latest.accessories||[])].filter(n=>n&&n!=='None').join(', ');};
    const latestAppliance=()=>{let best=null;applHist.forEach(list=>{const e=list&&list[0];if(e&&(!best||String(e.date||'')>String(best.date||'')))best=e;});return best?[...(best.appliances||[]),...(best.accessories||[])].filter(n=>n&&n!=='None').join(', '):'';};
    const operation=s=>s.operation||(s.uid==='base'&&typeof patientOperationText==='function'?patientOperationText(p):'')||s.comments||'';
    /* Latest first. The LATEST OPERATION is the most recent of: a stoma formed,
       a refashioning, or a reversal / closure (with what was done). The LATEST
       STOMA is the newest stoma still present (else the newest on record), with
       its own details. Earlier stomas fold away underneath. */
    const day=v=>String(v||'').slice(0,10);
    const sorted=surgeries.slice().sort((a,b)=>day(b.formed_date).localeCompare(day(a.formed_date)));
    const latestStoma=sorted.find(s=>s.present)||sorted[0]||null;
    const ops=[];
    surgeries.forEach(st=>{
      if(st.formed_date)ops.push({date:day(st.formed_date),what:(st.kind==='refashion'?'Refashioning':'Stoma formed')+' · '+(prettyStomaType(st.type)||'Stoma'),text:operation(st),consultant:st.consultant});
      if(st.reversal_date)ops.push({date:day(st.reversal_date),what:'Reversal / closure · '+(prettyStomaType(st.type)||'Stoma'),text:st.reversal_notes||'',consultant:''});
    });
    try{(typeof stomaOperationHistory==='function'?stomaOperationHistory(p):[]).forEach(ev=>{
      if(!ev||!ev.date)return;const d=day(ev.date);
      const same=ops.find(o=>o.date===d);
      if(same){if(!same.text&&ev.operation)same.text=ev.operation;return;}
      ops.push({date:d,what:{new:'Stoma formed',reversal:'Reversal / closure',refashion:'Refashioning'}[ev.kind]||'Operation',text:ev.operation||'',consultant:''});
    });}catch(_){}
    // Newest first; on the SAME day the operation that formed a stoma leads — a
    // closure that day (e.g. the old stoma taken down while a new one is made)
    // is part of that same operation, not the operation itself.
    const rank=o=>/^(Stoma formed|Refashioning)/.test(o.what)?0:1;
    ops.sort((a,b)=>b.date.localeCompare(a.date)||rank(a)-rank(b));
    const latestOp=ops[0]||null;
    const alsoSameDay=latestOp?ops.filter(o=>o!==latestOp&&o.date===latestOp.date).map(o=>[o.what,o.text].filter(Boolean).join(' — ')):[];
    // The rod sits on the stoma it belongs to (index.html rodProfileFieldHTML):
    // in place with its removal date, or removed, with Edit for corrections.
    const rodLine=st=>{try{return typeof rodProfileFieldHTML==='function'?rodProfileFieldHTML(p,st):'';}catch(_){return '';}};
    // Earlier stomas leave out the appliance: it belongs with the latest operation.
    const stomaBlock=(st,title,extra,noAppliance)=>'<div class="pd-identity-surgery">'+(title?'<div class="pd-surg-title">'+htmlSafe(title)+'</div>':'')+field('Consultant',st.consultant)+field('Surgery date (performed)',st.formed_date?fmtShortDate(st.formed_date):'')+field('Stoma type',st.type)+field('Operation performed',operation(st))+(extra||'')+rodLine(st)+(noAppliance?'':field('Current appliance & accessories',st.present===false?'Stoma no longer present':applianceFor(st.uid)))+'</div>';
    const earlier=sorted.filter(st=>st!==latestStoma);
    const opBlock=latestOp?'<div class="pd-identity-surgery pd-latest-op"><div class="pd-surg-title">Latest operation</div>'
      +field('Date',fmtShortDate(latestOp.date))+field('Operation',[latestOp.what,latestOp.text].filter(Boolean).join(' — '))
      +(latestOp.consultant?field('Consultant',latestOp.consultant):'')
      +(alsoSameDay.length?field('Also in this operation',alsoSameDay.join('; ')):'')+'</div>':'';
    // When the latest operation IS the forming of the latest stoma, one block says both.
    const sameEvent=latestOp&&latestStoma&&latestOp.date===day(latestStoma.formed_date)&&/^(Stoma formed|Refashioning)/.test(latestOp.what);
    const surgical=surgeries.length
      ? (sameEvent?'':opBlock)+stomaBlock(latestStoma,(sameEvent?'Latest operation & stoma':'Latest stoma')+(latestStoma.present?'':' (no stoma present now)'),
          sameEvent&&alsoSameDay.length?field('Also in this operation',alsoSameDay.join('; ')):'')
        +(earlier.length?'<details class="pd-earlier-stomas"><summary>Earlier stomas ('+earlier.length+')</summary>'+earlier.map(st=>stomaBlock(st,'','',true)).join('')+'</details>':'')
      : field('Surgery date (performed)',p.surgery_date?fmtShortDate(p.surgery_date):'')+field('Stoma type',p.stoma_type)+field('Operation performed',p.procedure_performed||p.findings)+field('Current appliance & accessories',latestAppliance());
    const fuSum=window.patientFollowupSummary&&String(window.patientFollowupSummary.patientId)===String(p.id)?window.patientFollowupSummary.items:[];
    const followupFields=fuSum.map(it=>'<div class="pd-identity-field pd-fu-field'+(it.tone?' pd-fu-'+it.tone:'')+'"><dt>'+htmlSafe(it.label)+'</dt><dd>'+htmlSafe(it.value)+'</dd></div>').join('');
    const dob=p.date_of_birth?String(p.date_of_birth).slice(0,10).split('-').reverse().join('/'):'';
    const localityDd='<dd class="pd-contact-locality">'+(p.locality&&typeof localityFlagHTML==='function'?localityFlagHTML(p.locality,'small',false):'')+'<span>'+htmlSafe(p.locality||'Not recorded')+'</span></dd>';
    details.innerHTML='<div class="pd-identity-name"></div>'
      +'<div class="pd-identity-columns">'
      +'<div class="pd-identity-contact"><h4 class="pd-identity-heading">Patient details</h4><dl>'
        +field('Address',p.address)
        +'<div class="pd-identity-field"><dt>Locality</dt>'+localityDd+'</div>'
        +field('Telephone',p.phone_number)
        +field('Date of birth',dob)
        +(typeof patientTreatmentSummary==='function'&&patientTreatmentSummary(p)?'<div class="pd-identity-field pd-treatment-field"><dt>Treatment</dt><dd>'+htmlSafe(patientTreatmentSummary(p))+'</dd></div>':'')
        +followupFields
      +'</dl></div>'
      // 2027: the complications stand here, always in view.
      +(window.ComplicationFlow?.asks()?'<section class="pd-cf" aria-label="Complications"><h4 class="pd-identity-heading">Complications</h4><div class="pd-cf-list"></div></section>':'')
      +'<div class="pd-identity-clinical"><h4 class="pd-identity-heading">Surgical details</h4><dl>'+surgical+'</dl></div>'
      +'</div>'+audit;
    if(identity)details.querySelector('.pd-identity-name').append(identity);
    if(typeof drawProfileComplications==='function')drawProfileComplications();
    // Already in the name row: it stays first there, before the referrals button and tags.
    if(edit&&!edit.closest('.psm-identity-row'))(head.querySelector('.psm-identity-row')||details).append(edit);
  }
  const identityObserver=new MutationObserver(()=>integratePatientIdentity());
  function watchPatientIdentity(){
    const page=document.getElementById('page-patient-record');
    if(page){identityObserver.observe(page,{childList:true,subtree:true});integratePatientIdentity();}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',watchPatientIdentity,{once:true});else watchPatientIdentity();

  // Consultant belongs to the stoma's operation. Additional stomas do not inherit
  // a patient-level consultant unless they were formed in that same initial surgery.
  const originalStomaList=window.patientStomaList;
  window.patientStomaList=function(p){
    const rows=originalStomaList(p);
    const list=v=>{if(typeof v==='string'){try{v=JSON.parse(v);}catch(_){v=[];}}return Array.isArray(v)?v:[];};
    return rows.map(st=>{
      if(st.slot==='base')return {...st,consultant:p.consultant||null};
      const [kind,uid]=String(st.slot||'').split(':');
      const col={initial:'initial_stomas',refashion:'extra_refashionings',later:'extra_stomas'}[kind];
      const raw=list(p[col]).find(x=>String(x.uid||'')===uid);
      const consultant=raw&&Object.prototype.hasOwnProperty.call(raw,'consultant')?raw.consultant:(kind==='initial'?p.consultant:null);
      return {...st,consultant:consultant||null};
    });
  };
  const originalOpenStoma=window.openStomaModal;
  window.openStomaModal=async function(patientId,slot){
    const result=await originalOpenStoma(patientId,slot);
    if(typeof stomaModalCtx==='undefined'||String(stomaModalCtx?.patientId)!==String(patientId)||stomaModalCtx?.slot!==slot)return result;
    const anchor=document.getElementById('sm-operation');if(!anchor||document.getElementById('sm-consultant'))return result;
    const st=stomaBySlot(stomaModalCtx.pat,slot),field=document.createElement('div');field.className='fg';
    field.innerHTML='<label for="sm-consultant">Consultant for this stoma / operation</label><input id="sm-consultant" type="text" autocomplete="off">';
    field.querySelector('input').value=st?.consultant||'';
    anchor.closest('.fg')?.before(field);
    // The form's "as opened" picture was taken before this box existed; retake it
    // so Cancel does not report unsaved changes when nothing was typed.
    if(typeof stomaModalSnapshot==='function')stomaModalCtx.opened=stomaModalSnapshot();
    return result;
  };
  const originalReadStoma=window.readStomaModal;
  window.readStomaModal=function(){const f=originalReadStoma();const input=document.getElementById('sm-consultant');if(input)f.consultant=input.value.trim()||null;return f;};
  const originalStomaPayload=window.stomaPayloadFor;
  window.stomaPayloadFor=function(p,slot,f){
    const payload=originalStomaPayload(p,slot,f);
    if(!payload||!Object.prototype.hasOwnProperty.call(f,'consultant'))return payload;
    if(slot==='base'){payload.consultant=f.consultant;return payload;}
    const [kind,uid]=slot.split(':'),col={initial:'initial_stomas',refashion:'extra_refashionings',later:'extra_stomas'}[kind];
    if(col&&Array.isArray(payload[col]))payload[col]=payload[col].map(st=>String(st.uid||'')===uid?{...st,consultant:f.consultant}:st);
    return payload;
  };

  function openCombinedPlanDate(){
    const p=clrState.patient;if(!p)return;
    const box=document.getElementById('mb');box.className='mb';
    const reversal=typeof canPlanReversal==='function'&&canPlanReversal(p);
    box.innerHTML='<h2>Surgery dates</h2><div class="fg"><label for="pd-plan-kind">Date type</label><select id="pd-plan-kind"><option value="surgery">Surgery</option>'+(reversal?'<option value="reversal">Planned reversal</option>':'')+'</select></div><div class="fg"><label for="pd-plan-date">Planned date</label><input type="date" id="pd-plan-date"></div><p>The saved date appears on the patient profile. Added one by mistake? Use <b>🗑 Delete date</b> to remove it.</p><div id="pd-plan-error" role="status"></div><div class="mact"><button type="button" class="btn-cancel" id="pd-plan-close">Cancel</button><button type="button" class="btn-cancel" id="pd-plan-delete" style="color:#b91c1c;border-color:#fca5a5" hidden>🗑 Delete date</button><button type="button" class="btn-save" id="pd-plan-save">Save date</button></div>';
    const kind=document.getElementById('pd-plan-kind'),date=document.getElementById('pd-plan-date'),save=document.getElementById('pd-plan-save');
    const del=document.getElementById('pd-plan-delete');
    const saved=()=>(kind.value==='surgery'?p.upcoming_surgery_date:p.proposed_reversal_date)||'';
    // The Delete button only shows when a date is saved for the selected type.
    const fill=()=>{date.value=saved();del.hidden=!saved();};
    kind.onchange=fill;fill();document.getElementById('pd-plan-close').onclick=()=>closeModal();
    del.onclick=()=>{
      const label=kind.value==='reversal'?'planned reversal':'surgery';
      if(!confirm('Delete the '+label+' date ('+(typeof fmtShortDate==='function'?fmtShortDate(saved()):saved())+') from this patient?'))return;
      date.value='';save.onclick();
    };
    save.onclick=async()=>{
      const field=kind.value==='reversal'?'proposed_reversal_date':'upcoming_surgery_date',value=date.value||null;
      if(typeof plannedDateConfirmed==='function'&&!plannedDateConfirmed(value,kind.value==='reversal'?'planned reversal':'surgery'))return;
      save.disabled=true;del.disabled=true;
      try{
        const result=await updatePatientTolerant(p.id,{[field]:value});
        if(result.error)throw result.error;
        if(result.dropped?.includes(field))throw new Error('The selected date could not be saved. Please contact the app administrator.');
        p[field]=value;
        try{await refreshReminders();}catch(_){}
        closeModal();await openPatientRecord(p.id,{fromBack:true});
      }catch(e){document.getElementById('pd-plan-error').textContent='Could not save: '+(e.message||e);}
      finally{save.disabled=false;del.disabled=false;}
    };
    openMo();
  }
  const HEALTHY='Healthy skin',NOT_ASSESSED='Not assessed — flange in situ';
  const FALLBACK={colour:['Healthy pink','Dusky','Aubergine colour','Necrotic'],
    output:['Nil','Flatus present','Bilious effluent','Liquid stools','Semi-formed stools','Blood','Hemoserous fluid'],
    skin:[HEALTHY,'Irritation','Excoriation','Fungal infection','Psoriasis','Eczema','Dermatitis','Metaplasia','Ulcerated','Varices','Bluish discolouration']};
  let draft=null,host=null;
  const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const copy=x=>JSON.parse(JSON.stringify(x));
  const list=x=>Array.isArray(x)?x:[];
  const lower=x=>String(x||'').trim().toLowerCase();
  const JE=()=>window.JasonEncounters;
  const options=field=>JE()?.options?JE().options(field):FALLBACK[field];
  const skinName=t=>JE()?.skinName?JE().skinName(t):(options('skin').find(k=>lower(k)===lower(t))||'');
  const isSkinProblem=t=>JE()?.isSkinProblem?JE().isSkinProblem(t):(!!skinName(t)&&lower(t)!==lower(HEALTHY));
  // Older visit reviews can still display the rod information recorded then.
  const rodCapable=type=>typeof stomaTypeCanHaveRod==='function'?stomaTypeCanHaveRod(type):/loop|transverse/i.test(String(type||''));
  // Copy only fields already saved on this visit; new visits record no rod decision.
  const rodHistory=s=>({...(s.rod!==undefined?{rod:copy(s.rod)}:{}),
    ...(typeof s.rod_asked==='boolean'?{rod_asked:s.rod_asked}:{})});
  const today=()=>typeof TODAY==='string'?TODAY:new Date().toISOString().slice(0,10);
  const enabled=()=>typeof isEncounterUser==='function'&&isEncounterUser();
  const titleCase=x=>String(x||'Stoma').replace(/(^|[\s\-\/(])([a-z])/g,(m,a,b)=>a+b.toUpperCase());
  function nameOf(s,all){
    if(JE()?.stomaName)return JE().stomaName(s,all);
    const t=titleCase(s?.type),twins=list(all).filter(x=>titleCase(x.type)===t);
    return twins.length>1?t+' ('+(twins.indexOf(s)+1)+')':t;
  }
  function stored(v){if(typeof v==='string'){try{v=JSON.parse(v);}catch(_){v=null;}}return v;}
  function rowsOf(v){v=stored(v);return Array.isArray(v)?v:list(v?.current);}
  const parseList=rowsOf;
  const maltaDay=x=>{const v=String(x||'');if(/^\d{4}-\d{2}-\d{2}$/.test(v))return v;try{return new Date(v).toLocaleDateString('en-CA',{timeZone:'Europe/Malta'});}catch(_){return v.slice(0,10);}};
  function versionsOf(appt){
    const v=stored(appt?.stoma_assessment);
    if(Array.isArray(v))return v.length?[{version:1,saved_at:appt?.outcome_recorded_at||appt?.appt_date||'',author_name:appt?.outcome_recorded_by_name||'',author_email:appt?.outcome_recorded_by_email||'',stomas:v}]:[];
    return list(v?.versions);
  }
  // A visit review can be edited only on the day it was first recorded.
  function recordedDay(appt){const vs=versionsOf(appt);return vs.length?maltaDay(vs[0].saved_at||appt?.appt_date):'';}
  function editableToday(appt){const day=recordedDay(appt);return !day||day===today();}
  const rodText=r=>r?.status==='In place'?'Present'+(r.due?' · removal '+r.due:''):r?.status==='Removed'?'Removed'+(r.removed?' '+r.removed:''):'Not present';
  function seed(appt,p){
    const date=String(appt?.appt_date||today()).slice(0,10);
    let present=[];
    try{present=stomasPresentOn(p,date).filter(s=>!s.ended||String(s.ended)>date);}catch(_){}
    const prior=parseList(appt?.stoma_assessment);
    // Stomas recorded on the visit before stay, even if the stoma list changed since.
    prior.forEach(x=>{if(x?.uid&&!present.some(s=>s.uid===x.uid))present.push({uid:x.uid,type:x.type});});
    let comps=[];try{comps=typeof parseComplications==='function'?parseComplications(p):[];}catch(_){}
    if(!present.length)present.push({uid:"unassigned",type:"Clinical review"});
    return present.map(s=>{
      const was=prior.find(x=>x.uid===s.uid)||{};
      // An open skin complication on this stoma pre-fills the skin finding.
      const openSkin=[...new Set(comps.filter(c=>c.status!=='resolved'&&isSkinProblem(c.text)&&(c.stoma_uid===s.uid||(!c.stoma_uid&&!c.stoma&&present.length===1))).map(c=>skinName(c.text)))];
      const skin=was.skin?copy(was.skin):{status:'',problems:[]};
      return {uid:s.uid,type:s.typeLabel||s.type||was.type||'Stoma',colour:was.colour||'',output:list(was.output),skin,
        ...rodHistory(was),notes:was.notes||'',notes_font_size:Number(was.notes_font_size)||14,
        ...(list(was.complications_no).length?{complications_no:list(was.complications_no).map(String)}:{})};
    });
  }
  async function mount(el,{appt,patient,resume}={}){
    host=el||null;if(!host)return;
    // Patient complications are managed from the patient record, outside this review.
    host.closest('#es-pane-2')?.querySelectorAll('details').forEach(section=>{
      if(section.querySelector('summary')?.textContent.trim()==='Recorded patient complications')section.remove();
    });
    if(!enabled()){host.innerHTML='';return;}
    // Returning from the appliance picker rebuilds the modal; keep what was typed.
    if(!(resume&&draft&&draft.apptId===String(appt?.id))){
      const vs=versionsOf(appt);
      histories.clear();
      draft={apptId:String(appt?.id||''),patientId:String(patient?.id||''),stomas:seed(appt,patient),versions:copy(vs),
        locked:!editableToday(appt),day:recordedDay(appt),compare:vs.length?copy(list(vs[vs.length-1].stomas)):null,signer:''};
    }
    know(patient);
    if(!host.dataset.vsrBound){host.dataset.vsrBound='1';host.addEventListener('change',change);host.addEventListener('input',input);host.addEventListener('click',click);host.addEventListener('keydown',e=>{if(e.target.dataset?.vsr==='notes'&&(e.ctrlKey||e.metaKey)&&['z','y'].includes(e.key.toLowerCase())){e.preventDefault();command(e.key.toLowerCase()==='y'||e.shiftKey?'redo':'undo',find(e.target),e.target);}});}
    draft.stomas.forEach(history);
    render();
    const mine=draft,loads=[];
    if(typeof loadComplicationTypes==='function')loads.push(Promise.resolve(loadComplicationTypes()).catch(()=>false));
    if(JE()?.loadOptions)loads.push(Promise.resolve(JE().loadOptions()).catch(()=>false));
    // The automatic signature: the signed-in nurse's name.
    if(typeof getCurrentUserForAudit==='function')loads.push(Promise.resolve(getCurrentUserForAudit()).then(u=>{mine.signer=(typeof attDisplayName==='function'?attDisplayName(u):'')||u?.email||'';}).catch(()=>{}));
    await Promise.all(loads);
    if(draft===mine&&host?.isConnected!==false){if(host.contains(document.activeElement)&&document.activeElement?.dataset?.vsr==='notes'){refreshHighlights();askAll();}else render();}
  }
  function field(label,inner){return '<div class="jenc-field"><label>'+esc(label)+'</label>'+inner+'</div>';}
  const addBtn=(f,ref)=>'<button type="button" class="jenc-add-opt" data-vsr-add="'+f+'"'+ref+'>＋ Add other…</button>';
  // Picked values; with an earlier version, new ones are red and removed ones struck through.
  function listText(values,oldValues){
    const shown=values.map(v=>oldValues&&!oldValues.includes(v)?'<span class="jenc-change">'+esc(v)+'</span>':esc(v));
    if(oldValues)oldValues.filter(v=>!values.includes(v)).forEach(v=>shown.push('<del class="jenc-deleted">'+esc(v)+'</del>'));
    return shown.join(', ');
  }
  function menu(kind,values,choices,ref,placeholder,oldValues){
    const opts=[...new Set(choices.concat(values))];
    return '<details class="jenc-multi"><summary>'+((values.length||oldValues?.length)?listText(values,oldValues):placeholder)+'</summary><div class="jenc-menu">'+
      opts.map(v=>'<label><input type="checkbox" data-vsr="'+kind+'"'+ref+' value="'+esc(v)+'"'+(values.includes(v)?' checked':'')+'>'+esc(v)+'</label>').join('')+addBtn(kind,ref)+'</div></details>';
  }
  const skinValues=k=>k?.status==='Healthy'?[HEALTHY]:k?.status==='Not assessed'?[NOT_ASSESSED]:list(k?.problems);
  function terms(){
    const names=typeof complicationTypesList!=='undefined'?complicationTypesList:[];
    return [...new Set(names.concat(['Prolapse','Retraction','Stenosis','Mucocutaneous separation','Parastomal hernia','High output','Bleeding','Granuloma','Dermatitis','Excoriation','Necrosis','Fungal infection']))].filter(Boolean).sort((a,b)=>b.length-a.length);
  }
  function highlighted(text){
    const choices=terms().map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
    if(!choices.length)return esc(text);
    const re=new RegExp('(?<![\\p{L}\\p{N}_])('+choices.join('|')+')(?![\\p{L}\\p{N}_])','giu');
    let out='',last=0;
    for(const m of String(text).matchAll(re)){out+=esc(String(text).slice(last,m.index))+'<span class="vsr-term">'+esc(m[0])+'</span>';last=m.index+m[0].length;}
    return out+esc(String(text).slice(last));
  }
  // The light markup the formatting buttons insert, kept as plain text in the
  // record (so diffs and signatures are unaffected) and rendered to HTML only in
  // the read-only "what was written" view. A fixed colour set — no arbitrary CSS.
  const NOTE_COLOURS={red:'#dc2626',orange:'#d97706',green:'#16a34a',blue:'#2563eb',purple:'#7c3aed'};
  // Turn the markers into HTML. Used on already-escaped text (formatNotes) and on
  // already-HTML diff output (renderMarkersInHtml), so colours / bold / italic /
  // underline show wherever a review is shown — including the "show changes" diff.
  function applyMarkers(html){
    html=html.replace(/\{(red|orange|green|blue|purple)\}([\s\S]*?)\{\/\1\}/g,(m,c,inner)=>'<span style="color:'+NOTE_COLOURS[c]+'">'+inner+'</span>');
    html=html.replace(/\*\*([\s\S]+?)\*\*/g,'<strong>$1</strong>');
    html=html.replace(/__([\s\S]+?)__/g,'<u>$1</u>');
    html=html.replace(/\*([^*\n]+?)\*/g,'<em>$1</em>');
    return html;
  }
  function formatNotes(text){return applyMarkers(highlighted(text));}   // escapes, then renders markers
  function renderMarkersInHtml(html){return applyMarkers(String(html||''));}   // diff output is already escaped
  // ── Rich-text editor ↔ marker storage ──────────────────────────────────
  // The editor is a real contenteditable surface, so bold / italic / underline
  // show as formatted text (no ** or __ visible) with a normal caret and the
  // toolbar buttons light up. Notes are still STORED as lightweight markers
  // (**bold**, *italic*, __underline__, {red}…{/red}) so the saved view, diffs,
  // versions and the profile history keep working unchanged — we convert on the
  // way into the editor and back out of it.
  function markersToHtml(text){
    let html=esc(String(text||''));
    html=html.replace(/\{(red|orange|green|blue|purple)\}([\s\S]*?)\{\/\1\}/g,(m,c,inner)=>'<span style="color:'+NOTE_COLOURS[c]+'">'+inner+'</span>');
    html=html.replace(/\*\*([\s\S]+?)\*\*/g,'<b>$1</b>');
    html=html.replace(/__([\s\S]+?)__/g,'<u>$1</u>');
    html=html.replace(/\*([^*\n]+?)\*/g,'<i>$1</i>');
    return html.replace(/\n/g,'<br>');
  }
  function colourRgb(c){
    c=String(c||'').trim();let m=c.match(/^#([0-9a-fA-F]{6})$/);
    if(m){const n=parseInt(m[1],16);return [(n>>16)&255,(n>>8)&255,n&255];}
    m=c.match(/rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/);return m?[+m[1],+m[2],+m[3]]:null;
  }
  const COLOUR_RGB=Object.keys(NOTE_COLOURS).map(k=>({k,rgb:colourRgb(NOTE_COLOURS[k])}));
  function colourKeyOf(node){
    // Read the colour from a style (foreColor with CSS) or a legacy <font color> attribute.
    const c=(node.style&&node.style.color)||(node.getAttribute&&node.getAttribute('color'))||'';const rgb=colourRgb(c);if(!rgb)return '';
    const hit=COLOUR_RGB.find(x=>x.rgb&&x.rgb[0]===rgb[0]&&x.rgb[1]===rgb[1]&&x.rgb[2]===rgb[2]);return hit?hit.k:'';
  }
  // Walk the editor DOM back to marker text: every text node is kept verbatim,
  // known formatting tags become markers, unknown tags pass through their text —
  // so wording can never be lost in the round-trip.
  function htmlToMarkers(root){
    const walk=node=>{let s='';node.childNodes.forEach(ch=>{
      if(ch.nodeType===3){s+=ch.nodeValue.replace(/ /g,' ');return;}
      if(ch.nodeType!==1)return;
      const tag=ch.nodeName.toLowerCase();
      if(tag==='br'){s+='\n';return;}
      const inner=walk(ch);
      if(tag==='b'||tag==='strong')s+=inner?'**'+inner+'**':'';
      else if(tag==='i'||tag==='em')s+=inner?'*'+inner+'*':'';
      else if(tag==='u')s+=inner?'__'+inner+'__':'';
      else if(tag==='span'||tag==='font'){
        // Chrome's styleWithCSS writes bold/italic/underline as span styles, not
        // tags: read those too, or the formatting is silently lost on save.
        let out=inner;const st=ch.style||{};
        if(out){
          if(/^(bold|[6-9]00)$/.test(String(st.fontWeight||'')))out='**'+out+'**';
          if(String(st.fontStyle||'')==='italic')out='*'+out+'*';
          if(/underline/.test(String(st.textDecoration||st.textDecorationLine||'')))out='__'+out+'__';
          const col=colourKeyOf(ch);if(col)out='{'+col+'}'+out+'{/'+col+'}';
        }
        s+=out;}
      else if(tag==='div'||tag==='p'||tag==='li'){if(s&&!s.endsWith('\n'))s+='\n';s+=inner;}
      else s+=inner;
    });return s;};
    return walk(root).replace(/\n$/,'');
  }
  function columnHTML(s,all){
    const ref=' data-uid="'+esc(s.uid)+'"';
    return '<div class="jenc-stoma-col"><h4 class="jenc-stoma-title">'+esc(nameOf(s,all))+'</h4>'+
      '<div class="vsr-toolbar" role="toolbar" aria-label="Clinical review formatting">'+
      '<label>Font size <select data-vsr="font"'+ref+' aria-label="Font size">'+[12,14,16,18,20,24].map(n=>'<option'+(n===s.notes_font_size?' selected':'')+'>'+n+'</option>').join('')+'</select></label>'+
      ['bold','italic','underline','undo','redo','bullets','numbered','proofread'].map(k=>{
        const L={bold:'<b>B</b>',italic:'<i>I</i>',underline:'<u>U</u>',undo:'↶ Undo',redo:'↷ Redo',bullets:'• Bullets',numbered:'1. Numbered list',proofread:'✓ Proofread'};
        const T={bold:'Bold',italic:'Italic',underline:'Underline',proofread:'Check spelling, grammar & wording (offline — nothing leaves the app). Right-click an underlined word for quick fixes.'};
        return '<button type="button" data-vsr-command="'+k+'"'+(T[k]?' title="'+T[k]+'" aria-label="'+T[k]+'"':'')+ref+'>'+L[k]+'</button>';
      }).join('')+
      '<label>Colour <select data-vsr="textcolour"'+ref+' aria-label="Text colour"><option value="">— colour —</option>'+Object.keys(NOTE_COLOURS).map(c=>'<option value="'+c+'">'+c.charAt(0).toUpperCase()+c.slice(1)+'</option>').join('')+'</select></label>'+'</div>'+
      '<label>Clinical review — free text</label>'+
      '<div class="vsr-rich" contenteditable="true" data-vsr="notes"'+ref+' role="textbox" aria-multiline="true" aria-label="'+esc(nameOf(s,all))+' clinical review" spellcheck="true" data-placeholder="Write the clinical review, observations and care provided…" style="--vsr-font:'+s.notes_font_size+'px">'+markersToHtml(s.notes||'')+'</div>'+
      (CF()?'<div class="vsr-cf"'+ref+'></div>':'')+
      '<div class="jenc-previous vsr-note-diff"'+ref+'>'+noteDiff(s)+'</div></div>';
  }
  /* 2027: a complication word in a stoma's text asks "is this a complication?" under that text
     (assets/complication-flow.js). The answers stay with what is typed and are saved with the visit;
     no question has to be answered. The current version shows nothing here. */
  const CF=()=>{const f=window.ComplicationFlow;return f&&f.asks()?f:null;};
  const LATER='when you save the visit',LOOSE='loose';
  // What the patient's profile lists now, and the stomas its entries name.
  function know(patient){
    if(!draft||!CF())return;
    let comps=[],stomas=[];
    try{comps=parseComplications(patient);}catch(_){}
    try{stomas=patientStomaList(patient).map(s=>({uid:s.uid,slot:s.slot,number:s.number}));}catch(_){}
    draft.known={comps,stomas};
  }
  const uidOf=s=>s.uid==='unassigned'?'':s.uid;
  function answersOf(key){
    const all=draft.answers=draft.answers||{};
    if(!all[key])all[key]=CF().answers({no:draft.stomas.find(s=>s.uid===key)?.complications_no});
    return all[key];
  }
  // Open on the profile for one stoma ('' = its stoma was not recorded).
  function openOn(uid){
    const k=draft.known||{comps:[],stomas:[]};
    return k.comps.filter(c=>c.status!=='resolved'&&CF().ownerOf(c,k.stomas)===uid&&(uid||CF().loose(c)||!k.stomas.length)).map(c=>({id:c.id,text:c.text,uid,date:CF().noted(c).date}));
  }
  const openUnder=s=>openOn(uidOf(s)).concat(draft.stomas.length===1&&uidOf(s)?openOn(''):[]);
  function linesOf(s,more){
    const names=terms(),text=String(s.notes||'');
    return {words:CF().words(text,names),mentioned:CF().mentioned(text,names),stomas:[{uid:uidOf(s),label:nameOf(s,draft.stomas)}],
      open:openUnder(s),a:answersOf(s.uid),everyOpen:true,later:LATER,...more};
  }
  function askUnder(s){
    if(!draft||!draft.stomas.includes(s))return;   // the visit was saved or left before the lines followed the typing
    const place=CF()&&host&&[...host.querySelectorAll('.vsr-cf')].find(x=>x.dataset.uid===s.uid);if(!place)return;
    CF().draw(place,linesOf(s,{act:(kind,x)=>{CF().answer(answersOf(s.uid),kind,x);askUnder(s);}}));
  }
  // On the profile without a stoma, for a patient who has more than one: once, under all the texts.
  function askLoose(){
    const place=CF()&&host?.querySelector('.vsr-cf-loose');if(!place)return;
    CF().draw(place,{words:[],stomas:draft.stomas.map(s=>({uid:uidOf(s),label:nameOf(s,draft.stomas)})),open:openOn(''),a:answersOf(LOOSE),everyOpen:true,later:LATER,
      act:(kind,x)=>{CF().answer(answersOf(LOOSE),kind,x);askLoose();}});
  }
  function askAll(){if(CF()&&draft&&!draft.locked){draft.stomas.forEach(askUnder);askLoose();}}
  const askSoon=s=>{const place=CF()&&[...host.querySelectorAll('.vsr-cf')].find(x=>x.dataset.uid===s.uid);if(place)CF().soon(place,()=>askUnder(s));};
  // Before saving: the questions nobody answered yet, in `el`; `after` runs when one is answered.
  function askAgain(el,after){
    if(!el)return;el.textContent='';
    if(!CF()||!draft||draft.locked)return;
    draft.stomas.forEach(s=>{
      const place=document.createElement('div'),go=()=>CF().draw(place,linesOf(s,{only:'ask',where:draft.stomas.length>1?nameOf(s,draft.stomas):'',
        act:(kind,x)=>{CF().answer(answersOf(s.uid),kind,x);go();askUnder(s);if(after)after();}}));
      el.appendChild(place);go();
    });
  }
  // The answers of this visit: what the patient's list has to take in, and one line for each. null when there are none.
  function complicationsFor(apptId){
    if(!CF()||!draft||draft.locked||draft.apptId!==String(apptId)||!draft.answers)return null;
    const all=Object.values(draft.answers),add=all.flatMap(a=>a.yes),resolve=all.flatMap(a=>a.resolved),many=draft.stomas.length>1;
    if(!add.length&&!resolve.length)return null;
    const at=uid=>{const s=many&&draft.stomas.find(x=>uidOf(x)===uid);return s?' · '+nameOf(s,draft.stomas):'';};
    const was=resolve.map(id=>(draft.known?.comps||[]).find(c=>String(c.id)===id)).filter(Boolean);
    return {change:{add,resolve},known:draft.known||{comps:[],stomas:[]},
      lines:add.map(y=>({name:y.text+at(y.uid),text:'new, on the patient’s profile'})).concat(was.map(c=>({name:c.text+at(CF().ownerOf(c,draft.known.stomas)),text:'resolved'})))};
  }
  function editorFor(ref){return ref.closest('.jenc-stoma-col')?.querySelector('.vsr-rich[data-vsr="notes"]');}
  function syncDiff(s){const d=[...host.querySelectorAll('.vsr-note-diff')].find(x=>x.dataset.uid===s.uid);if(d)d.innerHTML=noteDiff(s);}
  function placeCaretEnd(el){try{const r=document.createRange();r.selectNodeContents(el);r.collapse(false);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(r);}catch(_){}}
  const histories=new Map();
  function history(s){const key=draft.apptId+':'+s.uid;if(!histories.has(key))histories.set(key,{items:[s.notes||''],at:0});return histories.get(key);}
  function remember(s){const h=history(s);if(h.items[h.at]===s.notes)return;h.items=h.items.slice(0,h.at+1);h.items.push(s.notes);h.at++;}
  function command(k,s,el){
    if(!el)return;el.focus();
    if(k==='undo'||k==='redo'){
      const h=history(s);h.at=Math.max(0,Math.min(h.items.length-1,h.at+(k==='undo'?-1:1)));
      s.notes=h.items[h.at];el.innerHTML=markersToHtml(s.notes);placeCaretEnd(el);
    }else if(k==='bullets'||k==='numbered'){
      // Bullets / numbers are kept as plain-text line prefixes ("• " / "1. ") so
      // they show and persist everywhere the note is rendered (editor, saved
      // view, diffs, profile). The marker store has no list element, and real
      // <ul>/<ol> from execCommand were dropped on the round-trip and hidden by
      // the modal's inherited list-style.
      insertListPrefix(el,k);
      s.notes=htmlToMarkers(el);remember(s);
    }else{
      // Real editing commands on the contenteditable — bold/italic/underline toggle the selection.
      const cmd={bold:'bold',italic:'italic',underline:'underline'}[k];
      if(cmd){try{document.execCommand('styleWithCSS',false,true);}catch(_){}try{document.execCommand(cmd);}catch(_){}}
      s.notes=htmlToMarkers(el);remember(s);
    }
    syncDiff(s);askSoon(s);updateToolbarState(el);
  }
  // Insert a bullet, or the next sequential number, at the caret on its own line.
  function insertListPrefix(el,k){
    el.focus();
    let prefix='• ';
    if(k==='numbered'){
      const nums=(htmlToMarkers(el).match(/^\s*(\d+)\.\s/gm)||[]).map(x=>parseInt(x,10)).filter(n=>!isNaN(n));
      prefix=((nums.length?Math.max.apply(null,nums):0)+1)+'. ';
    }
    const atStart=!(el.textContent||'').trim();
    const ins=(atStart?'':'\n')+prefix;
    try{document.execCommand('insertText',false,ins);}
    catch(_){el.appendChild(document.createTextNode(ins));placeCaretEnd(el);}
  }
  // Light up Bold / Italic / Underline while the caret sits in formatted text.
  function updateToolbarState(el){
    if(!el)return;const col=el.closest('.jenc-stoma-col');if(!col)return;
    const on=cmd=>{try{return document.queryCommandState(cmd);}catch(_){return false;}};
    ['bold','italic','underline'].forEach(cmd=>{const b=col.querySelector('[data-vsr-command="'+cmd+'"]');if(b)b.classList.toggle('is-active',on(cmd));});
  }
  function noteDiff(s){
    const old=draft?.compare?draft.compare.find(x=>x.uid===s.uid):null;if(!old)return '';
    const a=String(old.notes||''),b=String(s.notes||'');if(a===b)return '';
    return 'Changes: '+(JE()?.diffHTML?renderMarkersInHtml(JE().diffHTML(a,b,true)):'<span class="jenc-change">'+esc(b)+'</span>');
  }
  function stamp(x){try{return new Date(x).toLocaleString('en-GB',{timeZone:'Europe/Malta',dateStyle:'medium',timeStyle:'short'});}catch(_){return String(x||'');}}
  // Read-only review: one column per stoma. With the previous version, what
  // changed is red and what was removed is struck through.
  function reviewHTML(rows,prev,opts){
    const all=list(rows);
    // A follow-up clinic visit records everything in the clinical notes, so the
    // "what was written" view can skip the colour / function / peristomal-skin
    // observation lines (opts.hideObservations) and show only notes (+ rod).
    const hideObs=!!(opts&&opts.hideObservations);
    if(!all.length)return '<div class="report-note">No stoma assessment was recorded at this visit.</div>';
    return '<div class="jenc-stoma-grid vsr-grid" style="--jenc-cols:'+Math.min(all.length,3)+'">'+all.map(s=>{
      const o=prev?list(prev).find(x=>x.uid===s.uid)||{}:null;
      const line=(label,html,changed)=>'<div class="vsr-line"><span class="vsr-label">'+esc(label)+'</span><span class="vsr-val'+(changed?' jenc-change':'')+'">'+(html||'—')+'</span></div>';
      let out='';
      if(!hideObs){
        out+=line('Colour / appearance',esc(s.colour||'Not recorded'),o&&(o.colour||'')!==(s.colour||''));
        out+=line('Function / output',listText(list(s.output),o?list(o.output):null)||'Not recorded');
        out+=line('Peristomal skin',listText(skinValues(s.skin),o?skinValues(o.skin):null)||'Not recorded');
      }
      if(s.rod_asked!==false&&rodCapable(s.type)&&(s.rod?.status&&s.rod.status!=='Not recorded'||o&&o.rod?.status&&o.rod.status!=='Not recorded'))
        out+=line('Rod',esc(rodText(s.rod)),o&&rodText(o.rod)!==rodText(s.rod));
      const a=String(o?.notes||''),b=String(s.notes||'');
      out+=line('Clinical notes','<span style="white-space:pre-wrap;font-size:'+(Number(s.notes_font_size)||14)+'px">'+(o&&a!==b&&JE()?.diffHTML?renderMarkersInHtml(JE().diffHTML(a,b,true)):formatNotes(b||'—'))+'</span>');
      return '<div class="jenc-stoma-col"><h4 class="jenc-stoma-title">'+esc(s.name||nameOf(s,all))+'</h4>'+out+'</div>';
    }).join('')+'</div>';
  }
  window.addEventListener('resize',()=>refreshHighlights());
  // Keep the Bold/Italic/Underline buttons in step with where the caret is.
  document.addEventListener('selectionchange',()=>{const a=document.activeElement;if(a&&a.classList&&a.classList.contains('vsr-rich'))updateToolbarState(a);});
  function render(){
    if(!host||!draft)return;
    const all=draft.stomas;
    if(draft.locked){
      const last=draft.versions[draft.versions.length-1]||{};
      host.innerHTML='<div class="edit-seen-section">Stoma assessment</div><div class="vsr-locked">🔒 Recorded '+esc(draft.day)+' — a visit review can be edited only on the day it was recorded.</div>'+
        reviewHTML(last.stomas,null)+(last.author_name?'<div class="jenc-signature">Signed by: '+esc(last.author_name)+(last.saved_at?' · '+esc(stamp(last.saved_at)):'')+' · V'+esc(last.version||1)+'</div>':'');
      return;
    }
    host.innerHTML='<div class="edit-seen-section">Stoma assessment'+(draft.versions.length?' <span class="vsr-badge">Editing V'+(draft.versions.length+1)+' · changes in red</span>':'')+'</div>'+(all.length
      ?'<div class="jenc-stoma-grid vsr-grid" style="--jenc-cols:'+Math.min(all.length,3)+'">'+all.map(s=>columnHTML(s,all)).join('')+'</div>'
      :'<div class="report-note">No stoma is recorded for this patient. Add it in the patient record to assess it here.</div>')+
      (CF()&&all.length>1?'<div class="vsr-cf-loose"></div>':'')+
      (all.length?'<div class="jenc-signature">Signature will be recorded automatically'+(draft.signer?': '+esc(draft.signer):'')+'</div>':'');
    refreshHighlights();askAll();
    // Live spelling / grammar underlining as the nurse types (where supported).
    if(window.Proofread&&Proofread.live)host.querySelectorAll('.vsr-rich[data-vsr="notes"]').forEach(ed=>Proofread.live(ed,{button:ed.closest('.jenc-stoma-col')?.querySelector('[data-vsr-command="proofread"]')}));
  }
  function find(el){return draft?.stomas.find(s=>s.uid===el.dataset.uid);}
  // "Healthy skin" stands alone; ticking any finding clears it.
  function setSkin(s,values,value,checked){
    const standalone=[HEALTHY,NOT_ASSESSED];
    const v=checked&&standalone.includes(value)?[value]:list(values).filter(x=>!standalone.includes(x));
    s.skin=v.includes(HEALTHY)?{status:'Healthy',problems:[]}:v.includes(NOT_ASSESSED)?{status:'Not assessed',problems:[]}:{status:v.length?'Not healthy':'',problems:v};
  }
  function setOutput(s,values,value,checked){s.output=checked&&value==='Nil'?['Nil']:list(values).filter(x=>x!=='Nil');}
  function reopen(kind,s){const next=[...host.querySelectorAll('[data-vsr="'+kind+'"]')].find(x=>x.dataset.uid===s.uid);if(next)next.closest('details').open=true;}
  function skinChanged(){if(typeof window.onVisitSkinChange==='function')window.onVisitSkinChange();}
  function change(e){
    const el=e.target,kind=el.dataset?.vsr;
    if(kind==='font'){const s=find(el);if(s){s.notes_font_size=Number(el.value);el.closest('.jenc-stoma-col').querySelector('.vsr-rich')?.style.setProperty('--vsr-font',s.notes_font_size+'px');}return;}
    if(kind==='textcolour'){
      const val=el.value;el.value='';           // reset the picker after each use
      const s=find(el),ed=editorFor(el);
      if(!val||!s||!ed)return;
      ed.focus();
      try{document.execCommand('styleWithCSS',false,true);}catch(_){}
      try{document.execCommand('foreColor',false,NOTE_COLOURS[val]);}catch(_){}
      s.notes=htmlToMarkers(ed);remember(s);syncDiff(s);askSoon(s);return;
    }
    const s=kind&&find(el);if(!s)return;
    if(kind==='colour'){if(el.value==='__add__'){addOther('colour',s);return;}s.colour=el.value;}
    else if(kind==='output'){const v=list(s.output).filter(x=>x!==el.value);if(el.checked)v.push(el.value);setOutput(s,v,el.value,el.checked);}
    else if(kind==='skin'){const v=skinValues(s.skin).filter(x=>x!==el.value);if(el.checked)v.push(el.value);setSkin(s,v,el.value,el.checked);}
    else return;
    render();
    if(kind==='output'||kind==='skin')reopen(kind,s);
    if(kind==='skin')skinChanged();
  }
  function openBible(){
    const box=document.getElementById('mb2');box.className='mb vsr-bible';
    box.innerHTML='<h2>Complication bible</h2><p>Save a term for all stoma types. It will be underlined automatically when written in a clinical review.</p><div class="fg" style="margin:18px 0 12px"><label for="vsr-bible-term" style="display:block;margin-bottom:8px">Complication term</label><input id="vsr-bible-term" type="text" maxlength="150" placeholder="Write a complication term" style="display:block;width:100%;box-sizing:border-box;min-height:46px;padding:10px 12px;font-size:16px;border:1px solid #cbd5e1;border-radius:8px"></div><p id="vsr-bible-message" role="status"></p><div class="mact"><button type="button" class="btn-cancel" id="vsr-bible-close">Close</button><button type="button" class="btn-save" id="vsr-bible-save">Save term</button></div>';
    document.getElementById('vsr-bible-close').onclick=()=>closeMo2();
    const save=document.getElementById('vsr-bible-save'),input=document.getElementById('vsr-bible-term'),msg=document.getElementById('vsr-bible-message');
    save.onclick=async()=>{
      const name=input.value.trim();if(!name){msg.textContent='Write a term first.';return;}
      if(terms().some(t=>lower(t)===lower(name))){msg.textContent='This term is already recognised for all stomas.';return;}
      save.disabled=true;
      try{const result=await insertComplicationType(name,'all');if(result.error)throw result.error;await loadComplicationTypes();refreshHighlights();askAll();input.value='';msg.textContent='Saved for all stoma types.';}
      catch(e){msg.textContent='Could not save: '+(e.message||e);}
      finally{save.disabled=false;}
    };
    input.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(!save.disabled)save.click();}};
    openMo2();input.focus();
  }
  function click(e){
    const control=e.target.closest?.('[data-vsr-command]');
    if(control){const s=find(control);if(!s)return;const k=control.dataset.vsrCommand;if(k==='proofread'){if(window.Proofread){window.Proofread.open(editorFor(control));}else{alert('The proofreader is still loading — try again in a moment.');}return;}command(k,s,editorFor(control));return;}
    const btn=e.target.closest?.('[data-vsr-add]');if(!btn)return;const s=find(btn);if(s)addOther(btn.dataset.vsrAdd,s);
  }
  // "+ Add other…": the new wording joins the list for good and is chosen here.
  async function addOther(fieldName,s){
    const label={colour:'colour / appearance',output:'function / output',skin:'peristomal skin finding'}[fieldName];if(!label)return;
    let raw='';try{raw=window.prompt('Add another '+label+' to the list:')||'';}catch(_){}
    const name=JE()?.addOption?await JE().addOption(fieldName,raw,draft?.signer):String(raw||'').trim();
    if(name){
      if(fieldName==='colour')s.colour=name;
      if(fieldName==='output')setOutput(s,list(s.output).filter(x=>x!==name).concat(name),name,true);
      if(fieldName==='skin')setSkin(s,skinValues(s.skin).filter(x=>x!==name).concat(name),name,true);
    }
    render();
    if(name&&fieldName==='skin')skinChanged();
  }
  function input(e){
    const el=e.target;if(el.dataset?.vsr!=='notes')return;const s=find(el);if(!s)return;
    autoCapitalise(el,e);  // capitalise the first letter of a new sentence as you type
    history(s);s.notes=htmlToMarkers(el);remember(s);syncDiff(s);
    refreshHighlights();   // repaint the live complication underline as you type
    askSoon(s);
  }
  // Does the character at (node, idx) begin a new sentence? True at the very start,
  // after . ! ? (optionally a closing quote/bracket), or at the start of a new line.
  function startsNewSentence(el,node,idx){
    const model=vsrModel(el);let k=-1;
    for(let i=0;i<model.map.length;i++){const en=model.map[i];if(en.node===node&&en.off===idx){k=i;break;}}
    if(k<0)return false;
    const pre=model.text.slice(0,k).replace(/[ \t]+$/,'');
    if(pre==='')return true;
    if(pre[pre.length-1]==='\n')return true;
    const tail=pre.replace(/['"”’)\]]$/,'');      // ignore a closing quote/bracket
    const tl=tail[tail.length-1];
    if(tl==='!'||tl==='?')return true;
    if(tl==='.'){                                 // a full stop — but not an abbreviation / initial
      const m=tail.match(/([A-Za-z]+)\.$/);
      return !m||m[1].length>1;                   // "e." / "g." (single letter) = abbreviation, not a new sentence
    }
    return false;
  }
  // Auto-capitalise: when a single lower-case letter is typed to start a sentence,
  // replace it in place with its capital (caret kept where it was).
  function autoCapitalise(el,e){
    if(!e||e.inputType!=='insertText'||!e.data||e.data.length!==1||!/[a-z]/.test(e.data))return;
    const sel=window.getSelection&&window.getSelection();
    if(!sel||!sel.rangeCount)return;
    const range=sel.getRangeAt(0);if(!range.collapsed)return;
    const node=range.startContainer,off=range.startOffset;
    if(!node||node.nodeType!==3||off<1)return;
    if(node.nodeValue[off-1]!==e.data)return;            // the char before the caret is the one just typed
    if(!startsNewSentence(el,node,off-1))return;
    const v=node.nodeValue;
    node.nodeValue=v.slice(0,off-1)+e.data.toUpperCase()+v.slice(off);
    try{const r=document.createRange();r.setStart(node,off);r.collapse(true);sel.removeAllRanges();sel.addRange(r);}catch(_){}
  }
  function payloadFor(apptId){
    if(!enabled()||!draft||draft.locked||draft.apptId!==String(apptId))return null;
    const no=s=>CF()?answersOf(s.uid).no:list(s.complications_no);   // not asked again when the visit is corrected
    return draft.stomas.map(s=>({uid:s.uid,type:s.type,name:nameOf(s,draft.stomas),colour:s.colour,output:list(s.output),skin:copy(s.skin||{status:'',problems:[]}),
      ...rodHistory(s),notes:String(s.notes||''),notes_font_size:s.notes_font_size||14,...(no(s).length?{complications_no:no(s).slice()}:{})}));
  }
  function summaryLines(rows){
    return list(rows).map(s=>{
      const parts=[];
      if(s.colour)parts.push('colour: '+String(s.colour).toLowerCase());
      if(list(s.output).length)parts.push('output: '+s.output.join(', '));
      if(s.skin?.status==='Not assessed')parts.push('peristomal skin: '+NOT_ASSESSED);
      if(s.skin?.status==='Healthy')parts.push('peristomal skin: healthy');
      if(s.skin?.status==='Not healthy')parts.push('peristomal skin: not healthy'+(list(s.skin.problems).length?' ('+s.skin.problems.join(', ')+')':''));
      if(s.rod_asked!==false&&s.rod?.status==='In place')parts.push('rod present'+(s.rod.due?' (removal '+s.rod.due+')':''));
      if(s.rod_asked!==false&&s.rod?.status==='Removed')parts.push('rod removed'+(s.rod.removed?' '+s.rod.removed:''));
      if(String(s.notes||'').trim())parts.push('notes: '+String(s.notes).trim());
      return {name:s.name||titleCase(s.type),text:parts.join('; ')||'No assessment recorded'};
    });
  }
  // The skin findings ticked at this visit, each tied to its stoma — they are
  // recorded as complications; stomas with Healthy skin resolve their open ones.
  function skinFor(apptId){
    const rows=[];
    return {problems:rows.flatMap(r=>r.skin?.status==='Not healthy'?list(r.skin.problems).map(text=>({uid:r.uid,text})):[]),
      healthy:rows.filter(r=>r.skin?.status==='Healthy').map(r=>r.uid),single:rows.length===1?rows[0].uid:''};
  }
  // What to store: the earlier versions plus this one, signed — or null when
  // nothing changed (or the review is locked).
  function storedFor(apptId,rows,author){
    if(!draft||draft.locked||draft.apptId!==String(apptId)||!rows)return null;
    const vs=copy(draft.versions||[]),last=vs[vs.length-1];
    // An answer "No" by itself is not a new version of the review.
    const comparable=items=>list(items).map(({complications_no,...s})=>({...s,notes_font_size:Number(s.notes_font_size)||14}));
    if(last&&JSON.stringify(comparable(last.stomas))===JSON.stringify(comparable(rows)))return null;
    vs.push({version:(Number(last?.version)||0)+1,saved_at:new Date().toISOString(),author_name:String(author?.name||''),author_email:String(author?.email||''),stomas:copy(rows)});
    return {schema:2,current:copy(rows),versions:vs};
  }
  // The rows to show for this visit: what is being edited, or the locked record.
  function currentRows(apptId){
    if(!draft||draft.apptId!==String(apptId))return null;
    return draft.locked?list(draft.versions[draft.versions.length-1]?.stomas):payloadFor(apptId);
  }
  // In the visit "Seen" modal the stoma assessment is OPTIONAL — unlike the
  // inpatient stoma assessment, a visit can be completed (Seen) with colour,
  // function / output or peristomal skin left blank. So validate never blocks
  // navigation or saving; it only clears any stale required-field message.
  function validate(apptId){
    const error=host?.querySelector('.vsr-required-error');
    if(error){error.hidden=true;error.textContent='';}
    return true;
  }
  function clear(){draft=null;histories.clear();}
  // Live complication-term underlining in the editor: recognised complication
  // words (the bible + the standard list) get a solid red underline AS YOU TYPE,
  // using the CSS Custom Highlight API — no DOM/caret changes. Where the API is
  // unsupported it does nothing (the saved view still underlines terms).
  let vsrHlStyle=false;
  function vsrSupportsHL(){return typeof CSS!=='undefined'&&CSS.highlights&&typeof Highlight!=='undefined'&&typeof Range!=='undefined';}
  function vsrInjectStyle(){
    if(vsrHlStyle||!document.head)return;vsrHlStyle=true;
    const st=document.createElement('style');
    st.textContent=['vsr-complication','pc-complication'].map(n=>'::highlight('+n+')').join(',')+'{text-decoration-line:underline;text-decoration-color:#dc2626;text-decoration-style:solid;text-decoration-thickness:2px;text-underline-offset:2px;}';
    document.head.appendChild(st);
  }
  // Plain text of a contenteditable plus a char→DOM-node map (for building ranges).
  function vsrModel(root){
    let text='';const map=[];
    (function walk(node){node.childNodes.forEach(function(ch){
      if(ch.nodeType===3){const v=ch.nodeValue;for(let i=0;i<v.length;i++)map.push({node:ch,off:i});text+=v;}
      else if(ch.nodeType===1){const tag=ch.tagName.toLowerCase();
        if(tag==='br'){text+='\n';map.push({node:null});}
        else{if(/^(div|p|li)$/.test(tag)&&text&&!text.endsWith('\n')){text+='\n';map.push({node:null});}walk(ch);}}
    });})(root);
    return {text:text,map:map};
  }
  function refreshHighlights(){if(host)underline('vsr-complication',host.querySelectorAll('.vsr-rich[data-vsr="notes"]'));}
  // The complication words underlined in the editors `eds`; each window has a name of its own for them.
  function underline(name,eds){
    if(!vsrSupportsHL())return;
    vsrInjectStyle();
    if(!CSS.highlights.has(name))CSS.highlights.set(name,new Highlight());
    const hl=CSS.highlights.get(name);hl.clear();
    const choices=terms().map(function(t){return t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');});
    if(!choices.length)return;
    let re;try{re=new RegExp('(?<![\\p{L}\\p{N}_])('+choices.join('|')+')(?![\\p{L}\\p{N}_])','giu');}catch(_){return;}
    [...eds].forEach(function(ed){
      const model=vsrModel(ed);let m;re.lastIndex=0;
      while((m=re.exec(model.text))){
        const a=model.map[m.index],b=model.map[m.index+m[0].length-1];
        if(a&&a.node&&b&&b.node){try{const r=document.createRange();r.setStart(a.node,a.off);r.setEnd(b.node,b.off+1);hl.add(r);}catch(_){}}
        if(re.lastIndex===m.index)re.lastIndex++;
      }
    });
  }
  window.VisitStomaReview={terms,underline,askAgain,complicationsFor,highlighted,formatNotes,renderMarkersInHtml,markersToHtml,htmlToMarkers,refreshHighlights,validate,enabled,mount,payloadFor,summaryLines,skinFor,isSkinProblem,clear,storedFor,currentRows,
    rowsOf,versionsOf,editableToday,recordedDay,reviewHTML,stamp,get state(){return draft;}};
})();
