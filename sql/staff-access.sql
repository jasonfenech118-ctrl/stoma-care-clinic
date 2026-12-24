-- =============================================================================
-- Staff access: each person opens the pages Jason ticked, and Jason can add staff
-- =============================================================================
-- Run ALL of it in the Supabase SQL Editor. Safe to run again.
--   • Accounts made until now keep everything they have.
--   • No patient record is read, changed or deleted.
--   • Only Jason's account can add a staff member or change what somebody can open.
-- The ticks are kept on the person's own account, where only the database can change
-- them. An account made after 24 December 2026, 21:00 opens nothing until its pages are ticked.
-- =============================================================================

-- May the person asking open one of these pages?
create or replace function public.clinic_may(pages text[]) returns boolean
language sql stable security definer set search_path='' as $fn$
  select coalesce((select case
      when u.id='dd084e24-e851-4243-883d-f6404299585c'::uuid then true
      when jsonb_typeof(u.raw_app_meta_data->'clinic_pages')='array' then (u.raw_app_meta_data->'clinic_pages') ?| array_append(pages,'all')
      else coalesce(u.created_at<timestamptz '2026-12-24 20:00:00+00',true) end
    from auth.users u where u.id=(select auth.uid())),false);
$fn$;

-- The list on Jason's Staff access page.
create or replace function public.staff_access_list() returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
begin
  if auth.uid() is distinct from 'dd084e24-e851-4243-883d-f6404299585c'::uuid then raise exception 'Only Jason can see staff access.' using errcode='42501'; end if;
  return jsonb_build_object(
    'people',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'email',u.email,'full_name',u.raw_user_meta_data->>'full_name','pages',u.raw_app_meta_data->'clinic_pages',
        'created_at',u.created_at,'last_sign_in_at',u.last_sign_in_at) order by u.email),'[]'::jsonb) from auth.users u where u.email is not null and u.deleted_at is null),
    'rules',(select count(*) from pg_catalog.pg_policies where schemaname='public' and policyname like '%\_staff\_access%'));
end $fn$;

-- What one person can open: page names, or {all}. The database follows it from that moment.
create or replace function public.staff_access_save(p_user uuid,p_pages text[]) returns jsonb
language plpgsql security definer set search_path='' as $fn$
declare jason constant uuid:='dd084e24-e851-4243-883d-f6404299585c'; ticked jsonb; person record;
begin
  if auth.uid() is distinct from jason then raise exception 'Only Jason can change staff access.' using errcode='42501'; end if;
  if p_user=jason then raise exception 'Your own account always opens everything.'; end if;
  if p_pages is null or cardinality(p_pages)>100 or exists(select 1 from unnest(p_pages) p where p is null or p !~ '^[a-z0-9][a-z0-9-]{1,39}$') then raise exception 'The ticks could not be read. Nothing was changed.'; end if;
  select case when 'all'=any(p_pages) then '["all"]'::jsonb else coalesce(jsonb_agg(p order by p),'[]'::jsonb) end into ticked from (select distinct p from unnest(p_pages) p) k;
  update auth.users u set raw_app_meta_data=coalesce(u.raw_app_meta_data,'{}'::jsonb)||jsonb_build_object('clinic_pages',ticked),updated_at=now() where u.id=p_user
    returning u.email,u.raw_user_meta_data->>'full_name' as full_name into person;
  if not found then raise exception 'This account is not there any more. Open the page again.'; end if;
  insert into public.audit_log(actor,actor_email,action,entity,entity_id,patient_name,summary)
    select 'Jason Fenech',u.email,'update','staff-access',p_user::text,coalesce(nullif(btrim(person.full_name),''),person.email),
      case when ticked='["all"]' then 'Can open everything' when ticked='[]' then 'Can open nothing' else 'Can open: '||replace((select string_agg(p,', ' order by p) from jsonb_array_elements_text(ticked) p),'-',' ') end
    from auth.users u where u.id=jason;
  return ticked;
end $fn$;

-- A new staff member: an account that can sign in at once with a first password, which they change when they first sign in.
create or replace function public.staff_access_add(p_name text,p_email text,p_password text,p_pages text[]) returns uuid
language plpgsql security definer set search_path='' as $fn$
declare v_id uuid:=gen_random_uuid(); v_name text:=regexp_replace(btrim(coalesce(p_name,'')),'\s+',' ','g'); v_email text:=lower(btrim(coalesce(p_email,'')));
begin
  if auth.uid() is distinct from 'dd084e24-e851-4243-883d-f6404299585c'::uuid then raise exception 'Only Jason can add a staff member.' using errcode='42501'; end if;
  if length(v_name) not between 3 and 80 then raise exception 'Type the name and surname.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' or length(v_email)>200 then raise exception 'Type the whole email address.'; end if;
  if length(coalesce(p_password,''))<8 or octet_length(p_password)>72 then raise exception 'The first password needs at least 8 letters or numbers.'; end if;
  if exists(select 1 from auth.users u where lower(u.email)=v_email) then raise exception 'There is already an account with this email. Choose the name in the list instead.'; end if;
  insert into auth.users(instance_id,id,aud,role,email,encrypted_password,email_confirmed_at,confirmation_token,recovery_token,email_change_token_new,email_change,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
    values('00000000-0000-0000-0000-000000000000',v_id,'authenticated','authenticated',v_email,extensions.crypt(p_password,extensions.gen_salt('bf',10)),now(),'','','','',
      '{"provider":"email","providers":["email"],"clinic_2027":true}'::jsonb,jsonb_build_object('full_name',v_name,'first_password',true),now(),now());
  insert into auth.identities(provider_id,user_id,identity_data,provider,created_at,updated_at)
    values(v_id::text,v_id,jsonb_build_object('sub',v_id::text,'email',v_email,'email_verified',true,'phone_verified',false),'email',now(),now());
  insert into public.audit_log(actor,actor_email,action,entity,entity_id,patient_name,summary)
    select 'Jason Fenech',u.email,'create','staff-access',v_id::text,v_name,'Added as a staff member' from auth.users u where u.id=auth.uid();
  perform public.staff_access_save(v_id,p_pages);
  return v_id;
end $fn$;

revoke all on function public.clinic_may(text[]),public.staff_access_list(),public.staff_access_save(uuid,text[]),public.staff_access_add(text,text,text,text[]) from public,anon;
grant execute on function public.clinic_may(text[]),public.staff_access_list(),public.staff_access_save(uuid,text[]),public.staff_access_add(text,text,text,text[]) to authenticated;

do $do$
declare x record; d text; said text:='Ready'; cut text:='';
begin
  -- What a page works with opens only to people who have the page. These rules only ever take away: nobody gains anything.
  for x in
    select unnest(string_to_array('patients,appointments,clinical_records,encounters,encounter_notes,clinic_encounter_drafts,patient_communications,communication_episode_choices,'
      ||'patient_discharge_letters,patient_emails,patient_email_senders,unfiled_emails,patient_history_entries,patient_images,siting_sessions,siting_images,operations_no_stoma,'
      ||'handover_snapshots,handover_temporary_patients',',')) as t,'all' as act,'patient-records' as pages
    union all select 'patients','delete','delete-patient'
    union all select 'daily_attendance','all','daily-attendance,attendance-records'
    union all select 'clinic_orders','all','ordering'
    union all select unnest(array['clinic_pending_tasks','clinic_dated_reminders']),'all','bell'
    union all select 'surgical_rotation_current','update','surgical-rotation'
    union all select t,a,'roster,overtime,daily-attendance,attendance-records,cod' from unnest(array['roster','leave_records','bank_staff','bank_staff_assignments']) t,unnest(array['insert','update','delete']) a
  loop
    if to_regclass('public.'||x.t) is null then continue; end if;
    execute format('drop policy if exists %I on public.%I',x.t||'_staff_access_'||x.act,x.t);
    d:=format('((select public.clinic_may(%L::text[])))','{'||x.pages||'}');
    execute format('create policy %I on public.%I as restrictive for %s to authenticated %s',x.t||'_staff_access_'||x.act,x.t,x.act,
      case x.act when 'insert' then 'with check '||d when 'delete' then 'using '||d else 'using '||d||' with check '||d end);
  end loop;

  -- Patient photos and emails (the files themselves).
  begin
    execute 'drop policy if exists clinic_files_staff_access on storage.objects';
    d:='(bucket_id not in (''patient-images'',''patient-emails'') or (select public.clinic_may(''{patient-records}''::text[])))';
    execute 'create policy clinic_files_staff_access on storage.objects as restrictive for all to authenticated using '||d||' with check '||d;
  exception when insufficient_privilege or undefined_table or invalid_schema_name then null;   -- the result below says No
  end;

  -- Two older functions knew the nurses by a fixed list: they follow the ticks, and everybody's changes can be undone.
  begin
    if to_regprocedure('public.patient_documentation_dates(text[])') is not null then
      d:=pg_get_functiondef('public.patient_documentation_dates(text[])'::regprocedure);
      if d like '%private.is\_clinic\_member()%' then execute replace(d,'private.is_clinic_member()','public.clinic_may(''{patient-records}''::text[])'); end if;
    end if;
    if to_regprocedure('clinic_private.capture_recovery()') is not null then
      d:=pg_get_functiondef('clinic_private.capture_recovery()'::regprocedure);
      if d like '%auth.uid() is null or not private.is\_clinic\_member()%' then execute replace(d,'auth.uid() is null or not private.is_clinic_member()','auth.uid() is null'); end if;
    end if;
  exception when insufficient_privilege then null;   -- they stay as they are
  end;

  -- Does adding a staff member work here? Tried with a made-up person, and undone at once.
  begin
    perform set_config('request.jwt.claims','{"sub":"dd084e24-e851-4243-883d-f6404299585c","role":"authenticated"}',true);
    perform public.staff_access_add('Trial Person','trial.person@staff-access.invalid',gen_random_uuid()::text,array['patients']);
    raise exception using errcode='UNDO1',message='undo';
  exception when sqlstate 'UNDO1' then null; when others then said:='Not from the app: '||sqlerrm;
  end;
  perform set_config('clinic.staff_adding',said,false);

  -- Dates saved with a cut-off year before 24 December 2026 (30 Dec 0002): where, and how many. Nothing is changed.
  for x in select c.relname as t,a.attname as col from pg_class c join pg_attribute a on a.attrelid=c.oid where c.relnamespace='public'::regnamespace and c.relkind='r'
      and a.attnum>0 and not a.attisdropped and a.atttypid='date'::regtype order by 1,2 loop
    execute format('select count(*) from public.%I where %I<date ''1000-01-01''',x.t,x.col) into d;
    if d<>'0' then cut:=cut||case when cut='' then '' else ', ' end||replace(x.t||' '||x.col,'_',' ')||': '||d; end if;
  end loop;
  perform set_config('clinic.cut_dates',coalesce(nullif(cut,''),'None'),false);
end $do$;
notify pgrst,'reload schema';

-- The result should start with: Ready, then the number of tables, Yes, and the number of accounts.
select 'Adding a staff member from the app' as "check",coalesce(current_setting('clinic.staff_adding',true),'Not checked') as result
union all
select 'Tables that follow the ticks',count(distinct p.tablename)::text||coalesce(' · not yet: '||nullif(string_agg(distinct p.tablename,', ') filter (where not c.relrowsecurity),''),'')
  from pg_policies p join pg_class c on c.oid=to_regclass('public.'||quote_ident(p.tablename)) where p.schemaname='public' and p.policyname like '%\_staff\_access\_%'
union all
select 'Patient photos and emails follow the ticks',case when exists(select 1 from pg_policies where schemaname='storage' and policyname='clinic_files_staff_access') then 'Yes' else 'No' end
union all
select 'Accounts that can sign in',count(*)::text from auth.users
union all
select 'Dates saved with a cut-off year',coalesce(current_setting('clinic.cut_dates',true),'Not checked');
