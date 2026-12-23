-- =============================================================================
-- Temporary patients on the Handover: someone the team is seeing who is not in
-- the Patient Registry and should not be added to it.
--
-- HOW TO RUN: Supabase Dashboard -> SQL Editor -> New query -> paste ALL of
-- this -> Run. Safe to re-run. It adds ONE new table and changes nothing that
-- is already there: patients, admissions and saved encounters are not touched.
-- Each command is on ONE line on purpose, so it can be pasted safely on a phone.
--
-- They are kept apart from the patients table on purpose: the registry, the
-- searches, the counts and the reports read patients only, so a temporary
-- patient can never turn up in any of them.
--
-- Signed-in clinic staff can add one, change it and take it off the Handover.
-- Taking off deletes nothing: the row stays here, and the page Temporary
-- Patients lists everyone ever added. Who did it, and when, comes from the
-- server, never from the page.
-- =============================================================================

create table if not exists public.handover_temporary_patients (id uuid primary key default gen_random_uuid(), surname text not null check (length(btrim(surname)) between 1 and 80), first_name text not null default '' check (length(first_name) <= 80), id_card text not null default '' check (length(id_card) <= 40), ward text not null default '' check (length(ward) <= 60), bed text not null default '' check (length(bed) <= 20), notes text not null default '' check (length(notes) <= 8000), created_at timestamptz not null default now(), created_by uuid not null, created_by_email text not null, created_by_name text not null, updated_at timestamptz not null default now(), updated_by_name text not null, removed_at timestamptz, removed_by_name text not null default '', removed_reason text not null default '' check (removed_reason in ('','taken_off','registered')), check ((removed_at is null) = (removed_reason = '')));
create index if not exists handover_temporary_patients_removed on public.handover_temporary_patients (removed_at);

-- Signs every change: who added the row, who changed it last, who took it off.
create or replace function public.handover_temporary_sign() returns trigger language plpgsql security invoker set search_path = '' as $fn$ declare v_email text := lower(coalesce(auth.jwt()->>'email','')); v_name text; begin if auth.uid() is null or v_email = '' or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then raise exception 'Sign in to change the Handover.' using errcode = '42501'; end if; v_name := initcap(regexp_replace(split_part(v_email,'@',1),'[._-]+',' ','g')); new.surname := btrim(coalesce(new.surname,'')); new.first_name := btrim(coalesce(new.first_name,'')); new.id_card := upper(btrim(coalesce(new.id_card,''))); new.ward := upper(btrim(coalesce(new.ward,''))); new.bed := btrim(coalesce(new.bed,'')); new.notes := btrim(coalesce(new.notes,''), E' \t\r\n'); if tg_op = 'INSERT' then new.created_at := clock_timestamp(); new.created_by := auth.uid(); new.created_by_email := v_email; new.created_by_name := v_name; new.removed_at := null; new.removed_by_name := ''; new.removed_reason := ''; else new.id := old.id; new.created_at := old.created_at; new.created_by := old.created_by; new.created_by_email := old.created_by_email; new.created_by_name := old.created_by_name; if new.removed_at is null then new.removed_by_name := ''; new.removed_reason := ''; elsif old.removed_at is null then new.removed_at := clock_timestamp(); new.removed_by_name := v_name; if new.removed_reason = '' then new.removed_reason := 'taken_off'; end if; else new.removed_at := old.removed_at; new.removed_by_name := old.removed_by_name; new.removed_reason := old.removed_reason; end if; end if; new.updated_at := clock_timestamp(); new.updated_by_name := v_name; return new; end $fn$;
revoke all on function public.handover_temporary_sign() from public, anon, authenticated;
drop trigger if exists handover_temporary_sign on public.handover_temporary_patients;
create trigger handover_temporary_sign before insert or update on public.handover_temporary_patients for each row execute function public.handover_temporary_sign();

-- Signed-in clinic staff only, not anonymous sessions: read, add and change.
-- Nobody can delete one from the app.
alter table public.handover_temporary_patients enable row level security;
revoke all on public.handover_temporary_patients from public, anon, authenticated;
grant select, insert, update on public.handover_temporary_patients to authenticated;
drop policy if exists handover_temporary_read on public.handover_temporary_patients;
create policy handover_temporary_read on public.handover_temporary_patients for select to authenticated using ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));
drop policy if exists handover_temporary_add on public.handover_temporary_patients;
create policy handover_temporary_add on public.handover_temporary_patients for insert to authenticated with check ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));
drop policy if exists handover_temporary_change on public.handover_temporary_patients;
create policy handover_temporary_change on public.handover_temporary_patients for update to authenticated using ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false)) with check ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false));

-- The audit trail records these changes like the others (only where the audit
-- trail's restore is already installed).
do $do$ begin if to_regprocedure('clinic_private.capture_recovery()') is not null then execute 'drop trigger if exists clinic_audit_capture_delete on public.handover_temporary_patients'; execute 'create trigger clinic_audit_capture_delete before delete on public.handover_temporary_patients for each row execute function clinic_private.capture_recovery(''id'')'; execute 'drop trigger if exists clinic_audit_capture on public.handover_temporary_patients'; execute 'create trigger clinic_audit_capture after insert or update on public.handover_temporary_patients for each row execute function clinic_private.capture_recovery(''id'')'; end if; end $do$;

-- A colleague's open Handover shows the change by itself (only where the clinic's live updates are already on).
do $do$ begin if to_regprocedure('clinic_private.notify_realtime()') is not null then execute 'drop trigger if exists clinic_realtime_changed on public.handover_temporary_patients'; execute 'create trigger clinic_realtime_changed after insert or update or delete on public.handover_temporary_patients for each statement execute function clinic_private.notify_realtime()'; end if; end $do$;

notify pgrst, 'reload schema';

-- Check: should list the new table with its row count, 0 the first time.
select 'handover_temporary_patients' as table_name, count(*) as patients from public.handover_temporary_patients;
