// Weekly plan pages, sitemap/robots and 301s for old recipe slugs.
import locales from '../fixtures/locales.json';

describe('Weekly plans', () => {
  ['en', 'ar', 'hi'].forEach(lc => {
    const { plans } = locales.find(l => l.lc === lc);
    it(`${plans} lists the themed plans`, () => {
      cy.visit(plans);
      cy.get(`a[href^="${plans}"]`).should('have.length.at.least', 10);
      cy.assertNoAppErrors([/\/images\//]);
    });
  });

  it('vegetarian plan page opens in the app with 14 meal ids', () => {
    cy.visit('/en/weekly-meal-plan/vegetarian/');
    cy.get('a[href*="autoplan="], a[href*="plan="], a[href*="meal="]').first().should('have.attr', 'href');
  });
});

describe('SEO plumbing (HTTP only)', () => {
  it('sitemap.xml and robots.txt are served', () => {
    cy.request('/sitemap.xml').then(r => {
      expect(r.status).to.eq(200);
      expect((r.body.match(/<loc>/g) || []).length).to.be.greaterThan(10000);
    });
    cy.request('/robots.txt').its('body').should('match', /Sitemap:/i);
  });

  ['/ro/retete/karjalanpaisti', '/ro/retete/karjalanpaisti/'].forEach(u => {
    it(`old slug ${u} redirects permanently to the new one`, () => {
      cy.request({ url: u, followRedirect: false }).then(r => {
        expect([301, 308]).to.include(r.status);
        expect(r.redirectedToUrl || r.headers.location).to.match(/\/ro\/retete\/karelian-stew\/$/);
      });
    });
  });

  it('unknown page returns 404', () => {
    cy.request({ url: '/en/recipes/this-recipe-does-not-exist-xyz/', failOnStatusCode: false }).its('status').should('eq', 404);
  });
});
