-- Stoma Care Connect — live storage (Phase 3) with pilot / rollout switch (Phases 4–5).
-- Adds NEW tables only (connect_*); no existing table or patient record is changed.
-- Access: Jason always; other nurses only when Jason adds them as members AND the
-- rollout switch allows it (owner → pilot → all). Starts as 'owner' (Jason only).
-- CommCare roles are deliberately NOT allowed here: the patients table is readable by
-- every signed-in account, so CommCare nurses must not get accounts in this project.
-- Safe to run more than once. Run each line in the Supabase SQL editor, in order.
create table if not exists public.connect_members (user_id uuid primary key references auth.users(id) on delete cascade, display_name text not null check (length(btrim(display_name)) between 1 and 120), role text not null check (role in ('stoma_admin','stoma_nurse','auditor')), pilot boolean not null default false, active boolean not null default true, added_at timestamptz not null default now(), added_by uuid default auth.uid());
create table if not exists public.connect_settings (id int primary key default 1 check (id=1), rollout text not null default 'owner' check (rollout in ('owner','pilot','all')), updated_at timestamptz not null default now(), updated_by uuid default auth.uid());
insert into public.connect_settings (id) values (1) on conflict (id) do nothing;
create table if not exists public.connect_patient_files (patient_id uuid primary key references public.patients(id) on delete cascade, record jsonb not null default '{}'::jsonb, version int not null default 1, created_at timestamptz not null default now(), created_by uuid default auth.uid(), updated_at timestamptz not null default now(), updated_by uuid default auth.uid());
create table if not exists public.connect_episodes (id uuid primary key, ref text not null unique check (ref ~ '^COM-[0-9]{4}-[0-9]{6}$'), patient_id uuid not null references public.patients(id) on delete cascade, category text not null, status text not null check (status in ('draft','submitted','under_review','awaiting_info','advice_issued','monitoring','resolved','escalated','reopened')), record jsonb not null, version int not null default 1, created_at timestamptz not null default now(), created_by uuid default auth.uid(), updated_at timestamptz not null default now(), updated_by uuid default auth.uid());
create index if not exists connect_episodes_patient_idx on public.connect_episodes (patient_id);
create table if not exists public.connect_audit (id bigint generated always as identity primary key, at timestamptz not null default now(), user_id uuid not null default auth.uid(), action text not null, target text, detail text, entry jsonb not null default '{}'::jsonb);
create index if not exists connect_audit_at_idx on public.connect_audit (at desc);
create or replace function public.connect_access() returns text language sql stable security definer set search_path = public, pg_catalog as $$ select case when auth.uid() = 'dd084e24-e851-4243-883d-f6404299585c'::uuid then coalesce((select m.role from public.connect_members m where m.user_id = auth.uid() and m.active), 'stoma_admin') else (select m.role from public.connect_members m join public.connect_settings s on s.id = 1 where m.user_id = auth.uid() and m.active and (s.rollout = 'all' or (s.rollout = 'pilot' and m.pilot))) end $$;
create or replace function public.connect_me() returns jsonb language sql stable security definer set search_path = public, pg_catalog as $$ select jsonb_build_object('role', public.connect_access(), 'is_owner', auth.uid() = 'dd084e24-e851-4243-883d-f6404299585c'::uuid, 'display_name', (select m.display_name from public.connect_members m where m.user_id = auth.uid()), 'rollout', (select s.rollout from public.connect_settings s where s.id = 1)) $$;
create or replace function public.connect_add_member(p_email text, p_name text, p_role text, p_pilot boolean) returns uuid language plpgsql security definer set search_path = public, pg_catalog as $$ declare v uuid; begin if auth.uid() is distinct from 'dd084e24-e851-4243-883d-f6404299585c'::uuid then raise exception 'Only Jason can add Stoma Care Connect members.'; end if; select u.id into v from auth.users u where lower(u.email) = lower(btrim(p_email)); if v is null then raise exception 'No Stoma Roster account uses that email.'; end if; insert into public.connect_members (user_id, display_name, role, pilot, active) values (v, btrim(p_name), p_role, coalesce(p_pilot, false), true) on conflict (user_id) do update set display_name = excluded.display_name, role = excluded.role, pilot = excluded.pilot, active = true; return v; end $$;
create or replace function public.connect_guard_update() returns trigger language plpgsql set search_path = public, pg_catalog as $$ begin if NEW.version is distinct from OLD.version + 1 then raise exception 'connect_conflict: someone else changed this record. Reload and try again.'; end if; if NEW.created_at is distinct from OLD.created_at or NEW.created_by is distinct from OLD.created_by then raise exception 'The creation details of a Connect record cannot be changed.'; end if; if TG_TABLE_NAME = 'connect_episodes' and (NEW.ref is distinct from OLD.ref or NEW.patient_id is distinct from OLD.patient_id) then raise exception 'An episode keeps its reference and patient.'; end if; NEW.updated_at := now(); NEW.updated_by := auth.uid(); return NEW; end $$;
create or replace function public.connect_audit_guard() returns trigger language plpgsql set search_path = public, pg_catalog as $$ begin if TG_OP = 'INSERT' then NEW.at := now(); NEW.user_id := auth.uid(); return NEW; end if; raise exception 'The Stoma Care Connect audit trail cannot be changed or deleted.'; end $$;
drop trigger if exists connect_patient_files_guard on public.connect_patient_files;
create trigger connect_patient_files_guard before update on public.connect_patient_files for each row execute function public.connect_guard_update();
drop trigger if exists connect_episodes_guard on public.connect_episodes;
create trigger connect_episodes_guard before update on public.connect_episodes for each row execute function public.connect_guard_update();
drop trigger if exists connect_audit_guard on public.connect_audit;
create trigger connect_audit_guard before insert or update or delete on public.connect_audit for each row execute function public.connect_audit_guard();
alter table public.connect_members enable row level security;
alter table public.connect_settings enable row level security;
alter table public.connect_patient_files enable row level security;
alter table public.connect_episodes enable row level security;
alter table public.connect_audit enable row level security;
revoke all on public.connect_members, public.connect_settings, public.connect_patient_files, public.connect_episodes, public.connect_audit from anon;
grant select, insert, update, delete on public.connect_members to authenticated;
grant select, update on public.connect_settings to authenticated;
grant select, insert, update on public.connect_patient_files, public.connect_episodes to authenticated;
grant select, insert on public.connect_audit to authenticated;
revoke all on function public.connect_access(), public.connect_me(), public.connect_add_member(text, text, text, boolean) from public, anon;
grant execute on function public.connect_access(), public.connect_me(), public.connect_add_member(text, text, text, boolean) to authenticated;
drop policy if exists connect_members_read on public.connect_members;
create policy connect_members_read on public.connect_members for select to authenticated using (public.connect_access() is not null or user_id = auth.uid());
drop policy if exists connect_members_owner on public.connect_members;
create policy connect_members_owner on public.connect_members for all to authenticated using (auth.uid() = 'dd084e24-e851-4243-883d-f6404299585c'::uuid) with check (auth.uid() = 'dd084e24-e851-4243-883d-f6404299585c'::uuid);
drop policy if exists connect_settings_read on public.connect_settings;
create policy connect_settings_read on public.connect_settings for select to authenticated using (public.connect_access() is not null);
drop policy if exists connect_settings_owner on public.connect_settings;
create policy connect_settings_owner on public.connect_settings for update to authenticated using (auth.uid() = 'dd084e24-e851-4243-883d-f6404299585c'::uuid) with check (auth.uid() = 'dd084e24-e851-4243-883d-f6404299585c'::uuid);
drop policy if exists connect_files_read on public.connect_patient_files;
create policy connect_files_read on public.connect_patient_files for select to authenticated using (public.connect_access() is not null);
drop policy if exists connect_files_insert on public.connect_patient_files;
create policy connect_files_insert on public.connect_patient_files for insert to authenticated with check (public.connect_access() in ('stoma_admin','stoma_nurse'));
drop policy if exists connect_files_update on public.connect_patient_files;
create policy connect_files_update on public.connect_patient_files for update to authenticated using (public.connect_access() in ('stoma_admin','stoma_nurse')) with check (public.connect_access() in ('stoma_admin','stoma_nurse'));
drop policy if exists connect_episodes_read on public.connect_episodes;
create policy connect_episodes_read on public.connect_episodes for select to authenticated using (public.connect_access() is not null);
drop policy if exists connect_episodes_insert on public.connect_episodes;
create policy connect_episodes_insert on public.connect_episodes for insert to authenticated with check (public.connect_access() in ('stoma_admin','stoma_nurse'));
drop policy if exists connect_episodes_update on public.connect_episodes;
create policy connect_episodes_update on public.connect_episodes for update to authenticated using (public.connect_access() in ('stoma_admin','stoma_nurse')) with check (public.connect_access() in ('stoma_admin','stoma_nurse'));
drop policy if exists connect_audit_read on public.connect_audit;
create policy connect_audit_read on public.connect_audit for select to authenticated using (public.connect_access() is not null);
drop policy if exists connect_audit_insert on public.connect_audit;
create policy connect_audit_insert on public.connect_audit for insert to authenticated with check (public.connect_access() in ('stoma_admin','stoma_nurse'));
insert into public.connect_members (user_id, display_name, role) select id, 'Jason Fenech', 'stoma_admin' from auth.users where id = 'dd084e24-e851-4243-883d-f6404299585c'::uuid on conflict (user_id) do nothing;
do $$ begin alter publication supabase_realtime add table public.connect_episodes; exception when duplicate_object or undefined_object then null; end $$;
notify pgrst, 'reload schema';
