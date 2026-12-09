// "Welland XPOP513" was renamed "Lentell 201150/ XPOP513": the picker lists the
// new name under Lentell, and older records read under the new name.
const test=require('node:test'),assert=require('node:assert');
const fs=require('fs'),path=require('path'),vm=require('vm');
const html=fs.readFileSync(path.join(__dirname,'../../index.html'),'utf8');
const grab=(start,end)=>{const i=html.indexOf(start);const j=html.indexOf(end,i);assert.ok(i>=0&&j>i,start);return html.slice(i,j);};
test('catalogue lists the renamed product under Lentell only',()=>{
  assert.match(html,/\{name:'Lentell 201150\/ XPOP513',system:'one',group:'Lentell'\}/);
  assert.doesNotMatch(html,/name:'Welland XPOP513'/);
});
test('older records with the Welland name read as the new name',()=>{
  const ctx={fixText:v=>v};vm.createContext(ctx);
  vm.runInContext(grab('const RENAMED_ACCESSORIES=','const FISTULA_APPLIANCE_GROUP')+grab('function parseNameList(','function applianceChkHTML(')+';this.parseNameList=parseNameList;',ctx);
  assert.deepEqual(ctx.parseNameList('["Welland XPOP513","Stoma Belt"]'),['Lentell 201150/ XPOP513','Stoma Belt']);
  assert.deepEqual(ctx.parseNameList('Welland XPOP513, Lentell 201150/ XPOP513'),['Lentell 201150/ XPOP513']);
});
