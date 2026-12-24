# V3-P3C — D-PRO-9, condiția 2: cele 60 de zile încep de la ultima plată (decizia proprietarului, 24.12.2026)

## De ce

Testul pe Preview din 24.12.2026 (Stripe Sandbox, plată refuzată) a arătat că, după o reînnoire eșuată, Stripe mută perioada mai departe și reîncearcă plata (`past_due`). Accesul Pro continuă, corect: o plată eșuată nu este expirarea abonamentului. Totuși, `tokens.expires_at` devine sfârșitul unei perioade neplătite. Când Stripe anulează abonamentul (în Sandbox, în ziua 30), `expires_at` devine momentul anulării, iar colaborările se închideau la aproximativ 90 de zile după ultima plată, nu la 60.

Proprietarul a decis: **cele 60 de zile se calculează de la sfârșitul ultimei perioade plătite.**

## Ce schimbă

- Coloana nouă `tokens.paid_until` (ms sau secunde, ca `expires_at`). Webhook-ul Stripe o scrie cât timp o plată este restantă (`past_due`, `unpaid`), cu începutul perioadei neplătite, adică sfârșitul ultimei perioade plătite. Devine `null` când plata reușește (`active`, `trialing`). O anulare nu o șterge.
- **Accesul nu se schimbă.** Profesionistul rămâne Pro cât timp `expires_at` este în viitor, deci în timpul reîncercărilor lucrează normal și nimic nu se suspendă.
- După expirarea accesului, colaborările se închid la `max(sfârșitul ultimei perioade plătite + 60 de zile, sfârșitul accesului)`. Adică la 60 de zile după ultima plată, dar niciodată într-un moment în care accesul încă era activ. Dacă Stripe reîncearcă mai mult de 60 de zile, colaborările se închid chiar la expirarea accesului.
- O scriere doar a lui `paid_until` (de exemplu un `invoice.payment_failed` întârziat) consemnează imediat ce este scadent (triggerul nou `tokens_pro_settle_after`).
- Dacă plata rămâne restantă mai multe perioade la rând, baza de date păstrează **cea mai veche** valoare `paid_until`. Stripe mută perioada mai departe, dar ultima perioadă plătită rămâne aceeași.
- Rândurile pe care Stripe le reîncearcă în momentul migrării primesc `paid_until` din `current_period_start`.
- La trecerea Pro → Premium, rândul Pro încheiat păstrează `paid_until`. Trecerea în sine și ștergerea unui rând Pro consemnează imediat ce este scadent.
- Webhook-ul scrie `paid_until` doar când funcția Pro este pornită (`MP_FEATURES` conține `pro`). Dacă lipsește coloana (migrarea încă nu a rulat), reîncearcă scrierea fără ea, ca la `stripe_synced_at`, deci sincronizarea Premium și Pro nu se oprește.
- Premium nu se schimbă: accesul ține tot de `expires_at`.

## Ordinea de publicare

1. `01-precheck-readonly.sql` pe proiectul țintă. Verifică în bara de sus a Supabase că este proiectul TEST „meal-planner-preview”, nu „Planificator Mese”.
2. `02-migration.sql` (o singură tranzacție; poate fi rulat de mai multe ori).
3. `03-postcheck-readonly.sql`: toate coloanele trebuie să fie `true`.
4. Apoi codul (webhook-ul care scrie `paid_until`). Ordinea inversă nu strică nimic: fără coloană, webhook-ul scrie fără `paid_until`, dar regula nouă începe abia după migrare.

Rollback: `04-rollback.sql` (generat de `build.mjs`). Întâi consemnează, după regula V3-P3C, toate închiderile deja scadente, ca nicio colaborare să nu redevină suspendată. Apoi restaurează funcțiile V3-P3B și șterge coloana. Codul poate rămâne: fără coloană, webhook-ul scrie fără `paid_until`.

## Teste

- `node --test tests/account/pro-paid-base-db.test.mjs`: 14 teste (reîncercări, anulare, reîncercări de peste 60 de zile, restanță pe două perioade, recuperare, fără restanță, scriere întârziată, rând șters, trecere la Premium, completarea rândurilor existente, secunde, migrare, rollback, rollback cu închidere scadentă neconsemnată).
- `tests/security/premium-access.test.mjs`: webhook-ul scrie `paid_until` pentru `past_due`, `invoice.payment_failed` și `unpaid`, o golește la plată și o păstrează la anulare. Cu Pro oprit, nu o scrie deloc. Fără coloană, sincronizarea merge mai departe.

## Limite cunoscute

- O plată eșuată în mijlocul unei perioade plătite (de exemplu o factură de diferență la schimbarea planului) marchează ca restantă perioada curentă, chiar dacă era plătită. Efectul: colaborările s-ar închide mai devreme, nu mai târziu. Planurile Pro nu au acum schimbări în mijlocul perioadei.
- Un `customer.subscription.deleted` livrat din nou poate muta mai târziu sfârșitul accesului unui abonament deja anulat (`expires_at` = momentul livrării). Problema exista înainte de V3-P3C. Dacă există `paid_until`, data de închidere nu se mută; altfel se mută cu întârzierea livrării.

- Valoarea cea mai veche se păstrează doar cât timp plata rămâne restantă. Dacă webhook-ul ratează evenimentul de recuperare dintre două restanțe, a doua restanță păstrează sfârșitul plătit mai vechi. Colaborările s-ar închide atunci mai devreme, niciodată mai târziu.

## Netestat aici

Setarea din Stripe Live pentru ce se întâmplă după ultima reîncercare (anulare, `unpaid` sau rămâne `past_due`) nu se vede din Sandbox. Dacă în Live abonamentul rămâne `past_due`, accesul se prelungește la fiecare reînnoire neplătită (colaborările se închid abia la sfârșitul accesului, deși `paid_until` rămâne corect). Această setare trebuie verificată de proprietar.
