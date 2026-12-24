# SEO pentru Premium și Pro (V3) — intenții de căutare și implementare

Data: 24.12.2026 · Stare: **pregătit pe Preview, neindexat**. Indexarea paginilor Pro și trimiterea lor în sitemap se fac numai la lansare, după o aprobare separată a proprietarului.

## 1. Reguli fixe

- Paginile Pro rămân `noindex,follow` (meta) cât timp `PRO_LANDING_PUBLIC = false` (`scripts/pro-landing-copy.mjs`). În plus, pe orice deployment Preview, Vercel trimite antetul `X-Robots-Tag: noindex` pentru toate căile. Verificare: `node scripts/check-preview-noindex.mjs <url-preview>`.
- Paginile Pro nu apar în `public/sitemap.xml`. Testele `tests/pro/pro-landing.test.mjs` și `scripts/verify-corpus-counts.mjs` cad dacă apar.
- Nu se trimite niciun sitemap nou în Search Console și nu se modifică nimic în Search Console pentru Production.
- Nu există un preț Pro (`PRO_PRICE = null`). În datele structurate nu apar `Offer` sau `price` pentru Pro.
- Pro nu include Premium. Fraza apare pe homepage, pe prețuri, în FAQ și pe pagina Pro.
- În limba română nu folosim „dietetician” ca promisiune. Este o profesie reglementată, așa că formularea este „specialiști în nutriție” / „specialiști din nutriție, sport și wellness”.
- Funcțiile încă neanunțate (de exemplu alergenii) nu apar în copy, metadata sau date structurate. Testul `offers.test.mjs` verifică acest lucru în toate cele 14 limbi.

## 2. Cercetarea intențiilor (24.12.2026)

Sursa a fost căutarea web, rezultatele organice observate. **Nu avem volume de căutare și nu inventăm cifre.** Volumele se iau din Search Console sau dintr-un instrument plătit, după lansare.

| Grup de intenție | Exemple de interogări | Ce arată SERP-ul | Tipul intenției | Pagina noastră |
|---|---|---|---|---|
| Software pentru nutriționiști (EN) | meal planning software for nutritionists; nutrition client management app | agregatoare (Capterra, G2, SourceForge) și landing-uri de produs (Nutrium, Healthie, That Clean Life, Nutrition Maker) | comercial-investigativ | `/en/pro/` |
| Aplicație pentru nutriționist (RO) | aplicație nutriționist planuri alimentare clienți; program planuri alimentare clienți | aproape numai fișe App Store (NutriCRM, NutriChef, Nutrium, Nutriento). Nu am găsit landing-uri locale în română | comercial | `/ro/pro/`. Este o oportunitate: concurența locală e slabă |
| Software pentru consilieri în nutriție (DE) | Ernährungsplan Software für Ernährungsberater | bloguri de produs și comparații (Virtuagym, Zenfit, Capterra.de, GetApp.de). „DSGVO / servere UE” apare ca un criteriu | comercial-investigativ | `/de/pro/` |
| Planificator de familie cu listă comună | family meal planner app shared shopping list; household meal planner | fișe de aplicații (Meals, OurGroceries, Plan to Eat, Listonic, KitchenPal) | comercial / tranzacțional | pagina de prețuri (`/xx/<prețuri>/`) și homepage |
| Planificator săptămânal (existent) | meniu săptămânal, weekly meal plan | paginile noastre de planuri și rețete (deja indexate) | informațional | neschimbat. **Experimentul SEO și datele de control rămân neatinse** |

Concluzii:
- Pentru Pro, cele trei piețe prioritare sunt RO (lipsa landing-urilor locale), DE (confidențialitatea ca argument; noi avem consimțământul clientului pe categorii, retras oricând) și EN (concurență mare, intrăm prin pagini comparative abia după lansare).
- Pentru Premium, intenția „familie / listă comună” se potrivește cu gospodăria V3. Pagina de prețuri primește titlul V3 („Gratuit, Premium și Pro”), întrebările despre gospodărie și autentificare, plus `FAQPage`.

## 3. Ce este implementat (Preview, build V3)

| Element | Unde | Detaliu |
|---|---|---|
| Metadata localizată Pro | `PRO_COPY[lc].metaTitle/metaDesc` | 14 limbi; `og:*`; `<html lang dir>` (ar = rtl) |
| Canonical + hreflang Pro | `proPage()` | canonical către `https://meal-planner.ro/<lc>/pro/`, 14 alternate + `x-default` (en) |
| Date structurate Pro | `proJsonLd()` | `WebPage` + `BreadcrumbList` + `FAQPage` (FAQ = exact întrebările vizibile); fără `Offer`/`price` |
| Metadata V3 prețuri | `PRICING_V3[lc].metaTitle/metaDesc` | numai când `accounts` și `pro` sunt pornite; producția păstrează titlul actual |
| FAQ V3 prețuri + schema | `pricingPage()` | „Cum intru în cont după plată?” înlocuiește „Cum activez după plată?”; „Ce este gospodăria?” (dacă `household`); „Ce este Pro și include Premium?” (dacă `pro`); `FAQPage` = FAQ-ul vizibil |
| Produsul Premium în JSON-LD | `pricingPage()` | rămâne `Product` „Meal-Planner.ro Premium” cu ofertele Free 0 € / Premium 3 €; descrierea nu menționează Pro |
| Linkuri interne | homepage → prețuri și → `/xx/pro/`; prețuri ↔ Pro (cardul Pro, „Vezi prețurile”); pagina Pro → homepage `#access-card` | ancore descriptive („Vezi Premium →”, „Descoperă Pro →”) |
| Secțiune homepage | `injectOffers()` între markerii `V3:offers` | sub planificator, înaintea cutiei „Contul tău”; o singură secțiune cu două carduri |

În producție (fără `MP_FEATURES`), homepage-urile și paginile de prețuri ies identice cu cele actuale; diferența este verificată la fiecare regenerare. Paginile Pro există, dar sunt `noindex` și nu apar în sitemap.

## 4. Ce rămâne pentru lansare (aprobare separată)

1. Prețul Pro (decizie comercială). Abia apoi: `PRO_PRICE`, eventual `Offer` în JSON-LD și rândul de preț din tabel.
2. `PRO_LANDING_PUBLIC = true`: meta `index,follow`, paginile intră în sitemap, iar `verify-corpus-counts` și testele se actualizează în același commit.
3. Un link Pro în navigația sau footerul întregului site. Acesta modifică ~10.000 de pagini și poate influența experimentul SEO în curs, deci e decizia proprietarului.
4. Revizuirea nativă a celor 13 limbi traduse (se marchează separat; nu se simulează).
5. După lansare: interogările reale din Search Console pentru `/xx/pro/` și pentru prețuri. Abia atunci se decid paginile comparative (de exemplu „alternativă la …”), numai dacă datele o justifică.
