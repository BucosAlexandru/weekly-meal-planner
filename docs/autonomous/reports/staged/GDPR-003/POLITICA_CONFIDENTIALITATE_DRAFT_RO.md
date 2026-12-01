# Politica de confidențialitate (meal-planner.ro): DRAFT v2 pentru jurist

> **DRAFT TEHNIC, NU E TEXT JURIDIC FINAL. Nu se publică înainte de validarea juridică și de completarea datelor firmei de către proprietar (decizia D10, 2026-11-28).**
> - **[DE COMPLETAT: …]** = informație pe care codul nu o poate ști. Nu am inventat-o.
> - **[DE DECIS: …]** = alegere a proprietarului.
> - **[DE VALIDAT JURIDIC: …]** = o propunere din decizia D10 sau o formulare care trebuie confirmată de jurist. **Propunerile nu sunt temeiuri legale și nici perioade finale.**
> - Faptele tehnice vin din codul fabricii (local, **încă nelansat în producție**: GDPR-002, SEC-003, SF-004, AC-003) și din harta datelor `reports/GDPR-001-data-map.md`. Producția de azi nu are încă ștergerea cu cod, transportul emailului doar în corpul cererii și recuperarea cu cod. Textul se publică doar după integrarea acestor lucrări (vezi `README.md`, pasul 0).
> - **[LA LANSARE …]** = o propoziție care descrie o funcție construită pe server, dar încă nefolosită de site. Se confirmă sau se scoate înainte de publicare.
> - Ce s-a schimbat față de draftul GDPR-002 e listat în `README.md`.
> - Traducerile în celelalte 13 limbi se fac doar după validarea textului românesc.

Ultima actualizare: **[DE COMPLETAT: data publicării]**

## 1. Cine este operatorul datelor

- Operator: **[DE COMPLETAT: denumirea legală / persoana fizică autorizată, forma juridică]**
- Sediu: **[DE COMPLETAT]**
- CUI / Nr. Registrul Comerțului: **[DE COMPLETAT]**
- Contact pentru protecția datelor: **[DE COMPLETAT: adresă de email dedicată]**
- Responsabil cu protecția datelor (DPO): **[DE DECIS: există sau nu este obligatoriu; dacă există, datele de contact]**

## 2. Ce date prelucrăm, de ce și cât timp

Coloana „Cât le păstrăm” conține, unde există, **propunerea D10** (de discutat cu juristul) și starea actuală din cod.

| Date | Când le primim | Scop | Temei legal (art. 6 GDPR) | Cât le păstrăm |
|---|---|---|---|---|
| Adresa de email | când cumperi un abonament (prin Stripe) | să știm că ai acces Premium | **[DE DECIS: probabil art. 6(1)(b), executarea contractului]** **[DE VALIDAT JURIDIC]** | propunere D10: cât e activ abonamentul + 24 de luni **[DE VALIDAT JURIDIC]** |
| ID client și ID abonament Stripe, data expirării, starea abonamentului | de la Stripe, după plată | gestionarea abonamentului (reînnoire, anulare, portal de facturare) | **[DE DECIS: art. 6(1)(b)]** | ca rândul de mai sus (același rând din tabelul `tokens`) **[DE VALIDAT JURIDIC]** |
| Utilizator Supabase Auth pentru recuperarea Premium (adresa de email + sesiunea de autentificare) **[LA LANSARE AC-003: de confirmat după ce interfața de recuperare e lansată și calea veche, fără verificare, e oprită (decizia proprietarului)]** | când un cumpărător cere un cod pe email ca să-și recupereze accesul Premium pe alt dispozitiv (AC-003, „cod unic pe email”). Codul se trimite **doar** adreselor care au cumpărat. Azi există doar partea de server; site-ul nu o folosește încă. | dovada că persoana controlează adresa de email înainte să primească acces Premium | **[DE DECIS: probabil art. 6(1)(b)]** **[DE VALIDAT JURIDIC]** | implementare actuală: utilizatorul **nu este șters automat** (nici la încetarea abonamentului); e șters doar la o cerere de ștergere (GDPR-002). Sesiunea expiră conform setărilor Supabase Auth. **[DE DECIS: termen de curățare după încetarea abonamentului]** |
| Utilizator temporar Supabase Auth pentru ștergere (email) | când ceri un cod de confirmare pentru ștergerea datelor | confirmarea identității celui care cere ștergerea | **[DE DECIS]** | implementare actuală: șters la confirmare. Utilizatorii neconfirmați: **[DE DECIS: termen de curățare]** |
| Date de plată (card, adresă de facturare, nume) | le colectează **Stripe**, nu noi; nu le vedem | plata | Stripe e operator sau împuternicit: **[DE DECIS: rolul exact conform contractului Stripe]** | propunere D10: conform obligațiilor contabile, păstrate la Stripe. Termenul legal: **[DE COMPLETAT / DE VALIDAT JURIDIC]** |
| Identificator anonim al browserului (`mp:anon`) și evenimente de utilizare (pagini vizitate, plan generat, clic pe PDF, început de checkout, țara dedusă din IP) | când folosești site-ul | statistici despre funcționarea site-ului, fără cookie-uri | **[DE DECIS: interes legitim art. 6(1)(f) sau consimțământ; vezi §7]** | propunere D10: evenimentele brute 13 luni, apoi doar agregate **[DE VALIDAT JURIDIC]** |
| Amprenta criptografică a emailului (HMAC), legată de un abonament activ | la activarea abonamentului | să măsurăm conversia fără a stoca emailul în statistici | **[DE DECIS]** | ca evenimentele (propunere D10: 13 luni) **[DE VALIDAT JURIDIC]** |
| Jurnal de solicitări de ștergere (amprenta emailului + rezultatul) | când ceri ștergerea datelor | dovada că am dat curs cererii; investigarea abuzurilor | **[DE DECIS: probabil art. 6(1)(c) sau (f)]** | propunere D10: 3 ani **[DE VALIDAT JURIDIC]** |
| Adresa IP | la fiecare cerere | protecție împotriva abuzului (limitare de cereri, inclusiv la codurile pe email) | **[DE DECIS: art. 6(1)(f)]** | implementare actuală: doar în memoria serverului, cât trăiește instanța (minute–ore). Jurnalele Vercel pot conține IP-ul (vezi rândul următor). **[DE CONFIRMAT ca angajament]** |
| Jurnalele serverului (Vercel) | la fiecare cerere | funcționare și securitate | **[DE DECIS]** | conform planului Vercel: **[DE COMPLETAT: perioada]** |

**Date pe care NU le colectăm:**
- Nu avem conturi cu parolă. Recuperarea Premium pe alt dispozitiv se va face cu un cod unic trimis pe email **[LA LANSARE AC-003: de confirmat după ce interfața de recuperare e lansată și calea veche, fără verificare, e oprită (decizia proprietarului)]**. Azi accesul Premium se verifică după adresa de email introdusă, fără cod.
- Nu setăm cookie-uri proprii.
- Nu cerem date despre sănătate.
- Restricțiile de dietă sau alergeni pe care le alegi în planificator (dacă funcția e lansată) rămân în browserul tău și nu sunt trimise serverului. **[DE CONFIRMAT de proprietar la lansarea funcției]**
- Planurile, favoritele și lista de cumpărături rămân doar în browserul tău (`localStorage`).

## 3. Cui transmitem datele (împuterniciți și terți)

| Furnizor | Rol | Ce primește | Transfer în afara SEE |
|---|---|---|---|
| Stripe | procesarea plăților | email, date de plată, identificator anonim al checkout-ului | **[DE COMPLETAT: mecanismul de transfer din DPA-ul Stripe]** |
| Supabase | baza de date și confirmarea prin email (cod unic) | email, date de abonament, evenimente, utilizatori Auth | **[DE COMPLETAT: regiunea proiectului Supabase]** |
| Brevo (propunere D10, furnizor UE) | trimiterea emailului cu codul unic, prin SMTP-ul configurat în Supabase Auth | adresa de email și codul | propunere: UE, fără transfer **[DE VALIDAT JURIDIC + DE COMPLETAT: DPA-ul Brevo semnat]** |
| Vercel | găzduire și jurnale | adresa IP, URL-uri, jurnale | **[DE COMPLETAT]** |
| Google Fonts, jsDelivr, Wikimedia/Spoonacular (imagini) | resurse încărcate de pagini | adresa IP a vizitatorului | **[DE DECIS: găzduire locală (recomandat, G8) sau menționare și temei]** |

(OpenAI nu mai apare: endpoint-urile `chat`/`coach` sunt eliminate în PR-002. Dacă proprietarul păstrează PR-002 nelansat, OpenAI trebuie adăugat aici.)

## 4. Drepturile tale

Ai dreptul de acces, rectificare, ștergere, restricționare, portabilitate și opoziție, precum și dreptul de a depune plângere la ANSPDCP (www.dataprotection.ro).

- **Ștergere automată:**
  - Pe pagina **[DE COMPLETAT: URL]** introduci emailul și primești un cod pe email.
  - După confirmare, ștergem datele de acces Premium, statisticile legate de ele și utilizatorul Supabase Auth.
  - Dacă ai un abonament activ, trebuie mai întâi să-l anulezi din „Gestionează abonamentul”.
  - **[DE DECIS cu juristul: ce se întâmplă cu abonamentele pe viață; azi sistemul refuză ștergerea lor automată (răspuns 409)]**
  - Stripe păstrează separat evidența plăților (vezi §2).
- **Pentru celelalte drepturi:** scrie la **[DE COMPLETAT: emailul de contact]**. Răspundem în cel mult o lună.
- **Datele din browser** (plan, favorite, emailul memorat și, după lansarea AC-003, sesiunea de recuperare) le poți șterge oricând din setările browserului. **[DE DECIS: buton „Uită-mă pe acest dispozitiv” în aplicație]**

## 5. Securitate

- Accesul la baza de date se face doar de pe server, cu cheie secretă.
- Datele de plată nu trec prin serverele noastre.
- Site-ul nu mai pune emailul în URL-uri, iar handlerele serverului nu îl scriu în clar în jurnale (SEC-003). Serverul mai acceptă temporar vechiul format (email în URL), pentru browserele care au încă versiunea veche a paginii.
- Recuperarea Premium cu cod pe email (AC-003) **[LA LANSARE AC-003: de confirmat după ce interfața de recuperare e lansată și calea veche, fără verificare, e oprită (decizia proprietarului)]**:
  - codurile au durată limitată și se pot folosi o singură dată;
  - numărul de încercări e limitat;
  - azi, până la oprirea căii vechi, accesul Premium se verifică după adresa de email introdusă, fără cod.
- Statisticile folosesc identificatori pseudonimi.

## 6. Minori

**[DE DECIS: vârsta minimă pentru cumpărare și utilizare; în România, art. 8 GDPR: 16 ani pentru consimțământ, dacă acesta e temeiul]** **[DE VALIDAT JURIDIC]**

## 7. Stocare locală și consimțământ

Site-ul nu folosește cookie-uri proprii. Folosește `localStorage` pentru:
- **funcționare:** plan, coșul planului, favorite, limbă, emailul memorat, contorul de PDF-uri descărcate în ultimele 24 de ore (limita planului gratuit) și, dacă funcțiile sunt lansate, sesiunea de recuperare Premium (AC-003) și restricțiile de dietă;
- **statistică:** identificatorul anonim `mp:anon`.

Pe paginile de rețete se folosește și `sessionStorage` (se șterge la închiderea filei) pentru a reveni la poziția din listă.

**[DE DECIS cu juristul: dacă identificatorul de statistică intră sub art. 5(3) din Directiva ePrivacy (Legea 506/2004) și cere consimțământ.]** Variante:
- (a) consimțământ înainte de setarea `mp:anon`;
- (b) statistici fără identificator persistent;
- (c) interes legitim + opt-out.

Implementarea tehnică pentru fiecare variantă e descrisă în `staged/RC-2026-11-27/GDPR-002/README.md`, secțiunea „Consimțământ”.

## 8. Modificări

Te anunțăm pe această pagină. **[DE DECIS: și prin email pentru abonați, la schimbări importante]**
