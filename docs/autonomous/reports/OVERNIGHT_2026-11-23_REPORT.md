# Raport consolidat: sprintul de noapte (2026-11-23 → 24)

_Mod NO-COMMIT. Nu am făcut commit, push, merge, rebase sau deploy. Producția nu a fost atinsă. N-am folosit chei reale._

## 1. Pe scurt

| | înainte | acum |
|---|---|---|
| DONE | 33 | **34** (+PDF-002) |
| READY | 1 (PDF-002) | 3 (QA-005, SF-007, PL-008); niciunul executabil fără tine |
| BLOCKED | 17 | 19 (+PL-006, +SEC-001 rămâne) |
| Task-uri | 51 | 56 (+PL-006, PL-008, SF-007, QA-005; înregistrate justificat, cu scope și AC) |

**Execuția s-a oprit în siguranță.** Nu mai rămâne niciun task eligibil care să nu ceară o decizie de-a ta (grant, deblocare sau decizie de infrastructură).

## 2. Finalizat efectiv

### PDF-002: PDF în arabă prin motorul browserului (DONE, review independent PASS)
- **Ce am construit:**
  - `scripts/pdf/html-plan.mjs`: documentul RTL, doar pentru ar.
  - `scripts/pdf/html-to-pdf.mjs`: Chromium/Edge headless, fără dependențe npm și fără rețea.
  - Fontul **DejaVu Sans 2.37** inclus în `scripts/pdf/fonts/`, cu licența alături (sursa oficială, sha256 înregistrat).
- **Comparația de fonturi**, în același Chromium, pe aceleași 466 de cuvinte, cu Tahoma ca referință (tabelul complet e în `evidence/PDF-002.md`):

  | font | cuvinte extrase (pdftotext / MuPDF) | căutare MuPDF |
  |---|---|---|
  | Tahoma (referință) | 460 / 420 | 11/14 |
  | Noto Sans | 277 / 48 | 0/14 |
  | Noto Naskh | 249 / 49 | 0/14 |
  | **DejaVu (ales)** | **461** / 420 | 11/14 |
  | Amiri | 447 / 436 | 14/14 |
  | Vazirmatn | 455 / 420 | 11/14 |

- **Cauza la Noto:** literele sunt construite din schelet + puncte (`ccmp`), iar Chromium scrie un strat de text rupt.
- **Cele 5 cuvinte neextrase, analizate pe codepoint-uri:**
  - 2 nu apar deloc în document: etichete pe care PDF-ul nu le tipărește.
  - 3 sunt defecte reale de ordine în strat, la diacritice: ل în ligatura لًا ajunge după alef; în مقشّرة shadda ajunge înaintea lui ش, iar extractorul inserează un spațiu.
  - Problema e mai largă: cele 33 de cuvinte cu harakat ies cu semnele în altă ordine, la orice font, inclusiv Tahoma. E o limită a Chromium și a extractoarelor.
  - Alternativa măsurată: fără harakat opționale, pdftotext extrage 464/466, adică 100% din textul tipărit. Asta e o decizie de conținut și n-am aplicat-o.
- **Am verificat vizual toate cele 11 pagini.** Am reparat trei defecte:
  - titlurile de zi rămase singure la final de pagină;
  - cantitățile din lista de cumpărături, prea departe de nume;
  - lipsa căsuțelor de bifare (acum există 81, ca chenare CSS, fără niciun caracter adăugat în strat).
- **Teste:**
  - `tests/pdf/arabic-html.test.mjs` 8/8;
  - `tests/pdf` 64/64 plus un todo preexistent;
  - celelalte 13 limbi au snapshot-urile identice.
- **Gate full PASS.** Review-ul independent a trecut, cu inspecție de imagini și cu o mutație care arată că testele eșuează dacă revii la Noto.
- **Rămâne restant:**
  - **compatibilitatea Linux NEVERIFICATĂ** (pe mașină nu e WSL sau Docker); obligatorie înainte de publicare;
  - Chromium pe server;
  - numerotarea paginilor și branding-ul în documentul HTML;
  - limitele de copiere la diacritice și la لا;
  - `vercel.json` include doar `api/_fonts/**`, deci va trebui adăugat `scripts/pdf/fonts`.
- **Garda 422** și butonul dezactivat pentru ar rămân în producție.

### PL-006: identitatea rețetelor salvate + eticheta vegan (codul e gata și a trecut review-ul, dar task-ul e BLOCAT)
- **Mercimek Çorbası / Lentil Soup, reparat la sursă:**
  - Fiecare slot ține minte rețeta care l-a completat (`data-recipe-id`), pe toate căile de scriere: generator, reroll, picker, undo, restore, coș, `?autoplan=`, `?meal=`.
  - Salvarea scrie `recipeId`, iar restaurarea îl preferă (`public/js/recipe-lookup.js`).
  - Corpusul are **15 perechi cu nume identic în aceeași limbă**, de exemplu tr „Mercimek Çorbası” pentru 329 și 95, ar „شكشوكة” pentru 44 și 179. Toate sunt acum stabile.
- **Eticheta vegan:** nu se mai afișează în planner (cip-urile și meta din picker). Tag-ul rămâne în date și contează în continuare ca vegetarian.
- **Rezultate:**
  - Review 1 **FAIL**: id-ul salvat venea din numele afișat. Am reparat.
  - Review 2 **PASS**: simulare pe 736 de rețete × 14 limbi, **0 erori de identitate**.
  - Cypress 66/66, gate full PASS, smoke-analytics 116/116.
- **De ce e blocat:** am încercat să repar și cele 5 observații minore din review 2 (o a doua reparație), iar factory-ul a oprit task-ul: bugetul de reparații era 2/2. **Greșeala e a mea.** Arborele e exact starea care a primit PASS (`wt:6363e026ef`) și nu l-am mai atins.

### Lucru fără task (autorizat)
- **Ce am terminat:**
  - `reports/SEC-001-owner-actions.md`: pașii exacți pentru evenimentele Stripe (fără nicio modificare în Dashboard) și comparația soluțiilor de rate limiting (fără niciun serviciu activat).
  - **Izolarea datelor experimentale verificată:** nimic din `public/`, din build sau din `vercel.json` nu citește `data/enrichment`, iar testul `not-exposed` păzește regula. Expunerea rămasă: repo-ul GitHub e public (decizia ta).
  - **Factory, runda 7:** carry-forward-ul se limitează acum la scope-ul task-ului. Review independent PASS, cu un test de mutație.
- **Ce nu s-a terminat:** extinderea Cypress (QA-005). Specificațiile sunt scrise și salvate în `reports/staged/QA-005/`:
  - identitate: 10/10 rulate;
  - fluxuri: generator + dietă, căutare → rețetă, listă de cumpărături, schimbarea limbii + RTL, payload PDF, Premium simulat, cererea de checkout simulată.
  - Fișierul de fluxuri (`08-user-flows.cy.js`) încă **nu a fost rulat**, deci nu-l declar testat.
  - Pornește când PL-006 e DONE (QA-005 depinde de el).
  - Webhook-ul nu se poate testa în Cypress, pentru că e cod de server. E acoperit de `tests/security` (semnătură lipsă, falsă, modificată, expirată).

## 3. Review-uri

| task | review | rezultat |
|---|---|---|
| Factory carry-forward (runda 7) | 1 | PASS (3 observații minore) |
| PDF-002 | 2 (browser) | PASS: 4/4 AC, 5 observații minore |
| PL-006 | 1 | FAIL: identitatea la salvare (medium); reparat |
| PL-006 | 2 | PASS: 5 observații minore (mai jos) |

**Defecte rămase în PL-006 (minore):**
- prânzul în modul „o zi” nu are identitate;
- undo după o rețetă din buget încă neîncărcată pierde identitatea;
- greșeală de tipar `/^d+$/` (fără efect practic);
- încrederea în identitate nu ține cont de majuscule (6 cazuri);
- 3 căutări de afișare nu primesc elementul slotului.

Toate sunt în `app.js` și cer o reparație după ce deblochezi.

## 4. Checkpoint-uri
- Checkpoint-uri factory per task, în `.git/factory/checkpoints/`: PDF-002 cp#11, PL-006 cp final (blocked), SEC-001, plus cele de baseline.
- Patch complet: `C:\meal-planner\factory-checkpoints\<data>-overnight-final\` (`tracked.patch` + `untracked.tgz`).
- **Git:**
  - `factory/v3` = `31dde5c`, neschimbat; stash gol; zero commit-uri făcute de mine.
  - Notă: `origin/main` a avansat la `91c218e`, „Weekly menu rotation (2026-W48)”, un commit al github-actions[bot] pe GitHub, adus de un fetch. De aici numărătoarea 1732 → 1733. Nicio ramură locală nu s-a schimbat.

## 5. Deciziile tale (fiecare deblochează ceva)

1. **PL-006:** `factory unblock PL-006 --note "…"`. Varianta recomandată, cu buget nou de reparații: repar cele 5 observații minore, cu gate și review. Alternativa: îl închizi pe starea cu PASS și le repar într-un task separat, cu grant pe `app.js`. Deblochează și **QA-005** (Cypress).
2. **PL-008 (zilele în arabă):** `factory grant PL-008 --paths "public/js/app.js,tests/pdf/snapshots/ar.txt" --note "…"`. Fix-ul e verificat: o singură linie, și se schimbă doar snapshot-ul ar.
3. **SF-007 (eticheta vegan pe paginile statice și în căutare):** un grant pe ieșirile FD-006 / I18N-002 (`public/**/*.html`, `public/sitemap.xml`, `scripts/sitemap-lastmod.json`, `public/data/**`).
4. **SEC-001:**
   - (a) cele 3 evenimente Stripe în Dashboard (pașii sunt în `SEC-001-owner-actions.md`);
   - (b) accepți rate limiting-ul per instanță acum (recomandat) sau alegi Supabase sau Upstash ca task separat.
5. **PDF-002 în producție:**
   - Chromium pe server și verificarea pe Linux;
   - harakat: le păstrezi (copierea nu e exactă) sau le elimini în PDF (100% extragere);
   - numerotarea paginilor și branding-ul, înainte să ridici garda.
6. **Repo public:** îl faci privat sau ții datele experimentale în afara commit-urilor.

## 6. Recomandarea pentru următoarele task-uri
1. PL-006 (deblocare și reparația minorelor), apoi QA-005 (rulezi specificațiile staged și le extinzi).
2. PL-008 și SF-007, după grant-uri.
3. Datele PDF ar: cantitățile „6 large” / „1 small” netraduse (în datele listei de cumpărături).
4. Numele tr al rețetei 95 identic cu cel al lui 329: o corecție de date sau o regulă de afișare.
