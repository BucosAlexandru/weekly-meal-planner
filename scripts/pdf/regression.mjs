#!/usr/bin/env node
// PDF-004 — 14-language PDF regression suite (library + CLI).
//
//   node scripts/pdf/regression.mjs            → run every check, print a table
//   node scripts/pdf/regression.mjs --update   → rewrite tests/pdf/snapshots/<lc>.txt (explicit; note it in the evidence)
//   node scripts/pdf/regression.mjs --json     → machine-readable results
//
// Per locale (fixture plan of scripts/pdf/fixture-plan.mjs, same recipe ids everywhere):
//   render   — succeeds (ar through the builder in an isolated child process,
//              bypassing the 422 guard, until PDF-002 lifts it: an ar render
//              poisons @react-pdf's shared font state for later locales);
//   pages    — within PAGE_RANGE;
//   fonts    — the locale's assigned family (FONT_FOR_LOCALE in api/generate-pdf.js,
//              read via the PDF-005 parser) is embedded, read from the PDF's
//              /BaseFont entries (no poppler needed);
//   glyphs   — no printed character outside the assigned font AND the Helvetica
//              fallback (PDF-005 audit on this plan's document tree);
//   headings — the localized section headings shipped in the plan labels
//              (i18n.js / PDF_LABELS) occur in the pdftotext output;
//   no-steps — "how it's made" / "preparare" never occur (as in stress-test-pdf);
//   clamp    — the free 2-day view (gatePlanForAccess(plan, false)) has no
//              shopping list: no groups in the payload, no shopping heading in the text;
//   snapshot — normalized pdftotext output equals tests/pdf/snapshots/<lc>.txt.
//
// Text checks need pdftotext (poppler). Normalization for snapshots: `pdftotext
// -raw` (content-stream order, independent of poppler's layout heuristics), every
// line stripped of ALL whitespace (letter-spaced headings come out differently
// across poppler versions), empty lines dropped; equality is on the joined text
// so a different line split does not fail, and the printed diff is line-based.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const SNAP_DIR = path.join(ROOT, 'tests', 'pdf', 'snapshots');
export const EXPECTED_FAILURES_FILE = path.join(ROOT, 'tests', 'pdf', 'regression-expected-failures.json');
export const PAGE_RANGE = [3, 6]; // 7-day fixture: 4 pages today
export const CHECKS = ['render', 'pages', 'fonts', 'glyphs', 'headings', 'no-steps', 'clamp', 'snapshot'];

const { pdfLanguageGuard, renderPlanPdf, gatePlanForAccess, MealPlanDocument } = await import('../../api/generate-pdf.js');
const { PDF_LOCALES, buildFixturePlan } = await import('./fixture-plan.mjs');
const { collectTexts, parseFontRegistrations, helveticaCovers } = await import('./glyph-coverage.mjs');
const { pdfFonts } = await import('./write-baseline.mjs');
const { matchStrings } = await import('./pdf-inspect.mjs');
const fontkit = await import('fontkit');

// ── pdftotext ───────────────────────────────────────────────────────────────
export function pdftotextVersion() {
  if (process.env.PDF_HARNESS_NO_POPPLER === '1') return null;
  const r = spawnSync('pdftotext', ['-v'], { encoding: 'utf8' });
  if (r.error) return null;
  const m = /pdftotext version (\S+)/.exec(`${r.stdout}${r.stderr}`);
  return m ? m[1] : 'unknown';
}
export function pdfText(buf) {
  const f = path.join(os.tmpdir(), `pdf-reg-${process.pid}-${Math.random().toString(36).slice(2)}.pdf`);
  fs.writeFileSync(f, buf);
  try {
    const r = spawnSync('pdftotext', ['-raw', '-enc', 'UTF-8', f, '-'], { encoding: 'utf8', maxBuffer: 32 << 20 });
    if (r.status !== 0) throw new Error(`pdftotext failed: ${r.stderr}`);
    return r.stdout;
  } finally { fs.rmSync(f, { force: true }); }
}
// The footer prints the render date (api/generate-pdf.js: new Date().toLocaleDateString('en-GB'),
// dd/mm/yyyy in every locale) — masked so snapshots do not change daily.
export const normalizeLines = text => text.split(/\r?\n|\f/)
  .map(l => l.replace(/\s+/gu, '').replace(/(Meal-Planner\.ro·)\d{2}\/\d{2}\/\d{4}/g, '$1<DATE>')).filter(Boolean);
export const squash = s => String(s).replace(/\s+/gu, '').toUpperCase();

// Line diff (LCS) for printing.
export function lineDiff(a, b) {
  const n = a.length, m = b.length, dp = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = []; let i = 0, j = 0;
  while (i < n && j < m) { if (a[i] === b[j]) { i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) out.push(`- ${a[i++]}`); else out.push(`+ ${b[j++]}`); }
  while (i < n) out.push(`- ${a[i++]}`); while (j < m) out.push(`+ ${b[j++]}`);
  return out;
}

// ── fonts / glyphs ─────────────────────────────────────────────────────────
const PDF_SRC = fs.readFileSync(path.join(ROOT, 'api', 'generate-pdf.js'), 'utf8');
const FAMILIES = parseFontRegistrations(PDF_SRC);
export function assignedFamily(lc) {
  const m = /const FONT_FOR_LOCALE = \{([\s\S]*?)\};/.exec(PDF_SRC);
  const map = Object.fromEntries([...m[1].matchAll(/(\w+):\s*'([^']+)'/g)].map(x => [x[1], x[2]]));
  return map[lc] || 'Roboto';
}
const fontObjs = new Map();
const familyHas = (fam, cp) => {
  if (!fontObjs.has(fam)) fontObjs.set(fam, (FAMILIES[fam] || []).map(f => fontkit.openSync(path.join(ROOT, 'api', '_fonts', f))));
  const fs_ = fontObjs.get(fam);
  return fs_.length > 0 && fs_.every(f => f.hasGlyphForCodePoint(cp));
};
export function lostGlyphs(plan) {
  const lost = new Map();
  for (const { text, fontFamily } of collectTexts(MealPlanDocument(plan))) {
    for (const ch of text) {
      const cp = ch.codePointAt(0);
      if (cp <= 0x20 || (cp >= 0x7f && cp <= 0xa0) || cp === 0xad || cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff) continue;
      if (familyHas(fontFamily, cp) || helveticaCovers(cp)) continue;
      lost.set(cp, `U+${cp.toString(16).toUpperCase().padStart(4, '0')} ${ch}`);
    }
  }
  return [...lost.values()].sort();
}
// Expected base names of the embedded files for a family (subset prefix stripped).
function expectedFontNames(fam) {
  return (FAMILIES[fam] || []).map(f => f.replace(/\.ttf$/i, ''));
}

// ── rendering ──────────────────────────────────────────────────────────────
function renderArabicIsolated(plan) {
  const out = path.join(os.tmpdir(), `pdf-reg-ar-${process.pid}.pdf`);
  const planFile = `${out}.json`;
  fs.writeFileSync(planFile, JSON.stringify(plan));
  const code = `import fs from 'node:fs'; import { renderPlanPdf } from ${JSON.stringify(new URL('../../api/generate-pdf.js', import.meta.url).href)};
    const buf = await renderPlanPdf(JSON.parse(fs.readFileSync(${JSON.stringify(planFile)}, 'utf8'))); fs.writeFileSync(${JSON.stringify(out)}, buf);`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 120000 });
  fs.rmSync(planFile, { force: true });
  if (r.status !== 0) throw new Error(`ar isolated render failed (exit ${r.status}${r.signal ? ', ' + r.signal : ''}): ${(r.stderr || '').split('\n').slice(-5).join(' ')}`);
  const buf = fs.readFileSync(out); fs.rmSync(out, { force: true });
  return buf;
}

export async function checkLocale(lc, { text = pdftotextVersion() != null } = {}) {
  const res = { lang: lc, checks: {}, details: {}, ms: 0, pages: 0 };
  const plan = buildFixturePlan(lc);
  const set = (k, ok, detail) => { res.checks[k] = ok === null ? 'skip' : ok ? 'pass' : 'fail'; if (detail != null) res.details[k] = detail; };
  let buf;
  const t0 = Date.now();
  try {
    buf = pdfLanguageGuard(plan) ? renderArabicIsolated(plan) : await renderPlanPdf(plan);
    set('render', true, pdfLanguageGuard(plan) ? 'builder in an isolated process (production guard: 422)' : null);
  } catch (e) {
    set('render', false, String(e.message || e));
    for (const k of CHECKS.slice(1)) set(k, null, 'render failed');
    return res;
  }
  res.ms = Date.now() - t0;
  res.pages = (buf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  set('pages', res.pages >= PAGE_RANGE[0] && res.pages <= PAGE_RANGE[1], `${res.pages} pages (expected ${PAGE_RANGE.join('–')})`);
  const fam = assignedFamily(lc);
  const embedded = pdfFonts(buf).filter(f => f.embedded).map(f => f.name);
  const want = expectedFontNames(fam);
  const fontHit = embedded.some(n => want.some(w => n === w || n.startsWith(w.replace(/-Regular$/, '')))) ;
  set('fonts', fontHit, `assigned ${fam} (${want.join(', ')}); embedded: ${embedded.join(', ') || '—'}`);
  const lost = lostGlyphs(plan);
  set('glyphs', lost.length === 0, lost.length ? lost.join(' ') : null);

  // clamp: the free view never carries a shopping list
  const free = gatePlanForAccess(plan, false);
  const clampPayloadOk = Array.isArray(free.shoppingGroups) && free.shoppingGroups.length === 0 && free.days.length === 2;

  if (!text) {
    for (const k of ['headings', 'no-steps', 'snapshot']) set(k, null, 'pdftotext not available');
    set('clamp', clampPayloadOk, clampPayloadOk ? 'payload only (no pdftotext)' : 'free payload still has a shopping list or > 2 days');
    return res;
  }
  const raw = pdfText(buf);
  const flat = squash(raw);
  const L = plan.labels;
  // The section titles MealPlanDocument prints (api/generate-pdf.js): weekAtGlance,
  // dayByDay (sectionPlan is only its fallback), sectionShop. Devanagari is
  // matched through the harness's consonant-skeleton fallback (pdftotext
  // reorders pre-base vowel signs) and reported as weak.
  const headings = [L.weekAtGlance, L.dayByDay || L.sectionPlan, L.sectionShop].filter(Boolean);
  const exactMissing = headings.filter(h => !flat.includes(squash(h)));
  const { missing, weak } = matchStrings(raw, exactMissing);
  set('headings', missing.length === 0, missing.length ? `missing: ${missing.join(' | ')}` : weak.length ? `matched via Devanagari skeleton only: ${weak.join(' | ')}` : null);
  set('no-steps', !/how it'?s made|preparare/i.test(raw), null);
  let clampTextOk = true;
  if (L.sectionShop) {
    const freeBuf = pdfLanguageGuard(free) ? renderArabicIsolated(free) : await renderPlanPdf(free);
    // The free view prints the locked notice, whose text may itself mention the
    // shopping list ("the full shopping list") — remove it before looking for the heading.
    let freeFlat = squash(pdfText(freeBuf));
    for (const t of [free.locked?.title, free.locked?.sub, free.locked?.cta]) if (t) freeFlat = freeFlat.split(squash(t)).join('');
    clampTextOk = !freeFlat.includes(squash(L.sectionShop));
  }
  set('clamp', clampPayloadOk && clampTextOk, clampPayloadOk && clampTextOk ? null : `payload ${clampPayloadOk ? 'ok' : 'has shopping'}; text ${clampTextOk ? 'ok' : 'shows the shopping heading'}`);
  const lines = normalizeLines(raw);
  res.normalized = lines;
  const snapFile = path.join(SNAP_DIR, `${lc}.txt`);
  if (!fs.existsSync(snapFile)) set('snapshot', false, `no snapshot ${path.relative(ROOT, snapFile)} — create with --update`);
  else {
    const all = fs.readFileSync(snapFile, 'utf8').split(/\r?\n/);
    // Snapshots are only comparable with the extractor that made them (xpdf and
    // poppler pdftotext, or two poppler majors, split and order text differently).
    const made = /· poppler (\S+)/.exec(all[0] || '')?.[1];
    const running = pdftotextVersion();
    if (made && running && made !== running) {
      set('snapshot', null, `snapshot made with pdftotext ${made}, this machine has ${running} — not comparable; regenerate with --update on this toolchain to enforce it here`);
    } else {
      const snap = all.filter(l => l && !l.startsWith('#'));
      const same = snap.join('') === lines.join('');
      set('snapshot', same, same ? null : lineDiff(snap, lines).slice(0, 40).join('\n'));
    }
  }
  return res;
}

export async function runAll({ langs = PDF_LOCALES } = {}) {
  const text = pdftotextVersion() != null;
  const out = [];
  // Non-Arabic locales in one process (like a warm serverless instance); ar is isolated anyway.
  for (const lc of langs) out.push(await checkLocale(lc, { text }));
  return { poppler: pdftotextVersion(), results: out };
}

export function readExpectedFailures() {
  return fs.existsSync(EXPECTED_FAILURES_FILE) ? JSON.parse(fs.readFileSync(EXPECTED_FAILURES_FILE, 'utf8')) : {};
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const t0 = Date.now();
  const r = await runAll();
  if (process.argv.includes('--update')) {
    if (!r.poppler) { console.error('pdftotext not available — cannot write snapshots'); process.exit(2); }
    fs.mkdirSync(SNAP_DIR, { recursive: true });
    for (const x of r.results) if (x.normalized) fs.writeFileSync(path.join(SNAP_DIR, `${x.lang}.txt`), `# PDF-004 snapshot · normalized pdftotext -raw (whitespace removed) · poppler ${r.poppler}\n${x.normalized.join('\n')}\n`);
    console.error(`snapshots written for ${r.results.filter(x => x.normalized).length} locales (poppler ${r.poppler}) — note the update in the evidence`);
  }
  if (process.argv.includes('--json')) console.log(JSON.stringify(r, (k, v) => (k === 'normalized' ? undefined : v), 2));
  else {
    console.log(`PDF-004 regression — poppler ${r.poppler || 'not available (text checks skipped)'}`);
    for (const x of r.results) console.log(`${x.lang.padEnd(3)} ${CHECKS.map(k => `${k}:${x.checks[k] || '-'}`).join(' ')}  ${x.pages}p ${x.ms}ms`);
    console.log(`total ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  }
}
