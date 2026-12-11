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
  let privateData=null,privateEpoch=0;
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
  let r2Request=null;
  function wipe(){privateData=null;privateEpoch++;if(r2Request)r2Request.abort();r2Request=null;if(window.StomaDriveReader)StomaDriveReader.wipe();}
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
            h('button',{type:'button',class:'ws-btn v2-lib-read',onclick:showPrivate},I('book'),'Read book'))));
    }
    function showPrivate(){
      if(!privateVisible()){showList();return;}
      let selected=4,fontOffset=0,busy=false,storedHandle=null;
      const epoch=privateEpoch,authorized=()=>privateVisible()&&epoch===privateEpoch;
      const drive=window.StomaDriveReader;
      const r2=r2Endpoint();
      let cloudBusy=false,cloudReady=false,cloudSource=false;
      const title=h('h2',{class:'v2-native-title'},privateRef.title);
      const nav=h('nav',{class:'v2-native-nav','aria-label':'Book chapters'});
      const article=h('article',{class:'v2-card v2-native-article','aria-label':'Chapter text'});
      const search=h('input',{type:'search',class:'v2-lib-q',placeholder:'Search chapters or book text…','aria-label':'Search book'});
      const status=h('p',{class:'ws-note',role:'status'});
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
          if(await loadCopy(blob)&&authorized()){r2Status.textContent='Book loaded from private Cloudflare storage.';}
        }catch(e){if(authorized())r2Status.textContent=(e.name==='AbortError'?'Cloud loading timed out.':e.message)+' Use the local file fallback if needed.';}
        finally{clearTimeout(timer);if(r2Request===controller)r2Request=null;cloudBusy=false;if(authorized())r2Open.disabled=false;}
      }
      const r2Panel=h('section',{class:'v2-card v2-drive-panel','aria-label':'Private Cloudflare library'},h('div',{class:'v2-drive-row'},r2Open),r2Status);
      const cloudPanel=h('section',{class:'v2-card v2-drive-panel','aria-label':'Private Google Drive connection'},
        h('div',{class:'v2-drive-row'},cloudConnect,cloudPick,cloudDisconnect),cloudStatus,setup);
      const prev=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>open(selected-1,true)},I('chevronLeft'),'Previous');
      const next=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>open(selected+1,true)},'Next',I('chevronRight'));
      const label=h('span',{class:'v2-lib-meta','aria-live':'polite'});
      function resize(delta){
        fontOffset=Math.max(-3,Math.min(7,fontOffset+delta));
        article.style.setProperty('--reading-adjust',fontOffset+'px');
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
        const usable=Math.max(1,window.innerHeight-(window.matchMedia('(max-width:760px)').matches?85:12));
        const top=Math.max(0,progress.getBoundingClientRect().bottom+8);
        const travel=rect.height-Math.max(1,usable-top);
        const fraction=rect.top>=usable?0:travel<=0?(rect.bottom<=usable?1:0):clamp01((top-rect.top)/travel);
        const p=readingProgress(privateData.chapters.map(c=>c.pages.length),selected,fraction);
        if(!p)return;
        bookValue.textContent=p.book+'% · '+(100-p.book)+'% left';
        chapterValue.textContent=p.chapter+'% · '+(100-p.chapter)+'% left';
        bookBar.value=p.book;chapterBar.value=p.chapter;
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
        const q=search.value.trim().toLowerCase();
        const matching=[];
        nav.replaceChildren(...links.map((b,i)=>{
          const c=privateChapters[i],data=privateData&&privateData.chapters[i];
          const hit=!q||c[1].toLowerCase().includes(q)||data&&data.pages.some(p=>p.blocks.some(x=>x.text&&x.text.toLowerCase().includes(q)));
          if(!hit)return null;
          matching.push(i);
          if(i===selected)b.setAttribute('aria-current','true');else b.removeAttribute('aria-current');
          return b;
        }).filter(Boolean));
        if(!nav.children.length)nav.append(h('p',{class:'ws-note'},'No matching chapters.'));
        const choices=matching.includes(selected)?matching:[selected,...matching];
        picker.replaceChildren(...choices.map(i=>h('option',{value:i},privateChapters[i][1])));
        picker.value=String(selected);
      }
      function textWithMatch(tag,value,q){
        if(!q)return h(tag,null,value);
        const low=value.toLowerCase(),parts=[];let at=0,pos;
        while((pos=low.indexOf(q,at))!==-1){parts.push(value.slice(at,pos),h('mark',null,value.slice(pos,pos+q.length)));at=pos+q.length;}
        parts.push(value.slice(at));return h(tag,null,...parts);
      }
      function open(i,scroll){
        selected=Math.max(0,Math.min(privateChapters.length-1,i));
        prev.disabled=!privateData||selected===0;next.disabled=!privateData||selected===privateChapters.length-1;
        label.textContent=(selected+1)+' / '+privateChapters.length;
        renderNav();
        const c=privateChapters[selected],q=search.value.trim().toLowerCase();
        const heading=h('h1',null,c[1]);
        if(!privateData){
          article.replaceChildren(heading,h('div',{class:'v2-native-empty'},
            h('h3',null,'Load book'),
            h('p',null,'The private cloud reader loads the book when configured. Until then, download and select the JSON using the fallback below.'),
            h('div',{class:'v2-native-load-actions'},
              h('a',{class:'ws-btn',href:download.getAttribute('href'),target:'_blank',rel:'noopener noreferrer'},'1. Download book'),
              h('button',{type:'button',class:'ws-btn v2-lib-read',disabled:busy,onclick:()=>file.click()},'2. Open downloaded book')),
            h('p',{class:'ws-note'},'On shared clinic computers, use these two buttons. On a personal computer, you can optionally link the downloaded file for easier reopening.')));
        }else{
          const data=privateData.chapters[selected],nodes=[heading];
          for(const page of data.pages){
            for(const b of page.blocks){
              if(b.kind==='figure'||b.kind==='source'){
                const img=h('img',{src:'data:image/jpeg;base64,'+b.jpeg,alt:'Source figure, reader page '+page.page,loading:'lazy',decoding:'async'});
                nodes.push(b.kind==='source'?h('details',{class:'v2-native-source'},h('summary',null,'View original table or diagram · reader page '+page.page),img):h('figure',null,img));
              }else nodes.push(textWithMatch(b.kind==='heading'?'h2':b.kind==='caption'?'figcaption':'p',b.text,q));
            }
          }
          article.replaceChildren(...nodes);
        }
        article.style.setProperty('--reading-adjust',fontOffset+'px');
        if(scroll)article.scrollIntoView({block:'start',behavior:'auto'});
        refreshReadingProgress();
      }
      async function loadCopy(chosen){
        if(!chosen||busy||!authorized())return false;
        busy=true;status.textContent='Opening reading copy…';load.disabled=remember.disabled=reopen.disabled=true;
        try{
          if(chosen.size>80000000)throw Error('Reader file is too large.');
          const d=JSON.parse(await chosen.text());if(!validPrivate(d))throw Error('Choose the Stoma_Library_Clinical_Atlas_Enhanced.reader.json file, not the PDF.');
          if(!authorized())return false;
          privateData=d;cloudSource=false;status.textContent='Book ready · private browser session';open(selected,false);return true;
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
      search.addEventListener('input',()=>{renderNav();if(privateData)open(selected,false);});
      root.replaceChildren(
        h('div',{class:'v2-native-shell'},
          h('div',{class:'v2-native-toolbar'},h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:showList},I('back'),'All books'),title,
            h('div',{class:'v2-native-actions'},smaller,larger)),
          r2Panel,
          h('details',{class:'v2-drive-fallback'},h('summary',null,'Alternative Google Drive connection'),cloudPanel),
          h('details',{class:'v2-drive-fallback'},h('summary',null,'Local file fallback'),h('div',{class:'v2-native-tools'},file,download,load,remember,reopen,forget,status)),
          progress,
          h('div',{class:'v2-native-layout'},
            h('aside',{class:'v2-card v2-native-side'},h('h3',null,'Chapters'),search,picker,nav),
            h('div',{class:'v2-native-content'},article,
              h('div',{class:'v2-lib-bar'},prev,label,next),
              h('footer',{class:'v2-native-footer'},'Historical reference · 2001 · verify current clinical guidance. ',h('a',{href:privateRef.url,target:'_blank',rel:'noopener noreferrer'},'Original PDF'))))));
      status.textContent=privateData?'Book ready · private browser session':'Select the downloaded book to begin.';
      open(selected,false);if(r2){if(!privateData)openR2();}else{initCloud();if(!drive||!drive.config())restoreHandle();}
    }
    function showList(){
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
    if(pre)showBook(pre,params.ch);else showList();
    return {el:root};
  }
  return {view,allowed,books,readingProgress,wipe};
})();
