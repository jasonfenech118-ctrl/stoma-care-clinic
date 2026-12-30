// sql/encounters-every-nurse.sql on a made-up database: the first version of the save function, with and without the later save recovery.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const at=f=>fs.readFileSync(path.join(__dirname,'../..',f),'utf8');
const first=at('supabase/migrations/20261005212220_jason_encounter_workspace.sql'),recovery=at('supabase/migrations/20261009123322_encounter_save_recovery.sql'),
  opened=at('sql/open-encounters-to-all-nurses.sql'),fix=at('sql/encounters-every-nurse.sql');
const PAT='11111111-1111-4111-8111-111111111111',EP='22222222-2222-4222-8222-222222222222',ID=n=>'33333333-3333-4333-8333-33333333333'+n;
async function base(...steps){
  const db=new PGlite();await db.exec(`create schema auth;create role anon;create role authenticated;grant usage on schema auth,public to authenticated;
    create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
    create function auth.uid() returns uuid language sql stable as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
    create table auth.users(id uuid primary key,email text,raw_app_meta_data jsonb);
    create table patients(id uuid primary key,inpatient_ward text,inpatient_bed text,inpatient_notes text,inpatient_nurse_notes text,flange_due date,complications text,rod_stoma_uid text,rod_removal_date date,rod_removed_date date);
    create table clinical_records(id uuid primary key,patient_id uuid,kind text,record_date date,is_current boolean,discharge_date date,episode_ref text,appliances jsonb);
    create table encounters(id uuid primary key default gen_random_uuid(),patient_id text,episode_id text,episode_ref text,encounter_date date default current_date,assessment jsonb default '{}'::jsonb,nursing_report text,created_by_email text,created_by_name text,created_at timestamptz default now());
    grant all on all tables in schema public to authenticated;`);
  for(const s of steps)await db.exec(s);
  await db.query("insert into patients(id,inpatient_ward) values($1,'SW1')",[PAT]);await db.query("insert into clinical_records values($1,$2,'episode',current_date,true,null,'E1','[]')",[EP,PAT]);
  for(const [n,e] of [[1,'jason.fenech@gov.mt'],[2,'test.nurse@example.test'],[3,'second-nurse.one@example.test']])await db.query('insert into auth.users values($1,$2,$3)',[ID(n),e,'{}']);
  return db;
}
const result=async db=>{const r=await db.exec(fix);return r.at(-1).rows.map(x=>x.result);};
async function save(db,n,email,notes='Made-up'){
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(n?{sub:ID(n),email}:{})]);await db.exec('set role authenticated');
  try{return (await db.query('select public.save_jason_encounter($1,$2,null,0,$3::jsonb,$4,$5::jsonb) s',[PAT,EP,JSON.stringify({stomas:[{uid:'base'}],scope:['base'],notes}),notes,JSON.stringify({appliances:[{stoma_uid:'base',appliances:['Test bag']}],expected_appliances:(await db.query('select appliances a from clinical_records')).rows[0].a})])).rows[0].s;}
  finally{await db.exec('reset role');}
}
for(const [name,steps] of [['the first version',[first]],['with save recovery',[first,recovery]],['already opened',[first,opened,recovery]]])test(name+': every nurse can save, signed with their own name; the check leaves nothing behind',async()=>{
  const db=await base(...steps);
  if(name!=='already opened')await assert.rejects(save(db,2,'test.nurse@example.test'),/Jason only/);
  assert.deepEqual(await result(db),['3','Nobody']);assert.deepEqual(await result(db),['3','Nobody']);   // twice
  assert.deepEqual((await db.query('select (select count(*) from encounters)::int n,(select appliances from clinical_records) a,current_user u')).rows[0],{n:0,a:[],u:'postgres'});
  const e=await save(db,2,'test.nurse@example.test');assert.equal(e.created_by_name,'Test Nurse');assert.equal(e.assessment.versions[0].author_name,'Test Nurse');
  assert.equal((await db.query('select appliances a from clinical_records')).rows[0].a[0].changed_by,'Test Nurse');
  assert.equal((await save(db,1,'jason.fenech@gov.mt','Second')).created_by_name,'Jason Fenech');
  await assert.rejects(save(db,0),/Sign in to record an encounter/);
  const kept=(await db.query("select pg_get_functiondef('public.save_jason_encounter(uuid,uuid,uuid,integer,jsonb,text,jsonb)'::regprocedure) d")).rows[0].d;
  assert.equal(/Encounter save recovery/.test(kept),steps.includes(recovery));assert.ok(!/<> '/.test(kept));await db.close();
});
test('an account the table rules refuse is named, with the reason; no open admission is said',async()=>{
  const db=await base(first);await db.exec("alter table encounters enable row level security;create policy p on encounters for all to authenticated using (true) with check (auth.jwt()->>'email' not like 'second%')");
  const r=await result(db);assert.equal(r[0],'2');assert.match(r[1],/^second-nurse\.one@example\.test: .*row-level security/);
  await db.exec('update clinical_records set is_current=false');assert.deepEqual(await result(db),['No open admission to try it on','Nobody']);await db.close();
});
