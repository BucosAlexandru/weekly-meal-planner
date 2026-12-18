-- V3-F3 · STEP 2 · MIGRATION — a professional's clients (plan V3 phase F,
-- packages F2–F5; spec V3 §1.4, §1.5, §2.5; mockups docs/mockups/v3/
-- dashboard-dietolog.html and dashboard-antrenor.html, approved 10.12.2026).
-- STAGED ONLY. Nobody runs this automatically. Run AFTER V3-C1, V3-F1 and
-- V3-F2, on the Supabase TEST project first, then, after approval, on
-- production. Idempotent and atomic. Additive only. Rollback: 04-rollback.sql.
--
--   F2  the professional invites a client by email; the client sees who invites
--       (the verified profile) and which categories of data are asked, and
--       gives each one or not; any of them can be withdrawn at any moment
--   F3  dietitian: targets (lunch + dinner, as /pro/ PR-001), vegetarian /
--       vegan restrictions, a 7-day plan, the client's feedback
--   F4  trainer: training and rest days with their own targets, adherence
--       (meals the client marked "cooked"); NO exercises, sets or programmes (Q5)
--   F5  the plan reaches the client only when the professional publishes it;
--       the client's marks reach the professional only with consent
--
-- Who may do what is decided HERE, not in the page or the API:
--   * nobody reads or writes these tables directly (no grants, no policies for
--     anon / authenticated): every read and every change goes through one of
--     the pc_* functions, which check the caller (auth.uid());
--   * a professional works with clients only while their profile is VERIFIED,
--     not past its re-verification date (D-6) and their Pro is paid
--     (tokens, tier 'pro'). Otherwise they see no client at all;
--   * a professional sees only their own clients, and of each client only the
--     categories that client gives at that moment;
--   * what the professional wrote under a category (targets, restrictions,
--     training days) is DELETED when the client withdraws that category; what
--     the client wrote (marks, ratings, notes) stays the client's and is only
--     hidden from the professional;
--   * every time a professional opens a client's data it is logged, and the
--     client sees that log;
--   * an invitation is a random secret held only by the link (the database
--     keeps its SHA-256), names one email, is single use and expires (7 days).
--   * ending the collaboration (either side) deletes everything of that link.
-- Nutrition values stored with a plan are the recipes' PILOT values: the
-- pages always show them as "≈ estimated, unverified" (decision Q4).
-- Errors are raised as 'pc:<code>' so the API can answer with a precise message.
begin;

-- ── tables ───────────────────────────────────────────────────────────────────
create table if not exists public.pro_links (
  id              uuid primary key default gen_random_uuid(),
  pro_id          uuid not null references auth.users(id) on delete cascade,
  client_id       uuid references auth.users(id) on delete cascade,      -- null until accepted
  label           text not null check (char_length(label) between 1 and 60),   -- how the professional names the client
  email           text not null check (char_length(email) <= 254 and email = lower(email)
                                       and email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  requested       text[] not null check (cardinality(requested) between 1 and 5
                                         and requested <@ array['targets','restrictions','training_days','feedback','adherence']),
  token_hash      text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null,
  accepted_at     timestamptz,
  -- written by the professional, each only while its category is given
  kcal            smallint check (kcal between 300 and 4000),        -- lunch + dinner; trainer: training day
  protein         smallint check (protein between 5 and 300),
  rest_kcal       smallint check (rest_kcal between 300 and 4000),   -- trainer: rest day
  rest_protein    smallint check (rest_protein between 5 and 300),
  diets           text[] not null default '{}' check (diets <@ array['vegetarian','vegan']),
  training_days   smallint[] not null default '{}' check (training_days <@ array[1,2,3,4,5,6,7]::smallint[]),
  client_seen_at  timestamptz,                                       -- the client last opened their plans
  updated_at      timestamptz not null default now(),
  constraint pro_links_not_self check (client_id is null or client_id <> pro_id),
  constraint pro_links_accepted check ((client_id is null) = (accepted_at is null))
);
create unique index if not exists pro_links_pair on public.pro_links (pro_id, client_id) where client_id is not null;
create index if not exists pro_links_pro_idx on public.pro_links (pro_id, created_at);
create index if not exists pro_links_client_idx on public.pro_links (client_id) where client_id is not null;

-- consent per category: legal evidence (granted / withdrawn), kept while the link exists
create table if not exists public.pro_link_consents (
  id            bigint generated always as identity primary key,
  link_id       uuid not null references public.pro_links(id) on delete cascade,
  category      text not null check (category in ('targets','restrictions','training_days','feedback','adherence')),
  granted_at    timestamptz not null default now(),
  withdrawn_at  timestamptz
);
create unique index if not exists pro_link_consents_open on public.pro_link_consents (link_id, category) where withdrawn_at is null;

-- one plan per client and week: `meals` is the professional's working copy,
-- `published` is what the client sees (copied on "Publish")
create table if not exists public.pro_plans (
  link_id              uuid not null references public.pro_links(id) on delete cascade,
  week                 date not null check (extract(isodow from week) = 1),
  meals                jsonb not null default '{}'::jsonb,
  day_types            text check (day_types ~ '^[TR]{7}$'),           -- T = training day, R = rest day
  published            jsonb,
  published_day_types  text check (published_day_types ~ '^[TR]{7}$'),
  published_at         timestamptz,
  updated_at           timestamptz not null default now(),
  primary key (link_id, week)
);

-- the client's marks on a published meal ("cooked" / "not cooked", rating, note)
create table if not exists public.pro_marks (
  link_id    uuid not null,
  week       date not null,
  slot       text not null check (slot ~ '^d[1-7][lc]$'),
  status     text not null check (status in ('cooked', 'skipped')),
  stars      smallint check (stars between 1 and 5),
  recommend  boolean,
  note       text check (char_length(note) between 1 and 280),
  marked_at  timestamptz not null default now(),
  primary key (link_id, week, slot),
  foreign key (link_id, week) references public.pro_plans(link_id, week) on delete cascade
);

-- every time a professional opened a client's data (the client sees it)
create table if not exists public.pro_access_log (
  id       bigint generated always as identity primary key,
  link_id  uuid not null references public.pro_links(id) on delete cascade,
  what     text not null check (what in ('list', 'card')),
  at       timestamptz not null default now()
);
create index if not exists pro_access_log_link_idx on public.pro_access_log (link_id, at desc);

-- ── helpers ──────────────────────────────────────────────────────────────────
create or replace function public.pc_fail(p_code text) returns void
language plpgsql as $$ begin raise exception 'pc:%', p_code using errcode = 'P0001'; end $$;

-- Active Pro purchase for an email (several rows, NULL = lifetime, s or ms).
create or replace function public.pc_pro_paid(p_email text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from public.tokens t
     where lower(trim(t.email)) = lower(trim(p_email))
       and t.tier = 'pro'
       and (t.expires_at is null
            or (case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end)
               > (extract(epoch from now()) * 1000)::bigint))
$$;

-- The calling professional's profile, or an error: signed in, a professional,
-- verified and within the re-verification date, Pro paid.
create or replace function public.pc_pro() returns public.professional_profiles
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p public.professional_profiles; em text;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  select * into p from public.professional_profiles where user_id = auth.uid();
  if not found then perform public.pc_fail('not_pro'); end if;
  if p.status <> 'verified' or (p.reverify_by is not null and p.reverify_by <= now()) then perform public.pc_fail('pro_not_verified'); end if;
  select email into em from auth.users where id = auth.uid();
  if not public.pc_pro_paid(em) then perform public.pc_fail('pro_inactive'); end if;
  return p;
end $$;

-- Is a category given right now?
create or replace function public.pc_has(p_link uuid, p_category text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.pro_link_consents
                  where link_id = p_link and category = p_category and withdrawn_at is null)
$$;

-- One of the caller's accepted clients (the caller must pass pc_pro first).
create or replace function public.pc_my_link(p_link uuid) returns public.pro_links
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  select * into l from public.pro_links where id = p_link and pro_id = auth.uid() and client_id is not null;
  if not found then perform public.pc_fail('not_found'); end if;
  return l;
end $$;

-- A link where the caller is the client.
create or replace function public.pc_client_link(p_link uuid) returns public.pro_links
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  select * into l from public.pro_links where id = p_link and client_id = auth.uid();
  if not found then perform public.pc_fail('not_found'); end if;
  return l;
end $$;

-- What a client sees about a professional (decision Q8: exactly what was
-- verified and when; no generic titles, nothing the platform did not confirm).
create or replace function public.pc_pro_card(p_pro uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'full_name', p.full_name, 'profession', p.profession, 'practice_name', p.practice_name, 'city', p.city,
    'organization', p.organization, 'registration_no', p.registration_no,
    'status', p.status, 'verified_at', p.verified_at,
    'still_verified', p.status = 'verified' and (p.reverify_by is null or p.reverify_by > now()),
    'documents', (select count(*) from public.pro_documents d where d.user_id = p.user_id))
  from public.professional_profiles p where p.user_id = p_pro
$$;

-- A plan's meals must be { "d1l": { "ref": "12", "label": "…", "kcal": 640, "protein": 38 }, … }.
create or replace function public.pc_valid_meals(p jsonb) returns boolean
language plpgsql immutable as $$
declare k text; v jsonb;
begin
  if p is null or jsonb_typeof(p) <> 'object' then return false; end if;
  for k, v in select * from jsonb_each(p) loop
    if k !~ '^d[1-7][lc]$' or jsonb_typeof(v) <> 'object' then return false; end if;
    if exists (select 1 from jsonb_object_keys(v) x where x not in ('ref', 'label', 'kcal', 'protein')) then return false; end if;
    if jsonb_typeof(v->'ref') is distinct from 'string' or char_length(v->>'ref') not between 1 and 64 then return false; end if;
    if jsonb_typeof(v->'label') is distinct from 'string' or char_length(v->>'label') not between 1 and 120 then return false; end if;
    if v ? 'kcal' and jsonb_typeof(v->'kcal') <> 'null' and (jsonb_typeof(v->'kcal') <> 'number' or (v->>'kcal')::numeric not between 0 and 3000) then return false; end if;
    if v ? 'protein' and jsonb_typeof(v->'protein') <> 'null' and (jsonb_typeof(v->'protein') <> 'number' or (v->>'protein')::numeric not between 0 and 300) then return false; end if;
  end loop;
  return true;
end $$;

-- Planned and cooked meals of one published week, counting only days already
-- reached (today included). Only for the professional when 'adherence' is given.
create or replace function public.pc_adherence(p_link uuid, p_week date) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object('week', p_week,
    'planned', (select count(*) from public.pro_plans pl, jsonb_object_keys(coalesce(pl.published, '{}'::jsonb)) s
                 where pl.link_id = p_link and pl.week = p_week
                   and p_week + (substr(s, 2, 1)::int - 1) <= current_date),
    'cooked',  (select count(*) from public.pro_marks m join public.pro_plans pl on pl.link_id = m.link_id and pl.week = m.week
                 where m.link_id = p_link and m.week = p_week and m.status = 'cooked'
                   and pl.published ? m.slot and p_week + (substr(m.slot, 2, 1)::int - 1) <= current_date))
$$;

-- One client, as their professional may see them right now (consents applied).
create or replace function public.pc_link_view(l public.pro_links, p_week date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare cats text[]; r jsonb; pl public.pro_plans; nx public.pro_plans;
begin
  select coalesce(array_agg(category order by category), '{}') into cats
    from public.pro_link_consents where link_id = l.id and withdrawn_at is null;
  select * into pl from public.pro_plans where link_id = l.id and week = p_week;
  select * into nx from public.pro_plans where link_id = l.id and week = p_week + 7;
  r := jsonb_build_object('id', l.id, 'label', l.label, 'accepted_at', l.accepted_at,
         'requested', to_jsonb(l.requested), 'consents', to_jsonb(cats),
         'plan', case when pl.link_id is null then null else jsonb_build_object(
                   'has_draft', pl.meals <> '{}'::jsonb, 'published_at', pl.published_at,
                   'changed', pl.published is not null and (pl.meals is distinct from pl.published or pl.day_types is distinct from pl.published_day_types)) end,
         'next_plan', case when nx.link_id is null then null else jsonb_build_object(
                   'has_draft', nx.meals <> '{}'::jsonb, 'published_at', nx.published_at) end);
  if 'targets' = any(cats) then
    r := r || jsonb_build_object('targets', jsonb_build_object('kcal', l.kcal, 'protein', l.protein, 'rest_kcal', l.rest_kcal, 'rest_protein', l.rest_protein));
  end if;
  if 'restrictions' = any(cats) then r := r || jsonb_build_object('diets', to_jsonb(l.diets)); end if;
  if 'training_days' = any(cats) then r := r || jsonb_build_object('training_days', to_jsonb(l.training_days)); end if;
  if 'feedback' = any(cats) then
    r := r || jsonb_build_object('feedback_new', (select count(*) from public.pro_marks m
               where m.link_id = l.id and m.marked_at > now() - interval '7 days'
                 and (m.stars is not null or m.recommend is not null or m.note is not null)));
  end if;
  if 'adherence' = any(cats) then
    r := r || jsonb_build_object('adherence', jsonb_build_array(public.pc_adherence(l.id, p_week - 7), public.pc_adherence(l.id, p_week)),
                                 'seen_at', l.client_seen_at);
  end if;
  return r;
end $$;

-- ── the professional: reading ────────────────────────────────────────────────
-- The dashboard: the professional's own profile (as clients see it), every
-- client (consents applied) and the open invitations. Logged once an hour per
-- client whose data is shown.
create or replace function public.pc_home(p_week date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.professional_profiles; l public.pro_links; links jsonb := '[]'::jsonb;
begin
  p := public.pc_pro();
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.pc_fail('invalid_week'); end if;
  for l in select * from public.pro_links where pro_id = auth.uid() and client_id is not null order by accepted_at, id loop
    links := links || jsonb_build_array(public.pc_link_view(l, p_week));
    if exists (select 1 from public.pro_link_consents where link_id = l.id and withdrawn_at is null)
       and not exists (select 1 from public.pro_access_log where link_id = l.id and what = 'list' and at > now() - interval '1 hour') then
      insert into public.pro_access_log (link_id, what) values (l.id, 'list');
    end if;
  end loop;
  return jsonb_build_object(
    'week', p_week,
    'pro', public.pc_pro_card(p.user_id) || jsonb_build_object('reverify_by', p.reverify_by),
    'clients', links,
    'invites', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'label', i.label, 'email', i.email,
                          'requested', to_jsonb(i.requested), 'created_at', i.created_at, 'expires_at', i.expires_at,
                          'expired', i.expires_at <= now()) order by i.created_at)
                          from public.pro_links i where i.pro_id = auth.uid() and i.client_id is null), '[]'::jsonb));
end $$;

-- One client's card: everything above plus the plan of the week (working copy
-- and published copy), four weeks of adherence and the feedback (each only
-- with its consent). Always logged.
create or replace function public.pc_client(p_link uuid, p_week date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links; pl public.pro_plans; r jsonb;
begin
  perform public.pc_pro();
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.pc_fail('invalid_week'); end if;
  l := public.pc_my_link(p_link);
  select * into pl from public.pro_plans where link_id = l.id and week = p_week;
  r := public.pc_link_view(l, p_week) || jsonb_build_object('week', p_week,
         'meals', coalesce(pl.meals, '{}'::jsonb),
         'day_types', case when public.pc_has(l.id, 'training_days') then pl.day_types end,
         'published', pl.published,
         'published_day_types', case when public.pc_has(l.id, 'training_days') then pl.published_day_types end,
         'published_at', pl.published_at);
  if public.pc_has(l.id, 'adherence') then
    r := r || jsonb_build_object('weeks', jsonb_build_array(public.pc_adherence(l.id, p_week - 21), public.pc_adherence(l.id, p_week - 14),
                                                          public.pc_adherence(l.id, p_week - 7), public.pc_adherence(l.id, p_week)),
                                 'marks', coalesce((select jsonb_agg(jsonb_build_object('slot', m.slot, 'status', m.status) order by m.slot)
                                                      from public.pro_marks m where m.link_id = l.id and m.week = p_week), '[]'::jsonb));
  end if;
  if public.pc_has(l.id, 'feedback') then
    r := r || jsonb_build_object('feedback', coalesce((select jsonb_agg(jsonb_build_object(
                'week', m.week, 'slot', m.slot, 'label', pl2.published->m.slot->>'label', 'status', m.status,
                'stars', m.stars, 'recommend', m.recommend, 'note', m.note, 'marked_at', m.marked_at) order by m.marked_at desc)
              from public.pro_marks m join public.pro_plans pl2 on pl2.link_id = m.link_id and pl2.week = m.week
             where m.link_id = l.id and m.week >= p_week - 21
               and (m.stars is not null or m.recommend is not null or m.note is not null)), '[]'::jsonb));
  end if;
  if exists (select 1 from public.pro_link_consents where link_id = l.id and withdrawn_at is null) then
    insert into public.pro_access_log (link_id, what) values (l.id, 'card');
  end if;
  return r;
end $$;

-- ── the professional: changing things ────────────────────────────────────────
-- A new invitation for the same email replaces the open one (the old link stops working).
create or replace function public.pc_invite(p_email text, p_label text, p_requested text[], p_token_hash text, p_days int default 7) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.professional_profiles; em text := lower(trim(p_email)); me text; iid uuid;
begin
  p := public.pc_pro();
  if em is null or em = '' then perform public.pc_fail('invalid_email'); end if;
  if p_days is null or p_days < 1 or p_days > 14 then perform public.pc_fail('invalid_field'); end if;
  if p_requested is null or cardinality(p_requested) < 1
     or (select count(distinct c) from unnest(p_requested) c) <> cardinality(p_requested)
     or not (p_requested <@ array['targets','restrictions','training_days','feedback','adherence']) then
    perform public.pc_fail('invalid_field');
  end if;
  select email into me from auth.users where id = auth.uid();
  if lower(coalesce(me, '')) = em then perform public.pc_fail('invite_self'); end if;
  if exists (select 1 from public.pro_links l join auth.users u on u.id = l.client_id
              where l.pro_id = auth.uid() and lower(u.email) = em) then
    perform public.pc_fail('already_client');
  end if;
  delete from public.pro_links where pro_id = auth.uid() and client_id is null and email = em;
  if (select count(*) from public.pro_links where pro_id = auth.uid() and (client_id is not null or expires_at > now())) >= 50 then
    perform public.pc_fail('too_many_clients');
  end if;
  insert into public.pro_links (pro_id, label, email, requested, token_hash, expires_at)
  values (auth.uid(), p_label, em, p_requested, p_token_hash, now() + make_interval(days => p_days)) returning id into iid;
  return iid;
end $$;

-- Cancel an invitation that was not accepted yet (the link stops working).
create or replace function public.pc_revoke(p_link uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  perform public.pc_pro();
  delete from public.pro_links where id = p_link and pro_id = auth.uid() and client_id is null;
  if not found then perform public.pc_fail('not_found'); end if;
end $$;

create or replace function public.pc_rename(p_link uuid, p_label text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  perform public.pc_pro();
  l := public.pc_my_link(p_link);
  update public.pro_links set label = p_label, updated_at = now() where id = l.id;
end $$;

create or replace function public.pc_set_targets(p_link uuid, p_kcal int, p_protein int, p_rest_kcal int, p_rest_protein int) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  perform public.pc_pro();
  l := public.pc_my_link(p_link);
  perform 1 from public.pro_links where id = l.id for update;   -- serialises with pc_consent (a withdrawal cannot slip between check and write)
  if not public.pc_has(l.id, 'targets') then perform public.pc_fail('consent_missing'); end if;
  if p_kcal is null or p_protein is null or (p_rest_kcal is null) <> (p_rest_protein is null) then perform public.pc_fail('invalid_field'); end if;
  update public.pro_links set kcal = p_kcal, protein = p_protein, rest_kcal = p_rest_kcal, rest_protein = p_rest_protein, updated_at = now()
   where id = l.id;
end $$;

create or replace function public.pc_set_diets(p_link uuid, p_diets text[]) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  perform public.pc_pro();
  l := public.pc_my_link(p_link);
  perform 1 from public.pro_links where id = l.id for update;   -- serialises with pc_consent (a withdrawal cannot slip between check and write)
  if not public.pc_has(l.id, 'restrictions') then perform public.pc_fail('consent_missing'); end if;
  if p_diets is null or not (p_diets <@ array['vegetarian','vegan']) then perform public.pc_fail('invalid_field'); end if;
  update public.pro_links set diets = (select coalesce(array_agg(distinct d order by d), '{}') from unnest(p_diets) d), updated_at = now()
   where id = l.id;
end $$;

create or replace function public.pc_set_training(p_link uuid, p_days int[]) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  perform public.pc_pro();
  l := public.pc_my_link(p_link);
  perform 1 from public.pro_links where id = l.id for update;   -- serialises with pc_consent (a withdrawal cannot slip between check and write)
  if not public.pc_has(l.id, 'training_days') then perform public.pc_fail('consent_missing'); end if;
  if p_days is null or exists (select 1 from unnest(p_days) d where d is null or d not between 1 and 7) then perform public.pc_fail('invalid_field'); end if;
  update public.pro_links set training_days = (select coalesce(array_agg(distinct d::smallint order by d::smallint), '{}') from unnest(p_days) d), updated_at = now()
   where id = l.id;
end $$;

-- Save the professional's working copy of one week (the client sees nothing until "Publish").
create or replace function public.pc_save_plan(p_link uuid, p_week date, p_meals jsonb, p_day_types text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  perform public.pc_pro();
  l := public.pc_my_link(p_link);
  perform 1 from public.pro_links where id = l.id for update;   -- serialises with pc_consent (a withdrawal cannot slip between check and write)
  if p_week is null or extract(isodow from p_week) <> 1 or p_week < current_date - 13 or p_week > current_date + 70 then
    perform public.pc_fail('invalid_week');
  end if;
  if not public.pc_valid_meals(p_meals) then perform public.pc_fail('invalid_field'); end if;
  if p_day_types is not null and (p_day_types !~ '^[TR]{7}$' or not public.pc_has(l.id, 'training_days')) then
    perform public.pc_fail(case when p_day_types ~ '^[TR]{7}$' then 'consent_missing' else 'invalid_field' end);
  end if;
  insert into public.pro_plans as pl (link_id, week, meals, day_types)
  values (l.id, p_week, p_meals, p_day_types)
  on conflict (link_id, week) do update set meals = excluded.meals, day_types = excluded.day_types, updated_at = now();
end $$;

-- Publish = the client now sees exactly the working copy. Marks on meals that
-- changed or were removed go (they were about another meal).
create or replace function public.pc_publish(p_link uuid, p_week date) returns timestamptz
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links; pl public.pro_plans;
begin
  perform public.pc_pro();
  l := public.pc_my_link(p_link);
  select * into pl from public.pro_plans where link_id = l.id and week = p_week for update;
  if not found or pl.meals = '{}'::jsonb then perform public.pc_fail('plan_empty'); end if;
  delete from public.pro_marks m where m.link_id = l.id and m.week = p_week
     and (not (pl.meals ? m.slot) or (pl.meals->m.slot->>'ref') is distinct from (pl.published->m.slot->>'ref'));
  update public.pro_plans set published = meals,
         published_day_types = case when public.pc_has(l.id, 'training_days') then day_types end,
         published_at = now(), updated_at = now()
   where link_id = l.id and week = p_week;
  return now();
end $$;

-- The professional ends the collaboration: everything of this client goes.
create or replace function public.pc_end(p_link uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  -- allowed even when the professional's Pro has lapsed: ending never needs a payment
  delete from public.pro_links where id = p_link and pro_id = auth.uid() and client_id is not null;
  if not found then perform public.pc_fail('not_found'); end if;
end $$;

-- ── the client ───────────────────────────────────────────────────────────────
-- What an invitation link leads to, before signing in (called by the server
-- only, with the service role, rate limited by the API): who invites, what was
-- verified and when, and which categories are asked. Never the client's data.
create or replace function public.pc_invite_preview(p_token_hash text) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare i public.pro_links;
begin
  select * into i from public.pro_links where token_hash = p_token_hash;
  if not found then return jsonb_build_object('status', 'unknown'); end if;
  return jsonb_build_object(
    'status', case when i.client_id is not null then 'used' when i.expires_at <= now() then 'expired' else 'ok' end,
    'pro', public.pc_pro_card(i.pro_id), 'requested', to_jsonb(i.requested));
end $$;

-- Accept, giving only the categories ticked (each one optional).
create or replace function public.pc_accept(p_token_hash text, p_granted text[]) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare i public.pro_links; em text; c text; pem text;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  select * into i from public.pro_links where token_hash = p_token_hash for update;
  if not found then perform public.pc_fail('invite_unknown'); end if;
  if i.client_id is not null then
    if i.client_id = auth.uid() then return i.id; end if;     -- double click: same answer, no error
    perform public.pc_fail('invite_used');
  end if;
  if i.expires_at <= now() then perform public.pc_fail('invite_expired'); end if;
  select email into em from auth.users where id = auth.uid();
  if lower(coalesce(em, '')) <> i.email then perform public.pc_fail('invite_other_email'); end if;
  if i.pro_id = auth.uid() then perform public.pc_fail('invite_self'); end if;
  -- the professional must still be allowed to work with clients
  select email into pem from auth.users where id = i.pro_id;
  if not exists (select 1 from public.professional_profiles p where p.user_id = i.pro_id and p.status = 'verified'
                    and (p.reverify_by is null or p.reverify_by > now()))
     or not public.pc_pro_paid(pem) then
    perform public.pc_fail('pro_unavailable');
  end if;
  if p_granted is null or not (p_granted <@ i.requested) then perform public.pc_fail('invalid_field'); end if;
  if exists (select 1 from public.pro_links where pro_id = i.pro_id and client_id = auth.uid()) then perform public.pc_fail('already_client'); end if;
  if (select count(*) from public.pro_links where client_id = auth.uid()) >= 3 then perform public.pc_fail('too_many_pros'); end if;
  update public.pro_links set client_id = auth.uid(), accepted_at = now(), updated_at = now() where id = i.id;
  foreach c in array (select coalesce(array_agg(distinct g), '{}') from unnest(p_granted) g) loop
    insert into public.pro_link_consents (link_id, category) values (i.id, c);
  end loop;
  return i.id;
end $$;

-- Everything the client's page shows: each professional (as verified), the
-- categories given, what the professional wrote about them, the published
-- plan of the week with the client's own marks, and the access log.
-- Opening it is what the professional sees as "last opened" (with 'adherence').
create or replace function public.pc_mine(p_week date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare out jsonb := '[]'::jsonb; l public.pro_links; pl public.pro_plans;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.pc_fail('invalid_week'); end if;
  update public.pro_links set client_seen_at = now() where client_id = auth.uid();
  for l in select * from public.pro_links where client_id = auth.uid() order by accepted_at, id loop
    select * into pl from public.pro_plans where link_id = l.id and week = p_week;
    out := out || jsonb_build_array(jsonb_build_object(
      'id', l.id, 'accepted_at', l.accepted_at, 'pro', public.pc_pro_card(l.pro_id),
      'requested', to_jsonb(l.requested),
      'consents', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'granted_at', c.granted_at) order by c.category)
                              from public.pro_link_consents c where c.link_id = l.id and c.withdrawn_at is null), '[]'::jsonb),
      'targets', jsonb_build_object('kcal', l.kcal, 'protein', l.protein, 'rest_kcal', l.rest_kcal, 'rest_protein', l.rest_protein),
      'diets', to_jsonb(l.diets), 'training_days', to_jsonb(l.training_days),
      'week', p_week,
      'plan', pl.published, 'day_types', pl.published_day_types, 'published_at', pl.published_at,
      'weeks_published', coalesce((select jsonb_agg(x.week order by x.week) from public.pro_plans x
                                     where x.link_id = l.id and x.published is not null and x.week between p_week - 28 and p_week + 14), '[]'::jsonb),
      'marks', coalesce((select jsonb_agg(jsonb_build_object('slot', m.slot, 'status', m.status, 'stars', m.stars,
                           'recommend', m.recommend, 'note', m.note) order by m.slot)
                           from public.pro_marks m where m.link_id = l.id and m.week = p_week), '[]'::jsonb),
      'access', coalesce((select jsonb_agg(jsonb_build_object('what', a.what, 'at', a.at) order by a.at desc)
                            from (select what, at from public.pro_access_log where link_id = l.id order by at desc limit 30) a), '[]'::jsonb)));
  end loop;
  return jsonb_build_object('week', p_week, 'pros', out);
end $$;

-- Give or withdraw one category. Withdrawing deletes at once what the
-- professional wrote under it; the client's own marks stay and are hidden.
create or replace function public.pc_consent(p_link uuid, p_category text, p_granted boolean) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  l := public.pc_client_link(p_link);
  perform 1 from public.pro_links where id = l.id for update;   -- one consent change at a time per link (see pc_set_targets)
  if p_granted is null or p_category is null or not (p_category = any(l.requested)) then perform public.pc_fail('invalid_field'); end if;
  if p_granted then
    if not public.pc_has(l.id, p_category) then
      insert into public.pro_link_consents (link_id, category) values (l.id, p_category);
    end if;
    return;
  end if;
  update public.pro_link_consents set withdrawn_at = now() where link_id = l.id and category = p_category and withdrawn_at is null;
  if p_category = 'targets' then
    update public.pro_links set kcal = null, protein = null, rest_kcal = null, rest_protein = null, updated_at = now() where id = l.id;
  elsif p_category = 'restrictions' then
    update public.pro_links set diets = '{}', updated_at = now() where id = l.id;
  elsif p_category = 'training_days' then
    update public.pro_links set training_days = '{}', updated_at = now() where id = l.id;
    update public.pro_plans set day_types = null, published_day_types = null where link_id = l.id;
  end if;
end $$;

-- The client marks a published meal: cooked or not, and optionally a rating,
-- "would recommend" and a short note.
create or replace function public.pc_mark(p_link uuid, p_week date, p_slot text, p_status text, p_stars int, p_recommend boolean, p_note text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links; pl public.pro_plans;
begin
  l := public.pc_client_link(p_link);
  if p_week is null or p_slot is null or p_slot !~ '^d[1-7][lc]$' or p_status not in ('cooked', 'skipped') then perform public.pc_fail('invalid_field'); end if;
  if p_status = 'skipped' and (p_stars is not null or p_recommend is not null) then perform public.pc_fail('invalid_field'); end if;
  select * into pl from public.pro_plans where link_id = l.id and week = p_week;
  if not found or pl.published is null or not (pl.published ? p_slot) then perform public.pc_fail('not_found'); end if;
  if p_week + (substr(p_slot, 2, 1)::int - 1) > current_date then perform public.pc_fail('too_early'); end if;
  if p_week < current_date - 34 then perform public.pc_fail('too_late'); end if;
  insert into public.pro_marks as m (link_id, week, slot, status, stars, recommend, note)
  values (l.id, p_week, p_slot, p_status, p_stars, p_recommend, nullif(p_note, ''))
  on conflict (link_id, week, slot) do update
    set status = excluded.status, stars = excluded.stars, recommend = excluded.recommend, note = excluded.note, marked_at = now();
end $$;

create or replace function public.pc_unmark(p_link uuid, p_week date, p_slot text) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  l := public.pc_client_link(p_link);
  delete from public.pro_marks where link_id = l.id and week = p_week and slot = p_slot;
end $$;

-- The client ends the collaboration: everything of this link goes.
create or replace function public.pc_leave(p_link uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l public.pro_links;
begin
  l := public.pc_client_link(p_link);
  delete from public.pro_links where id = l.id;
end $$;

-- GDPR art. 15 / 20: what this account holds in the collaborations, for the
-- account export. READ ONLY: unlike pc_home / pc_mine it writes nothing (no
-- access-log entry, no "last opened"), so an export never shows the other side
-- an access that did not happen. Invitation secrets (token_hash) never leave.
--   as_client:       each professional, the consent history (given / withdrawn),
--                    what the professional set for you, every published plan,
--                    your marks, the access log
--   as_professional: your invitations and collaborations (how you named each
--                    person, what you asked, current consents, which weeks you
--                    planned and published). The client's own marks and notes
--                    are the client's data and are in the client's export.
create or replace function public.pc_export() returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  return jsonb_build_object(
    'as_client', coalesce((select jsonb_agg(jsonb_build_object(
        'professional', public.pc_pro_card(l.pro_id), 'accepted_at', l.accepted_at, 'requested', to_jsonb(l.requested),
        'consent_history', coalesce((select jsonb_agg(jsonb_build_object('category', c.category, 'granted_at', c.granted_at, 'withdrawn_at', c.withdrawn_at)
                                       order by c.granted_at, c.id) from public.pro_link_consents c where c.link_id = l.id), '[]'::jsonb),
        'set_for_you', jsonb_build_object('kcal', l.kcal, 'protein', l.protein, 'rest_kcal', l.rest_kcal, 'rest_protein', l.rest_protein,
                                          'diets', to_jsonb(l.diets), 'training_days', to_jsonb(l.training_days)),
        'last_opened', l.client_seen_at,
        'published_plans', coalesce((select jsonb_agg(jsonb_build_object('week', p.week, 'meals', p.published,
                                       'day_types', p.published_day_types, 'published_at', p.published_at) order by p.week)
                                       from public.pro_plans p where p.link_id = l.id and p.published is not null), '[]'::jsonb),
        'your_marks', coalesce((select jsonb_agg(jsonb_build_object('week', m.week, 'slot', m.slot, 'status', m.status, 'stars', m.stars,
                                  'recommend', m.recommend, 'note', m.note, 'marked_at', m.marked_at) order by m.week, m.slot)
                                  from public.pro_marks m where m.link_id = l.id), '[]'::jsonb),
        'access_log', coalesce((select jsonb_agg(jsonb_build_object('what', a.what, 'at', a.at) order by a.at)
                                  from public.pro_access_log a where a.link_id = l.id), '[]'::jsonb)
      ) order by l.accepted_at, l.id) from public.pro_links l where l.client_id = auth.uid()), '[]'::jsonb),
    'as_professional', coalesce((select jsonb_agg(jsonb_build_object(
        'label', l.label, 'email', l.email, 'requested', to_jsonb(l.requested), 'invited_at', l.created_at,
        'expires_at', case when l.accepted_at is null then l.expires_at end, 'accepted_at', l.accepted_at,
        'consents_now', coalesce((select jsonb_agg(c.category order by c.category) from public.pro_link_consents c
                                    where c.link_id = l.id and c.withdrawn_at is null), '[]'::jsonb),
        'plans', coalesce((select jsonb_agg(jsonb_build_object('week', p.week, 'published_at', p.published_at) order by p.week)
                             from public.pro_plans p where p.link_id = l.id), '[]'::jsonb)
      ) order by l.created_at, l.id) from public.pro_links l where l.pro_id = auth.uid()), '[]'::jsonb));
end $$;

-- ── privileges and RLS ───────────────────────────────────────────────────────
alter table public.pro_links          enable row level security;
alter table public.pro_link_consents  enable row level security;
alter table public.pro_plans          enable row level security;
alter table public.pro_marks          enable row level security;
alter table public.pro_access_log     enable row level security;
-- nobody reads or writes these tables directly: only through the pc_* functions
revoke all on public.pro_links, public.pro_link_consents, public.pro_plans, public.pro_marks, public.pro_access_log
  from anon, authenticated;
grant all on public.pro_links, public.pro_link_consents, public.pro_plans, public.pro_marks, public.pro_access_log to service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'pc_fail(text)', 'pc_pro_paid(text)', 'pc_pro()', 'pc_has(uuid, text)', 'pc_my_link(uuid)', 'pc_client_link(uuid)',
    'pc_pro_card(uuid)', 'pc_valid_meals(jsonb)', 'pc_adherence(uuid, date)', 'pc_link_view(public.pro_links, date)',
    'pc_home(date)', 'pc_client(uuid, date)', 'pc_invite(text, text, text[], text, integer)', 'pc_revoke(uuid)',
    'pc_rename(uuid, text)', 'pc_set_targets(uuid, integer, integer, integer, integer)', 'pc_set_diets(uuid, text[])',
    'pc_set_training(uuid, integer[])', 'pc_save_plan(uuid, date, jsonb, text)', 'pc_publish(uuid, date)', 'pc_end(uuid)',
    'pc_invite_preview(text)', 'pc_accept(text, text[])', 'pc_mine(date)', 'pc_consent(uuid, text, boolean)',
    'pc_mark(uuid, date, text, text, integer, boolean, text)', 'pc_unmark(uuid, date, text)', 'pc_leave(uuid)', 'pc_export()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  -- signed-in people call these with their own session; each checks the caller
  foreach f in array array[
    'pc_home(date)', 'pc_client(uuid, date)', 'pc_invite(text, text, text[], text, integer)', 'pc_revoke(uuid)',
    'pc_rename(uuid, text)', 'pc_set_targets(uuid, integer, integer, integer, integer)', 'pc_set_diets(uuid, text[])',
    'pc_set_training(uuid, integer[])', 'pc_save_plan(uuid, date, jsonb, text)', 'pc_publish(uuid, date)', 'pc_end(uuid)',
    'pc_accept(text, text[])', 'pc_mine(date)', 'pc_consent(uuid, text, boolean)',
    'pc_mark(uuid, date, text, text, integer, boolean, text)', 'pc_unmark(uuid, date, text)', 'pc_leave(uuid)', 'pc_export()']
  loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
