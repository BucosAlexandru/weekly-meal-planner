# Raport consolidat: Sprint Release Candidate V2 (27.11.2026)

_ZERO commit, push, merge, rebase sau deploy. Producția, Stripe live, Supabase live și Vercel nu au fost atinse. HEAD `31dde5c` neschimbat. Codul nou e **pregătit** în `docs/autonomous/reports/staged/RC-2026-11-27/` și verificat într-o copie izolată completă; nu e aplicat în arborele fabricii, pentru că asta cere comenzile tale (§8)._

Documente însoțitoare:
- [LAUNCH_PACKAGE_2026-11-27.md](LAUNCH_PACKAGE_2026-11-27.md): fișiere, configurații, integrare, deploy, rollback, checklist;
- [PLAN_V2_V21_2026-11-27.md](PLAN_V2_V21_2026-11-27.md): V2 complet / V2.1, ordine, efort, mockup-uri;
- checkpoint integral: `C:\meal-planner\factory-checkpoints\20261127-rc-final\`.

## 1. Gradul de implementare față de Master Spec original

**Metoda:**
- fiecare din cele 10 arii funcționale (§3) și din cele 7 cerințe transversale (§4) e notată 1 (complet și testat), 0,5 (parțial), sub 0,5 (început) sau 0 (neimplementat);
- task-urile administrative (audituri, documente de opțiuni, unelte ale fabricii) nu contează ca funcționalitate;
- scorul reflectă codul din arbore (fără pachetul RC); în paranteză, scorul cu pachetul RC aplicat.

| Arie (Master Spec) | Scor | De ce |
|---|---|---|
| 3.1 Date nutriționale V2 | 0,5 | auditate; nutriția euristică scoasă din JSON-LD (FD-006); contract + validator; **pilot doar pe 20 de rețete** (USDA, neverificat) |
| 3.2 Account V2 + limba plannerului | 0 | doar documentul de opțiuni (AC-001); GDPR-002 pregătește infrastructura OTP |
| 3.3 Siguranță și constrângeri stricte | 0,35 | etichete vegetarian/vegan corecte, „vegan” doar verificat; **alergeni: model fără date; generatorul nu impune constrângeri** |
| 3.4 Planificare avansată | 0,3 | defectul categoriei și identitatea rețetelor reparate; **istoric, swap, undo în mai mulți pași, reroll pe proteină: neimplementate** |
| 3.5 Gospodărie | 0,1 | doar audit și gardă de porții |
| 3.6 Cămară și substituții | 0,05 | doar repararea unităților zh/hi din listă |
| 3.7 Timp, echipament, resturi, costuri | 0,3 | audit de proveniență; câmp de echipament în contract (nu în UI); resturi: nimic |
| 3.8 Memoria gusturilor | 0,05 | doar designul migrării pe ID (neaplicat) |
| 3.9 Recenzii, Discover, comunitate | 0,5 | Discover localizat; recenziile sunt interzise de specificație până există date |
| 3.10 Funcții profesionale | 0 | condiționate de SB-11 |
| **Arii funcționale V2** | **2,15 / 10 = 22%** | |
| 4 GDPR | 0,3 (0,6) | hartă de date; ștergerea cu confirmare și drafturile sunt pregătite, dar textul juridic lipsește |
| 4 Securitate | 0,8 (0,95) | SEC-001/002, QA-006; SEC-003/004 pregătite; RLS de verificat |
| 4 Mobil | 0,7 | implementat în V1; dispozitivele reale nu sunt verificate |
| 4 14 limbi | 1 | complet, cu gărzi |
| 4 PDF | 0,85 | 13/14 limbi în producție; araba blocată (422) |
| 4 Testare | 1 | `npm test` în CI și în gate, Cypress 85 de teste, suită de securitate obligatorie |
| 4 Analytics | 0,9 | contract testat; consimțământul e de decis |
| **Cerințe transversale** | **5,55 / 7 = 79% (5,85 → 84%)** | |
| **Total Master Spec (17 elemente)** | **7,7 / 17 = 45%** (8,0 → **47%**) | |

**Concluzia sinceră:**
- **71% din task-uri ≠ 71% din V2.** Calitatea, siguranța, plățile, PDF-ul și testarea, adică fundația pentru lansare, sunt la ~80%.
- Funcțiile noi promise în V2 sunt la **~22%**: cele 12 funcții amânate și datele verificate pentru tot corpusul.
- **MVP-ul comercial** (§6) e aproape gata tehnic. **V2 completă nu e**, iar raportul nu o declară completă.

## 2. Funcționalități: complete, parțiale, lipsă, mutate

**Complete și testate:**
- conținut 701 × 14 limbi;
- planner V1 cu corecturile V2 (categorii, identitate, PDF și listă pe sloturi);
- etichete diete sigure;
- PDF în 13 limbi, cu harness offline pentru toate 14;
- webhook Stripe robust (basil, ordine, duplicate, curse);
- suita de securitate obligatorie în CI;
- contractul de analytics;
- Discover localizat.

**Parțiale:**
- nutriție (pilot 20 de rețete);
- alergeni (model fără date);
- echipament (doar contract);
- PDF arab (diagnostic și randare Chromium offline; producția 422);
- GDPR (ștergere pregătită, text juridic lipsă);
- mobil (dispozitive reale neverificate);
- favorite pe ID (doar design).

**Neimplementate:** Account V2, limba independentă a plannerului, constrângeri în generator, istoric, swap, undo în mai mulți pași, gospodărie, cămară, substituții, resturi, memoria gusturilor, recenzii, Pro.

**Mutate în V2.1** (rămân în V2 complet): cele 12 de mai sus + datele verificate pentru tot corpusul + PDF arab în producție. Detalii în `PLAN_V2_V21_2026-11-27.md` §2.

## 3. Starea celor 59 de task-uri + task-uri noi

| Stare | Număr | Task-uri |
|---|---|---|
| DONE | 42 | (lista în `STATUS_2026-11-27.md` §2) |
| BLOCKED | 17 | AC-002, AC-003, SF-004, PL-002…005, HH-002, PS-002, PS-003, TC-003, AW-002, RD-002, PR-001 (decizii SB / mockup); **GDPR-002 și PR-002: codul e pregătit și a trecut reviewul** (scope extins în backlog); MOB-001 (doar om) |

**Noi** (înregistrate în backlog; `factory validate` raportează INVALID până la `sync`, cum e normal):

| Task | Justificare | Stare |
|---|---|---|
| **SEC-003** | gol real: decizia de acces Premium nu avea test; emailul pleca în URL | pregătit, test 7/7, review PASS |
| **SEC-004** | `check-token` citește `tokens` cu cheia anon; cheie anon în istoricul git | pregătit, review PASS |
| **SEC-005** | R1 în ambele sensuri (review SEC-002 R2) | propunere SQL; cod doar după aprobare |

Total după `sync`: **62 de task-uri**, 42 DONE (68%).

## 4. Teste executate efectiv în acest sprint

| Test | Unde | Rezultat |
|---|---|---|
| Checkpoint + restaurare izolată (SHA-256) | copie temporară | 5.665 fișiere OK; copia restaurată = arborele (12.211 căi) |
| `tests/security/premium-access.test.mjs` (nou) | copie RC | 7/7; **pe codul actual: 6/7 pică** (testul prinde problemele) |
| `tests/security/delete-my-data.test.mjs` (nou) | copie RC | 13/13; pe handlerul actual 8/11 pică (reviewer); **8/8 mutații detectate** |
| `node --test tests/security/ tests/ci/` | copie RC completă | **90/90** |
| `npm test` complet | copie RC completă | verde, cu excepția `not-exposed` (de mediu: `git ls-files` într-o copie fără git; trece în arbore, confirmat de reviewer) |
| `npm run build` | copie RC completă | exit 0 |
| `verify-corpus-counts` | copie RC completă | 10767 pagini / 10766 URL-uri: OK |
| **Cypress, 12 specificații, 14 limbi (inclusiv `ar` RTL, `hi`)** | copie RC servită local | **85/85** |
| Review independent al pachetului RC | subagent separat | **PASS** (0 defecte medii/mari verificate; 1 medie neverificată + 5 mici, toate tratate) |
| Teste CI după eliminări | copie RC | 13/13 (controlul pozitiv QA-001 refăcut ca să nu devină inutil) |

**Neexecutate, cu motivul:**
- **PDF arab pe Linux:** nu există mediu Linux (fără WSL sau Docker). Kitul e gata în `staged/PDF-002-linux/`. Nu pot demonstra randarea arabă pe Linux.
- **Stripe Test Mode real:** interzis aici; lista exactă a ce rămâne de demonstrat e în `LAUNCH_PACKAGE` §9.
- **Supabase real:** schema, RLS și emailul OTP. Verificarea read-only e pregătită (`SUPABASE/01`).
- **Dispozitive mobile reale:** doar om (MOB-001).
- **Node 20** (versiunea din CI): local rulează doar Node 26.

## 5. Defecte critice rămase

| # | Defect / risc | Gravitate | Stare |
|---|---|---|---|
| 1 | **Expunere posibilă a emailurilor din `tokens` prin cheia anon** (RLS necunoscut; cheie în istoricul git; `check-token` arată că acces anonim la `tokens` a fost cândva intenționat) | **potențial critic**, neverificat | verificarea read-only `01` §5–7 + lockdown propus + SEC-004 |
| 2 | Emailul în URL-urile `check-access` (ajunge în loguri, istoric, Referer) | mediu | rezolvat în SEC-003 (pregătit) |
| 3 | Ștergerea datelor fără confirmarea identității (oricine știa un email putea șterge un cont inactiv) | mediu | rezolvat în GDPR-002 (pregătit) |
| 4 | Ștergerea lăsa evenimentele legate prin `anon_id` | mic | rezolvat în GDPR-002 |
| 5 | Endpoint-uri OpenAI nefolosite (cost, date trimise la terți) | mic | PR-002 pregătit |
| 6 | R1, cursă de milisecunde | mic | SEC-005 propus |
| 7 | Șablonul de email Supabase pentru cod (posibil „Confirm signup”) | mediu, funcțional, neverificat | documentat; test obligatoriu pe staging |

În codul din arbore nu a rămas niciun defect critic **verificat**. Riscul #1 nu poate fi confirmat sau infirmat fără o citire în Supabase pe care o poți face doar tu.

## 6. Pregătit pentru lansare / încă blocant

**Pregătit:**
- codul pentru MVP-ul comercial (arbore + pachetul RC);
- testele (unit, securitate, Cypress 14 limbi);
- pachetul de lansare cu ordinea de integrare și de deploy, rollback și checklist;
- verificarea Supabase read-only;
- drafturile juridice.

**Blocant, toate la tine:**
1. Comenzile din §8, ca pachetul RC să treacă prin fabrică (gate + review + DONE).
2. Rularea `SUPABASE/01-readonly-schema-check.sql`, **înainte de lansare** (riscul #1).
3. Integrarea în `main` + deploy.
4. Stripe: webhook cu 6 evenimente, dunning, T1–T10 în test mode.
5. Textul juridic validat (confidențialitate, termeni, dreptul de retragere, link-urile ANPC), plus decizia SMTP și consimțământul.
6. MOB-001 pe dispozitive reale.

## 7. Munca până la V2 completă

| Etapă | Conținut | Efort fabrică | Calendar |
|---|---|---|---|
| Lansare (MVP) | §6 + pachetul RC prin fabrică | ~2 zile fabrică + ~1 zi a ta | 3–5 zile |
| V2.1-a fundație | SEC-005, AW-001 aplicat, cantități + nutriție pe corpus (loturi), verificarea alergenilor | 15–25 zile + verificare umană a datelor | 4–8 săptămâni |
| V2.1-b planner | PL-002…005 (cu mockup-uri) | 7–11 zile | 2–4 săptămâni |
| V2.1-c conturi | AC-003 + AC-002 | 11–17 zile | 3–5 săptămâni |
| V2.1-d inteligență | SF-004, HH-002, AW-002 | 13–20 zile | 4–6 săptămâni |
| V2.1-e condiționate | PS-002/003, TC-003, RD-002, PR-001 | 30+ zile, doar cu dovezile cerute | după semnale |
| **V2 complet** | | **~70–110 zile fabrică** | **3–6 luni** după lansare |

## 8. Comenzi pentru tine (human-only), din `C:\meal-planner\weekly-meal-planner-factory`

Necesare ca pachetul RC să fie aplicat prin fabrică (gate + review independent + DONE). Le pregătesc, nu le rulez. (`grant` doar pentru fișierele deja modificate de task-uri DONE: `app.js`, Cypress 08. Fișierele SEC-004 sunt curate în arbore.)

```powershell
node scripts/factory/factory.mjs sync
```
```powershell
node scripts/factory/factory.mjs grant SEC-003 --paths "public/js/app.js,cypress/e2e/08-user-flows.cy.js" --note "Owner 2026-11-27: SEC-003 email out of URLs (PL-006/PL-009/QA-005 files)"
```
```powershell
node scripts/factory/factory.mjs approve-run SEC-003 --note "Owner 2026-11-27: access check, local only, offline tests"
```
```powershell
node scripts/factory/factory.mjs approve-run SEC-004 --note "Owner 2026-11-27: remove legacy anon-key endpoint, local only"
```
```powershell
node scripts/factory/factory.mjs set-batch --name batch-13 --tasks SEC-003,SEC-004
```
```powershell
node scripts/factory/factory.mjs activate-batch --note "Owner 2026-11-27: RC security patches"
```

**Pentru GDPR-002 și PR-002 (autonomy=human):** e nevoie de decizia ta.
- **PR-002:** `unblock PR-002 --note "…"`. După ce SEC-004 e DONE, fișierul CI e deja modificat (no-commit), deci mai trebuie `grant PR-002 --paths ".github/workflows/build-check.yml"`. PR-002 vine **după** SEC-004.
- **GDPR-002:** SB-12 se decide parțial (furnizor = Supabase Auth OTP), apoi:
  - scoți `blocker=SB-12` din meta;
  - `unblock GDPR-002`;
  - `grant GDPR-002 --paths "tests/security/_lib/offline-backends.mjs"`;
  - `approve-run GDPR-002`.
- Spune-mi dacă vrei și aceste două în batch-ul următor; atunci pregătesc comenzile exacte.

## 9. Aplicat în fabrică după autorizarea ta (27.11, batch-13 și batch-14)

Ai autorizat în chat rularea comenzilor. Am rulat: `sync`, `grant SEC-003`, `approve-run SEC-003`, `approve-run SEC-004`, `set-batch batch-13`, `activate-batch`. Toate au reușit.

| Task | Rezultat |
|---|---|
| **SEC-003** (emailul scos din URL + testul accesului Premium) | gate full PASS 20/20; Cypress 08 pe arborele real 9/9; review independent **PASS** (pe codul vechi testul pică 6/7); **DONE**, cp#5 |
| **SEC-004** (eliminarea `check-token`) | gate full PASS 20/20; review 1: AC1 complet, AC2 în așteptare; după verificarea Supabase, review 2 **PASS** → SEC-004 **DONE**, cp#8 (run r-20261127-063333-0229) |
| **DOC-002** (aceste documente) | refăcute ca task separat în batch-14, după ce au fost puse deoparte ca `done SEC-004` să judece exact arborele trimis |

**Defect găsit în fabrică:** testul QA-001 (`tests/ci/api-syntax-list.test.mjs`) citea indexul git. În modul no-commit vedea fișierul șters ca prezent și nu vedea un handler nou, neurmărit. Am reparat în scope: testul e mai strict (confirmat de reviewer cu o sondă). Gate-ul are o verificare similară, doar de avertizare (`scripts/factory/gate.mjs`:139), care rămâne cu un WARN până la commit (low, în afara scope-ului).

**Rulări:**
- `finish --force` pentru r-20261127-040204-5deb, refuzat la prima încercare de verificarea automată de siguranță, a fost rulat după aprobarea ta explicită;
- r-20261127-063333-0229 a fost închis normal.

## 10. Supabase producție (27.11)

- **Verificarea `01`**, rulată doar în citire, în sesiunea ta și cu autorizarea ta, a confirmat riscul: politica `Allow select for all` pe `tokens` (SELECT, `{public}`, `USING true`) permitea oricui avea cheia anon să citească toate rândurile, adică emailurile și ID-urile Stripe. Detalii: `staged/RC-2026-11-27/SUPABASE/01-RESULTS-2026-11-27.md`.
- **Remedierea a fost APLICATĂ cu acordul tău explicit:**
  - politica a fost ștearsă;
  - drepturile anon/authenticated pe `tokens` și `events` au fost retrase;
  - verificare: RLS activ, fără politici, fără granturi; anon nu poate citi `tokens`; service_role are în continuare acces; `/api/check-access` din producție răspunde normal.
- **Rămâne la tine:** rotirea cheii anon (o cheie veche e în istoricul git; fără drepturi, ea nu mai expune nimic).

**Stare:** 44 DONE, DOC-002 în lucru, 18 BLOCKED (inclusiv SEC-005, care cere decizia ta).
