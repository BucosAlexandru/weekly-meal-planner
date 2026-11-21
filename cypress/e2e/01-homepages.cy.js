// Every language homepage loads, is in the right language/direction, offers the
// 14-language switcher, renders the planner, and has no JS errors or missing assets.
import locales from '../fixtures/locales.json';

describe('Homepages (14 locales)', () => {
  locales.forEach(({ lc, dir }) => {
    it(`/${lc}/ loads cleanly`, () => {
      cy.visit(`/${lc}/`);
      cy.get('html').should('have.attr', 'lang').and('match', new RegExp(`^${lc}`));
      if (dir === 'rtl') cy.get('html').should('have.attr', 'dir', 'rtl');
      cy.title().should('not.be.empty');
      cy.get('#lang-switcher option').should('have.length.at.least', 14);
      cy.get('#plan-table input, #plan-cards input').should('have.length.at.least', 2);
      cy.get('#auto-menu-btn').should('be.visible');
      cy.assertNoAppErrors();
    });
  });

  it('root / redirects to a language homepage', () => {
    cy.request({ url: '/', followRedirect: false }).then(r => {
      expect([301, 302, 307, 308]).to.include(r.status);
      expect(r.redirectedToUrl || r.headers.location).to.match(/\/en\/$/);
    });
  });

  it('language switcher navigates to the chosen locale', () => {
    cy.visit('/en/');
    cy.get('#lang-switcher').select('de');
    cy.location('pathname', { timeout: 15000 }).should('match', /^\/de\//);
    cy.get('html').should('have.attr', 'lang').and('match', /^de/);
  });

  it('mobile viewport: no horizontal overflow on the planner', () => {
    cy.viewport(375, 812);
    cy.visit('/en/');
    cy.get('#auto-menu-btn').should('be.visible');
    cy.document().then(d => expect(d.documentElement.scrollWidth, 'page width').to.be.at.most(375 + 1));
  });
});
