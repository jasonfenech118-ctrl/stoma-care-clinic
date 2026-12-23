-- =============================================================================
-- Restoring a deleted patient brings back everything that went with them
-- =============================================================================
-- Until now the emails, discharge letters, photo entries, pasted hospital records and
-- CommCare files of a deleted patient were not kept in the 90-day recovery journal, and
-- the restore was refused; the appointments deleted just before the patient were left out.
-- From now on they are kept as well, and are restored together with the patient.
--
-- Run after add-audit-restore.sql, audit-record-all-nurses.sql and restrict-audits-to-jason.sql
-- (run this file again if one of those is run again). No patient data is read or changed.
-- Safe to run more than once.

create or replace function clinic_private.capture_recovery()
returns trigger language plpgsql security definer set search_path='' as $$
declare
 children jsonb:='[]'; child record; child_rows jsonb;
 b jsonb; a jsonb; bv jsonb:='{}'; av jsonb:='{}'; item record; aid uuid;
 skipped text[]:='{}'; whole boolean:=coalesce(tg_argv[1],'')='whole'; companion boolean:=false; refs jsonb:='[]'; pname text; pid text; email text;
 ignored text[]:=array['id','created_at','updated_at','created_by','created_by_email','created_by_name','updated_by','updated_by_email','updated_by_name','version','versions'];
begin
 -- Record EVERY signed-in user's change (each nurse can edit the clinic tables,
 -- so each nurse's edits must be traced). Only anonymous writes are skipped.
 if auth.uid() is null then return case when tg_op='DELETE' then old else new end; end if;
 b:=case when tg_op='INSERT' then '{}'::jsonb else to_jsonb(old) end;
 a:=case when tg_op='DELETE' then '{}'::jsonb else to_jsonb(new) end;
 if tg_op='DELETE' then
  for child in select ct.relname,sa.attname,cp.attname as pk
   from pg_catalog.pg_constraint fk join pg_catalog.pg_class ct on ct.oid=fk.conrelid join pg_catalog.pg_namespace ns on ns.oid=ct.relnamespace
   join lateral unnest(fk.conkey,fk.confkey) keys(src,dst) on true
   join pg_catalog.pg_attribute sa on sa.attrelid=ct.oid and sa.attnum=keys.src
   join pg_catalog.pg_attribute da on da.attrelid=tg_relid and da.attnum=keys.dst
   join pg_catalog.pg_index pi on pi.indrelid=ct.oid and pi.indisprimary
   join pg_catalog.pg_attribute cp on cp.attrelid=ct.oid and cp.attnum=any(pi.indkey)
   where fk.confrelid=tg_relid and fk.contype='f' and da.attname=tg_argv[0] and ns.nspname='public'
  loop
   execute format('select coalesce(jsonb_agg(jsonb_build_object(''table'',%L,''id'',%I::text,''field'',%L)),''[]''::jsonb) from public.%I where %I::text=$1',child.relname,child.pk,child.attname,child.relname,child.attname) into child_rows using b->>tg_argv[0];
   children:=children||child_rows;
  end loop;
 end if;
 if tg_op<>'INSERT' then
  for item in select key,value from jsonb_each(b) loop
   if tg_op='UPDATE' and (item.key=any(ignored) or clinic_private.recovery_value(tg_table_name,item.key,item.value) is not distinct from clinic_private.recovery_value(tg_table_name,item.key,a->item.key)) then continue; end if;
   -- No image copies, exports, or large binary/text payloads in the journal.
   if not whole and (tg_table_name in ('siting_images','handover_snapshots') or (item.key ~* '(photo|image|avatar|base64)' and item.value not in ('null'::jsonb,'""'::jsonb)) or octet_length(item.value::text)>262144) then
    skipped:=array_append(skipped,item.key); continue;
   end if;
   bv:=bv||jsonb_build_object(item.key,case when tg_op='UPDATE' then clinic_private.recovery_value(tg_table_name,item.key,item.value) else item.value end);
   if tg_op='UPDATE' then av:=av||jsonb_build_object(item.key,clinic_private.recovery_value(tg_table_name,item.key,a->item.key)); end if;
  end loop;
  if tg_op='UPDATE' and bv='{}' and cardinality(skipped)=0 then return null; end if;
 end if;
 email:=lower(coalesce(auth.jwt()->>'email',''));
 pid:=coalesce((case when tg_op='DELETE' then b else a end)->>'patient_id',case when tg_table_name='patients' then coalesce(a->>tg_argv[0],b->>tg_argv[0]) end,'');
 pname:=concat_ws(' ',coalesce(a->>'first_name',b->>'first_name'),coalesce(a->>'surname',b->>'surname'));
 if pname='' and pid<>'' then select concat_ws(' ',first_name,surname) into pname from public.patients where id::text=pid; companion:=whole and not found; pname:=coalesce(pname,''); end if;
 if whole and tg_op='UPDATE' then companion:=true; end if;   -- companion: went with its patient; the Audit Trail shows the patient's line only
 insert into public.audit_log(at,actor,actor_email,action,entity,entity_id,patient_id,patient_name,summary,details)
 values(clock_timestamp(),initcap(regexp_replace(split_part(email,'@',1),'[._-]+',' ','g')),email,
 case tg_op when 'INSERT' then 'create' when 'DELETE' then 'delete' else 'update' end,
 case when pid<>'' then 'patient' else tg_table_name end,coalesce(a->>tg_argv[0],b->>tg_argv[0]),pid,coalesce(pname,''),
 case when coalesce(current_setting('clinic.restore_source',true),'')<>'' then 'Restored ' else case tg_op when 'INSERT' then 'Added ' when 'DELETE' then 'Deleted ' else 'Edited ' end end||replace(tg_table_name,'_',' '),
 jsonb_build_object('recovery',tg_op<>'INSERT','source_table',tg_table_name,'companion',case when companion then true end,'restore_source',nullif(current_setting('clinic.restore_source',true),''),'fields',
 coalesce((select jsonb_agg(jsonb_build_object('label',replace(key,'_',' '),'value',case when jsonb_typeof(value) in ('string','number','boolean') then left(value #>> '{}',80) else '(updated)' end)) from jsonb_each(av)),'[]'::jsonb))) returning id into aid;
 if tg_op<>'INSERT' then
  select coalesce(jsonb_agg(jsonb_build_object('table',rt.relname,'id',b->>sa.attname)),'[]') into refs
  from pg_catalog.pg_constraint c join pg_catalog.pg_class rt on rt.oid=c.confrelid
  join lateral unnest(c.conkey,c.confkey) as keys(src,dst) on true
  join pg_catalog.pg_attribute sa on sa.attrelid=c.conrelid and sa.attnum=keys.src
  join pg_catalog.pg_attribute da on da.attrelid=c.confrelid and da.attnum=keys.dst
  where c.conrelid=tg_relid and c.contype='f' and da.attname in ('id','name','siting_id') and b->>sa.attname is not null;
  insert into clinic_private.audit_recovery(audit_id,table_name,pk_name,pk_value,operation,before_values,after_values,transaction_id,links,skipped_fields,dependants) values(aid,tg_table_name,tg_argv[0],b->>tg_argv[0],tg_op,bv,av,txid_current(),refs,skipped,children);
 end if;
 return case when tg_op='DELETE' then old else new end;
end;
$$;
revoke all on function clinic_private.capture_recovery() from public,anon,authenticated;

-- Only deletions are kept for these tables, in full ('whole'): nothing is written when a nurse adds or edits.
do $$ declare t text; pk text; begin
 foreach t in array array['patient_history_entries','communication_episode_choices','patient_images','patient_discharge_letters','patient_emails','connect_patient_files','connect_episodes'] loop
  if to_regclass('public.'||t) is null then continue; end if;
  pk:=case t when 'communication_episode_choices' then 'communication_id' when 'connect_patient_files' then 'patient_id' else 'id' end;
  execute format('drop trigger if exists clinic_audit_capture_delete on public.%I',t);
  execute format('create trigger clinic_audit_capture_delete before delete on public.%I for each row execute function clinic_private.capture_recovery(%L,%L)',t,pk,'whole');
 end loop;
 -- An email in the inbox list stays, and forgets the patient it was filed under.
 if to_regclass('public.unfiled_emails') is not null then
  drop trigger if exists clinic_audit_capture_unlink on public.unfiled_emails;
  create trigger clinic_audit_capture_unlink after update of filed_patient_id on public.unfiled_emails for each row when (old.filed_patient_id is not null and new.filed_patient_id is null) execute function clinic_private.capture_recovery('id','whole');
 end if;
end $$;

create or replace function clinic_private.recovery_group(source uuid)
returns setof clinic_private.audit_recovery language sql stable security invoker set search_path='' as $$
 with recursive origin as (
  select r,l.at,l.actor_email from clinic_private.audit_recovery r join public.audit_log l on l.id=r.audit_id where r.audit_id=source and l.at>=now()-interval '90 days'
 ), connected as (
  (select o.r from origin o
  union
  -- The app deletes the appointments (of a fistula patient also the encounters and admissions) just before the patient.
  select b from origin o join public.audit_log l on l.at between o.at-interval '2 minutes' and o.at and l.actor_email=o.actor_email and l.action='delete'
   join clinic_private.audit_recovery b on b.audit_id=l.id
   where (o.r).operation='DELETE' and (o.r).table_name='patients' and b.operation='DELETE'
    and b.table_name in ('appointments','encounters','clinical_records') and b.before_values->>'patient_id'=(o.r).pk_value)
  union
  select next from connected x join clinic_private.audit_recovery next on next.transaction_id=(x.r).transaction_id
   join public.audit_log l on l.id=next.audit_id and l.at>=now()-interval '90 days'
  where ((x.r).operation='DELETE' or next.operation='DELETE') and (
   next.links @> jsonb_build_array(jsonb_build_object('table',(x.r).table_name,'id',(x.r).pk_value)) or
   (x.r).links @> jsonb_build_array(jsonb_build_object('table',next.table_name,'id',next.pk_value)))
 ) select (r).* from connected;
$$;
revoke all on function clinic_private.recovery_group(uuid) from public,anon;
grant execute on function clinic_private.recovery_group(uuid) to authenticated;

-- What went with a deleted record and was not kept (deleted before this file was run).
-- patient_email_senders only helps to suggest a patient for an email: it fills itself again.
create or replace function clinic_private.recovery_missing(source uuid)
returns setof jsonb language sql stable security invoker set search_path='' as $$
 with members as materialized (select * from clinic_private.recovery_group(source))
 select distinct d.value-'field' from members r cross join lateral jsonb_array_elements(r.dependants) d
 where r.operation='DELETE' and d.value->>'table'<>'patient_email_senders'
  and not exists(select 1 from members m where m.table_name=d.value->>'table' and m.pk_value=d.value->>'id' and (m.operation='DELETE' or m.before_values ? (d.value->>'field')));
$$;
revoke all on function clinic_private.recovery_missing(uuid) from public,anon;
grant execute on function clinic_private.recovery_missing(uuid) to authenticated;

create or replace function public.audit_restore_preview(source uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare lost jsonb; r clinic_private.audit_recovery; rows jsonb:='[]'; cur jsonb; fields jsonb; k text; selectable boolean; reason text;
begin
 if auth.uid() is null or not private.is_clinic_member() then raise exception 'Clinic sign-in required.' using errcode='42501'; end if;
 if not exists(select 1 from clinic_private.audit_recovery initial_recovery join public.audit_log l on l.id=initial_recovery.audit_id where initial_recovery.audit_id=source and l.at>=now()-interval '90 days') then raise exception 'This change has no recovery data, or its 90-day recovery period has expired.'; end if;
 for r in select * from clinic_private.recovery_group(source) loop
  execute format('select to_jsonb(t) from public.%I t where %I::text=$1',r.table_name,r.pk_name) into cur using r.pk_value;
  fields:='[]';
  for k in select jsonb_object_keys(r.before_values) loop
   reason:=null;
   if r.operation='UPDATE' then
    if cur is null then reason:='The record has since been deleted.';
    elsif clinic_private.recovery_value(r.table_name,k,cur->k)=r.before_values->k then reason:='Already restored.';
    elsif clinic_private.recovery_value(r.table_name,k,cur->k) is distinct from r.after_values->k then reason:='Changed again since this entry.';
    elsif exists(select 1 from clinic_private.audit_recovery later join public.audit_log ll on ll.id=later.audit_id join public.audit_log original on original.id=r.audit_id where later.table_name=r.table_name and later.pk_value=r.pk_value and later.audit_id<>r.audit_id and later.sequence>r.sequence and later.before_values ? k) then reason:='A later change exists for this field.';
    end if;
   elsif cur is not null then reason:='This ID already exists; it will not be overwritten.'; end if;
   fields:=fields||jsonb_build_array(jsonb_build_object('key',k,'before',r.before_values->k,'after',r.after_values->k,'current',clinic_private.recovery_value(r.table_name,k,cur->k),'available',reason is null,'reason',reason));
  end loop;
  -- Large/binary deleted records cannot be reconstructed exactly.
  selectable:=not(r.operation='DELETE' and cardinality(r.skipped_fields)>0);
  rows:=rows||jsonb_build_array(jsonb_build_object('audit_id',r.audit_id,'table',r.table_name,'id',r.pk_value,'operation',r.operation,'fields',fields,'skipped',r.skipped_fields,'available',selectable,'versioned',r.table_name in ('encounters','patient_communications')));
 end loop;
 select coalesce(jsonb_object_agg(m.t,m.n),'{}') into lost from (select x.missing->>'table' as t,count(*) as n from clinic_private.recovery_missing(source) x(missing) group by 1) m;
 return jsonb_build_object('source',source,'records',rows,'missing',lost,'retention_days',90);
end;
$$;
revoke all on function public.audit_restore_preview(uuid) from public,anon;
grant execute on function public.audit_restore_preview(uuid) to authenticated;

create or replace function public.audit_restore_apply(source uuid, selected_fields text[], reason text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r clinic_private.audit_recovery; original clinic_private.audit_recovery; cur jsonb; patch jsonb; k text; assignments text; cols text; pending uuid[]; done_ids uuid[]:='{}'; next_pending uuid[]; progress boolean; a jsonb; vers jsonb; n integer; email text; saved timestamptz:=clock_timestamp(); restored integer:=0;
begin
 if auth.uid() is null or not private.is_clinic_member() then raise exception 'Clinic sign-in required.' using errcode='42501'; end if;
 if length(trim(coalesce(reason,'')))<3 or length(reason)>1000 then raise exception 'Enter a reason for this restoration (3–1000 characters).'; end if;
 select r0.* into original from clinic_private.audit_recovery r0 join public.audit_log l on l.id=r0.audit_id where r0.audit_id=source and l.at>=now()-interval '90 days';
 if not found then raise exception 'Recovery data is unavailable or expired.'; end if;
 -- Serialize restores for this transaction group, then lock actual target rows.
 perform pg_advisory_xact_lock(original.transaction_id);
 perform set_config('clinic.restore_source',source::text,true);
 email:=lower(coalesce(auth.jwt()->>'email',''));
 if original.operation='DELETE' then
  if not('restore-without-missing'=any(coalesce(selected_fields,'{}'))) and exists(select 1 from clinic_private.recovery_missing(source)) then raise exception 'A related recovery entry is missing or expired. No records were restored.'; end if;
  select array_agg(audit_id) into pending from clinic_private.recovery_group(source) where operation='DELETE';
  while cardinality(pending)>0 loop
   progress:=false; next_pending:='{}';
   foreach source in array pending loop
    select * into r from clinic_private.audit_recovery where audit_id=source;
    if exists(select 1 from clinic_private.audit_recovery parent where parent.audit_id=any(pending) and not(parent.audit_id=any(done_ids)) and parent.audit_id<>r.audit_id and r.links @> jsonb_build_array(jsonb_build_object('table',parent.table_name,'id',parent.pk_value))) then next_pending:=array_append(next_pending,source); continue; end if;
    if cardinality(r.skipped_fields)>0 then raise exception 'The deleted % record contains excluded photograph/export/large fields and cannot be restored exactly.',r.table_name; end if;
    execute format('select to_jsonb(t) from public.%I t where %I::text=$1 for update',r.table_name,r.pk_name) into cur using r.pk_value;
    if cur is not null then raise exception 'A % record already uses this ID. No records were restored.',r.table_name; end if;
    cols:=(select string_agg(format('%I',key),',') from jsonb_object_keys(r.before_values) key);
    begin
     perform set_config('clinic.restore_deleted',r.audit_id::text,true);
     execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I,$1)',r.table_name,cols,cols,r.table_name) using r.before_values;
     done_ids:=array_append(done_ids,source); restored:=restored+1; progress:=true;
    exception when foreign_key_violation then next_pending:=array_append(next_pending,source);
    end;
   end loop;
   if not progress then raise exception 'A required related record is missing or outside the recovery period. No records were restored.'; end if;
   pending:=next_pending;
  end loop;
 end if;
 for r in select * from clinic_private.recovery_group(original.audit_id) where operation='UPDATE' order by table_name,pk_value loop
  execute format('select to_jsonb(t) from public.%I t where %I::text=$1 for update',r.table_name,r.pk_name) into cur using r.pk_value;
  if cur is null then raise exception 'The % record has since been deleted.',r.table_name; end if;
  patch:='{}';
  if original.operation='UPDATE' and r.audit_id<>original.audit_id then raise exception 'This change belongs to a related deletion. Restore the deleted parent entry instead.'; end if;
  for k in select jsonb_object_keys(r.before_values) loop
   if original.operation='UPDATE' and not(k=any(coalesce(selected_fields,'{}'))) then continue; end if;
   if clinic_private.recovery_value(r.table_name,k,cur->k)=r.before_values->k then continue; end if;
   if clinic_private.recovery_value(r.table_name,k,cur->k) is distinct from r.after_values->k then raise exception '% has changed again. Refresh the preview; nothing was overwritten.',replace(k,'_',' '); end if;
   if exists(select 1 from clinic_private.audit_recovery later join public.audit_log ll on ll.id=later.audit_id join public.audit_log firstlog on firstlog.id=r.audit_id where later.table_name=r.table_name and later.pk_value=r.pk_value and later.audit_id<>r.audit_id and later.sequence>r.sequence and later.before_values ? k) then raise exception 'A later change exists for %. Restore that later entry first.',k; end if;
   patch:=patch||jsonb_build_object(k,r.before_values->k);
  end loop;
  if original.operation='UPDATE' and exists(select 1 from unnest(coalesce(selected_fields,'{}')) key where not(r.before_values ? key)) then raise exception 'Invalid field selection.'; end if;
  -- A signed encounter correction appends a version; it never rewinds history.
  if r.table_name='encounters' and patch<>'{}' then
   if (r.before_values ? 'assessment' and not('assessment'=any(selected_fields))) or (r.before_values ? 'nursing_report' and not('nursing_report'=any(selected_fields))) then raise exception 'Select the encounter assessment and nursing report together.'; end if;
   a:=coalesce(patch->'assessment',cur->'assessment','{}'); vers:=coalesce(cur->'assessment'->'versions','[]');
   if jsonb_array_length(vers)=0 then vers:=jsonb_build_array(jsonb_build_object('version',1,'saved_at',cur->'created_at','author_email',cur->'created_by_email','author_name',cur->'created_by_name','snapshot',coalesce(cur->'assessment'->'snapshot',cur->'assessment'),'report',cur->'nursing_report')); end if;
   select coalesce(max((v->>'version')::integer),0)+1 into n from jsonb_array_elements(vers) v;
   a:=a||jsonb_build_object('current_version',n,'versions',vers||jsonb_build_array(jsonb_build_object('version',n,'saved_at',saved,'author_email',email,'author_name',initcap(regexp_replace(split_part(email,'@',1),'[._-]+',' ','g')),'snapshot',a->'snapshot','report',coalesce(patch->>'nursing_report',cur->>'nursing_report'),'restoration_reason',reason)));
   patch:=patch||jsonb_build_object('assessment',a);
  end if;
  if patch='{}' then continue; end if;
  assignments:=(select string_agg(format('%I=x.%I',key,key),',') from jsonb_object_keys(patch) key);
  execute format('update public.%I t set %s from jsonb_populate_record(null::public.%I,$1) x where t.%I::text=$2',r.table_name,assignments,r.table_name,r.pk_name) using patch,r.pk_value;
  restored:=restored+1;
 end loop;
 if restored=0 then raise exception 'Select an available field to restore. Already-restored values are unchanged.'; end if;
 insert into public.audit_log(actor,actor_email,action,entity,entity_id,patient_id,patient_name,summary,details)
 select initcap(regexp_replace(split_part(email,'@',1),'[._-]+',' ','g')),email,'update',entity,entity_id,patient_id,patient_name,'Restoration: '||trim(reason),jsonb_build_object('restore_source',original.audit_id,'restored_records',restored) from public.audit_log where id=original.audit_id;
 perform set_config('clinic.restore_source','',true); perform set_config('clinic.restore_deleted','',true);
 return jsonb_build_object('restored_records',restored);
end;
$$;
revoke all on function public.audit_restore_apply(uuid,text[],text) from public,anon;
grant execute on function public.audit_restore_apply(uuid,text[],text) to authenticated;

-- A letter or a communication comes back signed by the nurse who wrote it, only while it is being restored from the journal.
create or replace function clinic_private.is_restoring(t text,pk text)
returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from clinic_private.audit_recovery r where r.audit_id::text=nullif(current_setting('clinic.restore_deleted',true),'') and r.operation='DELETE' and r.table_name=t and r.pk_value=pk);
$$;
revoke all on function clinic_private.is_restoring(text,text) from public,anon;
grant execute on function clinic_private.is_restoring(text,text) to authenticated;
do $$ declare t text; begin
 foreach t in array array['patient_discharge_letters','patient_communications'] loop
  if to_regclass('public.'||t) is null then continue; end if;
  execute format('drop policy if exists clinic_restore_deleted on public.%I',t);
  execute format('create policy clinic_restore_deleted on public.%I for insert to authenticated with check ((select private.is_clinic_member()) and clinic_private.is_restoring(%L,id::text))',t,t);
 end loop;
end $$;

notify pgrst, 'reload schema';

select tgrelid::regclass::text as table_name,'kept when deleted' as recovery from pg_trigger where tgname in ('clinic_audit_capture_delete','clinic_audit_capture_unlink') order by 1;
