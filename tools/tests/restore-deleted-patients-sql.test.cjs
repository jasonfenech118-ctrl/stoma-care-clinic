// sql/restore-deleted-patients.sql in a throwaway database (PGlite), with the real table definitions:
// a patient deleted as the app deletes them comes back with everything. Synthetic data only.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const file=f=>fs.readFileSync(path.join(__dirname,'../../sql/'+f+'.sql'),'utf8');
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000000';
const PAT=id(1),OTHER=id(2),JASON='dd084e24-e851-4243-883d-f6404299585c',NURSE=id(91);
const TABLES=['patients','appointments','clinical_records','encounters','encounter_notes','patient_communications','communication_episode_choices','patient_emails','patient_images','patient_history_entries','patient_discharge_letters','connect_patient_files','connect_episodes'];
let db;
async function as(uid,email,run){
  await db.query("select set_config('test.uid',$1,false),set_config('test.email',$2,false)",[uid,email]);
  await db.exec('set role authenticated');try{return await run();}finally{await db.exec('reset role');}
}
const nurse=run=>as(NURSE,'nurse.one@example.test',run),jason=run=>as(JASON,'owner@example.test',run);
const all=async t=>(await db.query(`select to_jsonb(t) r from public.${t} t where ${t==='patients'?'id':'patient_id'}::text=$1 order by to_jsonb(t)::text`,[PAT])).rows.map(x=>x.r);
const snapshot=async()=>{const o={};for(const t of TABLES)o[t]=await all(t);return o;};
const line=async(table='patients')=>(await db.query("select audit_id from clinic_private.audit_recovery where table_name=$1 and operation='DELETE' order by sequence desc limit 1",[table])).rows[0].audit_id;
const preview=async a=>(await db.query('select public.audit_restore_preview($1) p',[a])).rows[0].p;
const apply=async(a,keys=[])=>(await db.query('select public.audit_restore_apply($1,$2,$3) p',[a,keys,'Deleted by mistake'])).rows[0].p;
const big='x'.repeat(190000);
async function fill({letters=1}={}){
  await nurse(async()=>{
    await db.query("insert into patients(id,first_name,surname) values($1,'Test','Person'),($2,'Other','Person')",[PAT,OTHER]);
    await db.query('insert into clinical_records(id,patient_id,detail) values($1,$2,$3)',[id(11),PAT,'Ward SW4, Bed 3']);
    await db.query('insert into appointments(id,patient_id,notes) values($1,$2,$3),($4,$2,$5),($6,$7,$3)',[id(21),PAT,'One',id(22),'Two',id(23),OTHER]);
    await db.query('insert into encounters(id,patient_id,assessment,nursing_report) values($1,$2,$3,$4)',[id(31),PAT,'{"current_version":1}','Reviewed']);
    await db.query("insert into encounter_notes(id,patient_id,episode_id,kind,note_date,category,body) values($1,$2,$3,'addendum',(clock_timestamp() at time zone 'Europe/Malta')::date,'Phone call','Said so')",[id(41),PAT,id(11)]);
    await db.query('select save_patient_communication($1,$2,0,$3,$4)',[PAT,id(51),'community',JSON.stringify({communication_date:'2026-10-09',method:'Email',direction:'Incoming',contact_name:'Test Nurse',service:'Comcare',subject:'Leak',notes:'n',status:'Recorded'})]);
    await db.query('insert into communication_episode_choices(communication_id,patient_id) values($1,$2)',[id(51),PAT]);
    await db.query('insert into patient_emails(id,patient_id,communication_id,subject,original) values($1,$2,$3,$4,$5)',[id(61),PAT,id(51),'Leak',big+'€'.repeat(9000)]);
    await db.query('insert into patient_email_senders(email,patient_id) values($1,$2),($1,$3)',['sender@example.test',PAT,OTHER]);
    await db.query("insert into unfiled_emails(id,message_id,status,filed_patient_id) values($1,'m1','filed',$2)",[id(71),PAT]);
    await db.query("insert into patient_images(id,patient_id,storage_path,caption) values($1,$2,'p/1.jpg','Stoma')",[id(81),PAT]);
    await db.query("insert into patient_history_entries(patient_id,category,title,result) select $1,'lab','Test '||n,'1' from generate_series(1,250) n",[PAT]);
    for(let i=0;i<letters;i++)await db.query('insert into patient_discharge_letters(id,patient_id,filename,letter_html) values($1,$2,$3,$4)',[id(100+i),PAT,'letter.html',big+big]);
  });
  await jason(async()=>{
    await db.query("insert into connect_patient_files(patient_id,record) values($1,'{\"a\":1}')",[PAT]);
    await db.query("insert into connect_episodes(id,ref,patient_id,category,status,record) values($1,'COM-2026-000001',$2,'leak','submitted','{\"photo\":\"data\"}')",[id(95),PAT]);
  });
}
const remove=()=>nurse(async()=>{await db.query('delete from appointments where patient_id=$1',[PAT]);await db.query('delete from patients where id=$1',[PAT]);});
test.before(async()=>{
  db=new PGlite();
  await db.exec(`create schema auth;create schema private;create schema storage;create role anon;create role authenticated;grant usage on schema public,auth,private to anon,authenticated;
    alter default privileges in schema public grant all on tables to anon,authenticated;
    create table auth.users(id uuid primary key,email text);
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);create table storage.objects(id uuid,bucket_id text);
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('test.uid',true),'')::uuid$$;
    create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('email',current_setting('test.email',true),'is_anonymous',false)$$;
    create function private.is_clinic_member() returns boolean language sql stable as $$select auth.uid() is not null$$;
    create table public.patients(id uuid primary key,first_name text,surname text,id_card text,notes text);
    create table public.audit_log(id uuid primary key default gen_random_uuid(),at timestamptz default clock_timestamp(),actor text,actor_email text,action text,entity text,entity_id text,patient_id text,patient_name text,summary text,details jsonb);
    create table public.encounters(id uuid primary key,patient_id text,episode_id text,encounter_date date,created_at timestamptz default now(),assessment jsonb,nursing_report text);
    create table public.appointments(id uuid primary key,patient_id uuid references patients(id) on delete cascade,notes text);
    create table public.clinical_records(id uuid primary key,patient_id uuid references patients(id) on delete cascade,kind text default 'episode',record_date date default '2026-01-01',is_current boolean default true,discharge_date date,detail text);
    create policy clinic on public.audit_log to authenticated using(private.is_clinic_member()) with check(private.is_clinic_member());`);
  for(const f of ['add-patient-communications','add-audit-restore','audit-record-all-nurses','add-encounter-notes','add-patient-history','add-communication-episode-choice','add-patient-images','add-patient-emails','add-email-linking','connect-live','add-patient-discharge-letter-archive','allow-discharge-letter-delete','discharge-letters-edit-own-only','restrict-audits-to-jason'])
    try{await db.exec(file(f));}catch(e){throw new Error(f+': '+e.message);}
});
test.beforeEach(async()=>{await db.exec('truncate audit_log,patients,encounters,unfiled_emails cascade');});
test.after(()=>db.close());

test('before this file: a patient with emails cannot be restored; after it, the rest can be, when asked for',async()=>{
  await fill();await remove();const old=await line();
  await jason(()=>assert.rejects(apply(old),/related recovery entry is missing/));
  await db.exec(file('restore-deleted-patients'));await db.exec(file('restore-deleted-patients'));   // twice: safe to run again
  await jason(async()=>{
    const p=await preview(old);
    assert.deepEqual(p.missing,{patient_history_entries:250,communication_episode_choices:1,patient_emails:1,patient_images:1,patient_discharge_letters:1,connect_patient_files:1,connect_episodes:1,unfiled_emails:1},'says plainly what was not kept');
    await assert.rejects(apply(old),/related recovery entry is missing/,'never silently incomplete');
    await apply(old,['restore-without-missing']);
  });
  assert.equal((await all('patients')).length,1);assert.equal((await all('appointments')).length,2,'with the appointments deleted just before');
  assert.equal((await all('patient_emails')).length,0);
});
test('a deleted patient comes back complete, each record as it was and signed by who wrote it',async()=>{
  await fill();const before=await snapshot();
  assert.equal((await db.query("select count(*)::int n from audit_log where details->>'source_table' in ('patient_emails','patient_history_entries','patient_discharge_letters')")).rows[0].n,0,'adding writes nothing extra');
  await remove();for(const t of TABLES)if(t!=='encounters')assert.equal((await all(t)).length,0,t+' went with the patient');
  const shown=(await db.query("select details->>'source_table' t from audit_log where action<>'create' and details->>'companion' is null")).rows.map(r=>r.t);
  assert.ok(!shown.includes('patient_history_entries')&&!shown.includes('unfiled_emails')&&shown.includes('patients'),'the Audit Trail shows the patient, not 250 lines');
  const a=await line();
  await jason(async()=>{const p=await preview(a);assert.deepEqual(p.missing,{});assert.ok(p.records.every(r=>r.available),'nothing is left out');
    const t0=Date.now();await apply(a);assert.ok(Date.now()-t0<8000,'quick enough: '+(Date.now()-t0));});
  const after=await snapshot();
  for(const t of TABLES)if(t!=='patient_communications')assert.deepEqual(after[t],before[t],t);
  assert.equal(after.patient_communications.length,1);assert.equal(after.patient_communications[0].created_by_email,'nurse.one@example.test');
  assert.equal((await db.query('select filed_patient_id from unfiled_emails')).rows[0].filed_patient_id,PAT,'the inbox email points to the patient again');
  assert.equal((await db.query('select count(*)::int n from appointments where patient_id=$1',[OTHER])).rows[0].n,1,'the other patient is untouched');
});
test('a fistula patient, deleted in four steps, comes back with encounters and admissions',async()=>{
  await fill();const before=await snapshot();
  await nurse(async()=>{for(const t of ['encounters','appointments','clinical_records'])await db.query(`delete from ${t} where patient_id::text=$1`,[PAT]);await db.query('delete from patients where id=$1',[PAT]);});
  const a=await line();await jason(()=>apply(a));const after=await snapshot();
  for(const t of ['patients','encounters','appointments','clinical_records','encounter_notes'])assert.deepEqual(after[t],before[t],t);
});
test('an appointment deleted earlier on purpose, or by someone else, stays deleted',async()=>{
  await fill();
  await nurse(()=>db.query('delete from appointments where id=$1',[id(21)]));await db.query("update audit_log set at=at-interval '10 minutes'");
  await remove();const a=await line();await jason(()=>apply(a));
  assert.deepEqual((await all('appointments')).map(x=>x.id),[id(22)]);
});
test('one deleted email comes back on its own; another nurse cannot restore, or sign a letter for a colleague',async()=>{
  await fill();await nurse(()=>db.query('delete from patient_emails where id=$1',[id(61)]));
  assert.equal((await db.query("select details->>'companion' c from audit_log where details->>'source_table'='patient_emails'")).rows[0].c,null,'it has its own line');
  const a=await line('patient_emails');await nurse(()=>assert.rejects(apply(a),/unavailable/));await jason(()=>apply(a));assert.equal((await all('patient_emails')).length,1);
  await jason(()=>assert.rejects(db.query("insert into patient_discharge_letters(patient_id,created_by,filename,letter_html) values($1,$2,'x','x')",[PAT,NURSE]),/row-level security/));
});
