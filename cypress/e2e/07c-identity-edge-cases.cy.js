// PL-006 review-2 lows, verified in the real app: day-mode lunch identity,
// undo restores a pending identity (recipe not loaded), typing the
// case-variant twin drops the old identity.
// PL-011 / PL-005: the user starts a plan from the card's empty-state primary
// button; the bar's #auto-menu-btn is hidden in every card mode.
const GENERATE = '#pw-empty-state .pw-cta-generate[data-act="generate"]';
const plan = slots => win => win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots }));
const stored = slot => cy.window().its('localStorage').invoke('getItem', 'mp:plan').then(raw => JSON.parse(raw || '{"slots":{}}').slots[slot]);

describe('Identity edge cases (PL-006 review-2)', () => {
  it('day mode: both lunch and dinner carry their recipe identity', () => {
    cy.visit('/ar/');
    cy.get('.mode-btn[data-mode="day"]', { timeout: 20000 }).click();
    cy.get(GENERATE).should('be.visible').click(); // day mode: "✨ Generate the day"
    cy.get('#d1l', { timeout: 20000 }).should($i => expect($i.val().trim()).not.to.equal(''));
    ['#d1l', '#d1c'].forEach(sel => cy.get(sel).should('have.attr', 'data-recipe-id'));
  });

  it('clear + undo on a budget recipe that is not loaded keeps budget_007 (never 231)', () => {
    cy.visit('/en/', { onBeforeLoad: plan({ d3l: { en: 'Polenta with cheese & sour cream', recipeId: 'budget_007', raw: 'Polenta with cheese & sour cream' } }) });
    cy.get('#d3l', { timeout: 20000 }).should('have.value', 'Polenta with cheese & sour cream');
    cy.get('.pw-btn[data-act="remove"][data-input="d3l"]').click({ force: true });
    cy.get('#d3l').should('have.value', '');
    cy.get('.pw-toast-undo').click({ force: true });
    cy.get('#d3l').should('have.value', 'Polenta with cheese & sour cream');
    cy.get('#d3l').trigger('input', { force: true }).trigger('change', { force: true });
    stored('d3l').should(s => { expect(s.recipeId).to.equal('budget_007'); });
  });

  it('typing the case-variant twin name drops the old identity (budget corpus loaded)', () => {
    cy.visit('/en/', { onBeforeLoad: plan({ d4l: { en: 'Polenta with Cheese & Sour Cream', recipeId: 231, raw: 'Polenta with Cheese & Sour Cream' } }) });
    cy.get('#d4l', { timeout: 20000 }).should('have.value', 'Polenta with Cheese & Sour Cream');
    // load the budget corpus the way a user does: budget chip, then open the picker on an empty slot
    cy.get('.filter-chip[data-filter="budget"]').click();
    cy.get('.pw-empty-slot[data-input="d5l"]').click({ force: true });
    cy.window().its('recipes').should(r => expect(r.some(x => x.id === 'budget_007'), 'budget corpus loaded').to.equal(true));
    cy.get('body').type('{esc}');
    cy.get('#d4l').invoke('val', 'Polenta with cheese & sour cream').trigger('input', { force: true }).trigger('change', { force: true });
    stored('d4l').should(s => { expect(s.recipeId, 'the typed recipe, not the old identity').to.equal('budget_007'); });
  });
});
