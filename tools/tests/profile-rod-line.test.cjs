// The rod sits on the patient profile: the Rod line in Surgical details, on the
// stoma the rod belongs to — in place with its removal date (flagged when
// overdue) or removed — with Edit for corrections. The rod is recorded at the
// first post-op Encounter and removed at a later one. An inpatient's loop stoma
// with no rod on record offers Add; an end stoma, or a long-ago outpatient loop,
// shows nothing. Synthetic records only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const vsr=fs.readFileSync(path.join(__dirname,'../../assets/visit-stoma-review.js'),'utf8');
const fn=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>=0,name);return html.slice(i,html.indexOf('\n}',i)+2);};

function ctx(){
  const c=vm.createContext({TODAY:'2026-10-10',
    htmlSafe:v=>String(v==null?'':v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;'),
    jsSafe:v=>String(v==null?'':v),fmtShortDate:v=>'d:'+String(v||''),
    patientStomaList:p=>p._stomas||[],prettyStomaType:v=>v});
  ['cutYear','stomaTypeCanHaveRod','rodNewStomaCandidates','rodOwnerUid','rodStillDue','rodProfileFieldHTML'].forEach(n=>vm.runInContext(fn(n),c));
  return c;
}
const LOOP={uid:'s1',type:'Loop ileostomy',present:true,formed_date:'2026-10-01'};
const END={uid:'s2',type:'End colostomy',present:true,formed_date:'2026-10-01'};
const line=(c,p,st,keep)=>{const out=c.rodProfileFieldHTML({id:'p1',_stomas:[st],...p},st,keep);
  if(!out)return null;
  return {value:(out.match(/class="pd-rod-value">([^<]*)</)||[])[1],btn:(out.match(/>(Edit|Add)<\/button>/)||[])[1],
    cls:(out.match(/pd-rod-field([^"]*)"/)||[])[1].trim(),uid:(out.match(/data-rod-uid="([^"]*)"/)||[])[1],
    opens:/onclick="openRodEditor\('p1'\)"/.test(out)};
};

test('a rod in place shows its removal date with Edit; overdue is flagged; removed shows the date',()=>{
  const c=ctx();
  assert.deepEqual(line(c,{rod_stoma_uid:'s1',rod_removal_date:'2026-10-14',rod_removed_date:null},LOOP),
    {value:'In place · removal due d:2026-10-14',btn:'Edit',cls:'pd-rod-in',uid:'s1',opens:true});
  assert.deepEqual(line(c,{rod_stoma_uid:'s1',rod_removal_date:'2026-10-08',rod_removed_date:null},LOOP),
    {value:'In place · removal due d:2026-10-08 · overdue',btn:'Edit',cls:'pd-rod-late',uid:'s1',opens:true});
  assert.deepEqual(line(c,{rod_stoma_uid:'s1',rod_removal_date:'2026-10-08',rod_removed_date:'2026-10-09'},LOOP),
    {value:'Removed d:2026-10-09',btn:'Edit',cls:'pd-rod-out',uid:'s1',opens:true});
});

test('a rod date saved with its year cut off (0002, 0020) is not overdue: the line and the stoma card say the year is missing',()=>{
  const c=ctx();for(const n of ['rodCardLine','fmtShortDate'])vm.runInContext(fn(n),c);
  for(const due of ['0002-12-30','0020-12-30']){
    assert.deepEqual(line(c,{rod_stoma_uid:'s1',rod_removal_date:due,rod_removed_date:null},LOOP),
      {value:'In place · removal due 30 Dec (year missing)',btn:'Edit',cls:'pd-rod-late',uid:'s1',opens:true},due);
    assert.equal(c.rodCardLine({rod_stoma_uid:'s1',rod_removal_date:due,rod_removed_date:null},LOOP),'<span class="sm-lineage">🩹 Rod due 30 Dec (year missing)</span>',due);
  }
  assert.equal(c.rodCardLine({rod_stoma_uid:'s1',rod_removal_date:'2026-10-14',rod_removed_date:null},LOOP),'<span class="sm-lineage">🩹 Rod due 14 Oct 2026</span>');
});

test('the rod shows only on its own stoma; an older rod saved without its stoma belongs to the only loop stoma',()=>{
  const c=ctx();
  const two=[LOOP,{uid:'s3',type:'Loop colostomy',present:true,formed_date:'2026-10-01'}];
  const p={id:'p1',_stomas:two,rod_stoma_uid:'s3',rod_removal_date:'2026-10-14',rod_removed_date:null,is_inpatient:true};
  assert.equal(c.rodProfileFieldHTML(p,two[0]),'','not on the other loop stoma');
  assert.match(c.rodProfileFieldHTML(p,two[1]),/In place/);
  assert.deepEqual(line(c,{rod_stoma_uid:null,rod_removal_date:'2026-10-14',rod_removed_date:null},LOOP).value,'In place · removal due d:2026-10-14','legacy rod: the only loop stoma');
  // An older rod with no stoma, removed before this loop stoma was formed, was not this stoma's.
  const newer={...LOOP,formed_date:'2026-10-05'};
  assert.equal(line(c,{rod_stoma_uid:null,rod_removal_date:'2026-09-20',rod_removed_date:'2026-09-24'},newer),null,'outpatient: nothing');
  assert.deepEqual(line(c,{rod_stoma_uid:null,rod_removal_date:'2026-09-20',rod_removed_date:'2026-09-24',is_inpatient:true},newer).value,'Not recorded','inpatient: the new loop can have its own rod');
});

test('no rod recorded: an inpatient loop stoma offers Add; outpatients, end stomas and stomas no longer present show nothing',()=>{
  const c=ctx();
  const none={rod_stoma_uid:null,rod_removal_date:null,rod_removed_date:null};
  assert.deepEqual(line(c,{...none,is_inpatient:true},LOOP),{value:'Not recorded',btn:'Add',cls:'',uid:'s1',opens:true});
  assert.equal(line(c,{...none,is_inpatient:false},LOOP),null);
  assert.equal(line(c,{...none,is_inpatient:true},END),null,'an end colostomy never has a rod');
  assert.equal(line(c,{...none,is_inpatient:true},{...LOOP,present:false}),null);
  // keep: after "No rod" the line being looked at stays, offering Add again.
  assert.deepEqual(line(c,{...none,is_inpatient:false},LOOP,true).value,'Not recorded');
  // A rod in place on this stoma is never offered as a new one.
  assert.equal(line(c,{rod_stoma_uid:'s1',rod_removal_date:'2026-10-14',rod_removed_date:null,is_inpatient:true},LOOP).btn,'Edit');
});

test('the profile Surgical details put the Rod line on each stoma block, and a rod change repaints it',()=>{
  assert.match(vsr,/\+field\('Operation performed',operation\(st\)\)\+\(extra\|\|''\)\+rodLine\(st\)\+/);
  assert.match(vsr,/rodProfileFieldHTML\(p,st\)/);
  assert.match(fn('refreshRodHost'),/refreshProfileRod\(patientId\)/);
  const editor=fn('openRodEditor');
  assert.match(editor,/<h2>🩹 Rod<\/h2>/);assert.match(editor,/rodSectionHTML\(/);
  assert.doesNotMatch(editor,/complicationsManagerBodyHTML/,'the rod editor does not carry the complications');
});

// The rod window (Edit beside Rod on the profile; Edit date in the bell): the day it was removed.
test('the rod window has the day the rod was removed: today at first, never after today nor before its stoma was formed',()=>{
  const c=ctx();['rodStomaText','rodStomaOptions','rodStomaControlHTML','rodStomaLabel','rodSectionInnerHTML','rodOutRowHTML','rodNewRodFormHTML'].forEach(n=>vm.runInContext(fn(n),c));
  const box=out=>{const m=out.match(/<label for="rod-out">([^<]*)<\/label>\s*<input type="date" id="rod-out" value="([^"]*)"(?: min="([^"]*)")? max="([^"]*)"\/>\s*<button[^>]*onclick="([^"]*)">([^<]*)</);return m&&m.slice(1);};
  const save="markRodRemoved('p1',this,document.getElementById('rod-out'))",p={id:'p1',_stomas:[LOOP]};
  assert.deepEqual(box(c.rodSectionInnerHTML(p,'2026-10-14','','s1')),['Rod removed on','2026-10-10','2026-10-01','2026-10-10',save,'✓ Rod removed']);
  const removed=c.rodSectionInnerHTML(p,'2026-10-14','2026-10-08','s1');
  assert.deepEqual(box(removed),['Change the day','2026-10-08','2026-10-01','2026-10-10',save,'Save']);assert.match(removed,/✓ Rod removed on d:2026-10-08/);assert.match(removed,/onclick="undoRodRemoved\('p1'\)">Undo</);
  assert.deepEqual(box(c.rodSectionInnerHTML(p,'2026-10-14','2026-10-08','')),['Change the day','2026-10-08',undefined,'2026-10-10',save,'Save'],'an older rod saved without its stoma');
  assert.equal(box(c.rodSectionInnerHTML(p,'','','')),null,'no rod: nothing to remove');
});

test('the day chosen in the rod window is checked, then saved; the bell’s button still records today',async()=>{
  const c=ctx(),told=[],writes=[];let focused=0,open=true;
  Object.assign(c,{alert:x=>told.push(x),updatePatientTolerant:async(id,patch)=>{writes.push([id,JSON.parse(JSON.stringify(patch))]);return{error:null,dropped:[]};},closeReminderPanel(){},closeModal(){},
    refreshReminders:async()=>{},refreshRodHost:async()=>{},document:{getElementById:()=>open?{}:null}});
  for(const n of ['markRodRemoved'])vm.runInContext((html.includes('async function '+n)?'async ':'')+fn(n),c);
  const box=(value,min='2026-10-01')=>({value,min,focus(){focused++;}});
  for(const [day,why] of [['','Choose the day the rod was removed.'],['0002-10-08','The year is not complete. Type the date again.'],['2026-10-11','This day is after today. Check the date.'],['2026-09-30','This day is before the operation (d:2026-10-01). Check the date.']]){
    const button={disabled:false};await c.markRodRemoved('p1',button,box(day));assert.equal(told.pop(),why,day);assert.deepEqual([writes.length,button.disabled],[0,false],day);}
  assert.equal(focused,4,'back to the date each time');
  for(const day of ['2026-10-01','2026-10-08','2026-10-10'])await c.markRodRemoved('p1',{disabled:false},box(day));
  await c.markRodRemoved('p1',{disabled:false},box('2026-09-01',''));open=false;await c.markRodRemoved('p1');
  assert.deepEqual(writes,['2026-10-01','2026-10-08','2026-10-10','2026-09-01','2026-10-10'].map(d=>['p1',{rod_removed_date:d}]));assert.equal(told.length,0);
});
