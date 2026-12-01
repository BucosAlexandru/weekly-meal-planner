# PDF-002: Linux verification kit and Unicode extraction defects (2026-11-26)

Nothing was installed or published. The production guard (422 for `ar`) stays.

## 1. Linux: NOT verified (outstanding)

- This machine has no Linux: WSL is not installed (`wsl -l` → "not installed") and there is no Docker. I installed nothing.
- **Linux stays mandatory before publishing.**

**Kit prepared in `reports/staged/PDF-002-linux/`:**

| file | what it does |
|---|---|
| `run-linux-check.sh` | Runs on a Linux machine that already has Node ≥ 20, Chromium/Chrome and `poppler-utils`; installs nothing. Runs `node --test tests/pdf/`, renders the ar fixture, compares with the Windows baseline, exit 0/1. |
| `render-ar-report.mjs` | Report outside the repo: embedded fonts (`pdffonts`), pages, extracted words + the codepoints of the missing ones, the 14 recipe names, logical order, presentation forms / U+FFFD, RTL layout, page PNGs. |
| `baseline-windows.json` | Windows reference (Edge 158): **461/466 words, 14/14 names, 0 presentation forms, 0 U+FFFD, rtl, 0 overlaps**. |
| `linux-pdf-check.yml` | Optional GitHub Actions workflow, manual trigger only (`workflow_dispatch`), ubuntu-24.04 with Chrome preinstalled. No secrets or deploy. It is **not added**: running it needs a push, so it is your action. |

**Pass criteria on Linux:**
- only DejaVu embedded;
- words ≥ 461;
- 14/14 names;
- logical text layer;
- RTL with no overlaps.

**Kit checks done here:** the comparison logic was dry-run on a correct report (PASS) and on a wrong one (FAIL: non-DejaVu font, 400 words). `bash -n` is OK.

**Three ways to run it, each needing your decision:**
- (a) **A Linux machine or VPS you already have:** `npm ci`, then `bash docs/autonomous/reports/staged/PDF-002-linux/run-linux-check.sh`. Lowest risk.
- (b) **GitHub Actions:** copy the yml into `.github/workflows/`, push, then run it manually.
- (c) **WSL on this PC:** `wsl --install` is a system install and needs your explicit approval.

**Production remains a separate decision:**
- Vercel serverless has no Chromium. Options:
  - `@sparticuz/chromium` + `puppeteer-core`: new dependency, about 60 MB, within the 250 MB limit; this is still a Linux run, so the check above applies;
  - an external render service (new vendor).
- `vercel.json` must include `scripts/pdf/fonts/**`.
- Page numbers and branding are still missing.

## 2. Unicode extraction defects (reported separately; diacritics kept, as you asked)

The page renders correctly in every case below (images inspected). The problems affect only **copying, search and extraction** from the PDF. Measured on Windows with the kit (`baseline-windows.json`), consistent with the PDF-002 evidence.

| # | defect | extent | cause | status |
|---|---|---|---|---|
| U1 | **Harakat (shadda, tanween, damma) come out in a different order** when copied. E.g. "مقشّرة" (…634 **651** 631…) → "مقّش رة" (…**651** 634, space, 631…) | **0/33** words with harakat extract in source order, with every font, including the Tahoma reference | Chromium writes the marks as separate glyphs in visual order, without `/ActualText`; the extractors re-attach them by position | Chromium limit; not fixable from CSS. Diacritics **kept** |
| U2 | **Space inserted inside the word** next to the shadda | 2 words of 466 (مقشرة, المقشرة) | same as U1 | same |
| U3 | **MuPDF writes لا as "ال"** (ligature) | MuPDF only: 420/466 words, 11/14 searchable names. pdftotext: 461/466 | MuPDF ligature decomposition limit | an extractor limit, not a PDF defect |
| U4 | 3 "missing" words that are **not printed** in this document (إجمالا, أخرى, صفحة: unused labels) | 3 of 466 | denominator artefact | not a defect |

**Effect for the user:**
- recipe names (14/14) and everything without harakat copy and search correctly;
- a search for a word with shadda may fail if it is typed with the shadda;
- harakat-insensitive search works.

**Available option, measured earlier, NOT applied:** printing without the optional harakat gives 464/466 (100% of printed words). You asked to keep the diacritics, so the defect stays documented.
