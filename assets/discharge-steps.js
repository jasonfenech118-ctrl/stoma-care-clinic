/* Discharging a patient from the Handover in Stoma Roster 2027: one question at a time.
     1  the type of discharge (one tap moves on);
     2  "Are you sure you want to discharge …?";
     3  "Is a community care referral needed?";
     4  only after Yes: the Comcare discharge letter. Without a finished letter for this
        admission the steps stop here and take the nurse to the letter, and go on by
        themselves once it is finished; when one is already there this step is passed over;
     5  "Are you sure you want to discharge …?" — Yes discharges — and then where the
        patient is now.
   Nothing about the patient is recorded before the last Yes. The Schedule V permit check,
   the saving, the audit entry and the one-time Undo are the app's own (openDischargeModal
   and dischargeCommit in index.html). The current version keeps its own window: this file
   is called only in the 2027 look. Reads letters with assets/letter-view.js. Styles:
   assets/discharge-steps.css. */
(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const esc=v=>htmlSafe(v==null?'':v);
  // A tap that comes this soon after a new question appeared belongs to the one before it
  // (a double tap on Yes must never answer two questions).
  const HOLD=400,HOLD_AUTO=900;
  const LINE='viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"';
  const DRAW={
    hospital:'<path d="M4 21V6.5A1.5 1.5 0 0 1 5.5 5h13A1.5 1.5 0 0 1 20 6.5V21"/><path d="M2.5 21h19M12 8.5v5M9.5 11h5M9.5 21v-4h5v4"/>',
    folder:'<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4l2 2.5h9A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z"/>',
    ferry:'<path d="M4 14.5 5.6 18h12.8l1.6-3.5-8-2.7z"/><path d="M7 13V8h10v5M12 8V5"/><path d="M2.5 21c1.6-1 3.2-1 4.8 0s3.2 1 4.7 0 3.2-1 4.8 0 3.2 1 4.7 0"/>',
    plane:'<path d="M10 9V5.2a2 2 0 0 1 4 0V9l7.5 4.6v2.2L14 13.6v4l2.2 1.6V21L12 19.8 7.8 21v-1.8L10 17.6v-4l-7.5 2.2v-2.2z"/>',
    file:'<path d="M6.5 3h7l4.5 4.5V21h-11.5z"/><path d="M13.5 3v4.5H18M9.5 12.5h5M9.5 16h5"/>',
    check:'<path d="m5 12.5 4.5 4.5L19 7.5"/>',close:'<path d="M6 6l12 12M18 6 6 18"/>',next:'<path d="m9.5 6 6 6-6 6"/>'
  };
  const icon=n=>`<svg class="ds-ic" ${LINE}>${DRAW[n]}</svg>`;
  // The four ways a patient leaves, in the order and the colours of the current version.
  const TYPES=[
    {v:'postop',icon:'hospital',colour:'#c0392b',name:'Postop discharge',what:'They join Postop Discharges, to be booked for follow-up.'},
    {v:'old',icon:'folder',colour:'#4b5563',name:'Discharge (old case)',what:'Not a postop discharge: they do not join Postop Discharges.'},
    {v:'discharged_gozo',icon:'ferry',colour:'#1e3a8a',name:'Discharged to Gozo',what:'They leave local follow-up. Their care continues in Gozo.'},
    {v:'relocated_overseas',icon:'plane',colour:'#713f12',name:'Relocated overseas',what:'They leave local follow-up, and the whole patient is paused.'}
  ];
  const typeOf=v=>TYPES.find(t=>t.v===v)||{};
  const RAIL=[['type','Type'],['sure','Patient'],['care','Community'],['letter','Letter'],['final','Discharge']];
  const framed=()=>window.parent!==window;
  let c=null;   // the discharge being prepared

  /* ── the letter ── */
  const maltaDay=t=>{const d=new Date(t);return isNaN(d)?'':d.toLocaleDateString('en-CA',{timeZone:'Europe/Malta'});};
  // The date typed on the letter ("22nd December 2026", 22/12/2026 or 2026-12-22) as YYYY-MM-DD.
  function typedDay(v){
    const s=String(v||'').trim(),two=n=>String(n).padStart(2,'0');
    let m=/^(\d{4})-(\d{2})-(\d{2})/.exec(s);if(m)return m[0];
    m=/^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(s);if(m)return m[3]+'-'+two(m[2])+'-'+two(m[1]);
    m=/^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})$/i.exec(s);if(!m)return '';
    const k=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(m[2].toLowerCase());
    return k<0?'':m[3]+'-'+two(k+1)+'-'+two(m[1]);
  }
  /* The patient's newest letter. It counts for this discharge only when it belongs to this
     admission: saved (or dated by the nurse) on or after the day they were admitted. */
  async function readLetter(ctx){
    const no=++ctx.reads;
    let L;
    try{
      const {data,error}=await SB.from('patient_discharge_letters').select('id,letter_html,created_at,created_by_name,letter_date')
        .eq('patient_id',ctx.patient.id).order('created_at',{ascending:false}).limit(1);
      if(error)throw error;
      const row=(data||[])[0];
      if(!row)L={state:'none'};
      else{
        const since=String(ctx.patient.inpatient_since||'').slice(0,10);
        const thisStay=!since||maltaDay(row.created_at)>=since||typedDay(row.letter_date)>=since;
        const html=await LetterView.unpack(row.letter_html),blanks=thisStay?LetterView.blanksIn(html):[];
        L={state:!thisStay?'old':blanks.length?'blanks':'ready',id:String(row.id),html,blanks,day:maltaDay(row.created_at),by:String(row.created_by_name||'').trim()};
      }
    }catch(e){L={state:'error'};}
    if(no===ctx.reads)ctx.letter=L;
    return ctx.letter;
  }
  const accepted=ctx=>ctx.letter.state==='blanks'&&ctx.accepted===ctx.letter.id+'|'+ctx.letter.blanks.join('|');
  const letterDone=ctx=>ctx.letter.state==='ready'||accepted(ctx);
  // The letter already open in another tab: the one being written now, or the saved one.
  function openTab(ctx,id){
    try{
      const all=[...dischargeLetterWindows.values()].filter(s=>String(s.patientId)===String(ctx.patient.id)&&s.target&&!s.target.closed).reverse();
      const hit=all.find(s=>id?s.autosave&&String(s.autosave.id)===String(id):!(s.snapshot&&s.snapshot.editing));
      return hit?hit.target:null;
    }catch(e){return null;}
  }
  function openLetter(){
    const ctx=c;if(!ctx)return;
    const L=ctx.letter,saved=L.state==='blanks'||L.state==='ready';
    ctx.opened=true;
    const tab=openTab(ctx,saved?L.id:'');
    if(tab){try{tab.focus();}catch(e){}return;}
    if(saved){dischargeArchiveContext={patientId:String(ctx.patient.id)};editDischargeLetterFull(L.id);}
    else createPatientDischargeLetter(String(ctx.patient.id),{greeting:'Dear Community Nurses,'});
  }

  /* ── the window ── */
  const alive=ctx=>!!ctx&&c===ctx&&!!$('mo')&&$('mo').classList.contains('open')&&!!document.querySelector('#mb .ds');
  const rail=()=>RAIL.filter(([k])=>k!=='letter'||c.community==='yes');
  const chosen=()=>{const t=typeOf(c.choice);return `<div class="ds-type ds-chosen" style="--ds-c:${t.colour}"><span class="ds-type-ic">${icon(t.icon)}</span><span class="ds-type-t"><b>${t.name}</b><span>${t.what}</span></span></div>`;};
  const fact=(k,v)=>`<div class="ds-fact"><dt>${k}</dt><dd>${v}</dd></div>`;
  const ask=(q,sub)=>`<h3 class="ds-q" id="ds-q" tabindex="-1">${q}</h3>${sub?`<p class="ds-sub">${sub}</p>`:''}`;
  const btn=(act,label,kind,extra)=>`<button type="button" class="${kind==='main'?'btn-save':kind==='link'?'ds-link':'btn-cancel'}" data-ds="${act}"${extra||''}>${label}</button>`;
  const acts=(...b)=>`<div class="ds-acts">${b.join('')}</div>`;
  const say=t=>`<p class="ds-msg" role="alert">${t?esc(t):''}</p>`;
  const nm=()=>`<b>${esc(c.name)}</b>`;
  const idLine=()=>{const p=c.patient,ward=[typeof wardName==='function'?wardName(p.inpatient_ward):p.inpatient_ward,p.inpatient_bed].filter(Boolean).join(' - ');return esc(p.id_card||'No ID')+(ward?' · '+esc(ward):'');};
  const noOperation=()=>c.choice==='postop'&&c.noOp;
  const letterLine=L=>`Saved ${esc(L.day?fmtShortDate(L.day):'')}${L.by?' · signed by '+esc(L.by):''}${L.state==='blanks'?' · not everything is filled in':''}`;

  const BODY={
    type:()=>ask('How is '+nm()+' leaving?')
      +`<div class="ds-types">${TYPES.map(t=>`<button type="button" class="ds-type${c.choice===t.v?' is-on':''}" data-ds="pick:${t.v}" style="--ds-c:${t.colour}">
        <span class="ds-type-ic">${icon(t.icon)}</span><span class="ds-type-t"><b>${t.name}</b><span>${t.what}</span>${t.v==='postop'&&c.noOp
          ?'<span class="ds-warn">No new operation is recorded for this admission. Choose this only if they had surgery during this stay.</span>':''}</span>${icon('next')}</button>`).join('')}</div>`
      +acts(btn('close','Cancel')),
    sure:()=>ask('Are you sure you want to discharge '+nm()+'?','Check the name, the ID number and the type of discharge.')+chosen()
      +(noOperation()?'<p class="ds-warn">No new operation is recorded for this admission. Record it on the patient’s profile if they had surgery during this stay.</p>':'')
      +acts(btn('to:type','No, go back'),btn('to:care','Yes','main')),
    care:()=>ask('Is a community care referral needed?','Community nurses (Comcare) would look after the stoma of '+nm()+' at home.')
      +`<div class="ds-yn"><button type="button" class="ds-yn-b${c.community==='yes'?' is-on':''}" data-ds="care:yes"><b>Yes</b><span>Refer to community care</span></button>
        <button type="button" class="ds-yn-b${c.community==='no'?' is-on':''}" data-ds="care:no"><b>No</b><span>Not needed</span></button></div>`
      +acts(btn('to:sure','Back')),
    letter:()=>{
      const L=c.letter,s=L.state,back=btn('to:care','Back');
      if(s==='loading')return ask('Comcare discharge letter')+'<p class="ds-sub" role="status">Looking for the letter…</p>'+acts(back);
      if(s==='error')return ask('Comcare discharge letter')+say('The saved letters could not be read. Check the connection and try again.')+acts(back,btn('reread','Try again','main'));
      const how=c.opened?'The letter opens in another tab and saves by itself. When it is finished, come back here: the next question appears by itself.'
        :'It opens in another tab and saves by itself. When it is finished, come back here.';
      if(s==='blanks')return ask('The Comcare discharge letter is not finished yet','These are still to be filled in:')
        +`<ul class="ds-blanks">${L.blanks.map(b=>`<li>${esc(b)}</li>`).join('')}</ul><p class="ds-sub">${how}</p>`
        +acts(back,btn('accept','It is finished'),btn('open','Go on with the letter','main'));
      return ask('A Comcare discharge letter is needed first',s==='old'
          ?`The last letter of ${nm()} (${esc(L.day?fmtShortDate(L.day):'')}) is from an earlier admission.`
          :`${nm()} has no discharge letter for this admission yet.`)
        +`<p class="ds-sub">${how}</p>`+acts(back,btn('open','Open the Comcare discharge letter','main'));
    },
    final:()=>{
      const L=c.letter,yes=c.community==='yes';
      return ask('Are you sure you want to discharge '+nm()+'?')+(c.view?'':chosen())
        +`<dl class="ds-facts">${fact('Community care',yes?'<b>Yes</b>, refer to Comcare':'<b>No</b>, not needed')}${yes
          ?fact('Comcare letter',letterLine(L)+` <span class="ds-links">${btn('view',c.view?'Hide':'View','link',` aria-expanded="${c.view?'true':'false'}"`)}${btn('open','Edit','link')}</span>`):''}</dl>`
        +(yes&&c.view?'<iframe class="ds-letter" title="Comcare discharge letter (read only)" sandbox="allow-same-origin"></iframe>':'')
        +say(c.error)+acts(btn('to:care','No, go back'),btn('commit','Yes, discharge','main'));
    },
    done:()=>{
      const p=c.choice==='postop',title=p?(c.why===''?nm()+' is now in Postop Discharges':nm()+' is discharged')
        :c.choice==='old'?nm()+' is discharged':c.choice==='discharged_gozo'?nm()+' is discharged to Gozo':nm()+' is recorded as relocated overseas';
      const sub=p?(c.why===undefined?'Checking the Postop Discharges list…':c.why===''?'They have left the Handover and are waiting to be booked for follow-up.':'They are off the Handover, but not shown in Postop Discharges: '+esc(c.why))
        :c.choice==='old'?'They are off the Handover. This was not a postop discharge, so they are not in Postop Discharges.'
        :c.choice==='discharged_gozo'?'They are off the Handover. Their care continues in Gozo.':'They are off the Handover. Their follow-up is paused while they are overseas.';
      return `<div class="ds-ok" aria-hidden="true">${icon('check')}</div>`+ask(title,sub)
        +(c.lost?'<p class="ds-warn">The community care answer could not be saved. Ask Jason to run sql/add-community-care.sql in Supabase.</p>':'')
        +(c.community==='yes'?`<div class="ds-care"><b>Community care referral</b><p>Comcare cannot open Stoma Roster yet, so send them the letter by email.</p>
          <div class="ds-links">${btn('email','Email the letter to Comcare')}${c.connect?btn('connect','Refer in CommCare communication'):''}</div>${say(c.mail)}</div>`:'')
        +acts(btn('undo','Undo'),p&&c.why===''&&framed()?btn('postop','Open Postop Discharges'):'',btn('close','Done','main'));
    }
  };

  function draw(){
    const mb=$('mb');if(!mb||!c)return;
    const steps=rail(),at=c.step==='done'?steps.length:steps.findIndex(s=>s[0]===c.step),p=c.patient;
    mb.className='mb ds-mb'+(c.view&&c.step==='final'?' ds-wide':'');
    mb.innerHTML=`<div class="ds" role="dialog" aria-modal="true" aria-labelledby="ds-q" data-step="${c.step}">
      <div class="ds-top"><h2>Discharge patient</h2><button type="button" class="ds-x" data-ds="close" aria-label="Close">${icon('close')}</button></div>
      <div class="ds-who">${typeof patientAvatarHTML==='function'?patientAvatarHTML(p,'sm'):''}<div><b>${esc(c.name)}</b><span>${idLine()}</span></div></div>
      <ol class="ds-rail">${steps.map(([k,l],i)=>`<li class="${i<at?'is-done':i===at?'is-on':''}"${i===at?' aria-current="step"':''}><i>${i<at?icon('check'):i+1}</i><span>${l}</span></li>`).join('')}</ol>
      <div class="ds-body">${BODY[c.step]()}</div></div>`;
    const box=mb.querySelector('.ds');
    box.addEventListener('click',onClick);
    const f=box.querySelector('iframe.ds-letter');if(f)f.srcdoc=LetterView.page(c.letter.html);
    mb.scrollTop=0;
    const q=$('ds-q');if(q)try{q.focus({preventScroll:true});}catch(e){}
    // A window taller than the screen opens at what was just asked for: the letter, or the message.
    const see=f||box.querySelector('.ds-msg:not(:empty)');
    if(see)try{see.scrollIntoView({block:'nearest'});}catch(e){}
  }
  function go(step,hold){c.step=step;c.error='';c.view=false;c.shown=Date.now();c.hold=hold||HOLD;draw();}
  function close(){c=null;closeModal();}

  function onClick(e){
    const b=e.target.closest('[data-ds]');if(!b||!c||b.disabled)return;
    const [act,arg]=b.dataset.ds.split(':');
    if(act==='close')return close();
    if(c.busy||Date.now()-c.shown<c.hold)return;
    if(act==='pick'){c.choice=arg;return go('sure');}
    if(act==='to')return go(arg);
    if(act==='care')return pickCare(arg);
    if(act==='open'){openLetter();if(c&&c.step==='letter')draw();return;}
    if(act==='accept'){c.accepted=c.letter.id+'|'+c.letter.blanks.join('|');return go('final');}
    if(act==='reread')return reread();
    if(act==='view'){c.view=!c.view;return draw();}
    if(act==='commit')return commit(b);
    if(act==='undo')return undo(b);
    if(act==='email')return email(b);
    if(act==='postop')return window.parent.postMessage({type:'page-open',tab:'postop'},location.origin);
    if(act==='connect')return framed()?window.parent.postMessage({type:'connect-open',at:'pt='+c.patient.id},location.origin)
      :window.open('prototypes/stoma-care-connect.html#pt='+encodeURIComponent(c.patient.id),'_blank','noopener');
  }
  function pickCare(v){
    c.community=v;
    if(v==='no'||letterDone(c))return go('final');
    const missing=c.letter.state==='none'||c.letter.state==='old';
    // Straight to the letter, while this still counts as the nurse's own tap (pop-up rules).
    if(missing)openLetter();
    go('letter');
  }
  async function reread(){
    const ctx=c;ctx.letter={state:'loading'};draw();
    await readLetter(ctx);if(!alive(ctx)||ctx.step!=='letter')return;
    letterDone(ctx)?go('final',HOLD_AUTO):draw();
  }
  /* The letter was saved in its own tab, or the nurse came back to this one. */
  let timer=null;
  function look(pid){
    const ctx=c;
    if(!alive(ctx)||ctx.busy||ctx.step==='done'||(pid&&String(pid)!==String(ctx.patient.id)))return;
    clearTimeout(timer);
    timer=setTimeout(async()=>{
      if(!alive(ctx)||ctx.busy)return;
      const key=L=>[L.state,L.id,(L.blanks||[]).join('|'),(L.html||'').length].join('~'),was=key(ctx.letter);
      await readLetter(ctx);
      if(!alive(ctx)||ctx.busy)return;
      if(ctx.step==='letter'&&letterDone(ctx))return go('final',HOLD_AUTO);
      if(key(ctx.letter)!==was&&(ctx.step==='letter'||(ctx.step==='final'&&ctx.community==='yes')))draw();
    },600);
  }

  async function commit(b){
    const ctx=c,pid=ctx.patient.id;
    ctx.busy=true;ctx.error='';b.disabled=true;b.textContent='Discharging…';
    const stop=(t,step)=>{ctx.busy=false;if(!alive(ctx))return t&&alert(t);if(step)go(step);ctx.error=t||'';if(t)draw();};
    // The record as it is now: what Undo puts back, and the last checks.
    const {data:before,error}=await SB.from('patients').select('*').eq('id',pid).maybeSingle();
    if(error||!before)return stop('The patient’s record could not be read, so nothing was changed. Check the connection and try again.');
    if(before.is_inpatient===false){
      stop('');if(alive(ctx))close();
      alert(ctx.name+' is already off the Handover: a colleague discharged them. Nothing was changed.');
      return loadHandover();
    }
    if(!scheduleFiveCollected(before)){ctx.busy=false;if(alive(ctx)){c=null;renderScheduleVBlock(before,ctx.name);}return;}
    if(ctx.community==='yes'){
      await readLetter(ctx);
      if(!letterDone(ctx))return stop('','letter');
    }
    const done=await dischargeCommit(pid,ctx.name,ctx.choice,before,{community_care:ctx.community,community_care_date:TODAY});
    if(done.error)return stop('Could not discharge: '+done.error);
    ctx.busy=false;ctx.lost=(done.dropped||[]).includes('community_care');
    const moved=!!(done.statusAppointmentChange&&(done.statusAppointmentChange.appointments||[]).length);
    if(alive(ctx)&&!moved)go('done');
    await loadHandover();
    try{await refreshReminders();}catch(e){}
    // Booked appointments were cancelled with the change: that notice shows them, on their page.
    if(moved){c=null;finishStatusAppointmentChange(done.statusAppointmentChange);return;}
    if(ctx.choice==='postop'){
      try{await loadPostopDischarges();ctx.why=postopNotListedReason(String(pid));}
      catch(e){ctx.why='The list could not be checked. Open it and press Refresh.';}
      if(alive(ctx)&&ctx.step==='done')draw();
    }
  }
  async function undo(b){
    const ctx=c;ctx.busy=true;b.disabled=true;b.textContent='Undoing…';
    await undoLastDischarge();   // says so itself when it fails
    ctx.busy=false;
    if(!alive(ctx))return;
    if(hvRecentDischarge)return draw();
    close();
  }
  /* The letter to Comcare as a PDF, in an email the nurse checks and sends. */
  async function email(b){
    const ctx=c,p=ctx.patient,L=ctx.letter;
    const subject=comcareSubject(p,'stoma care plan'),text=comcarePlanBody(p,patientStomaGroups(p));
    const web=attIsJason(ctx.who||{},'');
    // Webmail opens during the tap itself, and cannot take an attachment from another page.
    let tab=null;if(web)try{tab=window.open(attOwaComposeUrl(COMCARE_EMAIL,STOMA_CARE_EMAIL,subject,text),'_blank');}catch(e){}
    const tell=t=>{ctx.busy=false;ctx.mail=t;if(alive(ctx)&&ctx.step==='done')draw();};
    ctx.busy=true;b.disabled=true;b.textContent='Preparing the email…';
    try{
      const who=`${ctx.name}${p.id_card?' '+p.id_card:''}`,file=await letterHtmlToPdfFile('Discharge letter - '+who,L.html);
      if(web){
        attDownloadFile(file);
        return tell(tab?'Webmail is open in another tab. Attach the downloaded PDF “'+file.name+'” and press Send.'
          :'Pop-ups were blocked, so webmail did not open. The PDF “'+file.name+'” was downloaded; allow pop-ups and press the button again.');
      }
      const touch=window.matchMedia&&window.matchMedia('(pointer:coarse)').matches;
      if(touch&&navigator.canShare&&navigator.canShare({files:[file]})){
        try{
          await navigator.share({files:[file],title:subject,text:`To: ${COMCARE_EMAIL}\nCc: ${STOMA_CARE_EMAIL}\nSubject: ${subject}\n\n${text}`});
          return tell('The letter was handed to your mail app. Make sure the email was sent.');
        }catch(e){if(e&&e.name==='AbortError')return tell('');}
      }
      const eml=await buildEmlDraft({to:COMCARE_EMAIL,cc:STOMA_CARE_EMAIL,subject,body:text,file,fileName:'Email to Comcare - '+who});
      attDownloadFile(eml);
      tell('The email draft “'+eml.name+'” was downloaded with the letter attached. Open it and press Send.');
    }catch(e){
      openComcareEmail(subject,text);
      tell('The PDF could not be made, so a plain email opened. Print or save the letter from the patient’s profile and attach it.');
    }
  }

  /* p: the whole patient row; name: as shown on the Handover row. The caller has already
     checked the Schedule V permit. */
  function open(p,name){
    c={patient:p,name:name||'this patient',step:'type',choice:null,community:null,letter:{state:'loading'},reads:0,accepted:'',opened:false,
      view:false,busy:false,error:'',mail:'',why:undefined,connect:false,shown:Date.now(),hold:HOLD,
      noOp:/No new operation is recorded/.test(dischargeOptionsHTML(p,null))};
    const ctx=c;
    getCurrentUserForAudit().then(u=>{ctx.who=u;}).catch(()=>{});
    if(window.ConnectHub&&ConnectHub.has)ConnectHub.has(SB).then(ok=>{ctx.connect=!!ok;}).catch(()=>{});
    draw();openMo();
    readLetter(ctx).then(()=>{if(alive(ctx)&&ctx.step==='letter'&&!ctx.busy)letterDone(ctx)?go('final',HOLD_AUTO):draw();});
  }

  // The letter tab reports each save here; the current version's own window listens too.
  const before=window.onDischargeLetterSaved;
  window.onDischargeLetterSaved=function(patientId,letterId){
    try{if(typeof before==='function')before(patientId,letterId);}catch(e){}
    look(patientId);
  };
  window.addEventListener('focus',()=>look());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)look();});
  window.DischargeSteps={open,_:{typedDay,state:()=>c}};
})();
