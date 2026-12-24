// sql/staff-access.sql in a throwaway database with made-up people: what a ticked page opens, what stays closed, who may
// change the ticks, and how a staff member is added. Nurses from before keep everything, also after a second run.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite'),{pgcrypto}=require('@electric-sql/pglite/contrib/pgcrypto');
const root=path.join(__dirname,'../..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const block=read('sql/staff-access.sql');
const JASON='dd084e24-e851-4243-883d-f6404299585c',OLD='00000000-0000-4000-8000-000000000001',UNDATED='00000000-0000-4000-8000-000000000002',SELF='00000000-0000-4000-8000-000000000003';
const PATIENT=['patients','appointments','clinical_records','encounters','encounter_notes','clinic_encounter_drafts','patient_communications','communication_episode_choices','patient_discharge_letters',
  'patient_emails','patient_email_senders','unfiled_emails','patient_history_entries','patient_images','siting_sessions','siting_images','operations_no_stoma','handover_snapshots','handover_temporary_patients'];
const OTHER=['daily_attendance','clinic_orders','clinic_pending_tasks','clinic_dated_reminders','surgical_rotation_current','roster','leave_records','bank_staff','bank_staff_assignments'];
const OPEN=['staff','localities','firms','public_holidays','clinic_app_access'];

/* Supabase's roles and accounts, and the clinic's tables with the rules they have now: any signed-in nurse. */
async function live({crypto=true}={}){
  const db=await PGlite.create({extensions:{pgcrypto}});
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
    create schema auth;create schema storage;create schema extensions;${crypto?'create extension pgcrypto with schema extensions;':''}
    create table auth.users(instance_id uuid,id uuid primary key,aud text,role text,email text,encrypted_password text,email_confirmed_at timestamptz,confirmation_token text,recovery_token text,email_change_token_new text,
      email_change text,raw_app_meta_data jsonb,raw_user_meta_data jsonb,created_at timestamptz,updated_at timestamptz,last_sign_in_at timestamptz,deleted_at timestamptz);
    create table auth.identities(id uuid primary key default gen_random_uuid(),provider_id text,user_id uuid references auth.users(id) on delete cascade,identity_data jsonb,provider text,created_at timestamptz,updated_at timestamptz);
    create function auth.uid() returns uuid language sql stable as $$select coalesce(nullif(current_setting('request.uid',true),''),nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid$$;
    insert into auth.users(id,email,raw_app_meta_data,raw_user_meta_data,created_at) values('${JASON}','owner@example.test','{}','{"full_name":"Owner Made-Up"}','2026-01-05'),('${OLD}','old.nurse@example.test','{"provider":"email"}','{}','2026-03-01'),
      ('${UNDATED}','undated@example.test',null,null,null),('${SELF}','self.made@example.test','{}','{}','2026-12-30');
    create table storage.buckets(id text,name text,public boolean);create table storage.objects(id serial primary key,bucket_id text);insert into storage.objects(bucket_id) values('patient-images'),('patient-emails'),('leaflets');
    alter table storage.objects enable row level security;create policy files on storage.objects for all to authenticated using(true) with check(true);
    create table public.audit_log(at timestamptz default now(),actor text,actor_email text,action text,entity text,entity_id text,patient_name text,summary text);
    grant usage on schema public,auth,storage to anon,authenticated;grant all on storage.objects,storage.objects_id_seq to authenticated;`);
  for(const t of [...PATIENT,...OTHER,...OPEN])await db.exec(`create table public.${t}(id serial primary key,note text,day date);insert into public.${t}(note,day) values('made up','2026-12-20');
    alter table public.${t} enable row level security;create policy ${t}_rw on public.${t} for all to authenticated using(true) with check(true);grant all on public.${t},public.${t}_id_seq to authenticated;`);
  return db;
}
const as=async(db,uid,sql,args)=>{await db.exec(`set role ${uid?'authenticated':'anon'};select set_config('request.uid','${uid||''}',false)`);
  try{return (await db.query(sql,args)).rows;}catch(e){return 'refused: '+e.message;}finally{await db.exec("reset role;select set_config('request.uid','',false)");}};
const results=r=>Object.fromEntries(r[r.length-1].rows.map(x=>[x.check,x.result]));
// What this person can do with a table: r(ead), a(dd), c(hange), d(elete).
async function can(db,uid,t){
  let s='';
  const n=q=>Array.isArray(q)&&q.length>0;
  if(n(await as(db,uid,`select id from ${t}`)))s+='r';
  if(n(await as(db,uid,`insert into ${t}(${t==='storage.objects'?'bucket_id':'note'}) values('patient-images') returning id`)))s+='a';
  if(n(await as(db,uid,`update ${t} set ${t==='storage.objects'?"bucket_id='patient-images'":"note='x'"} returning id`)))s+='c';
  await db.exec('begin');const gone=await as(db,uid,`delete from ${t} returning id`);await db.exec('rollback');
  return s+(n(gone)?'d':'');
}
const save=(db,by,who,pages)=>as(db,by,'select public.staff_access_save($1,$2) as saved',[who,pages]);
const add=(db,by,...a)=>as(db,by,'select public.staff_access_add($1,$2,$3,$4) as id',a);
// The names the app knows, and the one it adds by itself.
const window={};new Function('window',read('assets/staff-access.js'))(window);
const SA=window.StaffAccess,LIMITED=SA.toSave(['appointments','handover','patients']);

test('nurses from before keep everything; the result says so, and a second run changes nothing',async()=>{
  const db=await live();
  const said=results(await db.exec(block));
  assert.deepEqual(said,{'Adding a staff member from the app':'Ready','Tables that follow the ticks':'28','Patient photos and emails follow the ticks':'Yes','Accounts that can sign in':'4','Dates saved with a cut-off year':'None'});
  assert.deepEqual((await db.query('select count(*)::int as n from auth.users')).rows[0].n,4,'the trial leaves nothing behind');
  assert.deepEqual((await db.query('select (select count(*) from audit_log)::int as lines,(select count(*) from auth.identities)::int as ids')).rows[0],{lines:0,ids:0});
  assert.deepEqual(results(await db.exec(block)),said);
  for(const who of [JASON,OLD,UNDATED])for(const t of [...PATIENT,...OTHER,...OPEN,'storage.objects'])assert.equal(await can(db,who,t),'racd',who+' '+t);
  await db.close();
});

test('Appointments, Handover and Registry: patients yes, the rest no, and no patient can be deleted',async()=>{
  const db=await live();await db.exec(block);
  assert.ok(LIMITED.includes('patient-records'),'the patients’ records come with the pages');
  assert.deepEqual((await save(db,JASON,OLD,LIMITED))[0].saved,[...LIMITED].sort());
  for(const t of [...PATIENT,'storage.objects'])assert.equal(await can(db,OLD,t),t==='patients'?'rac':'racd',t);
  for(const t of ['daily_attendance','clinic_orders','clinic_pending_tasks','clinic_dated_reminders'])assert.equal(await can(db,OLD,t),'',t);
  for(const t of ['roster','leave_records','bank_staff','bank_staff_assignments'])assert.equal(await can(db,OLD,t),'r',t);
  assert.equal(await can(db,OLD,'surgical_rotation_current'),'rad','the rotation is replaced with a change, which is closed');
  for(const t of OPEN)assert.equal(await can(db,OLD,t),'racd',t);
  await save(db,JASON,OLD,[...LIMITED,'delete-patient']);assert.equal(await can(db,OLD,'patients'),'racd');
  await db.close();
});

test('each tick opens its own tables; Everything opens all, nothing ticked opens none',async()=>{
  const db=await live();await db.exec(block);
  const opens=async pages=>{const said=(await save(db,JASON,OLD,pages))[0].saved,on=[];for(const t of ['patients','daily_attendance','clinic_orders','clinic_pending_tasks','clinic_dated_reminders'])if((await can(db,OLD,t)).includes('r'))on.push(t);
    for(const t of ['roster','bank_staff'])if((await can(db,OLD,t))==='racd')on.push(t);if((await can(db,OLD,'surgical_rotation_current')).includes('c'))on.push('rotation');return [said.length,on.join(' ')];};
  assert.deepEqual(await opens(['daily-attendance']),[1,'daily_attendance roster bank_staff']);
  assert.deepEqual(await opens(['attendance-records']),[1,'daily_attendance roster bank_staff']);
  for(const k of ['roster','overtime','cod'])assert.deepEqual(await opens([k]),[1,'roster bank_staff'],k);
  assert.deepEqual(await opens(['ordering']),[1,'clinic_orders']);
  assert.deepEqual(await opens(SA.toSave(['bell'])),[2,'patients clinic_pending_tasks clinic_dated_reminders']);
  assert.deepEqual(await opens(['surgical-rotation']),[1,'rotation']);
  assert.deepEqual(await opens(['library']),[1,'']);
  assert.deepEqual(await opens([]),[0,'']);
  assert.deepEqual(await opens(['roster','all']),[1,'patients daily_attendance clinic_orders clinic_pending_tasks clinic_dated_reminders roster bank_staff rotation']);
  await save(db,JASON,OLD,['roster']);
  assert.deepEqual((await as(db,OLD,'select bucket_id from storage.objects')).map(r=>r.bucket_id),['leaflets'],'patient photos and emails close with the records; other folders do not');
  assert.equal((await as(db,SELF,'select * from patients')).length,0,'an account made later opens nothing until it is ticked');
  await save(db,JASON,SELF,LIMITED);assert.ok((await as(db,SELF,'select * from patients')).length>0);
  await db.close();
});

test('only Jason can see the list, change ticks or add somebody, and Jason’s own account cannot be limited',async()=>{
  const db=await live();await db.exec(block);
  for(const who of [OLD,SELF,'']){
    for(const r of [await as(db,who,'select public.staff_access_list()'),await save(db,who,OLD,['all']),await add(db,who,'Another One','another@example.test','password-1',['all'])])assert.match(String(r),/^refused: (Only Jason|permission denied)/);
  }
  assert.match(String(await as(db,'','select public.clinic_may($1)',[['roster']])),/^refused: permission denied/);
  const list=(await as(db,JASON,'select public.staff_access_list() as l'))[0].l;
  assert.deepEqual([list.people.length,list.people.map(p=>p.email),list.people.every(p=>p.pages===null),list.rules],[4,['old.nurse@example.test','owner@example.test','self.made@example.test','undated@example.test'],true,37]);
  assert.match(await save(db,JASON,JASON,[]),/always opens everything/);
  assert.match(await save(db,JASON,'00000000-0000-4000-8000-00000000dead',['roster']),/not there any more/);
  for(const bad of [null,[null],["x'; drop"],['A b'],['patients',''],Array(101).fill('roster')])assert.match(await save(db,JASON,OLD,bad),/could not be read/,JSON.stringify(bad));
  assert.equal((await as(db,JASON,'select public.staff_access_list() as l'))[0].l.people.find(p=>p.id===OLD).pages,null,'nothing was changed');
  await save(db,JASON,OLD,['roster','cod','roster']);await save(db,JASON,OLD,[]);await save(db,JASON,OLD,['all']);
  assert.deepEqual((await db.query('select actor,actor_email,action,entity,entity_id,patient_name,summary from audit_log')).rows.map(r=>[r.actor,r.actor_email,r.action,r.entity,r.entity_id,r.patient_name,r.summary]),
    ['Can open: cod, roster','Can open nothing','Can open everything'].map(s=>['Jason Fenech','owner@example.test','update','staff-access',OLD,'old.nurse@example.test',s]));
  assert.equal((await db.query(`select raw_app_meta_data->>'provider' as p from auth.users where id='${OLD}'`)).rows[0].p,'email','the rest of the account stays');
  await db.close();
});

test('adding a staff member: an account that can sign in, with a first password to change, and only what is ticked',async()=>{
  const db=await live();await db.exec(block);
  const id=(await add(db,JASON,'  New   Nurse ',' New.Nurse@Example.test ','first-pass-1',LIMITED))[0].id;
  const u=(await db.query(`select *,encrypted_password=extensions.crypt('first-pass-1',encrypted_password) as opens,now()-created_at<interval '1 minute' as fresh from auth.users where id='${id}'`)).rows[0];
  assert.deepEqual([u.email,u.aud,u.role,u.instance_id,u.opens,u.fresh,!!u.email_confirmed_at],['new.nurse@example.test','authenticated','authenticated','00000000-0000-0000-0000-000000000000',true,true,true]);
  assert.match(u.encrypted_password,/^\$2a\$10\$/);assert.deepEqual([u.confirmation_token,u.recovery_token,u.email_change_token_new,u.email_change],['','','',''],'the sign-in server cannot read these when they are empty (null)');
  assert.deepEqual(u.raw_app_meta_data,{provider:'email',providers:['email'],clinic_2027:true,clinic_pages:[...LIMITED].sort()});assert.deepEqual(u.raw_user_meta_data,{full_name:'New Nurse',first_password:true});
  const i=(await db.query('select * from auth.identities')).rows;
  assert.deepEqual([i.length,i[0].provider,i[0].provider_id,i[0].user_id,i[0].identity_data.sub,i[0].identity_data.email],[1,'email',id,id,id,'new.nurse@example.test']);
  assert.equal(await can(db,id,'patients'),'rac');assert.equal(await can(db,id,'daily_attendance'),'');
  assert.deepEqual((await db.query('select action,patient_name from audit_log')).rows.map(r=>r.action+' '+r.patient_name),['create New Nurse','update New Nurse']);
  for(const [a,say] of [[['Other Nurse','NEW.nurse@example.test','password-1',[]],/already an account/],[['X','x@example.test','password-1',[]],/name and surname/],[['Xx Yy','xy@example','password-1',[]],/whole email/],[['Xx Yy','xy@example.test','short',[]],/at least 8/],
    [['Xx Yy','xy@example.test','p'.repeat(73),[]],/at least 8/],[['Xx Yy','xy@example.test','password-1',null],/could not be read/],[[null,null,null,null],/name and surname/]])assert.match(await add(db,JASON,...a),say);
  assert.equal((await db.query('select count(*)::int as n from auth.users')).rows[0].n,5,'a refused addition leaves no account behind');
  await db.close();
});

test('where an account cannot be made from the app, the result says why, and the ticks work all the same',async()=>{
  const db=await live({crypto:false});
  assert.match(results(await db.exec(block))['Adding a staff member from the app'],/^Not from the app: .*gen_salt/);
  await save(db,JASON,OLD,['roster']);assert.equal(await can(db,OLD,'patients'),'');assert.equal(await can(db,OLD,'roster'),'racd');
  await db.close();
});

test('missing or unprotected tables are skipped and named; cut-off years are counted and not changed',async()=>{
  const db=await live();
  await db.exec("drop table clinic_encounter_drafts;alter table clinic_orders disable row level security;update patients set day='0002-12-30';insert into encounters(day) values('0020-12-29'),('0020-12-28')");
  const said=results(await db.exec(block));
  assert.equal(said['Tables that follow the ticks'],'27 · not yet: clinic_orders');
  assert.equal(said['Dates saved with a cut-off year'],'encounters day: 2, patients day: 1');
  assert.equal((await db.query("select count(*)::int as n from patients where day='0002-12-30'")).rows[0].n,1);
  await db.close();
});

test('the two older functions follow the ticks, and stay as they are where they belong to somebody else',async()=>{
  const db=await live();
  await db.exec(`create schema private;create schema clinic_private;create function private.is_clinic_member() returns boolean language sql stable security definer as $$select auth.uid()='${JASON}'::uuid$$;
    grant usage on schema private,clinic_private to authenticated;grant execute on function private.is_clinic_member() to authenticated;
    create function public.patient_documentation_dates(p text[]) returns int language sql stable as $$select case when private.is_clinic_member() then 1 else 0 end$$;`);
  const dates=who=>as(db,who,"select patient_documentation_dates('{}') as n").then(r=>r[0].n);
  assert.deepEqual([await dates(JASON),await dates(OLD)],[1,0]);
  await db.exec(block);await save(db,JASON,SELF,['roster']);
  assert.deepEqual([await dates(JASON),await dates(OLD),await dates(SELF)],[1,1,0]);
  await db.close();
});

test('running the older “every nurse sees the data” script again keeps the ticks',async()=>{
  const db=await live();await db.exec(block);await save(db,JASON,OLD,['roster']);
  for(const f of ['sql/fix-nurse-access-all-tables.sql','sql/tighten-nurse-access-policies.sql','sql/close-public-access.sql'])await db.exec(read(f));
  assert.equal(await can(db,OLD,'patients'),'');assert.equal(await can(db,OLD,'daily_attendance'),'');assert.equal(await can(db,OLD,'roster'),'racd');assert.equal(await can(db,UNDATED,'patients'),'racd');
  await db.close();
});

test('the database and the app use the same page names and the same moment',()=>{
  const named=[...block.slice(block.indexOf('for x in'),block.indexOf('loop\n')).matchAll(/(?:'(?:all|update|delete)'(?: as act)?|\bt,a),'([a-z,-]+)'/g)].flatMap(m=>m[1].split(',')).filter(k=>!/^(insert|update|delete)$/.test(k));
  assert.ok(named.length>8);
  for(const k of named)assert.ok(k==='patient-records'||SA.KEYS.includes(k),k);
  for(const k of SA.KEYS)assert.match(k,/^[a-z0-9][a-z0-9-]{1,39}$/);
  assert.equal(Date.parse(block.match(/timestamptz '([^']+)'/)[1].replace(' ','T').replace('+00','Z')),+read('assets/staff-access.js').match(/SINCE=Date\.UTC\(([\d,]+)\)/)[1].split(',').reduce((d,v,i,a)=>i?d:Date.UTC(...a.map(Number)),0));
  assert.equal(SA.OWNER,JASON);
});
