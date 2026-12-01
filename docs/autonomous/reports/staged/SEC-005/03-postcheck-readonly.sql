-- SEC-005 · STEP 3 · READ-ONLY post-check (owner, production), right after 02.
-- Expected: data_type = bigint, is_nullable = YES, column_default = null,
-- the comment text of 02, and synced_rows = 0 (nothing writes it until the deploy).
select c.column_name, c.data_type, c.is_nullable, c.column_default,
       col_description(a.attrelid, a.attnum) as comment
from information_schema.columns c
join pg_attribute a
  on a.attrelid = 'public.tokens'::regclass and a.attname = c.column_name and not a.attisdropped
where c.table_schema = 'public' and c.table_name = 'tokens' and c.column_name = 'stripe_synced_at';

select count(*) filter (where stripe_synced_at is not null) as synced_rows,
       count(*) as tokens_rows
from public.tokens;

-- STEP 5 (after the webhook deploy and the next real Stripe event): run the second
-- query again. Expected: synced_rows grows as subscription events arrive. The
-- values are ms epochs of the moment the webhook read Stripe (no customer data is shown).
