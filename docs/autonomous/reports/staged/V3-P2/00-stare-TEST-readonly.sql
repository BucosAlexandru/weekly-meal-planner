-- V3-P2 · STEP 0 · WHAT IS ALREADY APPLIED (read only). Run it ONLY on the TEST
-- project "meal-planner-preview". One row per migration, in the order in which
-- they must be applied; "aplicata = false" = still to run (its own 01 → 02 → 03).
select * from (values
  (1, 'V3-C1', to_regclass('public.professional_profiles') is not null),
  (2, 'V3-D3', to_regclass('public.sync_items') is not null),
  (3, 'V3-E1', to_regclass('public.household_members') is not null),
  (4, 'V3-F1', to_regclass('public.pro_reviews') is not null),
  (5, 'V3-F2', to_regclass('public.pro_documents') is not null),
  (6, 'V3-F3', to_regclass('public.pro_links') is not null),
  (7, 'V3-P2', to_regclass('public.pro_occupations') is not null)
) as m(ordine, migratie, aplicata) order by ordine;
