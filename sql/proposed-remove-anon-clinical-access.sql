-- PROPOSED — DO NOT RUN until Jason approves, and only after sql/check-anon-access.sql shows these grants are still live.
-- The repository's own SQL (add-clinical-records.sql, run-me-next.sql, add-siting-sessions.sql, add-encounters.sql) gives the "anon" role (not signed in) full access to three clinical tables.
-- This removes access for visitors who are not signed in. Signed-in nurses keep exactly the access they have today. The app always signs in before reading these tables.
-- Test first on a copy (Supabase branch) with the browser tests, then run here. Rollback is at the bottom.
revoke all on table public.clinical_records from anon;
revoke all on table public.siting_sessions from anon;
revoke all on table public.encounters from anon;
alter policy clinical_records_all on public.clinical_records to authenticated;
alter policy siting_sessions_all on public.siting_sessions to authenticated;
alter policy encounters_all on public.encounters to authenticated;
-- ROLLBACK (puts back exactly what the repository SQL set up). Remove the leading "-- " from each line to run it.
-- grant all on table public.clinical_records to anon;
-- grant all on table public.siting_sessions to anon;
-- grant all on table public.encounters to anon;
-- alter policy clinical_records_all on public.clinical_records to anon, authenticated;
-- alter policy siting_sessions_all on public.siting_sessions to anon, authenticated;
-- alter policy encounters_all on public.encounters to public;
