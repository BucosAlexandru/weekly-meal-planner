# Decizii owner SB-00…SB-16 — brief pentru aprobare (2026-11-22)

Sursa: `MEAL_PLANNER_V2_MASTER_SPEC.md` (tabelul SB) și `IMPLEMENTATION_BACKLOG.md`, citite fără audituri noi. **Backlog-ul nu a fost modificat.** Recomandările de mai jos sunt doar propuneri; owner-ul decide.

**Atenție la ce deblochează o decizie.** Din cele 22 de task-uri blocate de decizii, doar **3** devin executabile autonom după decizia SB: FD-005, SF-002 și TC-002. Celelalte au și `autonomy=human` și/sau `risk=high`, așa că fabrica le preia numai dacă owner-ul le marchează explicit `autonomy=auto` sau aprobă o rulare supervizată. Pentru fiecare task, tabelul arată și această condiție.

## 1. Tabel ordonat după impact (deblocare backlog + lansare comercială)

„Acum” = se poate decide cu informațiile existente. „Info” = e nevoie de date, de interviuri sau de un avocat.

| # | Decizie | Opțiuni | Recomandare (argument) | Deblochează | Riscuri | Când |
|---|---|---|---|---|---|---|
| 1 | **SB-14 Calea de integrare** a lucrului fabricii pe `main` | (a) commit-uri revizuite pe `factory/v3` + un PR consolidat; (b) cherry-pick task cu task; (c) merge direct | **(a)**: un singur PR, structurat pe task-uri, revizuit de owner; deploy separat, după verificare pe preview Vercel. Nimic din V2 nu e live fără asta. | Lansarea oricărui task DONE (28) | T: conflicte cu `main`, care s-a mișcat; C: 0 valoare livrată până la integrare; GDPR: — | **Acum** (cere și aprobarea pentru commit-uri) |
| 2 | **SB-13 UI „heavy-lane”**: machetă + feedback înainte de schimbări de UI | (a) machetă aprobată de owner în chat; (b) machetă + 3–5 utilizatori; (c) fără regulă | **(a) pentru schimbări mici, (b) pentru onboarding/pricing/premium.** E singura decizie care deblochează 9 task-uri, iar fabrica poate produce macheta HTML statică. | PL-002, PL-003, PL-004, AC-002, SF-004, HH-002, PS-002, TC-003, AW-002 (toate human) | T: mic; C: fără regulă, risc de UI respins de utilizatori; GDPR: — | **Acum** (decizie de proces) |
| 3 | **SB-12 Baza GDPR**: text de confidențialitate, furnizor de e-mail tranzacțional, retenție | furnizor: Brevo (UE), Resend, Postmark, Amazon SES; retenție: per tip de date | **Furnizor din UE (Brevo, free tier).** Retenție: `tokens` cât e activ abonamentul + 24 de luni; `events` brute 13 luni, apoi agregate; jurnalul de ștergeri 3 ani; Stripe după obligațiile contabile. Textul se generează din harta GDPR-001 și e verificat de un jurist. | GDPR-002 (human, high) | T: mic; C: **fără politică de confidențialitate, lansarea comercială în UE e riscantă**; GDPR: riscul rezidual din `delete-my-data` rămâne până există e-mail de confirmare | **Acum** pentru furnizor și retenție; **info** pentru datele operatorului (firmă/PFA) și revizia juridică |
| 4 | **SB-01 Nutriția euristică** pe 336 de pagini și în JSON-LD | păstrare cu disclaimer; ascundere până la verificare; pe pagină da, în JSON-LD nu | **Scoasă din JSON-LD imediat** (datele structurate prezintă valorile ca fapte pentru Google), păstrată pe pagină cu „valori estimative” până la SB-02. Interdicția PPS de kcal se aplică planificatorului, nu paginilor de rețetă. | FD-006 (human, P1) | T: mic (generator); C: posibilă pierdere de rich-results; GDPR: — (risc legal/de încredere la afirmații nutriționale false) | **Acum** |
| 5 | **SB-05 Alergeni**: listă, standard de verificare, formulare, răspundere | listă UE-14 / extinsă; verificare umană per rețetă / automată; afișare doar „verificat” / și euristic | **UE-14 ca vocabular** (deja în schema FD-003). **Afișare doar pentru valorile verificate de un om** (`verified: true` + `ref`), pilot pe cele 20 de rețete, disclaimer „nu e un instrument medical; verificați etichetele”, fără afirmații de tip „fără X” înainte de verificare. | SF-002 (**auto**), apoi SF-004 (human, high) | T: mediu; C: filtrele de alergeni sunt o funcție cerută; GDPR: date de sănătate dacă se salvează preferințe (consimțământ explicit, art. 9) | **Acum** pentru model și pilot; **info** pentru textul de răspundere (jurist) |
| 6 | **SB-03 Modelul de cont** | A status quo; B date pe server legate de e-mail; C Supabase Auth cu magic link; C-lite (link doar pentru acțiuni distructive) | **C-lite acum** (folosește același furnizor de e-mail ca SB-12, închide riscul la ștergere), **C** după machetele SB-13. **Nu B**: date pe server cu o identitate slabă. | AC-003 (human, high), parțial AC-002 | T: mediu (auth); C: conturi = retenție și sincronizare între dispozitive; GDPR: mai multe date → politică + export/ștergere | **Acum** C-lite; C după SB-12/SB-13 |
| 7 | **SB-02 Sursa nutriției** | manuală per rețetă; calculată din ingrediente (bază de date + licență); hibrid | **Calculată la nivel de ingredient din USDA FoodData Central** (domeniu public), pe overlay-ul FD-004, cu **verificare umană** înainte de `verified: true`; pilot pe cele 20 de rețete. | FD-005 (**auto**), apoi PR-001 | T: mediu (cantitățile sunt rezolvate complet doar pe 95/193 de rânduri, deci multe rețete rămân incomplete); C: precizie ±; GDPR: — | **Acum** sursa; **info**: cine verifică |
| 8 | **SB-04 Limba planificatorului** | L1 o singură limbă; L2 limbă separată pentru conținutul planului; L3 per suprafață | **L1 acum** (nicio cerere documentată, iar PDF-ul arab nu e gata), cu reevaluare după conturi. | AC-002 (recomandat: amânat/închis) | T: L2/L3 cost mare de teste (14×14); C: mic; GDPR: — | **Acum** |
| 9 | **SB-08 Echipamente / resturi / costuri** | vocabular de echipamente; semantica resturilor; sursa de cost în afara RO | **Echipamente: vocabularul `EQUIPMENT` din schema FD-003, acum. Resturi și costuri non-RO: amânate.** | TC-002 (**auto**); TC-003 rămâne blocat | T: mic; C: filtru util („fără cuptor”); GDPR: — | **Acum** (doar echipamentele) |
| 10 | **SB-00 `docs/MASTER_ROADMAP.md`** | commit sau declarat învechit | **Declarat ca sursă a deciziilor de strategie și comis odată cu SB-14** (e cea mai nouă versiune a strategiei). | — (precedență) | — | **Acum** |
| 11 | **SB-06 Gospodăria** | doar mărimea gospodăriei (scalare de porții); membri cu constrângeri individuale | **Doar mărimea gospodăriei** (multiplicator de porții), fără constrângeri per membru în V2. | HH-002 (human) | T: mic; C: mediu; GDPR: constrângerile per membru ar fi date de sănătate | **Acum** (varianta simplă) |
| 12 | **SB-16 Modurile One Meal / One Day** | unificare cu săptămâna; eliminare | **Decizie bazată pe utilizare**: eliminare dacă analytics arată < 5% din sesiuni, altfel unificare. | PL-005 (human) | T: mic; C: simplificare; GDPR: — | **Info** (citirea evenimentelor din Supabase de către owner) |
| 13 | **SB-10 Recenzii / comunitate** | da / nu; moderare; termeni pentru conținut generat de utilizatori | **Nu în V2** (moderare + termeni UGC + spam; spec-ul o interzice până există date reale). | RD-002 (închis/amânat) | T: —; C: —; GDPR: conținut generat de utilizatori = date personale + moderare | **Acum** (amânare) |
| 14 | **SB-15 Test cu utilizatori pentru drag/swap** | ≥ 3 din 5 testeri încearcă drag | **Testul cu 5 persoane pe macheta din SB-13** | PL-003 (human) | — | **Info** (test) |
| 15 | **SB-07 Cămară și substituții** | după interviuri (PPS §5) | **Amânat până la interviuri.** | PS-002, PS-003 (human) | C: risc de funcție nefolosită | **Info** (interviuri) |
| 16 | **SB-09 Memoria gusturilor** | ce semnale, local sau în cont | **Amânat până la pragurile din FUNNEL** (date de utilizare). | AW-002 (human, high) | GDPR: profilare (transparență) | **Info** (date) |
| 17 | **SB-11 Funcții Pro** | semnal comercial de la 5–10 profesioniști | **Amânat** (condiționat explicit în spec). | PR-001 (human, high) | C: cost fără cerere validată | **Info** (interviuri) |

**Task-uri blocate fără SB, care cer doar owner-ul:**
- **SEC-001 (P1):** chestiuni deschise de securitate la billing (allowlist `priceId`, evenimente webhook, rate-limit durabil). Recomandare: aprob rulare supervizată.
- **PR-002:** endpoint-urile AI nefolosite. Recomandare: dezactivarea lor până la Pro (cost și suprafață de atac). Atenție: cardurile de prețuri promovează „funcții AI”, iar textul trebuie corelat.
- **MOB-001:** testare pe telefoane reale; necesită hardware.

**Ordinea propusă pentru aprobare (impact maxim, decizii luabile acum):** SB-14, SB-13, SB-01, SB-05, SB-02, SB-08, SB-04, SB-00, SB-10. Apoi SB-12 și SB-03 (C-lite), după alegerea furnizorului de e-mail. Ce rulează autonom imediat după aprobare: **SF-002, FD-005, TC-002**. Ce rulează supervizat, dacă owner-ul aprobă: FD-006, SEC-001, plus machetele SB-13.

## 2. PDF-002 (arabă) — soluția recomandată

**Problema de fond:** @react-pdf (textkit 7 + fontkit 2) aplică incomplet regulile de formare ale scrierii arabe, scrie stratul de text în ordine vizuală (copierea și căutarea nu funcționează) și nu are suport de bidi la nivel de layout. Un font mai bun reduce defectele de glife și suprapunerile, dar **nu poate repara stratul de text**, pe care owner-ul îl cere explicit.

| Opțiune | Glife | Strat de text logic | Cost / risc |
|---|---|---|---|
| A. Font Noto Naskh Arabic / Amiri (OFL) în @react-pdf | probabil corecte | **nu** | mic |
| B. PDF pe server prin Chromium headless (HTML → PDF, HarfBuzz + bidi) pentru `ar` | corecte | **da** | mediu: funcție Vercel ~50 MB (@sparticuz/chromium), cold start 2–5 s, cost per PDF |
| C. Pagină HTML optimizată pentru tipărire (`@media print`) pentru `ar`, salvată de utilizator cu „Salvează ca PDF” din browser | corecte (browserul) | **da** | **foarte mic**, fără infrastructură; UX: un pas în plus pentru utilizator |

**Recomandare: C acum, B doar dacă e nevoie de PDF descărcabil direct.** C satisface toate cele trei condiții ale owner-ului (glife, fără suprapuneri, text copiabil și căutabil), refolosește datele planului și nu atinge restul de 13 limbi. Blocajul 422 pentru `ar` din endpoint rămâne; doar UI-ul oferă pentru `ar` varianta „Tipărește / Salvează PDF”. Lucrul necomis existent pe PDF-002 (renderer 4.9.0, `mirrorForRtl`) rămâne util pentru celelalte limbi, iar upgrade-ul renderer-ului a fost deja aprobat. **Decizia owner-ului:** acceptă UX-ul „Salvează ca PDF din browser” pentru arabă (C), sau alege B cu costul ei.

## 3. Izolarea datelor experimentale FD-004 de producție

**Fapt:** GitHub Pages e activ, construit din rădăcina `main` (tip legacy, CNAME meal-planner.ro, fără `.nojekyll`). Pages publică **tot repository-ul**, nu doar `data/enrichment/`, ci și `docs/autonomous/` (rapoarte interne, decizii), `scripts/` etc. Vercel servește doar `public/`.

| Opțiune | Efect | Cost |
|---|---|---|
| 1. **Dezactivarea GitHub Pages** (dacă meal-planner.ro e servit de Vercel) | nimic din afara `public/` nu mai e public | zero; owner-ul verifică DNS-ul |
| 2. Pages prin GitHub Actions care publică doar `public/` | Pages = aceeași suprafață ca Vercel | mic (un workflow) |
| 3. `_config.yml` cu `exclude: [data, docs, scripts, tests]` (Jekyll) | excludere punctuală | mic, dar fragil |
| 4. Mutarea overlay-ului | nu ajută cât timp Pages servește tot repo-ul | — |

**Recomandare: 1 dacă domeniul e pe Vercel; altfel 2.** În plus:
- un test CI care cere ca nimic din `data/enrichment/**` să nu fie importat de `public/`, `api/` sau de generatoare (există deja: `tests/enrichment/not-exposed.test.mjs`);
- marcajul `stage: "pilot"` + `verified: false` rămâne obligatoriu până la SB-02/SB-05.

**Decizia owner-ului:** verifică cine servește meal-planner.ro (Vercel sau Pages) și aprobă 1 sau 2. Nimic nu e expus până la merge.

## 4. După aprobare (fără a modifica nimic până atunci)

1. Înregistrez deciziile aprobate în `OWNER_DECISIONS.md`.
2. Elimin `blocker=SB-xx` din task-urile deblocate.
3. Schimb `autonomy`/`risk` doar acolo unde owner-ul aprobă explicit.
4. Rulez autonom task-urile devenite READY, în modul NO-COMMIT, cu gate, review independent și checkpoint.
5. Fără commit, push, merge sau deploy; producția rămâne neatinsă.
## PDF-002 — browser-engine route: Arabic font findings (2026-11-22, local, Edge headless)

Fixture: scripts/pdf/fixture-plan.mjs buildFixturePlan('ar') → html-plan.mjs → Edge --print-to-pdf (11 pages, ~1.8 s).
Metric: Arabic-word coverage of the extracted text vs. the source plan (466 distinct words, harakat stripped).

| font setup | rendering | pdftotext | MuPDF | presentation forms / U+FFFD |
|---|---|---|---|---|
| Noto Sans Arabic (bundled api/_fonts), default | correct | 277/466 — words split ("التكلف ة", "مسق عة") | 48/466 — fragments, wrong order | 0 / 0 |
| Noto + kerning off / file:// URL / curs off / liga off / letter-spacing | correct | 269–277/466 | 48/466 | 0 / 0 |
| Noto + `ccmp` off | **broken** (wrong letter shapes, visible) | 456/466 | 433/466 | 0 / 0 |
| Tahoma (Windows system) | correct | 460/466 | 420/466 | 0 / 0 |
| Arial (Windows system) | correct | ≈ Tahoma | ≈ Tahoma | 0 / 0 |

Cause: the bundled Noto Sans Arabic decomposes letters into skeleton + dot glyphs (`ccmp`); Chromium's PDF backend then writes the text layer per glyph cluster with gaps/out-of-order runs, so copy/search/extraction break. Fonts with precomposed Arabic glyphs (Tahoma, Arial) give a clean logical-order text layer. Layout probe: 0 overlaps, 0 overflow, RTL, headings start-aligned.

Remaining misses with Tahoma are words with shadda/tanween (يوماً, مقطّعة) where extractors attach the mark to the neighbour letter — an extractor artefact, the glyphs are correct.

Decision needed (owner): bundle one OFL Arabic font with precomposed glyphs for server use (Tahoma/Arial are Windows-only and not licensed for redistribution). Candidates: Noto Naskh Arabic (OFL, Google Fonts), Amiri (OFL), or Noto Kufi Arabic. Needs a download (explicit permission) + test against the same metric before PDF-002 can meet its ACs.

**Update 2026-11-23 (owner approved Noto Naskh Arabic):** downloaded (OFL 1.1, notofonts, sha256 Regular `6f0a9203…`, Bold `04017b0c…`) and tested in the same harness. It is **also broken**: pdftotext 249/466, MuPDF 49/466, the same split words ("التكلف ة"). Tahoma loaded the same way (embedded `@font-face`) stays clean (460/466), so the cause is not embedding but the glyph design. Current Noto Arabic fonts build letters from skeleton + dot glyphs (`ccmp`), and Chromium's PDF text layer cannot reconstruct those. Fonts whose shaped glyphs map one-to-one to characters (Tahoma, Arial) work. No suitable free font exists on the machine. Next step needs another approved download to test 2–3 free candidates with that structure (DejaVu Sans – Bitstream Vera licence; Amiri – OFL; Vazirmatn – OFL), keeping only the one that passes the metric. PDF-002 is still not started in the factory.
