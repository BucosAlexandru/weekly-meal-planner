-- V3-P2 · STEP 2 · MIGRATION — Pro V3 extended: several occupations per
-- professional, qualification separate from the right to practise, and a
-- ceiling on the client data a professional may ask for
-- (docs/ai/PRO_V3_EXTENDED_SPEC.md §3, matrix, adaptation plan A1–A3, A5).
-- STAGED ONLY. Nobody runs this automatically. Run AFTER V3-C1, V3-F1, V3-F2
-- and V3-F3, on the Supabase TEST project first; production only after the
-- owner's separate approval (spec §6, P4). Atomic, re-runnable. Additive: no
-- existing table changes shape (one check on profession is widened), no existing row is deleted. Rollback: 04-rollback.sql.
--
-- Revision 2 (19.12.2026), after the independent review (docs/ai/pro-v3/REVIEW_P1.md):
--   B1  a professional with NO usable category is treated as unverified everywhere
--       (pc_pro, pc_pro_card): no client list, no plan, no access-log row;
--   B2  occupation rows that were ever decided cannot be deleted; the review log
--       survives (occupation_id → SET NULL); rule A1 ends for good at the first
--       occupation row (durable marker), so deleting rows never brings it back;
--       a suspended occupation can be reopened by the administrator only;
--   B3  the decided fields are protected by WHO runs the statement (the API roles
--       may never write them), not by a session flag; service_role gets only the
--       privileges it needs; TRUNCATE is refused on the log and the catalog;
--   N1  specializations come from a catalog; clinical / disabled ones block verification;
--   N2  occupations outside the pilot (in_pilot = false) cannot be verified;
--   N3  verifying needs a confirmed register entry or an accepted credential;
--       'nutrition' needs a confirmed or documented right to practise; only open
--       practice countries (RO for the pilot, D-PRO-7); credential decisions are
--       the administrator's; re-verification ends no later than the earliest
--       credential expiry;
--   N4  renewal: 'verify' also from 'verified' (the grant stays until decided);
--       re-verification within 12 months (D-6);
--   N12 the 5-occupation cap locks the profile row (no race).
-- Revision 3 (19.12.2026), after the second review round:
--   BLK-1 rule A1 is a CLOSED snapshot (pro_legacy_a1), taken when this migration
--         first runs and owned by the database owner only: deleting and re-creating
--         a profile, or verifying one later through the API, never enters it;
--   BLK-2 an accepted or rejected credential is frozen for the API (no edit, no
--         delete); only pending evidence can change;
--   NB-1 the expiry cap counts only valid credentials; a verification that would
--         end in the past is refused;
--   NB-2 cancelling an invitation (pc_revoke) needs no verification, like pc_end;
--   NB-3 no access-log row when no allowed category is shown;
--   NB-4 "who may write decided fields" is an allow-list (the table owner), not a deny-list;
--   NB-6 'reopen' clears the previous verification like an edit does;
--   NB-7 a closed country or an occupation taken out of the pilot stops counting at once.
-- Revision 4 (19.12.2026), after the third review round:
--   R3-BLK-1 the API cannot delete the document behind decided evidence (the FK
--         SET NULL runs as the owner, so it is refused before, on pro_documents);
--   R3-NB-1 the delete guards ask WHO deletes (pv_api_role), not the trigger depth:
--         a trigger of the API's own cannot raise the depth to slip through;
--   R3-NB-2 the API cannot delete a profile that has decided occupations or evidence
--         (account deletion cascades from auth.users and still removes everything);
--   R3-NB-3 v3_cred_review: optional p_expected (what the administrator saw); a
--         different row gives 'status_changed'; the log keeps the decided evidence;
--   R3-NB-4 pc_pro_card lists only occupations that count (catalog, pilot, country);
--   R3-NB-5 (documented) a rollback followed by a new run takes a NEW A1 snapshot.
-- Revision 5 (19.12.2026), the non-blocking items of the fourth review round:
--   R4-NB-1 decisions and deletions serialise: the review functions lock the profile
--         (and the document) and answer 'not_found' when it is gone; the delete
--         guards lock the rows they judge before judging them;
--   R4-NB-2 the migration stops if the V3/P2 objects do not share one owner
--         (pv_api_role and the cascades depend on it);
--   R4-NB-3 p_expected is read as a credential row (types normalised, extra keys
--         ignored); the log also names the document's file and size;
--   R4-NB-4 no role gets EXECUTE on the trigger functions (a trigger needs none).
-- Revision 8 (20.12.2026), after the independent review of the P2 code: the limits
-- no longer count what can never be deleted (documents behind decided evidence,
-- refused occupations; hard stops 100 and 15), and renewing an occupation also
-- extends the profile's own date. After round 2: a refused occupation that comes back
-- counts again; the rollback never gives a suspended professional access back. (Revision 7: 20 documents, rollback claims.)
-- Revision 6 (20.12.2026), needed by the P2 API and screens:
--   P2-1  professional_profiles.profession also accepts 'other': a coach, a
--         physiotherapist or a physician is never stored (or shown) as a dietitian,
--         nutritionist or trainer. 'other' gives nothing by itself (rule A1 ignores it);
--   P2-2  v3_occ_review: optional p_expected_updated_at (what the administrator
--         saw); an occupation edited meanwhile gives 'status_changed';
--   P2-4  pro_document_access_log (append-only): each time the administrator is given
--         a link to a professional's document (spec §4.6);
--   P2-3  pc_pro_card names the domain of each occupation (the page layout).
--   NB-5 (documented, not changed): v3_occ_review / v3_cred_review trust the
--         admin_email the server passes, exactly like V3-F1's v3_pro_review; who is an
--         administrator is decided in api/admin-pro.js (ADMIN_EMAILS).
--
-- What it adds
--   * pro_occupation_catalog, pro_specialization_catalog, pro_practice_countries;
--   * pro_occupations (1–5 per professional) with status, GRANTED tier (≤ ceiling,
--     never 'clinical') and right-to-practise record; pro_credentials;
--   * pro_occupation_reviews (append-only, survives row deletion);
--   * pro_legacy_a1: closed snapshot of the professionals under the transitional rule A1;
--   * pv_categories(user): the client-data categories usable NOW.
-- What it changes in V3-F3 (same signatures; the client's side is unchanged)
--   * pc_pro(): also requires at least one usable category (B1);
--   * pc_has(link, category): for the PROFESSIONAL of the link, also the ceiling;
--   * pc_link_view: consented AND allowed categories only;
--   * pc_pro_card: the verified occupations (Q8) and what they allow;
--   * pro_links trigger: an invitation may not ask above the ceiling; an
--     invitation cannot be accepted while the professional has no category.
--
-- Transitional rule A1 (adaptation plan; removed in P2b): the professionals
-- whose profile is VERIFIED and who have no occupation WHEN THIS MIGRATION FIRST
-- RUNS (snapshot pro_legacy_a1) keep the V3-F3 behaviour of their single
-- `profession` until their first occupation row. Nobody enters the set later.
-- Deploy V3-P2 together with the P2 API (which writes occupations), never alone.
--
-- Never here: the 'clinical' tier (spec §4.4, D-PRO-5). Column check + guard +
-- review function all refuse it; enabling it needs a NEW, separately approved migration.
--
-- Who may write the decided fields: only code running as the database owner,
-- i.e. the SECURITY DEFINER functions v3_occ_review / v3_cred_review (or the
-- owner at the SQL console, who could also drop any trigger). The API runs as
-- service_role, signed-in users as authenticated: for them those fields are
-- read-only. The guard triggers are SECURITY INVOKER for exactly this reason.
begin;

-- ── P2-1: a profession outside the three of V3-C1 ────────────────────────────
alter table public.professional_profiles drop constraint if exists professional_profiles_profession_check;
alter table public.professional_profiles add constraint professional_profiles_profession_check
  check (profession in ('dietitian', 'nutritionist', 'trainer', 'other'));

-- ── catalogs ─────────────────────────────────────────────────────────────────
create table if not exists public.pro_occupation_catalog (
  code        text primary key check (code ~ '^[a-z][a-z0-9_]{2,40}$'),
  domain      text not null check (domain in ('nutrition', 'fitness', 'sport', 'wellness', 'clinical', 'rehab')),
  isco08      text check (isco08 ~ '^[0-9]{4}$'),
  esco_uri    text check (esco_uri is null or esco_uri like 'http://data.europa.eu/esco/occupation/%'),
  title_kind  text not null check (title_kind in ('regulated_in_some_countries', 'commercial')),
  max_tier    text not null check (max_tier in ('general', 'sport', 'nutrition', 'clinical')),
  in_pilot    boolean not null default true,
  active      boolean not null default true,
  constraint catalog_commercial_is_general check (title_kind <> 'commercial' or max_tier = 'general')
);

insert into public.pro_occupation_catalog (code, domain, isco08, title_kind, max_tier, in_pilot) values
  ('dietitian',                       'nutrition', '2265', 'regulated_in_some_countries', 'nutrition', true),
  ('nutritionist',                    'nutrition', '2265', 'regulated_in_some_countries', 'nutrition', true),
  ('nutrition_coach',                 'nutrition', null,   'commercial',                  'general',   true),
  ('personal_trainer',                'fitness',   '3423', 'regulated_in_some_countries', 'sport',     true),
  ('fitness_instructor',              'fitness',   '3423', 'regulated_in_some_countries', 'sport',     true),
  ('group_fitness_instructor',        'fitness',   '3423', 'regulated_in_some_countries', 'sport',     true),
  ('sports_coach',                    'sport',     '3422', 'regulated_in_some_countries', 'sport',     true),
  ('strength_conditioning_coach',     'sport',     '3422', 'regulated_in_some_countries', 'sport',     true),
  ('bodybuilding_coach',              'sport',     '3422', 'regulated_in_some_countries', 'sport',     true),
  ('pilates_instructor',              'wellness',  '3423', 'commercial',                  'general',   true),
  ('yoga_instructor',                 'wellness',  '3423', 'commercial',                  'general',   true),
  ('mobility_coach',                  'wellness',  '3423', 'commercial',                  'general',   true),
  ('health_coach',                    'wellness',  null,   'commercial',                  'general',   true),
  ('holistic_nutrition_practitioner', 'wellness',  null,   'commercial',                  'general',   false),
  ('naturopath',                      'wellness',  '2230', 'regulated_in_some_countries', 'general',   false),
  ('physician_specialist',            'clinical',  '2212', 'regulated_in_some_countries', 'clinical',  true),
  ('general_practitioner',            'clinical',  '2211', 'regulated_in_some_countries', 'clinical',  true),
  ('physiotherapist',                 'rehab',     '2264', 'regulated_in_some_countries', 'general',   true),
  ('physiotherapy_assistant',         'rehab',     '3255', 'regulated_in_some_countries', 'general',   true),
  ('occupational_therapist',          'rehab',     '2269', 'regulated_in_some_countries', 'general',   true)
on conflict (code) do nothing;

-- specializations (docs/ai/pro-v3/pro-taxonomy.v1.json). requires_tier = 'clinical'
-- or enabled = false → an occupation carrying it cannot be verified (N1).
create table if not exists public.pro_specialization_catalog (
  code           text primary key check (code ~ '^[a-z][a-z0-9_]{2,40}$'),
  applies_to     text[] not null check (cardinality(applies_to) >= 1),
  requires_tier  text check (requires_tier in ('clinical')),
  enabled        boolean not null default true
);
insert into public.pro_specialization_catalog (code, applies_to, requires_tier, enabled) values
  ('sport_nutrition',              array['dietitian','nutritionist','nutrition_coach'], null, true),
  ('weight_management',            array['dietitian','nutritionist','nutrition_coach','personal_trainer','health_coach'], null, true),
  ('plant_based',                  array['dietitian','nutritionist','nutrition_coach','health_coach'], null, true),
  ('pediatric_nutrition',          array['dietitian','nutritionist','physician_specialist'], null, false),   -- minors: art. 8, not before a decision
  ('clinical_nutrition',           array['dietitian','physician_specialist'], 'clinical', true),
  ('diabetes_nutrition_metabolic', array['physician_specialist'], 'clinical', true),
  ('endocrinology',                array['physician_specialist'], 'clinical', true),
  ('gastroenterology',             array['physician_specialist'], 'clinical', true),
  ('sports_medicine',              array['physician_specialist'], null, true),
  ('physical_rehab_medicine',      array['physician_specialist'], null, true),
  ('football',                     array['sports_coach'], null, true),
  ('tennis',                       array['sports_coach'], null, true),
  ('basketball',                   array['sports_coach'], null, true),
  ('swimming',                     array['sports_coach'], null, true),
  ('athletics',                    array['sports_coach'], null, true),
  ('cycling',                      array['sports_coach'], null, true),
  ('running_endurance',            array['sports_coach'], null, true),
  ('triathlon',                    array['sports_coach'], null, true),
  ('other_sport',                  array['sports_coach'], null, true),
  ('sports_rehab',                 array['physiotherapist','physiotherapy_assistant'], null, true)
on conflict (code) do nothing;

-- countries whose verification sheet (spec §3.4) is confirmed: only these may be
-- verified. Pilot: Romania only (D-PRO-7). A country is opened by a new row,
-- after its sheet is confirmed (P5).
create table if not exists public.pro_practice_countries (
  country    text primary key check (country ~ '^[A-Z]{2}$'),
  opened_at  timestamptz not null default now(),
  note       text check (char_length(note) <= 200)
);
insert into public.pro_practice_countries (country, note) values ('RO', 'pilot P4 (D-PRO-7)') on conflict (country) do nothing;

create or replace function public.pv_tier_categories(p_tier text) returns text[]
language sql immutable set search_path = public, pg_temp as $$
  select case p_tier
    when 'general'   then array['adherence', 'feedback', 'restrictions']
    when 'sport'     then array['adherence', 'feedback', 'restrictions', 'targets', 'training_days']
    when 'nutrition' then array['adherence', 'feedback', 'restrictions', 'targets', 'training_days']
    else '{}'::text[] end
$$;

-- May p_granted be given to an occupation whose ceiling is p_max? Lateral tiers
-- do not mix ('sport' never yields 'nutrition'); 'clinical' is never granted.
create or replace function public.pv_tier_allowed(p_granted text, p_max text) returns boolean
language sql immutable set search_path = public, pg_temp as $$
  select p_granted in ('general', 'sport', 'nutrition')
     and (p_granted = 'general' or p_granted = p_max or (p_max = 'clinical' and p_granted = 'nutrition'))
$$;

-- Is the current statement run by anyone OTHER than the owner of the Pro tables
-- (i.e. the owner of the SECURITY DEFINER review functions)? Allow-list (NB-4):
-- only the owner may write decided fields. Unforgeable: current_user cannot be
-- changed by a session flag, and the API roles cannot SET ROLE to the owner.
create or replace function public.pv_api_role() returns boolean
language sql stable set search_path = public, pg_temp as $$
  select current_user <> (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'public.professional_profiles'::regclass)
$$;

-- ── a professional's occupations ─────────────────────────────────────────────
create table if not exists public.pro_occupations (
  id                   uuid primary key default gen_random_uuid(),
  user_id              uuid not null references public.professional_profiles(user_id) on delete cascade,
  occupation           text not null references public.pro_occupation_catalog(code),
  specializations      text[] not null default '{}' check (cardinality(specializations) <= 10),
  other_sport          text check (char_length(other_sport) between 2 and 60),
  practice_country     text not null check (practice_country ~ '^[A-Z]{2}$'),
  status               text not null default 'declared'
                         check (status in ('declared', 'pending', 'verified', 'rejected', 'suspended')),
  granted_tier         text check (granted_tier in ('general', 'sport', 'nutrition')),   -- never 'clinical' (I-4)
  practice_right       text not null default 'unchecked'
                         check (practice_right in ('unchecked', 'not_applicable', 'confirmed', 'document_only', 'not_found')),
  register_name        text check (char_length(register_name) <= 160),
  register_no          text check (char_length(register_no) <= 60),
  register_url         text check (register_url is null or (register_url ~ '^https://' and char_length(register_url) <= 500)),
  register_checked_at  timestamptz,
  reason               text check (char_length(reason) <= 500),
  verified_by          text check (char_length(verified_by) <= 254),
  verified_at          timestamptz,
  reverify_by          timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint pro_occ_unique unique (user_id, occupation, practice_country),
  constraint pro_occ_verified_complete check (status <> 'verified' or
    (granted_tier is not null and verified_at is not null and reverify_by is not null
     and practice_right in ('not_applicable', 'confirmed', 'document_only'))),
  constraint pro_occ_confirmed_has_source check (practice_right <> 'confirmed' or
    (register_name is not null and register_checked_at is not null)),
  constraint pro_occ_reason check (status not in ('rejected', 'suspended') or char_length(coalesce(reason, '')) >= 3),
  constraint pro_occ_other_sport check (other_sport is null or 'other_sport' = any(specializations))
);
create index if not exists pro_occupations_user_idx on public.pro_occupations (user_id);

-- rule A1 as a CLOSED snapshot (BLK-1): filled once, below, the first time this
-- migration runs; afterwards only shrinks (first occupation row, account deletion)
do $$
begin
  if to_regclass('public.pro_legacy_a1') is null then
    create table public.pro_legacy_a1 (
      user_id   uuid primary key references public.professional_profiles(user_id) on delete cascade,
      taken_at  timestamptz not null default now()
    );
    insert into public.pro_legacy_a1 (user_id)
      select p.user_id from public.professional_profiles p
       where p.status = 'verified' and p.profession is not null
         and not exists (select 1 from public.pro_occupations o where o.user_id = p.user_id);
  end if;
end $$;

create table if not exists public.pro_credentials (
  id             uuid primary key default gen_random_uuid(),
  occupation_id  uuid not null references public.pro_occupations(id) on delete cascade,
  kind           text not null check (kind in ('registration', 'degree', 'certificate', 'licence', 'other')),
  issuer         text not null check (char_length(issuer) between 2 and 160),
  credential_no  text check (char_length(credential_no) <= 60),
  issued_on      date,
  valid_until    date,
  document_id    bigint references public.pro_documents(id) on delete set null,
  status         text not null default 'pending' check (status in ('pending', 'accepted', 'rejected')),
  checked_by     text check (char_length(checked_by) <= 254),
  checked_at     timestamptz,
  created_at     timestamptz not null default now(),
  constraint pro_cred_dates check (valid_until is null or issued_on is null or valid_until >= issued_on)
);
create index if not exists pro_credentials_occ_idx on public.pro_credentials (occupation_id);

-- P2-5: a document behind decided evidence can never be deleted, so V3-F2's 5 per
-- professional would stop the yearly renewal; 20 cover 5 occupations
create or replace function public.v3_pro_documents_limit() returns trigger
language plpgsql as $$
begin
  -- revision 8: a document behind decided evidence can never be deleted, so it does not count; hard stop 100
  if (select count(*) from public.pro_documents d where d.user_id = new.user_id
        and not exists (select 1 from public.pro_credentials k where k.document_id = d.id and k.status <> 'pending')) >= 20
     or (select count(*) from public.pro_documents where user_id = new.user_id) >= 100 then
    raise exception 'at most 20 documents';
  end if;
  return new;
end $$;

-- append-only log of every decision; survives the deletion of the occupation row
-- (B2); deleted with the account (auth.users cascade) — retention: D-PRO-4
create table if not exists public.pro_occupation_reviews (
  id              bigint generated always as identity primary key,
  occupation_id   uuid references public.pro_occupations(id) on delete set null,
  user_id         uuid not null references auth.users(id) on delete cascade,
  occupation      text not null,
  practice_country text not null,
  action          text not null check (action in ('verify', 'reject', 'suspend', 'reopen', 'credential_accept', 'credential_reject')),
  granted_tier    text check (granted_tier in ('general', 'sport', 'nutrition')),
  practice_right  text,
  register_name   text,
  register_no     text,
  register_url    text,
  reason          text check (char_length(reason) <= 500),
  evidence        jsonb,   -- credential_accept / credential_reject: the evidence as decided (R3-NB-3)
  admin_email     text not null check (char_length(admin_email) between 3 and 254),
  created_at      timestamptz not null default now()
);
create index if not exists pro_occ_reviews_idx on public.pro_occupation_reviews (user_id, created_at desc);

-- the log: no update; delete only by a cascade (account deletion) or the FK's SET NULL
create or replace function public.pv_reviews_append_only() returns trigger
language plpgsql as $$ begin raise exception 'pro_occupation_reviews is append-only'; end $$;
drop trigger if exists pro_occ_reviews_no_change on public.pro_occupation_reviews;
create trigger pro_occ_reviews_no_change before update or delete on public.pro_occupation_reviews
  for each row when (pg_trigger_depth() = 0) execute function public.pv_reviews_append_only();
create or replace function public.pv_no_truncate() returns trigger
language plpgsql as $$ begin raise exception '% cannot be truncated', tg_table_name; end $$;
drop trigger if exists pro_occ_reviews_no_truncate on public.pro_occupation_reviews;
create trigger pro_occ_reviews_no_truncate before truncate on public.pro_occupation_reviews
  for each statement execute function public.pv_no_truncate();
drop trigger if exists pro_occ_catalog_no_truncate on public.pro_occupation_catalog;
create trigger pro_occ_catalog_no_truncate before truncate on public.pro_occupation_catalog
  for each statement execute function public.pv_no_truncate();

-- P2-4: who was given a link to which document, and when. No link without its row
-- (api/admin-pro.js). Deleted with the account; no update, no direct delete.
create table if not exists public.pro_document_access_log (
  id           bigint generated always as identity primary key,
  user_id      uuid not null references auth.users(id) on delete cascade,
  document_id  bigint references public.pro_documents(id) on delete set null,
  admin_email  text not null check (char_length(admin_email) between 3 and 254),
  created_at   timestamptz not null default now()
);
create index if not exists pro_doc_access_idx on public.pro_document_access_log (user_id, created_at desc);
create or replace function public.pv_doc_access_append_only() returns trigger
language plpgsql as $$ begin raise exception 'pro_document_access_log is append-only'; end $$;
drop trigger if exists pro_doc_access_no_change on public.pro_document_access_log;
create trigger pro_doc_access_no_change before update or delete on public.pro_document_access_log
  for each row when (pg_trigger_depth() = 0) execute function public.pv_doc_access_append_only();
drop trigger if exists pro_doc_access_no_truncate on public.pro_document_access_log;
create trigger pro_doc_access_no_truncate before truncate on public.pro_document_access_log
  for each statement execute function public.pv_no_truncate();

-- ── guards (SECURITY INVOKER: they must see who runs the statement) ──────────
create or replace function public.pv_occ_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
declare api boolean := public.pv_api_role(); mx text; bad text;
begin
  if tg_op = 'DELETE' then
    -- a cascade (account deletion) runs as the owner and passes; the API deletes
    -- only rows never decided (R3-NB-1: who deletes, not the trigger depth)
    if not api then return old; end if;
    if old.status not in ('declared', 'pending')
       or exists (select 1 from public.pro_occupation_reviews r where r.occupation_id = old.id) then
      raise exception 'pv:not_allowed' using errcode = 'P0001';
    end if;
    return old;
  end if;
  -- specializations: from the catalog, applicable to this occupation (N1)
  select string_agg(s, ',') into bad from unnest(new.specializations) s
   where not exists (select 1 from public.pro_specialization_catalog c where c.code = s and new.occupation = any(c.applies_to));
  if bad is not null then raise exception 'pv:invalid_specialization' using errcode = 'P0001'; end if;

  if tg_op = 'INSERT' then
    perform 1 from public.professional_profiles where user_id = new.user_id for update;   -- N12: serialise the cap
    if (select count(*) from public.pro_occupations where user_id = new.user_id and status <> 'rejected') >= 5   -- revision 8: refused rows stay for good
       or (select count(*) from public.pro_occupations where user_id = new.user_id) >= 15 then
      raise exception 'pv:too_many_occupations' using errcode = 'P0001';
    end if;
    if new.status not in ('declared', 'pending') or new.granted_tier is not null or new.practice_right <> 'unchecked'
       or new.verified_at is not null or new.verified_by is not null or new.register_checked_at is not null
       or new.register_name is not null or new.register_no is not null or new.register_url is not null
       or new.reverify_by is not null or new.reason is not null then
      raise exception 'pv:not_allowed' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- UPDATE
  if new.user_id <> old.user_id or new.occupation <> old.occupation or new.practice_country <> old.practice_country then
    raise exception 'pv:not_allowed' using errcode = 'P0001';   -- a different occupation is a new row
  end if;
  if api then
    -- the API (for the professional) may change only the declaration and these
    -- status moves; every decided field must stay exactly as it was
    if (new.granted_tier, new.practice_right, new.register_name, new.register_no, new.register_url, new.register_checked_at,
        new.verified_at, new.verified_by, new.reverify_by)
       is distinct from
       (old.granted_tier, old.practice_right, old.register_name, old.register_no, old.register_url, old.register_checked_at,
        old.verified_at, old.verified_by, old.reverify_by)
       or (new.reason is distinct from old.reason and new.reason is not null)
       or not ((old.status, new.status) in (('declared', 'declared'), ('declared', 'pending'), ('pending', 'declared'),
                                           ('pending', 'pending'), ('rejected', 'declared'), ('verified', 'pending'))) then
      raise exception 'pv:not_allowed' using errcode = 'P0001';
    end if;
    -- a refused occupation that comes back takes one of the 5 places again (R2-2)
    if old.status = 'rejected' and new.status <> 'rejected' then
      perform 1 from public.professional_profiles where user_id = new.user_id for update;
      if (select count(*) from public.pro_occupations where user_id = new.user_id and id <> new.id and status <> 'rejected') >= 5 then
        raise exception 'pv:too_many_occupations' using errcode = 'P0001';
      end if;
    end if;
    -- an edit of a verified occupation (verified → pending) drops the grant at once;
    -- the register record stays as history until the next decision overwrites it
    if old.status = 'verified' and new.status = 'pending' then
      new.granted_tier := null; new.practice_right := 'unchecked'; new.register_checked_at := null;
      new.verified_at := null; new.verified_by := null; new.reverify_by := null;
    end if;
  end if;
  if new.granted_tier is not null then
    select max_tier into mx from public.pro_occupation_catalog where code = new.occupation;
    if not public.pv_tier_allowed(new.granted_tier, mx) then
      raise exception 'pv:tier_above_ceiling' using errcode = 'P0001';
    end if;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists pro_occupations_guard on public.pro_occupations;
create trigger pro_occupations_guard before insert or update or delete on public.pro_occupations
  for each row execute function public.pv_occ_guard();

-- first occupation row → the professional leaves rule A1 for good
create or replace function public.pv_occ_adopt() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  delete from public.pro_legacy_a1 where user_id = new.user_id;
  return new;
end $$;
drop trigger if exists pro_occupations_adopt on public.pro_occupations;
create trigger pro_occupations_adopt after insert on public.pro_occupations
  for each row execute function public.pv_occ_adopt();

-- credentials: the document must be the professional's own; the decision
-- fields (status, checked_*) are the administrator's (v3_cred_review)
create or replace function public.pv_cred_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if new.document_id is not null and not exists (
       select 1 from public.pro_documents d join public.pro_occupations o on o.user_id = d.user_id
        where d.id = new.document_id and o.id = new.occupation_id) then
    raise exception 'pv:document_not_own' using errcode = 'P0001';
  end if;
  if public.pv_api_role() and (
       (tg_op = 'INSERT' and (new.status <> 'pending' or new.checked_by is not null or new.checked_at is not null))
    or (tg_op = 'UPDATE' and (old.status <> 'pending'          -- decided evidence is frozen (BLK-2)
                              or (new.status, new.checked_by, new.checked_at, new.occupation_id)
                                 is distinct from (old.status, old.checked_by, old.checked_at, old.occupation_id)))) then
    raise exception 'pv:not_allowed' using errcode = 'P0001';
  end if;
  return new;
end $$;
create or replace function public.pv_cred_delete_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  -- cascades (occupation or account deletion) run as the owner and pass; the API
  -- deletes only pending evidence (R3-NB-1: who deletes, not the trigger depth)
  if public.pv_api_role() and old.status <> 'pending' then
    raise exception 'pv:not_allowed' using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists pro_credentials_guard on public.pro_credentials;
create trigger pro_credentials_guard before insert or update on public.pro_credentials
  for each row execute function public.pv_cred_guard();
drop trigger if exists pro_credentials_delete_guard on public.pro_credentials;
create trigger pro_credentials_delete_guard before delete on public.pro_credentials
  for each row execute function public.pv_cred_delete_guard();

-- R3-BLK-1: the document behind decided evidence stays while the evidence does
create or replace function public.pv_doc_delete_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if not public.pv_api_role() then return old; end if;
  perform 1 from public.pro_credentials k where k.document_id = old.id for update;   -- R4-NB-1: wait for a decision in flight
  if exists (select 1 from public.pro_credentials k where k.document_id = old.id and k.status <> 'pending') then
    raise exception 'pv:not_allowed' using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists pro_documents_evidence_guard on public.pro_documents;
create trigger pro_documents_evidence_guard before delete on public.pro_documents
  for each row execute function public.pv_doc_delete_guard();

-- R3-NB-2: a profile with decided occupations or evidence goes only with the account
create or replace function public.pv_profile_delete_guard() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  if not public.pv_api_role() then return old; end if;
  perform 1 from public.pro_occupations o where o.user_id = old.user_id for update;   -- R4-NB-1
  perform 1 from public.pro_credentials k join public.pro_occupations o on o.id = k.occupation_id
   where o.user_id = old.user_id for update of k;
  if (
       exists (select 1 from public.pro_occupations o where o.user_id = old.user_id
                and (o.status not in ('declared', 'pending')
                     or exists (select 1 from public.pro_occupation_reviews r where r.occupation_id = o.id)))
       or exists (select 1 from public.pro_credentials k join public.pro_occupations o on o.id = k.occupation_id
                   where o.user_id = old.user_id and k.status <> 'pending')) then
    raise exception 'pv:not_allowed' using errcode = 'P0001';
  end if;
  return old;
end $$;
drop trigger if exists pro_profiles_decided_guard on public.professional_profiles;
create trigger pro_profiles_decided_guard before delete on public.professional_profiles
  for each row execute function public.pv_profile_delete_guard();

-- ── the administrator's decisions (atomic, each with its log row) ─────────────
-- Returns 'ok', 'not_found' or 'status_changed' (a concurrent decision won).
-- Errors: pv:invalid_field, pv:tier_above_ceiling, pv:tier_not_allowed,
-- pv:not_in_pilot, pv:country_not_open, pv:specialization_blocked, pv:evidence_missing.
drop function if exists public.v3_occ_review(uuid, text, text, text, text, text, text, text, text, timestamptz);   -- revision ≤ 5 signature
create or replace function public.v3_occ_review(
  p_occupation uuid, p_action text, p_tier text, p_practice_right text,
  p_register_name text, p_register_no text, p_register_url text,
  p_reason text, p_admin_email text, p_reverify_by timestamptz, p_expected_updated_at timestamptz default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare o public.pro_occupations; c public.pro_occupation_catalog; cap date;
begin
  if p_action not in ('verify', 'reject', 'suspend', 'reopen') or char_length(coalesce(p_admin_email, '')) < 3 then
    raise exception 'pv:invalid_field' using errcode = 'P0001';
  end if;
  select * into o from public.pro_occupations where id = p_occupation for update;
  if not found then return 'not_found'; end if;
  perform 1 from public.professional_profiles where user_id = o.user_id for key share;   -- R4-NB-1
  if not found then return 'not_found'; end if;
  if p_expected_updated_at is not null and p_expected_updated_at <> o.updated_at then return 'status_changed'; end if;   -- P2-2
  select * into c from public.pro_occupation_catalog where code = o.occupation;
  if not ((p_action = 'verify'  and o.status in ('pending', 'verified'))      -- 'verified' = renewal (N4)
       or (p_action = 'reject'  and o.status = 'pending')
       or (p_action = 'suspend' and o.status = 'verified')
       or (p_action = 'reopen'  and o.status = 'suspended')) then
    return 'status_changed';
  end if;
  if p_action = 'verify' then
    if p_tier = 'clinical' then raise exception 'pv:tier_not_allowed' using errcode = 'P0001'; end if;
    if p_tier is null or not public.pv_tier_allowed(p_tier, c.max_tier) then
      raise exception 'pv:tier_above_ceiling' using errcode = 'P0001';
    end if;
    if not c.in_pilot or not c.active then raise exception 'pv:not_in_pilot' using errcode = 'P0001'; end if;
    if not exists (select 1 from public.pro_practice_countries where country = o.practice_country) then
      raise exception 'pv:country_not_open' using errcode = 'P0001';
    end if;
    if exists (select 1 from unnest(o.specializations) s join public.pro_specialization_catalog sc on sc.code = s
                where sc.requires_tier is not null or not sc.enabled) then
      raise exception 'pv:specialization_blocked' using errcode = 'P0001';
    end if;
    if p_practice_right not in ('not_applicable', 'confirmed', 'document_only')
       or (c.title_kind = 'commercial' and p_practice_right <> 'not_applicable')
       or (p_tier = 'nutrition' and p_practice_right not in ('confirmed', 'document_only'))
       or (p_practice_right = 'confirmed' and char_length(coalesce(p_register_name, '')) < 2)
       or p_reverify_by is null or p_reverify_by <= now() or p_reverify_by > now() + interval '12 months' then
      raise exception 'pv:invalid_field' using errcode = 'P0001';
    end if;
    if p_practice_right <> 'confirmed' and not exists (
         select 1 from public.pro_credentials k where k.occupation_id = o.id and k.status = 'accepted'
            and (k.valid_until is null or k.valid_until > current_date)) then
      raise exception 'pv:evidence_missing' using errcode = 'P0001';
    end if;
    select min(k.valid_until) into cap from public.pro_credentials k
     where k.occupation_id = o.id and k.status = 'accepted' and k.valid_until > current_date;
    if least(p_reverify_by, coalesce(cap::timestamptz, p_reverify_by)) <= now() then
      raise exception 'pv:invalid_field' using errcode = 'P0001';
    end if;
    update public.pro_occupations
       set status = 'verified', granted_tier = p_tier, practice_right = p_practice_right,
           register_name = p_register_name, register_no = p_register_no, register_url = p_register_url,
           register_checked_at = case when p_practice_right = 'confirmed' then now() end,
           reason = null, verified_by = p_admin_email, verified_at = now(),
           reverify_by = least(p_reverify_by, coalesce(cap::timestamptz, p_reverify_by))
     where id = o.id;
    -- revision 8: the profile never expires before its occupations (the renewal is
    -- done per occupation; the owner panel has no separate profile renewal)
    update public.professional_profiles p set reverify_by = x.reverify_by
      from (select reverify_by from public.pro_occupations where id = o.id) x
     where p.user_id = o.user_id and p.status = 'verified' and p.reverify_by < x.reverify_by;
  elsif p_action = 'reopen' then
    update public.pro_occupations set status = 'pending', reason = null, granted_tier = null, practice_right = 'unchecked',
           register_checked_at = null, verified_at = null, verified_by = null, reverify_by = null where id = o.id;
  else
    if char_length(coalesce(p_reason, '')) < 3 then raise exception 'pv:invalid_field' using errcode = 'P0001'; end if;
    update public.pro_occupations
       set status = case p_action when 'reject' then 'rejected' else 'suspended' end,
           granted_tier = null, reason = p_reason,
           practice_right = case when p_practice_right = 'not_found' then 'not_found' else practice_right end
     where id = o.id;
  end if;
  insert into public.pro_occupation_reviews (occupation_id, user_id, occupation, practice_country, action, granted_tier,
                                             practice_right, register_name, register_no, register_url, reason, admin_email)
  values (o.id, o.user_id, o.occupation, o.practice_country, p_action, case when p_action = 'verify' then p_tier end,
          p_practice_right, p_register_name, p_register_no, p_register_url, p_reason, p_admin_email);
  return 'ok';
end $$;

-- the administrator accepts or rejects one credential (logged)
drop function if exists public.v3_cred_review(uuid, boolean, text, text);   -- revision ≤ 3 signature
create or replace function public.v3_cred_review(p_credential uuid, p_accept boolean, p_reason text, p_admin_email text,
                                                 p_expected jsonb default null) returns text
language plpgsql security definer set search_path = public, pg_temp as $$
declare k public.pro_credentials; o public.pro_occupations; ev jsonb; x public.pro_credentials;
        doc_path text; doc_size integer;
begin
  if p_accept is null or char_length(coalesce(p_admin_email, '')) < 3
     or (not p_accept and char_length(coalesce(p_reason, '')) < 3) then
    raise exception 'pv:invalid_field' using errcode = 'P0001';
  end if;
  select * into k from public.pro_credentials where id = p_credential for update;
  if not found then return 'not_found'; end if;
  select * into o from public.pro_occupations where id = k.occupation_id for update;
  perform 1 from public.professional_profiles where user_id = o.user_id for key share;   -- R4-NB-1
  if not found then return 'not_found'; end if;
  if k.document_id is not null then
    select d.object_path, d.size_bytes into doc_path, doc_size from public.pro_documents d where d.id = k.document_id for key share;
    if not found then return 'not_found'; end if;
  end if;
  ev := jsonb_build_object('kind', k.kind, 'issuer', k.issuer, 'credential_no', k.credential_no,
          'issued_on', k.issued_on, 'valid_until', k.valid_until, 'document_id', k.document_id);
  -- R3-NB-3 / R4-NB-3: the row must still be what the administrator looked at (read as a
  -- credential row: types normalised, missing keys = null, other keys ignored), and pending
  if p_expected is not null and jsonb_typeof(p_expected) <> 'object' then return 'status_changed'; end if;
  if p_expected is not null then
    x := jsonb_populate_record(null::public.pro_credentials, p_expected);
    if (x.kind, x.issuer, x.credential_no, x.issued_on, x.valid_until, x.document_id)
       is distinct from (k.kind, k.issuer, k.credential_no, k.issued_on, k.valid_until, k.document_id) then
      return 'status_changed';
    end if;
  end if;
  if k.status <> 'pending' then return 'status_changed'; end if;
  ev := ev || jsonb_build_object('document_path', doc_path, 'document_bytes', doc_size);
  update public.pro_credentials set status = case when p_accept then 'accepted' else 'rejected' end,
         checked_by = p_admin_email, checked_at = now() where id = k.id;
  insert into public.pro_occupation_reviews (occupation_id, user_id, occupation, practice_country, action, reason, evidence, admin_email)
  values (o.id, o.user_id, o.occupation, o.practice_country,
          case when p_accept then 'credential_accept' else 'credential_reject' end, p_reason, ev, p_admin_email);
  return 'ok';
end $$;

-- ── what a professional may use right now (L7, computed, never stored) ───────
create or replace function public.pv_categories(p_user uuid) returns text[]
language sql stable security definer set search_path = public, pg_temp as $$
  with prof as (
    select p.* from public.professional_profiles p
     where p.user_id = p_user and p.status = 'verified' and (p.reverify_by is null or p.reverify_by > now())),
  occ as (
    select o.granted_tier as t from public.pro_occupations o
      join public.pro_occupation_catalog c on c.code = o.occupation and c.active and c.in_pilot
      join public.pro_practice_countries k on k.country = o.practice_country
     where o.user_id = p_user and o.status = 'verified' and o.reverify_by > now() and exists (select 1 from prof)),
  legacy as (   -- transitional rule A1 (see header), removed in P2b
    select case p.profession when 'trainer' then 'sport' when 'dietitian' then 'nutrition' when 'nutritionist' then 'nutrition' end as t
      from prof p where exists (select 1 from public.pro_legacy_a1 a where a.user_id = p_user)),
  tiers as (select t from occ union select t from legacy where t is not null)
  select coalesce((select array_agg(distinct x order by x) from tiers, unnest(public.pv_tier_categories(tiers.t)) x), '{}'::text[])
$$;

-- ── V3-F3, adapted ───────────────────────────────────────────────────────────
-- The calling professional: as V3-F3, and at least one usable category (B1).
-- Without one they are treated as unverified everywhere pc_pro() is used
-- (list, card, invite, cancel, rename, targets, diets, training, plan, publish);
-- pc_end stays open (ending never needs anything).
create or replace function public.pc_pro() returns public.professional_profiles
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare p public.professional_profiles; em text;
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;
  select * into p from public.professional_profiles where user_id = auth.uid();
  if not found then perform public.pc_fail('not_pro'); end if;
  if p.status <> 'verified' or (p.reverify_by is not null and p.reverify_by <= now()) then perform public.pc_fail('pro_not_verified'); end if;
  if cardinality(public.pv_categories(auth.uid())) = 0 then perform public.pc_fail('pro_not_verified'); end if;
  select email into em from auth.users where id = auth.uid();
  if not public.pc_pro_paid(em) then perform public.pc_fail('pro_inactive'); end if;
  return p;
end $$;

create or replace function public.pc_has(p_link uuid, p_category text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.pro_link_consents
                  where link_id = p_link and category = p_category and withdrawn_at is null)
     and (not exists (select 1 from public.pro_links l where l.id = p_link and l.pro_id = auth.uid())
          or p_category = any(public.pv_categories(auth.uid())))
$$;

create or replace function public.pc_link_view(l public.pro_links, p_week date) returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare cats text[]; r jsonb; pl public.pro_plans; nx public.pro_plans; allowed text[] := public.pv_categories(l.pro_id);
begin
  select coalesce(array_agg(category order by category), '{}') into cats
    from public.pro_link_consents where link_id = l.id and withdrawn_at is null and category = any(allowed);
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

-- What a client sees about a professional: as V3-F3, plus each VERIFIED, in-date
-- occupation exactly as verified (Q8) and what it allows. still_verified is false
-- when nothing is usable (B1), so the client page shows the suspended state.
create or replace function public.pc_pro_card(p_pro uuid) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'full_name', p.full_name, 'profession', p.profession, 'practice_name', p.practice_name, 'city', p.city,
    'organization', p.organization, 'registration_no', p.registration_no,
    'status', p.status, 'verified_at', p.verified_at,
    'still_verified', p.status = 'verified' and (p.reverify_by is null or p.reverify_by > now())
                      and cardinality(public.pv_categories(p.user_id)) > 0,
    'documents', (select count(*) from public.pro_documents d where d.user_id = p.user_id),
    'occupations', coalesce((select jsonb_agg(jsonb_build_object(
        'occupation', o.occupation, 'domain', c.domain, 'title_kind', c.title_kind, 'specializations', to_jsonb(o.specializations),
        'country', o.practice_country, 'tier', o.granted_tier, 'practice_right', o.practice_right,
        'register_name', o.register_name, 'register_no', o.register_no, 'verified_at', o.verified_at) order by o.verified_at)
      from public.pro_occupations o
      join public.pro_occupation_catalog c on c.code = o.occupation and c.active and c.in_pilot   -- R3-NB-4
      join public.pro_practice_countries k on k.country = o.practice_country
     where o.user_id = p.user_id and o.status = 'verified' and o.reverify_by > now()), '[]'::jsonb),
    'allows', to_jsonb(public.pv_categories(p.user_id)))
  from public.professional_profiles p where p.user_id = p_pro
$$;

create or replace function public.pv_links_guard() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' or new.requested is distinct from old.requested then
    if not (new.requested <@ public.pv_categories(new.pro_id)) then
      perform public.pc_fail('category_not_allowed');
    end if;
  end if;
  if tg_op = 'UPDATE' and old.client_id is null and new.client_id is not null
     and cardinality(public.pv_categories(new.pro_id)) = 0 then
    perform public.pc_fail('pro_unavailable');
  end if;
  return new;
end $$;
drop trigger if exists pro_links_ceiling on public.pro_links;
create trigger pro_links_ceiling before insert or update on public.pro_links
  for each row execute function public.pv_links_guard();

-- BEGIN GENERATED by build.mjs from V3-F3 (do not edit by hand)
create or replace function public.pc_revoke(p_link uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if auth.uid() is null then perform public.pc_fail('not_signed_in'); end if;   -- V3-P2: no verification needed to cancel (NB-2)
  delete from public.pro_links where id = p_link and pro_id = auth.uid() and client_id is null;
  if not found then perform public.pc_fail('not_found'); end if;
end $$;

create or replace function public.pc_home(p_week date) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare p public.professional_profiles; l public.pro_links; links jsonb := '[]'::jsonb;
begin
  p := public.pc_pro();
  if p_week is null or extract(isodow from p_week) <> 1 then perform public.pc_fail('invalid_week'); end if;
  for l in select * from public.pro_links where pro_id = auth.uid() and client_id is not null order by accepted_at, id loop
    links := links || jsonb_build_array(public.pc_link_view(l, p_week));
    if exists (select 1 from public.pro_link_consents where link_id = l.id and withdrawn_at is null
                  and category = any(public.pv_categories(auth.uid()))) /* V3-P2 (NB-3) */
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
  if exists (select 1 from public.pro_link_consents where link_id = l.id and withdrawn_at is null
                  and category = any(public.pv_categories(auth.uid()))) /* V3-P2 (NB-3) */ then
    insert into public.pro_access_log (link_id, what) values (l.id, 'card');
  end if;
  return r;
end $$;
-- END GENERATED

-- ── access ───────────────────────────────────────────────────────────────────
alter table public.pro_occupation_catalog      enable row level security;
alter table public.pro_specialization_catalog  enable row level security;
alter table public.pro_practice_countries      enable row level security;
alter table public.pro_occupations             enable row level security;
alter table public.pro_legacy_a1               enable row level security;
alter table public.pro_credentials             enable row level security;
alter table public.pro_occupation_reviews      enable row level security;
alter table public.pro_document_access_log     enable row level security;
-- nobody but the server; and the server (service_role) only what it needs (B3).
-- Supabase's default privileges give service_role ALL on new tables: revoke first.
revoke all on public.pro_occupation_catalog, public.pro_specialization_catalog, public.pro_practice_countries,
              public.pro_occupations, public.pro_legacy_a1, public.pro_credentials, public.pro_occupation_reviews,
              public.pro_document_access_log
  from public, anon, authenticated, service_role;
grant select on public.pro_occupation_catalog, public.pro_specialization_catalog, public.pro_practice_countries,
                public.pro_legacy_a1, public.pro_occupation_reviews to service_role;
grant select, insert on public.pro_document_access_log to service_role;
grant select, insert, update, delete on public.pro_occupations, public.pro_credentials to service_role;

do $$
declare f text;
begin
  foreach f in array array[
    'pv_tier_categories(text)', 'pv_tier_allowed(text, text)', 'pv_api_role()', 'pv_categories(uuid)',
    'v3_occ_review(uuid, text, text, text, text, text, text, text, text, timestamptz, timestamptz)',
    'v3_cred_review(uuid, boolean, text, text, jsonb)',
    'pc_pro()', 'pc_has(uuid, text)', 'pc_link_view(public.pro_links, date)', 'pc_pro_card(uuid)']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end $$;
-- R4-NB-4: trigger functions are executed by their triggers; no role needs EXECUTE on them
do $$
declare f text;
begin
  foreach f in array array['pv_occ_guard()', 'pv_occ_adopt()', 'pv_cred_guard()', 'pv_cred_delete_guard()',
    'pv_doc_delete_guard()', 'pv_profile_delete_guard()', 'pv_links_guard()', 'pv_reviews_append_only()', 'pv_no_truncate()', 'pv_doc_access_append_only()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated, service_role', f);
  end loop;
end $$;

-- R4-NB-2: pv_api_role() and the cascades assume ONE owner for all of these
do $$
declare n int;
begin
  select count(distinct o) into n from (
    select c.relowner o from pg_class c where c.oid in (
      'public.professional_profiles'::regclass, 'public.pro_documents'::regclass, 'public.pro_links'::regclass,
      'public.pro_occupations'::regclass, 'public.pro_credentials'::regclass, 'public.pro_occupation_reviews'::regclass,
      'public.pro_document_access_log'::regclass, 'public.pro_legacy_a1'::regclass, 'public.pro_occupation_catalog'::regclass, 'public.pro_practice_countries'::regclass)
    union all
    select p.proowner from pg_proc p where p.pronamespace = 'public'::regnamespace
       and p.proname in ('v3_occ_review', 'v3_cred_review', 'pv_occ_adopt', 'pc_pro', 'pc_has')) t;
  if n <> 1 then
    raise exception 'V3-P2: the V3 tables and functions have % different owners; stop (R4-NB-2)', n;
  end if;
end $$;

commit;
