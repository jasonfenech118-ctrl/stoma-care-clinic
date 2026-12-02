-- ROLLBACK for sql/research-platform.sql. Removes the research platform and
-- everything in it (studies, candidates, decisions, grounded theory, audit).
-- Clinical tables are not touched. Export anything that must be kept first.
-- DO NOT RUN without Jason's approval.
begin;
drop function if exists public.research_my_memberships();
drop function if exists public.research_submit_candidates(uuid, text, jsonb);
drop function if exists public.research_review_queue(uuid, text, int);
drop function if exists public.research_record_review(uuid, uuid, text, text, date, text, text);
drop function if exists public.research_observation_history(uuid, uuid);
drop function if exists public.research_propose_relationship(uuid, uuid, uuid, text, text);
drop function if exists public.research_review_relationship(uuid, uuid, text, text);
drop function if exists public.research_gt_save(uuid, text, jsonb);
drop function if exists public.research_gt_snapshot(uuid);
drop function if exists public.research_export_counts(uuid, int);
drop function if exists public.research_audit_log(uuid, int);
drop function if exists public.research_set_member(uuid, uuid, text, boolean);
drop function if exists public.research_progress(uuid);
drop function if exists public.research_relationships(uuid, text);
drop function if exists public.research_analysis_dataset(uuid);
drop function if exists public.research_members(uuid);
drop schema if exists stoma_research_bi cascade;
drop schema if exists stoma_research cascade;
do $$ begin if exists(select 1 from pg_roles where rolname = 'stoma_research_bi_reader') then execute 'drop role stoma_research_bi_reader'; end if; end $$;
commit;
