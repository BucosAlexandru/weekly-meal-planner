// QA-005: recipe explorer filters and ingredient search, asserted against the
// explorer's own search index — every shown result must satisfy the filter or
// query, not just "some results appear".
//
// The explorer applies a query/filter after a 120 ms debounce
// (recipe-explorer.js), so every check is a RETRYING assertion: Cypress keeps
// re-reading the cards until all of them satisfy the predicate (or times out).
// Review-2 fix: a one-shot read could capture results for a partly typed query.
const INDEX = '/data/recipe-search-index.en.json';
const RESULTS = '#explorer-results .ex-card';

// Wait until the shown results are all `ok` (and at least `min` of them).
function expectAllResults(byUrl, ok, { min = 1, what }) {
  cy.get(RESULTS, { timeout: 15000 }).should($c => {
    const rs = [...$c].map(c => byUrl.get(c.querySelector('.ex-card-title')?.getAttribute('href')));
    expect(rs.length, `${what}: result count`).to.be.at.least(min);
    const bad = rs.filter(r => !r || !ok(r)).map(r => (r ? `${r.name} [${r.cuisine}/${r.meal}/${r.time}]` : 'unknown url'));
    expect(bad, `${what}: results that do not match`).to.deep.equal([]);
  });
}

describe('Recipe explorer: filters and ingredient search (en)', () => {
  beforeEach(() => {
    cy.request(INDEX).its('body').then(idx => cy.wrap(new Map(idx.recipes.map(r => [r.url, r]))).as('byUrl'));
    cy.visit('/en/recipes/');
  });

  it('ingredient search "chickpea" shows only recipes that contain chickpeas', () => {
    cy.get('#explorer-search').type('chickpea');
    cy.get('@byUrl').then(byUrl => expectAllResults(byUrl,
      r => (r.phrases || []).some(p => p.startsWith('chickpea')) || String(r.hayName || '').includes('chickpea'),
      { min: 2, what: 'chickpea' }));
  });

  it('time filter "≤ 30 min" keeps only recipes ready in 30 minutes or less', () => {
    cy.get('#explorer-search').type('chicken');
    cy.get('#filter-time').select('0-30');
    cy.get('@byUrl').then(byUrl => expectAllResults(byUrl, r => r.time > 0 && r.time <= 30, { what: 'chicken ≤30' }));
  });

  it('meal filter "dessert" shows only desserts', () => {
    cy.get('#filter-meal').select('dessert');
    cy.get('@byUrl').then(byUrl => expectAllResults(byUrl, r => r.meal === 'dessert', { min: 3, what: 'dessert' }));
  });

  it('cuisine filter shows only that cuisine, and combines with the meal filter', () => {
    cy.get('#filter-cuisine').select('italy');
    cy.get('@byUrl').then(byUrl => expectAllResults(byUrl, r => r.cuisine === 'italy', { min: 3, what: 'italy' }));
    cy.get('#filter-meal').select('dessert');
    cy.get('@byUrl').then(byUrl => expectAllResults(byUrl, r => r.cuisine === 'italy' && r.meal === 'dessert', { what: 'italy + dessert' }));
    cy.assertNoAppErrors([/\/images\//, /upload\.wikimedia\.org/]);
  });
});
