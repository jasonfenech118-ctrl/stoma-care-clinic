// The Handover's grey and white blocks: one block per ward, whatever way the ward was typed.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const cut=(a,b)=>{const i=html.indexOf(a);assert.ok(i>=0,a);return html.slice(i,html.indexOf(b,i));};
const w=new Function(cut('const WARDS=','function wardOptions')+cut('const WARD_BLOCKS','const WARD_BLOCK_COLOURS')+(html.indexOf('const WARD_MAP')<html.indexOf('const WARD_BLOCKS')?cut('const WARD_MAP','\n};')+'\n};':'')
  +cut('function wardName(','function wardBlockOf')+cut('function wardRank(','/* True when what was set')+'return {wardName,wardKey,handoverByWard};')();
test('a ward of the list is written one way; other names are kept as typed',()=>{
  for(const x of ['SW 2','sw2','SW-2',' SW2 '])assert.equal(w.wardName(x),'SW2');
  assert.equal(w.wardName('ONC1'),'ONC 1');assert.equal(w.wardName('Wonderland'),'W/Land');
  assert.equal(w.wardName('ORTHO 2'),'ORTHO 2');assert.equal(w.wardName('PALLIATIVE CARE'),'PALLIATIVE CARE');assert.equal(w.wardName(null),'');
});
test('spellings of one ward share a block and run by bed; different wards never do',()=>{
  assert.equal(w.wardKey('SW 2'),w.wardKey('SW2'));assert.equal(w.wardKey('ORTHO 2'),w.wardKey('ORTO2'));assert.equal(w.wardKey('Gynae'),w.wardKey('GYNEA'));
  assert.equal(new Set(['SW1','SW2','MW1','MW11','ORTO1','ORTO2','ONC 1','ONC 2','W/Land'].map(w.wardKey)).size,9);
  const rows=[['SW2',16],['ORTHO 2',5],['SW 2',11],['SW2',3],['ORTO2',2]].map(([inpatient_ward,inpatient_bed])=>({inpatient_ward,inpatient_bed}));
  assert.deepEqual(rows.sort(w.handoverByWard).map(r=>r.inpatient_bed),[2,5,3,11,16]);
});
test('screen and print both use that block',()=>{
  assert.match(html,/const w=wardKey\(p\.inpatient_ward\);\s*if\(pw===null\|\|w!==pw\)/);assert.match(html,/wk=typeof wardKey==='function'\?wardKey\(ward\):ward;\s*if\(prevWard===null\|\|wk!==prevWard\)/);
});
