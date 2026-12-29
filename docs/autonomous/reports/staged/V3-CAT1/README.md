# V3-CAT1 — catalogul profesional în Meal Planner Pro

## Regula

- Catalogul (alimente și rețete Pro) stă în baza de date, separat de cele 701 rețete tradiționale și de planificatorul Premium.
- În **ciornă** intră numai fișe `DATA_VALIDATED`. La **client** ajung numai fișe aprobate de oameni, exact versiunea aprobată. Regula e în baza de date (`pc_publish`), nu în pagină.
- Totalurile unei mese se calculează în baza de date din fișe. Ce trimite browserul se ignoră. O valoare necunoscută face totalul necunoscut, nu mai mic.
- Aprobarea cere trei roluri: cititor (toate cele 14 limbi), om care a gătit proba (numai la rețete) și profesionist în nutriție. Verificarea AI nu ține loc de niciuna.
- Un verificator e înscris de un registrator și confirmat de alt om. Fondatorul numește registratori, dar nu semnează conținut.
- Fiecare decizie intră într-un jurnal înlănțuit prin hash, care nu se modifică și nu se șterge.
- Fișele fictive (`test-…`) există numai când `environment = 'test'`, se văd numai din conturi la adrese rezervate (`example.*`, `.test`) și ajung numai la astfel de clienți. În producție nu pot fi nici salvate.

## Unde

| Loc | Rol |
|---|---|
| `02-migration.sql` | 8 tabele cu RLS și fără acces direct, funcțiile `pc_cat_*`, `pc_valid_meals` / `pc_save_plan` / `pc_publish` extinse |
| `api/pro-catalog.js`, `api/_lib/proCatalog.js` | API-ul, cu sesiunea utilizatorului; niciodată cu cheia de serviciu |
| `public/cont/pro/catalog/`, `public/js/pro-catalog*.js` | pagina: alimente, rețete, verificare, echipă; 14 limbi |
| `public/js/pro-dash.js`, `pro-client.js` | planul și pagina clientului |

## Oprire separată (fără efect asupra Premium și Pro)

1. Imediat, fără publicare de cod: `select public.pc_cat_switch(false);` (rol de serviciu).
2. La nivel de aplicație: scoate `catalog` din `MP_FEATURES` și republică. API-ul răspunde 404, iar legăturile dispar.
3. Mesele din catalog deja aflate în planuri rămân cu nume și totaluri. Nu se pot publica altele noi cât timp e oprit.

## Ordinea publicării

1. `01-precheck-readonly.sql`: ambele numărători `plans_with_items` și `plain_meals_that_would_be_refused` trebuie să fie 0 prima dată.
2. Copie de siguranță / PITR notată (ora).
3. `02-migration.sql` (se poate rula de două ori).
4. `03-postcheck-readonly.sql`: toate coloanele `true`.
5. Codul cu `MP_FEATURES` fără `catalog`; verificare că Pro merge ca înainte.
6. Fondatorul: un singur rând în `pro_catalog_founder`, pus de proprietar din SQL.
7. Importul fișelor (`pc_cat_import`), apoi `pc_cat_switch(true)`, apoi `catalog` în `MP_FEATURES`.

`05-TEST-only.sql` se rulează **numai** pe `meal-planner-preview`. Refuză o bază cu colaborări ale unor conturi reale.

## Rollback și restaurare

- `04-rollback.sql` readuce cele trei funcții exact ca înainte și șterge tabelele catalogului, **inclusiv jurnalul aprobărilor**. Întâi exportă `pro_catalog_journal`, `pro_catalog_decision_objects` și `pro_catalog_items`.
- Mesele din catalog dispar din ciorne; în planurile publicate rămân numele și totalurile.
- După o restaurare: `03-postcheck`, apoi pagina „Echipa de verificare” recalculează lanțul și spune dacă e întreg.

## Monitorizare

- Erorile neașteptate apar în logurile Vercel cu prefixul `[pro-catalog]`. Refuzurile normale (4xx) nu se scriu ca erori.
- De urmărit: răspunsuri 5xx la `/api/pro-catalog`; jurnal rupt (`broken_at`).

## Date personale

- Identitatea verificatorului stă separat de jurnal; jurnalul nu are nume. La ștergerea contului identitatea se șterge, iar jurnalul rămâne valid.
- Exportul contului include `professional_catalogue` (numai datele proprii).
- Fișierele de identitate nu se încarcă: browserul trimite doar amprenta SHA-256.

## Licențe

- Valorile Ciqual 2025 (Anses, CC BY 4.0) cer atribuire: linia sursei apare la fiecare fișă și la client.
- Datele catalogului nu se află în acest depozit public.

## Teste

- `tests/account/pro-catalog-db.test.mjs`, `pro-catalog-review-db.test.mjs`: baza de date (PGlite).
- `tests/account/pro-catalog-ui.test.mjs`: API și pagini, 14 limbi.
- `node scripts/dev/run-catalog-e2e.mjs`: tot fluxul în Chrome (desktop și lățime de telefon) și Edge, cu API-ul real și bază locală.
- 3.500 de fișe (PGlite): căutarea sub 0,5 s.
- Pe TEST (29.12.2026, baza reală + API-ul de pe Preview): două sesiuni simultane. Salvări în același moment, fără pierderi; publicare și retragere suprapuse de 4 ori, în ambele ordini; jurnal intact.
