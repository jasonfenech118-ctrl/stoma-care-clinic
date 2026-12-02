-- READ-ONLY CHECK. Changes nothing. Run in the Supabase SQL editor.
-- Lists every table that a visitor who is NOT signed in (the "anon" role, i.e. anyone holding the public website key) can reach.
-- Patient tables should not appear in either list.
select tablename, policyname, cmd, roles from pg_policies where schemaname = 'public' and 'anon' = any(roles) order by tablename, policyname;
select table_name, string_agg(privilege_type, ', ' order by privilege_type) as privileges from information_schema.role_table_grants where table_schema = 'public' and grantee = 'anon' group by table_name order by table_name;
