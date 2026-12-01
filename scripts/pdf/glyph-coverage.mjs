#!/usr/bin/env node
// PDF-005 — static glyph coverage of the bundled PDF fonts (14 locales).
//
//   node scripts/pdf/glyph-coverage.mjs            → table on stdout
//   node scripts/pdf/glyph-coverage.mjs --json     → JSON on stdout
//   node scripts/pdf/glyph-coverage.mjs --write    → docs/autonomous/reports/PDF-005-glyph-coverage.md
//
// What "printable" means here (AC1): every string that the REAL document
// builder `MealPlanDocument` (api/generate-pdf.js) puts into a <Text> node,
// for plans built with the production payload shape (scripts/pdf/fixture-plan.mjs)
// that together contain EVERY recipe of recipes.js and recipes-budget.js —
// names, short ingredient names, full ingredient lines, shopping-list output
// (buildShoppingFromRawIngredients) — plus all UI labels and the builder's own
// hard-coded strings (page numbers rendered through the `render` prop).
// Nothing is rendered and nothing is written to disk except with --write.
//
// Font assignment (AC2/AC5) is read from the code, not assumed:
//   - family → files from the Font.register(...) calls in api/generate-pdf.js
//     (incl. the per-locale Roboto-<lc> aliases registered in a loop);
//   - locale → family by calling the builder and reading the effective
//     `fontFamily` of each <Text> node (style arrays merged, inherited from
//     ancestors) — so a node that sets another family would be seen.
// Fallback, read from @react-pdf (layout: `fontFamilies.push('Helvetica')`;
// textkit `pickFontFromFontStack`): every <Text> uses the stack [family,
// Helvetica]. A code point missing from the family is drawn with the standard
// Helvetica (WinAnsi, Latin-1 only) — a visible style change, reported as
// 'fallback' (AC5). Missing from BOTH ⇒ .notdef: an empty box or nothing —
// reported as 'uncovered' (AC2/AC3, the ratchet).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fontkit from 'fontkit';
// @react-pdf/font loads the standard-14 fonts through pdfkit (the upstream
// package since @react-pdf/renderer 4.9 / @react-pdf/font 4.1; the fork
// @react-pdf/pdfkit before) — use the same one so Helvetica coverage matches.
import PDFDocument from 'pdfkit';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PDF_SRC_PATH = path.join(ROOT, 'api', 'generate-pdf.js');

// The builder module needs no env at import (PDF-001 made the Supabase client lazy).
const { MealPlanDocument } = await import('../../api/generate-pdf.js');
const { PDF_LOCALES, buildPlanForMenu } = await import('./fixture-plan.mjs');
const { recipes } = await import('../../public/js/recipes.js');
const { recipes: budgetRecipes } = await import('../../public/js/recipes-budget.js');
const { recipesMeta } = await import('../../public/js/recipes-meta.js');

// ── 1. family → font files, parsed from the Font.register calls ────────────
export function parseFontRegistrations(src) {
  const map = {};
  const re = /Font\.register\(\{\s*family:\s*([^,]+),\s*fonts:\s*\[([\s\S]*?)\]\s*,?\s*\}\)/g;
  let m;
  while ((m = re.exec(src))) {
    const files = [...m[2].matchAll(/path\.join\(FONTS_DIR,\s*'([^']+)'\)/g)].map(x => x[1]);
    const famExpr = m[1].trim();
    const lit = /^'([^']+)'$/.exec(famExpr);
    if (lit) { map[lit[1]] = [...new Set(files)]; continue; }
    // `lc ? \`Roboto-${lc}\` : 'Roboto'` inside `for (const lc of ROBOTO_LOCALES)`
    const tmpl = /^lc \? `([^`$]*)\$\{lc\}` : '([^']+)'$/.exec(famExpr);
    const loop = /const ROBOTO_LOCALES = \[([^\]]*)\]/.exec(src);
    if (tmpl && loop) {
      for (const lc of [...loop[1].matchAll(/'([^']*)'/g)].map(x => x[1])) map[lc ? tmpl[1] + lc : tmpl[2]] = [...new Set(files)];
      continue;
    }
    throw new Error(`glyph-coverage: unrecognised Font.register family expression: ${famExpr}`);
  }
  return map;
}

const FONT_DIR = path.join(ROOT, 'api', '_fonts');
const fontCache = new Map();
function familyCovers(family, files) {
  if (!fontCache.has(family)) fontCache.set(family, files.map(f => fontkit.openSync(path.join(FONT_DIR, f))));
  const fonts = fontCache.get(family);
  // A family covers a code point if its Regular face does — every weight/style
  // of a family is the same file or the same design (Bold/Italic of Roboto and
  // Noto ship the same character set); we still require ALL faces to have it.
  return cp => fonts.every(f => f.hasGlyphForCodePoint(cp));
}

// Helvetica as @react-pdf loads it (pdfkit standard font, AFM metrics).
const helvetica = (() => { const d = new PDFDocument({ autoFirstPage: false }); d.font('Helvetica'); const f = d._font.font; return cp => f.characterToGlyph(cp) !== '.notdef'; })();
export const helveticaCovers = helvetica;

// ── 2. walk the element tree, collecting (text, fontFamily) ─────────────────
function flattenStyle(style) {
  if (!style) return {};
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flattenStyle));
  return typeof style === 'object' ? style : {};
}
export function collectTexts(node, inherited = null, out = []) {
  if (node == null || node === false || node === true) return out;
  if (Array.isArray(node)) { node.forEach(n => collectTexts(n, inherited, out)); return out; }
  if (typeof node === 'string' || typeof node === 'number') { out.push({ text: String(node), fontFamily: inherited }); return out; }
  if (typeof node !== 'object' || !node.props) return out;
  if (typeof node.type === 'function') return collectTexts(node.type(node.props), inherited, out);
  const ff = flattenStyle(node.props.style).fontFamily || inherited;
  if (typeof node.props.render === 'function') {
    // fixed page counters: render with representative numbers
    for (const [p, t] of [[1, 9], [12, 12]]) collectTexts(node.props.render({ pageNumber: p, totalPages: t, subPageNumber: p, subPageTotalPages: t }), ff, out);
  }
  collectTexts(node.props.children, ff, out);
  return out;
}

// ── 3. plans that contain every recipe ─────────────────────────────────────
const withMeta = r => ({ ...r, time: recipesMeta[r.id]?.time ?? r.time, costRon: recipesMeta[r.id]?.costRon ?? r.costRon });
export function menusFor(list) {
  const menus = [];
  for (let i = 0; i < list.length; i += 14) {
    const chunk = list.slice(i, i + 14);
    while (chunk.length < 2) chunk.push(chunk[0]);
    const days = [];
    for (let d = 0; d + 1 < chunk.length; d += 2) days.push([chunk[d], chunk[d + 1]]);
    if (chunk.length % 2) days.push([chunk[chunk.length - 1], chunk[0]]);
    menus.push(days.slice(0, 7));
  }
  return menus;
}

const IGNORE = cp => cp <= 0x20 || (cp >= 0x7f && cp <= 0xa0) || cp === 0xad || cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0xfeff;
const hex = cp => 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');

export function audit({ locales = PDF_LOCALES, recipeLimit = Infinity } = {}) {
  const src = fs.readFileSync(PDF_SRC_PATH, 'utf8');
  const families = parseFontRegistrations(src);
  const corpus = [...recipes.slice(0, recipeLimit), ...budgetRecipes.slice(0, recipeLimit)].map(withMeta);
  const menus = menusFor(corpus);
  const result = { families, locales: {} };
  for (const lc of locales) {
    const perFamily = new Map();     // family → Map(cp → Set(sample))
    const familiesSeen = new Map();  // family → count of text nodes
    for (const menu of menus) {
      const plan = buildPlanForMenu(lc, menu);
      for (const { text, fontFamily } of collectTexts(MealPlanDocument(plan))) {
        const fam = fontFamily || '(none)';
        familiesSeen.set(fam, (familiesSeen.get(fam) || 0) + 1);
        if (!perFamily.has(fam)) perFamily.set(fam, new Map());
        const cps = perFamily.get(fam);
        for (const ch of text) {
          const cp = ch.codePointAt(0);
          if (IGNORE(cp)) continue;
          if (!cps.has(cp)) cps.set(cp, new Set());
          const s = cps.get(cp);
          if (s.size < 3) s.add(text.length > 60 ? text.slice(0, 57) + '…' : text);
        }
      }
    }
    const uncovered = [];
    const fallback = [];
    let checked = 0;
    for (const [fam, cps] of perFamily) {
      const files = families[fam];
      const covers = files ? familyCovers(fam, files) : () => false;
      for (const [cp, samples] of cps) {
        checked++;
        if (covers(cp)) continue;
        const rec = { char: String.fromCodePoint(cp), cp: hex(cp), family: fam, samples: [...samples] };
        (helvetica(cp) ? fallback : uncovered).push(rec);
      }
    }
    uncovered.sort((a, b) => a.cp.localeCompare(b.cp));
    fallback.sort((a, b) => a.cp.localeCompare(b.cp));
    result.locales[lc] = {
      bodyFamily: [...familiesSeen.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null,
      familiesUsed: Object.fromEntries(familiesSeen),
      distinctCodePoints: checked,
      fallback,
      uncovered,
    };
  }
  return result;
}

function toMarkdown(r) {
  const lines = [
    '# PDF-005 — Glyph coverage of the bundled PDF fonts (14 locales)',
    '',
    `_Generated by \`node scripts/pdf/glyph-coverage.mjs --write\`. Static check: every character that \`MealPlanDocument\` (api/generate-pdf.js) prints, for plans containing all ${recipes.length} main + ${budgetRecipes.length} budget recipes (names, ingredient lines, shopping list) plus all UI labels, checked against the cmap of the font family each <Text> node really uses. Nothing is rendered; no font or product code is changed._`,
    '',
    '## Font families registered (read from the Font.register calls)',
    '',
    '| Family | Files |', '|---|---|',
    ...Object.entries(r.families).map(([f, files]) => `| ${f} | ${files.join(', ')} |`),
    '',
    '## Per locale',
    '',
    '| Locale | Family assigned to the text nodes (AC5) | Other families set in code | Distinct code points | Drawn in Helvetica fallback | Uncovered (lost) |', '|---|---|---|---|---|---|',
    ...Object.entries(r.locales).map(([lc, x]) => `| ${lc} | ${x.bodyFamily} | ${Object.keys(x.familiesUsed).filter(f => f !== x.bodyFamily).join(', ') || '—'} | ${x.distinctCodePoints} | ${x.fallback.length} | ${x.uncovered.length} |`),
    '',
    'How fallback works (read from @react-pdf/layout and @react-pdf/textkit `pickFontFromFontStack`): every text node uses the font stack [assigned family, Helvetica]. A character missing from the family is drawn with the standard PDF Helvetica (WinAnsi = Latin-1 only), a visible change of typeface. A character missing from both is laid out with `.notdef` and **disappears or prints as a box** — verified on a rendered ja PDF: recipe 133 "cârnați" prints as "cârnai".',
    '',
    '## Characters drawn in the Helvetica fallback (AC5)',
    '',
    '| Locale | Count | Characters |', '|---|---|---|',
    ...Object.entries(r.locales).filter(([, x]) => x.fallback.length).map(([lc, x]) => `| ${lc} | ${x.fallback.length} | ${x.fallback.map(u => u.char === '|' ? '\\|' : u.char).join(' ')} |`),
    '',
    '## Uncovered characters (lost in the PDF — the ratchet in tests/pdf/glyph-coverage-baseline.json)',
    '',
  ];
  let any = false;
  for (const [lc, x] of Object.entries(r.locales)) {
    if (!x.uncovered.length) continue;
    any = true;
    lines.push(`### ${lc} — ${x.uncovered.length} character(s) missing from ${[...new Set(x.uncovered.map(u => u.family))].join(', ')}`, '', '| Char | Code point | Example strings |', '|---|---|---|');
    for (const u of x.uncovered) lines.push(`| ${u.char.replace(/\|/g, '\\|')} | ${u.cp} | ${u.samples.map(s => '`' + s.replace(/`/g, "'").replace(/\|/g, '\\|') + '`').join('<br>')} |`);
    lines.push('');
  }
  if (!any) lines.push('None.', '');
  lines.push('## Limits', '', '- Coverage means "the font has a glyph for the code point". It does not prove correct shaping (Arabic joining, Devanagari conjuncts) — that is PDF-002 / PDF-003, which need rendered output.', '- Strings the client could send that are not derived from the recipe corpora or the label tables (none known today) are outside this check.', '');
  return lines.join('\n');
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const r = audit();
  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(r, null, 2));
  } else {
    for (const [lc, x] of Object.entries(r.locales)) console.log(`${lc.padEnd(3)} ${String(x.bodyFamily).padEnd(20)} cps=${String(x.distinctCodePoints).padStart(5)} uncovered=${x.uncovered.length}${x.uncovered.length ? '  ' + x.uncovered.slice(0, 12).map(u => `${u.char}(${u.cp})`).join(' ') : ''}`);
  }
  if (process.argv.includes('--write')) {
    const out = path.join(ROOT, 'docs', 'autonomous', 'reports', 'PDF-005-glyph-coverage.md');
    fs.writeFileSync(out, toMarkdown(r));
    console.error(`wrote ${path.relative(ROOT, out)}`);
  }
}
