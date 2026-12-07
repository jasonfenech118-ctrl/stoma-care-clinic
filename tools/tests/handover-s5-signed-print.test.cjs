// A signed Schedule 5 permit must never print as an empty S5 cell on the
// handover sheet: it prints its dated line, or the word "Signed" when there is
// no date. Synthetic rows only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
function source(name){
  const start=html.indexOf('function '+name+'(');assert.ok(start>=0,name);
  const lineEnd=html.indexOf('\n',start);
  return html.slice(start,html.slice(start,lineEnd).trim().endsWith('}')?lineEnd:html.indexOf('\n}',start)+2);
}
function printS5(t,rows){
  const dom=new JSDOM('<body><table id="hv-table"><tbody></tbody></table></body>',{runScripts:'outside-only'});
  t.after(()=>dom.window.close());
  const w=dom.window;
  Object.defineProperty(w.HTMLElement.prototype,'innerText',{configurable:true,get(){return this.textContent;}});
  Object.assign(w,{TODAY:'2026-12-07',fmtLabel:d=>d,fmtShortDate:d=>d,initialStomaCode:d=>d,
    htmlSafe:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
    hvIsInfectionNote:()=>false,handoverManualFont:null,HANDOVER_FONT_PX:13,HANDOVER_ROWS_PER_PAGE:16});
  for(const name of ['parseInitialStomas','parseRefashionings','parseStomas','stomaOperationHistory','patientStomaList','handoverSheetDocHTML'])w.eval(source(name));
  w.eval(fs.readFileSync(path.join(__dirname,'../../assets/surgical-rotation.js'),'utf8'));
  const body=w.document.querySelector('tbody');
  rows.forEach((r,i)=>{
    const tr=w.document.createElement('tr');
    tr.innerHTML=`<td><input class="hv-ward"><input class="hv-bed"></td><td>TEST-${i}</td><td><strong>Example</strong></td><td>Patient</td>
      <td><button class="hv-appl" data-appliance="Example appliance"></button><input class="hv-note"></td>
      <td><div class="hs-wrap"><button class="hs-btn" data-value=""></button><div class="hs-date-line"></div></div></td>
      <td><div class="hs-wrap"><button class="hs-btn" data-value="${r.value}"></button><div class="hs-date-line">${r.line||''}</div></div></td><td></td>`;
    tr.querySelector('.hv-ward').value='SW4';tr.querySelector('.hv-bed').value=String(i+1);
    tr._handoverPrintPatient={first_name:'Patient',surname:'Example',id_card:'TEST-'+i,};
    body.appendChild(tr);
  });
  const d=new JSDOM(w.handoverSheetDocHTML({autoPrint:false})).window.document;
  return [...d.querySelectorAll('.handover-front tbody tr:not(.wgblank)')].map(tr=>tr.children[6].textContent.replace(/\s+/g,' ').trim());
}
test('every Schedule 5 state prints something in the S5 cell',t=>{
  const out=printS5(t,[
    {value:'signed',line:'<span class="hs-date">Left 25/11 · Signed 27/11</span>'},
    {value:'signed',line:''},
    {value:'collected',line:'<span class="hs-date">Left 25/11 · Signed 27/11 · Collected 2/12</span>'},
    {value:'archived',line:''},
    {value:'in_ward',line:'<span class="hs-date">Left 4/12 · 3 days waiting</span>'},
    {value:'',line:''}
  ]);
  out.forEach((txt,i)=>assert.ok(txt.length>0,`row ${i} printed an empty S5 cell`));
  assert.match(out[0],/Signed 27\/11/);
  assert.match(out[1],/Signed/);
  // The black box (previous admission) prints black, never an empty ☐.
  assert.equal(out[3],'▉');
});
