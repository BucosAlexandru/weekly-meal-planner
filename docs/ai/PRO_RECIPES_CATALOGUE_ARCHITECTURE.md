# Catalogul de rețete Pro — arhitectură și plan de integrare

Data: 24.12.2026 · Stare: **numai arhitectură**. Nu se generează, nu se publică și nu se indexează nicio rețetă Pro. Lotul de 59 de rețete nu începe acum, iar experimentul SEO și datele de control rămân neschimbate.

## 1. Principiu

Catalogul Pro este **separat** de cele 701 rețete tradiționale (`public/js/recipes.js`):
- are alt scop: planuri pentru clienții unui specialist, cu valori nutriționale verificabile;
- are alt public: utilizatori Pro autentificați și clienții lor, nu căutarea publică;
- are alt ciclu de revizie: valorile nutriționale și sursele se verifică înainte de publicare.

Rețetele tradiționale nu se modifică, nu se mută și nu se renumerotează. URL-urile și paginile lor rămân exact cum sunt.

## 2. Model de date (propunere)

Fișier sursă separat, de exemplu `data/pro-recipes/*.json` (în afara `public/`, deci nu e servit static):

| Câmp | Tip | Note |
|---|---|---|
| `id` | `pro-<slug>` | prefixul `pro-` evită orice coliziune cu ID-urile tradiționale |
| `name`, `ingredients`, `steps` | multilingv, 14 coduri | aceeași regulă ca la rețetele tradiționale: toate cele 14 limbi |
| `servings` | număr | obligatoriu, fără valori implicite |
| `ingredients[].grams` | număr | cantități în grame, pentru calculul nutrițional |
| `nutrition` | `{ kcal, protein_g, carbs_g, fat_g, fiber_g }` per porție | calculate dintr-o sursă declarată, nu estimate |
| `nutritionSource` | text + versiune | de exemplu baza de date folosită; obligatoriu |
| `mealSlot` | `lunch` \| `dinner` | planurile Pro sunt doar prânz/cină (ca acum) |
| `tags` | listă controlată | de exemplu „bogat în proteine”; fără afirmații medicale |
| `review` | `{ by, date, status }` | `status`: `draft` → `reviewed` → `published`; numai `published` ajunge la utilizatori |
| `basedOn` | id tradițional, opțional | legătură informativă; rețeta tradițională nu se schimbă |

Nu se adaugă câmpuri clinice (diete terapeutice, boli, medicamente). Acestea rămân în afara D-PRO-3/6/7/10 până la o decizie separată.

## 3. Livrare și acces

- Build separat: `scripts/build-pro-recipes.mjs` (viitor) validează fișierele, verifică cele 14 limbi și nutriția, apoi scrie un pachet pentru API. Nu atinge `recipes.js`, pachetele `recipe-packs/` sau generatorul de pagini publice.
- Acces numai prin API (`api/pro-*.js`), cu `requirePremium`-echivalentul Pro (profesionist verificat și abonament activ) sau ca client cu acord. Nu există pagini HTML publice pentru rețetele Pro, nu apar în sitemap și nu au JSON-LD.
- Picker-ul de plan Pro (`scripts/plan-picker.mjs` / logica de plan Pro) primește o sursă suplimentară, cu filtrul `mealSlot`. Planificatorul public nu le vede.
- Țintele kcal/proteine pentru clienți: pentru ocupațiile care nu au voie să stabilească ținte se folosesc doar descrierile, nu valorile. Restricția este impusă în baza de date: `pc_set_targets` trece prin `pc_has`, care (din V3-P2) cere și acordul clientului, și ca ocupația verificată să permită categoria (`pv_categories`). Orice API nou pentru rețetele Pro folosește aceeași verificare.

## 4. Plan de integrare (după aprobare)

1. Proprietarul aprobă modelul de date și sursa nutrițională.
2. Schema și validatorul (`tests/pro/pro-recipes-schema.test.mjs`), fără conținut.
3. Un lot pilot mic, în stare `draft`, revizuit de un specialist calificat (nu de AI). Se marchează explicit cine a revizuit.
4. API + picker Pro, testate pe Preview cu conturi sintetice.
5. Publicarea pentru utilizatorii Pro, numai după aprobare. Indexare publică: niciodată, catalogul e privat.

## 5. Ce NU se face acum

Nu se generează rețete, nu se scriu fișiere de date, nu se modifică `recipes.js` sau generatorul. Nu se publică nimic și nu se indexează nimic.
