/* Proofread — an OFFLINE spelling / grammar / wording helper for the clinical
   review ("Seen" appointment) free-text editor.

   It runs entirely in the browser: NO patient text is ever sent to any external
   service (on purpose — clinical notes stay in this app). It suggests fixes and
   rephrasings but never changes meaning, and it never edits the note on its own —
   the nurse applies each suggestion (or "Apply all" for the safe mechanical ones).

   It has two layers: the quick rules below (stoma words, spacing, capitals,
   clarity tips) and a full British-English spelling & grammar engine (Harper,
   assets/vendor/harper) that runs in a Web Worker — see "Full offline engine".

   window.Proofread.check(text)  -> rules only, instantly: [{start,end,original,suggestion,message,type}]
   window.Proofread.lint(text)   -> Promise of rules + engine issues
   window.Proofread.live(editor,{button}) -> live underlines, right-click fixes, issue count on the button
   window.Proofread.open(editor) -> opens the review panel over the given editor. */
(function(){
  'use strict';

  // ---- Common + clinical misspellings (lower-case key -> correction) ----------
  const MISSPELL={
    recieve:'receive',recieved:'received',seperate:'separate',seperated:'separated',
    definately:'definitely',occured:'occurred',occuring:'occurring',occurence:'occurrence',
    neccessary:'necessary',necessay:'necessary',accomodate:'accommodate',accomodated:'accommodated',
    untill:'until',wich:'which',teh:'the',adn:'and',thier:'their',becuase:'because',
    becasue:'because',alot:'a lot',alpha:'alpha',noticable:'noticeable',
    tolerate:'tolerate',tolarated:'tolerated',reccomend:'recommend',reccommend:'recommend',
    recomend:'recommend',recomended:'recommended',enviroment:'environment',
    goverment:'government',publically:'publicly',refered:'referred',refering:'referring',
    begining:'beginning',beleive:'believe',acheived:'achieved',truely:'truly',
    arguement:'argument',calender:'calendar',concious:'conscious',embarass:'embarrass',
    foriegn:'foreign',gaurd:'guard',harrass:'harass',independant:'independent',
    occassion:'occasion',persistant:'persistent',priviledge:'privilege',
    recepit:'receipt',rythm:'rhythm',succesful:'successful',sucessful:'successful',
    tommorow:'tomorrow',wierd:'weird',writting:'writing',youre:"you're",
    // clinical / stoma-specific
    abdomin:'abdomen',abdominel:'abdominal',abdomenal:'abdominal',
    colostmy:'colostomy',colosotomy:'colostomy',colostmoy:'colostomy',
    ileostmy:'ileostomy',illeostomy:'ileostomy',ileostomoy:'ileostomy',
    urostmy:'urostomy',urostomoy:'urostomy',
    peristomial:'peristomal',peristonal:'peristomal',peristomel:'peristomal',
    paristomal:'parastomal',parastomial:'parastomal',
    dehiscense:'dehiscence',dehisence:'dehiscence',
    erythma:'erythema',erythyma:'erythema',
    granruloma:'granuloma',granuoma:'granuloma',
    excoriaton:'excoriation',excoriaion:'excoriation',excoriatation:'excoriation',
    prolaps:'prolapse',prolpase:'prolapse',
    mucocutanous:'mucocutaneous',mucocutaneus:'mucocutaneous',
    flang:'flange',flanage:'flange',
    effluant:'effluent',
    applaince:'appliance',applience:'appliance',appliace:'appliance',
    accesory:'accessory',accesories:'accessories',accessary:'accessory',
    nures:'nurse',nurseing:'nursing',
    pateint:'patient',patinet:'patient',patien:'patient',
    reveiw:'review',reivew:'review',
    assesment:'assessment',assessement:'assessment',asessment:'assessment',
    hopital:'hospital',hospitel:'hospital',
    dischage:'discharge',discharing:'discharging',dicharge:'discharge',
    henia:'hernia',herina:'hernia',
    bleedin:'bleeding',bleding:'bleeding',
    leakege:'leakage',leackage:'leakage',leakadge:'leakage',
    healthly:'healthy',heathy:'healthy',
    suronding:'surrounding',surounding:'surrounding',sorrounding:'surrounding',
    swellign:'swelling',sweling:'swelling',
    convexed:'convex',
    retracton:'retraction',retracion:'retraction',
    stenosys:'stenosis',stensosis:'stenosis',
    mantained:'maintained',maintaned:'maintained',
    sutured:'sutured',sutre:'suture',
    abcess:'abscess',absess:'abscess',
    diarrhoea:'diarrhoea',diarhoea:'diarrhoea',diarrohea:'diarrhoea',
    constipaton:'constipation',
    comfortabe:'comfortable',comfertable:'comfortable',
    adviced:'advised',advized:'advised',assesed:'assessed',reveiwed:'reviewed',dischared:'discharged',oclock:"o'clock"
  };

  // ---- Wordy phrases -> concise, meaning-preserving replacements --------------
  const PHRASES=[
    [/\bin order to\b/gi,'to','Simpler wording'],
    [/\bdue to the fact that\b/gi,'because','Simpler wording'],
    [/\bin the event that\b/gi,'if','Simpler wording'],
    [/\bat this (?:point|moment) in time\b/gi,'now','Simpler wording'],
    [/\bin spite of the fact that\b/gi,'although','Simpler wording'],
    [/\bwith regards? to\b/gi,'regarding','Simpler wording'],
    [/\bin close proximity to\b/gi,'near','Simpler wording'],
    [/\ba large number of\b/gi,'many','Simpler wording'],
    [/\bprior to\b/gi,'before','Simpler wording'],
    [/\bsubsequent to\b/gi,'after','Simpler wording'],
    [/\bis able to\b/gi,'can','Simpler wording'],
    [/\bwas able to\b/gi,'could','Simpler wording'],
    [/\bin the near future\b/gi,'soon','Simpler wording'],
    [/\bon a daily basis\b/gi,'daily','Simpler wording'],
    [/\buntil such time as\b/gi,'until','Simpler wording'],
    [/\bfor the purpose of\b/gi,'for','Simpler wording'],
    [/\bhas the ability to\b/gi,'can','Simpler wording'],
    [/\butilis(e|ed|ing|es)\b/gi,function(m,g){return {e:'use',ed:'used',ing:'using',es:'uses'}[g]||'use';},'Plain word'],
    [/\butiliz(e|ed|ing|es)\b/gi,function(m,g){return {e:'use',ed:'used',ing:'using',es:'uses'}[g]||'use';},'Plain word']
  ];

  const H_EXC=/^(hour|honest|honor|honour|heir)/i;      // silent-h -> vowel sound
  function vowelSound(word){
    const w=String(word||'').toLowerCase();
    if(!w)return false;
    if(/^(eu|ewe|one|uni|use|ubi|ur[aeiou])/.test(w))return false; // "a european", "a one", "a unit", "a urostomy"
    if(w[0]==='u')return false;                           // most u- words sound like "yoo"
    if(w[0]==='h')return H_EXC.test(w);
    return 'aeio'.indexOf(w[0])>=0;                       // a,e,i,o (not u, handled above)
  }
  function keepCase(src,repl){return /^[A-Z]/.test(src)?repl.charAt(0).toUpperCase()+repl.slice(1):repl;}
  // Valid consonant-only tokens that must never be flagged as non-words.
  const NOVOWEL_OK=new Set(['mmhg','nbm','tds','qds','prn','dvt','cxr','ecg','fbc','gcs','cvs','bnp','mcug','ppi','nsaid','tpn']);
  // A high-precision guess that a word is a typo / non-word (never a real word):
  // 4+ letters with no vowel at all (e.g. "dgsg"), or the same letter 3× in a row.
  // Acronyms (all caps / internal caps), words with an apostrophe, and the known
  // abbreviations above are left alone, so valid words are never flagged.
  function isLikelyNonWord(w){
    if(!w||w.length<4||w.indexOf("'")>=0)return false;
    if(/[A-Z]/.test(w.slice(1))||/^[A-Z]+$/.test(w))return false;   // AcroNyms / ALLCAPS
    const lw=w.toLowerCase();
    if(NOVOWEL_OK.has(lw))return false;
    if(!/[aeiouy]/.test(lw))return true;                           // no vowel at all
    if(/(.)\1\1/.test(lw))return true;                            // same letter 3× in a row
    return false;
  }

  function check(text){
    text=String(text||'');
    const issues=[];let m;
    // 1) spelling
    const wordRe=/[A-Za-z]+(?:'[A-Za-z]+)?/g;
    while((m=wordRe.exec(text))){
      const w=m[0],key=w.toLowerCase();
      if(Object.prototype.hasOwnProperty.call(MISSPELL,key)){
        const sug=keepCase(w,MISSPELL[key]);
        if(sug!==w)issues.push({start:m.index,end:m.index+w.length,original:w,suggestion:sug,message:'Spelling: “'+w+'” → “'+sug+'”',type:'spelling'});
      }else if(isLikelyNonWord(w)){
        // High-precision catch for obvious non-words / typing slips (e.g. "dgsg").
        // No correction is known, so it is advice only — the nurse rewords it.
        issues.push({start:m.index,end:m.index+w.length,original:w,message:'Possible misspelling — check “'+w+'”.',type:'spelling',advice:true});
      }
    }
    // 1b) "post op" / "pre operative" are written with a hyphen
    const hyp=/\b(post|pre)\s+(op|operative|operatively)\b/gi;
    while((m=hyp.exec(text))){const sug=m[1]+'-'+m[2];issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:sug,message:'Write “'+sug+'” with a hyphen',type:'spelling'});}
    // 1c) "3 o clock" -> "3 o'clock"
    const ock=/\bo\s+clock\b/gi;
    while((m=ock.exec(text))){issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:"o'clock",message:'Spelling: “'+m[0]+'” → “o\'clock”',type:'spelling'});}
    // 2) repeated word ("the the")
    const repRe=/\b([A-Za-z]{2,})(\s+)(\1)\b/gi;
    while((m=repRe.exec(text))){
      issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:m[1],message:'Repeated word “'+m[1]+'”',type:'grammar'});
    }
    // 3) extra spaces (not across line breaks)
    const dsp=/[ \t]{2,}/g;
    while((m=dsp.exec(text))){issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:' ',message:'Extra spaces',type:'mechanics'});}
    // 4) space before , ; : .
    const spb=/[ \t]+([,;:.])/g;
    while((m=spb.exec(text))){issues.push({start:m.index,end:m.index+m[0].length,original:m[0],suggestion:m[1],message:'Space before “'+m[1]+'”',type:'mechanics'});}
    // 5) missing space after , or ; (not inside numbers like 1,000)
    const msp=/([,;])(?=[A-Za-z])/g;
    while((m=msp.exec(text))){issues.push({start:m.index,end:m.index+1,original:m[1],suggestion:m[1]+' ',message:'Missing space after “'+m[1]+'”',type:'mechanics'});}
    // 6) missing space after a sentence period ("seen.The")
    const mspP=/([a-z]{2,})\.([A-Z])/g;
    while((m=mspP.exec(text))){const s=m.index+m[1].length;issues.push({start:s,end:s+2,original:'.'+m[2],suggestion:'. '+m[2],message:'Missing space after “.”',type:'mechanics'});}
    // 6b) missing space after a period before a lower-case word ("protect.the") —
    //     skip anything that looks like an email, URL or dotted name (a.b.c).
    const mspLow=/([a-z]{2,})\.([a-z])([a-z]+)/g;
    while((m=mspLow.exec(text))){
      const after=m.index+m[0].length;
      if(/[@/:]/.test(text.slice(Math.max(0,m.index-1),after+2)))continue;
      if(text[after]==='.')continue;
      const s=m.index+m[1].length;
      issues.push({start:s,end:s+2,original:'.'+m[2],suggestion:'. '+m[2].toUpperCase(),message:'Missing space after “.”',type:'mechanics'});
    }
    // 7) lower-case word starting a new sentence ("seen. the patient")
    const capRe=/\b([a-z]{3,})\.(\s+)([a-z])([a-z]{2,})/g;
    while((m=capRe.exec(text))){
      const s=m.index+m[1].length+1+m[2].length;
      issues.push({start:s,end:s+1,original:m[3],suggestion:m[3].toUpperCase(),message:'Start the sentence with a capital',type:'grammar'});
    }
    // 8) first letter of the text
    const fm=/^(\s*)([a-z])/.exec(text);
    if(fm){const s=fm[1].length;issues.push({start:s,end:s+1,original:fm[2],suggestion:fm[2].toUpperCase(),message:'Start with a capital letter',type:'grammar'});}
    // 9) a / an (skip acronyms in ALL-CAPS)
    const art=/\b(an?)\s+([A-Za-z]+)/gi;
    while((m=art.exec(text))){
      const a=m[1],w=m[2];
      if(/^[A-Z]{2,}$/.test(w))continue;                 // "a MRI" etc — leave acronyms
      const isAn=a.toLowerCase()==='an',vs=vowelSound(w);
      if(isAn&&!vs){const sug=keepCase(a,'a');issues.push({start:m.index,end:m.index+a.length,original:a,suggestion:sug,message:'“'+a+' '+w+'” → “'+sug+' '+w+'”',type:'grammar'});}
      else if(!isAn&&vs){const sug=keepCase(a,'an');issues.push({start:m.index,end:m.index+a.length,original:a,suggestion:sug,message:'“'+a+' '+w+'” → “'+sug+' '+w+'”',type:'grammar'});}
    }
    // 10) wordy phrases
    PHRASES.forEach(function(rule){
      const re=new RegExp(rule[0].source,rule[0].flags);
      while((m=re.exec(text))){
        const orig=m[0];let sug=typeof rule[1]==='function'?rule[1].apply(null,m):rule[1];
        sug=keepCase(orig,String(sug));
        if(sug.toLowerCase()!==orig.toLowerCase())issues.push({start:m.index,end:m.index+orig.length,original:orig,suggestion:sug,message:rule[2]+': “'+orig+'” → “'+sug+'”',type:'style'});
        if(re.lastIndex===m.index)re.lastIndex++;
      }
    });
    // 11) clarity — advisory notes on unclear sentences and the whole paragraph.
    clarity(text).forEach(function(i){issues.push(i);});
    // de-duplicate exact overlaps, keep earliest, sort by position
    issues.sort(function(a,b){return a.start-b.start||a.end-b.end;});
    const out=[];const seen=new Set();
    issues.forEach(function(i){const k=i.start+'|'+i.end+'|'+i.type+'|'+(i.advice?i.message:'');if(!seen.has(k)){seen.add(k);out.push(i);}});
    return out;
  }

  // ---- Clarity: sentence- and paragraph-level advice (no silent rewrite) -------
  function splitSentences(text){
    const out=[];const re=/[^.!?\n]+[.!?]*/g;let m;
    while((m=re.exec(text))){
      const raw=m[0];const lead=raw.length-raw.replace(/^\s+/,'').length;
      const start=m.index+lead;const content=raw.trim();
      if(content)out.push({text:content,start:start,end:start+content.length});
    }
    return out;
  }
  function clarity(text){
    const out=[];
    const sents=splitSentences(text);
    sents.forEach(function(se){
      const words=se.text.split(/\s+/).filter(Boolean);
      const wc=words.length;
      const commas=(se.text.match(/,/g)||[]).length;
      const conj=(se.text.match(/\b(and|but|which|because|so|then|also|however|therefore|whilst|while|although)\b/gi)||[]).length;
      if(wc>=28)
        out.push({start:se.start,end:se.end,message:'Long sentence ('+wc+' words) — consider splitting it into shorter sentences for clarity.',type:'clarity',advice:true});
      else if(commas>=4||conj>=4)
        out.push({start:se.start,end:se.end,message:'This sentence packs in many clauses — consider breaking it up.',type:'clarity',advice:true});
      const dn=se.text.match(/\bnot\s+un\w+|\bnot\s+without\b|\bnever\s+not\b|\bnot\s+never\b/i);
      if(dn){const s=se.start+se.text.toLowerCase().indexOf(dn[0].toLowerCase());out.push({start:s,end:s+dn[0].length,message:'Possible double negative — reword it as a positive statement for clarity.',type:'clarity',advice:true});}
    });
    // whole-paragraph advice
    const totalWords=(text.match(/\S+/g)||[]).length;
    const hasTerminal=/[.!?]/.test(text);
    if(totalWords>=25&&!hasTerminal){
      out.push({start:0,end:0,paragraph:true,message:'This note is one long block with no full stops — break it into short, separate sentences.',type:'clarity',advice:true});
    }else if(sents.length>=2&&totalWords>=60&&(totalWords/sents.length)>=22){
      out.push({start:0,end:0,paragraph:true,message:'The sentences are long on average ('+Math.round(totalWords/sents.length)+' words) — shorter sentences read more clearly.',type:'clarity',advice:true});
    }
    return out;
  }

  // ---- Map plain-text offsets to DOM positions in the editor ------------------
  function buildModel(root){
    let text='';const map=[];       // map[i] = {node,off} for char i, or {node:null}
    (function walk(node){
      node.childNodes.forEach(function(ch){
        if(ch.nodeType===3){
          const v=ch.nodeValue;
          for(let i=0;i<v.length;i++)map.push({node:ch,off:i});
          text+=v;
        }else if(ch.nodeType===1){
          const tag=ch.tagName.toLowerCase();
          if(tag==='br'){text+='\n';map.push({node:null});}
          else{
            if(/^(div|p|li)$/.test(tag)&&text&&!text.endsWith('\n')){text+='\n';map.push({node:null});}
            walk(ch);
          }
        }
      });
    })(root);
    return {text:text,map:map};
  }
  function applyFix(root,start,end,repl){
    const model=buildModel(root);
    if(start<0||end>model.map.length||end<=start)return false;
    for(let i=start;i<end;i++){if(!model.map[i]||!model.map[i].node)return false;}
    const s=model.map[start],e=model.map[end-1];
    try{
      const r=document.createRange();
      r.setStart(s.node,s.off);
      r.setEnd(e.node,e.off+1);
      r.deleteContents();
      if(repl)r.insertNode(document.createTextNode(repl));
      root.normalize();
      root.dispatchEvent(new Event('input',{bubbles:true}));
      return true;
    }catch(_){return false;}
  }

  // ---- Full offline spelling & grammar engine (Harper, in a Web Worker) ------
  // The rules above know only a short list of slips. The engine adds a complete
  // British-English dictionary and real grammar checks ("Their is", "she have").
  // It runs inside the browser: the 8 MB engine file is downloaded once from this
  // site and cached; NO note text is ever sent anywhere. If it cannot start (very
  // old browser, WebAssembly blocked) the rules above still work and the browser's
  // own spell-check is left on.
  const SCRIPT_SRC=(document.currentScript&&document.currentScript.src)||'';
  const ASSET_BASE=SCRIPT_SRC?new URL('./',SCRIPT_SRC).href:new URL('assets/',location.href).href;
  const ASSET_VER=(SCRIPT_SRC.match(/[?&]v=([^&#]+)/)||[])[1]||'1';
  const DICT_KEY='pf:words';                 // words this browser added ("Add to dictionary")
  function myWords(){try{const a=JSON.parse(localStorage.getItem(DICT_KEY)||'[]');return Array.isArray(a)?a.map(String):[];}catch(_){return [];}}
  const myDict=new Set(myWords().map(function(w){return w.toLowerCase();}));
  function saveMyWord(w){myDict.add(w.toLowerCase());try{const a=myWords();if(a.indexOf(w)<0){a.push(w);localStorage.setItem(DICT_KEY,JSON.stringify(a.slice(-2000)));}}catch(_){}}
  const accepted=new Set();                  // every accepted word (lower-case), for filtering
  const acceptedExact=new Set();             // as written (for capitalisation checks)
  function noteAccepted(list){(list||[]).forEach(function(w){w=String(w||'').trim();if(!w)return;accepted.add(w.toLowerCase());acceptedExact.add(w);});}
  noteAccepted(myWords());

  const Engine=(function(){
    let worker=null,readyP=null,state='idle',seq=0;
    const pending=new Map(),cache=new Map(),queued=[];
    function setState(s){state=s;try{document.dispatchEvent(new CustomEvent('proofread-engine',{detail:{state:s}}));}catch(_){}}
    // Words the app knows (complication terms, nurses, localities) — read where
    // they exist; each list is optional.
    function appWords(){
      const out=[];
      const add=function(v){String(v||'').split(/[\s\/(),.;:+&-]+/).forEach(function(w){if(/^[A-Za-zÀ-žĊċĠġĦħŻż']{2,}$/.test(w))out.push(w);});};
      try{if(typeof LOCALITIES_DEFAULT!=='undefined')LOCALITIES_DEFAULT.forEach(add);}catch(_){}
      try{if(typeof complicationTypesList!=='undefined')complicationTypesList.forEach(function(c){add(typeof c==='string'?c:(c&&c.name));});}catch(_){}
      try{if(typeof staffList!=='undefined')staffList.forEach(function(s){add(s&&s.full_name);});}catch(_){}
      return out;
    }
    async function wordList(){
      let words=[];
      try{
        const r=await fetch(new URL('spell/clinical-words.txt?v='+ASSET_VER,ASSET_BASE).href);
        if(r.ok)words=(await r.text()).split(/\r?\n/).map(function(s){return s.trim();}).filter(function(s){return s&&s.charAt(0)!=='#';});
      }catch(_){}
      return words.concat(appWords(),myWords());
    }
    function start(){
      if(readyP)return readyP;
      if(typeof Worker==='undefined'||typeof WebAssembly==='undefined'||typeof fetch==='undefined'){
        setState('unavailable');readyP=Promise.reject(new Error('unsupported'));readyP.catch(function(){});return readyP;
      }
      setState('loading');
      readyP=(async function(){
        const words=await wordList();
        noteAccepted(words);
        worker=new Worker(new URL('spell/harper-worker.js?v='+ASSET_VER,ASSET_BASE).href,{type:'module'});
        await new Promise(function(resolve,reject){
          const timer=setTimeout(function(){reject(new Error('The spelling engine took too long to start.'));},120000);
          worker.onmessage=function(e){
            const d=e.data||{};
            if(d.type==='ready'){clearTimeout(timer);resolve();return;}
            if(d.id&&pending.has(d.id)){const p=pending.get(d.id);pending.delete(d.id);if(d.type==='lints')p.resolve(d.lints||[]);else p.reject(new Error(d.message||'check failed'));return;}
            if(d.type==='error'&&!d.id){clearTimeout(timer);reject(new Error(d.message||'engine error'));}
          };
          worker.onerror=function(e){clearTimeout(timer);reject(new Error((e&&e.message)||'The spelling engine could not start.'));};
          worker.postMessage({type:'init',words:words});
        });
        if(queued.length){worker.postMessage({type:'words',words:queued.splice(0)});}
        setState('ready');
      })().catch(function(err){
        try{worker&&worker.terminate();}catch(_){}
        worker=null;setState('unavailable');
        pending.forEach(function(p){p.reject(err);});pending.clear();
        try{console.warn('Proofread: full spelling & grammar engine unavailable —',err&&err.message);}catch(_){}
        throw err;
      });
      readyP.catch(function(){});
      return readyP;
    }
    function lint(text){
      text=String(text||'');
      if(cache.has(text))return cache.get(text);
      const p=start().then(function(){
        return new Promise(function(resolve,reject){const id=++seq;pending.set(id,{resolve:resolve,reject:reject});worker.postMessage({type:'lint',id:id,text:text});});
      });
      cache.set(text,p);
      p.catch(function(){cache.delete(text);});
      if(cache.size>40)cache.delete(cache.keys().next().value);
      return p;
    }
    function addWords(list){
      list=(list||[]).map(String).filter(Boolean);if(!list.length)return;
      noteAccepted(list);cache.clear();
      if(state==='ready'&&worker)worker.postMessage({type:'words',words:list});else queued.push.apply(queued,list);
    }
    return {start:start,lint:lint,addWords:addWords,state:function(){return state;}};
  })();

  // Harper's categories → the panel's (spelling = red, grammar = orange,
  // spacing/punctuation = blue, wording = panel only).
  const KIND_TYPE={Spelling:'spelling',Typo:'spelling',Punctuation:'mechanics',Formatting:'mechanics',
    Style:'style',Readability:'style',Redundancy:'style',Enhancement:'style',Regionalism:'style'};
  function engineType(kind){return KIND_TYPE[kind]||'grammar';}
  function tidyMessage(m){return String(m||'').replace(/`([^`]*)`/g,'“$1”');}
  // Spans of e-mail addresses and links — never checked.
  function skipZones(text){const z=[];const re=/\S+@\S+|https?:\/\/\S+|www\.\S+/gi;let m;while((m=re.exec(text)))z.push([m.index,m.index+m[0].length]);return z;}
  function sentenceStart(text,i){const before=text.slice(0,i).replace(/[ \t"'“‘(\[]+$/,'');return !before||/[.!?:\n•]$/.test(before);}
  function fromEngine(text,lints){
    const zones=skipZones(text),out=[];
    (lints||[]).forEach(function(l){
      const start=l.start,end=l.end;
      if(!(end>start)||end>text.length)return;
      if(zones.some(function(z){return start<z[1]&&end>z[0];}))return;
      const original=text.slice(start,end);
      const type=engineType(l.kind);
      if(type==='spelling'){
        if(/\d/.test(original))return;                                     // 2mg, 3x
        if(/^[A-Z]{2,}$/.test(original)||/[A-Z]/.test(original.slice(1)))return;   // NBM, SenSura
        if(/^[A-Z]/.test(original)&&!sentenceStart(text,start))return;     // names / places mid-sentence
        if(accepted.has(original.toLowerCase())&&original.toLowerCase()===original)return;
        if(original.toLowerCase()==='o'&&/^\s*['’]?\s*clock/i.test(text.slice(end)))return;  // "3 o clock" — own rule below
      }else if((l.kind==='Capitalization'||l.kind==='WordChoice')&&acceptedExact.has(original.trim())){
        return;                                                             // "Mater Dei", surnames
      }
      const seen=new Set();const suggestions=[];
      (l.suggestions||[]).forEach(function(s){
        const repl=s.kind===1?'':(s.kind===2?original+s.text:s.text);
        if(repl===original||seen.has(repl))return;seen.add(repl);suggestions.push(repl);
      });
      // "advice's" / "There's" for a word with no apostrophe is rarely meant.
      if(original.indexOf("'")<0&&original.indexOf('’')<0){
        const plain=suggestions.filter(function(s){return !/['’]s$/i.test(s);});
        if(plain.length)suggestions.splice(0,suggestions.length,...plain);
      }
      out.push({start:start,end:end,original:original,suggestion:suggestions[0],suggestions:suggestions,
        message:tidyMessage(l.message),type:type,source:'engine',advice:!suggestions.length});
    });
    return out;
  }
  // Keep earlier engine results usable while the nurse types: issues before the
  // edit keep their place, issues after it move with the text, and anything in
  // the edited stretch waits for the next check (a few hundred ms later).
  function carry(deep,text){
    const a=deep.text,b=text;if(a===b)return deep.issues;
    const n=Math.min(a.length,b.length);let p=0;while(p<n&&a.charCodeAt(p)===b.charCodeAt(p))p++;
    let s=0;while(s<n-p&&a.charCodeAt(a.length-1-s)===b.charCodeAt(b.length-1-s))s++;
    const d=b.length-a.length,sufA=a.length-s,out=[];
    deep.issues.forEach(function(i){
      if(i.end<p)out.push(i);
      else if(i.start>sufA)out.push(Object.assign({},i,{start:i.start+d,end:i.end+d}));
    });
    return out;
  }
  const ignored=new Set();      // "Ignore" for this session (all editors)
  function sig(i){return i.advice&&i.type==='clarity'?(i.type+'|advice|'+i.message):(i.type+'|'+String(i.original||'').toLowerCase());}
  function overlaps(a,b){return a.start<b.end&&b.start<a.end;}
  function merge(rules,eng){
    const out=rules.map(function(r){const c=Object.assign({},r);if(!c.suggestions)c.suggestions=c.suggestion!=null?[c.suggestion]:[];return c;});
    eng.forEach(function(e){
      const k=out.findIndex(function(r){return r.type!=='clarity'&&!r.paragraph&&overlaps(r,e)&&(r.type===e.type||(r.type!=='style'&&e.type!=='style'));});
      if(k<0){out.push(e);return;}
      const r=out[k];
      if(r.advice&&!e.advice){out[k]=e;return;}                            // engine has real suggestions
      e.suggestions.forEach(function(s){if(r.suggestions.indexOf(s)<0)r.suggestions.push(s);});
    });
    out.sort(function(a,b){return a.start-b.start||a.end-b.end;});
    return out;
  }
  function issuesFor(ed,text){
    let eng=[];
    const deep=ed&&ed._pfDeep;
    if(deep)eng=carry(deep,text).filter(function(i){return text.slice(i.start,i.end)===i.original;});
    return merge(check(text),eng).filter(function(i){
      if(ignored.has(sig(i)))return false;
      if(i.type==='spelling'&&myDict.has(String(i.original||'').toLowerCase()))return false;   // "Add to dictionary"
      return true;
    });
  }
  // Run the engine on an editor's text (debounced) and repaint when it answers.
  function scheduleDeep(ed,delay){
    if(Engine.state()==='unavailable')return;
    clearTimeout(ed._pfDeepTimer);
    ed._pfDeepTimer=setTimeout(function(){runDeep(ed);},delay==null?450:delay);
  }
  function runDeep(ed){
    if(!ed.isConnected&&!(panel&&panel._editor===ed))return;
    const text=buildModel(ed).text;
    if(ed._pfDeep&&ed._pfDeep.text===text)return;
    if(ed._pfBusy===text)return;
    ed._pfBusy=text;
    Engine.lint(text).then(function(lints){
      ed._pfDeep={text:text,issues:fromEngine(text,lints)};
    }).catch(function(){}).then(function(){
      if(ed._pfBusy===text)ed._pfBusy=null;
      paint();
      if(panel&&panel.style.display!=='none'&&panel._editor===ed)render();
    });
  }

  // ---- The review panel (an overlay; the visit modal stays open beneath) ------
  const TYPE_LABEL={spelling:'Spelling',grammar:'Grammar',mechanics:'Spacing',style:'Wording',clarity:'Clarity'};
  const TYPE_COLOUR={spelling:'#b91c1c',grammar:'#9a3412',mechanics:'#1d4ed8',style:'#7c3aed',clarity:'#0f766e'};
  const SAFE=new Set(['spelling','grammar','mechanics']);  // "Apply all" leaves wording to the nurse
  let panel=null;
  function esc(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});}
  // "Apply all" takes only the sure fixes: the clinic's own word list and the
  // spacing / capital-letter rules. Dictionary suggestions are chosen one by one,
  // because a clinical word the dictionary does not know must never be swapped.
  function isSure(i){return SAFE.has(i.type)&&!i.advice&&i.source!=='engine';}

  function ensurePanel(){
    if(panel)return panel;
    panel=document.createElement('div');
    panel.className='pf-panel';
    panel.style.cssText='position:fixed;right:16px;bottom:16px;width:380px;max-width:calc(100vw - 32px);max-height:70vh;z-index:2147483000;'
      +'background:#fff;border:1px solid #cbd5e1;border-radius:14px;box-shadow:0 12px 40px rgba(15,23,42,.28);display:none;flex-direction:column;'
      +'font-family:inherit;color:#0f172a;overflow:hidden;';
    document.body.appendChild(panel);
    return panel;
  }
  function engineNote(ed,text){
    const st=Engine.state();
    if(st==='unavailable')return 'Basic check only — the full spelling &amp; grammar checker could not start on this computer.';
    if(st==='idle'||st==='loading')return '⏳ Loading the full spelling &amp; grammar checker (first time only)…';
    if(!ed._pfDeep||ed._pfDeep.text!==text)return '⏳ Checking spelling &amp; grammar…';
    return '';
  }
  function suggestionButtons(i,idx){
    return (i.suggestions||[]).slice(0,4).map(function(s,k){
      const label=s===''?'Remove':esc(s).replace(/ /g,'·');
      return '<button type="button" data-pf-apply="'+idx+'" data-pf-sug="'+k+'" style="border:none;background:#0d7377;color:#fff;font-weight:700;font-size:12px;border-radius:7px;padding:5px 10px;cursor:pointer;">'+(k===0?'Apply: ':'')+label+'</button>';
    }).join('');
  }
  function render(){
    const editor=panel._editor;if(!editor)return;
    const model=buildModel(editor);
    const issues=issuesFor(editor,model.text);
    scheduleDeep(editor,0);
    panel._issues=issues;
    const safeCount=issues.filter(isSure).length;
    const note=engineNote(editor,model.text);
    let rows='';
    if(!issues.length){
      rows='<div style="padding:22px 16px;text-align:center;color:#15803d;font-weight:700;">'+(note?'No issues found so far.':'✓ No issues found — the text reads well.')+'</div>';
    }else{
      issues.forEach(function(i,idx){
        if(i.advice){
          // Advisory note (clarity, or a possible non-word): flagged for you to
          // reword — no auto-rewrite, so the clinical meaning is never changed.
          const isClar=i.type==='clarity';
          const icon=isClar?'💡':'✎';
          const snippet=(isClar&&!i.paragraph)?'“'+esc(model.text.slice(i.start,Math.min(i.end,i.start+70)))+(i.end-i.start>70?'…':'')+'”':(!isClar&&i.original?'“'+esc(i.original)+'”':'');
          rows+='<div class="pf-row" style="padding:10px 12px;border-top:1px solid #eef2f7;background:'+(isClar?'#f0fdfa':'#fff7f7')+';">'
            +'<div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:'+(TYPE_COLOUR[i.type]||'#334155')+';margin-bottom:3px;">'+icon+' '+esc(TYPE_LABEL[i.type]||i.type)+'</div>'
            +'<div style="font-size:12.5px;line-height:1.5;color:#334155;margin-bottom:5px;">'+esc(i.message)+(snippet?'<div style="color:#64748b;font-style:italic;margin-top:3px;">'+snippet+'</div>':'')+'</div>'
            +'<div style="display:flex;gap:6px;flex-wrap:wrap;"><button type="button" data-pf-ignore="'+idx+'" style="border:1px solid #cbd5e1;background:#fff;color:#475569;font-weight:600;font-size:12px;border-radius:7px;padding:5px 12px;cursor:pointer;">Dismiss</button>'
            +(i.type==='spelling'&&i.original?'<button type="button" data-pf-addword="'+idx+'" style="border:1px solid #cbd5e1;background:#fff;color:#0f766e;font-weight:700;font-size:12px;border-radius:7px;padding:5px 12px;cursor:pointer;">Add to dictionary</button>':'')+'</div>'
          +'</div>';
          return;
        }
        const before=esc(model.text.slice(Math.max(0,i.start-24),i.start));
        const after=esc(model.text.slice(i.end,i.end+24));
        const orig=esc(i.original).replace(/ /g,'·');
        const sug=esc(i.suggestions[0]).replace(/ /g,'·');
        rows+='<div class="pf-row" style="padding:10px 12px;border-top:1px solid #eef2f7;">'
          +'<div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:'+(TYPE_COLOUR[i.type]||'#334155')+';margin-bottom:3px;">'+esc(TYPE_LABEL[i.type]||i.type)+'</div>'
          +(i.source==='engine'?'<div style="font-size:12px;color:#475569;margin-bottom:3px;">'+esc(i.message)+'</div>':'')
          +'<div style="font-size:12px;line-height:1.5;color:#334155;margin-bottom:5px;">'
            +'<span style="color:#94a3b8;">…'+before+'</span>'
            +'<span style="text-decoration:line-through;color:#b91c1c;background:#fee2e2;border-radius:3px;padding:0 2px;">'+orig+'</span>'
            +' <span style="color:#64748b;">→</span> '
            +'<span style="color:#166534;background:#dcfce7;border-radius:3px;padding:0 2px;font-weight:700;">'+(sug||'<i>remove</i>')+'</span>'
            +'<span style="color:#94a3b8;">'+after+'…</span>'
          +'</div>'
          +'<div style="display:flex;gap:6px;flex-wrap:wrap;">'
            +suggestionButtons(i,idx)
            +'<button type="button" data-pf-ignore="'+idx+'" style="border:1px solid #cbd5e1;background:#fff;color:#475569;font-weight:600;font-size:12px;border-radius:7px;padding:5px 12px;cursor:pointer;">Ignore</button>'
            +(i.type==='spelling'?'<button type="button" data-pf-addword="'+idx+'" style="border:1px solid #cbd5e1;background:#fff;color:#0f766e;font-weight:700;font-size:12px;border-radius:7px;padding:5px 12px;cursor:pointer;">Add to dictionary</button>':'')
          +'</div></div>';
      });
    }
    panel.innerHTML=
      '<div style="display:flex;align-items:center;gap:8px;padding:12px 14px;background:#0f766e;color:#fff;">'
        +'<span style="font-weight:800;font-size:14px;">✓ Proofread</span>'
        +'<span style="font-size:12px;opacity:.9;">'+(issues.length?issues.length+' suggestion'+(issues.length===1?'':'s'):'all clear')+'</span>'
        +'<button type="button" data-pf-close="1" aria-label="Close" style="margin-left:auto;border:none;background:rgba(255,255,255,.18);color:#fff;font-weight:800;font-size:15px;border-radius:7px;width:28px;height:28px;cursor:pointer;">✕</button>'
      +'</div>'
      +(note?'<div class="pf-engine-note" style="padding:7px 12px;font-size:11.5px;color:#92400e;background:#fffbeb;border-bottom:1px solid #fde68a;">'+note+'</div>':'')
      +(issues.length?'<div style="padding:8px 12px;font-size:11px;color:#64748b;border-bottom:1px solid #eef2f7;line-height:1.4;">Nothing changes until you press a fix. Tip: <b>right-click</b> an underlined word in the note for the same suggestions. 💡 <b>Clarity</b> notes are for you to reword. Runs offline; no note text leaves this app.</div>':'')
      +'<div class="pf-list" style="overflow:auto;flex:1;">'+rows+'</div>'
      +(safeCount?'<div style="padding:10px 12px;border-top:1px solid #eef2f7;background:#f8fafc;"><button type="button" data-pf-applyall="1" title="Clinic word-list corrections, spacing and capital letters only — check each dictionary suggestion yourself" style="width:100%;border:none;background:#1a2e4a;color:#fff;font-weight:800;font-size:13px;border-radius:8px;padding:9px;cursor:pointer;">Apply all sure fixes ('+safeCount+')</button></div>':'');
  }

  function open(editor){
    if(!editor){alert('Open a clinical review note first, then press Proofread.');return;}
    ensurePanel();
    panel._editor=editor;
    Engine.start();
    render();
    panel.style.display='flex';
  }
  function close(){if(panel)panel.style.display='none';}

  function addToDictionary(word){
    word=String(word||'').trim();if(!word)return;
    saveMyWord(word);Engine.addWords([word]);
    liveEditors.forEach(function(ed){ed._pfDeep=null;});
    if(panel&&panel._editor)panel._editor._pfDeep=null;
    paint();
  }
  // Re-find an issue in the current text (it may have moved slightly) and fix it.
  function applyAt(editor,issue,repl){
    const text=buildModel(editor).text;
    let s=issue.start;
    if(text.slice(s,s+issue.original.length)!==issue.original){
      let best=-1;const from=Math.max(0,issue.start-40);
      let k=text.indexOf(issue.original,from);
      while(k>=0&&k<=issue.start+40){if(best<0||Math.abs(k-issue.start)<Math.abs(best-issue.start))best=k;k=text.indexOf(issue.original,k+1);}
      if(best<0)return false;s=best;
    }
    return applyFix(editor,s,s+issue.original.length,repl);
  }

  // delegated clicks on the panel
  document.addEventListener('click',function(e){
    if(!panel||panel.style.display==='none')return;
    const t=e.target.closest&&e.target.closest('[data-pf-close],[data-pf-apply],[data-pf-ignore],[data-pf-applyall],[data-pf-addword]');
    if(!t||!panel.contains(t))return;
    if(t.hasAttribute('data-pf-close')){close();return;}
    const issues=panel._issues||[];
    if(t.hasAttribute('data-pf-apply')){
      const i=issues[Number(t.getAttribute('data-pf-apply'))];
      const k=Number(t.getAttribute('data-pf-sug')||0);
      if(i&&i.suggestions&&i.suggestions[k]!=null){applyAt(panel._editor,i,i.suggestions[k]);}
      render();
      return;
    }
    if(t.hasAttribute('data-pf-ignore')){
      const i=issues[Number(t.getAttribute('data-pf-ignore'))];
      if(i){ignored.add(sig(i));paint();render();}
      return;
    }
    if(t.hasAttribute('data-pf-addword')){
      const i=issues[Number(t.getAttribute('data-pf-addword'))];
      if(i){addToDictionary(i.original);render();}
      return;
    }
    if(t.hasAttribute('data-pf-applyall')){applyAllSafe();return;}
  });

  function applyAllSafe(){
    const editor=panel._editor;if(!editor)return;let guard=0;
    while(guard++<800){
      const issues=check(buildModel(editor).text).filter(function(i){return SAFE.has(i.type)&&!i.advice&&!ignored.has(sig(i));});
      let did=false;
      for(let k=0;k<issues.length;k++){const it=issues[k];if(applyFix(editor,it.start,it.end,it.suggestion)){did=true;break;}}
      if(!did)break;
    }
    render();
  }

  // ---- Live underlining as you type (CSS Custom Highlight API) ----------------
  // Draws a wavy underline under spelling / grammar / spacing issues over the real
  // text — no DOM or caret changes, so typing is never disturbed. Where the API is
  // unsupported it does nothing (the ✓ Proofread button still works).
  const LIVE_TYPES=['spelling','grammar','mechanics'];   // wording (style) stays button-only
  const liveEditors=new Set();
  let liveTimer=null,styleInjected=false;
  function supportsHighlight(){return typeof CSS!=='undefined'&&CSS.highlights&&typeof Highlight!=='undefined'&&typeof Range!=='undefined';}
  function injectStyle(){
    if(styleInjected||!document.head)return;styleInjected=true;
    const st=document.createElement('style');
    st.textContent='::highlight(pf-spelling){text-decoration:red wavy underline;text-decoration-skip-ink:none;}'
      +'::highlight(pf-grammar){text-decoration:#d97706 wavy underline;text-decoration-skip-ink:none;}'
      +'::highlight(pf-mechanics){text-decoration:#2563eb wavy underline;text-decoration-skip-ink:none;}'
      +'.pf-badge{display:inline-block;margin-left:6px;min-width:18px;padding:0 5px;border-radius:9px;font-size:11px;font-weight:800;line-height:18px;text-align:center;color:#fff;background:#dc2626;vertical-align:middle;}'
      +'.pf-badge.pf-ok{background:#16a34a;}.pf-badge.pf-wait{background:#94a3b8;}';
    document.head.appendChild(st);
  }
  function ensureHighlights(){
    if(!supportsHighlight())return false;
    LIVE_TYPES.forEach(function(t){if(!CSS.highlights.has('pf-'+t))CSS.highlights.set('pf-'+t,new Highlight());});
    return true;
  }
  function updateBadge(ed,issues){
    const b=ed._pfButton;if(!b||!b.isConnected)return;
    let badge=b.querySelector('.pf-badge');
    if(!badge){badge=document.createElement('span');badge.className='pf-badge';badge.setAttribute('aria-hidden','true');b.appendChild(badge);}
    const n=issues.filter(function(i){return LIVE_TYPES.indexOf(i.type)>=0;}).length;
    const st=Engine.state();
    const waiting=st==='loading'||st==='idle';
    badge.textContent=n?String(n):(waiting?'…':'✓');
    badge.className='pf-badge'+(n?'':(waiting?' pf-wait':' pf-ok'));
    b.title=(n?n+' spelling / grammar issue'+(n===1?'':'s')+' — press to review (or right-click an underlined word)':(waiting?'Loading the spelling & grammar checker…':'No spelling or grammar issues found'))
      +(st==='unavailable'?' · basic check only on this computer':'');
  }
  // Use our own checker instead of the browser's (which flags "stoma", "peristomal"…)
  // once ours is running; the browser's stays on as the fallback.
  function syncNativeSpellcheck(ed){
    if(Engine.state()==='ready'&&supportsHighlight())ed.setAttribute('spellcheck','false');
    else if(ed.dataset.pfSpell)ed.setAttribute('spellcheck',ed.dataset.pfSpell);
  }
  function paint(){
    const live=ensureHighlights();
    const byType={spelling:[],grammar:[],mechanics:[]};
    Array.from(liveEditors).forEach(function(ed){
      if(!ed.isConnected){liveEditors.delete(ed);return;}
      const model=buildModel(ed);
      const issues=issuesFor(ed,model.text);
      ed._pfIssues={text:model.text,issues:issues};
      if(live)issues.forEach(function(i){
        if(!byType[i.type])return;                       // skip wording etc.
        const a=model.map[i.start],b=model.map[i.end-1];
        if(!a||!a.node||!b||!b.node)return;
        try{const r=document.createRange();r.setStart(a.node,a.off);r.setEnd(b.node,b.off+1);byType[i.type].push(r);}catch(_){}
      });
      updateBadge(ed,issues);
      if(!ed._pfDeep||ed._pfDeep.text!==model.text)scheduleDeep(ed);
    });
    if(live)LIVE_TYPES.forEach(function(t){const h=CSS.highlights.get('pf-'+t);if(h){h.clear();byType[t].forEach(function(r){h.add(r);});}});
  }
  const rebuildHighlights=paint;
  function refreshLive(){clearTimeout(liveTimer);liveTimer=setTimeout(paint,200);closeMenu();}
  function live(editor,opts){
    if(!editor)return;
    injectStyle();
    if(opts&&opts.button)editor._pfButton=opts.button;
    if(!editor.dataset.pfLive){
      editor.dataset.pfLive='1';
      if(!editor.dataset.pfSpell)editor.dataset.pfSpell=editor.getAttribute('spellcheck')||'true';
      editor.addEventListener('input',refreshLive);
      editor.addEventListener('blur',refreshLive);
      editor.addEventListener('contextmenu',onContextMenu);
      liveEditors.add(editor);
    }
    if(editor.isContentEditable||editor.getAttribute('contenteditable')==='true')Engine.start();
    syncNativeSpellcheck(editor);
    paint();
  }
  document.addEventListener('proofread-engine',function(){
    liveEditors.forEach(syncNativeSpellcheck);
    paint();
    if(panel&&panel.style.display!=='none')render();
  });

  // ---- Right-click an underlined word for suggestions --------------------------
  let menu=null;
  function closeMenu(){if(menu){menu.remove();menu=null;}}
  function caretAt(x,y){
    try{
      if(document.caretPositionFromPoint){const p=document.caretPositionFromPoint(x,y);if(p)return {node:p.offsetNode,off:p.offset};}
      if(document.caretRangeFromPoint){const r=document.caretRangeFromPoint(x,y);if(r)return {node:r.startContainer,off:r.startOffset};}
    }catch(_){}
    return null;
  }
  function offsetOf(model,node,off){
    let last=-1;
    for(let i=0;i<model.map.length;i++){
      const m=model.map[i];
      if(m.node===node){if(m.off===off)return i;last=i;}
    }
    return last>=0&&node.nodeType===3&&off>=node.nodeValue.length?last+1:-1;
  }
  function onContextMenu(e){
    const ed=e.currentTarget;
    const pos=caretAt(e.clientX,e.clientY);if(!pos)return;
    const model=buildModel(ed);
    const idx=offsetOf(model,pos.node,pos.off);if(idx<0)return;
    const issues=(ed._pfIssues&&ed._pfIssues.text===model.text?ed._pfIssues.issues:issuesFor(ed,model.text))
      .filter(function(i){return LIVE_TYPES.indexOf(i.type)>=0&&!i.paragraph&&idx>=i.start&&idx<=i.end;});
    if(!issues.length)return;
    issues.sort(function(a,b){return (a.end-a.start)-(b.end-b.start);});
    e.preventDefault();
    showMenu(ed,issues[0],e.clientX,e.clientY);
  }
  function showMenu(ed,i,x,y){
    closeMenu();
    menu=document.createElement('div');
    menu.className='pf-menu';
    menu.setAttribute('role','menu');
    menu.style.cssText='position:fixed;z-index:2147483001;min-width:200px;max-width:300px;background:#fff;border:1px solid #cbd5e1;border-radius:10px;'
      +'box-shadow:0 10px 30px rgba(15,23,42,.25);padding:8px;font-family:inherit;font-size:13px;color:#0f172a;';
    const sugs=(i.suggestions||[]).slice(0,5);
    menu.innerHTML='<div style="font-size:10px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;color:'+(TYPE_COLOUR[i.type]||'#334155')+';margin:0 2px 3px;">'+esc(TYPE_LABEL[i.type]||i.type)+'</div>'
      +'<div style="font-size:12px;color:#475569;margin:0 2px 6px;line-height:1.4;">'+esc(i.message)+'</div>'
      +(sugs.length?sugs.map(function(s,k){return '<button type="button" role="menuitem" data-pf-menu-sug="'+k+'" style="display:block;width:100%;text-align:left;border:none;background:'+(k===0?'#ecfdf5':'#fff')+';color:#065f46;font-weight:700;font-size:13px;border-radius:6px;padding:6px 8px;cursor:pointer;">'+(s===''?'<i>Remove</i>':esc(s))+'</button>';}).join(''):'<div style="font-size:12px;color:#64748b;margin:0 2px 6px;">No suggestion — reword it yourself.</div>')
      +'<div style="display:flex;gap:6px;margin-top:6px;border-top:1px solid #eef2f7;padding-top:6px;">'
        +'<button type="button" role="menuitem" data-pf-menu-ignore="1" style="flex:1;border:1px solid #cbd5e1;background:#fff;color:#475569;font-weight:600;font-size:12px;border-radius:7px;padding:5px 8px;cursor:pointer;">Ignore</button>'
        +(i.type==='spelling'?'<button type="button" role="menuitem" data-pf-menu-add="1" style="flex:1;border:1px solid #cbd5e1;background:#fff;color:#0f766e;font-weight:700;font-size:12px;border-radius:7px;padding:5px 8px;cursor:pointer;">Add to dictionary</button>':'')
      +'</div>';
    document.body.appendChild(menu);
    const w=menu.offsetWidth,h=menu.offsetHeight;
    menu.style.left=Math.max(8,Math.min(x,window.innerWidth-w-8))+'px';
    menu.style.top=Math.max(8,(y+h+8>window.innerHeight?y-h-4:y+4))+'px';
    menu._ed=ed;menu._issue=i;
    menu.addEventListener('mousedown',function(ev){ev.preventDefault();});   // keep the caret in the note
    menu.addEventListener('click',function(ev){
      const t=ev.target.closest('button');if(!t)return;
      if(t.hasAttribute('data-pf-menu-sug')){const s=sugs[Number(t.getAttribute('data-pf-menu-sug'))];if(s!=null)applyAt(ed,i,s);}
      else if(t.hasAttribute('data-pf-menu-ignore')){ignored.add(sig(i));}
      else if(t.hasAttribute('data-pf-menu-add')){addToDictionary(i.original);}
      closeMenu();paint();
      if(panel&&panel.style.display!=='none'&&panel._editor===ed)render();
    });
  }
  document.addEventListener('mousedown',function(e){if(menu&&!menu.contains(e.target))closeMenu();},true);
  document.addEventListener('keydown',function(e){if(menu&&e.key==='Escape')closeMenu();},true);
  window.addEventListener('scroll',function(){closeMenu();},true);
  window.addEventListener('resize',function(){closeMenu();});

  // Async full check (rules + engine) — used by tests and other screens.
  async function lintText(text){
    text=String(text||'');
    let eng=[];
    try{eng=fromEngine(text,await Engine.lint(text));}catch(_){}
    return merge(check(text),eng);
  }

  window.Proofread={check:check,lint:lintText,open:open,close:close,live:live,refreshLive:refreshLive,rebuildHighlights:rebuildHighlights,
    addWords:function(list){Engine.addWords(list);},engineState:function(){return Engine.state();},startEngine:function(){return Engine.start();}};
})();
