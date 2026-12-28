-- =============================================================================
-- My annual report: the tables and graphs a nurse saves from the Annual Report,
-- so that they open on any computer the nurse signs in to.
--
-- HOW TO RUN: Supabase Dashboard -> SQL Editor -> New query -> paste ALL of
-- this -> Run. Safe to re-run. It adds ONE new table and changes nothing that
-- is already there. Each command is on ONE line, so it can be pasted safely.
--
-- It holds totals only, never a patient. Each nurse sees, changes and removes
-- only what they saved themselves.
-- =============================================================================

create table if not exists public.annual_report_saved (id uuid primary key default gen_random_uuid(), owner uuid not null default auth.uid(), key text not null check (length(key) between 1 and 400), position bigint not null default (extract(epoch from clock_timestamp()) * 1000)::bigint, section jsonb not null check (jsonb_typeof(section) = 'object' and length(section::text) <= 600000), saved_at timestamptz not null default now(), unique (owner, key));
alter table public.annual_report_saved enable row level security;
revoke all on public.annual_report_saved from public, anon, authenticated;
grant select, insert, update, delete on public.annual_report_saved to authenticated;
drop policy if exists annual_report_saved_own on public.annual_report_saved;
create policy annual_report_saved_own on public.annual_report_saved for all to authenticated using (owner = (select auth.uid()) and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false)) with check (owner = (select auth.uid()) and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));
notify pgrst, 'reload schema';

-- Check: should show annual_report_saved and true.
select relname as table_name, relrowsecurity as protected from pg_class where oid = 'public.annual_report_saved'::regclass;
