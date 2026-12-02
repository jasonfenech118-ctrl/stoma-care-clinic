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

\ir ../docs/research/review-transaction-draft.sql
insert into auth.users values ('00000000-0000-4000-8000-000000000003'),('00000000-0000-4000-8000-000000000004');
insert into stoma_research.study_member values ('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000003','reviewer',true),('00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','analyst',true);
do $$
declare oid uuid; sid uuid:='00000000-0000-4000-8000-000000000001'; reviewer uuid:='00000000-0000-4000-8000-000000000003'; analyst uuid:='00000000-0000-4000-8000-000000000004';
begin
 select id into oid from stoma_research.observation where candidate_key='demo-key';
 if has_function_privilege('authenticated','stoma_research.record_review(uuid,uuid,uuid,text,text,date,text,text)','EXECUTE') then raise exception 'Client can invoke review'; end if;
 if has_table_privilege('research_review_backend','stoma_research.audit_event','UPDATE,DELETE,TRUNCATE') then raise exception 'Backend can mutate audit'; end if;
 begin
 perform stoma_research.record_review(analyst,sid,oid,'verified','crp',null,null,'Synthetic');
 raise exception 'Analyst accepted';
 exception when insufficient_privilege then null; end;
 perform stoma_research.record_review(reviewer,sid,oid,'verified','crp',null,null,'Synthetic');
 perform stoma_research.record_review(reviewer,sid,oid,'uncertain',null,null,null,'Synthetic revision');
 begin
 perform stoma_research.record_review(reviewer,sid,oid,'rejected',null,null,null,'');
 raise exception 'Empty rationale accepted';
 exception when check_violation then null; end;
 if (select count(*) from stoma_research.review_decision where observation_id=oid)<>2 or (select max(revision) from stoma_research.review_decision where observation_id=oid)<>2 or (select count(*) from stoma_research.audit_event where action='review')<>2 then raise exception 'Review history or audit mismatch'; end if;
end $$;
select 'Review transaction checks passed' as result;

\ir ../docs/research/export-draft.sql
do $$
declare sid uuid:='00000000-0000-4000-8000-000000000001'; reviewer uuid:='00000000-0000-4000-8000-000000000003'; analyst uuid:='00000000-0000-4000-8000-000000000004'; sub uuid; obs uuid;
begin
 if has_function_privilege('authenticated','stoma_research.export_counts(uuid,uuid)','EXECUTE') then raise exception 'Client export allowed'; end if;
 begin
 perform * from stoma_research.export_counts(reviewer,sid);
 raise exception 'Reviewer export allowed';
 exception when insufficient_privilege then null; end;
 for i in 1..5 loop
 insert into stoma_research.subject(study_id) values(sid) returning id into sub;
 insert into stoma_research.observation(study_id,subject_id,kind,code) values(sid,sub,'complication','hernia') returning id into obs;
 perform stoma_research.record_review(reviewer,sid,obs,'verified','hernia',null,null,'Synthetic');
 if i=4 and exists(select 1 from stoma_research.export_counts(analyst,sid)) then raise exception 'Small cell disclosed'; end if;
 end loop;
 if not exists(select 1 from stoma_research.export_counts(analyst,sid) x where x.code='hernia' and x.subject_count=5) then raise exception 'Expected aggregate missing'; end if;
 perform stoma_research.record_review(reviewer,sid,obs,'uncertain',null,null,null,'Synthetic revision');
 if exists(select 1 from stoma_research.export_counts(analyst,sid)) then raise exception 'Superseded verification exported'; end if;
 if (select count(*) from stoma_research.audit_event where action='export')<>3 then raise exception 'Export audit mismatch'; end if;
end $$;
select 'Aggregate export checks passed' as result;
