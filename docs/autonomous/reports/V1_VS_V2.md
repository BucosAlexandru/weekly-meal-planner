# V1 (producție) vs V2 (local) — raport viu

_Actualizat: 2026-11-22 (Cypress local re-rulat după PS-001/PDF-003/PDF-004: 56/56)._ _Prima versiune: 2026-11-21. V1 = https://meal-planner.ro (teste read-only). V2 = branch-ul `factory/v3`, servit local de `scripts/dev/static-server.mjs`. Aceeași suită Cypress rulează pe ambele (`npm run cy:prod` / `npm run cy:local`). Rezultate brute: `cypress/results/<target>/summary.json` (ignorat de git)._

## Reguli de siguranță ale testelor pe producție
- Doar `GET` / navigare. Orice `/api/*` (check-access, event, generate-pdf, checkout…) e **răspuns de un stub `cy.intercept`** și nu ajunge la server. Beacon-ul de analytics e dezactivat, iar Stripe și Supabase sunt blocate.
- Volum: o rulare înseamnă ~45 de încărcări de pagină, secvențial (fără paralelism). Nu se creează conturi, abonamente sau date.

## Totaluri

| Rulare | Teste | PASS | FAIL |
|---|---|---|---|
| Cypress V1 producție (2026-11-21) | 56 | 55 | 1 |
| Cypress V2 local (2026-11-21) | 56 | 56 | 0 |
| `npm test` V2 (17 fișiere node:test + 7 suite) | — | toate verzi | 0 |
| `tests/meal-category` + `tests/pdf` V2 | 40 | 39 (+1 TODO ar) | 0 |

## Pe funcționalități

| Funcționalitate | Producție V1 | Local V2 | Teste | Status |
|---|---|---|---|---|
| 14 homepage-uri: limbă, `dir=rtl` la ar, selector de 14 limbi, planner afișat, fără erori JS/resurse lipsă | Verificat | Verificat | 01-homepages ×14 PASS/PASS | Păstrat |
| Redirect `/` → `/en/`; schimbarea limbii; mobil 375px fără scroll orizontal | Verificat | Verificat | 01 ×3 PASS/PASS | Păstrat |
| Meniu aleator: toate sloturile completate cu rețete reale, fără deserturi (PL-001), en/ro/ar/hi | Verificat | Verificat | 02 ×4 PASS/PASS | Păstrat |
| Listă de cumpărături generată din meniu (en/ro/ar/hi) | Verificat | Verificat | 02 ×4 PASS/PASS | Păstrat |
| „Generează PDF”: cererea pleacă cu limba corectă (stub, fără randare pe server) | Verificat (doar cererea) | Verificat (doar cererea) | 02 ×4 PASS/PASS | Păstrat |
| Randarea PDF propriu-zisă, 14 limbi | **Neverificabil pe producție** (premium + server) | Verificat offline | `tests/pdf` 22 PASS + 1 TODO (ar) | V2: harness offline |
| PDF în arabă | Blocat intenționat (422 + buton dezactivat) | Același blocaj | TODO PDF-002 | Deschis (PDF-002) |
| Pagini de rețetă ×14: h1, ingrediente, JSON-LD `Recipe`, canonical, ≥14 hreflang | Verificat | Verificat | 03 ×14 PASS/PASS | Păstrat |
| Explorer rețete: căutare, „fără rezultate”, filtru bucătărie | Verificat | Verificat | 04 ×3 PASS/PASS | Păstrat |
| Planuri săptămânale (en/ar/hi), link „Deschide în aplicație” | Verificat | Verificat | 05 ×4 PASS/PASS | Păstrat |
| Sitemap (>10k URL), robots.txt, 404, redirect permanent pentru slug vechi (cu/fără `/`) | Verificat | Verificat | 05 ×4 PASS/PASS | Păstrat |
| **Etichete vegetarian/vegan corecte** (611 Mahshi, 506 Gudeg nu sunt vegetariene) | **DEFECT**: ambele etichetate vegetarian | Corectat (SF-003) | 06 **FAIL**/PASS | **Nou în V2: de revizuit** |
| Planul SEO vegetarian conține doar rețete etichetate | Consistent cu etichetele (greșite) din V1 | Verificat, regulă strictă fără completare din afara dietei | 06 PASS/PASS | Modificat în V2 |
| Filtrul „vegetarian” din planner: fără relaxare tăcută, sloturi goale în loc de carne | Vechiul filtru regex (47 de scăpări, conform SF-001) | Etichete revizuite + AND strict | `tests/planner/vegetarian-filter` PASS (V2) | Nou în V2 |
| CI: verificare sintaxă pentru toate fișierele API | 2 fișiere lipsă din listă | Listă completă + test | `tests/ci` PASS (V2) | Nou în V2 (QA-001) |
| Ghidaj pentru cele 14 limbi în corpusul de rețete | — | Test ratchet | `tests/content` PASS (V2) | Nou în V2 (I18N-001) |
| Audit nutriție / taxonomie / căutare | — | Audit + suite reparate | `tests/audit`, search suites PASS | Nou în V2 (FD-001/002, QA-002) |
| Acoperirea glifelor în PDF, 14 limbi (PDF-005) | 37 de caractere pierdute: ar 7, zh 11, ja 2, hi 11, tr 1, ko 2 (ex. ja „cârnați” → „cârnai”) | Audit + ratchet (defectele de date nu sunt corectate încă) | `tests/pdf/glyph-coverage` 5/5 PASS | Nou în V2: măsurat, de corectat |
| Listă de cumpărături zh/hi fără unități lipite / instrucțiuni de servire; „1.5 litres” sumat corect (PS-001) | Defect: „升鱼汤 · 2”, „परोसने के लिए …” | „鱼汤 · 1.5 L”, „हरी पत्तागोभी …” | `tests/shopping/zh-hi-labels` 6/6 (FAIL pe motorul vechi) | Nou în V2 |
| Contract evenimente analytics (AN-001) | 13 evenimente, ambele whitelist-uri | Același + test de contract | `tests/analytics` 8/8 | Protejat în V2 |
| CI rulează toate testele (QA-003) | Doar 2 suite explicite | `npm test` complet după instalare | `tests/ci` PASS, Node 20 verificat | Nou în V2 |
| Proveniența timp/cost (TC-001) | 453/701 valori implicite; 27 rețete „rapide” pierdute | Audit + opțiuni (neaplicate) | `tests/audit/meta-audit` 6/6 | Raport pentru decizie |
| Vocabular diete întărit (SF-005) | — | ja だし, tr et bulyon, ro supă de oase, en dripping; 161/561/563 fixate | `tests/audit` + `tests/planner` PASS | Nou în V2 |
| PDF hindi: valoarea din caseta de sus (PDF-003) | Defect: „~€-” / „61” rupt pe două rânduri | „~€61” întreg; scriere devanagari verificată vizual pe 14 cuvinte | `tests/pdf/hindi` 6/6 | Corectat în V2 |
| Regresie PDF 14 limbi (PDF-004) | — | Suită cu snapshot-uri + ratchet; rulată automat de gate | `tests/pdf/regression` 17/17 | Nou în V2 |
| Conturi, Premium, Stripe, GDPR, alergeni, gospodării | Premium = token pe email; restul inexistent | Neimplementat (BLOCKED de decizii SB-xx) | — | Necesită decizii |

## Ce nu s-a putut verifica pe producție (intenționat)
- Plata, Checkout-ul, portalul de abonament, verificarea accesului premium cu un email real și randarea PDF pe server. Toate ar crea trafic sau date reale, așa că nu le-am testat.
- Imaginile externe (Wikipedia/Spoonacular) pot da 404, iar pagina revine la emoji prin design. Le-am exclus din aserțiunea „resurse lipsă”.

## Defecte găsite
| # | Unde | Defect | Stare |
|---|---|---|---|
| D1 | Producție V1 | 611 Mahshi și 506 Gudeg etichetate vegetarian (carne / supă de carne) | Corectat în V2 (SF-003), neintegrat |
| D2 | Mediu Windows | Fișierul gunoi `.gitignorees\` bloca git (worktree/archive) | Corectat local (`31f5bb2`), neintegrat |
| D4 | Producție V1 (PDF) | 37 de caractere tipărite dispar (ș/ț românești în textele ja/ko/zh/hi, coreeană într-un ingredient zh, bengaleză în datele hi, ebraică/vietnameză în ar, U+0307 în tr) | Măsurat + ratchet (PDF-005); corectura = date sau fonturi, task nou |
| D5 | Producție V1 (PDF) | zh/ja/ko includ fonturile variabile ca instanța „Thin” | De verificat în PDF-003 |
| D6 | Producție V1 (listă) | Unități lipite în nume zh/hi, „1.5 litres” → „2” fără unitate în toate limbile | Corectat în V2 (PS-001), 68 pagini regenerate |
| D7 | Producție V1 (PDF hi) | „~€-” / „61” rupt în caseta de sus | Corectat în V2 (PDF-003) |
| D8 | Unealta fabricii | Reparație după review PASS imposibilă fără FAIL fals; checkpoint-urile blocau închiderea; redenumirile ascundeau fișiere | Corectat (resubmit + toleranță checkpoint + --no-renames), revizuit de 2 ori |
| D3 | Mediu Windows | CLI-ul Cypress 13 nu poate dezarhiva binarul pe Node 26 | Ocolit: arhiva oficială dezarhivată cu `tar` |
