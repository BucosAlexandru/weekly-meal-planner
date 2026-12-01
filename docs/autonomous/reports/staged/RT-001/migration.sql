-- RT-001 — public recipe ratings (STAGED ONLY: not applied by any agent).
-- Owner applies it at launch, after GDPR-003 privacy text is approved.
-- One row per account and recipe (editable); the account is an HMAC of the
-- verified email (no plaintext email stored). Additive: new objects only.

create table if not exists public.recipe_ratings (
  user_key   text        not null check (char_length(user_key) = 64),
  recipe_id  text        not null check (recipe_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  stars      smallint    not null check (stars between 1 and 5),
  updated_at timestamptz not null default now(),
  primary key (user_key, recipe_id)
);

-- Service role only (the API). No anon/authenticated policies = no direct access.
alter table public.recipe_ratings enable row level security;
revoke all on public.recipe_ratings from anon, authenticated;

-- Totals for the nightly static file (count + average, 1 decimal).
create or replace view public.recipe_rating_totals
  with (security_invoker = true) as
  select recipe_id, count(*)::int as ratings, round(avg(stars)::numeric, 1) as avg
  from public.recipe_ratings
  group by recipe_id;
revoke all on public.recipe_rating_totals from anon, authenticated;
