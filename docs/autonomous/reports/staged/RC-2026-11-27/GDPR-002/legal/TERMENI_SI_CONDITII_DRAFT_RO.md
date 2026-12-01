# Termeni și condiții (meal-planner.ro): DRAFT

> **DRAFT TEHNIC, NU E TEXT JURIDIC FINAL.**
> - **[DE COMPLETAT]** = informație pe care nu o am. **[DE DECIS]** = alegere a proprietarului.
> - Faptele despre produs provin din cod (`PREMIUM_PRODUCT_SPEC_V1.md`, `api/create-checkout-session.js`, `api/stripe-webhook.js`).
> - Prețurile și duratele trebuie verificate în Stripe Dashboard: nu le-am citit de acolo.

## 1. Părțile

Furnizor: **[DE COMPLETAT: denumire, CUI, sediu, contact]**. Utilizator: orice persoană care folosește site-ul.

## 2. Serviciul

meal-planner.ro generează planuri săptămânale de mese, liste de cumpărături și PDF-uri, din peste 700 de rețete, în 14 limbi.

- **Nu este un instrument medical.** Planurile nu înlocuiesc sfatul unui medic sau nutriționist.
- Valorile nutriționale afișate sunt estimative.
- Etichetele de dietă (vegetarian/vegan) și informațiile despre alergeni pot fi incomplete: absența unei mențiuni nu înseamnă că rețeta nu conține alergenul.
- **[DE DECIS: formularea finală de răspundere pentru alergii și diete]**

## 3. Gratuit și Premium

- Gratuit: PDF de 2 zile, fără listă de cumpărături (PPS §6). **[DE VERIFICAT: limitele exacte afișate pe site]**
- Premium: **[DE COMPLETAT: ce include, prețul și moneda, perioada de facturare (lunar/anual), conform produselor din Stripe]**
- Accesul Premium e legat de adresa de email folosită la plată.

## 4. Plată, reînnoire, anulare

- Plata e procesată de Stripe. Abonamentul se reînnoiește automat la sfârșitul fiecărei perioade, până la anulare.
- Anularea se face din „Gestionează abonamentul” (portalul Stripe). Accesul rămâne până la sfârșitul perioadei plătite (`cancel_at_period_end`).
- **Plată eșuată:** Stripe reîncearcă plata. În acest timp accesul se păstrează până la sfârșitul perioadei; dacă plata nu reușește, accesul se închide. **[DE DECIS: setarea de dunning din Stripe: câte încercări, după cât timp „anulat” sau „neplătit”]**
- **Dreptul de retragere (OUG 34/2014, 14 zile):** **[DE DECIS cu juristul: dacă și cum se aplică unui conținut digital furnizat imediat; formularea consimțământului expres și a renunțării la dreptul de retragere în checkout]**
- Rambursări: **[DE DECIS]**

## 5. Obligațiile utilizatorului

Fără abuz: fără cereri automate în masă, fără încercări de ocolire a limitelor și fără folosirea emailului altcuiva.

## 6. Proprietate intelectuală

**[DE COMPLETAT: drepturile asupra textelor și rețetelor; imaginile provin din surse terțe (Wikimedia, Spoonacular): condițiile de licență trebuie verificate și menționate]**

## 7. Limitarea răspunderii

**[DE DECIS cu juristul]**

## 8. Date personale

Vezi Politica de confidențialitate (**[DE COMPLETAT: URL]**).

## 9. Legea aplicabilă și litigii

**[DE DECIS: legea română; instanțele competente; platformele ANPC SAL/SOL (link-uri obligatorii pentru comerț online în România)]**

## 10. Modificări

**[DE DECIS: preaviz pentru abonați]**
