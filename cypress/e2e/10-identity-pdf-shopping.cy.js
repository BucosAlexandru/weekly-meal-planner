// PL-009: the PDF payload and the shopping list use the SLOT identity. In tr,
// recipes 95 and 329 are both displayed as "Mercimek Çorbası"; their data
// differs (95: kimyon, zerdeçal, cost 22 RON; 329: patates, nane, cost 6 RON).
const plan = slots => win => win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots }));
const NAME = 'Mercimek Çorbası';

describe('Identity reaches the PDF payload and the shopping list (tr twins 95 / 329)', () => {
  it('PDF payload: lunch carries 95\'s ingredients, dinner carries 329\'s', () => {
    cy.intercept('POST', '**/api/generate-pdf', { statusCode: 418, body: { error: 'stubbed-by-cypress' } }).as('pdf');
    cy.visit('/tr/', { onBeforeLoad: plan({ d1l: { recipeId: 95, raw: NAME }, d1c: { recipeId: 329, raw: NAME } }) });
    cy.get('#d1l', { timeout: 20000 }).should('have.value', NAME).and('have.attr', 'data-recipe-id', '95');
    cy.get('#d1c').should('have.value', NAME).and('have.attr', 'data-recipe-id', '329');
    cy.get('#generate-btn').click({ force: true });
    cy.wait('@pdf', { timeout: 15000 }).then(({ request }) => {
      const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      const day1 = body.days[0];
      const full = m => (m.ingredientsFull || []).join(' | ');
      expect(full(day1.lunch), 'lunch = recipe 95').to.match(/kimyon/).and.to.match(/zerdeçal/);
      expect(full(day1.lunch)).not.to.match(/patates/);
      expect(full(day1.dinner), 'dinner = recipe 329').to.match(/patates/).and.to.match(/nane/);
      expect(full(day1.dinner)).not.to.match(/zerdeçal/);
    });
  });

  it('shopping list: a slot holding 329 lists 329\'s ingredients, not 95\'s', () => {
    cy.visit('/tr/', { onBeforeLoad: plan({ d1l: { recipeId: 329, raw: NAME } }) });
    cy.get('#d1l', { timeout: 20000 }).should('have.attr', 'data-recipe-id', '329');
    cy.get('#shopping-list', { timeout: 20000 }).should($l => {
      const t = $l.text().toLocaleLowerCase('tr');
      expect(t, '329 has potato').to.match(/patates/);
      expect(t, '95-only spices absent').not.to.match(/zerdeçal|kimyon/);
    });
  });

  it('shopping list: a slot holding 95 lists 95\'s ingredients, not 329\'s', () => {
    cy.visit('/tr/', { onBeforeLoad: plan({ d1l: { recipeId: 95, raw: NAME } }) });
    cy.get('#d1l', { timeout: 20000 }).should('have.attr', 'data-recipe-id', '95');
    cy.get('#shopping-list', { timeout: 20000 }).should($l => {
      const t = $l.text().toLocaleLowerCase('tr');
      expect(t, '95 has cumin and turmeric').to.match(/kimyon/).and.to.match(/zerdeçal/);
      expect(t, '329-only potato absent').not.to.match(/patates/);
    });
  });
});
