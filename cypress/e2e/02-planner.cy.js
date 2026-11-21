// Planner: random menu fills the week with real recipes (no desserts at
// lunch/dinner — PL-001), the shopping list fills, and "Generate PDF" sends a
// well-formed request (stubbed: never reaches /api/generate-pdf for real).
const MEALS = '#plan-table input, #plan-cards input';

const isDessertLike = r => {
  const cat = String(r.category?.en || '').toLowerCase();
  return r.tipType === 'dessert' || /\b(dessert|cake|pastry|sweet)\b/.test(cat);
};

['en', 'ro', 'ar', 'hi'].forEach(lc => {
  describe(`Planner (${lc})`, () => {
    beforeEach(() => {
      cy.visit(`/${lc}/`);
      cy.get('#auto-menu-btn').should('be.visible');
    });

    it('random menu fills every slot with a known recipe, no desserts', () => {
      cy.get('#auto-menu-btn').click();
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
      cy.get('#auto-menu-btn').click();
      cy.get('#shopping-list li', { timeout: 20000 }).should('have.length.at.least', 3);
    });

    it('"Generate PDF" posts the plan (stubbed, no server render)', () => {
      cy.intercept('POST', '**/api/generate-pdf', { statusCode: 418, body: { error: 'stubbed-by-cypress' } }).as('pdf');
      cy.get('#auto-menu-btn').click();
      cy.get(MEALS, { timeout: 20000 }).should($i => expect([...$i].every(i => i.value.trim())).to.equal(true));
      cy.get('#generate-btn').click({ force: true });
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
