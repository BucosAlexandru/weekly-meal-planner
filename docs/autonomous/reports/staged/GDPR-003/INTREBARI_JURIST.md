# Întrebări pentru jurist: meal-planner.ro (GDPR-003, pas 1)

Pregătit de agent pe 2026-11-30, pe baza drafturilor v2 din acest folder. Nu conține răspunsuri: răspunsurile vin de la jurist și de la proprietar.
P = `POLITICA_CONFIDENTIALITATE_DRAFT_RO.md`, T = `TERMENI_SI_CONDITII_DRAFT_RO.md`. La final, un tabel leagă fiecare marcaj din drafturi de o întrebare de aici.

## A. Date pe care le furnizează sau le confirmă proprietarul (înainte de jurist)

1. Datele operatorului: denumire, formă juridică, sediu, CUI / Nr. Reg. Com., email de contact pentru protecția datelor (P §1, P §4, T §1).
2. Regiunea proiectului Supabase (P §3).
3. Perioada de păstrare a jurnalelor din planul Vercel (P §2).
4. DPA-urile semnate cu Stripe, Supabase, Vercel și (propus) Brevo, cu mecanismul de transfer în afara SEE din fiecare (P §3).
5. Produsele Premium din Stripe: ce includ, preț, monedă, perioadă (T §3). Limitele exacte ale planului gratuit, așa cum apar pe site (T §3).
6. URL-urile paginilor publice: politica de confidențialitate, pagina de ștergere (P §4, T §8). Data publicării (P, antet).
7. Confirmarea, la lansarea restricțiilor de dietă, că acestea rămân doar în browser (P §2).
31. După lansarea interfeței de recuperare AC-003 și oprirea căii vechi (accesul Premium după emailul introdus, fără cod), care e decizia ta: confirmarea sau scoaterea propozițiilor marcate [LA LANSARE AC-003] (P §2, §5, §7; T §3). Până atunci, textul spune explicit că accesul se verifică după emailul introdus.

## B. Temeiuri legale și retenție (P §1, P §2)

8. Este obligatoriu un responsabil cu protecția datelor (DPO, art. 37 GDPR) pentru acest serviciu? Dacă nu, ce mențiune facem (P §1)?
9. Temeiul pentru email + datele de abonament: art. 6(1)(b)? (P §2)
10. Utilizatorii Supabase Auth creați la recuperarea Premium (AC-003) și la ștergere:
    - Ce temei au?
    - Azi utilizatorii de recuperare nu se șterg automat, nici după încetarea abonamentului. Ce termen de curățare stabilim?
    - Ce termen de curățare au utilizatorii neconfirmați?
11. Retenția propusă în D10, de validat:
    - `tokens`: cât e activ abonamentul + 24 de luni;
    - evenimentele brute: 13 luni, apoi agregate;
    - jurnalul de ștergeri: 3 ani;
    - plățile: conform obligațiilor contabile, la Stripe (ce termen legal?). (P §2)
12. Amprenta criptografică (HMAC) a emailului folosită în statistici: ce temei are? Este date personale pseudonimizate sau anonime? Cât o păstrăm (D10 propune același termen ca evenimentele, 13 luni)? (P §2)
13. Temeiul pentru jurnalul de ștergeri: art. 6(1)(c) sau (f)? (P §2)
14. Adresa IP folosită la limitarea cererilor și în jurnalele Vercel:
    - Ce temei are?
    - Putem afirma, ca angajament public, că IP-ul stă doar în memoria serverului, cât trăiește instanța? (P §2)
15. Rolul Stripe: operator sau împuternicit? (P §2)

## C. Stocare locală, consimțământ, terți (P §3, P §7)

16. Intră identificatorul `mp:anon` din `localStorage` sub art. 5(3) din Directiva ePrivacy (Legea 506/2004)? Ce temei au evenimentele de utilizare? Ce variantă alegem?
    - (a) consimțământ înainte de setare;
    - (b) statistici fără identificator persistent;
    - (c) interes legitim + opt-out. (P §2, P §7)
17. Resursele terțe (Google Fonts, jsDelivr, imagini Wikimedia/Spoonacular) expun IP-ul vizitatorului. Le găzduim local sau le menționăm? Cu ce temei? (P §3)

## D. Drepturi și ștergere (P §4)

18. Abonamentele pe viață: azi ștergerea automată e refuzată (409). Ce răspundem unei cereri de ștergere de la un abonat pe viață?
19. Abonamentele active: e corectă condiția „anulează întâi din portal”?
20. Formularul public de ștergere (draft `staged/RC-2026-11-27/GDPR-002/deletion-form.draft.js`, flux în doi pași cu cod pe email): e suficient ca verificare a identității?
21. E necesar un buton „Uită-mă pe acest dispozitiv”? (P §4)

## E. Minori și modificări (P §6, P §8, T §10)

22. Vârsta minimă pentru cumpărare și pentru utilizare (P §6).
23. Cum anunțăm modificările:
    - notificare prin email pentru abonați la schimbări importante (P §8);
    - ce preaviz dăm abonaților la modificarea termenilor (T §10).

## F. Termeni (T)

24. Formularea de răspundere pentru alergii și diete (T §2). Proprietarul a cerut: fără „garantat sigur”, explicarea contaminării încrucișate și a verificării etichetelor.
25. Dreptul de retragere de 14 zile pentru conținut digital furnizat imediat: formularea consimțământului expres în checkout (T §4).
26. Politica de rambursări și setarea de dunning din Stripe (T §4).
27. Limitarea răspunderii (T §7).
28. Legea aplicabilă, instanțele competente, link-urile ANPC SAL/SOL (T §9).
29. Proprietatea intelectuală și licențele imaginilor terțe (T §6).

## G. Furnizorul de email (D10)

30. Brevo (UE) ca furnizor SMTP pentru codurile Supabase Auth: e nevoie de un DPA separat? Ce mențiuni intră în P §3?

## Tabel de trasabilitate: fiecare marcaj → întrebare

Rândurile sunt cele din drafturile v2; antetele care doar explică marcajele nu sunt incluse. Tabelul e generat automat din conținutul rândurilor, deci se regenerează după orice modificare a drafturilor.

| Draft:rând | Marcaj (rezumat) | Întrebare |
|---|---|---|
| P:12 | data publicării | A6 |
| P:16 | operator, sediu, CUI, contact | A1 |
| P:17 | operator, sediu, CUI, contact | A1 |
| P:18 | operator, sediu, CUI, contact | A1 |
| P:19 | operator, sediu, CUI, contact | A1 |
| P:20 | DPO | B8 |
| P:28 | email: temei, retenție | B9, B11 |
| P:29 | ID-uri Stripe: temei, retenție | B9, B11 |
| P:30 | utilizator Auth recuperare: temei, curățare, lansare AC-003 | B10, A31 |
| P:31 | utilizator Auth ștergere: temei, curățare | B10 |
| P:32 | date de plată: rolul Stripe, termen legal | B15, B11 |
| P:33 | `mp:anon` + evenimente: temei, retenție | C16, B11 |
| P:34 | HMAC email: temei, retenție | B12 |
| P:35 | jurnal de ștergeri: temei, retenție | B13, B11 |
| P:36 | IP: temei, angajament de retenție | B14 |
| P:37 | jurnale Vercel: temei, perioadă | B14, A3 |
| P:40 | recuperare cu cod (lansare AC-003) | A31 |
| P:43 | restricțiile rămân în browser | A7 |
| P:50 | Stripe: transfer în afara SEE | A4 |
| P:51 | Supabase: regiune | A2 |
| P:52 | Brevo: DPA | G30, A4 |
| P:53 | Vercel: transfer | A4 |
| P:54 | resurse terțe | C17 |
| P:63 | URL pagina de ștergere | A6 |
| P:66 | abonamente pe viață (409) | D18 |
| P:68 | email de contact | A1 |
| P:69 | buton „Uită-mă” | D21 |
| P:76 | limitele codurilor (lansare AC-003) | A31 |
| P:84 | vârsta minimă | E22 |
| P:94 | consimțământ `mp:anon` | C16 |
| P:103 | anunțarea modificărilor | E23 |
| T:13 | date furnizor | A1 |
| T:28 | răspundere alergii/diete | F24 |
| T:32 | limitele planului gratuit | A5 |
| T:33 | produse Premium | A5 |
| T:35 | recuperare cu cod (lansare AC-003) | A31 |
| T:41 | dunning | F26 |
| T:42 | drept de retragere | F25 |
| T:43 | rambursări | F26 |
| T:54 | proprietate intelectuală | F29 |
| T:58 | limitarea răspunderii | F27 |
| T:62 | URL politica | A6 |
| T:66 | lege, instanțe, ANPC | F28 |
| T:70 | preaviz modificări | E23 |
