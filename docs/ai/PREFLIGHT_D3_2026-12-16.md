# Preflight D3 pe Supabase TEST (16.12.2026)

Doar citire. Nu s-a aplicat nimic, nu s-a scris nimic în bază, nu s-a făcut niciun commit, push sau deploy.

## Constatarea principală

**V3-D3 și V3-E1 sunt deja aplicate pe Supabase TEST din 14.12.2026.** Le-am aplicat atunci prin editorul SQL, în baza autorizării generale pentru V3; aplicarea e consemnată în `INTEGRARE_V3_2026-12-12.md` §3l și §3m. Preflight-ul de azi verifică starea existentă față de fișiere. Nu pregătește o aplicare nouă.

## 1. Identitatea proiectului

| Ce | Valoare |
|---|---|
| Nume | `meal-planner-preview` (organizația BucosAlexandru's Org, plan Free) |
| Project ref | `patjphdnbcmryvugjewe` |
| Postgres | 17.12 (baza `postgres`) |
| Producția | alt proiect: `hwbzbidorkwtyvirozho` |
| Vercel | `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` au intrări separate pentru Preview și pentru Production. `MP_FEATURES=accounts,pro,household,sync` există doar pe ramura `preview/factory-v3-2026-12-01`. Pe Preview nu există `OPENAI_API_KEY`. Valorile nu au fost decriptate. |

Dovada practică că Preview-ul folosește TEST: conturile de test (`lifetime@example.test`, `v3-member-1@example.test`) există doar în TEST, iar logarea lor pe Preview funcționează.

Notă: interfața Supabase scrie „main / Production” lângă numele proiectului. Asta e ramura implicită a proiectului TEST, nu producția site-ului.

## 2. E1 + istoricul migrațiilor

- Tabela `supabase_migrations.schema_migrations` **nu există**: migrațiile V3 au fost rulate din editorul SQL, nu cu CLI-ul. Prin urmare, reconcilierea s-a făcut pe obiecte, nu pe istoric.
- C1 este prezentă (`tokens.tier`).
- E1: 7 tabele `household*`, toate cu RLS și câte o politică `hh_read` (SELECT, authenticated).
  - 31 de funcții `hh_*`; anon nu poate rula niciuna.
  - authenticated poate rula exact cele 23 de intrări publice.
  - Toate funcțiile SECURITY DEFINER au `search_path` fixat.
- **Corpul funcțiilor în bază = fișierul local:** amprenta md5 a celor 31 de corpuri `hh_*` este `fd040f04…` atât în bază, cât și în `V3-E1/02-migration.sql`. Nu există funcții supraîncărcate în plus.

## 3. Migrația D3

| | |
|---|---|
| Fișier | `docs/autonomous/reports/staged/V3-D3/02-migration.sql` |
| SHA-256 | `b56add69cc5807952a91d362770652a97d96442bc6d44d8f7b8cc0ca0ea381ad` (identic cu cel consemnat la aplicare) |
| Tabele | `sync_state`, `sync_imports`, `sync_items`, `sync_plan`, `sync_weeks`, `sync_versions`. Toate cu `on delete cascade` față de `auth.users` și limite de mărime (32 KB pe plan, 160 / 400 de caractere). |
| Funcții | 8; corpurile din bază = fișierul (md5 agregat `35938343…`) |
| RLS | activ pe toate 6 tabelele; o singură politică `sync_own` (SELECT, `user_id = auth.uid()`) |
| Privilegii | anon: nimic. authenticated: doar SELECT pe tabele și EXECUTE doar pe `sync_pull`, `sync_push`, `sync_undo_import`. |
| Operațiuni distructive | **niciuna asupra datelor existente**. Doar `create … if not exists`, `create or replace function` și `drop policy if exists sync_own`, cea din urmă numai pe tabelele proprii, înainte de recreare. Rulează într-o singură tranzacție și poate fi rulată din nou. |
| Date acum în TEST | 1 cont cu sincronizare: 1 plan, 1 săptămână, 3 versiuni, 2 importuri (unul anulat), 0 itemi |

## 4. Funcțiile SECURITY DEFINER

- **D3:** cele trei intrări folosesc doar `auth.uid()`; niciun id de utilizator nu vine din cerere.
  - Funcțiile care primesc un `p_user` (`sync_next_rev`, `sync_keep_version`) nu pot fi rulate de authenticated.
  - Scrierea cere Premium (`sync_premium`).
  - `search_path` este fixat (`public, pg_temp`).
- **E1:** fiecare intrare își ia gospodăria din `hh_me()`, adică din `household_members where user_id = auth.uid()`.
  - Orice id primit (`p_id`, `p_invite`, `p_user`) e filtrat suplimentar cu `household_id = m.household_id`.
  - Rolul (admin) și Premium-ul administratorului sunt verificate în bază.
  - `hh_finalize(p_household, …)` primește un id de gospodărie, dar nu poate fi rulată de authenticated.
- **Probă în bază**, ca un cont de test din afara gospodăriei (`v3-premium-1@example.com`), în tranzacție anulată, doar citire:
  - vede **0** rânduri `sync_*` și **0** rânduri `household*`;
  - `sync_pull(0)` îi întoarce doar propriul id, fără planul Anei;
  - nu are drept de INSERT/UPDATE direct și nu poate rula `sync_next_rev` sau `hh_finalize`.
- **Security Advisor (TEST):** 0 erori și 35 de avertismente.
  - 26 de avertismente sunt „signed-in users can execute SECURITY DEFINER”: cele 23 `hh_*` + 3 `sync_*`. Acestea sunt intenționate, fiind singura cale de scriere.
  - 8 avertismente sunt `search_path` nefixat. Trei sunt ale noastre (`hh_fail`, `sync_fail`, `sync_slots_ok`), dar acestea nu sunt SECURITY DEFINER și nu citesc tabele. Celelalte cinci sunt funcții de trigger `v3_*` din F1/F2.
  - Un avertisment rămâne neclasificat: nu l-am deschis.
- **Observație** (nu e eroare): comentariul din `sync_premium` spune „email verificat”, dar funcția nu verifică `email_confirmed_at`. Logarea se face numai cu cod trimis pe e-mail, deci e-mailul e verificat prin construcție. Dacă apare vreodată login cu parolă sau schimbare de e-mail fără confirmare, regula trebuie întărită.

## 5. Postcheck, revenire, amprente

| Fișier | SHA-256 |
|---|---|
| `V3-D3/01-precheck-readonly.sql` | `40dbad0d…60a9ba7b` (complet: `40dbad0df91a2bce55ebcaeeccfb7ac83391c902e77d14a69211c879694ae0c3`) |
| `V3-D3/02-migration.sql` | `b56add69cc5807952a91d362770652a97d96442bc6d44d8f7b8cc0ca0ea381ad` |
| `V3-D3/03-postcheck-readonly.sql` | `7c03b0d5f87ab164fef82930ab60a67c6acb2f1deee5e50e8989390e99a8d360` |
| `V3-D3/04-rollback.sql` | `72a729f9ba779a292efe0a478ddf7dae6ef8e683b0f50811ff401e9579b73a74` |

- **Postcheck:** `03-postcheck-readonly.sql`, plus cele trei interogări de azi (mai jos). Pe TEST rezultatul este cel așteptat.
- **Plan de revenire:**
  1. Scoate `sync` din `MP_FEATURES` pe ramura de Preview, ca să nu mai scrie nimeni. Ruta `/api/sync` răspunde atunci 404, iar pagina oprește sincronizarea.
  2. Rulează `04-rollback.sql`. Este o tranzacție care șterge cele 8 funcții și cele 6 tabele `sync_*`.
  3. ⚠ Se pierd datele sincronizate pe server. Ce ține fiecare browser local rămâne neatins.
  4. E1 nu depinde de D3 și rămâne.

## 6. Preview-ul pe care îl vezi

- Deployment-ul curent al ramurii `preview/factory-v3-2026-12-01` este `dpl_DGGCdvFNL4GbvfcZekdzQ195eKt2` (READY), commit `17200a360f`. Acesta e și vârful ramurii pe GitHub.
- Între `integrare/v3` și acest commit nu există nicio diferență în `public/js`, `public/css`, `api` sau `tests`.
- Fișierele servite **acum** de Preview au aceeași amprentă SHA-256 ca fișierele locale: `household-dash.js`, `household-layout.js`, `household-strings.js`, `household.css`.

## 7. Free / Premium la sincronizare (fără nicio modificare)

**Concluzie: limitarea la Premium este o alegere de implementare, nu o decizie aprobată explicit.**

- Spec V3 §1.2 se numește „Utilizatorul cu cont (Free cont / Premium)”. Acolo, „istoric nelimitat sincronizat” și „favorite… sincronizate” nu sunt marcate Premium; e marcat doar „PDF complet (Premium)”.
- Q1 spune: „Contul e necesar pentru salvare pe server, sincronizare…”.
- Implementarea (§3m din raportul de integrare) a ales „Doar cu Premium” fără o decizie consemnată.

| | Free fără cont | Free cu cont (azi, în cod) | Premium (azi, în cod) |
|---|---|---|---|
| Planner, plan, favorite, cămară, 👍/👎 | local, în browser | local, în browser | local + în cont, pe toate dispozitivele |
| Istoric | ultimele 4 săptămâni, local | 4 săptămâni, local | nelimitat, în cont |
| Ce e deja salvat în cont | – | se poate citi (de ex. după expirarea Premium) | citire + scriere |
| Import din browser + anulare (30 de zile) | – | nu (fără scriere) | da |
| Gospodărie | – | poate fi membru invitat; scrie doar cât timp un administrator are Premium | poate crea și administra |
| Card „Sincronizare” | – | „doar citire” | stare, ultima sincronizare, import |

Dacă decizi ca sincronizarea să fie și pentru Free cu cont, schimbarea e mică: o linie în `sync_push` (`sync_premium()`), plus textele și testele. Ar însemna însă o migrație nouă pe TEST, care se aplică doar cu aprobarea ta.

## Anexă: interogările de azi (toate doar citire)

1. Identitate și obiecte: tabele, RLS, politici, privilegii, funcții cu `prosecdef` / `proconfig` / `has_function_privilege`, numărul de rânduri.
2. `md5(prosrc)` pe fiecare funcție `sync_*` / `hh_*`, agregat și comparat cu un script local care extrage corpurile din fișierele SQL.
3. Probă RLS: `begin; set local role authenticated; set_config('request.jwt.claims', …, true); select …; rollback;`.
