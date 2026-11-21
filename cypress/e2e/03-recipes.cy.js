// One recipe (Ratatouille) in all 14 locales: content, ingredients, structured
// data, canonical and hreflang alternates.
import locales from '../fixtures/locales.json';

describe('Recipe pages (14 locales)', () => {
  locales.forEach(({ lc, recipes, dir }) => {
    it(`${recipes}ratatouille/`, () => {
      const path = `${recipes}ratatouille/`;
      cy.visit(path);
      cy.get('html').should('have.attr', 'lang').and('match', new RegExp(`^${lc}`));
      if (dir === 'rtl') cy.get('html').should('have.attr', 'dir', 'rtl');
      cy.get('h1').should('be.visible').invoke('text').should('not.be.empty');
      cy.get('.recipe-ingr-list-new li').should('have.length.at.least', 3);
      cy.get('link[rel="canonical"]').should('have.attr', 'href').and('match', new RegExp(`${path.replace(/\//g, '\\/')}$`));
      cy.get('link[rel="alternate"][hreflang]').should('have.length.at.least', 14);
      cy.get('script[type="application/ld+json"]').then($s => {
        const docs = [...$s].map(s => JSON.parse(s.textContent));
        const flat = docs.flatMap(d => (Array.isArray(d) ? d : d['@graph'] || [d]));
        const recipe = flat.find(d => d['@type'] === 'Recipe');
        expect(recipe, 'JSON-LD Recipe').to.exist;
        expect(recipe.recipeIngredient, 'recipeIngredient').to.be.an('array').with.length.at.least(3);
      });
      cy.assertNoAppErrors([/\/images\//]); // remote recipe images may 404 and fall back by design
    });
  });
});
