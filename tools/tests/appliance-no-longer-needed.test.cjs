// "No longer needed" lists what was taken away, never an appliance that was
// swapped for another. Synthetic names only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
function source(name){const start=html.indexOf('function '+name+'(');assert.ok(start>=0,name);return html.slice(start,html.indexOf('\n}',start)+2);}
const c=vm.createContext({});
['applianceStoppedItems','applianceChangeParts'].forEach(n=>vm.runInContext(source(n),c));
const ev=(appliances,accessories)=>({appliances,accessories});
test('a swapped appliance is not "no longer needed" and stays under Before',()=>{
  const prev=ev(['Bag A'],['Belt']),now=ev(['Bag B'],['Belt']);
  assert.deepEqual(Array.from(c.applianceStoppedItems(prev,now)),[]);
  const parts=c.applianceChangeParts({...now,added:['Bag B'],stopped:[],was:['Bag A','Belt']});
  assert.deepEqual(Array.from(parts.before),['Bag A','Belt']);
  assert.deepEqual(Array.from(parts.stopped),[]);
});
test('an unticked accessory is no longer needed, even alongside a swap',()=>{
  assert.deepEqual(Array.from(c.applianceStoppedItems(ev(['Bag A'],['Belt','Seal']),ev(['Bag A'],['Belt']))),['Seal']);
  assert.deepEqual(Array.from(c.applianceStoppedItems(ev(['Bag A'],['Belt','Seal']),ev(['Bag B'],['Belt']))),['Seal']);
});
test('an appliance dropped with nothing new in its place is no longer needed',()=>{
  assert.deepEqual(Array.from(c.applianceStoppedItems(ev(['Bag A','Bag C'],[]),ev(['Bag A'],[]))),['Bag C']);
});
