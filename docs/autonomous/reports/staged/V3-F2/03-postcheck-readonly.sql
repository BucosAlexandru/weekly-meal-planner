-- V3-F2 · STEP 3 · POST-CHECK (read only). Expected: the bucket is PRIVATE
-- (public = false) with a 10 MB limit and 3 MIME types; pro_documents has RLS
-- and one SELECT policy; NO storage.objects policy mentions pro-documents.
select id, public, file_size_limit, allowed_mime_types from storage.buckets where id = 'pro-documents';
select tablename, rowsecurity from pg_tables where schemaname = 'public' and tablename = 'pro_documents';
select policyname, cmd, roles from pg_policies where schemaname = 'public' and tablename = 'pro_documents';
select policyname from pg_policies where schemaname = 'storage' and tablename = 'objects'
   and (qual ilike '%pro-documents%' or with_check ilike '%pro-documents%');
