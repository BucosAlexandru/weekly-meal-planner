# MOB-001 — Checklist pe dispozitive reale (~10 minute)

Pregătit de agent pe 2026-11-30. **Agentul nu a rulat niciun pas pe un dispozitiv real și nu a completat niciun rezultat.** Coloanele de rezultat sunt goale și le completează proprietarul.

Sursa este `docs/ai/PLANNER_RESPONSIVE_SPEC.md` §8 (rândurile 88–119). Fiecare verificare indică rândul din spec. Itemii din §8 care nu cer hardware sunt listați la final, cu motivul.

## Pregătire (1 min)

- **Dispozitive:** un iPhone cu **Safari**, un telefon Android cu **Chrome** și o **imprimantă** (fizică sau „Print to PDF” de pe telefon, dacă nu ai imprimantă).
- **URL-uri:** `https://meal-planner.ro/ro/` (planner), `https://meal-planner.ro/de/` (nume lungi), `https://meal-planner.ro/ar/` (RTL).
- **Dacă plannerul nu are încă un plan:** apasă **Generează** (`#generate-btn`).
- **Legendă:** ✅ merge · ❌ nu merge · ➖ nu se aplică. La „Note” scrie ce ai văzut (și un screenshot, dacă e ❌).

## Telefon: iOS Safari și Android Chrome (≈ 3,5 min pe fiecare telefon)

| # | Spec §8 | Pași | Rezultat așteptat | iOS Safari | Android Chrome | Note |
|---|---|---|---|---|---|---|
| M1 | r.91 | Deschide `/ro/`, ține telefonul vertical și generează un plan. | Cardurile zilelor sunt pe **o singură coloană**. Nu apare scroll orizontal. | | | |
| M2 | r.93 | Deschide `/de/` și generează. Caută cel mai lung nume de rețetă. | Numele trece pe max. 2 rânduri și **nu iese din card**. Cardul crește, nu se taie. | | | |
| M3 | r.94 | Deschide `/ar/` și generează. | Textul e de la dreapta la stânga. Butoanele 🎲/✕ sunt pe partea opusă față de `/ro/`. Nimic nu se suprapune. | | | |
| M4 | r.95 | Reîncarcă `/ro/` și urmărește pagina cât se încarcă. | Conținutul **nu sare** (butoanele nu se mută sub deget) după ce s-a afișat. | | | |
| M5 | r.98 | Apasă 🎲 la o masă de 3 ori. | Rețeta se schimbă **instant**, fără dialog. Nu apare aceeași rețetă de două ori în plan. | | | |
| M6 | r.99 | Apasă ✕ la o masă, apoi apasă slotul gol. Închide. Apasă apoi pe numele unei rețete. | ✕ golește slotul („＋”). Slotul gol deschide alegerea de rețete. Numele rețetei deschide același picker. | | | |
| M7 | r.100 | După M5/M6, uită-te la costul zilei, la rezumatul de sus și la lista de cumpărături. | Toate s-au actualizat **fără reîncărcarea paginii**. | | | |
| M8 | r.101 | Apasă cu degetul mare toate butoanele unei mese (🎲, ✕, nume) și butoanele principale. | Fiecare se apasă din prima, fără să atingi butonul vecin. Nicio funcție nu apare doar „la hover”. | | | |
| M9 | r.102 | Deschide picker-ul (pe un nume de rețetă). Scrie „pui”. | Se deschide **de jos** (bottom sheet), pe toată lățimea. Câmpul de căutare are focus. **Tastatura nu acoperă rezultatele**: vezi cel puțin 2 rezultate deasupra tastaturii. Pagina din spate nu se derulează. | | | |
| M10 | r.111 | În picker, pe `/ro/`, scrie „branza” (fără diacritice), apoi „brânză”. | Ambele variante găsesc aceleași rețete. | | | |
| M11 | r.106 | Închide picker-ul (fără să alegi nimic). | Revii la aceeași masă; pagina nu sare în alt loc. | | | |

## Tipărire fizică (≈ 2 min)

Verificarea vine din obiectivul MOB-001 („physical print”) și din r.114 (payload-ul PDF neschimbat).

| # | Pași | Rezultat așteptat | Rezultat | Note |
|---|---|---|---|---|
| P1 | De pe telefon (Safari sau Chrome), cu planul generat, folosește butonul de PDF / listă (cu cont Premium, dacă PDF-ul e Premium), apoi „Tipărește”. | Dialogul de tipărire se deschide și previzualizarea arată planul săptămânii. | | |
| P2 | Tipărește (sau salvează ca PDF) și uită-te la foaie. | Textul nu e tăiat pe margini. Diacriticele (ă, â, î, ș, ț) apar corect. Lista de cumpărături e întreagă. | | |
| P3 | Repetă P1–P2 pe `/de/` (opțional, dacă ai timp). | La fel ca P2, cu nume lungi germane netăiate. | | |

## Itemii din §8 care nu cer telefon real (nu fac parte din cele 10 minute)

| Spec §8 | Item | De ce nu e aici |
|---|---|---|
| r.92 | „Cină” aliniată pe același rând | Se vede doar la 2 coloane (≥ 700px), adică pe tabletă sau desktop, nu pe telefon vertical. Se verifică automat în browser. |
| r.105 | Tab, Esc, ↑/↓ + Enter în picker | Cere tastatură fizică; e testabil automat pe desktop. |
| r.107 | aria-labels localizate | Se verifică în cod sau cu un cititor de ecran, nu vizual. |
| r.110 | Cheile i18n în 14 limbi | Se verifică cu grep sau teste. |
| r.115 | `npm run build` + CI | Rulează în gate și în CI. |
| r.116 | Quality Checklist PREMIUM §10 | Document separat. |
| r.119 | Testul cu 5 persoane | E un test cu utilizatori (o persoană necunoscută, pe telefonul ei), nu o verificare de 10 minute. Rămâne la proprietar, sub decizia SB-15/SB-13. |

## După ce ai completat

Trimite tabelul completat (sau doar rândurile cu ❌). Fiecare ❌ devine o sarcină separată de reparat.
