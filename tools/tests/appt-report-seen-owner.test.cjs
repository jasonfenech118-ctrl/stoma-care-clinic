// The follow-up appointment report shows who saw the patient (attended visits)
// and the patient's nurse owner.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
function source(name){const m=html.match(new RegExp('(?:async )?function '+name+'\\('));assert(m,name);const s=m.index;const e=html.indexOf('\n}',s);return html.slice(s,e+2);}
function ctx(owner,review){
  const c=vm.createContext({
    htmlSafe:x=>String(x==null?'':x),
    statusLabel:s=>s==='attended'?'Attended':String(s||''),
    apptReviewInlineText:()=>review||'',
    attDisplayName:w=>{const r=String(w.name||w.email||'');return r.includes('@')?r.split('@')[0].split('.').map(x=>x[0].toUpperCase()+x.slice(1)).join(' '):r;},apptApplianceParts:()=>[],apptDueText:()=>'',
    normaliseFollowupOwner:o=>String(o||'Common'),
    clrState:{patient:{followup_owner:owner}},window:{}
  });
  vm.runInContext(source('apptReportSectionsHTML'),c);
  return c;
}

test('an attended visit shows Seen by (outcome recorder) and the nurse owner',()=>{
  const out=ctx('Jason').apptReportSectionsHTML({status:'attended',outcome_recorded_by_name:'Erika Psaila'},true,[]);
  assert.match(out,/Seen by/);assert.match(out,/Erika Psaila/);
  assert.match(out,/Nurse owner/);assert.match(out,/Jason/);
});

test('Seen by falls back to the booked nurse, then to Common',()=>{
  const viaStaff=ctx('Common').apptReportSectionsHTML({status:'attended',assigned_to:'n1',staff:{full_name:'Tracey Galea'}},true,[]);
  assert.match(viaStaff,/Seen by/);assert.match(viaStaff,/Tracey Galea/);
  const common=ctx('Common').apptReportSectionsHTML({status:'attended'},true,[]);
  assert.match(common,/Seen by/);assert.match(common,/Common/);
});

test('a not-attended appointment shows no Seen by',()=>{
  const booked=ctx('Lorraine').apptReportSectionsHTML({status:'booked',assigned_to:'n1',staff:{full_name:'Tracey Galea'}},false,[]);
  assert.doesNotMatch(booked,/Seen by/);
  // The owner still shows.
  assert.match(booked,/Nurse owner/);assert.match(booked,/Lorraine/);
});

test('the clinical review ends with the login signature, as a name not an email',()=>{
  const out=ctx('Common','Stoma healthy.').apptReportSectionsHTML({status:'attended',outcome_recorded_by_name:'tracy.bartolo@example.test',outcome_recorded_at:'2026-12-20T09:35:00Z'},true,[]);
  assert.match(out,/Stoma healthy\.<div class="pd-rep-sign">Signed by: <strong>Tracy Bartolo<\/strong> · 20 Dec 2026/);
  assert.match(out,/Seen by<\/div><div class="pd-rep-b">Tracy Bartolo/);
  assert.doesNotMatch(out,/tracy\.bartolo@/);
});

test('no signature without a recorder, or before the visit is attended',()=>{
  assert.doesNotMatch(ctx('Common','Note.').apptReportSectionsHTML({status:'attended',assigned_to:'n1',staff:{full_name:'Tracey Galea'}},true,[]),/Signed by/);
  assert.doesNotMatch(ctx('Common','Note.').apptReportSectionsHTML({status:'booked',outcome_recorded_by_name:'Erika Psaila'},true,[]),/Signed by/);
});
