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
  const classicLink=(ctx,label,tab)=>h('a',{class:'ws-btn ws-btn-sm',href:ctx.classic(tab)},I('external'),label.replace(/ in Classic$/,''));
  // Fill `host` from a promise; a failure offers "Try again" (input and state kept).
  function load(host,make,draw){
    host.dataset.retry='1';
    const run=()=>{host.replaceChildren(skel());make().then(v=>host.replaceChildren(...[].concat(draw(v)))).catch(e=>{if(!stale(e))host.replaceChildren(fail(e));});};
    host.__retry=run;run();return host;
  }
  const awaitingOf=(P,A)=>{const t=U().today(),month=t.slice(0,7);const future=new Set(A.filter(x=>U().iso(x.appt_date)>=t&&x.status==='booked').map(x=>String(x.patient_id)));
    return P.filter(x=>x._status==='Active follow-up'&&x.followup_due_month&&String(x.followup_due_month).slice(0,7)<=month&&!future.has(String(x.id)));};
  function flangeDue(recs,pid){let due='';recs.filter(r=>String(r.patient_id)===String(pid)).forEach(r=>U().J(r.stoma_appliances).forEach(s=>{const d=U().iso(s&&s.flange_due);if(d&&(!due||d<due))due=d;}));return due;}
  function doubles(A){const t=U().today(),m=new Map();A.filter(x=>x.status!=='cancelled'&&U().iso(x.appt_date)>=t).forEach(x=>{const w=x.staff_id||x.bank_staff_id;if(!w||!x.appt_slot)return;const k=U().iso(x.appt_date)+'|'+x.appt_slot+'|'+w;m.set(k,(m.get(k)||[]).concat(x));});return [...m.values()].filter(v=>v.length>1);}
  const thisMonth=()=>{const t=U().today();return {y:+t.slice(0,4),m:+t.slice(5,7)-1};};
  const isoLong=d=>{const x=new Date(d+'T12:00:00');return x.toLocaleDateString('en-MT',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'Europe/Malta'});};

  /* ---------- shared figures (overview + alerts) ---------- */
  async function figures(ctx){
    const [{rows:P},{rows:A}]=await Promise.all([WSData.patients(),WSData.appointments()]);
    const t=U().today(),inp=P.filter(p=>p.is_inpatient);
    let recs=[];try{recs=inp.length?(await WSData.records(inp.map(p=>String(p.id)))).rows:[];}catch(e){if(stale(e))throw e;}
    let duty=null;try{const {y,m}=thisMonth();const md=await WSData.rosterMonth(y,m);duty=WSRoster.onDuty(WSRoster.month(y,m,md,{isAdmin:ctx.isAdmin}),t);}catch(e){if(stale(e))throw e;}
    const today=A.filter(a=>U().iso(a.appt_date)===t&&a.status!=='cancelled').sort((a,b)=>String(a.appt_slot||'').localeCompare(String(b.appt_slot||'')));
    const sched5=inp.filter(p=>!String(p.schedule_five_permit||'').trim()),letters=inp.filter(p=>!String(p.discharge_letter||'').trim());
    const flange=inp.map(p=>({p,due:flangeDue(recs,p.id)})).filter(x=>x.due&&x.due<=t);
    return {P,A,t,inp,today,awaiting:awaitingOf(P,A),sched5,letters,flange,doubles:doubles(A),duty};
  }
  function alerts(ctx){
    return figures(ctx).then(f=>{
      const out=[];
      f.flange.forEach(x=>out.push({tone:x.due<f.t?'bad':'warn',title:'Flange change '+(x.due<f.t?'overdue':'due today'),text:x.p._name+' · due '+U().fmt(x.due),go:()=>ctx.openPatient(x.p.id)}));
      if(f.sched5.length)out.push({tone:'warn',title:'Schedule V permit not done',text:f.sched5.length+' inpatient'+(f.sched5.length===1?'':'s'),go:()=>ctx.open('care')});
      if(f.letters.length)out.push({tone:'warn',title:'Discharge letter not done',text:f.letters.length+' inpatient'+(f.letters.length===1?'':'s'),go:()=>ctx.open('care')});
      if(f.doubles.length)out.push({tone:'bad',title:'Possible double booking',text:f.doubles.length+' slot'+(f.doubles.length===1?'':'s')+' with two appointments for one nurse',go:()=>ctx.open('appointments')});
      if(f.awaiting.length)out.push({tone:'warn',title:'Awaiting a follow-up appointment',text:f.awaiting.length+' patient'+(f.awaiting.length===1?'':'s'),go:()=>ctx.open('appointments')});
      return out;
    });
  }

  /* ---------- Overview (clinical command centre) ---------- */
  const WIDGETS={hero:'Welcome',kpis:'Key figures',clinic:"Today's clinic",priority:'Priority work',recent:'Recent and favourite patients',pathway:'Patient pathway'};
  function overview(ctx){
    const layout=ctx.layout();
    const grid=h('div',{class:'v2-grid'});
    const size=w=>w===3?'v2-w-12':w===1?'v2-w-4':'v2-w-6';
    const holder={};
    const settings=new Map(layout.overview.map(x=>[x.id,x]));
    grid.append(h('section',{class:'v2-card v2-w-12 v2-today-search','aria-label':'Find a patient'},
      h('div',null,h('p',{class:'v2-today-date'},isoLong(U().today())),h('h2',null,'Find a patient')),
      h('button',{type:'button',id:'v2-find-patient',class:'ws-btn ws-btn-primary','aria-haspopup':'dialog',onclick:ctx.findPatient},I('search'),'Search by name or ID card')));
    for(const id of ['priority','clinic','recent','kpis','pathway']){
      const x=settings.get(id),essential=id==='priority'||id==='clinic';
      if(!essential&&(!x||x.hidden))continue;
      const el=h('div',{class:essential?'v2-w-6':size(x.w),dataset:{widget:id}});
      holder[id]=el;grid.append(el);
    }
    const metric=(label,value,foot,go,id)=>h('button',{type:'button',class:'v2-card v2-metric',dataset:{metric:id},onclick:go,'aria-label':label+': '+value+'. '+foot},h('span',{class:'v2-mlabel'},label),h('strong',null,String(value)),h('span',{class:'v2-mfoot'},foot+' →'));
    if(holder.kpis){holder.kpis.append(h('div',{class:'v2-grid'},['a','b','c','d'].map(k=>h('div',{class:'v2-w-3'},h('div',{class:'v2-card v2-metric'},skel(2))))));}
    if(holder.clinic)holder.clinic.append(card('',h('h2',null,'Next appointments'),skel()));
    if(holder.priority)holder.priority.append(card('',h('h2',null,'Needs action'),skel()));
    if(holder.recent)holder.recent.append(card('',h('h2',null,'Recent and favourite patients'),skel(2)));
    if(holder.pathway){const flow=layout.flow;holder.pathway.append(card('',h('h2',null,'Patient pathway'),h('div',{class:'v2-flow'},flow.nodes.map((n,i)=>[i?h('span',{class:'v2-arrow','aria-hidden':'true'},'→'):null,h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>ctx.open(n.target)},n.label)])),
      h('p',{class:'ws-note'},'Layout only: the steps open the matching workspace.')));}
    figures(ctx).then(f=>{
      if(holder.kpis)holder.kpis.replaceChildren(h('div',{class:'v2-grid'},
        h('div',{class:'v2-w-3'},metric('Appointments today',f.today.length,'Open appointments',()=>ctx.open('appointments'),'appointments')),
        h('div',{class:'v2-w-3'},metric('Inpatient reviews',f.inp.length,'Open handover',ctx.openHandover,'inpatients')),
        h('div',{class:'v2-w-3'},metric('Awaiting follow-up',f.awaiting.length,'Open appointments',()=>ctx.open('appointments',{section:'awaiting'}),'awaiting')),
        h('div',{class:'v2-w-3'},metric('Staff on duty',f.duty?f.duty.length:'—',f.duty?'Open staff roster':'Roster not readable',()=>ctx.open('roster',{view:'day'}),'duty'))));
      if(holder.clinic){
        const byId=new Map(f.P.map(p=>[String(p.id),p]));
        const now=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Malta',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date());
        const slot=a=>String(a.appt_slot||'').slice(0,5);
        const next=f.today.filter(a=>a.status==='booked'&&/^\d{2}:\d{2}$/.test(slot(a))&&slot(a)>=now);
        const row=a=>{const p=byId.get(String(a.patient_id));return h('div',{class:'v2-item'},
          h('span',null,slot(a)?slot(a)+' · ':'',p?h('button',{type:'button',class:'ws-btn ws-btn-sm ws-btn-ghost',onclick:()=>ctx.openPatient(p.id)},p._name):'Patient not found'),
          V.chip(({booked:'Booked',attended:'Attended',did_not_attend:'Did not attend'})[a.status]||String(a.status||''),'accent'));};
        const shown=next.slice(0,5),earlier=f.today.filter(a=>!next.includes(a));
        holder.clinic.replaceChildren(card('',h('h2',null,'Next appointments'),
          shown.length?shown.map(row):h('p',{class:'ws-empty'},f.today.length?'No more booked appointments today.':'No appointments today.'),
          earlier.length?h('details',{class:'v2-today-earlier'},h('summary',null,'Other appointments today ('+earlier.length+')'),earlier.slice(0,5).map(row)):null,
          h('button',{type:'button',class:'ws-btn ws-btn-sm v2-today-list',onclick:()=>ctx.open('appointments',{date:f.t})},"View today’s appointments",I('chevronRight'))));
      }
      if(holder.priority){
        const tasks=[
          ['Possible double bookings',f.doubles.length,()=>ctx.open('appointments')],
          ['Flange changes due or overdue',f.flange.length,ctx.openHandover],
          ['Schedule V permits not done',f.sched5.length,ctx.openHandover],
          ['Discharge letters not done',f.letters.length,ctx.openHandover],
          ['Pending follow-ups',f.awaiting.length,()=>ctx.open('appointments',{section:'awaiting'})]
        ].filter(([,n])=>n>0);
        const row=([label,n,go])=>h('button',{type:'button',class:'ws-btn v2-today-action',onclick:go},
          h('span',null,label),h('span',{class:'v2-tag'},String(n)),I('chevronRight'));
        holder.priority.replaceChildren(card('',h('h2',null,'Needs action'),
          tasks.length?tasks.map(row):h('p',{class:'ws-empty'},'No outstanding items flagged here.')));
      }
      if(holder.recent){const ids=[...new Set([...ctx.favourites(),...ctx.recent()])];const ps=ids.map(id=>f.P.find(p=>String(p.id)===String(id))).filter(Boolean);
        holder.recent.replaceChildren(card('',h('h2',null,'Recent and favourite patients'),ps.length?ps.slice(0,8).map(p=>h('div',{class:'v2-item'},h('button',{type:'button',class:'ws-btn ws-btn-sm ws-btn-ghost',onclick:()=>ctx.openPatient(p.id)},p._name),ctx.isFav(p.id)?h('span',{class:'v2-tag'},'Favourite'):h('span',{class:'ws-note'},'Recent'))):h('p',{class:'ws-empty'},'Patients you open or star appear here (this account only).')));}
    }).catch(e=>{if(!stale(e))grid.prepend(h('div',{class:'v2-w-12'},fail(e)));});
    return {el:grid};
  }

  /* ---------- Clinical care ---------- */
  function care(ctx,state){
    const st=Object.assign({tab:'handover'},state||{});
    const body=h('div');
    const tabs=[['handover','Inpatient handover'],['rotation','Surgical rotation'],['complications','Open complications']];
    const seg=h('div',{class:'v2-seg',role:'group','aria-label':'Clinical care view'},tabs.map(([id,l])=>h('button',{type:'button',dataset:{careTab:id},'aria-pressed':String(st.tab===id),onclick:()=>{st.tab=id;seg.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(tabs[i][0]===id)));draw();ctx.navigationChanged();}},l)));
    function draw(){
      if(st.tab==='handover')body.replaceChildren(V.VIEWS.handover(ctx).el);
      else if(st.tab==='rotation')body.replaceChildren(load(h('div'),()=>WSData.rotation(),r=>{
        const d=r&&r.data;if(!d||!Array.isArray(d.sections))return h('p',{class:'ws-empty'},'No surgical rotation has been loaded yet.');
        const cols=Array.isArray(d.columns)&&d.columns.length===5?d.columns:['Consultants','Resident Specialist','HSTs','BSTs','FYs'];
        return [h('p',{class:'ws-note'},(d.title||'Surgical rotation')+(r.updated_at?' · updated '+U().fmt(r.updated_at):'')),...d.sections.map(s=>V.h('details',{class:'ws-section'},h('summary',null,s.name||'Team'),
          h('div',{class:'ws-body'},s.contact?h('p',{class:'ws-note'},s.contact):null,h('div',{class:'ws-table-wrap'},h('table',{class:'ws-table'},h('thead',null,h('tr',null,cols.map(c=>h('th',{scope:'col'},c)))),
            h('tbody',null,(s.rows||[]).map(row=>h('tr',null,row.slice(0,5).map(v=>h('td',null,String(v||'')))))))))))];}));
      else body.replaceChildren(load(h('div'),()=>WSData.patients(),({rows})=>{
        const list=rows.flatMap(p=>p._comp.filter(c=>c.status==='open').map(c=>({p,c}))).sort((a,b)=>String(b.c.date).localeCompare(String(a.c.date)));
        return list.length?h('div',{class:'ws-table-wrap'},h('table',{class:'ws-table'},h('thead',null,h('tr',null,['Patient','Complication','Since','Status'].map(c=>h('th',{scope:'col'},c)))),
          h('tbody',null,list.map(({p,c})=>h('tr',null,h('td',null,h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>ctx.openPatient(p.id)},p._name)),h('td',null,c.text),h('td',null,c.date?U().fmt(c.date):'—'),h('td',null,chip('Open','bad')))))))
          :h('p',{class:'ws-empty'},'No open complications recorded.');}));
    }
    draw();
    return {state:st,el:h('div',null,h('div',{class:'v2-toolbar'},seg,classicLink(ctx,'Handover in Classic','handover'),classicLink(ctx,'Surgical Rotation in Classic','surgical-rotation')),body)};
  }

  /* ---------- Staff roster ---------- */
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
        const att=h('div');
        load(att,()=>WSData.attendance(st.day),r=>r.missing||!r.rows.length?h('p',{class:'ws-note'},'No daily attendance saved for this day.'):h('div',{class:'ws-table-wrap'},h('table',{class:'ws-table'},h('thead',null,h('tr',null,h('th',{scope:'col'},'Staff'),h('th',{scope:'col'},'Attendance'))),
          h('tbody',null,r.rows.map(x=>h('tr',null,h('td',null,x.staff_name||''),h('td',null,String(x.status||x.code||x.attendance||'').toUpperCase()||'—')))))));
        return [h('p',{class:'ws-note',role:'status'},duty.length+' on duty'),h('div',{class:'v2-daycards'},all.map(r=>{const c=r.cells.find(x=>x.date===st.day)||{};return h('div',{class:'v2-daycard',dataset:{staff:r.name}},h('span',null,h('strong',null,r.name),h('br'),h('span',{class:'ws-note'},(c.label||'Not rostered')+(c.times?' · '+c.times:''))),codeEl(c));})),
          V.h('details',{class:'ws-section'},h('summary',null,'Daily attendance'),h('div',{class:'ws-body'},att))];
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
      h('div',{class:'v2-toolbar'},seg,classicLink(ctx,'Weekly MML in Classic','ordering'),classicLink(ctx,'ESRF','esrf'),classicLink(ctx,'Printing Press','printing-press')),
      card('',h('h2',null,'This week'),status),
      h('div',{class:'ws-filters'},q),count,list,
      h('p',{class:'ws-note'},'Codes and descriptions are the official order forms used by the current version. Product photographs are shown only from approved, licensed sources — none are loaded yet.'))};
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
    const u=ctx.user();
    return {el:h('div',{class:'v2-grid'},
      h('div',{class:'v2-w-6'},card('',h('h2',null,'Account'),V.h('dl',{class:'ws-dl'},h('dt',null,'Signed in as'),h('dd',null,u.email||'—'),h('dt',null,'Role'),h('dd',null,ctx.isAdmin?'Administrator':'Nurse'),h('dt',null,'Access check'),h('dd',null,'Account id verified with the server')))),
      h('div',{class:'v2-w-6'},card('',h('h2',null,'Stoma Roster 2027'),h('p',null,RosterVersion.launched()?'Stoma Roster 2027 is the version in use. Pages open here and save exactly as in the current version, which stays available.':'Private preview until 1 January 2027 at 00:01, when it opens for every nurse. Pages open here and save exactly as in the current version.'),
        h('div',{class:'v2-toolbar'},h('button',{type:'button',class:'ws-btn',onclick:ctx.returnToClassic},I('back'),'Return to the current version'),h('button',{type:'button',class:'ws-btn',onclick:ctx.refreshData},I('refresh'),'Reload data')))),
      h('div',{class:'v2-w-6'},card('',h('h2',null,'Administration in the current version'),h('div',{class:'v2-toolbar'},classicLink(ctx,'Audit Trail','audit-trail'),classicLink(ctx,'App Access Audit','login-audit'),classicLink(ctx,'Annual Report','annual-report'),classicLink(ctx,'Data Analysis','data-analysis')),
        h('p',{class:'ws-note'},'Audit retention and login restrictions are those of the current version; the preview does not change them.'))),
      h('div',{class:'v2-w-6'},card('',h('h2',null,'This device'),h('p',null,'The preview keeps only your layout, theme and the ids of recently opened or starred patients on this device (no clinical details).'),
        h('button',{type:'button',class:'ws-btn',onclick:()=>{ctx.clearRecent();ctx.toast('Recent and favourite patients cleared on this device.');}},I('trash'),'Clear recent and favourite patients'))))}
  }

  return {overview,care,roster,inventory,analytics,admin,alerts,figures,WIDGETS};
})();
