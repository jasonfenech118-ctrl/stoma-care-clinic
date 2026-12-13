/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 — Stoma Library (books staff can read).

   Books come from assets/library/catalogue.js; each chapter is a static HTML
   file in assets/library/<book id>/. Only books whose rights allow publishing
   on a public website are shown (see the catalogue). Chapters open in a frame
   that runs no scripts; the contents page, an A–Z index, search across the
   whole book and previous / next chapter are provided here.
   Nothing is stored in Supabase; no patient data is involved.
   ─────────────────────────────────────────────────────────────────────────── */
window.WSLibrary=(()=>{
  'use strict';
  const BASES=['open-licence','publisher-permission','clinic-authored'];
  const BASIS_LABEL={'open-licence':'Open licence','publisher-permission':'Published with the publisher’s permission','clinic-authored':'Written by the clinic team'};
  const ROOT='../assets/library/';
  const safeId=x=>/^[a-z0-9][a-z0-9-]{0,60}$/.test(String(x||''));
  const safeFile=x=>/^[a-z0-9][a-z0-9_-]{0,80}\.html$/i.test(String(x||''));
  // A book is listed only when its rights are complete and cover a public website.
  function allowed(b){
    const r=b&&b.rights;
    return !!(b&&safeId(b.id)&&b.title&&r&&BASES.includes(r.basis)&&String(r.reference||'').trim()&&r.publicWebsite===true
      &&Array.isArray(b.chapters)&&b.chapters.length&&b.chapters.every(c=>c&&safeId(c.id)&&c.title&&safeFile(c.file)));
  }
  function books(){
    const all=(window.StomaLibraryCatalogue&&Array.isArray(window.StomaLibraryCatalogue.books))?window.StomaLibraryCatalogue.books:[];
    return all.filter(allowed);
  }
  const chapterUrl=(b,c)=>ROOT+b.id+'/'+c.file;
  // Private book content is imported from a local file and held in memory only.
  let privateData=null,privateEpoch=0,readerPrefs=null;
  const readerCleanups=new Set();
  // Bookmark colours (the dot is used where colour cannot be styled, e.g. in a drop-down list).
  const BM_COLORS=[['yellow','Yellow'],['red','Red'],['green','Green'],['blue','Blue'],['purple','Purple']];
  const BM_DOT={yellow:'🟨',red:'🟥',green:'🟩',blue:'🟦',purple:'🟪'};
  // Deliberately fixed destination; no user-controlled API URL.
  const VISION_ENDPOINT='https://stoma-vision-ai.jasonfenech118.workers.dev/analyse';

  // Store only an optional local file handle, never the book contents or a Drive token.
  // This is explicitly opt-in for personal devices; shared workstations use memory only.
  const readerHandleKey='clinical-atlas-file-v1';
  async function handleStore(mode,value){
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('stoma-library-local-handles',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('handles');
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    try{return await new Promise((resolve,reject)=>{
      const tx=db.transaction('handles',mode==='get'?'readonly':'readwrite'),s=tx.objectStore('handles');
      const req=mode==='get'?s.get(readerHandleKey):mode==='put'?s.put(value,readerHandleKey):s.delete(readerHandleKey);
      tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });}finally{db.close();}
  }
  // Optional copy of the reading file on the owner's PERSONAL device, for fast
  // opening. Off unless the owner turns it on; removable from the reader.
  async function copyStore(mode,key,value){
    const db=await new Promise((resolve,reject)=>{
      const req=indexedDB.open('stoma-library-device-copy',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('copies');
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    try{return await new Promise((resolve,reject)=>{
      const tx=db.transaction('copies',mode==='get'?'readonly':'readwrite'),s=tx.objectStore('copies');
      const req=mode==='get'?s.get(key):mode==='put'?s.put(value,key):s.delete(key);
      tx.oncomplete=()=>resolve(req.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
    });}finally{db.close();}
  }

  // Presentation-only OCR repair. Preserve original letters and raw highlight offsets.
  // Only repair known words/phrases; do not guess missing letters or change clinical wording.
  const readerWords='treated preferred rectal cancer particularly surface formation temporary permanent colostomy ileostomy urostomy peristomal mucocutaneous abdominal abdominoperineal radiotherapy resection anterior posterior anorectal peritonitis diverticular penetrating congenital indication indications intestinal urinary surgical specialist dermatitis folliculitis irritation inflammation separation complications prolapse retraction ischaemia necrosis stenosis fistula herniation hernia appliance adhesive management treatment patients patient disease diseases diagnosis clinical assessment infection infections epithelial epidermis granulation ulceration excoriation erythema dermatitis candidiasis psoriasis carcinoma chemotherapy nutritional appropriate surrounding therefore however because associated following usually sometimes occasionally particularly children elderly previous subsequent different difficult normal abnormal bowel faecal function functioning procedure procedures necessary prevention protective protection preferred performed present pressure problems problems related severe chronic acute primarily secondary generally specific significant important considerable considerable approximately skin disorders reconstruction continence incontinence defaecation proctectomy Hirschsprung'.split(' ');
  const readerWordPattern=new RegExp('\\b(?:'+[...new Set(readerWords)].sort((a,b)=>b.length-a.length).map(w=>w.split('').join('[ \\t]*')).join('|')+')\\b','gi');
  const joinedPhrases=/\b(rectalcancer|rectal[ \t]+cancer|peristomalskin|stomatype|endcolostomy|loopcolostomy|endileostomy|loopileostomy|smallbowel|largebowel|skinbreakdown|hairremoval|faecalperitonitis|bowelresection|stomaformation|stomaappliance)\b/gi;
  const joinedSplits={rectalcancer:6,peristomalskin:10,stomatype:5,endcolostomy:3,loopcolostomy:4,endileostomy:3,loopileostomy:4,smallbowel:5,largebowel:5,skinbreakdown:4,hairremoval:4,faecalperitonitis:6,bowelresection:5,stomaformation:5,stomaappliance:5};
  function readerText(raw){
    const remove=new Set(),insert=new Set();
    for(const m of raw.matchAll(readerWordPattern)){
      const t=m[0];if(!/[ \t]/.test(t))continue;
      // Do not collapse a normal two-word phrase just because it forms a dictionary word.
      if(t.split(/[ \t]+/).length<3&&t.length<8)continue;
      for(let i=0;i<t.length;i++)if(/[ \t]/.test(t[i]))remove.add(m.index+i);
    }
    let text='',map=[];
    for(let i=0;i<raw.length;i++){
      if(remove.has(i))continue;
      map.push(i);text+=raw[i];
    }
    for(const m of text.matchAll(joinedPhrases)){const n=joinedSplits[m[0].toLowerCase()];if(n)insert.add(m.index+n);}
    let cleaned='',offsets=[];
    for(let i=0;i<text.length;i++){if(insert.has(i)){cleaned+=' ';offsets.push(map[i]);}cleaned+=text[i];offsets.push(map[i]);}
    offsets.push(raw.length);
    return {text:cleaned,offsets};
  }
  function displayOffset(offsets,n){let lo=0,hi=offsets.length-1;while(lo<hi){const mid=(lo+hi)>>1;if(offsets[mid]<n)lo=mid+1;else hi=mid;}return lo;}
  const resumeSessionKey='sr2027-atlas-tab-resume';
  function tabResume(id){try{const x=JSON.parse(sessionStorage.getItem(resumeSessionKey)||'null');return x?.owner===id?x:null;}catch(_){return null;}}
  function storeTabResume(id,prefs,full){try{sessionStorage.setItem(resumeSessionKey,JSON.stringify({owner:id,pos:prefs.pos,full:!!full,brightness:prefs.brightness}));}catch(_){}}
  // Split a paragraph into runs so search matches (<mark>) and the owner's
  // highlights (<span class="v2-hl">) can overlap without changing the text.
  function textRuns(h,tag,attrs,value,q,hls){
    const clean=readerText(value);value=clean.text;
    hls=(hls||[]).map(x=>({...x,s:displayOffset(clean.offsets,x.s),e:displayOffset(clean.offsets,x.e)})).filter(x=>x.e>x.s);
    const cuts=new Set([0,value.length]),found=[];
    if(q){const low=value.toLowerCase();let at=0,pos;while((pos=low.indexOf(q,at))!==-1){found.push([pos,pos+q.length]);cuts.add(pos);cuts.add(pos+q.length);at=pos+q.length;}}
    const ranges=(hls||[]).filter(x=>x.s<value.length).map(x=>({id:x.id,note:x.note,s:x.s,e:Math.min(x.e,value.length)}));
    for(const r of ranges){cuts.add(r.s);cuts.add(r.e);}
    const pts=[...cuts].sort((a,b)=>a-b),el=h(tag,attrs);el._readerOffsets=clean.offsets;
    for(let i=0;i<pts.length-1;i++){
      const a=pts[i],b=pts[i+1];if(a===b)continue;
      let node=document.createTextNode(value.slice(a,b));
      const m=found.findIndex(x=>x[0]<=a&&x[1]>=b);
      if(m>=0){const mk=document.createElement('mark');mk.dataset.m=String(m);mk.append(node);node=mk;}
      const r=ranges.find(x=>x.s<=a&&x.e>=b);
      if(r){const sp=document.createElement('span');sp.className='v2-hl'+(r.note?' v2-hl-note':'');sp.dataset.hl=r.id;sp.title=r.note?'Note: '+r.note:'Highlight · select to add a note or remove';sp.append(node);node=sp;}
      el.append(node);
    }
    return el;
  }
  // Search across every paragraph: the sentence around each match, with where it is.
  function searchSnippets(data,q,limit){
    const out=[];let total=0;
    if(!data||!q)return {out,total};
    data.chapters.forEach((c,ci)=>c.pages.forEach((p,pi)=>p.blocks.forEach((b,bi)=>{
      if(typeof b.text!=='string')return;
      const visible=readerText(b.text).text,low=visible.toLowerCase();let at=0,pos,k=0;
      while((pos=low.indexOf(q,at))!==-1){
        total++;
        if(out.length<limit){
          const start=Math.max(0,Math.max(visible.lastIndexOf('. ',pos)+2,pos-90));
          let end=visible.indexOf('. ',pos+q.length);end=end<0?visible.length:Math.min(end+1,pos+q.length+140);
          out.push({ci,pi,bi,k,page:p.page,before:(start>0?'…':'')+visible.slice(start,pos),match:visible.slice(pos,pos+q.length),after:visible.slice(pos+q.length,end)+(end<visible.length?'…':'')});
        }
        k++;at=pos+q.length;
      }
    })));
    return {out,total};
  }
  // Figures in a chapter, each with the nearest caption on the same page.
  function chapterFigures(data){
    const figs=[];
    data.pages.forEach((p,pi)=>p.blocks.forEach((b,bi)=>{
      if(b.kind!=='figure'&&b.kind!=='source')return;
      const after=p.blocks.slice(bi+1).find(x=>x.kind==='caption'),before=p.blocks.slice(0,bi).reverse().find(x=>x.kind==='caption');
      figs.push({pi,bi,page:p.page,kind:b.kind,jpeg:b.jpeg,caption:(after||before||{}).text||''});
    }));
    return figs;
  }
  let r2Request=null;
  function wipe(){try{sessionStorage.removeItem(resumeSessionKey);}catch(_){}privateData=null;privateEpoch++;readerPrefs=null;if(r2Request)r2Request.abort();r2Request=null;for(const close of readerCleanups){try{close();}catch(_){}}readerCleanups.clear();if(window.StomaDriveReader)StomaDriveReader.wipe();}
  function r2Endpoint(){
    const raw=window.StomaR2Config&&window.StomaR2Config.endpoint;
    if(!raw)return null;
    try{const u=new URL(raw);return u.protocol==='https:'&&u.hostname.endsWith('.workers.dev')&&u.pathname==='/atlas'&&!u.username&&!u.password&&!u.search&&!u.hash&&!u.port?u.href:null;}catch(_){return null;}
  }
  const privateChapters=[
    ['foreword','Foreword'],['ack','Acknowledgements'],['intro','Introduction'],['history','An historical note'],
    ['ch1','1. Intestinal and urological stomas: surgical aspects'],
    ['ch2','2. Stoma appliances and the specialist nurse'],
    ['ch3','3. Irritant reactions and allergy (Dermatitis)'],
    ['ch4','4. Infections'],
    ['ch5','5. Pre-existing and coincident skin disease'],
    ['ch6','6. Skin problems related to the primary abdominal disease'],
    ['a1','Appendix 1. Glossary'],['a2','Appendix 2. Stoma appliance terminology'],
    ['a3','Appendix 3. Skin physiology and response to injury'],
    ['a4','Appendix 4. Topical corticosteroid treatments for peristomal rashes'],
    ['a5','Appendix 5. Diagnostic guide'],['reading','Further reading'],['index','Index']
  ];
  // Preferences hold chapter identifiers, positions (numbers), display choices,
  // highlight positions and the owner's own notes, never book text or images.
  const readerKey=id=>'sr2027-atlas-prefs:'+id;
  const nat=x=>Number.isInteger(x)&&x>=0&&x<100000;
  const oneOf=(x,list,d)=>list.includes(x)?x:d;
  function normalizePrefs(value){
    const v=value&&typeof value==='object'?value:{};
    const ids=privateChapters.map(c=>c[0]);
    const pos=v.pos&&ids.includes(v.pos.ch)&&nat(v.pos.p)&&nat(v.pos.b)?{ch:v.pos.ch,p:v.pos.p,b:v.pos.b}:null;
    const seen=new Set();
    const hl=(Array.isArray(v.hl)?v.hl:[]).filter(x=>x&&typeof x.id==='string'&&/^[a-z0-9]{4,24}$/.test(x.id)&&!seen.has(x.id)&&seen.add(x.id)
      &&ids.includes(x.ch)&&nat(x.p)&&nat(x.b)&&nat(x.s)&&nat(x.e)&&x.e>x.s)
      .slice(0,1000).map(x=>({id:x.id,ch:x.ch,p:x.p,b:x.b,s:x.s,e:x.e,note:typeof x.note==='string'?x.note.slice(0,2000):'',at:Number.isFinite(x.at)?Number(x.at):0}));
    return {remember:v.remember===true,last:ids.includes(v.last)?v.last:'ch1',
      marks:Array.isArray(v.marks)?[...new Set(v.marks.filter(x=>ids.includes(x)))]:[],
      font:Number.isInteger(v.font)?Math.max(-3,Math.min(7,v.font)):0,
      theme:oneOf(v.theme,['light','sepia','dark'],'light'),
      brightness:Number.isFinite(v.brightness)?Math.max(20,Math.min(100,Math.round(v.brightness))):100,
      spacing:oneOf(v.spacing,['normal','relaxed','loose'],'normal'),
      // Settings saved before Full width existed move once from the old Medium default to Full.
      width:v.wv===2?oneOf(v.width,['narrow','medium','wide','full'],'full'):(v.width==='medium'?'full':oneOf(v.width,['narrow','medium','wide','full'],'full')),wv:2,
      bm:(Array.isArray(v.bm)?v.bm:[]).filter(x=>x&&typeof x.id==='string'&&/^[a-z0-9]{4,24}$/.test(x.id)&&ids.includes(x.ch)&&nat(x.p)&&nat(x.b))
        .slice(0,300).map(x=>({id:x.id,ch:x.ch,p:x.p,b:x.b,at:Number.isFinite(x.at)?Number(x.at):0,
          color:oneOf(x.color,['yellow','red','green','blue','purple'],'yellow'),note:typeof x.note==='string'?x.note.slice(0,500):''})),
      far:v.far&&ids.includes(v.far.ch)&&nat(v.far.p)&&nat(v.far.b)?{ch:v.far.ch,p:v.far.p,b:v.far.b}:null,
      // Full-screen page turning: 'pages' (swipe/tap, like an e-reader), 'chapter' (scroll one chapter) or 'book' (scroll on through the book).
      flow:['pages','chapter','book'].includes(v.flow)?v.flow:(v.cont===false?'chapter':'pages'),
      pos,hl};
  }
  function getReaderPrefs(id){
    if(readerPrefs&&readerPrefs.id===id)return readerPrefs.value;
    let value=normalizePrefs(null);
    try{const saved=JSON.parse(localStorage.getItem(readerKey(id))||'null');if(saved&&saved.remember===true)value=normalizePrefs(saved);}catch(_){}
    const tab=tabResume(id);if(tab){const n=normalizePrefs({pos:tab.pos,brightness:tab.brightness});if(n.pos)value.pos=n.pos;value.brightness=n.brightness;}
    readerPrefs={id,value};return value;
  }
  function saveReaderPrefs(id,value){
    try{if(value.remember)localStorage.setItem(readerKey(id),JSON.stringify(normalizePrefs(value)));
      else localStorage.removeItem(readerKey(id));return true;}catch(_){return false;}
  }
  // Clinical term seeds reviewed against the original atlas index and diagnostic guide.
  // Search results are always resolved against the loaded private text, never invented.
  const referenceSeeds=[{"label":"Ischaemic stomas","group":"Surgical and stomal conditions","terms":["ischaemia","ischaemic"]},{"label":"Gangrene","group":"Surgical and stomal conditions","terms":["Gangrene"]},{"label":"Mucocutaneous separation","group":"Surgical and stomal conditions","terms":["mucocutaneous junction","dehiscence"]},{"label":"Sepsis","group":"Surgical and stomal conditions","terms":["Sepsis"]},{"label":"Prolonged ileus","group":"Surgical and stomal conditions","terms":["Prolonged ileus"]},{"label":"Retracted stomas","group":"Surgical and stomal conditions","terms":["retraction","retracted"]},{"label":"Prolapsed stomas","group":"Surgical and stomal conditions","terms":["prolapse","prolapsed"]},{"label":"Stenosed stomas","group":"Surgical and stomal conditions","terms":["stenosis","stenosed"]},{"label":"Parastomal hernias","group":"Surgical and stomal conditions","terms":["parastomal hernia","hernia"]},{"label":"Fistulas","group":"Surgical and stomal conditions","terms":["fistula"]},{"label":"Sinuses","group":"Surgical and stomal conditions","terms":["sinus"]},{"label":"Mechanical obstruction","group":"Surgical and stomal conditions","terms":["obstruction"]},{"label":"Bleeding stomas","group":"Surgical and stomal conditions","terms":["stomal bleeding","bleeding"]},{"label":"Variceal bleeding","group":"Surgical and stomal conditions","terms":["variceal bleeding","varices"]},{"label":"Ileostomy flux","group":"Surgical and stomal conditions","terms":["Ileostomy flux"]},{"label":"Excoriation","group":"Surgical and stomal conditions","terms":["excoriation"]},{"label":"Wound dehiscence","group":"Surgical and stomal conditions","terms":["wound dehiscence"]},{"label":"Allergic contact dermatitis","group":"Irritant and allergic reactions","terms":["Allergic contact dermatitis"]},{"label":"Irritant contact dermatitis","group":"Irritant and allergic reactions","terms":["Irritant contact dermatitis"]},{"label":"Faecal/urine dermatitis","group":"Irritant and allergic reactions","terms":["faecal irritant dermatitis","urine irritant dermatitis","faecal/urine dermatitis"]},{"label":"Eroded dermatitis","group":"Irritant and allergic reactions","terms":["erosive dermatitis","eroded dermatitis"]},{"label":"Chemical irritant reactions","group":"Irritant and allergic reactions","terms":["chemical irritant"]},{"label":"Physical irritant reactions","group":"Irritant and allergic reactions","terms":["physical irritant"]},{"label":"Non-specific dermatitis","group":"Irritant and allergic reactions","terms":["non-specific dermatitis","nonspecific dermatitis"]},{"label":"Dermatitis artefacta","group":"Irritant and allergic reactions","terms":["Dermatitis artefacta"]},{"label":"Acanthomas","group":"Irritant and allergic reactions","terms":["acanthoma"]},{"label":"Papular over-granulation","group":"Irritant and allergic reactions","terms":["over-granulation","overgranulation"]},{"label":"Bowel metaplasia","group":"Irritant and allergic reactions","terms":["Bowel metaplasia"]},{"label":"Chronic papillomatous dermatitis","group":"Irritant and allergic reactions","terms":["chronic papillomatous dermatitis","pseudoverrucous","pseudoepitheliomatous hyperplasia"]},{"label":"Napkin dermatitis-like reactions","group":"Irritant and allergic reactions","terms":["napkin dermatitis","napkin rash"]},{"label":"Neoplasm-like irritant reactions","group":"Irritant and allergic reactions","terms":["neoplasm-like"]},{"label":"Crystalline excrescences","group":"Irritant and allergic reactions","terms":["Crystalline excrescences"]},{"label":"Hyperpigmentation","group":"Irritant and allergic reactions","terms":["Hyperpigmentation"]},{"label":"Vascular proliferation","group":"Irritant and allergic reactions","terms":["Vascular proliferation"]},{"label":"Anaphylaxis","group":"Irritant and allergic reactions","terms":["Anaphylaxis"]},{"label":"Folliculitis","group":"Infections","terms":["Folliculitis"]},{"label":"Impetigo","group":"Infections","terms":["Impetigo"]},{"label":"Impetiginized skin disease","group":"Infections","terms":["impetiginized"]},{"label":"Superficial skin infections","group":"Infections","terms":["superficial skin infection"]},{"label":"Secondary bacterial infection","group":"Infections","terms":["secondary infection"]},{"label":"Cellulitis","group":"Infections","terms":["Cellulitis"]},{"label":"Erythrasma","group":"Infections","terms":["Erythrasma"]},{"label":"Gas gangrene","group":"Infections","terms":["Gas gangrene"]},{"label":"Synergistic gangrene","group":"Infections","terms":["Synergistic gangrene"]},{"label":"Herpes zoster","group":"Infections","terms":["herpes zoster","shingles"]},{"label":"Herpes simplex","group":"Infections","terms":["Herpes simplex"]},{"label":"Viral warts","group":"Infections","terms":["Viral warts"]},{"label":"Molluscum contagiosum","group":"Infections","terms":["Molluscum contagiosum"]},{"label":"Candidiasis","group":"Infections","terms":["candidiasis","moniliasis"]},{"label":"Dermatophyte infections","group":"Infections","terms":["dermatophyte","ringworm","tinea"]},{"label":"Tinea pedis","group":"Infections","terms":["Tinea pedis"]},{"label":"Tinea capitis","group":"Infections","terms":["Tinea capitis"]},{"label":"Malassezia infections","group":"Infections","terms":["malassezia","pityrosporum"]},{"label":"Pityriasis versicolor","group":"Infections","terms":["Pityriasis versicolor"]},{"label":"Psoriasis","group":"Pre-existing and coincident skin disease","terms":["Psoriasis"]},{"label":"Guttate psoriasis","group":"Pre-existing and coincident skin disease","terms":["Guttate psoriasis"]},{"label":"Pustular psoriasis","group":"Pre-existing and coincident skin disease","terms":["Pustular psoriasis"]},{"label":"Erythroderma","group":"Pre-existing and coincident skin disease","terms":["Erythroderma"]},{"label":"Sebopsoriasis","group":"Pre-existing and coincident skin disease","terms":["Sebopsoriasis"]},{"label":"Eczema","group":"Pre-existing and coincident skin disease","terms":["Eczema"]},{"label":"Atopic eczema","group":"Pre-existing and coincident skin disease","terms":["Atopic eczema"]},{"label":"Asteatotic eczema","group":"Pre-existing and coincident skin disease","terms":["asteatotic","eczema craquelé"]},{"label":"Discoid eczema","group":"Pre-existing and coincident skin disease","terms":["discoid","nummular"]},{"label":"Vesicular eczema","group":"Pre-existing and coincident skin disease","terms":["vesicular eczema","dyshidrotic","pompholyx"]},{"label":"Varicose eczema","group":"Pre-existing and coincident skin disease","terms":["Varicose eczema"]},{"label":"Irritant eczema","group":"Pre-existing and coincident skin disease","terms":["Irritant eczema"]},{"label":"Seborrhoeic dermatitis","group":"Pre-existing and coincident skin disease","terms":["Seborrhoeic dermatitis"]},{"label":"Lichen sclerosus","group":"Pre-existing and coincident skin disease","terms":["lichen sclerosus","lichen sclerosis"]},{"label":"Pemphigoid","group":"Pre-existing and coincident skin disease","terms":["Pemphigoid"]},{"label":"Pemphigus","group":"Pre-existing and coincident skin disease","terms":["Pemphigus"]},{"label":"Hidradenitis suppurativa","group":"Pre-existing and coincident skin disease","terms":["Hidradenitis suppurativa"]},{"label":"Epidermolysis bullosa","group":"Pre-existing and coincident skin disease","terms":["Epidermolysis bullosa"]},{"label":"Ichthyoses","group":"Pre-existing and coincident skin disease","terms":["ichthyoses","ichthyosis"]},{"label":"Pityriasis lichenoides chronica","group":"Pre-existing and coincident skin disease","terms":["Pityriasis lichenoides chronica"]},{"label":"Dermographism","group":"Pre-existing and coincident skin disease","terms":["Dermographism"]},{"label":"Seborrhoeic warts","group":"Pre-existing and coincident skin disease","terms":["Seborrhoeic warts"]},{"label":"Naevi","group":"Pre-existing and coincident skin disease","terms":["naevi","moles"]},{"label":"Cherry angiomas","group":"Pre-existing and coincident skin disease","terms":["cherry angioma","Campbell de Morgan"]},{"label":"Basal cell carcinomas","group":"Pre-existing and coincident skin disease","terms":["basal cell carcinoma"]},{"label":"Squamous cell carcinomas","group":"Pre-existing and coincident skin disease","terms":["squamous cell carcinoma"]},{"label":"Malignant melanoma","group":"Pre-existing and coincident skin disease","terms":["melanoma"]},{"label":"Marjolin’s ulcer","group":"Pre-existing and coincident skin disease","terms":["marjolin"]},{"label":"Cutaneous Crohn’s disease","group":"Primary bowel disease and associated disorders","terms":["Crohn's disease of the skin","Crohn’s disease of the skin","cutaneous Crohn","Crohn"]},{"label":"Pyoderma gangrenosum","group":"Primary bowel disease and associated disorders","terms":["Pyoderma gangrenosum"]},{"label":"Primary peristomal adenocarcinoma","group":"Primary bowel disease and associated disorders","terms":["primary peristomal","adenocarcinoma"]},{"label":"Metastatic skin disease","group":"Primary bowel disease and associated disorders","terms":["metastatic","metastases"]},{"label":"Polyarteritis nodosum","group":"Primary bowel disease and associated disorders","terms":["Polyarteritis nodosum"]},{"label":"Systemic sclerosis","group":"Primary bowel disease and associated disorders","terms":["Systemic sclerosis"]},{"label":"Acrodermatitis enteropathica","group":"Primary bowel disease and associated disorders","terms":["Acrodermatitis enteropathica"]},{"label":"Zinc deficiency","group":"Primary bowel disease and associated disorders","terms":["Zinc deficiency"]},{"label":"Riboflavin deficiency","group":"Primary bowel disease and associated disorders","terms":["Riboflavin deficiency"]},{"label":"Vitamin deficiencies","group":"Primary bowel disease and associated disorders","terms":["vitamin deficiency","vitamin deficiencies"]},{"label":"Malnutrition-related disorders","group":"Primary bowel disease and associated disorders","terms":["malnutrition"]},{"label":"Drug-related skin diseases","group":"Iatrogenic and other skin findings","terms":["drug-related","drug related"]},{"label":"Chemotherapy-related skin problems","group":"Iatrogenic and other skin findings","terms":["chemotherapy"]},{"label":"Radiotherapy-related skin diseases","group":"Iatrogenic and other skin findings","terms":["radiotherapy"]},{"label":"Toxic erythema","group":"Iatrogenic and other skin findings","terms":["Toxic erythema"]},{"label":"Erythema multiforme","group":"Iatrogenic and other skin findings","terms":["Erythema multiforme"]},{"label":"Purpura","group":"Iatrogenic and other skin findings","terms":["Purpura"]},{"label":"Stevens–Johnson syndrome","group":"Iatrogenic and other skin findings","terms":["stevens"]},{"label":"Toxic epidermal necrolysis","group":"Iatrogenic and other skin findings","terms":["Toxic epidermal necrolysis"]},{"label":"Telangiectasias","group":"Iatrogenic and other skin findings","terms":["telangiectasia"]},{"label":"Ulceration","group":"Iatrogenic and other skin findings","terms":["ulceration","ulcer"]},{"label":"Raised lesions","group":"Iatrogenic and other skin findings","terms":["raised lesions","papules","nodules"]},{"label":"Rash","group":"Iatrogenic and other skin findings","terms":["rash","inflammation"]},{"label":"Pigmentation changes","group":"Iatrogenic and other skin findings","terms":["pigmentation","discoloration"]}];
  const topics=referenceSeeds.map(x=>x.label).sort((a,b)=>a.localeCompare(b,'en'));
  const foldReference=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/[‘’]/g,"'").replace(/[‐‑‒–—]/g,'-').replace(/-\s*\n\s*/g,'').replace(/\s+/g,' ').trim();
  function referenceIndex(book){
    if(!book)return [];
    return book.chapters.flatMap((c,ci)=>c.pages.map((p,pi)=>{
      const blocks=p.blocks.filter(b=>typeof b.text==='string');
      return {ci,pi,page:p.page,text:foldReference(blocks.map(b=>b.text).join(' ')),headings:blocks.filter(b=>b.kind==='heading').map(b=>b.text)};
    }));
  }
  function referenceHits(index,terms){
    const queries=[...new Set(terms.map(foldReference).filter(t=>t.length>=2))];
    return index.flatMap(p=>{
      const matched=queries.filter(t=>p.text.includes(t));
      if(!matched.length)return [];
      const score=matched.reduce((n,t)=>n+(p.headings.some(h=>foldReference(h).includes(t))?4:1),0);
      return [{ci:p.ci,pi:p.pi,page:p.page,matched,score}];
    }).sort((a,b)=>b.score-a.score||a.ci-b.ci||a.pi-b.pi);
  }
  function referenceTopics(index){
    const known=referenceSeeds.filter(x=>referenceHits(index,x.terms).length);
    const seen=new Set(known.map(x=>foldReference(x.label)));
    const extras=[];
    for(const p of index)for(const raw of p.headings){
      const label=String(raw).replace(/\s+/g,' ').trim(),key=foldReference(label);
      if(label.length<4||label.length>100||seen.has(key))continue;
      seen.add(key);extras.push({label,group:'Other headings from the book',terms:[label]});
    }
    return [...known,...extras].sort((a,b)=>a.label.localeCompare(b.label,'en'));
  }
  function matchCount(data,q){
    if(!data||!q)return 0;
    let count=0;for(const p of data.pages)for(const b of p.blocks)if(typeof b.text==='string')count+=readerText(b.text).text.toLowerCase().split(q).length-1;
    return count;
  }
  function validPrivate(d){
    return !!(d&&d.format==='stoma-library-native-v1'&&Array.isArray(d.chapters)&&d.chapters.length===privateChapters.length
      &&d.chapters.every((c,i)=>c.id===privateChapters[i][0]&&Array.isArray(c.pages)&&c.pages.length
        &&c.pages.every(p=>Number.isInteger(p.page)&&Array.isArray(p.blocks)&&p.blocks.every(b=>
          b&&(['text','heading','caption'].includes(b.kind)&&typeof b.text==='string'||
          ['figure','source'].includes(b.kind)&&typeof b.jpeg==='string'&&b.jpeg.length<4000000&&/^[A-Za-z0-9+/]+={0,2}$/.test(b.jpeg))))));
  }
  // Update only the mounted reader, including pages restored by the workspace cache.
  let progressFrame=0;
  function refreshReadingProgress(){
    if(progressFrame)return;
    progressFrame=requestAnimationFrame(()=>{
      progressFrame=0;
      const active=document.querySelector('.v2-native-progress');
      if(active)active.dispatchEvent(new Event('readingprogress'));
    });
  }
  window.addEventListener('scroll',refreshReadingProgress,{passive:true,capture:true});
  window.addEventListener('resize',refreshReadingProgress,{passive:true});
  const clamp01=n=>Math.max(0,Math.min(1,n));
  function readingProgress(counts,selected,fraction){
    const total=counts.reduce((sum,n)=>sum+n,0);
    if(!total||selected<0||selected>=counts.length)return null;
    const before=counts.slice(0,selected).reduce((sum,n)=>sum+n,0);
    const book=100*(before+counts[selected]*clamp01(fraction))/total;
    return {book:Math.floor(book+1e-8),chapter:Math.floor(100*clamp01(fraction)+1e-8)};
  }
  const textCache=new Map();
  async function chapterText(b,c){
    const k=b.id+'/'+c.id;
    if(textCache.has(k))return textCache.get(k);
    const p=fetch(chapterUrl(b,c)).then(r=>r.ok?r.text():'').then(t=>{
      const d=new DOMParser().parseFromString(t,'text/html');
      d.querySelectorAll('script,style').forEach(x=>x.remove());
      return (d.body&&d.body.textContent||'').replace(/\s+/g,' ').trim();
    }).catch(()=>'');
    textCache.set(k,p);return p;
  }

  function view(ctx,params){
    const h=WSViews.h,I=n=>WSIcons.svg(n);
    const root=h('div',{class:'v2-lib'});
    const list=books();
    // External private reference: public catalogue rules are unchanged.
    // The owner-only UI is not an authorization boundary; Drive enforces access.
    const privateRef={title:'Abdominal Stomas and their Skin Disorders',
      meta:'Calum C. Lyon & Amanda J. Smith (eds.) · Martin Dunitz · 2001 · 228 PDF pages',
      url:'https://drive.google.com/file/d/1tic1gYj1HkWz97Diy522R3txW56Tm4zL/view',
      preview:'https://drive.google.com/file/d/1tic1gYj1HkWz97Diy522R3txW56Tm4zL/preview'};
    const privateVisible=()=>!!(window.RosterVersion&&ctx&&typeof ctx.user==='function'&&window.RosterVersion.isOwner(ctx.user()));
    function privateShelf(){
      if(!privateVisible())return null;
      const saved=getReaderPrefs(String(ctx.user().id||'')).pos;
      return h('section',{class:'v2-card v2-lib-private-shelf'},
        h('h2',null,'Private clinical references'),
        h('div',{class:'v2-lib-featured'},
          h('div',{class:'v2-lib-cover','aria-hidden':'true'},
            h('span',{class:'v2-lib-cover-kicker'},'CLINICAL ATLAS'),
            h('strong',null,'ABDOMINAL STOMAS AND THEIR SKIN DISORDERS'),
            h('span',{class:'v2-lib-cover-sub'},'An Atlas of Diagnosis and Management'),
            h('span',{class:'v2-lib-cover-author'},'Lyon & Smith')),
          h('div',{class:'v2-lib-featured-info'},
            h('h3',null,privateRef.title),
            h('p',{class:'v2-lib-meta'},'Calum C. Lyon & Amanda J. Smith (eds.)'),
            h('p',{class:'v2-lib-meta'},'Martin Dunitz · 2001'),
            h('p',{class:'v2-lib-meta'},'228 pages'),
            h('span',{class:'v2-lib-private-tag'},'Private access'),
            h('button',{type:'button',class:'ws-btn v2-lib-read',onclick:()=>showPrivate(true)},I('book'),'Continue reading'),
            h('p',{class:'ws-note'},saved?'Return to your last reading position.':'Start reading; your position will be tracked during this session.'),
            h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>showPrivate(false)},'Open book'))));
    }
    let closePrivate=null;
    function showPrivate(resume=false){
      if(!privateVisible()){showList();return;}
      if(closePrivate)closePrivate();
      const ownerId=String(ctx.user().id||'');
      const prefs=getReaderPrefs(ownerId);
      let resumePending=resume===true;
      let selected=Math.max(0,privateChapters.findIndex(c=>c[0]===prefs.last)),fontOffset=prefs.font,busy=false,storedHandle=null;
      let closed=false;
      const epoch=privateEpoch,authorized=()=>!closed&&privateVisible()&&epoch===privateEpoch&&String(ctx.user().id||'')===ownerId;
      const drive=window.StomaDriveReader;
      const r2=r2Endpoint();
      let cloudBusy=false,cloudReady=false,cloudSource=false;
      const title=h('h2',{class:'v2-native-title'},privateRef.title);
      const nav=h('nav',{class:'v2-native-nav','aria-label':'Book chapters'});
      const article=h('article',{class:'v2-card v2-native-article','aria-label':'Chapter text'});
      const shell=h('div',{class:'v2-native-shell'});
      const focus=h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-pressed':'false',onclick:()=>setFocus(!shell.classList.contains('v2-reader-focus'))},'Full screen');
      // Full screen reads like an e-reader: the menus and chapter list are hidden,
      // with only small corner icons (bookmark, day/night, settings, close) and the
      // reading percentage at the foot of the page.
      function setFocus(on){
        if(on&&!authorized())return;
        shell.classList.toggle('v2-reader-focus',on);
        focus.textContent=on?'Exit full screen':'Full screen';focus.setAttribute('aria-pressed',String(on));
        if(!on&&typeof kPanel!=='undefined')kPanel.hidden=true;
        try{
          if(on&&shell.requestFullscreen&&!document.fullscreenElement)shell.requestFullscreen({navigationUI:'hide'}).catch(()=>{});
          if(!on&&document.fullscreenElement)document.exitFullscreen().catch(()=>{});
        }catch(_){}
        if(on){shell.scrollTop=0;shell.classList.remove('v2-k-hide');}
        if(authorized())storeTabResume(ownerId,prefs,on);
        if(shell.isConnected&&!on)focus.focus({preventScroll:true});refreshReadingProgress();
      }
      // Leaving the browser's own full screen (back gesture, a stray key) keeps the reader in full screen; only ✕ (or Esc) closes it.
      const onFsChange=()=>{refreshReadingProgress();};
      document.addEventListener('fullscreenchange',onFsChange);
      shell.addEventListener('keydown',e=>{if(e.key==='Escape'&&shell.classList.contains('v2-reader-focus')&&!document.querySelector('dialog[open]')){e.preventDefault();setFocus(false);}});
      const imageDialog=h('dialog',{class:'v2-image-dialog','aria-label':'Enlarged source image'});
      const zoomImage=h('img',{alt:''});
      const zoomStage=h('div',{class:'v2-image-stage'},zoomImage);
      const zoomLabel=h('span',{'aria-live':'polite'},'100%');
      let zoom=100;
      function setZoom(value){zoom=Math.max(100,Math.min(300,value));zoomImage.style.width=zoom+'%';zoomLabel.textContent=zoom+'%';}
      function closeImage(){if(imageDialog.open)imageDialog.close();zoomImage.removeAttribute('src');}
      imageDialog.append(h('div',{class:'v2-image-tools'},
        h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>setZoom(zoom-25),'aria-label':'Zoom out'},'−'),
        zoomLabel,h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>setZoom(zoom+25),'aria-label':'Zoom in'},'+'),
        h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:closeImage},'Close image')),zoomStage);
      imageDialog.addEventListener('close',()=>zoomImage.removeAttribute('src'));
      imageDialog.addEventListener('cancel',()=>zoomImage.removeAttribute('src'));
      function enlarge(img){if(!authorized()||!privateData||imageDialog.open)return;zoomImage.src=img.src;zoomImage.alt=img.alt;setZoom(100);imageDialog.showModal();}
      closePrivate=()=>{
        if(closed)return;closed=true;document.removeEventListener('fullscreenchange',onFsChange);['wheel','touchstart','touchmove','scroll'].forEach(t=>window.removeEventListener(t,markScrolled,{capture:true}));closeImage();setFocus(false);article.replaceChildren();
        if(r2Request){r2Request.abort();r2Request=null;}
        readerCleanups.delete(closePrivate);
      };
      readerCleanups.add(closePrivate);
      const search=h('input',{type:'search',class:'v2-lib-q',placeholder:'Search chapters or book text…','aria-label':'Search book'});
      const status=h('p',{class:'ws-note',role:'status'});
      const prefNote=h('p',{class:'ws-note',role:'status'});
      const rememberPrefs=h('input',{type:'checkbox',checked:prefs.remember});
      rememberPrefs.addEventListener('change',()=>{
        if(!authorized())return;
        if(rememberPrefs.checked&&!window.confirm('Save your bookmarks, reading position, display settings, highlights and notes on this personal device? The book text itself is not saved by this option. Do not enable this on a shared clinic computer.')){rememberPrefs.checked=false;return;}
        prefs.remember=rememberPrefs.checked;
        const ok=saveReaderPrefs(ownerId,prefs);
        prefNote.textContent=ok?(prefs.remember?'Reading preferences saved on this device.':'Device history cleared; current session only.'):'Browser storage unavailable. Check site settings to clear saved preferences.';
        if(!ok&&prefs.remember){prefs.remember=false;rememberPrefs.checked=false;}
      });
      const bookmarks=h('select',{class:'v2-native-picker v2-bookmark-picker','aria-label':'Saved chapters'});
      bookmarks.addEventListener('change',()=>{const id=bookmarks.value;if(id.startsWith('pos:')){if(authorized())jumpToBookmark(id.slice(4));return;}const i=privateChapters.findIndex(c=>c[0]===id);if(i>=0&&authorized())open(i,true);});
      const bookmark=h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-pressed':'false',onclick:()=>{
        if(!authorized()||!privateData)return;
        const id=privateChapters[selected][0];
        prefs.marks=prefs.marks.includes(id)?prefs.marks.filter(x=>x!==id):[...prefs.marks,id];
        saveReaderPrefs(ownerId,prefs);updateBookmarks();
      }},'Bookmark chapter');
      function updateBookmarks(){
        const marked=prefs.marks.includes(privateChapters[selected][0]);
        bookmark.disabled=!privateData;bookmark.textContent=marked?'Remove bookmark':'Bookmark chapter';bookmark.setAttribute('aria-pressed',String(marked));
        const n=prefs.marks.length+prefs.bm.length;
        bookmarks.replaceChildren(h('option',{value:''},n?'Jump to bookmark ('+n+')':'No bookmarks yet'),
          ...privateChapters.filter(c=>prefs.marks.includes(c[0])).map(c=>h('option',{value:c[0]},c[1])),
          ...(privateData?prefs.bm.map(x=>h('option',{value:'pos:'+x.id},(BM_DOT[x.color]||'🔖')+' '+(x.note?x.note+' — ':'')+bmLabel(x))):[]));
        bookmarks.disabled=!privateData||!n;
        bookmarks.value='';
      }
      let sourceIndex=[],sourceTopics=[],indexedBook=null;
      function ensureVisionIndex(){
        if(!privateData)return false;
        if(indexedBook!==privateData){sourceIndex=referenceIndex(privateData);sourceTopics=referenceTopics(sourceIndex);indexedBook=privateData;}
        return true;
      }
      const searchResults=h('div',{class:'v2-atlas-results','aria-live':'polite'});
      const topicPicker=h('select',{class:'v2-native-picker v2-topic-picker','aria-label':'Complication topic index'});
      topicPicker.replaceChildren(h('option',{value:''},'Choose a topic A–Z'),...topics.map(t=>h('option',{value:t},t)));
      topicPicker.addEventListener('change',()=>{if(!authorized()||!topicPicker.value||!ensureVisionIndex())return;const item=sourceTopics.find(x=>x.label===topicPicker.value);const hits=referenceHits(sourceIndex,item?item.terms:[topicPicker.value]);const hit=hits.find(x=>privateChapters[x.ci][0]!=='index')||hits[0];if(hit){search.value=hit.matched[0];open(hit.ci,false);article.querySelector('[data-reader-page-index="'+hit.pi+'"]')?.scrollIntoView({block:'start'});}});
      const indexButton=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{if(!authorized())return;search.value='';topicPicker.value='';open(privateChapters.length-1,true);}},'Original book index');
      const topicBox=h('details',{class:'v2-drive-fallback v2-topic-box'},h('summary',null,'Complications A–Z'),h('p',{class:'ws-note'},'Topic shortcuts search the actual book; they are not a new clinical guideline.'),topicPicker,indexButton);
      const file=h('input',{type:'file',accept:'.json,application/json',hidden:true,'aria-label':'Choose private reader file'});
      const load=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>file.click()},'Select downloaded file');
      const remember=h('button',{type:'button',class:'ws-btn ws-btn-sm',hidden:!window.showOpenFilePicker,onclick:chooseRemembered},'Link file on personal device');
      const reopen=h('button',{type:'button',class:'ws-btn ws-btn-sm',hidden:true,onclick:openRemembered},'Reopen linked file');
      const forget=h('button',{type:'button',class:'ws-btn ws-btn-sm',hidden:true,onclick:async()=>{
        try{await handleStore('delete');storedHandle=null;reopen.hidden=forget.hidden=true;status.textContent='File shortcut removed.';}
        catch(e){status.textContent='Could not remove shortcut. Clear this site’s browser data.';}
      }},'Forget file shortcut');
      const download=h('a',{class:'ws-btn ws-btn-sm',href:'https://drive.google.com/uc?export=download&id=1b8GzoC21pKmE7aXpGJDoH7vfnKW9O_KV',target:'_blank',rel:'noopener noreferrer'},'Download book file');
      const cloudStatus=h('p',{class:'ws-note',role:'status'});
      const cloudConnect=h('button',{type:'button',class:'ws-btn v2-lib-read',disabled:true,onclick:connectCloud},'Open from Google Drive');
      const cloudPick=h('button',{type:'button',class:'ws-btn ws-btn-sm',hidden:true,onclick:selectCloudFile},'Select atlas in Drive');
      const cloudDisconnect=h('button',{type:'button',class:'ws-btn ws-btn-sm',hidden:true,onclick:()=>{
        if(!authorized())return;drive.disconnect();if(cloudSource)privateData=null;cloudSource=false;cloudPick.hidden=cloudDisconnect.hidden=true;cloudStatus.textContent='Google Drive disconnected.';open(selected,false);
      }},'Disconnect Drive');
      const setup=h('details',{class:'v2-drive-setup'},h('summary',null,'Google Drive setup'));
      const inputId=h('input',{type:'text',placeholder:'OAuth web client ID','aria-label':'OAuth web client ID',autocomplete:'off'});
      const inputKey=h('input',{type:'text',placeholder:'Restricted browser API key','aria-label':'Restricted browser API key',autocomplete:'off'});
      const inputProject=h('input',{type:'text',placeholder:'Google Cloud project number','aria-label':'Google Cloud project number',inputmode:'numeric',autocomplete:'off'});
      const saved=drive&&drive.config();if(saved){inputId.value=saved.clientId;inputKey.value=saved.apiKey;inputProject.value=saved.projectNumber;}
      setup.append(h('p',{class:'ws-note'},'One-time Google Cloud setup. These are public browser identifiers, not a client secret. Settings saved here apply to this browser only.'),
        inputId,inputKey,inputProject,
        h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:async()=>{
          if(!authorized()||cloudBusy)return;
          try{drive.saveConfig({clientId:inputId.value.trim(),apiKey:inputKey.value.trim(),projectNumber:inputProject.value.trim()});setup.open=false;await initCloud();}
          catch(e){cloudStatus.textContent=e.message;}
        }},'Save Drive configuration'),
        h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{
          if(!authorized()||cloudBusy)return;try{drive.clearConfig();cloudReady=false;cloudConnect.disabled=true;cloudPick.hidden=cloudDisconnect.hidden=true;inputId.value=inputKey.value=inputProject.value='';initCloud();}catch(e){cloudStatus.textContent=e.message;}
        }},'Clear local configuration'),
        h('a',{href:'https://github.com/jasonfenech118-ctrl/stoma-care-clinic/blob/main/docs/library/README.md#google-drive-connection',target:'_blank',rel:'noopener noreferrer'},'Setup instructions'));
      async function initCloud(){
        if(!authorized())return;
        if(!drive||!drive.config()){cloudConnect.disabled=true;cloudStatus.textContent='Google Drive is not configured yet. Open setup or use the local file option.';return;}
        cloudConnect.disabled=true;cloudStatus.textContent='Preparing secure Google Drive connection…';
        try{await drive.prepare();if(!authorized())return;cloudReady=true;cloudConnect.disabled=false;cloudStatus.textContent='Ready to connect to Google Drive.';}
        catch(e){if(authorized())cloudStatus.textContent=e.message+' Use the local file option if needed.';}
      }
      async function readCloud(access){
        const blob=await drive.fetchBook(access);if(!authorized())return;
        const ok=await loadCopy(blob);
        if(ok&&authorized()){cloudSource=true;cloudPick.hidden=true;cloudDisconnect.hidden=false;cloudStatus.textContent='Book loaded securely from Google Drive.';}
      }
      async function connectCloud(){
        if(!authorized()||!cloudReady||cloudBusy||busy)return;
        cloudBusy=true;cloudConnect.disabled=true;cloudStatus.textContent='Connecting to Google Drive…';
        try{const access=await drive.authorize(drive.config());if(!authorized())return;cloudDisconnect.hidden=false;cloudStatus.textContent='Loading enhanced atlas…';await readCloud(access);}
        catch(e){if(authorized()){cloudPick.hidden=!e.needsPicker;cloudStatus.textContent=e.message;}}
        finally{cloudBusy=false;if(authorized())cloudConnect.disabled=!cloudReady;}
      }
      async function selectCloudFile(){
        if(!authorized()||cloudBusy||busy)return;
        cloudBusy=true;cloudConnect.disabled=cloudPick.disabled=true;
        try{const access=await drive.authorize(drive.config());if(!authorized())return;await drive.pickBook(drive.config(),access);if(!authorized())return;cloudStatus.textContent='Loading selected atlas…';await readCloud(access);}
        catch(e){if(authorized())cloudStatus.textContent=e.message;}
        finally{cloudBusy=false;if(authorized()){cloudConnect.disabled=!cloudReady;cloudPick.disabled=false;}}
      }
      const r2Status=h('p',{class:'ws-note',role:'status'},r2?'Private library ready.':'Cloudflare library setup is pending. Local file reading remains available.');
      const r2Open=h('button',{type:'button',class:'ws-btn v2-lib-read',disabled:!r2,onclick:openR2},'Open private cloud book');
      async function openR2(){
        if(!r2||!authorized()||cloudBusy||busy||r2Request)return;
        cloudBusy=true;r2Open.disabled=true;r2Status.textContent='Loading private cloud book…';
        const controller=new AbortController();r2Request=controller;
        const timer=setTimeout(()=>controller.abort(),120000);
        try{
          const access=await ctx.libraryToken();if(!authorized())return;
          const response=await fetch(r2,{headers:{Authorization:'Bearer '+access},cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
          if(!authorized())return;
          if(!response.ok){
            const messages={
              'Library not configured':'Cloudflare configuration incomplete: check the Supabase key and R2 binding.',
              'Unable to verify sign-in':'Cloudflare could not verify the Supabase sign-in.',
              'Library unavailable':'Cloudflare could not read the private R2 object.',
              'Book has not been uploaded':'The configured book filename was not found in R2.',
              'Book access restricted':'This account is not permitted to open the private book.',
              'Sign in to Stoma Roster':'Sign in again to open the private book.',
              'Forbidden':'The gateway rejected the application origin.',
              'Not found':'The configured gateway route was not found.'
            };
            let detail='';
            try{if((response.headers.get('content-type')||'').includes('text/plain'))detail=(await response.text()).trim();}catch(_){}
            const message=Object.prototype.hasOwnProperty.call(messages,detail)?messages[detail]:response.status===404?'The private book or gateway route was not found.':response.status===401||response.status===403?'Sign in again or check library access.':'Private cloud library is unavailable.';
            throw Error(message+' (HTTP '+response.status+')');
          }
          const size=Number(response.headers.get('content-length')||0);if(size>80000000)throw Error('Book file is too large.');
          const blob=await response.blob();if(!authorized())return;
          const loaded=await loadCopy(blob);if(authorized()){if(loaded){r2Status.textContent='Book loaded from private Cloudflare storage.';r2Open.textContent='Reload cloud book';}else r2Status.textContent='Cloud book received, but the reading copy could not be opened. Check Troubleshooting.';}
        }catch(e){if(authorized())r2Status.textContent=(e.name==='AbortError'?'Cloud loading timed out.':e.message)+' Use the local file fallback if needed.';}
        finally{clearTimeout(timer);if(r2Request===controller)r2Request=null;cloudBusy=false;if(authorized())r2Open.disabled=false;}
      }
      const r2Panel=h('section',{class:'v2-card v2-drive-panel','aria-label':'Private Cloudflare library'},h('div',{class:'v2-drive-row'},r2Open),r2Status);
      const cloudPanel=h('section',{class:'v2-card v2-drive-panel','aria-label':'Private Google Drive connection'},
        h('div',{class:'v2-drive-row'},cloudConnect,cloudPick,cloudDisconnect),cloudStatus,setup);
      /* ---- Reading comfort: theme, line spacing, column width ---- */
      function applyDisplay(){
        article.classList.remove('v2-t-light','v2-t-sepia','v2-t-dark');article.classList.add('v2-t-'+prefs.theme);
        article.dataset.spacing=prefs.spacing;article.dataset.width=prefs.width;
        shell.dataset.width=prefs.width;shell.dataset.theme=prefs.theme;shell.dataset.flow=prefs.flow;
        shell.style.setProperty('--reader-dim',String((100-prefs.brightness)/100));
        if(typeof displayBox!=='undefined')displayBox.querySelectorAll('select').forEach(sel=>{const k={'Page colour':'theme','Text width':'width','Line spacing':'spacing'}[sel.getAttribute('aria-label')];if(k)sel.value=prefs[k];});
        if(typeof kSync==='function')kSync();
      }
      const displayChoice=(name,label,options)=>{
        const sel=h('select',{class:'v2-native-picker v2-display-select','aria-label':label});
        sel.replaceChildren(...options.map(([v,t])=>h('option',{value:v},t)));sel.value=prefs[name];
        sel.addEventListener('change',()=>{if(!authorized())return;prefs[name]=sel.value;saveReaderPrefs(ownerId,prefs);applyDisplay();refreshReadingProgress();});
        return h('label',{class:'v2-display-row'},h('span',null,label),sel);
      };
      const displayBox=h('details',{class:'v2-display-box'},h('summary',{class:'ws-btn ws-btn-sm'},'Display'),
        h('div',{class:'v2-display-panel'},
          displayChoice('theme','Page colour',[['light','Light'],['sepia','Sepia'],['dark','Dark']]),
          displayChoice('spacing','Line spacing',[['normal','Normal'],['relaxed','Relaxed'],['loose','Extra']]),
          displayChoice('width','Text width',[['narrow','Narrow'],['medium','Medium'],['wide','Wide'],['full','Full width']]),
          h('p',{class:'ws-note'},'Change chapter with the ← → keys, or swipe left / right on a phone or tablet. In Full screen, tap the right or left side to turn pages and the middle to show the icons.')));
      const onDocClick=e=>{if(displayBox.open&&!displayBox.contains(e.target))displayBox.open=false;};
      document.addEventListener('click',onDocClick);

      /* ---- Where to jump after a chapter is drawn ---- */
      let pendingJump=null,lastOpenAt=-1e9,lastTurnAt=-1e9,userScrolled=false;
      let visionJump=params?.atlas===true?{chapter:params.chapter,page:params.page,term:params.term}:null;
      const blockEl=(pi,bi)=>article.querySelector('[data-p="'+pi+'"][data-b="'+bi+'"]');
      function flash(el){if(!el)return;el.classList.remove('v2-flash');void el.offsetWidth;el.classList.add('v2-flash');setTimeout(()=>el.classList.remove('v2-flash'),2200);}
      function runJump(){
        const j=pendingJump;pendingJump=null;if(!j)return;
        const el=blockEl(j.p,j.b);if(!el)return;
        let target=el;
        if(Number.isInteger(j.m)){const mk=el.querySelector('mark[data-m="'+j.m+'"]');if(mk){article.querySelectorAll('mark.v2-mark-current').forEach(x=>x.classList.remove('v2-mark-current'));mk.classList.add('v2-mark-current');target=mk;}}
        if(j.hl){const sp=el.querySelector('[data-hl="'+j.hl+'"]');if(sp)target=sp;}
        target.scrollIntoView({block:j.align||'center'});
        if(j.flash!==false)flash(target===el?el:target);
      }

      /* ---- Continue from the last visible reading block, not the furthest page ---- */
      // Order of a position in the book, for the furthest page read (Resume reading).
      function posKey(x){if(!x)return -1;const ci=privateChapters.findIndex(c=>c[0]===x.ch);return ci<0?-1:ci*1e8+x.p*1e4+x.b;}
      function savePosition(){
        if(resumePending||!privateData||!authorized()||!root.isConnected)return;
        const focusOn=shell.classList.contains('v2-reader-focus');
        const top=focusOn?52:Math.max(0,progress.getBoundingClientRect().bottom+8);
        const bottom=window.innerHeight-(focusOn?64:12);
        const rect=article.getBoundingClientRect();
        // Do not replace the saved position while the reader is above the text,
        // in its menus, or after navigating to a different workspace.
        if(top>=bottom||rect.top>top+12||rect.bottom<=top+4)return;
        const el=[...article.querySelectorAll('[data-p][data-b]')].find(x=>{
          const r=x.getBoundingClientRect();return r.bottom>top+4&&r.top<bottom;
        });
        if(!el)return;
        const pos={ch:privateChapters[selected][0],p:Number(el.dataset.p),b:Number(el.dataset.b)};
        if(!nat(pos.p)||!nat(pos.b)||!privateData.chapters[selected]?.pages[pos.p]?.blocks[pos.b])return;
        if(prefs.pos&&prefs.pos.ch===pos.ch&&prefs.pos.p===pos.p&&prefs.pos.b===pos.b){storeTabResume(ownerId,prefs,focusOn);return;}
        prefs.pos=pos;if(posKey(pos)>posKey(prefs.far))prefs.far=pos;
        saveReaderPrefs(ownerId,prefs);storeTabResume(ownerId,prefs,focusOn);syncResume();
      }

      /* ---- Highlights and the owner's notes ---- */
      const hlId=()=>Math.random().toString(36).slice(2,10)+Date.now().toString(36).slice(-4);
      const chapterHls=id=>prefs.hl.filter(x=>x.ch===id);
      const hlBar=h('div',{class:'v2-hl-bar',hidden:true,role:'toolbar','aria-label':'Highlight selected text'});
      let selection=null;
      function readSelection(){
        const sel=window.getSelection&&window.getSelection();
        if(!sel||sel.isCollapsed||!sel.rangeCount)return null;
        const r=sel.getRangeAt(0);
        const startBlock=(r.startContainer.nodeType===1?r.startContainer:r.startContainer.parentElement)?.closest('[data-p][data-text]');
        const endBlock=(r.endContainer.nodeType===1?r.endContainer:r.endContainer.parentElement)?.closest('[data-p][data-text]');
        if(!startBlock||!article.contains(startBlock))return null;
        if(startBlock!==endBlock)return {split:true,rect:r.getBoundingClientRect()};
        const pre=document.createRange();pre.selectNodeContents(startBlock);pre.setEnd(r.startContainer,r.startOffset);
        let s=pre.toString().length,e=s+r.toString().length;
        const text=startBlock.textContent;
        while(s<e&&/\s/.test(text[s]))s++;while(e>s&&/\s/.test(text[e-1]))e--;
        if(e<=s)return null;
        const offsets=startBlock._readerOffsets;if(offsets){s=offsets[s];e=offsets[e];}
        if(!nat(s)||!nat(e)||e<=s)return null;
        return {p:Number(startBlock.dataset.p),b:Number(startBlock.dataset.b),s,e,rect:r.getBoundingClientRect()};
      }
      function showHlBar(){
        if(!authorized()||!privateData){hlBar.hidden=true;return;}
        selection=readSelection();
        if(!selection){hlBar.hidden=true;return;}
        hlBar.replaceChildren(...(selection.split?[h('span',{class:'v2-hl-tip'},'Select within one paragraph to highlight')]:
          [h('button',{type:'button',class:'ws-btn ws-btn-sm',onmousedown:e=>e.preventDefault(),onclick:()=>addHighlight(false)},'Highlight'),
           h('button',{type:'button',class:'ws-btn ws-btn-sm',onmousedown:e=>e.preventDefault(),onclick:()=>addHighlight(true)},'Highlight + note')]));
        const r=selection.rect;hlBar.hidden=false;
        const w=hlBar.offsetWidth||220,top=r.top>70?r.top-46:r.bottom+8;
        hlBar.style.top=Math.max(8,Math.min(window.innerHeight-50,top))+'px';
        hlBar.style.left=Math.max(8,Math.min(window.innerWidth-w-8,r.left+r.width/2-w/2))+'px';
      }
      let selTimer=0;
      const onSelection=()=>{clearTimeout(selTimer);selTimer=setTimeout(showHlBar,180);};
      document.addEventListener('selectionchange',onSelection);
      function redrawBlock(pi,bi){
        const el=blockEl(pi,bi);if(!el||!privateData)return;
        const b=privateData.chapters[selected].pages[pi].blocks[bi];
        const raw=search.value.trim().toLowerCase(),q=raw.length>=2?raw:'';
        el.replaceWith(drawText(b,pi,bi,q));
      }
      function addHighlight(withNote){
        const sel=selection;hlBar.hidden=true;
        if(!sel||sel.split||!authorized()||!privateData)return;
        const item={id:hlId(),ch:privateChapters[selected][0],p:sel.p,b:sel.b,s:sel.s,e:sel.e,note:'',at:Date.now()};
        prefs.hl=prefs.hl.filter(x=>!(x.ch===item.ch&&x.p===item.p&&x.b===item.b&&x.s<item.e&&x.e>item.s));
        prefs.hl.push(item);saveReaderPrefs(ownerId,prefs);
        try{window.getSelection().removeAllRanges();}catch(_){}
        redrawBlock(sel.p,sel.b);renderHighlights();
        if(withNote)editHighlight(item.id);
      }
      const noteDialog=h('dialog',{class:'v2-image-dialog v2-note-dialog','aria-label':'Highlight note'});
      const noteQuote=h('blockquote',{class:'v2-note-quote'});
      const noteText=h('textarea',{rows:'5',maxlength:'2000','aria-label':'Your note',placeholder:'Your own note (optional)'});
      let noteFor=null;
      noteDialog.append(h('h3',null,'Highlight'),noteQuote,noteText,
        h('div',{class:'v2-image-tools'},
          h('button',{type:'button',class:'ws-btn ws-btn-sm v2-lib-read',onclick:()=>{
            const it=prefs.hl.find(x=>x.id===noteFor);
            if(it&&authorized()){it.note=noteText.value.slice(0,2000);saveReaderPrefs(ownerId,prefs);if(it.ch===privateChapters[selected][0])redrawBlock(it.p,it.b);renderHighlights();}
            noteDialog.close();
          }},'Save note'),
          h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{
            const it=prefs.hl.find(x=>x.id===noteFor);
            if(it&&authorized()&&window.confirm('Remove this highlight'+(it.note?' and its note':'')+'?')){prefs.hl=prefs.hl.filter(x=>x.id!==it.id);saveReaderPrefs(ownerId,prefs);if(it.ch===privateChapters[selected][0])redrawBlock(it.p,it.b);renderHighlights();noteDialog.close();}
          }},'Remove highlight'),
          h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>noteDialog.close()},'Cancel')));
      noteDialog.addEventListener('close',()=>{noteFor=null;});
      function hlExcerpt(it,max){
        const ci=privateChapters.findIndex(c=>c[0]===it.ch);
        const b=privateData&&privateData.chapters[ci]&&privateData.chapters[ci].pages[it.p]&&privateData.chapters[ci].pages[it.p].blocks[it.b];
        const t=b&&typeof b.text==='string'?b.text.slice(it.s,it.e).replace(/\s+/g,' '):'';
        return t.length>max?t.slice(0,max-1)+'…':t;
      }
      function editHighlight(id){
        const it=prefs.hl.find(x=>x.id===id);if(!it||!authorized()||noteDialog.open)return;
        noteFor=id;noteQuote.textContent=hlExcerpt(it,400)||'(text not loaded)';noteText.value=it.note||'';
        noteDialog.showModal();noteText.focus();
      }
      article.addEventListener('click',e=>{
        const sp=e.target.closest&&e.target.closest('.v2-hl');
        if(!sp||!article.contains(sp))return;
        const sel=window.getSelection&&window.getSelection();if(sel&&!sel.isCollapsed)return;
        editHighlight(sp.dataset.hl);
      });
      article.addEventListener('keydown',e=>{const sp=e.target.closest&&e.target.closest('.v2-hl');if(sp&&(e.key==='Enter'||e.key===' ')){e.preventDefault();editHighlight(sp.dataset.hl);}});
      const hlCount=h('span',null,'0');
      const hlList=h('div',{class:'v2-hl-list'});
      const hlBox=h('details',{class:'v2-drive-fallback v2-hl-box'},h('summary',null,'My highlights & notes (',hlCount,')'),hlList);
      function renderHighlights(){
        hlCount.textContent=String(prefs.hl.length);
        const order=new Map(privateChapters.map((c,i)=>[c[0],i]));
        const items=prefs.hl.slice().sort((a,b)=>order.get(a.ch)-order.get(b.ch)||a.p-b.p||a.b-b.b||a.s-b.s);
        hlList.replaceChildren(
          !items.length?h('p',{class:'ws-note'},'Select words in the text, then choose Highlight. Tap a highlight to add a note or remove it.'):null,
          !prefs.remember&&items.length?h('p',{class:'ws-note'},'These stay until you reload. To keep them, tick “Remember reading preferences” below (personal device only).'):null,
          ...items.map(it=>{
            const ci=order.get(it.ch);
            return h('button',{type:'button',class:'v2-lib-link v2-hl-item',onclick:()=>{
              if(!authorized()||!privateData)return;
              pendingJump={p:it.p,b:it.b,hl:it.id};
              if(ci===selected)runJump();else open(ci,false);
            }},h('span',{class:'v2-hl-where'},privateChapters[ci][1]),
              h('span',{class:'v2-hl-text'},'“'+(hlExcerpt(it,120)||'…')+'”'),
              it.note?h('span',{class:'v2-hl-noteline'},'Note: '+(it.note.length>120?it.note.slice(0,119)+'…':it.note)):null);
          }));
      }

      /* ---- Figures of the chapter ---- */
      const galleryDialog=h('dialog',{class:'v2-image-dialog v2-gallery-dialog','aria-label':'Figures in this chapter'});
      const galleryGrid=h('div',{class:'v2-gallery-grid'});
      const galleryTitle=h('h3',null,'Figures');
      galleryDialog.append(h('div',{class:'v2-image-tools'},galleryTitle,h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>galleryDialog.close()},'Close')),galleryGrid);
      galleryDialog.addEventListener('close',()=>galleryGrid.replaceChildren());
      const figuresButton=h('button',{type:'button',class:'ws-btn ws-btn-sm',disabled:true,onclick:()=>{
        if(!authorized()||!privateData||galleryDialog.open)return;
        const figs=chapterFigures(privateData.chapters[selected]);
        galleryTitle.textContent='Figures · '+privateChapters[selected][1]+' ('+figs.length+')';
        galleryGrid.replaceChildren(...(figs.length?figs.map(f=>{
          const img=h('img',{src:'data:image/jpeg;base64,'+f.jpeg,alt:(f.caption||'Figure')+' · reader page '+f.page,loading:'lazy',decoding:'async'});
          return h('figure',{class:'v2-gallery-item'},
            h('button',{type:'button',class:'v2-gallery-thumb','aria-label':'Enlarge figure on reader page '+f.page,onclick:()=>{galleryDialog.close();enlarge(img);}},img),
            h('figcaption',null,h('span',{class:'v2-hl-where'},(f.kind==='source'?'Original table or diagram · ':'')+'Reader page '+f.page),f.caption?h('span',null,f.caption.length>220?f.caption.slice(0,219)+'…':f.caption):null,
              h('button',{type:'button',class:'v2-lib-link',onclick:()=>{galleryDialog.close();pendingJump={p:f.pi,b:f.bi};runJump();}},'Show in text')));
        }):[h('p',{class:'ws-note'},'This chapter has no figures.')]));
        galleryDialog.showModal();
      }},'Figures');

      /* ---- Turn chapters with the arrow keys or a swipe ---- */
      const typing=t=>t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      const onKey=e=>{
        if(!root.isConnected||!privateData||!authorized()||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||typing(e.target))return;
        if(document.querySelector('dialog[open]'))return;
        if(shell.classList.contains('v2-reader-focus')&&['ArrowLeft','ArrowRight','PageDown','PageUp'].includes(e.key)){e.preventDefault();turnPage(e.key==='ArrowRight'||e.key==='PageDown'?1:-1);return;}
        if(e.key==='ArrowLeft'&&selected>0){e.preventDefault();open(selected-1,true);}
        else if(e.key==='ArrowRight'&&selected<privateChapters.length-1){e.preventDefault();open(selected+1,true);}
      };
      document.addEventListener('keydown',onKey);
      let touch=null;
      article.addEventListener('touchstart',e=>{touch=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY,t:Date.now()}:null;},{passive:true});
      article.addEventListener('touchend',e=>{
        const t0=touch;touch=null;if(!t0||!privateData||!authorized()||!e.changedTouches.length)return;
        const sel=window.getSelection&&window.getSelection();if(sel&&!sel.isCollapsed)return;
        const dx=e.changedTouches[0].clientX-t0.x,dy=e.changedTouches[0].clientY-t0.y;
        const fs=shell.classList.contains('v2-reader-focus');
        if(Date.now()-t0.t>700||Math.abs(dx)<(fs?50:90)||Math.abs(dy)>Math.abs(dx)*0.6)return;
        if(e.target.closest&&e.target.closest('.v2-image-open,details'))return;
        if(shell.classList.contains('v2-reader-focus')){turnPage(dx<0?1:-1);return;}
        if(dx<0&&selected<privateChapters.length-1)open(selected+1,true);else if(dx>0&&selected>0)open(selected-1,true);
      },{passive:true});

      /* ---- Keep a copy on this personal device for fast opening ---- */
      const copyKey='atlas:'+ownerId;
      let lastBlob=null,copyFrom='';
      const keepCopy=h('input',{type:'checkbox'});
      const copyNote=h('p',{class:'ws-note',role:'status'});
      keepCopy.addEventListener('change',async()=>{
        if(!authorized())return;
        if(keepCopy.checked){
          if(!window.confirm('Keep a copy of the book in this browser so it opens in seconds next time?\n\nOnly do this on your own personal device, never on a shared clinic computer. You can remove it here at any time.')){keepCopy.checked=false;return;}
          if(!lastBlob){copyNote.textContent='The copy will be kept as soon as the book has loaded.';return;}
          try{await copyStore('put',copyKey,{owner:ownerId,blob:lastBlob,saved:Date.now()});copyNote.textContent='A copy is kept on this device; next time the book opens straight away.';}
          catch(_){keepCopy.checked=false;copyNote.textContent='This browser could not keep a copy (storage full or blocked).';}
        }else{
          try{await copyStore('delete',copyKey);copyNote.textContent='The copy was removed from this device.';}
          catch(_){copyNote.textContent='Could not remove the copy. Clear this site’s browser data.';}
        }
      });
      const onReaderPageHide=()=>{if(authorized()&&root.isConnected){savePosition();storeTabResume(ownerId,prefs,shell.classList.contains('v2-reader-focus'));}};
      window.addEventListener('pagehide',onReaderPageHide);
      const onExit=()=>{window.removeEventListener('pagehide',onReaderPageHide);document.removeEventListener('click',onDocClick);document.removeEventListener('selectionchange',onSelection);document.removeEventListener('keydown',onKey);savePosition();hlBar.hidden=true;if(noteDialog.open)noteDialog.close();if(galleryDialog.open)galleryDialog.close();lastBlob=null;};
      const oldCloseReader=closePrivate;readerCleanups.delete(oldCloseReader);
      closePrivate=()=>{onExit();oldCloseReader();};
      readerCleanups.add(closePrivate);
      function drawText(b,pi,bi,q){
        const tag=b.kind==='heading'?'h2':b.kind==='caption'?'figcaption':'p';
        const hls=chapterHls(privateChapters[selected][0]).filter(x=>x.p===pi&&x.b===bi);
        return textRuns(h,tag,{dataset:{p:pi,b:bi,text:'1'}},b.text,q,hls);
      }
      const prev=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>open(selected-1,true)},I('chevronLeft'),'Previous');
      const next=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>open(selected+1,true)},'Next',I('chevronRight'));
      const label=h('span',{class:'v2-lib-meta','aria-live':'polite'});
      function resize(delta){
        if(!authorized())return;
        fontOffset=Math.max(-3,Math.min(7,fontOffset+delta));
        article.style.setProperty('--reading-adjust',fontOffset+'px');
        prefs.font=fontOffset;saveReaderPrefs(ownerId,prefs);
        refreshReadingProgress();
      }
      const bookValue=h('strong',null,'—'),chapterValue=h('strong',null,'—');
      const bookBar=h('progress',{max:100,'aria-label':'Book reading position'});
      const chapterBar=h('progress',{max:100,'aria-label':'Chapter reading position'});
      const progress=h('div',{class:'v2-native-progress'},
        h('div',{class:'v2-native-meter'},h('div',{class:'v2-native-meter-label'},h('span',null,'Book progress'),bookValue),bookBar),
        h('div',{class:'v2-native-meter'},h('div',{class:'v2-native-meter-label'},h('span',null,'Chapter progress'),chapterValue),chapterBar));
      function updateProgress(){
        if(!privateData||!privateVisible()){
          bookValue.textContent=chapterValue.textContent='—';
          bookBar.removeAttribute('value');chapterBar.removeAttribute('value');
          return;
        }
        const rect=article.getBoundingClientRect();
        // Keep clear of the mobile bottom navigation and sticky progress bar.
        // In full screen the progress bar and bottom navigation are hidden; only the small footer remains.
        const focusOn=shell.classList.contains('v2-reader-focus');
        const usable=Math.max(1,window.innerHeight-(focusOn?32:window.matchMedia('(max-width:760px)').matches?85:12));
        const top=focusOn?8:Math.max(0,progress.getBoundingClientRect().bottom+8);
        const travel=rect.height-Math.max(1,usable-top);
        const fraction=rect.top>=usable?0:travel<=0?(rect.bottom<=usable?1:0):clamp01((top-rect.top)/travel);
        const p=readingProgress(privateData.chapters.map(c=>c.pages.length),selected,fraction);
        if(!p)return;
        bookValue.textContent=p.book+'% · '+(100-p.book)+'% left';
        chapterValue.textContent=p.chapter+'% · '+(100-p.chapter)+'% left';
        bookBar.value=p.book;chapterBar.value=p.chapter;
        syncResume();
        kFoot.textContent=privateChapters[selected][1]+' · '+p.book+'% of book · '+p.chapter+'% of chapter';
        // Continuous reading: at the end of a chapter the next one follows on.
        if(prefs.flow==='book'&&fraction>=1&&rect.bottom<=usable+2&&selected<privateChapters.length-1&&performance.now()-lastOpenAt>900&&performance.now()-lastTurnAt>800&&userScrolled){
          userScrolled=false;open(selected+1,false);
          if(shell.classList.contains('v2-reader-focus'))shell.scrollTop=0;else article.scrollIntoView({block:'start'});
        }
        savePosition();
      }
      progress.addEventListener('readingprogress',updateProgress);
      // Image decoding and expanding source tables can change chapter height.
      article.addEventListener('load',refreshReadingProgress,true);
      article.addEventListener('toggle',refreshReadingProgress,true);
      const smaller=h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-label':'Decrease reading text size',onclick:()=>resize(-1)},'A−');
      const larger=h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-label':'Increase reading text size',onclick:()=>resize(1)},'A+');
      const links=privateChapters.map((c,i)=>h('button',{type:'button',class:'v2-lib-link',onclick:()=>open(i,true)},c[1]));
      const picker=h('select',{class:'v2-native-picker','aria-label':'Choose chapter'});
      picker.addEventListener('change',()=>open(Number(picker.value),true));
      function renderNav(){
        const raw=search.value.trim().toLowerCase(),q=raw.length>=2?raw:'';
        const matching=[];const hits=[];
        nav.replaceChildren(...links.map((b,i)=>{
          const c=privateChapters[i],data=privateData&&privateData.chapters[i];
          const count=matchCount(data,q);
          const hit=!q||c[1].toLowerCase().includes(q)||count>0;
          if(q&&hit)hits.push({i,count});
          if(!hit)return null;
          matching.push(i);
          if(i===selected)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
          return b;
        }).filter(Boolean));
        if(!nav.children.length)nav.append(h('p',{class:'ws-note'},'No matching chapters.'));
        const choices=matching.includes(selected)?matching:[selected,...matching];
        picker.replaceChildren(...choices.map(i=>h('option',{value:i},privateChapters[i][1])));
        picker.value=String(selected);
        searchResults.replaceChildren();
        if(q&&privateData){
          const LIMIT=150,{out,total}=searchSnippets(privateData,q,LIMIT);
          searchResults.append(h('p',{class:'ws-note'},total?total+' match'+(total===1?'':'es')+' in '+hits.filter(x=>x.count).length+' chapter(s)'+(total>LIMIT?' · first '+LIMIT+' shown':''):'No matches in this book.'));
          let lastCi=-1;
          for(const r of out){
            if(r.ci!==lastCi){lastCi=r.ci;const n=(hits.find(x=>x.i===r.ci)||{}).count||0;searchResults.append(h('h4',{class:'v2-snip-head'},privateChapters[r.ci][1]+' · '+n));}
            searchResults.append(h('button',{type:'button',class:'v2-lib-link v2-snip',onclick:()=>{
              if(!authorized())return;pendingJump={p:r.pi,b:r.bi,m:r.k};
              if(r.ci===selected)runJump();else open(r.ci,false);
            }},h('span',{class:'v2-hl-where'},'Reader page '+r.page),h('span',null,r.before,h('mark',null,r.match),r.after)));
          }
        }
      }
      function open(i,scroll){
        if(!authorized())return;
        lastOpenAt=performance.now();
        selected=Math.max(0,Math.min(privateChapters.length-1,i));
        if(privateData){prefs.last=privateChapters[selected][0];saveReaderPrefs(ownerId,prefs);}
        updateBookmarks();topicPicker.disabled=indexButton.disabled=!privateData;
        prev.disabled=!privateData||selected===0;next.disabled=!privateData||selected===privateChapters.length-1;
        label.textContent=(selected+1)+' / '+privateChapters.length;
        renderNav();
        const c=privateChapters[selected],raw=search.value.trim().toLowerCase(),q=raw.length>=2?raw:'';
        const heading=h('h1',null,c[1]);
        if(!privateData){
          article.replaceChildren(heading,h('div',{class:'v2-native-empty'},
            h('h3',null,'Load book'),
            h('p',null,'The private cloud reader loads the book automatically. If it cannot connect, retry above or open Troubleshooting for alternative access.')));
        }else{
          const data=privateData.chapters[selected],nodes=[heading];
          for(const [pageIndex,page] of data.pages.entries()){
            nodes.push(h('div',{class:'v2-reader-page-anchor',dataset:{readerPageIndex:pageIndex}},'Reader page '+page.page));
            for(const [blockIndex,b] of page.blocks.entries()){
              if(b.kind==='figure'||b.kind==='source'){
                const img=h('img',{src:'data:image/jpeg;base64,'+b.jpeg,alt:'Source figure, reader page '+page.page,loading:'lazy',decoding:'async'});
                const imageButton=h('button',{type:'button',class:'v2-image-open','aria-label':'Enlarge source image on reader page '+page.page,onclick:()=>enlarge(img)},img,h('span',null,'Enlarge image'));
                const at={p:pageIndex,b:blockIndex};
                nodes.push(b.kind==='source'?h('details',{class:'v2-native-source',dataset:at},h('summary',null,'View original table or diagram · reader page '+page.page),imageButton):h('figure',{dataset:at},imageButton));
              }else nodes.push(drawText(b,pageIndex,blockIndex,q));
            }
          }
          article.replaceChildren(...nodes);paintBookmarks();
        }
        figuresButton.disabled=!privateData;
        if(privateData){const n=chapterFigures(privateData.chapters[selected]).length;figuresButton.textContent='Figures ('+n+')';}
        article.style.setProperty('--reading-adjust',fontOffset+'px');
        applyDisplay();hlBar.hidden=true;
        if(pendingJump&&privateData)runJump();
        else if(scroll)article.scrollIntoView({block:'start',behavior:'auto'});
        refreshReadingProgress();
      }
      function jumpFromVision(){
        if(!visionJump||!privateData||!authorized())return;
        const j=visionJump;visionJump=null;
        if(!Number.isInteger(j.chapter)||!privateData.chapters[j.chapter]||!Number.isInteger(j.page)||!privateData.chapters[j.chapter].pages[j.page])return;
        search.value=typeof j.term==='string'?j.term.slice(0,300):'';open(j.chapter,false);
        requestAnimationFrame(()=>{if(authorized()&&root.isConnected)article.querySelector('[data-reader-page-index="'+j.page+'"]')?.scrollIntoView({block:'start'});});
      }
      async function loadCopy(chosen,source){
        if(!chosen||busy||!authorized())return false;
        busy=true;status.textContent='Opening reading copy…';load.disabled=remember.disabled=reopen.disabled=true;
        try{
          if(chosen.size>80000000)throw Error('Reader file is too large.');
          const d=JSON.parse(await chosen.text());if(!validPrivate(d))throw Error('Choose the Stoma_Library_Clinical_Atlas_Enhanced.reader.json file, not the PDF.');
          if(!authorized())return false;
          privateData=d;cloudSource=false;lastBlob=chosen;copyFrom=source||'';status.textContent='Book ready · private browser session';ensureVisionIndex();topicPicker.replaceChildren(h('option',{value:''},'Choose a topic A–Z'),...sourceTopics.map(t=>h('option',{value:t.label},t.label)));
          if(keepCopy.checked&&source!=='device'){copyStore('put',copyKey,{owner:ownerId,blob:chosen,saved:Date.now()}).then(()=>{if(authorized())copyNote.textContent='A copy is kept on this device; next time the book opens straight away.';}).catch(()=>{if(authorized())copyNote.textContent='This browser could not keep a copy (storage full or blocked).';});}
          // Resume at the paragraph where reading stopped.
          const pos=prefs.pos,ci=pos?privateChapters.findIndex(c=>c[0]===pos.ch):-1;
          if(ci>=0&&d.chapters[ci].pages[pos.p]&&d.chapters[ci].pages[pos.p].blocks[pos.b]){selected=ci;pendingJump={p:pos.p,b:pos.b,align:'start',flash:false};status.textContent='Book ready · resumed where you stopped';}
          renderHighlights();open(selected,false);jumpFromVision();if(resumePending&&authorized()&&root.isConnected)resumeReading();return true;
        }catch(e){if(authorized())status.textContent=e.message||'Could not open reading copy.';return false;}
        finally{busy=false;load.disabled=remember.disabled=reopen.disabled=false;file.value='';}
      }
      async function chooseRemembered(){
        if(!authorized()||busy||!window.showOpenFilePicker)return;
        if(!window.confirm('Only use this on your personal device. Remember a shortcut to the downloaded book file? The book itself is not copied into browser storage.'))return;
        try{
          const [handle]=await window.showOpenFilePicker({multiple:false,types:[{description:'Stoma Library reader file',accept:{'application/json':['.json']}}]});
          if(!handle||!authorized())return;
          if(await loadCopy(await handle.getFile())&&authorized()){
            storedHandle=handle;await handleStore('put',handle);
            if(authorized()){reopen.hidden=forget.hidden=false;status.textContent='Book ready · local file shortcut linked';}
          }
        }catch(e){if(authorized()&&e.name!=='AbortError')status.textContent='Could not link file. Use Select downloaded file instead.';}
      }
      async function openRemembered(){
        if(!storedHandle||!authorized()||busy)return;
        try{
          const permission=await storedHandle.requestPermission({mode:'read'});
          if(permission!=='granted')throw Error('Permission not granted');
          await loadCopy(await storedHandle.getFile());
        }catch(e){if(authorized())status.textContent='Linked file unavailable. Select the downloaded JSON file again.';}
      }
      async function restoreHandle(){
        if(!window.showOpenFilePicker||!window.indexedDB||!authorized())return;
        try{
          const handle=await handleStore('get');if(!handle||!authorized())return;
          storedHandle=handle;reopen.hidden=forget.hidden=false;
          if(!privateData&&!busy&&await handle.queryPermission({mode:'read'})==='granted'&&authorized()){
            await loadCopy(await handle.getFile());
          }else if(!privateData&&!busy){status.textContent='Linked file found. Select Reopen linked file to allow access.';}
        }catch(e){/* unsupported or cleared local storage; ordinary file selection still works */}
      }
      file.addEventListener('change',()=>loadCopy(file.files&&file.files[0]));
      let searchTimer=0;
      search.addEventListener('input',()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{if(!authorized())return;topicPicker.value='';const y=window.scrollY;open(selected,false);window.scrollTo(0,y);},220);});
      const troubleshooting=h('details',{class:'v2-drive-fallback v2-reader-troubleshoot'},h('summary',null,'Troubleshooting and alternative access'),
          h('details',{class:'v2-drive-fallback',ontoggle:e=>{if(e.currentTarget.open&&!cloudReady)initCloud();}},h('summary',null,'Alternative Google Drive connection'),cloudPanel),
          h('details',{class:'v2-drive-fallback',ontoggle:e=>{if(e.currentTarget.open)restoreHandle();}},h('summary',null,'Local file fallback'),h('div',{class:'v2-native-tools'},file,download,load,remember,reopen,forget,status)));
      /* ---- Full-screen (e-reader) chrome ---- */
      const kIcon=(label,txt,fn)=>h('button',{type:'button',class:'v2-k-btn','aria-label':label,title:label,onclick:fn},txt);
      const kToast=h('div',{class:'v2-k-toast',role:'status','aria-live':'polite',hidden:true});
      let kToastTimer=0;
      const toast=t=>{kToast.textContent=t;kToast.hidden=false;clearTimeout(kToastTimer);kToastTimer=setTimeout(()=>{kToast.hidden=true;},1800);};
      const topBlock=()=>{
        const top=shell.classList.contains('v2-reader-focus')?8:Math.max(0,progress.getBoundingClientRect().bottom+8);
        return [...article.querySelectorAll('[data-p]')].find(x=>x.getBoundingClientRect().bottom>top+4)||null;
      };
      // 🔖 opens a small form: pick a colour and (optionally) write a note such as "herniation".
      const bmNote=h('input',{type:'text',maxlength:'500',placeholder:'Note, e.g. herniation',class:'v2-k-input','aria-label':'Bookmark note'});
      const bmWhere=h('p',{class:'v2-k-hint'});
      const bmTitle=h('h3',null,'Add bookmark');
      let bmColor='yellow',bmEdit=null,bmDraft=null;
      const bmSwatches=h('div',{class:'v2-k-swatches',role:'radiogroup','aria-label':'Bookmark colour'},...BM_COLORS.map(([v,t])=>h('button',{type:'button',class:'v2-k-swatch',role:'radio',dataset:{c:v},'aria-label':t,title:t,onclick:()=>{bmColor=v;syncSwatches();}},h('span',null,t))));
      function syncSwatches(){bmSwatches.querySelectorAll('[data-c]').forEach(b=>b.setAttribute('aria-checked',String(b.dataset.c===bmColor)));}
      const bmDelete=h('button',{type:'button',class:'ws-btn ws-btn-sm v2-k-danger',onclick:()=>{if(bmEdit){removeBookmark(bmEdit.id);}bmDialog.close();}},'Delete');
      const bmDialog=h('dialog',{class:'v2-k-dialog','aria-label':'Bookmark'},
        h('form',{method:'dialog',onsubmit:e=>{e.preventDefault();saveBookmarkForm();}},
          bmTitle,bmWhere,h('div',{class:'v2-k-sub'},'Colour'),bmSwatches,h('div',{class:'v2-k-sub'},'Note'),bmNote,
          h('div',{class:'v2-k-actions'},bmDelete,h('span',{style:'flex:1'}),h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>bmDialog.close()},'Cancel'),h('button',{type:'submit',class:'ws-btn ws-btn-sm ws-btn-primary'},'Save'))));
      function openBookmarkForm(existing,draft){
        bmEdit=existing||null;bmDraft=draft||null;const x=existing||draft;
        bmColor=existing?existing.color:(prefs.bm[0]&&prefs.bm[0].color)||'yellow';syncSwatches();
        bmNote.value=existing?existing.note:'';bmTitle.textContent=existing?'Edit bookmark':'Add bookmark';
        bmWhere.textContent=bmLabel(x);bmDelete.hidden=!existing;
        if(!bmDialog.open)bmDialog.showModal();setTimeout(()=>bmNote.focus(),30);
      }
      function saveBookmarkForm(){
        if(!authorized())return;
        const note=bmNote.value.trim().slice(0,500);
        if(bmEdit){const x=prefs.bm.find(y=>y.id===bmEdit.id);if(x){x.color=bmColor;x.note=note;}toast('Bookmark updated');}
        else if(bmDraft){prefs.bm=[{...bmDraft,color:bmColor,note},...prefs.bm].slice(0,300);
          const pg=privateData.chapters[privateChapters.findIndex(c=>c[0]===bmDraft.ch)].pages[bmDraft.p];toast('Bookmark added · page '+(pg?pg.page:bmDraft.p+1));}
        saveReaderPrefs(ownerId,prefs);bmDialog.close();updateBookmarks();renderKBookmarks();paintBookmarks();
      }
      function removeBookmark(id){prefs.bm=prefs.bm.filter(y=>y.id!==id);saveReaderPrefs(ownerId,prefs);updateBookmarks();renderKBookmarks();paintBookmarks();}
      function addPositionBookmark(){
        if(!privateData||!authorized())return;
        const el=topBlock();if(!el)return;
        const bm={id:hlId(),ch:privateChapters[selected][0],p:Number(el.dataset.p),b:Number(el.dataset.b),at:Date.now()};
        const same=prefs.bm.find(x=>x.ch===bm.ch&&x.p===bm.p&&x.b===bm.b);
        openBookmarkForm(same,same?null:bm);
      }
      const bmLabel=x=>{const ci=privateChapters.findIndex(c=>c[0]===x.ch);const pg=privateData&&privateData.chapters[ci]&&privateData.chapters[ci].pages[x.p];
        return (ci>=0?privateChapters[ci][1]:x.ch)+' · page '+(pg?pg.page:x.p+1);};
      function paintBookmarks(){
        article.querySelectorAll('[data-bmc]').forEach(el=>{delete el.dataset.bmc;el.removeAttribute('title');});
        if(!privateData)return;const ch=privateChapters[selected][0];
        prefs.bm.filter(x=>x.ch===ch).forEach(x=>{const el=article.querySelector('[data-p="'+x.p+'"][data-b="'+x.b+'"]');if(el){el.dataset.bmc=x.color;el.title='Bookmark'+(x.note?': '+x.note:'');}});
      }
      function jumpToBookmark(id){
        const x=prefs.bm.find(y=>y.id===id);if(!x||!privateData)return;
        const ci=privateChapters.findIndex(c=>c[0]===x.ch);if(ci<0)return;
        pendingJump={p:x.p,b:x.b,align:'start',flash:true};open(ci,false);kPanel.hidden=true;
      }
      const kBookmarks=h('div',{class:'v2-k-bms'});
      let bmFilter='all';
      const bmSearch=h('input',{type:'search',class:'v2-k-input',placeholder:'Find a bookmark note','aria-label':'Find a bookmark note'});
      bmSearch.addEventListener('input',()=>renderKBookmarks());
      const bmFilters=h('div',{class:'v2-k-filters'});
      function renderKBookmarks(){
        const counts={};prefs.bm.forEach(x=>{counts[x.color]=(counts[x.color]||0)+1;});
        bmFilters.replaceChildren(h('button',{type:'button',class:'v2-k-chip','aria-pressed':String(bmFilter==='all'),onclick:()=>{bmFilter='all';renderKBookmarks();}},'All ('+prefs.bm.length+')'),
          ...BM_COLORS.filter(([v])=>counts[v]).map(([v,t])=>h('button',{type:'button',class:'v2-k-chip',dataset:{c:v},'aria-pressed':String(bmFilter===v),'aria-label':t+' bookmarks',onclick:()=>{bmFilter=v;renderKBookmarks();}},h('i',{class:'v2-k-dot',dataset:{c:v}}),String(counts[v]))));
        const q=bmSearch.value.trim().toLowerCase();
        const order=new Map(privateChapters.map((c,i)=>[c[0],i]));
        const items=prefs.bm.filter(x=>(bmFilter==='all'||x.color===bmFilter)&&(!q||(x.note+' '+bmLabel(x)).toLowerCase().includes(q)))
          .sort((a,b)=>order.get(a.ch)-order.get(b.ch)||a.p-b.p||a.b-b.b);
        kBookmarks.replaceChildren(...(items.length?items.map(x=>h('div',{class:'v2-k-bm'},
          h('i',{class:'v2-k-dot',dataset:{c:x.color}}),
          h('button',{type:'button',class:'v2-k-bm-go',onclick:()=>jumpToBookmark(x.id)},x.note?h('b',null,x.note):h('b',{class:'v2-k-nonote'},'No note'),h('small',null,bmLabel(x))),
          h('button',{type:'button',class:'v2-k-del','aria-label':'Edit bookmark',title:'Colour or note',onclick:()=>openBookmarkForm(x)},'✎'),
          h('button',{type:'button',class:'v2-k-del','aria-label':'Remove bookmark',onclick:()=>removeBookmark(x.id)},'✕'))):
          [h('p',{class:'ws-note'},prefs.bm.length?'No bookmarks match.':'No bookmarks yet. Tap 🔖 to bookmark where you are, choose a colour and add a note.')]));
        bmFilters.hidden=bmSearch.hidden=!prefs.bm.length;
      }
      const kSeg=(opts,key,after)=>h('div',{class:'v2-k-seg'},...opts.map(([v,t])=>h('button',{type:'button',dataset:{k:key,v},onclick:()=>{if(!authorized())return;prefs[key]=v;saveReaderPrefs(ownerId,prefs);applyDisplay();refreshReadingProgress();if(after)after();}},t)));
      const kChapter=h('select',{class:'v2-native-picker','aria-label':'Go to chapter'});
      kChapter.addEventListener('change',()=>{const i=Number(kChapter.value);if(Number.isInteger(i)&&i>=0){open(i,false);shell.scrollTop=0;kPanel.hidden=true;}});
      const brightnessValue=h('span',null,prefs.brightness+'%');
      const brightnessInput=h('input',{type:'range',min:20,max:100,step:5,value:prefs.brightness,'aria-label':'Reading brightness'});
      brightnessInput.addEventListener('input',()=>{if(!authorized())return;prefs.brightness=Number(brightnessInput.value);saveReaderPrefs(ownerId,prefs);storeTabResume(ownerId,prefs,shell.classList.contains('v2-reader-focus'));applyDisplay();});
      const kPanel=h('div',{class:'v2-k-panel',role:'dialog','aria-label':'Reading settings',hidden:true},
        h('div',{class:'v2-k-row v2-k-stack'},h('div',{class:'v2-k-bright-label'},h('span',null,'Brightness'),brightnessValue),brightnessInput),
        h('div',{class:'v2-k-row'},h('span',null,'Page'),kSeg([['light','☀ Day'],['sepia','Sepia'],['dark','☾ Night']],'theme')),
        h('div',{class:'v2-k-row'},h('span',null,'Text size'),h('div',{class:'v2-k-seg'},h('button',{type:'button',onclick:()=>resize(-1)},'A−'),h('button',{type:'button',onclick:()=>resize(1)},'A+'))),
        h('div',{class:'v2-k-row'},h('span',null,'Spacing'),kSeg([['normal','Normal'],['relaxed','Relaxed'],['loose','Loose']],'spacing')),
        h('div',{class:'v2-k-row v2-k-stack'},h('span',null,'Page turning'),kSeg([['pages','Swipe pages'],['chapter','Scroll chapter'],['book','Scroll whole book']],'flow',()=>{shell.scrollTop=0;})),
        h('p',{class:'v2-k-hint'},'Swipe pages: swipe left or right, or tap the sides, one page at a time. Scroll chapter: scroll through the chapter, then swipe or tap for the next one. Scroll whole book: keep scrolling from chapter to chapter.'),
        h('div',{class:'v2-k-row'},h('span',null,'Chapter'),kChapter),
        h('div',{class:'v2-k-sub'},'Bookmarks'),bmFilters,bmSearch,kBookmarks);
      const kTheme=kIcon('Day or night','☾',()=>{if(!authorized())return;prefs.theme=prefs.theme==='dark'?'light':'dark';saveReaderPrefs(ownerId,prefs);applyDisplay();});
      const kTop=h('div',{class:'v2-k-top'},
        kIcon('Add a bookmark here','🔖',addPositionBookmark),kTheme,
        kIcon('Reading brightness','◐',()=>{kPanel.hidden=false;brightnessInput.focus({preventScroll:true});}),
        kIcon('Reading settings','⚙',()=>{kPanel.hidden=!kPanel.hidden;if(!kPanel.hidden){renderKBookmarks();kChapter.replaceChildren(...privateChapters.map((c,i)=>h('option',{value:String(i)},c[1])));kChapter.value=String(selected);}}),
        kIcon('Exit full screen','✕',()=>setFocus(false)));
      const kFoot=h('div',{class:'v2-k-foot','aria-live':'off'});
      // Continue reading: return to the last saved paragraph, including when reading backwards.
      function savedReadingPosition(){
        const x=prefs.pos;
        if(!x||!privateData)return null;
        const ci=privateChapters.findIndex(c=>c[0]===x.ch);
        const pg=ci>=0?privateData.chapters[ci]?.pages[x.p]:null;
        return pg?.blocks[x.b]?{...x,ci,page:pg.page}:null;
      }
      function resumeReading(){
        if(!privateData||!authorized())return;
        const x=savedReadingPosition();resumePending=false;
        search.value='';topicPicker.value='';
        if(!shell.classList.contains('v2-reader-focus'))setFocus(true);
        if(x){pendingJump={p:x.p,b:x.b,align:'start',flash:false};open(x.ci,false);}
        else {open(selected,false);shell.scrollTop=0;}
        kPanel.hidden=true;storeTabResume(ownerId,prefs,true);
      }
      const resumeBtn=h('button',{type:'button',class:'ws-btn ws-btn-sm ws-btn-primary v2-resume-btn',onclick:resumeReading},'Continue reading');
      const kResume=h('button',{type:'button',class:'v2-k-resume',hidden:true,onclick:resumeReading},'Continue reading');
      function syncResume(){
        const x=savedReadingPosition(),txt=x?'Continue reading · page '+x.page:'Continue reading';
        resumeBtn.textContent=kResume.textContent=txt;
        resumeBtn.hidden=false;resumeBtn.disabled=!privateData;
        kResume.hidden=!x;
      }
      function kSync(){
        kTheme.textContent=prefs.theme==='dark'?'☀':'☾';
        brightnessInput.value=String(prefs.brightness);brightnessValue.textContent=prefs.brightness+'%';
        kPanel.querySelectorAll('[data-k]').forEach(b=>b.setAttribute('aria-pressed',String(prefs[b.dataset.k]===b.dataset.v)));
      }
      // Only a downward scroll by the reader (wheel, swipe up or scroll) may carry on into the next chapter,
      // including a further swipe once the end of a chapter is already reached.
      let lastTouchY=null,lastScrollY=0;
      const markScrolled=e=>{
        let down=false;
        if(e.type==='wheel')down=e.deltaY>0;
        else if(e.type==='touchstart'){lastTouchY=e.touches[0]?e.touches[0].clientY:null;return;}
        else if(e.type==='touchmove'){const y=e.touches[0]?e.touches[0].clientY:null;down=lastTouchY!=null&&y!=null&&y<lastTouchY-4;if(y!=null)lastTouchY=y;}
        else{const y=shell.classList.contains('v2-reader-focus')?shell.scrollTop:window.scrollY;down=y>lastScrollY;lastScrollY=y;}
        if(down){userScrolled=true;refreshReadingProgress();if(kPanel.hidden)shell.classList.add('v2-k-hide');}
      };
      ['wheel','touchstart','touchmove','scroll'].forEach(t=>window.addEventListener(t,markScrolled,{passive:true,capture:true}));
      // Kindle-style pages: one screen at a time, keeping a line of overlap; at a chapter's edge the
      // next or previous chapter opens. Tap right = next page, tap left = previous, tap middle = show or hide icons.
      function turnPage(dir){
        if(!privateData||!authorized()||!shell.classList.contains('v2-reader-focus'))return;
        shell.classList.add('v2-k-hide');kPanel.hidden=true;lastTurnAt=performance.now();userScrolled=false;
        const step=Math.max(120,shell.clientHeight-110);
        const atEnd=shell.scrollTop+shell.clientHeight>=shell.scrollHeight-4,atTop=shell.scrollTop<=2;
        if(prefs.flow==='pages'&&article.animate)try{article.animate([{opacity:.35},{opacity:1}],{duration:160,easing:'ease-out'});}catch(_){}
        if(dir>0){
          if(!atEnd){shell.scrollTop+=step;return;}
          if(selected<privateChapters.length-1){open(selected+1,false);shell.scrollTop=0;}else toast('End of the book');
        }else{
          if(!atTop){shell.scrollTop-=step;return;}
          if(selected>0){open(selected-1,false);shell.scrollTop=shell.scrollHeight;}else toast('Start of the book');
        }
      }
      let wheelAcc=0,wheelAt=0;
      shell.addEventListener('wheel',e=>{
        if(!shell.classList.contains('v2-reader-focus')||prefs.flow!=='pages'||kPanel.contains(e.target)||bmDialog.contains(e.target))return;
        e.preventDefault();wheelAcc+=e.deltaY;
        if(Math.abs(wheelAcc)>=40&&performance.now()-wheelAt>350){turnPage(wheelAcc>0?1:-1);wheelAt=performance.now();wheelAcc=0;}
      },{passive:false});
      shell.addEventListener('click',e=>{
        if(!shell.classList.contains('v2-reader-focus')||bmDialog.contains(e.target))return;
        if(!kPanel.hidden){if(!kPanel.contains(e.target)&&!kTop.contains(e.target))kPanel.hidden=true;return;}
        if(kTop.contains(e.target)||kPanel.contains(e.target))return;
        if(e.target.closest&&e.target.closest('a,button,input,select,textarea,label,summary,details,dialog,.v2-hl,.v2-image-open,img'))return;
        const sel=window.getSelection&&window.getSelection();if(sel&&!sel.isCollapsed)return;
        const x=e.clientX/Math.max(1,window.innerWidth);
        if(x<0.3)turnPage(-1);else if(x>0.7)turnPage(1);else shell.classList.toggle('v2-k-hide');
      });
      shell.append(
          h('div',{class:'v2-native-toolbar'},h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:showList},I('back'),'All books'),title,
            h('div',{class:'v2-native-actions'},resumeBtn,focus,bookmark,figuresButton,displayBox,smaller,larger)),
          r2Panel,troubleshooting,
          progress,
          h('div',{class:'v2-native-layout'},
            h('aside',{class:'v2-card v2-native-side'},h('h3',null,'Chapters'),search,picker,nav,searchResults,
              h('h3',{class:'v2-reader-subhead'},'Bookmarks'),bookmarks,
              hlBox,
              h('label',{class:'v2-reader-pref'},rememberPrefs,' Remember reading preferences, position, highlights and notes on this personal device'),prefNote,
              h('label',{class:'v2-reader-pref'},keepCopy,' Keep the book on this personal device so it opens in seconds'),copyNote,topicBox),
            h('div',{class:'v2-native-content'},article,
              h('div',{class:'v2-lib-bar'},prev,label,next),
              h('footer',{class:'v2-native-footer'},'Historical reference · 2001 · verify current clinical guidance. ',h('a',{href:privateRef.url,target:'_blank',rel:'noopener noreferrer'},'Original PDF')))),
          imageDialog,noteDialog,galleryDialog,hlBar,kTop,kPanel,kFoot,kToast,kResume,bmDialog);
      root.replaceChildren(shell);
      status.textContent=privateData?'Book ready · private browser session':'Select the downloaded book to begin.';
      renderHighlights();open(selected,false);jumpFromVision();syncResume();
      if(resumePending&&privateData&&!params?.atlas)requestAnimationFrame(()=>{if(authorized()&&root.isConnected)resumeReading();});
      (async()=>{
        let kept=null;
        try{if(window.indexedDB)kept=await copyStore('get',copyKey);}catch(_){}
        if(!authorized())return;
        if(kept&&kept.owner===ownerId&&kept.blob){
          keepCopy.checked=true;
          const when=kept.saved?new Date(kept.saved).toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric'}):'';
          copyNote.textContent='A copy is kept on this device'+(when?' (saved '+when+')':'')+'.';
          if(!privateData){
            r2Status.textContent='Opening the copy kept on this device…';
            if(await loadCopy(kept.blob,'device')){if(authorized()){r2Status.textContent='Book opened from this device. Use Reload cloud book to fetch a fresh copy.';r2Open.textContent='Reload cloud book';}return;}
          }
        }
        if(!authorized())return;
        if(r2){if(!privateData)openR2();else{r2Status.textContent='Book ready · private browser session';r2Open.textContent='Reload cloud book';}}else{initCloud();if(!drive||!drive.config())restoreHandle();}
      })();
    }
    function showList(){
      if(closePrivate){closePrivate();closePrivate=null;}
      if(privateVisible()){const id=String(ctx.user().id||'');storeTabResume(id,getReaderPrefs(id),false);}
      if(!list.length){
        const privateSection=privateShelf();
        if(privateSection){root.replaceChildren(privateSection);return;}
        root.replaceChildren(h('section',{class:'v2-card v2-lib-empty'},
          h('h2',null,'No public books yet'),
          h('p',null,'A book appears here once the clinic has the right to publish it on this website: an open licence, written permission from the publisher, or material written by the clinic team.'),
          h('p',{class:'ws-note'},'This website is public, so permission for staff-only or internal use is not enough. Each book is added with its chapters, its contents page and its index, keeping the original wording and pictures.')));
        const restricted=privateShelf();if(restricted)root.append(restricted);
        return;
      }
      root.replaceChildren(h('div',{class:'v2-lib-shelf'},list.map(b=>h('button',{type:'button',class:'v2-card v2-lib-book',dataset:{book:b.id},onclick:()=>showBook(b)},
        h('span',{class:'v2-lib-spine','aria-hidden':'true'},I('book')),
        h('span',{class:'v2-lib-title'},b.title),
        h('span',{class:'v2-lib-meta'},[b.authors,b.edition,b.publisher,b.year].filter(Boolean).join(' · ')),
        h('span',{class:'v2-lib-meta'},b.chapters.length+' chapter'+(b.chapters.length===1?'':'s'))))));
      const restricted=privateShelf();if(restricted)root.append(restricted);
    }
    function showBook(b,chId,find){
      const frame=h('iframe',{class:'v2-lib-frame',title:b.title,sandbox:'allow-same-origin',referrerpolicy:'no-referrer'});
      const tocList=h('ol',{class:'v2-lib-toc'});
      const results=h('div',{class:'v2-lib-results','aria-live':'polite'});
      const where=h('p',{class:'v2-lib-where'});
      const prev=h('button',{type:'button',class:'ws-btn ws-btn-sm'},I('chevronLeft'),'Previous');
      const next=h('button',{type:'button',class:'ws-btn ws-btn-sm'},'Next',I('chevronRight'));
      let cur=0;
      function open(i,term,anchor){
        cur=Math.max(0,Math.min(b.chapters.length-1,i));
        const c=b.chapters[cur];
        where.textContent=c.title;
        prev.disabled=cur===0;next.disabled=cur===b.chapters.length-1;
        tocList.querySelectorAll('button').forEach((x,j)=>{if(j===cur)x.setAttribute('aria-current','true');else x.removeAttribute('aria-current');});
        frame.onload=()=>{try{
          const d=frame.contentDocument;if(!d)return;
          d.querySelectorAll('script').forEach(x=>x.remove());
          const st=d.createElement('style');st.textContent='body{font-family:Georgia,"Times New Roman",serif;line-height:1.6;max-width:760px;margin:24px auto;padding:0 18px;color:#17263D}img{max-width:100%;height:auto}mark{background:#fde68a}';
          d.head&&d.head.appendChild(st);
          if(anchor){const t=d.getElementById(anchor);if(t)t.scrollIntoView();}
          else if(term)markFirst(d,term);
        }catch(e){}};
        frame.src=chapterUrl(b,c);
      }
      function markFirst(d,term){
        const low=term.toLowerCase(),w=d.createTreeWalker(d.body,NodeFilter.SHOW_TEXT);
        let n;while((n=w.nextNode())){const i=n.nodeValue.toLowerCase().indexOf(low);if(i>=0){
          const r=d.createRange();r.setStart(n,i);r.setEnd(n,i+term.length);const m=d.createElement('mark');r.surroundContents(m);m.scrollIntoView({block:'center'});return;}}
      }
      prev.onclick=()=>open(cur-1);next.onclick=()=>open(cur+1);
      b.chapters.forEach((c,i)=>tocList.append(h('li',null,h('button',{type:'button',class:'v2-lib-link',onclick:()=>open(i)},c.title))));
      // A–Z index from the catalogue (term → chapter and place in it).
      const idx=(Array.isArray(b.index)?b.index:[]).filter(x=>x&&x.term&&b.chapters.some(c=>c.id===x.ch))
        .slice().sort((x,y)=>String(x.term).localeCompare(String(y.term),'en'));
      const indexBox=idx.length?h('details',{class:'v2-lib-index'},h('summary',null,'Index A–Z ('+idx.length+')'),
        h('ul',null,idx.map(x=>h('li',null,h('button',{type:'button',class:'v2-lib-link',onclick:()=>open(b.chapters.findIndex(c=>c.id===x.ch),null,x.anchor)},x.term))))):null;
      const q=h('input',{type:'search',class:'v2-lib-q','aria-label':'Search this book',placeholder:'Search this book…',maxlength:'80'});
      let seq=0;
      async function search(){
        const term=q.value.trim(),my=++seq;
        if(term.length<2){results.replaceChildren();return;}
        results.replaceChildren(h('p',{class:'ws-note'},'Searching…'));
        const low=term.toLowerCase(),hits=[];
        for(let i=0;i<b.chapters.length;i++){
          const t=await chapterText(b,b.chapters[i]);if(my!==seq)return;
          const at=t.toLowerCase().indexOf(low);
          if(at>=0){const n=t.toLowerCase().split(low).length-1;hits.push({i,n,snip:(at>40?'…':'')+t.slice(Math.max(0,at-40),at+term.length+60)+'…'});}
        }
        results.replaceChildren(hits.length?h('ul',null,hits.map(x=>h('li',null,h('button',{type:'button',class:'v2-lib-link',onclick:()=>open(x.i,term)},
          h('strong',null,b.chapters[x.i].title),' ('+x.n+')'),h('div',{class:'v2-lib-snip'},x.snip)))):h('p',{class:'ws-note'},'Not found in this book.'));
      }
      let t=null;q.addEventListener('input',()=>{clearTimeout(t);t=setTimeout(search,250);});
      const r=b.rights;
      root.replaceChildren(
        h('div',{class:'ws-panel-nav'},h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:showList},I('back'),'All books')),
        h('div',{class:'v2-lib-layout'},
          h('aside',{class:'v2-card v2-lib-side','aria-label':'Contents and search'},
            h('h2',null,b.title),
            h('p',{class:'v2-lib-meta'},[b.authors,b.edition,b.publisher,b.year].filter(Boolean).join(' · ')),
            h('p',{class:'v2-lib-rights'},BASIS_LABEL[r.basis]+' — '+r.reference),
            q,results,
            h('h3',null,'Contents'),tocList,indexBox),
          h('section',{class:'v2-card v2-lib-reader','aria-label':'Chapter'},
            h('div',{class:'v2-lib-bar'},prev,where,next),frame)));
      const start=chId?Math.max(0,b.chapters.findIndex(c=>c.id===chId)):0;
      open(start,find||null);
    }
    const pre=params&&params.book?list.find(b=>b.id===params.book):null;
    if(params?.atlas===true&&privateVisible())showPrivate();else if(pre)showBook(pre,params.ch);else if(privateVisible()&&tabResume(String(ctx.user().id||''))?.full===true)showPrivate(true);else showList();
    return {el:root};
  }

  // Search vocabulary is educational retrieval, not a classifier or a diagnostic score.
  const visionConcepts=[
    {id:'hair',re:/\b(hair|shav\w*|follic\w*)\b/i,terms:['folliculitis','hair follicles','hair removal','shaving'],note:'Visible hair alone does not demonstrate folliculitis. Review hair removal and adhesive removal technique. Look for follicle-centred papules or pustules before considering folliculitis.',evidence:'hair'},
    {id:'prolapse',re:/\b(prolaps\w*|redundant stoma|elongated stoma)\b/i,terms:['prolapse','prolapsed','prolapsed stomas'],note:'Compare with usual stoma length and appearance. Assess change with position, symptoms and function; protrusion alone does not confirm prolapse.',evidence:'surgical'},
    {id:'junction',re:/\b(mucocutaneous|junctional separation|dehiscence)\b/i,terms:['mucocutaneous separation','mucocutaneous junction','mucocutaneous dehiscence','dehiscence'],note:'Inspect the junction directly and establish whether there is an actual gap, its depth and postoperative timing; uneven appearance is not proof of separation.',evidence:'junction'},
    {id:'skin',re:/\b(erythema|redness|irritation|irritant|excoriation|dermatitis|erosion|skin breakdown|moisture.associated)\b/i,terms:['irritant contact dermatitis','irritant dermatitis','faecal irritant dermatitis','urine irritant dermatitis','excoriation','erythema'],note:'Assess distribution, symptoms, leakage and pouch fit before assigning a cause to redness or skin damage.',evidence:'skin'},
    {id:'candida',re:/\b(candid\w*|moniliasis|fungal)\b/i,terms:['candidiasis','candida','moniliasis'],note:'Assess the distribution and satellite lesions; redness alone is nonspecific.',evidence:'skin'},
    {id:'retraction',re:/\b(retract\w*)\b/i,terms:['retracted stomas','retraction','retracted'],note:'Assess stomal height and surrounding contour in different positions.',evidence:'surgical'},
    {id:'hernia',re:/\b(herni\w*)\b/i,terms:['parastomal hernia','parastomal hernias'],note:'A photograph alone cannot establish a parastomal hernia; assess contour and change with position.',evidence:'surgical'},
    {id:'ischaemia',re:/\b(ischaem\w*|ischem\w*|necros\w*|gangren\w*)\b/i,terms:['ischaemic stomas','ischaemia','necrosis','gangrene'],note:'Colour in a photograph cannot establish perfusion or exclude compromised viability. Suspected compromise requires prompt clinical evaluation.',evidence:'surgical'}
  ];
  const visionEvidence={
    hair:[{title:'WOCN Peristomal Skin Assessment Guide for Clinicians — Folliculitis',url:'https://psag.wocn.org/index.html',year:'Current online guidance; checked 12 Dec 2026',summary:'When indicated, clip hair or shave carefully away from the stoma in the direction of growth. Avoid dry shaving and minimise hair traction when removing adhesive.'}],
    skin:[{title:'WOCN Peristomal Skin Assessment Guide for Clinicians',url:'https://psag.wocn.org/index.html',year:'Current online guidance; checked 12 Dec 2026',summary:'Assess skin damage distribution, colour, tissue characteristics and reported symptoms; review leakage and barrier fit.'},{title:'Peristomal Skin Health: A WOCN Society Consensus Conference',url:'https://pubmed.ncbi.nlm.nih.gov/33951712/',year:'2021 · consensus and scoping review',summary:'Evidence- and consensus-informed principles for maintaining adult peristomal skin health.'}],
    surgical:[{title:'Stoma Complications',url:'https://pmc.ncbi.nlm.nih.gov/articles/PMC11466528/',year:'2024 · clinical review',summary:'Review of surgical stoma complications and the importance of clinical assessment and pouching considerations.'}],
    junction:[{title:'Separating Fact From Fiction: Mucocutaneous Dehiscence and Use of Convexity',url:'https://pubmed.ncbi.nlm.nih.gov/43043844/',year:'2026 · international consensus',summary:'Emphasises comprehensive assessment, documentation and individualised management of mucocutaneous separation.'}]
  };
  function visionTerms(f,topics){
    const label=String(f.condition||'');
    const concepts=visionConcepts.filter(x=>x.re.test(label));
    const key=foldReference(label);
    const seeds=topics.filter(x=>foldReference(x.label)===key||x.terms.some(t=>foldReference(t)===key));
    const terms=[...new Set([label,...concepts.flatMap(x=>x.terms),...seeds.flatMap(x=>x.terms),...(Array.isArray(f.search_terms)?f.search_terms.filter(t=>typeof t==='string'):[])].map(foldReference).filter(t=>t.length>=4&&t.length<=100&&!/^(skin|stoma|redness|hair|inflammation|irritation|junction|swelling|lesion|pain|bleeding)$/.test(t)))].slice(0,35);
    return {concepts,terms};
  }
  function visionTextHits(book,index,terms){
    // Use real source blocks, never generated quotations. Exclude the index.
    const raw=referenceHits(index,terms).filter(h=>privateChapters[h.ci][0]!=='index');
    return raw.flatMap(hit=>{
      const page=book.chapters[hit.ci].pages[hit.pi];
      const choices=page.blocks.flatMap((b,bi)=>{
        if(b.kind!=='text'||typeof b.text!=='string')return [];
        const low=foldReference(b.text),matched=terms.filter(t=>low.includes(t));
        if(!matched.length)return [];
        const strongest=matched.sort((a,b)=>b.length-a.length)[0];
        // Preserve the actual source wording; use a contiguous short excerpt around the term.
        const words=[...b.text.matchAll(/\S+/g)];
        if(!words.length)return [];
        let wi=words.findIndex((w,i)=>foldReference(words.slice(i,i+Math.min(10,strongest.split(' ').length+2)).map(z=>z[0]).join(' ')).includes(strongest));
        if(wi<0)return [];
        const start=Math.max(0,wi-5),end=Math.min(words.length,start+25);
        const quote=b.text.slice(words[start].index,words[end-1].index+words[end-1][0].length);
        return [{...hit,bi,quote,term:strongest,score:hit.score+Math.min(strongest.length,50)/10}];
      });
      return choices.sort((a,b)=>b.score-a.score).slice(0,1);
    }).sort((a,b)=>b.score-a.score).slice(0,3);
  }
  function visionFigureHits(book,terms){
    const out=[];
    book.chapters.forEach((c,ci)=>c.pages.forEach((p,pi)=>p.blocks.forEach((b,bi)=>{
      if(b.kind!=='figure'||!b.jpeg)return;
      // Only a directly adjacent caption; do not borrow a caption across another figure or paragraph.
      const adjacent=p.blocks[bi+1]?.kind==='caption'?p.blocks[bi+1]:null;
      if(!adjacent||!adjacent.text)return;
      const cap=foldReference(adjacent.text);
      const matched=terms.filter(t=>cap.includes(t));
      if(matched.length)out.push({ci,pi,page:p.page,jpeg:b.jpeg,caption:adjacent.text,score:Math.max(...matched.map(t=>t.length)),term:matched.sort((a,b)=>b.length-a.length)[0]});
    })));
    return out.sort((a,b)=>b.score-a.score).slice(0,2);
  }
  function visionView(ctx){
    const h=WSViews.h,I=n=>WSIcons.svg(n);
    const root=h('div',{class:'v2-lib v2-vision-page'});
    const owner=()=>!!(window.RosterVersion&&ctx?.user&&window.RosterVersion.isOwner(ctx.user()));
    if(!owner())return {el:h('p',{class:'ws-alert',role:'alert'},'Stoma Vision is restricted to the owner account.')};
    const ownerId=String(ctx.user().id||''),epoch=privateEpoch;
    // Use device characteristics, not viewport width.
    const ua=navigator.userAgent||'',platform=navigator.platform||'';
    const touch=Number(navigator.maxTouchPoints||0);
    const tablet=/iPad/i.test(ua)||(/MacIntel/i.test(platform)&&touch>1);
    const mobileDevice=tablet||/Android|iPhone|iPod|Mobile/i.test(ua)||(!/Windows|Macintosh|CrOS/i.test(ua)&&!/Win|Mac/i.test(platform)&&touch>0&&window.matchMedia('(pointer: coarse)').matches&&window.matchMedia('(hover: none)').matches);
    const idleText='';
    let closed=false,atlasRequest=null;
    const authorized=()=>!closed&&owner()&&epoch===privateEpoch&&String(ctx.user().id||'')===ownerId;
      // Owner-only educational vision. Explicit permission before sending a demo image.
      const visionDialog=h('section',{class:'v2-card v2-vision-dialog v2-vision-workspace','aria-label':'Stoma Vision educational assessment'});
      const visionStatus=h('p',{class:'ws-note',role:'status'},idleText);
      const visionVideo=h('video',{autoplay:true,playsinline:true,muted:true,hidden:true,'aria-label':'Live camera preview'});
      visionVideo.muted=true;
      const visionCanvas=h('canvas',{hidden:true,'aria-label':'Temporary captured demonstration image'});
      const visionResults=h('section',{class:'v2-card v2-vision-results',hidden:true,'aria-label':'Assessment and textbook references'});
      let sourceIndex=[],sourceTopics=[],indexedBook=null;
      function ensureVisionIndex(){
        if(!privateData)return false;
        if(indexedBook!==privateData){sourceIndex=referenceIndex(privateData);sourceTopics=referenceTopics(sourceIndex);indexedBook=privateData;}
        return true;
      }
      let visionStream=null,visionGeneration=0,visionRequest=null,uploadBusy=false,pendingAuto=false,comparisonTimer=null;
      // The confirmation tick box was removed at the owner's request; an image now goes straight to assessment.
      const educationalConsent={checked:true,addEventListener(){}};
      function updateAiButton(){
        const unavailable=!authorized()||!!visionRequest||uploadBusy;
        uploadButton.disabled=unavailable;
        resetButton.hidden=visionCanvas.hidden&&!visionStream&&!visionRequest&&!uploadBusy;
      }
      educationalConsent.addEventListener('change',()=>{updateAiButton();if(educationalConsent.checked&&!visionCanvas.hidden){pendingAuto=true;maybeAnalyse();}});
      function safeVisionText(value,max=800){return typeof value==='string'?value.trim().slice(0,max):'';}
      function safeVisionList(value){return Array.isArray(value)?value.slice(0,20).map(x=>safeVisionText(x,300)).filter(Boolean):[];}
      function clearReport(){
        if(comparisonTimer){clearTimeout(comparisonTimer);comparisonTimer=null;}
        for(const img of visionResults.querySelectorAll('img[data-demo-image]'))img.removeAttribute('src');
        visionResults.replaceChildren();visionResults.hidden=true;
      }
      function atlasLink(hit,label){
        return h('button',{type:'button',class:'v2-lib-link',onclick:()=>{if(authorized()&&privateData)ctx.open('library',{atlas:true,chapter:hit.ci,page:hit.pi,term:hit.term||''});}},label||privateChapters[hit.ci][1]+' · reader page '+hit.page);
      }
      function evidenceBlock(concepts,label){
        const entries=[...new Map(concepts.flatMap(c=>visionEvidence[c.evidence]||[]).map(e=>[e.url,e])).values()];
        const box=h('details',{open:true},h('summary',null,'Further evidence & assessment considerations'));
        for(const c of concepts)box.append(h('p',null,c.note));
        for(const e of entries)box.append(h('p',null,h('strong',null,e.year),' · ',e.summary,' ',h('a',{href:e.url,target:'_blank',rel:'noopener noreferrer'},e.title)));
        if(!entries.length)box.append(h('p',{class:'ws-note'},'No reviewed evidence entry for this specific finding. Use the literature search below; no clinical recommendation has been generated.'));
        const query='(ostomy OR stoma OR peristomal) AND '+String(label).replace(/[^a-zA-Z0-9 -]/g,' ').slice(0,100);
        box.append(h('a',{href:'https://pubmed.ncbi.nlm.nih.gov/?term='+encodeURIComponent(query)+'&sort=date',target:'_blank',rel:'noopener noreferrer'},'Search newer PubMed evidence'),h('p',{class:'ws-note'},'Reviewed source summaries are separate from AI observations. Literature search opens externally; it does not transmit the image or report.'));
        return box;
      }
      function renderAiReport(report,sentImage){
        if(!authorized()||!ensureVisionIndex())return;
        if(!report||report.educational_only!==true||!Array.isArray(report.findings))throw Error('The AI returned an unexpected response.');
        const findings=report.findings.filter(f=>f&&typeof f==='object'&&safeVisionText(f.condition,150)).slice(0,40);
        clearReport();
        visionResults.replaceChildren(h('h3',null,'Unverified AI observations · '+findings.length+' possible finding(s)'),
          h('p',{class:'ws-note'},'Not a diagnosis or validated accuracy estimate. Each suggestion may be wrong. Textbook matches and similar photographs are educational references, not confirmation. The atlas dates from 2001.'),
          h('p',null,'AI-reported image quality: '+(safeVisionText(report.image_quality)||'Not reported')),
          h('p',null,safeVisionText(report.summary)));
        if(!findings.length)visionResults.append(h('p',null,'No possible condition was suggested. This does not establish that the stoma or skin is healthy.'));
        for(const finding of findings){
          const label=safeVisionText(finding.condition,150);
          const {concepts,terms}=visionTerms(finding,sourceTopics);
          const hits=visionTextHits(privateData,sourceIndex,terms);
          // Prefer established concept terms; AI-generated alternative terms cannot select a comparison figure.
          const figureTerms=[...new Set([label,...concepts.flatMap(c=>c.terms),...sourceTopics.filter(x=>foldReference(x.label)===foldReference(label)||x.terms.some(t=>foldReference(t)===foldReference(label))).flatMap(x=>x.terms)].map(foldReference).filter(t=>t.length>=4&&!/^(skin|stoma|hair|redness|irritation|erythema|junction|shaving|hair removal|hair follicles)$/.test(t)))];
          const figs=visionFigureHits(privateData,figureTerms);
          const card=h('section',{class:'v2-vision-reference'},h('strong',null,label),
            h('p',{class:'ws-note'},'Unverified possibility · '+(safeVisionText(finding.location,300)||'Location not specified')));
          for(const [heading,items] of [['AI-reported visible features',safeVisionList(finding.observations)],['Other possible explanations (not confirmed)',safeVisionList(finding.alternatives)]]){
            if(items.length)card.append(h('h4',null,heading),h('ul',null,...items.map(x=>h('li',null,x))));
          }
          if(figs.length&&sentImage){
            const f=figs[0],grid=h('div',{class:'v2-vision-compare',style:'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start'});
            const picture=(src,alt,attrs={})=>h('img',{src,alt,...attrs,style:'width:100%;max-height:300px;object-fit:contain;display:block;border-radius:8px'});
            grid.append(h('figure',{style:'margin:0'},picture(sentImage,'Your submitted demonstration image',{'data-demo-image':'true'}),h('figcaption',null,'Submitted image · temporary preview')),
              h('figure',{style:'margin:0'},picture('data:image/jpeg;base64,'+f.jpeg,'Atlas illustration; caption matched'),h('figcaption',null,'Atlas illustration · reader page '+f.page),h('p',{class:'ws-note'},f.caption),atlasLink(f,'Open atlas figure')));
            card.append(h('h4',null,'Side-by-side visual reference'),grid,h('p',{class:'ws-note'},'Matched by the original caption, not by validated image similarity.'));
          }else card.append(h('p',{class:'ws-note'},'No sufficiently matched, captioned atlas figure available for this possibility.'));
          if(hits.length){
            const excerpts=h('details',{open:true},h('summary',null,'Original textbook excerpts'));
            for(const hit of hits)excerpts.append(h('blockquote',null,'“'+hit.quote+'”'),atlasLink(hit),h('p',{class:'ws-note'},'Abdominal Stomas and their Skin Disorders (2001) · excerpt, not diagnostic evidence.'));
            card.append(excerpts);
          }else card.append(h('p',{class:'ws-note'},'No verified matching textbook passage found. No quotation has been generated.'));
          card.append(evidenceBlock(concepts,label));
          visionResults.append(card);
        }
        // Hair is a preventive consideration, not an extra inferred diagnosis.
        const hairContext=[safeVisionText(report.summary),...findings.flatMap(f=>[...safeVisionList(f.observations),...safeVisionList(f.alternatives),safeVisionText(f.condition)])].join(' ');
        if(/\b(hair|hairs|shav\w*|follic\w*)\b/i.test(hairContext)){
          const hair=visionConcepts.find(c=>c.id==='hair');
          const section=h('section',{class:'v2-vision-reference'},h('h4',null,'Prevention consideration — peristomal hair / folliculitis'),h('p',{class:'ws-note'},'Separate from the possible diagnoses above.'));
          for(const hit of visionTextHits(privateData,sourceIndex,hair.terms.map(foldReference)).slice(0,2))section.append(h('blockquote',null,'“'+hit.quote+'”'),atlasLink(hit));
          section.append(evidenceBlock([hair],'peristomal folliculitis hair removal'));
          visionResults.append(section);
        }
        const limits=safeVisionList(report.limitations);
        if(limits.length)visionResults.append(h('h4',null,'Assessment limitations'),h('ul',null,...limits.map(x=>h('li',null,x))));
        visionResults.append(h('p',{class:'ws-note'},'Submitted image is displayed temporarily for comparison and cleared after 5 minutes, on clearing the assessment, or when leaving/hiding this page. No image is intentionally saved by the app.'),h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{clearReport();clearVision();}},'Clear assessment'));
        visionResults.hidden=false;
        comparisonTimer=setTimeout(()=>{for(const img of visionResults.querySelectorAll('img[data-demo-image]')){img.removeAttribute('src');img.replaceWith(h('p',{class:'ws-note'},'Temporary image cleared.'));}comparisonTimer=null;},300000);
      }
      /* ---- Free AI checks gauge ----
         The Cloudflare free allowance resets daily at 00:00 UTC. The app never invents a limit:
         exact figures are shown only if the Vision Worker reports them (X-Quota-Remaining / X-Quota-Limit);
         otherwise the gauge counts checks made today on this device and learns the daily allowance
         from the last day the free quota actually ran out (HTTP 429). */
      const quotaKey='sr2027-vision-quota:'+ownerId;
      const utcDay=()=>new Date().toISOString().slice(0,10);
      function readQuota(){
        let q={};try{q=JSON.parse(localStorage.getItem(quotaKey)||'{}')||{};}catch(_){}
        const n=x=>Number.isInteger(x)&&x>=0&&x<100000?x:null;
        q={day:typeof q.day==='string'?q.day:'',used:n(q.used)||0,out:q.out===true,cap:n(q.cap),left:n(q.left),limit:n(q.limit)};
        if(q.day!==utcDay())q={day:utcDay(),used:0,out:false,cap:q.cap,left:null,limit:q.limit};
        return q;
      }
      function writeQuota(q){try{localStorage.setItem(quotaKey,JSON.stringify(q));}catch(_){}}
      const quotaMeter=h('meter',{min:'0',max:'1',value:'0',class:'v2-quota-meter','aria-label':'Free AI checks left today'});
      const quotaFigure=h('strong',{class:'v2-quota-figure'},'—');
      const quotaText=h('p',{class:'ws-note v2-quota-text'});
      const quotaBox=h('div',{class:'v2-quota',role:'status','aria-live':'polite'},h('div',{class:'v2-quota-head'},h('span',null,'Free AI checks left today'),quotaFigure),quotaMeter);
      function resetLabel(){
        const next=new Date(Date.UTC(new Date().getUTCFullYear(),new Date().getUTCMonth(),new Date().getUTCDate()+1));
        try{return next.toLocaleTimeString('en-GB',{timeZone:'Europe/Malta',hour:'2-digit',minute:'2-digit'});}catch(_){return '00:00 UTC';}
      }
      function renderQuota(){
        renderQuotaFigures();quotaBox.title=quotaText.textContent;
      }
      function renderQuotaFigures(){
        const q=readQuota(),reset=' Resets at '+resetLabel()+' (Malta time).';
        quotaBox.dataset.level='';
        if(q.out){quotaFigure.textContent='0 left';quotaMeter.max=1;quotaMeter.value=0;quotaBox.dataset.level='empty';
          quotaText.textContent='Today’s free allowance has run out ('+q.used+' check'+(q.used===1?'':'s')+' used on this device).'+reset;return;}
        if(q.left!=null&&q.limit){quotaFigure.textContent=q.left+' of '+q.limit;quotaMeter.max=q.limit;quotaMeter.value=q.left;
          quotaBox.dataset.level=q.left/q.limit<=.2?'low':'';quotaText.textContent='Reported by the Vision service.'+reset;return;}
        if(q.cap){const left=Math.max(0,q.cap-q.used);quotaFigure.textContent='about '+left+' of '+q.cap;quotaMeter.max=q.cap;quotaMeter.value=left;
          quotaBox.dataset.level=left/q.cap<=.2?'low':'';
          quotaText.textContent=q.used+' used today on this device. Estimate based on the last day the free allowance ran out; checks from other devices also count.'+reset;return;}
        quotaFigure.textContent=q.used+' used today';quotaMeter.max=1;quotaMeter.value=0;
        quotaText.textContent=q.used+' check'+(q.used===1?'':'s')+' used today on this device. The number left is not known yet: Cloudflare does not report it, so the gauge learns your daily allowance the first time it runs out.'+reset;
      }
      function noteQuota(response){
        const q=readQuota();
        const left=Number(response.headers.get('X-Quota-Remaining')),limit=Number(response.headers.get('X-Quota-Limit'));
        if(response.status===429){if(!q.out&&q.used>0)q.cap=q.used;q.out=true;q.left=0;}
        else if(response.ok){q.used++;}
        if(Number.isInteger(left)&&left>=0&&Number.isInteger(limit)&&limit>0&&response.headers.has('X-Quota-Remaining')){q.left=Math.min(left,limit);q.limit=limit;}
        writeQuota(q);renderQuota();
      }
      async function analyseVision(){
        if(!authorized()||!root.isConnected||!privateData||visionCanvas.hidden||!educationalConsent.checked||visionRequest)return;
        pendingAuto=false;
        if(readQuota().out){visionStatus.textContent='Today’s free AI checks have run out. Try again after '+resetLabel()+' (Malta time); no request was sent.';renderQuota();return;}
        const generation=visionGeneration;
        const controller=new AbortController();visionRequest=controller;
        const timer=setTimeout(()=>controller.abort(),90000);
        const active=()=>authorized()&&root.isConnected&&visionGeneration===generation&&visionRequest===controller&&!controller.signal.aborted;
        updateAiButton();startVision.disabled=true;snapVision.disabled=true;
        visionStatus.textContent='Preparing the educational image…';
        try{
          let image=visionCanvas.toDataURL('image/jpeg',0.78);
          if(image.length>1400000)image=visionCanvas.toDataURL('image/jpeg',0.5);
          if(image.length>1400000||!image.startsWith('data:image/jpeg;base64,'))throw Error('Image too large. Capture a simpler demonstration image.');
          const token=await ctx.libraryToken();if(!active())return;
          if(!token)throw Error('Sign in again before using AI.');
          visionStatus.textContent='Analysing image… One request only; no automatic retries.';
          const response=await fetch(VISION_ENDPOINT,{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({image,educational_only:true}),cache:'no-store',credentials:'omit',redirect:'error',signal:controller.signal});
          noteQuota(response);
          if(!active())return;
          let report=null;try{report=await response.json();}catch(_){}
          if(!active())return;
          if(!response.ok){
            const errors={400:'The Worker rejected the image or request.',401:'Sign in again.',403:'AI access is restricted.',404:'AI endpoint not found.',429:'Free AI quota or capacity reached. Do not upgrade.',503:'AI or authentication unavailable. Check Vision Worker logs.'};
            throw Error((errors[response.status]||'AI request failed')+' (HTTP '+response.status+').');
          }
          renderAiReport(report,image);image='';clearVision();visionResults.scrollIntoView({block:'start'});
        }catch(error){
          if(authorized()&&root.isConnected&&visionGeneration===generation&&visionRequest===controller)visionStatus.textContent=controller.signal.aborted?'Analysis timed out. No automatic retry.':safeVisionText(error?.message)||'Analysis failed.';
        }finally{
          clearTimeout(timer);
          if(visionRequest===controller){visionRequest=null;startVision.disabled=false;updateAiButton();}
        }
      }
      function stopVisionStream(){
        if(visionStream){for(const track of visionStream.getTracks())track.stop();visionStream=null;}
        visionVideo.srcObject=null;visionVideo.hidden=true;snapVision.disabled=true;
      }
      function clearVision(){
        pendingAuto=false;uploadBusy=false;uploadFile.value='';visionGeneration++;if(visionRequest){visionRequest.abort();visionRequest=null;}stopVisionStream();visionCanvas.width=0;visionCanvas.height=0;visionCanvas.hidden=true;updateAiButton();
        visionStatus.textContent=idleText;startVision.disabled=false;updateAiButton();
      }
      const startVision=h('button',{type:'button',class:'ws-btn v2-lib-read',onclick:async()=>{
        if(!mobileDevice||!authorized()||!root.isConnected||visionRequest||uploadBusy)return;
        if(!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){visionStatus.textContent='Camera not supported in this browser. Upload an image instead.';return;}
        const generation=++visionGeneration;startVision.disabled=true;stopVisionStream();
        pendingAuto=false;visionCanvas.width=0;visionCanvas.height=0;visionCanvas.hidden=true;updateAiButton();
        visionStatus.textContent='Requesting camera permission…';
        try{
          const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
          if(!authorized()||!root.isConnected||generation!==visionGeneration||document.hidden){for(const track of stream.getTracks())track.stop();if(generation===visionGeneration&&root.isConnected){startVision.disabled=false;visionStatus.textContent='Camera stopped. Try again.';}return;}
          visionStream=stream;visionVideo.srcObject=stream;visionVideo.hidden=false;
          await visionVideo.play();
          if(generation!==visionGeneration||!authorized()||!root.isConnected)return;
          snapVision.disabled=false;updateAiButton();visionStatus.textContent='Frame the demonstration subject, then capture.';
        }catch(_){if(generation===visionGeneration&&root.isConnected){stopVisionStream();visionStatus.textContent='Camera unavailable or permission denied.';startVision.disabled=false;}}
      }},'Start camera');
      const snapVision=h('button',{type:'button',class:'ws-btn ws-btn-sm',disabled:true,onclick:()=>{
        if(!mobileDevice||!authorized()||!visionStream||!visionVideo.videoWidth||!visionVideo.videoHeight)return;
        const ratio=Math.min(1,1600/Math.max(visionVideo.videoWidth,visionVideo.videoHeight));
        visionCanvas.width=Math.max(1,Math.round(visionVideo.videoWidth*ratio));
        visionCanvas.height=Math.max(1,Math.round(visionVideo.videoHeight*ratio));
        const context=visionCanvas.getContext('2d');if(!context){stopVisionStream();startVision.disabled=false;visionStatus.textContent='Capture unavailable.';return;}
        context.drawImage(visionVideo,0,0,visionCanvas.width,visionCanvas.height);
        visionCanvas.hidden=false;stopVisionStream();startVision.disabled=false;
        afterImage();
      }},'Capture');
      function maybeAnalyse(){
        if(!pendingAuto||!authorized()||!root.isConnected||!educationalConsent.checked||visionCanvas.hidden||visionRequest)return;
        if(!privateData){visionStatus.textContent='Image ready. Waiting for the private atlas; no AI request has been sent.';return;}
        pendingAuto=false;analyseVision();
      }
      function afterImage(){
        clearReport();
        visionStatus.textContent=educationalConsent.checked?'Image ready. Preparing automatic assessment…':'Image ready. Confirm educational use to start the assessment.';
        pendingAuto=educationalConsent.checked;updateAiButton();maybeAnalyse();
      }
      const uploadFile=h('input',{type:'file',accept:'image/jpeg,image/png,image/webp',hidden:true,'aria-label':'Choose a demonstration image'});
      const uploadButton=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{if(authorized()&&root.isConnected&&!visionRequest&&!uploadBusy)uploadFile.click();}},'Upload image');
      uploadFile.addEventListener('change',async()=>{
        const file=uploadFile.files?.[0];uploadFile.value='';
        if(!file||!authorized()||!root.isConnected||visionRequest||uploadBusy)return;
        if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15000000){visionStatus.textContent='Choose a JPEG, PNG or WebP under 15 MB.';return;}
        const generation=++visionGeneration;pendingAuto=false;stopVisionStream();visionCanvas.width=0;visionCanvas.height=0;visionCanvas.hidden=true;updateAiButton();
        uploadBusy=true;startVision.disabled=true;updateAiButton();
        const url=URL.createObjectURL(file);
        try{
          const img=new Image();img.src=url;await img.decode();
          if(!authorized()||!root.isConnected||generation!==visionGeneration||document.hidden)return;
          if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>50000000)throw Error('Image dimensions too large.');
          const ratio=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
          visionCanvas.width=Math.max(1,Math.round(img.naturalWidth*ratio));visionCanvas.height=Math.max(1,Math.round(img.naturalHeight*ratio));
          const c=visionCanvas.getContext('2d');if(!c)throw Error('Image preview unavailable.');
          c.fillStyle='#fff';c.fillRect(0,0,visionCanvas.width,visionCanvas.height);c.drawImage(img,0,0,visionCanvas.width,visionCanvas.height);
          visionCanvas.hidden=false;afterImage();
        }catch(e){if(authorized()&&generation===visionGeneration)visionStatus.textContent='Could not open this image. Choose a smaller JPEG, PNG or WebP.';}
        finally{URL.revokeObjectURL(url);if(generation===visionGeneration){uploadBusy=false;if(!visionRequest)startVision.disabled=false;updateAiButton();}}
      });
      const resetButton=h('button',{type:'button',class:'ws-btn ws-btn-sm',hidden:true,onclick:()=>{clearReport();clearVision();}},'Clear image');
      visionDialog.append(h('h2',null,mobileDevice?'Take or upload an image':'Upload an image'),
        h('div',{class:'v2-image-tools'},...(mobileDevice?[startVision,snapVision]:[]),uploadButton,resetButton),
        uploadFile,...(mobileDevice?[visionVideo]:[]),visionCanvas,visionStatus,quotaBox);
      renderQuota();

    const atlasStatus=h('p',{class:'ws-note',role:'status'},'Preparing private atlas…');
    const retryAtlas=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:loadAtlas},'Retry atlas');
    async function loadAtlas(){
      if(!authorized()||atlasRequest)return;
      if(privateData){atlasStatus.textContent='Private atlas ready.';ensureVisionIndex();updateAiButton();maybeAnalyse();return;}
      const endpoint=r2Endpoint();if(!endpoint){atlasStatus.textContent='Private atlas endpoint is not configured.';return;}
      const c=new AbortController();atlasRequest=c;retryAtlas.disabled=true;
      const timer=setTimeout(()=>c.abort(),120000);
      try{
        atlasStatus.textContent='Loading private atlas in the background…';
        const token=await ctx.libraryToken();if(!authorized()||c.signal.aborted)return;
        const response=await fetch(endpoint,{headers:{Authorization:'Bearer '+token},cache:'no-store',credentials:'omit',redirect:'error',signal:c.signal});
        if(!response.ok)throw Error('Private atlas unavailable (HTTP '+response.status+').');
        const size=Number(response.headers.get('content-length')||0);if(size>80000000)throw Error('Atlas too large.');
        const blob=await response.blob();if(blob.size>80000000)throw Error('Atlas too large.');
        const d=JSON.parse(await blob.text());if(!authorized()||c.signal.aborted||!root.isConnected)return;
        if(!validPrivate(d))throw Error('Invalid atlas reading copy.');
        privateData=d;atlasStatus.textContent='Private atlas ready.';ensureVisionIndex();updateAiButton();maybeAnalyse();
      }catch(e){if(authorized())atlasStatus.textContent=c.signal.aborted?'Atlas loading timed out. Retry manually.':(e.message||'Atlas loading failed.');}
      finally{clearTimeout(timer);if(atlasRequest===c)atlasRequest=null;if(authorized())retryAtlas.disabled=false;}
    }
    function onVisibility(){if(document.hidden){clearVision();clearReport();}else if(authorized()&&root.isConnected){updateAiButton();maybeAnalyse();}}
    function dispose(){
      if(closed)return;closed=true;clearVision();if(atlasRequest)atlasRequest.abort();atlasRequest=null;
      clearReport();sourceIndex=[];sourceTopics=[];indexedBook=null;
      document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('pagehide',dispose);readerCleanups.delete(dispose);
    }
    root.append(h('section',{class:'v2-card v2-vision-atlas'},h('strong',null,'Clinical atlas'),atlasStatus,retryAtlas,h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{if(authorized())ctx.open('library',{atlas:true});}},'Open Stoma Library')),visionDialog,visionResults);
    readerCleanups.add(dispose);document.addEventListener('visibilitychange',onVisibility);window.addEventListener('pagehide',dispose);
    ensureVisionIndex();updateAiButton();requestAnimationFrame(()=>{if(authorized()&&root.isConnected)loadAtlas();});
    return {el:root,dispose};
  }
  return {view,visionView,allowed,books,readingProgress,wipe};
})();
