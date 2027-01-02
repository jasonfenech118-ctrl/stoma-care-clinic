/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 — the six workspaces and the dashboard card summaries.
   Views over WSData that only read, with one exception: on the patient page a
   complication can be marked resolved or removed. Patient data is only ever put
   on the page as text (textContent), never as HTML; the list of complications
   is drawn by assets/complication-flow.js, which escapes every value. Each
   workspace links to the place in the current version where the same record is
   changed.
   ─────────────────────────────────────────────────────────────────────────── */
window.WSViews=(()=>{
  'use strict';
  const U=()=>WSData.util;
  /* ---------- tiny DOM helper (text only) ---------- */
  function h(tag,attrs,...kids){
    const el=document.createElement(tag);
    if(attrs)for(const [k,v] of Object.entries(attrs)){
      if(v==null||v===false)continue;
      if(k==='class')el.className=v;else if(k==='text')el.textContent=v;
      else if(k.startsWith('on')&&typeof v==='function')el.addEventListener(k.slice(2),v);
      else if(k==='dataset')Object.assign(el.dataset,v);else el.setAttribute(k,v===true?'':String(v));
    }
    kids.flat(Infinity).forEach(c=>{if(c==null||c===false)return;el.append(c.nodeType?c:document.createTextNode(String(c)));});
    return el;
  }
  const btn=(label,fn,cls,attrs)=>h('button',Object.assign({type:'button',class:'ws-btn '+(cls||''),onclick:fn},attrs||{}),label);
  const chip=(t,tone)=>h('span',{class:'ws-chip'+(tone?' is-'+tone:'')},t);
  const loading=t=>h('p',{class:'ws-note',role:'status'},t||'Loading…');
  const empty=t=>h('p',{class:'ws-empty'},t);
  const fail=e=>h('p',{class:'ws-alert',role:'alert'},'Could not load this from the database: '+String(e&&e.message||e));
  const section=(title,body,open)=>h('details',{class:'ws-section',open:open!==false},h('summary',null,title),h('div',{class:'ws-body'},body));
  const table=(heads,rows)=>h('div',{class:'ws-table-wrap'},h('table',{class:'ws-table'},h('thead',null,h('tr',null,heads.map(x=>h('th',{scope:'col'},x)))),h('tbody',null,rows.map(r=>h('tr',null,r.map(c=>h('td',null,c)))))));
  const dl=pairs=>h('dl',{class:'ws-dl'},pairs.filter(p=>p[1]!=null&&p[1]!=='').map(([k,v])=>[h('dt',null,k),h('dd',null,v)]));
  // Fill `host` when the promise resolves (or show the error).
  function later(host,promise,draw){host.replaceChildren(loading());promise.then(v=>{host.replaceChildren(...[].concat(draw(v)));}).catch(e=>{if(String(e&&e.message)==='stale')return;host.replaceChildren(fail(e));});return host;}
  // How a stoma that is no longer there ended.
  const ENDED={reversed:'Closed / reversed',replaced:'Replaced',refashioned:'Refashioned'};
  const stomaChips=p=>p._stomas.length?p._stomas.map(s=>chip((s.type||'Type not recorded')+(s.present?'':' · '+(s.endedBy==='reversed'?'closed':s.endedBy||'closed')),s.present?'accent':'')):[chip('No stoma recorded')];
  const latestFormed=p=>p._stomas.reduce((a,s)=>s.formed>a?s.formed:a,'');
  const staffName=(list,id)=>{const s=list.find(x=>String(x.id)===String(id));return s?(s.full_name||s.name||''):'';};
  /* The nurse an appointment is booked with: a staff nurse (assigned_to), a bank
     nurse (bank_staff_id), or the Common list when neither is set. */
  const apptNurse=(a,S,B)=>{if(a.assigned_to)return staffName(S||[],a.assigned_to)||'Assigned nurse';
    if(a.bank_staff_id){const b=(B||[]).find(x=>String(x.id)===String(a.bank_staff_id));return b&&b.full_name||'Bank nurse';}return 'Common';};
  const APPT={attended:['Attended','good'],did_not_attend:['Did not attend','bad'],cancelled:['Cancelled','warn'],booked:['Booked','accent']};
  const apptChip=s=>{const a=APPT[s]||[String(s||'—'),''];return chip(a[0],a[1]);};
  // A tele follow-up is handled by email: its time is only a placeholder.
  const timeOf=a=>WSData.isTele(a)?'Tele':String(a.appt_slot||'').slice(0,5);
  // Who cancelled an appointment and why, in the words of the current version
  // (assets/cancellations.js; a test keeps them the same).
  const CANCELLED={patient:{unavailable:'Unable to attend',unwell:'Unwell',transport:'Transport difficulty',personal:'Personal / family commitments',not_given:'Reason not provided',other:'Other'},
    clinic:{availability:'Clinic availability',staff_unavailable:'Staff unavailable',clinic_closed:'Clinic closed',schedule_change:'Schedule change',deceased:'Deceased',reversed:'Reversed',discharged_gozo:'Discharged to Gozo',relocated_overseas:'Relocated Overseas',other:'Other'}};
  function cancelText(a){
    const by=CANCELLED[a.cancellation_source],why=by&&by[a.cancellation_reason],note=String(a.cancellation_note||'').trim();
    return [by?'by '+(a.cancellation_source==='patient'?'the patient':'the clinic'):'',why||(by?'Reason not recorded':''),note].filter(Boolean).join(' · ')||'Reason not recorded';
  }
  const patientLink=(ctx,p)=>h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>ctx.openPatient(p.id),'aria-label':'Open the patient workspace for '+p._name},p._name);
  const currentLink=(ctx,label,hash)=>h('a',{class:'ws-link',href:ctx.currentUrl(hash)},label);
  // Review month as the current version stores it: a month number plus a year.
  const MONTH_NAMES=['January','February','March','April','May','June','July','August','September','October','November','December'];
  const dueText=p=>{const m=Number(p&&p.followup_due_month),y=Number(p&&p.followup_year);return m>=1&&m<=12&&y>2000?MONTH_NAMES[m-1]+' '+y:m>=1&&m<=12?MONTH_NAMES[m-1]:'';};

  /* ---------- 1. Patient registry ---------- */
  function registry(ctx,state){
    const st=Object.assign({q:'',status:'',stoma:'',consultant:'',sort:'name',page:0},state||{});
    const list=h('div',{class:'ws-table-wrap'}),count=h('p',{class:'ws-note',role:'status','aria-live':'polite'}),pager=h('div',{class:'ws-pager'});
    const q=h('input',{type:'search',placeholder:'Search name, ID card, consultant or locality','aria-label':'Search patients',value:st.q});
    const status=h('select',{'aria-label':'Follow-up status'},h('option',{value:''},'All statuses'),['Active follow-up','Reversed','Deceased','Discharged'].map(s=>h('option',{value:s,selected:st.status===s},s)));
    const stoma=h('select',{'aria-label':'Stoma'},h('option',{value:''},'Any stoma'),h('option',{value:'present',selected:st.stoma==='present'},'Stoma present'),h('option',{value:'none',selected:st.stoma==='none'},'No stoma present'));
    const cons=h('select',{'aria-label':'Consultant'},h('option',{value:''},'All consultants'));
    const sort=h('select',{'aria-label':'Sort'},h('option',{value:'name'},'Sort: surname'),h('option',{value:'surgery',selected:st.sort==='surgery'},'Sort: latest surgery'));
    let rows=[];
    function draw(){
      const t=st.q.trim().toLowerCase();
      let r=rows.filter(p=>(!t||p._search.includes(t))&&(!st.status||(st.status==='Discharged'?/discharg|gozo|overseas/i.test(p._status):p._status===st.status))
        &&(!st.stoma||(st.stoma==='present')===p._stomas.some(s=>s.present))&&(!st.consultant||String(p.consultant||'').trim()===st.consultant));
      if(st.sort==='surgery')r=r.slice().sort((a,b)=>latestFormed(b).localeCompare(latestFormed(a)));
      const per=50,pages=Math.max(1,Math.ceil(r.length/per));st.page=Math.min(st.page,pages-1);
      count.textContent=r.length+' of '+rows.length+' patients';
      list.replaceChildren(r.length?h('table',{class:'ws-table'},h('thead',null,h('tr',null,['Patient','ID card','Stomas','Consultant','Latest surgery','Status'].map(c=>h('th',{scope:'col'},c)))),
        h('tbody',null,r.slice(st.page*per,st.page*per+per).map(p=>h('tr',{class:'ws-row',tabindex:'0',onclick:()=>ctx.openPatient(p.id),onkeydown:e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();ctx.openPatient(p.id);}}},
          h('td',null,h('strong',null,p._name)),h('td',null,p.id_card||''),h('td',null,stomaChips(p)),h('td',null,p.consultant||''),h('td',null,U().fmt(latestFormed(p))),h('td',null,p._status))))):empty('No patient matches.'));
      pager.replaceChildren(btn('‹ Previous',()=>{st.page--;draw();},'ws-btn-sm',{disabled:st.page===0}),h('span',{class:'ws-note'},'Page '+(st.page+1)+' of '+pages),btn('Next ›',()=>{st.page++;draw();},'ws-btn-sm',{disabled:st.page>=pages-1}));
    }
    const upd=()=>{st.q=q.value;st.status=status.value;st.stoma=stoma.value;st.consultant=cons.value;st.sort=sort.value;st.page=0;draw();};
    [q,status,stoma,cons,sort].forEach(el=>el.addEventListener(el===q?'input':'change',upd));
    const body=h('div',null,loading('Loading the registry…'));
    WSData.registered().then(({rows:r})=>{rows=r;[...new Set(r.map(p=>String(p.consultant||'').trim()).filter(Boolean))].sort().forEach(c=>cons.append(h('option',{value:c,selected:st.consultant===c},c)));body.replaceChildren(count,list,pager);draw();})
      .catch(e=>{if(String(e.message)!=='stale')body.replaceChildren(fail(e));});
    return {state:st,el:h('div',null,h('p',{class:'ws-note'},currentLink(ctx,'Add or edit patients','tab=patients')),h('div',{class:'ws-filters'},q,status,stoma,cons,sort),body)};
  }

  /* ---------- 2. Clinical handover ---------- */
  const DOC5={'':['Not done','bad'],in_ward:['Left in ward','warn'],signed:['Signed','good'],collected:['Collected','good'],archived:['Archived','']};
  const DOCL={'':['Not done','bad'],done:['Done','good'],collected:['Done','good']};
  function handover(ctx){
    const body=h('div',null,loading('Loading inpatients…'));
    WSData.ward().then(({rows})=>{
      const due=new Map(rows.map(x=>[x.p,x.due])),inp=rows.map(x=>x.p).sort((a,b)=>(String(a.inpatient_ward||'')+String(a.inpatient_bed||'').padStart(4,'0')).localeCompare(String(b.inpatient_ward||'')+String(b.inpatient_bed||'').padStart(4,'0')));
      if(!inp.length){body.replaceChildren(empty('No inpatients at the moment.'));return;}
      const t=U().today(),actions=[];
      const cards=inp.map(p=>{
        const s5=DOC5[String(p.schedule_five_permit||'').trim()]||[String(p.schedule_five_permit),''],dl2=DOCL[String(p.discharge_letter||'').trim()]||[String(p.discharge_letter),''];
        const fd=due.get(p),since=U().iso(p.inpatient_since);
        if(s5[0]==='Not done')actions.push([p,'Schedule 5 permit not done']);
        if(dl2[0]==='Not done')actions.push([p,'Discharge letter not done']);
        if(fd&&fd<=t)actions.push([p,'Flange change due '+U().fmt(fd)+(fd<t?' (overdue)':'')]);
        return h('article',{class:'ws-stoma'},h('div',{class:'ws-panel-nav'},patientLink(ctx,p),chip((p.inpatient_ward?'Ward '+p.inpatient_ward:'Ward not recorded')+(p.inpatient_bed?' · Bed '+p.inpatient_bed:''))),
          dl([['Admitted',since?U().fmt(since)+' · day '+(U().days(since,t)+1):'Not recorded'],['Stomas',h('span',null,stomaChips(p))],['Schedule 5 permit',chip(s5[0],s5[1])],['Discharge letter',chip(dl2[0],dl2[1])],
            ['Flange change due',fd?U().fmt(fd):'No date set'],['Ward notes',p.inpatient_notes||'']]));
      });
      body.replaceChildren(
        section('Outstanding nursing actions ('+actions.length+')',actions.length?h('ul',null,actions.map(([p,a])=>h('li',null,h('strong',null,p._name),' — ',a))):empty('Nothing outstanding.')),
        section('Inpatient reviews ('+inp.length+')',cards),
        section('Discharge planning',h('p',{class:'ws-note'},'Discharge letters and Schedule 5 permits above. Teaching, appliance choice and the discharge itself are recorded in the Handover.'),false));
    }).catch(e=>{if(String(e.message)!=='stale')body.replaceChildren(fail(e));});
    return {el:h('div',null,h('p',{class:'ws-note'},currentLink(ctx,'Record reviews, appliances and discharges','tab=handover')),body)};
  }

  /* ---------- 3. Appointments ---------- */
  // Opened for one list (from the menu, To do or an alert), the page is that list: its name as the title, how many, and the table.
  const ONE_LIST={awaiting:['Awaiting an appointment','awaiting'],cancelled:['Cancelled appointments','cancelled'],doubles:['Possible double bookings','appointments']};
  function appointments(ctx,state){
    const st=Object.assign({date:U().today()},state||{}),may=ctx.may,one=Object.hasOwn(ONE_LIST,st.section||'')&&may(ONE_LIST[st.section][1])?ONE_LIST[st.section]:null;
    const date=h('input',{type:'date',value:st.date,'aria-label':'Clinic day'});
    const dayBox=h('div'),body=h('div',null,loading('Loading appointments…'));
    let A=[],P=[],S=[],B=[];
    const pById=id=>P.find(p=>String(p.id)===String(id)),who=x=>{const p=pById(x.patient_id);return p?patientLink(ctx,p):'Patient not found';};
    function drawDay(){
      const list=A.filter(a=>U().iso(a.appt_date)===st.date).sort((a,b)=>String(a.appt_slot||'').localeCompare(String(b.appt_slot||'')));
      const c=k=>list.filter(a=>a.status===k).length;
      dayBox.replaceChildren(h('p',{class:'ws-note',role:'status'},U().fmt(st.date)+': '+list.length+' appointment'+(list.length===1?'':'s')+' · attended '+c('attended')+' · did not attend '+c('did_not_attend')+' · cancelled '+c('cancelled')),
        list.length?table(['Time','Patient','Nurse','Status'],list.map(a=>[timeOf(a),who(a),apptNurse(a,S,B),apptChip(a.status)])):empty('No appointments on this day.'));
    }
    const shift=n=>{st.date=U().addDays(st.date,n);date.value=st.date;drawDay();};
    date.addEventListener('change',()=>{if(date.value){st.date=date.value;drawDay();}});
    Promise.all([WSData.appointments(),WSData.patients(),WSData.staff().catch(()=>({rows:[]})),WSData.sitings().catch(()=>({rows:[]})),WSData.bankStaff().catch(()=>({rows:[]})),
      WSData.followupWorklist().catch(e=>{if(String(e.message)==='stale')throw e;return null;})]).then(([a,p,s,si,bk,fu])=>{B=bk.rows||[];
      A=a.rows;P=p.rows;S=s.rows;const t=U().today();
      // The Follow-up Planning booking worklist (same rules as the current version).
      const awaiting=fu?fu.rows:[];
      const cancelled=A.filter(x=>x.status==='cancelled'&&U().iso(x.appt_date)>=U().addDays(t,-30)).sort((x,y)=>U().iso(y.appt_date).localeCompare(U().iso(x.appt_date)));
      const doubles=WSData.doubleBookings(A);
      const sit=si.rows.filter(x=>U().iso(x.session_date)>=t&&x.status!=='cancelled').sort((x,y)=>U().iso(x.session_date).localeCompare(U().iso(y.session_date)));
      const many=(n,w)=>n+' '+w+(n===1?'':'s'),late=awaiting.filter(x=>x.overdue).length;
      // Each list: how many, its table and what it holds. A clash names the nurse and the patients, and opens that day's Daily Clinic to fix it.
      const lists={
        awaiting:[fu?many(awaiting.length,'patient')+(late?' · '+late+' overdue':''):'',!fu?empty('Could not be counted here — open Follow-up Planning.'):awaiting.length?table(['Patient','ID card','Phone','Due','Nurse',''],awaiting.map(x=>[patientLink(ctx,x.p),x.p.id_card||'—',x.p.phone_number||'—',dueText(x.p),x.owner,x.overdue?chip('Overdue','bad'):''])):empty('Nobody is waiting.'),
          'Active follow-up, due this month or carried over from an earlier month, and no booked appointment from today on: the Follow-up Planning booking list for this month.'],
        cancelled:[many(cancelled.length,'appointment'),cancelled.length?table(['Date','Patient','ID card','Nurse','Cancelled'],cancelled.map(x=>[U().fmt(x.appt_date),who(x),(pById(x.patient_id)||{}).id_card||'—',apptNurse(x,S,B),cancelText(x)])):empty('No cancellations.'),
          'Appointments of the last 30 days, and later ones, that were cancelled.'],
        doubles:[many(doubles.length,'double booking'),doubles.length?table(['Date and time','Nurse','Patients',''],doubles.map(v=>{const d=U().iso(v[0].appt_date);
            return [h('strong',null,U().fmt(d)+' '+String(v[0].appt_slot).slice(0,5)),apptNurse(v[0],S,B),h('div',{class:'ws-panel-nav'},v.map(who)),btn('Open that day’s Daily Clinic',()=>ctx.open('page',{tab:'appointments',date:d}),'ws-btn-sm')];})):empty('None found from today on.'),
          'Two or more booked appointments at the same time for the same nurse, from today on.']};
      if(one){const [total,list,note]=lists[st.section];body.replaceChildren(h('section',{class:'ws-list'},total?h('p',{class:'ws-total',role:'status'},'Total: '+total):null,list),h('p',{class:'ws-note'},note));return;}
      const fold=(k,title,n,open)=>section(title+' ('+n+')',[h('p',{class:'ws-note'},lists[k][2]),lists[k][1]],open);
      const secs={awaiting:fold('awaiting','Awaiting an appointment',fu?awaiting.length:'—',false),cancelled:fold('cancelled','Cancelled in the last 30 days',cancelled.length,false),
        doubles:fold('doubles','Possible double bookings',doubles.length,doubles.length>0)};
      // Only the lists ticked for this account (Staff access).
      body.replaceChildren(...[
        may('appointments')&&section('Clinic day',[h('div',{class:'ws-filters'},btn('‹ Previous day',()=>shift(-1),'ws-btn-sm'),date,btn('Next day ›',()=>shift(1),'ws-btn-sm'),btn('Today',()=>{st.date=U().today();date.value=st.date;drawDay();},'ws-btn-sm')),dayBox]),
        may('awaiting')&&secs.awaiting,may('cancelled')&&secs.cancelled,may('appointments')&&secs.doubles,
        may('siting')&&section('Siting sessions ahead ('+sit.length+')',sit.length?h('ul',null,sit.slice(0,50).map(x=>h('li',null,U().fmt(x.session_date)+' · '+[x.first_name,x.surname].filter(Boolean).join(' ')+(x.siting_for?' · for '+x.siting_for:'')))):empty('No siting sessions booked.'),false)].filter(Boolean));
      drawDay();
    }).catch(e=>{if(String(e.message)!=='stale')body.replaceChildren(fail(e));});
    if(one)return {state:st,title:one[0],lede:'',head:st.section==='awaiting'&&may('staff-audit')?btn('Open Follow-up Planning',()=>ctx.open('page',{tab:'staff-audit'}),'ws-btn-sm'):null,el:body};
    return {state:st,el:h('div',null,may('appointments')?h('p',{class:'ws-note'},'Booking uses the clinic’s booking page, which prevents double bookings. ',currentLink(ctx,'Book or change appointments','tab=appointments')):null,body)};
  }

  /* ---------- 4. Clinical Intelligence & Research Centre ---------- */
  function intelligence(ctx,state){
    const st=Object.assign({cat:'overview',period:'12m'},state||{});
    const tabs=h('div',{class:'ws-tabs',role:'tablist','aria-label':'Analytics category'});
    const period=h('select',{'aria-label':'Reporting period'},WSMetrics.periods().map(p=>h('option',{value:p.id,selected:p.id===st.period},p.label)));
    const grid=h('div',{role:'tabpanel'}),drill=h('div',{class:'ws-drill',hidden:true,'aria-live':'polite'});
    // Records that cannot be read leave their own figures blank, never at zero.
    let failed=null;
    const rowsOf=k=>()=>WSData[k]().then(r=>r.missing?null:r.rows,e=>{if(String(e.message)==='stale')throw e;failed=e;return null;});
    const needs={patients:rowsOf('registered'),ward:rowsOf('ward'),appointments:rowsOf('appointments'),history:rowsOf('historyIndex'),records:rowsOf('recordIndex'),encounters:rowsOf('encounterIndex')};
    let token=0;
    function showDrill(title,ids){
      drill.hidden=false;
      WSData.patients().then(({rows})=>{const set=new Set(ids.map(String));const ps=rows.filter(p=>set.has(String(p.id)));
        drill.replaceChildren(h('h3',{tabindex:'-1'},title+' — '+ps.length+' patient'+(ps.length===1?'':'s')),ps.length?h('ul',null,ps.slice(0,200).map(p=>h('li',null,patientLink(ctx,p),' ',p.id_card||''))):empty('No patients.'),btn('Close list',()=>{drill.hidden=true;},'ws-btn-sm'));
        drill.querySelector('h3').focus();});
    }
    function draw(){
      const my=++token,cat=WSMetrics.CATS.find(c=>c.id===st.cat)||WSMetrics.CATS[0],r=WSMetrics.range(st.period);
      tabs.querySelectorAll('[role=tab]').forEach(b=>{const on=b.dataset.cat===cat.id;b.setAttribute('aria-selected',String(on));b.tabIndex=on?0:-1;});
      drill.hidden=true;
      if(cat.inactive){grid.replaceChildren(h('div',{class:'ws-inactive',role:'note'},h('strong',null,cat.label+' — '),cat.inactive));return;}
      grid.replaceChildren(loading('Calculating '+cat.label.toLowerCase()+'…'));
      const want=[...new Set(cat.metrics.flatMap(m=>m.needs))];
      Promise.all(want.map(k=>needs[k]())).then(vals=>{
        if(my!==token)return;
        if(failed&&!vals.some(Boolean)){const e=failed;failed=null;throw e;}
        const D={};want.forEach((k,i)=>{D[k]=vals[i];});
        grid.replaceChildren(h('div',{class:'ws-metric-grid'},cat.metrics.map(m=>{
          let v;try{v=m.needs.every(k=>D[k])?m.compute(D,r):{value:'—',note:'The records behind this figure could not be read. Press Refresh data to try again.'};}catch(e){v={value:'—',note:'Could not be calculated: '+e.message};}
          const max=Math.max(1,...(v.series||[]).map(s=>s.value));
          return h('article',{class:'ws-metric'},h('h3',null,m.label),
            h('div',{class:'ws-value'},String(v.value==null?'—':v.value)),
            v.sub||v.unit?h('div',{class:'ws-note'},[v.sub,v.unit&&!v.sub?v.unit:''].filter(Boolean).join(' ')):null,
            v.ids&&v.ids.length?btn('List these patients',()=>showDrill(m.label,v.ids),'ws-btn-sm'):null,
            v.series&&v.series.length?h('div',{class:'ws-bars',role:'list','aria-label':m.label+' breakdown'},v.series.map(s=>h('button',{type:'button',class:'ws-bar',role:'listitem',
              'aria-label':s.label+': '+s.value+(s.ids&&s.ids.length?'. Show the patients.':''),onclick:()=>s.ids&&s.ids.length&&showDrill(m.label+' · '+s.label,s.ids)},
              h('span',{class:'ws-bar-label'},s.label),h('span',{class:'ws-bar-track'},h('span',{class:'ws-bar-fill',style:'width:'+Math.max(2,Math.round(100*s.value/max))+'%'})),h('strong',null,String(s.value))))):null,
            v.note?h('p',{class:'ws-note'},v.note):null,
            h('details',null,h('summary',null,'Definition'),m.def+' Period: '+r.label+'.'));
        })));
      }).catch(e=>{if(my===token&&String(e.message)!=='stale')grid.replaceChildren(fail(e));});
    }
    WSMetrics.CATS.forEach(c=>{const b=h('button',{type:'button',class:'ws-tab',role:'tab',dataset:{cat:c.id},onclick:()=>{st.cat=c.id;draw();}},c.label+(c.inactive?' ·':''));tabs.append(b);});
    tabs.addEventListener('keydown',e=>{const all=[...tabs.querySelectorAll('[role=tab]')],i=all.indexOf(document.activeElement);if(i<0)return;
      const j=e.key==='ArrowRight'?(i+1)%all.length:e.key==='ArrowLeft'?(i-1+all.length)%all.length:e.key==='Home'?0:e.key==='End'?all.length-1:-1;
      if(j>=0){e.preventDefault();all[j].focus();all[j].click();}});
    period.addEventListener('change',()=>{st.period=period.value;draw();});
    draw();
    return {state:st,tools:h('label',{class:'ws-period'},'Reporting period ',period),el:h('div',null,tabs,grid,drill,
      h('p',{class:'ws-note'},'Counts are worked out from the recorded fields only; open “Definition” on any metric. Predictive analytics and Research & AI are inactive. No patient data leaves this page.'))};
  }

  /* ---------- a patient's complications (assets/complication-flow.js) ---------- */
  // Where each came from, with Resolved and Remove. What is tapped is saved at once.
  function complications(ctx,p){
    const F=window.ComplicationFlow,title=h('span'),host=h('div');
    const stomas=p._stomas.map(s=>({uid:s.uid,slot:s.kind==='first'?'base':s.kind+':'+s.uid,number:s.number,type:s.type,present:s.present,ended:s.endedBy||'closed'}));
    let entries=F.parse(p.complications);
    const draw=(said,bad,busy)=>{
      const fold=host.querySelector('.cf-old'),known=F.known(stomas,entries),open=entries.filter(c=>c.status!=='resolved').length;
      title.textContent='Complications ('+open+')';
      F.put(host,{entries,edit:true,said,bad,busy,oldOpen:!!fold&&fold.open,stomaOf:c=>stomas.length>1?known.nameOf(F.ownerOf(c,stomas)):''});
    };
    host.addEventListener('click',async e=>{
      const b=e.target.closest('[data-cf]'),c=b&&entries.find(x=>String(x.id)===b.dataset.cfId),kind=b&&b.dataset.cf;
      if(!c||(kind==='remove'&&!await ctx.confirm(F.removeAsk(c))))return;
      draw('',false,c.id);
      const r=await ctx.changeComplications(p.id,{[kind]:[c.id]},stomas);
      if(r.error)return draw('Not saved: '+r.error.message,true);
      entries=p.complications=r.list;
      draw(r.done.some(x=>x.what!=='same')?F.told(kind,c):'A colleague changed '+c.text+' meanwhile. This is the list now.');
    });
    draw();
    return section(title,host);
  }

  // The rod, on the stoma it belongs to (as the full record says it): in place with its planned day, or the day it was
  // removed. Not in place once the patient has died or that stoma was reversed. An older one saved without its stoma belongs to the only loop stoma formed before it came out.
  function rodOf(p,s){
    const due=U().iso(p.rod_removal_date),out=U().iso(p.rod_removed_date);
    const loops=p._stomas.filter(x=>/loop|transverse/i.test(x.type)&&/ileo|colo/i.test(x.type)&&!(out&&x.formed>out));
    if(p.rod_stoma_uid?![s.uid,s.oldId].includes(String(p.rod_stoma_uid)):loops.length!==1||loops[0]!==s)return '';
    const over=p._offWard||p._status==='Reversed'&&!p._stomas.some(x=>x.reversal)||s.endedBy==='reversed'&&!(s.reversal>U().today());
    return out?'Removed '+U().fmt(out):!due?'':(over?'Removal was planned for ':'In place · removal due ')+U().fmt(due);
  }

  /* ---------- 5. Holistic patient summary ---------- */
  function holistic(ctx,state){
    const st=Object.assign({pid:null,filter:''},state||{});
    if(!st.pid){
      const q=h('input',{type:'search',placeholder:'Search a patient by name or ID card','aria-label':'Search a patient'}),res=h('ul');
      const recent=ctx.recent();
      WSData.patients().then(({rows})=>{const draw=()=>{const t=q.value.trim().toLowerCase();res.replaceChildren(...(t.length<2?[]:rows.filter(p=>p._search.includes(t)).slice(0,30).map(p=>h('li',null,patientLink(ctx,p),' ',p.id_card||''))));};q.addEventListener('input',draw);
        if(recent.length)res.before(h('div',null,h('p',{class:'ws-note'},'Recently opened'),h('ul',null,recent.map(id=>rows.find(p=>String(p.id)===String(id))).filter(Boolean).map(p=>h('li',null,patientLink(ctx,p))))));});
      return {state:st,el:h('div',null,h('p',{class:'ws-note'},'Choose a patient.'),h('div',{class:'ws-filters'},q),res)};
    }
    const body=h('div',null,loading('Loading the patient…'));
    Promise.all([WSData.patients(),WSData.patientDetail(st.pid)]).then(([{rows},d])=>{
      const p=rows.find(x=>String(x.id)===String(st.pid));
      if(!p){body.replaceChildren(empty('This patient is not in the registry (or is not visible to this account).'));return;}
      ctx.setTitle(p._name);ctx.addRecent(p.id);
      const t=U().today();
      const appts=d.appts.slice().sort((a,b)=>U().iso(b.appt_date).localeCompare(U().iso(a.appt_date)));
      const next=appts.filter(a=>U().iso(a.appt_date)>=t&&a.status==='booked'&&!WSData.isTele(a)).pop();
      const last=appts.find(a=>a.status==='attended'&&!WSData.isTele(a));
      const eps=d.records.filter(r=>r.kind==='episode'),reviews=d.encounters.filter(e=>!e.permit);
      // Older entries of the records table; an appliance change made from a letter is under Appliance history.
      const others=d.records.filter(r=>r.kind!=='episode'&&r.kind!=='appliance'),appl=d.appliances;
      const admitted=r=>'Admitted'+(WSData.wardOf(r)?' · Ward '+WSData.wardOf(r):'')+(r.discharge_date?' → discharged '+U().fmt(r.discharge_date):(r.is_current?' (current)':''));
      const review=e=>(e.versions>1?'version '+e.versions+' · ':'')+(e.by||'');
      // One timeline, newest first.
      const tl=[];
      p._stomas.forEach(s=>{if(s.formed)tl.push([s.formed,'Stoma','Stoma '+s.number+' '+(s.type||'')+' formed'+(s.operation?' — '+s.operation:'')]);
        if(!s.present&&s.endedBy)tl.push([s.reversal||s.until,'Stoma','Stoma '+s.number+' '+(s.type||'')+' '+ENDED[s.endedBy].toLowerCase()]);});
      eps.forEach(r=>tl.push([U().iso(r.record_date),'Episode',admitted(r)]));
      d.encounters.forEach(e=>tl.push([e.date,e.permit?'Schedule 5':'Encounter',e.permit?e.text:[e.text.length>220?e.text.slice(0,219)+'…':e.text,review(e)].filter(Boolean).join(' — ')||'Review']));
      others.forEach(r=>tl.push([U().iso(r.record_date),'Record',[r.title||r.kind,String(r.detail||'').slice(0,120)].filter(Boolean).join(' — ')]));
      appts.forEach(a=>tl.push([U().iso(a.appt_date),'Appointment',(WSData.isTele(a)?'Tele follow-up ':'Clinic ')+(APPT[a.status]?APPT[a.status][0].toLowerCase():a.status||'')+(a.status==='cancelled'?' '+cancelText(a):'')]));
      d.letters.forEach(l=>tl.push([U().iso(l.created_at),'Letter','Discharge letter'+(l.created_by_name?' — '+l.created_by_name:'')]));
      d.comms.forEach(c=>tl.push([U().iso(c.communication_date||c.created_at),'Correspondence',(c.subject||c.kind||'Correspondence')+(c.status?' · '+c.status:'')]));
      d.history.filter(e=>['surgery','consult','case','imaging'].includes(e.category)).forEach(e=>{const s=e.category==='consult'||e.category==='surgery'?(window.OpSummary?OpSummary.analyse(e).sentence:'')||e.title:e.title;
        tl.push([U().iso(e.entry_date),{surgery:'Operation',consult:'Operation note',case:'Admission (case summary)',imaging:'Imaging'}[e.category],String(s||'').slice(0,220)]);});
      tl.sort((a,b)=>String(b[0]).localeCompare(String(a[0])));
      const kinds=[...new Set(tl.map(x=>x[1]))];
      const tlBox=h('ol',{class:'ws-timeline'});
      const filter=h('select',{'aria-label':'Show in the timeline'},h('option',{value:''},'Everything'),kinds.map(k=>h('option',{value:k,selected:st.filter===k},k)));
      const drawTl=()=>{st.filter=filter.value;const rows2=tl.filter(x=>!st.filter||x[1]===st.filter);tlBox.replaceChildren(...rows2.slice(0,200).map(x=>h('li',null,h('strong',null,x[0]?U().fmt(x[0]):'No date'),' · ',chip(x[1]),' ',x[2])));if(!rows2.length)tlBox.replaceChildren(h('li',{class:'ws-empty'},'Nothing recorded.'));};
      filter.addEventListener('change',drawTl);
      // Beside the name, on the title line: where the patient stands, and the way to the full record.
      const line=body.closest('.v2-page')?.querySelector('.v2-pagehead .ws-panel-nav');
      if(line){line.querySelectorAll('.ws-chip,.v2-open-full').forEach(e=>e.remove());
        line.prepend(chip(p._status,p._status==='Active follow-up'?'good':''),...(p._kind?[chip(p._kind,'warn')]:[]));
        line.append(h('a',{class:'ws-btn ws-btn-sm ws-btn-primary v2-open-full',href:ctx.currentUrl('patient='+encodeURIComponent(p.id))},'Open the full record'));}
      body.replaceChildren(
        d.unread.length?h('p',{class:'ws-alert',role:'alert'},'Not shown, because it could not be read: '+d.unread.join(', ')+'. Open the full record, or press Refresh data.'):'',
        section('Patient',dl([['Name',p._name],['ID card',p.id_card||''],['Date of birth',p.date_of_birth?U().fmt(p.date_of_birth)+(p._age!=null?' ('+p._age+' years)':''):''],['Sex',p.sex||''],['Locality',p.locality||''],['Address',p.address||''],['Telephone',p.phone_number||''],['Consultant',p.consultant||'']])),
        complications(ctx,p),
        section('Stomas and operations ('+p._stomas.length+')',p._stomas.length?p._stomas.map(s=>h('div',{class:'ws-stoma'+(s.present?'':' is-closed')},
          h('strong',null,'Stoma '+s.number+' · '+(s.type||'Type not recorded')+(s.location?' · '+s.location:'')),' ',chip(s.present?'Present':ENDED[s.endedBy]||'Closed',s.present?'accent':''),
          dl([['Formed',s.formed?U().fmt(s.formed):'Date not recorded'],['Operation',s.operation],['Rod',rodOf(p,s)],['Discharged',s.discharge?U().fmt(s.discharge):''],[ENDED[s.endedBy]||'Closed',s.present?'':U().fmt(s.reversal||s.until)||'Date not recorded']]))):empty('No stoma recorded.')),
        section('Clinical timeline ('+tl.length+')',[h('div',{class:'ws-filters'},filter),tlBox]),
        section('Episodes and encounters ('+eps.length+' episode'+(eps.length===1?'':'s')+', '+reviews.length+' review'+(reviews.length===1?'':'s')+')',eps.length+reviews.length+others.length?[
          h('ul',null,eps.map(r=>h('li',null,h('strong',null,U().fmt(r.record_date)||'No date'),' · ',chip('Episode'),' ',r.title||'',' · ',admitted(r)))),
          h('ul',null,reviews.slice(0,80).map(e=>h('li',null,h('strong',null,U().fmt(e.date)||'No date'),' · ',chip('Encounter'),' ',review(e)))),
          others.length?h('ul',null,others.slice(0,40).map(r=>h('li',null,h('strong',null,U().fmt(r.record_date)||'No date'),' · ',chip('Record'),' ',[r.title,r.detail].filter(Boolean).join(' — ')))):null]:empty('No episodes or encounters.'),false),
        section('Appliance history ('+appl.length+')',appl.length?h('ul',null,appl.slice(0,60).map(a=>h('li',null,h('strong',null,U().fmt(a.d)||'No date'),a.stoma?' · '+a.stoma:'',' · '+a.where,' — ',a.items.join(', ')))):empty('No appliances recorded.'),false),
        section('Correspondence and discharge letters ('+(d.comms.length+d.letters.length)+')',(d.comms.length+d.letters.length)?h('ul',null,
          d.letters.map(l=>h('li',null,U().fmt(l.created_at),' · Discharge letter',l.created_by_name?' — '+l.created_by_name:'')),
          d.comms.map(c=>h('li',null,U().fmt(c.communication_date||c.created_at),' · ',c.subject||c.kind||'Correspondence',c.status?' · '+c.status:''))):empty('No correspondence or letters.'),false),
        section('Follow-up and outcome',dl([['Status',p._status],['Review due',dueText(p)],['Next appointment',next?U().fmt(next.appt_date)+' '+String(next.appt_slot||'').slice(0,5):'None booked'],
          ['Last attended',last?U().fmt(last.appt_date):'—'],['Reversal date',p.reversal_date?U().fmt(p.reversal_date):''],['Date of death',p.deceased_date?U().fmt(p.deceased_date):'']])));
      drawTl();
    }).catch(e=>{if(String(e.message)!=='stale')body.replaceChildren(fail(e));});
    return {state:st,el:body};
  }

  /* ---------- 6. Service management ---------- */
  function service(ctx){
    const body=h('div',null,loading('Loading service activity…'));
    Promise.all([WSData.ward(),WSData.appointments(),WSData.sitings().catch(()=>({rows:[]})),WSData.followupWorklist().catch(e=>{if(String(e.message)==='stale')throw e;return null;})]).then(([{rows:W},{rows:all},{rows:S},fu])=>{
      const A=all.filter(a=>!WSData.isTele(a));
      const t=U().today(),wk=U().addDays(t,7),m30=U().addDays(t,-30);
      const live=A.filter(a=>a.status!=='cancelled');
      const today=live.filter(a=>U().iso(a.appt_date)===t),week=live.filter(a=>{const d=U().iso(a.appt_date);return d>=t&&d<=wk;});
      const past=A.filter(a=>{const d=U().iso(a.appt_date);return d>=m30&&d<=t;}),att=past.filter(a=>a.status==='attended').length,dna=past.filter(a=>a.status==='did_not_attend').length;
      const awaiting=fu?fu.rows.length:'—';
      const sit=S.filter(s=>{const d=U().iso(s.session_date);return d>=t&&d<=U().addDays(t,14)&&s.status!=='cancelled';}).length;
      const k=(label,value,go)=>h('div',{class:'ws-kpi'},h('b',null,String(value)),h('span',null,label),go?h('div',null,btn('Open',go,'ws-btn-sm')):null);
      body.replaceChildren(
        section('Today and this week',h('div',{class:'ws-kpis'},k('Inpatients now',W.length,()=>ctx.open('handover')),k('Clinic today',today.length,()=>ctx.open('appointments')),
          k('Clinic next 7 days',week.length,()=>ctx.open('appointments')),k('Sitings next 14 days',sit,()=>ctx.open('page',{tab:'siting'})),k('Awaiting appointment',awaiting,()=>ctx.open('appointments',{section:'awaiting'})),
          k('Did not attend (30 days)',att+dna?Math.round(100*dna/(att+dna))+'%':'—'))),
        section('Reports and data quality',[h('p',{class:'ws-note'},'Activity, outcomes and data-quality checks with their definitions are in the Clinical Intelligence & Research Centre.'),
          h('div',{class:'ws-panel-nav'},btn('Service activity',()=>ctx.open('intelligence',{cat:'service',period:'12m'})),btn('Data quality',()=>ctx.open('intelligence',{cat:'quality',period:'all'})))]),
        section('Team and roster',h('p',{class:'ws-note'},currentLink(ctx,'Roster, leave and overtime','tab=roster'))));
    }).catch(e=>{if(String(e.message)!=='stale')body.replaceChildren(fail(e));});
    return {el:body};
  }

  const VIEWS={registry,handover,appointments,intelligence,holistic,service};
  return {h,btn,chip,VIEWS,later,apptNurse,timeOf,cancelText,_CANCELLED:CANCELLED};
})();
