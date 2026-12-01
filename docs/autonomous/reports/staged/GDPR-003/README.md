# GDPR-003, pas 1: pachetul pentru jurist

Nimic din acest folder nu este publicat, tradus sau trimis. Nimic din `public/` nu s-a schimbat.

## Conținut

| fișier | ce este |
|---|---|
| `POLITICA_CONFIDENTIALITATE_DRAFT_RO.md` | draft v2 al politicii de confidențialitate |
| `TERMENI_SI_CONDITII_DRAFT_RO.md` | draft v2 al termenilor |
| `INTREBARI_JURIST.md` | 31 de întrebări deschise (A–G) și un tabel, generat din conținut, care leagă fiecare marcaj din drafturi (44 de rânduri) de o întrebare |

## Ce s-a schimbat față de drafturile GDPR-002 (`staged/RC-2026-11-27/GDPR-002/legal/`)

- **Propunerile D10 (2026-11-28)** au fost adăugate doar ca propuneri, marcate **[DE VALIDAT JURIDIC]**:
  - retenția: `tokens` + 24 de luni, evenimente 13 luni, jurnalul de ștergeri 3 ani, plățile la Stripe;
  - Brevo (UE) ca furnizor de email.
- **AC-003 (recuperarea Premium cu cod pe email):**
  - un rând nou în P §2 (utilizatori Supabase Auth pentru cumpărători; codul se trimite doar adreselor care au cumpărat);
  - Brevo în P §3;
  - P §5 (coduri limitate în timp, o singură folosire, încercări limitate);
  - T §3 (acces legat de email + abonament, nu de dispozitiv; recuperare fără plată nouă);
  - T §5 (fără ocolirea limitelor la coduri).
- **SF-004 / D14 (restricții de dietă și alergeni):**
  - T §2, formulare provizorie: excludere strictă, date necunoscute excluse, mesaj când sunt prea puține rețete, fără „garantat sigur”, contaminare încrucișată, citirea etichetelor;
  - P §2: restricțiile rămân în browser (de confirmat la lansare).
- **Abonamentele pe viață (409)** apar acum explicit în P §4 ca întrebare pentru jurist.
- Nu am completat nicio dată a firmei, niciun temei legal și nicio perioadă finală.

## Ce trebuie să furnizeze proprietarul

Secțiunea A din `INTREBARI_JURIST.md`: datele firmei, regiunea Supabase, retenția jurnalelor Vercel, DPA-urile, produsele Stripe.

## Ordinea până la publicare

0. Integrarea în producție a lucrărilor locale pe care drafturile le descriu: GDPR-002 (ștergere cu cod), SEC-003 (emailul doar în corpul cererii), SF-004 (restricții) și AC-003 (recuperare cu cod: interfața după macheta SB-13, apoi oprirea căii vechi fără verificare). Azi niciuna nu e pe `main`. Propozițiile marcate **[LA LANSARE …]** se confirmă sau se scot după acest pas.
1. Proprietarul completează datele firmei (secțiunea A).
2. Juristul răspunde la secțiunile B–G și validează textul românesc.
3. Se scrie textul românesc final (se elimină toate marcajele).
4. Se fac cele 13 traduceri (regula CLAUDE.md: toate cele 14 limbi).
5. Paginile publice și formularul de ștergere, care folosește endpoint-ul GDPR-002 în doi pași (`api/delete-my-data.js`). Asta e pasul 2 al GDPR-003, cu aprobarea de integrare.
6. Proprietarul configurează SMTP-ul Brevo în Supabase Auth. Până atunci, codurile pe email (ștergere și recuperare Premium) depind de SMTP-ul implicit Supabase, limitat ca volum și nepotrivit pentru producție (D10). Dacă Supabase Auth nu poate trimite emailul, endpoint-urile răspund 503 și nu acordă și nu șterg nimic.
