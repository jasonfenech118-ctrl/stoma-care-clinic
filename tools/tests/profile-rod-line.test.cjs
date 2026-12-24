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
    patientStomaList:p=>p._stomas||[]});
  ['cutYear','stomaTypeCanHaveRod','rodNewStomaCandidates','rodOwnerUid','rodProfileFieldHTML'].forEach(n=>vm.runInContext(fn(n),c));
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
