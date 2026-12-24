# V3-P3D — limita de 30 de zile pentru Pro cu plata restantă

Decizia proprietarului (24.12.2026): „Da, 30 de zile”.

## Regula

- Cât timp Stripe reîncearcă o plată Pro eșuată (`past_due` / `unpaid`), webhook-ul scrie `tokens.paid_until` = sfârșitul ultimei perioade plătite (V3-P3C).
- Limita se aplică doar cât timp Stripe raportează plata restantă (`past_due` / `unpaid`). O perioadă de probă (`trialing`) are și ea `paid_until`, dar nu e limitată (review 24.12.2026).
- Accesul Pro al rândului se termină acum la `least(expires_at, paid_until + 30 de zile)`, indiferent de setările de reîncercare din Stripe.
- Colaborările: suspendate din ziua 30, închise în ziua 60 după ultima perioadă plătită (regula D-PRO-9 rămâne neschimbată).
- Dacă plata se recuperează, webhook-ul scrie `paid_until = null` și accesul revine imediat.
- Rândurile fără plată restantă, rândurile pe viață și Premium nu se schimbă.
- Butonul „Plătește abonamentul Pro” nu deschide un al doilea abonament cât timp cel vechi încă e reîncercat. Răspunsul este 409 `payment_outstanding`, iar interfața afișează `proPayOutstanding` în 14 limbi. Traducerile nu au primit încă review lingvistic nativ.

## Unde

| Loc | Schimbare |
|---|---|
| `02-migration.sql` | `pc_pastdue_cap()` = 30 de zile; `pc_pro_paid_until(uuid)` și `pc_pro_closes_at(uuid)` cu limită; înregistrează închiderile devenite scadente |
| `api/_lib/verifiedIdentity.js` | `accessFromRows`: aceeași limită pentru rândurile Pro (`PRO_PASTDUE_CAP_MS`) |
| `api/account.js`, `api/pro-checkout.js` | citesc `*`, inclusiv `paid_until`; checkout-ul refuză un al doilea abonament |
| `public/js/account.js`, `account-strings.js` | mesajul de plată restantă |

## Ordinea publicării

1. `01-precheck-readonly.sql` pe TEST (`meal-planner-preview`).
2. `02-migration.sql`.
3. `03-postcheck-readonly.sql`: toate coloanele trebuie să fie `true`.
4. Codul pe Preview.

Ordinea dintre migrare și cod nu contează: fiecare parte aplică singură aceeași limită.

Rollback: `04-rollback.sql`, generat de `build.mjs`. Înregistrează întâi închiderile deja scadente, apoi readuce V3-P3C.

Precheck-ul numără și rândurile cu plată restantă fără `paid_until` (`pro_owing_without_paid_end`): acolo limita nu se poate aplica, așa că valoarea așteptată este 0.

## Teste

- `tests/account/pro-pastdue-cap-db.test.mjs`: 11 teste pe PostgreSQL (PGlite). 7 din primele 10 pică fără migrare.
- `tests/account/account-api.test.mjs`: pagina de cont aplică limita; perioada de probă nu e limitată.
- `tests/account/pro-payment.test.mjs`: 2 teste noi pentru checkout și `accessFromRows`, care pică pe codul vechi.
- `scripts/mutation-p3d.mjs`: 15/15 mutanți prinși.
- `npm test`: toate suitele trec.
