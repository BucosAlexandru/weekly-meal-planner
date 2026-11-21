// Global safety net for every spec, both targets.
//
// 1. No side effects: every /api/* request is stubbed (never forwarded), the
//    analytics beacon is disabled, Stripe/Supabase CDNs are not contacted for
//    writes. Specs may override a stub with their own cy.intercept.
// 2. Error capture: uncaught page exceptions fail the test (Cypress default);
//    console.error calls and failed same-origin assets are collected so specs
//    can assert on them (cy.assertNoAppErrors()).

const API_STUBS = {
  '/api/check-access': { statusCode: 200, body: { active: false, found: false, until: null } },
  '/api/check-token': { statusCode: 200, body: { valid: false } },
  '/api/event': { statusCode: 204, body: '' },
  '/api/generate-pdf': { statusCode: 418, body: { error: 'stubbed-by-cypress' } },
};

beforeEach(() => {
  const errors = { console: [], assets: [] };
  cy.wrap(errors, { log: false }).as('appErrors');

  cy.intercept({ url: /\/api\// }, req => {
    const p = new URL(req.url).pathname;
    const stub = API_STUBS[p] || { statusCode: 503, body: { error: 'stubbed-by-cypress', path: p } };
    req.reply(stub);
  }).as('api');

  // Third-party payment/auth endpoints: never contacted by the tests.
  cy.intercept({ url: /https:\/\/(js|api|checkout)\.stripe\.com\// }, { statusCode: 204, body: '' });
  cy.intercept({ url: /\.supabase\.co\// }, { statusCode: 503, body: { error: 'stubbed-by-cypress' } });

  // Record same-origin assets that fail (missing JS/CSS/images/fonts).
  cy.intercept({ url: `${Cypress.config('baseUrl')}/**` }, req => {
    if (/\/api\//.test(req.url)) return;
    req.on('response', res => {
      if (res.statusCode >= 400 && !/\/api\//.test(req.url)) errors.assets.push(`${res.statusCode} ${req.url}`);
    });
  });

  cy.on('window:before:load', win => {
    // Analytics beacon → no-op (the endpoint is stubbed too; belt and braces).
    try { Object.defineProperty(win.navigator, 'sendBeacon', { value: () => true, configurable: true }); } catch { /* ignore */ }
    const orig = win.console.error.bind(win.console);
    win.console.error = (...args) => { errors.console.push(args.map(a => (a && a.message) || String(a)).join(' ')); orig(...args); };
  });
});

// Asserts no console.error and no failed same-origin asset during the test.
// `allow` = regexes for known, documented noise.
Cypress.Commands.add('assertNoAppErrors', (allow = []) => {
  cy.get('@appErrors', { log: false }).then(e => {
    const ok = s => allow.some(re => re.test(s));
    const consoleErrs = e.console.filter(s => !ok(s));
    const assetErrs = e.assets.filter(s => !ok(s));
    expect(assetErrs, 'failed same-origin assets').to.deep.equal([]);
    expect(consoleErrs, 'console.error calls').to.deep.equal([]);
  });
});

// Load a locale's recipe pack (the planner's own data) in the page context.
Cypress.Commands.add('loadPack', lc =>
  cy.window({ log: false }).then(win => win.eval(`import('/js/recipe-packs/${lc}.js')`)).then(m => {
    const recipes = m.recipes || m.default || Object.values(m).find(Array.isArray);
    expect(recipes, `recipe pack ${lc}`).to.be.an('array').and.not.be.empty;
    return recipes;
  }));
