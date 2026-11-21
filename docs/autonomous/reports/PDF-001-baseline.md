# PDF-001 baseline — offline harness, 14 locales

_Generated 2026-11-21 by `node scripts/pdf/write-baseline.mjs` (PDF-005 AC6). Fixture: 7-day plan of `scripts/pdf/fixture-plan.mjs`, rendered through `pdfLanguageGuard` → `renderPlanPdf` (the handler's path, full premium view), all locales in one process like a warm serverless instance. Times are wall-clock on the factory laptop (Windows, Node 26.13.1) and only comparable between runs on the same machine._

| Locale | Status | Render ms | Pages | Bytes | Embedded fonts | Standard-14 (not embedded) | Inspection | Error |
|---|---|---|---|---|---|---|---|---|
| ro | ok | 913 | 4 | 69920 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| en | ok | 764 | 4 | 67893 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| es | ok | 844 | 4 | 69864 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| fr | ok | 716 | 4 | 70839 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| de | ok | 680 | 4 | 70445 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| pt | ok | 847 | 4 | 71018 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| ru | ok | 825 | 4 | 76193 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| ar | blocked-by-guard (422 pdf_unavailable_for_language) | — | — | — | — | — | — |  |
| zh | ok | 729 | 4 | 115508 | NotoSansSC-Thin | — | builtin |  |
| ja | ok | 963 | 4 | 98224 | NotoSansJP-Thin | — | builtin |  |
| hi | ok | 1191 | 4 | 71385 | NotoSansDevanagari-Bold, NotoSansDevanagari-Regular | Helvetica, Helvetica-Bold | builtin |  |
| tr | ok | 729 | 4 | 70036 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| it | ok | 868 | 4 | 70332 | Roboto-Bold, Roboto-Italic, Roboto-Regular | — | builtin |  |
| ko | ok | 896 | 4 | 68349 | NotoSansKR-Thin | — | builtin |  |

- **Arabic** is refused by the production guard (`PDF_BLOCKED_LANGS`, HTTP 422) and is not rendered — expected, not a failure (PDF-002).
- **Standard-14 fonts** (Helvetica) appear where the locale font lacks a glyph and @react-pdf falls back (see `docs/autonomous/reports/PDF-005-glyph-coverage.md`); the viewer substitutes them, so their look varies by viewer.
- Inspection `builtin` = no poppler on this machine (structure + page count only; text checks skipped). With poppler the harness also checks the title and every recipe name in the extracted text.
