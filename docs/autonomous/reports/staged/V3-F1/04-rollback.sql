-- V3-F1 · STEP 4 · ROLLBACK — removes the Pro verification audit log.
-- ⚠ Deletes the history of every verification decision. Switch `pro` off first.
begin;
drop function if exists public.v3_pro_review(uuid, text, text, text, timestamptz);
drop table if exists public.pro_reviews;
drop function if exists public.v3_pro_reviews_append_only();
commit;
