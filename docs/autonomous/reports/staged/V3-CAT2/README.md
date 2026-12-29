# V3-CAT2 — constructorul de mese și biblioteca specialistului

Cere V3-CAT1. Nu schimbă cele 701 rețete tradiționale, Premium sau restul Pro.

## Reguli (în baza de date, nu în pagină)

- **Biblioteca** (`pro_kitchen`, `pro_kitchen_versions`): mese, șabloane și rețete proprii. O vede numai autorul. Fiecare salvare face o versiune nouă; cele vechi nu se schimbă.
- **Rețetă proprie** (`mine-<id>@v<n>`): numai din ingrediente, calculată pe porție. La client ajunge doar dacă **fiecare** ingredient e aprobat.
- **Ingredient propriu** (`own-…`): sursa e obligatorie (fel, titlu sau cod, dată). Valoarea lipsă rămâne necunoscută, nu zero. Intră imediat în ciorne; la client numai după verificarea și aprobarea altor persoane. O corectură cere o nouă verificare.
- **Produsele comerciale** (`group = product`) stau separat de ingrediente; cer marca și eticheta sau fișa producătorului.
- **Limite și alergeni pe client** (`pro_catalog_goals`): scrise de specialist, numai cu acordul clientului, șterse la retragerea lui. Aplicația compară și semnalează; nu prescrie. O masă cu un alergen de evitat nu intră în plan.
- Acordurile date înainte de migrare (`consents_since`) trebuie reînnoite pentru limite și alergeni, fiindcă textul acordului s-a lărgit.

## Fișiere

`01` verificare înainte · `02` migrare · `03` verificare după · `04` rollback. `02` și `04` se generează cu `node build.mjs` din `*.part.sql` și din V3-CAT1; nu se editează direct.

## Ordine

1. `01-precheck-readonly.sql`: `already_applied = false`, `records_with_reserved_ids = 0`.
2. Copie de siguranță notată (ora).
3. `02-migration.sql` (se poate rula de două ori), apoi `03-postcheck-readonly.sql`: toate `true`.
4. Codul. Pagina arată funcțiile noi numai dacă baza le are, deci ordinea bază → cod e sigură.

Rollback: `04-rollback.sql` readuce funcțiile V3-CAT1 cuvânt cu cuvânt și **șterge** bibliotecile, ingredientele proprii și limitele. Întâi exportă-le.

Teste: `tests/account/pro-kitchen-db.test.mjs`, `pro-kitchen-ui.test.mjs`, `node scripts/dev/run-catalog-e2e.mjs --spec kitchen`.
