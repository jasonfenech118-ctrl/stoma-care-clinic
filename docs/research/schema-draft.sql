-- Review draft only. Do not execute against production before governance and staging tests.
begin;
create schema stoma_research;
revoke all on schema stoma_research from public, anon, authenticated;
create table stoma_research.study (
 id uuid primary key default gen_random_uuid(), title text not null,
 approval_ref text not null, created_at timestamptz not null default now()
);
create table stoma_research.subject (
 study_id uuid references stoma_research.study(id), id uuid default gen_random_uuid(),
 primary key(study_id,id)
);
-- Identity mapping is deliberately separate from analytical tables.
create table stoma_research.identity_map (
 study_id uuid not null, subject_id uuid not null, patient_id uuid not null,
 primary key(study_id,subject_id), unique(study_id,patient_id),
 foreign key(study_id,subject_id) references stoma_research.subject(study_id,id)
);
create table stoma_research.observation (
 id uuid primary key default gen_random_uuid(), study_id uuid not null, subject_id uuid not null,
 stoma_uid text, kind text not null check(kind in ('clinical_event','treatment_exposure','complication','nursing_intervention','outcome','laboratory')),
 code text not null, event_date date, record_date date, date_precision text,
 numeric_value numeric, unit text,
 verification text not null default 'unverified' check(verification in ('unverified','documented','verified','rejected')),
 reviewed_by uuid, reviewed_at timestamptz,
 check(verification not in ('verified','rejected') or (reviewed_by is not null and reviewed_at is not null)),
 foreign key(study_id,subject_id) references stoma_research.subject(study_id,id),
 unique(study_id,subject_id,id)
);
create table stoma_research.evidence (
 id uuid primary key default gen_random_uuid(), observation_id uuid not null references stoma_research.observation(id),
 source_table text not null check(source_table in ('patients','clinical_records','patient_history_entries','encounters','appointments','siting_sessions')),
 source_id uuid not null, source_version text not null, extraction_rule text not null,
 unique(observation_id,source_table,source_id,source_version,extraction_rule)
);
create table stoma_research.relationship (
 id uuid primary key default gen_random_uuid(), study_id uuid not null, subject_id uuid not null,
 from_id uuid not null, to_id uuid not null, kind text not null check(kind in ('temporal','documented_indication','hypothesis')),
 verification text not null default 'unverified' check(verification in ('unverified','verified','rejected')),
 reviewed_by uuid, reviewed_at timestamptz,
 check(from_id<>to_id), check(verification='unverified' or (reviewed_by is not null and reviewed_at is not null)),
 foreign key(study_id,subject_id,from_id) references stoma_research.observation(study_id,subject_id,id),
 foreign key(study_id,subject_id,to_id) references stoma_research.observation(study_id,subject_id,id),
 unique(from_id,to_id,kind)
);
create index observation_cohort_idx on stoma_research.observation(study_id,kind,code,event_date);
create index evidence_source_idx on stoma_research.evidence(source_table,source_id);
-- Deny by default. No browser, researcher or BI grants until authorization is approved.
alter table stoma_research.study enable row level security;
alter table stoma_research.subject enable row level security;
alter table stoma_research.identity_map enable row level security;
alter table stoma_research.observation enable row level security;
alter table stoma_research.evidence enable row level security;
alter table stoma_research.relationship enable row level security;
revoke all on all tables in schema stoma_research from public, anon, authenticated;
commit;
-- Pending: study membership policies, audit, retention, versioned coding,
-- source reconciliation (encounters.patient_id is text), deduplication keys,
-- approved export views, synthetic tests and security advisors.
