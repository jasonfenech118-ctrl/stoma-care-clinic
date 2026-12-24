/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 V2 — workspaces added by the V2 design (overview, clinical
   care, staff roster, inventory, analytics, administration). Read-only views
   over WSData; patient data is only ever put on the page as text. Each
   workspace links to the exact page of the current version to make changes.
   ─────────────────────────────────────────────────────────────────────────── */
window.WSViews2=(()=>{
  'use strict';
  const V=window.WSViews,U=()=>WSData.util,h=(...a)=>V.h(...a),I=n=>WSIcons.svg(n);
  const chip=(t,tone)=>V.chip(t,tone);
  const skel=n=>h('div',{role:'status','aria-label':'Loading'},Array.from({length:n||3},(_,i)=>h('span',{class:'v2-skel',style:'width:'+(90-i*12)+'%'})));
  const fail=e=>h('p',{class:'ws-alert',role:'alert'},'Could not load this from the database: '+String(e&&e.message||e)+'. ',h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:ev=>{ev.target.closest('[data-retry]')&&ev.target.closest('[data-retry]').__retry&&ev.target.closest('[data-retry]').__retry();}},'Try again'));
  const stale=e=>String(e&&e.message)==='stale';
  const card=(cls,...kids)=>h('section',{class:'v2-card '+(cls||'')},...kids);
  const classicLink=(ctx,label,tab)=>h('a',{class:'ws-btn ws-btn-sm',href:ctx.classic(tab)},I('external'),label);
  // Fill `host` from a promise; a failure offers "Try again" (input and state kept).
  function load(host,make,draw){
    host.dataset.retry='1';
    const run=()=>{host.replaceChildren(skel());make().then(v=>host.replaceChildren(...[].concat(draw(v)))).catch(e=>{if(!stale(e))host.replaceChildren(fail(e));});};
    host.__retry=run;run();return host;
  }
  const thisMonth=()=>{const t=U().today();return {y:+t.slice(0,4),m:+t.slice(5,7)-1};};
  const isoLong=d=>{const x=new Date(d+'T12:00:00');return x.toLocaleDateString('en-MT',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Malta'});};

  /* ---------- shared figures (Today + alerts) ---------- */
  // Every count is a plain rule over the records (no predictions). The two
  // worklists (follow-ups to book, postop discharges) use the current
  // version's own rules, so the numbers match its pages.
  const maltaNow=()=>new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Malta',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
  // The time of a clinic visit; none for a tele follow-up, which has no time to wait for.
  const slotOf=a=>WSData.isTele(a)?'':String(a.appt_slot||'').slice(0,5);
  const bySlot=(a,b)=>slotOf(a).localeCompare(slotOf(b));
  async function figures(ctx){
    const [{rows:P},{rows:A},{rows:S},{rows:B}]=await Promise.all([WSData.patients(),WSData.appointments(),
      WSData.staff().catch(e=>{if(stale(e))throw e;return {rows:[]};}),(WSData.bankStaff?WSData.bankStaff():Promise.resolve({rows:[]})).catch(e=>{if(stale(e))throw e;return {rows:[]};})]);
    const t=U().today();
    // The patients on the Handover with their next flange change. If the admissions
    // cannot be read, say so instead of showing that nothing is due.
    let ward=null;try{ward=(await WSData.ward()).rows;}catch(e){if(stale(e))throw e;}
    const inp=ward?ward.map(x=>x.p):P.filter(p=>p.is_inpatient&&!p._offWard);
    let duty=null;try{const {y,m}=thisMonth();const md=await WSData.rosterMonth(y,m);duty=WSRoster.onDuty(WSRoster.month(y,m,md,{isAdmin:ctx.isAdmin}),t);}catch(e){if(stale(e))throw e;}
    let fu=null;try{fu=await WSData.followupWorklist();}catch(e){if(stale(e))throw e;}
    const live=a=>a.status!=='cancelled';
    const today=A.filter(a=>U().iso(a.appt_date)===t&&live(a)).sort(bySlot);
    const sched5=inp.filter(p=>!String(p.schedule_five_permit||'').trim()),letters=inp.filter(p=>!String(p.discharge_letter||'').trim());
    const flange=ward?ward.filter(x=>x.due&&x.due<=t):null;
    const now=maltaNow();
    // Booked for today, time already passed, not yet marked Attended or Did not attend.
    const unmarked=today.filter(a=>a.status==='booked'&&/^\d{2}:\d{2}$/.test(slotOf(a))&&slotOf(a)<now);
    return {P,A,S,B,t,now,inp,today,unmarked,fu,sched5,letters,flange,doubles:WSData.doubleBookings(A),duty};
  }
  function alerts(ctx){
    return figures(ctx).then(f=>{
      const out=[];   // page: where it leads (the ticks of Staff access)
      if(!f.flange)out.push({page:'handover',tone:'warn',title:'Flange changes not checked',text:'The admissions could not be read — look at the Handover',go:ctx.openHandover});
      (f.flange||[]).forEach(x=>out.push({page:'patient-record',tone:x.due<f.t?'bad':'warn',title:'Flange change '+(/^0/.test(x.due)?'— type the date again':x.due<f.t?'overdue':'due today'),text:x.p._name+' · due '+U().fmt(x.due),go:()=>ctx.openPatient(x.p.id)}));
      if(f.sched5.length)out.push({page:'handover',tone:'warn',title:'Schedule V permit not done',text:f.sched5.length+' inpatient'+(f.sched5.length===1?'':'s'),go:ctx.openHandover});
      if(f.letters.length)out.push({page:'handover',tone:'warn',title:'Discharge letter not done',text:f.letters.length+' inpatient'+(f.letters.length===1?'':'s'),go:ctx.openHandover});
      if(f.doubles.length)out.push({page:'appointments',tone:'bad',title:'Possible double booking',text:f.doubles.length+' slot'+(f.doubles.length===1?'':'s')+' with two appointments for one nurse',go:()=>ctx.open('appointments',{section:'doubles'})});
      if(f.fu&&f.fu.rows.length)out.push({page:'staff-audit',tone:'warn',title:'Follow-ups to book',text:f.fu.rows.length+' patient'+(f.fu.rows.length===1?'':'s')+' due with no appointment',go:()=>ctx.open('page',{tab:'staff-audit',from:'today'})});
      return out.filter(x=>ctx.may(x.page));
    });
  }

  // Open complications of the patients in the Registry; nobody has to act on one
  // of a patient who has died.
  const openComplications=P=>P.filter(p=>p._registered&&p._status!=='Deceased').flatMap(p=>p._comp.filter(c=>c.status==='open').map(c=>({p,c})));

  /* ---------- Today ---------- */
  const dayName=d=>new Date(d+'T12:00:00').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'Europe/Malta'});
  const shortDay=d=>new Date(d+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'Europe/Malta'});
  const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const plural=(n,w)=>n+' '+w+(n===1?'':'s');
  function overview(ctx){
    // Only what leads to a page this account may open (the ticks of Staff access).
    const may=ctx.may,t=U().today(),tomorrow=U().addDays(t,1);
    const ownerKey='sr2027-owner:'+(ctx.user().id||'');
    const getOwner=()=>{try{const v=localStorage.getItem(ownerKey);return v==='all'||WSData.OWNERS.includes(v)?v:'all';}catch(e){return 'all';}};
    const setOwner=v=>{try{localStorage.setItem(ownerKey,v);}catch(e){}};
    const strip=h('div',{class:'v2-w-12 v2-today-strip',dataset:{widget:'kpis'}},[0,1,2,3].map(()=>h('div',{class:'v2-card v2-metric'},skel(2))));
    const todo=h('div',{dataset:{widget:'priority'}},card('',h('h2',null,'To do'),skel(4)));
    const clinic=h('div',{dataset:{widget:'clinic'}},card('',h('h2',null,"Today’s clinic"),skel(3)));
    const ward=h('div',{dataset:{widget:'inpatients'}},card('',h('h2',null,'Inpatients'),skel(3)));
    const recent=h('div',{class:'v2-w-12',dataset:{widget:'recent'},hidden:true});
    const grid=h('div',{class:'v2-grid v2-today'},strip,h('div',{class:'v2-w-6 v2-today-col'},todo),h('div',{class:'v2-w-6 v2-today-col'},may('appointments')&&clinic,may('handover')&&ward),recent);

    const metric=(id,label,value,foot,go,extra)=>h('button',{type:'button',class:'v2-card v2-metric',dataset:{metric:id},onclick:go,'aria-label':label+': '+value+'. '+foot},
      h('span',{class:'v2-mlabel'},label),h('strong',null,String(value)),extra||null,h('span',{class:'v2-mfoot'},foot,' ',I('chevronRight')));
    const patientBtn=p=>h('button',{type:'button',class:'ws-btn ws-btn-sm ws-btn-ghost v2-today-name',onclick:()=>ctx.openPatient(p.id)},p._name);
    const STATUS={booked:'Booked',attended:'Attended',did_not_attend:'Did not attend'};
    const TONE={booked:'accent',attended:'good',did_not_attend:'bad'};

    Promise.all([figures(ctx),WSData.postopWorklist().catch(e=>{if(stale(e))throw e;return null;}),WSData.sitings().catch(e=>{if(stale(e))throw e;return null;}),WSData.temporary().catch(e=>{if(stale(e))throw e;return null;})]).then(([f,postop,sit,temp])=>{
      const byId=new Map(f.P.map(p=>[String(p.id),p]));
      const live=a=>a.status!=='cancelled';
      const tomorrowList=f.A.filter(a=>U().iso(a.appt_date)===tomorrow&&live(a)).sort(bySlot);
      const upcoming=f.today.filter(a=>a.status==='booked'&&/^\d{2}:\d{2}$/.test(slotOf(a))&&slotOf(a)>=f.now);
      const flags=p=>{const x=(f.flange||[]).find(y=>String(y.p.id)===String(p.id)),out=[];
        if(x)out.push(V.chip(/^0/.test(x.due)?'Flange date not complete':x.due<f.t?'Flange overdue':'Flange due today',x.due<f.t?'bad':'warn'));
        if(f.sched5.includes(p))out.push(V.chip('Schedule V not done','warn'));
        if(f.letters.includes(p))out.push(V.chip('Letter not done','warn'));
        return out;};
      const flagged=f.inp.filter(p=>flags(p).length);
      // On the Handover only: shown beside the inpatients, never counted with them.
      const temps=temp||[],late=temps.filter(x=>x.days>=3);

      /* figures strip */
      const duty=f.duty||[];
      const dutyLabel=x=>x.name+(x.cell.code==='TIL'?' (time in lieu)':x.cell.code==='OT'?' (overtime)':'');
      // Staff on duty: the names take the place of a number.
      const dutyTile=h('button',{type:'button',class:'v2-card v2-metric v2-metric-duty',dataset:{metric:'duty',count:f.duty?String(duty.length):''},onclick:()=>ctx.open('roster',{view:'day'}),
          'aria-label':'Staff on duty: '+(f.duty?(duty.length?duty.map(dutyLabel).join(', '):'nobody'):'roster not readable')+'. Open staff roster',title:f.duty?duty.map(dutyLabel).join('\n'):''},
        h('span',{class:'v2-mlabel'},'Staff on duty'+(f.duty?' · '+duty.length:'')),
        h('span',{class:'v2-duty'},!f.duty?'Roster not readable':duty.length?[...(duty.length>4?duty.slice(0,3):duty).map(x=>h('span',null,x.name,x.cell.code!=='D'?h('em',null,x.cell.code==='TIL'?'TIL':'OT'):null)),
          duty.length>4?h('span',{class:'v2-duty-more'},'+'+(duty.length-3)+' more'):null].filter(Boolean):'Nobody on duty'),
        h('span',{class:'v2-mfoot'},'Open staff roster',' ',I('chevronRight')));
      const clinicOpen=may('appointments');
      strip.replaceChildren(...[
        clinicOpen&&metric('appointments','Appointments today',f.today.length,upcoming.length?plural(upcoming.length,'patient')+' still to come':'None still to come',()=>ctx.open('appointments',{date:f.t})),
        clinicOpen&&metric('tomorrow','Tomorrow',tomorrowList.length,shortDay(tomorrow)+' · open the list',()=>ctx.open('page',{tab:'appointments',date:tomorrow})),
        may('handover')&&metric('inpatients','Inpatients',f.inp.length,[flagged.length?flagged.length+' with something to do':'',temps.length?temps.length+' temporary':''].filter(Boolean).join(' · ')||'Open handover',ctx.openHandover),
        may('roster')&&dutyTile].filter(Boolean));
      strip.hidden=!strip.childElementCount;

      /* to do: most urgent first; each line opens the page where it is done */
      const line=(id,label,n,tone,go,note)=>h('button',{type:'button',class:'ws-btn v2-today-action',dataset:{todo:id},onclick:go,'aria-label':label+': '+n+(note?'. '+note:'')},
        h('span',null,label,note?h('small',null,note):null),h('span',{class:'v2-tag'+(tone?' is-'+tone:'')},String(n)),I('chevronRight'));
      const sitingOn=d=>sit?sit.rows.filter(x=>U().iso(x.session_date)===d&&x.status!=='cancelled').length:0;
      const openComp=openComplications(f.P).length;
      const PAGE={doubles:'appointments',unmarked:'appointments',postop:'postop','siting-today':'siting','siting-tomorrow':'siting',complications:'complications'};   // the others: the Handover
      const lines=[
        ['doubles','Possible double bookings',f.doubles.length,'bad',()=>ctx.open('appointments',{section:'doubles'})],
        ['flange','Flange changes due or overdue',f.flange?f.flange.length:0,f.flange&&f.flange.some(x=>x.due<f.t)?'bad':'warn',ctx.openHandover],
        ['unmarked','Today’s appointments not marked yet',f.unmarked.length,'warn',()=>ctx.open('appointments',{date:f.t}),'Time passed — mark Attended or Did not attend'],
        ['sched5','Schedule V permits not done',f.sched5.length,'warn',ctx.openHandover],
        ['letters','Discharge letters not done',f.letters.length,'warn',ctx.openHandover],
        ['temporary','Temporary patients for 3 days or more',late.length,'warn',ctx.openHandover,'Add them to the registry if the clinic follows them'],
        ['postop','Postop discharges to book',postop?postop.rows.length:0,'warn',()=>ctx.open('page',{tab:'postop'}),postop&&postop.rows.length?'Longest wait since '+U().fmt(postop.rows[0].ep.discharge_date):null],
        ['siting-today','Siting sessions today',sitingOn(f.t),'',()=>ctx.open('page',{tab:'siting'})],
        ['siting-tomorrow','Siting sessions tomorrow',sitingOn(tomorrow),'',()=>ctx.open('page',{tab:'siting'})],
        ['complications','Open complications',openComp,'',()=>ctx.open('care',{tab:'complications'})]
      ].filter(x=>x[2]>0&&may(PAGE[x[0]]||'handover')).map(x=>line(...x));
      if(!f.flange&&may('handover'))lines.unshift(line('flange','Flange changes due or overdue','—','warn',ctx.openHandover,'Could not be checked here — look at the Handover'));
      if(!postop&&may('postop'))lines.push(line('postop','Postop discharges','—','',()=>ctx.open('page',{tab:'postop'}),'Could not be counted here — open the list'));
      const fuBox=h('div',{class:'v2-today-fu'});
      const drawFu=()=>{
        const who=getOwner(),rows=f.fu?f.fu.rows.filter(r=>who==='all'||r.owner===who):[];
        const over=rows.filter(r=>r.overdue).length,now=rows.length-over;
        const sel=h('select',{id:'v2-fu-owner','aria-label':'Nurse owner',onchange:e=>{setOwner(e.target.value);drawFu();}},
          h('option',{value:'all'},'Everyone'),WSData.OWNERS.map(o=>h('option',{value:o},o)));
        sel.value=who;
        const go=()=>ctx.open('page',{tab:'staff-audit',from:'today'});   // from: the list these figures were counted from
        const body=!f.fu?[h('p',{class:'ws-note'},'Could not be counted here. ',h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:go},'Open Follow-up Planning'))]:
          over||now?[over?line('fu-overdue','Overdue (earlier months)',over,'bad',go):null,now?line('fu-month','Due this month — '+MONTHS[f.fu.nowKey%100-1],now,'warn',go):null]:
          [h('p',{class:'ws-empty'},who==='all'?'Nobody is waiting to be booked.':'Nobody of '+who+'’s is waiting to be booked.')];
        fuBox.replaceChildren(h('div',{class:'v2-today-fu-head'},h('h3',null,'Follow-ups to book'),h('label',null,h('span',null,'Nurse owner'),sel)),...body.filter(Boolean));
      };
      if(may('staff-audit'))drawFu();
      todo.replaceChildren(card('',h('h2',null,'To do'),h('div',{class:'v2-today-rem',hidden:true}),
        lines.length?h('div',{class:'v2-today-lines'},lines):h('p',{class:'ws-empty v2-today-clear'},'Nothing waiting here — all clear.'),may('staff-audit')&&fuBox));
      if(ctx.waiting)ctx.waiting();   // the bell's reminders and the weekly order (app.js)

      /* clinic: today until the last booking has passed, then tomorrow */
      const row=a=>{const p=byId.get(String(a.patient_id));return h('div',{class:'v2-item v2-appt'},
        h('span',{class:'v2-appt-time'},V.timeOf(a)||'—'),
        h('span',{class:'v2-appt-who'},p?patientBtn(p):h('span',null,'Patient not found'),h('span',{class:'v2-appt-nurse'},V.apptNurse(a,f.S,f.B))),
        V.chip(STATUS[a.status]||String(a.status||''),TONE[a.status]||''));};
      const list=(rows,max)=>[rows.slice(0,max).map(row),rows.length>max?h('details',{class:'v2-today-earlier'},h('summary',null,'Show '+(rows.length-max)+' more'),rows.slice(max).map(row)):null];
      if(upcoming.length){
        const earlier=f.today.filter(a=>!upcoming.includes(a));
        clinic.replaceChildren(card('',h('div',{class:'v2-card-head'},h('h2',null,'Today’s clinic'),h('span',{class:'v2-tag'},upcoming.length+' still to come')),
          list(upcoming,6),
          earlier.length?h('details',{class:'v2-today-earlier'},h('summary',null,'Earlier today ('+earlier.length+')'),earlier.map(row)):null,
          h('div',{class:'v2-card-actions'},h('button',{type:'button',class:'ws-btn ws-btn-sm v2-today-list',onclick:()=>ctx.open('appointments',{date:f.t})},I('appointments'),'Open today’s Daily Clinic'))));
      }else{
        const next=f.A.filter(a=>U().iso(a.appt_date)>tomorrow&&live(a)).map(a=>U().iso(a.appt_date)).sort()[0];
        clinic.replaceChildren(card('',h('div',{class:'v2-card-head'},h('h2',null,'Tomorrow’s clinic'),h('span',{class:'v2-tag'},dayName(tomorrow))),
          h('p',{class:'ws-note'},f.today.length?'Today’s clinic is finished — here is tomorrow’s list.':'No appointments today — here is tomorrow’s list.'),
          tomorrowList.length?list(tomorrowList,8):h('p',{class:'ws-empty'},'Nothing booked for tomorrow yet.'+(next?' Next booked day: '+dayName(next)+'.':'')),
          f.today.length?h('details',{class:'v2-today-earlier'},h('summary',null,'Today’s appointments ('+f.today.length+')'),f.today.map(row)):null,
          h('div',{class:'v2-card-actions'},
            h('button',{type:'button',class:'ws-btn ws-btn-sm ws-btn-primary v2-today-print',onclick:()=>ctx.open('page',{tab:'appointments',date:tomorrow,print:'1'})},I('print'),'Print tomorrow’s list'),
            h('button',{type:'button',class:'ws-btn ws-btn-sm v2-today-list',onclick:()=>ctx.open('appointments',{date:f.t})},I('appointments'),'Today’s Daily Clinic'))));
      }

      /* inpatients with what each still needs */
      const whereOf=(w,bed)=>[w,bed?'bed '+bed:''].filter(Boolean).join(' · ');
      const inpRows=f.inp.slice().sort((a,b)=>(flags(b).length-flags(a).length)||a._name.localeCompare(b._name)).map(p=>{
        const where=whereOf(p.inpatient_ward,p.inpatient_bed);
        return h('div',{class:'v2-item v2-inpt'},h('span',{class:'v2-inpt-who'},patientBtn(p),where?h('span',{class:'v2-appt-nurse'},where):null),h('span',{class:'v2-inpt-flags'},flags(p)));}).concat(temps.map(x=>h('div',{class:'v2-item v2-inpt',dataset:{temporary:x.id}},
        h('span',{class:'v2-inpt-who'},h('button',{type:'button',class:'ws-btn ws-btn-sm ws-btn-ghost v2-today-name',title:'Not in the registry: on the Handover only',onclick:ctx.openHandover},x.name),h('span',{class:'v2-appt-nurse'},whereOf(x.ward,x.bed))),
        h('span',{class:'v2-inpt-flags'},V.chip('Temporary','')))));
      ward.replaceChildren(card('',h('div',{class:'v2-card-head'},h('h2',null,'Inpatients'),h('span',{class:'v2-tag'},f.inp.length+(temps.length?' + '+temps.length+' temporary':''))),
        temp?null:h('p',{class:'ws-note'},'The temporary patients could not be read here — look at the Handover.'),
        inpRows.length?[inpRows.slice(0,8),inpRows.length>8?h('details',{class:'v2-today-earlier'},h('summary',null,'Show '+(inpRows.length-8)+' more'),inpRows.slice(8)):null]:h('p',{class:'ws-empty'},'No inpatients on the handover.'),
        h('div',{class:'v2-card-actions'},h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:ctx.openHandover},I('bed'),'Open handover'))));

      /* recent and favourite patients: only when there are some */
      const ids=[...new Set([...ctx.favourites(),...ctx.recent()])];const ps=ids.map(id=>byId.get(String(id))).filter(Boolean).slice(0,8);
      if(ps.length){recent.hidden=false;recent.replaceChildren(card('',h('h2',null,'Recent and favourite patients'),
        h('div',{class:'v2-today-recent'},ps.map(p=>h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>ctx.openPatient(p.id)},ctx.isFav(p.id)?I('star'):null,p._name,h('span',{class:'sr-only'},ctx.isFav(p.id)?' (favourite)':' (recent)'))))));}
    }).catch(e=>{if(!stale(e))grid.prepend(h('div',{class:'v2-w-12'},fail(e)));});
    return {el:grid,lede:isoLong(t)};
  }

  /* ---------- Clinical care ---------- */
  function care(ctx){
    // Open complications has its own page; Handover, Postop Discharges and
    // Surgical Rotation open the current version's own pages.
    const body=load(h('div'),()=>WSData.patients(),({rows})=>{
      const list=openComplications(rows).sort((a,b)=>String(b.c.date).localeCompare(String(a.c.date)));
      return list.length?h('div',{class:'ws-table-wrap'},h('table',{class:'ws-table'},h('thead',null,h('tr',null,['Patient','Complication','Since','Status'].map(c=>h('th',{scope:'col'},c)))),
        h('tbody',null,list.map(({p,c})=>h('tr',null,h('td',null,h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>ctx.openPatient(p.id)},p._name)),h('td',null,c.text),h('td',null,c.date?U().fmt(c.date):'—'),h('td',null,chip('Open','bad')))))))
        :h('p',{class:'ws-empty'},'No open complications recorded.');});
    return {state:{tab:'complications'},el:body};
  }

  /* ---------- Staff roster ---------- */
  // The words of the Daily Attendance page (assets/daily-attendance.js); "not recorded" is a dash.
  const ATTENDANCE={present:'Present',sick:'Sick',absent:'Absent',late:'Present (late)',left_early:'Present (left early)',off_leave:'Off / leave'};
  function roster(ctx,state){
    const tm=thisMonth();
    const st=Object.assign({view:matchMedia('(max-width:760px)').matches?'day':'month',y:tm.y,m:tm.m,day:U().today()},state||{});
    const body=h('div',{'aria-live':'polite'});
    const views=[['month','Month'],['week','Week'],['day','Day']];
    const seg=h('div',{class:'v2-seg',role:'group','aria-label':'Roster view'},views.map(([id,l])=>h('button',{type:'button','aria-pressed':String(st.view===id),dataset:{view:id},onclick:()=>{st.view=id;sync();draw();}},l)));
    const label=h('strong',{'aria-live':'polite'});
    const sync=()=>seg.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===st.view)));
    function move(n){
      if(st.view==='month'){let m=st.m+n,y=st.y;if(m<0){m=11;y--;}if(m>11){m=0;y++;}st.m=m;st.y=y;st.day=y+'-'+String(m+1).padStart(2,'0')+'-01';}
      else{st.day=U().addDays(st.day,st.view==='week'?7*n:n);st.y=+st.day.slice(0,4);st.m=+st.day.slice(5,7)-1;}
      draw();
    }
    const codeEl=c=>h('span',{class:'v2-code'+(c.cod?' is-cod':''),dataset:{code:c.code||'',shade:c.cod?.label||c.code||''},title:(c.label||'')+(c.vacationHours?' · '+c.vacationHours+'h':'')+(c.cod?' · '+c.cod.label+' '+U().fmt(c.cod.date):'')+(c.times?' · '+c.times:'')},
      h('span',{'aria-hidden':'true'},c.code||'·',c.vacationHours?h('small',null,c.vacationHours+'h'):null),h('span',{class:'sr-only'},(c.label||'Not rostered')+(c.vacationHours?', '+c.vacationHours+' hours':'')+(c.cod?', '+c.cod.label+' '+U().fmt(c.cod.date):'')));
    const DN=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
    function grid(month,days){
      const head=h('tr',null,h('th',{scope:'col'},'Staff'),days.map(d=>h('th',{scope:'col',class:(d.date===U().today()?'is-today ':'')+(d.holiday?'is-hol ':'')+(d.dow===0?'is-sun':''),title:d.holiday||'',dataset:{date:d.date}},DN[d.dow],h('br'),String(d.day))));
      const rows=(title,list)=>list.length?[h('tr',{class:'v2-sect'},h('th',{colspan:String(days.length+1),scope:'colgroup'},title)),...list.map(r=>h('tr',{dataset:{staff:r.name}},h('th',{scope:'row'},r.name,r.role?h('div',{class:'ws-note'},r.role):null),
        days.map(d=>{const c=r.cells.find(x=>x.date===d.date)||{};return h('td',{class:(d.date===U().today()?'is-today ':'')+(d.holiday?'is-hol ':'')+(d.dow===0?'is-sun':''),dataset:{date:d.date}},codeEl(c));})))]:[];
      return h('div',{class:'v2-roster-wrap',tabindex:'0',role:'region','aria-label':'Roster grid'},h('table',{class:'v2-roster'},h('thead',null,head),h('tbody',null,rows('Core staff',month.core),rows('Overtime staff',month.otRows),rows('TIL staff',month.tilRows))));
    }
    function draw(){
      const months=[[st.y,st.m]];
      if(st.view==='week'){const d=new Date(st.day+'T12:00:00'),mon=U().addDays(st.day,-((d.getDay()+6)%7)),sun=U().addDays(mon,6);if(sun.slice(0,7)!==mon.slice(0,7))months.splice(0,1,[+mon.slice(0,4),+mon.slice(5,7)-1],[+sun.slice(0,4),+sun.slice(5,7)-1]);else months.splice(0,1,[+mon.slice(0,4),+mon.slice(5,7)-1]);st.weekStart=mon;}
      label.textContent=st.view==='month'?new Date(st.y,st.m,15).toLocaleDateString('en-MT',{month:'long',year:'numeric'}):st.view==='week'?'Week of '+U().fmt(st.weekStart):isoLong(st.day);
      load(body,()=>Promise.all(months.map(([y,m])=>WSData.rosterMonth(y,m).then(d=>WSRoster.month(y,m,d,{isAdmin:ctx.isAdmin})))),ms=>{
        const merged={core:[],otRows:[],tilRows:[],days:[]};
        ms.forEach(mo=>{merged.days.push(...mo.days);['core','otRows','tilRows'].forEach(k=>mo[k].forEach(r=>{const ex=merged[k].find(x=>x.name===r.name);if(ex)ex.cells.push(...r.cells);else merged[k].push({...r,cells:r.cells.slice()});}));});
        if(st.view==='month')return [grid(merged,merged.days)];
        if(st.view==='week'){const days=merged.days.filter(d=>d.date>=st.weekStart&&d.date<=U().addDays(st.weekStart,6));return [grid(merged,days)];}
        const duty=WSRoster.onDuty(merged,st.day),all=[...merged.core,...merged.otRows,...merged.tilRows];
        const att=h('div'),attOpen=ctx.may('daily-attendance')||ctx.may('attendance-records');
        if(attOpen)load(att,()=>WSData.attendance(st.day),r=>r.missing||!r.rows.length?h('p',{class:'ws-note'},'No daily attendance saved for this day.'):h('div',{class:'ws-table-wrap'},h('table',{class:'ws-table'},h('thead',null,h('tr',null,h('th',{scope:'col'},'Staff'),h('th',{scope:'col'},'Attendance'))),
          h('tbody',null,r.rows.map(x=>h('tr',null,h('td',null,x.staff_name||''),h('td',null,ATTENDANCE[x.attendance_status]||'—')))))));
        return [h('p',{class:'ws-note',role:'status'},duty.length+' on duty'),h('div',{class:'v2-daycards'},all.map(r=>{const c=r.cells.find(x=>x.date===st.day)||{};return h('div',{class:'v2-daycard',dataset:{staff:r.name}},h('span',null,h('strong',null,r.name),h('br'),h('span',{class:'ws-note'},(c.label||'Not rostered')+(c.times?' · '+c.times:''))),codeEl(c));})),
          attOpen?V.h('details',{class:'ws-section'},h('summary',null,'Daily attendance'),h('div',{class:'ws-body'},att)):''];
      });
    }
    draw();
    return {state:st,el:h('div',null,
      h('div',{class:'v2-toolbar'},seg,h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-label':'Previous',onclick:()=>move(-1)},I('chevronLeft')),label,h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-label':'Next',onclick:()=>move(1)},I('chevronRight')),
        h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{const t=thisMonth();st.y=t.y;st.m=t.m;st.day=U().today();draw();}},'Today'),classicLink(ctx,'Edit the roster','roster')),
      h('div',{class:'v2-legend','aria-label':'Shift legend'},WSRoster.LEGEND.map(([c,l])=>h('span',null,h('span',{class:'v2-code'+(c.startsWith('COD-')?' is-cod':''),dataset:{shade:c},'aria-hidden':'true'},c),l))),
      h('p',{class:'ws-note'},'Read-only. Codes follow the same rules as the current roster (patterns, overtime, TIL, change of duty, vacation hours). Overtime and TIL rows and times are shown to administrators only.'),
      body)};
  }

  /* ---------- Inventory (weekly MML catalogue) ---------- */
  function inventory(ctx,state){
    const st=Object.assign({part:1,q:''},state||{});
    const O=window.ClinicOrdering;
    if(!O)return {el:h('p',{class:'ws-alert'},'The order catalogue could not be loaded.')};
    const list=h('div'),count=h('p',{class:'ws-note',role:'status','aria-live':'polite'});
    const q=h('input',{type:'search',placeholder:'Filter by code or description','aria-label':'Filter products',value:st.q,autocomplete:'off'});
    const parts=[[1,'Disposables (Part 1)'],[2,'Cleaning consumables (Part 2)']];
    const seg=h('div',{class:'v2-seg',role:'group','aria-label':'Order form'},parts.map(([id,l])=>h('button',{type:'button','aria-pressed':String(st.part===id),onclick:()=>{st.part=id;seg.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(parts[i][0]===id)));draw();}},l)));
    function draw(){
      const rows=(st.part===1?O.PART1:O.PART2)||[],t=st.q.trim().toLowerCase();
      const r=rows.filter(x=>!t||String(x.code||'').toLowerCase().includes(t)||String(x.desc||'').toLowerCase().includes(t));
      count.textContent=r.length+' of '+rows.length+' items';
      list.replaceChildren(r.length?h('div',{class:'ws-table-wrap'},h('table',{class:'ws-table'},h('thead',null,h('tr',null,h('th',{scope:'col'},'Code'),h('th',{scope:'col'},'Description'),h('th',{scope:'col'},st.part===1?'Standing top-up':'Unit'))),
        h('tbody',null,r.map(x=>h('tr',null,h('td',null,h('code',null,String(x.code||'—'))),h('td',null,String(x.desc||'')),h('td',null,String((st.part===1?x.topup:x.unit)||'—')))))))
        :h('p',{class:'ws-empty'},'No product matches.'));
    }
    q.addEventListener('input',()=>{st.q=q.value;draw();});
    const status=h('div');
    let week='';try{week=O.mostRecentDueSaturday(new Date());}catch(e){}
    if(week)load(status,()=>WSData.order(week),o=>h('p',null,'Order for the week ending ',h('strong',null,U().fmt(week)),': ',o?V.chip(o.status==='sent'?'Sent':'Draft — not sent yet',o.status==='sent'?'good':'warn'):V.chip('Not started','warn')));
    draw();
    return {state:st,el:h('div',null,
      h('div',{class:'v2-toolbar'},seg,[['Weekly MML','ordering'],['ESRF','esrf'],['Printing Press','printing-press']].filter(x=>ctx.may(x[1])).map(x=>classicLink(ctx,...x))),
      card('',h('h2',null,'This week'),status),
      h('div',{class:'ws-filters'},q),count,list,
      h('p',{class:'ws-note'},'Codes and descriptions are the official order forms. Product photographs are shown only from approved, licensed sources — none are loaded yet.'))};
  }

  /* ---------- Analytics ---------- */
  function analytics(ctx,state){
    const st=Object.assign({mode:'intelligence'},state||{});
    const body=h('div');
    const modes=[['intelligence','Clinical intelligence'],['service','Service activity']];
    const seg=h('div',{class:'v2-seg',role:'group','aria-label':'Analytics view'},modes.map(([id,l])=>h('button',{type:'button','aria-pressed':String(st.mode===id),onclick:()=>{st.mode=id;seg.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(modes[i][0]===id)));draw();}},l)));
    let inner=null;
    function draw(){inner=V.VIEWS[st.mode](ctx,st.mode==='intelligence'?st.inner:null);st.inner=st.mode==='intelligence'?inner.state:st.inner;body.replaceChildren(inner.el);}
    draw();
    return {state:st,el:h('div',null,h('div',{class:'v2-toolbar'},seg),body)};
  }

  /* ---------- Administration ---------- */
  function admin(ctx){
    const u=ctx.user(),live=RosterVersion.launched(),name=String(u.user_metadata&&u.user_metadata.full_name||'').trim();
    const box=(title,...rest)=>h('div',{class:'v2-w-6'},card('',h('h2',null,title),...rest));
    const btn=(icon,label,onclick)=>h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick},I(icon),label);
    const reports=[['Annual Report','annual-report'],['Data Analysis','data-analysis']].filter(x=>ctx.may(x[1])).concat(ctx.isOwner?[['Audit Trail','audit-trail'],['App Access Audit','login-audit']]:[]);
    return {el:h('div',{class:'v2-grid'},
      box('Account',V.h('dl',{class:'ws-dl'},name?h('dt',null,'Name'):null,name?h('dd',null,name):null,h('dt',null,'Signed in as'),h('dd',null,u.email||'—'),h('dt',null,'Role'),h('dd',null,ctx.isAdmin?'Administrator':'Nurse')),
        h('div',{class:'v2-toolbar'},classicLink(ctx,'My Profile','profile'),btn('door','Sign out',ctx.signOut))),
      box('Stoma Roster 2027',h('p',null,live?'Stoma Roster 2027 is the version in use.':'Private preview until 1 January 2027 at 00:01, when it opens for every nurse. Pages open here and save exactly as in the current version.'),
        h('div',{class:'v2-toolbar'},live?null:btn('back','Return to the current version',ctx.returnToClassic),btn('refresh','Reload data',ctx.refreshData))),
      ctx.isOwner?box('Staff access',h('p',null,'Tick what each person can open, or add somebody new: their account is made for you.'),
        h('div',{class:'v2-toolbar'},btn('idCard','Open Staff access',()=>ctx.open('staff')),btn('plus','Add a staff member',()=>ctx.open('staff',{add:'1'})))):null,
      // The two audit pages open for the owner only.
      reports.length?box(ctx.isOwner?'Reports and audit':'Reports',h('div',{class:'v2-toolbar'},reports.map(x=>classicLink(ctx,...x)))):null,
      box('This device',h('p',null,'Only your layout, theme and the ids of recently opened or starred patients are kept on this device (no clinical details).'),
        btn('trash','Clear recent and favourite patients',()=>{ctx.clearRecent();ctx.toast('Recent and favourite patients cleared on this device.');})))};
  }

  /* ---------- Staff access (Jason only) ---------- */
  // Saved by the database's own functions (sql/staff-access.sql), which answer Jason's account only and close what is not ticked.
  function staff(ctx,params){   // params.add: opened with "Add a staff member"
    const SA=window.StaffAccess,root=h('div',{class:'v2-staff'}),body=h('div'),pick=h('select',{id:'v2-staff-pick'});
    let people=[],shown='';
    const nameOf=p=>String(p.full_name||'').trim()||String(p.email||'').split('@')[0].split(/[._-]+/).filter(Boolean).map(w=>w[0].toUpperCase()+w.slice(1)).join(' ');
    const ticksOf=p=>SA.listOf({id:p.id,created_at:p.created_at,app_metadata:{clinic_pages:p.pages}});   // null: everything
    const sums=p=>{const l=ticksOf(p),n=l?SA.KEYS.filter(k=>l.includes(k)).length:0;return !l?'Everything':n?plural(n,'tick'):'Nothing yet';};
    const when=t=>t?new Date(t).toLocaleString('en-GB',{timeZone:'Europe/Malta',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'}):'not yet';
    const says=()=>h('p',{class:'ws-note v2-staff-says',role:'status'});
    const words=e=>/could not find the function/i.test(e.message||'')?'The database is not ready for this page yet. Run the staff access SQL in Supabase once, then try again.'
      :/fetch|network/i.test((e.name||'')+(e.message||''))?'Not saved. Check the connection and try again.':String(e.message||'Not saved. Try again.');
    async function ask(name,args){const {data,error}=await Promise.resolve(ctx.rpc(name,args)).catch(error=>({error}));if(error)throw new Error(words(error));return data;}
    const unsaved=on=>{if(on)root.dataset.unsaved='1';else delete root.dataset.unsaved;};

    /* The ticks: one for each page, one for a whole area, one for everything. */
    function ticks(list,changed){
      const page=new Map(),areas=[],tick=(label,cls)=>{const box=h('input',{type:'checkbox'});return [box,h('label',{class:'v2-staff-tick '+(cls||'')},box,h('span',null,label))];};
      const [all,allEl]=tick('Everything (also pages added later)','is-all');
      const draw=()=>{
        areas.forEach(([box,keys])=>{const n=keys.filter(k=>page.get(k).checked).length;box.checked=n===keys.length;box.indeterminate=n>0&&n<keys.length;});
        const n=SA.KEYS.filter(k=>page.get(k).checked).length;all.checked=n===SA.KEYS.length;all.indeterminate=n>0&&n<SA.KEYS.length;
      };
      const set=(keys,on)=>{keys.forEach(k=>{page.get(k).checked=on;});draw();changed();};
      const groups=SA.AREAS.map(([id,label,pages])=>{
        const keys=pages.map(p=>p[0]),[area,areaEl]=tick(label,'is-area');area.dataset.area=id;
        const rows=pages.map(([k,l])=>{const [box,el]=tick(l);box.dataset.page=k;box.checked=!list||list.includes(k);box.onchange=()=>{draw();changed();};page.set(k,box);return el;});
        areas.push([area,keys]);area.onchange=()=>set(keys,area.checked);
        return h('fieldset',null,h('legend',{class:'sr-only'},label),areaEl,pages.length>1?rows:null);
      });
      all.onchange=()=>set(SA.KEYS,all.checked);
      draw();
      return {el:h('div',null,allEl,h('div',{class:'v2-staff-areas'},groups)),value:()=>all.checked?['all']:SA.toSave(SA.KEYS.filter(k=>page.get(k).checked))};
    }

    function options(){
      pick.replaceChildren(h('option',{value:''},'Choose a person'),...people.map(p=>h('option',{value:p.id},nameOf(p)+' · '+sums(p))));
      pick.value=shown;
    }
    // One person: their ticks.
    function person(id){
      const p=people.find(x=>x.id===id);shown=p?p.id:'';unsaved(false);options();
      if(!p)return body.replaceChildren(h('p',{class:'ws-empty'},'Choose a person to see what they can open.'));
      const note=says(),save=h('button',{type:'button',class:'ws-btn ws-btn-primary',disabled:true},'Save');
      const list=ticks(ticksOf(p),()=>{unsaved(true);save.disabled=false;note.textContent='Not saved yet.';});
      save.onclick=async()=>{
        save.disabled=true;note.textContent='Saving…';
        try{p.pages=await ask('staff_access_save',{p_user:p.id,p_pages:list.value()});unsaved(false);options();note.textContent='Saved. It works at once.';}
        catch(e){save.disabled=false;note.textContent=e.message;}
      };
      body.replaceChildren(card('',h('h2',null,nameOf(p)),h('p',{class:'ws-note'},p.email,h('br'),'Last signed in: '+when(p.last_sign_in_at)),list.el,h('div',{class:'v2-staff-save'},save,note)));
    }
    // A new person: an account that can sign in at once, with a first password they change themselves.
    const LETTERS='abcdefghjkmnpqrstuvwxyz23456789';
    const firstPassword=()=>{const r=crypto.getRandomValues(new Uint32Array(12));return [...r].map((n,i)=>(i&&i%4===0?'-':'')+LETTERS[n%LETTERS.length]).join('');};
    function add(){
      shown='';unsaved(false);options();
      const field=(label,attrs)=>{const box=h('input',Object.assign({required:true,autocomplete:'off',spellcheck:'false'},attrs));return [box,h('label',null,h('span',null,label),box)];};
      const [name,nameEl]=field('Name and surname',{type:'text',maxlength:'80'}),[email,emailEl]=field('Email',{type:'email',maxlength:'200'}),
        [pass,passEl]=field('First password (they choose their own when they first sign in)',{type:'text',minlength:'8',maxlength:'72',value:firstPassword()});
      const note=says(),go=h('button',{class:'ws-btn ws-btn-primary'},'Add'),touched=()=>unsaved(true),list=ticks([],touched);
      [name,email].forEach(el=>el.addEventListener('input',touched));
      const form=h('form',{class:'v2-staff-form',onsubmit:async e=>{
        e.preventDefault();
        if(list.value().length===0){note.textContent='Tick what they can open.';return;}
        go.disabled=true;note.textContent='Adding…';
        try{const id=await ask('staff_access_add',{p_name:name.value,p_email:email.value,p_password:pass.value,p_pages:list.value()});unsaved(false);added({id,name:name.value.trim(),email:email.value.trim().toLowerCase(),pass:pass.value});}
        catch(e){go.disabled=false;note.textContent=e.message;}
      }},h('div',{class:'v2-staff-fields'},nameEl,emailEl,passEl),h('h3',null,'What they can open'),list.el,h('div',{class:'v2-staff-save'},go,h('button',{type:'button',class:'ws-btn',onclick:()=>person('')},'Cancel'),note));
      body.replaceChildren(card('',h('h2',null,'Add a staff member'),form));name.focus();
    }
    async function added(p){
      const text='Stoma Roster: '+new URL('../',location.href).href+'\nEmail: '+p.email+'\nFirst password: '+p.pass+'\nYou will be asked to choose your own password.',note=says();
      const title=h('h2',{tabindex:'-1'},p.name+' is added');
      body.replaceChildren(card('v2-staff-added',title,h('p',null,'Give them these lines. The password is not shown again.'),h('pre',null,text),
        h('div',{class:'v2-staff-save'},h('button',{type:'button',class:'ws-btn ws-btn-primary',onclick:()=>navigator.clipboard.writeText(text).then(()=>{note.textContent='Copied.';},()=>{note.textContent='Select the lines and copy them.';})},'Copy'),
          h('button',{type:'button',class:'ws-btn',onclick:()=>person(p.id)},'See what they can open'),note)));
      title.focus();
      try{await read();options();}catch(e){}
    }
    async function read(){
      const d=await ask('staff_access_list');
      people=(d.people||[]).filter(p=>p.id!==SA.OWNER).sort((a,b)=>nameOf(a).localeCompare(nameOf(b)));
      rules.hidden=d.rules>0;
    }
    const rules=h('p',{class:'ws-alert',role:'alert',hidden:true},'The ticks change the menus only: the rules in the database are missing. Run the staff access SQL again.');
    const leave=go=>()=>{if(!('unsaved' in root.dataset)||window.confirm('These ticks are not saved. Leave without saving them?'))go();else pick.value=shown;};
    pick.onchange=leave(()=>person(pick.value));
    load(root,read,()=>{setTimeout(()=>params&&params.add?add():person(shown));return [
      h('div',{class:'v2-toolbar'},h('label',{class:'v2-staff-who',for:'v2-staff-pick'},h('span',null,'Person'),pick),h('button',{type:'button',class:'ws-btn',id:'v2-staff-add',onclick:leave(add)},I('plus'),'Add a staff member')),
      rules,body,h('p',{class:'ws-note'},'Audit Trail, App Access Audit, Stoma Vision and CommCare communication have no tick: they stay with you for now. Your own account always opens everything.')];});
    return {el:root};
  }

  return {overview,care,roster,inventory,analytics,admin,staff,alerts,figures};
})();
