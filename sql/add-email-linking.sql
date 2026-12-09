-- =============================================================================
-- Email linking: Unfiled emails tray, remembered patient email addresses, and
-- the ORIGINAL email file kept for every saved email (printable, never a copy).
-- Being tested by the administrators before the move to Dataverse.
--
-- Run sql/add-patient-emails.sql first (it makes public.patient_emails).
--
-- HOW TO RUN: Supabase Dashboard -> SQL Editor -> New query -> paste ALL of
-- this -> Run. Safe to re-run. No existing patient data is read or changed.
-- Each command is on ONE line on purpose, so it can be pasted safely on a phone.
-- =============================================================================

-- 1) The original email file (.eml) of each saved email.
alter table public.patient_emails add column if not exists eml_path text not null default '';

-- 2) Emails dropped in the tray that are not filed yet (or were filed from it).
create table if not exists public.unfiled_emails (id uuid primary key default gen_random_uuid(), message_id text not null default '', eml_path text not null default '', file_name text not null default '', from_text text not null default '', to_text text not null default '', cc_text text not null default '', subject text not null default '', sent_at timestamptz, preview text not null default '', status text not null default 'unfiled' check (status in ('unfiled','filed','discarded')), filed_patient_id uuid references public.patients(id) on delete set null, filed_by_name text not null default '', filed_at timestamptz, created_by uuid default auth.uid(), created_by_name text not null default '', created_at timestamptz not null default now(), check (length(preview) <= 4000 and length(message_id) <= 400));
create unique index if not exists unfiled_emails_message on public.unfiled_emails (message_id) where message_id <> '';
create index if not exists unfiled_emails_status on public.unfiled_emails (status, created_at);

-- 3) Email addresses of patients / relatives, learnt when an email is filed in
--    Patient correspondence. An address is only used to file automatically when
--    it belongs to exactly ONE patient.
create table if not exists public.patient_email_senders (email text not null, patient_id uuid not null references public.patients(id) on delete cascade, last_seen timestamptz not null default now(), times integer not null default 1, primary key (email, patient_id), check (email = lower(email) and length(email) <= 320));

-- Signed-in clinic staff only, not anonymous sessions.
alter table public.unfiled_emails enable row level security;
alter table public.patient_email_senders enable row level security;
revoke all on public.unfiled_emails from public, anon, authenticated;
revoke all on public.patient_email_senders from public, anon, authenticated;
grant select, insert, update, delete on public.unfiled_emails to authenticated;
grant select, insert, update, delete on public.patient_email_senders to authenticated;
drop policy if exists unfiled_emails_rw on public.unfiled_emails;
create policy unfiled_emails_rw on public.unfiled_emails for all to authenticated using ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false)) with check ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));
drop policy if exists patient_email_senders_rw on public.patient_email_senders;
create policy patient_email_senders_rw on public.patient_email_senders for all to authenticated using ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false)) with check ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));

-- 4) A PRIVATE store for the original email files (up to 25 MB each).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values ('patient-emails', 'patient-emails', false, 26214400, array['message/rfc822']) on conflict (id) do update set public = false, file_size_limit = 26214400, allowed_mime_types = array['message/rfc822'];
drop policy if exists patient_emails_files_read on storage.objects;
create policy patient_emails_files_read on storage.objects for select to authenticated using (bucket_id = 'patient-emails' and (select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));
drop policy if exists patient_emails_files_add on storage.objects;
create policy patient_emails_files_add on storage.objects for insert to authenticated with check (bucket_id = 'patient-emails' and (select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));
drop policy if exists patient_emails_files_remove on storage.objects;
create policy patient_emails_files_remove on storage.objects for delete to authenticated using (bucket_id = 'patient-emails' and (select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));

notify pgrst, 'reload schema';

-- Check: should list the two new tables (0 rows the first time) and the private bucket.
select 'unfiled_emails' as name, count(*) as items from public.unfiled_emails union all select 'patient_email_senders', count(*) from public.patient_email_senders union all select 'bucket ' || id, case when public then 1 else 0 end from storage.buckets where id = 'patient-emails';
