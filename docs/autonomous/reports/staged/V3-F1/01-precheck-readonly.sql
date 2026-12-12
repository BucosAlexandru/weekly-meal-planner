-- V3-F1 · STEP 1 · PRE-CHECK (read only). Expected: professional_profiles exists
-- (V3-C1 applied), pro_reviews does not exist yet.
select table_name from information_schema.tables
 where table_schema = 'public' and table_name in ('professional_profiles', 'pro_reviews') order by 1;
