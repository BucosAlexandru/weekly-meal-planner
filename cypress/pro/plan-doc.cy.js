// The finished weekly menu in a real browser, against the REAL /api handlers: the
// professional prepares a week, checks it as a draft, publishes; the client opens it,
// sees today, the whole menu and the button for the PDF. Fictitious people.
//   node scripts/dev/run-catalog-e2e.mjs --spec plan-doc
import { demoMeals } from '../../scripts/dev/pro-week-demo.mjs';
import { recipes } from '../../public/js/recipe-packs/ro.js';
import { weekOf } from '../../public/js/household-core.js';

const W = Cypress.env('width') || 1280, H = Cypress.env('height') || 900, REMOTE = Cypress.env('sessions');
const WEEK = weekOf(new Date());
let team, meals, visit = 0;
const as = (who, path) => cy.visit(path.replace('?lang=', `?v=${++visit}&lang=`), { onBeforeLoad: win => { win.localStorage.setItem('mp:acctSession', JSON.stringify(team.sessions[who])); cy.stub(win, 'print').as('print'); } });
const post = (who, body) => cy.request({ method: 'POST', url: '/api/pro-clients', headers: { authorization: `Bearer ${team.sessions[who].access_token}` }, body }).its('status').should('eq', 200);
const noSideScroll = () => cy.document().then(d => expect(d.documentElement.scrollWidth, 'no sideways scroll').to.be.at.most(d.documentElement.clientWidth));
const shot = name => cy.screenshot(name, { capture: 'fullPage', overwrite: true });
const doc = state => cy.get(`#doc-root[data-ready="${state}"]`, { timeout: 25000 }).should('exist');

describe('finished weekly menu', { testIsolation: true, viewportWidth: W, viewportHeight: H, defaultCommandTimeout: REMOTE ? 25000 : 8000 }, () => {
  before(() => {
    if (REMOTE) cy.readFile(REMOTE, { log: false }).then(t => { team = t; }); else cy.request('/__test/demo').then(r => { team = r.body; });
    meals = demoMeals(recipes, 'ro');
  });
  beforeEach(() => {
    if (REMOTE) { for (const [k, v] of Object.entries(team.cookies)) cy.setCookie(k, v, { log: false }); cy.intercept({ url: `${Cypress.config('baseUrl')}/**` }, r => { r.headers['x-vercel-skip-toolbar'] = '1'; }); }
    cy.intercept({ url: /\/api\// }, r => r.continue());   // the real handlers, not the stubs of cypress/support
  });

  it('the professional: five steps, the draft as the client will see it, then publish', () => {
    post('pro', { action: 'targets', id: team.link, kcal: 780, protein: 55 });
    // one meal short, so it is a draft even where the full week was already published
    cy.then(() => { const { d7c, ...rest } = meals; post('pro', { action: 'save_plan', id: team.link, week: WEEK, meals: rest }); });
    as('pro', '/cont/pro/?lang=ro');
    cy.get('.pd-guidebox .pd-guide li').should('have.length', 5);
    cy.get('[data-pd-act="open"]').first().click();
    cy.get('.pd-card .pd-guide li.done').should('have.length.at.least', 3);
    cy.get('.pd-card .pd-guide [aria-current="step"]').should('have.length', 1);
    noSideScroll();
    cy.get('.pd-pub a[href*="as=pro"]').click(); doc('ok');
    cy.get('.doc-draft').should('be.visible'); cy.get('.doc-day').should('have.length', 7);
    cy.get('.doc-meal').should('have.length', 13);
    cy.then(() => post('pro', { action: 'save_plan', id: team.link, week: WEEK, meals }));
    cy.then(() => post('pro', { action: 'publish', id: team.link, week: WEEK }));
    cy.reload(); doc('ok'); cy.get('.doc-draft').should('not.exist'); cy.get('.doc-meal').should('have.length', 14);
    noSideScroll(); shot('d1-specialist'); cy.assertNoAppErrors();
  });

  it('the client: today is marked, the menu has every recipe, the button opens the print window', () => {
    as('client', '/cont/specialist/?lang=ro');
    cy.get('.pc-today').should('have.length', 1).and('contain', 'azi');
    cy.get('.pd-mn').should('have.length', 14).each(e => expect(e[0].getBoundingClientRect().height, `the name is readable: ${e.text()}`).to.be.below(100));
    noSideScroll(); shot('d2-client');
    cy.get('.pc-doc a').click(); doc('ok');
    cy.get('.doc-meal').should('have.length', 14); cy.get('.doc-meal ol li').should('have.length.at.least', 80);
    cy.get('.doc-group li').should('have.length.at.least', 30); cy.contains('.doc-shop', /large|small|medium/).should('not.exist');
    noSideScroll(); shot('d3-meniu'); cy.assertNoAppErrors();
    cy.window().then(win => { cy.stub(win, 'print').as('p2'); }); cy.get('[data-doc-print]').click(); cy.get('@p2').should('have.been.calledOnce');
  });

  it('Arabic, another week and a stranger: mirrored, honest, closed', () => {
    cy.then(() => as('client', `/cont/plan/?lang=ar&id=${team.link}&week=${WEEK}`)); doc('ok');
    cy.get('html').should('have.attr', 'dir', 'rtl'); noSideScroll();
    cy.then(() => as('client', `/cont/plan/?lang=ro&id=${team.link}&week=2030-01-07`)); doc('empty'); cy.get('[data-doc-print]').should('not.exist');
    cy.then(() => as('client', `/cont/plan/?lang=ro&id=${team.link}&week=${WEEK}&as=pro`)); doc('error');
    cy.then(() => as('client', `/cont/plan/?lang=ro&id=00000000-0000-4000-8000-000000000000&week=${WEEK}`)); doc('error');
  });
});
