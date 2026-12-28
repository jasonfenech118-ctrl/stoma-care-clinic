/* ── ANNUAL REPORT ────────────────────────────────────────────────────────────
   Stomas formed (by type, sex, age and reason), reversals, outpatient reviews
   and stoma sitings, for any months or years.

   Every stoma formed, reversal, appointment and siting becomes ONE record with
   its date and the cells it belongs to. A number on the page is the length of
   the list of records behind it, and a click on that number opens the very same
   list, so a number and its patients can never disagree.

   Reads only, except what a nurse does on purpose from a list: choosing the reason
   a stoma was formed (or New case / Follow-up of a review), adding a siting that is
   not in the app, and Edit, which opens the app's own windows.
   Shared by the current version and the 2027 page (which shows this same page). */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>htmlSafe(v==null?'':v);
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const TYPES=['Ileostomy','Colostomy','Urostomy'];
// Rarer stomas with a name of their own: each has its column when there is one.
const RARE=[['Caecostomy',/ca?ecostom/i,'Caecostomies'],['Jejunostomy',/jejunostom/i,'Jejunostomies'],['Mucus fistula',/muco?us\s*fistula/i,'Mucus fistulas']];
const COLORS={attended:'#1baf7a',did_not_attend:'#eda100',cancelled:'#d1442f'};
const NOT_RECORDED='Not recorded';
const MAX_MONTHS=24;   // a longer period is shown by year
const SITING_COLS='id,patient_id,id_card,first_name,surname,session_date,session_slot,status,surgery_performed,surgery_date,stoma_formed,notes';
const pad=n=>String(n).padStart(2,'0');
const plural=(n,one,many)=>`${n} ${n===1?one:many||one+'s'}`;
const thisYear=()=>Number(String(TODAY).slice(0,4))||new Date().getFullYear();
const isFistula=p=>typeof isFistulaPatient==='function'&&isFistulaPatient(p);

/* ── Dates are compared as text, so no time zone can move a record into the next
   or the previous month. ──────────────────────────────────────────────────── */
function realDay(v,firstYear=1950){
  const m=/^(\d{4})-(\d{2})-(\d{2})/.exec(String(v||''));
  if(!m)return '';
  const y=+m[1],mo=+m[2],d=+m[3];
  if(y<firstYear||y>thisYear()+5||mo<1||mo>12||d<1||d>new Date(y,mo,0).getDate())return '';
  return m[0];
}
// A stoma cannot have been formed or closed on a day that has not come yet.
function pastDay(v){const d=realDay(v);return d&&d<=String(TODAY).slice(0,10)?d:'';}
// The age on a day, counted to the day (not the month): null when it cannot be told.
function ageOn(dob,on){
  const b=realDay(dob,1880),d=realDay(on);
  if(!b||!d||b>d)return null;
  const a=+d.slice(0,4)-+b.slice(0,4)-(d.slice(5)<b.slice(5)?1:0);
  return a<=115?a:null;
}
const AGE_BANDS=[['Under 40',a=>a<40],['40–54',a=>a<55],['55–64',a=>a<65],['65–74',a=>a<75],['75–84',a=>a<85],['85 and over',()=>true]];
const ageBand=a=>a==null?NOT_RECORDED:AGE_BANDS.find(b=>b[1](a))[0];

/* ── THE PERIOD ──────────────────────────────────────────────────────────────
   {by:'month'|'year', from:'YYYY-MM', to:'YYYY-MM'} — both months included.   */
const ym=(y,m)=>`${y}-${pad(m)}`;
const monthCount=p=>(+p.to.slice(0,4)-+p.from.slice(0,4))*12+(+p.to.slice(5)-+p.from.slice(5))+1;
const wholeYears=p=>p.from.slice(5)==='01'&&p.to.slice(5)==='12';
const sameYear=p=>p.from.slice(0,4)===p.to.slice(0,4);
// The rows of a table: one for each month, or one for each year.
function periodRows(p){
  const rows=[],y1=+p.from.slice(0,4),y2=+p.to.slice(0,4),m1=+p.from.slice(5),m2=+p.to.slice(5);
  if(p.by==='year'){
    for(let y=y1;y<=y2;y++){
      const a=y===y1?m1:1,b=y===y2?m2:12;
      const part=a===1&&b===12?'':` (${a===b?MONTHS[a-1]:`${MONTHS[a-1]} to ${MONTHS[b-1]}`})`;
      rows.push({k:String(y),label:y+part,short:String(y),mark:String(y),words:part?`${a===b?MONTHS[a-1]:`${MONTHS[a-1]} to ${MONTHS[b-1]}`} ${y}`:String(y)});
    }
    return rows;
  }
  for(let i=0,n=monthCount(p);i<n;i++){
    const m=(m1-1+i)%12,y=y1+Math.floor((m1-1+i)/12),k=ym(y,m+1);
    rows.push({k,label:sameYear(p)?MONTHS[m]:`${MONTHS[m]} ${y}`,short:MONTHS[m].slice(0,3),year:String(y),
      mark:sameYear(p)?pad(m+1):k,words:`${MONTHS[m]} ${y}`});
  }
  return rows;
}
// The period in words: 2026 · March 2026 · March to June 2026 · September 2025 to March 2026 · 2022 to 2026
function periodWords(p,full){
  const a=MONTHS[+p.from.slice(5)-1],b=MONTHS[+p.to.slice(5)-1],y1=p.from.slice(0,4),y2=p.to.slice(0,4);
  if(wholeYears(p)&&!full)return y1===y2?y1:`${y1} to ${y2}`;
  if(p.from===p.to)return `${a} ${y1}`;
  return y1===y2?`${a} to ${b} ${y1}`:`${a} ${y1} to ${b} ${y2}`;
}
const reportName=p=>wholeYears(p)&&sameYear(p)?`Annual Report ${p.from.slice(0,4)}`:`Annual Report: ${periodWords(p)}`;
/* One of the four lists was changed. While a whole year is on screen, another
   From year shows that whole year. From is never after To: the other one moves. */
function nextPeriod(prev,which,pick){
  let from=ym(pick.fromYear,+pick.fromMonth),to=ym(pick.toYear,+pick.toMonth);
  if(prev.by==='month'&&which==='from-year'&&wholeYears(prev)&&sameYear(prev)){from=ym(pick.fromYear,1);to=ym(pick.fromYear,12);}
  else if(from>to){
    if(which.startsWith('from')){to=ym(pick.fromYear,+pick.toMonth);if(to<from)to=from;}
    else{from=ym(pick.toYear,+pick.fromMonth);if(from>to)from=to;}
  }
  const next={by:prev.by,from,to};
  if(next.by==='month'&&monthCount(next)>MAX_MONTHS)next.by='year';
  return next;
}

/* ── THE REASON A STOMA WAS FORMED ───────────────────────────────────────────
   The list of reasons and the reading of the words are in assets/stoma-reasons.js.
   A reason a nurse chose is kept on the patient's own record, beside the stoma it
   belongs to (stoma_care_links.formation_reasons), so it never prints in a letter.
   Until one is chosen the reason is read from the recorded operation and findings.
   Where those do not name an illness, the other records of the same operation are
   read: another stoma of that day, the hospital's operation note, the siting before
   it, the case summary of that admission. What is only usual for an operation, or is
   written with a question mark, is never counted: the nurse is asked.            */
const REASONS=StomaReasons.LIST;
const linksOf=p=>{let v=p&&p.stoma_care_links;if(typeof v==='string'){try{v=JSON.parse(v);}catch(e){v=null;}}return v&&typeof v==='object'&&!Array.isArray(v)?v:{};};
const chosenReason=(p,slot)=>{const c=linksOf(p).formation_reasons;const r=c&&c[slot];return r&&r.reason?String(r.reason):'';};
// The words recorded for one stoma. A second stoma of the same operation with none of its own uses the operation's.
function stomaWords(p,x){
  const own=[...new Set([x.operation,x.comments].map(t=>String(t||'').trim()).filter(Boolean))].join(' — ');
  return own||(x.kind==='initial'?patientOperationText(p):'');
}
const pickedReason=(p,x)=>StomaReasons.nameOf(chosenReason(p,x.slot),stomaWords(p,x));
const elsewhere=new Map();   // patient → what the other records say of an operation: [{from,to,text,asReason,say}] (lookUp)
/* {label, chosen, sure, read, say, maybe, because, text}
     label    the reason counted, '' when no record says it
     read     the reason the records give, and say: which record
     maybe    what a nurse is asked to confirm, and because: '?' or the words behind it */
function reasonOf(p,x){
  const text=stomaWords(p,x),own=StomaReasons.read(text),chosen=pickedReason(p,x),day=pastDay(x.formed_date);
  let best=own.reason?{reason:own.reason,sure:own.sure,say:'words'}:null,ask=own.maybe?own:null;
  const hear=(r,say)=>{
    if(r.reason&&(!best||r.sure&&!best.sure))best={reason:r.reason,sure:r.sure,say};
    if(r.maybe&&(!ask||r.because==='?'&&ask.because!=='?'))ask=r;
  };
  const beside=patientStomaList(p).filter(y=>y.slot!==x.slot&&y.kind!=='refashion'&&(x.kind==='initial'&&y.slot==='base'||!!x.formed_date&&y.formed_date===x.formed_date));
  const picked=beside.map(y=>pickedReason(p,y)).find(Boolean);
  if(picked)best={reason:picked,sure:true,say:'beside'};   // one operation, one reason: a nurse chose it at the other stoma
  if(!(best&&best.sure)){
    beside.forEach(y=>hear(StomaReasons.read(stomaWords(p,y)),'beside'));
    if(day)(elsewhere.get(String(p.id))||[]).filter(n=>day>=n.from&&day<=n.to).forEach(n=>hear(StomaReasons.read(n.text,n.asReason),n.say));
  }
  const read=best?best.reason:'',open=!chosen&&!(best&&best.sure)&&ask&&ask.maybe!==read&&(!read||ask.because==='?');
  return {label:chosen||read,chosen:!!chosen,sure:!!chosen||!!(best&&best.sure),read,say:best?best.say:'',maybe:open?ask.maybe:'',because:open?ask.because:'',text};
}
// What to save so that this stoma has this reason ('' = go back to the wording). {} when nothing changes.
function reasonPatch(p,slot,reason){
  const x=p&&stomaBySlot(p,slot);
  if((x?pickedReason(p,x):'')===String(reason||''))return {};
  const links=linksOf(p),all={...(links.formation_reasons||{})};
  if(reason)all[slot]={reason,updated_at:new Date().toISOString(),updated_by:shelf.email||null};
  else delete all[slot];
  return {stoma_care_links:{...links,formation_reasons:all}};
}
const FROM={words:'From the wording',beside:'From the other stoma of that day',note:'From the hospital note',siting:'From the siting',summary:'From the case summary'};
const readWords=why=>why.read?`${FROM[why.say]||FROM.words}: ${why.read}`:`Choose the reason${why.maybe?` (${why.maybe}?)`:''}`;
const reasonOptions=(chosen,first)=>`<option value="">${esc(first)}</option>`
  +(chosen&&!REASONS.includes(chosen)?`<option selected>${esc(chosen)}</option>`:'')
  +REASONS.map(r=>`<option${r===chosen?' selected':''}>${esc(r)}</option>`).join('');
/* The reason beside "Operation and findings" in the stoma and patient forms. It
   follows the words as they are typed; a reason is chosen only when they do not
   say it, or say it wrongly. A new stoma cannot be saved without one.        */
function reasonField(id,textId,p,x){
  const why=x?reasonOf(p,x):{read:'',maybe:''},chosen=x?pickedReason(p,x):'';
  return `<label for="${id}">Reason for stoma formation${x?'':' *'}</label>
    <select id="${id}" class="ar-reason" data-words="${textId}" data-else="${esc(why.read&&why.say!=='words'?readWords(why):'')}">${reasonOptions(chosen,readWords(why))}</select>`;
}
const typedReason=sel=>{const t=$(sel.dataset.words),r=StomaReasons.read(t?t.value:'');return {read:r.reason,say:'words',maybe:r.reason?'':r.maybe};};
document.addEventListener('input',e=>{
  const id=e.target&&e.target.id;if(!id)return;
  if(e.target.matches('select.ar-reason'))e.target.classList.remove('pf-miss');
  document.querySelectorAll(`select.ar-reason[data-words="${CSS.escape(id)}"]`).forEach(sel=>{
    const why=typedReason(sel);sel.classList.remove('pf-miss');
    sel.options[0].textContent=!why.read&&sel.dataset.else||readWords(why);
  });
});
// The siting of this operation often says why already: then nobody is asked again.
const sitingWords=t=>[t.proposed_operation,/^\s*\[\[/.test(t.notes||'')?'':t.notes].filter(Boolean).join('. ');
function reasonFromSiting(id,siting){
  const sel=$(id),r=siting?StomaReasons.read(sitingWords(siting)):null;if(!sel||!r||!r.sure)return;
  sel.dataset.else=readWords({read:r.reason,say:'siting'});
  if(!typedReason(sel).read)sel.options[0].textContent=sel.dataset.else;
}
// True when neither the nurse nor the words say why the new stoma was formed.
const reasonMissing=id=>{const sel=$(id);return !!sel&&!sel.value&&!sel.dataset.else&&!typedReason(sel).read;};

/* ── THE RECORDS ─────────────────────────────────────────────────────────────
   Stomas: every stoma in the registry on the day it was formed; a refashioning
   remakes a stoma, so it is not a new one. The type is what the app calls the
   stoma; a caecostomy, a jejunostomy and a mucus fistula have a column of their
   own when there is one. Reversals: the day a stoma was closed, whatever year it was formed.
   A person who is in the registry twice, with the same operation in both, is
   counted once. Stomas formed outside MDH are listed apart, as in New Patients. */
// The app's own rule: the digits of the ID card, else the name; the record itself when it has neither.
const personDay=(p,d)=>{
  const named=/\d/.test(String(p.id_card||'').replace(/^0+/,''))||/[a-z]/i.test(`${p.surname||''}${p.first_name||''}`);
  return named?formationDupKey({id_card:p.id_card,first_name:p.first_name,surname:p.surname,date:d}):`#${p.id}|${d}`;
};
const personKey=p=>p?personDay(p,''):'';
const push=(map,k,v)=>{const a=map.get(k);if(a)a.push(v);else map.set(k,[v]);};
const known=v=>v&&v!==NOT_RECORDED;
function mergeTwice(formed){
  const days=new Map(),out=[];
  formed.forEach(r=>push(days,personDay(r.p,r.d),r));
  days.forEach(all=>{
    const records=new Map();all.forEach(r=>push(records,r.pid,r));
    if(records.size<2){out.push(...all);return;}
    const filled=p=>['sex','date_of_birth','procedure_performed','findings','stoma_type','stoma_location','phone_number','address'].filter(k=>String(p[k]||'').trim()).length;
    const sets=[...records.values()].sort((a,b)=>b.length-a.length||filled(b[0].p)-filled(a[0].p));
    // Of each type, as many as the fuller of the records has.
    const best=new Map();
    sets.forEach(set=>{
      const types=new Map();set.filter(r=>r.key).forEach(r=>push(types,r.key,r));
      types.forEach((v,k)=>{if(!best.has(k)||v.length>best.get(k).length)best.set(k,v);});
    });
    const keep=[...best.values()].flat();
    const blank=sets.map(set=>set.filter(r=>!r.key)).sort((a,b)=>b.length-a.length)[0];
    keep.push(...blank.slice(0,Math.max(0,sets[0].length-keep.length)));
    // What one record does not say, the other may.
    const rank=w=>w.chosen?4:w.sure?3:w.label?2:w.maybe?1:0;
    keep.forEach(r=>{
      r.twice=true;r.outside=all.some(o=>o.outside);
      all.filter(o=>o.pid!==r.pid).forEach(o=>{
        if(!known(r.sex)&&known(o.sex))r.sex=o.sex;
        if(r.age==null)r.age=o.age;
        if(rank(o.why)>rank(r.why))r.why=o.why;
      });
    });
    out.push(...keep);
  });
  return out;
}
function mergeReversals(list){
  const days=new Map(),out=[];
  list.forEach(r=>push(days,personDay(r.p,r.d),r));
  days.forEach(all=>{
    const types=new Map();
    all.forEach(r=>{if(!types.has(r.key))types.set(r.key,r);});
    if(types.size>1)types.delete('');   // the same closing, with its type on another line
    out.push(...types.values());
  });
  return out;
}
// What a stoma is called, and its column.
function typeOf(p,x){
  const type=stomaTypeName(x)||(x.kind==='refashion'?stomaTypeName(x.fromStoma)||prettyStomaType(p.stoma_type):'');
  const mucus=/muco?us\s*fistula/i.test(type),group=type&&!mucus?daStomaGroup(type):'',main=/ileostom|colostom|urostom|conduit/i.test(type),rare=main?null:RARE.find(k=>k[1].test(type));
  return {type,mucus,col:TYPES.includes(group)?group:rare?rare[0]:'Other'};
}
function stomaRecords(pats){
  const formed=[],reversed=[],undated=[];
  (pats||[]).forEach(p=>{
    if(!p||p.archived===true||isFistula(p))return;
    let list=[];try{list=patientStomaList(p);}catch(e){return;}
    list.forEach(x=>{
      const {type,mucus,col}=typeOf(p,x);
      const r={pid:String(p.id),p,x,slot:x.slot,type,col,key:col==='Other'?type.toLowerCase():col};
      if(x.kind!=='refashion'){
        const d=pastDay(x.formed_date);
        if(d)formed.push({...r,kind:'stoma',id:`s:${r.pid}:${x.slot}`,d,sex:daSexLabel(p.sex),age:ageOn(p.date_of_birth,d),why:reasonOf(p,x),outside:!!p.operated_abroad});
        else undated.push({...r,kind:'stoma',why:reasonOf(p,x),id:`s:${r.pid}:${x.slot}`,d:'',note:x.formed_date?`The date of surgery cannot be right (${x.formed_date})`:'No date of surgery'});
      }
      if(mucus||!(x.reversal_date||x.reversal_unknown))return;
      const d=pastDay(x.reversal_date);
      if(col==='Urostomy')undated.push({...r,kind:'reversal',id:`r:${r.pid}:${x.slot}`,d:'',note:'A urostomy with a closing date: not counted as a reversal'});
      else if(d)reversed.push({...r,kind:'reversal',id:`r:${r.pid}:${x.slot}`,d});
      else undated.push({...r,kind:'reversal',id:`r:${r.pid}:${x.slot}`,d:'',note:x.reversal_date?`The date of reversal cannot be right (${x.reversal_date})`:'Reversed, date not known'});
    });
  });
  const REV={Ileostomy:'revIleo',Colostomy:'revColo',Other:'revOther'};RARE.forEach(([k])=>{REV[k]='rev'+k;});
  const stomas=mergeTwice(formed);
  stomas.forEach(r=>{r.at=r.outside?{outside:['total']}:{stomas:[r.col,'total'],sex:[r.sex,'total'],age:[ageBand(r.age),'total'],reason:[...(r.why.label?[r.why.label,'total']:[]),...(!r.why.label||r.why.maybe?['need']:[])]};});
  const reversals=mergeReversals(reversed);
  reversals.forEach(r=>{r.at={stomas:[REV[r.col],'revTotal']};});
  return {dated:stomas.concat(reversals),undated};
}
/* ── THE FILTERS ─────────────────────────────────────────────────────────────
   Sex and age (on the day of the stoma, reversal, review or siting) fit every
   table. Stoma type and reason are those of the stoma; for reviews and sitings
   they keep the patients who have such a stoma. A person in the registry twice
   is one person here too.                                                     */
function peopleOf(pats,stomas){
  const people=new Map();
  (pats||[]).slice().sort((a,b)=>(a.archived===true)-(b.archived===true)).forEach(p=>{
    const k=personKey(p),one=people.get(k)||{sex:NOT_RECORDED,dob:'',stomas:[]};people.set(k,one);
    if(!known(one.sex))one.sex=daSexLabel(p.sex);
    if(!one.dob)one.dob=realDay(p.date_of_birth,1880);
  });
  [...stomas.dated,...stomas.undated].forEach(r=>{if(r.kind==='stoma')(people.get(personKey(r.p))||{stomas:[]}).stomas.push({col:r.col,reason:r.why.label});});
  return people;
}
// Sex, age, type and reason of any record, as shown in the filters and the Power BI file.
function facts(r,people){
  const one=people.get(personKey(r.p))||{sex:NOT_RECORDED,dob:'',stomas:[]};
  if(r.kind==='stoma')return {sex:r.sex,age:ageBand(r.age),stomas:[{col:r.col,reason:r.why.label}]};
  const f={sex:one.sex,age:ageBand(ageOn(one.dob,r.d)),stomas:one.stomas};
  if(r.kind==='reversal'){const x=r.x.kind==='refashion'&&r.x.fromStoma?r.x.fromStoma:r.x;f.stomas=[{col:r.col,reason:reasonOf(r.p,x).label}];}
  return f;
}
const filtering=f=>!!(f.sex||f.age||f.type||f.reason);
function matches(r,f,people){
  if(!filtering(f))return true;
  const x=facts(r,people);
  return (!f.sex||x.sex===f.sex)&&(!f.age||x.age===f.age)&&(!(f.type||f.reason)||x.stomas.some(s=>(!f.type||s.col===f.type)&&(!f.reason||s.reason===f.reason)));
}
const typeName=c=>c==='Other'?'Other / not recorded':c;
const filterWords=()=>{const f=state.filter;return [f.sex==='Not recorded'?'Sex not recorded':f.sex,f.age&&(f.age===NOT_RECORDED?'Age not recorded':/^\d+–/.test(f.age)?`Age ${f.age}`:f.age),
  f.type&&(f.type==='Other'?'Other stoma types':f.type),f.reason&&`Reason: ${f.reason}`].filter(Boolean).join(' · ');};
/* Sitings on the day of the siting. A cancelled one is not planned any more. An
   operation or a stoma recorded against a siting means the patient was sited, unless
   the operation came before the siting day: then the patient never came for it.
   When its result is not written, the registry says whether a stoma was formed after it.
   A siting that was done is also a new case (N/C) of the outpatient reviews.
   One added from the paper record without its day has no date: its notes say the
   month. A patient sited twice on the same day was sited once.                */
const SITING={formed:'Stoma formed',notFormed:'No stoma formed',outcomePending:'Awaiting operation',dntu:'Did not turn up',awaiting:'Still booked',cancelled:'Cancelled',before:'Operated before the siting day'};
const RECORD='From the appointments record';
const added=x=>!!x&&String(x.notes||'').startsWith(RECORD);
const cardKey=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^0+/,'');
function sitingDay(x){
  const d=realDay(x.session_date);if(d)return {d,month:false};
  const m=/^From the appointments record: siting in ([A-Z][a-z]+) (\d{4})/.exec(String(x.notes||'')),i=m?MONTHS.indexOf(m[1]):-1;
  return i<0?null:{d:`${m[2]}-${pad(i+1)}-15`,month:true};   // the middle of the month, only to put it in its month
}
function sitingRecords(sitings,byId,byCard){
  const out=[],done=new Map();
  (sitings||[]).forEach(s=>{
    const on=s&&sitingDay(s);if(!on)return;
    const d=on.d,st=String(s.status||'').trim().toLowerCase(),operated=s.surgery_performed===true||s.stoma_formed===true,op=realDay(s.surgery_date);
    let col=st==='cancelled'?'cancelled':operated&&st!=='seen'&&!on.month&&op&&op<d?'before':st==='seen'||st==='done'||operated
      ?(s.stoma_formed===true?'formed':operated||s.surgery_performed===false?'notFormed':'outcomePending')
      :st==='did_not_attend'?'dntu':'awaiting';
    const p=byId.get(String(s.patient_id??''))||(byCard&&s.id_card&&byCard.get(cardKey(s.id_card)))||null;
    if(col==='outcomePending'&&p&&formedAfter(p,firstDay(on)))col='formed';
    const r={kind:'siting',id:'t:'+s.id,d,month:on.month,pid:p?String(p.id):'',p,s,col};
    if(sited(col)){
      const k=personDay(p||s,on.month?d.slice(0,7):d),same=done.get(k);
      if(same){same.twice=true;(same.also=same.also||[]).push(s);if(same.col==='outcomePending')same.col=col;return;}
      done.set(k,r);r.visit='newCase';
    }
    out.push(r);
  });
  out.forEach(r=>{r.at=r.visit?{siting:['planned','done',r.col],reviews:['newCase','seen','total']}:{siting:r.col==='cancelled'?[r.col]:['planned',r.col]};});
  return out;
}
const sited=col=>col==='formed'||col==='notFormed'||col==='outcomePending';
// The same sitings by person and day, and the days each patient was sited: for the reviews below.
const sitedOn=list=>new Map(list.filter(r=>r.visit&&!r.month).map(r=>[personDay(r.p||r.s,r.d),r]));
const sitedDays=list=>{const m=new Map();list.forEach(r=>{if(r.visit&&r.p)push(m,r.pid,firstDay(r));});return m;};
const firstDay=x=>x.month?x.d.slice(0,8)+'01':x.d;
// The first stoma formed on or after a day, within a year: what that siting was for.
const formedAfter=(p,d)=>metricFormationDates(p).find(f=>pastDay(f)&&f>=d&&f<=daysFrom(d,366))||'';
/* Outpatient reviews: clinic appointments on the day they were booked for.
   Telephone follow-ups, patients followed for a fistula or bagging advice, and
   the lines the app once made only to keep an appliance are not reviews. Seen is
   the new cases (N/C), the patients who came for a siting, and the follow-ups
   (F/U), every other patient seen. A siting that was booked as a normal appointment
   is found by the app's own rule (newCaseAppointmentIds in index.html), or a nurse
   says so in the list, and counts in the sitings too. A patient is counted once a day. */
const VISIT={newCase:'New case',followUp:'Follow-up'};
const REVIEW={seen:'Seen',dntu:'Did not turn up',cancelledPatient:'Cancelled by the patient',cancelledClinic:'Cancelled by the clinic',
  cancelledUnrecorded:'Cancelled, by whom not recorded',booked:'Still booked'};
function reviewRecords(appts,byId,newIds,onDay){
  const out=[],seenOn=new Map();
  (appts||[]).forEach(a=>{
    if(!a||isTeleAppointment(a)||(typeof isLegacyAdminAppliancePlaceholder==='function'&&isLegacyAdminAppliancePlaceholder(a)))return;
    const d=realDay(a.appt_date),pid=String(a.patient_id??''),p=byId.get(pid)||null;
    if(!d||(p&&isFistula(p)))return;
    const st=String(a.status||'').trim().toLowerCase(),by=String(a.cancellation_source||'').trim().toLowerCase();
    const col=st==='attended'?'seen':st==='did_not_attend'?'dntu':st==='booked'||!st?'booked'
      :st==='cancelled'?(by==='patient'?'cancelledPatient':by==='clinic'?'cancelledClinic':'cancelledUnrecorded'):'';
    if(!col)return;   // an unknown status is not the outcome of a review
    const r={kind:'review',id:'a:'+a.id,d,pid,p,a,col};
    if(col==='seen'){
      r.visit=newIds&&newIds.has(String(a.id))?'newCase':'followUp';
      r.fixed=!!(linksOf(p).visit_kinds||{})[a.id];
      const k=p?personDay(p,d):r.id,same=seenOn.get(k);
      if(p&&onDay&&onDay.has(k))return;   // the siting of that day already counts this patient
      if(same){same.twice=true;if(!same.fixed&&(r.fixed||r.visit==='newCase')){same.visit=r.visit;same.fixed=r.fixed;}return;}
      seenOn.set(k,r);
    }
    out.push(r);
  });
  out.forEach(r=>{
    if(r.visit==='newCase')r.after=r.p&&(formedAfter(r.p,r.d)||patientStomaList(r.p).some(x=>x.kind!=='refashion'&&!x.formed_date))?'formed':'outcomePending';
    r.at={reviews:r.visit?[r.visit,'seen','total']:r.col.startsWith('cancelled')?[r.col,'cancelled','total']:[r.col,'total'],...(r.after?{siting:['planned','done',r.after]}:{})};
  });
  return out;
}
// table|column|period → the records. The number shown is the length of this list.
function groupRecords(records,p){
  const cells=new Map();
  records.forEach(r=>{
    const m=r.d.slice(0,7);if(m<p.from||m>p.to)return;
    const k=p.by==='year'?m.slice(0,4):m;
    Object.keys(r.at).forEach(t=>r.at[t].forEach(c=>{push(cells,`${t}|${c}|${k}`,r);push(cells,`${t}|${c}|total`,r);}));
  });
  return cells;
}
const idMap=pats=>new Map((pats||[]).map(p=>[String(p.id),p]));
const cardMap=pats=>{const m=new Map();(pats||[]).forEach(p=>{const k=cardKey(p.id_card);if(k&&(!m.has(k)||m.get(k).archived===true))m.set(k,p);});return m;};
const STOMA_COLS=['Ileostomy','Colostomy','Urostomy',...RARE.map(k=>k[0]),'Other','total','revIleo','revColo',...RARE.map(k=>'rev'+k[0]),'revOther','revTotal'];
const REVIEW_COLS=['total','newCase','followUp','seen','dntu','cancelled','cancelledPatient','cancelledClinic','cancelledUnrecorded','booked'];
const SITING_KEYS=['planned','done','dntu','awaiting','before','cancelled','formed','notFormed','outcomePending'];
// Every figure of one calendar year, from the raw rows, with no database access.
function computeAnnualReport(year,{appts=[],sitings=[],pats=[]}={}){
  const p={by:'month',from:ym(year,1),to:ym(year,12)},byId=idMap(pats),came=sitingRecords(sitings,byId,cardMap(pats));
  const cells=groupRecords([...stomaRecords(pats).dated,...came,...reviewRecords(appts,byId,newCaseAppointmentIds(appts,Object.fromEntries(byId),sitedDays(came)),sitedOn(came))],p);
  const row=(t,cols,k)=>Object.fromEntries(cols.map(c=>[c,(cells.get(`${t}|${c}|${k}`)||[]).length]));
  const table=(t,cols)=>periodRows(p).map(m=>row(t,cols,m.k));
  return {year:String(year),stomas:table('stomas',STOMA_COLS),reviews:table('reviews',REVIEW_COLS),siting:table('siting',SITING_KEYS),
    totals:{stomas:row('stomas',STOMA_COLS,'total'),reviews:row('reviews',REVIEW_COLS,'total'),siting:row('siting',SITING_KEYS,'total')}};
}

/* ── WHAT IS READ ────────────────────────────────────────────────────────────
   The patients and the sitings once, and the appointments of each calendar year the
   period touches. Changing the months needs no new reading. The whole history of
   appointments (light columns) finds the sitings booked as an appointment.    */
const mem={pats:null,stomas:null,people:null,sitings:[],came:null,newIds:null,history:null,years:new Map(),first:0,at:''};
const forget=()=>{mem.came=null;mem.newIds=null;};   // a patient, a siting or an appointment changed
const state={by:'month',month:null,year:null,filter:{sex:'',age:'',type:'',reason:''},charts:{}};
let loads=0,shows=0,cells=new Map(),current=[],note='';
const period=()=>state[state.by];
const yearsOf=p=>{const out=[];for(let y=+p.from.slice(0,4);y<=+p.to.slice(0,4);y++)out.push(y);return out;};
// A missing read must stop the report: a partly loaded year would show numbers that look right but are short.
async function readYear(y){
  return {appts:reportRequiredRows(await fetchAllRows(()=>SB.from('appointments').select('*').gte('appt_date',`${y}-01-01`).lte('appt_date',`${y}-12-31`)),'appointments')};
}
const readSitings=async()=>reportRequiredRows(await fetchAllRows(()=>SB.from('siting_sessions').select(SITING_COLS)),'siting sessions');
const readPatients=async()=>reportRequiredRows(await fetchPatientsSelect(cols=>fetchAllRows(()=>SB.from('patients').select(cols))),'patients');
// The first year with anything on record, so the lists offer no empty years before it.
async function firstYear(stomas,sitings){
  const seen=stomas.dated.map(r=>r.d).concat(sitings.map(x=>(sitingDay(x)||{d:''}).d));
  try{
    const{data,error}=await SB.from('appointments').select('appt_date').not('appt_date','is',null).order('appt_date',{ascending:true}).limit(1);
    if(!error&&data&&data[0])seen.push(realDay(data[0].appt_date));
  }catch(e){}
  return seen.filter(Boolean).reduce((y,d)=>Math.min(y,+d.slice(0,4)),thisYear());
}
/* ── THE OTHER RECORDS OF AN OPERATION ───────────────────────────────────────
   Read once, and only for the stomas on the page whose own words do not name an
   illness; for the Power BI file, anew and for all of them. What cannot be read
   changes nothing.                                                            */
const asked=new Set();   // patient|day of the operation
const daysFrom=(d,n)=>{const t=new Date(d+'T12:00:00Z');t.setUTCDate(t.getUTCDate()+n);return t.toISOString().slice(0,10);};
const quietly=build=>fetchAllRows(build).then(r=>r.rows||[]).catch(()=>[]);
async function lookUp(records){
  const p=period(),pats=new Map(),keys=[];let first='9999-12-31',last='';
  (records||mem.stomas.dated).forEach(r=>{
    const m=r.d.slice(0,7),k=r.pid+'|'+r.d;
    if(r.kind!=='stoma'||r.outside||r.why.sure||!records&&(asked.has(k)||!state.filter.reason&&(m<p.from||m>p.to)))return;
    keys.push(k);pats.set(r.pid,r.p);if(r.d<first)first=r.d;if(r.d>last)last=r.d;
  });
  if(!pats.size)return false;
  if(!records){busy(true);status('Reading the reasons…');}
  const ids=[...pats.keys()],groups=[];for(let i=0;i<ids.length;i+=80)groups.push(ids.slice(i,i+80));
  const notes=async()=>{   // six groups of patients at a time
    const out=[];
    for(let i=0;i<groups.length;i+=6)out.push(...await Promise.all(groups.slice(i,i+6).map(g=>quietly(()=>SB.from('patient_history_entries').select('id,patient_id,category,entry_date,title,result').in('patient_id',g)
      .in('category',['consult','surgery','case']).gte('entry_date',daysFrom(first,-120)).lte('entry_date',daysFrom(last,1))))));
    return out.flat();
  };
  const [sitings,hospital]=await Promise.all([
    quietly(()=>SB.from('siting_sessions').select('id,patient_id,id_card,session_date,proposed_operation,notes').gte('session_date',daysFrom(first,-366)).lte('session_date',last)),notes()]);
  const found=new Map(),say=(pid,n)=>{if(String(n.text||'').trim())push(found,String(pid),n);};
  const rows=hospital.filter(e=>realDay(e.entry_date)),of=c=>rows.filter(e=>e.category===c),day=e=>String(e.entry_date).slice(0,10);
  const part=(e,label)=>String(e.result||'').split(/^§ /m).filter(t=>label.test(t.split('\n')[0].trim())).map(t=>t.split('\n').slice(1).join('\n').trim()).filter(Boolean).join('. ');
  const near=e=>({from:daysFrom(day(e),-1),to:daysFrom(day(e),1),say:'note'});
  of('consult').forEach(e=>{
    say(e.patient_id,{...near(e),text:part(e,/^(?:indications?|diagnosis)$/i),asReason:true});
    say(e.patient_id,{...near(e),text:[e.title,part(e,/^operation findings$/i)].filter(Boolean).join('. ')});
  });
  // A siting belongs to the first stoma formed after it.
  const byCard=cardMap([...pats.values()]);
  sitings.forEach(t=>{
    const p=pats.get(String(t.patient_id??''))||byCard.get(cardKey(t.id_card)),sat=realDay(t.session_date),next=p&&sat&&metricFormationDates(p).find(d=>d>=sat);
    if(!next||next>daysFrom(sat,366))return;
    say(p.id,{from:next,to:next,say:'siting',text:sitingWords(t)});
  });
  of('case').forEach(e=>{
    const out=/Discharged\s+(\d{2})\/(\d{2})\/(\d{4})/.exec(String(e.result||''));
    say(e.patient_id,{from:daysFrom(day(e),-1),to:out?`${out[3]}-${out[2]}-${out[1]}`:daysFrom(day(e),60),say:'summary',text:e.title,asReason:true});
  });
  of('surgery').forEach(e=>say(e.patient_id,{...near(e),text:e.title}));
  keys.forEach(k=>asked.add(k));
  ids.forEach(id=>elsewhere.set(id,(records?[]:elsewhere.get(id)||[]).concat(found.get(id)||[])));
  if(found.size)mem.stomas=null;
  return found.size>0;
}
// The sitings booked as an appointment, from the whole history; the years on the page are the freshest.
function newCases(){
  const rows=(mem.history||[]).filter(a=>!mem.years.has(+String(a.appt_date||'').slice(0,4)));
  mem.years.forEach(d=>{for(const a of d.appts)rows.push(a);});
  return newCaseAppointmentIds(rows,Object.fromEntries(idMap(mem.pats)),sitedDays(mem.came));
}
function recount(){
  const p=period(),byId=idMap(mem.pats);
  if(!mem.came)mem.came=sitingRecords(mem.sitings,byId,cardMap(mem.pats));
  if(!mem.newIds)mem.newIds=newCases();
  if(!mem.stomas){mem.stomas=stomaRecords(mem.pats);mem.people=null;}
  if(!mem.people)mem.people=peopleOf(mem.pats,mem.stomas);
  const records=mem.stomas.dated.concat(mem.came),onDay=sitedOn(mem.came);
  yearsOf(p).forEach(y=>{const d=mem.years.get(y);if(d)records.push(...reviewRecords(d.appts,byId,mem.newIds,onDay));});
  current=records.filter(r=>matches(r,state.filter,mem.people));
  cells=groupRecords(current,p);
  annualReportData={year:p.to.slice(0,4),period:{...p}};
}
const at=(t,c,k)=>cells.get(`${t}|${c}|${k}`)||[];
const n=(t,c,k='total')=>at(t,c,k).length;

/* ── THE PAGE ─────────────────────────────────────────────────────────────── */
let told='',until=0;   // what was just saved or downloaded stays readable while the page refreshes itself
function status(text,bad){const s=$('annual-status');if(s){s.textContent=[!bad&&Date.now()<until?told:'',text].filter(Boolean).join(' ');s.classList.toggle('ar-bad',!!bad);}}
function tell(text){told=text;until=Date.now()+8000;status('');}
function drawControls(){
  const p=period(),years=[];
  for(let y=Math.max(thisYear(),+p.to.slice(0,4));y>=Math.min(mem.first||thisYear(),+p.from.slice(0,4));y--)years.push(String(y));
  const fill=(id,opts,value)=>{
    const sel=$(id);if(!sel)return;
    const list=opts.map(o=>o[0]).join();
    if(sel.dataset.list!==list){sel.innerHTML=opts.map(([v,t])=>`<option value="${v}">${t}</option>`).join('');sel.dataset.list=list;}
    sel.value=value;
  };
  const months=MONTHS.map((m,i)=>[pad(i+1),m]),ys=years.map(y=>[y,y]);
  if($('annual-by'))$('annual-by').value=state.by;
  fill('annual-from-month',months,p.from.slice(5));fill('annual-year',ys,p.from.slice(0,4));
  fill('annual-to-month',months,p.to.slice(5));fill('annual-to-year',ys,p.to.slice(0,4));
  const same=a=>a.map(v=>[esc(v),esc(v)]),f=state.filter;
  fill('annual-sex',[['','All'],...same(['Female','Male',NOT_RECORDED])],f.sex);
  fill('annual-age',[['','All'],...same(AGE_BANDS.map(b=>b[0]).concat(NOT_RECORDED))],f.age);
  fill('annual-type',[['','All'],...TYPES.concat(RARE.map(k=>k[0]),'Other').map(t=>[t,typeName(t)])],f.type);
  fill('annual-reason',[['','All'],...same(REASONS)],f.reason);
  if($('annual-clear'))$('annual-clear').hidden=!filtering(f);
  if($('annual-filters'))$('annual-filters').hidden=false;
  drawSaved();
}
function startPeriods(){
  const y=thisYear();
  if(!state.month)state.month={by:'month',from:ym(y,1),to:ym(y,12)};
  if(!state.year)state.year={by:'year',from:ym(Math.min(y,Math.max(y-4,mem.first||y-4)),1),to:ym(y,12),auto:true};   // the last five years
}
function changed(which){
  note='';
  if(which==='filter'||which==='clear'){
    ['sex','age','type','reason'].forEach(k=>{state.filter[k]=which==='clear'?'':$('annual-'+k).value;});
    drawControls();show();return;
  }
  if(which==='by')state.by=$('annual-by').value==='year'?'year':'month';
  else{
    const next=nextPeriod(period(),which,{fromMonth:$('annual-from-month').value,fromYear:$('annual-year').value,toMonth:$('annual-to-month').value,toYear:$('annual-to-year').value});
    if(next.by!==state.by)note=`Longer than ${MAX_MONTHS} months, so it is shown by year.`;
    state.by=next.by;state[next.by]=next;
  }
  drawControls();
  show();
}
const busy=on=>{const b=$('annual-body');if(b){b.classList.toggle('ar-busy',!!on);b.setAttribute('aria-busy',on?'true':'false');}};
const failed=(e,box)=>{
  const msg=(e&&e.message)||'read failed.';
  if(!box&&mem.at){status(`Could not refresh: ${msg} These numbers are from ${mem.at}.`,true);return;}
  $('annual-body').innerHTML=`<div class="report-note" style="color:#b91c1c;">Could not load the annual report: ${esc(msg)} Refresh and try again.</div>`;
};
// The chosen period on screen. Only a year that was not read yet is read.
async function show(){
  const mine=++shows;
  if(!mem.pats)return;
  const missing=yearsOf(period()).filter(y=>!mem.years.has(y));
  if(missing.length){
    busy(true);status(`Loading ${missing.length>1?missing[0]+' to '+missing[missing.length-1]:missing[0]}…`);
    try{
      for(let i=0;i<missing.length;i+=4){
        const part=missing.slice(i,i+4),got=await Promise.all(part.map(readYear));
        part.forEach((y,j)=>{if(!mem.years.has(y)){mem.years.set(y,got[j]);mem.newIds=null;}});
        if(mine!==shows)return;
      }
    }catch(e){if(mine===shows){busy(false);status('');failed(e,true);}return;}
  }
  if(mine!==shows)return;
  // Why a stoma was formed, where its own words do not say it. The page never waits long for this.
  let drawn=false;recount();
  const looked=lookUp().then(found=>{if(found&&drawn&&mine===shows){recount();render();redrawList();}}).catch(()=>{});
  await Promise.race([looked,new Promise(r=>setTimeout(r,8000))]);
  if(mine!==shows)return;
  busy(false);status(note);
  recount();render();redrawList();drawn=true;
}
/* Opened, Refresh, or something changed elsewhere. The numbers on screen stay
   until the new ones are there. */
async function loadAnnualReport(opts){
  opts=opts&&typeof opts==='object'?opts:{};
  const body=$('annual-body');if(!body)return;
  {const acts=$('annual-actions');if(acts)acts.style.display='flex';}
  readSaved();
  if(opts.list&&opts.list.period){state.by=opts.list.period.by==='year'?'year':'month';state[state.by]={...opts.list.period};}
  startPeriods();drawControls();
  const mine=++loads;let list=opts.list||null;
  if(mem.pats){
    await show();if(mine!==loads)return;
    if(list){openList(list);list=null;}
    status('Updating…');
  }else body.innerHTML='<div class="report-note">Loading annual report…</div>';
  try{
    const years=yearsOf(period()),got=[];
    const [pats,sitings,history,...first]=await Promise.all([readPatients(),readSitings(),reportAllAppointmentsLite(),...years.slice(0,4).map(readYear)]);
    if(mine!==loads)return;
    got.push(...first);
    for(let i=4;i<years.length;i+=4){got.push(...await Promise.all(years.slice(i,i+4).map(readYear)));if(mine!==loads)return;}
    const stomas=stomaRecords(pats);
    if(!mem.first){
      const y=await firstYear(stomas,sitings);if(mine!==loads)return;
      mem.first=y;if(state.year.auto){state.year=null;startPeriods();}
    }
    asked.clear();elsewhere.clear();
    Object.assign(mem,{pats,sitings,history,stomas:null,people:null,years:new Map(years.map((y,i)=>[y,got[i]]))});forget();
    mem.at=new Date().toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit'});
  }catch(e){if(mine===loads){busy(false);failed(e);}return;}
  drawControls();
  await show();
  if(list&&mine===loads)openList(list);
}

/* ── THE TABLES ───────────────────────────────────────────────────────────── */
const TABLES=['stomas','sex','age','reason','reviews','siting'];
function otherTypes(){
  const m=new Map();
  at('stomas','Other','total').forEach(r=>{const t=r.type||'with no type recorded';m.set(t,(m.get(t)||0)+1);});
  return [...m].sort((a,b)=>b[1]-a[1]).map(([t,c])=>`${c} ${t}`).join(' · ');
}
// One table: the lines and columns it has, and what is said under it.
function model(id){
  const p=period(),times=periodRows(p);
  const total={k:'total',label:wholeYears(p)&&sameYear(p)&&p.by==='month'?'Year':'Total',mark:'year',words:periodWords(p)};
  const m={id,times,total,across:false,side:p.by==='year'?'Year':'Month'};
  if(id==='stomas'){
    m.title='Stomas formed by type and reversals';
    const other=n('stomas','Other')>0,rev=n('stomas','revOther')>0;
    const rare=(pre,group)=>RARE.filter(k=>n('stomas',pre+k[0])>0).map(k=>({k:pre+k[0],label:k[0],group}));
    m.cats=TYPES.map(t=>({k:t,label:t,group:'Stomas formed'})).concat(rare('','Stomas formed'),other?[{k:'Other',label:'Other / not recorded',group:'Stomas formed'}]:[],
      [{k:'total',label:'Total',group:'Stomas formed',sum:true},{k:'revIleo',label:'Ileostomy',group:'Reversals'},{k:'revColo',label:'Colostomy',group:'Reversals'}],
      rare('rev','Reversals'),rev?[{k:'revOther',label:'Other / not recorded',group:'Reversals'}]:[],[{k:'revTotal',label:'Total',group:'Reversals',sum:true}]);
    m.note=['Stomas formed at MDH, each in the month it was formed; a refashioning is not a new stoma. Reversals are counted in the month the stoma was closed; a urostomy is never reversed.'
      +(other?` Other / not recorded: ${otherTypes()}.`:'')];
  }else if(id==='reviews'){
    m.title='Outpatient reviews';
    const un=n('reviews','cancelledUnrecorded')>0;
    m.cats=[{k:'newCase',label:'New cases (N/C)',group:'Seen'},{k:'followUp',label:'Follow-ups (F/U)',group:'Seen'},{k:'seen',label:'Total',group:'Seen',sum:true},{k:'dntu',label:'Did not turn up'},{k:'cancelledPatient',label:'By patient',group:'Cancelled'},{k:'cancelledClinic',label:'By clinic',group:'Cancelled'}]
      .concat(un?[{k:'cancelledUnrecorded',label:'Not recorded',group:'Cancelled'}]:[],[{k:'cancelled',label:'Total',group:'Cancelled',sum:true},{k:'booked',label:'Still booked'},{k:'total',label:'All reviews',sum:true}]);
    const twice=at('reviews','seen','total').filter(r=>r.twice).length;
    m.note=['New cases (N/C) are the patients who came for a siting; follow-ups (F/U) are all the other patients seen. Telephone follow-ups are not counted.'
      +sitingGap(p)+(twice?` ${plural(twice,'patient')} marked Seen twice on the same day ${twice===1?'is':'are'} counted once.`:'')
      +(un?' "Not recorded" cancellations were saved before the patient / clinic choice existed.':'')];
  }else if(id==='siting'){
    m.title='Stoma sitings';
    m.cats=[{k:'planned',label:'Planned'},{k:'done',label:'Done'},{k:'formed',label:'Stoma formed',group:'Of the sitings done'},
      {k:'notFormed',label:'No stoma formed',group:'Of the sitings done'},{k:'outcomePending',label:'Awaiting operation',group:'Of the sitings done'}];
    const off=n('siting','cancelled');
    m.note=[`Sitings by the month they were for; the ones done are the new cases (N/C) of the outpatient reviews. Planned is every siting that was not cancelled${off?` (${off} cancelled in ${periodWords(p)})`:''}. Of the sitings done: stoma formed + no stoma formed + awaiting operation = done.`];
  }else{
    m.across=true;m.total.label='Total';
    const formed=at('stomas','total','total'),people=new Set(formed.map(r=>personKey(r.p))).size;
    const count=`${plural(formed.length,'stoma')} formed in ${plural(people,'patient')}.`;
    if(id==='sex'){
      m.title='Stomas formed by sex';m.side='Sex';m.cats=['Female','Male',NOT_RECORDED].map(k=>({k,label:k}));m.note=[count];
    }else if(id==='age'){
      m.title='Stomas formed by age at the operation';m.side='Age';m.cats=AGE_BANDS.map(b=>b[0]).concat(NOT_RECORDED).map(k=>({k,label:k}));
      const ages=formed.map(r=>r.age).filter(a=>a!=null).sort((a,b)=>a-b),mid=ages.length>>1;
      m.note=[count+(ages.length?` Median age ${ages.length%2?ages[mid]:Math.round((ages[mid-1]+ages[mid])/2)} (youngest ${ages[0]}, oldest ${ages[ages.length-1]}).`:'')];
    }else{
      m.title='Reason for stoma formation';m.side='Reason';
      const given=at('reason','total','total'),order=r=>{const i=REASONS.indexOf(r);return i<0?99:i;};
      m.cats=[...new Set(given.map(r=>r.why.label))].sort((a,b)=>n('reason',b)-n('reason',a)||order(a)-order(b)).map(k=>({k,label:k}));
      m.sum='Total';
      m.note=[(given.length===formed.length?count:`The reason is recorded for ${given.length} of ${plural(formed.length,'stoma')}.`)
        +' One main reason for each stoma: the illness counts before the emergency it caused.'];
    }
  }
  if((state.filter.type||state.filter.reason)&&(id==='reviews'||id==='siting'))m.note.push('With the filters chosen: only the patients who have such a stoma.');
  return m;
}
// A period that begins before the first siting in the app: the N/C of the months before it are only on paper.
function sitingGap(p){const f=mem.came.reduce((a,r)=>r.visit&&(!a||r.d<a)?r.d:a,'').slice(0,7);return f&&f>p.from&&f<=p.to?` The app has siting sessions from ${monthWords(f)}; before that, only a siting booked as a normal appointment is counted.`:'';}
const share=(a,b)=>b?Math.round(a/b*100)+'%':'0%';
function tableHTML(m,o={}){
  const off=new Set(o.off||[]),cats=m.cats.filter(c=>!off.has(c.k));
  const times=m.times.filter(t=>!o.skipEmpty||cats.some(c=>n(m.id,c.k,t.k)>0));
  const cell=(c,t,strong)=>{
    const v=n(m.id,c.k,t.k),txt=strong?`<strong>${v}</strong>`:String(v);
    if(o.print)return `<td>${txt}</td>`;
    const spot=`data-col="${esc(c.k)}" data-month="${t.mark}"`,add=!v&&canAdd({table:m.id,col:c.k})&&c.k==='newCase'&&(t.k==='total'?m.times[0].k:t.k)<=thisMonth();
    return v||add?`<td ${spot}><button type="button" class="ar-num${v?'':' ar-zero'}" data-ar="${esc(`${m.id}|${c.k}|${t.k}`)}" title="${v?'Show the patients':'Add a siting'}" aria-label="${esc(`${v}: ${listTitle(m.id,c.k)}, ${t.words}`)}">${txt}</button></td>`
      :`<td ${spot} class="ar-zero">${txt}</td>`;
  };
  let head,rows;
  if(m.across){
    const years=[...new Set(times.map(t=>t.year).filter(Boolean))],two=years.length>1;
    const span=two?' rowspan="2"':'';
    head=`<tr><th${span} scope="col">${m.side}</th>${two?years.map(y=>`<th colspan="${times.filter(t=>t.year===y).length}" class="ar-group" scope="colgroup">${y}</th>`).join('')
      :times.map(t=>`<th scope="col">${t.short}</th>`).join('')}<th${span} scope="col">Total</th><th${span} scope="col">%</th></tr>`
      +(two?`<tr>${times.map(t=>`<th scope="col">${t.short}</th>`).join('')}</tr>`:'');
    const all=n(m.id,'total');
    rows=cats.map(c=>`<tr><th scope="row">${esc(c.label)}</th>${times.map(t=>cell(c,t)).join('')}${cell(c,m.total,true)}<td class="ar-share">${share(n(m.id,c.k),all)}</td></tr>`).join('')
      +`<tr class="annual-total-row"><th scope="row">${m.sum||'Stomas formed'}</th>${times.map(t=>cell({k:'total'},t,true)).join('')}${cell({k:'total'},m.total,true)}<td class="ar-share"></td></tr>`;
  }else{
    const groups=[];cats.forEach(c=>{const g=groups[groups.length-1];if(c.group&&g&&g.name===c.group)g.n++;else groups.push({name:c.group||'',label:c.label,n:1});});
    head=`<tr><th rowspan="2" scope="col">${m.side}</th>${groups.map(g=>g.name?`<th colspan="${g.n}" class="ar-group" scope="colgroup">${esc(g.name)}</th>`:`<th rowspan="2" scope="col">${esc(g.label)}</th>`).join('')}</tr>
      <tr>${cats.filter(c=>c.group).map(c=>`<th scope="col">${esc(c.label)}</th>`).join('')}</tr>`;
    rows=times.map(t=>`<tr><td><strong>${esc(t.label)}</strong></td>${cats.map(c=>cell(c,t,c.sum)).join('')}</tr>`).join('')
      +`<tr class="annual-total-row"><td><strong>${m.total.label}</strong></td>${cats.map(c=>cell(c,m.total,true)).join('')}</tr>`;
  }
  return `<table class="dt annual-table${m.across?' ar-across':''}" data-annual="${m.id}"><thead>${head}</thead><tbody>${rows}</tbody></table>`;
}
function boxes(print){
  const box=(label,value,sub,accent,key)=>{
    const inner=`<span class="ak-label">${esc(label)}</span><span class="ak-value">${value}</span><span class="ak-sub">${esc(sub)}</span>`;
    const look=`style="border-top:3px solid ${accent};--acc:${accent};"`;
    return print||!value?`<div class="annual-kpi" ${look}>${inner}</div>`
      :`<button type="button" class="annual-kpi ar-box" data-ar="${key}|total" title="Show the patients" ${look}>${inner}</button>`;
  };
  const s=c=>n('stomas',c),r=c=>n('reviews',c),t=c=>n('siting',c);
  const rare=pre=>RARE.map(([k])=>s(pre+k)?` · ${s(pre+k)} ${k.toLowerCase()}`:'').join('');
  return `<div class="annual-kpis annual-top">
    ${box('Stomas formed',s('total'),`${s('Ileostomy')} ileostomy · ${s('Colostomy')} colostomy · ${s('Urostomy')} urostomy${rare('')}${s('Other')?` · ${s('Other')} other`:''}`,'#db2777','stomas|total')}
    ${box('Reversals',s('revTotal'),`${s('revIleo')} ileostomy · ${s('revColo')} colostomy${rare('rev')}${s('revOther')?` · ${s('revOther')} other`:''}`,'#7c3aed','stomas|revTotal')}
    ${box('Reviews seen',r('seen'),`${plural(r('newCase'),'new case')} · ${plural(r('followUp'),'follow-up')}`,COLORS.attended,'reviews|seen')}
    ${box('Did not turn up',r('dntu'),`${pct(r('dntu'),r('total'))}% of reviews`,COLORS.did_not_attend,'reviews|dntu')}
    ${box('Cancelled',r('cancelled'),`${r('cancelledPatient')} by patient · ${r('cancelledClinic')} by clinic${r('cancelledUnrecorded')?` · ${r('cancelledUnrecorded')} not recorded`:''}`,COLORS.cancelled,'reviews|cancelled')}
    ${box('Sitings done',t('done'),`of ${t('planned')} planned`,'#2a78d6','siting|done')}
    ${box('Stoma formed after siting',t('formed'),`${t('notFormed')} no stoma formed${t('outcomePending')?` · ${t('outcomePending')} awaiting operation`:''}`,'#475569','siting|formed')}
  </div>`;
}
const outsideMDH=()=>at('outside','total','total');
// The stomas that no record gives a reason for, and the reasons written with a question mark. On screen only.
function needLine(){
  const all=at('reason','need','total'),c=all.filter(r=>!r.why.label).length,ask=all.length-c;if(!all.length)return '';
  const words=[c?`<b>${plural(c,'stoma')}</b> ${c===1?'needs its':'need their'} reason from a nurse`:'',ask?`<b>${plural(ask,'reason')}</b> ${ask===1?'needs':'need'} checking`:''].filter(Boolean).join(', and ');
  return `<div class="ar-need"><span>${words}.</span><button type="button" class="ar-btn" data-ar="reason|need|total">Choose now</button></div>`;
}
function heading(){
  const p=period();
  return `<h1>MDH Stoma Care Clinic — ${esc(reportName(p))}</h1><p>Generated ${esc(fmtLabel(TODAY))} · ${esc(periodWords(p,true))}</p>${filtering(state.filter)?`<p class="ar-only">Only: ${esc(filterWords())}</p>`:''}`;
}
function render(){
  const body=$('annual-body');if(!body)return;
  const slid={};body.querySelectorAll('.annual-scroll').forEach(s=>{slid[s.dataset.of]=s.scrollLeft;});
  const held=document.activeElement&&body.contains(document.activeElement)?document.activeElement.dataset.ar||'':'';
  const out=outsideMDH().length,loose=filtering(state.filter)?0:mem.stomas.undated.length;
  const extra=out||loose?`<div class="report-note ar-links">${out?`<button type="button" class="ar-link" data-ar="outside|total|total">${plural(out,'stoma')} formed outside MDH</button> ${out===1?'is':'are'} not counted here.`:''}
    ${loose?`<button type="button" class="ar-link" data-ar="undated||total">${plural(loose,'stoma or reversal','stomas or reversals')}</button> ${loose===1?'is':'are'} in no month: check ${loose===1?'its date':'their dates'}.`:''}</div>`:'';
  body.innerHTML=`<div class="annual-report" id="annual-report-print">
      <div class="annual-head"><div>${heading()}</div><p class="ar-hint">Click a number to see the patients.</p></div>
      ${boxes(false)}
      ${TABLES.map(id=>{const m=model(id);return `<section class="ar-section" aria-labelledby="ar-h-${id}">
        <div class="ar-title"><h3 class="annual-h3" id="ar-h-${id}">${esc(m.title)}</h3><div class="ar-tools">${KINDS(id).map(([k,t,ic])=>`<button type="button" class="ar-btn" data-kind="${id}|${k}" aria-pressed="false" aria-label="${esc(`${t}: ${m.title}`)}">${ic} ${t}</button>`).join('')}<button type="button" class="ar-btn ar-print" data-print="${id}" aria-label="${esc('Print: '+m.title)}">🖨 Print</button><button type="button" class="ar-btn" data-save="${id}" aria-label="${esc('Save: '+m.title)}">💾 Save</button></div></div>
        ${id==='reason'?needLine():''}<div class="ar-chart" data-of="${id}"></div>
        <div class="annual-scroll" data-of="${id}">${tableHTML(m)}</div>
        ${m.note.map(t=>`<div class="report-note">${esc(t)}</div>`).join('')}${id==='stomas'?extra:''}${id==='reviews'&&canAdd({table:id,col:'newCase'})&&sitingGap(period())?'<div class="report-note">To add a siting that is only on paper, click the number under New cases (N/C).</div>':''}</section>`;}).join('')}
    </div>`;
  TABLES.forEach(drawChart);
  body.querySelectorAll('.annual-scroll').forEach(s=>{if(slid[s.dataset.of])s.scrollLeft=slid[s.dataset.of];});
  if(held)focusOn(held);
}
const focusOn=key=>{const b=[...document.querySelectorAll('#annual-body [data-ar]')].find(x=>x.dataset.ar===key);if(b)b.focus({preventScroll:true});};

/* ── THE CHART OF A TABLE (assets/annual-charts.js) ──────────────────────────
   The buttons beside a table open it above the table; the same button closes it. */
const KINDS=id=>['sex','age','reason'].includes(id)?[['bars','Bars','📊'],['pie','Pie','◔']]:[['columns','Columns','📊'],['lines','Lines','📈']];
const kindOf=id=>(state.charts[id]||{}).kind||KINDS(id)[0][0];
const whenWords=()=>periodWords(period(),true)+(filtering(state.filter)?` · Only: ${filterWords()}`:'');
function chartSpec(id,kind=kindOf(id)){
  const m=model(id),C=AnnualCharts.COLORS,spec={title:m.title,when:'MDH Stoma Care Clinic · '+whenWords()};
  if(m.across){
    const all=n(id,'total');let items=m.cats.map(c=>({label:c.label,value:n(id,c.k),key:`${id}|${c.k}|total`}));
    if(kind==='pie'){
      // Nine or more slices cannot be told apart: the smallest go together.
      const live=items.filter(i=>i.value);
      if(live.length>C.length){const keep=live.slice(0,C.length-1),rest=live.slice(C.length-1);items=[...keep,{label:'All others',value:rest.reduce((a,b)=>a+b.value,0),key:'',rest:true}];}
      items.forEach((i,j)=>{i.color=i.rest?AnnualCharts.REST:C[j];});
    }
    items.forEach(i=>{i.share=share(i.value,all);i.tip=`${i.label}: ${i.value} (${i.share})`;});
    return {...spec,items};
  }
  const s=(k,label,color)=>({label,color,values:m.times.map(t=>n(id,k,t.k)),keys:m.times.map(t=>`${id}|${k}|${t.k}`)});
  const other=(k,label)=>n(id,k)?[s(k,label,C[3])]:[];
  const rare=pre=>RARE.flatMap((k,i)=>n(id,pre+k[0])?[s(pre+k[0],k[0],[C[6],C[4],C[5]][i])]:[]);
  const parts=id==='stomas'?[{title:'Stomas formed',series:[s('Ileostomy','Ileostomy',C[0]),s('Colostomy','Colostomy',C[1]),s('Urostomy','Urostomy',C[2]),...rare(''),...other('Other','Other / not recorded')]},
      {title:'Reversals',series:[s('revIleo','Ileostomy',C[0]),s('revColo','Colostomy',C[1]),...rare('rev'),...other('revOther','Other / not recorded')]}]
    :id==='reviews'?[{series:[s('newCase','New cases',C[6]),s('followUp','Follow-ups','#008a17'),s('dntu','Did not turn up',C[3]),s('cancelled','Cancelled',C[7]),s('booked','Still booked',C[0])]}]
    :[{title:'Sitings done',series:[s('formed','Stoma formed',C[0]),s('notFormed','No stoma formed',C[1]),s('outcomePending','Awaiting operation',C[2])]}];
  return {...spec,times:m.times,parts};
}
function drawChart(id){
  const box=document.querySelector(`#annual-body .ar-chart[data-of="${id}"]`),open=!!(state.charts[id]||{}).open;if(!box)return;
  document.querySelectorAll('#annual-body [data-kind]').forEach(b=>{const [t,k]=b.dataset.kind.split('|');if(t===id)b.setAttribute('aria-pressed',String(open&&k===kindOf(id)));});
  box.hidden=!open;if(!open||!window.AnnualCharts){box.innerHTML='';return;}
  const W=Math.max(260,Math.min(900,box.clientWidth-30));
  box.innerHTML=AnnualCharts.draw(chartSpec(id),kindOf(id),W,false);
}
function save(blob,name){
  const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),20000);
}
const fileName=(what,ext)=>`${what} ${periodWords(period(),true)}${filtering(state.filter)?' '+filterWords():''}`.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')+'.'+ext;

/* ── MY ANNUAL REPORT ────────────────────────────────────────────────────────
   The tables and charts a nurse saves, one by one, to use in the annual report.
   They follow the nurse's login to any computer, exactly as they were on the
   day they were saved: numbers only, never a patient. Until the table of
   sql/add-annual-report-saved.sql is there they are kept in this browser, and
   move up by themselves the first time the table answers.                   */
const SAVED='annual_report_saved';
const shelf={user:'',email:'',list:[],local:false,failed:false};
const savedKey=()=>'annual-report-saved:'+shelf.user;
const noTable=e=>!!e&&(e.code==='42P01'||e.code==='PGRST205'||/annual_report_saved['"]?\s+(?:does not exist|in the schema cache)/i.test(String(e.message||'')));
const browserList=()=>{try{const v=JSON.parse(localStorage.getItem(savedKey())||'[]');return Array.isArray(v)?v:[];}catch(e){return [];}};
function browserKeep(list){try{if(list.length)localStorage.setItem(savedKey(),JSON.stringify(list));else localStorage.removeItem(savedKey());return true;}catch(e){return false;}}
const bare=({id,position,...rest})=>rest;
let reading=null;
function readSaved(){return reading||(reading=readSavedNow().catch(()=>{shelf.failed=true;}).finally(()=>{reading=null;drawSaved();}));}
async function readSavedNow(){
  const who=await authUserQuick(),user=(who&&who.id)||'';
  if(shelf.user!==user)Object.assign(shelf,{user,list:[],local:false,failed:false});
  if(!user){shelf.failed=true;return;}
  shelf.email=who.email||'';
  // Build 1130 kept the list in this browser without the login: the nurse who opens it now takes it over.
  try{const old=localStorage.getItem('annual-report-saved:');if(old){if(!localStorage.getItem(savedKey()))localStorage.setItem(savedKey(),old);localStorage.removeItem('annual-report-saved:');}}catch(e){}
  const get=()=>SB.from(SAVED).select('id,key,position,section').eq('owner',user).order('position',{ascending:true});
  let r=await get();
  if(noTable(r.error)){Object.assign(shelf,{list:browserList(),local:true,failed:false});return;}
  // What was saved in this browser before goes up; each leaves the browser only once it is there.
  if(!r.error){
    const wait=browserList(),left=[];
    for(const s of wait){if((r.data||[]).some(x=>x.key===s.key))continue;const e=(await SB.from(SAVED).insert({owner:user,key:s.key,position:Date.now()+wait.indexOf(s),section:bare(s)})).error;if(e&&e.code!=='23505')left.push(s);}
    if(wait.length){browserKeep(left);r=await get();}
  }
  if(r.error){shelf.failed=true;return;}
  Object.assign(shelf,{list:(r.data||[]).map(x=>({...x.section,key:x.key,id:x.id,position:x.position})),local:false,failed:false});
}
// Saved again: the newer numbers take the place of the old ones. Returns what went wrong, or ''.
async function keepSection(s){
  await readSaved();if(shelf.failed)return 'the connection did not answer. Try again.';
  if(shelf.local){const list=browserList(),i=list.findIndex(o=>o.key===s.key);if(i>=0)list[i]=s;else list.push(s);if(!browserKeep(list))return 'this browser has no room left. Use Download now.';}
  else{
    const old=shelf.list.find(o=>o.key===s.key),at=new Date().toISOString();
    let r=old?await SB.from(SAVED).update({section:s,saved_at:at}).eq('id',old.id):await SB.from(SAVED).insert({owner:shelf.user,key:s.key,position:Date.now(),section:s});
    if(r.error&&r.error.code==='23505')r=await SB.from(SAVED).update({section:s,saved_at:at}).eq('owner',shelf.user).eq('key',s.key);
    if(r.error)return 'the connection did not answer. Try again.';
  }
  await readSaved();return '';
}
function drawSaved(){const b=$('annual-saved');if(b){const c=shelf.list.length;b.textContent=`📁 My annual report${c?` (${c})`:''}`;}}
function openSave(id){
  const m=model(id),c=state.charts[id]||{},mb=$('mb'),row=(name,v,t,on)=>`<label class="da-pick-row"><input type="checkbox" name="${name}" value="${v}"${on?' checked':''}/> ${t}</label>`;
  mb.className='mb mb-wide ar-mb';
  mb.innerHTML=`<div id="annual-save" data-table="${id}" data-no-loss><h2 id="annual-save-title" tabindex="-1">Save: ${esc(m.title)}</h2>
    <p class="msub">${esc(whenWords())}</p>
    <fieldset class="ar-set"><legend>What to save</legend><div class="da-pick">${row('ar-what','table','Table',true)}${KINDS(id).map(([k,t])=>row('ar-what',k,'Chart: '+t,!!c.open&&k===kindOf(id))).join('')}</div></fieldset>
    <div class="pf-step-err" id="ar-save-error" role="alert" hidden></div>
    <div class="mact ar-mact"><button type="button" class="btn-cancel" onclick="closeModal()">Cancel</button><button type="button" class="btn-cancel" id="ar-save-word">Download now</button><button type="button" class="btn-save" id="ar-save-go">Save to my annual report</button></div></div>`;
  openMo();$('annual-save-title').focus({preventScroll:true});
}
const complain=(id,t)=>{const e=$(id);if(e){e.hidden=false;e.textContent=t;}};
// One saved section: the table as it is, and the charts chosen.
function section(){
  const box=$('annual-save'),id=box.dataset.table,m=model(id),what=[...box.querySelectorAll('input[name="ar-what"]:checked')].map(b=>b.value);
  if(!what.length){complain('ar-save-error','Tick the table or a chart.');return null;}
  return {key:`${id}|${what.join('+')}|${whenWords()}`,title:m.title,when:whenWords(),saved:String(TODAY).slice(0,10),what:what.map(w=>w==='table'?'Table':(KINDS(id).find(k=>k[0]===w)||[])[1]).join(', '),
    html:what.includes('table')?tableHTML(m,{print:true}):'',svgs:what.filter(w=>w!=='table').map(w=>AnnualCharts.draw(chartSpec(id,w),w,720,false)),notes:m.note};
}
async function wordFile(list,title,name){
  const out=[];
  for(const s of list){
    const pics=[];for(const v of s.svgs){const b=await AnnualCharts.picture(v),[,w,h]=/viewBox="0 0 (\S+) (\S+)"/.exec(v).map(Number);pics.push({data:new Uint8Array(await b.arrayBuffer()),w:w+48,h:h+48});}
    out.push({title:s.title,when:s.when,html:s.html,pngs:pics,notes:s.notes});
  }
  save(AnnualWord.build('MDH Stoma Care Clinic: '+title,'Prepared '+fmtLabel(TODAY),out),name);
}
async function openSaved(){
  const mb=$('mb');mb.className='mb mb-wide ar-mb';
  mb.innerHTML='<div id="annual-mine" data-no-loss><h2 id="annual-mine-title" tabindex="-1">My annual report</h2><p class="msub" role="status">Reading what you saved…</p><div class="mact"><button type="button" class="btn-cancel" onclick="closeModal()">Close</button></div></div>';
  openMo();const box=$('annual-mine');await readSaved();
  if($('annual-mine')===box)drawMine();
}
function drawMine(){
  const list=shelf.list,mb=$('mb');
  mb.innerHTML=`<div id="annual-mine" data-no-loss><h2 id="annual-mine-title" tabindex="-1">My annual report</h2>
    <p class="msub">${list.length?'What you saved, in the order it goes in the report. The numbers are those of the day you saved them.'
      :shelf.failed?'':'Nothing saved yet. Press <b>Save</b> beside a table.'}${shelf.local?' Kept on this computer only.':''}</p>
    ${list.length?`<ol class="ar-mine">${list.map((s,i)=>`<li><div><strong>${esc(s.title)}</strong><small>${esc(s.when)} · ${esc(s.what)} · saved ${esc(fmtShortDate(s.saved))}</small></div>
      <span class="ar-tools">${i?`<button type="button" class="ar-btn" data-mine="up|${i}" aria-label="${esc('Move up: '+s.title)}">Up</button>`:''}<button type="button" class="ar-btn" data-mine="remove|${i}" aria-label="${esc('Remove: '+s.title)}">Remove</button></span></li>`).join('')}</ol>`:''}
    <div class="pf-step-err" id="ar-mine-error" role="alert"${shelf.failed?'':' hidden'}>${shelf.failed?'What you saved could not be read just now. Close this and try again.':''}</div>
    <div class="mact ar-mact"><button type="button" class="btn-cancel" onclick="closeModal()">Close</button>${list.length?`<button type="button" class="btn-cancel" data-mine="print|0">Print / PDF</button><button type="button" class="btn-save" data-mine="word|0">Download Word file</button>`:''}</div></div>`;
  $('annual-mine-title').focus({preventScroll:true});
}
async function mine(act,i){
  const list=shelf.list.slice(),s=list[i],up=list[i-1];
  if(act==='up'||act==='remove'){
    if(!s||(act==='up'&&!up))return;
    document.querySelectorAll('#annual-mine button[data-mine]').forEach(b=>{b.disabled=true;});
    let bad=false;
    if(shelf.local){if(act==='up'){list[i-1]=s;list[i]=up;}else list.splice(i,1);bad=!browserKeep(list);}
    else if(act==='remove')bad=!!(await SB.from(SAVED).delete().eq('id',s.id)).error;
    else{
      // Two saved in the same moment could share a place: the one that goes up always ends first.
      const low=Math.min(up.position,s.position),high=Math.max(up.position,s.position,low+1);
      bad=!!(await SB.from(SAVED).update({position:low}).eq('id',s.id)).error||!!(await SB.from(SAVED).update({position:high}).eq('id',up.id)).error;
    }
    await readSaved();if(!$('annual-mine'))return;
    drawMine();if(bad)complain('ar-mine-error',(act==='up'?'Not moved':'Not removed')+': the connection did not answer. Try again.');
  }
  else if(act==='print')paper('Annual report',`<h1>MDH Stoma Care Clinic: annual report</h1>${list.map(s=>`<section><h3>${esc(s.title)}</h3><p class="when">${esc(s.when)}</p>${s.svgs.join('')}${s.html}${s.notes.map(t=>`<p class="note">${esc(t)}</p>`).join('')}</section>`).join('')}`,{paper:list.some(s=>/ar-across/.test(s.html)&&/colgroup/.test(s.html))?'landscape':'portrait',size:'normal'});
  else if(act==='word'){try{await wordFile(list,'annual report','stoma-care-annual-report.docx');tell('The Word file is in Downloads.');closeModal();}catch(e){complain('ar-mine-error','Not saved: '+(e.message||'try again.'));}}
}
let sized=0;
window.addEventListener('resize',()=>{clearTimeout(sized);sized=setTimeout(()=>{if(mem.pats)TABLES.forEach(id=>{if((state.charts[id]||{}).open)drawChart(id);});},200);});
// The words of a mark beside the pointer.
document.addEventListener('pointermove',e=>{
  const g=e.target&&e.target.closest?e.target.closest('#annual-body .ar-chart [data-tip]'):null;let t=$('ar-tip');
  if(!g){if(t)t.hidden=true;return;}
  if(!t){t=document.createElement('div');t.id='ar-tip';t.setAttribute('aria-hidden','true');document.body.appendChild(t);}
  t.textContent=g.dataset.tip;t.hidden=false;
  t.style.left=Math.max(6,Math.min(e.clientX+14,window.innerWidth-t.offsetWidth-6))+'px';t.style.top=Math.max(6,e.clientY-t.offsetHeight-12)+'px';
});

/* ── POWER BI ────────────────────────────────────────────────────────────────
   Everything on record about the stoma patients, all years, as one Excel file with
   a sheet for each kind of record (assets/annual-powerbi.js). It is read anew for
   each file. A reading that fails gives no file: half of it would look complete. */
async function powerBiData(){
  const read=(table,what)=>fetchAllRows(()=>SB.from(table).select('*')).then(r=>reportRequiredRows(r,what));
  // "Not seen" days came later: a database without that table still gives the file.
  const absent=e=>!!e&&(e.code==='42P01'||e.code==='PGRST205'||/encounter_notes['"]?\s+(?:does not exist|in the schema cache)/i.test(String(e.message||'')));
  const unseenDays=()=>fetchAllRows(()=>SB.from('encounter_notes').select('*').in('kind',['not_seen','entered_in_error'])).then(r=>absent(r.error)?[]:reportRequiredRows(r,'the days not seen on the ward'));
  const [pats,sitings,appts,records,encounters,contacts,staff,bank,noStoma,unseen]=await Promise.all([read('patients','patients'),read('siting_sessions','siting sessions'),read('appointments','appointments'),
    read('clinical_records','admissions and appliances'),read('encounters','reviews on the ward'),read('patient_communications','correspondence'),read('staff','the names of the nurses'),read('bank_staff','the names of the nurses'),
    read('operations_no_stoma','operations without a stoma'),unseenDays()]);
  const byId=idMap(pats),came=sitingRecords(sitings,byId,cardMap(pats));
  let stomas=stomaRecords(pats);
  if(await lookUp(stomas.dated).catch(()=>false)){stomas=stomaRecords(pats);if(mem.pats)recount();}
  const people=peopleOf(pats,stomas),newIds=newCaseAppointmentIds(appts,Object.fromEntries(byId),sitedDays(came));
  const all=stomas.dated.concat(came,reviewRecords(appts,byId,newIds,sitedOn(came))),kinds={stoma:'Stoma formed',reversal:'Reversal',review:'Outpatient review',siting:'Stoma siting'};
  const counted=all.filter(r=>!r.at.outside).sort((a,b)=>a.d.localeCompare(b.d)||a.id.localeCompare(b.id)).map(r=>{
    const own=r.kind==='stoma'||r.kind==='reversal',x=facts(r,people),one=people.get(personKey(r.p));
    return {p:r.p,s:r.s,on:firstDay(r),month:r.month,sex:x.sex,age:r.kind==='stoma'?r.age:ageOn(one&&one.dob,r.d),record:kinds[r.after?'siting':r.kind],type:own?typeName(r.col):'',detail:own?r.type||NOT_RECORDED:'',
      reason:own?x.stomas[0].reason||NOT_RECORDED:'',result:r.after||r.kind==='siting'?SITING[r.after||r.col]:r.kind==='review'?REVIEW[r.col]:'',visit:VISIT[r.visit]||''};
  });
  return {pats,came,appts,records,encounters,contacts,noStoma,unseen,staff:new Map(staff.concat(bank).map(n=>[String(n.id),n.full_name])),counted,
    rules:{reasons:REASONS,realDay,pastDay,firstDay,ageOn,ageBand,idMap,personKey,isFistula,typeOf,typeName,reasonOf,stomaWords,REVIEW,SITING}};
}
function openPowerBi(){
  if(!mem.pats||!annualReportData){alert('The annual report is still loading.');return;}
  const mb=$('mb');mb.className='mb mb-wide ar-mb';
  mb.innerHTML=`<div id="annual-bi" data-no-loss><h2 id="annual-bi-title" tabindex="-1">Power BI</h2>
    <p class="msub">Every stoma patient, all years: surgery, appointments, appliances and their changes, sitings with the survey, admissions, stoma reviews, complications, treatment, referrals and correspondence.</p>
    <h3>Option A · Patient groups</h3>
    <p>All years, with coded patient references and event dates. Names, ID cards, birth dates, notes and unstructured fields are excluded. This is confidential clinical data. Keep it on hospital computers.</p>
    <p>In Power BI Desktop select Get data → Excel workbook, select Surgery and load. Filter What was done to New stoma. Use Stoma type, Age group at formation and Year formed. Count distinct non-blank Patient codes.</p>
    <button type="button" class="btn-save" id="ar-bi-analysis">Download Option A</button>
    <h3>Original workbook</h3>
    <ol class="ar-steps"><li>Press <b>Download file</b>.</li><li>In Power BI Desktop choose <b>Get data</b>, then <b>Excel workbook</b>, and open the file.</li><li>Tick every table and press <b>Load</b>.</li><li>To update it later, save a new file over the old one and press <b>Refresh</b> in Power BI.</li></ol>
    <label class="da-pick-row"><input type="checkbox" id="ar-bi-names"/> Add names, ID cards and dates of birth</label>
    <p class="report-note">The original workbook can include free text even without names. It is still patient information: keep the file and your Power BI report on the hospital's computers.</p>
    <p class="ar-bi-wait" id="ar-bi-wait" role="status" hidden></p><div class="pf-step-err" id="ar-bi-error" role="alert" hidden></div>
    <div class="mact"><button type="button" class="btn-cancel" onclick="closeModal()">Cancel</button><button type="button" class="btn-save" id="ar-bi-go">Download file</button></div></div>`;
  openMo();$('annual-bi-title').focus({preventScroll:true});
}
async function getPowerBi(analysis=false){
  const box=$('annual-bi'),go=$('ar-bi-go'),tick=$('ar-bi-names'),wait=$('ar-bi-wait'),names=!analysis&&tick.checked,option=$('ar-bi-analysis'),closed=()=>$('annual-bi')!==box||!$('mo').classList.contains('open');
  option.disabled=go.disabled=tick.disabled=true;$('ar-bi-error').hidden=true;wait.hidden=false;wait.textContent='Reading the records. This can take a minute…';
  try{
    const data=await powerBiData();
    const made=analysis?await AnnualPowerBi.analysis(data):AnnualPowerBi.sheets(data,names);
    const file=await AnnualPowerBi.workbook(made.sheets);
    if(closed())return;
    save(file,analysis?'stoma-care-groups.xlsx':'stoma-care-power-bi.xlsx');
    logAudit({action:'export',patient_name:'All patients',summary:analysis?'Downloaded Option A patient groups':`Downloaded the Power BI file ${names?'with':'without'} names and ID cards`});
    closeModal();tell('The Power BI file is in Downloads.'+(made.unread?` The records of ${plural(made.unread,'patient')} could not be read in full.`:''));
  }catch(e){
    if(closed())return;
    wait.hidden=true;option.disabled=go.disabled=tick.disabled=false;go.focus();
    complain('ar-bi-error',`Nothing was downloaded. ${String((e&&e.message)||'The connection did not answer').replace(/[.\s]+$/,'')}. Try again.`);
  }
}

/* ── THE PATIENTS BEHIND A NUMBER ─────────────────────────────────────────── */
const COLUMN={stomas:{total:'Stomas formed',Ileostomy:'Ileostomies formed',Colostomy:'Colostomies formed',Urostomy:'Urostomies formed',Other:'Other stomas formed, or type not recorded',
    revTotal:'Reversals',revIleo:'Ileostomies reversed',revColo:'Colostomies reversed',revOther:'Other reversals, or type not recorded'},
  reviews:{total:'Outpatient reviews',seen:'Reviews seen',newCase:'New cases (N/C)',followUp:'Follow-ups (F/U)',dntu:'Did not turn up',cancelled:'Cancelled reviews',booked:'Reviews still booked',
    cancelledPatient:'Reviews cancelled by the patient',cancelledClinic:'Reviews cancelled by the clinic',cancelledUnrecorded:'Cancelled reviews, by whom not recorded'},
  siting:{planned:'Sitings planned',done:'Sitings done',formed:'Stoma formed after siting',notFormed:'No stoma formed after siting',outcomePending:'Sited, awaiting operation'},
  outside:'Stomas formed outside MDH',undated:'In no month: check the dates'};
RARE.forEach(([k,,many])=>{COLUMN.stomas[k]=many+' formed';COLUMN.stomas['rev'+k]=many+' reversed';});
function listTitle(t,c){
  if(typeof COLUMN[t]==='string')return COLUMN[t];
  if(COLUMN[t])return COLUMN[t][c]||'';
  if(c==='total')return t==='reason'?'Reason for stoma formation':'Stomas formed';
  return t==='sex'?`Stomas formed, sex: ${c}`:t==='age'?`Stomas formed, age: ${c}`:c==='need'?'Choose the reason':`Reason: ${c}`;
}
const UNIT={stoma:['stoma'],reversal:['reversal'],review:['review'],siting:['siting'],newCase:['new case'],followUp:['follow-up'],seen:['visit']};
const thisMonth=()=>String(TODAY).slice(0,7);
const monthWords=m=>`${MONTHS[+m.slice(5)-1]} ${m.slice(0,4)}`;
const dayWords=r=>!r.d?'No date':r.month?monthWords(r.d.slice(0,7)):fmtShortDate(r.d);
const STEP=300;
let session=null,shown=[];   // the list a nurse is in: {table,col,key,limit,top,row}; it stays while Edit opens another window
function listRecords(s){
  const list=s.table==='undated'?mem.stomas.undated:at(s.table,s.col,s.key);
  const name=r=>String((r.p||r.s||{}).surname||'').toLowerCase()+' '+String((r.p||r.s||{}).first_name||'').toLowerCase();
  return list.slice().sort((a,b)=>a.d.localeCompare(b.d)||name(a).localeCompare(name(b)));
}
const who=r=>{const x=r.p||r.s||{};return `${x.first_name||''} ${x.surname||''}`.trim();};
function detail(r,s){
  const bits=[];
  if(r.kind==='stoma'){
    if(s.table==='age')bits.push(r.age==null?'Age not recorded':`Age ${r.age}`);
    if(s.table==='sex'&&s.col==='total')bits.push(r.sex==='Not recorded'?'Sex not recorded':r.sex);
    bits.push(r.type||'Type not recorded');
    if(r.twice)bits.push('this patient is in the registry twice');
  }else if(r.kind==='reversal'){
    bits.push(r.type||'Type not recorded');
    const formed=realDay(r.x.formed_date);if(formed&&!r.note)bits.push(`formed ${fmtShortDate(formed)}`);
  }else if(r.kind==='review'&&s.table!=='siting'){bits.push(REVIEW[r.col]);if(r.twice)bits.push('marked Seen twice that day');}
  else{bits.push(SITING[r.after||r.col]);if(r.after)bits.push('booked as an appointment');if(r.twice)bits.push('entered twice for that day');}
  if(r.note)bits.push(r.note);
  if(r.p&&r.p.archived===true)bits.push('archived record');
  if(!r.p)bits.push(r.kind==='siting'?'not in the registry':'patient record not found');
  return bits.filter(Boolean).join(' · ');
}
function drawList(){
  const s=session,mb=$('mb');if(!s||!mb)return;
  const all=listRecords(s),what=s.table==='siting'?'siting':s.table==='reviews'?(UNIT[s.col]?s.col:'review'):all[0]?all[0].kind:'stoma',more=canAdd(s);
  const mixed=s.table==='undated';
  shown=all.slice(0,s.limit||STEP);
  const people=new Set(all.map(r=>r.p||r.s?personKey(r.p||r.s):'x'+(r.pid||r.id))).size;
  const p=period(),when=s.table==='undated'?'':s.key==='total'?periodWords(p):(periodRows(p).find(t=>t.k===s.key)||{words:''}).words;
  const why=s.table==='reason',need=why&&s.col==='need',visits=s.table==='reviews';
  const reasonCell=(r,i,name)=>`<td data-l="Recorded"><span class="ar-words">${esc(r.why.text||'Nothing recorded')}</span></td>
        <td data-l="Reason"><select data-reason="${i}" aria-label="${esc('Reason for '+name)}">${need?reasonOptions('','Choose the reason'):reasonOptions(r.why.chosen?r.why.label:'',readWords(r.why))}</select><span class="ar-saved" role="status"></span>${need&&r.why.maybe?`<div class="ar-sug"><button type="button" class="ar-btn" data-take="${i}">✓ ${esc(r.why.maybe)}</button><small>${r.why.because==='?'?'Written with a question mark.':`Usual for “${esc(r.why.because)}”.`}${r.why.label?` Counted now as: ${esc(r.why.label)}.`:''}</small></div>`:''}</td>`;
  const visitCell=(r,i,name)=>`<td data-l="Locality">${esc((r.p&&r.p.locality)||'')}</td>
        <td data-l="Visit">${r.kind==='siting'?`New case: siting<small>${esc([SITING[r.col],r.p?'':'not in the registry'].filter(Boolean).join(' · '))}</small>`:r.visit&&r.p?`<select data-visit="${i}" aria-label="${esc('Visit of '+name)}">${Object.entries(VISIT).map(([k,t])=>`<option value="${k}"${k===r.visit?' selected':''}>${t}</option>`).join('')}</select><span class="ar-saved" role="status">${r.twice?'Marked Seen twice that day':r.after&&!r.fixed?'Seen before the stoma was formed':''}</span>`:esc(detail(r,s))}</td>`;
  const line=(r,i)=>{
    const name=who(r)||'Name not recorded',card=(r.p||r.s||{}).id_card||'';
    const open=r.p?`<button type="button" class="ar-name" data-open="${i}">${esc(name)}</button>`:`<strong>${esc(name)}</strong>`;
    const last=why?reasonCell(r,i,name):visits?visitCell(r,i,name):`<td data-l="Details">${esc(detail(r,s))}</td>`;
    return `<tr data-row="${esc(r.id)}"${r.p?` data-go="${i}"`:''}><td data-l="Patient">${open}<small>${esc(card||'No ID card')}</small></td>
      <td data-l="Date">${esc(dayWords(r))}</td>${last}
      <td class="ar-do">${r.p||r.kind==='siting'&&!added(r.s)?`<button type="button" class="ar-btn" data-edit="${i}" aria-label="${esc('Edit '+name)}">Edit</button>`:''}${r.kind==='siting'&&added(r.s)?`<button type="button" class="ar-btn" data-drop="${i}" aria-label="${esc('Remove the siting of '+name)}">Remove</button>`:''}</td></tr>`;
  };
  const unit=mixed?['stoma or reversal','stomas or reversals']:UNIT[what];
  const form=s.adding&&$('ar-add'),typing=form&&form.contains(document.activeElement)?document.activeElement:null,caret=typing&&typing.selectionStart!=null?[typing.selectionStart,typing.selectionEnd]:null;
  mb.className='mb mb-wide ar-mb';
  mb.innerHTML=`<div id="annual-list" data-no-loss><h2 id="annual-list-title" tabindex="-1">${esc(listTitle(s.table,s.col))}${when?` · ${esc(when)}`:''}</h2>${filtering(state.filter)?`<p class="ar-only">Only: ${esc(filterWords())}</p>`:''}
    <p class="msub"><span id="annual-list-count">${plural(all.length,...unit)} · ${plural(people,'patient')}</span> <span id="annual-list-status" role="status"></span></p>${need&&all.length?`
    <p class="msub">Read each operation, then choose the reason, or press the suggestion when it is right.</p>`:''}
    <div id="ar-add-here"></div>
    ${all.length?`<div class="ar-people-box"><table class="ar-people${why?' ar-why':visits?' ar-visits':''}"><thead><tr><th scope="col">Patient</th><th scope="col">Date</th>${why?'<th scope="col">Recorded operation and findings</th><th scope="col">Reason</th>':visits?'<th scope="col">Locality</th><th scope="col">Visit</th>':'<th scope="col">Details</th>'}<th scope="col"><span class="ar-sr">Edit</span></th></tr></thead>
      <tbody>${shown.map(line).join('')}</tbody></table>
      ${all.length>shown.length?`<button type="button" class="btn-cancel ar-more" data-more="1">Show ${Math.min(STEP,all.length-shown.length)} more</button>`:''}</div>`
      :`<div class="report-note">${need?'Every stoma has its reason.':more?`No siting of ${esc(when)} is in the app.`:'Nobody is left in this list.'}</div>`}
    <div class="pf-step-err" id="ar-list-error" role="alert" hidden></div>
    <div class="mact"><button type="button" class="btn-cancel" onclick="closeModalGuarded()">Close</button>${more&&!s.adding?'<button type="button" class="btn-cancel" id="ar-add-open">＋ Add a siting</button>':''}${visits&&all.length?'<button type="button" class="btn-cancel" id="ar-list-print">🖨 Print this list</button>':''}${need&&all.length?'<button type="button" class="btn-save" id="ar-need-save">Save these reasons</button>':''}</div></div>`;
  // Reasons a nurse chose here and did not save yet are not lost by a wrong press.
  modalCloseGuard=need?()=>![...document.querySelectorAll('#annual-list select[data-touched]')].length||confirm('Close without saving the reasons you chose?'):null;
  // The siting being written stays as it is while the list around it changes.
  if(s.adding){$('ar-add-here').replaceWith(form||addForm(s));if(typing){typing.focus({preventScroll:true});if(caret)typing.setSelectionRange(...caret);}}
  if(s.top)setTop(s.top);
}
const listTop=()=>{const box=$('mb').querySelector('.ar-people-box');return [box?box.scrollTop:0,$('mb').scrollTop];};
const setTop=t=>{const box=$('mb').querySelector('.ar-people-box');if(box)box.scrollTop=t[0];$('mb').scrollTop=t[1];};
const listOpen=()=>!!session&&!!$('annual-list')&&$('mo').classList.contains('open');
// The numbers changed while the list is open: the list follows, unless a choice is being made in it.
function redrawList(){
  if(!listOpen()||$('annual-list').contains(document.activeElement)&&document.activeElement.matches('select')||document.querySelector('#annual-list select[data-touched]'))return;
  const f=document.activeElement,row=f&&f.closest&&f.closest('#annual-list tr')?f.closest('tr').dataset.row:'',writing=!!(f&&f.closest&&f.closest('#ar-add'));
  session.top=listTop();
  drawList();
  if(!writing)focusList(row);
}
function focusList(row){
  const tr=row&&[...document.querySelectorAll('#annual-list tr[data-row]')].find(t=>t.dataset.row===row);
  const el=tr&&(tr.querySelector('[data-edit]')||tr.querySelector('button'))||$('annual-list-title');
  if(el)el.focus({preventScroll:true});
}
function openList(s){
  session={table:s.table,col:s.col,key:s.key,limit:s.limit||STEP,top:s.top||null};
  session.adding=canAdd(session)&&!listRecords(session).length;
  watch();drawList();openMo();if(session.adding)$('ar-add-card').focus({preventScroll:true});else focusList(s.row||'');
}
/* Edit opens one of the app's own windows in the same place. When that window
   closes, the list comes back with what was changed. */
let watching=false,backTimer=0;
const outOfSight=()=>{try{const h=window.frameElement&&window.frameElement.parentElement;return !!h&&h.id==='ws-frame-host'&&!h.classList.contains('is-shown');}catch(e){return false;}};
function watch(){
  if(watching)return;watching=true;
  new MutationObserver(()=>{
    if(!session||$('mo').classList.contains('open'))return;
    if($('annual-list')){const key=`${session.table}|${session.col}|${session.key}`;session=null;focusOn(key);return;}
    clearTimeout(backTimer);backTimer=setTimeout(backToList,450);
  }).observe($('mo'),{attributes:true,attributeFilter:['class']});
}
async function backToList(){
  const s=session;if(!s)return;
  if(!$('page-annual-report').classList.contains('active')||outOfSight()){session=null;return;}
  if($('mo').classList.contains('open'))return;   // another window opened after it: wait for that one to close
  watch();drawList();openMo();focusList(s.row);
  const say=$('annual-list-status');if(say)say.textContent='Updating…';
  try{await reread(s.edited);}catch(e){if(say&&say.isConnected)say.textContent='Could not read the changes. Press Refresh.';return;}
  if(session!==s)return;
  recount();render();
  if(listOpen()){redrawList();focusList(s.row);}
}
async function reread(what){
  if(!what)return;
  if(what.pid){
    const r=await fetchPatientById(what.pid);if(r.error)throw r.error;
    const i=mem.pats.findIndex(p=>String(p.id)===what.pid);
    if(r.data){if(i>=0)mem.pats[i]=r.data;else mem.pats.push(r.data);}else if(i>=0)mem.pats.splice(i,1);
    mem.stomas=null;
  }
  if(what.siting){
    const{data,error}=await SB.from('siting_sessions').select(SITING_COLS).eq('id',what.siting).maybeSingle();if(error)throw error;
    mem.sitings=mem.sitings.filter(s=>String(s.id)!==what.siting).concat(data||[]);
  }
  forget();
}
function editRow(i){
  const r=shown[i],s=session;if(!r||!s)return;
  if(modalCloseGuard&&!modalCloseGuard())return;
  modalCloseGuard=null;s.top=listTop();s.row=r.id;
  s.edited=r.p?{pid:r.pid}:{siting:String(r.s.id)};
  if(!r.p){openSitingEdit(r.s.id);return;}
  // The window that holds what this list is about: the stoma, or the patient's details.
  if(r.slot&&s.table!=='sex'&&s.table!=='age')openStomaModal(r.pid,r.slot);
  else openPatientDatesModal(r.pid);
}
// The profile opens on this same page; Back returns to the report with this list open.
let leaving=null;
function openPerson(i){
  const r=shown[i],s=session;if(!r||!r.p||!s)return;
  if(window.StaffAccess&&StaffAccess.refused('patient-record'))return;
  const back={table:s.table,col:s.col,key:s.key,limit:s.limit,top:listTop(),row:r.id,period:{...period()}};
  if(modalCloseGuard&&!modalCloseGuard())return;
  modalCloseGuard=null;leaving=back;session=null;closeModal();
  Promise.resolve(openPatientRecord(r.pid)).finally(()=>{if(leaving===back)leaving=null;});
}
// What a nurse chooses in a list is written on the patient's own record: make(patient) gives what to save.
async function writeChoice(pid,make){
  const{data:p,error}=await fetchPatientById(pid);
  if(error||!p)throw Error('the patient could not be read.');
  const patch=make(p);
  if(Object.keys(patch).length){
    const res=await updatePatientTolerant(pid,patch);
    if(res.error)throw Error(res.error.message||'the record could not be saved.');
    if(res.dropped.length)throw Error('the database has no place for it yet.');
  }
  const i=mem.pats.findIndex(x=>String(x.id)===pid),now={...p,...patch};
  if(i>=0)mem.pats[i]=now;else mem.pats.push(now);
  mem.stomas=null;forget();
  return now;
}
const reasonFor=(r,reason)=>p=>{if(!stomaBySlot(p,r.slot))throw Error('that stoma is no longer on the record.');return reasonPatch(p,r.slot,reason);};
// Saved as soon as it is chosen: the reason of one stoma, New case or Follow-up of one review.
async function chooseOne(sel,r,before,make,done){
  const say=sel.parentElement.querySelector('.ar-saved');
  sel.disabled=true;say.classList.remove('ar-bad');say.textContent='Saving…';
  try{const now=await writeChoice(r.pid,make);recount();render();done(now);say.textContent=sel.value?'Saved ✓':'Read from the records again ✓';}
  catch(e){sel.value=before;say.classList.add('ar-bad');say.textContent='Not saved: '+(e.message||'try again.');}
  finally{sel.disabled=false;}
}
function chooseReason(sel){
  const r=shown[+sel.dataset.reason];if(!r)return;
  if(session.col==='need'){   // saved together, with the button
    const hint=sel.parentElement.querySelector('.ar-sug');if(hint)hint.hidden=!!sel.value;
    if(sel.value)sel.dataset.touched='1';else delete sel.dataset.touched;
    return;
  }
  chooseOne(sel,r,r.why.chosen?r.why.label:'',reasonFor(r,sel.value),now=>{r.why=reasonOf(now,stomaBySlot(now,r.slot)||r.x);});
}
const visitFor=(a,kind)=>p=>{const links=linksOf(p);
  return {stoma_care_links:{...links,visit_kinds:{...(links.visit_kinds||{}),[a.id]:{kind:kind==='newCase'?'new_case':'follow_up',updated_at:new Date().toISOString(),updated_by:shelf.email||null}}}};};
function chooseVisit(sel){
  const r=shown[+sel.dataset.visit],kind=sel.value;if(!r)return;
  chooseOne(sel,r,r.visit,visitFor(r.a,kind),()=>{r.visit=kind;});
}
/* ── A SITING THAT IS NOT IN THE APP ─────────────────────────────────────────
   The new cases of the months before the app kept the sitings are only in the
   paper appointments record, which has the ID card and the month but not the day.
   A nurse writes the ID card; the registry gives the name and whether a stoma was
   formed. It is saved as a siting like any other (siting_sessions), without
   created_by: the profile would name whoever copies the paper as the assessor. */
const canAdd=s=>!filtering(state.filter)&&(s.table==='reviews'?s.col==='newCase'||s.col==='seen':s.table==='siting'&&s.col==='done');
const AFTER={formed:['A stoma was formed',{status:'done',surgery_performed:true,stoma_formed:true}],notFormed:['Operated, no stoma formed',{status:'done',surgery_performed:true,stoma_formed:false}],
  none:['Not operated',{status:'done',surgery_performed:false}],waiting:['Waiting for the operation',{status:'seen'}]};
const numbersOf=v=>cardKey(v).replace(/\D/g,''),hasLetter=v=>/[A-Z]/.test(cardKey(v));
const sameCard=(a,b)=>hasLetter(a)&&hasLetter(b)?cardKey(a)===cardKey(b):numbersOf(a)===numbersOf(b);   // two patients can have one number with another letter
// The patient with this ID card (the letter may be left out); else the ones it could be: another letter, or one number different.
function findCard(v){
  const key=cardKey(v),live=/\d{3}/.test(key)?mem.pats.filter(p=>p.archived!==true&&p.id_card):[];
  const same=live.filter(p=>hasLetter(key)?cardKey(p.id_card)===key:numbersOf(p.id_card)===key);
  const p=new Set(same.map(x=>cardKey(x.id_card))).size===1?same.find(x=>metricFormationDates(x).length)||same[0]:null;
  return {key:/\d{3}/.test(key)?key:'',p,several:!p&&same.length>1,near:p?[]:(same.length?same:live.filter(x=>sitingNearId(x.id_card,key))).slice(0,3)};
}
function addForm(s){
  const p=period(),months=[];
  for(let y=+p.from.slice(0,4),m=+p.from.slice(5);;){const k=ym(y,m);if(k>p.to||k>thisMonth())break;if(s.key==='total'||k.startsWith(s.key))months.push(k);if(++m>12){m=1;y++;}}
  const f=document.createElement('form');f.id='ar-add';f.className='ar-add';f.noValidate=true;f.autocomplete='off';
  f.innerHTML=`<h3>Add a siting${months.length===1?` of ${esc(monthWords(months[0]))}`:''}</h3>
    <div class="ar-add-row"><div class="fg"><label for="ar-add-card">ID card *</label><input type="text" id="ar-add-card" placeholder="e.g. 404261M"></div>
      <div class="fg"${months.length===1?' hidden':''}><label for="ar-add-month">Month *</label><select id="ar-add-month">${months.length===1?'':'<option value="">Choose the month</option>'}${months.map(m=>`<option value="${m}">${esc(monthWords(m))}</option>`).join('')}</select></div>
      <div class="fg ar-add-day"><label for="ar-add-day">Day, if known</label><input type="text" id="ar-add-day" inputmode="numeric" maxlength="2"></div></div>
    <div id="ar-add-who" role="status"></div>
    <div class="ar-add-row" id="ar-add-names" hidden><div class="fg"><label for="ar-add-first">First name *</label><input type="text" id="ar-add-first"></div><div class="fg"><label for="ar-add-last">Surname *</label><input type="text" id="ar-add-last"></div></div>
    <div class="ar-add-row" id="ar-add-after" hidden><div class="fg"><label for="ar-add-out">After the siting *</label><select id="ar-add-out"><option value="">Choose</option>${Object.entries(AFTER).map(([k,v])=>`<option value="${k}">${v[0]}</option>`).join('')}</select></div></div>
    <div class="pf-step-err" id="ar-add-error" role="alert" hidden></div>
    <button type="submit" class="btn-save" id="ar-add-go">Add</button>`;
  return f;
}
// What was written so far: the patient, the month, the day, and the stoma formed after it.
function writing(){
  const m=$('ar-add-month').value,t=$('ar-add-day').value.trim(),day=t&&m?`${m}-${pad(t)}`:'',got=findCard($('ar-add-card').value);
  const wrong=!!t&&(!/^\d{1,2}$/.test(t)||!!m&&(!realDay(day)||day>String(TODAY).slice(0,10)));
  return {...got,m,day:wrong?'':day,wrong,formed:got.p&&m?formedAfter(got.p,day&&!wrong?day:m+'-01'):''};
}
const visitsOf=(w,kind)=>w.m?current.filter(r=>r.visit===kind&&r.d.slice(0,7)===w.m&&(r.p||r.s)&&sameCard((r.p||r.s).id_card,w.p?w.p.id_card:w.key)):[];
function drawWho(checked){
  const w=writing(),x=w.p,whole=!!w.key&&(checked||document.activeElement!==$('ar-add-card')||/^\d{3,}[A-Z]$/.test(w.key)),fresh=!x&&whole&&!w.several,box=$('ar-add-who');
  const other=x?visitsOf(w,'followUp'):[];
  const html=x?`<p>✓ <b>${esc(who({p:x}))}</b> · ${esc(x.id_card)}${w.formed?` · stoma formed ${esc(fmtShortDate(w.formed))}`:w.m?' · no stoma recorded after this siting':''}</p>${other.map(r=>
      `<p>Seen on ${esc(fmtShortDate(r.d))} as a follow-up. <button type="button" class="ar-btn" data-was="${esc(r.a.id)}">That visit was the siting</button></p>`).join('')}`
    :!whole?'':`<p>${w.several?'Which patient?':'Not in the registry: write the name.'}</p>${w.near.map(p=>`<p>${w.several?'':'Or is it '}<button type="button" class="ar-btn" data-near="${esc(p.id_card)}">${esc(who({p}))} · ${esc(p.id_card)}</button></p>`).join('')}`;
  if(box.said!==html){box.said=html;box.innerHTML=html;}   // a button in it is not replaced while it is being pressed
  $('ar-add-names').hidden=!fresh;$('ar-add-after').hidden=!(x?w.m&&!w.formed:fresh);
}
const nowInList=t=>{recount();render();if(session&&listOpen()){session.top=listTop();drawList();const e=$('annual-list-status');if(e)e.textContent=t;}};
function clearAdd(){['ar-add-card','ar-add-day','ar-add-first','ar-add-last','ar-add-out'].forEach(i=>{$(i).value='';});drawWho();$('ar-add-card').focus({preventScroll:true});}
async function addSiting(){
  const s=session,go=$('ar-add-go'),err=$('ar-add-error'),no=(t,id)=>{complain('ar-add-error',t);if(id)$(id).focus({preventScroll:true});};
  if(!s||go.disabled)return;
  err.hidden=true;drawWho(true);
  const w=writing(),p=w.p,out=w.formed?'formed':$('ar-add-out').value,name=[p?p.first_name:normalisePatientName($('ar-add-first').value.trim()),p?p.surname:normalisePatientName($('ar-add-last').value.trim())];
  if(!w.key)return no('Write the ID card.','ar-add-card');
  if(w.several)return no('Choose the patient.','ar-add-card');
  if(!w.m)return no('Choose the month.','ar-add-month');
  if(w.wrong)return no('That day is not right.','ar-add-day');
  if(!p&&!(name[0]&&name[1]))return no('Write the name and surname.','ar-add-first');
  const twin=visitsOf(w,'newCase').find(r=>!w.day||r.month||r.d===w.day);
  if(twin)return no(`This patient is already a new case in ${monthWords(w.m)}.`,'ar-add-card');
  if(!out)return no('Choose what happened after the siting.','ar-add-out');
  if(out==='waiting'&&!w.day)return no('Write the day of the siting too: this patient is still waiting for the operation.','ar-add-day');
  const row={id_card:p?normaliseIdCard(p.id_card):normaliseIdCard($('ar-add-card').value),first_name:name[0]||null,surname:name[1]||null,consultant:(p&&p.consultant)||null,session_date:w.day||null,patient_id:p?p.id:null,
    ...AFTER[out][1],...(w.formed?{surgery_date:w.formed}:{}),notes:w.day?RECORD+'.':`${RECORD}: siting in ${monthWords(w.m)}, day not written.`};
  go.disabled=true;go.textContent='Adding…';
  try{
    const{data,error}=await SB.from('siting_sessions').insert(row).select(SITING_COLS).single();
    if(error||!data)throw Error((error&&error.message)||'try again.');
    mem.sitings=mem.sitings.filter(x=>String(x.id)!==String(data.id)).concat(data);forget();
    if($('ar-add'))clearAdd();
    nowInList(`Added: ${name.filter(Boolean).join(' ')}.`);
  }catch(e){if($('ar-add'))no('Not added: '+(e.message||'try again.'));}
  finally{go.disabled=false;go.textContent='Add';}
}
// A visit booked as a normal appointment that was the siting: it becomes the new case.
async function wasSiting(b){
  const w=writing(),r=visitsOf(w,'followUp').find(x=>String(x.a.id)===b.dataset.was);if(!r)return;
  b.disabled=true;
  try{await writeChoice(r.pid,visitFor(r.a,'newCase'));if($('ar-add'))clearAdd();nowInList(`${who(r)} is now a new case.`);}
  catch(e){b.disabled=false;complain('ar-add-error','Not saved: '+(e.message||'try again.'));}
}
async function dropSiting(i){
  const r=shown[i];if(!r||!r.s||!confirm(`Remove the siting of ${who(r)||'this patient'} (${dayWords(r)})? Nothing else is changed.`))return;
  const{data,error}=await SB.from('siting_sessions').delete().eq('id',r.s.id).select('id');
  if(error||!(data||[]).length){complain('ar-list-error','Not removed: '+((error&&error.message)||'try again.'));return;}
  mem.sitings=mem.sitings.filter(x=>String(x.id)!==String(r.s.id));forget();
  nowInList('Removed.');
}
// A reason that was chosen and not saved yet stays chosen when the list is drawn again.
function drawAgain(){
  const kept=new Map([...document.querySelectorAll('#annual-list select[data-touched]')].map(sel=>[(shown[+sel.dataset.reason]||{}).id,sel.value]));
  drawList();
  shown.forEach((r,i)=>{if(kept.has(r.id)){const sel=document.querySelector(`#annual-list select[data-reason="${i}"]`);sel.value=kept.get(r.id);chooseReason(sel);}});
}
// The list of stomas that need their reason: everything chosen in it is saved with one button.
async function saveReasons(){
  const s=session,picked=[...document.querySelectorAll('#annual-list select[data-reason]')].map(sel=>({sel,r:shown[+sel.dataset.reason],reason:sel.value})).filter(x=>x.r&&x.reason);
  if(!picked.length){complain('ar-list-error','Choose a reason first.');return;}
  const byPat=new Map(),say=t=>{const el=$('annual-list-status');if(el)el.textContent=t;};picked.forEach(x=>push(byPat,x.r.pid,x));
  document.querySelectorAll('#annual-list select,#ar-need-save').forEach(x=>{x.disabled=true;});
  const work=[...byPat],bad=[];let saved=0;
  for(let i=0;i<work.length;i+=4){
    say(`Saving ${Math.min(i+4,work.length)} of ${work.length}…`);
    await Promise.all(work.slice(i,i+4).map(async([pid,list])=>{
      try{await writeChoice(pid,p=>list.reduce((patch,x)=>({...patch,...reasonFor(x.r,x.reason)({...p,...patch})}),{}));saved+=list.length;}
      catch(e){bad.push(`${who(list[0].r)}: ${e.message||'try again.'}`);}
    }));
  }
  recount();render();
  const left=n('reason','need',s.key),done=`${plural(saved,'reason')} saved.`;
  if(session!==s||!listOpen())return;
  modalCloseGuard=null;
  if(!left&&!bad.length){closeModal();tell(done+' Every stoma has its reason.');return;}
  s.top=null;drawAgain();say(done);
  if(bad.length)complain('ar-list-error','Not saved: '+bad.join(' · '));
}
/* The same sheet the clinic writes by hand: name, locality, ID card, N/C or F/U, and the totals. */
function printList(){
  const s=session,all=listRecords(s),p=period(),when=s.key==='total'?periodWords(p):(periodRows(p).find(t=>t.k===s.key)||{words:''}).words;
  const c=k=>all.filter(r=>r.visit===k).length,other=all.length-c('newCase')-c('followUp');
  paper(`Appointments record ${when}`,`<p class="clinic">MDH Stoma Care Clinic</p><h1>Appointments record: ${esc(listTitle(s.table,s.col))}</h1>
    <p class="when">${esc(when)}${filtering(state.filter)?` · Only: ${esc(filterWords())}`:''} · printed ${esc(fmtLabel(TODAY))}</p>
    <table class="people"><thead><tr><th>No.</th><th>Patient's name and surname</th><th>Locality</th><th>ID card</th><th>Date</th><th>F/U or N/C</th></tr></thead><tbody>${all.map((r,i)=>
      `<tr><td>${i+1}</td><td>${esc(who(r)||'Name not recorded')}</td><td>${esc((r.p&&r.p.locality)||'')}</td><td>${esc((r.p||r.s||{}).id_card||'')}</td><td>${esc(dayWords(r))}</td><td>${r.visit?r.visit==='newCase'?'N/C':'F/U':esc(REVIEW[r.col])}</td></tr>`).join('')}</tbody></table>
    <p class="sum">New cases: ${c('newCase')} · Follow-ups: ${c('followUp')}${other?` · Not seen: ${other}`:''} · Total: ${all.length}</p>`,{paper:'portrait',size:'normal'});
}

/* ── PRINTING ────────────────────────────────────────────────────────────────
   Print / PDF at the top prints the whole report. The Print button of a table
   prints that table alone, with its own settings, remembered on this computer. */
const settingsKey=id=>'annual-print-'+id;
function printSettings(m){
  const start={paper:m.across&&m.times.length>8?'landscape':'portrait',size:'normal',skipEmpty:false,note:true,chart:!!(state.charts[m.id]||{}).open,off:[]};
  let kept={};try{kept=JSON.parse(localStorage.getItem(settingsKey(m.id))||'{}')||{};}catch(e){}
  return {...start,...kept,off:Array.isArray(kept.off)?kept.off:[]};
}
function openPrint(id){
  const m=model(id),s=printSettings(m),mb=$('mb');
  const radio=(name,v,t,on)=>`<label class="da-pick-row"><input type="radio" name="${name}" value="${v}"${on?' checked':''}/> ${t}</label>`;
  const tick=(i,t,on)=>`<label class="da-pick-row"><input type="checkbox" id="${i}"${on?' checked':''}/> ${t}</label>`;
  mb.className='mb mb-wide ar-mb';
  mb.innerHTML=`<div id="annual-print" data-table="${id}" data-no-loss><h2 id="annual-print-title" tabindex="-1">Print: ${esc(m.title)}</h2>
    <p class="msub">${esc(periodWords(period(),true))}. These settings are for this table only and are remembered on this computer.</p>
    <fieldset class="ar-set"><legend>Paper</legend><div class="da-pick">${radio('ar-paper','portrait','Portrait (upright)',s.paper!=='landscape')}${radio('ar-paper','landscape','Landscape (wide)',s.paper==='landscape')}</div></fieldset>
    <fieldset class="ar-set"><legend>Wording</legend><div class="da-pick">${radio('ar-size','normal','Normal',s.size!=='large')}${radio('ar-size','large','Large',s.size==='large')}</div></fieldset>
    <fieldset class="ar-set"><legend>${m.across?'Lines to print':'Columns to print'}</legend><div class="da-pick">${m.cats.map(c=>
      `<label class="da-pick-row"><input type="checkbox" name="ar-cat" value="${esc(c.k)}"${s.off.includes(c.k)?'':' checked'}/> ${esc(c.group&&c.group!=='Of the sitings done'?`${c.group}: ${c.label}`:c.label)}</label>`).join('')}</div></fieldset>
    <fieldset class="ar-set"><legend>Also</legend><div class="da-pick">${tick('ar-skip',`Leave out ${period().by==='year'?'years':'months'} with nothing in them`,s.skipEmpty)}${tick('ar-note','Print the explanation under the table',s.note)}${tick('ar-with-chart','Print the chart above the table',s.chart)}</div></fieldset>
    <div class="pf-step-err" id="ar-print-error" role="alert" hidden></div>
    <div class="mact"><button type="button" class="btn-cancel" onclick="closeModal()">Cancel</button><button type="button" class="btn-save" id="ar-print-go">Print</button></div></div>`;
  openMo();$('annual-print-title').focus({preventScroll:true});
}
function printOne(){
  const box=$('annual-print');if(!box)return;
  const id=box.dataset.table,m=model(id),picked=name=>(box.querySelector(`input[name="${name}"]:checked`)||{}).value;
  const boxesOf=[...box.querySelectorAll('input[name="ar-cat"]')],off=boxesOf.filter(b=>!b.checked).map(b=>b.value);
  if(off.length===boxesOf.length){const e=$('ar-print-error');e.hidden=false;e.textContent=`Tick at least one ${m.across?'line':'column'} to print.`;return;}
  const s={paper:picked('ar-paper')||'portrait',size:picked('ar-size')||'normal',skipEmpty:$('ar-skip').checked,note:$('ar-note').checked,chart:$('ar-with-chart').checked,off};
  try{localStorage.setItem(settingsKey(id),JSON.stringify(s));}catch(e){}
  const done=paper(`${m.title}, ${periodWords(period())}`,`<p class="clinic">MDH Stoma Care Clinic</p><h1>${esc(m.title)}</h1>
    <p class="when">${esc(whenWords())} · printed ${esc(fmtLabel(TODAY))}</p>
    ${s.chart&&window.AnnualCharts?AnnualCharts.draw(chartSpec(id),kindOf(id),s.paper==='landscape'?900:660,false):''}
    ${tableHTML(m,{print:true,skipEmpty:s.skipEmpty,off:s.off})}${s.note?m.note.map(t=>`<p class="note">${esc(t)}</p>`).join(''):''}`,s);
  if(done)closeModal();
}
function printAnnualReport(){
  if(!mem.pats||!annualReportData){alert('The annual report is still loading.');return;}
  paper(reportName(period()),`<div class="annual-head">${heading()}</div>${boxes(true)}${TABLES.map(id=>{const m=model(id);
    return `<section><h3>${esc(m.title)}</h3>${(state.charts[id]||{}).open&&window.AnnualCharts?AnnualCharts.draw(chartSpec(id),kindOf(id),660,false):''}${tableHTML(m,{print:true})}${m.note.map(t=>`<p class="note">${esc(t)}</p>`).join('')}</section>`;}).join('')}`,
    {paper:period().by==='month'&&periodRows(period()).length>12?'landscape':'portrait',size:'normal'});
}
function paper(title,html,s){
  const w=window.open('','_blank');
  if(!w){alert('Please allow pop-ups to print the annual report.');return false;}
  const big=s.size==='large';
  w.document.write(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font-family:Arial,sans-serif;color:#1a2e2d;margin:16px;font-size:${big?14:11}px;}
    h1{font-size:19px;color:#1a2e4a;margin:0 0 3px;} h3{font-size:13px;color:#0d7377;margin:14px 0 6px;}
    .clinic{font-size:11px;font-weight:bold;color:#0d7377;margin:0 0 2px;} .when,.annual-head p{color:#55697f;font-size:11px;margin:0 0 10px;}
    .annual-kpis{display:grid;grid-template-columns:repeat(7,1fr);gap:4px;margin-bottom:10px;}
    .annual-kpi{border:1px solid #dde3ea;border-radius:7px;padding:5px 6px;} .annual-kpi span{display:block;}
    .ak-label{font-size:8px;text-transform:uppercase;letter-spacing:.4px;color:#55697f;font-weight:bold;}
    .ak-value{font-size:15px;font-weight:900;color:#1a2e4a;line-height:1.15;} .ak-sub{font-size:8.5px;color:#55697f;}
    svg{display:block;max-width:100%;height:auto;margin:0 0 10px;break-inside:avoid;}
    section{break-inside:avoid;page-break-inside:avoid;}
    table{width:100%;border-collapse:collapse;margin-bottom:6px;} thead{display:table-header-group;} tr{break-inside:avoid;page-break-inside:avoid;}
    th,td{border:1px solid #cfd8e3;padding:${big?'6px 6px':'4px 5px'};text-align:center;} th{background:#eef2f7;color:#1a2e4a;font-size:${big?12:9.5}px;}
    thead tr:first-child>*:first-child,tbody tr>*:first-child{text-align:left;} tbody th{font-size:${big?14:11}px;background:#fff;}
    .ar-across :is(th,td){padding-left:${big?4:2}px;padding-right:${big?4:2}px;} .ar-across tr>*:first-child{padding-left:5px;}
    .annual-total-row>*{background:#f5f7f9;font-weight:bold;}
    .people :is(td,th){text-align:left;} .people td{padding:6px 5px;} .sum{font-size:13px;font-weight:bold;}
    .note{font-size:${big?12:9.5}px;color:#55697f;margin:0 0 4px;line-height:1.4;}
    @page{size:A4 ${s.paper==='landscape'?'landscape':'portrait'};margin:12mm;}*{-webkit-print-color-adjust:exact;print-color-adjust:exact;}
  </style></head><body>${html}</body></html>`);
  w.document.close();
  setTimeout(()=>{w.focus();w.print();},350);
  return true;
}

/* ── CLICKS ───────────────────────────────────────────────────────────────── */
document.addEventListener('click',e=>{
  const el=e.target&&e.target.closest?e.target:null;if(!el)return;
  if(el.closest('#annual-body')){
    const num=el.closest('[data-ar]'),pr=el.closest('[data-print]'),kd=el.closest('[data-kind]'),sv=el.closest('[data-save]');
    if(kd){const [id,k]=kd.dataset.kind.split('|'),c=state.charts[id]||(state.charts[id]={});c.open=!(c.open&&kindOf(id)===k);c.kind=k;drawChart(id);return;}
    if(sv){openSave(sv.dataset.save);return;}
    if(num){const [table,col,key]=num.dataset.ar.split('|');openList({table,col,key});}
    else if(pr)openPrint(pr.dataset.print);
    return;
  }
  if(el.closest('#ar-print-go')){printOne();return;}
  if(el.closest('#annual-clear')){changed('clear');$('annual-sex').focus();return;}
  if(el.closest('#annual-powerbi')){openPowerBi();return;}
  if(el.closest('#annual-saved')){openSaved();return;}
  {const b=el.closest('#annual-mine [data-mine]');if(b){const [act,i]=b.dataset.mine.split('|');mine(act,+i);return;}}
  if(el.closest('#ar-save-go')){
    const s=section();if(!s)return;
    const go=el.closest('#ar-save-go'),box=$('annual-save');go.disabled=true;
    keepSection(s).catch(()=>'the connection did not answer. Try again.').then(bad=>{
      if(!bad)tell(`Saved: ${s.title}. Open My annual report to use it.`);
      if($('annual-save')!==box){if(bad)status(`Not saved: ${s.title}.`);return;}
      if(bad){go.disabled=false;complain('ar-save-error','Not saved: '+bad);}else closeModal();
    });return;
  }
  if(el.closest('#ar-save-word')){
    const s=section();if(!s)return;
    wordFile([s],s.title.toLowerCase(),fileName(s.title,'docx')).then(()=>{closeModal();tell('The Word file is in Downloads.');},e=>complain('ar-save-error','Not saved: '+(e.message||'try again.')));return;
  }
  if(el.closest('#ar-bi-analysis')){getPowerBi(true);return;}
  if(el.closest('#ar-bi-go')){getPowerBi();return;}
  if(!el.closest('#annual-list')||!session)return;
  if(el.closest('#ar-list-print')){printList();return;}
  if(el.closest('#ar-need-save')){saveReasons();return;}
  if(el.closest('#ar-add-open')){session.adding=true;session.top=listTop();drawList();$('mb').scrollTop=0;$('ar-add-card').focus();return;}
  {const b=el.closest('[data-was],[data-near],[data-drop]');if(b){
    if(b.dataset.was)wasSiting(b);else if(b.dataset.drop)dropSiting(+b.dataset.drop);else{$('ar-add-card').value=b.dataset.near;drawWho(true);$('ar-add-day').focus();}
    return;}}
  {const take=el.closest('[data-take]');if(take){const sel=take.closest('td').querySelector('select');sel.value=shown[+take.dataset.take].why.maybe;chooseReason(sel);sel.focus();return;}}
  const edit=el.closest('[data-edit]'),open=el.closest('[data-open]'),row=el.closest('tr[data-go]');
  if(edit)editRow(+edit.dataset.edit);
  else if(el.closest('[data-more]')){session.top=listTop();session.limit=(session.limit||STEP)+STEP;drawAgain();}
  else if(open)openPerson(+open.dataset.open);
  else if(row&&!el.closest('select,button,a')&&!String(window.getSelection&&getSelection()||''))openPerson(+row.dataset.go);
});
document.addEventListener('keydown',e=>{
  const g=(e.key==='Enter'||e.key===' ')&&e.target&&e.target.closest?e.target.closest('#annual-body .ar-chart g[data-ar]'):null;
  if(g){e.preventDefault();const [table,col,key]=g.dataset.ar.split('|');openList({table,col,key});}
});
document.addEventListener('submit',e=>{if(e.target&&e.target.id==='ar-add'){e.preventDefault();addSiting();}});
document.addEventListener('input',e=>{
  const el=e.target;if(!session||!el||!el.closest||!el.closest('#ar-add')||e.isComposing)return;
  $('ar-add-error').hidden=true;
  if(/^ar-add-(card|first|last)$/.test(el.id))formatPatientIdentityInput(el,el.id==='ar-add-card'?'id':'name');
  if(/^ar-add-(card|day)$/.test(el.id))drawWho();
});
document.addEventListener('change',e=>{
  const el=e.target;if(!el||!el.closest)return;
  if(session&&el.closest('#ar-add')){$('ar-add-error').hidden=true;if(/^ar-add-(card|month|day)$/.test(el.id))drawWho(true);return;}
  if(el.closest('#annual-actions,#annual-filters')&&el.dataset.when)changed(el.dataset.when);
  else if(el.dataset&&session&&el.closest('#annual-list')){if(el.dataset.reason)chooseReason(el);else if(el.dataset.visit)chooseVisit(el);}
});

window.AnnualReport={load:loadAnnualReport,reasonField,reasonPatch,reasonOf,reasonMissing,reasonFromSiting,REASONS,
  // Going to a patient from a list: Back needs to know which list (index.html, currentView).
  get leaving(){return leaving;},
  test:{periodRows,periodWords,reportName,nextPeriod,ageOn,ageBand,stomaRecords,reviewRecords,sitingRecords,groupRecords,idMap,cardMap,state,mem,records:(t,c,k)=>at(t,c,k||'total'),powerBiData,chartSpec,facts:r=>facts(r,mem.people)}};
Object.assign(window,{loadAnnualReport,printAnnualReport,computeAnnualReport});
// The page may already be open when this file arrives.
if($('page-annual-report')&&$('page-annual-report').classList.contains('active'))loadAnnualReport();
})();
