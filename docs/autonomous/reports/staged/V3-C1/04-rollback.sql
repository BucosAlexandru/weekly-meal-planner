-- V3-C1 · STEP 4 · ROLLBACK — undoes 02-migration.sql exactly.
-- ⚠ Deletes every profile, Pro profile, consent and subscription link created
-- since the migration. Before Pro sales only: dropping tokens.tier would turn
-- Pro purchases into Premium ones. First switch the `accounts` feature off in
-- Vercel (MP_FEATURES), so nothing writes while this runs.
begin;
drop table if exists public.subscriptions;
drop table if exists public.consents;
drop table if exists public.professional_profiles;
drop table if exists public.profiles;
drop function if exists public.v3_guard_consent();
drop function if exists public.v3_guard_pro_status();
drop function if exists public.v3_touch_updated_at();
alter table public.tokens drop constraint if exists tokens_tier_check;
alter table public.tokens drop column if exists tier;
commit;
