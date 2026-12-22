# V3-P3: D-PRO-9, colaborările când se termină accesul Pro (STAGED)

Decizia proprietarului, 22.12.2026: **D-PRO-9, varianta A**, cu condițiile 1–7. Regula e implementată **în baza de date**. API-ul și paginile doar o arată.

| Fișier | Ce conține |
|---|---|
| `01-precheck-readonly.sql` | Doar SELECT. Confirmă că C1, F3 și P2 sunt aplicate. Numără colaborările după starea pe care o vor avea după 02 (fără date personale). |
| `02-migration.sql` | Migrația. E atomică și se poate rula din nou. |
| `03-postcheck-readonly.sql` | Doar SELECT, pe un singur rând. Toate coloanele trebuie să fie `true`. |
| `04-rollback.sql` | Generat de `build.mjs`. Readuce identic cele 9 funcții F3/P2 schimbate (pc_my_link, pc_end, pc_home, pc_invite, pc_accept, pc_mine, pc_consent, pc_mark, pc_export) și indexul F3. |
| Teste locale | `node --test tests/account/pro-lapse-db.test.mjs tests/account/pro-lapse-api-ui.test.mjs`: baza de date, rollback, mutații, API-ul și paginile în 14 limbi. |

## Regula

- **Data până la care e plătit** = cel mai târziu `tokens.expires_at` dintre rândurile `tier='pro'` ale profesionistului (`null` înseamnă pe viață).
  - **O plată eșuată nu mută această dată.** Cât timp Stripe reîncearcă (`past_due`), webhook-ul păstrează sfârșitul perioadei.
  - Data se schimbă doar la `canceled` / `unpaid` etc. (`api/stripe-webhook.js`), adică la expirarea efectivă.
- **Activă** (plătit până în viitor): totul funcționează ca înainte.
- **Suspendată** (cel mult 60 de zile de la data până la care e plătit):
  - Profesionistul e oprit **imediat**, de `pc_pro` (`pro_inactive`), pe toate funcțiile, în API și în baza de date.
  - Clientul citește, exportă, își retrage acordurile, marchează mesele și poate încheia colaborarea.
- **Reactivare în cele 60 de zile:** colaborarea continuă, dar numai cu acordurile **încă valabile** și numai dacă verificarea profesională e **încă valabilă**. Ambele sunt verificate la fiecare apel, ca înainte. Un acord retras între timp rămâne retras.
- **Închisă** (după 60 de zile):
  - Profesionistul nu o mai vede și nu o poate șterge. Datele clientului nu se șterg automat.
  - Clientul le citește, le exportă sau le șterge el (`leave`).
  - Nu mai sunt permise acorduri noi sau mese marcate noi (`link_closed`). Retragerea și ștergerea unei mese marcate merg în continuare.
  - **Nu se redeschide niciodată.** O colaborare nouă începe doar printr-o invitație nouă, acceptată de client, cu acordurile date atunci. Colaborarea închisă rămâne separată.
- Starea se calculează la fiecare citire, deci **nu e nevoie de niciun job programat**.
  - Singurul moment în care „închisă” ar putea redeveni „activă” e o plată nouă.
  - Trigger-ul `tokens_pro_settle` scrie `closed_at` **înaintea** noii plăți, în aceeași tranzacție. Dacă trigger-ul eșuează, plata nu se scrie: webhook-ul răspunde 500 și Stripe reîncearcă.
  - `closed_at` nu se mai poate schimba (`pro_links_closed_guard`), nici măcar de server.
- **Notificări:** doar în aplicație, în 14 limbi.
  - Clientul le vede pe pagina specialistului.
  - Profesionistul le vede pe ecranul Pro inactiv (`GET ?view=lapse`) și pe pagina principală.
  - **Nu se trimite niciun e-mail:** aplicația nu are un expeditor de e-mailuri.

## Ordinea pe TEST

01 → 02 → 03, numai pe proiectul „meal-planner-preview”. **Niciodată pe „Planificator Mese”.**

Rollback-ul ar redeschide pentru profesionist colaborările închise de P3, de aceea refuză să ruleze cât timp există închideri înregistrate, cu excepția cazului în care operatorul confirmă în aceeași sesiune cu `set mp.p3_rollback_reopen = 'yes';`. Dacă între timp a pornit o colaborare nouă pe aceeași pereche, rollback-ul se oprește fără să schimbe nimic: întâi trebuie luată o decizie despre acele legături.

## Remedieri după review-ul independent (22.12.2026)

- `pc_end`: profesionistul nu mai poate șterge o colaborare ajunsă la 60 de zile, chiar dacă închiderea nu a fost încă înregistrată de o plată (ștergerea ar fi distrus datele clientului).
- `pc_export`: după închidere, profesionistul nu mai vede acordurile curente ale clientului.
- `04-rollback.sql`: refuză să redeschidă închiderile fără confirmare explicită.
- Trecerea Pro → Premium în portal (sau schimbarea e-mailului pe un rând Pro) nu mai șterge istoricul Pro: rămâne un rând Pro încheiat la momentul schimbării, deci colaborările primesc cele 60 de zile de la schimbare, nu se închid imediat.
- `04-rollback.sql` poate fi rulat de două ori.
