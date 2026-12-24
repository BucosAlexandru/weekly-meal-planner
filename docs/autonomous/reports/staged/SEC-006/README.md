# SEC-006 — webhook Stripe idempotent și ordonat

Cerința proprietarului, 24.12.2026: „Securizarea webhook-urilor Stripe”. Se aplică numai pe TEST (`meal-planner-preview`) și pe Preview. Pentru Production e nevoie de aprobarea explicită a proprietarului.

## Defecte reproduse prin teste (eșuau pe codul vechi)

| # | Defect | Test |
|---|---|---|
| 1 | O anulare livrată din nou muta mai târziu sfârșitul accesului deja încheiat. Pentru Pro, muta și data de închidere a colaborărilor suspendate. | `defect 1 (Premium/Pro)`, `defect 1, Stripe unreachable`, PGlite `Pro (D-PRO-9)` |
| 2 | O notificare veche putea suprascrie o stare mai nouă când două citiri cădeau în aceeași milisecundă (ordonarea folosea ceasul). | `defect 2` (ambele direcții) |
| 3 | Același eveniment Stripe putea fi procesat de mai multe ori, inclusiv simultan. | `ledger: …` (3 teste) |
| 4 | O anulare de abonament revoca și o achiziție pe viață (plată unică) a aceluiași client. | `an ended subscription never touches a lifetime …` |
| 5 | `paid_until` putea avansa peste o perioadă neplătită dacă primul eșec de plată nu ajunsese la webhook. | `paid_until = the end of the latest PAID invoice …` |
| 6 | O plată unică putea transforma un rând Pro în Pro pe viață. | filtrul `tier ≠ pro` pe ramura de plată unică |

## Ce se schimbă

**Ordonare fără ceas.** Înainte de fiecare citire din Stripe, webhook-ul ia un bilet dintr-o secvență a bazei de date (`stripe_sync_ticket`). Biletele sunt unice și strict crescătoare. Fiecare rând păstrează biletul ultimei scrieri (`tokens.stripe_sync_seq`). O scriere cu bilet mai vechi e refuzată de filtrul UPDATE-ului, atomic în PostgreSQL, și, ca a doua linie de apărare, de trigger-ul `tokens_0_stripe_guard`. Nu se folosesc nici `event.created`, nici `stripe_synced_at`.

**Reconciliere cu Stripe.** Starea curentă se citește din Stripe:
- la fiecare eveniment, prin ID-ul abonamentului (ca până acum);
- încă o dată, cu bilet nou, când o scriere e refuzată ca veche: livrarea refuzată poate avea totuși citirea cea mai nouă;
- pentru dovada plății: când o plată Pro e restantă, se citește ultima factură plătită.

Dacă Stripe nu răspunde, nu se acordă nimic: răspunsul e 500 și Stripe reîncearcă.

**Registrul de evenimente.** Tabela `stripe_webhook_events` are o cheie primară pe ID-ul evenimentului și un „lease” de 2 minute:
- un ID deja procesat primește 200 fără nicio citire sau scriere;
- un ID în curs de procesare primește 409 (Stripe reîncearcă mai târziu);
- o încercare eșuată eliberează ID-ul, ca reîncercarea să fie procesată.

Registrul nu conține date personale și e accesibil doar serverului (RLS activ, fără politici).

**Sfârșitul accesului nu se mută niciodată mai târziu.** O scriere de anulare încheie acum doar rândurile care încă dau acces. Rândurile deja încheiate își păstrează data. Regula e impusă și de trigger, inclusiv pentru valorile vechi în secunde.

**Abonamentul încheiat scrie doar rândurile lui.** Nu mai atinge rânduri nelegate (de exemplu o achiziție pe viață).

**Dovada perioadei plătite (Pro).**
- `paid_until` = sfârșitul ultimei facturi PLĂTITE din Stripe;
- nu trece niciodată de începutul perioadei neplătite;
- dacă nu s-a plătit nimic niciodată, e data de început a abonamentului;
- o perioadă de probă nu contează ca plătită;
- Premium nu e afectat și nu face citiri Stripe în plus.

**Protecții permanente în baza de date:**
- clientul Stripe al unui rând nu se mai schimbă (`stripe:customer_fixed`);
- proprietarul unui rând (`user_id`) nu se schimbă (exista deja: `pc:pro_owner_fixed`);
- un abonament încheiat nu revine la viață prin propriile evenimente.

**Neschimbat:**
- separarea Premium/Pro (nivelul vine din prețul raportat de Stripe; un rând eliberat e preluat doar de același nivel și același cont);
- cititorii accesului (`check-access`, `requirePremium`, `pc_*`).

## Corecturi după review-ul independent (24.12.2026)

| # | Găsit de review | Corectat |
|---|---|---|
| M1 | Un rând de abonament fără dată de sfârșit (formă veche, „pe viață”) rămânea activ după anulare. | Un rând legat de un abonament nu e niciodată „pe viață”: anularea îl încheie acum. |
| M2 | Când încă nu exista rândul, o citire veche „activ” putea insera acces după ce o citire nouă văzuse anularea; două livrări simultane puteau crea două rânduri. | Index unic (client, abonament). Abonamentul încheiat își scrie rândul fără acces. Inserarea care se lovește de el e reconciliată. |
| S1 | O factură „plătită” de 0 (perioadă de probă, cupon 100%) conta ca perioadă plătită. | Contează doar facturile cu sumă plătită > 0. |
| S2 | Un abonament putea prelua o achiziție pe viață, iar unul Pro un rând Premium nelegat. | Rândurile pe viață și cele de alt nivel nu mai sunt preluate. |
| S3 | O schimbare de plan cu perioadă mai scurtă (Pro anual → Premium lunar) era refuzată, deci rândul rămânea Pro. | O schimbare de preț e aplicată chiar dacă perioada se termină mai devreme. |
| S4 | O eroare a bazei de date la bilet era tratată ca „Stripe indisponibil” și scria acces provizoriu. | Răspunde 500 fără acces provizoriu; Stripe reîncearcă. |
| N-M1 (re-review) | Cu indexul unic, scrierea care prelua mai multe rânduri vechi deodată eșua la fiecare reîncercare: un client care revenea plătea fără acces. | Scrierea actualizează întâi rândul propriu al abonamentului; dacă nu există, preia UN singur rând vechi. Un conflict e reconciliat. |
| N-M2 (re-review) | Un rând Pro fără acces (plată refuzată, abonament anulat) primea proprietar și repornea cele 60 de zile D-PRO-9 fără plată. | Un rând fără acces nu primește niciodată proprietar; proprietarul e legat doar când accesul e plătit. |
| S5 | Trigger-ul ignora în tăcere și modificările făcute de un administrator. | Doar scrierile webhook-ului (bilet nou) sunt ignorate în tăcere. Un administrator primește o eroare clară la reactivarea unui abonament încheiat și poate prelungi intenționat un rând încheiat. |

Note păstrate, fără schimbare de cod:
- sintaxa PostgREST a filtrelor se verifică pe TEST, cu scrieri reale;
- registrul nu are încă o politică de curățare;
- testul cu 120 de permutări verifică idempotența, nu ordinea.

## Ordinea publicării

1. `01-precheck-readonly.sql` pe proiectul TEST. Așteptat: `already_applied = false`, `duplicate_subscription_rows = 0`, `server_ok = true`. Dacă există duplicate, migrarea refuză să ruleze și nu schimbă nimic.
2. `02-migration.sql`. Așteptat: COMMIT, fără erori.
3. `03-postcheck-readonly.sql`. Așteptat: toate coloanele `true`.
4. Codul (webhook-ul). Ordinea inversă e sigură: fără migrare, webhook-ul folosește comportamentul SEC-005 / SEC-002, fără bilet și fără registru.

## Rollback

Rulezi `04-rollback.sql`. Șterge doar obiectele SEC-006, iar datele de acces rămân. Webhook-ul nou continuă să funcționeze fără ele (revine la SEC-005 / SEC-002).

## Teste

- `tests/security/stripe-webhook-idempotency.test.mjs` (32, inclusiv câte un test pentru fiecare corectură M1, M2, S1–S4, N-M1, N-M2): cele două defecte raportate, registrul, reconcilierea, nivelurile, proprietarul, achiziția pe viață, dovada plății, toate ordinile de livrare (120 permutări cu duplicate, plus retrimiterea acelorași ID-uri) și livrările concurente.
- `tests/account/stripe-guard-db.test.mjs` (10, inclusiv indexul unic, refuzul peste duplicate și S5; PostgreSQL real prin PGlite): biletul, registrul (inclusiv o încercare de injecție SQL în ID), trigger-ul, privilegiile, D-PRO-9, rollback-ul.
- `scripts/mutation-sec006.mjs`: 30 de mutanți, câte o garanție stricată pe rând; fiecare trebuie prins de teste.
- Suitele SEC-002 / SEC-005 / V3 rulează neschimbate. Doar stub-urile de test care modelează un proiect fără migrare răspund acum 404 PGRST202 la funcții, cum face PostgREST.

## Limite declarate

- Între biletul unei livrări și scrierea ei, o schimbare de stare din Stripe produce oricum un eveniment nou. Reconcilierea e făcută o singură dată per livrare; o a doua refuzare e doar înregistrată în log, iar starea finală o scrie livrarea mai nouă.
- Registrul răspunde 409 unei livrări simultane a aceluiași ID. Stripe o reîncearcă mai târziu (în Live, după minute sau ore).
- O retrimitere manuală din Dashboard a unui eveniment deja procesat nu mai reprocesează nimic. Pentru reconciliere manuală se folosește un eveniment nou al abonamentului (de exemplu o actualizare de metadata).

## Recomandare separată (NEAPLICATĂ): durata maximă de grație `past_due` pentru Pro

Starea de azi:
- **Stripe Live**, verificat doar în citire pe 24.12.2026 (Revenue recovery → Automations): reîncercări imediat după eșec, e-mail către echipă în ziua 28, anularea abonamentului în ziua 30;
- **Sandbox**: aceeași automatizare.

Cât timp regula rămâne așa, accesul Pro fără plată durează cel mult ~30 de zile după sfârșitul perioadei plătite. Apoi colaborările se suspendă și se închid la 60 de zile după ultima plată (V3-P3C).

Riscul: regula depinde de o setare din Stripe. Dacă cineva schimbă automatizarea în „lasă abonamentul past_due”, Stripe mută perioada mai departe la fiecare ciclu, iar accesul Pro ar continua nelimitat fără plată.

Recomandarea: o limită impusă de aplicație, independentă de Stripe. Accesul profesional e activ doar cât timp `paid_until` e gol (plătit) sau `acum < paid_until + 30 de zile`, aliniat cu ziua 30 din Stripe. Se aplică în `pc_pro_paid` / `pc_link_state` și în `pro-checkout`. Pentru Premium nu se schimbă nimic.

Este o regulă comercială. **Nu a fost aplicată** și așteaptă decizia proprietarului: 30 de zile, altă valoare sau nicio limită.
