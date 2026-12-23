// "Salts NDS13" is on the appliance list, under Salts, and in the discharge letter's own list —
// also on a device that keeps its own copy of that list.
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('fs'),path=require('path'),vm=require('vm');
const read=f=>fs.readFileSync(path.join(__dirname,'../../'+f),'utf8');
const cut=(s,start,end)=>{const i=s.indexOf(start),j=s.indexOf(end,i);assert.ok(i>=0&&j>i,start);return s.slice(i,j);};
const html=read('index.html'),letter=read('discharge-letter.html');

test('the appliance list has Salts NDS13 once, as a one-piece under Salts, written with its brand on the ward sheet',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(cut(html,'const APPLIANCE_CATALOGUE=','const ACCESSORIES=')+cut(html,'const APPLIANCE_ONEPIECE_GROUPS=','// A fistula patient').replace('FISTULA_APPLIANCE_GROUP',"''")
    +cut(html,'function shortAppliance(','function shortApplianceList(')+cut(html,'function applianceFitsStoma(','function compatibleStomaBags(')
    +';this.list=APPLIANCE_CATALOGUE;this.groups=APPLIANCE_ONEPIECE_GROUPS;this.short=shortAppliance;this.fits=applianceFitsStoma;',ctx);
  const it=ctx.list.filter(a=>/NDS13/.test(a.name)&&!/XM/.test(a.name));
  assert.deepEqual(JSON.parse(JSON.stringify(it)),[{name:'Salts NDS13',system:'one',group:'Salts'}]);
  assert.ok(ctx.groups.includes(it[0].group),'its group is shown');
  assert.equal(ctx.short('Salts NDS13'),'Salts NDS13');
  // Offered as the other one-piece pouches is.
  for(const type of ['Colostomy','Ileostomy','Urostomy'])assert.equal(ctx.fits(it[0],type),ctx.fits(ctx.list.find(a=>a.name==='Welland MHCS513'),type),type);
});

test('the search in the appliance list hides what does not match, also inside a form field',()=>{
  // .fg label.ap-chk sets display, so it needs its own [hidden] rule or the hidden products stay in view.
  assert.match(html,/\.fg label\.ap-chk\{[^}]*display:/);
  assert.match(html,/\.fg label\.ap-chk\[hidden\]\{display:none;\}/);
  // The record's "Open all / Close all" belong to the sort by pathway type only.
  assert.match(html,/\.pd-type-all\[hidden\]\{display:none\}/);
});

// The letter's list as a page on this device builds it.
function letterList(store){
  const localStorage={getItem:k=>k in store?store[k]:null,setItem:(k,v)=>{store[k]=String(v);}};
  const ctx=vm.createContext({localStorage});
  const from=letter.indexOf('function saveCatalogue(){');
  vm.runInContext(cut(letter,'function clone(obj)','\n')+'\n'+cut(letter,'function _nrm(s)','function _pickBaseplate(')+cut(letter,'var DEFAULT_CATALOGUE = {','function saveCatalogue(){')
    +letter.slice(from,letter.indexOf('\n  }\n',from)+5),ctx);
  return ctx;
}
const labels=ctx=>Array.from(ctx.CAT.onePiece,x=>x.label);

test('the discharge letter knows it: a recorded Salts NDS13 is found by its code',()=>{
  const ctx=letterList({});
  assert.equal(labels(ctx).filter(l=>l==='Salts NDS13').length,1);
  assert.equal(labels(ctx)[ctx._pickOnePiece('Salts NDS13').idx],'Salts NDS13');
  assert.equal(labels(ctx)[ctx._pickOnePiece('Welland XMHNDS513').idx],'Welland XMHNDS513','a like code still finds its own');
});

test('a device with its own copy of the letter list shows it too, keeps its other edits, and a removal stays',()=>{
  const own={onePiece:[{label:'Welland MHCS513',outlet:'',stomas:['colostomy'],sizes:[],phrase:'my own wording'}],baseplates:[],bags:[]};
  const store={stomaLetterCatalogueV3:JSON.stringify(own)};
  const page=letterList(store);
  assert.deepEqual(labels(page),['Welland MHCS513','Salts NDS13']);
  assert.equal(page.CAT.onePiece[0].phrase,'my own wording');
  assert.equal(store.stomaLetterCatalogueV3,JSON.stringify(own),'opening the letter saves nothing');
  page.saveCatalogue();
  assert.deepEqual(labels(letterList(store)),['Welland MHCS513','Salts NDS13'],'saved, and not added twice');
  const later=letterList(store);later.CAT.onePiece.splice(1,1);later.saveCatalogue();   // the nurse removes it on this device
  assert.deepEqual(labels(letterList(store)),['Welland MHCS513']);
  // A device that never had its own copy, removing it from the standard list.
  const fresh={},first=letterList(fresh);first.CAT.onePiece=Array.from(first.CAT.onePiece).filter(x=>x.label!=='Salts NDS13');first.saveCatalogue();
  assert.equal(labels(letterList(fresh)).includes('Salts NDS13'),false);
  // Already added by hand under a longer name: left alone.
  const by={onePiece:[{label:'Salts NDS13 one-piece',sizes:[],phrase:'x'}],baseplates:[],bags:[]};
  assert.deepEqual(labels(letterList({stomaLetterCatalogueV3:JSON.stringify(by)})),['Salts NDS13 one-piece']);
});

test('records saved while it was called Welland NDS13 read as Salts NDS13, in both versions and in the letter',()=>{
  const ctx=vm.createContext({fixText:x=>x});
  vm.runInContext(cut(html,'const RENAMED_ACCESSORIES=','\n')+cut(html,'function parseNameList(','function applianceChkHTML(')+';this.names=parseNameList;',ctx);
  assert.deepEqual(Array.from(ctx.names('["Welland NDS13","Salts NDS13"]')),['Salts NDS13'],'once');
  assert.match(read('assets/workspace-2027/data.js'),/'welland nds13':'Salts NDS13'/);
  const kept={onePiece:[{label:'Welland NDS13',sizes:[],phrase:'Welland NDS13 one-piece pouch'}],baseplates:[],bags:[]};
  const page=letterList({stomaLetterCatalogueV3:JSON.stringify(kept),stomaLetterAddedProducts:'Welland NDS13'});
  assert.deepEqual(labels(page),['Salts NDS13']);assert.equal(page.CAT.onePiece[0].phrase,'Salts NDS13 one-piece pouch');
  const removed={onePiece:[],baseplates:[],bags:[]};
  assert.deepEqual(labels(letterList({stomaLetterCatalogueV3:JSON.stringify(removed),stomaLetterAddedProducts:'Welland NDS13'})),[],'removed on a device, it stays removed');
});
