// Planner: random menu fills the week with real recipes (no desserts at
// lunch/dinner — PL-001), the shopping list fills, and "Generate PDF" sends a
// well-formed request (stubbed: never reaches /api/generate-pdf for real).
const MEALS = '#plan-table input, #plan-cards input';
// PL-011: the user starts the week from the empty-state primary button (the bar's
// #auto-menu-btn is hidden in card modes, AC1) and downloads it from the
// "Ready? Next step" block's primary PDF button (AC3: runs the existing PDF flow).
const GENERATE = '#pw-empty-state .pw-cta-generate[data-act="generate"]';
const PDF = '#pw-next-step .pw-cta-pdf[data-act="pdf"]';

// QA-009: "pastry" alone is not a dessert — Kulebyaka (fish), Cornish Pasty (meat)
// and Vol-au-vent (meat) are savoury mains the PL-001 guard rightly allows; they
// made this test fail at random. A pastry still counts as dessert unless the
// recipe is typed savoury; tipType 'dessert' and dessert/cake/sweet always count.
const SAVOURY_TYPES = new Set(['meat', 'fish', 'seafood', 'veg', 'asian', 'pasta', 'soup', 'salad']);
const isDessertLike = r => {
  const cat = String(r.category?.en || '').toLowerCase();
  if (r.tipType === 'dessert' || /\b(dessert|cake|sweet)\b/.test(cat)) return true;
  return /\bpastry\b/.test(cat) && !SAVOURY_TYPES.has(r.tipType);
};

['en', 'ro', 'ar', 'hi'].forEach(lc => {
  describe(`Planner (${lc})`, () => {
    beforeEach(() => {
      cy.visit(`/${lc}/`);
      cy.get(GENERATE).should('be.visible');
    });

    it('random menu fills every slot with a known recipe, no desserts', () => {
      cy.get(GENERATE).click();
      cy.get(MEALS, { timeout: 20000 }).should($i => {
        const vals = [...$i].map(i => i.value.trim());
        expect(vals.length, 'meal slots').to.be.at.least(2);
        expect(vals.filter(v => !v), 'empty slots').to.have.length(0);
      });
      cy.loadPack(lc).then(recipes => {
        const names = new Map();
        for (const r of recipes) for (const v of Object.values(r.name || {})) if (v) names.set(String(v).trim().toLowerCase(), r);
        cy.get(MEALS).then($i => {
          const picked = [...$i].map(i => i.value.trim());
          const unknown = picked.filter(v => !names.has(v.toLowerCase()));
          expect(unknown, 'slot text that is not a recipe name').to.deep.equal([]);
          const desserts = picked.map(v => names.get(v.toLowerCase())).filter(r => r && isDessertLike(r)).map(r => `${r.id} ${r.name?.en}`);
          expect(desserts, 'desserts at lunch/dinner').to.deep.equal([]);
        });
      });
      cy.assertNoAppErrors();
    });

    it('shopping list is built from the menu', () => {
      cy.get(GENERATE).click();
      cy.get('#shopping-list li', { timeout: 20000 }).should('have.length.at.least', 3);
    });

    it('"Generate PDF" posts the plan (stubbed, no server render)', () => {
      cy.intercept('POST', '**/api/generate-pdf', { statusCode: 418, body: { error: 'stubbed-by-cypress' } }).as('pdf');
      cy.get(GENERATE).click();
      cy.get(MEALS, { timeout: 20000 }).should($i => expect([...$i].every(i => i.value.trim())).to.equal(true));
      cy.get(PDF).should('be.visible').click();
      cy.then(() => {
        // Arabic export is deliberately blocked client-side (422 guard + disabled button) —
        // either no request is made, or it is made with lang "ar"; both are V1 behaviour.
        if (lc === 'ar') return;
        cy.wait('@pdf', { timeout: 15000 }).then(({ request }) => {
          const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
          expect(JSON.stringify(body)).to.include(lc === 'en' ? '"en"' : `"${lc}"`);
        });
      });
    });
  });
});
