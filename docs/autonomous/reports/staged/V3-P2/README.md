# V3-P2: mai multe ocupații pe profesionist, plafonul de permisiuni (STAGED, NERULAT)

Spec: `docs/ai/PRO_V3_EXTENDED_SPEC.md` §3. Plan: `docs/ai/PRO_V3_PLAN_ADAPTARE_F2_F5.md` (A1, A2).

**Nimic de aici nu a rulat pe Supabase.** Singura rulare a fost locală, pe PostgreSQL în memorie (PGlite), fără rețea.

| Fișier | Ce e |
|---|---|
| `01-precheck-readonly.sql` | Doar SELECT. Confirmă că C1, F1, F2 și F3 sunt aplicate și că P2 încă nu. |
| `02-migration.sql` | Migrația: aditivă, atomică, se poate rula din nou |
| `03-postcheck-readonly.sql` | Doar SELECT, cu rezultatele așteptate notate în fișier |
| `04-rollback.sql` | Anulează exact migrația. Readuce identic cele 7 funcții F3 pe care P2 le schimbă (pc_pro, pc_has, pc_link_view, pc_pro_card, pc_revoke, pc_home, pc_client), cu drepturile lor din F3. Generat de `build.mjs` din textul V3-F3. |
| Testele locale | `node --test tests/account/pro-occupations-db.test.mjs tests/account/pro-occupations-api.test.mjs` (baza de date, apoi API-ul peste ea). Revizia 8. |
| `build.mjs` | Generatorul: copiază din migrația V3-F3 funcțiile pc_revoke, pc_home și pc_client cu cele două schimbări P2, apoi scrie `04-rollback.sql`. Rulare: `node docs/autonomous/reports/staged/V3-P2/build.mjs <worktree integrare/v3>/docs/autonomous/reports/staged/V3-F3/02-migration.sql`. Se oprește dacă textul F3 nu mai are forma așteptată. |

**Ordinea pe proiectul TEST (P3, doar cu aprobarea ta, rulată de tine):** C1 → F1 → F2 → F3 → P2. Pentru fiecare: 01 → 02 → 03. Înainte de fiecare Run, verifică numele proiectului în bara de sus. **Niciodată pe „Planificator Mese” (producția).**

**Regula de tranziție A1** se aplică doar profilurilor verificate care există **în momentul primei rulări** (tabela `pro_legacy_a1`, scrisă o singură dată). V3-P2 se pune în producție **numai împreună cu API-ul P2**, care scrie ocupațiile. Singur, ar lăsa fără funcții de client orice profesionist verificat după migrație.

**Rollback, apoi o nouă rulare:** rollback-ul șterge și instantaneul A1. O nouă rulare face un instantaneu **nou**, care include profilurile verificate între timp. Înainte de rollback, păstrează rezultatul `select user_id from public.pro_legacy_a1;` (scrie și în antetul `04-rollback.sql`).

**Ordinea față de comutator (important):** întâi migrația, apoi imediat `occupations` în `MP_FEATURES`. Între cele două nu aproba niciun profil: cu migrația pusă și comutatorul oprit, un profil verificat atunci poate plăti, dar nu are acces la clienți. Niciodată comutatorul înaintea migrației: conturile Pro, exportul lor și panoul de administrare ar răspunde 503.

**Revizia 8 (după review-ul independent):** limita de 20 de documente și cea de 5 ocupații nu mai numără ce nu se poate șterge niciodată (documentele din spatele dovezilor decise, ocupațiile respinse); plafoane fixe 100 și 15. Reînnoirea unei ocupații prelungește și valabilitatea profilului.

**Deciziile se iau doar din panoul de administrare,** nu din SQL Editor: acolo lipsește rolul serverului și prelungirea profilului e refuzată.

**Reviziile 6 și 7 (cerute de API-ul P2):** profesia `other`; decizia administratorului primește versiunea văzută (`p_expected_updated_at`); jurnalul de deschidere a documentelor (`pro_document_access_log`); limita de documente crește de la 5 la 20, pentru că dovezile decise nu se mai pot șterge și reînnoirea anuală s-ar bloca. Rollback-ul readuce limita 5; documentele deja încărcate rămân.
