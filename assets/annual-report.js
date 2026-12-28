/* ── ANNUAL REPORT ────────────────────────────────────────────────────────────
   Stomas formed (by type, sex, age and reason), reversals, outpatient reviews
   and stoma sitings, for any months or years.

   Every stoma formed, reversal, appointment and siting becomes ONE record with
   its date and the cells it belongs to. A number on the page is the length of
   the list of records behind it, and a click on that number opens the very same
   list, so a number and its patients can never disagree.

   Reads only, except two things a nurse does on purpose from a list: choosing
   the reason a stoma was formed, and Edit, which opens the app's own windows.
   Shared by the current version and the 2027 page (which shows this same page). */
(()=>{
'use strict';
const $=id=>document.getElementById(id);
const esc=v=>htmlSafe(v==null?'':v);
const MONTHS=['January','February','March','April','May','June','July','August','September','October','November','December'];
const TYPES=['Ileostomy','Colostomy','Urostomy'];
// Rarer stomas with a name of their own: each has its column when there is one.
const RARE=[['Caecostomy',/ca?ecostom/i,'Caecostomies'],['Jejunostomy',/jejunostom/i,'Jejunostomies'],['Mucous fistula',/muco?us\s*fistula/i,'Mucous fistulas']];
const COLORS={attended:'#1baf7a',did_not_attend:'#eda100',cancelled:'#d1442f'};
const NOT_RECORDED='Not recorded',UNCLEAR='Not clear from the wording';
const MAX_MONTHS=24;   // a longer period is shown by year
const SITING_COLS='id,patient_id,id_card,first_name,surname,session_date,session_slot,status,surgery_performed,surgery_date,stoma_formed';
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
   A reason a nurse chose is kept on the patient's own record, beside the stoma
   it belongs to (stoma_care_links.formation_reasons), so it never prints in a
   letter. Until one is chosen the reason is read from the recorded operation and
   findings: the illness comes before the emergency it caused, and an operation's
   name alone (a Hartmann's, an anterior resection) is not a reason.            */
const REASONS=['Cancer','Tumour / mass (malignancy not stated)','Inflammatory bowel disease','Complicated diverticulitis','Diverticular disease',
  'Colitis (other / unspecified)','Bowel emergencies','Adhesions','Anastomotic leak / postoperative complication','Protecting a bowel anastomosis',
  'Perineal infection / wound diversion','Fistula','Faecal incontinence','Bladder problem (not cancer)','Congenital conditions','Injury','Other reason'];
// In this order: the first that fits is the main reason. The last four count only when nothing stronger is written anywhere.
const RULES=[
  ['Anastomotic leak / postoperative complication',/\banastomo(?:tic|sis)\s+(?:leak\w*|dehiscence|breakdown|failure)\b|\bleak\w*\s+(?:at|from|of|in)?\s*(?:the\s+)?anastomos\w*|\bpost\s?-?op(?:erative)?\s+(?:leak\w*|complication\w*|collection)\b/],
  ['Cancer',/\b(?:cancer\w*|carcinom\w*|adeno\s?-?ca\w*|malignan\w*|crc|scc|tcc|lymphoma|sarcoma|melanoma|metasta\w*|mets|gist)\b|\burothelial\b|\bca\b(?!\.?\s*\d)/],
  ['Inflammatory bowel disease',/\b(?:crohns?|ulcerative\s+colitis|ibd|inflammatory\s+bowel)\b|\buc\b(?!\s+(?:in|insert\w*|remov\w*|drain\w*|cath\w*))/],
  ['Complicated diverticulitis',t=>/\bdiverticul\w*/.test(t)&&/\b(?:complicated|perforat\w*|abscess\w*|fistul\w*|peritonitis|hinchey|obstruct\w*)\b/.test(t)],
  ['Diverticular disease',/\bdiverticul\w*/],
  ['Congenital conditions',/\b(?:hirschsprungs?|imperforate|anorectal\s+malformation|congenital|atresia|meconium|spina\s+bifida|exstrophy|malrotation|gastroschisis|exomphalos)\b/],
  ['Injury',/\b(?:trauma\w*|injur\w*|stab(?:bed|bing)?|gun\s?shot|rta|rtc)\b/],
  ['Perineal infection / wound diversion',/\bfourniers?\b|\bnecroti[sz]\w*\s+fasci?itis\b|\bperi(?:anal|rectal)\s+(?:abscess\w*|sepsis|infect\w*|wound\w*)\b|\bperin(?:eal|eum)\b.{0,80}\b(?:wound\w*|infect\w*|sepsis|abscess\w*)\b|\b(?:wound\w*|infect\w*|abscess\w*)\b.{0,80}\bperin(?:eal|eum)\b|\b(?:sacral|pressure|decubitus|ischial)\s+(?:sore\w*|ulcer\w*|wound\w*)\b/],
  ['Colitis (other / unspecified)',/\bcolitis\b|\btoxic\s+megacolon\b/],
  ['Faecal incontinence',/\bf(?:a)?ecal\s+incontinence\b|\bbowel\s+incontinence\b|\bincontinen\w*\s+(?:of|to)\s+(?:f(?:a)?eces|stools?)\b/],
  ['Bladder problem (not cancer)',/\bneurogenic\s+bladder\b|\bneuropathic\s+bladder\b|\b(?:interstitial|radiation|ha?emorrhagic)\s+cystitis\b|\burinary\s+incontinence\b|\b(?:contracted|overactive)\s+bladder\b/],
  ['Adhesions',/\badhesions?\b/],
  ['Fistula',/\bfistul\w*/],
  ['Tumour / mass (malignancy not stated)',/\b(?:tumou?r\w*|neoplas\w*|polyps?)\b|\bmass\b(?!\s+closure)|\b(?:rectal|colonic|colon|sigmoid|caecal|cecal|bladder|anal|pelvic|obstructing)\s+(?:lesion|growth)\b/],
  ['Bowel emergencies',/\b(?:obstruct\w*|sbo|lbo|io|perforat\w*|volvulus|ischa?emi\w*|infarct\w*|necro\w*|gangren\w*|peritonitis|strangulat\w*|incarcerat\w*|intussusception|megacolon|nec)\b|\b(?:gi|pr|rectal|colonic|massive)\s+(?:bleed\w*|ha?emorrhag\w*)\b/],
  ['Other reason',/\b(?:radiation|constipation|slow\s+transit|megarectum|polyposis|fap|endometriosis|dysmotility|neurogenic\s+bowel)\b/],
  ['Protecting a bowel anastomosis',/\b(?:protect\w*|defunction\w*|divert\w*)\b.{0,60}\banastomos\w*\b|\banastomos\w*\b.{0,60}\b(?:protect\w*|heal\w*)\b|\bcovering\b.{0,50}\b(?:ileo|colo)stomy\b/]];
const WEAK=RULES.slice(-4).map(r=>r[0]);
// Words that say why only when they stand in the "due to …" part ("incisional hernia repaired" is not a reason).
const ONLY_AFTER_FOR=/\b(?:hernia\w*|prolaps\w*|strictur\w*|stenos\w*|retract\w*)\b/;
const fits=(rule,t)=>typeof rule==='function'?rule(t):rule.test(t);
const firstRule=t=>(RULES.find(r=>fits(r[1],t))||[''])[0];
function readReason(text){
  const all=String(text||'').toLowerCase().replace(/[’'`]/g,'').replace(/\s+/g,' ').trim();
  if(!all)return NOT_RECORDED;
  // "Reason: Cancer", written with one of the app's own names.
  const said=[...all.matchAll(/\breason\s*:\s*([^.;]+)/g)].map(m=>m[1].trim()).reverse()
    .map(t=>REASONS.find(r=>t===r.toLowerCase())).find(Boolean);
  if(said)return said;
  const clean=t=>t
    // A mucus fistula is a stoma, radiation damage is no accident, and a colitis without blood supply is an emergency.
    .replace(/\bmuco?us\s+fistul\w*/g,' ').replace(/\bradiation\s+injur\w*/g,'radiation damage').replace(/\b(ischa?emic|necrotic)\s+colitis\b/g,'$1 bowel')
    // Only the affected words are left out; another clear reason still counts.
    .replace(/\b(?:no|not|without|denies|excluded?|suspected|possible|query|history of|hx of|previous|ruled out)\s+[^,;—.]*?(?=\b(?:but|due to|for)\b|[,;—.]|$)/g,' ')
    .replace(/\?\s*(?=[a-z])[^,;—.]*/g,' ');
  const background=/\b(?:known(?: case of)?|k\/c\/o|background of|h\/o|pmh\w*)\b[^,;—.]*/g;
  const look=t=>{
    const phrases=[...t.matchAll(/\b(?:reasons?|indications?|due to|secondary to|because of|caused by|for)\b\s*:?\s*([^.;—]*)/g)].map(m=>m[1]);
    let weak='';
    for(const part of [...phrases,t]){
      const r=firstRule(part);
      if(r&&!WEAK.includes(r))return r;
      if(r&&(!weak||WEAK.indexOf(r)<WEAK.indexOf(weak)))weak=r;
    }
    return weak||(phrases.some(x=>ONLY_AFTER_FOR.test(x))?'Other reason':'');
  };
  const words=clean(all),now=look(words.replace(background,' '));
  if(now&&!WEAK.includes(now))return now;
  const known=look(words);
  // A known bowel illness behind today's emergency is the reason; another known illness is only background.
  if(!now||/bowel disease|divertic/i.test(known))return known||now||UNCLEAR;
  return now;
}
const linksOf=p=>{let v=p&&p.stoma_care_links;if(typeof v==='string'){try{v=JSON.parse(v);}catch(e){v=null;}}return v&&typeof v==='object'&&!Array.isArray(v)?v:{};};
const chosenReason=(p,slot)=>{const c=linksOf(p).formation_reasons;const r=c&&c[slot];return r&&r.reason?String(r.reason):'';};
// The words recorded for one stoma. A second stoma of the same operation with none of its own uses the operation's.
function stomaWords(p,x){
  const own=[...new Set([x.operation,x.comments].map(t=>String(t||'').trim()).filter(Boolean))].join(' — ');
  return own||(x.kind==='initial'?patientOperationText(p):'');
}
function reasonOf(p,x){
  const text=stomaWords(p,x);
  const chosen=chosenReason(p,x.slot)||(x.kind==='initial'?chosenReason(p,'base'):'');
  let read=readReason(text);
  if(x.kind==='initial'&&(read===UNCLEAR||read===NOT_RECORDED)){const op=readReason(patientOperationText(p));if(op!==NOT_RECORDED)read=op;}
  return {label:chosen||read,read,chosen:!!chosen,text};
}
// What to save so that this stoma has this reason ('' = go back to the wording). {} when nothing changes.
function reasonPatch(p,slot,reason){
  if(chosenReason(p,slot)===String(reason||''))return {};
  const links=linksOf(p),all={...(links.formation_reasons||{})};
  if(reason)all[slot]={reason,updated_at:new Date().toISOString(),updated_by:shelf.email||null};
  else delete all[slot];
  return {stoma_care_links:{...links,formation_reasons:all}};
}
const readWords=read=>read===UNCLEAR||read===NOT_RECORDED?'Choose the reason':'From the wording: '+read;
function reasonOptions(chosen,read){
  return `<option value="">${esc(readWords(read))}</option>`
    +(chosen&&!REASONS.includes(chosen)?`<option selected>${esc(chosen)}</option>`:'')
    +REASONS.map(r=>`<option${r===chosen?' selected':''}>${esc(r)}</option>`).join('');
}
/* The reason beside "Operation and findings" in the stoma and patient forms. It
   follows the words as they are typed; a reason is chosen only when they do not
   say it, or say it wrongly. */
function reasonField(id,textId,p,x){
  const why=x?reasonOf(p,x):{read:readReason('')},chosen=x?chosenReason(p,x.slot):'';
  return `<label for="${id}">Reason for stoma formation</label>
    <select id="${id}" class="ar-reason" data-words="${textId}" data-else="${esc(x&&x.kind==='initial'?why.label:'')}">${reasonOptions(chosen,x&&x.kind==='initial'&&!chosen?why.label:why.read)}</select>`;
}
document.addEventListener('input',e=>{
  const id=e.target&&e.target.id;if(!id)return;
  document.querySelectorAll(`select.ar-reason[data-words="${CSS.escape(id)}"]`).forEach(sel=>{
    const read=readReason(e.target.value);
    sel.options[0].textContent=readWords((read===UNCLEAR||read===NOT_RECORDED)&&sel.dataset.else?sel.dataset.else:read);
  });
});

/* ── THE RECORDS ─────────────────────────────────────────────────────────────
   Stomas: every stoma in the registry on the day it was formed; a refashioning
   remakes a stoma, so it is not a new one. The type is what the app calls the
   stoma: a mucus fistula, a jejunostomy or a blank type goes under "Other / not
   recorded". Reversals: the day a stoma was closed, whatever year it was formed.
   A person who is in the registry twice, with the same operation in both, is
   counted once. Stomas formed outside MDH are listed apart, as in New Patients. */
// The app's own rule: the digits of the ID card, else the name; the record itself when it has neither.
const personDay=(p,d)=>{
  const named=/\d/.test(String(p.id_card||'').replace(/^0+/,''))||/[a-z]/i.test(`${p.surname||''}${p.first_name||''}`);
  return named?formationDupKey({id_card:p.id_card,first_name:p.first_name,surname:p.surname,date:d}):`#${p.id}|${d}`;
};
const personKey=p=>p?personDay(p,''):'';
const push=(map,k,v)=>{const a=map.get(k);if(a)a.push(v);else map.set(k,[v]);};
const known=v=>v&&v!==NOT_RECORDED&&v!==UNCLEAR;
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
    const rank=w=>w.chosen?3:known(w.label)?2:w.label===UNCLEAR?1:0;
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
function stomaRecords(pats){
  const formed=[],reversed=[],undated=[];
  (pats||[]).forEach(p=>{
    if(!p||p.archived===true||isFistula(p))return;
    let list=[];try{list=patientStomaList(p);}catch(e){return;}
    list.forEach(x=>{
      const type=stomaTypeName(x)||(x.kind==='refashion'?stomaTypeName(x.fromStoma)||prettyStomaType(p.stoma_type):'');
      const mucus=/muco?us\s*fistula/i.test(type),group=type&&!mucus?daStomaGroup(type):'',main=/ileostom|colostom|urostom|conduit/i.test(type),rare=main?null:RARE.find(k=>k[1].test(type)),col=TYPES.includes(group)?group:rare?rare[0]:'Other';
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
  stomas.forEach(r=>{r.at=r.outside?{outside:['total']}:{stomas:[r.col,'total'],sex:[r.sex,'total'],age:[ageBand(r.age),'total'],reason:[r.why.label,'total']};});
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
/* Outpatient reviews: clinic appointments on the day they were booked for.
   Telephone follow-ups, patients followed for a fistula or bagging advice, and
   the lines the app once made only to keep an appliance are not reviews.      */
const REVIEW={seen:'Seen',dntu:'Did not turn up',cancelledPatient:'Cancelled by the patient',cancelledClinic:'Cancelled by the clinic',
  cancelledUnrecorded:'Cancelled, by whom not recorded',booked:'Still booked'};
function reviewRecords(appts,byId){
  const out=[];
  (appts||[]).forEach(a=>{
    if(!a||isTeleAppointment(a)||(typeof isLegacyAdminAppliancePlaceholder==='function'&&isLegacyAdminAppliancePlaceholder(a)))return;
    const d=realDay(a.appt_date),pid=String(a.patient_id??''),p=byId.get(pid)||null;
    if(!d||(p&&isFistula(p)))return;
    const st=String(a.status||'').trim().toLowerCase(),by=String(a.cancellation_source||'').trim().toLowerCase();
    const col=st==='attended'?'seen':st==='did_not_attend'?'dntu':st==='booked'||!st?'booked'
      :st==='cancelled'?(by==='patient'?'cancelledPatient':by==='clinic'?'cancelledClinic':'cancelledUnrecorded'):'';
    if(!col)return;   // an unknown status is not the outcome of a review
    out.push({kind:'review',id:'a:'+a.id,d,pid,p,a,col,at:{reviews:st==='cancelled'?[col,'cancelled','total']:[col,'total']}});
  });
  return out;
}
/* Sitings on the day of the siting. A cancelled one is not planned any more. An
   operation or a stoma recorded against a siting means the patient was sited. */
const SITING={formed:'Stoma formed',notFormed:'No stoma formed',outcomePending:'Awaiting operation',dntu:'Did not turn up',awaiting:'Still booked',cancelled:'Cancelled'};
const cardKey=v=>String(v||'').toUpperCase().replace(/[^A-Z0-9]/g,'').replace(/^0+/,'');
function sitingRecords(sitings,byId,byCard){
  const out=[];
  (sitings||[]).forEach(s=>{
    const d=s&&realDay(s.session_date);if(!d)return;
    const st=String(s.status||'').trim().toLowerCase(),operated=s.surgery_performed===true||s.stoma_formed===true;
    const col=st==='cancelled'?'cancelled':st==='seen'||st==='done'||operated
      ?(s.stoma_formed===true?'formed':operated||s.surgery_performed===false?'notFormed':'outcomePending')
      :st==='did_not_attend'?'dntu':'awaiting';
    const p=byId.get(String(s.patient_id??''))||(byCard&&s.id_card&&byCard.get(cardKey(s.id_card)))||null;
    out.push({kind:'siting',id:'t:'+s.id,d,pid:p?String(p.id):'',p,s,col,
      at:{siting:col==='cancelled'?[col]:col==='dntu'||col==='awaiting'?['planned',col]:['planned','done',col]}});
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
const REVIEW_COLS=['total','seen','dntu','cancelled','cancelledPatient','cancelledClinic','cancelledUnrecorded','booked'];
const SITING_KEYS=['planned','done','dntu','awaiting','cancelled','formed','notFormed','outcomePending'];
// Every figure of one calendar year, from the raw rows, with no database access.
function computeAnnualReport(year,{appts=[],sitings=[],pats=[]}={}){
  const p={by:'month',from:ym(year,1),to:ym(year,12)},byId=idMap(pats);
  const cells=groupRecords([...stomaRecords(pats).dated,...reviewRecords(appts,byId),...sitingRecords(sitings,byId,cardMap(pats))],p);
  const row=(t,cols,k)=>Object.fromEntries(cols.map(c=>[c,(cells.get(`${t}|${c}|${k}`)||[]).length]));
  const table=(t,cols)=>periodRows(p).map(m=>row(t,cols,m.k));
  return {year:String(year),stomas:table('stomas',STOMA_COLS),reviews:table('reviews',REVIEW_COLS),siting:table('siting',SITING_KEYS),
    totals:{stomas:row('stomas',STOMA_COLS,'total'),reviews:row('reviews',REVIEW_COLS,'total'),siting:row('siting',SITING_KEYS,'total')}};
}

/* ── WHAT IS READ ────────────────────────────────────────────────────────────
   The patients once, and the appointments and sitings of each calendar year the
   period touches. Changing the months needs no new reading.                  */
const mem={pats:null,stomas:null,people:null,years:new Map(),first:0,at:''};
const state={by:'month',month:null,year:null,filter:{sex:'',age:'',type:'',reason:''},charts:{}};
let loads=0,shows=0,cells=new Map(),current=[],note='';
const period=()=>state[state.by];
const yearsOf=p=>{const out=[];for(let y=+p.from.slice(0,4);y<=+p.to.slice(0,4);y++)out.push(y);return out;};
async function readYear(y){
  const between=(q,col)=>q.gte(col,`${y}-01-01`).lte(col,`${y}-12-31`);
  const [a,s]=await Promise.all([
    fetchAllRows(()=>between(SB.from('appointments').select('*'),'appt_date')),
    fetchAllRows(()=>between(SB.from('siting_sessions').select(SITING_COLS),'session_date'))]);
  // A missing read must stop the report: a partly loaded year would show numbers that look right but are short.
  return {appts:reportRequiredRows(a,'appointments'),sitings:reportRequiredRows(s,'siting sessions')};
}
const readPatients=async()=>reportRequiredRows(await fetchPatientsSelect(cols=>fetchAllRows(()=>SB.from('patients').select(cols))),'patients');
// The first year with anything on record, so the lists offer no empty years before it.
async function firstYear(stomas){
  const seen=[];
  const first=async(table,col)=>{try{
    const{data,error}=await SB.from(table).select(col).not(col,'is',null).order(col,{ascending:true}).limit(1);
    if(!error&&data&&data[0])seen.push(realDay(data[0][col]));}catch(e){}};
  await Promise.all([first('appointments','appt_date'),first('siting_sessions','session_date')]);
  stomas.dated.forEach(r=>seen.push(r.d));
  return seen.filter(Boolean).reduce((y,d)=>Math.min(y,+d.slice(0,4)),thisYear());
}
function recount(){
  const p=period(),byId=idMap(mem.pats),byCard=cardMap(mem.pats);
  if(!mem.stomas){mem.stomas=stomaRecords(mem.pats);mem.people=null;}
  if(!mem.people)mem.people=peopleOf(mem.pats,mem.stomas);
  const records=mem.stomas.dated.slice();
  yearsOf(p).forEach(y=>{const d=mem.years.get(y);if(d)records.push(...reviewRecords(d.appts,byId),...sitingRecords(d.sitings,byId,byCard));});
  current=records.filter(r=>matches(r,state.filter,mem.people));
  cells=groupRecords(current,p);
  annualReportData={year:p.to.slice(0,4),period:{...p}};
}
const at=(t,c,k)=>cells.get(`${t}|${c}|${k}`)||[];
const n=(t,c,k='total')=>at(t,c,k).length;

/* ── THE PAGE ─────────────────────────────────────────────────────────────── */
function status(text,bad){const s=$('annual-status');if(s){s.textContent=text||'';s.classList.toggle('ar-bad',!!bad);}}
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
  fill('annual-reason',[['','All'],...same(REASONS.concat(UNCLEAR,NOT_RECORDED))],f.reason);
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
        part.forEach((y,j)=>{if(!mem.years.has(y))mem.years.set(y,got[j]);});
        if(mine!==shows)return;
      }
    }catch(e){if(mine===shows){busy(false);status('');failed(e,true);}return;}
  }
  if(mine!==shows)return;
  busy(false);status(note);
  recount();render();redrawList();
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
    const [pats,...first]=await Promise.all([readPatients(),...years.slice(0,4).map(readYear)]);
    if(mine!==loads)return;
    got.push(...first);
    for(let i=4;i<years.length;i+=4){got.push(...await Promise.all(years.slice(i,i+4).map(readYear)));if(mine!==loads)return;}
    const stomas=stomaRecords(pats);
    if(!mem.first){
      const y=await firstYear(stomas);if(mine!==loads)return;
      mem.first=y;if(state.year.auto){state.year=null;startPeriods();}
    }
    mem.pats=pats;mem.stomas=stomas;mem.people=null;mem.years=new Map(years.map((y,i)=>[y,got[i]]));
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
    m.cats=[{k:'seen',label:'Seen'},{k:'dntu',label:'Did not turn up'},{k:'cancelledPatient',label:'By patient',group:'Cancelled'},{k:'cancelledClinic',label:'By clinic',group:'Cancelled'}]
      .concat(un?[{k:'cancelledUnrecorded',label:'Not recorded',group:'Cancelled'}]:[],[{k:'cancelled',label:'Total',group:'Cancelled',sum:true},{k:'booked',label:'Still booked'},{k:'total',label:'All reviews',sum:true}]);
    m.note=['Clinic appointments by the month they were booked for; telephone follow-ups are not included. Seen + did not turn up + cancelled + still booked = all reviews.'
      +(un?' "Not recorded" cancellations were saved before the patient / clinic choice existed.':'')];
  }else if(id==='siting'){
    m.title='Stoma sitings';
    m.cats=[{k:'planned',label:'Planned'},{k:'done',label:'Done'},{k:'formed',label:'Stoma formed',group:'Of the sitings done'},
      {k:'notFormed',label:'No stoma formed',group:'Of the sitings done'},{k:'outcomePending',label:'Awaiting operation',group:'Of the sitings done'}];
    const off=n('siting','cancelled');
    m.note=[`Sitings by the month of the siting appointment. Planned is every siting that was not cancelled${off?` (${off} cancelled in ${periodWords(p)})`:''}. Of the sitings done: stoma formed + no stoma formed + awaiting operation = done.`];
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
      const found=[...new Set(formed.map(r=>r.why.label))].filter(known);
      const order=r=>{const i=REASONS.indexOf(r);return i<0?99:i;};
      m.cats=found.sort((a,b)=>n('reason',b)-n('reason',a)||order(a)-order(b)).concat(UNCLEAR,NOT_RECORDED).map(k=>({k,label:k}));
      m.note=[count+' One main reason for each stoma: the one a nurse chose, otherwise read from the recorded operation and findings. Bowel emergencies are obstruction, perforation, ischaemia and volvulus with no other illness recorded.'];
    }
  }
  if((state.filter.type||state.filter.reason)&&(id==='reviews'||id==='siting'))m.note.push('With the filters chosen: only the patients who have such a stoma.');
  return m;
}
const share=(a,b)=>b?Math.round(a/b*100)+'%':'0%';
function tableHTML(m,o={}){
  const off=new Set(o.off||[]),cats=m.cats.filter(c=>!off.has(c.k));
  const times=m.times.filter(t=>!o.skipEmpty||cats.some(c=>n(m.id,c.k,t.k)>0));
  const cell=(c,t,strong)=>{
    const v=n(m.id,c.k,t.k),txt=strong?`<strong>${v}</strong>`:String(v);
    if(o.print)return `<td>${txt}</td>`;
    const spot=`data-col="${esc(c.k)}" data-month="${t.mark}"`;
    return v?`<td ${spot}><button type="button" class="ar-num" data-ar="${esc(`${m.id}|${c.k}|${t.k}`)}" title="Show the patients" aria-label="${esc(`${v}: ${listTitle(m.id,c.k)}, ${t.words}`)}">${txt}</button></td>`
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
      +`<tr class="annual-total-row"><th scope="row">Stomas formed</th>${times.map(t=>cell({k:'total'},t,true)).join('')}${cell({k:'total'},m.total,true)}<td class="ar-share"></td></tr>`;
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
    ${box('Reviews seen',r('seen'),`of ${plural(r('total'),'outpatient review')}`,COLORS.attended,'reviews|seen')}
    ${box('Did not turn up',r('dntu'),`${pct(r('dntu'),r('total'))}% of reviews`,COLORS.did_not_attend,'reviews|dntu')}
    ${box('Cancelled',r('cancelled'),`${r('cancelledPatient')} by patient · ${r('cancelledClinic')} by clinic${r('cancelledUnrecorded')?` · ${r('cancelledUnrecorded')} not recorded`:''}`,COLORS.cancelled,'reviews|cancelled')}
    ${box('Sitings done',t('done'),`of ${t('planned')} planned`,'#2a78d6','siting|done')}
    ${box('Stoma formed after siting',t('formed'),`${t('notFormed')} no stoma formed${t('outcomePending')?` · ${t('outcomePending')} awaiting operation`:''}`,'#475569','siting|formed')}
  </div>`;
}
const outsideMDH=()=>at('outside','total','total');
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
        <div class="ar-chart" data-of="${id}"></div>
        <div class="annual-scroll" data-of="${id}">${tableHTML(m)}</div>
        ${m.note.map(t=>`<div class="report-note">${esc(t)}</div>`).join('')}${id==='stomas'?extra:''}</section>`;}).join('')}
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
    :id==='reviews'?[{series:[s('seen','Seen','#008a17'),s('dntu','Did not turn up',C[3]),s('cancelled','Cancelled',C[7]),s('booked','Still booked',C[0])]}]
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
  else if(act==='word'){try{await wordFile(list,'annual report','stoma-care-annual-report.docx');status('The Word file is in Downloads.');closeModal();}catch(e){complain('ar-mine-error','Not saved: '+(e.message||'try again.'));}}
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
   One line for each stoma formed, reversal, review and siting on this page. No
   name, no ID card, no typed words and no exact date: only the month.        */
const BI_COLS=['Record','Month','Year','Patient number','Sex','Age group','Stoma type','Stoma type in detail','Reason','Result'];
function powerBiRows(){
  const p=period(),people=new Map(),kinds={stoma:'Stoma formed',reversal:'Reversal',review:'Outpatient review',siting:'Stoma siting'};
  const known_=t=>{const o=STOMA_TYPE_OPTIONS.find(x=>stomaTypeKey(x)===stomaTypeKey(t));return o||(t?'Other':NOT_RECORDED);};
  return current.filter(r=>{const m=r.d.slice(0,7);return m>=p.from&&m<=p.to&&!r.at.outside;})
    .sort((a,b)=>a.d.slice(0,7).localeCompare(b.d.slice(0,7))||Object.keys(kinds).indexOf(a.kind)-Object.keys(kinds).indexOf(b.kind))
    .map(r=>{
      const x=facts(r,mem.people),who=r.p?personKey(r.p):r.kind==='siting'?'c'+(cardKey(r.s.id_card)||r.id):'x'+(r.pid||r.id);
      if(!people.has(who))people.set(who,people.size+1);
      const own=r.kind==='stoma'||r.kind==='reversal',why=own?x.stomas[0].reason:'';
      return [kinds[r.kind],r.d.slice(0,7)+'-01',r.d.slice(0,4),people.get(who),x.sex,x.age,own?typeName(r.col):'',own?known_(r.type):'',
        own?(REASONS.includes(why)||why===UNCLEAR||why===NOT_RECORDED?why:'Other reason'):'',r.kind==='review'?REVIEW[r.col]:r.kind==='siting'?SITING[r.col]:''];
    });
}
const powerBiFile=()=>[BI_COLS,...powerBiRows()].map(l=>l.map(v=>/[",\n]/.test(v)?`"${String(v).replace(/"/g,'""')}"`:v).join(',')).join('\r\n')+'\r\n';
function openPowerBi(){
  if(!mem.pats||!annualReportData){alert('The annual report is still loading.');return;}
  const count=powerBiRows().length,mb=$('mb');
  mb.className='mb mb-wide ar-mb';
  mb.innerHTML=`<div id="annual-bi" data-no-loss><h2 id="annual-bi-title" tabindex="-1">Power BI</h2>
    <p class="msub">${esc(whenWords())} · ${plural(count,'line')}</p>
    <ol class="ar-steps"><li>Press <b>Download file</b>.</li><li>In Power BI Desktop choose <b>Get data</b>, then <b>Text/CSV</b>, and open the file.</li><li>Press <b>Load</b>, then drag the columns into your charts.</li></ol>
    <p class="report-note">The file has no names, ID cards or exact dates, only the month, the sex and the age group. It is still clinic information: keep it on the hospital's computers.</p>
    <div class="mact"><button type="button" class="btn-cancel" onclick="closeModal()">Cancel</button><button type="button" class="btn-save" id="ar-bi-go"${count?'':' disabled'}>Download file</button></div></div>`;
  openMo();$('annual-bi-title').focus({preventScroll:true});
}

/* ── THE PATIENTS BEHIND A NUMBER ─────────────────────────────────────────── */
const COLUMN={stomas:{total:'Stomas formed',Ileostomy:'Ileostomies formed',Colostomy:'Colostomies formed',Urostomy:'Urostomies formed',Other:'Other stomas formed, or type not recorded',
    revTotal:'Reversals',revIleo:'Ileostomies reversed',revColo:'Colostomies reversed',revOther:'Other reversals, or type not recorded'},
  reviews:{total:'Outpatient reviews',seen:'Reviews seen',dntu:'Did not turn up',cancelled:'Cancelled reviews',booked:'Reviews still booked',
    cancelledPatient:'Reviews cancelled by the patient',cancelledClinic:'Reviews cancelled by the clinic',cancelledUnrecorded:'Cancelled reviews, by whom not recorded'},
  siting:{planned:'Sitings planned',done:'Sitings done',formed:'Stoma formed after siting',notFormed:'No stoma formed after siting',outcomePending:'Sited, awaiting operation'},
  outside:'Stomas formed outside MDH',undated:'In no month: check the dates'};
RARE.forEach(([k,,many])=>{COLUMN.stomas[k]=many+' formed';COLUMN.stomas['rev'+k]=many+' reversed';});
function listTitle(t,c){
  if(typeof COLUMN[t]==='string')return COLUMN[t];
  if(COLUMN[t])return COLUMN[t][c]||'';
  if(c==='total')return 'Stomas formed';
  return t==='sex'?`Stomas formed, sex: ${c}`:t==='age'?`Stomas formed, age: ${c}`:`Reason: ${c}`;
}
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
  }else if(r.kind==='review')bits.push(REVIEW[r.col]);
  else bits.push(SITING[r.col]);
  if(r.note)bits.push(r.note);
  if(r.p&&r.p.archived===true)bits.push('archived record');
  if(!r.p)bits.push(r.kind==='siting'?'not in the registry':'patient record not found');
  return bits.filter(Boolean).join(' · ');
}
function drawList(){
  const s=session,mb=$('mb');if(!s||!mb)return;
  const all=listRecords(s),what=all[0]?all[0].kind:s.table==='reviews'?'review':s.table==='siting'?'siting':'stoma';
  const mixed=s.table==='undated';
  shown=all.slice(0,s.limit||STEP);
  const people=new Set(all.map(r=>r.p?personKey(r.p):r.kind==='siting'?'c'+(cardKey(r.s.id_card)||r.id):'x'+(r.pid||r.id))).size;
  const p=period(),when=s.table==='undated'?'':s.key==='total'?periodWords(p):(periodRows(p).find(t=>t.k===s.key)||{words:''}).words;
  const why=s.table==='reason';
  const line=(r,i)=>{
    const name=who(r)||'Name not recorded',card=(r.p||r.s||{}).id_card||'';
    const open=r.p?`<button type="button" class="ar-name" data-open="${i}">${esc(name)}</button>`:`<strong>${esc(name)}</strong>`;
    const last=why?`<td data-l="Recorded"><span class="ar-words">${esc(r.why.text||'Nothing recorded')}</span></td>
        <td data-l="Reason"><select data-reason="${i}" aria-label="${esc('Reason for '+name)}">${reasonOptions(r.why.chosen?r.why.label:'',r.why.read)}</select><span class="ar-saved" role="status"></span></td>`
      :`<td data-l="Details">${esc(detail(r,s))}</td>`;
    return `<tr data-row="${esc(r.id)}"${r.p?` data-go="${i}"`:''}><td data-l="Patient">${open}<small>${esc(card||'No ID card')}</small></td>
      <td data-l="Date">${r.d?esc(fmtShortDate(r.d)):'No date'}</td>${last}
      <td class="ar-do">${r.p||r.kind==='siting'?`<button type="button" class="ar-btn" data-edit="${i}" aria-label="${esc('Edit '+name)}">Edit</button>`:''}</td></tr>`;
  };
  const unit=mixed?['stoma or reversal','stomas or reversals']:{stoma:['stoma'],reversal:['reversal'],review:['review'],siting:['siting']}[what];
  mb.className='mb mb-wide ar-mb';
  mb.innerHTML=`<div id="annual-list" data-no-loss><h2 id="annual-list-title" tabindex="-1">${esc(listTitle(s.table,s.col))}${when?` · ${esc(when)}`:''}</h2>${filtering(state.filter)?`<p class="ar-only">Only: ${esc(filterWords())}</p>`:''}
    <p class="msub"><span id="annual-list-count">${plural(all.length,...unit)} · ${plural(people,'patient')}</span> <span id="annual-list-status" role="status"></span></p>
    ${all.length?`<div class="ar-people-box"><table class="ar-people${why?' ar-why':''}"><thead><tr><th scope="col">Patient</th><th scope="col">Date</th>${why?'<th scope="col">Recorded operation and findings</th><th scope="col">Reason</th>':'<th scope="col">Details</th>'}<th scope="col"><span class="ar-sr">Edit</span></th></tr></thead>
      <tbody>${shown.map(line).join('')}</tbody></table>
      ${all.length>shown.length?`<button type="button" class="btn-cancel ar-more" data-more="1">Show ${Math.min(STEP,all.length-shown.length)} more</button>`:''}</div>`
      :'<div class="report-note">Nobody is left in this list.</div>'}
    <div class="mact"><button type="button" class="btn-cancel" onclick="closeModal()">Close</button></div></div>`;
  if(s.top)setTop(s.top);
}
const listTop=()=>{const box=$('mb').querySelector('.ar-people-box');return [box?box.scrollTop:0,$('mb').scrollTop];};
const setTop=t=>{const box=$('mb').querySelector('.ar-people-box');if(box)box.scrollTop=t[0];$('mb').scrollTop=t[1];};
const listOpen=()=>!!session&&!!$('annual-list')&&$('mo').classList.contains('open');
// The numbers changed while the list is open: the list follows, unless a choice is being made in it.
function redrawList(){
  if(!listOpen()||$('annual-list').contains(document.activeElement)&&document.activeElement.matches('select'))return;
  const f=document.activeElement,row=f&&f.closest&&f.closest('#annual-list tr')?f.closest('tr').dataset.row:'';
  session.top=listTop();
  drawList();
  focusList(row);
}
function focusList(row){
  const tr=row&&[...document.querySelectorAll('#annual-list tr[data-row]')].find(t=>t.dataset.row===row);
  const el=tr&&(tr.querySelector('[data-edit]')||tr.querySelector('button'))||$('annual-list-title');
  if(el)el.focus({preventScroll:true});
}
function openList(s){
  session={table:s.table,col:s.col,key:s.key,limit:s.limit||STEP,top:s.top||null};
  watch();drawList();openMo();focusList(s.row||'');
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
    mem.years.forEach((d,y)=>{
      d.sitings=d.sitings.filter(s=>String(s.id)!==what.siting);
      if(data&&String(data.session_date||'').slice(0,4)===String(y))d.sitings.push(data);
    });
  }
}
function editRow(i){
  const r=shown[i],s=session;if(!r||!s)return;
  s.top=listTop();s.row=r.id;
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
  leaving=back;session=null;closeModal();
  Promise.resolve(openPatientRecord(r.pid)).finally(()=>{if(leaving===back)leaving=null;});
}
async function chooseReason(sel){
  const r=shown[+sel.dataset.reason],say=sel.parentElement.querySelector('.ar-saved');if(!r)return;
  const before=r.why.chosen?r.why.label:'';
  sel.disabled=true;say.classList.remove('ar-bad');say.textContent='Saving…';
  try{
    const{data:p,error}=await fetchPatientById(r.pid);
    if(error||!p)throw Error('the patient could not be read.');
    if(!stomaBySlot(p,r.slot))throw Error('that stoma is no longer on the record.');
    const patch=reasonPatch(p,r.slot,sel.value);
    if(Object.keys(patch).length){
      const res=await updatePatientTolerant(r.pid,patch);
      if(res.error)throw Error(res.error.message||'the record could not be saved.');
      if(res.dropped.length)throw Error('the database has no place for it yet.');
    }
    await reread({pid:r.pid});recount();render();
    const now=mem.pats.find(x=>String(x.id)===r.pid)||p;r.why=reasonOf(now,stomaBySlot(now,r.slot)||r.x);
    say.textContent=sel.value?'Saved ✓':'Read from the wording again ✓';
  }catch(e){sel.value=before;say.classList.add('ar-bad');say.textContent='Not saved: '+(e.message||'try again.');}
  finally{sel.disabled=false;}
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
      if(!bad)status(`Saved: ${s.title}. Open My annual report to use it.`);
      if($('annual-save')!==box){if(bad)status(`Not saved: ${s.title}.`);return;}
      if(bad){go.disabled=false;complain('ar-save-error','Not saved: '+bad);}else closeModal();
    });return;
  }
  if(el.closest('#ar-save-word')){
    const s=section();if(!s)return;
    wordFile([s],s.title.toLowerCase(),fileName(s.title,'docx')).then(()=>{closeModal();status('The Word file is in Downloads.');},e=>complain('ar-save-error','Not saved: '+(e.message||'try again.')));return;
  }
  if(el.closest('#ar-bi-go')){save(new Blob(['\ufeff'+powerBiFile()],{type:'text/csv;charset=utf-8'}),fileName('stoma care',"csv"));closeModal();status('The Power BI file is in Downloads.');return;}
  if(!el.closest('#annual-list')||!session)return;
  const edit=el.closest('[data-edit]'),open=el.closest('[data-open]'),row=el.closest('tr[data-go]');
  if(edit)editRow(+edit.dataset.edit);
  else if(el.closest('[data-more]')){session.top=listTop();session.limit=(session.limit||STEP)+STEP;drawList();}
  else if(open)openPerson(+open.dataset.open);
  else if(row&&!el.closest('select,button,a')&&!String(window.getSelection&&getSelection()||''))openPerson(+row.dataset.go);
});
document.addEventListener('keydown',e=>{
  const g=(e.key==='Enter'||e.key===' ')&&e.target&&e.target.closest?e.target.closest('#annual-body .ar-chart g[data-ar]'):null;
  if(g){e.preventDefault();const [table,col,key]=g.dataset.ar.split('|');openList({table,col,key});}
});
document.addEventListener('change',e=>{
  const el=e.target;if(!el||!el.closest)return;
  if(el.closest('#annual-actions,#annual-filters')&&el.dataset.when)changed(el.dataset.when);
  else if(el.dataset&&el.dataset.reason&&el.closest('#annual-list'))chooseReason(el);
});

window.AnnualReport={load:loadAnnualReport,reasonField,reasonPatch,reasonOf,readReason,REASONS,
  // Going to a patient from a list: Back needs to know which list (index.html, currentView).
  get leaving(){return leaving;},
  test:{periodRows,periodWords,reportName,nextPeriod,ageOn,ageBand,stomaRecords,reviewRecords,sitingRecords,groupRecords,idMap,cardMap,state,mem,records:(t,c,k)=>at(t,c,k||'total'),powerBiFile,chartSpec,facts:r=>facts(r,mem.people)}};
Object.assign(window,{loadAnnualReport,printAnnualReport,computeAnnualReport});
// The page may already be open when this file arrives.
if($('page-annual-report')&&$('page-annual-report').classList.contains('active'))loadAnnualReport();
})();
