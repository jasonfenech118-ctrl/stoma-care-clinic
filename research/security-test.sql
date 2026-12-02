\set ON_ERROR_STOP on
-- Run only against disposable PostgreSQL with synthetic roles.
create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
\ir ../docs/research/schema-draft.sql
\ir ../docs/research/storage-review-draft.sql
do $$
declare t record;
begin
 for t in select c.oid,c.relname,c.relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='stoma_research' and c.relkind='r' loop
  if not t.relrowsecurity then raise exception 'RLS missing: %',t.relname; end if;
  if has_table_privilege('anon',t.oid,'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated',t.oid,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Unexpected client privilege: %',t.relname; end if;
 end loop;
 if has_schema_privilege('anon','stoma_research','USAGE') or has_schema_privilege('authenticated','stoma_research','USAGE') then raise exception 'Unexpected schema access'; end if;
end $$;
insert into stoma_research.study(id,title,approval_ref) values ('00000000-0000-4000-8000-000000000001','Synthetic','DEMO');
insert into stoma_research.subject(study_id,id) values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002');
insert into stoma_research.observation(study_id,subject_id,kind,code,candidate_key) values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','laboratory','crp','demo-key');
do $$ begin
 begin
 insert into stoma_research.observation(study_id,subject_id,kind,code,candidate_key) values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','laboratory','crp','demo-key');
 raise exception 'Duplicate accepted';
 exception when unique_violation then null; end;
end $$;
select 'Initial schema security checks passed' as result;
