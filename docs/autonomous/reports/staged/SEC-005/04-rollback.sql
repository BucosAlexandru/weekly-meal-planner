-- SEC-005 · ROLLBACK (owner, production) — only if needed.
-- The SEC-005 webhook tolerates a missing column (it retries the write without the
-- guard = SEC-002 behaviour), so the column can be dropped even while it is
-- deployed; the recommended order is still: 1) redeploy the previous webhook
-- (or keep SEC-005 — it works either way), 2) run this file, 3) re-run 01 (expected
-- has_synced_at = false).
-- Dropping the column loses only ordering metadata, never access data.
begin;
alter table public.tokens drop column if exists stripe_synced_at;
commit;
