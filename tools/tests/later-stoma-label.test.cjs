// "Later stoma" goes by the dates: two stomas made at the same operation are both first stomas.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const source=name=>{const i=html.search(new RegExp('function '+name+'\\('));assert.ok(i>0,name);
  const line=html.slice(i,html.indexOf('\n',i));return line.endsWith('}')?line:html.slice(i,html.indexOf('\n}',i)+2);};
const c=vm.createContext({Map,Set,Math,String,derivedFollowupStatus:()=>'active',parseRefashionings:()=>[],parseStomas:p=>p.extra_stomas||[]});
for(const n of ['formationDupKey','dedupeFormationRows','mergeFormationRows','patientFormationRows'])vm.runInContext(source(n),c);
const kinds=(...pats)=>[...c.dedupeFormationRows(pats.flatMap(p=>c.patientFormationRows(p)))].map(r=>[r.date,r.kind]).sort((a,b)=>a[0]<b[0]?-1:1).map(x=>x.join(' '));
const pat=(o={})=>({id:'a',id_card:'0000012M',first_name:'Test',surname:'Person',surgery_date:'2026-12-03',stoma_type:'End ileostomy',...o});
const extra=(d,type='Mucus Fistula')=>({uid:'x'+d,type,formed_date:d});

test('two stomas on the same day are one line, not a later stoma',()=>{
  assert.deepEqual(kinds(pat({extra_stomas:[extra('2026-12-03')]})),['2026-12-03 first']);
});
test('a stoma formed on another day stays a later stoma',()=>{
  assert.deepEqual(kinds(pat({extra_stomas:[extra('2026-12-20')]})),['2026-12-03 first','2026-12-20 later']);
  assert.deepEqual(kinds(pat({surgery_date:'2020-01-01',extra_stomas:[extra('2026-12-20'),extra('2026-12-20','Loop ileostomy')]})),['2020-01-01 first','2026-12-20 later']);
});
test('a stoma after one with no date stays a later stoma',()=>{
  assert.deepEqual(kinds(pat({surgery_date:null,extra_stomas:[extra('2026-12-20')]})),['2026-12-20 later']);
});
test('the same person under two records: an earlier stoma on either still counts',()=>{
  assert.deepEqual(kinds(pat({id:'b',id_card:'12L'}),pat({surgery_date:'2020-01-01',extra_stomas:[extra('2026-12-03')]})),['2020-01-01 first','2026-12-03 later']);
});
