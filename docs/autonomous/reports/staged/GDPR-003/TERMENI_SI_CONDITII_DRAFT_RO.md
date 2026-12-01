# Termeni și condiții (meal-planner.ro): DRAFT v2 pentru jurist

> **DRAFT TEHNIC, NU E TEXT JURIDIC FINAL. Nu se publică înainte de validarea juridică și de completarea datelor firmei (D10).**
> - **[DE COMPLETAT]** = informație pe care nu o am.
> - **[DE DECIS]** = alegere a proprietarului.
> - **[DE VALIDAT JURIDIC]** = formulare care trebuie confirmată de jurist.
> - Faptele despre produs provin din cod (`PREMIUM_PRODUCT_SPEC_V1.md`, `api/create-checkout-session.js`, `api/stripe-webhook.js`, `api/verify-access.js`, `public/js/diet-filter.js`).
> - Prețurile și duratele trebuie verificate în Stripe Dashboard: nu le-am citit de acolo.
> - Codul citat e codul fabricii, **încă nelansat în producție** (AC-003, SF-004). **[LA LANSARE …]** = funcție construită pe server, dar încă nefolosită de site; se confirmă sau se scoate înainte de publicare.

## 1. Părțile

- **Furnizor:** **[DE COMPLETAT: denumire, CUI, sediu, contact]**
- **Utilizator:** orice persoană care folosește site-ul.

## 2. Serviciul

meal-planner.ro generează planuri săptămânale de mese, liste de cumpărături și PDF-uri, din peste 700 de rețete, în 14 limbi.

- **Nu este un instrument medical.** Planurile nu înlocuiesc sfatul unui medic sau nutriționist.
- **Valorile nutriționale** afișate sunt estimative.
- **Restricții de dietă și alergeni** (dacă funcția e lansată; formulare provizorie, cerută de proprietar în D14):
  - Planificatorul exclude rețetele care conțin sau pot conține alergenul ales, precum și rețetele despre care nu avem date suficiente.
  - Când prea puține rețete se potrivesc, îți spunem acest lucru, în loc să relaxăm restricția.
  - **Nu garantăm că o rețetă este sigură pentru alergici.** Produsele procesate diferă între producători, iar contaminarea încrucișată (în fabrică sau în bucătărie) nu poate fi exclusă de nicio rețetă.
  - **Citește întotdeauna eticheta fiecărui produs.**
  - Restricțiile „vegetarian” și „vegan” acceptă doar rețete cu eticheta verificată (vegan: înregistrare verificată, plus eticheta vegetariană revizuită și niciun produs animal confirmat sau posibil în ingrediente).
  - **[DE VALIDAT JURIDIC: formularea finală de răspundere pentru alergii și diete]**

## 3. Gratuit și Premium

- **Gratuit:** planificatorul se folosește fără cont. PDF de 2 zile, fără listă de cumpărături (PPS §6). **[DE VERIFICAT: limitele exacte afișate pe site]**
- **Premium:** **[DE COMPLETAT: ce include, prețul și moneda, perioada de facturare (lunar sau anual), conform produselor din Stripe]**
- **Accesul Premium** e legat de adresa de email folosită la plată și de abonamentul Stripe, nu de un anumit dispozitiv.
  - Pe un dispozitiv nou îl recuperezi confirmând adresa de email printr-un cod unic primit pe email, fără o nouă plată (AC-003). **[LA LANSARE AC-003: de confirmat după ce interfața de recuperare e lansată și calea veche, fără verificare, e oprită (decizia proprietarului)]**

## 4. Plată, reînnoire, anulare

- Plata e procesată de Stripe. Abonamentul se reînnoiește automat la sfârșitul fiecărei perioade, până la anulare.
- **Anularea** se face din „Gestionează abonamentul” (portalul Stripe). Accesul rămâne până la sfârșitul perioadei plătite (`cancel_at_period_end`).
- **Plată eșuată:** Stripe reîncearcă plata. În acest timp accesul se păstrează până la sfârșitul perioadei; dacă plata nu reușește, accesul se închide. **[DE DECIS: setarea de dunning din Stripe: câte încercări, după cât timp „anulat” sau „neplătit”]**
- **Dreptul de retragere (OUG 34/2014, 14 zile):** **[DE DECIS cu juristul: dacă și cum se aplică unui conținut digital furnizat imediat; formularea consimțământului expres și a renunțării la dreptul de retragere în checkout]**
- **Rambursări:** **[DE DECIS]**

## 5. Obligațiile utilizatorului

Sunt interzise:
- abuzul, inclusiv cererile automate în masă;
- încercările de ocolire a limitelor, inclusiv a limitelor pentru codurile de confirmare (după lansarea AC-003);
- folosirea adresei de email a altcuiva.

## 6. Proprietate intelectuală

**[DE COMPLETAT: drepturile asupra textelor și rețetelor; imaginile provin din surse terțe (Wikimedia, Spoonacular): condițiile de licență trebuie verificate și menționate]**

## 7. Limitarea răspunderii

**[DE DECIS cu juristul]** **[DE VALIDAT JURIDIC]**

## 8. Date personale

Vezi Politica de confidențialitate (**[DE COMPLETAT: URL]**).

## 9. Legea aplicabilă și litigii

**[DE DECIS: legea română; instanțele competente; platformele ANPC SAL/SOL (link-uri obligatorii pentru comerț online în România)]** **[DE VALIDAT JURIDIC]**

## 10. Modificări

**[DE DECIS: preaviz pentru abonați]**
