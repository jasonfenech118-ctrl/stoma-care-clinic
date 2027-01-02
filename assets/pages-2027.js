/* Three pages that only Stoma Roster 2027 has (index.html?embed=1 in its frame), because the
   top bar of the current version is out of sight there:
     bell   Reminders: the bell's own panel and the to-do panel, side by side
     help   Help (assets/manual.js)
     tools  the two buttons of tools still being tested: Unfiled emails and the Research workspace
   Nothing is worked out again: the lists, the rules and the saving are those of index.html.
   Does nothing in the current version itself. */
(function(){
  'use strict';
  if(!document.documentElement.classList.contains('ws-embed')||window.top===window)return;
  const $=id=>document.getElementById(id);
  const isOn=name=>$('page-'+name).classList.contains('active');

  // The two panels move onto the page, and stay open there.
  $('page-bell').append($('task-input-panel'),$('bell-panel'));
  $('task-input-panel').classList.add('open');$('bell-panel').classList.add('open');
  window.closeReminderPanel=window.closeTaskInputPanel=()=>{};

  // Each button still shows or hides itself by who is signed in, and keeps its own number.
  [['email-inbox-btn','📥 Unfiled emails'],['research-btn','🔬 Research workspace']].forEach(([id,label])=>{
    const b=$(id);if(!b)return;
    b.className='psm-btn'+(id==='email-inbox-btn'?' email-inbox-btn':'');b.querySelector('span').textContent=label;b.querySelector('span').removeAttribute('aria-hidden');b.removeAttribute('aria-label');
    $('tools-body').append(b);
  });

  // The to-do panel is drawn again after every reading: what is being typed there is kept.
  const BOXES=['pending-reminder-input','dated-reminder-input','dated-reminder-date'];
  let adding=false;
  ['addPendingReminderTask','addDatedClinicReminder'].forEach(fn=>{
    const add=window[fn];
    window[fn]=async function(){
      const other=BOXES.filter(id=>id.startsWith('pending')===(fn!=='addPendingReminderTask')).map(id=>[id,$(id).value]);
      adding=true;try{return await add.apply(this,arguments);}finally{adding=false;other.forEach(([id,v])=>{$(id).value=v;});}
    };
  });
  const setBell=window.updateReminderBadges;let told='';
  window.updateReminderBadges=function(){
    const answer=setBell.apply(this,arguments);
    if(!adding){
      const typed=BOXES.map(id=>[id,$(id)&&$(id).value]).filter(x=>x[1]);
      if(typed.length)Promise.resolve().then(()=>typed.forEach(([id,v])=>{const el=$(id);if(el&&!el.value)el.value=v;}));
    }
    tell();return answer;
  };
  // 2027 shows the number on its bell and on Today. Numbers only: no name leaves this page.
  function tell(){
    if(sitingReminders.handoverError===undefined)return;   // nothing has been read yet
    const flange=(sitingReminders.items||[]).filter(r=>r.kind==='flange').length;
    const m=JSON.stringify({type:'reminders',n:clinicReminderBadgeTotal(),flange,failed:!!sitingReminders.handoverError});
    if(m!==told){told=m;try{window.parent.postMessage(JSON.parse(m),location.origin);}catch(e){}}
  }

  // Called by switchTab once the page is on screen.
  function shown(name){
    if(name==='bell'){
      if(!$('pending-reminder-input'))$('task-input-body').innerHTML=renderTaskInputPanelBody();
      Promise.resolve(refreshReminders()).catch(e=>console.error(e));
    }else if(name==='help'&&!$('help-body').firstChild)renderManual('help-body');
  }
  // Written there and not added yet.
  const typed=()=>BOXES.some(id=>$(id)&&$(id).type==='text'&&$(id).value.trim());
  const clear=()=>BOXES.forEach(id=>{if($(id))$(id).value='';});
  window.Pages2027={shown,typed,clear};
  ['bell','help'].filter(isOn).forEach(shown);
  tell();
})();
