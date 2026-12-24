-- =============================================================================
-- Only signed-in nurses can reach the clinic's tables
-- =============================================================================
-- Run ALL of it in the Supabase SQL Editor. Safe to run again.
--   • No patient record is read, changed or deleted.
--   • Signed-in nurses keep exactly what they have: their access is compared before
--     and after, and if anything would differ the script stops and changes nothing.
--   • Tables made later start closed to anybody who is not signed in.
-- There is no undo on purpose: patient tables are never opened to the public.
-- =============================================================================
do $$
declare
  x record; before text; after text;
  nurses constant text := $q$select md5(coalesce(string_agg(can,',' order by can),'')) from (
    select c.oid||w as can from pg_class c cross join unnest(array['SELECT','INSERT','UPDATE','DELETE']) w
     where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m','f') and has_table_privilege('authenticated',c.oid,w)
    union all select 'f'||p.oid from pg_proc p where p.pronamespace='public'::regnamespace and has_function_privilege('authenticated',p.oid,'EXECUTE')) a$q$;
begin
  execute nurses into before;

  -- Tables and lists. What was given to "everyone" is first given to signed-in nurses by name.
  for x in select c.oid::regclass as name, (select string_agg(distinct a.privilege_type,', ') from aclexplode(c.relacl) a where a.grantee=0) as everyone
           from pg_class c where c.relnamespace='public'::regnamespace and c.relkind in ('r','p','v','m','f','S') loop
    begin
      if x.everyone is not null then
        execute format('grant %s on %s to authenticated, service_role',x.everyone,x.name);
        execute format('revoke all on %s from public',x.name);
      end if;
      execute format('revoke all on %s from anon',x.name);
    exception when insufficient_privilege then null;   -- not ours to change: the result below names it if it is open
    end;
  end loop;

  -- Server functions that work with more rights than the person asking.
  for x in select p.oid::regprocedure as name, concat_ws(', ',case when has_function_privilege('authenticated',p.oid,'EXECUTE') then 'authenticated' end,'service_role') as keep
           from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef and has_function_privilege('anon',p.oid,'EXECUTE') loop
    begin
      execute format('grant execute on routine %s to %s',x.name,x.keep);
      execute format('revoke execute on routine %s from public, anon',x.name);
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- Rules that name people who are not signed in, and tables made later.
  for x in select format('%I.%I',schemaname,tablename) as name, policyname as rule, (select string_agg(quote_ident(r),', ') from unnest(roles) r where r<>'anon') as keep
           from pg_policies where schemaname='public' and 'anon'=any(roles) loop
    begin
      if x.keep is not null then execute format('alter policy %I on %s to %s',x.rule,x.name,x.keep); end if;
    exception when insufficient_privilege then null;
    end;
  end loop;
  alter default privileges in schema public revoke all on tables from anon;
  alter default privileges in schema public revoke all on sequences from anon;

  execute nurses into after;
  if before is distinct from after then
    raise exception 'Stopped and nothing was changed: it would have altered what signed-in nurses can do.';
  end if;
end $$;

-- The result should say: None, the number of tables, None, None, the number of accounts.
select 'Tables open without signing in' as "check", coalesce(string_agg(relname,', ' order by relname),'None') as result from pg_class
 where relnamespace='public'::regnamespace and relkind in ('r','p','v','m','f') and has_table_privilege('anon',oid,'select,insert,update,delete')
union all
select 'Tables signed-in nurses can open', count(*)::text from pg_class
 where relnamespace='public'::regnamespace and relkind in ('r','p') and has_table_privilege('authenticated',oid,'select')
union all
select 'Server functions open without signing in', coalesce(string_agg(proname,', ' order by proname),'None') from pg_proc
 where pronamespace='public'::regnamespace and prosecdef and prorettype not in ('trigger'::regtype,'event_trigger'::regtype) and has_function_privilege('anon',oid,'execute')
union all
select 'File folders open without signing in', coalesce((select string_agg(x,', ' order by x) from (select id::text as x from storage.buckets where public
 union all select 'rule '||policyname from pg_policies where schemaname='storage' and tablename='objects' and roles && array['anon','public']::name[]
  and coalesce(qual,'')||coalesce(with_check,'') !~ 'auth\.(uid|jwt|role)') open_files),'None')
union all
select 'Accounts that can sign in', count(*)::text from auth.users;
