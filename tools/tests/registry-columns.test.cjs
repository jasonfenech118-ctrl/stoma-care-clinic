// Patient Registry: the Surgery Date, Stoma Type, Operation and Reversal columns show the
// LATEST surgery, as the patient profile does, wherever on the record it is kept.
// registrySurgeryDate stays the FIRST one (documentation status, checks, exports).
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const {fistulaHelpers}=require('./fistula-helpers.cjs');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const fn=name=>{const i=html.indexOf('function '+name+'(');assert.ok(i>=0,name);const a=html.lastIndexOf('\n',i);return html.slice(a+1,html.indexOf('\n}',i)+2);};

function ctx(){
  const c=vm.createContext({console,Date,Set,Map,Math,Array,Object,String,JSON,
    fmtShortDate:d=>d,stomaShortType:t=>t?'Colo':'',stomaQuadrant:()=>''});
  vm.runInContext(fistulaHelpers,c);
  for(const name of ['parseStomas','parseRefashionings','parseInitialStomas','stomaOperationHistory','stomaTimeline','initialStomaCode','stomaIdLetter','stomaIdDatePart','stomaIdCode','patientStomaList','patientOperationText','registrySurgeryDate','registryLatest','registryLatestSurgeryDate','registryReversalDate','registryOperationText','registryStomaType','patientFieldFilled','patientMissingFields','patientIsIncomplete'])vm.runInContext(fn(name),c);
  // The required-field list is a const in index.html; mirror it for the test.
  vm.runInContext(`const PATIENT_REQUIRED_FIELDS=[['first_name','First name'],['surname','Surname'],['sex','Sex'],['locality','Locality'],['date_of_birth','Date of birth'],['consultant','Firm (consultant)'],['surgery_date','Date of surgery'],['stoma_type','Stoma type'],['procedure_performed','Operation performed']];`,c);
  return c;
}

test('registry Surgery Date / Stoma Type use the top-level fields when they are set',()=>{
  const c=ctx();
  const p={surgery_date:'2026-09-01',stoma_type:'End colostomy'};
  assert.equal(c.registrySurgeryDate(p),'2026-09-01');
  assert.equal(c.registryStomaType(p),'End colostomy');
});

test('registry columns fall back to a later / new stoma kept in the operation history',()=>{
  const c=ctx();
  // No top-level surgery_date / stoma_type; the only stoma is a "new" one.
  const p={extra_stomas:JSON.stringify([{uid:'n1',type:'End colostomy',formed_date:'2004-01-12'}])};
  assert.equal(c.registrySurgeryDate(p),'2004-01-12');
  assert.equal(c.registryStomaType(p),'End colostomy');
});

const row=(c,p)=>[c.registryLatestSurgeryDate(p),c.registryStomaType(p),c.registryOperationText(p),c.registryReversalDate(p)];
test('the latest surgery is shown, with its own type, operation and reversal',()=>{
  const c=ctx();
  const two=JSON.stringify([
    {uid:'a',type:'Loop ileostomy',formed_date:'2020-05-04',operation:'Made-up second'},
    {uid:'b',type:'End colostomy',formed_date:'2018-02-01',operation:'Made-up first'}]);
  assert.equal(c.registrySurgeryDate({extra_stomas:two}),'2018-02-01');   // the first one, for the checks
  assert.deepEqual(row(c,{extra_stomas:two}),['2020-05-04','Loop ileostomy','Made-up second','']);
  // The first operation in the top-level fields, a later stoma since: the later one.
  const first={surgery_date:'2013-08-24',stoma_type:'End ileostomy',procedure_performed:'Made-up first',reversal_date:'2016-06-11'};
  assert.deepEqual(row(c,{...first,extra_stomas:[{uid:'n',type:'Loop colostomy',formed_date:'2016-06-11',operation:'Made-up latest'}]}),['2016-06-11','Loop colostomy','Made-up latest','2016-06-11']);
  // Its own reversal date, not the one of the earlier stoma.
  assert.deepEqual(row(c,{...first,extra_stomas:[{uid:'n',type:'Loop colostomy',formed_date:'2018-01-02',reversal_date:'2019-03-04'}]}),['2018-01-02','Loop colostomy','','2019-03-04'],'an operation of another day is not written beside it');
  // The newer stoma was reversed and the older one is still there: the one still there, as on the profile.
  assert.deepEqual(row(c,{surgery_date:'2013-08-24',stoma_type:'End ileostomy',procedure_performed:'Made-up first',extra_stomas:[{uid:'n',type:'Loop colostomy',formed_date:'2018-01-02',reversal_date:'2019-03-04',operation:'Made-up second'}]}),['2013-08-24','End ileostomy','Made-up first','']);
  // A refashioning that does not say the type keeps the type of the stoma it remade.
  assert.deepEqual(row(c,{surgery_date:'2013-08-24',stoma_type:'End ileostomy',extra_refashionings:[{uid:'r',formed_date:'2015-01-01',findings:'Made-up refashioning'}]}),['2015-01-01','End ileostomy','Made-up refashioning','']);
});

test('registry columns stay blank when there is no stoma on record',()=>{
  const c=ctx();
  assert.equal(c.registrySurgeryDate({}),'');
  assert.equal(c.registryStomaType({}),'');
});

test('a surgery date recorded only on a stoma does NOT count as missing',()=>{
  const c=ctx();
  // The date lives on a later / new stoma, not the top-level surgery_date column.
  const p={first_name:'A',surname:'B',sex:'Male',locality:'Mosta',date_of_birth:'1950-01-01',
    consultant:'Mr X',procedure_performed:'Formation of colostomy',
    extra_stomas:JSON.stringify([{uid:'n1',type:'End colostomy',formed_date:'2004-01-12'}])};
  assert.equal(c.patientFieldFilled(p,'surgery_date'),true,'surgery date is on file via the stoma');
  assert.equal(c.patientFieldFilled(p,'stoma_type'),true,'stoma type is on file via the stoma');
  assert.equal(c.patientMissingFields(p).length,0,'nothing is reported as still to complete');
  assert.equal(c.patientIsIncomplete(p),false);
});

test('a patient with no surgery date anywhere is still flagged',()=>{
  const c=ctx();
  const p={first_name:'A',surname:'B',sex:'Male',locality:'Mosta',date_of_birth:'1950-01-01',
    consultant:'Mr X',procedure_performed:'Formation of colostomy'};
  assert.equal(c.patientFieldFilled(p,'surgery_date'),false);
  assert.ok(c.patientMissingFields(p).includes('Date of surgery'));
  assert.ok(c.patientMissingFields(p).includes('Stoma type'));
});

test('a top-level surgery date still counts as filled',()=>{
  const c=ctx();
  const p={surgery_date:'2026-09-01',stoma_type:'End colostomy'};
  assert.equal(c.patientFieldFilled(p,'surgery_date'),true);
  assert.equal(c.patientFieldFilled(p,'stoma_type'),true);
});
