-- Staging design only. Requires schema-draft.sql. No production execution.
begin;
create table stoma_research.study_member (
 study_id uuid not null references stoma_research.study(id),
 user_id uuid not null references auth.users(id),
 role text not null check(role in ('reviewer','analyst','administrator')),
 active boolean not null default false,
 primary key(study_id,user_id)
);
alter table stoma_research.observation add column candidate_key text;
create unique index observation_candidate_unique on stoma_research.observation(study_id,candidate_key) where candidate_key is not null;
create table stoma_research.review_decision (
 id uuid primary key default gen_random_uuid(),
 study_id uuid not null, subject_id uuid not null, observation_id uuid not null,
 revision integer not null check(revision>0),
 decision text not null check(decision in ('verified','rejected','uncertain')),
 corrected_code text, corrected_event_date date, corrected_stoma_uid text,
 rationale text not null check(length(trim(rationale)) between 1 and 2000),
 reviewer_id uuid not null references auth.users(id),
 reviewed_at timestamptz not null default now(),
 foreign key(study_id,subject_id,observation_id) references stoma_research.observation(study_id,subject_id,id),
 foreign key(study_id,reviewer_id) references stoma_research.study_member(study_id,user_id),
 unique(observation_id,revision)
);
create table stoma_research.audit_event (
 id uuid primary key default gen_random_uuid(),
 study_id uuid not null references stoma_research.study(id),
 actor_id uuid not null references auth.users(id),
 action text not null check(action in ('import','review','membership_change','export','access')),
 object_id uuid, occurred_at timestamptz not null default now()
);
alter table stoma_research.study_member enable row level security;
alter table stoma_research.review_decision enable row level security;
alter table stoma_research.audit_event enable row level security;
revoke all on all tables in schema stoma_research from public, anon, authenticated;
-- Defense in depth: no direct client grants. Future trusted server must authenticate
-- the actor, verify active study membership and reviewer role, lock observation,
-- allocate next revision and insert decision plus audit event in one transaction.
-- Candidate keys must be derived server-side from validated source provenance.
-- Never grant UPDATE/DELETE on decision or audit tables to application roles.
-- Analyst exports must use latest approved decision, exclude source IDs and identity map,
-- and be separately approved. Retention and privileged administrator access need review.
commit;
