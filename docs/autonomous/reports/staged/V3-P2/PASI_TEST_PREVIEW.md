# Pro extins: pașii pentru Supabase TEST și Vercel Preview

Doar proiectul **meal-planner-preview** (`patjphdnbcmryvugjewe`) și ramura `preview/factory-v3-2026-12-01`. Nimic pe producție.

| Pas | Cine | Ce |
|---|---|---|
| 1 | tu | În Supabase, deschizi proiectul **meal-planner-preview** (verifici numele în bara de sus), SQL Editor, rulezi `00-stare-TEST-readonly.sql`. Îmi trimiți tabelul. |
| 2 | tu | Pentru fiecare migrație cu `aplicata = false`, în ordinea din tabel: `01` → `02` → `03`. Te oprești la prima eroare sau la primul rezultat diferit de cel scris în fișier. V3-P2 e ultima. |
| 3 | eu, cu aprobarea ta | Vercel, doar pentru această ramură de Preview: `MP_FEATURES` devine `accounts,pro,occupations,household,sync`. Imediat după pasul 2; între ei nu se aprobă niciun profil. |
| 4 | eu, cu aprobarea ta | Push pe ramura de Preview (include și F2–F5, care nu sunt încă acolo). |
| 5 | eu | Testul cap-coadă în browser, cu conturi sintetice: profesionist → client → administrator. Codurile de conectare ajung pe adrese pe care le controlezi tu. |

**Întoarcere:** scoți `pro` și `occupations` din `MP_FEATURES` (doar ramura de Preview), republici, apoi rulezi `04-rollback.sql`. Profesioniștii care nu au acum acces complet (suspendați, respinși, doar nivel general) revin în așteptare, nu primesc accesul înapoi. După aceea poți porni din nou `pro`.
