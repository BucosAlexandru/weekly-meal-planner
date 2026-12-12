-- V3-F1 · STEP 3 · POST-CHECK (read only). Expected: rowsecurity = true, no
-- policies, no privilege for anon/authenticated, the append-only trigger present.
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename = 'pro_reviews';
select count(*) as policies from pg_policies where schemaname = 'public' and tablename = 'pro_reviews';
select grantee, privilege_type from information_schema.role_table_grants
 where table_schema = 'public' and table_name = 'pro_reviews' and grantee in ('anon', 'authenticated');
select tgname from pg_trigger where tgrelid = 'public.pro_reviews'::regclass and not tgisinternal;
