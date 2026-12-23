-- READ-ONLY CHECK. Changes nothing, reads no patient data. Run in the Supabase SQL editor.
-- Lists every table that somebody who is NOT signed in (anyone holding the public website key) can reach,
-- and what they could do there. "No rows" means that nobody can. Only table names are shown.
select c.relname as table_name, string_agg(a.what, ', ' order by a.what) as without_signing_in
from pg_class c join pg_namespace n on n.oid = c.relnamespace
cross join (values ('SELECT','r','read'),('INSERT','a','add'),('UPDATE','w','change'),('DELETE','d','delete')) a(privilege, cmd, what)
where n.nspname = 'public' and c.relkind in ('r','p') and has_table_privilege('anon', c.oid, a.privilege)
 and (not c.relrowsecurity or exists (select 1 from pg_policy p where p.polrelid = c.oid and p.polpermissive and p.polcmd::text in ('*', a.cmd)
  and (0 = any(p.polroles) or (select oid from pg_roles where rolname = 'anon') = any(p.polroles))
  and coalesce(pg_get_expr(case when a.cmd = 'a' then coalesce(p.polwithcheck, p.polqual) else p.polqual end, p.polrelid), 'true') = 'true'))
group by c.relname order by c.relname;
