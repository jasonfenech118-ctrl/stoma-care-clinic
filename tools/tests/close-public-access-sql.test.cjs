// sql/close-public-access.sql in a throwaway database with made-up rows: nobody who is not signed in can reach a
// table afterwards, signed-in nurses keep exactly what they had, and no script of this project opens a table to the public again.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const root=path.join(__dirname,'../..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
const fix=read('sql/close-public-access.sql'),check=read('sql/check-anon-access.sql'),nurses=read('sql/fix-nurse-access-all-tables.sql');
const TABLES=[...nurses.match(/tables text\[\] := array\[([\s\S]*?)\];/)[1].replace(/--.*/g,'').matchAll(/'([a-z_]+)'/g)].map(m=>m[1]);

/* Supabase's own roles and defaults, 25 clinic tables, and a rule on each that lets everybody in. */
async function live(){
  const db=new PGlite();
  await db.exec(`create role anon nologin;create role authenticated nologin;create role service_role nologin bypassrls;
    create schema auth;create table auth.users(id uuid,email text);insert into auth.users values(gen_random_uuid(),'nurse.one@example.test'),(gen_random_uuid(),'nurse.two@example.test');
    create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.uid',true),'')::uuid$$;
    create schema storage;create table storage.buckets(id text,name text,public boolean);create table storage.objects(id uuid,bucket_id text);
    insert into storage.buckets values('patient-images','patient-images',false),('patient-emails','patient-emails',false);
    alter table storage.objects enable row level security;create policy patient_images_read on storage.objects for select to authenticated using(bucket_id='patient-images' and auth.uid() is not null);
    grant usage on schema public,auth,storage to anon,authenticated,service_role;
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;`);
  for(const t of TABLES)await db.exec(`create table public.${t}(id serial primary key,note text);insert into public.${t}(note) values('made up');
    alter table public.${t} enable row level security;create policy ${t}_all_access on public.${t} for all to anon,authenticated using(true) with check(true);`);
  return db;
}
const as=async(db,role,sql)=>{await db.exec(`set role ${role};select set_config('request.uid','${role==='authenticated'?'00000000-0000-4000-8000-000000000001':''}',false)`);
  try{return (await db.query(sql)).rows;}catch(e){return 'refused: '+e.message;}finally{await db.exec('reset role');}};
const open=async db=>(await db.query(check)).rows;
const results=r=>Object.fromEntries(r[r.length-1].rows.map(x=>[x.check,x.result]));

test('the 25 tables are closed to people who are not signed in; nurses keep reading, adding, changing and deleting',async()=>{
  assert.equal(TABLES.length,25);
  const db=await live();
  const before=await open(db);
  assert.equal(before.length,25);assert.ok(before.every(r=>r.without_signing_in==='add, change, delete, read'));
  assert.equal((await as(db,'anon','select note from patients')).length,1,'before: anybody could read');
  const said=results(await db.exec(fix));
  assert.deepEqual(said,{'Tables open without signing in':'None','Tables signed-in nurses can open':'25','Server functions open without signing in':'None','File folders open without signing in':'None','Accounts that can sign in':'2'});
  assert.deepEqual(await open(db),[]);
  for(const t of TABLES){
    for(const q of [`select * from ${t}`,`insert into ${t}(note) values('x')`,`update ${t} set note='x'`,`delete from ${t}`])
      assert.match(String(await as(db,'anon',q)),/^refused: permission denied/,'not signed in: '+q);
    assert.equal((await as(db,'authenticated',`insert into ${t}(note) values('added by a nurse') returning note`))[0].note,'added by a nurse',t);
    assert.equal((await as(db,'authenticated',`update ${t} set note='changed' where note='added by a nurse' returning note`)).length,1,t);
    assert.equal((await as(db,'authenticated',`delete from ${t} where note='changed' returning note`)).length,1,t);
    assert.deepEqual((await as(db,'authenticated',`select note from ${t}`)).map(r=>r.note),['made up'],t+': nothing in it was touched');
  }
  // A second run changes nothing, and says the same.
  assert.deepEqual(results(await db.exec(fix)),said);
  await db.close();
});

test('a table opened to “everyone”, and a table made later, are closed as well; nurses keep both',async()=>{
  const db=await live();
  await db.exec(`create table public.older(id int,note text);revoke all on public.older from anon,authenticated;grant select,insert on public.older to public;insert into public.older values(1,'made up');
    create view public.older_list as select note from public.older;`);
  const said=results(await db.exec(fix));
  assert.equal(said['Tables open without signing in'],'None');
  assert.match(String(await as(db,'anon','select * from older')),/^refused/);assert.match(String(await as(db,'anon','select * from older_list')),/^refused/);
  assert.equal((await as(db,'authenticated','select * from older')).length,1);assert.equal((await as(db,'authenticated','insert into older values(2,null) returning id')).length,1);
  assert.match(String(await as(db,'authenticated','delete from older')),/^refused/,'and gain nothing they did not have');
  await db.exec(`create table public.made_later(id int);insert into public.made_later values(1);`);
  assert.match(String(await as(db,'anon','select * from made_later')),/^refused/);
  assert.equal((await as(db,'authenticated','select * from made_later')).length,1);
  await db.close();
});

test('server functions close as well, and nurses keep them; a public folder, or a folder rule for everyone, is named',async()=>{
  const db=await live();
  await db.exec(`create function public.reads_all() returns int language sql security definer as $$select count(*)::int from patients$$;
    create function public.runs_as_caller() returns int language sql as $$select count(*)::int from patients$$;
    insert into storage.buckets values('leaflets','leaflets',true);create policy anyone_may_look on storage.objects for select using(true);create policy signed_in_only on storage.objects for select using(auth.uid() is not null);`);
  await db.exec(`create function public.for_the_system() returns int language sql security definer as $$select 1$$;revoke all on function public.for_the_system() from public;grant execute on function public.for_the_system() to anon;
    create function public.on_change() returns trigger language plpgsql security definer as $$begin new.note:='stamped';return new;end$$;create trigger stamp before insert on public.firms for each row execute function public.on_change();`);
  assert.equal((await as(db,'anon','select reads_all()'))[0].reads_all,1,'before: anybody could ask');
  const said=results(await db.exec(fix));
  assert.equal(said['Server functions open without signing in'],'None');
  for(const f of ['reads_all','for_the_system'])assert.match(String(await as(db,'anon',`select ${f}()`)),/^refused: permission denied for function/);
  assert.equal((await as(db,'authenticated','select reads_all()'))[0].reads_all,1);assert.match(String(await as(db,'authenticated','select for_the_system()')),/^refused/,'not given to nurses either, as before');
  assert.equal((await as(db,'authenticated',`insert into firms(note) values('x') returning note`))[0].note,'stamped','triggers still work');
  assert.equal(said['File folders open without signing in'],'leaflets, rule anyone_may_look');
  await db.close();
});

test('run by an account that does not own everything, as in Supabase: the rest closes, and what is left is named',async()=>{
  const db=await live();
  await db.exec(`create role clinic nologin;grant all on schema public to clinic;grant usage on schema auth,storage to clinic;grant select on all tables in schema auth,storage to clinic;grant anon,authenticated,service_role to clinic;
    create table public.not_ours(id int);${TABLES.map(t=>`alter table public.${t} owner to clinic;`).join('')}
    alter policy patients_all_access on public.patients to anon,authenticated,service_role;`);
  await db.exec('set role clinic');let said;try{said=results(await db.exec(fix));}finally{await db.exec('reset role');}
  assert.equal(said['Tables open without signing in'],'not_ours');
  assert.deepEqual((await open(db)).map(r=>r.table_name),['not_ours']);
  assert.match(String(await as(db,'anon','select * from patients')),/^refused/);assert.equal((await as(db,'authenticated','select * from patients')).length,1);
  assert.deepEqual((await db.query(`select distinct roles::text from pg_policies where schemaname='public' order by 1`)).rows.map(r=>r.roles),['{authenticated,service_role}','{authenticated}'],'only the public part of a rule goes');
  await db.close();
});

test('it stops, and changes nothing, rather than take anything from signed-in nurses',async()=>{
  const db=await live();
  // Made-up fault: taking a table from "everyone" also takes it from nurses.
  const faulty=fix.replace("execute format('grant %s on %s to authenticated, service_role',x.everyone,x.name);",'');assert.notEqual(faulty,fix);
  await db.exec('create table public.older(id int);revoke all on public.older from anon,authenticated;grant select on public.older to public;');
  await assert.rejects(db.exec(faulty),/Stopped and nothing was changed/);await db.exec('rollback').catch(()=>{});
  assert.equal((await open(db)).length,26,'exactly as it was');assert.deepEqual(await as(db,'authenticated','select * from older'),[]);
  await db.close();
});

test('no script of this project gives people who are not signed in a table, or a server function with more rights than theirs',()=>{
  const files=['sql','supabase/migrations'].flatMap(d=>fs.readdirSync(path.join(root,d)).filter(f=>f.endsWith('.sql')).map(f=>d+'/'+f)),bad=[];
  for(const f of files){
    const s=read(f).replace(/--.*/g,'');
    for(const m of s.matchAll(/\b(grant\b[^;]*?\bto\b[^;]*?|(?:create|alter)\s+policy\b[^;]*?\bto\b[^;]*?)(?=;|'\s*,|\$\w*\$)/gi))
      if(/\bto\s+(?:[\w"]+\s*,\s*)*"?(?:anon|public)"?\b(?!\s*\.)/i.test(m[1]))bad.push(f+': '+m[1].replace(/\s+/g,' ').slice(0,110));
  }
  for(const f of files){
    const s=read(f).replace(/--.*/g,'');
    for(const m of s.matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?(\w+)\s*\([\s\S]*?\)\s*returns\s+(\w+)([\s\S]*?)\$\w*\$/gi))
      if(/security\s+definer/i.test(m[3])&&!/^trigger$/i.test(m[2])&&!new RegExp('revoke\\s[^;]*\\bfunction\\s[^;]*\\b'+m[1]+'\\s*\\([^;]*\\bfrom\\b[^;]*\\banon\\b','i').test(s))bad.push(f+': function '+m[1]);
  }
  assert.deepEqual(bad,[]);
});
