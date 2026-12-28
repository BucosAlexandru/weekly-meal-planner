-- V3-CAT1 · STEP 5 · ONLY ON THE TEST PROJECT "meal-planner-preview". NEVER in production.
-- Marks the database as a test environment (synthetic records allowed), switches the
-- catalogue on and creates the synthetic founder of the review team. Re-runnable.
do $$
declare u uuid;
begin
  -- refuse a database that holds real customers: TEST has only synthetic professionals with Pro access
  if exists (select 1 from public.pro_links l join auth.users x on x.id = l.pro_id where x.email !~* '@([a-z0-9-]+\.)*(example|test|example\.(com|org|net))$') then
    raise exception 'V3-CAT1 05: this database has collaborations of real accounts. Stop: this is not TEST.';
  end if;
  select id into u from auth.users where lower(email) = 'cat-founder@example.test';
  if u is null then raise exception 'V3-CAT1 05: create the account cat-founder@example.test first (Authentication > Users > Add user).'; end if;
  insert into public.pro_catalog_founder (user_id) values (u) on conflict do nothing;
  update public.pro_catalog_settings set environment = 'test', enabled = true;
end $$;
select s.environment, s.enabled, (select count(*)::int from public.pro_catalog_founder) as founders, (select count(*)::int from public.pro_catalog_items) as records from public.pro_catalog_settings s;
