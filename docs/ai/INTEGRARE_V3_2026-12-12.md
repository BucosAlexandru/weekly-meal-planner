# Integrarea V3: demo + machete + factory într-un singur produs

**Data:** 12.12.2026 · **Ramura:** `integrare/v3` (locală, fără push) · **Bază:** planul aprobat `PLAN_IMPLEMENTARE_V3_2026-12-11.md` (inclusiv §10, standardul de calitate).

Cerința proprietarului, 12.12.2026: „trebuie sa tii homepage si interfata asa cum este si faci ceea ce a fost propus in demo, mock plus factory intr-un singur produs, verificat, testat. local dupa global … tot ce ne-am propus inseamna tot … 100% … usor usor sa le punem cap la cap si sa le aplicam iar dupa cand o sa fie bune sa le pune in preview sa le testam si sa vedem ca dupa daca merg in productie.”

## 1. Regula de bază

- **Homepage-ul și interfața rămân cum sunt.** Funcțiile noi intră doar în locurile existente (caseta „Ai plătit deja? Deblochează”, panoul rețetei, lista de cumpărături, exportul), sau pe pagini noi, separate, aprobate prin machete. Nicio schimbare de aspect pe homepage. Garda automată: homepage-ul generat pe `integrare/v3` se compară cu cel de pe `main`.
- **Ordinea:** local → Preview (cu servicii de test, fără Supabase/Stripe/OpenAI live) → producție. Fiecare trecere se face doar cu aprobarea ta.
- **„Local după global”** se aplică în două sensuri: (1) **codul** pornește local, apoi pe Preview, apoi global în producție; (2) **bugetul și magazinele** pornesc cu Iașiul, apoi România (București, Cluj-Napoca), apoi restul lumii prin §5.8 (OpenStreetMap, decizie deschisă).

## 2. Ce se pune cap la cap

| Sursa | Ce conține | Stare | Unde intră |
|---|---|---|---|
| `main` (producție) | site-ul live, Crăciunul (XMAS-001), rotațiile săptămânale | live | baza |
| Factory V2 (`preview/factory-v3-2026-12-01`) | **93 de task-uri DONE** (PDF, cămară, resturi, gust, istoric, undo, gospodărie de porții, alergeni, securitate, GDPR, plăți, e-mail, UI, QA), toate pe Preview, niciunul în producție | testat pe Preview | Faza B (lansarea V2) |
| Factory V2, BLOCKED (6) | ACC-004 FAQ + data de final pentru deblocarea veche · UX-005 👍/★ · GDPR-004 pagini legale + formular de ștergere · RT-003 evaluări publice · SEC-007 limită durabilă de cereri · PDF-006 PDF în arabă | blocate de decizii sau de jurist | B4 (GDPR-004), C (ACC-004, SEC-007), D5 (UX-005, RT-003), B (PDF-006 dacă se deblochează) |
| Demo-ul alergeni (Preview) | filtrarea celor 14 alergeni UE | doar pe Preview | rămâne pe Preview până la evaluarea de risc a alergenilor |
| Machetele V3 aprobate | cont/profil/login, dashboard utilizator, gospodărie, dietolog, antrenor, buget și coș | aprobate 10–11.12 | Fazele C–G |
| Macheta Homepage V3 | — | **nu se implementează** | nicăieri |

## 2b. Modelul de abonament (proprietarul, 12.12.2026)

„varianta de acum sa ramana pentru familii insa sa punem acelasi stil de "logare" cu codul de 6 cifre sa fie pentru toti, iar varianta pro … pentru antrenori si etc.”

- **Premium (persoane și familii):** abonamentul de azi, neschimbat ca ofertă.
- **Pro (profesioniști: antrenori, dietologi, medici):** abonament separat, nou (faza F), cu produs și preț Stripe propriu. Prețul propus de proprietar: „undeva la 10 euro” (12.12.2026; perioada, presupusă lunară, de confirmat).
- **Ce se vede azi pe Preview** (verificat din captura proprietarului, 12.12.2026): doar REC-001 din V2 („Recover Pro on this device”, pasul 2 din 2). Contul, profilul și secțiunea Pro din V3 **nu sunt încă construite**: există doar ca machete aprobate. Codul nu sosește pentru că SMTP-ul nu e configurat pe proiectul Supabase de test (OP-13 în așteptare) și, în plus, Mailtrap Sandbox nu livrează în căsuțe reale. Răspunsul anti-enumerare („dacă … are Pro”) ascunde și cazul în care e-mailul nu are o plată în baza de test. Eticheta „Pro” din casetă e greșită pentru familii și se schimbă.
- **Intrarea pentru toți:** e-mail + cod de 6 cifre, fără parolă. Caseta veche rămâne pe homepage până când SMTP-ul de producție funcționează și aprobi schimbarea. Textul casetei noi nu va spune „Pro” pentru familii, ci ceva de tipul „Intră în contul tău”.
- **SMTP:** test = Mailtrap (OP-13, deja creat). Producție (OP-16): propunerea e platforma Zoho pe care o folosește deja proprietarul (ZeptoMail sau SMTP-ul Zoho Mail pe un plan plătit), de confirmat.

## 3. Pașii, în ordine (fiecare: local → teste → Preview → aprobare → producție)

1. **B1, reconcilierea** (în curs, 12.12): `main` unit cu ramura V2 pe `integrare/v3`. Singurul conflict în cod: importurile din `app.js` (rezolvat: ramura V2 conține deja Crăciunul). Restul conflictelor erau fișiere generate, refăcute prin `npm run build`. Verificări: CI complet local, `npm test`, numărătorile de pagini, garda homepage.
2. **B2:** Cypress verde (QA-007/QA-008) pe ramura unită.
3. **B3–B6:** migrația SEC-005 pe Preview, paginile legale, rotirea secretului, release-ul cu comutatoarele V2. Aici e nevoie de tine (migrații, webhook, telefon real).
4. **C:** conturile (cod de 6 cifre pe e-mail, fără parolă), legarea plăților vechi, export și ștergere. Are nevoie de SMTP (OP-13/OP-16) și de textele juristului.
5. **D:** profilul, dashboard-ul, sincronizarea, feedbackul privat = MVP-ul V3.
6. **E:** gospodăria. **F:** pilotul Pro (dietolog, antrenor). **G:** buget și coș, Iași → România → global.

Fiecare pas trece prin lista de predare din §10.8 a planului. Nimic nu sare peste Preview.

## 3b. Rezultatul B1 (12.12.2026, local, necomis)

| Verificare | Rezultat |
|---|---|
| Unirea `main` → `integrare/v3` | 173 de conflicte: 1 în cod (`app.js`, importuri, rezolvat cu versiunea V2, care include deja Crăciunul), 172 în fișiere generate (luate din `main`, apoi refăcute prin build) |
| `npm run build` | OK |
| Numărul de pagini (`verify-corpus-counts`) | OK: 10.767 pagini, 10.766 URL-uri |
| Ghilimele curbe în `recipes.js` | 0 |
| `node --check` pe `api/` (14 fișiere) | OK |
| Chei `sk_live_` / service role în cod | niciuna (singura potrivire e un regex din `scripts/factory/gate.mjs`) |
| `npm test` | **1 suită pică, existentă deja pe ramura V2** (nu vine din unire): `tests/i18n/fourteen-languages.test.mjs` găsește 7 texte doar într-o limbă în `app.js` (dictare, erori PDF, „Manage subscription”, „Switch account”). Registrul `I18N_AUDIT_2026-12.md` le avea pe numerele de linie de dinainte de demo-ul alergeni (10.12), care a mutat liniile. Corect: cele 7 texte traduse în 14 limbi, nu doar numerele de linie actualizate. |
| **Garda homepage** | **Nu e identic.** Cele 15 homepage-uri diferă de producție într-un singur loc: caseta „Ai plătit deja? Deblochează” e înlocuită de „Recuperează Pro pe acest dispozitiv” (REC-001, 2 pași, cod pe e-mail). REC-001 are nevoie de SMTP (OP-13), deci fără el caseta nouă nu ar funcționa. |
| Cypress | încă nerulat pe ramura unită (pasul B2) |
| Finaluri de rând | pe Windows, `core.autocrlf=true` strică testele care citesc sursa; copia de lucru a fost readusă la LF, ca în CI |

## 3c. Pachetul V3-C1: fundația conturilor (12.12.2026, local, necomis)

| Ce | Unde | Stare |
|---|---|---|
| Comutatoare (`MP_FEATURES=accounts,pro`), oprite implicit | `api/_lib/features.js` | gata, testat |
| Logare cu cod pentru oricine (`purpose:'account'`), doar cu comutatorul pornit; REC-001 neschimbat | `api/verify-access.js` | gata, testat |
| API cont: profil, chestionar Premium (pașii 1, 2, 4; pasul 3 alergii ascuns până la C3), chestionar Pro (4 pași + trimitere la verificare), setări, consimțăminte, ieșire de pe toate dispozitivele | `api/account.js` | gata, testat offline |
| Rutarea după logare (spec §10.3), inclusiv Pro plătit **după** verificare | `api/_lib/accountRoute.js` | gata, testat |
| Schema: `profiles`, `professional_profiles`, `consents`, `subscriptions`, `tokens.tier` (Premium/Pro), RLS + gărzi (un Pro nu se poate auto-verifica) | `docs/autonomous/reports/staged/V3-C1/` (01 precheck, 02 migrație, 03 postcheck, 04 rollback) | **staged, neaplicat** |
| Teste RLS pe PostgreSQL real în memorie (PGlite, dependență doar de dezvoltare), cu verificare prin mutații: scoaterea RLS / gărzii / revoke face testele să pice | `tests/account/rls.test.mjs` | 8/8 |
| Teste API | `tests/account/account-api.test.mjs` | 15/15 |
| Suita completă | `npm test` | 705/706; singurul eșec e cel existent deja (I18N, §3b) |

**Nu e încă făcut (pachetele următoare):** ecranele (logare, chestionare, dashboard-uri) în 14 limbi, după machetele aprobate; plata Pro (~10 €) pe Stripe test + webhook-ul care scrie `tier='pro'`; încărcarea documentelor Pro (Supabase Storage privat); panoul tău de verificare Pro; exportul și ștergerea contului extinse; cele 7 texte I18N. Verificarea pe Preview cere migrația aplicată de tine pe proiectul de test și SMTP.

## 3d. Pachetul V3-C2-UI: caseta de cont și chestionarele (12.12.2026, local, necomis)

| Ce | Stare |
|---|---|
| Comutator la build: fără `accounts` → caseta de producție, **identică byte cu byte** pe cele 15 homepage-uri (verificat cu `git hash-object` față de `origin/main`); cu `accounts` → caseta „Contul tău” | gata |
| `public/js/account.js` + `account-strings.js` (14 limbi) + `public/css/account.css`, încărcate doar cu comutatorul pornit | gata |
| Chestionare în fereastră peste pagină (aspectul homepage-ului nu se schimbă), ecrane: alegere, Premium 4 pași, Pro 5 pași, în verificare, respins, plată Pro (~10 €, „în curând”), reînnoire, „Ce știe aplicația despre tine” | gata |
| Teste UI | 20/20 (inclusiv regresia de mai jos) |
| Test în browser (server local de test, fără Supabase): logare cu cod greșit/bun, sesiune păstrată la reîncărcare, chestionar Premium complet, „Înapoi”, Escape, ieșire; Pro complet în **arabă pe telefon** (375 px); client vechi → Premium activ fără plată | trecut; 0 erori în consolă |
| Bug-uri găsite și reparate în browser | (1) după o eroare, bifele/câmpurile se ștergeau → păstrate (test de regresie); (2) focusul se pierdea la închiderea ferestrei → revine pe butonul casetei; (3) pe telefon fereastra ieșea din ecran (lățime fără padding) → `box-sizing`; (4) `lastmod` fals în sitemap pentru homepage-uri → readus la datele din producție |
| **Test vechi blocat:** `tests/planner/pro-recovery.test.mjs` AC3 cere caseta REC-001 pe homepage, contrar deciziei din 12.12 (caseta veche rămâne). Modificarea lui a fost blocată de regula „nu modifica testele existente fără aprobare” → **așteaptă aprobarea proprietarului**. Înlocuitorul propus e mai strict (nicio casetă REC-001/V3 cu comutatorul oprit; garda byte-cu-byte e în `tests/account/account-ui.test.mjs`). | în așteptare |

## 3e. Pachetul V3-F-PAY: plata Pro pe Stripe test (12.12.2026, local, necomis)

| Ce | Stare |
|---|---|
| `api/pro-checkout.js`: Checkout Pro doar pentru un Pro **verificat**, cu sesiune validă; e-mailul vine din sesiune, prețul din `STRIPE_PRICE_PRO` (niciodată din cerere); refuză dublarea abonamentului; fără preț configurat → 503 explicat | gata, 6 teste |
| `api/create-checkout-session.js`: checkout-ul Premium refuză prețul Pro chiar dacă ar fi pus din greșeală în allowlist | gata, testat |
| `api/stripe-webhook.js`: abonamentul pe prețul Pro scrie `tier='pro'`; Premium se scrie **exact ca înainte** (fără cheia `tier`); un Pro nu preia niciodată un rând Premium făcut de mână (verificat prin mutație) | gata; cele 135 de teste de securitate existente trec neschimbate |
| Ecranul „Profilul tău Pro e verificat” cu butonul de plată, în 14 limbi; urmează doar URL-uri `https://checkout.stripe.com/` | gata, testat în browser |
| Suita completă | 736/737 (eșecul rămas: testul I18N existent) |

### Ce faci tu ca să vezi plata Pro pe Preview (o singură dată, în ordinea asta)

1. **Supabase, proiectul de TEST:** rulezi `docs/autonomous/reports/staged/V3-C1/01` → `02` → `03` (migrația conturilor și `tokens.tier`).
2. **SMTP pe Supabase TEST** (OP-13): ca să primești codul pe e-mail.
3. **Stripe, modul TEST:** creezi produsul „Meal Planner Pro”, preț lunar recurent (~10 €), și copiezi id-ul prețului (`price_…`).
4. **Vercel, doar mediul Preview:** `STRIPE_PRICE_PRO=<id-ul de test>` și `MP_FEATURES=accounts,pro`. Producția rămâne neatinsă (fără aceste variabile). **Dacă schimbi vreodată prețul Pro:** pui id-ul vechi în `STRIPE_PRICE_PRO_PREVIOUS` (mai multe, separate prin virgulă) înainte de a schimba `STRIPE_PRICE_PRO`. Altfel, abonații rămași pe prețul vechi ar fi trecuți la Premium de următorul eveniment Stripe.
5. Webhook-ul Stripe de test trebuie să trimită la Preview evenimentele deja folosite (`checkout.session.completed`, `customer.subscription.*`, `invoice.*`).
6. Pentru verificarea unui Pro de test (până există panoul tău): în Supabase TEST, `professional_profiles.status = 'verified'` pentru contul de test.

## 3f. Pachetul V3-F-ADMIN: panoul de verificare a profesioniștilor (12.12.2026, local, necomis)

| Ce | Stare |
|---|---|
| `api/admin-pro.js`: listă pe stări (de verificat / verificați / respinși / neterminați), aprobare, respingere cu motiv, retragerea verificării; acces doar pentru e-mailurile din `ADMIN_EMAILS` (setat de tine în Vercel, nicio adresă în cod), după logarea normală cu cod; oricine altcineva primește același 404 | gata, 7 teste |
| Migrația staged `V3-F1`: jurnal `pro_reviews` (cine, când, de ce), doar adăugare, invizibil pentru utilizatori; funcția `v3_pro_review` scrie decizia și jurnalul **în aceeași tranzacție**, doar din starea așteptată (două decizii simultane nu se pot suprapune); reverificare la 12 luni (D-6) | gata, 6 teste pe PostgreSQL |
| Pagina `/admin/pro/`: nelistată, `noindex`, fără referrer, în afara sitemap-ului, 14 limbi, confirmare înainte de aprobare, motivul tastat rămâne pe ecran după eroare | gata, 10 teste |
| Test în browser (server local): utilizator obișnuit → „Nu ai acces”; proprietar → listă; respingere fără motiv refuzată; respingere cu motiv; aprobare cu confirmare; tab-urile Verificați / Respinși cu istoricul; araba (RTL) | trecut; reparat pe loc: etichete proprii panoului (nu cele ale formularului Pro) și butonul „Aprobă” de lățime normală |
| Suita completă | 759/760 (eșecul rămas: testul I18N existent) |

**Ce faci tu pe Preview, în plus față de §3e:** rulezi `V3-F1` (01 → 02 → 03) pe Supabase TEST și setezi în Vercel Preview `ADMIN_EMAILS=<adresa ta>`. Apoi deschizi `/admin/pro/` pe Preview și intri cu codul.

**Încă nefăcut:** e-mailul automat către profesionist când e aprobat sau respins (cere SMTP de producție); încărcarea documentelor (le vezi apoi în panou).

## 3g. Pachetul V3-F-DOCS: documentele profesioniștilor (12.12.2026, local, necomis)

| Ce | Stare |
|---|---|
| Migrația staged `V3-F2`: bucket **privat** `pro-documents` (10 MB, doar PDF/JPEG/PNG), fără nicio regulă de acces direct; tabel `pro_documents` (doar serverul scrie; profesionistul își vede doar lista lui; fiecare rând doar în folderul proprietarului; maximum 5) | gata, 5 teste pe PostgreSQL |
| `api/pro-documents.js`: link semnat de încărcare pe o cale aleasă de server → serverul descarcă fișierul și verifică **primii octeți** (semnătura PDF/JPEG/PNG, nu numele) și mărimea reală; un fișier fals e șters; documentele se pot schimba doar cât profilul e ciornă sau respins | gata, 8 teste (inclusiv un program `.exe` redenumit `.pdf`) |
| Pasul 3 Pro: „Documentele tale”, adăugare / ștergere, limitele verificate și în browser, cel puțin un document obligatoriu înainte de trimitere (și pe server: `documents_required`), în 14 limbi | gata, testat în browser |
| Panoul tău: documentele fiecărei cereri, „Deschide” cu link temporar de 5 minute, tab nou fără referrer; doar linkuri http(s) | gata, testat în browser |
| Suita completă | **780/780** |

**Ce faci tu pe Preview:** rulezi `V3-F2` (01 → 02 → 03) pe Supabase TEST, după `V3-C1` și `V3-F1`.

**De reținut pentru pachetul „export și ștergere cont”:** ștergerea contului trebuie să șteargă și fișierele din `pro-documents` (rândurile din tabel dispar automat; fișierele din Storage nu).

## 3h. Pachetul V3-C4: exportul și ștergerea contului (12.12.2026, local, necomis)

| Ce | Stare |
|---|---|
| **Bug prevenit:** ștergerea existentă (GDPR-002) trata utilizatorul de logare ca temporar și îl ștergea și când refuza cererea (abonament activ). Cu conturile V3 asta ar fi șters tot contul (profil, consimțăminte, date Pro). Acum un cont V3 rămâne neatins la refuz; utilizatorul temporar de confirmare se șterge ca înainte. Testat și prin mutație. | reparat |
| Ștergerea contului: fișierele Pro din Storage se șterg **primele**; dacă Storage nu răspunde → 503 și nu se șterge nimic (cererea se poate repeta); apoi achizițiile, evenimentele analitice și contul (restul datelor V3 dispar în cascadă). Funcționează și înainte de migrațiile V3. | gata, 6 teste |
| Exportul (`/api/account` `export`): profil, date Pro, consimțăminte, abonamente, achiziții, lista documentelor, istoricul verificării; fără id-uri interne, fără e-mailul administratorului, nimic al altcuiva | gata, testat |
| „Datele mele” în caseta de cont: descărcare JSON (fișier făcut local în browser) și ștergere confirmată cu cod trimis la e-mailul **contului** (nu la unul tastat), în 14 limbi | gata, testat în browser |
| Suita completă | 791/791 |

## 3i. Constatare la pregătirea Preview (13.12.2026)

`vercel.json` folosește `builds` cu `@vercel/static`: **Vercel nu rulează `npm run build`**, servește `public/` exact cum e comis. Deci comutatorul `MP_FEATURES` are două straturi:
- **API-urile** (`/api/account`, `/api/pro-*`, `/api/admin-pro`, `verify-access`) citesc `MP_FEATURES` la rulare, din variabilele Vercel ale mediului → corect pe fiecare mediu.
- **Caseta de pe homepage** e decisă de HTML-ul comis. Ramura `integrare/v3` (și, mai târziu, `main`) se comite cu comutatorul oprit = caseta de producție. Pentru Preview se adaugă **un singur commit doar pe ramura de preview**, generat cu `MP_FEATURES=accounts,pro`. La lansarea în producție, homepage-ul se regenerează cu comutatorul pornit doar când aprobi tu.

Producția nu e afectată: HTML-ul comis are caseta veche, iar fără `MP_FEATURES` API-urile noi răspund 404.

## 3j. Testul cap-coadă pe Preview (14.12.2026, Stripe Sandbox + Supabase TEST)

Mediu: Preview `dpl_2qQQwJ2oNTdiezKt7qp3AkhhoSGf` (ramura `preview/factory-v3-2026-12-01`), Supabase TEST `patjphdnbcmryvugjewe`, Stripe Sandbox. Nimic din producție atins.

| Ce | Rezultat |
|---|---|
| Abonament Pro (€10/lună) creat în Stripe Sandbox pentru `v3-pro-1@example.com`, fără card (factură trimisă) | **PASS** – Active. Prima încercare eșuase fără mesaj: „taxă automată” pornită, clientul fără adresă. Refăcut fără taxă automată. |
| Webhook Stripe → `tokens` în Supabase TEST | **PASS** – rând nou `tier=pro`, `subscription_status=active` |
| Logare cu cod pe Preview (`verify-access` request → confirm) | **PASS** – 200, sesiune emisă. *Codul nu a fost citit din Mailtrap* (Mailtrap cere verificarea Cloudflare „Verify you are human”, pe care nu o bifăm automat): am pus un cod cunoscut direct în `auth.users` / `auth.one_time_tokens` din TEST (hash sha224 email+cod, ca Supabase Auth). Trimiterea e-mailului a răspuns `sent:true`, dar sosirea lui în Mailtrap **nu** a fost verificată în acest test. |
| `GET /api/account` pentru contul Pro | **PASS** – `proAccess.active=true`, `pro.status=verified`, `next.screen=dashboard-dietitian` |
| Caseta de cont (ro) | **PASS** – „Bună, Dr. Test Pro!”, „Pro activ.”, butoanele Profilul meu / Datele mele / Ieși / Ieși de pe toate dispozitivele |
| Export prin API (`action:'export'`) | **PASS** – 200, `no-store`, `format=meal-planner-account-export`, profil, date Pro, 1 achiziție, 1 document (doar lista), 1 intrare de istoric |
| Export din „Datele mele” | **PASS** – fișier `meal-planner-data-2026-12-14.json` generat + mesajul „Fișierul cu datele tale a fost descărcat.” (salvarea pe disc interceptată în test) |
| Ștergere cont Pro cu abonament activ (din interfață) | **PASS** – 409, mesaj „Ai un abonament activ. Anulează-l întâi din „Gestionează abonamentul”, apoi poți șterge contul.”; contul și datele Pro rămân neatinse (verificat în baza TEST) |
| Ștergere cont fără abonament (`v3-del-1@example.com`: profil Pro în ciornă + 1 PDF încărcat prin URL semnat) | **PASS** – 200 `{deleted:true}`; sesiunea veche → 401; în TEST: 0 rânduri în auth.users, profiles, professional_profiles, pro_documents, consents și **0 fișiere** în Storage `pro-documents` |

Observații (nu blochează):
- Exportul are câmpul `note` doar în engleză (e un fișier de date, nu text de interfață); de decis dacă îl traducem.
- `consents` e gol pentru contul Pro de test: declarația Pro e păstrată în `professional_profiles.declaration_at`, nu în `consents`. De confirmat că e intenționat.
- De verificat separat, când Mailtrap e accesibil fără verificare Cloudflare: sosirea e-mailului cu cod, în cele 14 limbi.

## 3k. Pachetul D4: tabloul de bord al utilizatorului (14.12.2026, local)

Pagina nouă `/cont/` (nelistată: `noindex,nofollow`, nu apare în sitemap) după macheta aprobată `docs/mockups/v3/dashboard-utilizator.html`. Serverul decide cine o vede (`/api/account` cu sesiunea vizitatorului); datele planului vin din browser (aceleași chei ca plannerul: `mp:plan`, `mp:plan-history`, `mp:ratings`, `mp:household`, `mp:pantry`), iar pagina spune deschis că sincronizarea între dispozitive vine într-o etapă următoare (D3).

Fișiere: `public/cont/index.html`, `public/css/dashboard.css`, `public/js/dashboard.js` (pagina), `public/js/dashboard-core.js` (calcule, fără DOM), `public/js/dashboard-strings.js` (14 limbi), `tests/account/dashboard.test.mjs` (24 de teste). Modificate: `account.js` / `account-strings.js` (butonul „Deschide tabloul meu” în locul „vine în curând”; `?acct=edit` deschide chestionarul), `app.js` (`?history=AAAA-LL-ZZ` reaplică o săptămână veche prin aceeași funcție ca butonul „Planuri anterioare”, cu „Anulează”).

Ce arată: salutul și masa de azi, 4 indicatori (mese planificate, timp mediu față de limita ta, cost estimat față de buget, rețete de evaluat), azi (prânz + cină), săptămâna pe 7 zile, „Cum a fost?” (stele + „N-am gătit-o”), ultimele meniuri cu „Folosește din nou”, lista de cumpărături (primele 6 produse, pe raioane), „Ce știe aplicația despre tine” cu „Modifică”, abonamentul Premium cu „Gestionează abonamentul”.

Reguli de onestitate: costul apare mereu ca „estimat, nu garantat”; bara de buget apare doar când moneda bugetului e cea afișată și toate mesele au preț (altfel nu pretindem un procent); eticheta „vegan” neverificată nu se afișează; rețetele din setul „buget” nu primesc link (nu au pagină).

| Verificare (server local de test, API simulat, fără servicii reale) | Rezultat |
|---|---|
| Teste automate noi (`dashboard.test.mjs`) | **PASS** 24/24 – texte în 14 limbi, calcule, toate stările, escapare, link-uri |
| Suita completă (`node --test tests/`, cu Chrome pentru PDF) | **PASS** 815/815 |
| Desktop 1280 px (ro), cont Premium cu plan de 13 mese + 2 săptămâni în istoric | **PASS** – toate secțiunile din machetă, imagini reale din catalog |
| Telefon 390 px (ro, ar) | **PASS** – fără derulare orizontală; săptămâna se derulează lateral; antetul pe un rând (după o corectură) |
| Arabă (RTL) | **PASS** – pagina oglindită, săgețile întoarse, sigla rămâne „Meal-Planner.ro” (corectat: apărea „ro. Meal-Planner”) |
| Stele: notare + „N-am gătit-o” | **PASS** – nota se salvează în `mp:ratings`, apare confirmarea, urmează rețeta următoare, focusul trece pe ea |
| Stările fără tablou (ar): deconectat, funcție oprită (404), eroare server, fără Premium, înscriere neterminată, cont Pro | **PASS** – titlu, mesaj și buton potrivit pentru fiecare |
| Intrare din caseta de cont (ro): „Deschide tabloul meu” → `/cont/?lang=ro` | **PASS** |
| „Folosește din nou” → plannerul cu săptămâna 7–13 dec. pusă înapoi + „Anulează” | **PASS** – cele 13 mese reaplicate; „Anulează” readuce exact planul anterior; adresa se curăță. Corectat: derularea se oprea deasupra plannerului |
| „Modifică” → chestionarul deschis, cu datele deja completate | **PASS** |
| Consola paginii `/cont/` | **PASS** – 0 erori (singurele 404 sunt `/api/event`, statistica, pe care serverul local nu o simulează) |
| Pagina principală cu comutatorul oprit | **neschimbată** – caseta de cont nu apare; tabloul răspunde „nu e disponibil încă” |

Ce nu e încă în acest pachet (pachete separate din plan): sincronizarea pe server (D3), recomandarea + nota privată la evaluare (D5), tabloul gospodăriei cu invitații și vot (E), tablourile dietetician / antrenor (F2–F5) – conturile Pro văd deocamdată mesajul că tabloul lor vine cu pilotul Pro. Verificat pe Preview pe 14–15.12.2026: vezi §3n.

## 3l. Pachetul E: tabloul gospodăriei (14.12.2026, local)

Etapa 3a din plan: gospodărie cu roluri și invitații (E1), porții după cine e la masă și „cine gătește” (E2), lista comună „în timp real” (E3), votul pentru cina de sâmbătă (E4). Nu conține date de sănătate (acelea sunt etapa 3b).

**Baza de date (aplicată pe Supabase TEST pe 2026-12-14, NU pe producție):** `docs/autonomous/reports/staged/V3-E1/` (01 verificare înainte, 02 migrare, 03 verificare după, 04 revenire). Tabelele se pot doar citi prin RLS. Orice scriere trece prin funcțiile `hh_*` (SECURITY DEFINER), care verifică rolul și dau erori `hh:<cod>`. O gospodărie e activă cât timp unul dintre administratori are Premium. Altfel rămâne vizibilă, dar nu se mai poate scrie în ea. Invitația e un cod aleator, păstrat doar ca amprentă SHA-256, folosibil o singură dată, valabil 7 zile. Aplicată pe TEST (meal-planner-preview) pe 2026-12-14 prin editorul SQL, din browser. Textul rulat a fost verificat ca identic cu fișierul (sha256 a241995c…). Verificarea de dinainte: C1 era prezentă și nu exista nimic din E1. Verificarea de după: 7 tabele cu RLS, câte o politică hh_read (SELECT, authenticated), anon fără drepturi, 31 de funcții hh_* pe care anon nu le poate rula; funcțiile interne (inclusiv hh_invite_preview) nu pot fi rulate nici de authenticated.

**Server:** `api/household.js` + `api/_lib/household.js`, în spatele comutatorului `household` (`api/_lib/features.js`). `/api/account` raportează acum `features: { pro, household }`.

**Pagina:** `/cont/gospodarie/` (`noindex`, `no-referrer`). Fișiere: `public/js/household-dash.js`, `household-core.js`, `household-strings.js` (206 texte × 14 limbi), `public/css/household.css`. „Tabloul meu” primește în meniu linkul „Gospodăria” și un buton în cardul „Ce știe aplicația despre tine” (doar cu comutatorul pornit). Codul invitației vine după `#i=` (nu ajunge la server în adresă). Pagina îl mută în memoria filei și îl șterge din bara de adrese, inclusiv când linkul e deschis peste o pagină deja deschisă. Lista se actualizează la 4 secunde (nu cât timp fila e ascunsă sau nu ai internet). Raioanele listei se salvează ca categorie, iar fiecare membru le citește în limba lui (`shoppingCategoryLabel` nou în `shopping-list.js`). Mesajul unei acțiuni apare în secțiunea unde ai apăsat.

| Verificare (server local de test, Postgres în memorie, fără servicii reale) | Rezultat |
|---|---|
| Teste noi: baza de date / API / pagină | **PASS** 15/15 · 10/10 · 26/26 |
| Suita completă (`npm test`, 106 fișiere), după corecturile din revizuire | **PASS** – „all suites green”, cu `CHROME_PATH` = Chrome. Cu Edge, cele 8 teste PDF arabe pică: Edge e la jumătatea unei actualizări (3 versiuni instalate) și nu mai produce niciun PDF în modul headless, nici pentru o pagină goală. E o problemă a calculatorului, nu a codului; cu Chrome trec 8/8 |
| Admin (ro, 1024 px): creare gospodărie, copii +/−, plan comun din planul meu (cu confirmare; dublu-clic = o singură salvare), listă din plan (88 de produse pe raioane), produs manual, bifare | **PASS** |
| Invitație prin link: copiere (cu mesaj de rezervă când copierea automată nu merge), `mailto` | **PASS** |
| Al doilea om (altă filă, alt cont, fără Premium): previzualizarea „Ana Popescu te invită…”, conectare cu cod, nume, intrare (dublu-clic) | **PASS** – codul dispare din adresă și din memoria filei după intrare |
| Adminul vede membrul nou fără reîncărcare (≤ 4 s); bifa lui Bogdan apare la Ana „bifat de Bogdan · acum” | **PASS** |
| Prezență: Bogdan lipsește la prânz → porțiile scad de la 3 la 2 și apare nota; „Gătesc eu” → la Ana „Azi la cină gătește Bogdan” | **PASS** |
| Vot: 3 propuneri, schimbarea uneia (focus păstrat), pornire, vot din cealaltă filă, închidere de către admin → câștigătoarea intră sâmbătă seara în plan | **PASS** |
| Roluri (fă administrator / membru), scoaterea unui membru cu confirmare | **PASS** – cine gătea e șters automat; omul scos vede ecranul „fără gospodărie” |
| Link deja folosit | **PASS** – „Invitația a fost deja folosită.” |
| Fără internet (simulat) | **PASS** – banda de avertizare, toate butoanele dezactivate, revenire automată |
| Arabă (RTL) și engleză, telefon 375 px | **PASS** – fără derulare orizontală, butoane de cel puțin 40 px |
| Consola | **PASS** – 0 erori în fila membrului; în fila adminului doar 401/400 din încărcări vechi (înainte de conectare și numele respins intenționat) |

Corectat în timpul verificării: mesajul apărea doar sus, departe de butonul apăsat; „Renunță” nu întorcea focusul pe butonul care deschisese întrebarea; după scoaterea din gospodărie antetul încă arăta „Premium pentru gospodărie”; un link de invitație deschis peste pagina deja deschisă era ignorat; raioanele listei rămâneau în limba celui care a făcut lista; contur de focus pe toată pagina, butoane dezactivate care nu păreau dezactivate, câmpul de cantitate prea îngust, cuvinte rupte în grila săptămânii.

**Revizuire independentă (§10.4):** agent separat, doar citire. Nimic blocant. Corectat după ea: (1) invitațiile făcute de cineva care e scos, pleacă sau nu mai e administrator nu mai funcționează (și o verificare suplimentară la acceptare); (2) lista „Gătește” și alegerea limbii nu mai pierd focusul la actualizarea automată; (3) eticheta „Limba” tradusă în 14 limbi, mesajul fără JavaScript în ro + en; (4) o invitație deschisă de cineva care are deja gospodărie apare o dată, nu la fiecare vizită; (5) pagina rămasă deschisă peste noaptea de luni trece singură la săptămâna nouă, iar acțiunile țintesc săptămâna de pe ecran; (7) schimbările de rol și plecarea se fac pe rând (blocare), deci doi administratori nu se pot retrograda reciproc; (8) votul se închide mereu vineri 20:00 (ora României), hotărât de baza de date, nu de cine îl pornește; (9) un membru nu poate lua masa pe care o gătește altcineva; (10) două clicuri simultane dau „ești deja într-o gospodărie”, nu eroare de server; (11) limita de citiri ridicată la 7200/oră, iar la depășire pagina așteaptă un minut în loc să se oprească în tăcere; (12) butoanele de prezență au un nume fix, iar starea e citită din „apăsat / neapăsat”. Punctul (6), săptămâna locală față de cea a României, l-am verificat: fereastra de două săptămâni o acoperă în ambele direcții, deci nu e o eroare.

Ce nu e încă în acest pachet: e-mailul de invitație trimis de server (acum se deschide programul tău de e-mail cu linkul). Migrația e aplicată pe Supabase TEST și pachetul e verificat pe Preview (§3n). Cardul din „Tabloul meu” e verificat prin teste. În browser, contul de test încă nu terminase chestionarul, așa că s-a putut verifica doar linkul din meniu.

## 3m. Pachetul D3: sincronizarea între dispozitive (14.12.2026, local)

Etapa D3 din plan: planul, istoricul, favoritele, 👍/👎 și cămara sunt aceleași pe toate dispozitivele contului, iar istoricul nu mai are limita de 4 săptămâni (CA-2.4). Doar cu Premium; fără Premium, ce e deja în cont rămâne și se poate citi. Notele ★ rămân în browser (nu fac parte din D3).

**Inclus în plus, pentru regula Q1:** importul sigur din D2. Fără el, sincronizarea ar fi amestecat datele din browser cu cele din cont fără să întrebe. Când un browser cu date proprii intră prima dată în cont, apare întrebarea „Adaugă în cont / Nu acum”. Înainte de import se face o copie completă a datelor din browser. Importul doar adaugă, nu șterge și nu înlocuiește nimic: dacă în cont e deja alt plan, acela rămâne, iar planul din browser ajunge în „Planuri anterioare”. „Anulează importul” merge 30 de zile, o singură dată, și scoate din cont exact ce a adăugat importul; browserul revine byte cu byte la copia de dinainte.

**Baza de date (aplicată pe Supabase TEST pe 2026-12-14, NU pe producție):** `docs/autonomous/reports/staged/V3-D3/` (01 verificare înainte, 02 migrare, 03 verificare după, 04 revenire). Tabele `sync_*` care se pot doar citi prin RLS; scrierea trece numai prin funcțiile `sync_pull`, `sync_push`, `sync_undo_import` (SECURITY DEFINER, erori `sync:<cod>`). Conflict pe plan (CA-2.5): câștigă modificarea făcută mai târziu, iar cealaltă e păstrată ca „altă versiune” în istoric (maximum 100). Ștergerea contului le șterge în cascadă; exportul GDPR le include acum (`synced_planner`). Aplicată pe TEST (meal-planner-preview) pe 2026-12-14 prin editorul SQL, din browser, cu textul verificat ca identic cu fișierul (sha256 b56add69…). Verificarea de dinainte: C1 era prezentă și nu exista nimic `sync_*`. Verificarea de după: 6 tabele cu RLS, câte o politică sync_own (SELECT, authenticated), authenticated doar SELECT, anon fără drepturi; anon nu poate rula nicio funcție `sync_*`; authenticated poate rula exact sync_pull, sync_push și sync_undo_import; toate funcțiile SECURITY DEFINER au search_path fixat (public, pg_temp).

**Server:** `api/sync.js` + `api/_lib/sync.js`, în spatele comutatorului nou `sync` (merge doar împreună cu `accounts`). Fără comutator, ruta răspunde 404, iar pagina oprește sincronizarea după primul răspuns.

**Pagina:** `public/js/sync-core.js` (logica pură), `sync.js` (trimite modificările după ce rămân neschimbate două verificări la rând, adică ~6 s; ia modificările altor dispozitive la 30 s și la revenirea în filă; funcționează fără internet și trimite singur la revenire), `sync-ui.js` (bannerul din planner și cardul „Sincronizare” din „Tabloul meu”), `sync-strings.js` (32 de texte × 14 limbi), `public/css/sync.css`.

| Verificare (server local de test, Postgres în memorie, fără servicii reale) | Rezultat |
|---|---|
| Teste noi: baza de date / API / logica pură / două dispozitive cap-coadă / texte și HTML | **PASS** 12/12 · 10/10 · 10/10 · 7/7 · 3/3 |
| Suita completă (`npm test`), cu `CHROME_PATH` = Chrome | **PASS** – „all suites green” |
| Dispozitivul A cu plan și favorit propriu: bannerul „Adaugă în cont / Nu acum” | **PASS** |
| „Adaugă în cont”: copie făcută, browser legat, mesajul cu ce s-a adăugat | **PASS** |
| Dispozitivul B gol: se leagă fără să întrebe, primește planul (sloturile completate) și favoritul | **PASS** |
| Plan nou generat pe A → apare singur pe B, cu „Planul s-a actualizat de pe alt dispozitiv.” | **PASS** – B nu trimite nimic înapoi |
| „Tabloul meu”: cardul cu starea, ultima sincronizare, importul și data până la care se poate anula | **PASS** |
| „Anulează importul” → întrebare (focus pe „Nu”) → „Da, anulează” | **PASS** – A revine exact la datele de dinainte și oprește sincronizarea; pe B dispare favoritul adus de import, planul schimbat ulterior rămâne |
| Arabă (RTL), telefon 375 px | **PASS** – fără derulare orizontală |
| Consola | **PASS** – singurele erori sunt 503 de la `/api/event` (statistici, oprite intenționat pe serverul local) |

Corectat în timpul lucrului:
- două teste vechi rupte de mine. Ajutorul comun de test punea `p_id` ca uuid, iar gospodăria îl folosește ca număr. Simularea din testul de export nu avea tabelele noi; acum le are, iar testul verifică în plus datele sincronizate;
- un plan schimbat fără internet era „înghițit” de planul din cont la revenire. Acum conflictul ajunge la server și ambele variante sunt păstrate;
- textul de după import era confuz.

**Pentru tine (SF-004, restricțiile alimentare):** testul care numără locurile unde aplicația scrie rețete în plan a crescut de la 20 la 21, cu motivarea scrisă în test. Planul venit de pe alt dispozitiv e alegerea ta, nu o propunere a aplicației, la fel ca planul salvat refăcut la încărcare. Dacă aș goli o masă care nu respectă o restricție pornită pe pagina asta, masa s-ar șterge de pe toate dispozitivele. De aceea planul se aplică așa cum e: dacă o restricție e activă și unele mese nu o respectă, apare un avertisment cu numărul lor, în 14 limbi. **Confirmat de proprietar pe 2026-12-14:** planul se aplică așa cum e, cu avertisment.

**Revizuire independentă (§10.4):** un agent separat, care doar a citit codul. Nu a găsit nicio problemă de securitate: fiecare vede doar datele lui, scrierea cere Premium, iar căile de căutare ale funcțiilor sunt fixate. Nu a găsit nici `.single()` pe tabelul `tokens`, nici texte nesigure în pagină. A găsit patru erori, toate corectate și acoperite de teste noi:
1. Două file deschise (de exemplu plannerul și „Tabloul meu”) se declanșau una pe alta la nesfârșit și ar fi atins limita de cereri în câteva minute. Acum o filă reacționează la cealaltă doar când se schimbă contul, legarea sau alegerea „Nu acum”.
2. Un plan golit pierdea mereu un conflict, iar golirea era anulată în tăcere. Acum golirea poartă ora la care a fost făcută și câștigă dacă e mai nouă; cealaltă variantă rămâne în istoric.
3. O modificare a planului făcută chiar în timpul trimiterii putea fi înlocuită. Acum se păstrează și se trimite la pasul următor.
4. Importul și anularea lui nu foloseau blocarea comună, iar ce modificai în timpul importului se putea pierde. Acum rulează sub aceeași blocare, iar rezultatul importului se combină cu datele din browser din acel moment.

Suita completă după corecturi: **PASS** („all suites green”); testele sincronizării: 45/45.

V3-E1 și V3-D3 au fost aplicate pe Supabase TEST pe 2026-12-14. Verificat pe Preview (§3n). Ce nu e încă făcut: aplicarea pe producție (cere aprobarea ta separată).

## 3n. Verificarea pe Preview: D4, E, D3 (14–15.12.2026, Stripe Sandbox + Supabase TEST)

Ramura de Preview `preview/factory-v3-2026-12-01` = `integrare/v3` + cele 15 pagini de start generate cu toate comutatoarele pornite. Comiturile de Preview sunt `03411bd452`, `9129b6622e` și `993f710d24`. Pe Vercel, variabila MP_FEATURES a acestei ramuri de Preview este acum `accounts,pro,household,sync` (înainte era `accounts,pro`). Producția, Stripe live și Supabase live nu au fost atinse. Conturi de test: `lifetime@example.test` (Premium fără dată de expirare, „Ana Test”) și `v3-member-1@example.test` (fără Premium, „Bogdan Test”). Am folosit două „dispozitive”: două adrese ale aceluiași Preview, fiecare cu memoria ei de browser.

**Două erori găsite și corectate (cu teste noi, care pică fără corectură):**
1. `798d8e6b9a`: un cumpărător Premium fără profil era trimis direct la pasul 1 al chestionarului, dar primul răspuns primea eroarea 409 `no_profile`. Acum primul răspuns îi creează profilul Premium. Cine n-a cumpărat primește în continuare 409.
2. `c431c8acba`: la importul Q1, planul din cont rămânea pe moment, dar la runda următoare browserul trimitea propriul plan, deja importat, ca pe o modificare nouă. Așa, planul lui înlocuia planul contului pe toate dispozitivele. Acum baza de după import este exact ce s-a trimis. Doar ce se schimbă în browser cât timp importul e pe drum se trimite ca modificare obișnuită.

`npm test` (toate suitele) trece după ambele corecturi.

**D4 – „Tabloul meu” (`/cont/`): TRECE.** Ce apare pe pagină:
- Salutul cu masa de azi.
- 14/14 mese, ~61 min, ≈320 RON din bugetul de 400 RON, marcat „estimat, nu garantat”.
- Azi: prânz + cină. Săptămâna pe 7 zile. Lista de cumpărături: 102 produse.
- Cardurile „Sincronizare”, „Ce știe aplicația despre tine”, „Deschide gospodăria” și Premium.

În arabă pagina e de la dreapta la stânga, fără derulare orizontală. Detaliu minor: în arabă, „2 أشخاص على المائدة, ميزانية” folosește virgula latină în loc de „،”.

**E – Gospodăria (`/cont/gospodarie/`): TRECE.**
- Ana a creat „Familia mea”, cu un copil, și a pus planul ei ca plan comun, după confirmare.
- Ana a făcut lista din planul comun și a creat invitația. Linkul se arată o singură dată.
- Pe al doilea dispozitiv, invitația arată „Ana Test te invită în „Familia mea””, iar codul dispare din adresă.
- Bogdan s-a autentificat și a intrat în gospodărie. Porțiile au urcat la 3.
- Bogdan a apăsat „Gătesc eu” și a bifat un produs. Ana a văzut ambele în ~6 s, fără reîncărcare.
- Votul: 3 propuneri. Bogdan a votat. Ana a închis votul: „A câștigat Sisig: e cina de sâmbătă”, iar planul comun s-a actualizat.
- Consola e curată.

**D3 – Sincronizarea: TRECE (după corectura 2).**
- Un browser fără date proprii se leagă singur de cont și preia planul contului.
- Un plan nou generat pe A apare pe B când B revine în față, cu mesajul „Planul s-a actualizat de pe alt dispozitiv.” B nu trimite nimic înapoi.
- Importul Q1, pe un browser cu planul lui:
  - Apare întrebarea „Adaugă în cont / Nu acum”.
  - „Adaugă în cont”: planul contului rămâne, inclusiv după mai multe runde (versiunea planului nu se schimbă). Planul browserului apare în „Planuri anterioare” și e păstrat pe server ca versiune separată.
- „Anulează importul”, din cardul Sincronizare:
  - Întrebarea de confirmare apare cu focusul pe „Nu”.
  - „Da, anulează”: browserul revine la planul lui, sincronizarea se oprește, iar pe server dispare doar ce adăugase importul.
- Cardul, verificat în arabă la lățimea unui telefon (375 px): rtl, fără derulare orizontală, consola curată.
- Detaliu minor: pe telefon, butonul rotund plutitor din dreapta acoperă puțin începutul unui rând din cardul Sincronizare.

Observație, nu eroare: la ieșirea din cont, legătura de sincronizare a browserului rămâne memorată pentru același cont. La o nouă autentificare cu același cont, browserul se leagă din nou fără să mai întrebe. Altă persoană care se autentifică în același browser primește întrebarea de import ca de obicei.

**Meniul de profil (cererea ta din 15.12.2026), commit `a483c22486`:**
- Antetul e din nou curat: siglă, Meniuri, Rețete, limbă și un singur buton de profil.
- Din butonul de profil se deschid: Tabloul meu, Planul meu, Lista, Istoric, Gospodăria, Profilul meu, Datele mele, Ieși.
- Butonul e la fel pe „Tabloul meu”, pe pagina gospodăriei și, când ești logat, pe pagina de start (acolo înlocuiește linkul Premium pe telefon).
- Pe telefon, antetul are doar sigla, limba și butonul. Meniuri și Rețete se mută în panou, care se deschide pe toată lățimea.
- Verificat pe Preview: desktop, telefon (375 px), arabă (oglindit), tasta Esc, panoul rămâne deschis cât gospodăria se actualizează, iar „Datele mele” deschide fereastra datelor.
- Tot în acest commit: antetul „Tabloului meu” nu mai afișează câteva secunde textul vechi „Sincronizarea între dispozitive vine într-o etapă următoare” cât timp sincronizarea e pornită.

## 3o. Gospodăria: listă cu derulare proprie, vot explicat, pagină aranjabilă (15.12.2026)

Cererea proprietarului: lista de cumpărături să se oprească undeva și să aibă derulare proprie; „a câștigat Sisig, ce este?”; pagina mai dinamică, aranjată cum vrea utilizatorul.

- **Lista comună**: produsele stau într-o casetă cu derulare proprie (max. 62% din ecran / 560 px; 58% pe telefon), cu titlurile raioanelor lipite sus. Formularul „Adaugă” stă deasupra casetei. Poziția de derulare se păstrează la actualizările automate (la fel și banda săptămânii). La tipărire lista apare întreagă. Pe Preview: secțiunea listei avea 6.422 px, acum are 852 px.
- **Votul de sâmbătă încheiat**: spune pentru ce sâmbătă a fost votul și cine a câștigat. Arată rețeta câștigătoare cu poză, bucătăria de origine, timpul, o frază despre ea (tăiată la un cuvânt întreg) și „Vezi rețeta”. Urmează rezultatele tuturor candidaților, cu voturi și bare. Votul deschis explică regula.
- **Aranjarea paginii**: orice secțiune se restrânge din titlu (aria-expanded). Butonul „Aranjează pagina” adaugă la fiecare secțiune ↑ ↓ ⇄ (cealaltă coloană); la capete butoanele sunt marcate aria-disabled. Secțiunile se pot trage și cu mouse-ul. „Aranjarea inițială” revine la ordinea de bază. Aranjarea se păstrează doar pe acest dispozitiv (localStorage `mp:hh-layout`, validată la citire, sincronizată între file). Pe telefon (o coloană) săgețile mută secțiunea în lista unică, iar ⇄ și mânerul sunt ascunse.
- Texte noi în toate cele 14 limbi. Teste: `tests/account/household-layout.test.mjs` (9 teste noi); household-ui 26/26 neschimbate; `npm test` verde.
- Verificat pe Preview (Ana Test, Supabase TEST):
  - restrângere și desfacere;
  - ↑ și ⇄, cu anunț pentru cititorul de ecran și focus păstrat;
  - tragere cu mouse-ul („Ce gătim sâmbătă?” mutată în coloana din dreapta);
  - revenire la aranjarea inițială (cheia din localStorage se șterge);
  - telefon 375 px fără derulare orizontală.
- Commit-uri locale (`integrare/v3`): `147b1a6c5b`, plus corectura textului tăiat. Nimic pe main sau în producție.

## 4. Ce te blochează pe tine (nu se poate face din cod)

- SMTP de test (OP-13), apoi de producție (OP-16): fără el nu există conturi.
- Juristul: textele legale (GDPR-004, faza C), termenii pentru profesioniști (F), avizul pe sursele de prețuri (G).
- Migrațiile Supabase și webhook-ul Stripe: le aplici tu, pe Preview întâi.
- Deciziile deschise: prețurile Premium, cererea la Consiliul Concurenței, varianta A/B din §8.3, criteriul 4a → 4b, OpenStreetMap (§5.8).

## 5. Idei în plus (propuneri, nimic nu intră fără aprobarea ta)

1. **Pagina de stare pentru Preview:** o listă cu comutatoarele V2/V3 și ce e pornit, vizibilă doar pe Preview, ca să testezi ușor fiecare funcție.
2. **Raport automat de predare pe pachet:** capturi desktop + telefon în 3 limbi (ro, en, ar), consola fără erori, Lighthouse, rezultatul testelor, generate la fiecare pachet.
3. **Monitorizare după lansare:** alertă când erorile `/api/*` cresc față de săptămâna anterioară (pragul din faza B), plus un smoke test zilnic pe producție.
4. **Mod offline pentru lista de cumpărături** (lista deja salvată merge fără semnal în magazin).
5. **Calendar (.ics) pentru planul săptămânii**, cu memento pentru pregătirile cu o zi înainte (dezghețat, înmuiat).
6. **„Ce am în frigider”:** planul pornește de la cămară și resturi (există deja cămara și resturile din V2; e doar o combinație a lor).

## Separarea Premium / Pro (17.12.2026, local, necomis)

Decizia proprietarului (17.12.2026): rămân două abonamente separate.
- **Premium (3 €):** gospodăria, alergenii și tot ce nu ține de profesie. Poate include și rețete simple făcute de profesioniști, marcate `pro+premium`.
- **Pro:** doar funcțiile profesionale, pentru persoane verificate. Pro nu include Premium.

| Ce | Unde | Stare |
|---|---|---|
| **Problema găsită:** porțile Premium numărau orice rând din `tokens`, inclusiv cele cu `tier='pro'`. Un abonat Pro primea astfel și Premium. | `api/check-access.js` (ambele căi), `api/_lib/requirePremium.js` (`requirePremium`, `isPremiumEmail`) | reparat |
| `premiumRowsOnly()`: un rând Pro nu mai deblochează Premium. Rândurile fără `tier` (toate cele dinainte de V3 și tabelul de producție fără migrația V3-C1) rămân Premium, ca înainte. Interogarea folosește `select('*')`, deci funcționează cu sau fără coloana `tier`. | `api/_lib/verifiedIdentity.js` | gata |
| Teste: un cont doar cu Pro nu are Premium; Premium și conturile vechi păstrează Premium; cine are ambele are Premium; un Premium expirat nu e salvat de un Pro activ | `tests/security/tier-separation.test.mjs` (4 teste) | trec; suita completă e verde |
| Referințele de linie actualizate în auditul I18N (liniile s-au mutat; textele sunt aceleași) | `docs/ai/I18N_AUDIT_2026-12.md` | gata |

Verificarea Pro rămâne cea construită deja: documentele, panoul de verificare al proprietarului și plata doar după verificare. Câmpul de cod fiscal, verificat prin ANAF sau VIES, e încă o decizie deschisă. Planul pentru sursele de rețete Pro: `docs/ai/PLAN_SURSE_RETETE_PRO_2026-12-17.md` (în worktree-ul principal).

## 3p. Faza F (F2–F5): tablourile pentru dieteticieni și antrenori (18.12.2026, local, necomis)

**Ce face.** Profesionistul verificat (Pro plătit) invită un client prin e-mail. Clientul vede cine îl invită, ce s-a verificat și ce date i se cer. Bifează singur fiecare categorie (nimic nu e bifat dinainte) și poate retrage oricând. Profesionistul pune ținte, restricții și (antrenorul) zile de antrenament, generează planul pe 7 zile și îl publică. Clientul vede doar ce s-a publicat, marchează mesele („am gătit-o”, notă, recomandare, comentariu) și vede jurnalul: de câte ori și-a deschis profesionistul fișa sau lista.

| Ce | Unde | Stare |
|---|---|---|
| Migrația V3-F3: 5 tabele fără acces direct, 29 de funcții `pc_*` (18 pentru utilizatori autentificați), toate regulile în baza de date | `docs/autonomous/reports/staged/V3-F3/01–04` | pregătită, testată pe PGlite |
| `pc_export`: datele colaborărilor în exportul GDPR, **fără efecte** (nu scrie în jurnalul de acces, nu schimbă „ultima deschidere”, nu iese niciun secret de invitație) | migrația + `api/account.js` (`professional_collaborations`) | gata, testat |
| API `/api/pro-clients` (citire și 15 acțiuni), oprit cu 404 dacă `MP_FEATURES` nu are `accounts` și `pro` | `api/pro-clients.js`, `api/_lib/proClients.js`, adăugat în `build-check.yml` | gata |
| Pagina profesionistului `/cont/pro/` (dietetician și antrenor) | `public/js/pro-dash.js`, `pro-dash-core.js`, `public/cont/pro/` | gata |
| Pagina clientului `/cont/specialist/` (invitația, planurile, acordurile, jurnalul) | `public/js/pro-client.js`, `public/cont/specialist/` | gata |
| Textele: 227 de chei × 14 limbi; cele câteva cuvinte identice cu engleza sunt verificate una câte una (ex. „vegan”, „protein”) | `public/js/pro-dash-strings.js` | gata |
| Intrările: meniul contului, caseta de cont și `/cont/` duc un Pro la `/cont/pro/`; un utilizator obișnuit primește „Specialistul meu”. **Numai când comutatorul `pro` e pornit**; altfel rămâne exact ce era (inclusiv „vine în pachetul următor”) | `profile-menu.js`, `account.js`, `dashboard.js` | gata |
| Stiluri (desktop, telefon, de la dreapta la stânga, tipărire) | `public/css/pro-dash.css` | gata |

**Teste.** `tests/account/pro-clients-db.test.mjs` (16), `pro-clients-api.test.mjs` (7), `pro-dash-ui.test.mjs` (15), export (`account-delete.test.mjs`, +1). Testele existente nu au fost slăbite. Singura așteptare schimbată: numărul de funcții din postcheck, 28/17 → 29/18, din cauza `pc_export`. `npm test` complet: verde.

**Verificat în browser, local** (server cu migrațiile reale pe PGlite, persoane sintetice: Maria, dieteticiană; Andrei, antrenor; Radu, Ion și Elena, clienți):
- **Profesionistul:** tabloul, fișa clientului, regenerare cu confirmare, schimbarea unei mese, publicare.
- **Clientul:** vede planul publicat, iar marcajul vechi dispare când masa e înlocuită. Marcarea merge cu stele și notă. Retragerea feedbackului ascunde imediat notele față de dieteticiană.
- **Invitația:** merge și neconectat, iar tokenul e scos din adresă. Acceptarea dă acord exact pentru categoriile bifate; a doua folosire a linkului e refuzată.
- **Antrenorul:** ținte separate pentru zilele de antrenament și cele de pauză.
- **Telefon și arabă:** am găsit și reparat două probleme. Pagina ieșea din ecran în arabă (un text ascuns din tabel); valorile „≈ 650 kcal · ≈ 55 g” se amestecau la scrierea de la dreapta la stânga. Am mai reparat aranjarea căsuțelor din invitație.
- Consola e fără erori.

**Abateri de la machetele aprobate pe 10.12** (spuse deschis, nu ascunse):
1. Planul are doar prânz și cină, ca generatorul Pro (PR-001). Mic-dejunul și gustările nu sunt incluse.
2. Profesionistul nu are câmp de notițe proprii despre client.
3. Nu există colaborare între dietetician și antrenor pe același client.
4. Greutatea și progresul apar ca „mai târziu”, nu se cer și nu se stochează.
5. Fără exerciții, serii sau programe de antrenament (decizia Q5).
6. Generatorul e determinist: „Generează din nou” dă același plan pentru aceleași ținte. Variația se face cu „Schimbă”.
7. Toate valorile nutriționale apar „≈ estimate, neverificate” (Q4). Cu țintele mari de antrenament, două mese nu le pot atinge, iar abaterea se arată cinstit (ex. −25%).

**Date și păstrare (fără perioade inventate).**
- Totul ține cât ține colaborarea. Când oricare parte o încheie, se șterg planurile, marcajele, acordurile și jurnalul. La ștergerea contului se aplică `on delete cascade`.
- Retragerea unei categorii șterge imediat ce a scris profesionistul în ea. Marcajele clientului rămân la client și sunt ascunse.
- **Nu am stabilit o perioadă de păstrare după încheiere și nici o arhivă pentru profesionist.** E o întrebare pentru jurist.

**Întrebări pentru jurist** (se adaugă la GDPR-004 și termenii Pro):
- Textele acordului pe categorii (date despre alimentație, posibil sensibile).
- Rolurile: profesionistul ca operator separat, platforma ca persoană împuternicită.
- Termenii B2B pentru Pro.
- Dacă ciornele nepublicate ale profesionistului intră în exportul clientului. Acum exportul conține doar planurile publicate.
- Păstrarea după încheiere.

**Ce urmează, numai cu aprobarea ta, pe rând:**
1. Commit pe `integrare/v3` (local), doar cu fișierele de mai sus, adăugate pe nume. Celelalte ~950 de fișiere care apar modificate diferă doar prin sfârșitul de rând (CRLF/LF) și nu intră.
2. Preview: rulezi pe **Supabase TEST**, în ordine, `01-precheck-readonly.sql`, `02-migration.sql`, `03-postcheck-readonly.sql` din `V3-F3`. Precheck-ul confirmă că V3-C1, V3-F1 și V3-F2 sunt deja acolo.
3. Preview: `MP_FEATURES` pe mediul Preview din Vercel trebuie să includă `pro`. Apoi push pe ramura de Preview și testul cap-coadă cu conturi sintetice.
4. Producția: abia după Preview, după jurist și cu o aprobare separată.

