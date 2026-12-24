/* ───────────────────────────────────────────────────────────────────────────
   Complications from what a nurse writes (2027).

   When a complication word stands in the text of a Seen visit, an Encounter, a
   correspondence or a CommCare ticket, a line under the text asks "is this a
   complication?". Yes puts it on the patient's profile (patients.complications,
   the list the whole app already reads); there it is marked resolved or
   removed. There is no separate page for complications.

   One file for every place, so all of them ask about the same words, in the
   same way, and change the list by the same rules:
     asks()     true in the 2027 look of index.html: the current version stays as it was
     words()    the complication words a text holds, leaving out "no bleeding"
     apply()    the patient's list after the answers (the same one never twice)
     answers()  what the nurse answered in one text, before it is saved
     draw()     the question lines under a text
     profile()  the list on the patient's profile; put() draws it there
     store()    read – change – save, for the pages outside index.html
   Used by index.html, the 2027 page and Stoma Care Connect; runs in node for
   the tests. No question has to be answered, and nothing leaves the clinic's
   own database.
   ─────────────────────────────────────────────────────────────────────────── */
(function(root){
  'use strict';
  const asks=()=>!!(root.document&&root.document.documentElement&&root.document.documentElement.classList.contains('ws-embed'));
  // The words recognised without the clinic's own list (the same ones assets/visit-stoma-review.js underlines).
  const STANDARD=['Prolapse','Retraction','Stenosis','Mucocutaneous separation','Parastomal hernia','High output','Bleeding','Granuloma','Dermatitis','Excoriation','Necrosis','Fungal infection'];
  const lower=t=>String(t==null?'':t).trim().toLowerCase();
  const esc=x=>String(x==null?'':x).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const rid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  const iso=d=>String(d||'').slice(0,10);
  const today=()=>{
    try{return new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Malta'});}
    catch(e){return new Date().toISOString().slice(0,10);}
  };
  // "04 Dec 2026", as everywhere else in the app.
  function day(d){
    const v=iso(d);if(!/^\d{4}-\d{2}-\d{2}$/.test(v))return '';
    const x=new Date(v+'T12:00:00Z');if(isNaN(x)||x.getUTCFullYear()<1000)return '';
    return x.toLocaleDateString('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).replace('Sept','Sep');
  }

  /* ---------- which words ---------- */
  // The clinic's own list first (its spelling is kept), then the standard words; longest first, each once.
  function terms(names){
    const seen=new Map();
    [...(names||[]),...STANDARD].forEach(n=>{const t=String(n||'').trim();if(t&&!seen.has(lower(t)))seen.set(lower(t),t);});
    return [...seen.values()].sort((a,b)=>b.length-a.length);
  }
  // The text as it reads: without the marks kept for bold, underline and colour.
  const MARKS=/\{\/?(?:red|orange|green|blue|purple)\}|\*\*|__/g;
  const plain=t=>String(t==null?'':t).replace(MARKS,'').replace(/\u00a0/g,' ');
  // Words that may stand between "no" and the complication: "no further signs of bleeding", "did not have any bleeding".
  const FILL='(?:any|a|an|the|further|more|longer|active|obvious|visible|evident|apparent|new|current|recent|significant|frank|fresh|other|known|signs?|evidence|history|hx|episodes?|symptoms?|complaints?|complain(?:ing|ed)?|c\\/o|of|for|had|has|have|having|reports?|reported|reporting|notice|noticed|observed|seen|noted|skin|peristomal|stoma|stomal)';
  const DIRECT=new RegExp('(?:^|[^\\p{L}\\p{N}])(?:no|nil|not|non|without|denies|denied|denying|never|free\\s+(?:of|from)|absence\\s+of|negative\\s+for)[\\s-]+(?:'+FILL+'\\s+)*$','iu');
  // "no pain or bleeding", "no odour, bleeding or pain": one "no" for the whole list, up to the end of the sentence.
  const LIST_END=new RegExp('(?:^|[^\\p{L}\\p{N}])(?:no|nil|without|denies|denied)\\s+([^.;:!?\\n]{1,80}?)\\s+(?:or|nor)\\s+(?:'+FILL+'\\s+)*$','iu');
  const LIST_MID=new RegExp('(?:^|[^\\p{L}\\p{N}])(?:no|nil|without|denies|denied)\\s+([^.;:!?\\n]{1,80}?),\\s*(?:'+FILL+'\\s+)*$','iu');
  const LIST_ON=/^(?:,[^.;:!?\n]{1,60}?)?\s*,?\s+(?:or|nor)\s/i;
  const TURN=/\b(?:but|however|although|though|except|now|then|is|are|was|were|with|still|when|if|because|developed|started|noted|seen|present)\b/i;
  const AFTER_NO=/^\s*(?:(?:[:=–—-]\s*)(?:no|nil|none|absent|n\/a)\b|(?:is|was|are|were)?\s*(?:nil|none|absent|not\s+(?:seen|noted|present|observed|evident|visible|reported))\b)/i;
  const JOIN=new RegExp('^\\s*(?:(,|&|\\+|and|,\\s*and)|(\\/|or|nor|,\\s*or|,\\s*nor))\\s*(?:'+FILL+'\\s+)*$','iu');
  const IS_THERE=/^\s*(?:is\s+|are\s+|was\s+|were\s+)?(?:noted|present|seen|observed|reported|evident|visible|ongoing|started|still|again|since|from|on|when|during|after|\+)/i;
  // Every complication word of a text, in its order: {name, no, at, end}. `no`: the text says it is not there.
  function find(text,names){
    const list=terms(names),s=plain(text),out=[];
    const re=new RegExp('(?<![\\p{L}\\p{N}_])('+list.map(t=>t.replace(/[.*+?^${}()|[\]\\]/g,'\\$&').replace(/\s+/g,'\\s+')).join('|')+')(?![\\p{L}\\p{N}_])','giu');
    const nameOf=m=>{const k=lower(m).replace(/\s+/g,' ');return list.find(t=>lower(t).replace(/\s+/g,' ')===k)||m;};
    let prev=null;
    for(const m of s.matchAll(re)){
      const at=m.index,end=at+m[0].length,before=s.slice(0,at),after=s.slice(end);
      let no=DIRECT.test(before)||AFTER_NO.test(after);
      if(!no){const l=LIST_END.exec(before);no=!!l&&!TURN.test(l[1]);}
      if(!no){const l=LIST_MID.exec(before);no=!!l&&!TURN.test(l[1])&&LIST_ON.test(after);}
      if(!no&&prev&&prev.no){const j=JOIN.exec(s.slice(prev.end,at));no=!!j&&(!!j[2]||!IS_THERE.test(after));}
      prev={name:nameOf(m[0]),no,at,end};out.push(prev);
    }
    return out;
  }
  // A saved text as HTML, exactly as it was written, with the words that are asked about underlined.
  function marked(text,names){
    const s=String(text==null?'':text);let out='',last=0;
    find(s.replace(MARKS,m=>' '.repeat(m.length)),names).filter(x=>!x.no).forEach(x=>{out+=esc(s.slice(last,x.at))+'<span class="cf-word">'+esc(s.slice(x.at,x.end))+'</span>';last=x.end;});
    return out+esc(s.slice(last));
  }
  const once=list=>list.filter((x,i)=>list.findIndex(y=>lower(y)===lower(x))===i);
  // The words to ask about, and every one mentioned (also "no bleeding": one on the profile may be resolved now).
  const words=(text,names)=>once(find(text,names).filter(x=>!x.no).map(x=>x.name));
  const mentioned=(text,names)=>once(find(text,names).map(x=>x.name));

  /* ---------- the patient's list ---------- */
  // As parseComplications in index.html reads it: a list or its JSON text, older entries included.
  function parse(v){
    if(typeof v==='string'){try{v=JSON.parse(v);}catch(e){v=[];}}
    if(!Array.isArray(v))return [];
    const at=x=>x&&x.ref&&x.ref.kind?{ref:{kind:String(x.ref.kind),id:String(x.ref.id||'')}}:{};
    // Older entries have no id. The same entry gets the same one each time, so an answer about it still finds it
    // when the list is read again to save.
    const seen=new Map(),idOf=x=>{
      if(x.id)return x.id;
      const id='old-'+[x.text||x.name,x.stoma_uid||x.stoma,x.date||x.on].map(t=>lower(t).replace(/[^a-z0-9]+/g,'')).join('-'),n=(seen.get(id)||0)+1;
      seen.set(id,n);return n>1?id+'-'+n:id;
    };
    return v.filter(x=>x&&(x.text||x.name)).map(x=>{
      let events=Array.isArray(x.events)?x.events.filter(e=>e&&(e.note||e.trend||e.date)).map(e=>({
        id:e.id||rid('e'),date:e.date||'',trend:String(e.trend||'').trim(),note:String(e.note||'').trim(),by:e.by||'',source:String(e.source||'').trim(),...at(e)
      })):[];
      const note=String(x.note||'').trim();
      if(!events.length&&(note||x.date||x.on))events=[{id:rid('e'),date:x.date||x.on||'',trend:'noted',note,by:x.by||''}];
      return {id:idOf(x),text:String(x.text||x.name||'').trim(),stoma:String(x.stoma||'').trim(),stoma_uid:String(x.stoma_uid||'').trim(),
        date:x.date||x.on||'',status:x.status==='resolved'?'resolved':'open',resolved_date:x.resolved_date||'',note,events,source:x.source||'',by:x.by||'',...at(x)};
    });
  }
  /* The uid of the stoma an entry belongs to, among `stomas` ([{uid,slot,number}]); '' when it names none of them.
     An entry without a stoma belongs to the only one. */
  function ownerOf(c,stomas){
    const uid=String(c.stoma_uid||c.uid||''),ref=String(c.stoma||''),all=stomas||[];
    const s=uid?all.find(x=>x.uid===uid):ref?all.find(x=>x.slot===ref||String(x.number||'')===ref||x.uid===ref):null;
    return s?s.uid:(!uid&&!ref&&all.length===1?all[0].uid:'');
  }
  const loose=c=>!String(c.stoma_uid||c.uid||'')&&!String(c.stoma||'');
  /* What a question has to know about a patient. stomas: every one on record, [{uid,slot,number,type,present,ended}]
     (ended: the word for one the patient no longer has); entries: the patient's list. Gives the stomas to choose from —
     those the patient has now — nameOf(uid) for any of them, and what is open on the profile. */
  function known(stomas,entries){
    const all=stomas||[],now=all.filter(s=>s.present),list=now.length?now:all,type=s=>s.type||'Stoma '+s.number;
    const nameOf=uid=>{
      const s=all.find(x=>x.uid===uid);if(!s)return '';
      const twins=list.filter(x=>type(x)===type(s));
      return type(s)+(!list.includes(s)?' ('+(s.ended||'no longer there')+')':twins.length>1?' ('+(twins.indexOf(s)+1)+')':'');
    };
    return {all,nameOf,stomas:list.map(s=>({uid:s.uid,label:nameOf(s.uid)})),
      open:(entries||[]).filter(c=>c.status!=='resolved').map(c=>{const uid=ownerOf(c,all);return {id:c.id,text:c.text,uid,at:nameOf(uid),date:noted(c).date};})};
  }
  /* The list after the answers. change: {add:[{text,uid,id?}], resolve:[id], remove:[id], reopen:[id], restore:[{id,event,was}]};
     who: {date, by, source, ref:{kind,id}, stomas}. An open one is never listed twice for a stoma, and one that was
     resolved is opened again instead of being listed a second time. `event` proves the save (it is looked for after).
     restore takes back one answer that was saved already: the entry is as it `was` before, unless a colleague changed it since. */
  function apply(entries,change,who){
    const copy=x=>JSON.parse(JSON.stringify(x));
    const list=copy(entries||[]),done=[],w=who||{},on=iso(w.date)||today();
    // Written up for an earlier day: nothing is resolved before it was noted, or back before it was resolved.
    const after=d=>iso(d)>on?iso(d):on;
    const stamp=(trend,date)=>Object.assign({id:rid('e'),date:date||on,trend,note:'',by:w.by||'',source:w.source||''},w.ref&&w.ref.id?{ref:{kind:w.ref.kind,id:String(w.ref.id)}}:{});
    const say=(what,c,ev,was)=>done.push({what,id:c.id,text:c.text,uid:ownerOf(c,w.stomas),event:ev?ev.id:'',was:was||null});
    (change&&change.add||[]).forEach(a=>{
      const text=String(a.text||'').trim(),uid=String(a.uid||'');if(!text)return;
      const s=(w.stomas||[]).find(x=>x.uid===uid);
      // Its stoma was not recorded: now it is.
      const tie=c=>{if(uid&&loose(c)){c.stoma_uid=uid;c.stoma=String(s&&s.slot||'');return true;}return false;};
      const mine=list.filter(c=>lower(c.text)===lower(text)&&(ownerOf(c,w.stomas)===uid||loose(c))).sort((x,y)=>loose(x)-loose(y));
      const open=mine.find(c=>c.status!=='resolved');
      if(open){
        const was=copy(open);
        if((w.stomas||[]).length<2||!tie(open)){say('same',open);return;}
        const ev=stamp('noted');(open.events=open.events||[]).push(ev);say('tied',open,ev,was);return;
      }
      const old=mine.sort((x,y)=>String(y.resolved_date||'').localeCompare(String(x.resolved_date||'')))[0],ev=stamp(old?'reopened':'noted',old&&after(old.resolved_date));
      if(old){const was=copy(old);tie(old);old.status='open';old.resolved_date='';(old.events=old.events||[]).push(ev);say('reopened',old,ev,was);return;}
      const c=Object.assign({id:String(a.id||'')||rid('c'),text,stoma:String(s&&s.slot||''),stoma_uid:uid,date:on,status:'open',resolved_date:'',note:'',source:w.source||'',by:w.by||'',events:[ev]},ev.ref?{ref:ev.ref}:{});
      list.push(c);say('added',c,ev);
    });
    (change&&change.resolve||[]).forEach(id=>{
      const c=list.find(x=>String(x.id)===String(id));if(!c)return;
      if(c.status==='resolved'){say('same',c);return;}
      const was=copy(c),ev=stamp('resolved',after(noted(c).date));c.status='resolved';c.resolved_date=ev.date;(c.events=c.events||[]).push(ev);say('resolved',c,ev,was);
    });
    (change&&change.reopen||[]).forEach(id=>{
      const c=list.find(x=>String(x.id)===String(id));if(!c)return;
      if(c.status!=='resolved'){say('same',c);return;}
      const was=copy(c),ev=stamp('reopened',after(c.resolved_date));c.status='open';c.resolved_date='';(c.events=c.events||[]).push(ev);say('reopened',c,ev,was);
    });
    let left=list;
    (change&&change.remove||[]).forEach(id=>{
      const c=left.find(x=>String(x.id)===String(id));if(!c)return;
      left=left.filter(x=>x!==c);say('removed',c);
    });
    (change&&change.restore||[]).forEach(u=>{
      const c=left.find(x=>String(x.id)===String(u.id));if(!c)return;
      const last=(c.events||[]).slice(-1)[0];
      if(!last||last.id!==u.event){say('same',c);return;}
      left=u.was?left.map(x=>x===c?copy(u.was):x):left.filter(x=>x!==c);say('undone',c);
    });
    return {list:left,done,changed:done.some(x=>x.what!=='same'),event:(done.find(x=>x.event)||{}).event||''};
  }
  // "Bleeding (new); Prolapse (resolved)" — for the visit's own record and the access record.
  function sentence(done){
    const say={added:'new',reopened:'back again',resolved:'resolved',removed:'removed',undone:'taken back',same:'still open',tied:'still open'};
    return (done||[]).map(x=>x.text+' ('+say[x.what]+')').join('; ');
  }
  // The same line when a visit is corrected: what was written before stays, one line for each complication.
  function sentences(before,done){
    const now=(done||[]).map(x=>lower(x.text));
    return String(before||'').split(/;\s*/).filter(t=>/\)\s*$/.test(t)&&!now.includes(lower(t.replace(/\s*\([^()]*\)\s*$/,'')))).concat(sentence(done)).filter(Boolean).join('; ');
  }

  /* ---------- where it came from ---------- */
  const SOURCES=[[/^encounter/i,'Encounter','enc'],[/^(follow-?up visit|appointment|visit|seen)/i,'Follow-up visit','visit'],[/^(communication|correspondence)/i,'Communication','comm'],[/^comm?care/i,'CommCare','cc']];
  function source(name){
    const n=String(name||'').trim(),hit=SOURCES.find(x=>x[0].test(n));
    return hit?{label:hit[1],cls:hit[2]}:{label:'Patient record',cls:'rec'};
  }
  // When it was last noted (or came back), and where; the entry's own fields for older records.
  function noted(c){
    const e=(c.events||[]).filter(x=>x.trend==='reopened'&&x.date).slice(-1)[0];
    return e?{date:e.date,by:e.by||c.by||'',source:e.source||c.source||'',ref:e.ref||null}:{date:c.date||'',by:c.by||'',source:c.source||'',ref:c.ref||null};
  }

  /* ---------- the answers in one text, before they are saved ---------- */
  const blank=()=>({yes:[],no:[],resolved:[]});
  function answers(a){
    const x=a||{};
    return {yes:(x.yes||[]).map(y=>({text:String(y.text||''),uid:String(y.uid||'')})),no:(x.no||[]).map(String),resolved:(x.resolved||[]).map(String)};
  }
  const any=a=>!!a&&!!((a.yes||[]).length||(a.resolved||[]).length);
  const change=a=>({add:(a&&a.yes)||[],resolve:(a&&a.resolved)||[]});
  // One tap, kept in the answers `a`.
  function answer(a,kind,x){
    const same=y=>lower(y.text)===lower(x.text)&&y.uid===String(x.uid||'');
    if(kind==='yes'){if(!a.yes.some(same))a.yes.push({text:x.text,uid:String(x.uid||'')});a.no=a.no.filter(n=>lower(n)!==lower(x.text));}
    else if(kind==='undo-yes')a.yes=a.yes.filter(y=>!same(y));
    else if(kind==='no'){if(!a.no.some(n=>lower(n)===lower(x.text)))a.no.push(x.text);}
    else if(kind==='change')a.no=[];
    else if(kind==='resolve'){if(!a.resolved.includes(String(x.id)))a.resolved.push(String(x.id));}
    else if(kind==='undo-resolve')a.resolved=a.resolved.filter(id=>id!==String(x.id));
    return a;
  }

  /* ---------- the lines under a text ---------- */
  const btn=(kind,label,data,cls,title)=>'<button type="button" class="cf-btn '+(cls||'')+'" data-cf="'+kind+'"'+
    Object.keys(data||{}).map(k=>' data-cf-'+k+'="'+esc(data[k])+'"').join('')+(title?' aria-label="'+esc(title)+'"':'')+'>'+esc(label)+'</button>';
  const line=(cls,text,buttons)=>'<div class="cf-line '+cls+'"><span class="cf-text">'+text+'</span><span class="cf-btns">'+buttons+'</span></div>';
  /* m: words (asked about), stomas [{uid,label}], open [{id,text,uid,date,at}] on the profile now (at: its stoma's name,
     for one the patient no longer has), a (the answers),
     mentioned (names in the text), everyOpen: show each open one, not only those the text mentions;
     later: how the answers are kept ("when you save the visit"), only: 'ask' for the questions still open and nothing else,
     where: the stoma, in a question that does not stand under that stoma's own text; inText: only what the text mentions;
     now: each answer is saved as it is tapped (a ticket), not with a form;
     an answer with `why` was ticked elsewhere on the form, so it is undone there. */
  function lines(m){
    const stomas=m.stomas||[],many=stomas.length>1,a=m.a||blank(),open=m.open||[],out=[];
    const label=uid=>{const s=stomas.find(x=>x.uid===uid);return s?s.label:'';};
    const past=c=>!!c.uid&&!!stomas.length&&!label(c.uid);
    const at=(uid,own)=>many||own||m.where?' <span class="cf-at">'+esc(label(uid)||own||'stoma not recorded')+'</span>':'';
    const has=(t,uid)=>open.some(c=>lower(c.text)===lower(t)&&(uid===undefined?!past(c):c.uid===uid))||a.yes.some(y=>lower(y.text)===lower(t)&&(uid===undefined||y.uid===uid));
    const yesButtons=(t,list,first)=>list.map(s=>btn('yes',(first||'')+s.label,{word:t,uid:s.uid},first==='Yes, '?'cf-yes':'cf-also','Yes, '+t+' is a complication of the '+s.label)).join('');
    (m.words||[]).forEach(t=>{
      if(has(t)||a.no.some(n=>lower(n)===lower(t)))return;
      const uid=stomas.length===1?stomas[0].uid:'';
      out.push(line('cf-ask','<b>'+esc(t)+'</b>'+(m.where?' <span class="cf-at">'+esc(m.where)+'</span>':'')+' — is this a complication?',
        (many?yesButtons(t,stomas,'Yes, '):btn('yes','Yes',{word:t,uid},'cf-yes','Yes, '+t+' is a complication'))+btn('no','No',{word:t},'cf-no','No, '+t+' is not a complication here')));
    });
    if(m.only==='ask')return out.join('');
    // The other stomas can have it too.
    const also=(t)=>many?yesButtons(t,stomas.filter(s=>!has(t,s.uid)),'Also '):'';
    const inText=t=>(m.words||[]).some(w=>lower(w)===lower(t));
    a.yes.filter(y=>!m.inText||inText(y.text)).forEach(y=>out.push(line('cf-new','<span class="cf-tick" aria-hidden="true">✓</span> <b>'+esc(y.text)+'</b>'+at(y.uid)+(m.now?' is now on the patient’s profile':' will show on the patient’s profile')+
      [m.later,y.why&&'('+y.why+')'].filter(Boolean).map(t=>' <span class="cf-later">'+esc(t)+'</span>').join(''),
      (inText(y.text)?also(y.text):'')+(y.why?'':btn('undo-yes','Undo',{word:y.text,uid:y.uid},'cf-undo','Undo: '+y.text+' is not a complication')))));
    open.forEach(c=>{
      const now=a.resolved.includes(String(c.id));
      if(!now&&!m.everyOpen&&!(m.mentioned||m.words||[]).some(w=>lower(w)===lower(c.text)))return;
      // Its stoma was not recorded: the text is about one of them, so the nurse can say which. Once said, the answer is enough.
      const ofOne=(many||m.where)&&!c.uid;
      if(ofOne&&!now&&a.yes.some(y=>lower(y.text)===lower(c.text)))return;
      const since=day(c.date),which=ofOne&&!now&&inText(c.text),where=which?'':at(c.uid,past(c)&&c.at);
      out.push(now
        ?line('cf-done','<span class="cf-tick" aria-hidden="true">✓</span> <b>'+esc(c.text)+'</b>'+where+' resolved'+(m.later?' <span class="cf-later">'+esc(m.later)+'</span>':''),btn('undo-resolve','Undo',{id:c.id},'cf-undo','Undo: '+c.text+' is not resolved'))
        :line('cf-on','<b>'+esc(c.text)+'</b>'+where+' is on the patient’s profile'+(since?' since '+esc(since):'')+(which?' — which stoma?':''),(which?yesButtons(c.text,stomas):inText(c.text)&&!past(c)?also(c.text):'')+btn('resolve','Resolved',{id:c.id},'cf-ok',c.text+' is resolved')));
    });
    const said=a.no.filter(n=>!has(n)&&(m.words||[]).some(w=>lower(w)===lower(n)));
    if(said.length)out.push('<div class="cf-line cf-said"><span class="cf-text">Not a complication: '+said.map(esc).join(', ')+'</span><span class="cf-btns">'+btn('change','Change',{},'cf-undo','Ask again about '+said.join(', '))+'</span></div>');
    return out.join('');
  }
  // Draws the lines in `host` and answers its buttons: m.act(kind,{text,uid,id}). Nothing to say: the place is hidden.
  function draw(host,m){
    if(!host)return '';
    const html=lines(m);
    host.classList.add('cf-lines');host.setAttribute('aria-live','polite');host._cf=m;
    if(host._cfHtml!==html){host.innerHTML=html;host._cfHtml=html;}
    host.hidden=!html;
    if(!host._cfBound){host._cfBound=true;host.addEventListener('click',tap);}
    return html;
  }
  function tap(e){
    const host=e.currentTarget,b=e.target.closest&&e.target.closest('[data-cf]');if(!b||!host._cf||b.disabled)return;
    e.preventDefault();
    const d=b.dataset,n=[...host.querySelectorAll('[data-cf]')].indexOf(b);
    host._cf.act(d.cf,{text:d.cfWord||'',uid:d.cfUid||'',id:d.cfId||''});
    // The keyboard keeps its place: the button tapped is gone, the next one takes the focus.
    if(host.isConnected&&!host.contains(root.document.activeElement)){
      const left=[...host.querySelectorAll('[data-cf]')];if(left.length)left[Math.min(Math.max(n,0),left.length-1)].focus({preventScroll:true});
    }
  }
  /* Under one text of a form that is saved later (an addendum, a correspondence), with answers of its own (`a`).
     o: host, text() what is typed, known {stomas,open} as in lines(), names() the clinic's own words, later, a. */
  function under(o){
    const q={a:answers(o.a),known:o.known||null};
    q.ask=()=>{
      if(!q.known)return;
      const t=o.text(),names=o.names?o.names():[];
      draw(o.host,{words:words(t,names),mentioned:mentioned(t,names),stomas:q.known.stomas,open:q.known.open,a:q.a,later:o.later,act:(kind,x)=>{answer(q.a,kind,x);q.ask();}});
    };
    q.soon=()=>soon(o.host,q.ask);
    return q;
  }
  // While typing, the lines follow a moment after the last letter.
  function soon(host,go,ms){
    if(!host)return;clearTimeout(host._cfTimer);
    host._cfTimer=setTimeout(()=>{if(host.isConnected)go();},ms==null?450:ms);
  }

  /* ---------- the list on the patient's profile ---------- */
  /* o: entries, stomaOf(entry) → its name or '', edit (buttons shown), busy (id being saved), said (a line above; bad: it
     tells what went wrong), oldOpen (the resolved ones are unfolded). */
  function profile(o){
    const all=o.entries||[],open=all.filter(c=>c.status!=='resolved'),old=all.filter(c=>c.status==='resolved');
    const by=(f)=>(a,b)=>String(f(b)||'').localeCompare(String(f(a)||''));
    open.sort(by(c=>noted(c).date));old.sort(by(c=>c.resolved_date));
    const row=c=>{
      const n=noted(c),src=source(n.source),st=o.stomaOf?o.stomaOf(c):'',gone=c.status==='resolved',off=o.busy===c.id?' cf-busy':'';
      const when=gone?'Resolved'+(day(c.resolved_date)?' '+day(c.resolved_date):''):(day(n.date)?'Since '+day(n.date):'');
      return '<li class="cf-item'+(gone?' cf-gone':'')+off+'" data-cf-item="'+esc(c.id)+'"><div class="cf-what"><b>'+esc(c.text)+'</b>'+(st?' <span class="cf-at">'+esc(st)+'</span>':'')+
        '<div class="cf-from"><span class="cf-src cf-src-'+src.cls+'">'+esc(src.label)+'</span>'+(when?'<span>'+esc(when)+'</span>':'')+(n.by&&!gone?'<span>'+esc(person(n.by))+'</span>':'')+'</div></div>'+
        (o.edit?'<div class="cf-btns">'+(gone?btn('reopen','Not resolved',{id:c.id},'cf-undo',c.text+' is not resolved'):btn('resolve','Resolved',{id:c.id},'cf-ok',c.text+' is resolved'))+
          btn('remove','Remove',{id:c.id},'cf-rm','Remove '+c.text+' from the patient’s profile')+'</div>':'')+'</li>';
    };
    return '<div class="cf-profile">'+(o.said?'<p class="cf-said-line'+(o.bad?' cf-bad':'')+'" role="'+(o.bad?'alert':'status')+'">'+esc(o.said)+'</p>':'')+
      (open.length?'<ul class="cf-list">'+open.map(row).join('')+'</ul>':'<p class="cf-none">No complications now.</p>')+
      (old.length?'<details class="cf-old"'+(o.oldOpen?' open':'')+'><summary>Resolved ('+old.length+')</summary><ul class="cf-list">'+old.map(row).join('')+'</ul></details>':'')+'</div>';
  }
  /* The list in its place. While one tap is being saved the others wait, so two quick ones cannot undo each other;
     a nurse on the keyboard then stands on the line that says what happened. */
  function put(host,o){
    const here=host._cfHere||host.contains(root.document.activeElement);
    host.innerHTML=profile(o);host._cfHere=here&&!!o.busy;
    if(o.busy)host.querySelectorAll('button').forEach(b=>{b.disabled=true;});
    const said=here&&host.querySelector('.cf-said-line');
    if(said){said.tabIndex=-1;said.focus({preventScroll:true});}
  }
  // Asked before an entry is taken away, and what the profile says after a change.
  const removeAsk=c=>'Remove '+c.text+' from the patient’s profile?'+(c.status==='resolved'?'':' If it was there and has healed, press Resolved instead: it then stays in the history.');
  const told=(kind,c)=>c.text+({resolve:' is resolved.',reopen:' is back on the list.',remove:' is removed.'}[kind]||'');
  // A sign-in email reads as a name: "test.nurse@…" → "Test Nurse".
  function person(by){
    const v=String(by||'').trim();if(!v.includes('@'))return v;
    return v.split('@')[0].replace(/\d+$/,'').split(/[._-]+/).filter(Boolean).map(w=>w[0].toUpperCase()+w.slice(1)).join(' ');
  }

  /* ---------- read – change – save, outside index.html ---------- */
  /* The list is read again first, so what a colleague saved meanwhile is kept; the answer of the database is checked.
     who as in apply(), plus email. → {list,done} or {error}. */
  async function store(SB,patientId,ch,who){
    const id=String(patientId||'');
    try{
      const {data:p,error}=await SB.from('patients').select('id,first_name,surname,complications').eq('id',id).maybeSingle();
      if(error)throw error;
      if(!p)return {error:{message:'This patient is no longer in the registry.'}};
      const r=apply(parse(p.complications),ch,who);
      if(!r.changed)return {list:r.list,done:r.done};
      const {data,error:refused}=await SB.from('patients').update({complications:r.list}).eq('id',id).select('id');
      if(refused)throw refused;
      if(!Array.isArray(data)||!data.length)return {error:{message:'The database did not store it. Ask the administrator to check your access.'}};
      tell();
      try{
        await SB.from('audit_log').insert({actor:who&&who.by||'',actor_email:who&&who.email||'',entity:'patient',action:'update',entity_id:id,patient_id:id,
          patient_name:[p.first_name,p.surname].filter(Boolean).join(' '),summary:'Complications: '+sentence(r.done.filter(x=>x.what!=='same')),
          details:{fields:[{col:'complications',label:'Complications',value:sentence(r.done).slice(0,80)}]}});
      }catch(e){}
      return {list:r.list,done:r.done};
    }catch(e){return {error:{message:e&&e.message||String(e)}};}
  }
  // The pages of the app open beside this one read the patient again.
  function tell(){try{root.localStorage.setItem('clinic:registry-updated',String(Date.now())+':'+Math.random());}catch(e){}}

  const API={STANDARD,asks,terms,find,marked,words,mentioned,plain,parse,apply,ownerOf,loose,known,sentence,sentences,source,noted,day,blank,answers,answer,any,change,lines,draw,under,soon,profile,put,removeAsk,told,person,store};
  root.ComplicationFlow=API;
  if(typeof module!=='undefined'&&module.exports)module.exports=API;
})(typeof window==='undefined'?globalThis:window);
