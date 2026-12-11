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
      root.replaceChildren(
        h('div',{class:'ws-panel-nav'},h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:showList},I('back'),'All books')),
        h('section',{class:'v2-card'},
          h('h2',null,privateRef.title),h('p',{class:'v2-lib-meta'},privateRef.meta),
          h('p',{class:'ws-note'},'Historical reference, first published in 2001. Check current clinical guidance before applying recommendations. Copyright remains with the rights holder.'),
          h('p',{class:'ws-note'},'Sign in to the authorized Google account. If the embedded viewer is blocked or lacks a search or zoom control, open the secure PDF in a new tab. Do not share without the appropriate licence.'),
          h('a',{class:'ws-btn',href:privateRef.url,target:'_blank',rel:'noopener noreferrer'},'Open secure PDF in Google Drive')),
        h('section',{class:'v2-card v2-lib-reader',style:'margin-top:12px','aria-label':'Private PDF reader'},
          h('iframe',{class:'v2-lib-frame',src:privateRef.preview,title:privateRef.title,referrerpolicy:'no-referrer',allowfullscreen:true})));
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
  return {view,allowed,books};
})();
