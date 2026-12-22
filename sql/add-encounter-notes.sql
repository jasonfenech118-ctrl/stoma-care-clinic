-- =============================================================================
-- Encounter notes: why a patient was not seen on a day, and addenda (something
-- learnt after a review was saved, or after the discharge).
--
-- HOW TO RUN: Supabase Dashboard -> SQL Editor -> New query -> paste ALL of
-- this -> Run. Safe to re-run. It adds ONE new table and changes nothing that
-- is already there: patients, admissions and saved encounters are not touched.
-- Each command is on ONE line on purpose, so it can be pasted safely on a phone.
--
-- A note can be added and read by signed-in clinic staff. Nobody can edit or
-- delete one from the app: a mistake is marked "entered in error" with a
-- reason, by adding a second note that points to it. The nurse's name and the
-- time come from the server, never from the page.
-- =============================================================================

create table if not exists public.encounter_notes (id uuid primary key default gen_random_uuid(), patient_id uuid not null references public.patients(id) on delete cascade, episode_id uuid not null, encounter_id uuid, kind text not null check (kind in ('not_seen','addendum','entered_in_error')), note_date date not null, note_to date, note_time text not null default '' check (note_time = '' or note_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'), category text not null default '' check (length(category) <= 80), from_who text not null default '' check (length(from_who) <= 200), body text not null default '' check (length(body) <= 8000), corrects_id uuid references public.encounter_notes(id) on delete cascade, created_at timestamptz not null default now(), created_by uuid not null, created_by_email text not null, created_by_name text not null, check (note_to is null or note_to > note_date), check ((kind = 'entered_in_error') = (corrects_id is not null)));
create index if not exists encounter_notes_patient on public.encounter_notes (patient_id, note_date);
create unique index if not exists encounter_notes_marked_once on public.encounter_notes (corrects_id) where corrects_id is not null;

-- Checks and signs every note as it is added. It runs with the nurse's own
-- access, so a note can only be filed on a record that nurse can open. When a
-- deleted patient is restored from the audit trail, their notes come back with
-- the nurse and the time they had.
create or replace function public.encounter_note_sign() returns trigger language plpgsql security invoker set search_path = '' as $fn$ declare v_email text := lower(coalesce(auth.jwt()->>'email','')); v_today date := (clock_timestamp() at time zone 'Europe/Malta')::date; v_old public.encounter_notes%rowtype; v_kept jsonb; begin if auth.uid() is null or v_email = '' or coalesce((auth.jwt()->>'is_anonymous')::boolean, false) then raise exception 'Sign in to add to the record.' using errcode = '42501'; end if; if coalesce(current_setting('clinic.restore_deleted', true), '') <> '' then select r.before_values into v_kept from clinic_private.audit_recovery r join public.audit_log l on l.id = r.audit_id where r.audit_id::text = current_setting('clinic.restore_deleted', true) and r.table_name = 'encounter_notes' and r.operation = 'DELETE' and r.pk_value = new.id::text and l.at >= now() - interval '90 days'; if v_kept is not null then new := jsonb_populate_record(new, v_kept); return new; end if; end if; new.created_at := clock_timestamp(); new.created_by := auth.uid(); new.created_by_email := v_email; new.created_by_name := initcap(regexp_replace(split_part(v_email,'@',1),'[._-]+',' ','g')); new.category := btrim(coalesce(new.category,'')); new.from_who := btrim(coalesce(new.from_who,'')); new.body := btrim(coalesce(new.body,''), E' \t\r\n'); new.note_time := coalesce(new.note_time,''); if new.kind = 'entered_in_error' then select n.* into v_old from public.encounter_notes n where n.id = new.corrects_id and n.patient_id = new.patient_id and n.kind <> 'entered_in_error'; if not found then raise exception 'The note to mark was not found. Refresh and try again.' using errcode = '22023'; end if; if exists (select 1 from public.encounter_notes n where n.corrects_id = new.corrects_id) then raise exception 'This note is already marked as entered in error.' using errcode = '22023'; end if; if new.body = '' then raise exception 'Write why it was entered in error.' using errcode = '22023'; end if; new.episode_id := v_old.episode_id; new.encounter_id := v_old.encounter_id; new.note_date := v_old.note_date; new.note_to := v_old.note_to; new.note_time := ''; new.category := ''; new.from_who := ''; return new; end if; new.corrects_id := null; if not exists (select 1 from public.clinical_records c where c.id = new.episode_id and c.patient_id = new.patient_id and c.kind = 'episode') then raise exception 'This admission was not found on the patient''s record.' using errcode = '22023'; end if; if new.note_date is null or new.note_date < date '2000-01-01' or coalesce(new.note_to, new.note_date) < new.note_date or coalesce(new.note_to, new.note_date) > v_today then raise exception 'Check the date: it cannot be in the future.' using errcode = '22023'; end if; if new.kind = 'not_seen' then new.encounter_id := null; new.note_time := ''; new.from_who := ''; if new.note_to = new.note_date then new.note_to := null; end if; if new.category = '' then raise exception 'Choose why the patient was not seen.' using errcode = '22023'; end if; if new.category = 'Other' and new.body = '' then raise exception 'Write the reason.' using errcode = '22023'; end if; else new.note_to := null; if new.encounter_id is not null and not exists (select 1 from public.encounters e where e.id = new.encounter_id and e.patient_id = new.patient_id::text and e.episode_id = new.episode_id::text) then raise exception 'This review was not found in the admission.' using errcode = '22023'; end if; if new.category = '' then raise exception 'Choose where the information came from.' using errcode = '22023'; end if; if new.body = '' then raise exception 'Write what was said or found.' using errcode = '22023'; end if; end if; return new; end $fn$;
revoke all on function public.encounter_note_sign() from public, anon, authenticated;
drop trigger if exists encounter_note_sign on public.encounter_notes;
create trigger encounter_note_sign before insert on public.encounter_notes for each row execute function public.encounter_note_sign();

-- Signed-in clinic staff only, not anonymous sessions: read and add, never
-- change or delete. A name or time sent by a page is replaced by the server's.
alter table public.encounter_notes enable row level security;
revoke all on public.encounter_notes from public, anon, authenticated;
grant select, insert on public.encounter_notes to authenticated;
drop policy if exists encounter_notes_read on public.encounter_notes;
create policy encounter_notes_read on public.encounter_notes for select to authenticated using ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) and exists (select 1 from public.patients p where p.id = patient_id));
drop policy if exists encounter_notes_add on public.encounter_notes;
create policy encounter_notes_add on public.encounter_notes for insert to authenticated with check ((select auth.uid()) is not null and not coalesce(((select auth.jwt())->>'is_anonymous')::boolean, false) and exists (select 1 from public.patients p where p.id = patient_id));

-- The audit trail records these notes like the rest of the record, so a patient
-- deleted by mistake can still be restored, with their notes (only where the
-- audit trail's restore is already installed). The restore locks each row it
-- puts back, which needs an update permission: it is given on the id alone, and
-- with no policy for changes no note can be changed through it.
do $do$ begin if to_regprocedure('clinic_private.capture_recovery()') is not null then execute 'drop trigger if exists clinic_audit_capture_delete on public.encounter_notes'; execute 'create trigger clinic_audit_capture_delete before delete on public.encounter_notes for each row execute function clinic_private.capture_recovery(''id'')'; execute 'drop trigger if exists clinic_audit_capture on public.encounter_notes'; execute 'create trigger clinic_audit_capture after insert on public.encounter_notes for each row execute function clinic_private.capture_recovery(''id'')'; execute 'grant update (id) on public.encounter_notes to authenticated'; end if; end $do$;

-- A colleague's open Handover shows a new note by itself (only where the clinic's live updates are already on).
do $do$ begin if to_regprocedure('clinic_private.notify_realtime()') is not null then execute 'drop trigger if exists clinic_realtime_changed on public.encounter_notes'; execute 'create trigger clinic_realtime_changed after insert on public.encounter_notes for each statement execute function clinic_private.notify_realtime()'; end if; end $do$;

notify pgrst, 'reload schema';

-- Check: should list the new table with its row count, 0 the first time.
select 'encounter_notes' as table_name, count(*) as notes from public.encounter_notes;
