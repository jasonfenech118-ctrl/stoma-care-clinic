-- Staging only. Trusted backend must authenticate actor and obtain export approval.
begin;
create role research_export_backend nologin;
create function stoma_research.export_counts(p_actor uuid,p_study uuid)
returns table(kind text,code text,subject_count bigint)
language plpgsql security definer set search_path=pg_catalog as $$
begin
 perform 1 from stoma_research.study_member m where m.study_id=p_study and m.user_id=p_actor and m.active and m.role in ('analyst','administrator') for share;
 if not found then raise exception 'Export access denied' using errcode='42501'; end if;
 insert into stoma_research.audit_event(study_id,actor_id,action) values(p_study,p_actor,'export');
 return query
 select o.kind,d.corrected_code,count(distinct o.subject_id)
 from stoma_research.observation o
 join lateral (select r.decision,r.corrected_code from stoma_research.review_decision r where r.observation_id=o.id order by r.revision desc limit 1) d on true
 where o.study_id=p_study and d.decision='verified' and d.corrected_code is not null
 group by o.kind,d.corrected_code having count(distinct o.subject_id)>=5;
end $$;
revoke all on function stoma_research.export_counts(uuid,uuid) from public,anon,authenticated;
grant usage on schema stoma_research to research_export_backend;
grant execute on function stoma_research.export_counts(uuid,uuid) to research_export_backend;
commit;
-- Threshold is provisional; repeated releases and differencing require governance.
