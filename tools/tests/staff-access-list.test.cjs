'use strict';
// Staff access (assets/staff-access.js): the list Jason ticks has every page of the app, in both versions, with the
// name the page has in the menu. A new page that is not on the list could never be opened by somebody with ticks.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path'),vm=require('vm');
const read=f=>fs.readFileSync(path.join(__dirname,'..','..',f),'utf8');
const window={};vm.runInNewContext(read('assets/staff-access.js'),{window,Date,document:{}});
const SA=window.StaffAccess,html=read('index.html'),app=read('assets/workspace-2027/app.js'),sql=read('sql/staff-access.sql');
const list=(src,from)=>{const a=src.indexOf(from);assert.ok(a>=0,from);return vm.runInNewContext('('+src.slice(a+from.length,src.indexOf('\n'+(src===app?'  ':'')+'];',a))+'\n])');};
const AREAS=list(app,'const AREAS='),GROUPS=list(html,'const TAB_GROUPS=');
const LABEL=Object.fromEntries(SA.AREAS.flatMap(a=>a[2]));
// Kept by Jason, or open to everybody who may sign in: no tick.
const OWNER_ONLY=['audit-trail','login-audit','staff','vision'],ALWAYS=['admin','profile','help','manual','tools','connect'];
// Parts of a page that has a tick.
const PARTS=['patient-record','discharge','appointment-outcomes','reports'];
const plain=x=>JSON.parse(JSON.stringify(x));
const as=u=>{SA.set(u);return SA;};
const person=(pages,extra)=>({id:'00000000-0000-4000-8000-000000000099',created_at:'2026-12-27T08:00:00Z',app_metadata:pages?{clinic_pages:pages}:{},...extra});

test('every page of the 2027 menu is on the list, in the same area, with the same name',()=>{
  for(const [area,label,,,pages] of AREAS){
    const mine=SA.AREAS.find(a=>a[0]===area),open=pages.filter(p=>!OWNER_ONLY.includes(p[0])&&!ALWAYS.includes(p[0]));
    if(!open.length)continue;
    assert.ok(mine,area+' is on the list');assert.equal(mine[1],label);
    assert.deepEqual(plain(mine[2].filter(p=>!['bell'].includes(p[0]))),plain(open.map(p=>[p[0],p[1]])),label);
  }
  // …and nothing on the list that is not in the app.
  const known=AREAS.flatMap(a=>a[4].map(p=>p[0])).concat('bell','phone','delete-patient');
  assert.deepEqual(plain(SA.KEYS.filter(k=>!known.includes(k))),[]);
});

test('every page of the current version is on the list, with the name it has in its menu',()=>{
  for(const g of GROUPS)for(const p of g.pages)if(!OWNER_ONLY.includes(p.tab))assert.equal(LABEL[p.tab],p.label,p.tab);
  const pages=[...new Set([...html.matchAll(/id="page-([a-z0-9-]+)"/g)].map(m=>m[1]))];
  assert.ok(pages.length>35);
  assert.deepEqual(pages.filter(p=>!SA.KEYS.includes(p)&&![...OWNER_ONLY,...ALWAYS,...PARTS].includes(p)),[],'add the page to AREAS in assets/staff-access.js');
});

test('a person with ticks opens those pages, the parts that go with them, and My Profile; nothing else',()=>{
  const sa=as(person(['appointments','patient-records']));
  for(const k of ['appointments','appointment-outcomes','patient-record','care-episode','discharge','record:00000000-0000-4000-8000-000000000001',...ALWAYS])assert.equal(sa.may(k),true,k);
  for(const k of ['handover','roster','overtime','reports','bell','phone','delete-patient',...OWNER_ONLY,'a-page-made-later'])assert.equal(sa.may(k),false,k);
  assert.equal(sa.limited(),true);assert.equal(sa.nothing(),false);assert.equal(sa.first(),'appointments');
  assert.equal(as(person(['ordering'])).may('record:x'),false,'no patient records with the orders alone');
  assert.equal(as(person(['data-analysis'])).may('reports'),true,'the reports belong to Data Analysis');
  assert.equal(as(person(['overtime'])).mayTab('roster'),true,'overtime is part of the Monthly Roster in the current version');
  assert.equal(SA.may('roster'),false,'but not the roster itself');
  assert.equal(as(person(['bell','delete-patient'])).nothing(),true,'neither is a page');
});

test('who opens everything: Jason, "everything" ticked, and accounts made before staff access without ticks',()=>{
  for(const u of [null,{id:SA.OWNER,created_at:'2026-12-27T08:00:00Z',app_metadata:{clinic_pages:[]}},person(['all']),person(null,{created_at:'2025-02-01T08:00:00Z'}),person(null,{created_at:undefined}),person(null,{created_at:'2026-12-24T19:59:59Z'})]){
    const sa=as(u);assert.equal(sa.limited(),false,JSON.stringify(u));assert.ok(sa.KEYS.every(k=>sa.may(k)));
  }
  for(const u of [person(null),person(null,{created_at:'2026-12-24T20:00:00Z'}),person([]),person([],{created_at:'2025-02-01T08:00:00Z'})]){
    const sa=as(u);assert.equal(sa.nothing(),true,JSON.stringify(u));assert.equal(sa.may('patients'),false);assert.equal(sa.may('profile'),true);
  }
  // What the person can change themselves (user_metadata) opens nothing.
  assert.equal(as(person([],{user_metadata:{clinic_pages:['all']}})).nothing(),true);
  // The database uses the same moment and the same account.
  assert.ok(sql.includes("2026-12-24 20:00"),'the same moment');assert.ok(sql.includes(SA.OWNER),'the same owner');
  assert.ok(app.includes('window.StaffAccess')&&read('assets/roster-version.js').includes(SA.OWNER),'the same owner as the rest of 2027');
});

test('what is saved: patient records go with the pages that show patients, unknown names are dropped',()=>{
  assert.deepEqual(plain(SA.toSave(['ordering','roster'])),['roster','ordering']);
  assert.deepEqual(plain(SA.toSave(['handover','made-up'])),['handover','patient-records']);
  assert.deepEqual(plain(SA.toSave(['library'])),['library']);assert.deepEqual(plain(SA.toSave([])),[]);
  assert.ok(SA.toSave(SA.KEYS).includes('patient-records'));
  // set() says when something changed.
  as(person(['handover']));assert.equal(SA.set(person(['handover'])),false);assert.equal(SA.set(person(['handover','postop'])),true);assert.equal(SA.set(null),true);
});
