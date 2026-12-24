# V3-P3B — D-PRO-9, punctele 4A și 6A (aprobate de proprietar pe 22.12.2026)

PREGĂTITĂ, NU APLICATĂ AUTOMAT. Ordinea: după V3-C1, F1, F2, F3, P2, P3.
Întâi pe Supabase TEST (`meal-planner-preview`), niciodată direct pe producție.

| Pas | Fișier | Ce face |
|---|---|---|
| 1 | `01-precheck-readonly.sql` | Doar citire. Oprește dacă V3-P3 lipsește. Ultimul rând: numere, fără date personale (`pro_rows_without_account` = rânduri Pro pe care niciun cont nu le poate prelua). |
| 2 | `02-migration.sql` | Migrarea, atomică și re-rulabilă. |
| 3 | `03-postcheck-readonly.sql` | Doar citire. Un rând; toate coloanele trebuie să fie `true`. |
| 4 | `04-rollback.sql` | Generat de `build.mjs` (nu se editează de mână). Refuză să ruleze cât există colaborări ale unui profesionist șters. |

## Ordinea de publicare

1. Întâi `02-migration.sql` pe baza de date.
2. Apoi codul care citește `tokens.user_id` (`api/account.js`, `api/pro-checkout.js`, `api/stripe-webhook.js`, `api/delete-my-data.js`, cu Pro activat).

Rollback în ordine inversă: întâi codul, apoi `04-rollback.sql`.

## 6A — accesul Pro aparține contului, nu adresei de e-mail

**Problema structurală găsită (confirmată):** până acum, fiecare decizie Pro din baza de date căuta rândurile `tokens` după e-mail:

- `pc_pro_paid(text)`: folosită de `pc_pro` (toate acțiunile profesionistului) și de `pc_accept`;
- `pc_pro_paid_until(text)`, `pc_settle_lapsed(text)`, `pc_link_state`, `pc_pro_lapse`, `pc_end`, `pc_invite`, triggerul `pc_tokens_settle`.

La fel în API:

- `api/account.js` `accessByTier(email)`;
- `api/pro-checkout.js` (verificarea „already_active”);
- `api/delete-my-data.js` (rândurile de șters).

Webhook-ul Stripe scria rândurile cu adresa clientului Stripe. Prin urmare, cine își schimba adresa contului într-una cu rânduri Pro plătite de altcineva primea acel Pro și putea redeschide colaborări care trebuiau închise.

**Corectura:**

- coloana `tokens.user_id` (FK `auth.users`, `on delete set null`) indică proprietarul unui rând Pro;
- webhook-ul o completează doar din metadata checkout-ului Pro (pusă de server: contul autentificat și verificat care l-a pornit), și numai dacă acel cont are profil `pro`. Fără metadata, preia proprietarul pe care îl au deja rândurile Pro ale aceluiași client Stripe, dacă există exact unul. Altfel nu pune niciun proprietar;
- proprietarul se completează doar unde lipsește, prin `update … where user_id is null`. Baza de date refuză mutarea lui la alt cont (`pc:pro_owner_fixed`), chiar și pentru server;
- toate verificările Pro citesc rândurile lui `auth.uid()` sau ale `pro_id` din colaborare. Funcțiile pe e-mail sunt șterse;
- înainte de schimbarea e-mailului unui cont (trigger pe `auth.users`), închiderile deja scadente (60 de zile după „plătit până la”) se înregistrează în aceeași tranzacție;
- rândurile Pro existente primesc proprietar o singură dată: contul care are azi adresa rândului. Precheck-ul numără rândurile fără cont;
- Premium rămâne neschimbat: acces pentru gospodărie, după e-mailul verificat.

## 4A — profesionistul își șterge contul

Înainte, `pro_links.pro_id … ON DELETE CASCADE` ștergea odată cu contul profesionistului și planurile, marcajele, acordurile și istoricul clientului.

Acum, înainte de ștergerea contului, în aceeași tranzacție:

- colaborările deschise se închid definitiv (`closed_reason = 'pro_deleted'`); una deja închisă își păstrează închiderea;
- toate acordurile se retrag; istoricul lor rămâne ca dovadă;
- materialul intern al profesionistului se șterge și nu se transmite clientului: ciornele nepublicate, copia de lucru din spatele unui plan publicat și eticheta privată pentru client;
- invitațiile neacceptate se șterg;
- colaborarea nu mai indică un cont (`pro_id → null`). Constrângerea `pro_links_owner` permite asta doar pentru o colaborare închisă, iar garda nu permite atribuirea unui profesionist din nou.

Clientul păstrează doar ce este al lui:

- planurile publicate, exact cum au fost publicate;
- ce s-a stabilit pentru el (ținte, diete, zile de antrenament);
- marcajele și notițele lui;
- istoricul accesărilor.

Le poate citi (`pc_mine`) și exporta (`pc_export`, cu `closed_reason`). Le șterge prin „încheie colaborarea” (`pc_leave`) sau prin ștergerea propriului cont.

**Retenție:** aceste date rămân până când clientul încheie colaborarea sau își șterge contul. Nu există o ștergere automată după un termen: proprietarul a decis pe 23.12.2026 ca datele să fie păstrate până le șterge clientul. Datele profesionistului (profil, documente, ocupații, istoricul verificărilor) se șterg odată cu contul, prin cascadele existente.

## Teste (offline, PGlite)

`node --test tests/account/pro-identity-db.test.mjs`: 16 teste, pentru cele 8 teste obligatorii ale proprietarului, migrare și rollback.

Plus:

- `tests/account/pro-payment.test.mjs`: webhook, testul obligatoriu 7;
- `tests/account/account-api.test.mjs`, `tests/account/account-delete.test.mjs`;
- `tests/account/pro-lapse-api-ui.test.mjs`: API și pagina clientului în 14 limbi.
