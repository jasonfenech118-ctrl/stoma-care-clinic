// Email linking: the clinic reference and how an email is matched to a patient.
// Synthetic patients and emails only.
const test=require('node:test'),assert=require('node:assert');
const fs=require('fs'),path=require('path');
const src=fs.readFileSync(path.join(__dirname,'../../assets/email-correspondence.js'),'utf8');
const win={};new Function('window',src)(win);
const E=win.EmailCorrespondence;
const P=[{id:'11111111-1111-4111-8111-111111111111',first_name:'Testa',surname:'Alpha',id_card:'90001A'},
         {id:'22222222-2222-4222-8222-222222222222',first_name:'Testb',surname:'Bravo',id_card:'90002B'},
         {id:'33333333-3333-4333-8333-333333333333',first_name:'Testc',surname:'Charlie',id_card:'0090003C'}];
const msg=(o)=>Object.assign({from:{name:'Someone',email:'someone@example.com'},to:[],cc:[],subject:'',body:'',original:''},o);

test('reference: stable, unique here, no look-alike characters',()=>{
  const a=E.refCode(P[0]);
  assert.match(a,/^SC-[2-9A-HJKMNP-Z]{6}$/);
  assert.equal(E.refCode(P[0]),a);
  assert.equal(new Set(P.map(E.refCode)).size,3);
  assert.equal(E.refCode({}),'');
});
test('reference is found however it is written',()=>{
  const r=E.refCode(P[1]);
  assert.deepEqual(E.refsIn('RE: hello '+r),[r]);
  assert.deepEqual(E.refsIn('ref '+r.toLowerCase().replace('-',' ')),[r]);
  assert.deepEqual(E.refsIn('no reference here, SCORES 123'),[]);
});
test('subject carries name, ID card and reference',()=>{
  assert.equal(E._subjectFor(P[0]),'Testa Alpha 90001A · Ref '+E.refCode(P[0]));
});
test('reference quoted under a reply with a useless subject files automatically',()=>{
  const m=E.matchEmail([msg({subject:'thanks',body:'Thank you!\n\n> Stoma Care Clinic reference: '+E.refCode(P[1])})],P,new Map());
  assert.equal(m.auto,true);assert.equal(m.patient.id,P[1].id);assert.match(m.how,/clinic reference/);
});
test('a remembered patient address files automatically, an address used for two patients does not',()=>{
  const s=new Map([['someone@example.com',new Set([P[0].id])]]);
  let m=E.matchEmail([msg({subject:'bag leaking',body:'help please'})],P,s);
  assert.equal(m.auto,true);assert.equal(m.patient.id,P[0].id);
  s.set('someone@example.com',new Set([P[0].id,P[1].id]));
  m=E.matchEmail([msg({subject:'bag leaking',body:'help please'})],P,s);
  assert.equal(m.auto,false);assert.equal(m.candidates.length,2);
});
test('ID card plus surname files; ID card alone or name alone only suggests',()=>{
  let m=E.matchEmail([msg({subject:'Charlie 90003c',body:''})],P,new Map());
  assert.equal(m.auto,true);assert.equal(m.patient.id,P[2].id);
  m=E.matchEmail([msg({subject:'re 90003C',body:''})],P,new Map());
  assert.equal(m.auto,false);assert.equal(m.candidates[0].patient.id,P[2].id);
  m=E.matchEmail([msg({subject:'',body:'About Testb Bravo, seen today'})],P,new Map());
  assert.equal(m.auto,false);assert.equal(m.candidates[0].patient.id,P[1].id);
});
test('two strong clues for different patients never file on their own',()=>{
  const m=E.matchEmail([msg({subject:E.refCode(P[0]),body:'Bravo 90002B'})],P,new Map());
  assert.equal(m.auto,false);assert.match(m.how,/different patients/);assert.equal(m.candidates.length,2);
});
test('nothing recognisable: no patient, no suggestion',()=>{
  const m=E.matchEmail([msg({subject:'Hi',body:'Please call me'})],P,new Map());
  assert.equal(m.auto,false);assert.equal(m.patient,null);assert.equal(m.candidates.length,0);
});
