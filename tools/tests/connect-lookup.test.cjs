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
  clinical_records:[{id:'c1',patient_id:'r1',kind:'episode',record_date:'2026-10-05',created_at:'2026-10-05T09:00:00Z',appliances:[{stoma_uid:'base',appliances:['Closed Bag 57mm','Flange 57mm'],accessories:['Stoma Belt'],changed_on:'2026-10-05'}]},
    {id:'c2',patient_id:'r4',kind:'encounter',record_date:'2026-10-05',created_at:'2026-10-05T09:00:00Z',title:'Belt mentioned in a note'}],
  appointments:[{id:'a1',patient_id:'r1',appt_date:'2026-11-05',created_at:'2026-11-01T09:00:00Z',status:'booked',appliances:'Salts NDS13'}],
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
  assert.deepEqual(r1.onFile,[{i:0,bags:['Closed Bag 57mm','Flange 57mm'],extras:['Stoma Belt'],on:'2026-10-05',system:'two'}],'the bag and the belt on file; a visit still to come does not count');
  const [r4]=await live.lookupIdCard('90701M');assert.deepEqual([r4.onFile,r4.onFileError],[[],false],'nothing on file');
});

test('when the appliances cannot be read the patient still opens, and the form knows not to say “none on file”',async()=>{
  const SB=stub(registry()),from=SB.from.bind(SB);
  SB.from=t=>{const q=from(t);if(t!=='clinical_records')return q;const bad={select:()=>bad,in:()=>bad,order:async()=>({data:null,error:{message:'network down'}})};return bad;};
  const [r1]=await L.create(SB).lookupIdCard('90701L');
  assert.deepEqual([r1.firstName,r1.onFile,r1.onFileError],['Testa',[],true]);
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

/* ── the bag and the stoma belt on file (24 Dec 2026) ── */
const ileo={stoma_type:'Loop Ileostomy',surgery_date:'2026-01-01'};
const review=(rows,day)=>({kind:'episode',record_date:day||'2026-02-01',created_at:(day||'2026-02-01')+'T10:00:00Z',appliances:rows});

test('on file: the newest entry of each stoma, from the reviews, the appliance records and the visits attended',()=>{
  const f=(row,used)=>L.onFileNow(row,used).map(x=>[x.i,x.bags.join('+'),x.extras.join('+'),x.on,x.system]);
  assert.deepEqual(f(ileo),[]);assert.deepEqual(f(ileo,{records:[],visits:[]}),[]);
  assert.deepEqual(f(ileo,{records:[review([{stoma_uid:'base',appliances:['Salts NDS13'],accessories:['Stoma Belt'],changed_on:'2026-02-03'},{stoma_uid:'base',appliances:['Closed Bag 57mm'],accessories:['None'],changed_on:'2026-02-01'}])]}),
    [[0,'Salts NDS13','Stoma Belt','2026-02-03','one']],'the last change counts, and “None” is not an accessory');
  // A later visit without the belt: the belt is no longer on file.
  assert.deepEqual(f(ileo,{records:[review([{stoma_uid:'base',appliances:['Salts NDS13'],accessories:['Stoma Belt']}])],visits:[
    {status:'attended',appt_date:'2026-03-01',created_at:'2026-02-20T10:00:00Z',stoma_appliances:[{uid:'base',appliances:['Closed Bag 57mm','Stomahesive Flange 57mm'],accessories:['Stoma Seals']}]},
    {status:'cancelled',appt_date:'2026-04-01',created_at:'2026-02-20T10:00:00Z',appliances:'Salts NDS13'}]}),[[0,'Closed Bag 57mm+Stomahesive Flange 57mm','Stoma Seals','2026-03-01','two']]);
  assert.deepEqual(f(ileo,{records:[{kind:'appliance',record_date:'2026-02-02',created_at:'2026-02-02T10:00:00Z',title:'Hollister 25300, Hollister 25760',detail:'Powder; Stoma Belt'}]}),[[0,'Hollister 25300+Hollister 25760','Powder+Stoma Belt','2026-02-02','two']],'an older appliance record, written as text');
});

test('on file with more than one stoma: each has its own; what cannot be told apart is kept as such; a stoma that is gone does not count',()=>{
  const two={...ileo,extra_stomas:[{uid:'u1',type:'Urostomy',formed_date:'2026-05-01'}]},f=(row,rows,day)=>L.onFileNow(row,{records:[].concat(...rows.map(([d,r])=>review(r,d)))}).map(x=>[x.i,x.bags.join('+'),x.extras.join('+')]);
  assert.deepEqual(f(two,[['2026-06-01',[{stoma_uid:'base',appliances:['Salts NDS13'],accessories:['Stoma Belt']},{stoma_uid:'u1',appliances:['Salts NDAL13']}]]]),[[0,'Salts NDS13','Stoma Belt'],[1,'Salts NDAL13','']]);
  assert.deepEqual(f(two,[['2026-06-02',[{appliances:['Little Ones'],stoma_type:'urostomy'}]]]),[[1,'Little Ones','']],'told by the type of stoma');
  assert.deepEqual(f(two,[['2026-06-02',[{appliances:['Little Ones'],accessories:['Stoma Belt']}]]]),[[-1,'Little Ones','Stoma Belt']],'one of the two: not guessed');
  assert.deepEqual(f({...ileo,reversal_date:'2026-05-01',extra_stomas:two.extra_stomas},[['2026-06-01',[{stoma_uid:'base',appliances:['Salts NDS13'],accessories:['Stoma Belt']}]]]),[],'a stoma since reversed');
  // The same thing seen by the form: only the belt of the stoma that has the problem.
  const C=globalThis.ConnectCore||require(path.join(__dirname,'../../assets/connect/connect-core.js'));
  const p=L.basePatient({id:'x',...two},null,{records:[review([{stoma_uid:'base',appliances:['Closed Bag 57mm'],accessories:['Stoma Belt']},{stoma_uid:'u1',appliances:['Salts NDAL13']}],'2026-06-01')],visits:[]});
  const [i,u]=C.stomaChoices(p);assert.deepEqual([C.beltOnFile(p,i),C.beltOnFile(p,u),C.systemOnFile(p,i),C.systemOnFile(p,u)],[{on:'2026-06-01'},null,'two','one']);
  assert.ok(!L.FILE_KEYS.includes('onFile'),'read each time, never copied into Connect');
});

test('a refashioned stoma is one stoma, not two',()=>{
  const k=r=>L.currentStomas(r).map(s=>s.type+' '+s.formed);
  assert.deepEqual(k({...ileo,extra_refashionings:[{formed_date:'2026-03-01',type:'End Ileostomy'}]}),['End Ileostomy 2026-03-01']);
  assert.deepEqual(k({...ileo,extra_refashionings:[{formed_date:'2026-03-01'}]}),['Loop Ileostomy 2026-03-01'],'no new type given: it stays what it was');
  assert.deepEqual(k({...ileo,extra_stomas:[{uid:'u1',type:'Urostomy',formed_date:'2026-02-01'}],extra_refashionings:[{formed_date:'2026-03-01',type:'End Ileostomy',target_uid:'base'}]}),['Urostomy 2026-02-01','End Ileostomy 2026-03-01'],'the stoma that was named');
  assert.deepEqual(k({...ileo,reversal_date:'2026-09-01',initial_stomas:[{type:'Mucus Fistula',mucus_fistula:true}]}),['Loop Ileostomy 2026-01-01'],'all reversed: what they had, as before');
});

test('where each stoma is, as the Patient Registry has it: RIF, LIF, or nothing when it was not recorded',()=>{
  const k=r=>L.currentStomas(r).map(s=>s.type+' @ '+s.location),two={...ileo,stoma_location:'RIF',extra_stomas:[{uid:'u1',type:'Urostomy',formed_date:'2026-05-01',location:' LIF '}],initial_stomas:[{type:'Mucus Fistula',location:'LIF'}]};
  assert.deepEqual(k(two),['Loop Ileostomy @ RIF','Mucus Fistula @ LIF','Urostomy @ LIF']);
  assert.deepEqual(L.currentStomas(ileo),[{code:'',type:'Loop Ileostomy',formed:'2026-01-01'}],'not recorded: not said');
  assert.deepEqual(k({...two,extra_refashionings:[{formed_date:'2026-03-01',type:'End Ileostomy',target_uid:'base'}]}),['Mucus Fistula @ LIF','End Ileostomy @ RIF','Urostomy @ LIF'],'refashioned, with no place given: where it was');
  assert.deepEqual(k({...two,extra_refashionings:[{formed_date:'2026-03-01',type:'End Ileostomy',target_uid:'base',location:'LIF'}]}).slice(1,2),['End Ileostomy @ LIF'],'or where it was moved to');
  const C=globalThis.ConnectCore||require(path.join(__dirname,'../../assets/connect/connect-core.js')),p=L.basePatient({id:'x',...two});
  assert.deepEqual(C.stomaNames(p).map(n=>[n,C.placeOnFile(p,n)]),[['Loop Ileostomy','right'],['Mucus Fistula','left'],['Urostomy','left']]);
});

test('one-piece or two-piece is read from the bag as the Stoma Roster lists it: every name in its catalogue',()=>{
  const src=require('node:fs').readFileSync(path.join(__dirname,'../../index.html'),'utf8'),a=src.indexOf('const APPLIANCE_CATALOGUE=['),b=src.indexOf('];',a)+2;
  assert.ok(a>0&&b>a);const list=new Function(src.slice(a,b)+'return APPLIANCE_CATALOGUE;')();
  assert.ok(list.length>50,list.length+' names');
  assert.deepEqual(list.filter(x=>L.systemOf([x.name])!==(x.system==='dressing'?'':x.system)).map(x=>x.name),[],'a new appliance in the Roster needs its kind here');
  assert.equal(L.systemOf(['Salts NDS13','Closed Bag 57mm']),'','both kinds on file: not guessed');assert.equal(L.systemOf(['Something new']),'');
});

test('the bag and belt could not be read: the patient still opens, without them',async()=>{
  const db=registry(),sb=stub(db),from=sb.from.bind(sb);
  sb.from=t=>{if(t==='clinical_records'||t==='appointments')throw new Error('network down');return from(t);};
  const [r1]=await L.create(sb).lookupIdCard('0090701L');
  assert.equal(r1.surname,'Lookup');assert.deepEqual(r1.onFile,[]);
});
