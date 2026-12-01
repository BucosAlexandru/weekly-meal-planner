#!/usr/bin/env bash
# PDF-002 Linux verification (staged, 2026-11-26). Run from the repo root on a
# Linux machine that ALREADY has Node >= 20, a Chromium-family browser and
# poppler-utils. The script installs nothing and writes only outside the repo.
#   bash docs/autonomous/reports/staged/PDF-002-linux/run-linux-check.sh [/tmp/pdf002-linux]
set -euo pipefail
OUT="${1:-/tmp/pdf002-linux}"
for c in node pdftotext pdffonts pdfinfo; do command -v "$c" >/dev/null || { echo "missing: $c (apt-get install poppler-utils / nodejs)"; exit 2; }; done
if [ -z "${CHROME_PATH:-}" ]; then
  for b in /usr/bin/google-chrome /usr/bin/chromium /usr/bin/chromium-browser /usr/bin/microsoft-edge; do [ -x "$b" ] && export CHROME_PATH="$b" && break; done
fi
[ -n "${CHROME_PATH:-}" ] || { echo "no Chromium-family browser (set CHROME_PATH)"; exit 2; }
echo "browser: $CHROME_PATH ($("$CHROME_PATH" --version 2>/dev/null || echo '?'))"
[ -d node_modules ] || { echo "run 'npm ci' first"; exit 2; }
echo "== 1. PDF tests (all locales + Arabic browser route)"
node --test tests/pdf/
echo "== 2. report vs Windows baseline"
node docs/autonomous/reports/staged/PDF-002-linux/render-ar-report.mjs "$OUT"
node -e '
const a=require(process.argv[1]), b=require(process.argv[2]);
const e=b.extraction, w=a.extraction; const fails=[];
if (!b.embeddedFonts.length || !b.embeddedFonts.every(f=>/DejaVu/.test(f))) fails.push("non-DejaVu font embedded: "+b.embeddedFonts);
if (e.wordsFound < w.wordsFound) fails.push(`words ${e.wordsFound}/${e.wordsTotal} < Windows ${w.wordsFound}`);
if (e.recipeNamesFound !== e.recipeNamesTotal) fails.push("recipe names "+e.recipeNamesFound+"/"+e.recipeNamesTotal);
if (!e.titleLogicalOrder || e.presentationForms || e.replacementChars) fails.push("text layer not logical");
if (!b.layout || b.layout.dir!=="rtl" || (b.layout.overlaps?.length ?? b.layout.overlaps)) fails.push("layout");
console.log(fails.length ? "LINUX CHECK FAIL:\n - "+fails.join("\n - ") : "LINUX CHECK PASS (matches or beats the Windows baseline)");
process.exit(fails.length?1:0);
' "$PWD/docs/autonomous/reports/staged/PDF-002-linux/baseline-windows.json" "$OUT/report.json"
echo "Inspect the page PNGs in $OUT (page-*.png): letters joined, RTL, checkboxes, no overlaps."
