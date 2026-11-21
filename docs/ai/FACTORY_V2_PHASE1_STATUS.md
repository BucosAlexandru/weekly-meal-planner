# Factory V2 — Faza 1: starea reală și ce trebuie pentru reluare

_Data: 2026-11-21. Doar citire și verificare. Nu s-a instalat nimic, nu s-a pornit nicio buclă, nu s-a făcut push/merge/deploy. Un singur worker (abonament Pro)._

## 0. Constatări critice (de citit primele)

1. **Ramura `factory/v2` nu mai există pe `origin`.** `git ls-remote origin` nu mai listează `factory/v2`, `factory-parked/*`, `factory-recovery/*` și nici `claude/meal-planner-autonomous-factory-1beda1`. Ele au rămas doar ca referințe locale învechite (`origin/factory/v2` = `58823a68c7`, 2026-10-23), pe care un `git fetch --prune` le-ar șterge.
   - **Măsură luată (locală, nedistructivă):** am creat branch-urile locale `backup/factory-v2-20261023`, `backup/factory-parked-SF-003-20261015T080035`, `backup/factory-recovery-20261014T123702` și `backup/claude-meal-planner-autonomous-factory-1beda1`.
   - O a doua copie există în `C:\meal-planner\pachet\migrare-complet\repo-all.bundle`.
   - **De clarificat:** ștergerea de pe origin a fost intenționată? Re-publicarea ei ar însemna un push, deci trebuie aprobată.
2. **Fabrica a rulat pe macOS, nu pe Windows.** Supervisorul era pornit de launchd (`batch-2r … first supervised launchd run`, worker `mpf-builder`). **Codul supervisorului nu există în niciun branch git și nici în pachetul de migrare.** Din el s-au migrat doar `settings*.json` și `tokens.db`, în arhiva criptată `weekly-meal-planner-factory-secrete.tgz.enc`. Pe Windows nu există, deci, niciun supervisor.
3. **Ultimul run s-a oprit cu „Claude CLI authentication revoked (401)”** (r-20261016-143857-4e0f, deschis pe 16.10 și închis pe 23.10, fără niciun task pornit). Mesajul de commit spune: „supervisor now uses a dedicated factory token”. Nu există nicio dovadă că s-ar fi lovit de un filtru de securitate sau de condițiile de utilizare. Totuși, **nu știm de ce a fost revocat tokenul**. Vezi §5.
4. **Fișierul `.gitignorees\` (gunoi din 2025-07-07, commit `7e90a79569`) blochează git pe Windows.** Calea lui e invalidă pe Windows, așa că `git worktree add` și `git archive` pe arborele rădăcină eșuează („invalid path”), iar în worktree-urile existente apare ca șters în stage. Poarta (gate) fabricii cere un arbore curat, iar `preflight` ar muta această „modificare” pe o ramură `factory-recovery/*` sau ar comite ștergerea. **Fără o curățare aprobată pe `main`, fabrica nu poate rula pe Windows.**
5. **Fișiere secrete necriptate pe disc:** `C:\meal-planner\secrete-temp\secrete.tgz` și folderul `secrete-temp\weekly-meal-planner-migrare\secrete\` (`.env`, `.env.local`, `.mcp.json`, `settings.local.json`). Le-am identificat doar după numele fișierelor; conținutul nu l-am citit. Trebuie scoase din raza oricărui agent autonom: șterse după migrare sau mutate în afara `C:\meal-planner`, plus regulă de deny.

## 1. Task-urile: starea verificată

`node scripts/factory/factory.mjs validate` pe snapshot-ul `58823a68c7`: **VALID, 51 de task-uri: 7 DONE / 22 READY / 22 BLOCKED**, ceea ce corespunde reperului istoric.

**Verificarea task-urilor DONE pe cod.** Am rulat testele pe un snapshot `git archive` al lui `factory/v2`, cu `node_modules` din checkout-ul principal.
- `npm test` (`scripts/run-tests.mjs`): **12 fișiere node:test OK + 7 suite legacy OK**. `validate-open-in-app` a picat la prima rulare doar pentru că snapshot-ul nu avea paginile HTML; după extragerea paginilor `public/en/weekly-meal-plan/` a ieșit verde (11 planuri, 130 de mese, paritate 10/10).
- `node --test tests/factory/*.test.mjs`: **15/15**.

| ID | Stare | Dovadă verificată | Pe `main`? |
|---|---|---|---|
| QA-001 | DONE ✔ | `6747ab0`, `tests/ci/api-syntax-list.test.mjs` verde, review PASS | **Nu**: `build-check.yml` de pe main nu conține `check-token.js` / `rateLimiter.js` |
| I18N-001 | DONE ✔ | `f901d0d`, `tests/content/recipes-i18n.test.mjs` verde | Nu |
| FD-001 | DONE ✔ | `5921614`, `tests/audit/nutrition-audit.test.mjs` verde | Nu |
| FD-002 | DONE ✔ | `970c74d`, `validate-full` + `test-precision` verzi | Nu |
| QA-002 | DONE ✔ | `fab0ec6`, `test-search` + `test-full-search` verzi | Nu |
| SF-001 | DONE ✔ | `2cdb6b3`, `tests/audit/diet-tags-audit.test.mjs` verde, review 2 PASS | Nu |
| SF-003 | DONE ✔ | `1db9385`, `tests/planner/vegetarian-filter.test.mjs` + `week-fill` verzi, review 3 PASS (buget de reparații 3/2, aprobat de owner) | Nu |

**Cele 22 BLOCKED** au toate un motiv formal: `autonomy=human` și/sau un SPEC BLOCKER nerezolvat. Lista blocajelor: SB-01 nutriție euristică; SB-02 sursa nutriției; SB-03/04 cont și limba planner-ului; SB-05 alergeni; SB-06 gospodărie; SB-07 cămară; SB-08 echipamente și costuri; SB-09 memoria gusturilor; SB-10 recenzii; SB-11 Pro; SB-12 GDPR/retenție; SB-13 machete UI; SB-15/16. Task-uri afectate: FD-005, FD-006, AC-002, AC-003, SF-002, SF-004, PL-002…005, HH-002, PS-002, PS-003, TC-002, TC-003, AW-002, RD-002, PR-001, PR-002, GDPR-002, SEC-001, MOB-001. **Niciunul nu se deblochează fără decizia owner-ului.** Neschimbat.

**Cele 22 READY**, cu corecțiile față de `main`:

| ID | Pri | Stare reală azi |
|---|---|---|
| **PL-001** | P1 | **Acoperit de `main`** (`bbc067f`): `public/js/meal-category.js` + `scripts/plan-picker.mjs`, 17/17 teste verzi (rulate azi), pas CI 6c. Diferențe față de AC din backlog: testul e în `tests/meal-category.test.mjs`, nu în `tests/planner/`, iar dovezile sunt în `docs/ai/PL-001_MEAL_CATEGORY_GUARD.md`, nu în `evidence/`. → **De marcat DONE prin decizie a owner-ului, cu trimitere la `bbc067f`.** Ramura veche a fabricii `pl-001/meal-category-guard` (`cf753dc`) a fost înlocuită și nu trebuie integrată. |
| **PDF-001** | P1 | **Parțial acoperit de `main`** (PR #40, `060a43f`): 22 pass + 1 todo (ar `DAY_ABBREV`, legat de PDF-002), verificat azi. Abateri: AC2 cerea „`api/` nemodificat”, dar #40 a modificat `requirePremium.js` (client lazy) și `generate-pdf.js`, cu aprobarea owner-ului la merge. AC1 cerea un proces copil per limbă; AC3 cerea acoperirea glifelor (fontkit) și raportul `PDF-001-baseline.md`, care lipsesc. → Propun: DONE cu restul (acoperire glife + raport) mutat în **PDF-005**. |
| PDF-002…004 | P1 | READY, depind de PDF-001. După reconcilierea PDF-001 devin eligibile. PDF-002/003 ating `api/generate-pdf.js` (risc mediu, gate full). |
| **PDF-005** | P1 | READY, fără dependențe, doar citire, gate quick. |
| **PS-001** | P2 | READY, neacoperit pe main (fără commit pe `shopping-list.js` pentru zh/hi). |
| **AN-001** | P2 | READY, neacoperit (`tests/analytics/` nu există pe main). |
| **RD-001** | P3 | READY. Atinge cele 15 homepage-uri editate manual; ar putea intra în conflict cu lucrul SEO de pe main, așa că trebuie reverificat la start. |
| **TC-001** | P2 | READY, doar citire. Audit pe `recipes-meta.js`, care pe main e acum doar pentru Node și e copt în pack-uri. AC-urile rămân valabile. |
| QA-003 | P2 | READY, dar **depășit parțial**: CI-ul de pe main rulează acum explicit `meal-category` și `tests/pdf`, însă `npm test` pe main e tot `echo … exit 1`, iar `run-tests.mjs` există doar pe factory/v2. De reformulat după port. |
| QA-004 | P3 | Fișiere NFD fantomă pe **macOS**. Pe Windows probabil nu mai e relevant; de verificat și apoi închis sau păstrat. |
| HH-001 | P2 | READY, singurul din batch-ul activ `batch-2r`. |
| FD-003, FD-004, FD-007, AC-001, GDPR-001, I18N-002, DOC-001, SF-005 | P1–P3 | READY, neatinse de main. |

**Livrat pe main fără task în backlog:** pack-urile de rețete per limbă (`e5a47ba`) și reparațiile SEO (`5baf648`, `d2fcc81`: 301 pentru slug-uri vechi, hreflang, canonical, `lastmod` din hash, nofollow pe `?meal=`/`?autoplan=`). Nu acoperă niciun task din backlog, dar **schimbă baza**: `app.js`, `generate-content.mjs`, `recipes-meta.js` (acum copt în pack-uri) și toate paginile generate.

## 2. `factory/v2` față de `main`

- Bază comună: `e973f5b` (2026-10-12). `factory/v2` are **42 de commit-uri** care lipsesc din main; main are **11** care lipsesc din factory/v2 (PL-001, pack-uri, PDF-001, SEO, 5 rotații săptămânale de meniu).
- `git merge-tree` main ← factory/v2: **4 conflicte în surse**, plus 28 de pagini de plan generate (regenerabile):
  - `package.json`: `test` + scripturile factory față de `build:packs`/`sync:counts`.
  - `public/js/app.js`: filtrul de dietă SF-003 / `planner-core.js` față de pack-urile lazy + `meal-category.js`.
  - `scripts/generate-content.mjs`: dietă și discovery față de `plan-picker.mjs` + SEO.
  - `public/js/plan-meals.generated.js`: rotația săptămânală, de regenerat.
- **Risc semantic:** SF-003 modifică etichetele vegetarian/vegan din `recipes-meta.js`. Pe main, acestea ajung în browser doar prin `npm run build:packs`. Orice integrare trebuie să regenereze pack-urile, altfel planner-ul folosește etichete vechi.
- **Nimic din cele 7 task-uri DONE nu e în producție.** Cel mai valoros pentru siguranță: SF-003, etichetele vegetariene greșite reparate.

## 3. Infrastructura existentă

| Componentă | Există? | Stare pe Windows |
|---|---|---|
| State + lock CLI (`scripts/factory/factory.mjs`, `lib/*`) | Da (pe `factory/v2`) | Rulează (`validate`/`status` OK pe Node 26). Lock în `<git-common-dir>/factory/`. |
| Quality gate (`gate.mjs`, quick/full) | Da | Neverificat pe Windows. Folosește `python3` pentru verificarea ghilimelelor curbe (pe Windows e `python`) și build complet cu `MENU_WEEK` fixat. |
| Builder (protocol worker) | Da: `AGENT_WORKFLOW.md` §4, `SCHEDULED_TASK_PROMPT.md` | Neutru față de platformă. |
| Reviewer independent | Da: `REVIEWER_PROMPT.md`, subagent nou | OK. Pe Pro consumă din aceeași cotă. |
| QA | `npm test` (`run-tests.mjs`) + gate full | Verde pe snapshot. Lipsește pe main. |
| Checkpoint & Recovery | Da: commit-uri `factory: … DONE`, ramuri `factory-recovery/*` și `factory-parked/*`, preluare lock expirat, teste e2e | OK în teste. **Va interpreta greșit ștergerea `.gitignorees\` ca arbore murdar.** |
| Supervisor | **Nu.** Era un agent launchd pe Mac, cu token dedicat; codul nu a fost migrat | **Lipsește complet pe Windows.** |
| Scheduler | `AGENT_WORKFLOW` §7–8 prevede un *task programat Claude Desktop*. `list_scheduled_tasks` = **niciun task**. `schtasks /query` = **niciun task** claude/factory/meal | Nimic instalat (corect pentru Faza 1). |
| `setup-worktree.sh` | Da (bash) | **Nu merge pe Windows:** `git worktree add` eșuează din cauza `.gitignorees\`, iar `ln -s node_modules` în Git Bash copiază fără Developer Mode. Trebuie o variantă PowerShell cu `mklink /J`. |
| Permisiuni (`factory-settings.local.json`, `check-permissions.mjs`) | Da | **Doar reguli `Bash(...)`.** Pe Windows, Claude Code are și unealta PowerShell, iar `PowerShell(git push …)` nu e acoperit de deny. `Bash(node -e:*)` permite orice script Node (inclusiv `child_process`), deci e o breșă cunoscută. Nu există deny pentru `C:\meal-planner\secrete-temp\**`. |
| CI | `build-check.yml` pe main: ghilimele, `node --check`, build, numărători, secrete, PL-001, PDF | QA-001 (lista completă API) și `npm test` lipsesc pe main. |
| Hook-uri Claude | Niciunul specific fabricii | — |

## 4. Ce lipsește pentru o reluare sigură cu 1 worker

1. **O bază curentă.** `factory/v2` e cu 6 săptămâni în urma lui main și are 4 conflicte. Pilotul nu trebuie rulat pe baza veche.
2. **Repo-ul curățat de `.gitignorees\`** (commit pe main, cu aprobare).
3. **Backlog/state reconciliate cu main:** PL-001 DONE, PDF-001 DONE cu rest în PDF-005, QA-003 reformulat, QA-004 reevaluat, decizia SB-14 (cum ajunge output-ul pe main).
4. **Port pe Windows:** setup PowerShell, deny pentru unealta PowerShell, `python3` → `python`/node, check-permissions extins.
5. **Supervisor:** pentru pilot **nu e nevoie**. Rulez supervizat, interactiv („Run now” / sesiune manuală), un task pe rulare. Scheduler-ul (Desktop scheduled task sau Task Scheduler + PowerShell) vine abia după pilot și după clarificarea de la §5.
6. **Secretele necriptate** mutate sau șterse de owner.

## 5. Siguranță: ce trebuie clarificat (nu am încercat să ocolesc nimic)

- **De ce a fost revocat tokenul (401) pe 16.10?** Până nu se știe, nu propun reconstruirea unui supervisor headless cu token de lungă durată. Pentru pilot folosesc doar sesiunea Claude Code obișnuită a owner-ului, sub supraveghere.
- **Rularea automată (nesupravegheată) pe abonament Pro:** owner-ul trebuie să confirme că modul ales (task programat din Claude Desktop, care consumă din cota planului) respectă condițiile planului său și că limita de utilizare oprește run-ul curat. Fabrica recuperează deja run-ul prin lock-ul expirat, fără să ocolească limitele.
- **Token-ul factory din `tokens.db`** (în arhiva criptată) nu trebuie restaurat pe Windows fără decizia explicită a owner-ului.
- Nicio urmă de blocaj din cauza filtrelor de conținut sau de securitate în jurnale (`AUTONOMOUS_PROGRESS.md`, mesajele de commit).

## 6. Modificările propuse, în ordine (toate necesită aprobare; niciuna nu e făcută)

| # | Ce | Fișiere | Unde |
|---|---|---|---|
| 1 | Owner: confirmă dacă ștergerea `factory/v2` de pe origin a fost voită; păstrează branch-urile `backup/*` | — | decizie |
| 2 | Elimină fișierul gunoi `.gitignorees\` | 1 commit pe `main` (doar ștergerea fișierului, nimic altceva) | `main`, aprobat |
| 3 | Ramură nouă `factory/v3` din `main` actual; aduce prin cherry-pick doar commit-urile sursă revizuite: infrastructura (`754db3a`…`a6687e0` fără HTML), QA-001, I18N-001, FD-001, FD-002, QA-002, SF-001, SF-003. Rezolvă cele 4 conflicte și rulează `npm run build` (inclusiv `build:packs`) | `scripts/factory/**`, `scripts/run-tests.mjs`, `scripts/audit/**`, `tests/**`, `docs/autonomous/**`, `public/js/diet-filter.js`, `planner-core.js`, `recipes-meta.js`, `app.js`, `generate-content.mjs`, `package.json` + output generat | worktree local, fără push |
| 4 | Reconciliere backlog/state: PL-001 → DONE (`bbc067f`), PDF-001 → DONE + rest în PDF-005, QA-003/QA-004 reformulate, `config.branch=factory/v3`, intrare nouă în `OWNER_DECISIONS.md` | `docs/autonomous/IMPLEMENTATION_BACKLOG.md`, `AUTONOMOUS_STATE.json` (prin `factory sync`/`bind`), `OWNER_DECISIONS.md` | `factory/v3` |
| 5 | Port Windows: `scripts/factory/setup-worktree.ps1` (junction `node_modules`, fără fetch/push); deny-uri `PowerShell(git push*)` etc. și `Read(C:/meal-planner/secrete-temp/**)` în `factory-settings.local.json`; `check-permissions.mjs` care verifică și PowerShell; `python3` → node în gate | `scripts/factory/*` | `factory/v3` |
| 6 | Gate full pe `factory/v3` + `npm test` + verificarea invariantelor CI (ghilimele, `node --check`, numărători, secrete) | — | local |
| 7 | Pilot cu 1 worker (§7), `maxTasksPerRun=1`, rulări manuale supravegheate, review independent obligatoriu | — | `factory/v3` |
| 8 | Abia după pilot: scheduler (Desktop scheduled task, cu folderul de lucru = worktree-ul fabricii) | — | aprobare separată |

Integrarea în `main` (cherry-pick după review) rămâne acțiunea owner-ului, după fiecare lot.

## 7. Lotul pilot propus (3 task-uri READY, cu risc mic)

Ordinea priorităților cerută: PL-001 → PDF-001–005 → PS-001 → AN-001 → RD-001 → TC-001.

- PL-001 și PDF-001 sunt deja pe main, deci se reconciliază, nu se execută.

1. **PDF-005**: acoperirea glifelor din fonturile PDF, 14 limbi. P1, doar citire, gate quick, fără dependențe. Preia și restul din PDF-001 (acoperire fontkit + raport).
2. **PS-001**: unități lipite de nume în lista de cumpărături zh/hi. P2, bug de motor cu teste de regresie, scope mic (`shopping-list.js`).
3. **AN-001**: test de contract pentru evenimentele analytics. P2, risc mic, doar teste și raport.

Următorii, după dependențe: PDF-004 (suita de regresie, după reconcilierea PDF-001), apoi PDF-002 (Arabic), PDF-003 (Hindi), RD-001, TC-001.
