// QA-005 — main user flows on local V2, asserting the RESULT of each flow (not
// just that a page loads). Every /api/* call is stubbed (support/e2e.js +
// per-test intercepts): nothing reaches Stripe, Supabase or OpenAI.
const MEALS = '#plan-table input, #plan-cards input';
// PL-011: generate from the empty-state primary button (the bar's #auto-menu-btn
// is hidden in card modes) and download from the "Ready? Next step" PDF button
// (AC3: it runs the existing PDF flow).
const GENERATE = '#pw-empty-state .pw-cta-generate[data-act="generate"]';
const PDF = '#pw-next-step .pw-cta-pdf[data-act="pdf"]';
// REC-001: Pro is unlocked on a device only by email → 6-digit code → session
// (POST /api/verify-access, stubbed here); the old #emailInput box is gone.
const recoverPro = (email, confirmBody) => {
  cy.intercept('POST', '**/api/verify-access*', req => {
    const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    if (b.step === 'request') req.alias = 'prRequest', req.reply({ statusCode: 200, body: { sent: true } });
    else if (b.step === 'confirm') req.alias = 'prConfirm', req.reply({ statusCode: 200, body: confirmBody });
    else req.reply({ statusCode: 401, body: { error: 'invalid_session' } });
  });
  cy.get('[data-pr-entry]', { timeout: 20000 }).should('be.visible').click();
  cy.get('#pr-email').should('be.visible').type(email);
  cy.get('#access-card .pr-send').click();
  cy.wait('@prRequest').then(({ request }) => {
    // SEC-003: the email travels in the POST body, never in the URL
    expect(request.url, 'no email in the URL').not.to.match(/email=|@/i);
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
    expect(body.email).to.equal(email);
  });
  cy.get('#pr-code').should('be.visible').type('123456'); // auto-submits on the 6th digit
  cy.wait('@prConfirm').then(({ request }) => {
    const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
    expect(body).to.deep.equal({ step: 'confirm', email, code: '123456' });
  });
};
const SESSION = { access_token: 'stub-access', refresh_token: 'stub-refresh', expires_at: Math.floor(Date.now() / 1000) + 3600 };
const PRICE = 'price_1RvvfCH2AzHMl4LgJDB1QS8O';
const savePlan = slots => win => win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots }));
const isVeg = r => (r.tags || []).some(t => t === 'vegetarian' || t === 'vegan');

describe('Generator + diet restriction', () => {
  it('with the vegetarian chip on, every generated meal is a labelled vegetarian recipe', () => {
    cy.visit('/en/');
    cy.get('.filter-chip[data-filter="vegetarian"]', { timeout: 20000 }).click();
    cy.get('.filter-chip[data-filter="vegetarian"]').should('have.attr', 'aria-pressed', 'true');
    cy.get(GENERATE).should('be.visible').click();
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
    cy.get(GENERATE).should('be.visible').click();
    cy.get(MEALS, { timeout: 20000 }).should($i => expect([...$i].every(i => i.value.trim())).to.equal(true));
    // the planned meals of days 1-2, as shown in the slots
    cy.get('#d1l').invoke('val').as('d1l'); cy.get('#d1c').invoke('val').as('d1c');
    cy.get('#d2l').invoke('val').as('d2l'); cy.get('#d2c').invoke('val').as('d2c');
    cy.get(PDF).should('be.visible').click();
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

describe('Premium (mocked Pro recovery, REC-001)', () => {
  it('an active subscription unlocks the 7-day PDF payload', () => {
    cy.intercept('POST', '**/api/generate-pdf', { statusCode: 418, body: { error: 'stubbed-by-cypress' } }).as('pdf');
    cy.visit('/en/');
    recoverPro('premium.user@example.com', { active: true, found: true, verified: true, until: Date.now() + 30 * 864e5, session: SESSION });
    cy.window().its('hasUnlimited').should('equal', true);
    cy.get(GENERATE).should('be.visible').click();
    cy.get(MEALS, { timeout: 20000 }).should($i => expect([...$i].every(i => i.value.trim())).to.equal(true));
    cy.get(PDF).should('be.visible').click();
    cy.wait('@pdf', { timeout: 15000 }).then(({ request }) => {
      const body = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      const days = body.days || body.plan?.days || body.payload?.days;
      expect(days.length, 'premium: 7 days').to.equal(7);
    });
  });

  it('an inactive email keeps the free tier', () => {
    cy.visit('/en/');
    recoverPro('expired.user@example.com', { active: false, found: true, verified: true, until: Date.now() - 864e5, session: SESSION });
    cy.window().its('hasUnlimited').should('equal', false);
    // REC-001 decision 5: expired Pro shows Renew (normal checkout), not an error
    cy.get('#access-card [data-pr-act="renew"]').should('be.visible');
  });
});

describe('Stripe checkout request (mocked, no real session)', () => {
  it('sends the allowed priceId and same-origin return URLs in the page language', () => {
    // PAY-001: the client takes the environment's price from /api/checkout-config
    cy.intercept('GET', '**/api/checkout-config*', { statusCode: 200, body: { priceId: PRICE } }).as('config');
    cy.intercept('POST', '**/api/create-checkout-session', { statusCode: 200, body: { url: '/en/?stub-checkout=1', id: 'cs_test_stub' } }).as('checkout');
    cy.visit('/en/');
    cy.get('#pay-btn').scrollIntoView().should('be.visible').click();
    cy.wait('@checkout').then(({ request }) => {
      const b = typeof request.body === 'string' ? JSON.parse(request.body) : request.body;
      const origin = Cypress.config('baseUrl');
      expect(b.priceId).to.equal(PRICE);
      // REC-001 removed the on-site email box: no unverified email is sent; the
      // buyer types it at Stripe and the success page resolves it from session_id.
      expect(b.email ?? null, 'no unverified email in the checkout request').to.equal(null);
      expect(b.locale).to.equal('en');
      expect(b.successUrl).to.equal(`${origin}/en/?success=true&session_id={CHECKOUT_SESSION_ID}`);
      expect(b.cancelUrl.startsWith(origin)).to.equal(true);
    });
    cy.location('search', { timeout: 10000 }).should('include', 'stub-checkout=1');
  });
});
