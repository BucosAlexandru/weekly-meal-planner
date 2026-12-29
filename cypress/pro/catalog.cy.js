// V3-CAT1 — the professional catalogue from end to end in a real browser, against
// the REAL /api handlers and the staged migrations (scripts/dev/pro-local-server.mjs,
// in-memory database). FICTITIOUS records, synthetic accounts. The steps depend on
// each other, as the work does. Run with: node scripts/dev/run-catalog-e2e.mjs
const W = Cypress.env('width') || 1280, H = Cypress.env('height') || 900;
// On a Preview deployment (--preview) the sessions of the synthetic TEST accounts come from a local file.
const REMOTE = Cypress.env('sessions');
let team;
let visit = 0;   // a new address each time: with only the #part changed the browser would not reload
const as = (who, path) => cy.visit(path.replace('?lang=', `?v=${++visit}&lang=`), { onBeforeLoad: win => { win.localStorage.setItem('mp:acctSession', JSON.stringify(team.sessions[who])); } });
const catalog = (who, hash = '') => { as(who, `/cont/pro/catalog/?lang=ro${hash}`); cy.get('#cat-main .cat-tabs').should('be.visible'); };
const act = (a, more = '') => cy.get(`[data-cat-act="${a}"]${more}`);
const item = ref => cy.get('#cat-item h2').should('contain', ref);
const api = (who, body, status = 200) => cy.request({ method: 'POST', url: '/api/pro-catalog', headers: { authorization: `Bearer ${team.sessions[who].access_token}` }, body, failOnStatusCode: false }).then(r => { expect(r.status, JSON.stringify(r.body)).to.eq(status); return r.body; });
const noSideScroll = () => cy.document().then(d => expect(d.documentElement.scrollWidth, 'no sideways scroll').to.be.at.most(d.documentElement.clientWidth));
const shot = name => cy.screenshot(name, { capture: 'fullPage', overwrite: true });
const openPlan = () => { as('pro', '/cont/pro/?lang=ro'); cy.get('[data-pd-act="open"]').first().click(); cy.get('#pd-box-plan').should('be.visible'); };
const decide = (kind, { grams } = {}) => {
  cy.get('[data-cat-check]').check();
  if (grams) cy.get('#cat-grams').type(grams);
  act('decide', `[data-kind="${kind}"][data-outcome="approved"]`).click();
};

describe('professional catalogue', { testIsolation: true, viewportWidth: W, viewportHeight: H, defaultCommandTimeout: REMOTE ? 25000 : 5000 }, () => {
  before(() => (REMOTE ? cy.readFile(REMOTE, { log: false }).then(t => { team = t; }) : cy.request('/__test/catalog').then(r => { team = r.body; })));
  beforeEach(() => {
    if (REMOTE) { for (const [k, v] of Object.entries(team.cookies)) cy.setCookie(k, v, { log: false }); cy.intercept({ url: `${Cypress.config('baseUrl')}/**` }, r => { r.headers['x-vercel-skip-toolbar'] = '1'; }); }
    cy.intercept({ url: /\/api\// }, r => r.continue());
  });

  it('from the dashboard: opens, searches by name, category and value, shows the source of every value', () => {
    as('pro', '/cont/pro/?lang=ro');
    cy.contains('a', 'Catalog profesional').click();
    cy.get('#cat-results li').should('have.length', 4);
    cy.get('#cat-q').type('beta{enter}');
    cy.get('#cat-results li').should('have.length', 1).and('contain', 'necunoscut');
    cy.get('#cat-q').clear();
    cy.get('#cat-nutrient').select('protein_g'); cy.get('#cat-op').select('max'); cy.get('#cat-value').type('5');
    act('open').should('exist'); cy.get('[data-cat-form="search"] [type="submit"]').click();
    cy.get('#cat-results li').should('have.length', 1).and('contain', 'Delta');
    cy.get('#cat-results').should('contain', '1');   // beta is hidden because the value is unknown, and counted
    act('open').click();
    cy.get('#cat-item').should('contain', 'fictitious record').find('[data-nutrient="protein_g"]').should('contain', '1');
    noSideScroll(); cy.assertNoAppErrors(); shot('1-catalog');
  });

  it('a meal: quantities, live totals, an unknown total that is not a smaller one, saved into the plan', () => {
    catalog('pro');
    act('add', '[data-ref="test-food-alpha@v1"]').click();
    act('add', '[data-ref="test-food-beta@v1"]').click();
    cy.get('[data-total="protein_g"]').should('contain', 'necunoscut').and('contain', 'Beta');
    cy.get('#cat-meal').should('contain', 'lapte');
    act('drop', '[data-ref="test-food-beta@v1"]').click();
    cy.get('[data-cat-qty="test-food-alpha@v1"]').clear().type('0');
    act('put').should('be.disabled');
    cy.get('[data-cat-qty="test-food-alpha@v1"]').clear().type('150');
    cy.get('[data-total="energy_kcal"]').should('contain', '150'); cy.get('[data-total="protein_g"]').should('contain', '15');
    noSideScroll(); shot('2-meal');
    act('put').click();
    cy.get('#cat-main .pr-msg--ok').should('be.visible');
  });

  it('the plan: the meal is there after a reload, with the right totals; it cannot be published before the approval', () => {
    openPlan();
    cy.get('#pd-box-plan').should('contain', '150 kcal').and('contain', '15 g');
    cy.reload(); cy.get('[data-pd-act="open"]').first().click();
    cy.get('#pd-box-plan').should('contain', '150 kcal');
    cy.get('#pd-box-plan details.cat-in-plan summary').click();
    cy.get('#pd-box-plan').should('contain', 'Alfa').and('contain', 'fictitious record');
    cy.get('[data-pd-act="publish"]').click();
    cy.get('#pd-box-plan .pr-msg--err').should('contain', 'aprob');
    noSideScroll(); shot('3-plan-refuzat');
    as('client', '/cont/specialist/?lang=ro');
    cy.get('main').should('contain', 'TEST Dietetician').and('not.contain', 'Alfa');
  });

  it('editing from the plan: the catalogue opens with the parts already in the meal', () => {
    openPlan();
    cy.get('#pd-box-plan a[href*="slot=d1l"]').click();
    cy.get('[data-cat-qty="test-food-alpha@v1"]').should('have.value', '150').clear().type('200');
    cy.get('#cat-slot').should('have.value', 'l');
    act('put').click(); cy.get('#cat-main .pr-msg--ok').should('be.visible');
    openPlan(); cy.get('#pd-box-plan').should('contain', '200 kcal');
  });

  it('asking for a review; the professional has no reviewer tab and the API refuses their approval', () => {
    catalog('pro');
    cy.get('[data-tab="review"],[data-tab="team"]').should('not.exist');
    act('open', '[data-ref="test-food-alpha@v1"]').click(); item('Alfa');
    cy.get('#cat-request-note').type('TEST rog verificare'); act('request').click();
    cy.get('#cat-item').should('contain', 'cerut');
    cy.request({ url: '/api/pro-catalog?view=item&id=test-food-alpha', headers: { authorization: `Bearer ${team.sessions.pro.access_token}` } }).then(r => {
      const d = { action: 'decide', id: 'test-food-alpha', version: 1, hash: r.body.hash, kind: 'approval', outcome: 'approved', checks: { identity_ok: true, values_ok: true, sources_ok: true, allergens_ok: true, no_conflict: true } };
      for (const who of ['pro', 'founder', 'registrar']) api(who, d, 403);
      api('client', d, 403);
      api('expert', { ...d, hash: 'f'.repeat(64) }, 409);
      api('expert', { ...d, actor: team.sessions.pro.user.id }, 400);
    });
  });

  it('review: observations, changes requested, then text reading and approval by two different people', () => {
    catalog('expert', '#tab=review');
    cy.get('#cat-queue li').first().should('contain', 'TEST rog verificare');
    act('review-open', '[data-id="test-food-alpha"]').click(); item('Alfa');
    act('decide', '[data-outcome="changes_requested"]').click();
    cy.get('#cat-item .pr-msg--err').should('be.visible');   // a reason is needed
    cy.get('#cat-reason').type('TEST corectează denumirea'); act('decide', '[data-outcome="changes_requested"]').click();
    cy.get('.cat-hist').should('contain', 'TEST corectează denumirea');
    cy.get('#cat-note').type('TEST observație'); act('note').click(); cy.get('.cat-hist').should('contain', 'TEST observație');
    noSideScroll(); shot('4-verificator');
    catalog('pro'); act('open', '[data-ref="test-food-alpha@v1"]').click(); cy.get('#cat-item').should('contain', 'TEST corectează denumirea');
    catalog('reader', '#tab=review'); act('review-open', '[data-id="test-food-alpha"]').click(); item('Alfa');
    act('decide', '[data-kind="approval"]').should('not.exist'); decide('text_reading'); cy.get('#cat-item .pr-msg--ok').should('be.visible');
    catalog('expert', '#tab=review'); act('review-open', '[data-id="test-food-alpha"]').click(); item('Alfa');
    decide('approval'); cy.get('#cat-item .pr-msg--ok').should('be.visible'); cy.get('#cat-item').should('contain', 'Aprobat');
  });

  it('a recipe also needs someone who cooked it', () => {
    for (const [who, kind, o] of [['reader', 'text_reading'], ['tester', 'kitchen_report', { grams: '400, 410' }], ['expert', 'approval']]) {
      catalog(who, '#tab=review'); act('review-open', '[data-id="test-recipe-gamma"]').click(); item('Gamma');
      decide(kind, o); cy.get('#cat-item .pr-msg--ok').should('be.visible');
    }
    catalog('pro'); act('tab', '[data-tab="recipe"]').click();
    act('add', '[data-ref="test-recipe-gamma@v1"]').click(); cy.get('#cat-slot').select('c'); act('put').click(); cy.get('#cat-main .pr-msg--ok').should('be.visible');
  });

  it('published: the client sees the meals, parts, sources and allergens, and nothing else of the catalogue', () => {
    openPlan(); cy.get('[data-pd-act="publish"]').click(); cy.get('#pd-box-plan .pr-msg--ok').should('be.visible');
    as('client', '/cont/specialist/?lang=ro');
    cy.get('main').should('contain', '200 kcal').and('contain', 'Alfa').and('contain', 'Gamma').and('contain', 'Mesele din catalogul profesional').and('not.contain', 'neverificate');
    cy.get('details.cat-in-plan summary').first().click(); cy.get('main').should('contain', 'fictitious record');
    noSideScroll(); cy.assertNoAppErrors(); shot('5-client');
    as('client', '/cont/pro/catalog/?lang=ro'); cy.get('#cat-main').should('be.visible'); cy.get('.cat-tabs').should('not.exist');
  });

  it('withdrawal: the client is warned, the plan cannot be published again', () => {
    catalog('expert', '#tab=review'); act('review-open', '[data-id="test-food-alpha"]').click(); item('Alfa');
    act('revoke').first().click(); cy.get('#cat-item .cat-tags').should('contain', 'Modificări cerute');   // the earlier refusal of the same person stands again
    as('client', '/cont/specialist/?lang=ro'); cy.get('.cat-off').should('be.visible'); shot('6-retras');
    openPlan(); cy.get('[data-pd-act="remove"]').last().click(); cy.get('[data-pd-act="publish"]').should('be.enabled').click(); cy.get('#pd-box-plan .pr-msg--err').should('contain', 'aprob');
  });

  it('the team: an intact journal; enrolling needs a second person', () => {
    catalog('founder', '#tab=team'); cy.get('#cat-team .pd-ver').should('be.visible'); cy.get('#cat-team').should('contain', 'TEST professional');
    noSideScroll(); shot('7-echipa');
    catalog('registrar', '#tab=team');
    cy.get('#cat-v-email').type('cat-client@example.test'); cy.get('#cat-v-name').type('TEST Nou'); cy.get('#cat-v-role').select('reader'); cy.get('#cat-v-langs').type('ro');
    cy.get('#cat-v-until').type(`${new Date().getFullYear() + 1}-01-01`); cy.get('#cat-v-idfile').selectFile({ contents: Cypress.Buffer.from('TEST'), fileName: 'test.txt' });
    act('admin', '[data-do="register"]').click(); cy.get('#cat-team').should('contain', 'TEST Nou');
    act('admin', '[data-do="confirm"]').should('not.exist');
    catalog('founder', '#tab=team'); act('admin', '[data-do="confirm"]').click(); cy.get('#cat-team .pr-msg--ok').should('be.visible'); act('admin', '[data-do="confirm"]').should('not.exist');
  });

  it('switched off: the catalogue closes, the rest of Pro works; other languages, also right to left', () => {
    if (!REMOTE) {
    cy.request('/__test/catalog-off');
    as('pro', '/cont/pro/catalog/?lang=ro'); cy.get('#cat-main').should('be.visible').and('contain', 'Catalog'); cy.get('.cat-tabs').should('not.exist');
    openPlan(); cy.get('#pd-box-plan').should('contain', '200 kcal');
    cy.request('/__test/catalog-on');
    }
    for (const [l, dir] of [['ar', 'rtl'], ['de', 'ltr'], ['ja', 'ltr']]) {
      as('pro', `/cont/pro/catalog/?lang=${l}`); cy.get('#cat-results li').should('have.length', 4); cy.get('html').should('have.attr', 'dir', dir); noSideScroll(); shot(`8-${l}`);
    }
  });
});
