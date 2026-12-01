### SF-008 — No "vegan" claim in recipe names without verification (budget_010)

**Meta:** area=3 · priority=P1 · risk=low · deps=SF-007 · gate=full · autonomy=auto
**Scope:** `public/js/recipes-budget.js`, `tests/content/**`

**Created 2026-11-26 by the agent** under the owner rule restated that day ("nicio rețetă nu trebuie prezentată ca vegan verificat fără dovezile necesare"; SF-006/SF-007 decisions). SF-007 removed the vegan *label*; a scan of every recipe name in 14 locales found 2 names that still *say* vegan:
- `budget_010` en "Vegan cabbage rolls (sarmale)", it "Involtini di verza vegani (sarmale)".
- The other 12 locales already use "lenten / meatless / vegetarian" wording (ro "Sarmale de post", ru "Постные", ar "صيامي", tr "Etsiz").
- There is no verified vegan record for it (SF-006 contract).

**Acceptance criteria:**
1. No recipe name (main + budget corpora, 14 locales) contains a vegan word ("vegan", "vegani", "végan", "веган", "ヴィーガン", "비건", "纯素"…) unless a verified record exists (today: none). budget_010 en/it use "lenten / di magro", matching ro "de post".
2. Regression test in `tests/content/`; `npm test` and the full gate pass.
3. The recipe id, tags, ingredients and every other locale are unchanged.

**Test commands:**
- `node --test tests/content/`

**Sources:** SF-007 evidence; scan 2026-11-26 (2 hits, budget_010 en/it).
