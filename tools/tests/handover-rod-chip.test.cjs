// A pending rod (recorded, not yet removed) must be VISIBLE on the handover row
// as a colour-coded chip — and still carry the hidden print data so the ward
// sheet prints "rod due <date>". A removed rod, or none, shows nothing. The chip
// is a reminder: the rod is recorded and removed in the Encounter, so tapping it
// opens the patient's Encounter (the profile when the Encounter is unavailable).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const fn=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>=0,name);return html.slice(i,html.indexOf('\n}',i)+2);};

function ctx(){
  const c=vm.createContext({
    htmlSafe:v=>String(v==null?'':v),
    fmtShortDate:v=>String(v||''),
    daysUntilDate:()=>2   // "Due in 2 days" → hv-flange-soon
  });
  ['cutYear','flangeDueMeta','rodStillDue','handoverRodPrintCarrier'].forEach(n=>vm.runInContext(fn(n),c));
  return c;
}

test('a pending rod renders a visible chip carrying the print data',()=>{
  const c=ctx();
  const out=c.handoverRodPrintCarrier({id:'p1',rod_removal_date:'2026-10-17',rod_removed_date:null});
  assert.match(out,/hv-rod-print/);                 // print still reads it
  assert.match(out,/data-rodprint="rod due 2026-10-17"/);
  assert.match(out,/hv-rodchip/);                   // visible chip class
  assert.doesNotMatch(out,/hidden/);                // not hidden any more
  assert.match(out,/🔩 Rod due/);
  assert.match(out,/onclick="openRodFromHandover\('p1'\)"/);   // opens the Encounter
  assert.match(out,/role="button" tabindex="0"/);              // reachable by keyboard
  assert.match(out,/onkeydown="if\(event\.key==='Enter'/);
  assert.doesNotMatch(out,/openComplicationPicker|openComplicationsManager/);
});

test('tapping the rod chip opens the Encounter; without the Encounter it opens the profile',()=>{
  const calls=[];
  const c=vm.createContext({window:{JasonEncounters:{}},isEncounterUser:()=>true,
    openEncounter:id=>calls.push(['encounter',id]),openHandoverProfile:id=>calls.push(['profile',id])});
  vm.runInContext(fn('openRodFromHandover'),c);
  c.openRodFromHandover('p1');
  c.isEncounterUser=()=>false;c.openRodFromHandover('p2');
  c.isEncounterUser=()=>true;c.window.JasonEncounters=undefined;c.openRodFromHandover('p3');
  assert.deepEqual(calls,[['encounter','p1'],['profile','p2'],['profile','p3']]);
});

test('the rod reminder\'s Edit date opens the rod on its own, not the complications',()=>{
  const i=html.indexOf("if(r.kind==='rod'){");assert.ok(i>0);
  const block=html.slice(i,html.indexOf('</div>`;',i));
  assert.match(block,/openRodEditor\('\$\{r\.id\}'\)">Edit date/);
  assert.doesNotMatch(block,/openComplicationPicker/);
});

test('a date saved with its year cut off (0002, 0020) is never counted as overdue: the chip and the print say the day and that the year is missing',()=>{
  for(const due of ['0002-12-30','0020-12-30','0202-12-30']){
    const c=ctx();vm.runInContext(fn('fmtShortDate'),c);const out=c.handoverRodPrintCarrier({id:'p1',rod_removal_date:due,rod_removed_date:null});
    assert.match(out,/<span class="hv-flange-note">30 Dec \(year missing\) · Type the date again<\/span>/,due);
    assert.match(out,/data-rodprint="rod due 30 Dec \(year missing\)"/,due);
    assert.match(out,/Tap to open the Encounter and type the date again\./,due);
    assert.doesNotMatch(out,/Overdue|Due in|000|002/,due);
    assert.match(out,/onclick="openRodFromHandover\('p1'\)"/,due);
  }
});

test('a removed rod, or no rod, shows nothing',()=>{
  const c=ctx();
  assert.equal(c.handoverRodPrintCarrier({id:'p1',rod_removal_date:'2026-10-17',rod_removed_date:'2026-10-18'}),'');
  assert.equal(c.handoverRodPrintCarrier({id:'p1',rod_removal_date:null,rod_removed_date:null}),'');
});
