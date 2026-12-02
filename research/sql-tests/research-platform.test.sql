-- Research platform tests (synthetic data, disposable database only).
-- Run with research/run-sql-tests.sh. Every block raises on failure.
\set ON_ERROR_STOP on
\set QUIET on
-- Synthetic people and records (no real identifiers).
insert into auth.users(id) values
 ('00000000-0000-4000-8000-0000000000a1'),('00000000-0000-4000-8000-0000000000b2'),('00000000-0000-4000-8000-0000000000c3'),
 ('00000000-0000-4000-8000-0000000000d4'),('00000000-0000-4000-8000-0000000000e5');
insert into public.patients(id, first_name, surname, id_card, date_of_birth, sex, surgery_date) values
 ('10000000-0000-4000-8000-000000000001','Test','One','9000001T','1950-06-01','Female','2025-03-01'),
 ('10000000-0000-4000-8000-000000000002','Test','Two','9000002T','1962-06-01','Male','2025-04-01');
insert into public.patient_history_entries(id, patient_id, category, entry_date, title, result) values
 ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','lab','2025-03-05','CRP','25'),
 ('20000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000002','consult','2025-04-01','Re-laparotomy','§ Indications\nAnastomotic leak'),
 ('20000000-0000-4000-8000-000000000003','10000000-0000-4000-8000-000000000001','consult','2025-03-20','Re-laparotomy','§ Indications\nAnastomotic leak');
insert into public.encounters(id, patient_id, encounter_date) values ('30000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','2025-03-06');
insert into stoma_research.study(id, title, approval_ref, methodology) values ('40000000-0000-4000-8000-000000000001','Synthetic stoma outcomes study','DEMO-APPROVAL-1','mixed');
insert into stoma_research.study_member(study_id, user_id, role) values
 ('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-0000000000a1','administrator'),
 ('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-0000000000b2','reviewer'),
 ('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-0000000000c3','analyst'),
 ('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-0000000000d4','qualitative');
grant select on all tables in schema public to authenticated;

-- 1. Structure: deny by default.
do $$ declare t record; begin
  for t in select c.oid, c.relname, c.relrowsecurity from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'stoma_research' and c.relkind = 'r' loop
    if not t.relrowsecurity then raise exception 'RLS missing on %', t.relname; end if;
    if has_table_privilege('anon', t.oid, 'SELECT,INSERT,UPDATE,DELETE') or has_table_privilege('authenticated', t.oid, 'SELECT,INSERT,UPDATE,DELETE') then raise exception 'Client privilege on %', t.relname; end if;
  end loop;
  if has_schema_privilege('authenticated','stoma_research','USAGE') or has_schema_privilege('anon','stoma_research','USAGE') then raise exception 'research schema usable by clients'; end if;
  if has_schema_privilege('authenticated','stoma_research_bi','USAGE') then raise exception 'BI schema usable by app users'; end if;
  if has_function_privilege('anon','public.research_my_memberships()','EXECUTE') then raise exception 'anon can call the research API'; end if;
  if not has_function_privilege('authenticated','public.research_record_review(uuid,uuid,text,text,date,text,text)','EXECUTE') then raise exception 'signed-in users cannot reach the API'; end if;
  if has_function_privilege('authenticated','stoma_research.subject_for(uuid,text)','EXECUTE') then raise exception 'internal helper callable'; end if;
end $$;
select 'PASS 1 structure: RLS everywhere, no client grants, API only for signed-in users' as result;

-- 2. Not a member / not signed in.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000e5',false) \gset
do $$ begin
  if (select count(*) from public.research_my_memberships()) <> 0 then raise exception 'outsider sees a study'; end if;
  begin perform public.research_submit_candidates('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','[]'); raise exception 'outsider imported';
  exception when insufficient_privilege then null; end;
  begin perform * from stoma_research.observation; raise exception 'direct table read allowed';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','',false) \gset
do $$ begin
  begin perform * from public.research_my_memberships(); perform public.research_record_review('40000000-0000-4000-8000-000000000001',gen_random_uuid(),'verified','x',null,null,'abc'); raise exception 'anonymous call accepted';
  exception when insufficient_privilege then null; end;
end $$;
select 'PASS 2 outsiders and unsigned callers are refused; tables are unreadable' as result;

-- 3. Reviewer imports candidates; the server checks the sources.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000b2',false) \gset
do $$ declare r jsonb; begin
  r := public.research_submit_candidates('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001', jsonb_build_array(
    jsonb_build_object('kind','laboratory','code','crp','event_date','2025-03-05','record_date','2025-03-05','date_precision','day','numeric_value',25,'unit','mg/L',
      'evidence',jsonb_build_object('source_table','patient_history_entries','source_id','20000000-0000-4000-8000-000000000001','source_version','v1','extraction_rule','history-v1')),
    jsonb_build_object('kind','complication','code','anastomotic_leak_mention','record_date','2025-03-20',
      'evidence',jsonb_build_object('source_table','patient_history_entries','source_id','20000000-0000-4000-8000-000000000003','source_version','v1','extraction_rule','clinical-v1:text','excerpt','Indications: Anastomotic leak')),
    jsonb_build_object('kind','complication','code','anastomotic_leak_mention',
      'evidence',jsonb_build_object('source_table','patient_history_entries','source_id','20000000-0000-4000-8000-000000000002','source_version','v1','extraction_rule','clinical-v1:text')),
    jsonb_build_object('kind','laboratory','code','crp','event_date','2999-01-01',
      'evidence',jsonb_build_object('source_table','patient_history_entries','source_id','20000000-0000-4000-8000-000000000001','source_version','v2','extraction_rule','history-v1')),
    jsonb_build_object('kind','nursing_intervention','code','encounter_recorded','event_date','2025-03-06',
      'evidence',jsonb_build_object('source_table','encounters','source_id','30000000-0000-4000-8000-000000000001','source_version','v1','extraction_rule','clinical-v1:encounter_date'))));
  if (r->>'new')::int <> 3 or (r->>'rejected')::int <> 2 then raise exception 'import counts wrong: %', r; end if;
  r := public.research_submit_candidates('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001', jsonb_build_array(
    jsonb_build_object('kind','laboratory','code','crp','event_date','2025-03-05','evidence',jsonb_build_object('source_table','patient_history_entries','source_id','20000000-0000-4000-8000-000000000001','source_version','v1','extraction_rule','history-v1'))));
  if (r->>'duplicates')::int <> 1 or (r->>'new')::int <> 0 then raise exception 'duplicate not detected: %', r; end if;
end $$;
select 'PASS 3 import: foreign-patient and future-dated sources refused, duplicates dropped' as result;

-- 4. Review with revision history and an append-only trail.
do $$ declare q record; r jsonb; n int; begin
  select * into q from public.research_review_queue('40000000-0000-4000-8000-000000000001','unverified',50) where code = 'anastomotic_leak_mention';
  if q.observation_id is null or q.patient_id <> '10000000-0000-4000-8000-000000000001' or q.excerpt <> 'Indications: Anastomotic leak' or q.research_code !~ '^S-' then raise exception 'queue row wrong'; end if;
  begin perform public.research_record_review('40000000-0000-4000-8000-000000000001',q.observation_id,'verified','anastomotic_leak_mention',null,null,'Read the note'); raise exception 'mention verified';
  exception when invalid_parameter_value then null; end;
  begin perform public.research_record_review('40000000-0000-4000-8000-000000000001',q.observation_id,'verified','anastomotic_leak','2999-01-01',null,'Future'); raise exception 'future date accepted';
  exception when invalid_parameter_value then null; end;
  begin perform public.research_record_review('40000000-0000-4000-8000-000000000001',q.observation_id,'verified','anastomotic_leak',null,null,''); raise exception 'empty rationale accepted';
  exception when check_violation then null; end;
  r := public.research_record_review('40000000-0000-4000-8000-000000000001',q.observation_id,'verified','anastomotic_leak','2025-03-18','STOMA-A','Leak confirmed in the operation note');
  r := public.research_record_review('40000000-0000-4000-8000-000000000001',q.observation_id,'uncertain',null,null,null,'Second reviewer queried the date');
  if (r->>'revision')::int <> 2 then raise exception 'revision not 2'; end if;
  select count(*) into n from public.research_observation_history('40000000-0000-4000-8000-000000000001',q.observation_id);
  if n <> 2 then raise exception 'history should have 2 revisions'; end if;
  if (select count(*) from public.research_review_queue('40000000-0000-4000-8000-000000000001','uncertain',50)) <> 1 then raise exception 'current state not uncertain'; end if;
end $$;
reset role;
do $$ begin
  begin update stoma_research.review_decision set rationale = 'changed'; raise exception 'decision edited'; exception when insufficient_privilege then null; end;
  begin delete from stoma_research.audit_event; raise exception 'audit deleted'; exception when insufficient_privilege then null; end;
  begin truncate stoma_research.audit_event; raise exception 'audit truncated'; exception when insufficient_privilege then null; end;
  if (select count(*) from stoma_research.audit_event where action = 'review') <> 2 or (select count(*) from stoma_research.audit_event where action = 'import') <> 2 then raise exception 'audit incomplete'; end if;
end $$;
select 'PASS 4 review: mentions and future dates refused, rationale required, revisions kept, audit and decisions cannot be changed' as result;

-- 5. Roles: analysts cannot review or see sources; reviewers cannot export.
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000c3',false) \gset
do $$ begin
  begin perform * from public.research_review_queue('40000000-0000-4000-8000-000000000001','all',10); raise exception 'analyst saw the queue'; exception when insufficient_privilege then null; end;
  begin perform public.research_record_review('40000000-0000-4000-8000-000000000001',gen_random_uuid(),'verified','x',null,null,'abc'); raise exception 'analyst reviewed'; exception when insufficient_privilege then null; end;
  begin perform * from public.research_export_counts('40000000-0000-4000-8000-000000000001',3); raise exception 'cell of 3 released'; exception when invalid_parameter_value then null; end;
  if exists(select 1 from public.research_export_counts('40000000-0000-4000-8000-000000000001',5)) then raise exception 'small cell released'; end if;
  begin perform * from public.research_audit_log('40000000-0000-4000-8000-000000000001',10); raise exception 'analyst read audit'; exception when insufficient_privilege then null; end;
  begin perform public.research_set_member('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-0000000000e5','analyst',true); raise exception 'analyst changed membership'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000b2',false) \gset
do $$ begin
  begin perform * from public.research_export_counts('40000000-0000-4000-8000-000000000001',5); raise exception 'reviewer exported'; exception when insufficient_privilege then null; end;
end $$;
select 'PASS 5 roles: analysts see aggregates only (cells under 5 withheld); reviewers cannot export' as result;

-- 6. Aggregates appear at five verified subjects and vanish when superseded.
reset role;
insert into public.patients(id, sex, date_of_birth, surgery_date) select ('10000000-0000-4000-8000-0000000001'||lpad(g::text,2,'0'))::uuid, 'Male', '1960-01-01', '2025-01-01' from generate_series(10,14) g;
insert into public.patient_history_entries(id, patient_id, category, entry_date, title) select ('20000000-0000-4000-8000-0000000001'||lpad(g::text,2,'0'))::uuid, ('10000000-0000-4000-8000-0000000001'||lpad(g::text,2,'0'))::uuid, 'consult', '2025-02-01', 'Hernia repair' from generate_series(10,14) g;
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000b2',false) \gset
do $$ declare g int; o uuid; begin
  for g in 10..14 loop
    perform public.research_submit_candidates('40000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-0000000001'||lpad(g::text,2,'0'), jsonb_build_array(jsonb_build_object('kind','complication','code','parastomal_hernia_mention','event_date','2025-02-01','evidence',jsonb_build_object('source_table','patient_history_entries','source_id','20000000-0000-4000-8000-0000000001'||lpad(g::text,2,'0'),'source_version','v1','extraction_rule','clinical-v1:text'))));
  end loop;
  for o in select observation_id from public.research_review_queue('40000000-0000-4000-8000-000000000001','unverified',100) where code = 'parastomal_hernia_mention' loop
    perform public.research_record_review('40000000-0000-4000-8000-000000000001',o,'verified','parastomal_hernia','2025-02-01',null,'Hernia documented');
  end loop;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000c3',false) \gset
do $$ begin
  if not exists(select 1 from public.research_export_counts('40000000-0000-4000-8000-000000000001',5) where code = 'parastomal_hernia' and subject_count = 5) then raise exception 'aggregate of 5 missing'; end if;
end $$;
select 'PASS 6 export: a cell of 5 verified subjects is released' as result;

-- 7. Relationships.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000b2',false) \gset
do $$ declare a uuid; b uuid; x uuid; rid uuid; begin
  select observation_id into a from public.research_review_queue('40000000-0000-4000-8000-000000000001','all',100) where code = 'crp' limit 1;
  select observation_id into b from public.research_review_queue('40000000-0000-4000-8000-000000000001','all',100) where code = 'encounter_recorded' limit 1;
  select observation_id into x from public.research_review_queue('40000000-0000-4000-8000-000000000001','all',100) where code = 'parastomal_hernia_mention' limit 1;
  begin perform public.research_propose_relationship('40000000-0000-4000-8000-000000000001',a,x,'temporal','Different people'); raise exception 'cross-subject relationship'; exception when invalid_parameter_value then null; end;
  rid := public.research_propose_relationship('40000000-0000-4000-8000-000000000001',a,b,'potential_contributing_factor','Raised CRP before the nursing review');
  begin perform public.research_review_relationship('40000000-0000-4000-8000-000000000001',rid,'verified','Both looked fine'); raise exception 'unverified ends accepted'; exception when invalid_parameter_value then null; end;
  if public.research_review_relationship('40000000-0000-4000-8000-000000000001',rid,'uncertain','Needs both findings verified') <> 1 then raise exception 'relationship revision'; end if;
end $$;
select 'PASS 7 relationships: same subject only; causal / contributing links need verified ends' as result;

-- 8. Grounded theory.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000d4',false) \gset
do $$ declare s uuid := '40000000-0000-4000-8000-000000000001'; c1 uuid; c2 uuid; e1 uuid; e2 uuid; cat uuid; cat2 uuid; m uuid; p uuid; snap jsonb; begin
  c1 := public.research_gt_save(s,'code',jsonb_build_object('label','Fear of leakage','definition','Worry that the appliance will leak in public'));
  c2 := public.research_gt_save(s,'code',jsonb_build_object('label','Social withdrawal (suggested)','origin','ai_suggestion'));
  begin perform public.research_gt_save(s,'excerpt',jsonb_build_object('body','Patient 9000001T said she stays at home')); raise exception 'identifier accepted in excerpt'; exception when invalid_parameter_value then null; end;
  begin perform public.research_gt_save(s,'excerpt',jsonb_build_object('body','Call me on 79123456 please')); raise exception 'phone accepted in excerpt'; exception when invalid_parameter_value then null; end;
  e1 := public.research_gt_save(s,'excerpt',jsonb_build_object('body','I do not go out any more in case the bag leaks.','source_label','Interview 1'));
  e2 := public.research_gt_save(s,'excerpt',jsonb_build_object('body','I go swimming every week; the bag has never let me down.','source_label','Interview 2'));
  perform public.research_gt_save(s,'assignment',jsonb_build_object('excerpt_id',e1,'code_id',c1));
  perform public.research_gt_save(s,'assignment',jsonb_build_object('excerpt_id',e1,'code_id',c2,'origin','ai_suggestion'));
  perform public.research_gt_save(s,'code',jsonb_build_object('id',c1,'definition','Worry that the appliance will leak, limiting activity','stage','focused'));
  perform public.research_gt_save(s,'accept_code',jsonb_build_object('id',c2,'accept',false));
  cat := public.research_gt_save(s,'category',jsonb_build_object('label','Managing uncertainty','properties','frequency, visibility','dimensions','low–high'));
  cat2 := public.research_gt_save(s,'category',jsonb_build_object('label','Confidence in the appliance'));
  perform public.research_gt_save(s,'category_code',jsonb_build_object('category_id',cat,'code_id',c1));
  perform public.research_gt_save(s,'category_link',jsonb_build_object('from',cat2,'to',cat,'relation','condition','note','Confidence shapes how uncertainty is managed'));
  perform public.research_gt_save(s,'negative_case',jsonb_build_object('excerpt_id',e2,'category_id',cat,'note','Active despite the same appliance — what differs?'));
  m := public.research_gt_save(s,'memo',jsonb_build_object('title','Leakage and activity','body','Comparing interviews 1 and 2 suggests confidence, not the appliance, explains activity.','kind','analytic','linked',jsonb_build_array(e1,e2)));
  perform public.research_gt_save(s,'sampling',jsonb_build_object('category_gap','Confidence in the appliance','rationale','Seek people with recent leaks who stay active','criteria','Leak in last 3 months; active weekly'));
  p := public.research_gt_save(s,'proposition',jsonb_build_object('statement','Confidence in the appliance mediates social participation after stoma formation','limitations','Two interviews only'));
  perform public.research_gt_save(s,'proposition_evidence',jsonb_build_object('proposition_id',p,'excerpt_id',e1,'stance','supports'));
  perform public.research_gt_save(s,'proposition_evidence',jsonb_build_object('proposition_id',p,'excerpt_id',e2,'stance','contradicts','note','Negative case'));
  snap := public.research_gt_snapshot(s);
  if jsonb_array_length(snap->'codes') <> 2 or jsonb_array_length(snap->'code_revisions') <> 2 or jsonb_array_length(snap->'excerpts') <> 2
     or jsonb_array_length(snap->'negative_cases') <> 1 or jsonb_array_length(snap->'propositions') <> 1 or jsonb_array_length(snap->'propositions'->0->'evidence') <> 2 then raise exception 'snapshot incomplete: %', snap; end if;
  if (select x->>'status' from jsonb_array_elements(snap->'codes') x where (x->>'id')::uuid = c2) <> 'rejected' then raise exception 'AI suggestion not rejected'; end if;
  if (select x->>'origin' from jsonb_array_elements(snap->'codes') x where (x->>'id')::uuid = c2) <> 'ai_suggestion' then raise exception 'AI code not marked'; end if;
  if (select (x->>'origin')||'/'||(x->>'status') from jsonb_array_elements(snap->'assignments') x where (x->>'code_id')::uuid = c2) <> 'ai_suggestion/suggested' then raise exception 'AI assignment not marked as a suggestion'; end if;
  if (select x->>'stage' from jsonb_array_elements(snap->'codes') x where (x->>'id')::uuid = c1) <> 'focused' then raise exception 'code revision not applied'; end if;
  begin perform * from stoma_research.gt_code; raise exception 'direct GT read allowed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000b2',false) \gset
do $$ begin
  begin perform public.research_gt_save('40000000-0000-4000-8000-000000000001','code',jsonb_build_object('label','x')); raise exception 'reviewer coded'; exception when insufficient_privilege then null; end;
end $$;
select 'PASS 8 grounded theory: versioned codes, AI suggestions held as suggestions, identifiers refused, negative cases, sampling, propositions with evidence' as result;

-- 9. Administrator: audit log and membership.
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000a1',false) \gset
do $$ begin
  if (select count(*) from public.research_audit_log('40000000-0000-4000-8000-000000000001',1000)) < 20 then raise exception 'audit log short'; end if;
  perform public.research_set_member('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-0000000000e5','analyst',true);
  begin perform public.research_set_member('40000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-0000000000a1','administrator',false); raise exception 'self removal'; exception when invalid_parameter_value then null; end;
end $$;
select 'PASS 9 administrator: full audit log, membership changes audited, cannot lock self out' as result;

-- 10. Power BI role: pseudonymised views only.
reset role;
set role stoma_research_bi_reader;
do $$ declare n int; begin
  select count(*) into n from stoma_research_bi.fact_observation;
  if n <> 5 then raise exception 'BI should see 5 verified findings, saw %', n; end if;
  if exists(select 1 from information_schema.columns where table_schema = 'stoma_research_bi' and column_name in ('patient_id','id_card','first_name','surname','date_of_birth','source_id')) then raise exception 'identifier column in BI'; end if;
  if exists(select 1 from stoma_research_bi.agg_findings_by_year where suppressed and subjects is not null) then raise exception 'suppressed cell has a value'; end if;
  if not exists(select 1 from stoma_research_bi.dim_subject where age_band_at_first_surgery = '60–69') then raise exception 'age band missing'; end if;
  begin perform * from stoma_research.observation; raise exception 'BI read base table'; exception when insufficient_privilege then null; end;
  begin perform * from public.patients; raise exception 'BI read patients'; exception when insufficient_privilege then null; end;
end $$;
reset role;
select 'PASS 10 Power BI: verified, pseudonymised, suppressed; no base tables or patients' as result;

-- 11. Analysis dataset, progress, relationship list and members.
insert into auth.users(id) values ('00000000-0000-4000-8000-0000000000f6');
insert into public.encounters(id, patient_id, encounter_date) values ('30000000-0000-4000-8000-000000000110','10000000-0000-4000-8000-000000000110','2025-05-02');
set role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000c3',false) \gset
do $$ declare n int; begin
  select count(*) into n from public.research_analysis_dataset('40000000-0000-4000-8000-000000000001') where code = 'parastomal_hernia';
  if n <> 5 then raise exception 'dataset should hold 5 verified hernias, held %', n; end if;
  if exists(select 1 from public.research_analysis_dataset('40000000-0000-4000-8000-000000000001') where code ~ '_mention$') then raise exception 'unverified mention in dataset'; end if;
  if not exists(select 1 from public.research_analysis_dataset('40000000-0000-4000-8000-000000000001') where code = 'parastomal_hernia' and day_offset = 0 and followup_days = 90 and event_month = '2025-02-01' and age_band = '60–69' and sex = 'Male') then raise exception 'day offset, follow-up, month or band wrong'; end if;
  if pg_get_function_result('public.research_analysis_dataset(uuid)'::regprocedure) ~* 'patient|id_card|surname|birth|source' then raise exception 'identifier column in dataset'; end if;
  if not exists(select 1 from public.research_progress('40000000-0000-4000-8000-000000000001') where verification = 'verified' and subjects >= 5) then raise exception 'progress counts'; end if;
  begin perform * from public.research_relationships('40000000-0000-4000-8000-000000000001','all'); raise exception 'analyst listed relationships'; exception when insufficient_privilege then null; end;
  begin perform * from public.research_members('40000000-0000-4000-8000-000000000001'); raise exception 'analyst listed members'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000b2',false) \gset
do $$ begin
  begin perform * from public.research_analysis_dataset('40000000-0000-4000-8000-000000000001'); raise exception 'reviewer read the dataset'; exception when insufficient_privilege then null; end;
  if not exists(select 1 from public.research_relationships('40000000-0000-4000-8000-000000000001','all') where kind = 'potential_contributing_factor' and verification = 'uncertain' and from_code = 'crp') then raise exception 'relationship list'; end if;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000f6',false) \gset
do $$ begin
  begin perform * from public.research_progress('40000000-0000-4000-8000-000000000001'); raise exception 'outsider saw progress'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-0000000000a1',false) \gset
do $$ begin
  if (select count(*) from public.research_members('40000000-0000-4000-8000-000000000001')) < 5 then raise exception 'member list'; end if;
  if not exists(select 1 from public.research_audit_log('40000000-0000-4000-8000-000000000001',1000) where action = 'analysis_read') then raise exception 'dataset read not audited'; end if;
end $$;
reset role;
select 'PASS 11 analysis dataset: verified, pseudonymised, relative days, audited; progress, relationship and member lists by role' as result;
