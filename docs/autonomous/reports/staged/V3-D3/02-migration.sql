-- V3-D3 · STEP 2 · MIGRATION — sync across devices (spec V3 §2.3, CA-1.3, CA-1.9,
-- CA-2.4, CA-2.5; plan phase D, package D3 + the safe import of §2.3 / Q1).
-- STAGED ONLY. Nobody runs this automatically. Run AFTER V3-C1 (it needs
-- tokens.tier), on the Supabase TEST project first, then, after approval, on
-- production. Idempotent and atomic. Additive only. Rollback: 04-rollback.sql.
-- Independent of V3-E1 (the household): either may be applied first.
--
-- What is kept per account: the current plan, every week of the plan history
-- (no limit), the versions that lost a conflict or an import, favorites,
-- 👍/👎 and the "I already have" pantry list. No health data.
--
-- Who may do what is decided HERE, not in the page or the API:
--   * each person reads only their own rows (RLS below) and nobody writes
--     these tables directly: every change goes through sync_push /
--     sync_undo_import, which use auth.uid() — never an id from the request;
--   * saving needs Premium (an active tier 'premium' purchase on the account's
--     verified email). Without it everything already saved stays readable and
--     nothing is lost; only new changes stop;
--   * conflicts: for the current plan the last modification wins (the moment
--     the person changed it, as sent by the device), and the other version is
--     kept in sync_versions (shown in the plan history). Favorites, 👍/👎 and
--     the pantry: the last change of each item wins; removals are kept as
--     inactive rows so that every device learns about them;
--   * an import of a browser's local data (Q1) is additive: it never
--     overwrites what the account already has (a different plan becomes a
--     version), it is all-or-nothing (one transaction) and every row it creates
--     carries its import id, so "Undo import" (30 days, decision D-5) removes
--     exactly those rows that nobody changed since.
-- Errors are raised as 'sync:<code>' so the API can answer precisely.
begin;

-- ── tables ───────────────────────────────────────────────────────────────────
-- one counter per account: every change gets the next revision, devices ask
-- "what changed after revision N?"
create table if not exists public.sync_state (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  rev         bigint not null default 0,
  updated_at  timestamptz not null default now()
);

create table if not exists public.sync_imports (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  undone_at   timestamptz,
  counts      jsonb not null default '{}'::jsonb
);
create index if not exists sync_imports_user_idx on public.sync_imports (user_id, created_at desc);

-- favorites (item = the recipe's English name, val = how it was shown),
-- 👍/👎 (item = recipe id, val = 'like' | 'dislike'), pantry (item = staple key)
create table if not exists public.sync_items (
  user_id     uuid not null references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('fav', 'taste', 'pantry')),
  item        text not null check (char_length(item) between 1 and 160),
  val         text check (val is null or char_length(val) <= 400),
  active      boolean not null default true,
  import_id   uuid references public.sync_imports(id) on delete set null,
  rev         bigint not null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, kind, item),
  constraint sync_items_taste check (kind <> 'taste' or val in ('like', 'dislike'))
);
create index if not exists sync_items_rev_idx on public.sync_items (user_id, rev);

-- the current plan: slots in the planner's 'mp:plan' shape ({} = empty plan);
-- saved_at = when the person changed it (ms, from the device)
create table if not exists public.sync_plan (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  slots       jsonb not null default '{}'::jsonb
              check (jsonb_typeof(slots) = 'object' and octet_length(slots::text) <= 32768),
  saved_at    bigint not null default 0,
  import_id   uuid references public.sync_imports(id) on delete set null,
  rev         bigint not null,
  updated_at  timestamptz not null default now()
);

-- the plan history: one row per week (the Monday), no limit on the number of weeks
create table if not exists public.sync_weeks (
  user_id     uuid not null references auth.users(id) on delete cascade,
  week        date not null check (extract(isodow from week) = 1),
  slots       jsonb not null
              check (jsonb_typeof(slots) = 'object' and octet_length(slots::text) <= 32768),
  saved_at    bigint not null default 0,
  removed     boolean not null default false,
  import_id   uuid references public.sync_imports(id) on delete set null,
  rev         bigint not null,
  updated_at  timestamptz not null default now(),
  primary key (user_id, week)
);
create index if not exists sync_weeks_rev_idx on public.sync_weeks (user_id, rev);

-- plans that lost a conflict or an import: never thrown away, shown in the history
create table if not exists public.sync_versions (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references auth.users(id) on delete cascade,
  slots       jsonb not null
              check (jsonb_typeof(slots) = 'object' and octet_length(slots::text) <= 32768),
  saved_at    bigint not null default 0,
  reason      text not null check (reason in ('conflict', 'import')),
  removed     boolean not null default false,
  import_id   uuid references public.sync_imports(id) on delete set null,
  rev         bigint not null,
  created_at  timestamptz not null default now()
);
create index if not exists sync_versions_rev_idx on public.sync_versions (user_id, rev);

-- ── helpers ──────────────────────────────────────────────────────────────────
create or replace function public.sync_fail(p_code text) returns void
language plpgsql as $$ begin raise exception 'sync:%', p_code using errcode = 'P0001'; end $$;

-- Active Premium on the caller's verified email (same rule as check-access:
-- several rows, NULL = lifetime, seconds or milliseconds tolerated).
create or replace function public.sync_premium() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (
    select 1 from auth.users u join public.tokens t on lower(trim(t.email)) = lower(trim(u.email))
     where u.id = auth.uid()
       and coalesce(t.tier, 'premium') = 'premium'
       and (t.expires_at is null
            or (case when t.expires_at < 1000000000000 then t.expires_at * 1000 else t.expires_at end)
               > (extract(epoch from now()) * 1000)::bigint))
$$;

-- the next revision of the caller's account (the row lock also serializes two
-- devices saving at the same moment)
create or replace function public.sync_next_rev(p_user uuid) returns bigint
language sql security definer set search_path = public, pg_temp as $$
  insert into public.sync_state as s (user_id, rev) values (p_user, 1)
  on conflict (user_id) do update set rev = s.rev + 1, updated_at = now()
  returning rev
$$;

-- only the planner's slot ids, each with the three known string/number fields
create or replace function public.sync_slots_ok(p jsonb) returns boolean
language sql immutable as $$
  select jsonb_typeof(p) = 'object'
     and octet_length(p::text) <= 32768
     and not exists (
       select 1 from jsonb_each(p) e
        where e.key !~ '^d[1-7][lc]$'
           or jsonb_typeof(e.value) <> 'object'
           or exists (select 1 from jsonb_object_keys(e.value) k where k not in ('en', 'raw', 'recipeId'))
           or (e.value ? 'en' and (jsonb_typeof(e.value->'en') <> 'string' or char_length(e.value->>'en') > 160))
           or (e.value ? 'raw' and (jsonb_typeof(e.value->'raw') <> 'string' or char_length(e.value->>'raw') > 160))
           or (e.value ? 'recipeId' and jsonb_typeof(e.value->'recipeId') not in ('string', 'number')))
$$;

-- keep a plan as a version, unless the same plan is already kept (a repeated
-- import or the same conflict twice); returns 1 when a row was added
create or replace function public.sync_keep_version(p_user uuid, p_slots jsonb, p_saved bigint, p_reason text,
                                                    p_import uuid, p_rev bigint) returns int
language plpgsql security definer set search_path = public, pg_temp as $fn$
begin
  if p_slots = '{}'::jsonb or exists (select 1 from public.sync_versions
                                       where user_id = p_user and not removed and slots = p_slots) then
    return 0;
  end if;
  insert into public.sync_versions (user_id, slots, saved_at, reason, import_id, rev)
  values (p_user, p_slots, p_saved, p_reason, p_import, p_rev);
  return 1;
end $fn$;

-- ── reading: everything that changed after revision p_since (0 = all) ────────
create or replace function public.sync_pull(p_since bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  cur bigint;
  since bigint := coalesce(p_since, 0);
  full_ boolean;
begin
  if uid is null then perform public.sync_fail('not_signed_in'); end if;
  select rev into cur from public.sync_state where user_id = uid;
  cur := coalesce(cur, 0);
  if since < 0 or since > cur then since := 0; end if;   -- unknown cursor: start again from everything
  full_ := since = 0;
  return jsonb_build_object(
    'user', uid,
    'rev', cur,
    'full', full_,
    'premium', public.sync_premium(),
    'plan', (select jsonb_build_object('slots', p.slots, 'saved_at', p.saved_at, 'rev', p.rev)
               from public.sync_plan p where p.user_id = uid and p.rev > since),
    'items', coalesce((select jsonb_agg(jsonb_build_object('k', i.kind, 'i', i.item, 'v', i.val, 'on', i.active) order by i.rev, i.kind, i.item)
                         from public.sync_items i
                        where i.user_id = uid and i.rev > since and (i.active or not full_)), '[]'::jsonb),
    'weeks', coalesce((select jsonb_agg(jsonb_build_object('w', w.week, 'slots', w.slots, 's', w.saved_at, 'del', w.removed) order by w.week)
                         from public.sync_weeks w
                        where w.user_id = uid and w.rev > since and (not w.removed or not full_)), '[]'::jsonb),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('id', v.id, 'slots', v.slots, 's', v.saved_at, 'reason', v.reason, 'del', v.removed) order by v.id)
                            from public.sync_versions v
                           where v.user_id = uid and v.rev > since and (not v.removed or not full_)), '[]'::jsonb),
    'import', (select jsonb_build_object('id', m.id, 'at', m.created_at, 'until', m.created_at + interval '30 days', 'counts', m.counts)
                 from public.sync_imports m
                where m.user_id = uid and m.undone_at is null and m.created_at > now() - interval '30 days'
                order by m.created_at desc limit 1));
end $$;

-- ── saving: one batch of changes from one device, all or nothing ─────────────
--   p_plan   {slots, s (ms), base (the plan revision the device last saw)} or null
--   p_items  [{k, i, v, on}]   (on=false: removed)
--   p_weeks  [{w: 'YYYY-MM-DD', slots, s}]
--   p_import true: this batch is the browser's local data being added to the
--            account (additive, tagged, undoable for 30 days)
create or replace function public.sync_push(p_plan jsonb default null, p_items jsonb default '[]'::jsonb,
                                            p_weeks jsonb default '[]'::jsonb, p_import boolean default false)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  r bigint;
  imp uuid := null;
  e jsonb;
  k text; it text; v text; act boolean;
  wk date; sl jsonb; sa bigint;
  cur public.sync_plan;
  plan_result text := 'none';
  n_items int := 0; n_weeks int := 0; n_versions int := 0; plan_added boolean := false;
  hit int;
begin
  if uid is null then perform public.sync_fail('not_signed_in'); end if;
  if not public.sync_premium() then perform public.sync_fail('premium_needed'); end if;
  p_items := coalesce(p_items, '[]'::jsonb);
  p_weeks := coalesce(p_weeks, '[]'::jsonb);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 3000 then perform public.sync_fail('invalid_items'); end if;
  if jsonb_typeof(p_weeks) <> 'array' or jsonb_array_length(p_weeks) > 600 then perform public.sync_fail('invalid_weeks'); end if;
  if p_plan is not null and (jsonb_typeof(p_plan) <> 'object' or not public.sync_slots_ok(p_plan->'slots')) then
    perform public.sync_fail('invalid_plan');
  end if;

  r := public.sync_next_rev(uid);
  if p_import then
    insert into public.sync_imports (user_id) values (uid) returning id into imp;
  end if;

  -- favorites, 👍/👎, pantry
  for e in select x from jsonb_array_elements(p_items) x loop
    if jsonb_typeof(e) <> 'object' then perform public.sync_fail('invalid_items'); end if;
    k := e->>'k'; it := e->>'i'; v := e->>'v';
    act := coalesce((e->>'on')::boolean, true);
    if k is null or k not in ('fav', 'taste', 'pantry') or it is null or char_length(it) not between 1 and 160
       or (v is not null and char_length(v) > 400)
       or (k = 'taste' and act and (v is null or v not in ('like', 'dislike'))) then
      perform public.sync_fail('invalid_items');
    end if;
    if k = 'taste' and not act then v := coalesce(v, 'like'); end if;   -- an inactive row keeps a valid value
    if p_import then
      if not act then continue; end if;
      -- additive: a new item, or one the account had removed; never changes an active one
      insert into public.sync_items as s (user_id, kind, item, val, active, import_id, rev)
      values (uid, k, it, v, true, imp, r)
      on conflict (user_id, kind, item) do update
        set val = excluded.val, active = true, import_id = imp, rev = r, updated_at = now()
        where not s.active;
      get diagnostics hit = row_count;
      n_items := n_items + hit;
    else
      insert into public.sync_items as s (user_id, kind, item, val, active, import_id, rev)
      values (uid, k, it, v, act, null, r)
      on conflict (user_id, kind, item) do update
        set val = excluded.val, active = excluded.active, import_id = null, rev = r, updated_at = now()
        where s.active is distinct from excluded.active or s.val is distinct from excluded.val;
    end if;
  end loop;

  -- the plan history (weeks are never deleted by a device)
  for e in select x from jsonb_array_elements(p_weeks) x loop
    if jsonb_typeof(e) <> 'object' or coalesce(e->>'w', '') !~ '^\d{4}-\d{2}-\d{2}$' then perform public.sync_fail('invalid_weeks'); end if;
    begin wk := (e->>'w')::date; exception when others then perform public.sync_fail('invalid_weeks'); end;
    sl := e->'slots';
    sa := coalesce((e->>'s')::bigint, 0);
    if extract(isodow from wk) <> 1 or not public.sync_slots_ok(sl) or sl = '{}'::jsonb then perform public.sync_fail('invalid_weeks'); end if;
    if p_import then
      insert into public.sync_weeks as s (user_id, week, slots, saved_at, removed, import_id, rev)
      values (uid, wk, sl, sa, false, imp, r)
      on conflict (user_id, week) do update
        set slots = excluded.slots, saved_at = excluded.saved_at, removed = false, import_id = imp, rev = r, updated_at = now()
        where s.removed;
      get diagnostics hit = row_count;
      n_weeks := n_weeks + hit;
    else
      insert into public.sync_weeks as s (user_id, week, slots, saved_at, removed, import_id, rev)
      values (uid, wk, sl, sa, false, null, r)
      on conflict (user_id, week) do update
        set slots = excluded.slots, saved_at = excluded.saved_at, removed = false, import_id = null, rev = r, updated_at = now()
        where (excluded.saved_at >= s.saved_at or s.removed) and (s.slots <> excluded.slots or s.removed);
    end if;
  end loop;

  -- the current plan
  if p_plan is not null then
    sl := p_plan->'slots';
    sa := coalesce((p_plan->>'s')::bigint, 0);
    select * into cur from public.sync_plan where user_id = uid for update;
    if not found then
      insert into public.sync_plan (user_id, slots, saved_at, import_id, rev) values (uid, sl, sa, imp, r);
      plan_result := 'saved'; plan_added := p_import and sl <> '{}'::jsonb;
    elsif cur.slots = sl then
      plan_result := 'same';
    elsif p_import then
      if cur.slots = '{}'::jsonb then
        update public.sync_plan set slots = sl, saved_at = sa, import_id = imp, rev = r, updated_at = now() where user_id = uid;
        plan_result := 'saved'; plan_added := true;
      elsif sl <> '{}'::jsonb then
        -- the account already has a plan: it stays; this browser's plan is kept as a version
        n_versions := n_versions + public.sync_keep_version(uid, sl, sa, 'import', imp, r);
        plan_result := 'kept_account';
      end if;
    elsif coalesce((p_plan->>'base')::bigint, -1) = cur.rev then
      -- nobody else changed it since this device last saw it
      update public.sync_plan set slots = sl, saved_at = sa, import_id = null, rev = r, updated_at = now() where user_id = uid;
      plan_result := 'saved';
    elsif sa >= cur.saved_at then
      -- both changed it: the later change wins, the other one is kept
      perform public.sync_keep_version(uid, cur.slots, cur.saved_at, 'conflict', null, r);
      update public.sync_plan set slots = sl, saved_at = sa, import_id = null, rev = r, updated_at = now() where user_id = uid;
      plan_result := 'saved';
    else
      perform public.sync_keep_version(uid, sl, sa, 'conflict', null, r);
      plan_result := 'kept_account';
    end if;
  end if;

  -- keep at most 100 versions per account (the oldest go first)
  update public.sync_versions set removed = true, rev = r
   where user_id = uid and not removed
     and id not in (select id from public.sync_versions where user_id = uid and not removed order by id desc limit 100);

  if p_import then
    update public.sync_imports
       set counts = jsonb_build_object('items', n_items, 'weeks', n_weeks, 'plan', plan_added, 'versions', n_versions)
     where id = imp;
  end if;

  return jsonb_build_object('rev', r, 'plan', plan_result,
    'plan_rev', (select p.rev from public.sync_plan p where p.user_id = uid),
    -- the account's plan when this device's plan did not win: the device shows it at once
    'plan_now', case when plan_result = 'kept_account' then
      (select jsonb_build_object('slots', p.slots, 'saved_at', p.saved_at, 'rev', p.rev) from public.sync_plan p where p.user_id = uid) end,
    'import', case when p_import then jsonb_build_object('id', imp,
      'counts', jsonb_build_object('items', n_items, 'weeks', n_weeks, 'plan', plan_added, 'versions', n_versions)) end);
end $$;

-- ── undo an import (30 days): removes exactly what it added and nobody changed since
create or replace function public.sync_undo_import(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  uid uuid := auth.uid();
  m public.sync_imports;
  r bigint;
begin
  if uid is null then perform public.sync_fail('not_signed_in'); end if;
  select * into m from public.sync_imports where id = p_id and user_id = uid for update;
  if not found then perform public.sync_fail('not_found'); end if;
  if m.undone_at is not null then perform public.sync_fail('already_undone'); end if;
  if m.created_at <= now() - interval '30 days' then perform public.sync_fail('expired'); end if;
  r := public.sync_next_rev(uid);
  update public.sync_items set active = false, import_id = null, rev = r, updated_at = now()
   where user_id = uid and import_id = p_id;
  update public.sync_weeks set removed = true, import_id = null, rev = r, updated_at = now()
   where user_id = uid and import_id = p_id;
  update public.sync_plan set slots = '{}'::jsonb, import_id = null, rev = r, updated_at = now()
   where user_id = uid and import_id = p_id;
  update public.sync_versions set removed = true, import_id = null, rev = r
   where user_id = uid and import_id = p_id;
  update public.sync_imports set undone_at = now() where id = p_id;
  return jsonb_build_object('rev', r);
end $$;

-- ── privileges and RLS ───────────────────────────────────────────────────────
alter table public.sync_state     enable row level security;
alter table public.sync_imports   enable row level security;
alter table public.sync_items     enable row level security;
alter table public.sync_plan      enable row level security;
alter table public.sync_weeks     enable row level security;
alter table public.sync_versions  enable row level security;

revoke all on public.sync_state, public.sync_imports, public.sync_items, public.sync_plan,
              public.sync_weeks, public.sync_versions from anon, authenticated;
-- each person may READ their own rows (RLS below); nobody writes directly
grant select on public.sync_state, public.sync_imports, public.sync_items, public.sync_plan,
                public.sync_weeks, public.sync_versions to authenticated;
grant all on public.sync_state, public.sync_imports, public.sync_items, public.sync_plan,
             public.sync_weeks, public.sync_versions to service_role;

drop policy if exists sync_own on public.sync_state;
create policy sync_own on public.sync_state for select to authenticated using (user_id = auth.uid());
drop policy if exists sync_own on public.sync_imports;
create policy sync_own on public.sync_imports for select to authenticated using (user_id = auth.uid());
drop policy if exists sync_own on public.sync_items;
create policy sync_own on public.sync_items for select to authenticated using (user_id = auth.uid());
drop policy if exists sync_own on public.sync_plan;
create policy sync_own on public.sync_plan for select to authenticated using (user_id = auth.uid());
drop policy if exists sync_own on public.sync_weeks;
create policy sync_own on public.sync_weeks for select to authenticated using (user_id = auth.uid());
drop policy if exists sync_own on public.sync_versions;
create policy sync_own on public.sync_versions for select to authenticated using (user_id = auth.uid());

-- functions: the three entry points for signed-in users, the helpers for the server only
do $$
declare f text;
begin
  foreach f in array array['sync_fail(text)', 'sync_premium()', 'sync_next_rev(uuid)', 'sync_slots_ok(jsonb)',
                           'sync_keep_version(uuid, jsonb, bigint, text, uuid, bigint)',
                           'sync_pull(bigint)', 'sync_push(jsonb, jsonb, jsonb, boolean)', 'sync_undo_import(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
  foreach f in array array['sync_pull(bigint)', 'sync_push(jsonb, jsonb, jsonb, boolean)', 'sync_undo_import(uuid)']
  loop
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

commit;
