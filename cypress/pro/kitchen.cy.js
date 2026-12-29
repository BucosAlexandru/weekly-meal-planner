// V3-CAT2 — the meal builder from end to end in a real browser, against the REAL /api
// handlers and the staged migrations: ingredients → grams → meal → nutrients → plan →
// client. FICTITIOUS records, synthetic accounts; the steps depend on each other.
//   node scripts/dev/run-catalog-e2e.mjs --spec kitchen
const W = Cypress.env('width') || 1280, H = Cypress.env('height') || 900;
const REMOTE = Cypress.env('sessions');
let team, visit = 0;
const P = x => `test-food-p-${x}@v1`;
const as = (who, path) => cy.visit(path.replace('?lang=', `?v=${++visit}&lang=`), { onBeforeLoad: win => { win.localStorage.setItem('mp:acctSession', JSON.stringify(team.sessions[who])); } });
const catalog = (who, hash = '') => { as(who, `/cont/pro/catalog/?lang=ro${hash}`); cy.get(hash.includes('kitchen') ? '#cat-kitchen' : '#cat-results li').should('exist'); };
const act = (a, more = '') => cy.get(`[data-cat-act="${a}"]${more}`);
const tab = t => { act('tab', `[data-tab="${t}"]`).click(); cy.get(`[data-tab="${t}"]`).should('have.attr', 'aria-current', 'page'); };
const find = q => { cy.get('#cat-results').should('exist'); cy.get('#cat-q').clear().type(q); cy.get('[data-cat-form="search"] [type="submit"]').click(); };
const add = (q, id) => { find(q); act('add', `[data-ref="${P(id)}"]`).click(); cy.get(`[data-cat-qty="${P(id)}"]`).should('exist'); };
const grams = (id, g) => cy.get(`[data-cat-qty="${id.includes('@') ? id : P(id)}"]`).clear().type(String(g));
const total = k => cy.get(`[data-total="${k}"] td`);
const saved = () => cy.get('#cat-save .pr-msg--ok').should('contain', 'Salvat în biblioteca ta');
const put = (day, slot) => { cy.get('#cat-day').select(String(day)); cy.get('#cat-slot').select(slot); act('put').should('be.enabled').click(); cy.get('#cat-meal .pr-msg--ok, #cat-main .pr-msg--ok').should('be.visible'); };
const api = (who, body, status = 200) => cy.request({ method: 'POST', url: '/api/pro-catalog', headers: { authorization: `Bearer ${team.sessions[who].access_token}` }, body, failOnStatusCode: false }).then(r => { expect(r.status, JSON.stringify(r.body)).to.eq(status); return r.body; });
const view = (who, q, status = 200) => cy.request({ url: `/api/pro-catalog?${q}`, headers: { authorization: `Bearer ${team.sessions[who].access_token}` }, failOnStatusCode: false }).then(r => { expect(r.status, JSON.stringify(r.body).slice(0, 200)).to.eq(status); return r.body; });
const noSideScroll = () => cy.document().then(d => expect(d.documentElement.scrollWidth, 'no sideways scroll').to.be.at.most(d.documentElement.clientWidth));
const shot = name => cy.screenshot(name, { capture: 'fullPage', overwrite: true });
const openPlan = () => { as('pro', '/cont/pro/?lang=ro'); cy.get('[data-pd-act="open"]').first().click(); cy.get('#pd-box-plan').should('be.visible'); };
const entry = name => cy.contains('#cat-kitchen li[data-entry]', name);

describe('meal builder and library', { testIsolation: true, viewportWidth: W, viewportHeight: H, defaultCommandTimeout: REMOTE ? 25000 : 6000 }, () => {
  before(() => { if (REMOTE) cy.readFile(REMOTE, { log: false }).then(t => { team = t; }); else { cy.request('/__test/catalog').then(r => { team = r.body; }); cy.request('/__test/pantry'); } });
  beforeEach(() => {
    if (REMOTE) { for (const [k, v] of Object.entries(team.cookies)) cy.setCookie(k, v, { log: false }); cy.intercept({ url: `${Cypress.config('baseUrl')}/**` }, r => { r.headers['x-vercel-skip-toolbar'] = '1'; }); }
    cy.intercept({ url: /\/api\// }, r => r.continue());
  });

  it('library: ingredients apart from products; filter by state; household measures', () => {
    catalog('pro');
    cy.get('#cat-q').type('test'); cy.get('#cat-form').select('dried'); cy.get('[data-cat-form="search"] [type="submit"]').click();
    cy.get('#cat-results li').should('have.length', 1).and('contain', 'uscat');
    tab('product'); cy.get('#cat-results').should('exist'); cy.get('#cat-form').select(''); cy.get('[data-cat-form="search"] [type="submit"]').click();
    cy.get('#cat-results li').should('have.length', 3).and('contain', 'TEST Brand');
    noSideScroll(); cy.assertNoAppErrors();
  });

  it('builds a meal from ingredients: grams change the totals at once, a gap is said, saved and read back', () => {
    catalog('pro');
    add('pasare', 'poultry'); grams('poultry', 150);
    add('cereale', 'grain-cooked'); grams('grain-cooked', 200);
    add('grasimi', 'oil'); grams('oil', '0,5');
    act('measure', `[data-ref="${P('oil')}"]`).click(); cy.get(`[data-cat-qty="${P('oil')}"]`).should('have.value', '13.5');
    grams('oil', 10);
    total('protein_g').should('contain', '40,5');                 // 1.5×23 + 2×3
    total('fat_g').should('contain', '15');                       // 3 + 2 + 10
    total('energy_kcal').should('contain', '505');                 // 1.5×110 + 2×125 + 0.1×900
    cy.get('[data-grams-total]').should('contain', '360');
    add('ierburi', 'herb'); grams('herb', 2);
    total('salt_g').should('contain', 'necunoscut').and('contain', 'Ierburi');
    noSideScroll(); shot('k1-constructor');
    cy.get('#cat-save-name').clear().type('TEST masa pui'); act('k-save').first().click(); saved();
    tab('kitchen'); entry('TEST masa pui').should('contain', '150').and('contain', 'Versiunea 1');
    noSideScroll(); shot('k2-biblioteca'); cy.assertNoAppErrors();
  });

  it('edits it (a new version), keeps the old one, duplicates it, saves a template, puts one away and back', () => {
    catalog('pro', '#tab=kitchen');
    entry('TEST masa pui').find('[data-cat-act="k-edit"]').click();
    grams('poultry', 200); act('k-save').first().click(); saved();
    entry('TEST masa pui').should('contain', '200').and('contain', 'Versiunea 2');
    entry('TEST masa pui').find('[data-cat-act="k-history"]').click(); cy.get('.cat-hist [data-version="1"]').should('contain', '150');
    entry('TEST masa pui').find('[data-cat-act="k-copy"]').click(); entry('TEST masa pui (copie)').should('contain', 'Versiunea 1');
    act('drop', `[data-ref="${P('herb')}"]`).click();
    act('k-new').click(); cy.get('#cat-replace-q').should('be.visible'); act('replace-no').first().click(); cy.get('[data-cat-qty]').should('have.length', 3);
    act('k-new').click(); act('replace-yes').first().click(); cy.get('[data-cat-qty]').should('not.exist');
    entry('TEST masa pui (copie)').find('[data-cat-act="k-use"]').click();
    cy.get('#cat-save-kind').select('template'); cy.get('#cat-save-name').clear().type('TEST sablon'); act('k-save').first().click(); saved();
    entry('TEST sablon').should('contain', 'Șablon');
    entry('TEST masa pui (copie)').find('[data-cat-act="k-away"]').click(); cy.contains('#cat-kitchen li', 'TEST masa pui (copie)').should('not.exist');
    act('k-away', '[data-on="1"]').click(); entry('TEST masa pui (copie)').should('exist');
  });

  it('an own recipe: servings and steps, used as one part of a meal', () => {
    catalog('pro');
    add('leguminoase', 'legume-cooked'); grams('legume-cooked', 400); add('legume', 'veg-raw'); grams('veg-raw', 200);
    cy.get('#cat-save-kind').select('recipe'); cy.get('#cat-save-name').clear().type('TEST tocana mea'); cy.get('#cat-save-servings').clear().type('0'); act('k-save').first().click();
    cy.get('#cat-save .pr-msg--err').should('contain', '1 la 50');
    cy.get('#cat-save-servings').clear().type('2'); cy.get('#cat-save-steps').type('Pas unu TEST{enter}Pas doi TEST'); act('k-save').first().click(); saved();
    act('k-new').click(); tab('kitchen');
    entry('TEST tocana mea').should('contain', '17').find('[data-cat-act="k-use"]').click();   // (4×8 + 2×1) / 2 = 17 g protein per serving
    cy.get('#cat-save-kind').select('recipe'); cy.get('#cat-save').should('contain', 'numai din ingrediente'); act('k-save').first().should('be.disabled'); cy.get('#cat-save-kind').select('meal');
    total('protein_g').should('contain', '17'); put(1, 'c');
  });

  it('own ingredient: refused without a source, saved with it, gaps stay unknown, usable in a draft', () => {
    catalog('pro', '#tab=kitchen'); act('own-new').click();
    cy.get('#cat-own-name').type('TEST ingredient propriu'); cy.get('#cat-own-energy_kcal').type('100'); cy.get('#cat-own-protein_g').type('10,5');
    cy.get('#cat-own-al-milk').select('may_contain'); noSideScroll(); shot('k3-ingredient-propriu');
    cy.get('[data-cat-form="own"] [type="submit"]').click(); cy.get('#cat-own .pr-msg--err').should('contain', 'sursa');
    cy.get('#cat-own-name').should('have.value', 'TEST ingredient propriu');
    cy.get('#cat-own-srctype').select('laboratory'); cy.get('#cat-own-srctext').type('TEST raport 1'); cy.get('#cat-own-srcdate').type('2026-12-01');
    cy.get('[data-cat-form="own"] [type="submit"]').click(); cy.get('#cat-own .pr-msg--ok').should('be.visible');
    cy.contains('#cat-own li', 'TEST ingredient propriu').as('mine').should('contain', 'Adăugat de tine').find('[data-cat-act="add"]').click();
    total('protein_g').should('contain', '10,5'); total('salt_g').should('contain', 'necunoscut');
    cy.contains('#cat-own li', 'TEST ingredient propriu').find('[data-cat-act="own-edit"]').click();
    cy.get('#cat-own-protein_g').should('have.value', '10.5').clear().type('11'); cy.get('[data-cat-form="own"] [type="submit"]').click();
    cy.contains('#cat-own li', 'TEST ingredient propriu').should('contain', 'Versiunea 2');
    act('newer').click(); act('newer').should('not.exist'); total('protein_g').should('contain', '11');
    put(2, 'l');
  });

  it('isolation: another account neither sees nor changes the library; a client has no builder', () => {
    view('pro', 'view=kitchen').then(k => {
      const e = k.entries.find(x => x.name === 'TEST masa pui');
      for (const who of ['client', 'expert', 'reader']) { view(who, 'view=kitchen', 403); view(who, `view=history&id=${e.id}`, 403); api(who, { action: 'kitchen_archive', id: e.id, on: true }, 403); }
      const r = k.entries.find(x => x.kind === 'recipe'); view('expert', `view=item&id=mine-${r.id}`, 404);
      api('pro', { action: 'kitchen_save', id: e.id, base: 1, kind: 'meal', name: 'x', link: null, content: e.content }, 409);
    });
    view('pro', 'view=search&kind=food&own=1').then(s => { expect(s.items).to.have.length(1); view('expert', `view=item&id=${s.items[0].id}`, 404); });
    cy.request({ url: '/api/pro-catalog?view=kitchen', failOnStatusCode: false }).its('status').should('eq', 401);
  });

  it('limits and allergens: set for the client, a day outside them is signalled, a hit cannot enter the plan', () => {
    openPlan();
    cy.get('#pd-goal-max-salt_g').type('5'); cy.get('#pd-goal-min-fiber_g').type('90'); cy.get('[data-pd-act="goals"]').click(); cy.get('#pd-box-goals .pr-msg--ok').should('be.visible');
    cy.get('[data-pd-avoid="fish"]').check(); cy.get('[data-pd-act="avoid"]').click(); cy.get('#pd-box-avoid .pr-msg--ok').should('be.visible');
    cy.get('#pd-goal-max-salt_g').should('have.value', '5');
    catalog('pro'); add('peste', 'fish'); cy.get('[data-avoid="hit"]').should('contain', 'pește'); act('put').should('be.disabled');
    cy.get('#cat-client').invoke('val').then(id => cy.get('#cat-week').invoke('val').then(week => api('pro', { action: 'put', id, week, slot: 'd5l', label: 'x', items: [{ ref: P('fish'), qty: 100 }] }, 409)));
  });

  it('the saved meal goes into the plan; day and week show totals, limits and what is missing', () => {
    catalog('pro', '#tab=kitchen'); entry('TEST masa pui').find('[data-cat-act="k-use"]').first().click(); put(1, 'l');
    openPlan();
    cy.get('[data-day-nutrient="protein_g"] td').first().should('contain', '69,2');   // 2×23 + 2×3 + 0.02×10 + 17
    cy.get('[data-day-nutrient="salt_g"] td').first().should('contain', 'incomplet').and('contain', 'nu se poate verifica');
    cy.get('[data-day-nutrient="fiber_g"] td').first().should('contain', 'sub minim');
    cy.get('.cat-nutbox').should('contain', 'fără valoare').and('contain', 'Ierburi');
    noSideScroll(); shot('k4-plan-saptamana');
  });

  it('not for the client while the own ingredient is unapproved; without it the plan is published', () => {
    openPlan(); cy.get('[data-pd-act="publish"]').click(); cy.get('#pd-box-plan .pr-msg--err').should('contain', 'aprob');
    cy.get('[data-pd-act="remove"][data-slot="d2l"]').click(); cy.get('[data-pd-act="remove"][data-slot="d2l"]').should('not.exist');
    cy.get('[data-pd-act="publish"]').should('be.enabled').click(); cy.get('#pd-box-plan .pr-msg--ok').should('be.visible');
  });

  it('the client sees the meals, own recipe with its steps, totals, limits and allergens; not the library', () => {
    as('client', '/cont/specialist/?lang=ro');
    cy.get('main').should('contain', 'TEST masa pui').and('contain', 'Limite pe zi stabilite de specialist').and('contain', 'Alergeni de evitat').and('contain', 'pește');
    cy.get('details.cat-in-plan summary').each(s => cy.wrap(s).click()); cy.get('main').should('contain', 'Pas unu TEST').and('contain', 'fictitious record');
    cy.contains('details.cat-in-plan', 'Pas unu TEST').should('contain', 'rețeta specialistului').and('not.contain', 'Aprobat de un profesionist');   // nobody approved the recipe itself
    cy.get('[data-day-nutrient="protein_g"] td').first().should('contain', '69,2'); cy.get('[data-day-nutrient="salt_g"] td').first().should('contain', 'incomplet');
    cy.get('main').should('contain', 'alți nutrienți');
    noSideScroll(); cy.assertNoAppErrors(); shot('k5-client');
  });

  it('Arabic, right to left: library and plan without sideways scroll', () => {
    as('pro', '/cont/pro/catalog/?lang=ar#tab=kitchen'); cy.get('#cat-kitchen').should('contain', 'مكتبتي'); cy.get('html').should('have.attr', 'dir', 'rtl'); noSideScroll();
    as('client', '/cont/specialist/?lang=ar'); cy.get('.cat-nutbox').should('be.visible'); noSideScroll(); shot('k6-client-ar');
  });
});
