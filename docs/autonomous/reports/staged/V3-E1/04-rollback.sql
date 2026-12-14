-- V3-E1 · STEP 4 · ROLLBACK — undoes 02-migration.sql exactly.
-- ⚠ Deletes every household, membership, invitation, shared plan, shared list
-- and vote created since the migration. Each person's own planner (in their
-- browser) is not touched. First switch the `household` feature off in Vercel
-- (remove it from MP_FEATURES), so nothing writes while this runs.
begin;
drop function if exists public.hh_poll_close(date);
drop function if exists public.hh_vote(date, text);
drop function if exists public.hh_poll_start(date, text[], text[], timestamp with time zone);
drop function if exists public.hh_list_from_plan(jsonb);
drop function if exists public.hh_list_clear_checked();
drop function if exists public.hh_list_remove(bigint);
drop function if exists public.hh_list_check(bigint, boolean);
drop function if exists public.hh_list_add(text, text, text);
drop function if exists public.hh_set_present(date, text, uuid, boolean);
drop function if exists public.hh_set_cook(date, text, uuid);
drop function if exists public.hh_set_plan(date, jsonb);
drop function if exists public.hh_set_role(uuid, text);
drop function if exists public.hh_remove(uuid);
drop function if exists public.hh_leave();
drop function if exists public.hh_accept(text, text);
drop function if exists public.hh_revoke(uuid);
drop function if exists public.hh_invite(text, text, integer);
drop function if exists public.hh_rename_me(text);
drop function if exists public.hh_update(text, integer);
drop function if exists public.hh_create(text, text, integer);
drop function if exists public.hh_invite_preview(text);
drop function if exists public.hh_state(date);
drop function if exists public.hh_rev();
drop function if exists public.hh_finalize(uuid, date);
drop function if exists public.hh_me(boolean, boolean);
drop function if exists public.hh_fail(text);
drop function if exists public.hh_active(uuid);
drop function if exists public.hh_premium_email(text);
-- the tables (and their triggers) after the functions that use their row types,
-- the policy helper and the trigger functions last
drop table if exists public.household_votes;
drop table if exists public.household_polls;
drop table if exists public.household_list;
drop table if exists public.household_slots;
drop table if exists public.household_invites;
drop table if exists public.household_members;
drop table if exists public.households;
drop function if exists public.hh_my_household();
drop function if exists public.hh_member_gone();
drop function if exists public.hh_bump();
commit;
