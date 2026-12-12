-- V3-F2 · STEP 1 · PRE-CHECK (read only). Expected: professional_profiles exists,
-- pro_documents does not, and no bucket named pro-documents yet.
select table_name from information_schema.tables
 where table_schema = 'public' and table_name in ('professional_profiles', 'pro_documents') order by 1;
select id, public from storage.buckets where id = 'pro-documents';
