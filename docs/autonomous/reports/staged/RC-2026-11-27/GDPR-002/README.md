# GDPR-002: pregătit local (staged), NU aplicat

## Ce e implementat și testat (offline)

`files/api/delete-my-data.js` (diff în `patch.diff`): ștergerea datelor în doi pași, cu confirmarea identității prin cod trimis pe email, folosind **Supabase Auth**, deja inclus în proiect, fără serviciu nou.

| Cerință | Stare |
|---|---|
| Solicitarea ștergerii | `POST {step:'request', email}` → cod pe email; răspunde mereu `{sent:true}` (nu dezvăluie dacă există cont) |
| Confirmarea identității | `POST {step:'confirm', email, code}` → `verifyOtp`; un cod e valabil o singură dată, doar pentru adresa lui; limite de 3 coduri / 5 încercări pe oră pentru fiecare email |
| Ștergerea | rândurile `tokens`, evenimentele legate prin `email_hash` **și prin `anon_id`** (nou: înainte rămâneau), apoi utilizatorul temporar din Auth |
| Anti-spam | maximum 10 coduri pe oră pentru fiecare IP, indiferent de adrese (protejează cota de emailuri Auth); 3 pe oră pentru fiecare email |
| Browser partajat | ștergerea lui A nu atinge rândurile de statistică ce poartă amprenta altui email pe același `anon_id` |
| Protecții | abonament activ sau pe viață → 409 (întâi anulare); emailul de Auth nu funcționează → 503, nu se șterge nimic; vechiul flux într-un pas (doar emailul) e eliminat |
| Audit | `data_deletion_requested` cu amprenta emailului, niciodată emailul în clar; rândurile de audit supraviețuiesc ștergerii |
| Siguranța cheii | două clienturi Supabase: sesiunea utilizatorului verificat nu poate înlocui cheia de serviciu la apelurile către baza de date (testat) |

Teste: `tests/security/delete-my-data.test.mjs`, **13/13**. Mutații: **8/8 detectate** (`scratch_phase2/gdpr-mutants.mjs` + garda pentru browser partajat + limita pe IP):
- clientul comun;
- emailul utilizatorului verificat necomparat;
- blocarea abonamentului activ scoasă;
- evenimentele legate prin `anon_id` neșterse;
- auditul nepăstrat;
- fluxul vechi readus.

`files/tests/security/_lib/offline-backends.mjs`: fake-ul PostgREST primește suport pentru `DELETE` (adăugare, nimic schimbat în rest; fișierul aparține SEC-002 DONE, deci cere `grant`).

## Ce trebuie configurat de proprietar (nimic nu e făcut)

1. **Supabase → Authentication → Email:**
   - furnizorul de email trebuie activat;
   - **ambele** șabloane, „Magic Link” **și** „Confirm signup”, trebuie să conțină codul `{{ .Token }}`, fiindcă handlerul verifică un cod, nu un link;
   - „Confirm signup” e necesar pentru că fiecare solicitant e un utilizator Auth nou sau neconfirmat (utilizatorul temporar e șters la final), iar pentru aceștia Supabase trimite, după toate probabilitățile, șablonul de înregistrare (observația reviewerului, neverificată offline);
   - **verificare obligatorie pe un proiect de staging înainte de publicarea paginii:** cerere cu o adresă nouă, apoi verifici că emailul primit conține codul.
2. **SMTP:**
   - expeditorul implicit al Supabase are limite mici (câteva emailuri pe oră pentru tot proiectul) și Supabase îl declară nepotrivit pentru producție;
   - pentru volum real e nevoie de SMTP propriu, adică un **serviciu suplimentar**: **[DE DECIS]**;
   - pentru început, limita implicită poate fi suficientă pentru câteva cereri de ștergere pe zi.
3. **Utilizatori Auth neconfirmați:** cine cere un cod și nu confirmă lasă un utilizator în `auth.users`. Trebuie decisă o curățare periodică, cu termen **[DE DECIS]**, de exemplu un job SQL zilnic pentru utilizatorii mai vechi de 24 h care nu au confirmat.
4. **Pagina de ștergere:** pagina publică și formularul sunt interfață nouă, deci trec prin heavy lane (SB-13). Ce există:
   - `deletion-form.draft.js`, logica formularului în doi pași, nelegată de nicio pagină;
   - textele pentru 14 limbi se scriu după validarea juridică.
5. **Text juridic:** `legal/POLITICA_CONFIDENTIALITATE_DRAFT_RO.md`, `legal/TERMENI_SI_CONDITII_DRAFT_RO.md`. Nimic nu e final.

## Consimțământ (opțiuni, decizia proprietarului cu juristul)

Site-ul nu setează cookie-uri. Singura stocare locală care nu e strict necesară e `mp:anon`, identificatorul de statistică.

| Varianta | Implementare (după decizie) | Efort |
|---|---|---|
| (a) consimțământ înainte de `mp:anon` | banner minim; `analytics.js` nu creează `mp:anon` și nu trimite evenimente până la „Accept”; alegerea se salvează în `mp:consent` | ~0,5 zi + heavy lane UI |
| (b) fără identificator persistent | `analytics.js` trimite evenimente fără `anon_id`; se pierde funnel-ul per vizitator | ~2 h |
| (c) interes legitim + opt-out | link „Nu mă număra” în subsol → `mp:optout` | ~2 h + text |

Nu am implementat nicio variantă: depinde de decizia juridică.
