// V3-P3D mutation check: each mutant breaks the 30-day past_due cap in one
// place; the cap tests must catch every one. Restores every file afterwards.
//   node scripts/mutation-p3d.mjs
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';

const SQL = 'docs/autonomous/reports/staged/V3-P3D/02-migration.sql';
const VI = 'api/_lib/verifiedIdentity.js';
const PC = 'api/pro-checkout.js';
const TESTS = ['tests/account/pro-pastdue-cap-db.test.mjs', 'tests/account/pro-payment.test.mjs'];
const M = [
  ['S1 cap 60 days', SQL, "select interval '30 days'", "select interval '60 days'"],
  ['S2 access not capped', SQL, "else max(least(to_timestamp(e / 1000.0), coalesce(to_timestamp(p / 1000.0) + public.pc_pastdue_cap(), to_timestamp(e / 1000.0)))) end\n    from r\n$$;\n\n-- As V3-P3C", "else max(to_timestamp(e / 1000.0)) end\n    from r\n$$;\n\n-- As V3-P3C"],
  ['S3 cap extends access', SQL, "else max(least(to_timestamp(e / 1000.0), coalesce(", "else max(greatest(to_timestamp(e / 1000.0), coalesce("],
  ['S4 closes_at uses uncapped end', SQL, "                            max(least(to_timestamp(e / 1000.0), coalesce(to_timestamp(p / 1000.0) + public.pc_pastdue_cap(), to_timestamp(e / 1000.0))))) end", "                            max(to_timestamp(e / 1000.0))) end"],
  ['S5 no settle on migrate', SQL, '    perform public.pc_settle_lapsed(u);', '    null;'],
  ['S6 helpers callable by clients', SQL, "execute format('revoke all on function public.%s from public, anon, authenticated', f);", "null;"],
  ['J1 no cap in accessFromRows', VI, "if (row.tier === 'pro' && row.paid_until != null", "if (false && row.tier === 'pro' && row.paid_until != null"],
  ['J2 cap also on Premium', VI, "if (row.tier === 'pro' && row.paid_until != null", "if (row.paid_until != null"],
  ['J3 cap 31 days', VI, 'export const PRO_PASTDUE_CAP_MS = 30 * 864e5;', 'export const PRO_PASTDUE_CAP_MS = 31 * 864e5;'],
  ['J4 cap extends', VI, 'exp = Math.min(exp, toMs(row.paid_until) + PRO_PASTDUE_CAP_MS)', 'exp = Math.max(exp, toMs(row.paid_until) + PRO_PASTDUE_CAP_MS)'],
  ['J5 second subscription allowed', PC, "        return res.status(409).json({ error: 'payment_outstanding' });", '        void 0;'],
  ['J6 outstanding blocks an ended sub', PC, "r.expires_at && toMsTs(r.expires_at) > Date.now()", 'r.expires_at'],
];
let killed = 0;
for (const [name, file, from, to] of M) {
  const orig = fs.readFileSync(file, 'utf8');
  const norm = orig.replace(/\r\n/g, '\n');
  if (!norm.includes(from)) { console.log(`INVALID ${name}: pattern not found`); continue; }
  fs.writeFileSync(file, norm.replace(from, to));
  let dead = false;
  try { execFileSync(process.execPath, ['--test', ...TESTS], { stdio: 'ignore' }); } catch { dead = true; }
  fs.writeFileSync(file, orig);
  if (dead) killed++;
  console.log(`${dead ? 'killed  ' : 'SURVIVED'} ${name}`);
}
console.log(`${killed}/${M.length} mutants killed`);
process.exitCode = killed === M.length ? 0 : 1;
