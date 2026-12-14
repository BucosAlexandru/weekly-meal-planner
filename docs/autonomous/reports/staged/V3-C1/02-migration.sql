-- V3-C1 · STEP 2 · MIGRATION — accounts foundation (spec V3 §2.4, §10; plan phase C1).
-- STAGED ONLY. Nobody runs this automatically. The owner runs it on the Supabase
-- PREVIEW (test) project first, then, after approval, on production.
-- Idempotent (if not exists) and atomic (one transaction). Additive only:
-- `tokens` and every existing table stay untouched. Rollback: 04-rollback.sql.
--
-- Who may do what (RLS, decided in the database, not in the UI):
--   profiles               owner reads/writes own row; nobody else
--   professional_profiles  owner reads/writes own row, but can NEVER set itself
--                          verified/rejected (trigger below); admin = service role
--   consents               owner reads own rows, adds rows, may only withdraw
--   subscriptions          owner reads own rows; only the server (service role) writes
-- The API handlers use the service role and additionally filter on the user id
-- of the verified session (two independent layers).
begin;

-- ── profiles: one row per account (Premium or Pro) ───────────────────────────
create table if not exists public.profiles (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  kind             text not null check (kind in ('premium', 'pro')),
  display_name     text check (char_length(display_name) <= 80),
  lang             text check (lang in ('ro','en','es','fr','de','pt','ru','ar','zh','ja','hi','tr','it','ko')),
  plan_lang        text check (plan_lang in ('ro','en','es','fr','de','pt','ru','ar','zh','ja','hi','tr','it','ko')),
  -- Premium questionnaire (§10.2). No health data here (allergies = tier C3, art. 9, later).
  for_whom         text check (for_whom in ('self', 'family')),
  adults           smallint check (adults between 1 and 12),
  children         smallint check (children between 0 and 12),
  goals            text[] not null default '{}' check (cardinality(goals) <= 2),
  cuisines         text[] not null default '{}' check (cardinality(cuisines) <= 20),
  max_minutes      smallint check (max_minutes between 5 and 240),
  weekly_budget    integer check (weekly_budget between 0 and 100000),
  budget_currency  text check (budget_currency ~ '^[A-Z]{3}$'),
  city             text check (char_length(city) <= 80),
  -- onboarding state: login resumes at this step ("Termin mai târziu")
  onboarding_step  smallint not null default 1 check (onboarding_step between 1 and 6),
  onboarding_done  boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- ── professional_profiles: Pro questionnaire + manual verification (§2.5, Q8) ─
create table if not exists public.professional_profiles (
  user_id               uuid primary key references auth.users(id) on delete cascade,
  profession            text check (profession in ('dietitian', 'nutritionist', 'trainer')),
  full_name             text check (char_length(full_name) <= 120),
  organization          text check (char_length(organization) <= 160),
  registration_no       text check (char_length(registration_no) <= 60),
  city                  text check (char_length(city) <= 80),
  practice_name         text check (char_length(practice_name) <= 120),
  practice_lang         text check (practice_lang in ('ro','en','es','fr','de','pt','ru','ar','zh','ja','hi','tr','it','ko')),
  client_count          text check (client_count in ('1-10', '11-30', '31-100', '100+')),
  declaration_at        timestamptz,
  status                text not null default 'draft' check (status in ('draft', 'pending', 'verified', 'rejected')),
  rejection_reason      text check (char_length(rejection_reason) <= 500),
  verified_by           text,
  verified_at           timestamptz,
  reverify_by           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  -- a dietitian must give a registration number before submitting (§10.2)
  constraint pro_dietitian_regno check (
    status = 'draft' or profession <> 'dietitian' or char_length(coalesce(registration_no, '')) > 0),
  constraint pro_submit_complete check (
    status = 'draft' or (profession is not null and full_name is not null and declaration_at is not null))
);

-- ── consents: legal evidence, append-only except withdrawal ──────────────────
create table if not exists public.consents (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references auth.users(id) on delete cascade,
  kind          text not null check (kind in ('terms', 'privacy', 'health_art9', 'pro_terms', 'marketing')),
  text_version  text not null check (char_length(text_version) between 1 and 40),
  granted_at    timestamptz not null default now(),
  withdrawn_at  timestamptz
);
create index if not exists consents_user_idx on public.consents (user_id, kind);

-- ── subscriptions: account ↔ tokens row ↔ Stripe customer (server-written) ───
create table if not exists public.subscriptions (
  id                  bigint generated always as identity primary key,
  user_id             uuid not null references auth.users(id) on delete cascade,
  tier                text not null check (tier in ('premium', 'pro')),
  stripe_customer_id  text,
  token_email         text,            -- the verified email whose `tokens` rows back this tier
  linked_at           timestamptz not null default now(),
  unique (user_id, tier)
);

-- ── tokens.tier: which subscription a purchase row is for ─────────────────────
-- Owner, 12.12.2026: two subscriptions — Premium (individuals, families) and
-- Pro (professionals, ~10 €). Every existing row is a Premium purchase, so the
-- default keeps today's meaning. The live webhook does not send this column,
-- so it keeps writing 'premium' until the Pro checkout ships. Additive, no
-- rewrite of existing data. Rule unchanged: several rows per email, no .single().
alter table public.tokens add column if not exists tier text not null default 'premium';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'tokens_tier_check') then
    alter table public.tokens add constraint tokens_tier_check check (tier in ('premium', 'pro'));
  end if;
end $$;

-- ── updated_at maintenance ───────────────────────────────────────────────────
create or replace function public.v3_touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.v3_touch_updated_at();
drop trigger if exists pro_profiles_touch on public.professional_profiles;
create trigger pro_profiles_touch before update on public.professional_profiles
  for each row execute function public.v3_touch_updated_at();

-- ── a Pro can never verify itself ────────────────────────────────────────────
-- Only the service role (the owner's admin panel / API) may move a profile to
-- verified or rejected, or touch the verification columns. A user may only go
-- draft/rejected → pending (submit); editing the professional data of a
-- VERIFIED profile sends it back to pending automatically (§10.3). A rejected
-- profile is corrected first and then resubmitted explicitly.
create or replace function public.v3_guard_pro_status() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if tg_op = 'INSERT' then
    if new.status not in ('draft', 'pending') or new.verified_by is not null
       or new.verified_at is not null or new.rejection_reason is not null or new.reverify_by is not null then
      raise exception 'pro verification fields are admin-only';
    end if;
    return new;
  end if;
  if new.verified_by is distinct from old.verified_by or new.verified_at is distinct from old.verified_at
     or new.reverify_by is distinct from old.reverify_by
     or (new.rejection_reason is distinct from old.rejection_reason and new.status <> 'pending') then
    raise exception 'pro verification fields are admin-only';
  end if;
  if new.status in ('verified', 'rejected') and new.status is distinct from old.status then
    raise exception 'only the administrator verifies professionals';
  end if;
  if old.status = 'verified' and (
       new.profession is distinct from old.profession or new.full_name is distinct from old.full_name
       or new.organization is distinct from old.organization or new.registration_no is distinct from old.registration_no) then
    new.status := 'pending';            -- changed professional data → verified again
    new.verified_at := null; new.verified_by := null;
  end if;
  return new;
end $$;
drop trigger if exists pro_profiles_guard on public.professional_profiles;
create trigger pro_profiles_guard before insert or update on public.professional_profiles
  for each row execute function public.v3_guard_pro_status();

-- ── consents: owner may only set withdrawn_at, once ──────────────────────────
create or replace function public.v3_guard_consent() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') = 'service_role' then return new; end if;
  if new.user_id <> old.user_id or new.kind <> old.kind or new.text_version <> old.text_version
     or new.granted_at <> old.granted_at or old.withdrawn_at is not null or new.withdrawn_at is null then
    raise exception 'a consent can only be withdrawn';
  end if;
  return new;
end $$;
drop trigger if exists consents_guard on public.consents;
create trigger consents_guard before update on public.consents
  for each row execute function public.v3_guard_consent();

-- ── RLS ──────────────────────────────────────────────────────────────────────
alter table public.profiles               enable row level security;
alter table public.professional_profiles  enable row level security;
alter table public.consents               enable row level security;
alter table public.subscriptions          enable row level security;

-- no access at all for anonymous visitors
revoke all on public.profiles, public.professional_profiles, public.consents, public.subscriptions from anon;
-- Explicit grants: projects with "automatically expose new tables to the API"
-- turned OFF (the preview project, OP-01) give no privilege by default, so
-- without these the server and the users would get "permission denied".
-- RLS (below) still decides WHICH rows; these only allow the statement kinds.
grant select, insert, update on public.profiles, public.professional_profiles to authenticated;
grant select, insert, update on public.consents to authenticated;
grant select on public.subscriptions to authenticated;
grant all on public.profiles, public.professional_profiles, public.consents, public.subscriptions to service_role;
-- least privilege: Supabase's default privileges also hand TRUNCATE / REFERENCES /
-- TRIGGER to `authenticated` (found on the preview project, 13.12.2026);
-- TRUNCATE ignores RLS, so take them away even though the API cannot issue it.
revoke truncate, references, trigger on public.profiles, public.professional_profiles, public.consents, public.subscriptions from authenticated;

drop policy if exists profiles_own_select on public.profiles;
drop policy if exists profiles_own_insert on public.profiles;
drop policy if exists profiles_own_update on public.profiles;
create policy profiles_own_select on public.profiles for select to authenticated using (user_id = auth.uid());
create policy profiles_own_insert on public.profiles for insert to authenticated with check (user_id = auth.uid());
create policy profiles_own_update on public.profiles for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists pro_own_select on public.professional_profiles;
drop policy if exists pro_own_insert on public.professional_profiles;
drop policy if exists pro_own_update on public.professional_profiles;
create policy pro_own_select on public.professional_profiles for select to authenticated using (user_id = auth.uid());
create policy pro_own_insert on public.professional_profiles for insert to authenticated with check (user_id = auth.uid());
create policy pro_own_update on public.professional_profiles for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists consents_own_select on public.consents;
drop policy if exists consents_own_insert on public.consents;
drop policy if exists consents_own_withdraw on public.consents;
create policy consents_own_select on public.consents for select to authenticated using (user_id = auth.uid());
create policy consents_own_insert on public.consents for insert to authenticated with check (user_id = auth.uid() and withdrawn_at is null);
create policy consents_own_withdraw on public.consents for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists subscriptions_own_select on public.subscriptions;
create policy subscriptions_own_select on public.subscriptions for select to authenticated using (user_id = auth.uid());
-- no insert/update/delete policy for users: only the service role writes subscriptions

-- no DELETE policies anywhere: deleting an account goes through the API
-- (code-confirmed, GDPR-002 extended); `on delete cascade` removes the rows.

commit;
