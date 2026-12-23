// sql/check-anon-access.sql in a throwaway database: it names what somebody not signed in can really reach, and changes nothing.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
const sql=fs.readFileSync(path.join(__dirname,'../../sql/check-anon-access.sql'),'utf8');
test('lists open tables only, with what can be done there',async()=>{
  assert.doesNotMatch(sql.replace(/--.*/g,'').replace(/'[^']*'/g,''),/\b(insert|update|delete|alter|create|drop|grant|revoke)\b/i);
  const db=new PGlite();
  await db.exec(`create role anon;create role authenticated;create schema auth;create function auth.uid() returns uuid language sql stable as $$select null::uuid$$;
    create table no_rls(a int);create table read_open(a int);create table for_public(a int);create table signed_in(a int);create table no_policy(a int);create table no_grant(a int);create table own_rows(a uuid);
    grant all on no_rls,read_open,for_public,signed_in,no_policy,own_rows to anon;
    alter table read_open enable row level security;create policy p on read_open for select to anon,authenticated using(true);create policy w on read_open for insert to authenticated with check(true);
    alter table for_public enable row level security;create policy p on for_public for all using(true) with check(true);
    alter table signed_in enable row level security;create policy p on signed_in for all to authenticated using(true);
    alter table no_policy enable row level security;alter table no_grant enable row level security;create policy p on no_grant using(true);
    alter table own_rows enable row level security;create policy p on own_rows using(auth.uid()=a);`);
  const rows=(await db.query(sql)).rows.map(r=>[r.table_name,r.without_signing_in]);
  assert.deepEqual(rows,[['for_public','add, change, delete, read'],['no_rls','add, change, delete, read'],['read_open','read']]);
  await db.close();
});
