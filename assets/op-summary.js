/* ───────────────────────────────────────────────────────────────────────────
   Operation summary — reads a pasted hospital operation (a Performed
   procedures title, or a Patient consultation / Procedure Report note) and

   1. arranges it into one sentence in the clinic's format:
        "Laparoscopic completion colectomy with takedown of previous colostomy,
         adhesiolysis, terminal ileal resection, repair of parastomal hernia and
         formation of an end ileostomy in the right iliac fossa due to Crohn's
         disease."
      — the main operation (Procedure/s performed, abbreviations written out),
      then what else was done (from the Procedure text, in a fixed order), then
      "due to" the Indications;
   2. finds what the operation did to stomas: a stoma formed (its type and
      site), a stoma closed / taken down, or a stoma refashioned.

   Fixed rules inside the app only — no AI and no outside service. The text
   never leaves the page.
   ─────────────────────────────────────────────────────────────────────────── */
(function(global){
  'use strict';

  // Common typing slips in hospital notes, fixed before reading.
  const FIX=[
    [/\bpa(?:a|ar|ra|r)?s?tom(?:a|ia)?l\b/gi,'parastomal'],[/\bparastoma hernia/gi,'parastomal hernia'],
    [/\bil+e?o?st?m(y|ies)\b/gi,'ileostom$1'],[/\bil+eostom/gi,'ileostom'],[/\bcol+o?st?m(y|ies)\b/gi,'colostom$1'],
    [/\bcrohn'?s\b/gi,"Crohn's"],[/\bhartmann'?s?\b/gi,"Hartmann's"],[/\bhirschsprung'?s?\b/gi,"Hirschsprung's"],
    [/\bmucus fistula/gi,'mucous fistula'],[/\blapar[ae]tom/gi,'laparotom'],[/\badhesionolysis/gi,'adhesiolysis']
  ];
  const fix=s=>FIX.reduce((t,[re,to])=>t.replace(re,to),String(s||''));

  // "§ Label\nvalue" sections of a saved / organised consultation note.
  function sections(result){
    const s=String(result||'');
    if(!/^§ /m.test(s))return s.trim()?[{label:'Note',value:s.trim()}]:[];
    return s.split(/^§ /m).filter(x=>x.trim()).map(part=>{const nl=part.indexOf('\n');
      return nl<0?{label:part.trim(),value:''}:{label:part.slice(0,nl).trim(),value:part.slice(nl+1).trim()};});
  }
  const sec=(secs,...names)=>{for(const n of names){const x=secs.find(s=>s.label.toLowerCase()===n||s.label.toLowerCase().startsWith(n));if(x&&x.value)return x.value;}return '';};

  // Lines → sentences. A line without a full stop that the next line carries
  // on in lower case is one wrapped sentence.
  function sentencesOf(text){
    const lines=String(text||'').split(/\n+/).map(l=>l.trim()).filter(Boolean);
    const joined=[];
    lines.forEach(l=>{const prev=joined[joined.length-1];
      if(prev!=null&&!/[.;:!?]$/.test(prev)&&/^[a-z(]/.test(l))joined[joined.length-1]=prev+' '+l;else joined.push(l);});
    return joined.join('\n').split(/(?<=[.;!?])\s+|\n+/).map(s=>s.trim()).filter(Boolean);
  }

  /* ---------- the stoma: formed, closed, refashioned ---------- */
  const STOMA='(ileostomy|colostomy|urostomy|jejunostomy|caecostomy|ileal conduit|mucous fistula|stoma)';
  const QUAL='(end|loop|double[- ]barrel(?:led)?|divided|split|defunctioning|diverting|temporary|transverse|terminal|spouted)';
  const FORMED_A=new RegExp('\\b(?:(?:'+QUAL+')\\s+)?(?:(?:'+QUAL+')\\s+)?'+STOMA+'\\s+(?:was\\s+|were\\s+|then\\s+|is\\s+|subsequently\\s+)*(?:fashioned|formed|created|matured|brought (?:out|up)|constructed|raised|exteriori[sz]ed|performed)\\b','i');
  const FORMED_B=new RegExp('\\b(?:fashion(?:ed|ing)?|formation|creation|construction|raising|exteriori[sz]ation|maturation)\\s+(?:of\\s+)?(?:an?\\s+|the\\s+|new\\s+)*(?:(?:'+QUAL+')\\s+)?(?:(?:'+QUAL+')\\s+)?'+STOMA,'i');
  const NOT_NEW=/\b(?:previous|old|existing|former|pre-?existing|original)\s+(?:(?:end|loop)\s+)?(?:stoma|ileostomy|colostomy|urostomy)\b/i;
  const CLOSED=[
    /\b(?:takedown|take[- ]down|taking down|reversal|closure|excision|dismantl\w*)\s+of\s+(?:the\s+)?(?:previous\s+|old\s+|existing\s+|former\s+|defunctioning\s+)?(?:(?:end|loop|double[- ]barrel(?:led)?)\s+)?(colostomy|ileostomy|urostomy|stoma|Hartmann's)(?!\s+site)/i,
    /\b(colostomy|ileostomy|urostomy|stoma)\s+(?:was\s+|were\s+)?(?:taken down|reversed|closed|excised|dismantled|mobili[sz]ed and (?:excised|resected|closed|taken down|divided))/i,
    /\b(?:incision|dissection)\s+(?:was\s+)?(?:made\s+)?(?:around|round|circumferentially around|encircling)\s+(?:the\s+)?(?:previous\s+|existing\s+|old\s+)?(colostomy|ileostomy|urostomy|stoma)/i,
    /\bclosure\s+of\s+(?:the\s+)?(?:fascia|fascial defect|defect|abdominal wall|wound|skin|trephine)?\s*(?:of|at)\s+(?:the\s+)?(?:previous|old|former|original)\s+(colostomy|ileostomy|stoma)\s+site/i,
    /\b(?:previous|old|former)\s+(colostomy|ileostomy|stoma)\s+site\s+(?:was\s+)?closed/i,
    /\brestor\w*\s+(?:of\s+)?(?:intestinal\s+|bowel\s+|gastrointestinal\s+)?(continuity)/i
  ];
  const REFASHION=/\b(?:re-?fashion\w*|re-?siting\s+of\s+(?:the\s+)?(stoma|colostomy|ileostomy|urostomy)|(stoma|colostomy|ileostomy|urostomy)\s+(?:revision|re-?siting|re-?fashion\w*)|revision\s+of\s+(?:the\s+)?(stoma|colostomy|ileostomy|urostomy))/i;
  // The site written after "fashioned … in", "at", "on".
  const SITES=[
    [/\b(?:RIF|right iliac fossa)\b/i,'RIF','the right iliac fossa'],[/\b(?:LIF|left iliac fossa)\b/i,'LIF','the left iliac fossa'],
    [/\b(?:RUQ|right upper quadrant)\b/i,'RUQ','the right upper quadrant'],[/\b(?:LUQ|left upper quadrant)\b/i,'LUQ','the left upper quadrant'],
    [/\bright flank\b/i,'Right flank','the right flank'],[/\bleft flank\b/i,'Left flank','the left flank'],
    [/\bepigastri(?:um|c region)\b/i,'Epigastrium','the epigastrium'],[/\bumbilic\w*\b/i,'Umbilicus','the umbilicus'],
    [/\b(?:upper\s+)?midline\b/i,'Midline','the midline']
  ];
  function siteAfter(s,from){
    const tail=s.slice(from,from+80);
    const m=tail.match(/^[^.;]*?\b(?:in|at|on|through|via)\s+(?:the\s+)?([A-Za-z ]{2,30})/i);
    if(!m)return null;
    for(const [re,code,words] of SITES)if(re.test(m[1]))return {code,words};
    return null;
  }
  const kindOf=w=>{w=String(w||'').toLowerCase();
    if(/ileostom/.test(w))return 'ileostomy';if(/colostom|hartmann/.test(w))return 'colostomy';
    if(/urostom|conduit/.test(w))return 'urostomy';if(/jejunostom/.test(w))return 'jejunostomy';
    if(/caecostom/.test(w))return 'caecostomy';if(/fistula/.test(w))return 'mucous fistula';return 'stoma';};
  // The app's own stoma type names (STOMA_TYPE_OPTIONS).
  function typeName(kind,qual,all){
    qual=String(qual||'').toLowerCase();
    const loop=/loop|defunction|diverting|temporary/.test(qual),dbl=/double|divided|split/.test(qual),end=/end|terminal/.test(qual);
    if(kind==='urostomy')return 'Urostomy';if(kind==='jejunostomy')return 'Jejunostomy';if(kind==='caecostomy')return 'Caecostomy';
    if(kind==='mucous fistula')return 'Mucus Fistula';
    if(kind==='ileostomy'){
      if(dbl)return 'Double-Barrel Ileostomy';if(loop)return 'Loop Ileostomy';if(end)return 'End Ileostomy';
      if(/\bloop ileostom|defunctioning ileostom|diverting ileostom/i.test(all))return 'Loop Ileostomy';
      if(/\bend ileostom|(?:completion|total|sub-?total|pan-?procto)\w*\s*colectom|proctocolectom|terminal ileum\s+(?:was\s+)?(?:resected|divided|transected)/i.test(all))return 'End Ileostomy';
      return '';
    }
    if(kind==='colostomy'){
      if(/transverse/.test(qual))return 'Transverse Colostomy';if(dbl)return 'Double-Barrel Colostomy';if(loop)return 'Loop Colostomy';if(end)return 'End Colostomy';
      if(/\bloop colostom|defunctioning colostom/i.test(all))return 'Loop Colostomy';
      if(/\bend colostom|Hartmann's|abdomino-?perineal|\bAPE?R\b/i.test(all))return 'End Colostomy';
      return '';
    }
    return '';
  }
  // A title that names a stoma (the Performed procedures list): read it
  // whole — "Formation of loop ileostomy", "Hartmann's procedure", "Reversal
  // of Hartmann's", "Closure of loop ileostomy", "Refashioning of colostomy".
  function titleEvents(t){
    const out={formed:[],closed:[],refashioned:null};
    // An abdominoperineal resection always leaves an end colostomy.
    if(/abdomino-?perineal|\bAPE?R\b/i.test(t)&&!/stom/i.test(t)){out.formed.push({kind:'colostomy',type:'End Colostomy',site:null});return out;}
    if(!/stom|Hartmann's|ileal conduit|mucous fistula|refashion/i.test(t))return out;
    if(/\b(?:via|through|per|into|around)\s+(?:the\s+|his\s+|her\s+)?(?:stoma|colostomy|ileostomy|urostomy)\b|parastomal/i.test(t)&&!/formation|fashion|reversal|closure|refashion/i.test(t))return out;
    const rf=t.match(REFASHION);if(rf){out.refashioned={kind:kindOf(rf[1]||rf[2]||rf[3]||t)};return out;}
    const cl=t.match(/\b(?:revers\w*|closure|clos(?:e|ed|ing)|take ?down|takedown)\s+(?:of\s+)?(?:(?:the|a|an|his|her|defunctioning|loop|end|double[- ]barrel(?:led)?|temporary)\s+)*(stoma|ileostom\w*|colostom\w*|Hartmann's|urostom\w*|jejunostom\w*)|\b(stoma|ileostom\w*|colostom\w*|Hartmann's)\s+(?:reversal|closure|take ?down)|restoration of (?:intestinal |bowel )?continuity/i);
    if(cl){out.closed.push({kind:kindOf(cl[1]||cl[2]||'stoma')});
      // "Closure of loop ileostomy and formation of end colostomy"
      t=t.replace(cl[0],' ');}
    if(NOT_NEW.test(t)||/\bin situ\b|\bleft\b.{0,10}\b(?:stoma|ostomy)|(?:stoma|ostomy)\s+(?:left|kept|retained|preserved|unchanged)\b/i.test(t))return out;
    const re=new RegExp('(?:(?:'+QUAL+')\\s+)?(?:(?:'+QUAL+')\\s+)?(ileostom\\w*|colostom\\w*|urostom\\w*|jejunostom\\w*|caecostom\\w*|ileal conduit|mucous fistula|Hartmann\'s)','gi');
    let m;while((m=re.exec(t))){
      const kind=kindOf(m[3]);if(out.formed.some(f=>f.kind===kind))continue;
      out.formed.push({kind,type:typeName(kind,[m[1],m[2]].filter(Boolean).join(' '),t),site:siteAfter(t,m.index+m[0].length)});
    }
    return out;
  }
  // The Procedure text of an operation note: only what it says was done.
  function textEvents(sents,all){
    const out={formed:[],closed:[],refashioned:null};
    for(const s of sents){
      const rf=s.match(REFASHION);
      if(rf&&!/\bnot\b|\bno\b/i.test(s)){out.refashioned={kind:kindOf(rf[1]||rf[2]||rf[3]||s)};continue;}
      for(const re of CLOSED){const m=s.match(re);if(m){out.closed.push({kind:m[1]==='continuity'?'stoma':kindOf(m[1])});break;}}
      for(const re of [FORMED_A,FORMED_B]){
        const g=new RegExp(re.source,'gi');let m;
        while((m=g.exec(s))){
          const before=s.slice(Math.max(0,m.index-30),m.index+m[0].length);
          if(NOT_NEW.test(before))continue;
          const kind=kindOf(m[3]),site=siteAfter(s,m.index+m[0].length);
          out.formed.push({kind,type:typeName(kind,[m[1],m[2]].filter(Boolean).join(' '),all),site});
          // "End ileostomy and mucous fistula fashioned …": the first one too.
          if(re===FORMED_A){
            const pre=s.slice(0,m.index).match(new RegExp('(?:(?:'+QUAL+')\\s+)?(?:(?:'+QUAL+')\\s+)?'+STOMA+'\\s*(?:,|and|&|\\+)\\s*(?:an?\\s+)?$','i'));
            if(pre&&!NOT_NEW.test(pre[0])){const k2=kindOf(pre[3]);out.formed.unshift({kind:k2,type:typeName(k2,[pre[1],pre[2]].filter(Boolean).join(' '),all),site});}
          }
        }
      }
    }
    return out;
  }
  function tidyEvents(ev){
    // One per kind; a plain "stoma" only when nothing more exact was found.
    const formed=[];ev.formed.forEach(f=>{const had=formed.find(x=>x.kind===f.kind);
      if(had){if(!had.type&&f.type)had.type=f.type;if(!had.site&&f.site)had.site=f.site;}else formed.push(Object.assign({},f));});
    const fm=formed.filter(f=>f.kind!=='stoma'||formed.length===1);
    const closed=[];ev.closed.forEach(c=>{if(!closed.some(x=>x.kind===c.kind))closed.push(c);});
    const cl=closed.filter(c=>c.kind!=='stoma'||closed.length===1);
    if(ev.refashioned)return {formed:[],closed:[],refashioned:ev.refashioned};
    return {formed:fm,closed:cl,refashioned:null};
  }

  /* ---------- the sentence ---------- */
  const ABBR=[
    [/\bEx[- ]?lap(?:arotomy)?\b/gi,'exploratory laparotomy'],[/\blap(?:aroscopic)?[- ]assisted\b/gi,'laparoscopic-assisted'],
    [/\blap\.?(?=\s+[a-z])/gi,'laparoscopic'],[/\bEUA\b/g,'examination under anaesthesia'],[/\bAPE?R\b/g,'abdominoperineal resection'],
    [/\bLAR\b/g,'low anterior resection'],[/\bAR\b/g,'anterior resection'],[/\bTME\b/g,'total mesorectal excision'],
    [/\bSBR\b/g,'small bowel resection'],[/\bPPC\b/g,'panproctocolectomy'],[/\bSTC\b/g,'subtotal colectomy'],
    [/\bTAMIS\b/g,'transanal minimally invasive surgery'],[/\bTEMS?\b/g,'transanal endoscopic microsurgery'],
    [/\bRHC\b/g,'right hemicolectomy'],[/\b(in|at|on)\s+(?:the\s+)?RIF\b/g,'$1 the right iliac fossa'],[/\b(in|at|on)\s+(?:the\s+)?LIF\b/g,'$1 the left iliac fossa'],[/\bSB\b/g,'small bowel'],[/\bLHC\b/g,'left hemicolectomy'],[/\bw\/?\s/gi,'with '],[/\s*&\s*/g,' and '],[/\s*\+\s*/g,' and ']
  ];
  const DX=[
    [/\bUC\b/g,'ulcerative colitis'],[/\bIBD\b/g,'inflammatory bowel disease'],[/\bSBO\b/g,'small bowel obstruction'],
    [/\bLBO\b/g,'large bowel obstruction'],[/\bFAP\b/g,'familial adenomatous polyposis'],[/\bCa\.?\s+(?:of\s+)?(?:the\s+)?([a-z]+)/g,'carcinoma of the $1'],
    [/\bCRC\b/g,'colorectal cancer'],[/\bAL\b/g,'anastomotic leak']
  ];
  const PROPER=/^(?:Crohn's|Hartmann's|Hirschsprung's|Lynch|Behçet|Paget|[A-Z]{2,})\b/;
  function sentenceCase(s){
    s=String(s||'').replace(/\s+/g,' ').trim();
    if(!s)return '';
    if(s===s.toUpperCase()&&/[A-Z]{3}/.test(s)&&/\s/.test(s))s=fix(s.toLowerCase());
    return s;
  }
  const lowerFirst=s=>PROPER.test(s)?s:s.charAt(0).toLowerCase()+s.slice(1);
  const upperFirst=s=>s.charAt(0).toUpperCase()+s.slice(1);
  function mainOf(title){
    let t=String(title||'').replace(/\s+/g,' ').trim().replace(/[.\s]+$/,'');
    if(!t||/^(?:procedure report|operation|surgery|general surgery|theatre)$/i.test(t))return '';
    const caps=t===t.toUpperCase()&&/[A-Z]{4}/.test(t);
    ABBR.forEach(([re,to])=>{t=t.replace(re,to);});
    t=fix(caps?t.toLowerCase():t);
    t=t.replace(/\s*\/\s*/g,' and ').replace(/\s{2,}/g,' ').trim();
    return upperFirst(t);
  }
  function indicationOf(text){
    let t=fix(String(text||'')).split(/\n+/).map(x=>x.trim().replace(/[.;,]+$/,'')).filter(Boolean).join('; ');
    t=t.replace(/^(?:indications?\s*:\s*|for\s+|due\s+to\s+|secondary\s+to\s+)/i,'');
    DX.forEach(([re,to])=>{t=t.replace(re,to);});
    t=sentenceCase(t).replace(/\bdue to\b/gi,'secondary to');
    return t?lowerFirst(t):'';
  }
  const article=w=>/^(?:u[bcfhjkqrstn]|eu|one)/i.test(w)?'a':/^[aeiou]/i.test(w)?'an':'a';
  const typeWords=f=>(f.type?f.type.toLowerCase().replace('mucus fistula','mucous fistula').replace('double-barrel','double-barrelled'):f.kind==='stoma'?'stoma':f.kind);
  function listJoin(a){return a.length<2?(a[0]||''):a.slice(0,-1).join(', ')+' and '+a[a.length-1];}
  // Other parts of the operation, in the clinic's order.
  function partsOf(sents,findings,title,ev){
    const T=title.toLowerCase(),parts=[];
    const has=re=>re.test(title);
    const near=(i,re)=>re.test(sents[i])||(i+1<sents.length&&re.test(sents[i+1]));
    // 1. the stoma taken down
    ev.closed.forEach(c=>{
      const w=c.kind==='stoma'?'stoma':c.kind;
      if(has(/revers|closure|take ?down|takedown|restor/i))return;
      parts.push(ev.formed.length?'takedown of previous '+w:(c.kind==='stoma'?'reversal of the stoma':'reversal of the '+w));
    });
    // 2. adhesiolysis
    if(!has(/adhesiolys/i)&&sents.some((s,i)=>/adhesiolys/i.test(s)||(/adhes|adherent/i.test(s)&&near(i,/releas|divid|freed|lys|dissect|taken down|mobili/i))))parts.push('adhesiolysis');
    // 3. resections
    const res=[
      [/\bterminal ileum\b[^.]{0,40}?\b(?:was\s+)?(?:resected|excised)|resection of (?:the )?terminal ileum|terminal ileal resection/i,'terminal ileal resection',/terminal ile/i],
      [/\bsmall bowel\b[^.]{0,30}?\b(?:was\s+)?resected|small bowel resection|resection of (?:the )?(?:segment of )?small bowel/i,'small bowel resection',/small bowel resection|SBR/i],
      [/\banastomosis\b[^.]{0,30}?\b(?:was\s+)?resected|resection of (?:the )?(?:previous )?anastomosis/i,'resection of the anastomosis',/anastomosis/i],
      [/\bappendic(?:ectomy|es)\b|appendix (?:was )?(?:removed|excised)/i,'appendicectomy',/appendic/i]
    ];
    res.forEach(([re,words,inTitle])=>{if(!inTitle.test(title)&&sents.some(s=>re.test(s)))parts.push(words);});
    if(!/colectom/i.test(T)){const m=sents.join(' ').match(/\b(extended right|right|left|transverse|sigmoid|sub-?total|total|completion)\s+(hemi)?colectomy/i);if(m)parts.push(m[0].toLowerCase());}
    // 4. hernia repair
    if(!has(/herni/i)){
      const all=sents.concat(String(findings||'').split(/\n+/));
      const kindRe=/\b(parastomal|incisional|umbilical|para-?umbilical|inguinal|ventral|port[- ]site|epigastric|femoral|spigelian)\s+hernia/i;
      let kind=null,mesh=false,repaired=false;
      sents.forEach((s,i)=>{if(/herni/i.test(s)){const k=s.match(kindRe);if(k&&!kind)kind=k[1].toLowerCase();
        if(near(i,/repair|reduc|mesh|sac\s+(?:was\s+)?excised|defect\s+(?:was\s+)?closed|freed/i))repaired=true;if(near(i,/mesh/i))mesh=true;}});
      if(!kind){const k=all.join(' ').match(kindRe);if(k)kind=k[1].toLowerCase();}
      // Taking a stoma down deals with its parastomal hernia.
      if(kind==='parastomal'&&ev.closed.length&&all.some(s=>/parastomal hernia/i.test(s)))repaired=true;
      if(repaired&&kind)parts.push((mesh?'mesh repair of ':'repair of ')+(kind==='para-umbilical'?'paraumbilical':kind)+' hernia');
    }
    // 5. washout
    if(!has(/wash ?out|lavage/i)&&sents.some(s=>/\bwash[- ]?out\b|\blavage\b|\bwashed out\b/i.test(s)))parts.push('peritoneal washout');
    // 6. the new stoma(s), last
    const newOnes=ev.formed.filter(f=>!new RegExp(f.kind==='colostomy'?"colostom|Hartmann's":f.kind==='stoma'?'stoma':f.kind.split(' ')[0].slice(0,6),'i').test(title));
    const bySite=[];newOnes.forEach(f=>{const k=f.site?f.site.words:'';let g=bySite.find(x=>x.k===k);if(!g)bySite.push(g={k,items:[]});g.items.push(f);});
    bySite.forEach(g=>parts.push('formation of '+listJoin(g.items.map(f=>{const w=typeWords(f);return article(w)+' '+w;}))+(g.k?' in '+g.k:'')));
    return parts;
  }

  /* analyse({title, result, category}) →
       {sentence, main, parts, indication, formed:[{kind,type,site:{code,words}}], closed:[{kind}], refashioned:{kind}|null} */
  function analyse(e){
    e=e||{};
    const title=fix(e.title||'');
    const secs=e.category==='consult'||/^§ /m.test(String(e.result||''))?sections(e.result):[];
    const procText=fix(sec(secs,'procedure','operative procedure','operation details'));
    const findings=fix(sec(secs,'operation findings','findings','operative findings'));
    const indic=sec(secs,'indications','indication','diagnosis');
    const sents=sentencesOf(procText);
    const all=[title,procText].join('\n');
    const tEv=titleEvents(title),xEv=textEvents(sents,all);
    const ev=tidyEvents({formed:tEv.formed.concat(xEv.formed),closed:tEv.closed.concat(xEv.closed),refashioned:tEv.refashioned||xEv.refashioned});
    const main=mainOf(e.title||'');
    const parts=partsOf(sents,findings,title,ev);
    const indication=indicationOf(indic);
    let sentence=main?(main+(parts.length?' with '+listJoin(parts):'')):upperFirst(listJoin(parts));
    if(sentence&&indication)sentence+=' due to '+indication;
    if(sentence)sentence=sentence.replace(/\s{2,}/g,' ').replace(/[.\s]+$/,'')+'.';
    return {sentence,main,parts,indication,formed:ev.formed,closed:ev.closed,refashioned:ev.refashioned,stoma:!!(ev.formed.length||ev.closed.length||ev.refashioned)};
  }
  global.OpSummary={analyse,_fix:fix,_sentences:sentencesOf};
})(typeof window!=='undefined'?window:globalThis);
