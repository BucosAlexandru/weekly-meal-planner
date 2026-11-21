// AN-001 — analytics event contract: extraction helpers + report renderer.
//
//   node tests/analytics/event-contract.lib.mjs           → summary on stdout
//   node tests/analytics/event-contract.lib.mjs --write   → docs/autonomous/reports/AN-001-event-contract.md
//
// Three lists must agree (FUNNEL_ANALYTICS_PLAN §0 "whitelist dublu"):
//   emitted — every literal event name the browser code sends: mpTrack('x', …)
//             in public/js/** (and in the hand-maintained homepages/pricing
//             pages), plus analytics.js's own send('page_view');
//   client  — ALLOWED in public/js/analytics.js (non-listed events are
//             dropped in the browser before sending);
//   server  — CLIENT_EVENTS in api/event.js (non-listed events get 400).
// Server-only events (inserted by API handlers, e.g. subscription_active from
// the Stripe webhook) must be in NEITHER whitelist, so a browser cannot forge
// them. Files are read as text: nothing is imported, no env, no network.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const rel = p => path.relative(ROOT, p).split(path.sep).join('/');

// Generated data files are huge and never call mpTrack.
const SKIP = /(\.min\.js$|[\\/]recipe-packs[\\/]|[\\/]recipes(-budget|-meta)?\.js$|[\\/]recipe-images\.js$|[\\/]budget-images\.js$|[\\/]i18n\.js$|\.generated\.js$)/;

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.js') && !SKIP.test(p)) out.push(p);
  }
  return out;
}

/** Literal event names in source text; dynamic (non-literal) calls listed separately. */
export function extractEmitted(src, file = '?') {
  const literal = [], dynamic = [];
  for (const m of src.matchAll(/\bmpTrack\s*\(\s*(['"`])([a-z0-9_]+)\1/g)) literal.push({ event: m[2], file, line: src.slice(0, m.index).split('\n').length });
  for (const m of src.matchAll(/\bmpTrack\s*\(\s*(?!['"`])([^)\s,]+)/g)) dynamic.push({ expr: m[1], file, line: src.slice(0, m.index).split('\n').length });
  return { literal, dynamic };
}

export function parseClientAllowed(src) {
  const m = /var\s+ALLOWED\s*=\s*\{([^}]*)\}/.exec(src);
  if (!m) throw new Error('ALLOWED not found in analytics.js');
  return [...m[1].matchAll(/([a-z0-9_]+)\s*:/g)].map(x => x[1]);
}

export function parseServerEvents(src) {
  const m = /const\s+CLIENT_EVENTS\s*=\s*new\s+Set\(\[([\s\S]*?)\]\)/.exec(src);
  if (!m) throw new Error('CLIENT_EVENTS not found in api/event.js');
  const body = m[1].replace(/\/\/[^\n]*/g, ''); // drop comments (CRLF-safe: `.` would stop at \r)
  return [...body.matchAll(/'([a-z0-9_]+)'/g)].map(x => x[1]);
}

/** Events inserted directly by API handlers: `.from('events').insert({ … event: 'x' …`. */
export function parseServerOnly(files) {
  const out = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    if (!/from\(['"]events['"]\)\s*\.insert/.test(src)) continue;
    for (const m of src.matchAll(/\bevent\s*:\s*'([a-z0-9_]+)'/g)) out.push({ event: m[1], file: rel(f) });
  }
  return out;
}

export function collect() {
  const jsFiles = walk(path.join(ROOT, 'public', 'js'));
  const htmlFiles = [path.join(ROOT, 'public', 'index.html'),
    ...fs.readdirSync(path.join(ROOT, 'public'), { withFileTypes: true }).filter(d => d.isDirectory() && /^[a-z]{2}$/.test(d.name))
      .flatMap(d => [path.join(ROOT, 'public', d.name, 'index.html')])].filter(f => fs.existsSync(f));
  const literal = [], dynamic = [];
  for (const f of [...jsFiles, ...htmlFiles]) {
    const src = fs.readFileSync(f, 'utf8');
    const r = extractEmitted(src, rel(f));
    literal.push(...r.literal); dynamic.push(...r.dynamic);
  }
  const analyticsSrc = fs.readFileSync(path.join(ROOT, 'public', 'js', 'analytics.js'), 'utf8');
  // analytics.js fires page_view through its internal send(), not mpTrack().
  for (const m of analyticsSrc.matchAll(/\bsend\(\s*'([a-z0-9_]+)'/g)) literal.push({ event: m[1], file: 'public/js/analytics.js', line: analyticsSrc.slice(0, m.index).split('\n').length });
  const apiFiles = fs.readdirSync(path.join(ROOT, 'api')).filter(f => f.endsWith('.js')).map(f => path.join(ROOT, 'api', f));
  return {
    scannedFiles: jsFiles.length + htmlFiles.length,
    emitted: literal,
    dynamic: dynamic.filter(d => !(d.file === 'public/js/analytics.js')), // the definition line itself
    client: parseClientAllowed(analyticsSrc),
    server: parseServerEvents(fs.readFileSync(path.join(ROOT, 'api', 'event.js'), 'utf8')),
    serverOnly: parseServerOnly(apiFiles),
  };
}

// FUNNEL_ANALYTICS_PLAN.md sections, as written in that document (v2).
export const FUNNEL = {
  page_view: '§0 (live) / §5 SEO Visit',
  plan_generated: '§0 (live) / §5 Generate Plan',
  shopping_list_viewed: '§0 (live) / §5 Shopping List',
  premium_viewed: '§0 (live) / §5 Plan Completed → premium',
  pdf_click: '§0 (live); §3.2 plans its evolution into pdf_download_attempt',
  email_submitted: '§0 (live)',
  checkout_started: '§0 (live) / §5 Checkout',
  subscription_active: '§0 (live, server-only) / §5 Subscription',
  planner_reroll: '§1.1 / §5 Customize Plan',
  planner_recipe_changed: '§1.2 / §5 Customize Plan (via_search ⇒ search)',
  planner_recipe_removed: '§1.3 / §5 Customize Plan',
  planner_empty_slot_added: '§1.5 / §5 Customize Plan',
};
export const SPECIFIED_NOT_IMPLEMENTED = [
  ['shopping_item_checked', '§2.1 — aggregated, not per click (also in the §5 target funnel)'],
  ['premium_cta_clicked', '§3.1 (in the §5 target funnel)'],
  ['pdf_download_attempt', '§3.2 — evolution of pdf_click (in the §5 target funnel)'],
  ['pdf_preview_started', '§3.3 — only if a distinct preview exists'],
  ['shopping_category_expanded', '§2.2 — explicitly deferred'],
  ['planner_search', '§1.4 — absorbed into planner_recipe_changed.via_search, not a separate event'],
  ['weekly_return', '§4.1 — derived in SQL, never a client event'],
  ['plan_completed', '§4.2 — derived in SQL, never a client event'],
];

export function renderReport(c) {
  const emittedSet = [...new Set(c.emitted.map(e => e.event))].sort();
  const server = new Set(c.server), client = new Set(c.client);
  const where = ev => [...new Set(c.emitted.filter(e => e.event === ev).map(e => `${e.file}:${e.line}`))].join('<br>');
  const L = [
    '# AN-001 — Analytics event contract',
    '',
    `_Generated by \`node tests/analytics/event-contract.lib.mjs --write\` from the source text (no imports, no network). Guarded by \`tests/analytics/event-contract.test.mjs\`. Scanned ${c.scannedFiles} files (public/js/**/*.js except generated data, and the hand-maintained homepages)._`,
    '',
    '## Live client events',
    '',
    '| Event | Emitted at | Client ALLOWED | Server CLIENT_EVENTS | FUNNEL_ANALYTICS_PLAN |', '|---|---|---|---|---|',
    ...emittedSet.map(ev => `| \`${ev}\` | ${where(ev)} | ${client.has(ev) ? '✅' : '❌'} | ${server.has(ev) ? '✅' : '❌'} | ${FUNNEL[ev] || '— not in the plan (added in Sprint 1/2, see comments in api/event.js)'} |`),
    '',
    '## Whitelisted but never emitted (reported, not a failure)',
    '',
    ...(() => { const n = [...new Set([...c.server, ...c.client])].filter(e => !emittedSet.includes(e)); return n.length ? n.map(e => `- \`${e}\``) : ['None.']; })(),
    '',
    '## Server-only events (written by API handlers, refused from browsers)',
    '',
    '| Event | Written by | In a client whitelist? | FUNNEL_ANALYTICS_PLAN |', '|---|---|---|---|',
    ...c.serverOnly.map(s => `| \`${s.event}\` | ${s.file} | ${server.has(s.event) || client.has(s.event) ? '❌ yes — forgeable' : '✅ no'} | ${FUNNEL[s.event] || '— not in the plan'} |`),
    '',
    '## Specified in FUNNEL_ANALYTICS_PLAN but not implemented',
    '',
    '| Event | Plan section / status |', '|---|---|',
    ...SPECIFIED_NOT_IMPLEMENTED.map(([e, s]) => `| \`${e}\` | ${s}${emittedSet.includes(e) ? ' — **now emitted**' : ''} |`),
    '',
    '## Dynamic (non-literal) mpTrack calls',
    '',
    ...(c.dynamic.length ? c.dynamic.map(d => `- ${d.file}:${d.line} \`mpTrack(${d.expr}…\` — name not statically checkable`) : ['None — every call site uses a literal event name, so the contract test covers all of them.']),
    '',
    'No analytics behaviour was changed by AN-001 (analytics v2 needs producer approval).',
    '',
  ];
  return L.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const c = collect();
  console.log(`emitted: ${[...new Set(c.emitted.map(e => e.event))].sort().join(', ')}`);
  console.log(`client ALLOWED: ${c.client.length}, server CLIENT_EVENTS: ${c.server.length}, server-only: ${c.serverOnly.map(s => s.event).join(', ')}, dynamic calls: ${c.dynamic.length}`);
  if (process.argv.includes('--write')) {
    const out = path.join(ROOT, 'docs', 'autonomous', 'reports', 'AN-001-event-contract.md');
    fs.writeFileSync(out, renderReport(c));
    console.error(`wrote ${rel(out)}`);
  }
}
