// Deep Convexity flanges list in size order — coupling first, then aperture —
// whether or not the name says "Flange", and 57/45mm is on the list.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const fn=n=>{const i=html.indexOf('function '+n+'(');assert.ok(i>=0,n);return html.slice(i,html.indexOf('\n}',i)+2);};
test('deep convexity flanges are offered in size order, including 57/45mm',()=>{
  const ctx=vm.createContext({String});
  vm.runInContext(['applianceNameCompare','applianceSizeKey','applianceItemCompare','sortedApplianceItems'].map(fn).join('\n'),ctx);
  const names=html.match(/\{name:'Deep Convexity[^}]*\}/g).map(x=>({name:x.match(/name:'([^']+)'/)[1]}));
  const sorted=JSON.parse(vm.runInContext('JSON.stringify(sortedApplianceItems('+JSON.stringify(names)+').map(x=>x.name))',ctx));
  assert.deepEqual(sorted.map(n=>n.match(/\d+\/\d+/)[0]),['45/22','45/25','45/28','45/32','45/35','57/38','57/41','57/45']);
  assert.match(html,/\{name:'Deep Convexity Flange 57\/45mm',system:'two',part:'flange',coupling:57\}/);
});
