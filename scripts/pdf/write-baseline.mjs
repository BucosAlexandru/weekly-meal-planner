#!/usr/bin/env node
// PDF-005 AC6 (from PDF-001 AC3): record the PDF-001 harness baseline.
//
//   node scripts/pdf/write-baseline.mjs     → docs/autonomous/reports/PDF-001-baseline.md
//
// Runs the existing harness (render-all.mjs → the real pdfLanguageGuard +
// renderPlanPdf path) for all 14 locales into a temp folder, then reads the
// font resources of each PDF directly from the file: every /BaseFont name,
// "embedded" = subset-tagged (ABCDEF+Name, written by @react-pdf for TTFs),
// otherwise a standard-14 font (Helvetica) that the viewer substitutes.
// This works without poppler; when poppler is present the harness's own
// inspection mode is reported too. Arabic is "blocked-by-guard" (expected).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderAll } from './render-all.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function pdfFonts(buf) {
  const s = buf.toString('latin1');
  const names = [...new Set([...s.matchAll(/\/BaseFont\s*\/([A-Za-z0-9+\-_,.]+)/g)].map(m => m[1]))];
  return names.map(n => ({ name: n.replace(/^[A-Z]{6}\+/, ''), embedded: /^[A-Z]{6}\+/.test(n) }))
    .filter((f, i, a) => a.findIndex(g => g.name === f.name && g.embedded === f.embedded) === i)
    .sort((a, b) => a.name.localeCompare(b.name));
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'pdf-baseline-'));
  const results = await renderAll({ outDir: out });
  const rows = results.map(r => {
    const fonts = r.file ? pdfFonts(fs.readFileSync(r.file)) : [];
    const emb = fonts.filter(f => f.embedded).map(f => f.name).join(', ') || '—';
    const std = fonts.filter(f => !f.embedded).map(f => f.name).join(', ') || '—';
    const status = r.status === 'blocked-by-guard' ? `blocked-by-guard (${r.guard?.status} ${r.guard?.error || ''})`.trim() : r.status;
    return `| ${r.lang} | ${status} | ${r.ms || '—'} | ${r.pages || '—'} | ${r.bytes || '—'} | ${emb} | ${std} | ${r.mode || '—'} | ${r.error || ''} |`;
  });
  const md = [
    '# PDF-001 baseline — offline harness, 14 locales',
    '',
    `_Generated ${new Date().toISOString().slice(0, 10)} by \`node scripts/pdf/write-baseline.mjs\` (PDF-005 AC6). Fixture: 7-day plan of \`scripts/pdf/fixture-plan.mjs\`, rendered through \`pdfLanguageGuard\` → \`renderPlanPdf\` (the handler's path, full premium view), all locales in one process like a warm serverless instance. Times are wall-clock on the factory laptop (Windows, Node ${process.versions.node}) and only comparable between runs on the same machine._`,
    '',
    '| Locale | Status | Render ms | Pages | Bytes | Embedded fonts | Standard-14 (not embedded) | Inspection | Error |',
    '|---|---|---|---|---|---|---|---|---|',
    ...rows,
    '',
    '- **Arabic** is refused by the production guard (`PDF_BLOCKED_LANGS`, HTTP 422) and is not rendered — expected, not a failure (PDF-002).',
    '- **Standard-14 fonts** (Helvetica) appear where the locale font lacks a glyph and @react-pdf falls back (see `docs/autonomous/reports/PDF-005-glyph-coverage.md`); the viewer substitutes them, so their look varies by viewer.',
    '- Inspection `builtin` = no poppler on this machine (structure + page count only; text checks skipped). With poppler the harness also checks the title and every recipe name in the extracted text.',
    '',
  ].join('\n');
  const file = path.join(ROOT, 'docs', 'autonomous', 'reports', 'PDF-001-baseline.md');
  fs.writeFileSync(file, md);
  console.log(md);
  console.error(`wrote ${path.relative(ROOT, file)}`);
  fs.rmSync(out, { recursive: true, force: true });
}
