-- Staging only. Actor must come from authenticated trusted backend, never request body.
begin;
create role research_review_backend nologin;
create function stoma_research.record_review(p_actor uuid,p_study uuid,p_observation uuid,p_decision text,p_code text,p_date date,p_stoma text,p_reason text)
returns uuid language plpgsql security definer set search_path=pg_catalog as $$
declare o stoma_research.observation%rowtype; rid uuid; rev integer;
begin
 perform 1 from stoma_research.study_member where study_id=p_study and user_id=p_actor and active and role in ('reviewer','administrator') for share;
 if not found then raise exception 'Review access denied' using errcode='42501'; end if;
 select * into o from stoma_research.observation where study_id=p_study and id=p_observation for update;
 if not found then raise exception 'Review access denied' using errcode='42501'; end if;
 if p_decision is null or p_decision not in ('verified','rejected','uncertain') then raise exception 'Invalid decision'; end if;
 if p_decision='verified' and (coalesce(trim(p_code),'')='' or right(p_code,8)='_mention') then raise exception 'Confirmed clinical code required'; end if;
 select coalesce(max(revision),0)+1 into rev from stoma_research.review_decision where observation_id=o.id;
 insert into stoma_research.review_decision(study_id,subject_id,observation_id,revision,decision,corrected_code,corrected_event_date,corrected_stoma_uid,rationale,reviewer_id)
 values(p_study,o.subject_id,o.id,rev,p_decision,p_code,p_date,p_stoma,p_reason,p_actor) returning id into rid;
 insert into stoma_research.audit_event(study_id,actor_id,action,object_id) values(p_study,p_actor,'review',rid);
 return rid;
end $$;
revoke all on function stoma_research.record_review(uuid,uuid,uuid,text,text,date,text,text) from public,anon,authenticated;
grant usage on schema stoma_research to research_review_backend;
grant execute on function stoma_research.record_review(uuid,uuid,uuid,text,text,date,text,text) to research_review_backend;
commit;
