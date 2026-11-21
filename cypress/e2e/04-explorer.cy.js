// Recipe explorer: search, filters, empty state.
describe('Recipe explorer (en)', () => {
  beforeEach(() => cy.visit('/en/recipes/'));

  it('search finds recipes', () => {
    cy.get('#explorer-search').should('be.visible').type('chicken');
    cy.get('#explorer-results a, #explorer-results .recipe-card-item', { timeout: 15000 }).should('have.length.at.least', 1);
  });

  it('a nonsense query yields no results', () => {
    cy.get('#explorer-search').type('zzqxjvwk');
    cy.get('#explorer-results a', { timeout: 15000 }).should('have.length', 0);
  });

  it('cuisine filter narrows the results', () => {
    cy.get('#filter-cuisine option').should('have.length.at.least', 3);
    cy.get('#filter-cuisine option').eq(1).then($o => cy.get('#filter-cuisine').select($o.val()));
    cy.get('#explorer-results a, #explorer-results .recipe-card-item', { timeout: 15000 }).should('have.length.at.least', 1);
    cy.assertNoAppErrors([/\/images\//]);
  });
});
