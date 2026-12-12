-- V3-C1 · STEP 3 · POST-CHECK (read only).
-- Expected: 4 tables with rowsecurity = true; the policies listed below; every
-- tokens row has tier = 'premium'; anon has no privilege on the new tables.
select tablename, rowsecurity from pg_tables
 where schemaname = 'public' and tablename in ('profiles', 'professional_profiles', 'consents', 'subscriptions') order by 1;
select tablename, policyname, cmd, roles from pg_policies
 where schemaname = 'public' and tablename in ('profiles', 'professional_profiles', 'consents', 'subscriptions') order by 1, 2;
select tier, count(*) from public.tokens group by tier;
select table_name, privilege_type from information_schema.role_table_grants
 where grantee = 'anon' and table_schema = 'public'
   and table_name in ('profiles', 'professional_profiles', 'consents', 'subscriptions');
