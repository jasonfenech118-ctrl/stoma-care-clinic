// sql/add-encounter-notes.sql in a throwaway database (PGlite): add-only notes,
// signed by the server, on a record the nurse can open. Synthetic data only.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const sql=fs.readFileSync(path.join(__dirname,'../../sql/add-encounter-notes.sql'),'utf8');
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
const PAT=id(1),OTHER=id(2),EP=id(11),OLD=id(12),THEIRS=id(13),REVIEW=id(21),NURSE=id(91),COLLEAGUE=id(92);
let db,seq=100;
const today=async(n=0)=>(await db.query("select ((clock_timestamp() at time zone 'Europe/Malta')::date+$1::int)::text d",[n])).rows[0].d;
// As the app calls it: the signed-in role, with the login's id and email.
async function as(uid,email,run,{role='authenticated',anonymous=false}={}){
  await db.query("select set_config('test.uid',$1,false),set_config('test.email',$2,false),set_config('test.anon',$3,false)",[uid,email,String(anonymous)]);
  await db.exec('set role '+role);try{return await run();}finally{await db.exec('reset role');}
}
const nurse=run=>as(NURSE,'staff.nurse-one@example.test',run);
async function add(values,extra={}){
  const row={id:id(++seq),patient_id:PAT,episode_id:EP,...values},keys=Object.keys({...row,...extra}),all={...row,...extra};
  return (await db.query(`insert into public.encounter_notes(${keys.join(',')}) values(${keys.map((k,i)=>'$'+(i+1)).join(',')}) returning *, note_date::text d, note_to::text t`,keys.map(k=>all[k]))).rows[0];
}
const count=async()=>(await db.query('select count(*)::int n from public.encounter_notes')).rows[0].n;
test.before(async()=>{
  db=new PGlite();
  // Supabase hands every new table in "public" to anon and authenticated by default.
  await db.exec(`create schema auth;create role anon;create role authenticated;grant usage on schema public,auth to anon,authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated;
    alter default privileges in schema public grant execute on functions to anon,authenticated;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('email',current_setting('test.email',true),'is_anonymous',coalesce(nullif(current_setting('test.anon',true),''),'false')::boolean)$$;
    create table patients(id uuid primary key,first_name text,hidden boolean not null default false);
    create table clinical_records(id uuid primary key,patient_id uuid references patients(id) on delete cascade,kind text,record_date date,is_current boolean,discharge_date date,episode_ref text);
    create table encounters(id uuid primary key default gen_random_uuid(),patient_id text,episode_id text,encounter_date date,nursing_report text,created_at timestamptz default now());
    alter table patients enable row level security;create policy seen on patients for all to authenticated using (not hidden) with check (true);`);
  await db.query("insert into patients(id,first_name) values($1,'Alex'),($2,'Sam')",[PAT,OTHER]);
  await db.query("insert into clinical_records values($1,$2,'episode',current_date-9,true,null,'EP-1'),($3,$2,'episode',current_date-90,false,current_date-80,'EP-0'),($4,$5,'episode',current_date-3,true,null,'EP-2')",[EP,PAT,OLD,THEIRS,OTHER]);
  await db.query("insert into encounters(id,patient_id,episode_id,encounter_date,nursing_report) values($1,$2,$3,current_date-1,'Synthetic review')",[REVIEW,PAT,EP]);
  await db.exec(sql);await db.exec(sql);   // safe to run again
});
test.beforeEach(async()=>{await db.exec('reset role;truncate public.encounter_notes cascade');});
test.after(async()=>db.close());

test('one block, one command per line, and nothing already in the database is altered or removed',async()=>{
  const commands=sql.split('\n').filter(l=>l.trim()&&!l.startsWith('--'));
  commands.forEach(l=>assert.match(l,/;$/,'a command runs over the end of its line: '+l.slice(0,70)));
  assert.doesNotMatch(sql.replace(/^--.*$/gm,''),/\b(?:alter|drop) table (?:if exists )?public\.(?!encounter_notes)|\bdelete from\b|\btruncate\b|\bupdate public\./i);
  assert.equal((await db.query('select nursing_report from encounters')).rows[0].nursing_report,'Synthetic review');
  assert.equal((await db.query('select count(*)::int n from clinical_records')).rows[0].n,3);
});

test('a note is signed and timed by the server, whatever the page sends',async()=>{
  const day=await today(),n=await nurse(()=>add({kind:'addendum',encounter_id:REVIEW,note_date:day,note_time:'15:05',category:'Phone call',from_who:'  Surgical registrar ',body:'\n Scan reported as normal.  \n'}));
  assert.equal(n.created_by_name,'Staff Nurse One');assert.equal(n.created_by_email,'staff.nurse-one@example.test');assert.equal(n.created_by,NURSE);
  assert.ok(Math.abs(Date.now()-new Date(n.created_at))<60000);assert.equal(n.body,'Scan reported as normal.');assert.equal(n.from_who,'Surgical registrar');
  // Also when a page sends its own.
  const f=await nurse(()=>add({kind:'addendum',note_date:day,category:'Phone call',body:'Forged'},{created_by_name:'Someone Else',created_by_email:'other@example.test',created_at:'2020-01-01',created_by:COLLEAGUE}));
  assert.deepEqual([f.created_by_name,f.created_by_email,f.created_by],['Staff Nurse One','staff.nurse-one@example.test',NURSE]);assert.ok(Math.abs(Date.now()-new Date(f.created_at))<60000);
});

test('nobody can edit or delete a note, and only signed-in staff can read or add one',async()=>{
  const day=await today(),values={kind:'not_seen',note_date:day,category:'In theatre'};await nurse(()=>add(values));
  await assert.rejects(nurse(()=>db.query("update public.encounter_notes set body='changed'")),/permission denied/);
  await assert.rejects(nurse(()=>db.query('delete from public.encounter_notes')),/permission denied/);
  await assert.rejects(as('','',()=>db.query('select * from public.encounter_notes'),{role:'anon'}),/permission denied/);
  await assert.rejects(as('','',()=>add(values),{role:'anon'}),/permission denied/);
  await assert.rejects(as('','',()=>add(values)),/Sign in to add/);
  await assert.rejects(as(NURSE,'',()=>add(values)),/Sign in to add/,'a session with no email cannot sign');
  await assert.rejects(as(NURSE,'guest@example.test',()=>add(values),{anonymous:true}),/Sign in to add/);
  assert.equal((await as(NURSE,'guest@example.test',()=>db.query('select * from public.encounter_notes'),{anonymous:true})).rows.length,0);
  assert.equal((await as(COLLEAGUE,'colleague@example.test',()=>db.query('select * from public.encounter_notes'))).rows.length,1,'a colleague reads it');
  assert.equal(await count(),1);
});

test('the patient, the admission and the review must belong together',async()=>{
  const day=await today(),a={kind:'addendum',note_date:day,category:'Lab result',body:'Synthetic result'};
  await assert.rejects(nurse(()=>add({...a,episode_id:THEIRS})),/admission was not found/);
  await assert.rejects(nurse(()=>add({...a,patient_id:OTHER,episode_id:EP})),/admission was not found/);
  await assert.rejects(nurse(()=>add({...a,episode_id:OLD,encounter_id:REVIEW})),/review was not found in the admission/);
  await assert.rejects(nurse(()=>add({...a,patient_id:OTHER,episode_id:THEIRS,encounter_id:REVIEW})),/review was not found in the admission/);
  await assert.rejects(nurse(()=>add({...a,kind:'other'})),/check constraint/);
  assert.equal(await count(),0);
});

test('a record the nurse cannot open takes no note and shows none',async()=>{
  const day=await today(),v={patient_id:OTHER,episode_id:THEIRS,kind:'not_seen',note_date:day,category:'Declined'};
  await nurse(()=>add(v));await db.query('update patients set hidden=true where id=$1',[OTHER]);
  try{
    assert.equal((await nurse(()=>db.query('select * from public.encounter_notes'))).rows.length,0);
    await assert.rejects(nurse(()=>add(v)),/row-level security/);
  }finally{await db.query('update patients set hidden=false where id=$1',[OTHER]);}
});

test('not seen: a reason is needed, Other needs words, one day or a stretch of days, never the future',async()=>{
  const day=await today(),from=await today(-6),to=await today(-2);
  await assert.rejects(nurse(()=>add({kind:'not_seen',note_date:day,category:' '})),/Choose why the patient was not seen/);
  await assert.rejects(nurse(()=>add({kind:'not_seen',note_date:day,category:'Other'})),/Write the reason/);
  await assert.rejects(nurse(async()=>add({kind:'not_seen',note_date:await today(1),category:'In theatre'})),/cannot be in the future/);
  await assert.rejects(nurse(async()=>add({kind:'not_seen',note_date:day,note_to:await today(1),category:'In theatre'})),/cannot be in the future/);
  await assert.rejects(nurse(()=>add({kind:'not_seen',note_date:to,note_to:from,category:'In theatre'})),/Check the date/);
  await assert.rejects(nurse(()=>add({kind:'not_seen',note_date:'0026-12-01',category:'In theatre'})),/Check the date/);
  const one=await nurse(()=>add({kind:'not_seen',note_date:day,note_to:day,category:'In theatre',encounter_id:REVIEW}));
  assert.equal(one.t,null,'one day has no end date');assert.equal(one.encounter_id,null);
  const run=await nurse(()=>add({kind:'not_seen',note_date:from,note_to:to,category:'Long stay, not due'}));assert.deepEqual([run.d,run.t],[from,to]);
});

test('an addendum needs its source and its words, and can be added after the discharge',async()=>{
  const day=await today();
  await assert.rejects(nurse(()=>add({kind:'addendum',note_date:day,category:'',body:'Text'})),/where the information came from/);
  await assert.rejects(nurse(()=>add({kind:'addendum',note_date:day,category:'Phone call',body:' \n '})),/Write what was said or found/);
  await assert.rejects(nurse(()=>add({kind:'addendum',note_date:day,category:'Phone call',body:'Text',note_time:'25:00'})),/check constraint/);
  const late=await nurse(()=>add({episode_id:OLD,kind:'addendum',note_date:day,category:'Lab result',body:'Result after the discharge'}));
  assert.equal(late.episode_id,OLD);assert.equal(late.note_time,'');
});

test('entered in error: a reason, once, by any nurse; the original stays as it was written',async()=>{
  const day=await today(-1),a=await nurse(()=>add({kind:'addendum',encounter_id:REVIEW,note_date:day,category:'Phone call',body:'Wrong patient'}));
  const mark=(more={})=>add({kind:'entered_in_error',corrects_id:a.id,note_date:'2020-01-01',body:'About another patient',...more});
  await assert.rejects(nurse(()=>mark({body:''})),/Write why it was entered in error/);
  await assert.rejects(nurse(()=>mark({patient_id:OTHER,episode_id:THEIRS})),/note to mark was not found/);
  await assert.rejects(nurse(()=>mark({corrects_id:id(77)})),/note to mark was not found/);
  await assert.rejects(nurse(()=>mark({corrects_id:null})),/note to mark was not found/);
  const m=await as(COLLEAGUE,'colleague@example.test',()=>mark());
  assert.equal(m.created_by_name,'Colleague');assert.deepEqual([m.episode_id,m.encounter_id,m.d],[EP,REVIEW,day],'filed on the same admission, review and day');
  await assert.rejects(nurse(()=>mark()),/already marked as entered in error/);
  await assert.rejects(nurse(()=>add({kind:'entered_in_error',corrects_id:m.id,note_date:day,body:'x'})),/note to mark was not found/);
  const kept=(await db.query('select body,category,created_by_name from public.encounter_notes where id=$1',[a.id])).rows[0];
  assert.deepEqual(kept,{body:'Wrong patient',category:'Phone call',created_by_name:'Staff Nurse One'});
});

test('the same request sent twice never makes a second note',async()=>{
  const day=await today(),same=id(500);await nurse(()=>add({id:same,kind:'not_seen',note_date:day,category:'Declined'}));
  await assert.rejects(nurse(()=>add({id:same,kind:'not_seen',note_date:day,category:'Declined'})),e=>e.code==='23505');
  assert.equal(await count(),1);
});

test('deleting a patient takes their notes too, marks included; other patients keep theirs',async()=>{
  const day=await today();
  await db.query("insert into patients(id,first_name) values($1,'Gone')",[id(3)]);await db.query("insert into clinical_records values($1,$2,'episode',current_date,true,null,'EP-3')",[id(14),id(3)]);
  const n=await nurse(()=>add({patient_id:id(3),episode_id:id(14),kind:'not_seen',note_date:day,category:'Declined'}));
  await nurse(()=>add({patient_id:id(3),episode_id:id(14),kind:'entered_in_error',corrects_id:n.id,note_date:day,body:'Wrong row'}));
  await nurse(()=>add({kind:'not_seen',note_date:day,category:'Declined'}));
  await nurse(()=>db.query('delete from patients where id=$1',[id(3)]));
  assert.equal(await count(),1);
});

test('live updates: the trigger is added only where the clinic already has them, and sends no patient details',async()=>{
  const has=async()=>(await db.query("select count(*)::int n from pg_trigger where tgname='clinic_realtime_changed'")).rows[0].n;
  assert.equal(await has(),0);
  await db.exec(`create schema clinic_private;create table sent(t text);
    create function clinic_private.notify_realtime() returns trigger language plpgsql security definer set search_path='' as $$begin insert into public.sent values(tg_table_name);return null;end$$;`);
  await db.exec(sql);await db.exec(sql);assert.equal(await has(),1);
  const day=await today();await nurse(()=>add({kind:'not_seen',note_date:day,category:'Declined'}));
  assert.deepEqual((await db.query('select t from sent')).rows,[{t:'encounter_notes'}]);
});

test('signed-in staff may read and add, nothing else; everyone else may do nothing',async()=>{
  const t=await db.query("select grantee,privilege_type p from information_schema.table_privileges where table_name='encounter_notes' and grantee in ('anon','authenticated','PUBLIC') order by 2");
  assert.deepEqual(t.rows,[{grantee:'authenticated',p:'INSERT'},{grantee:'authenticated',p:'SELECT'}]);
});

test('a patient deleted by mistake can still be restored, and their notes come back as they were signed',async t=>{
  const d=new PGlite();t.after(()=>d.close());
  await d.exec(`create role anon;create role authenticated;create schema auth;create schema private;grant usage on schema auth,private to authenticated;
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('email',current_setting('test.email',true),'is_anonymous',false)$$;
    create function private.is_clinic_member() returns boolean language sql stable as $$select auth.uid() is not null$$;
    create table public.patients(id uuid primary key,first_name text,surname text);
    create table public.clinical_records(id uuid primary key,patient_id uuid references patients(id) on delete cascade,kind text,episode_ref text);
    create table public.encounters(id uuid primary key,patient_id text,episode_id text,assessment jsonb,nursing_report text);
    create table public.audit_log(id uuid primary key default gen_random_uuid(),at timestamptz default clock_timestamp(),actor text,actor_email text,action text,entity text,entity_id text,patient_id text,patient_name text,summary text,details jsonb);
    grant select,insert,update,delete on all tables in schema public to authenticated;`);
  await d.exec(fs.readFileSync(path.join(__dirname,'../../sql/add-audit-restore.sql'),'utf8'));await d.exec(sql);await d.exec(sql);
  const who=(uid,email)=>d.query("select set_config('test.uid',$1,false),set_config('test.email',$2,false)",[uid,email]);
  const put=(row)=>{const k=Object.keys(row);return d.query(`insert into public.encounter_notes(${k.join(',')}) values(${k.map((_,i)=>'$'+(i+1)).join(',')})`,k.map(x=>row[x]));};
  const all=async()=>(await d.query('select n.*,n.created_at::text at_text from public.encounter_notes n order by id')).rows;
  await who(NURSE,'staff.nurse-one@example.test');await d.exec('set role authenticated');
  await d.query("insert into patients values($1,'Alex','Sample'),($2,'Other','Sample')",[PAT,OTHER]);await d.query("insert into clinical_records values($1,$2,'episode','EP-1'),($3,$4,'episode','EP-2')",[EP,PAT,THEIRS,OTHER]);
  await d.query("insert into encounters(id,patient_id,episode_id,nursing_report) values($1,$2,$3,'Synthetic review')",[REVIEW,PAT,EP]);
  // The mark has the lower id, so it can also be the first to be deleted.
  await put({id:id(302),patient_id:PAT,episode_id:EP,encounter_id:REVIEW,kind:'addendum',note_date:'2026-01-05',note_time:'11:20',category:'Phone call',from_who:'Registrar',body:'First\nand second line'});
  await put({id:id(303),patient_id:PAT,episode_id:EP,kind:'not_seen',note_date:'2026-01-06',note_to:'2026-01-08',category:'Declined'});
  await who(COLLEAGUE,'colleague@example.test');await put({id:id(301),patient_id:PAT,episode_id:EP,kind:'entered_in_error',corrects_id:id(302),note_date:'2026-01-05',body:'Wrong patient'});
  await put({id:id(304),patient_id:OTHER,episode_id:THEIRS,kind:'not_seen',note_date:'2026-01-06',category:'In theatre'});
  assert.equal((await d.query("select count(*)::int n from audit_log where summary='Added encounter notes'")).rows[0].n,4);assert.doesNotMatch(JSON.stringify((await d.query('select * from audit_log')).rows),/second line|Wrong patient/,'the audit list shows no clinical text');
  const before=await all();await d.query('delete from patients where id=$1',[PAT]);assert.deepEqual((await all()).map(r=>r.id),[id(304)]);
  // A third nurse restores the patient.
  await who(id(93),'third.nurse@example.test');
  const gone=(await d.query("select audit_id from clinic_private.audit_recovery where table_name='patients' and pk_value=$1 and operation='DELETE'",[PAT])).rows[0].audit_id;
  const shown=(await d.query('select public.audit_restore_preview($1) p',[gone])).rows[0].p;assert.deepEqual(shown.records.map(r=>r.table).sort(),['clinical_records','encounter_notes','encounter_notes','encounter_notes','patients']);
  assert.equal((await d.query("select public.audit_restore_apply($1,'{}','Deleted by mistake') p",[gone])).rows[0].p.restored_records,5);
  assert.deepEqual(await all(),before,'every note, its nurse and its time');
  // The restore's permission changes nothing: a note still cannot be edited or deleted.
  await assert.rejects(d.query("update public.encounter_notes set body='changed'"),/permission denied/);await assert.rejects(d.query('delete from public.encounter_notes'),/permission denied/);
  await d.query('update public.encounter_notes set id=gen_random_uuid()');assert.deepEqual(await all(),before,'no row can be reached for a change');
  // Afterwards a new note is signed as usual.
  await put({id:id(305),patient_id:PAT,episode_id:EP,kind:'not_seen',note_date:'2026-01-09',category:'Declined'});assert.equal((await all()).find(r=>r.id===id(305)).created_by_name,'Third Nurse');
});
