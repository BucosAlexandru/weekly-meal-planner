-- V3-F2 · STEP 4 · ROLLBACK — removes the Pro documents index and bucket.
-- ⚠ Switch `pro` off first. Supabase refuses to delete a bucket that still has
-- files: empty it from the dashboard (Storage → pro-documents → select all →
-- delete) BEFORE running this. The files are professional documents (personal
-- data): deleting them is final.
begin;
drop table if exists public.pro_documents;
drop function if exists public.v3_pro_documents_limit();
delete from storage.buckets where id = 'pro-documents';
commit;
