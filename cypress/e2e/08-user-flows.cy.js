// QA-005 — main user flows on local V2, asserting the RESULT of each flow (not
// just that a page loads). Every /api/* call is stubbed (support/e2e.js +
// per-test intercepts): nothing reaches Stripe, Supabase or OpenAI.
const MEALS = '#plan-table input, #plan-cards input';
const PRICE = 'price_1RvvfCH2AzHMl4LgJDB1QS8O';
const savePlan = slots => win => win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots }));
const isVeg = r => (r.tags || []).some(t => t === 'vegetarian' || t === 'vegan');

describe('Generator + diet restriction', () => {
  it('with the vegetarian chip on, every generated meal is a labelled vegetarian recipe', () => {
    cy.visit('/en/');
    cy.get('.filter-chip[data-filter="vegetarian"]', { timeout: 20000 }).click();
    cy.get('.filter-chip[data-filter="vegetarian"]').should('have.attr', 'aria-pressed', 'true');
    cy.get('#auto-menu-btn').click();
    cy.get(MEALS, { timeout: 20000 }).should($i => expect([...$i].filter(i => i.value.trim()).length).to.be.at.least(2));
    cy.loadPack('en').then(recipes => {
      const byName = new Map(recipes.map(r => [String(r.name?.en || '').toLowerCase(), r]));
      cy.get(MEALS).then($i => {
        const picked = [...$i].map(i => i.value.trim()).filter(Boolean);
        const notVeg = picked.filter(v => !byName.get(v.toLowerCase()) || !isVeg(byName.get(v.toLowerCase())));
        expect(notVeg, 'non-vegetarian or unknown meals under the vegetarian chip').to.deep.equal([]);
      });
    });
    cy.assertNoAppErrors();
  });
});

describe('Recipes: search → recipe page with ingredients', () => {
  it('searching "lentil" lists Lentil Soup, and its page shows ingredients', () => {
    cy.visit('/en/recipes/');
    cy.get('#explorer-search').type('lentil');
    cy.contains('#explorer-results a', /lentil soup/i, { timeout: 15000 }).should('have.attr', 'href').then(href => {
      cy.visit(href);
      cy.get('h1').invoke('text').should('match', /lentil soup/i);
      cy.get('.recipe-ingr-list-new li').should('have.length.at.least', 3);
      cy.get('.recipe-ingr-list-new').invoke('text').should('match', /lentil/i);
    });
    cy.assertNoAppErrors([/\/images\//]);
  });
});

describe('Shopping list', () => {
  it('lists the ingredients of the planned recipe (Gazpacho → cucumber, tomato)', () => {
    cy.visit('/en/', { onBeforeLoad: savePlan({ d1l: { en: 'Gazpacho', recipeId: 4, raw: 'Gazpacho' } }) });
    cy.get('#d1l', { timeout: 20000 }).should('have.value', 'Gazpacho');
    cy.get('#shopping-list', { timeout: 20000 }).invoke('text').should(t => {
      expect(t.toLowerCase()).to.match(/cucumber/);
      expect(t.toLowerCase()).to.match(/tomato/);
    });
  });
});

describe('Language switch + RTL', () => {
  it('switching to Arabic gives an RTL page and the saved plan follows the language', () => {
    cy.visit('/en/', { onBeforeLoad: savePlan({ d1l: { en: 'Gazpacho', recipeId: 4, raw: 'Gazpacho' } }) });
    cy.get('#d1l', { timeout: 20000 }).should('have.value', 'Gazpacho');
    cy.get('#lang-switcher').select('ar');
    cy.get('html', { timeout: 20000 }).should('have.attr', 'dir', 'rtl');
    cy.get('html').should('have.attr', 'lang').and('match', /^ar/);
    cy.get('#d1l', { timeout: 20000 }).should('have.value', 'جازباتشو');
  });
});

describe('PDF export (request payload, server stubbed)', () => {
  it('free user: the request carries the 2 free days with real meals in the page language', () => {
    cy.intercept('POST', '**/api/generate-pdf', { statusCode: 418, body: { error: 'stubbed-by-cypress' } }).as('pdf');
    cy.visit('/en/');
    cy.get('#auto-menu-btn').click();
    cy.get(MEALS, { timeout: 20000 }).should($i => expect([...$i].every(i => i.value.trim())).to.equal(true));
    // the planned meals of days 1-2, as shown in the slots
    cy.get('#d1l').invoke('val').as('d1l'); cy.get('#d1c').invoke('val').as('d1c');
    cy.get('#d2l').invoke('val').as('d2l'); cy.get('#d2c').invoke('val').as('d2c');
    cy.get('#generate-btn').click({ force: true });
    cy.wait('@pdf', { timeout: 15000 }).then(function ({ request }) {
      const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      expect(body.lang, 'payload language').to.equal('en');
      const days = body.days || body.plan?.days || body.payload?.days;
      expect(days, 'days in the PDF payload').to.be.an('array');
      expect(days.length, 'free tier: 2 days').to.equal(2);
      // the payload carries exactly the planned meals, in English, with ingredients
      expect(days[0].lunch?.name).to.equal(this.d1l.trim());
      expect(days[0].dinner?.name).to.equal(this.d1c.trim());
      expect(days[1].lunch?.name).to.equal(this.d2l.trim());
      expect(days[1].dinner?.name).to.equal(this.d2c.trim());
      days.forEach(d => [d.lunch, d.dinner].forEach(m => {
        const ingr = m.ingredientsFull || m.ingredients || [];
        expect(ingr.length, `${m.name}: ingredients in the payload`).to.be.at.least(1);
      }));
    });
  });

  it('Arabic: export stays disabled (production guard kept until the owner lifts it)', () => {
    cy.visit('/ar/');
    cy.get('#generate-btn', { timeout: 20000 }).should('be.disabled');
  });
});

describe('Premium (mocked check-access)', () => {
  it('an active subscription unlocks the 7-day PDF payload', () => {
    cy.intercept('POST', '**/api/check-access*', { statusCode: 200, body: { active: true, found: true, until: Date.now() + 30 * 864e5 } }).as('access');
    cy.intercept('POST', '**/api/generate-pdf', { statusCode: 418, body: { error: 'stubbed-by-cypress' } }).as('pdf');
    cy.visit('/en/');
    cy.get('#emailInput').type('premium.user@example.com', { force: true });
    cy.get('#verifyBtn').click({ force: true });
    // SEC-003: the email travels in the POST body, never in the URL
    cy.wait('@access').then(({ request }) => {
      expect(request.url, 'no email in the URL').not.to.match(/email=|premium\.user/i);
      const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      expect(body.email).to.equal('premium.user@example.com');
    });
    cy.window().its('hasUnlimited').should('equal', true);
    cy.get('#auto-menu-btn').click();
    cy.get(MEALS, { timeout: 20000 }).should($i => expect([...$i].every(i => i.value.trim())).to.equal(true));
    cy.get('#generate-btn').click({ force: true });
    cy.wait('@pdf', { timeout: 15000 }).then(({ request }) => {
      const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      const days = body.days || body.plan?.days || body.payload?.days;
      expect(days.length, 'premium: 7 days').to.equal(7);
    });
  });

  it('an inactive email keeps the free tier', () => {
    cy.intercept('POST', '**/api/check-access*', { statusCode: 200, body: { active: false, found: true, until: Date.now() - 864e5 } }).as('access');
    cy.visit('/en/');
    cy.get('#emailInput').type('expired.user@example.com', { force: true });
    cy.get('#verifyBtn').click({ force: true });
    cy.wait('@access');
    cy.window().its('hasUnlimited').should('equal', false);
  });
});

describe('Stripe checkout request (mocked, no real session)', () => {
  it('sends the allowed priceId and same-origin return URLs in the page language', () => {
    cy.intercept('POST', '**/api/create-checkout-session', { statusCode: 200, body: { url: '/en/?stub-checkout=1', id: 'cs_test_stub' } }).as('checkout');
    cy.visit('/en/');
    cy.get('#emailInput').type('buyer@example.com', { force: true });
    cy.get('#pay-btn').click({ force: true });
    cy.wait('@checkout').then(({ request }) => {
      const b = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      const origin = Cypress.config('baseUrl');
      expect(b.priceId).to.equal(PRICE);
      expect(b.email).to.equal('buyer@example.com');
      expect(b.locale).to.equal('en');
      expect(b.successUrl).to.equal(`${origin}/en/?success=true&session_id={CHECKOUT_SESSION_ID}`);
      expect(b.cancelUrl.startsWith(origin)).to.equal(true);
    });
    cy.location('search', { timeout: 10000 }).should('include', 'stub-checkout=1');
  });
});
