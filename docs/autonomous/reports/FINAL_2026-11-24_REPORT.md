# Raport final: sprintul V2, 2026-11-23 → 24

_NO-COMMIT, NO-PUSH, NO-MERGE, NO-DEPLOY. Producția nu a fost atinsă. N-am folosit chei reale. Raportul precedent, `OVERNIGHT_2026-11-23_REPORT.md`, e înlocuit de acesta._

## 1. Starea și reconcilierea numerelor

| | Început sprint (backlog comis) | Acum |
|---|---|---|
| Task-uri | **51** | **57** |
| DONE | 33 | **36** |
| READY | — | 3 (PL-008, SF-007, PL-009); toate cer grant-ul tău |
| BLOCKED | — | 18 |

**Reconcilierea 51 → 57:**
- În backlog-ul comis (`HEAD:IMPLEMENTATION_BACKLOG.md`) sunt 52 de titluri `###`. Unul e exemplul de format `### FD-001 — Title` (linia 10), deci rămân **51 de task-uri reale**.
- Exact **6** task-uri au fost adăugate:

| task | creat | de ce |
|---|---|---|
| SF-006 | 2026-11-22 | decizia ta despre vegan (DONE) |
| PL-006 | 2026-11-23 | sprint: Mercimek / identitate + eticheta vegan în planner (DONE) |
| PL-008 | 2026-11-23 | zilele în arabă; separat din PL-006 pentru că cere grant |
| SF-007 | 2026-11-23 | eticheta vegan pe paginile statice și în căutare (cere grant) |
| QA-005 | 2026-11-23 | extinderea Cypress (DONE) |
| PL-009 | 2026-11-24 | defect rezidual găsit în QA-005 (cere grant) |

- Raportul precedent spunea 56. PL-009 e cel de-al 57-lea, adăugat azi.

## 2. Task-uri închise în sprint (cu gate și review independent)

| task | rezultat | review-uri |
|---|---|---|
| **PDF-002**: PDF arab prin browser (DejaVu Sans) | DONE | PASS (inspecție de imagini, mutație cu Noto) |
| **PL-006**: identitatea rețetelor salvate + fără eticheta vegan neverificată în planner | DONE | R1 FAIL (identitatea la salvare) → R2 PASS → deblocat de tine → R3 PASS (cele 5 observații minore reparate) |
| **QA-005**: Cypress pe fluxurile principale | DONE | R1 PASS (2 observații minore) → R2 FAIL (test instabil) → R3 PASS |

Tot în sprint, fără să fie task-uri: runda 7 din factory (carry-forward limitat la scope, review PASS), documentele SEC-001 și verificarea izolării datelor experimentale.

## 3. Ce funcționează acum (verificat)

- **Mercimek Çorbası rămâne Mercimek Çorbası.**
  - Fiecare slot din planner ține minte rețeta care l-a completat (`data-recipe-id`), pe toate căile: generator, reroll, picker, undo, restore, coș, deep link-uri, modul „o zi”.
  - Salvarea scrie `recipeId`.
  - Cele 15 perechi cu nume identic în aceeași limbă rămân stabile.
  - Simularea reviewer-ului, 736 de rețete × 14 limbi: **0 erori de identitate**.
- **Eticheta vegan neverificată** nu mai apare în planner. Tag-ul contează în continuare pentru filtrul vegetarian.
- **PDF în arabă** (motorul browserului, local):
  - litere corecte, RTL, fără suprapuneri, căsuțe de bifare;
  - extragere 461/466 de cuvinte;
  - garda 422 rămâne în producție.

## 4. Teste Cypress executate efectiv (V2 local, toate API-urile simulate)

**Suita completă: 82/82**, stabilă în 3 rulări consecutive ale mele și 4 ale reviewer-ului. Rezumatul e în `evidence/QA-005-cypress-summary.json`.

| spec | teste | ce verifică (efectul, nu doar pagina) |
|---|---|---|
| 01–06 (existente) | 56 | homepage-uri în 14 limbi, planner, rețete, explorer, planuri SEO, siguranța dietelor |
| 07 identitate | 4 | slotul vechi „Mercimek Çorbası” se restaurează ca 329; recipeId are prioritate; re-salvarea scrie 329; fără cip Vegan |
| 07b identitate dus-întors | 6 | tr 329/95 și ar 179/44 rămân stabile; budget_007 neîncărcat își păstrează id-ul; sloturile generate au identitate |
| 07c cazuri-limită | 3 | modul „o zi”; ștergere + undo cu identitate în așteptare; geamănul care diferă doar prin majuscule |
| 08 fluxuri | 9 | vezi detaliul de mai jos |
| 09 explorer | 4 | căutare după ingredient (năut); filtrul ≤30 min; desert; Italia, apoi Italia + desert. Fiecare rezultat e verificat față de indexul de căutare |

**Spec-ul 08 verifică:**
- cu filtrul vegetarian activ, generatorul alege numai rețete vegetariene;
- căutarea „lentil” duce la pagina Lentil Soup, cu ingrediente pe bază de linte;
- lista de cumpărături pentru Gazpacho conține castravete și roșie;
- trecerea pe arabă dă pagina în RTL și planul urmează limba;
- PDF-ul gratuit primește cele 2 zile cu exact mesele planificate și ingredientele lor; în arabă, exportul e dezactivat;
- Premium simulat dă 7 zile; un email inactiv rămâne pe varianta gratuită;
- checkout-ul trimite priceId-ul permis, URL-uri de pe același domeniu și limba paginii.

**Testele de mutație nu sunt vacue:** QA-005 R2 a prins 8/8, iar R3 a prins 9/9 pe verificările din explorer.

**Ce nu acoperă Cypress și de ce:**
- Webhook-ul Stripe e cod de server. E acoperit de `tests/security` (19/19): semnătură lipsă, falsă, modificată sau expirată → 400.
- Conturile (Account V2) nu există încă: AC-003 e blocat pe SB-03/SB-12.

**Alte teste:**
- `tests/planner` 43/43;
- `tests/pdf` 64/64 plus un todo (zilele ar, mutat în PL-008);
- `tests/security` 19/19;
- smoke-analytics 116/116;
- `npm test` verde;
- gate full PASS pentru PDF-002 și PL-006, gate quick PASS pentru QA-005.

## 5. Defecte rămase

| sev. | unde | defect | task |
|---|---|---|---|
| mediu | app.js | Payload-ul PDF și lista de cumpărături găsesc rețeta după nume, deci la cele 15 perechi gemene pot lua ingredientele geamănului | **PL-009** (cere grant) |
| minor | app.js | În picker, alegerea geamănului cu nume identic nu are efect: o gardă mai veche ignoră textul identic | follow-up |
| minor | PDF ar | Ordinea diacriticelor la copiere; MuPDF scrie لا ca ال | decizie de conținut |
| restant | PDF ar | **Linux neverificat**; Chromium pe server; numerotarea paginilor și branding-ul; `vercel.json` trebuie să includă `scripts/pdf/fonts` | înainte de publicare |
| minor | Cypress | Testul Premium inactiv verifică o valoare egală cu cea inițială; o verificare de absență se face o singură dată | follow-up |
| date | PDF ar | Cantitățile „6 large” / „1 small” nu sunt traduse | follow-up |
| — | zilele în arabă | Fix-ul e verificat (o linie) | **PL-008** (cere grant) |
| — | eticheta vegan statică | Pe 37 de rețete × 14 pagini | **SF-007** (cere grant) |

## 6. Deciziile tale obligatorii

**Grant-uri pregătite, NEaplicate.** Rulează-le din `C:\meal-planner\weekly-meal-planner-factory` când `status` arată `lock: free`:

```powershell
node scripts/factory/factory.mjs grant PL-008 --paths "public/js/app.js,tests/pdf/snapshots/ar.txt" --note "Owner <data>: zilele ar"
```
```powershell
node scripts/factory/factory.mjs grant SF-007 --paths "scripts/generate-content.mjs,public/**/*.html,public/sitemap.xml,scripts/sitemap-lastmod.json,public/data/**" --note "Owner <data>: vegan pe paginile statice"
```
```powershell
node scripts/factory/factory.mjs grant PL-009 --paths "public/js/app.js,cypress/e2e/**" --note "Owner <data>: identitatea în PDF și lista de cumpărături"
```

**Restul deciziilor:**
1. **SEC-001:**
   - (a) cele 3 evenimente `customer.subscription.*` în Stripe Dashboard (pașii sunt în `reports/SEC-001-owner-actions.md`);
   - (b) accepți rate limiting-ul per instanță (recomandat acum) sau alegi Supabase sau Upstash ca task separat.
2. **PDF ar în producție:** Chromium pe server, verificarea pe Linux, numerotarea paginilor și branding-ul, apoi decizia de a ridica garda. Harakat: le păstrezi (copierea nu e exactă) sau le elimini (100% extragere).
3. **Repo public:** îl faci privat sau ții datele experimentale în afara commit-urilor.

## 7. Checkpoint-uri și Git

- **Checkpoint-uri per task** în `.git/factory/checkpoints/`: PDF-002 cp#11, PL-006 cp#16, QA-005 cp#12, SEC-001 (blocked).
- **Patch complet:** `C:\meal-planner\factory-checkpoints\20261124T205331Z-final-20261124\`.
- **Git:**
  - `factory/v3` = `31dde5c`, neschimbat; zero commit-uri făcute de mine; stash gol.
  - `origin/main` a avansat la `91c218e` printr-un commit github-actions[bot] („Weekly menu rotation”), adus de un fetch, nu de mine. De aici numărătoarea de 1733.

## 8. Actualizare 2026-11-25: după grant-urile aprobate („Yes, apply all 3”)

Am aplicat exact grant-urile pregătite: PL-008, SF-007 și PL-009.

| task | rezultat |
|---|---|
| **PL-008**: zilele în arabă | **DONE**, review PASS. `DAY_ABBREV.ar` conține cele 7 nume complete. Snapshot-ul ar s-a schimbat doar la titlurile de zi (14 linii); celelalte 13 limbi au rămas identice. `tests/pdf` 66/66, fără niciun todo. PDF-ul arab arată numele complete în tabel. |
| **PL-009**: identitatea în payload-ul PDF și în lista de cumpărături | **DONE**, review PASS. Toate căutările din PDF (mese, cost, grupele de cumpărături) și din lista de cumpărături trec prin identitatea slotului. 10234 de nume neambigue se rezolvă la fel ca înainte, iar cele 70 de intrări gemene ajung la propria rețetă. Cypress **85/85**: noul spec 10 verifică tr 95/329 în PDF și în listă. Mutația cu căutarea veche e prinsă. |
| **SF-007**: eticheta vegan statică | **BLOCAT**, cu lucrul păstrat. Partea de pagini e gata: **0** etichete vegan în JSON-LD și în tile-uri, pe 10767 pagini și 14 limbi; eticheta vegetarian rămâne. Rămâne indexul de căutare (518 tag-uri vegan, afișate ca chip-uri în explorer). Scriptul care îl generează, `scripts/build-full-index.mjs`, e în afara scope-ului. **Decizie: adaugi acest fișier în scope?** Modificarea are o linie și nu cere grant. |

**Stare: 38 DONE, 19 BLOCKED, 0 READY** (57 de task-uri).

**Defecte minore noi:**
- PL-008: o excludere rămasă în testul de formă a planului (acoperită de testul dedicat ar).
- PL-009: împerecherea din grupele de cumpărături ale PDF-ului nu e fixată de un test (codul e corect); testele unitare sunt regex pe sursă.

### 8.1 SF-007 închis (owner: „Yes, add to scope”)

- Am adăugat `scripts/build-full-index.mjs` în scope; e trecut în OWNER_DECISIONS. Grant nou nu a fost nevoie.
- Filtrul `displayTags` e acum în builder-ul indexului de căutare, iar cele 14 indexuri au fost regenerate.
- **0 tag-uri vegan** în indexuri (erau 518). Tag-urile vegetarian au rămas toate: 220 pe limbă, 3080 în total.
- Comparat cu baseline-ul, s-au schimbat **doar** intrările vegan.
- În explorer, Hummus afișa „Vegetarian · Vegan”; acum afișează „Vegetarian · Budget”.
- Pe pagini: 0 etichete vegan pe 10766 pagini. Keywords la Hummus: „Vegetarian, Budget, Healthy”.
- Test nou: `tests/content/sf007-no-unverified-vegan.test.mjs`, 4/4. Mutația e prinsă.
- Gate full PASS (20/20). Review independent **PASS, 0 defecte**. Reviewer-ul a confirmat că filtrul vegetarian/vegan din planner folosește tag-urile brute și nu e afectat.

**Stare: 39 DONE, 18 BLOCKED, 0 READY** (57 de task-uri).
