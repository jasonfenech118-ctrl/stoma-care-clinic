-- Disposable test database only: the parts of Supabase the research platform
-- relies on (roles, auth.users, auth.uid() from the signed-in session) and the
-- clinical tables it reads, with synthetic columns. Never run on Supabase.
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin; end if;
end $$;
create schema if not exists auth;
create table if not exists auth.users(id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema auth to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
create table if not exists public.patients(id uuid primary key, first_name text, surname text, id_card text, date_of_birth date, sex text, surgery_date date);
create table if not exists public.clinical_records(id uuid primary key, patient_id uuid, record_date date);
create table if not exists public.patient_history_entries(id uuid primary key, patient_id uuid, category text, entry_date date, title text, result text, updated_at timestamptz default now());
create table if not exists public.encounters(id uuid primary key, patient_id text, encounter_date date);
create table if not exists public.appointments(id uuid primary key, patient_id uuid, appt_date date);
create table if not exists public.siting_sessions(id uuid primary key, patient_id uuid, session_date date);
-- Clinical tables are not readable by the BI role (as on Supabase).
revoke all on all tables in schema public from public;
