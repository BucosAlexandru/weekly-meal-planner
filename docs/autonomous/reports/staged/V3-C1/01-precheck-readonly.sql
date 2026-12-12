-- V3-C1 · STEP 1 · PRE-CHECK (read only). Expected: no row in the first query,
-- tokens without a `tier` column in the second, 0 in the third.
select table_name from information_schema.tables
 where table_schema = 'public' and table_name in ('profiles', 'professional_profiles', 'consents', 'subscriptions');
select column_name, data_type from information_schema.columns
 where table_schema = 'public' and table_name = 'tokens' order by ordinal_position;
select count(*) as tokens_rows_without_email from public.tokens where email is null;
