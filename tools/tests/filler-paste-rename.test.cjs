// "Filler Paste" is now "Filler Paste with Alcohol"; a sting-free one is added.
// Older records read under the new name. Synthetic values only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const start=html.indexOf('const ACCESSORIES=');
const end=html.indexOf('function applianceChkHTML(',start);
const c=vm.createContext({Set,String,JSON,fixText:v=>v,APPLIANCE_CATALOGUE:[],isFistulaPatient:()=>false});
vm.runInContext(html.slice(start,end).replace(/const FISTULA_APPLIANCE_GROUP[\s\S]*?function applianceNameCompare/,'function applianceNameCompare'),c);
test('both filler pastes are offered, the old name is not',()=>{
  const list=Array.from(vm.runInContext('accessoryChoices([])',c));
  assert.ok(list.includes('Filler Paste with Alcohol'));
  assert.ok(list.includes('Filler Paste Sting-Free'));
  assert.ok(!list.includes('Filler Paste'));
});
test('an older record with "Filler Paste" reads as Filler Paste with Alcohol',()=>{
  assert.deepEqual(Array.from(c.parseNameList(['Filler Paste','Stoma Belt'])),['Filler Paste with Alcohol','Stoma Belt']);
  assert.deepEqual(Array.from(c.parseNameList('filler paste, Powder')),['Filler Paste with Alcohol','Powder']);
  assert.deepEqual(Array.from(c.parseNameList(['Filler Paste Sting-Free'])),['Filler Paste Sting-Free']);
});
