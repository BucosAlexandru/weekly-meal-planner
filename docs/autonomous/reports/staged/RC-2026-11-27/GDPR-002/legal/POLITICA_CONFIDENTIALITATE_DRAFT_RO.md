# Politica de confidențialitate (meal-planner.ro): DRAFT

> **DRAFT TEHNIC, NU E TEXT JURIDIC FINAL. Nu se publică înainte de validarea proprietarului și, recomandat, a unui jurist.**
> - Tot ce e marcat **[DE COMPLETAT: …]** e o informație pe care codul nu o poate ști și pe care nu am inventat-o.
> - Tot ce e marcat **[DE DECIS: …]** e o alegere a proprietarului; variantele sunt doar opțiuni.
> - Faptele tehnice provin din harta datelor `reports/GDPR-001-data-map.md`, actualizată cu patch-urile din `staged/RC-2026-11-27`.
> - Traducerile în celelalte 13 limbi se fac doar după validarea textului românesc.

Ultima actualizare: **[DE COMPLETAT: data publicării]**

## 1. Cine este operatorul datelor

- Operator: **[DE COMPLETAT: denumirea legală / persoana fizică autorizată, formă juridică]**
- Sediu: **[DE COMPLETAT]** · CUI / Nr. Registrul Comerțului: **[DE COMPLETAT]**
- Contact pentru protecția datelor: **[DE COMPLETAT: adresă de email dedicată]**
- Responsabil cu protecția datelor (DPO): **[DE DECIS: există / nu este obligatoriu; dacă există, datele de contact]**

## 2. Ce date prelucrăm, de ce și cât timp

| Date | Când le primim | Scop | Temei legal (art. 6 GDPR) | Cât le păstrăm |
|---|---|---|---|---|
| Adresa de email | când cumperi un abonament (prin Stripe) sau îți verifici accesul Premium | să știm că ai acces Premium și să-l poți recupera pe alt dispozitiv | **[DE DECIS: probabil art. 6(1)(b), executarea contractului]** | **[DE DECIS: ex. pe durata abonamentului + X luni]** |
| ID client și ID abonament Stripe, data expirării, starea abonamentului | de la Stripe, după plată | gestionarea abonamentului (reînnoire, anulare, portal de facturare) | **[DE DECIS: art. 6(1)(b)]** | **[DE DECIS]** |
| Date de plată (card, adresă de facturare, nume) | le colectează **Stripe**, nu noi; nu le vedem | plata | Stripe e operator/împuternicit: **[DE DECIS: rolul exact conform contractului Stripe]** | conform obligațiilor fiscale/contabile ale Stripe și ale operatorului: **[DE COMPLETAT: termenul legal aplicabil]** |
| Identificator anonim al browserului (`mp:anon`) și evenimente de utilizare (pagini vizitate, plan generat, clic pe PDF, început de checkout, țara dedusă din IP) | când folosești site-ul | statistici despre funcționarea site-ului, fără cookie-uri | **[DE DECIS: interes legitim art. 6(1)(f) sau consimțământ; vezi §7]** | **[DE DECIS]** |
| Amprenta criptografică a emailului (HMAC), legată de un abonament activ | la activarea abonamentului | să măsurăm conversia fără a stoca emailul în statistici | **[DE DECIS]** | **[DE DECIS]** |
| Jurnal de solicitări de ștergere (amprenta emailului + rezultatul) | când ceri ștergerea datelor | dovada că am dat curs cererii; investigarea abuzurilor | **[DE DECIS: probabil art. 6(1)(c)/(f)]** | **[DE DECIS]** |
| Utilizator temporar Supabase Auth (email) | când ceri un cod de confirmare pentru ștergere | confirmarea identității celui care cere ștergerea | **[DE DECIS]** | implementare actuală: șters la confirmare; utilizatorii neconfirmați: **[DE DECIS: termen de curățare]**; **[DE CONFIRMAT de proprietar ca angajament]** |
| Adresa IP | la fiecare cerere | protecție împotriva abuzului (limitare de cereri) | **[DE DECIS: art. 6(1)(f)]** | implementare actuală: doar în memoria serverului, cât trăiește instanța (minute–ore); jurnalele Vercel pot conține IP-ul (vezi rândul următor); **[DE CONFIRMAT ca angajament]** |
| Jurnalele serverului (Vercel) | la fiecare cerere | funcționare și securitate | **[DE DECIS]** | conform planului Vercel: **[DE COMPLETAT: perioada]** |

**Date pe care NU le colectăm:** nu avem conturi cu parolă, nu setăm cookie-uri proprii și nu cerem date despre sănătate. Planurile, favoritele și lista de cumpărături rămân doar în browserul tău (`localStorage`).

## 3. Cui transmitem datele (împuterniciți și terți)

| Furnizor | Rol | Ce primește | Transfer în afara SEE |
|---|---|---|---|
| Stripe | procesarea plăților | email, date de plată, identificator anonim al checkout-ului | **[DE COMPLETAT: mecanismul de transfer din DPA-ul Stripe]** |
| Supabase | baza de date și confirmarea prin email | email, date de abonament, evenimente | **[DE COMPLETAT: regiunea proiectului Supabase]** |
| Vercel | găzduire și jurnale | adresa IP, URL-uri, jurnale | **[DE COMPLETAT]** |
| Google Fonts, jsDelivr, Wikimedia/Spoonacular (imagini) | resurse încărcate de pagini | adresa IP a vizitatorului | **[DE DECIS: găzduire locală (recomandat, G8) sau menționare și temei]** |

(OpenAI nu mai apare: endpoint-urile `chat`/`coach` sunt eliminate în PR-002. Dacă proprietarul păstrează PR-002 nelansat, OpenAI trebuie adăugat aici.)

## 4. Drepturile tale

Ai dreptul de acces, rectificare, ștergere, restricționare, portabilitate și opoziție, precum și dreptul de a depune plângere la ANSPDCP (www.dataprotection.ro).

- **Ștergere, în mod automat:** pe pagina **[DE COMPLETAT: URL]** introduci emailul, primești un cod pe email și, după confirmare, ștergem datele de acces Premium, statisticile legate de ele și utilizatorul temporar.
  - Dacă ai un abonament activ, trebuie mai întâi să-l anulezi din „Gestionează abonamentul”.
  - Stripe păstrează separat evidența plăților (vezi §2).
- Pentru celelalte drepturi: **[DE COMPLETAT: emailul de contact]**, cu răspuns în cel mult o lună.
- Datele din browser (plan, favorite, emailul memorat) le poți șterge oricând din setările browserului. **[DE DECIS: buton „Uită-mă pe acest dispozitiv” în aplicație]**

## 5. Securitate

- Accesul la baza de date se face doar de pe server, cu cheie secretă.
- Datele de plată nu trec prin serverele noastre.
- Emailul nu apare în URL-uri și nici în jurnale în clar (SEC-003).
- Statisticile folosesc identificatori pseudonimi.

## 6. Minori

**[DE DECIS: vârsta minimă pentru cumpărare / utilizare; în România, art. 8 GDPR: 16 ani pentru consimțământ, dacă acesta e temeiul]**

## 7. Stocare locală și consimțământ

Site-ul nu folosește cookie-uri proprii. Folosește `localStorage` pentru:
- funcționare: plan, limbă, emailul memorat;
- identificatorul anonim de statistică `mp:anon`.

**[DE DECIS cu juristul: dacă identificatorul de statistică intră sub art. 5(3) din Directiva ePrivacy (Legea 506/2004) și cere consimțământ. Variante: (a) consimțământ înainte de setarea `mp:anon`; (b) statistici fără identificator persistent; (c) interes legitim + opt-out.]** Implementarea tehnică pentru fiecare variantă e descrisă în `GDPR-002/README.md`, secțiunea „Consimțământ”.

## 8. Modificări

Te anunțăm pe această pagină. **[DE DECIS: și prin email pentru abonați, la schimbări importante]**
