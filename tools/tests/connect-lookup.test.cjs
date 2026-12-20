// Stoma Care Connect — the read-only Stoma Roster lookup by ID card used by Jason's
// demo test of CommCare's "Open a ticket". Synthetic records only (made-up names
// and ID cards), on the in-memory Supabase stand-in the browser tests use.
// Run: node --test tools/tests/connect-lookup.test.cjs
const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const L=require(path.join(__dirname,'../../assets/connect/connect-live.js'));

function stub(db){
  // A signed-in (made-up) account: the stand-in refuses reads without one, as RLS would.
  globalThis.window=globalThis;window.__DB=db;window.__AUTH={user:{id:'00000000-0000-4000-8000-0000000000b1',email:'t.test@example.test',user_metadata:{}}};
  delete require.cache[require.resolve('../../tests/workspace-2027/sbstub.js')];
  require('../../tests/workspace-2027/sbstub.js');
  return window.supabase.createClient();
}
const registry=()=>({
  patients:[
    {id:'r1',first_name:'Testa',surname:'Lookup',id_card:'0090701L',date_of_birth:'1951-02-03',stoma_type:'End colostomy',surgery_date:'2026-10-01'},
    {id:'r2',first_name:'Testa',surname:'Lookup',id_card:' 90701l',date_of_birth:'1951-02-03',stoma_type:'End colostomy',surgery_date:null},
    {id:'r3',first_name:'Testo',surname:'Other',id_card:'190701L',date_of_birth:'1960-01-01',stoma_type:'Loop ileostomy',surgery_date:null},
    {id:'r4',first_name:'Testo',surname:'Letter',id_card:'90701M',date_of_birth:'1962-01-01',stoma_type:'Urostomy',surgery_date:null}],
  patient_discharge_letters:[{id:'dl1',patient_id:'r1',created_at:'2026-10-10T10:00:00Z'}],
  connect_patient_files:[],connect_episodes:[],connect_audit:[]});

test('finds the patient whatever the spaces, small letters or leading zeros, and lists duplicates',async()=>{
  const db=registry(),live=L.create(stub(db));
  for(const typed of ['90701L','90701l','0090701L',' 0 090 701 l ']){
    const rows=await live.lookupIdCard(typed);
    assert.deepEqual(rows.map(r=>r.id).sort(),['r1','r2'],typed);
  }
  const [r1]=await live.lookupIdCard('90701L');
  assert.equal(r1.firstName,'Testa');assert.equal(r1.dob,'1951-02-03');
  assert.deepEqual(r1.stomas.map(s=>[s.type,s.formed]),[['End colostomy','2026-10-01']]);
  assert.ok(r1.dischargeLetter&&r1.dischargeLetter.approved,'the discharge letter on file is shown');
  assert.equal(r1.referral,null,'no referral is invented');
});

test('another number is never matched: a longer number, a different letter, a part of a number',async()=>{
  const live=L.create(stub(registry()));
  assert.deepEqual((await live.lookupIdCard('190701L')).map(r=>r.id),['r3']);
  assert.deepEqual((await live.lookupIdCard('90701M')).map(r=>r.id),['r4']);
  assert.deepEqual(await live.lookupIdCard('0701L'),[],'part of a number finds nobody');
  assert.deepEqual(await live.lookupIdCard('5555555Z'),[]);
  assert.deepEqual(await live.lookupIdCard('12'),[],'too short to look up');
  assert.deepEqual(await live.lookupIdCard('%'),[],'wildcards are not searches');
  assert.deepEqual(await live.lookupIdCard('9_701L'),[],'wildcards are not searches');
});

test('reads only: nothing is added to Connect or the Stoma Roster',async()=>{
  const db=registry(),before=JSON.stringify(db),live=L.create(stub(db));
  await live.lookupIdCard('90701L');await live.lookupIdCard('5555555Z');
  assert.equal(JSON.stringify(window.__DB),before);
});

test('a failed search says so instead of claiming nobody was found',async()=>{
  const failing={from:()=>{const q={select:()=>q,in:()=>q,ilike:()=>q,limit:async()=>({data:null,error:{message:'network down'}})};return q;}};
  await assert.rejects(L.create(failing).lookupIdCard('90701L'),/Could not search the Stoma Roster: network down/);
});
