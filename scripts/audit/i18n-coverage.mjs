// I18N-003: 14-language coverage audit (read-only).
//
// Two jobs, shared by tests/i18n/fourteen-languages.test.mjs:
//   1. tables(file)   — every translation table written as an object literal in
//      the source (a `{ ro: …, en: …, … }` map, or a `{ ro: {…}, en: {…} }`
//      language-first table) with its per-language values, so the test can
//      require all 14 codes, non-empty, and not a copy of English.
//   2. bypasses(file) — user-visible natural-language literals that skip the
//      tables: alert()/confirm() with a string literal, textContent/innerText
//      assigned a literal, and API `error`/`message` strings returned to the
//      client that contain a sentence (machine codes such as 'invalid_email'
//      are mapped to text by the client and are not reported).
//
// Usage: node scripts/audit/i18n-coverage.mjs   → prints the bypass report.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as acorn from 'acorn';

export const LANGS = ['ro', 'en', 'es', 'fr', 'de', 'pt', 'ru', 'ar', 'zh', 'ja', 'hi', 'tr', 'it', 'ko'];
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

// Data files (recipe corpora, generated output, debug utilities that the
// planner never loads — see CLAUDE.md "Frontend JS layout"): not UI tables.
const SKIP = /(^|\/)(recipes(-budget|-meta)?|recipe-images|recipe-image-index|plan-meals\.generated|holiday-menus\.generated|content|find-duplicates|ai-recipes|search-index[^/]*)\.js$|\.min\.js$|\/recipe-packs\//;

export function sourceFiles() {
  const out = [];
  const walk = dir => {
    for (const name of readdirSync(path.join(ROOT, dir))) {
      const rel = `${dir}/${name}`;
      const st = statSync(path.join(ROOT, rel));
      if (st.isDirectory()) { if (name !== '_fonts' && name !== 'node_modules') walk(rel); }
      else if (name.endsWith('.js') && !SKIP.test(rel)) out.push(rel);
    }
  };
  walk('public/js'); walk('api');
  return out.sort();
}

function parse(src) {
  const opts = { ecmaVersion: 'latest', locations: true, allowHashBang: true };
  try { return acorn.parse(src, { ...opts, sourceType: 'module' }); }
  catch { return acorn.parse(src, { ...opts, sourceType: 'script' }); }
}

function walkNodes(node, fn, parent = null) {
  if (!node || typeof node.type !== 'string') return;
  fn(node, parent);
  for (const key of Object.keys(node)) {
    if (key === 'loc') continue;
    const v = node[key];
    if (Array.isArray(v)) v.forEach(c => c && typeof c.type === 'string' && walkNodes(c, fn, node));
    else if (v && typeof v.type === 'string') walkNodes(v, fn, node);
  }
}

const keyName = p => p.type === 'Property' && !p.computed
  ? (p.key.type === 'Identifier' ? p.key.name : p.key.type === 'Literal' ? String(p.key.value) : null) : null;

// Static string value of an expression: literal, template without (or with)
// expressions, or '+' concatenation. null when it is not a string.
function strVal(n) {
  if (!n) return null;
  if (n.type === 'Literal' && typeof n.value === 'string') return n.value;
  if (n.type === 'TemplateLiteral') return n.quasis.map(q => q.value.cooked ?? '').join('${}');
  if (n.type === 'BinaryExpression' && n.operator === '+') {
    const a = strVal(n.left), b = strVal(n.right);
    if (a !== null || b !== null) return (a ?? '${}') + (b ?? '${}');
  }
  return null;
}

// Flatten a language entry into [keyPath, string] leaves (objects nest;
// arrays index; functions are code, recorded as a non-empty marker).
function leaves(n, pre = '') {
  if (!n) return [];
  if (n.type === 'ObjectExpression') return n.properties.flatMap(p => { const k = keyName(p); return k === null ? [] : leaves(p.value, pre ? `${pre}.${k}` : k); });
  if (n.type === 'ArrayExpression') return n.elements.flatMap((e, i) => leaves(e, `${pre}[${i}]`));
  if (n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression') return [[pre, '<fn>']];
  const s = strVal(n);
  return s === null ? [] : [[pre, s]];
}

/** Every 14-language table in a file: { file, line, kind, values: {lc: Map(path → string)} }. */
export function tables(file) {
  const src = readFileSync(path.join(ROOT, file), 'utf8');
  const found = [];
  walkNodes(parse(src), node => {
    if (node.type !== 'ObjectExpression') return;
    const props = node.properties.filter(p => p.type === 'Property');
    const langProps = props.filter(p => LANGS.includes(keyName(p)));
    // A translation map has an English entry and at least 3 language codes,
    // and its other keys (if any) are not plain data fields.
    if (!langProps.some(p => keyName(p) === 'en') || langProps.length < 3) return;
    const values = {};
    for (const p of langProps) values[keyName(p)] = new Map(leaves(p.value));
    const kind = langProps.every(p => p.value.type === 'ObjectExpression') ? 'language-first' : 'per-string';
    found.push({ file, line: node.loc.start.line, kind, present: langProps.map(keyName), values });
  });
  return found;
}

// Identical-to-English values that are nevertheless correct in that language:
// the same word with the same meaning, a proper noun, or a dish name kept in
// its original language. Each entry was checked by hand (I18N-003); anything
// else identical to English is reported as untranslated.
export const SAME_AS_EN_OK = new Map([
  ['Cuisines', ['fr']], ['CUISINES', ['fr']],   // fr "cuisines"
  ['Details', ['de']],                          // de "Details"
  ['Dessert', ['fr', 'de']],                    // fr "dessert", de "Dessert"
  ['Vegetarian', ['ro']],                       // ro "vegetarian"
  ['Vegan', ['ro', 'de', 'tr']],                // ro "vegan", de "vegan", tr "vegan"
  ['Butter', ['de']],                           // de "Butter"
  ['Paprika', ['fr', 'it']],                    // fr/it "paprika"
  ['Cumin', ['fr']],                            // fr "cumin"
  ['France', ['fr']], ['Romania', ['it']], ['Japan', ['de']],
  ['China', ['ro', 'es', 'de', 'pt']],
  ['feta', ['ro']], ['pasta', ['it']],
  ['min total', ['ro', 'es', 'fr', 'pt']],      // "min" + ro/es/fr/pt "total"
  // demo recipe card (Italian dish name and ingredients kept as in Italy)
  ['Spaghetti', ['fr', 'de', 'tr', 'it']], ['Guanciale', ['ro', 'es', 'fr', 'de', 'pt', 'tr', 'it']],
  ['Spaghetti\nalla Carbonara', ['fr', 'de', 'tr', 'it']],
]);
// Values with no natural-language content (brand names, numbers + units,
// symbols, placeholders, URLs, code markers) need no translation.
export function needsTranslation(s) {
  if (s === '<fn>') return false;
  const t = String(s).replace(/\$\{\}|\{\{?[A-Za-z_]+\}?\}|<[^>]+>|https?:\/\/\S+/g, ' ')
    .replace(/\b(Meal-?Planner(\.ro)?|Stripe|PDF|Premium|Pro|OK|E-?mail|RON|lei|min|kcal|g|ml)\b/gi, ' ');
  return /\p{L}{3,}/u.test(t);
}

// Lookup maps keyed by language whose values are codes or URL slugs, not
// text a user reads (e.g. Stripe locale codes, per-language URL segments).
export function isCodeMap(tbl) {
  const vals = Object.values(tbl.values).flatMap(m => [...m.values()]);
  return vals.length > 0 && vals.every(v => /^[a-z0-9-]{2,24}$/.test(v) && !/\s/.test(v));
}

/** Problems of one table: missing/empty languages and copies of English. */
export function tableProblems(tbl) {
  const out = [];
  const en = tbl.values.en || new Map();
  const codeMap = isCodeMap(tbl);
  for (const lc of LANGS) {
    const m = tbl.values[lc];
    if (!m) { if (!codeMap) out.push({ lc, key: '*', why: 'language missing' }); continue; }
    for (const [k, v] of en) {
      if (String(v).trim() === '') continue; // intentionally empty in English too
      const val = m.get(k);
      if (val === undefined || String(val).trim() === '') { out.push({ lc, key: k || '(value)', why: 'missing or empty' }); continue; }
      if (codeMap || lc === 'en' || val !== v || !needsTranslation(v)) continue;
      if ((SAME_AS_EN_OK.get(v) || []).includes(lc)) continue;
      out.push({ lc, key: k || '(value)', why: `identical to English "${String(v).slice(0, 40)}"` });
    }
  }
  return out;
}

const SENTENCE = /\p{L}{2,}[^\n]*\s\p{L}{2,}/u; // ≥ 2 words
// Every static string an expression can evaluate to: the value itself, or the
// string operands of a ||/??/&& fallback or a ?: choice (e.g.
// alert(e.message || 'fallback text') shows the fallback when there is no message).
function strCandidates(n) {
  if (!n) return [];
  if (n.type === 'LogicalExpression') return [...strCandidates(n.left), ...strCandidates(n.right)];
  if (n.type === 'ConditionalExpression') return [...strCandidates(n.consequent), ...strCandidates(n.alternate)];
  const s = strVal(n);
  return s === null ? [] : [s];
}
const isSentence = s => SENTENCE.test(s.replace(/\$\{\}/g, ' '));
/** User-visible literals that bypass the tables. */
export function bypasses(file) {
  const src = readFileSync(path.join(ROOT, file), 'utf8');
  const out = [];
  const isApi = file.startsWith('api/');
  const add = (node, kind, n) => { for (const s of strCandidates(n)) if (isSentence(s)) out.push({ file, line: node.loc.start.line, kind, text: s }); };
  walkNodes(parse(src), node => {
    if (node.type === 'CallExpression') {
      const c = node.callee;
      const name = c.type === 'Identifier' ? c.name : c.type === 'MemberExpression' && !c.computed ? c.property.name : null;
      if ((name === 'alert' || name === 'confirm') && node.arguments[0]) add(node, `${name}()`, node.arguments[0]);
      // API plain-text bodies: res.send('…') / res.end('…')
      if (isApi && (name === 'send' || name === 'end') && c.type === 'MemberExpression' && node.arguments[0]) add(node, `API ${name}()`, node.arguments[0]);
    }
    // Thrown errors: their message can reach the user (an alert of e.message,
    // or a server response built from it).
    if (node.type === 'ThrowStatement' && node.argument && ['NewExpression', 'CallExpression'].includes(node.argument.type)
      && node.argument.callee.type === 'Identifier' && /Error$/.test(node.argument.callee.name) && node.argument.arguments[0]) {
      add(node, 'throw', node.argument.arguments[0]);
    }
    if (node.type === 'AssignmentExpression' && node.left.type === 'MemberExpression' && !node.left.computed
      && ['textContent', 'innerText'].includes(node.left.property.name)) add(node, node.left.property.name, node.right);
    if (isApi && node.type === 'Property' && ['error', 'message'].includes(keyName(node))) add(node, `API ${keyName(node)}`, node.value);
  });
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  let n = 0;
  for (const f of sourceFiles()) for (const b of bypasses(f)) { n++; console.log(`${b.file}:${b.line}\t${b.kind}\t${JSON.stringify(b.text.slice(0, 100))}`); }
  console.log(`\n${n} user-visible literal(s) outside the translation tables`);
}
