-- V3-F3 · STEP 4 · ROLLBACK — undoes 02-migration.sql exactly.
-- ⚠ Deletes every client invitation, collaboration, consent record, plan sent
-- to a client, client mark and access-log entry created since the migration.
-- Professionals' profiles, documents and payments (V3-C1/F1/F2) are not touched.
-- First switch the `pro` feature off in Vercel (remove it from MP_FEATURES), so
-- nothing writes while this runs.
begin;
drop function if exists public.pc_export();
drop function if exists public.pc_leave(uuid);
drop function if exists public.pc_unmark(uuid, date, text);
drop function if exists public.pc_mark(uuid, date, text, text, integer, boolean, text);
drop function if exists public.pc_consent(uuid, text, boolean);
drop function if exists public.pc_mine(date);
drop function if exists public.pc_accept(text, text[]);
drop function if exists public.pc_invite_preview(text);
drop function if exists public.pc_end(uuid);
drop function if exists public.pc_publish(uuid, date);
drop function if exists public.pc_save_plan(uuid, date, jsonb, text);
drop function if exists public.pc_set_training(uuid, integer[]);
drop function if exists public.pc_set_diets(uuid, text[]);
drop function if exists public.pc_set_targets(uuid, integer, integer, integer, integer);
drop function if exists public.pc_rename(uuid, text);
drop function if exists public.pc_revoke(uuid);
drop function if exists public.pc_invite(text, text, text[], text, integer);
drop function if exists public.pc_client(uuid, date);
drop function if exists public.pc_home(date);
drop function if exists public.pc_link_view(public.pro_links, date);
drop function if exists public.pc_adherence(uuid, date);
drop function if exists public.pc_valid_meals(jsonb);
drop function if exists public.pc_pro_card(uuid);
drop function if exists public.pc_client_link(uuid);
drop function if exists public.pc_my_link(uuid);
drop function if exists public.pc_has(uuid, text);
drop function if exists public.pc_pro();
drop function if exists public.pc_pro_paid(text);
drop function if exists public.pc_fail(text);
drop table if exists public.pro_access_log;
drop table if exists public.pro_marks;
drop table if exists public.pro_plans;
drop table if exists public.pro_link_consents;
drop table if exists public.pro_links;
commit;
