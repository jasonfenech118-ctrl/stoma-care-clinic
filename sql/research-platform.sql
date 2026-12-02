-- ═══════════════════════════════════════════════════════════════════════════
-- Stoma Roster — structured research platform (Release 2).
-- DO NOT RUN on the live database until Jason approves, after a run on a
-- Supabase branch / staging copy with research/run-sql-tests.sh passing.
-- Rollback: sql/research-platform-rollback.sql.
--
-- Design (builds on docs/research/*-draft.sql):
--  • Schema stoma_research holds everything; it is NOT exposed through the
--    API, has row-level security on every table and no direct grants. Nobody
--    can read or write the tables directly.
--  • The app calls public.research_* functions only. Each is SECURITY DEFINER,
--    takes the actor from the signed-in session (auth.uid()) — never from a
--    parameter — and checks the actor's active role in the study.
--  • Identity is pseudonymised: each patient in a study is a random subject id;
--    the patient link (identity_map) never leaves these functions except to
--    reviewers who must open the source record to verify it.
--  • Extracted candidates stay 'unverified'. A finding is verified only by a
--    named reviewer with a written rationale; every decision is a new
--    revision, never an overwrite. Mentions ("…_mention") cannot be verified.
--  • Every action is written to an append-only audit trail (UPDATE / DELETE /
--    TRUNCATE are refused by trigger).
--  • Grounded theory: codes (versioned), excerpts (pseudonymised text only),
--    coding, categories, category relationships, memos, negative cases,
--    theoretical sampling and propositions with supporting / contradicting
--    evidence. AI suggestions are stored as origin 'ai_suggestion', status
--    'suggested', and count for nothing until a researcher accepts them.
--  • Power BI: schema stoma_research_bi exposes pseudonymised, verified data
--    and small-cell-suppressed aggregates to role stoma_research_bi_reader only.
-- One statement per line where practical; functions span several lines.
-- ═══════════════════════════════════════════════════════════════════════════
begin;

create schema if not exists stoma_research;
revoke all on schema stoma_research from public, anon, authenticated;

-- ── Studies, membership, subjects ─────────────────────────────────────────
create table if not exists stoma_research.study (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 3 and 200),
  approval_ref text not null check (length(trim(approval_ref)) between 2 and 120),
  methodology text not null default 'mixed' check (methodology in ('quantitative','qualitative','mixed')),
  predictive_models_authorised boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists stoma_research.study_member (
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('reviewer','analyst','qualitative','administrator')),
  active boolean not null default true,
  added_at timestamptz not null default now(),
  primary key (study_id, user_id)
);
create table if not exists stoma_research.subject (
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  id uuid not null default gen_random_uuid(),
  research_code text not null default ('S-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,8))),
  created_at timestamptz not null default now(),
  primary key (study_id, id),
  unique (study_id, research_code)
);
-- The only link back to a patient. Never exported, never shown to analysts.
create table if not exists stoma_research.identity_map (
  study_id uuid not null,
  subject_id uuid not null,
  patient_id text not null,
  primary key (study_id, subject_id),
  unique (study_id, patient_id),
  foreign key (study_id, subject_id) references stoma_research.subject(study_id, id) on delete cascade
);

-- ── Candidates (observations), evidence, decisions, relationships ─────────
create table if not exists stoma_research.observation (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null,
  subject_id uuid not null,
  stoma_uid text,
  kind text not null check (kind in ('clinical_event','treatment_exposure','complication','nursing_intervention','outcome','laboratory','risk_factor','appliance_change','pathway_step')),
  code text not null check (code ~ '^[a-z][a-z0-9_]{1,79}$'),
  event_date date,
  record_date date,
  date_precision text not null default 'unknown' check (date_precision in ('day','month','year','unknown')),
  numeric_value numeric,
  unit text check (unit is null or length(unit) <= 40),
  candidate_key text not null,
  origin text not null default 'extraction' check (origin in ('extraction','manual','ai_suggestion')),
  verification text not null default 'unverified' check (verification in ('unverified','verified','rejected','uncertain')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (study_id, subject_id) references stoma_research.subject(study_id, id) on delete cascade,
  unique (study_id, candidate_key),
  unique (study_id, subject_id, id)
);
create table if not exists stoma_research.evidence (
  id uuid primary key default gen_random_uuid(),
  observation_id uuid not null references stoma_research.observation(id) on delete cascade,
  source_table text not null check (source_table in ('patients','clinical_records','patient_history_entries','encounters','appointments','siting_sessions')),
  source_id text not null,
  source_version text not null,
  extraction_rule text not null,
  excerpt text check (excerpt is null or length(excerpt) <= 600),
  unique (observation_id, source_table, source_id, source_version, extraction_rule)
);
create table if not exists stoma_research.review_decision (
  id uuid primary key default gen_random_uuid(),
  observation_id uuid not null references stoma_research.observation(id) on delete cascade,
  revision integer not null check (revision > 0),
  decision text not null check (decision in ('verified','rejected','uncertain')),
  corrected_code text check (corrected_code is null or corrected_code ~ '^[a-z][a-z0-9_]{1,79}$'),
  corrected_event_date date,
  corrected_stoma_uid text,
  rationale text not null check (length(trim(rationale)) between 3 and 2000),
  reviewer_id uuid not null,
  reviewed_at timestamptz not null default now(),
  check (decision <> 'verified' or (corrected_code is not null and corrected_code !~ '_mention$')),
  unique (observation_id, revision)
);
create table if not exists stoma_research.relationship (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null,
  subject_id uuid not null,
  from_id uuid not null,
  to_id uuid not null,
  kind text not null check (kind in ('temporal','documented_indication','documented_causation','clinical_suspicion','potential_contributing_factor','hypothesis')),
  rationale text not null check (length(trim(rationale)) between 3 and 2000),
  verification text not null default 'unverified' check (verification in ('unverified','verified','rejected','uncertain')),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  check (from_id <> to_id),
  foreign key (study_id, subject_id, from_id) references stoma_research.observation(study_id, subject_id, id) on delete cascade,
  foreign key (study_id, subject_id, to_id) references stoma_research.observation(study_id, subject_id, id) on delete cascade,
  unique (from_id, to_id, kind)
);
create table if not exists stoma_research.relationship_decision (
  id uuid primary key default gen_random_uuid(),
  relationship_id uuid not null references stoma_research.relationship(id) on delete cascade,
  revision integer not null check (revision > 0),
  decision text not null check (decision in ('verified','rejected','uncertain')),
  rationale text not null check (length(trim(rationale)) between 3 and 2000),
  reviewer_id uuid not null,
  reviewed_at timestamptz not null default now(),
  unique (relationship_id, revision)
);

-- ── Append-only audit trail ───────────────────────────────────────────────
create table if not exists stoma_research.audit_event (
  id bigint generated always as identity primary key,
  study_id uuid,
  actor_id uuid not null,
  action text not null,
  object_type text,
  object_id text,
  details jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);
create or replace function stoma_research.refuse_audit_change() returns trigger language plpgsql as $$
begin
  raise exception 'The research audit trail cannot be changed or deleted' using errcode = '42501';
end $$;
drop trigger if exists audit_append_only on stoma_research.audit_event;
create trigger audit_append_only before update or delete on stoma_research.audit_event for each row execute function stoma_research.refuse_audit_change();
drop trigger if exists audit_no_truncate on stoma_research.audit_event;
create trigger audit_no_truncate before truncate on stoma_research.audit_event for each statement execute function stoma_research.refuse_audit_change();
-- Decisions are history too: never edited, never deleted.
drop trigger if exists decision_append_only on stoma_research.review_decision;
create trigger decision_append_only before update or delete on stoma_research.review_decision for each row execute function stoma_research.refuse_audit_change();
drop trigger if exists rel_decision_append_only on stoma_research.relationship_decision;
create trigger rel_decision_append_only before update or delete on stoma_research.relationship_decision for each row execute function stoma_research.refuse_audit_change();

-- ── Grounded theory ───────────────────────────────────────────────────────
create table if not exists stoma_research.gt_excerpt (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  subject_id uuid,
  source_label text check (source_label is null or length(source_label) <= 120),
  body text not null check (length(trim(body)) between 3 and 4000),
  created_by uuid not null,
  created_at timestamptz not null default now(),
  foreign key (study_id, subject_id) references stoma_research.subject(study_id, id)
);
create table if not exists stoma_research.gt_code (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  label text not null check (length(trim(label)) between 2 and 120),
  definition text not null default '',
  inclusion text not null default '',
  exclusion text not null default '',
  stage text not null default 'initial' check (stage in ('initial','focused','axial','theoretical')),
  origin text not null default 'researcher' check (origin in ('researcher','ai_suggestion')),
  status text not null default 'active' check (status in ('suggested','active','merged','retired','rejected')),
  version integer not null default 1,
  created_by uuid not null,
  accepted_by uuid,
  created_at timestamptz not null default now(),
  check (origin <> 'ai_suggestion' or status in ('suggested','rejected') or accepted_by is not null),
  unique (study_id, label)
);
create table if not exists stoma_research.gt_code_revision (
  id bigint generated always as identity primary key,
  code_id uuid not null references stoma_research.gt_code(id) on delete cascade,
  version integer not null,
  label text not null, definition text not null, inclusion text not null, exclusion text not null, stage text not null, status text not null,
  revised_by uuid not null,
  revised_at timestamptz not null default now(),
  unique (code_id, version)
);
create table if not exists stoma_research.gt_assignment (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  excerpt_id uuid not null references stoma_research.gt_excerpt(id) on delete cascade,
  code_id uuid not null references stoma_research.gt_code(id) on delete cascade,
  origin text not null default 'researcher' check (origin in ('researcher','ai_suggestion')),
  status text not null default 'applied' check (status in ('suggested','applied','rejected')),
  coded_by uuid not null,
  coded_at timestamptz not null default now(),
  unique (excerpt_id, code_id)
);
create table if not exists stoma_research.gt_category (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  label text not null check (length(trim(label)) between 2 and 120),
  properties text not null default '',
  dimensions text not null default '',
  created_by uuid not null,
  created_at timestamptz not null default now(),
  unique (study_id, label)
);
create table if not exists stoma_research.gt_category_code (
  category_id uuid not null references stoma_research.gt_category(id) on delete cascade,
  code_id uuid not null references stoma_research.gt_code(id) on delete cascade,
  primary key (category_id, code_id)
);
create table if not exists stoma_research.gt_category_link (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  from_category uuid not null references stoma_research.gt_category(id) on delete cascade,
  to_category uuid not null references stoma_research.gt_category(id) on delete cascade,
  relation text not null check (relation in ('condition','context','action_strategy','consequence','property_of','associated')),
  note text not null default '',
  created_by uuid not null,
  check (from_category <> to_category),
  unique (from_category, to_category, relation)
);
create table if not exists stoma_research.gt_memo (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  title text not null check (length(trim(title)) between 2 and 200),
  body text not null check (length(trim(body)) between 3 and 20000),
  kind text not null default 'analytic' check (kind in ('analytic','theoretical','methodological','negative_case','sampling')),
  linked jsonb not null default '[]'::jsonb,
  author_id uuid not null,
  created_at timestamptz not null default now()
);
create table if not exists stoma_research.gt_negative_case (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  excerpt_id uuid not null references stoma_research.gt_excerpt(id) on delete cascade,
  category_id uuid references stoma_research.gt_category(id) on delete set null,
  note text not null check (length(trim(note)) between 3 and 4000),
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create table if not exists stoma_research.gt_sampling_decision (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  category_gap text not null check (length(trim(category_gap)) between 3 and 2000),
  rationale text not null check (length(trim(rationale)) between 3 and 4000),
  criteria text not null default '',
  created_by uuid not null,
  created_at timestamptz not null default now()
);
create table if not exists stoma_research.gt_proposition (
  id uuid primary key default gen_random_uuid(),
  study_id uuid not null references stoma_research.study(id) on delete cascade,
  statement text not null check (length(trim(statement)) between 5 and 2000),
  status text not null default 'emerging' check (status in ('emerging','tentative','supported','refuted','set_aside')),
  origin text not null default 'researcher' check (origin in ('researcher','ai_suggestion')),
  limitations text not null default '',
  created_by uuid not null,
  accepted_by uuid,
  created_at timestamptz not null default now(),
  check (origin <> 'ai_suggestion' or status in ('emerging','set_aside') or accepted_by is not null)
);
create table if not exists stoma_research.gt_proposition_evidence (
  id uuid primary key default gen_random_uuid(),
  proposition_id uuid not null references stoma_research.gt_proposition(id) on delete cascade,
  excerpt_id uuid references stoma_research.gt_excerpt(id) on delete cascade,
  memo_id uuid references stoma_research.gt_memo(id) on delete cascade,
  stance text not null check (stance in ('supports','contradicts','qualifies')),
  note text not null default '',
  added_by uuid not null,
  check ((excerpt_id is not null) <> (memo_id is not null))
);

create index if not exists observation_queue_idx on stoma_research.observation(study_id, verification, kind, code);
create index if not exists evidence_source_idx on stoma_research.evidence(source_table, source_id);
create index if not exists decision_obs_idx on stoma_research.review_decision(observation_id, revision desc);
create index if not exists audit_study_idx on stoma_research.audit_event(study_id, occurred_at desc);
create index if not exists gt_assignment_code_idx on stoma_research.gt_assignment(code_id);

-- Deny by default: row-level security on, no policies, no grants.
do $$ declare t record; begin
  for t in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'stoma_research' and c.relkind = 'r' loop
    execute format('alter table stoma_research.%I enable row level security', t.relname);
  end loop;
end $$;
revoke all on all tables in schema stoma_research from public, anon, authenticated;
revoke all on all sequences in schema stoma_research from public, anon, authenticated;
revoke all on all functions in schema stoma_research from public, anon, authenticated;

-- ── Internal helpers (not callable by clients) ────────────────────────────
create or replace function stoma_research.actor() returns uuid language plpgsql stable security definer set search_path = '' as $$
declare a uuid := auth.uid();
begin
  if a is null then raise exception 'Sign in first' using errcode = '42501'; end if;
  return a;
end $$;
-- The actor's active role in the study, or an error.
create or replace function stoma_research.require_role(p_study uuid, p_roles text[]) returns text language plpgsql stable security definer set search_path = '' as $$
declare r text;
begin
  select m.role into r from stoma_research.study_member m where m.study_id = p_study and m.user_id = stoma_research.actor() and m.active;
  if r is null or not (r = any(p_roles) or r = 'administrator') then raise exception 'Research access denied' using errcode = '42501'; end if;
  return r;
end $$;
create or replace function stoma_research.audit(p_study uuid, p_action text, p_type text, p_id text, p_details jsonb default '{}'::jsonb) returns void language sql security definer set search_path = '' as $$
  insert into stoma_research.audit_event(study_id, actor_id, action, object_type, object_id, details) values (p_study, stoma_research.actor(), p_action, p_type, p_id, coalesce(p_details, '{}'::jsonb));
$$;
-- Refuse text that looks like a Maltese ID card, an e-mail or a phone number.
create or replace function stoma_research.assert_pseudonymised(p_text text) returns void language plpgsql immutable set search_path = '' as $$
begin
  if p_text ~* '\m[0-9]{3,7}[a-z]\M' or p_text ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' or p_text ~ '\m(\+?356)?\s?[279][0-9]{7}\M' then
    raise exception 'Text appears to contain an identifier (ID card, e-mail or phone). Pseudonymise it first.' using errcode = '22023';
  end if;
end $$;
-- Does the evidence row exist and belong to this patient?
create or replace function stoma_research.source_belongs(p_table text, p_id text, p_patient text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare ok boolean := false;
begin
  if p_table = 'patients' then select exists(select 1 from public.patients where id::text = p_id and id::text = p_patient) into ok;
  elsif p_table = 'clinical_records' then select exists(select 1 from public.clinical_records where id::text = p_id and patient_id::text = p_patient) into ok;
  elsif p_table = 'patient_history_entries' then select exists(select 1 from public.patient_history_entries where id::text = p_id and patient_id::text = p_patient) into ok;
  elsif p_table = 'encounters' then select exists(select 1 from public.encounters where id::text = p_id and patient_id::text = p_patient) into ok;
  elsif p_table = 'appointments' then select exists(select 1 from public.appointments where id::text = p_id and patient_id::text = p_patient) into ok;
  elsif p_table = 'siting_sessions' then select exists(select 1 from public.siting_sessions where id::text = p_id and patient_id::text = p_patient) into ok;
  end if;
  return ok;
end $$;
-- The subject for a patient in a study (created on first use).
create or replace function stoma_research.subject_for(p_study uuid, p_patient text) returns uuid language plpgsql security definer set search_path = '' as $$
declare sid uuid;
begin
  select subject_id into sid from stoma_research.identity_map where study_id = p_study and patient_id = p_patient;
  if sid is null then
    insert into stoma_research.subject(study_id) values (p_study) returning id into sid;
    insert into stoma_research.identity_map(study_id, subject_id, patient_id) values (p_study, sid, p_patient);
  end if;
  return sid;
end $$;
revoke all on all functions in schema stoma_research from public, anon, authenticated;

-- ── API for the app (the only way in) ─────────────────────────────────────
-- The studies and roles of the signed-in user.
create or replace function public.research_my_memberships() returns table(study_id uuid, title text, role text, methodology text, predictive_models_authorised boolean)
language sql stable security definer set search_path = '' as $$
  select s.id, s.title, m.role, s.methodology, s.predictive_models_authorised from stoma_research.study s join stoma_research.study_member m on m.study_id = s.id
  where m.user_id = auth.uid() and m.active order by s.title;
$$;

-- Store extracted candidates for one patient (unverified). The server checks
-- every source record exists and belongs to that patient, derives the
-- candidate key itself, and drops duplicates.
create or replace function public.research_submit_candidates(p_study uuid, p_patient text, p_candidates jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c jsonb; sid uuid; oid uuid; k text; n_new int := 0; n_dup int := 0; n_bad int := 0; e jsonb;
begin
  perform stoma_research.require_role(p_study, array['reviewer']);
  if jsonb_typeof(p_candidates) <> 'array' or jsonb_array_length(p_candidates) > 500 then raise exception 'Send between 0 and 500 candidates' using errcode = '22023'; end if;
  if not exists(select 1 from public.patients where id::text = p_patient) then raise exception 'Unknown patient' using errcode = '22023'; end if;
  sid := stoma_research.subject_for(p_study, p_patient);
  for c in select * from jsonb_array_elements(p_candidates) loop
    e := c->'evidence';
    if e is null or not stoma_research.source_belongs(e->>'source_table', e->>'source_id', p_patient)
       or coalesce(c->>'kind','') not in ('clinical_event','treatment_exposure','complication','nursing_intervention','outcome','laboratory','risk_factor','appliance_change','pathway_step')
       or coalesce(c->>'code','') !~ '^[a-z][a-z0-9_]{1,79}$' or coalesce(e->>'source_version','') = '' or coalesce(e->>'extraction_rule','') = ''
       or (c ? 'event_date' and c->>'event_date' is not null and (c->>'event_date')::date > current_date) then
      n_bad := n_bad + 1; continue;
    end if;
    k := md5(concat_ws('|', p_study, sid, e->>'source_table', e->>'source_id', e->>'source_version', e->>'extraction_rule', c->>'kind', c->>'code', coalesce(c->>'stoma_uid','')));
    insert into stoma_research.observation(study_id, subject_id, stoma_uid, kind, code, event_date, record_date, date_precision, numeric_value, unit, candidate_key, origin, created_by)
    values (p_study, sid, nullif(c->>'stoma_uid',''), c->>'kind', c->>'code', nullif(c->>'event_date','')::date, nullif(c->>'record_date','')::date,
      case when c->>'date_precision' in ('day','month','year') then c->>'date_precision' else 'unknown' end,
      nullif(c->>'numeric_value','')::numeric, nullif(c->>'unit',''), k, case when c->>'origin' = 'ai_suggestion' then 'ai_suggestion' else 'extraction' end, stoma_research.actor())
    on conflict (study_id, candidate_key) do nothing returning id into oid;
    if oid is null then n_dup := n_dup + 1; continue; end if;
    insert into stoma_research.evidence(observation_id, source_table, source_id, source_version, extraction_rule, excerpt)
    values (oid, e->>'source_table', e->>'source_id', e->>'source_version', e->>'extraction_rule', left(nullif(e->>'excerpt',''), 600));
    n_new := n_new + 1; oid := null;
  end loop;
  perform stoma_research.audit(p_study, 'import', 'subject', sid::text, jsonb_build_object('new', n_new, 'duplicates', n_dup, 'rejected', n_bad));
  return jsonb_build_object('subject', sid, 'new', n_new, 'duplicates', n_dup, 'rejected', n_bad);
end $$;

-- The review queue: candidates with their evidence and latest decision.
-- Reviewers see the source pointer (to open the record); analysts never do.
create or replace function public.research_review_queue(p_study uuid, p_status text default 'unverified', p_limit int default 100)
returns table(observation_id uuid, research_code text, kind text, code text, event_date date, record_date date, stoma_uid text, numeric_value numeric, unit text, origin text,
  verification text, revision int, latest_decision text, latest_rationale text, source_table text, source_id text, patient_id text, extraction_rule text, excerpt text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['reviewer']);
  return query
  select o.id, s.research_code, o.kind, o.code, o.event_date, o.record_date, o.stoma_uid, o.numeric_value, o.unit, o.origin, o.verification,
    coalesce(d.revision, 0), d.decision, d.rationale, ev.source_table, ev.source_id, im.patient_id, ev.extraction_rule, ev.excerpt
  from stoma_research.observation o
  join stoma_research.subject s on s.study_id = o.study_id and s.id = o.subject_id
  join stoma_research.identity_map im on im.study_id = o.study_id and im.subject_id = o.subject_id
  left join lateral (select x.revision, x.decision, x.rationale from stoma_research.review_decision x where x.observation_id = o.id order by x.revision desc limit 1) d on true
  left join lateral (select y.source_table, y.source_id, y.extraction_rule, y.excerpt from stoma_research.evidence y where y.observation_id = o.id order by y.id limit 1) ev on true
  where o.study_id = p_study and (p_status = 'all' or o.verification = p_status)
  order by o.created_at, o.id limit greatest(1, least(coalesce(p_limit, 100), 500));
end $$;

-- Record a decision (a new revision; nothing is overwritten).
create or replace function public.research_record_review(p_study uuid, p_observation uuid, p_decision text, p_code text, p_event_date date, p_stoma text, p_rationale text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare o stoma_research.observation%rowtype; rev int; rid uuid;
begin
  perform stoma_research.require_role(p_study, array['reviewer']);
  select * into o from stoma_research.observation where id = p_observation and study_id = p_study for update;
  if not found then raise exception 'Research access denied' using errcode = '42501'; end if;
  if p_decision not in ('verified','rejected','uncertain') then raise exception 'Choose verified, rejected or uncertain' using errcode = '22023'; end if;
  if p_decision = 'verified' and (coalesce(p_code,'') = '' or p_code ~ '_mention$') then raise exception 'Verify a specific clinical code, not a mention' using errcode = '22023'; end if;
  if p_event_date is not null and p_event_date > current_date then raise exception 'The event date cannot be in the future' using errcode = '22023'; end if;
  select coalesce(max(revision), 0) + 1 into rev from stoma_research.review_decision where observation_id = o.id;
  insert into stoma_research.review_decision(observation_id, revision, decision, corrected_code, corrected_event_date, corrected_stoma_uid, rationale, reviewer_id)
  values (o.id, rev, p_decision, nullif(p_code,''), p_event_date, nullif(p_stoma,''), p_rationale, stoma_research.actor()) returning id into rid;
  update stoma_research.observation set verification = p_decision where id = o.id;
  perform stoma_research.audit(p_study, 'review', 'observation', o.id::text, jsonb_build_object('revision', rev, 'decision', p_decision));
  return jsonb_build_object('decision_id', rid, 'revision', rev);
end $$;

-- Every decision on one candidate, oldest first.
create or replace function public.research_observation_history(p_study uuid, p_observation uuid)
returns table(revision int, decision text, corrected_code text, corrected_event_date date, corrected_stoma_uid text, rationale text, reviewer_id uuid, reviewed_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['reviewer','analyst']);
  return query select d.revision, d.decision, d.corrected_code, d.corrected_event_date, d.corrected_stoma_uid, d.rationale, d.reviewer_id, d.reviewed_at
    from stoma_research.review_decision d join stoma_research.observation o on o.id = d.observation_id
    where o.study_id = p_study and o.id = p_observation order by d.revision;
end $$;

-- Propose and review relationships between two observations of one subject.
create or replace function public.research_propose_relationship(p_study uuid, p_from uuid, p_to uuid, p_kind text, p_rationale text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a stoma_research.observation%rowtype; b stoma_research.observation%rowtype; rid uuid;
begin
  perform stoma_research.require_role(p_study, array['reviewer']);
  select * into a from stoma_research.observation where id = p_from and study_id = p_study;
  select * into b from stoma_research.observation where id = p_to and study_id = p_study;
  if a.id is null or b.id is null or a.subject_id <> b.subject_id then raise exception 'Both observations must belong to the same subject in this study' using errcode = '22023'; end if;
  insert into stoma_research.relationship(study_id, subject_id, from_id, to_id, kind, rationale, created_by) values (p_study, a.subject_id, p_from, p_to, p_kind, p_rationale, stoma_research.actor()) returning id into rid;
  perform stoma_research.audit(p_study, 'propose_relationship', 'relationship', rid::text, jsonb_build_object('kind', p_kind));
  return rid;
end $$;
create or replace function public.research_review_relationship(p_study uuid, p_relationship uuid, p_decision text, p_rationale text)
returns int language plpgsql security definer set search_path = '' as $$
declare r stoma_research.relationship%rowtype; rev int;
begin
  perform stoma_research.require_role(p_study, array['reviewer']);
  select * into r from stoma_research.relationship where id = p_relationship and study_id = p_study for update;
  if not found then raise exception 'Research access denied' using errcode = '42501'; end if;
  if p_decision not in ('verified','rejected','uncertain') then raise exception 'Choose verified, rejected or uncertain' using errcode = '22023'; end if;
  -- A causal or contributing relationship is verified only when both ends are verified findings.
  if p_decision = 'verified' and r.kind in ('documented_causation','potential_contributing_factor') and exists(select 1 from stoma_research.observation o where o.id in (r.from_id, r.to_id) and o.verification <> 'verified') then
    raise exception 'Verify both findings before verifying this relationship' using errcode = '22023';
  end if;
  select coalesce(max(revision), 0) + 1 into rev from stoma_research.relationship_decision where relationship_id = r.id;
  insert into stoma_research.relationship_decision(relationship_id, revision, decision, rationale, reviewer_id) values (r.id, rev, p_decision, p_rationale, stoma_research.actor());
  update stoma_research.relationship set verification = p_decision where id = r.id;
  perform stoma_research.audit(p_study, 'review_relationship', 'relationship', r.id::text, jsonb_build_object('revision', rev, 'decision', p_decision));
  return rev;
end $$;

-- Grounded theory: save one object (create or revise). p_entity is one of
-- code, accept_code, excerpt, assignment, category, category_code,
-- category_link, memo, negative_case, sampling, proposition, proposition_evidence.
create or replace function public.research_gt_save(p_study uuid, p_entity text, p_payload jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare me uuid := stoma_research.actor(); rid uuid; cur stoma_research.gt_code%rowtype; v_origin text := coalesce(p_payload->>'origin','researcher');
begin
  perform stoma_research.require_role(p_study, array['qualitative']);
  if v_origin not in ('researcher','ai_suggestion') then raise exception 'Unknown origin' using errcode = '22023'; end if;
  if p_entity = 'code' then
    if p_payload ? 'id' then
      select * into cur from stoma_research.gt_code where id = (p_payload->>'id')::uuid and study_id = p_study for update;
      if not found then raise exception 'Research access denied' using errcode = '42501'; end if;
      insert into stoma_research.gt_code_revision(code_id, version, label, definition, inclusion, exclusion, stage, status, revised_by)
      values (cur.id, cur.version, cur.label, cur.definition, cur.inclusion, cur.exclusion, cur.stage, cur.status, me);
      update stoma_research.gt_code set label = coalesce(p_payload->>'label', label), definition = coalesce(p_payload->>'definition', definition),
        inclusion = coalesce(p_payload->>'inclusion', inclusion), exclusion = coalesce(p_payload->>'exclusion', exclusion),
        stage = coalesce(p_payload->>'stage', stage), status = coalesce(p_payload->>'status', status), version = version + 1 where id = cur.id returning id into rid;
    else
      insert into stoma_research.gt_code(study_id, label, definition, inclusion, exclusion, stage, origin, status, created_by)
      values (p_study, p_payload->>'label', coalesce(p_payload->>'definition',''), coalesce(p_payload->>'inclusion',''), coalesce(p_payload->>'exclusion',''),
        coalesce(p_payload->>'stage','initial'), v_origin, case when v_origin = 'ai_suggestion' then 'suggested' else 'active' end, me) returning id into rid;
    end if;
  elsif p_entity = 'accept_code' then
    -- Keep the suggestion as it was in the code's revision history.
    insert into stoma_research.gt_code_revision(code_id, version, label, definition, inclusion, exclusion, stage, status, revised_by)
    select c.id, c.version, c.label, c.definition, c.inclusion, c.exclusion, c.stage, c.status, me from stoma_research.gt_code c
    where c.id = (p_payload->>'id')::uuid and c.study_id = p_study and c.status = 'suggested';
    update stoma_research.gt_code set status = case when (p_payload->>'accept')::boolean then 'active' else 'rejected' end,
      accepted_by = case when (p_payload->>'accept')::boolean then me else accepted_by end, version = version + 1
      where id = (p_payload->>'id')::uuid and study_id = p_study and status = 'suggested' returning id into rid;
    if rid is null then raise exception 'Only a suggested code can be accepted or rejected' using errcode = '22023'; end if;
  elsif p_entity = 'excerpt' then
    perform stoma_research.assert_pseudonymised(p_payload->>'body');
    perform stoma_research.assert_pseudonymised(coalesce(p_payload->>'source_label',''));
    insert into stoma_research.gt_excerpt(study_id, subject_id, source_label, body, created_by)
    values (p_study, nullif(p_payload->>'subject_id','')::uuid, nullif(p_payload->>'source_label',''), p_payload->>'body', me) returning id into rid;
  elsif p_entity = 'assignment' then
    if not exists(select 1 from stoma_research.gt_excerpt where id = (p_payload->>'excerpt_id')::uuid and study_id = p_study)
       or not exists(select 1 from stoma_research.gt_code where id = (p_payload->>'code_id')::uuid and study_id = p_study and status in ('active','suggested')) then
      raise exception 'Excerpt and code must belong to this study' using errcode = '22023';
    end if;
    insert into stoma_research.gt_assignment(study_id, excerpt_id, code_id, origin, status, coded_by)
    values (p_study, (p_payload->>'excerpt_id')::uuid, (p_payload->>'code_id')::uuid, v_origin, case when v_origin = 'ai_suggestion' then 'suggested' else coalesce(nullif(p_payload->>'status',''),'applied') end, me)
    on conflict (excerpt_id, code_id) do update set status = case when v_origin = 'ai_suggestion' then stoma_research.gt_assignment.status else excluded.status end, coded_by = me, coded_at = now()
    returning id into rid;
  elsif p_entity = 'category' then
    insert into stoma_research.gt_category(study_id, label, properties, dimensions, created_by)
    values (p_study, p_payload->>'label', coalesce(p_payload->>'properties',''), coalesce(p_payload->>'dimensions',''), me)
    on conflict (study_id, label) do update set properties = excluded.properties, dimensions = excluded.dimensions returning id into rid;
  elsif p_entity = 'category_code' then
    if not exists(select 1 from stoma_research.gt_category where id = (p_payload->>'category_id')::uuid and study_id = p_study)
       or not exists(select 1 from stoma_research.gt_code where id = (p_payload->>'code_id')::uuid and study_id = p_study) then raise exception 'Category and code must belong to this study' using errcode = '22023'; end if;
    insert into stoma_research.gt_category_code(category_id, code_id) values ((p_payload->>'category_id')::uuid, (p_payload->>'code_id')::uuid) on conflict do nothing;
    rid := (p_payload->>'category_id')::uuid;
  elsif p_entity = 'category_link' then
    if (select count(*) from stoma_research.gt_category where study_id = p_study and id in ((p_payload->>'from')::uuid, (p_payload->>'to')::uuid)) <> 2 then raise exception 'Both categories must belong to this study' using errcode = '22023'; end if;
    insert into stoma_research.gt_category_link(study_id, from_category, to_category, relation, note, created_by)
    values (p_study, (p_payload->>'from')::uuid, (p_payload->>'to')::uuid, p_payload->>'relation', coalesce(p_payload->>'note',''), me) returning id into rid;
  elsif p_entity = 'memo' then
    perform stoma_research.assert_pseudonymised(p_payload->>'body');
    insert into stoma_research.gt_memo(study_id, title, body, kind, linked, author_id)
    values (p_study, p_payload->>'title', p_payload->>'body', coalesce(p_payload->>'kind','analytic'), coalesce(p_payload->'linked','[]'::jsonb), me) returning id into rid;
  elsif p_entity = 'negative_case' then
    if not exists(select 1 from stoma_research.gt_excerpt where id = (p_payload->>'excerpt_id')::uuid and study_id = p_study) then raise exception 'Excerpt must belong to this study' using errcode = '22023'; end if;
    insert into stoma_research.gt_negative_case(study_id, excerpt_id, category_id, note, created_by)
    values (p_study, (p_payload->>'excerpt_id')::uuid, nullif(p_payload->>'category_id','')::uuid, p_payload->>'note', me) returning id into rid;
  elsif p_entity = 'sampling' then
    insert into stoma_research.gt_sampling_decision(study_id, category_gap, rationale, criteria, created_by)
    values (p_study, p_payload->>'category_gap', p_payload->>'rationale', coalesce(p_payload->>'criteria',''), me) returning id into rid;
  elsif p_entity = 'proposition' then
    if p_payload ? 'id' then
      update stoma_research.gt_proposition set status = coalesce(p_payload->>'status', status), limitations = coalesce(p_payload->>'limitations', limitations),
        accepted_by = case when origin = 'ai_suggestion' and coalesce(p_payload->>'status','') in ('tentative','supported') then me else accepted_by end
        where id = (p_payload->>'id')::uuid and study_id = p_study returning id into rid;
      if rid is null then raise exception 'Research access denied' using errcode = '42501'; end if;
    else
      insert into stoma_research.gt_proposition(study_id, statement, status, origin, limitations, created_by)
      values (p_study, p_payload->>'statement', 'emerging', v_origin, coalesce(p_payload->>'limitations',''), me) returning id into rid;
    end if;
  elsif p_entity = 'proposition_evidence' then
    if not exists(select 1 from stoma_research.gt_proposition where id = (p_payload->>'proposition_id')::uuid and study_id = p_study) then raise exception 'Proposition must belong to this study' using errcode = '22023'; end if;
    insert into stoma_research.gt_proposition_evidence(proposition_id, excerpt_id, memo_id, stance, note, added_by)
    values ((p_payload->>'proposition_id')::uuid, nullif(p_payload->>'excerpt_id','')::uuid, nullif(p_payload->>'memo_id','')::uuid, p_payload->>'stance', coalesce(p_payload->>'note',''), me) returning id into rid;
  else
    raise exception 'Unknown grounded theory object' using errcode = '22023';
  end if;
  perform stoma_research.audit(p_study, 'gt_' || p_entity, p_entity, rid::text, jsonb_build_object('origin', v_origin));
  return rid;
end $$;

-- Everything grounded theory for a study, in one read.
create or replace function public.research_gt_snapshot(p_study uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['qualitative','analyst']);
  return jsonb_build_object(
    'codes', coalesce((select jsonb_agg(to_jsonb(c) - 'study_id' order by c.label) from stoma_research.gt_code c where c.study_id = p_study), '[]'::jsonb),
    'code_revisions', coalesce((select jsonb_agg(to_jsonb(r) order by r.code_id, r.version) from stoma_research.gt_code_revision r join stoma_research.gt_code c on c.id = r.code_id where c.study_id = p_study), '[]'::jsonb),
    'excerpts', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'research_code', s.research_code, 'source_label', e.source_label, 'body', e.body, 'created_at', e.created_at) order by e.created_at) from stoma_research.gt_excerpt e left join stoma_research.subject s on s.study_id = e.study_id and s.id = e.subject_id where e.study_id = p_study), '[]'::jsonb),
    'assignments', coalesce((select jsonb_agg(to_jsonb(a) - 'study_id') from stoma_research.gt_assignment a where a.study_id = p_study), '[]'::jsonb),
    'categories', coalesce((select jsonb_agg(to_jsonb(g) - 'study_id' || jsonb_build_object('codes', coalesce((select jsonb_agg(cc.code_id) from stoma_research.gt_category_code cc where cc.category_id = g.id), '[]'::jsonb)) order by g.label) from stoma_research.gt_category g where g.study_id = p_study), '[]'::jsonb),
    'links', coalesce((select jsonb_agg(to_jsonb(l) - 'study_id') from stoma_research.gt_category_link l where l.study_id = p_study), '[]'::jsonb),
    'memos', coalesce((select jsonb_agg(to_jsonb(m) - 'study_id' order by m.created_at) from stoma_research.gt_memo m where m.study_id = p_study), '[]'::jsonb),
    'negative_cases', coalesce((select jsonb_agg(to_jsonb(n) - 'study_id') from stoma_research.gt_negative_case n where n.study_id = p_study), '[]'::jsonb),
    'sampling', coalesce((select jsonb_agg(to_jsonb(x) - 'study_id' order by x.created_at) from stoma_research.gt_sampling_decision x where x.study_id = p_study), '[]'::jsonb),
    'propositions', coalesce((select jsonb_agg(to_jsonb(p) - 'study_id' || jsonb_build_object('evidence', coalesce((select jsonb_agg(to_jsonb(pe)) from stoma_research.gt_proposition_evidence pe where pe.proposition_id = p.id), '[]'::jsonb)) order by p.created_at) from stoma_research.gt_proposition p where p.study_id = p_study), '[]'::jsonb));
end $$;

-- Aggregate counts of verified findings (small cells suppressed).
create or replace function public.research_export_counts(p_study uuid, p_min_cell int default 5)
returns table(kind text, code text, subject_count bigint) language plpgsql security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['analyst']);
  if p_min_cell < 5 then raise exception 'The smallest cell that can be released is 5' using errcode = '22023'; end if;
  perform stoma_research.audit(p_study, 'export', 'aggregate', null, jsonb_build_object('min_cell', p_min_cell));
  return query select o.kind, coalesce(d.corrected_code, o.code), count(distinct o.subject_id)
    from stoma_research.observation o
    join lateral (select x.decision, x.corrected_code from stoma_research.review_decision x where x.observation_id = o.id order by x.revision desc limit 1) d on true
    where o.study_id = p_study and d.decision = 'verified'
    group by o.kind, coalesce(d.corrected_code, o.code) having count(distinct o.subject_id) >= p_min_cell order by 1, 2;
end $$;

-- The audit trail of a study (administrators).
create or replace function public.research_audit_log(p_study uuid, p_limit int default 200)
returns table(occurred_at timestamptz, actor_id uuid, action text, object_type text, object_id text, details jsonb)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['administrator']);
  return query select a.occurred_at, a.actor_id, a.action, a.object_type, a.object_id, a.details from stoma_research.audit_event a
    where a.study_id = p_study order by a.occurred_at desc, a.id desc limit greatest(1, least(coalesce(p_limit, 200), 1000));
end $$;

-- Membership (administrators of the study).
create or replace function public.research_set_member(p_study uuid, p_user uuid, p_role text, p_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['administrator']);
  if p_user = stoma_research.actor() and not p_active then raise exception 'You cannot remove your own access' using errcode = '22023'; end if;
  insert into stoma_research.study_member(study_id, user_id, role, active) values (p_study, p_user, p_role, p_active)
  on conflict (study_id, user_id) do update set role = excluded.role, active = excluded.active;
  perform stoma_research.audit(p_study, 'membership_change', 'user', p_user::text, jsonb_build_object('role', p_role, 'active', p_active));
end $$;

-- Progress of a study: candidates by kind and verification (counts only; any member).
create or replace function public.research_progress(p_study uuid)
returns table(kind text, verification text, observations bigint, subjects bigint) language plpgsql stable security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['reviewer','analyst','qualitative']);
  return query select o.kind, o.verification, count(*), count(distinct o.subject_id) from stoma_research.observation o where o.study_id = p_study group by 1, 2 order by 1, 2;
end $$;

-- Relationships awaiting or after review (reviewers).
create or replace function public.research_relationships(p_study uuid, p_status text default 'unverified')
returns table(relationship_id uuid, research_code text, kind text, from_kind text, from_code text, from_date date, to_kind text, to_code text, to_date date, rationale text, verification text, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['reviewer']);
  return query select r.id, s.research_code, r.kind, a.kind, a.code, a.event_date, b.kind, b.code, b.event_date, r.rationale, r.verification, r.created_at
    from stoma_research.relationship r
    join stoma_research.subject s on s.study_id = r.study_id and s.id = r.subject_id
    join stoma_research.observation a on a.id = r.from_id
    join stoma_research.observation b on b.id = r.to_id
    where r.study_id = p_study and (p_status = 'all' or r.verification = p_status) order by r.created_at desc limit 500;
end $$;

-- Pseudonymised analysis dataset (analysts): verified findings only, with the
-- reviewer's corrections applied; no patient link, no exact dates. Each
-- subject's day 0 is the earliest verified clinical event (the index
-- operation); follow-up ends at the latest verified finding or recorded
-- nursing encounter, whichever is later.
create or replace function public.research_analysis_dataset(p_study uuid)
returns table(research_code text, age_band text, sex text, kind text, code text, event_month date, day_offset int, followup_days int, numeric_value numeric, unit text, stoma_attributed boolean)
language plpgsql security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['analyst']);
  perform stoma_research.audit(p_study, 'analysis_read', 'dataset', null, '{}'::jsonb);
  return query
  with v as (
    select o.subject_id, o.kind, coalesce(d.corrected_code, o.code) as code, coalesce(d.corrected_event_date, o.event_date) as event_date,
      o.numeric_value, o.unit, coalesce(d.corrected_stoma_uid, o.stoma_uid) is not null as stoma_attributed
    from stoma_research.observation o
    join lateral (select x.decision, x.corrected_code, x.corrected_event_date, x.corrected_stoma_uid from stoma_research.review_decision x where x.observation_id = o.id order by x.revision desc limit 1) d on true
    where o.study_id = p_study and d.decision = 'verified'),
  idx as (
    select v.subject_id, coalesce(min(v.event_date) filter (where v.kind = 'clinical_event'), min(v.event_date)) as day0, max(v.event_date) as last_finding
    from v group by v.subject_id),
  enc as (
    select im.subject_id, max(e.encounter_date) as last_encounter
    from stoma_research.identity_map im join public.encounters e on e.patient_id::text = im.patient_id
    where im.study_id = p_study group by im.subject_id)
  select s.research_code,
    case when p.date_of_birth is null then 'Not recorded' else (10 * floor(extract(year from age(coalesce(p.surgery_date, current_date), p.date_of_birth)) / 10))::int || '–' || (10 * floor(extract(year from age(coalesce(p.surgery_date, current_date), p.date_of_birth)) / 10) + 9)::int end,
    case when p.sex ilike 'f%' then 'Female' when p.sex ilike 'm%' then 'Male' else 'Not recorded' end,
    v.kind, v.code, date_trunc('month', v.event_date)::date, (v.event_date - i.day0)::int,
    (greatest(i.last_finding, enc.last_encounter) - i.day0)::int, v.numeric_value, v.unit, v.stoma_attributed
  from v
  join idx i on i.subject_id = v.subject_id
  join stoma_research.subject s on s.study_id = p_study and s.id = v.subject_id
  join stoma_research.identity_map im on im.study_id = p_study and im.subject_id = v.subject_id
  left join public.patients p on p.id::text = im.patient_id
  left join enc on enc.subject_id = v.subject_id
  order by s.research_code, v.event_date nulls last;
end $$;

-- Members of a study (administrators).
create or replace function public.research_members(p_study uuid)
returns table(user_id uuid, email text, role text, active boolean, added_at timestamptz) language plpgsql stable security definer set search_path = '' as $$
begin
  perform stoma_research.require_role(p_study, array['administrator']);
  return query execute 'select m.user_id, ' || case when exists(select 1 from information_schema.columns where table_schema = 'auth' and table_name = 'users' and column_name = 'email') then 'u.email::text' else 'null::text' end ||
    ', m.role, m.active, m.added_at from stoma_research.study_member m left join auth.users u on u.id = m.user_id where m.study_id = $1 order by m.role, m.added_at' using p_study;
end $$;

revoke all on function public.research_my_memberships() from public, anon;
revoke all on function public.research_submit_candidates(uuid, text, jsonb) from public, anon;
revoke all on function public.research_review_queue(uuid, text, int) from public, anon;
revoke all on function public.research_record_review(uuid, uuid, text, text, date, text, text) from public, anon;
revoke all on function public.research_observation_history(uuid, uuid) from public, anon;
revoke all on function public.research_propose_relationship(uuid, uuid, uuid, text, text) from public, anon;
revoke all on function public.research_review_relationship(uuid, uuid, text, text) from public, anon;
revoke all on function public.research_gt_save(uuid, text, jsonb) from public, anon;
revoke all on function public.research_gt_snapshot(uuid) from public, anon;
revoke all on function public.research_export_counts(uuid, int) from public, anon;
revoke all on function public.research_audit_log(uuid, int) from public, anon;
revoke all on function public.research_set_member(uuid, uuid, text, boolean) from public, anon;
grant execute on function public.research_my_memberships() to authenticated;
grant execute on function public.research_submit_candidates(uuid, text, jsonb) to authenticated;
grant execute on function public.research_review_queue(uuid, text, int) to authenticated;
grant execute on function public.research_record_review(uuid, uuid, text, text, date, text, text) to authenticated;
grant execute on function public.research_observation_history(uuid, uuid) to authenticated;
grant execute on function public.research_propose_relationship(uuid, uuid, uuid, text, text) to authenticated;
grant execute on function public.research_review_relationship(uuid, uuid, text, text) to authenticated;
grant execute on function public.research_gt_save(uuid, text, jsonb) to authenticated;
grant execute on function public.research_gt_snapshot(uuid) to authenticated;
grant execute on function public.research_export_counts(uuid, int) to authenticated;
grant execute on function public.research_audit_log(uuid, int) to authenticated;
grant execute on function public.research_set_member(uuid, uuid, text, boolean) to authenticated;
revoke all on function public.research_progress(uuid) from public, anon;
revoke all on function public.research_relationships(uuid, text) from public, anon;
revoke all on function public.research_analysis_dataset(uuid) from public, anon;
revoke all on function public.research_members(uuid) from public, anon;
grant execute on function public.research_progress(uuid) to authenticated;
grant execute on function public.research_relationships(uuid, text) to authenticated;
grant execute on function public.research_analysis_dataset(uuid) to authenticated;
grant execute on function public.research_members(uuid) to authenticated;

-- ── Power BI: pseudonymised, verified, read-only ──────────────────────────
-- Connect Power BI with a LOGIN user that is a member of this role (created by
-- the database owner, strong password, SSL). It sees only these views.
create schema if not exists stoma_research_bi;
revoke all on schema stoma_research_bi from public, anon, authenticated;
do $$ begin
  if not exists(select 1 from pg_roles where rolname = 'stoma_research_bi_reader') then create role stoma_research_bi_reader nologin; end if;
end $$;
create or replace view stoma_research_bi.dim_study with (security_barrier) as
  select s.id as study_id, s.title, s.methodology from stoma_research.study s;
create or replace view stoma_research_bi.dim_subject with (security_barrier) as
  select s.study_id, s.id as subject_id, s.research_code,
    case when p.date_of_birth is null then 'Not recorded' else (10 * floor(extract(year from age(coalesce(p.surgery_date, current_date), p.date_of_birth)) / 10))::int || '–' || (10 * floor(extract(year from age(coalesce(p.surgery_date, current_date), p.date_of_birth)) / 10) + 9)::int end as age_band_at_first_surgery,
    case when p.sex ilike 'f%' then 'Female' when p.sex ilike 'm%' then 'Male' else 'Not recorded' end as sex
  from stoma_research.subject s join stoma_research.identity_map im on im.study_id = s.study_id and im.subject_id = s.id
  left join public.patients p on p.id::text = im.patient_id;
create or replace view stoma_research_bi.dim_code with (security_barrier) as
  select distinct o.kind, coalesce(d.corrected_code, o.code) as code, initcap(replace(coalesce(d.corrected_code, o.code), '_', ' ')) as label
  from stoma_research.observation o join lateral (select x.decision, x.corrected_code from stoma_research.review_decision x where x.observation_id = o.id order by x.revision desc limit 1) d on true
  where d.decision = 'verified';
create or replace view stoma_research_bi.fact_observation with (security_barrier) as
  select o.study_id, o.subject_id, o.kind, coalesce(d.corrected_code, o.code) as code,
    date_trunc('month', coalesce(d.corrected_event_date, o.event_date))::date as event_month,
    o.numeric_value, o.unit, coalesce(d.corrected_stoma_uid, o.stoma_uid) is not null as stoma_attributed
  from stoma_research.observation o
  join lateral (select x.decision, x.corrected_code, x.corrected_event_date, x.corrected_stoma_uid from stoma_research.review_decision x where x.observation_id = o.id order by x.revision desc limit 1) d on true
  where d.decision = 'verified';
create or replace view stoma_research_bi.dim_month with (security_barrier) as
  select m::date as month_start, extract(year from m)::int as year, extract(quarter from m)::int as quarter, extract(month from m)::int as month, to_char(m, 'Mon YYYY') as label
  from generate_series(date '2015-01-01', date_trunc('month', current_date), interval '1 month') m;
-- Aggregate with small-cell suppression (counts under 5 are withheld).
create or replace view stoma_research_bi.agg_findings_by_year with (security_barrier) as
  select study_id, kind, code, extract(year from event_month)::int as year,
    case when count(distinct subject_id) >= 5 then count(distinct subject_id) end as subjects,
    count(distinct subject_id) < 5 as suppressed
  from stoma_research_bi.fact_observation where event_month is not null group by study_id, kind, code, extract(year from event_month);
revoke all on all tables in schema stoma_research_bi from public, anon, authenticated;
grant usage on schema stoma_research_bi to stoma_research_bi_reader;
grant select on all tables in schema stoma_research_bi to stoma_research_bi_reader;

commit;
