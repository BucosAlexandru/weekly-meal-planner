// Release check (read only): a Preview deployment must never be indexable,
// and production must never carry noindex by accident.
//   node scripts/check-preview-noindex.mjs <preview-url> [production-url]
// Only GET requests without cookies, as a search robot would send them.
// Preview: every path answers with `X-Robots-Tag: noindex` (Vercel adds it to
// every non-production deployment) and, while Deployment Protection is on,
// with a redirect to the Vercel login instead of the content.
// Production: the same paths answer 200 ('/' may redirect to a language) without a noindex header.
// The pages' own <meta name="robots" content="index,follow"> stays as it is:
// it is the production value, and the header wins on Preview (Google applies
// the most restrictive rule). Changing the generated HTML per environment
// would risk shipping noindex to production.
const PATHS = ['/', '/en/', '/ro/retete/', '/sitemap.xml', '/robots.txt'];
const [preview, production = 'https://meal-planner.ro'] = process.argv.slice(2);
if (!preview || !/^https:\/\/[^/]+\.vercel\.app\/?$/.test(preview)) {
  console.error('usage: node scripts/check-preview-noindex.mjs https://<preview>.vercel.app [https://meal-planner.ro]');
  process.exit(2);
}
const base = u => u.replace(/\/$/, '');
const noindex = h => /(^|,)\s*noindex\b/i.test(h.get('x-robots-tag') || '');
let fail = 0;
const line = (ok, msg) => { if (!ok) fail++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); };

for (const p of PATHS) {
  const r = await fetch(base(preview) + p, { redirect: 'manual' });
  line(noindex(r.headers), `preview ${p}: X-Robots-Tag noindex (${r.headers.get('x-robots-tag') || 'missing'})`);
  const loc = r.headers.get('location') || '';
  const gated = r.status === 401 || (r.status >= 300 && r.status < 400 && /vercel\.com\/sso-api|\/login/.test(loc));
  console.log(`${gated ? 'INFO' : 'WARN'}  preview ${p}: ${gated ? 'behind Vercel Deployment Protection' : `served publicly (HTTP ${r.status}); relies on the header alone`}`);
}
for (const p of PATHS) {
  const r = await fetch(base(production) + p, { redirect: 'manual' });
  // '/' redirects to the visitor's language (308): fine, as long as nothing says noindex
  const okStatus = r.status === 200 || (p === '/' && r.status >= 300 && r.status < 400);
  line(okStatus && !noindex(r.headers), `production ${p}: HTTP ${r.status}, no noindex header`);
}
console.log(fail ? `${fail} check(s) failed` : 'all checks passed');
process.exitCode = fail ? 1 : 0;
