// Community (Comcare) follow-up: the auto-filled imaging-request email.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const fn=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>=0,name);return html.slice(i,html.indexOf('\n}',i)+2);};
const {fistulaHelpers}=require('./fistula-helpers.cjs');
const ctx=vm.createContext({});
vm.runInContext(fistulaHelpers,ctx);
for(const name of ['parseStomas','parseRefashionings','parseInitialStomas','stomaOperationHistory','stomaTimeline','initialStomaCode','stomaIdLetter','stomaIdDatePart','stomaIdCode','patientStomaList','patientOperationText','registrySurgeryDate','registryLatest'])vm.runInContext(fn(name),ctx);
ctx.fmtShortDate=d=>String(d);ctx.TODAY='2026-11-07';
vm.runInContext(fn('comcareSubject')+fn('comcareImagingBody')+fn('comcareFreqText')+fn('comcarePlanBody')
  +'\nthis.comcareSubject=comcareSubject;this.comcareImagingBody=comcareImagingBody;this.comcareFreqText=comcareFreqText;this.comcarePlanBody=comcarePlanBody;',ctx);
const pat={first_name:'Charlene',surname:'Tanti',id_card:'92188M',sex:'F'};

test('the subject is built from the patient name, surname and ID card',()=>{
  const s=ctx.comcareSubject(pat,'imaging feedback request');
  assert.match(s,/Charlene Tanti/);
  assert.match(s,/ID 92188M/);
  assert.match(s,/imaging feedback request/);
});

test('the imaging-request body asks for the two images with the fixed wording',()=>{
  const b=ctx.comcareImagingBody(pat);
  assert.match(b,/^Dear nurses/);
  assert.match(b,/written feedback accompanied with two images/);
  assert.match(b,/With the stoma appliance in place: clearly showing the appliance and the aperture cut-out/);
  assert.match(b,/Without the stoma appliance: clearly showing the stoma and the surrounding peristomal skin/);
  assert.match(b,/Thank you for your cooperation\n\nSincerely,$/);
  assert.doesNotMatch(b,/Kind regards/);
});

test('community-nurse frequency: ileostomy/urostomy daily, colostomy BD',()=>{
  assert.match(ctx.comcareFreqText(['Ileostomy']),/daily for the ileostomy/);
  assert.match(ctx.comcareFreqText(['Urostomy']),/daily for the urostomy/);
  assert.match(ctx.comcareFreqText(['Colostomy']),/twice daily \(BD\) for the colostomy/);
  assert.match(ctx.comcareFreqText(['Colostomy','Ileostomy']),/colostomy; and .*ileostomy/);
});

test('the discharge care-plan email is auto-filled with surgery, dates and frequency',()=>{
  const p={first_name:'Charlene',surname:'Tanti',id_card:'92188M',sex:'F',procedure_performed:'Hartmann’s procedure with end colostomy',surgery_date:'2026-10-29'};
  const b=ctx.comcarePlanBody(p,['Colostomy']);
  assert.match(b,/Dear community nurses,/);
  assert.match(b,/Ms Charlene Tanti \(92188M\) underwent Hartmann’s procedure with end colostomy on 2026-10-29/);
  assert.match(b,/discharged on 2026-11-07/);
  assert.match(b,/twice daily \(BD\) for the colostomy/);
  assert.match(b,/The care plan is sent for your reference, with the discharge letter attached\.$/);
  assert.doesNotMatch(b,/Kind regards/);
  // With a physical-copy recipient the body gains the "physical copy" line.
  const withCopy=ctx.comcarePlanBody(p,['Colostomy'],'Ward nurse (Mary Borg)');
  assert.match(withCopy,/A physical copy of the care plan was left with Ward nurse \(Mary Borg\)\.$/);
});

test('the care-plan email writes the latest surgery: its operation with its own date',()=>{
  const said=o=>ctx.comcarePlanBody({first_name:'Test',surname:'Person',id_card:'9000001T',sex:'F',surgery_date:'2013-08-24',stoma_type:'End ileostomy',procedure_performed:'Made-up first',...o},['Colostomy']).match(/underwent (.*) and was discharged/)[1];
  assert.equal(said({}),'Made-up first on 2013-08-24');
  // A later stoma, kept on the stoma itself: the one of the patient profile.
  assert.equal(said({reversal_date:'2016-06-11',extra_stomas:[{uid:'n',type:'Loop colostomy',formed_date:'2016-06-11',operation:'Made-up latest,\nwith hernia repair.'}]}),'Made-up latest, with hernia repair on 2016-06-11');
  assert.equal(said({extra_refashionings:JSON.stringify([{uid:'r',type:'End ileostomy',formed_date:'2015-05-05',findings:'Made-up refashioning'}])}),'Made-up refashioning on 2015-05-05');
  // No operation written for the latest one: never the older operation with the new date.
  assert.equal(said({extra_stomas:[{uid:'n',type:'Loop colostomy',formed_date:'2016-06-11'}]}),'stoma surgery on 2016-06-11');
  // The only stoma is kept as a later one.
  assert.equal(said({surgery_date:null,stoma_type:null,procedure_performed:null,extra_stomas:[{uid:'n',type:'Loop colostomy',formed_date:'2016-06-11',operation:'Made-up only'}]}),'Made-up only on 2016-06-11');
  // The newer stoma was reversed and the older one is still there.
  assert.equal(said({extra_stomas:[{uid:'n',type:'Loop colostomy',formed_date:'2018-01-02',reversal_date:'2019-03-04',operation:'Made-up second'}]}),'Made-up first on 2013-08-24');
  // No date at all.
  assert.equal(said({surgery_date:null}),'Made-up first');
});
