# Meal Planner V2 — raport de progres real (2026-11-22, după deciziile SB și lotul 6)

_Zero commit, push, merge, rebase sau deploy. Producția a fost doar citită (Cypress read-only, mai devreme). Istoricul Git e intact: 1732 de commit-uri înainte și după, aceleași ref-uri, stash gol; HEAD `factory/v3` = `31dde5c`. Tot lucrul nou e necomis, cu checkpoint-uri verificabile._

## 1. Backlog — 51 de task-uri

| Stare | Nr. | Task-uri |
|---|---|---|
| DONE (gate + review independent) | **31** | QA-001, I18N-001, FD-001, FD-002, QA-002, SF-001, SF-003, SF-005, PL-001*, PDF-001*, PDF-003, PDF-004, PDF-005, PS-001, AN-001, QA-003, TC-001, HH-001; pilot: GDPR-001, AC-001, FD-003; lot: AW-001, RD-001, DOC-001, QA-004, FD-007; deblocate de owner: I18N-002, FD-004; după deciziile SB: **SF-002, TC-002, FD-005** (toate fără commit) |
| READY | 0 | — tot ce era executabil autonom a fost executat |
| BLOCKED | 20 | PDF-002 + 19 care au `autonomy=human` și/sau așteaptă SB-03, SB-04, SB-06, SB-07, SB-08 (resturi), SB-09, SB-10, SB-11, SB-12, SB-15, SB-16 |

\* livrate pe `main` în afara fabricii, acceptate de owner.

**Progres real: 31/51 = 61%** (înainte de deciziile SB: 28/51; la început: 18/51).

## 3b. Lotul de 7 task-uri READY (după pilot)

Fiecare task a rulat în propria rulare a fabricii, cu gate și review independent făcut de un agent nou. Reparațiile s-au făcut prin `resubmit` și au fost urmate de re-gate și re-review.

| Task | Rezultat | Ce s-a livrat / de ce e blocat |
|---|---|---|
| FD-004 | **BLOCKED** | Ar trebui să modifice fișierele lui FD-003 (`schema.mjs`, `validate.mjs`), care sunt DONE dar necomise. Regula de ownership a modului NO-COMMIT interzice asta, iar fabrica a respectat regula. **Decizia owner-ului:** integrarea lui FD-003 (commit) sau permisiunea ca FD-004 să-i editeze fișierele. |
| AW-001 | DONE (1 reparație) | Design pentru migrarea favoritelor/planului/coșului la id-uri, plus un test pe tot corpusul (9 teste). **A descoperit un bug real:** 4 nume EN sunt ambigue între rețete. Planificatorul de azi poate restaura „Mercimek Çorbası” (329) ca „Lentil Soup” (95), iar o migrare naivă ar corupe datele. Soluția specificată: căutarea după numele EN exact are prioritate. Corectarea în `app.js` e follow-up. |
| I18N-002 | **BLOCKED** | Cele 37 de valori `hi` sunt aplicate (categorii alese după frecvență și sens, 2 liste de asocieri), 49 de pagini hi sunt regenerate, iar gate-ul full rulat independent a trecut 13/13. Scope-ul din backlog e însă depășit: build-ul rescrie și `public/js/recipe-packs/hi.js` și `scripts/sitemap-lastmod.json`. **Decizia owner-ului:** extinderea scope-ului cu aceste fișiere, apoi deblocare. Munca e păstrată. |
| RD-001 | DONE (1 reparație) | Blocul „Cuisine Discover” era deja localizat pe toate cele 15 homepage-uri. Am adăugat un test de gardă cu control pozitiv și negativ. Reviewerul a găsit o scăpare (un text RO fără diacritice pe o singură pagină), pe care am reparat-o. |
| DOC-001 | DONE (1 reparație) | `CUISINE_CANONICAL_MAP.md` acoperă acum toate cele 94 de origini, cu id-ul de bucătărie și numărul de rețete (verificat prin script: 94/94). Am adăugat cele 7 origini lipsă și am corectat afirmațiile depășite, inclusiv contradicția dintre §1 și §3. |
| QA-004 | DONE | 9 fișiere cu nume NFD (backlog-ul spunea 8), fără nicio referință. Pe Windows simptomul nu există, așa că, conform notei owner-ului, am adăugat doar un test de gardă (ratchet), fără redenumiri. |
| FD-007 | DONE (gate full 21/21) | Cauza: normalizarea păstra doar textul dinaintea primei virgule („bone-in,”). Am reparat-o, cu test de regresie care pică înainte (31/2) și trece după (33/0). Exact 5 rețete câștigă un concept corect (134 și 186 primesc chicken; 265, 657 și 689 primesc tomato). Niciun concept nu s-a pierdut. Cele 14 indexuri de căutare sunt regenerate. |

În lot au fost **5 DONE** (3 cu reparație după review) și **2 BLOCKED pentru decizii ale owner-ului, cu munca păstrată**. Fabrica nu a ocolit nicio regulă: nici ownership-ul, nici scope-ul.

## 2. Modul NO-COMMIT — livrat și validat

Fabrica existentă a fost adaptată, nu reconstruită. Codul nou: `scripts/factory/lib/nocommit.mjs`. Ramificații punctuale în `factory.mjs`, `gate.mjs` și `state.mjs`. Documentat în `AGENT_WORKFLOW.md` §3a și `REVIEWER_PROMPT.md`.

| Cerință | Cum e îndeplinită |
|---|---|
| Zero commit | În acest mod nicio comandă nu face commit/add/stash/reset/checkout pe fișierele task-urilor. Checkpoint-urile de stare devin checkpoint-uri pe fișiere. |
| Checkpoint recuperabil per task | `.git/factory/checkpoints/<ID>/<NNN>-<etichetă>/` conține: `manifest.json` (sha256 per fișier, mărime, binar, șters, auto-hash), copii complete (inclusiv binare) și `task.patch`. Se scriu la start, la fiecare gate, submit, review, resubmit, done, block, finish și recovery. |
| Gate + reviewer pe modificările reale | Amprenta `wt:<sha256>` a fișierelor necomise ține locul commit-ului. Gate → submit → review → done refuză orice conținut schimbat între pași. Reviewerul citește `factory diff <ID>`. |
| Fără suprascrierea muncii altora | Fișierele deja modificate la startul unui task sunt interzise acelui task (gate-ul pică la „ownership”). `restore` nu scrie fișierele altor task-uri și nici fișierele din baseline-ul unui task activ. Restore e refuzat pentru task-urile DONE. |
| Recuperare după întrerupere | `preflight` nu mută nimic: salvează un snapshot, raportează diferențele față de ultimul checkpoint, iar `restore` readuce fișierele identice la byte. |
| Testele existente | `node --test tests/factory/` dă 26/26: cele 23 vechi, plus 3 teste e2e noi pentru no-commit, rulate în depozite izolate. |

**Review independent:** trei runde. Runda 1 a dat FAIL cu 3 defecte medii, runda 2 FAIL cu 1 defect mediu. Toate sunt reparate, fiecare cu test de regresie. Runda 3 a dat **PASS**, cu 2 constatări minore documentate ca limite cunoscute. Detalii în `reports/NOCOMMIT_MODE_REVIEW.md`.

## 3. Pilotul: 3 task-uri READY, în succesiune, în fabrica reală

Fiecare task a rulat într-o rulare separată a fabricii (preflight → next → start → gate → submit → review independent → done → finish), cu un reviewer nou, care nu a văzut munca builder-ului.

| Task | Ce s-a livrat | Gate | Review | Notă |
|---|---|---|---|---|
| GDPR-001 | Harta datelor personale: S1–S17 server, B1–B9 browser, căi de ștergere, 7 decizii deschise | PASS ×2 | PASS → reparat → PASS | Ciclu real de reparație: 3 constatări minore → `resubmit` → reparat → re-gate → re-review |
| AC-001 | Document de opțiuni pentru cont (A/B/C/C-lite) și limba planificatorului (L1–L3), cu întrebările pentru SB-03/SB-04 | PASS | PASS | 3 constatări minore, înregistrate ca follow-up |
| FD-003 | Contract de date pentru îmbogățire: schemă + validator CLI, 11 fixture-uri sintetice, 8 teste, notă de design | PASS ×2 | PASS | Validatorul a respins 35 din 36 de overlay-uri adversariale. **Întrerupere simulată**, descrisă mai jos |

**Întreruperea simulată (FD-003, în fabrica reală):**
1. După un gate PASS, am șters `validate.mjs`, am corupt un byte în fixture-ul valid și am trunchiat fișierul de test.
2. Rularea s-a oprit fără `finish`, iar lock-ul a fost eliberat.
3. Noua sesiune (`preflight`) a închis rularea abandonată și a raportat exact cele 3 fișiere afectate, fără să mute nimic.
4. `restore` a rescris doar cele 3 fișiere, cu versiunile stricate păstrate în snapshot-ul #4. Verificarea sha256 a celor 16 fișiere: **identice la byte**. Amprenta a revenit la cea a gate-ului.
5. Task-ul a trecut apoi de re-gate, review și DONE.

**Capacitate demonstrată:** fabrica a executat autonom 3 task-uri succesive, fiecare cu QA și review separat. A trecut printr-o reparație după review și s-a recuperat complet după o întrerupere, fără niciun commit și fără pierdere de date.

## 4. Blocaje rămase

1. **PDF-002 (arabă) — BLOCKED,** cum a cerut owner-ul.
   - Review-ul independent a dat FAIL: formarea glifelor e defectă (غ izolat, ي final), stratul de text nu e în ordine logică, coloanele se suprapun, iar checkbox-ul acoperă prima literă.
   - Decizia owner-ului: font arab cu glife precompuse (Noto Naskh / Amiri), fontkit 3 sau așteptarea unei reparații în amonte.
   - Cele 16 fișiere necomise sunt intacte pe disc și salvate în checkpoint-ul #3.
2. **22 de task-uri** așteaptă decizii de produs. Pentru două dintre ele există acum material de decizie: SB-12, cu harta GDPR-001, și SB-03/SB-04, cu documentul AC-001.
3. **Follow-up-uri minore din review-uri:**
   - FD-003: un `--corpus` malformat dă cod de ieșire 1 în loc de 2; datele imposibile (30 februarie) sunt acceptate.
   - AC-001: lipsesc cheia `pdfV2` și `recipe-explorer.js` ca scriitor al cheilor; câteva referințe de linie au deviat.
   - GDPR-001: textul „B1–B8” trebuie să devină „B1–B9”.
   - Limite cunoscute ale modului NO-COMMIT, documentate în §3a.
   - Din raportul anterior: snapshot-urile PDF regenerate cu poppler, `DAY_ABBREV.ar`, `pdfkit` declarat explicit în `package.json`.

## 5. Ce necesită aprobarea owner-ului

- **Integrarea:** tot V2 este necomis pe `factory/v3`. Commit, merge pe `main` și deploy se fac doar cu aprobarea explicită a owner-ului.
- **Deciziile de produs** SB-01…SB-16, inclusiv calea de urmat pentru PDF-002.
- **Rularea următorului lot** (FD-004, AW-001, I18N-002, RD-001, DOC-001, QA-004, FD-007). Toate sunt în scope-ul deja autorizat și fabrica le poate executa în același mod.

## 6. Checkpoint-uri

- **Pe task-uri:** `C:\meal-planner\weekly-meal-planner\.git\factory\checkpoints\<ID>\`. `factory verify <ID>` verifică integritatea.
- **Patch-uri ale întregului worktree:** `C:\meal-planner\factory-checkpoints\<ts>-*` (tracked.patch + untracked.tgz + README).

## 7. Follow-up-uri din lot (constatări minore, înregistrate)

- **Bug live (AW-001):** în `app.js`, căutarea după nume (favorite `:1165`, restaurarea planului `:2375-2380`, umplerea din coș `:6137-6140`) poate alege rețeta greșită pentru 4 nume. Soluția: căutare după numele EN exact, cu prioritate.
- **`recipe-ref.js`:** ordinea de rezolvare cu numele EN exact întâi. **`generate-content.mjs`:** atributul `data-recipe-id` pe butoanele de coș și ❤️.
- **AC-001:** lipsesc cheia `pdfV2` și `recipe-explorer.js` ca scriitor; unele referințe de linie au deviat. **FD-003:** un `--corpus` malformat dă exit 1; data 2026-02-30 e acceptată.
- **FD-007 (ipotetic):** un cap de rând format doar din cuvinte de umplutură, urmat de un segment de pregătire („1 large, peeled and cut into chunks”), poate produce conceptul nou „chunks”. Niciun rând din corpus nu e afectat.
- **QA-004:** redenumirea celor 9 fișiere în NFC, dacă owner-ul vrea și reparația pentru macOS.
- **DOC-001:** rețetele 214 (`International`) și 227 (`Mediterranean`) ar trebui reîncadrate pe o țară (decizie de conținut).

## 8. Deblocări cu aprobarea owner-ului (2026-11-22, „Yes, both”)

| Task | Ce a aprobat owner-ul | Rezultat |
|---|---|---|
| I18N-002 | Extinderea scope-ului cu `public/js/recipe-packs/**` și `scripts/sitemap-lastmod.json` (în backlog și în OWNER_DECISIONS) | **DONE**. La repornire, carry-forward-ul fabricii a recunoscut automat cele 54 de fișiere ale task-ului, cu aceeași amprentă. Gate-ul full a trecut 20/20. Review-ul independent a retradus fiecare valoare hi și le-a găsit pe toate corecte. |
| FD-004 | Permisiunea ca FD-004 să modifice fișierele necomise ale lui FD-003 | **DONE**, după 1 reparație. Fabrica are acum un **ownership grant**: comanda umană `factory grant`, pentru un singur task, doar în scope-ul lui, care nu poate fi schimbată în timpul rulării. Grant-ul a trecut review-ul independent în runda 5: runda 4 a dat FAIL pentru un defect mediu, apoi reparat. Rezultatul FD-004 este un overlay pilot pentru 20 de rețete (193 de rânduri: 95 rezolvate complet, 68 parțial, 30 nerezolvate, fiecare cu motiv), fără nicio valoare de nutriție, alergeni sau dietă. Review-ul 1 a dat FAIL: parserul ghicea „piece”, citea greșit „2½”, iar ingredientele erau atribuite greșit la nivel de rând. După reparație, review-ul 2 a dat PASS: fiecare valoare rezolvată a fost reverificată manual. |

**Decizie înainte de integrare (FD-004):** GitHub Pages servește rădăcina repo-ului de pe `main` (domeniu meal-planner.ro). După merge, `data/enrichment/pilot.overlay.json` ar putea fi descărcabil public, deși site-ul nu îl citește. Opțiuni: altă sursă pentru Pages, dezactivarea lui, mutarea fișierului sau acceptarea expunerii.

**Follow-up-uri noi (minore):**
- generatorul alege emoji-ul cardurilor doar după cuvintele en/ro pentru mic dejun, așa că pe paginile hi apare 🍽️ în loc de 🍳;
- FD-004: textul de pregătire de după virgulă („bamboo shoots, drained and sliced”) elimină o cantitate corectă, cu un motiv înșelător (conservator);
- fabrica: un task blocat înainte de start nu primește șablonul AC în evidence (adăugat manual pentru FD-004);
- schema FD-003: un overlay non-pilot acceptă acum și rânduri doar cu `unresolved`.

## 9. Deciziile SB aprobate și lotul 6 (2026-11-22)

Owner-ul a aprobat SB-14, 13, 01, 05, 02, 08, 04, 00 și 10 („Approve as recommended”), apoi grant-urile pe fișierele de enrichment și descărcarea datelor USDA („Yes, both”). Deciziile sunt în OWNER_DECISIONS, iar blocajele au fost actualizate în backlog. Nicio valoare `autonomy` nu a fost schimbată.

| Task | Rezultat |
|---|---|
| SF-002 Alergeni | **DONE** după 1 reparație. 14 grupe UE × 14 limbi, stări none/unverified/verified. Validatorul refuză orice afirmație „fără X” nevalidată de un om, inclusiv `glutenFree`/`lactoseFree`. Review-ul 1 a dat FAIL: aceste două câmpuri ocoleau regula, iar 4 etichete erau înșelătoare („nuts” includea arahidele în ru, ar, zh și ko). Totul e reparat, iar 39 de probe au fost respinse. |
| TC-002 Echipamente | **DONE**. Etichete în 14 limbi pentru vocabularul SB-08; „none” e exclusiv. |
| FD-005 Nutriție pilot | **DONE**. Date USDA FoodData Central SR Legacy (CC0, descărcate în afara repo-ului; în repo e doar un extras de 17 alimente). Ciorne pe porție: Pancakes 326 kcal, Tabbouleh 201 kcal, Tzatziki 194 kcal; abaterea Atwater ≤ 6,4%. Stadiul nou `nutrition-draft` impune `verified: false`. Chicken Curry, Tiramisu și celelalte 15 nu sunt calculate; motivele sunt explicate, nimic nu e estimat. Reviewer-ul a recalculat valorile din fișierele brute și a confirmat potrivirea. |

**Întrebări noi pentru owner:**
- Acoperă SB-05 și `vegan: true`? Utilizatorii pot înțelege „vegan” ca „fără lapte, ouă, pește”, iar acum câmpul trece și neverificat.
- Lansarea comercială depinde în continuare de SB-12 (GDPR) și de integrare (SB-14 e decis, dar execuția cere aprobarea pentru commit-uri).

**Follow-up-uri minore din lotul 6:**
- etichete de echipamente: ru și zh „blender”, de „Küchenmaschine” și „Herd”, ko „가스레인지”, ja „グリル”;
- extractorul FDC pierde ghilimelele escapate din descrierile porțiilor (cosmetic);
- FD-005: sucul de lămâie „about 80ml” ar fi putut fi convertit, iar untul a fost presupus nesărat.

## 10. Lotul 7, spre lansare (2026-11-23)

Owner: „Yes, all three”, adică rularea SEC-001 (risk=high), scope-ul `tests/security/**` și grant-urile pentru FD-006 și SF-006. Fabrica are acum comanda `factory approve-run`, doar pentru om: un task risk=high devine eligibil fără să i se schimbe ratingul. A trecut review-ul independent (runda 6, PASS). Cele două observații minore sunt reparate: nota goală e refuzată, iar aprobarea e refuzată acolo unde n-ar avea efect. Testele fabricii trec 30/30.

| Task | Rezultat |
|---|---|
| FD-006 Nutriție euristică | **DONE**, review PASS la prima rundă. JSON-LD conține `nutrition` doar pentru cele 365 de rețete curate. La cele 336 euristice (4704 pagini în 14 limbi) valorile rămân vizibile pe pagină, cu mențiunea „valori estimate”, dar nu mai apar în datele structurate. Numărul de pagini și de URL-uri e neschimbat; gate full PASS. |
| SF-006 Vegan = afirmație verificată | **DONE**, review PASS (24 de încercări de ocolire, toate respinse). `vegan: true` cere o înregistrare verificată (verified + ref) și o listă verificată de alergeni fără lapte, ouă, pește, crustacee sau moluște. **Pe site, azi:** 37 de rețete au eticheta vegan din tag-uri editate manual, fără înregistrare de verificare. Eticheta apare în planner, pe tile-uri și în `keywords`. Decizia owner-ului e mai jos. |
| SEC-001 Securitate plăți | **BLOCAT, așteaptă owner-ul.** Codul e complet și a trecut prin 2 review-uri adversariale. Reparat: allowlist pentru `priceId`; open redirect după plată, inclusiv ocolirea găsită de review-ul 1 prin proiecte Vercel cu nume asemănătoare (acum se acceptă doar URL-ul exact al deployment-ului); legarea `customerId` doar dacă emailul se potrivește; erori generice spre client. Testele sunt offline, 19/19. Review-ul 2 a dat FAIL **doar** pentru că lipsește acceptarea owner-ului pentru cele 2 puncte de infrastructură. |
| PDF-002 Arabă prin browser | **Neînceput în fabrică, investigat.** Detalii în SB_DECISIONS_BRIEF §PDF-002. Cu Noto Sans Arabic (fontul inclus în repo), Chromium scrie un strat de text stricat: cuvinte rupte, 277 din 466 de cuvinte extrase corect. Dacă dezactivez `ccmp`, textul se extrage corect, dar literele se desenează greșit. Cu un font cu glife precompuse (Tahoma) textul extras e curat (460/466), cu 0 suprapuneri și RTL corect, dar Tahoma e doar pe Windows. **Am nevoie de permisiunea de descărcare** pentru un font OFL (Noto Naskh Arabic sau Amiri). |

**Decizii cerute owner-ului (deblochează):**
1. **SEC-001 (a):** în Stripe Dashboard → Webhooks, adaugă `customer.subscription.created/updated/deleted` (2 min), sau acceptă riscul fallback-ului de +35 de zile.
2. **SEC-001 (b):** accepți limitatorul per instanță (suficient la scara actuală), sau alegi Upstash / un tabel Supabase ca task separat.
3. **Vegan pe site:** (A, recomandat) ascunde eticheta până la verificare; (B) o afișezi cu „neverificat”; (C) faci acum o trecere de verificare pe cele 37 de rețete.
4. **PDF-002:** aprobi descărcarea unui font arab OFL (sursa Google Fonts / GitHub notofonts)? Separat de asta, producția va avea nevoie de un Chromium pe server.

**Follow-up-uri minore:** `verify-corpus-counts` cere Git Bash pe Windows (folosește `find | wc`); mesajul vegan repetă duplicatele; `vercel dev` / alias-urile de preview primesc URL-urile de producție (eșuează închis); un `customerId` fără email poate duce la un client Stripe duplicat.
