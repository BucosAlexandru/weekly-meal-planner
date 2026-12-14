-- V3-D3 · STEP 4 · ROLLBACK — undoes 02-migration.sql exactly.
-- ⚠ Deletes every synced plan, history week, version, favorite, 👍/👎, pantry
-- item and import record saved since the migration. What each browser keeps
-- locally is not touched. First switch the `sync` feature off in Vercel
-- (remove it from MP_FEATURES), so nothing writes while this runs.
begin;
drop function if exists public.sync_undo_import(uuid);
drop function if exists public.sync_push(jsonb, jsonb, jsonb, boolean);
drop function if exists public.sync_pull(bigint);
drop function if exists public.sync_keep_version(uuid, jsonb, bigint, text, uuid, bigint);
drop function if exists public.sync_slots_ok(jsonb);
drop function if exists public.sync_next_rev(uuid);
drop function if exists public.sync_premium();
drop function if exists public.sync_fail(text);
drop table if exists public.sync_versions;
drop table if exists public.sync_weeks;
drop table if exists public.sync_plan;
drop table if exists public.sync_items;
drop table if exists public.sync_imports;
drop table if exists public.sync_state;
commit;
