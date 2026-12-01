# Pachet de lansare: Release Candidate V2 (27.11.2026)

_Documentație și pregătire locală. **Nu e autorizare** pentru nicio operațiune în producție. Toate comenzile marcate 👤 le execută doar proprietarul._

## 1. Ce conține versiunea candidată

**Baza:** `factory/v3`, HEAD `31dde5c` (necomis), plus pachetul pregătit `docs/autonomous/reports/staged/RC-2026-11-27/`.

Checkpoint integral: `C:\meal-planner\factory-checkpoints\20261127-rc-baseline\`:
- `manifest.json` cu SHA-256 pentru fiecare fișier, plus `SHA256SUMS`;
- `RESTORE.md` și `rc-checkpoint.mjs`;
- restaurarea a fost verificată într-o copie izolată: 12.211 căi, identice. 5.430 diferă doar prin CRLF/LF, la fișiere urmărite și neatinse.

### 1.1 Fișiere: munca fabricii deja în arbore (42 de task-uri DONE)

| Zonă | Fișiere | Natura |
|---|---|---|
| Pagini generate | 5.447 modificate în `public/<limbă>/…` + `public/sitemap.xml`, `scripts/sitemap-lastmod.json` | regenerare: etichete diete (SF-003/007), nutriția scoasă din JSON-LD (FD-006), `hi` completat (I18N-002) |
| API | `api/stripe-webhook.js` (SEC-001/002), `api/create-checkout-session.js` (SEC-001), `api/generate-pdf.js` (PDF-001…005) | cod de producție |
| Frontend | `public/js/app.js` (PL-006/008/009), `public/js/recipes.js` (SF-003), `public/js/recipe-packs/hi.js`, nou `public/js/recipe-lookup.js` | cod de producție |
| Build | `scripts/generate-content.mjs`, `build-full-index.mjs`, `build-search-index.mjs`, `scripts/migrate/*`, `scripts/run-tests.mjs` | pipeline |
| Date noi (neexpuse) | `data/enrichment/*` (pilot nutriție FDC), `scripts/enrichment/*` | niciun consumator public (testat de FD-004) |
| PDF offline | `scripts/pdf/*` (fonturi DejaVu, harness Chromium) | doar unelte și teste |
| Teste | `tests/**` (security, ci, pdf, planner, content, enrichment, factory), `cypress/e2e/07*–10*` | |
| Fabrică | `scripts/factory/*`, `docs/autonomous/*` | unelte interne; **nu e nevoie să ajungă în `main`** (decizia ta) |
| Dependențe | `package.json`/`package-lock.json`: `@react-pdf/renderer` ^4.5.1 → ^4.9.0 (aprobat de tine pentru PDF-002) | singura dependență schimbată |

### 1.2 Pachetul pregătit RC-2026-11-27 (aplicat doar în copia izolată)

| Patch | Fișiere | Efect |
|---|---|---|
| SEC-003 | `api/check-access.js`, `public/js/app.js`, `public/js/content.js`, `cypress/e2e/08-user-flows.cy.js`, nou `tests/security/premium-access.test.mjs` | emailul în body POST, nu în URL; test cap-coadă pentru accesul Premium |
| GDPR-002 | `api/delete-my-data.js`, `tests/security/_lib/offline-backends.mjs` (+DELETE), nou `tests/security/delete-my-data.test.mjs`; drafturi juridice | ștergere cu confirmare prin cod pe email |
| PR-002 | **elimină** `api/chat.js`, `api/coach.js`; `CLAUDE.md` | fără endpoint-uri OpenAI nefolosite |
| SEC-004 | **elimină** `api/check-token.js`; `tests/ci/api-syntax-list.test.mjs` (controlul pozitiv refăcut) | fără citire a `tokens` cu cheia anon |
| CI | `.github/workflows/build-check.yml` | scoate cele 3 fișiere eliminate din lista `node --check` |
| SUPABASE | `01-readonly-schema-check.sql` (doar citire), `02-PROPOSAL-r1-version-column.sql`, `03-PROPOSAL-rls-lockdown.sql` | `01` rulat 27.11 (doar citire, rezultat în `01-RESULTS-2026-11-27.md`); `03` **APLICAT** 27.11 cu acordul proprietarului; `02` doar propunere |

Fișierele eliminate pot fi recuperate din istoricul git (`git show 31dde5c:api/chat.js`). Nu există nicio ștergere ireversibilă.

## 2. Dependențe noi și infrastructură

- **npm:** niciun pachet nou; doar `@react-pdf/renderer` 4.9.0. `openai` rămâne în `package.json` după PR-002; scoaterea lui e opțională, într-un patch separat de lockfile.
- **Supabase:** fără tabele noi pentru RC.
  - Opțional: coloana `stripe_synced_at` (SEC-005).
  - GDPR-002 cere Auth Email activat + șabloanele (§4).
  - `rate_limit` (SEC-001 varianta B) rămâne pentru după lansare.
- **Vercel:** nicio variabilă nouă pentru RC. `OPENAI_API_KEY` / `USE_OPENAI` / `OLLAMA_URL` / `SUPABASE_ANON_KEY` devin nefolosite după PR-002/SEC-004 și pot fi scoase după deploy.
- **Stripe:** evenimentul `invoice.payment_failed` trebuie adăugat pe webhook. Restul în §4.

## 3. Verificarea build-ului și a resurselor publice (copia izolată RC)

| Verificare | Rezultat |
|---|---|
| `npm run build` | exit 0 |
| `scripts/verify-corpus-counts.mjs` | OK: 10767 pagini / 10766 URL-uri în sitemap (toleranță ±14) |
| `npm test` | toate suitele verzi, cu excepția `tests/enrichment/not-exposed` (folosește `git ls-files`; copia nu e depozit git; trece 4/4 în arborele fabricii, confirmat și de reviewer) |
| `node --test tests/security/ tests/ci/` | 90/90 |
| Cypress local, 12 specificații, 14 limbi | **85/85** |
| Gate complet al fabricii pe arbore (SEC-002, 26.11) | PASS 20/20, inclusiv build reproductibil și „generated output in sync” |

## 4. Configurații necesare (👤 proprietar, după deploy)

**Stripe (test mode întâi, apoi live)**, detaliat în `PRODUCTION_READINESS_2026-11-26.md` §A:
1. Webhook `https://meal-planner.ro/api/stripe-webhook` cu evenimentele `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_succeeded`, `invoice.payment_failed`.
2. Dunning: după reîncercările eșuate → „cancel” sau „mark unpaid” (acoperă R2).
3. Customer Portal activ (anulare, card).
4. Verificare: `STRIPE_WEBHOOK_SECRET` pe Vercel corespunde endpoint-ului live.

**Supabase:**
1. ✅ `01-readonly-schema-check.sql` rulat 27.11: anon putea citi toate rândurile din `tokens` (politica `Allow select for all`); R4 = `subscription_status` text liber; R5 = index unic pe `stripe_customer_id`.
2. ✅ Lockdown RLS **APLICAT** 27.11, cu acordul proprietarului și înaintea deploy-ului: niciun cod live nu citea `tokens` cu cheia anon. Verificat: fără politici și fără granturi anon/authenticated pe `tokens`/`events`. 👤 Rămâne recomandată rotirea cheii anon (Settings → API).
3. Pentru GDPR-002:
   - Authentication → Email activ;
   - șabloanele „Magic Link” **și** „Confirm signup” cu `{{ .Token }}`;
   - test pe un proiect de staging;
   - decizia SMTP (implicit, cu limite mici, sau propriu = serviciu nou).

**Vercel:** după deploy, scoate variabilele nefolosite (§2).

## 5. Plan de integrare în `main` (SB-14, decizia ta)

Recomandare: **commit-uri separate pe teme**, pe un branch de integrare, cu review pe diff. Nu un singur commit uriaș.

1. `integration/rc-v2` din `main` (👤).
2. Commit-uri, în ordine:
   1. teste și unelte (`tests/**`, `cypress/**`, `scripts/run-tests.mjs`);
   2. siguranță alimentară + conținut (`public/js/recipes.js`, `scripts/generate-content.mjs`, build scripts) **împreună cu** paginile regenerate și sitemap-ul. Invariantul CLAUDE.md #2 cere ca datele și HTML-ul să fie în sincron;
   3. planner (`public/js/app.js`, `recipe-lookup.js`, `recipe-packs`);
   4. PDF (`api/generate-pdf.js`, `scripts/pdf/**`, `package*.json`);
   5. plăți (`api/stripe-webhook.js`, `api/create-checkout-session.js`, `tests/security/**`);
   6. pachetul RC: SEC-003 → SEC-004 + PR-002 + CI → GDPR-002;
   7. opțional, uneltele fabricii (`scripts/factory/**`, `docs/autonomous/**`).
3. Înainte de push: verificarea ghilimelelor curbe, `npm run build`, `npm test`, `npm run cy:local`.
4. Push → CI `build-check.yml` verde → merge în `main` (👤).

Alternativ, fluxul tău actual: direct pe `main`, cu aceleași commit-uri, în aceeași ordine.

## 6. Ordinea operațiunilor de deploy (👤)

1. **Înainte:** ✅ făcut 27.11 (`01` rulat, lockdown RLS aplicat).
2. Deploy pe Vercel din `main` (push).
3. Imediat: verificările de fum din §8 (1–6).
4. Stripe: webhook + evenimente + dunning (§4); testele T1–T10 în **test mode** pe un deployment preview, dacă e disponibil, altfel pe producție cu chei de test.
5. Lockdown RLS: ✅ APLICAT 27.11. Rămâne rotirea cheii anon (👤, recomandat).
6. GDPR: publică paginile de confidențialitate, termeni și ștergere **doar după** validarea juridică și testul pe staging (sunt în afara RC-ului actual: textele sunt drafturi).
7. Opțional: SEC-005, întâi migrarea, apoi webhook-ul.

## 7. Plan de rollback

| Problemă | Acțiune |
|---|---|
| Orice defect funcțional după deploy | Vercel → Deployments → „Promote” pe deployment-ul anterior. Instantaneu, fără schimbări de date: RC-ul nu schimbă schema |
| Webhook-ul greșește accesul | rollback Vercel; evenimentele Stripe ratate se retrimit din Dashboard → Webhooks → „Resend”; webhook-ul SEC-002 e idempotent și recitește starea curentă, deci retrimiterea e sigură |
| `check-access` POST eșuează | rollback; clienții noi trimit POST, cel vechi răspunde doar la GET, deci rollback-ul trebuie să includă `app.js` (același deployment) |
| Ștergerea GDPR-002 eșuează | răspunde 503 și nu șterge nimic (fail closed); pagina se scoate din subsol |
| Lockdown RLS strică ceva | improbabil (serverul folosește cheia de serviciu); revert: re-creezi politicile din output-ul `01` §6 |
| Migrarea SEC-005 | `alter table public.tokens drop column stripe_synced_at;`, după rollback-ul webhook-ului |

## 8. Checklist după deploy (👤, doar verificări publice, nedistructive)

1. `/`, `/en/`, `/ar/` (RTL), `/hi/` se încarcă; consola fără erori.
2. Planner: generare săptămână, filtru vegetarian, reroll, salvare, reîncărcare; planul revine identic.
3. O rețetă în 3 limbi; căutarea; Explorer.
4. PDF gratuit (2 zile) în `en`; în `ar` răspunsul e 422, comportament cunoscut.
5. `POST /api/check-access` cu un email fără abonament → `{active:false, found:false}`. În Vercel Logs, URL-ul nu conține emailul.
6. `GET /api/chat`, `/api/coach`, `/api/check-token` → 404.
7. Stripe test mode, T1–T10 (`PRODUCTION_READINESS` §A2):
   - checkout → acces;
   - reînnoire (test clock);
   - plată eșuată → past_due → unpaid;
   - anulare la sfârșitul perioadei;
   - eveniment duplicat (Resend);
   - eveniment întârziat;
   - portal.
8. Supabase: rândul de test din `tokens` are `expires_at` setat (niciodată NULL pentru abonament).
9. RLS blocat (aplicat 27.11): cererea REST către `tokens` cu cheia anon trebuie să întoarcă 401/permission denied.

## 9. Ce acoperă mock-urile și ce cere Stripe Test Mode real

| Flux | Testat local (mock) | Necesită test mode real |
|---|---|---|
| Semnătura webhook, rutarea evenimentelor | ✔ (SEC-001) | confirmarea secretului live |
| Ordine, duplicate, întârzieri, curse | ✔ 27 de scenarii (SEC-002) | Resend din Dashboard |
| Formele de obiect basil (perioada pe item, factura cu `parent`) | ✔ forme construite după documentație | **da**: obiectele reale ale contului |
| Checkout → acces → anulare → reabonare | ✔ (SEC-003, cap-coadă) | **da**: redirect-ul `success_url`, `session_id`, emailul colectat de Stripe |
| Dunning, test clocks, 3-D Secure | doar starea rezultată | **da** |
| Portal | doar legarea clientului (SEC-001) | **da** |
| Emailul de cod pentru ștergere (Supabase Auth) | ✔ cu Auth simulat | **da**: șabloanele și livrarea |

## 10. Riscuri critice și blocaje

| # | Risc / blocaj | Gravitate | Ce trebuie |
|---|---|---|---|
| 1 | ~~RLS permisiv pe `tokens`~~ confirmat 27.11 și **remediat (APLICAT)** în aceeași zi | rezolvat | 👤 recomandat: rotirea cheii anon |
| 2 | Integrarea în `main` + deploy | blocant | 👤 |
| 3 | Configurarea Stripe + T1–T10 | blocant | 👤 |
| 4 | Text juridic (confidențialitate, termeni, dreptul de retragere, ANPC) | blocant legal | 👤 + jurist |
| 5 | Pachetul RC necesită `grant`/`approve-run` pentru a trece prin fabrică | blocant pentru DONE | 👤 comenzile din raportul final |
| 6 | Consimțământ pentru `mp:anon` | de decis | 👤 + jurist |
| 7 | R1 (cursă de milisecunde) | scăzut | decizia SEC-005 |
| 8 | PDF arab în producție | scăzut (422 controlat) | mediu Linux + decizie de infrastructură |
| 9 | Mobil pe dispozitive reale | mediu | 👤 MOB-001 |
