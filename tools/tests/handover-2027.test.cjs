// The Handover in the 2027 look, on paper and in its own tab. Only the look is
// new: the patients, their order, the words, the marks and the colour coding are
// the ones of the current version, whose own sheet does not change.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const read=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');
const html=read('index.html'),sheetJS=read('assets/handover-sheet-2027.js');
function source(name){const m=html.match(new RegExp('(?:async )?function '+name+'\\('));assert.ok(m,name);return html.slice(m.index,html.indexOf('\n}',m.index)+2);}
const builder=source('handoverSheetDocHTML');
const tick=async(n=8)=>{for(let i=0;i<n;i++)await new Promise(r=>setImmediate(r));};

// ward, bed, surname, discharge letter, Schedule 5, its dates, extra class of the row, note
const ROWS=[
  ['SW4','1','Orange','','','','','Routine review · flange due 29 Dec 2026'],
  ['SW4','2','Red','done','in_ward','Left 20/12 · 8 days waiting','','MRSA +ve, side room'],
  ['WONDERLAND','12','Brown','','signed','Left 20/12 · Signed 23/12','','rod due 30 Dec 2026'],
  ['SW2','3','Fistula','','collected','Left 20/12 · Signed 23/12 · Collected 27/12','hv-fistula','Bag & skin <care>'],
];
function sheet(t,opts,rows=ROWS){
  const dom=new JSDOM('<table id="hv-table"><tbody>'+rows.map((r,i)=>`<tr class="${r[6]}"><td><input class="hv-ward"><input class="hv-bed"></td><td><span class="hv-id-text">TEST-${i}</span><button>Copy</button></td>
    <td><strong>${r[2]}</strong></td><td>Sample</td><td><button class="hv-appl" data-appliance="Ileo: Test bag 57mm"></button><input class="hv-note"></td>
    <td><button class="hs-btn" data-value="${r[3]}"></button>${r[3]==='done'?'<div class="hs-date-line">Done 27/12</div>':''}</td><td><button class="hs-btn" data-value="${r[4]}"></button><div class="hs-date-line">${r[5]}</div></td></tr>`).join('')+'</tbody></table>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());const w=dom.window;
  rows.forEach((r,i)=>{const tr=w.document.querySelectorAll('tr')[i];tr.querySelector('.hv-ward').value=r[0];tr.querySelector('.hv-bed').value=r[1];tr.querySelector('.hv-note').value=r[7];});
  Object.defineProperty(w.HTMLElement.prototype,'innerText',{configurable:true,get(){return this.textContent;}});
  Object.assign(w,{TODAY:'2026-12-28',fmtLabel:d=>d,fmtShortDate:d=>d,handoverManualFont:null,HANDOVER_FONT_PX:13,HANDOVER_ROWS_PER_PAGE:16,
    htmlSafe:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),hvIsInfectionNote:s=>/CRE|VRE|\+ve/i.test(s)});
  w.eval(sheetJS);w.eval(builder);
  const out=w.handoverSheetDocHTML({autoPrint:false,...opts}),doc=new JSDOM(out);t.after(()=>doc.window.close());
  return {w,out,d:doc.window.document};
}
const said=el=>el.textContent.replace(/\s+/g,' ').trim();

test('the current version prints as before: Arial, its own marks and widths, nothing of 2027',t=>{
  const a=sheet(t,{}),b=sheet(t,{look:''});
  assert.equal(a.out,b.out);
  const css=a.d.querySelector('style').textContent;
  assert.match(css,/body\{font-family:Arial,Helvetica,sans-serif;color:#000/);
  assert.doesNotMatch(css,/Inter|hv-mark|handover-card/);
  assert.equal(a.d.querySelectorAll('.hv-mark,.handover-card,.hv-nb,.hv-date-part').length,0);
  assert.deepEqual([...a.d.querySelectorAll('.handover-front col')].map(c=>c.style.width),['5.5%','5.5%','7.2%','7.2%','61.1%','5.5%','8%']);
  assert.match(said(a.d.querySelector('.hv-legend')),/✔ done ■ permit left in ward ▉ previous admission ☐ not done · signed permits show their Signed date$/);
});

test('printed from 2027: the same patients, order, words and dates on both sides, in the 2027 letters',t=>{
  const a=sheet(t,{}).d,b=sheet(t,{look:'2027'}).d;
  for(const side of ['.handover-front','.handover-reverse']){
    const rows=d=>[...d.querySelectorAll(side+' tr')].map(tr=>[tr.className,[...tr.children].map(said)]);
    assert.deepEqual(rows(b),rows(a),side);
  }
  assert.match(b.querySelector('style').textContent,/body\{font-family:Inter,Arial/);
  assert.equal(b.querySelectorAll('.handover-page').length,2);
  for(const side of ['.handover-front','.handover-reverse']){
    const widths=[...b.querySelectorAll(side+' col')].map(c=>parseFloat(c.style.width));
    assert.equal(widths.length,7);assert.ok(Math.abs(widths.reduce((n,x)=>n+x,0)-100)<0.01,side+' columns fill the page: '+widths);
  }
});

test('printed from 2027: the colour coding is not changed',t=>{
  const a=sheet(t,{}).d,b=sheet(t,{look:'2027'}).d;
  const code=d=>[...d.querySelectorAll('.handover-front tbody tr:not(.wgblank)')].map(tr=>({ward:tr.className,infected:tr.querySelector('.capp').className,
    red:[...tr.querySelectorAll('.pinf')].map(said),bold:[...tr.querySelectorAll('.capp b')].map(said),box:[...tr.querySelectorAll('.pfis')].map(said)}));
  assert.deepEqual(code(b),code(a));
  assert.deepEqual(code(b).map(r=>[r.infected,r.red,r.box]),[['capp',[],[]],['capp capp-inf',['MRSA +ve'],[]],['capp',[],[]],['capp',[],['FISTULA']]]);
  const css=x=>x.querySelector('style').textContent;
  for(const rule of [/\.pinf\{[^}]*color:#b10000;text-decoration:underline/,/td\.capp-inf\{[^}]*border-left:4px solid #c40000;background:#ffe3e3!important/,/thead \.cols th\.icon\{[^}]*background:#ffd54a/]){
    assert.match(css(a),rule);assert.match(css(b),rule);
  }
});

test('printed from 2027: every mark is one drawn box; a signed permit shows its date and no mark',t=>{
  const d=sheet(t,{look:'2027'}).d;
  const cells=[...d.querySelectorAll('.handover-front tbody tr:not(.wgblank)')].map(tr=>[...tr.querySelectorAll('.cbx')].map(c=>[[...c.querySelectorAll('.hv-mark')].map(m=>m.className+m.textContent).join(),said(c.querySelector('.cbx-d')||{textContent:''})]));
  assert.deepEqual(cells,[
    [['hv-mark is-open☐',''],['hv-mark is-open☐','']],
    [['hv-mark is-tick✔','Done 27/12'],['hv-mark is-ward■','Left 20/12 · 8 days waiting']],
    [['hv-mark is-open☐',''],['','Left 20/12 · Signed 23/12']],
    [['hv-mark is-open☐',''],['hv-mark is-black▉','Left 20/12 · Signed 23/12 · Collected 27/12']]]);
  // The dash and the bed stay together when a long ward name takes a second line.
  assert.equal(said(d.querySelectorAll('.hv-ward-value')[2]),'WONDERLAND - 12');
  assert.equal(d.querySelectorAll('.hv-ward-value .hv-nb')[2].textContent,'- 12');
});

test('both sheets say which letters they use, so ✔ ■ ▉ and Maltese names open correctly from a saved file',t=>{
  for(const look of ['','2027']){
    const {out,d}=sheet(t,{look},[['SW4','1','Għawdxi','done','collected','Left 20/12','','Ċensu Żerafa']]);
    assert.match(out,/^<!DOCTYPE html><html><head><meta charset="utf-8">/);
    assert.match(d.querySelector('.handover-front').textContent,/Għawdxi/);
  }
});

// The sheet waits for the 2027 letters before it is fitted, but never for long.
function open(t,{fetch,fonts}={}){
  const dom=new JSDOM(sheet(t,{look:'2027'}).out,{runScripts:'outside-only'});t.after(()=>dom.window.close());
  const w=dom.window,d=w.document,timers=[];
  Object.defineProperty(d,'readyState',{get:()=>'complete'});
  w.setTimeout=(fn,ms)=>{timers.push({fn,ms});return timers.length;};w.clearTimeout=id=>{if(timers[id-1])timers[id-1].off=true;};
  w.HTMLElement.prototype.getBoundingClientRect=()=>({width:0,height:1});
  if(fetch)w.fetch=fetch;if(fonts)Object.defineProperty(d,'fonts',{value:fonts});
  w.eval(d.querySelector('script').textContent);
  return {w,d,timers,ready:()=>d.documentElement.dataset.handoverReady==='1'};
}
test('the 2027 sheet waits for its letters, and prints in Arial when they do not come',async t=>{
  // Nothing to wait for in this browser: fitted at once.
  assert.equal(open(t).ready(),true);
  // The letters arrive: loaded for the words of this sheet, then fitted.
  const asked=[],fonts={load:(f,text)=>{asked.push([f,text]);return Promise.resolve([1]);}};
  let page=open(t,{fonts,fetch:async()=>({ok:true,text:async()=>'@font-face{font-family:Inter}'})});
  assert.equal(page.ready(),false,'not measured in other letters first');await tick();
  assert.equal(page.ready(),true);assert.ok(page.d.getElementById('hv-letters'));
  assert.deepEqual(asked.map(a=>a[0]),['400','600','700','800'].map(w=>w+' 14px Inter'));assert.match(asked[0][1],/WONDERLAND/);
  // No connection, or an answer that is not the letters.
  for(const fetch of [async()=>{throw new Error('offline');},async()=>({ok:false})]){
    page=open(t,{fonts,fetch});await tick();
    assert.equal(page.ready(),true);assert.equal(page.d.getElementById('hv-letters'),null);
  }
  // No answer at all: 2.5 seconds at most, and a late answer changes nothing on a sheet already fitted.
  let answer;page=open(t,{fonts,fetch:()=>new Promise(r=>{answer=r;})});await tick();
  assert.equal(page.ready(),false);const wait=page.timers.find(x=>x.ms>=1000);assert.equal(wait.ms,2500);
  wait.fn();assert.equal(page.ready(),true);
  answer({ok:true,text:async()=>'@font-face{font-family:Inter}'});await tick();
  assert.equal(page.d.getElementById('hv-letters'),null);
});

// Which look: Print / PDF follows the page it is pressed on; the saved days are everybody's.
function app(t,{embed=false,launched=false}={}){
  const dom=new JSDOM('<div id="hv-body"><table id="hv-table"><tbody><tr></tr></tbody></table></div>',{runScripts:'outside-only',url:'https://example.test/app/index.html'});
  t.after(()=>dom.window.close());const w=dom.window,looks=[],opened=[],blobs=[];
  if(embed)w.document.documentElement.classList.add('ws-embed');
  Object.assign(w,{TODAY:'2026-12-28',_snapshotBusy:false,loadHandover:async()=>{},alert:m=>{throw new Error(m);},RosterVersion:{launched:()=>launched},
    handoverSheetDocHTML:o=>{looks.push(o.look);return '<html>sheet ✔</html>';},SB:{from:()=>({upsert:async()=>({error:null})})},
    open:u=>{opened.push(u);return {closed:false,close(){},document:{open(){},write(){},close(){}}};}});
  w.URL.createObjectURL=b=>{blobs.push(b);return 'blob:x';};w.URL.revokeObjectURL=()=>{};
  for(const f of ['printHandover','captureHandoverSnapshot','openHandoverInNewTab','openHandoverSnapshot','downloadHandoverSnapshot'])w.eval(source(f));
  return {w,looks,opened,blobs};
}
test('Print / PDF from 2027 has the 2027 look, from the current version its own; saved days change only when 2027 is official',async t=>{
  for(const [embed,launched,print,saved] of [[false,false,'',''],[true,false,'2027',''],[true,true,'2027','2027'],[false,true,'','']]){
    const a=app(t,{embed,launched});await a.w.printHandover();await a.w.captureHandoverSnapshot({auto:true});
    assert.deepEqual(a.looks,[print,saved],JSON.stringify({embed,launched}));
  }
});

test('a saved day opens and downloads as UTF-8, so its marks are readable',async t=>{
  const a=app(t);a.w.fetchSnapshotImage=async()=>({html_data:'<html>✔ ■ Għawdxi</html>',snapshot_date:'2026-12-20'});
  a.w.document.addEventListener('click',e=>{e.preventDefault();a.file=e.target.download;});
  await a.w.openHandoverSnapshot('1');await a.w.downloadHandoverSnapshot('1');
  assert.equal(a.blobs.length,2);for(const b of a.blobs)assert.equal(b.type,'text/html;charset=utf-8');
  const bytes=await new Promise(res=>{const r=new a.w.FileReader();r.onload=()=>res(Buffer.from(r.result));r.readAsArrayBuffer(a.blobs[1]);});
  assert.deepEqual([...bytes.subarray(0,3)],[0xEF,0xBB,0xBF],'the file itself says it is UTF-8');
  assert.equal(bytes.subarray(3).toString('utf8'),'<html>✔ ■ Għawdxi</html>');assert.equal(a.file,'handover-2026-12-20.html');
});

test('the Handover in its own tab stays on the Handover, in the look it was opened from',t=>{
  assert.deepEqual([false,true].map(embed=>{const a=app(t,{embed});a.w.openHandoverInNewTab();return a.opened[0];}),
    ['https://example.test/app/handover.html','https://example.test/app/handover.html?look=2027']);
  // handover.html, also from an old bookmark.
  const script=read('handover.html').match(/<script>([\s\S]*?)<\/script>/)[1];
  const goes=(search,launched)=>{let to;new Function('location','window','RosterVersion',script)({pathname:'/app/handover.html',origin:'https://example.test',search,replace:u=>{to=u;}},{RosterVersion:{launched:()=>launched}},{launched:()=>launched});return to.replace('https://example.test/app/','');};
  assert.equal(goes('',false),'index.html#handover');
  assert.equal(goes('?look=2027',false),'index.html?stay=1&look=2027#handover');
  assert.equal(goes('',true),'index.html?stay=1&look=2027#handover','from the launch a bookmark opens it in the 2027 look');
});
