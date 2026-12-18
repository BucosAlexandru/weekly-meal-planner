-- V3-F3 · STEP 3 · POST-CHECK (read only). Run after 02.
-- Expected: 5 tables, all with RLS on; anon and authenticated have NO privilege
-- on any of them; 29 pc_* functions; anon may execute none of them;
-- authenticated may execute exactly the 18 listed in the migration.
select tablename, rowsecurity from pg_tables where schemaname = 'public'
   and tablename in ('pro_links', 'pro_link_consents', 'pro_plans', 'pro_marks', 'pro_access_log') order by 1;
select grantee, table_name, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and grantee in ('anon', 'authenticated')
   and table_name in ('pro_links', 'pro_link_consents', 'pro_plans', 'pro_marks', 'pro_access_log');   -- expected: no rows
select count(*) as pc_functions from pg_proc where pronamespace = 'public'::regnamespace and proname like 'pc\_%';
select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon, has_function_privilege('authenticated', p.oid, 'execute') as authenticated
  from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'pc\_%' order by 1;
