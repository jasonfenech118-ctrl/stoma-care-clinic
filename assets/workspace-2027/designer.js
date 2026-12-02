/* ───────────────────────────────────────────────────────────────────────────
   Stoma Roster 2027 V2 — layout designer (Jason's account only).

   LAYOUT CONFIGURATION ONLY. It arranges the overview widgets (position →
   reading order, size, shown / hidden) and the patient-pathway diagram
   (steps and the arrows between them). It never touches clinical rules,
   access policies, records or the database schema: the only thing it saves
   is this layout, on the account (Supabase user_metadata.sr2027.design) and
   on this device.

   Draft → Preview → Publish → Roll back:
   - every change is a draft (kept on this device and the account) with Undo / Redo;
   - Preview shows the overview with the draft until you publish or discard it;
   - Publish saves it as the layout in use — the button only says "Published"
     after the server confirmed the save; a failure keeps the draft;
   - the last five published layouts are kept, and any of them can be put back.
   Mouse, touch and pen drag the boxes (they snap to a 24 px grid); keyboard:
   Tab to a box, arrow keys move it one step (Shift: four steps).
   ─────────────────────────────────────────────────────────────────────────── */
window.WSDesigner=(()=>{
  'use strict';
  const G=24,MAXX=60,MAXY=40;
  const WIDGETS={hero:'Welcome',kpis:'Key figures',clinic:"Today's clinic",priority:'Priority work',recent:'Recent & favourites',pathway:'Patient pathway'};
  const STEPS={register:['Register','patients'],siting:['Siting','appointments'],episode:['Episode','care'],encounter:['Encounter','patients'],discharge:['Discharge','care'],followup:['Follow-up','appointments']};
  const SIZE={1:'Small',2:'Medium',3:'Full width'};
  const DEFAULT={version:3,
    overview:[{id:'hero',x:0,y:0,w:3},{id:'kpis',x:0,y:3,w:3},{id:'clinic',x:0,y:6,w:2},{id:'priority',x:11,y:6,w:2},{id:'recent',x:0,y:9,w:2},{id:'pathway',x:11,y:9,w:2}],
    flow:{nodes:[{id:'register',x:0,y:1},{id:'episode',x:8,y:1},{id:'encounter',x:0,y:6},{id:'followup',x:8,y:6},{id:'siting',x:16,y:1,hidden:true},{id:'discharge',x:16,y:6,hidden:true}],
      edges:[['register','episode'],['episode','encounter'],['encounter','followup']]}};
  const clone=o=>JSON.parse(JSON.stringify(o));
  const int=(v,max,dflt)=>Number.isInteger(v)&&v>=0&&v<=max?v:dflt;
  // Accept only known ids and sane numbers; anything else falls back to the default.
  function recover(raw){
    if(!raw||raw.version!==3||!Array.isArray(raw.overview)||!raw.flow||!Array.isArray(raw.flow.nodes))return {config:clone(DEFAULT),repaired:raw!=null};
    const out=clone(DEFAULT);let repaired=false;
    const seen=new Set();
    out.overview=[];
    raw.overview.forEach(n=>{if(!n||!WIDGETS[n.id]||seen.has(n.id)){repaired=true;return;}seen.add(n.id);out.overview.push({id:n.id,x:int(n.x,MAXX,0),y:int(n.y,MAXY,0),w:[1,2,3].includes(n.w)?n.w:2,hidden:n.hidden===true||undefined});});
    DEFAULT.overview.forEach(d=>{if(!seen.has(d.id)){repaired=true;out.overview.push(clone(d));}});
    const ns=new Set();out.flow.nodes=[];
    raw.flow.nodes.forEach(n=>{if(!n||!STEPS[n.id]||ns.has(n.id)){repaired=true;return;}ns.add(n.id);out.flow.nodes.push({id:n.id,x:int(n.x,MAXX,0),y:int(n.y,MAXY,0),hidden:n.hidden===true||undefined});});
    DEFAULT.flow.nodes.forEach(d=>{if(!ns.has(d.id)){repaired=true;out.flow.nodes.push(clone(d));}});
    out.flow.edges=(Array.isArray(raw.flow.edges)?raw.flow.edges:[]).filter(e=>Array.isArray(e)&&STEPS[e[0]]&&STEPS[e[1]]&&e[0]!==e[1]);
    if(out.flow.edges.length!==(raw.flow.edges||[]).length)repaired=true;
    return {config:out,repaired};
  }
  // What the overview uses: widgets in reading order (top to bottom, then left to right), and the pathway steps.
  function resolve(config){
    const c=recover(config).config;
    const overview=c.overview.slice().sort((a,b)=>a.y-b.y||a.x-b.x).map(n=>({id:n.id,w:n.w,hidden:!!n.hidden}));
    const vis=c.flow.nodes.filter(n=>!n.hidden),ids=new Set(vis.map(n=>n.id)),edges=c.flow.edges.filter(e=>ids.has(e[0])&&ids.has(e[1]));
    // Follow the arrows from the first step; steps not on a chain follow by position.
    const incoming=new Set(edges.map(e=>e[1])),order=[],seen=new Set();
    const byPos=vis.slice().sort((a,b)=>a.y-b.y||a.x-b.x);
    const walk=id=>{if(seen.has(id))return;seen.add(id);order.push(id);edges.filter(e=>e[0]===id).forEach(e=>walk(e[1]));};
    byPos.filter(n=>!incoming.has(n.id)).forEach(n=>walk(n.id));byPos.forEach(n=>walk(n.id));
    return {overview,flow:{nodes:order.map(id=>({id,label:STEPS[id][0],target:STEPS[id][1]})),edges}};
  }
  // The stored design: {published, draft, history:[{at, config}]}.
  function cleanDesign(d){
    const out={};if(!d||typeof d!=='object')return out;
    if(d.published)out.published=recover(d.published).config;
    if(d.draft)out.draft=recover(d.draft).config;
    if(Array.isArray(d.history))out.history=d.history.filter(x=>x&&Number.isFinite(x.at)&&x.config).slice(0,5).map(x=>({at:x.at,config:recover(x.config).config}));
    return out;
  }

  /* ---------- the designer page ---------- */
  function view(ctx){
    const h=(...a)=>WSViews.h(...a),I=n=>WSIcons.svg(n);
    let design=cleanDesign(ctx.design());
    let draft=clone(design.draft||design.published||DEFAULT);
    let mode='overview',sel=null;
    const undo=[],redo=[];
    const canvas=h('div',{class:'v2-canvas',role:'application','aria-label':'Layout canvas. Tab to a box, then use the arrow keys to move it.','aria-describedby':'v2-canvas-help'});
    const edges=document.createElementNS('http://www.w3.org/2000/svg','svg');edges.setAttribute('class','v2-edges');edges.setAttribute('aria-hidden','true');
    const panel=h('div',{class:'v2-card'}),live=h('p',{class:'sr-only',role:'status','aria-live':'polite'});
    const saveBtn=h('button',{type:'button',class:'ws-btn ws-btn-primary v2-save',dataset:{state:'idle'},onclick:publish},I('check'),h('span',null,'Publish'));
    const undoBtn=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:doUndo,'aria-label':'Undo'},I('undo'),'Undo');
    const redoBtn=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:doRedo,'aria-label':'Redo'},I('redo'),'Redo');
    const previewBtn=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>{ctx.previewDesign(clone(draft));}},I('eye'),'Preview on the overview');
    const modes=[['overview','Overview layout'],['flow','Patient pathway']];
    const seg=h('div',{class:'v2-seg',role:'group','aria-label':'What to arrange'},modes.map(([id,l])=>h('button',{type:'button','aria-pressed':String(mode===id),dataset:{mode:id},onclick:()=>{mode=id;sel=null;seg.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===mode)));draw();}},l)));
    const history=h('div');
    const nodesOf=()=>mode==='overview'?draft.overview:draft.flow.nodes;
    const labelOf=n=>mode==='overview'?WIDGETS[n.id]:STEPS[n.id][0];
    const widthPx=n=>{const mob=matchMedia('(max-width:760px)').matches;return mode==='overview'?({1:mob?140:168,2:mob?180:240,3:mob?220:312})[n.w]:(mob?140:168);};
    function change(fn,msg){undo.push(clone(draft));if(undo.length>50)undo.shift();redo.length=0;fn();saveDraft();draw();if(msg)say(msg);}
    function doUndo(){if(!undo.length)return;redo.push(clone(draft));draft=undo.pop();saveDraft();draw();say('Undone.');}
    function doRedo(){if(!redo.length)return;undo.push(clone(draft));draft=redo.pop();saveDraft();draw();say('Redone.');}
    function say(t){live.textContent=t;}
    function saveDraft(){design.draft=clone(draft);ctx.saveDesign(design,false);}
    const bounds=()=>({w:Math.max(G*8,canvas.clientWidth||960),h:Math.max(G*8,canvas.clientHeight||460)});
    const clampPos=(n,x,y)=>{const b=bounds();const maxX=Math.max(0,Math.floor((b.w-widthPx(n)-4)/G)),maxY=Math.max(0,Math.floor((b.h-48)/G));return [Math.max(0,Math.min(maxX,x)),Math.max(0,Math.min(maxY,y))];};
    function draw(){
      const list=nodesOf(),b=bounds();
      canvas.replaceChildren(edges);
      list.forEach(n=>{
        const [x,y]=clampPos(n,n.x,n.y);
        const el=h('button',{type:'button',class:'v2-node'+(sel===n.id?' is-selected':'')+(n.hidden?' is-hidden':''),dataset:{node:n.id,w:String(mode==='overview'?n.w:1)},style:'left:'+(x*G)+'px;top:'+(y*G)+'px',
          'aria-label':labelOf(n)+(n.hidden?', hidden':'')+(mode==='overview'?', '+SIZE[n.w]:'')+'. Position '+(x+1)+', '+(y+1)+'. Arrow keys move it.','aria-pressed':String(sel===n.id)},I('grip'),h('span',null,labelOf(n)),mode==='overview'?h('span',{class:'v2-node-size'},SIZE[n.w]):null);
        el.addEventListener('click',()=>{if(el.__dragged){el.__dragged=false;return;}sel=n.id;draw();canvas.querySelector('[data-node="'+n.id+'"]').focus();});
        el.addEventListener('keydown',e=>{const step=e.shiftKey?4:1;const d={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key];
          if(!d)return;e.preventDefault();const [nx,ny]=clampPos(n,n.x+d[0],n.y+d[1]);if(nx===n.x&&ny===n.y)return;
          change(()=>{n.x=nx;n.y=ny;sel=n.id;},labelOf(n)+' moved to '+(nx+1)+', '+(ny+1)+'.');canvas.querySelector('[data-node="'+n.id+'"]').focus();});
        dragify(el,n);
        canvas.append(el);
      });
      drawEdges();drawPanel();drawHistory();
      undoBtn.disabled=!undo.length;redoBtn.disabled=!redo.length;
      void b;
    }
    function drawEdges(){
      edges.replaceChildren();
      let pairs;
      if(mode==='overview'){const ord=draft.overview.filter(n=>!n.hidden).slice().sort((a,b)=>a.y-b.y||a.x-b.x).map(n=>n.id);pairs=ord.slice(1).map((id,i)=>[ord[i],id]);}
      else{const vis=new Set(draft.flow.nodes.filter(n=>!n.hidden).map(n=>n.id));pairs=draft.flow.edges.filter(e=>vis.has(e[0])&&vis.has(e[1]));}
      const NS='http://www.w3.org/2000/svg';
      const defs=document.createElementNS(NS,'defs'),mk=document.createElementNS(NS,'marker'),ar=document.createElementNS(NS,'path');
      mk.setAttribute('id','v2-arrow');mk.setAttribute('viewBox','0 0 10 10');mk.setAttribute('refX','9');mk.setAttribute('refY','5');mk.setAttribute('markerWidth','8');mk.setAttribute('markerHeight','8');mk.setAttribute('orient','auto-start-reverse');
      ar.setAttribute('d','M0 0L10 5L0 10z');mk.append(ar);defs.append(mk);edges.append(defs);
      // From the edge of one box to the edge of the other, with an arrowhead.
      const box=id=>{const el=canvas.querySelector('[data-node="'+id+'"]');return el?{x:el.offsetLeft+el.offsetWidth/2,y:el.offsetTop+el.offsetHeight/2,hw:el.offsetWidth/2+2,hh:el.offsetHeight/2+2}:null;};
      const clip=(c,dx,dy)=>{const t=Math.min(dx?c.hw/Math.abs(dx):Infinity,dy?c.hh/Math.abs(dy):Infinity);return {x:c.x+dx*t,y:c.y+dy*t};};
      requestAnimationFrame(()=>pairs.forEach(([a,b])=>{const p=box(a),q=box(b);if(!p||!q)return;const dx=q.x-p.x,dy=q.y-p.y;if(!dx&&!dy)return;
        const s=clip(p,dx,dy),e=clip(q,-dx,-dy),l=document.createElementNS(NS,'line');
        l.setAttribute('x1',s.x);l.setAttribute('y1',s.y);l.setAttribute('x2',e.x);l.setAttribute('y2',e.y);l.setAttribute('marker-end','url(#v2-arrow)');l.dataset.edge=a+'>'+b;edges.append(l);}));
    }
    function drawPanel(){
      const n=nodesOf().find(x=>x.id===sel);
      if(!n){panel.replaceChildren(h('h2',null,'Selected box'),h('p',{class:'ws-note'},'Select a box to change its size, hide it'+(mode==='flow'?', or connect it to another step':'')+'.'));return;}
      const kids=[h('h2',null,labelOf(n))];
      if(mode==='overview'){
        const sz=h('div',{class:'v2-seg',role:'group','aria-label':'Size of '+labelOf(n)},[1,2,3].map(w=>h('button',{type:'button','aria-pressed':String(n.w===w),onclick:()=>change(()=>{n.w=w;},labelOf(n)+': '+SIZE[w]+'.')},SIZE[w])));
        kids.push(h('p',{class:'ws-note'},'Size'),sz);
      }
      kids.push(h('div',{class:'v2-toolbar'},h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-pressed':String(!!n.hidden),onclick:()=>change(()=>{n.hidden=n.hidden?undefined:true;},labelOf(n)+(n.hidden?' shown.':' hidden.'))},n.hidden?'Show it':'Hide it')));
      if(mode==='flow'){
        const others=draft.flow.nodes.filter(x=>x.id!==n.id);
        kids.push(h('p',{class:'ws-note'},'Arrows from '+labelOf(n)),h('div',{class:'v2-toolbar'},others.map(o=>{const on=draft.flow.edges.some(e=>e[0]===n.id&&e[1]===o.id);
          return h('button',{type:'button',class:'ws-btn ws-btn-sm','aria-pressed':String(on),dataset:{connect:o.id},onclick:()=>change(()=>{if(on)draft.flow.edges=draft.flow.edges.filter(e=>!(e[0]===n.id&&e[1]===o.id));else draft.flow.edges.push([n.id,o.id]);},(on?'Arrow removed: ':'Arrow added: ')+labelOf(n)+' → '+STEPS[o.id][0]+'.')},'→ '+STEPS[o.id][0]);})));
      }
      panel.replaceChildren(...kids);
    }
    function drawHistory(){
      const list=design.history||[];
      history.replaceChildren(h('h2',null,'Published versions'),list.length?h('ul',{class:'ws-timeline'},list.map((v,i)=>h('li',null,new Date(v.at).toLocaleString('en-MT',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Malta'}),i===0?' (in use)':' ',
        i>0?h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>rollback(i)},I('history'),'Put this version back'):null))):h('p',{class:'ws-note'},'Nothing published yet — the default layout is in use.'));
    }
    // Pointer drag with a snapped ghost; a tap (under 6 px) is a click.
    function dragify(el,n){
      let g=null;
      el.addEventListener('pointerdown',e=>{if(!e.isPrimary||e.button>0)return;g={id:e.pointerId,sx:e.clientX,sy:e.clientY,ox:el.offsetLeft,oy:el.offsetTop,moved:false,ghost:null};try{el.setPointerCapture(e.pointerId);}catch(_){}});
      el.addEventListener('pointermove',e=>{if(!g||e.pointerId!==g.id)return;const dx=e.clientX-g.sx,dy=e.clientY-g.sy;
        if(!g.moved){if(Math.hypot(dx,dy)<6)return;g.moved=true;el.classList.add('is-dragging');g.ghost=h('div',{class:'v2-ghost',style:'width:'+el.offsetWidth+'px;height:'+el.offsetHeight+'px'});canvas.append(g.ghost);}
        const b=bounds(),x=Math.max(0,Math.min(b.w-el.offsetWidth,g.ox+dx)),y=Math.max(0,Math.min(b.h-el.offsetHeight,g.oy+dy));
        el.style.left=x+'px';el.style.top=y+'px';const [sx,sy]=clampPos(n,Math.round(x/G),Math.round(y/G));g.ghost.style.left=sx*G+'px';g.ghost.style.top=sy*G+'px';g.snap=[sx,sy];});
      const end=(e,cancel)=>{if(!g||e.pointerId!==g.id)return;const moved=g.moved,snap=g.snap;if(g.ghost)g.ghost.remove();el.classList.remove('is-dragging');g=null;
        if(!moved)return;el.__dragged=true;
        if(cancel||!snap||(snap[0]===n.x&&snap[1]===n.y)){draw();return;}
        change(()=>{n.x=snap[0];n.y=snap[1];sel=n.id;},labelOf(n)+' moved to '+(snap[0]+1)+', '+(snap[1]+1)+'.');};
      el.addEventListener('pointerup',e=>end(e,false));
      el.addEventListener('pointercancel',e=>end(e,true));
    }
    async function publish(){
      if(saveBtn.dataset.state==='saving')return;          // no duplicate submissions
      saveBtn.dataset.state='saving';saveBtn.disabled=true;saveBtn.querySelector('span').textContent='Publishing…';
      const next=cleanDesign(design);const prev=next.published;
      next.history=[{at:Date.now(),config:clone(draft)}].concat(next.history||(prev?[{at:Date.now()-1,config:prev}]:[])).slice(0,5);
      next.published=clone(draft);delete next.draft;
      const ok=await ctx.saveDesign(next,true);
      saveBtn.disabled=false;
      if(ok){design=next;saveBtn.dataset.state='saved';saveBtn.querySelector('span').textContent='Published';ctx.toast('Layout published.');ctx.previewDesign(null);drawHistory();setTimeout(()=>{if(saveBtn.dataset.state==='saved'){saveBtn.dataset.state='idle';saveBtn.querySelector('span').textContent='Publish';}},2500);}
      else{saveBtn.dataset.state='error';saveBtn.querySelector('span').textContent='Not published — try again';say('Publishing failed. The draft is kept.');}
    }
    async function rollback(i){
      const v=(design.history||[])[i];if(!v)return;
      if(!(await ctx.confirm('Put back the layout published on '+new Date(v.at).toLocaleString('en-MT',{dateStyle:'medium',timeStyle:'short',timeZone:'Europe/Malta'})+'? The current layout stays in the version list.')))return;
      const next=cleanDesign(design);next.history=[{at:Date.now(),config:clone(v.config)}].concat(next.history||[]).slice(0,5);next.published=clone(v.config);
      const ok=await ctx.saveDesign(next,true);
      if(ok){design=next;draft=clone(v.config);delete design.draft;undo.length=0;redo.length=0;draw();ctx.toast('Earlier layout put back.');}
      else ctx.toast('Could not put the earlier layout back. Nothing was changed.');
    }
    const reset=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>change(()=>{draft=clone(DEFAULT);sel=null;},'Draft reset to the default layout (not published).')},I('refresh'),'Reset draft to default');
    const discard=h('button',{type:'button',class:'ws-btn ws-btn-sm',onclick:()=>change(()=>{draft=clone(design.published||DEFAULT);sel=null;},'Draft discarded.')},I('trash'),'Discard draft');
    const el=h('div',null,
      h('p',{class:'ws-note'},'Layout only — this never changes clinical rules, access or records. Changes are a draft until you publish them.'),
      h('div',{class:'v2-toolbar'},seg,undoBtn,redoBtn,reset,discard,previewBtn,saveBtn),
      h('p',{id:'v2-canvas-help',class:'ws-note'},'Drag a box (it snaps to the grid), or Tab to it and use the arrow keys (Shift moves four steps). '+'Overview: the arrows show the reading order of the overview.'),
      canvas,live,
      h('div',{class:'v2-grid',style:'margin-top:14px'},h('div',{class:'v2-w-6'},panel),h('div',{class:'v2-w-6'},h('div',{class:'v2-card'},history))));
    document.addEventListener('keydown',function onKey(e){if(!document.body.contains(canvas)){document.removeEventListener('keydown',onKey);return;}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement&&document.activeElement.tagName||'')){e.preventDefault();e.shiftKey?doRedo():doUndo();}});
    requestAnimationFrame(draw);
    window.addEventListener('resize',function onR(){if(!document.body.contains(canvas)){window.removeEventListener('resize',onR);return;}drawEdges();});
    return {el};
  }
  return {DEFAULT,WIDGETS,STEPS,recover,resolve,cleanDesign,view};
})();
