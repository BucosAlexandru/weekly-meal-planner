// PL-006 review-1 cases: identical display names within one locale must keep
// their identity through restore → edit event → save (tr "Mercimek Çorbası"
// = 329 AND 95; ar "شكشوكة" = 44 AND 179), and a stored recipe whose corpus is
// not loaded (budget_007) must keep its id instead of becoming 231.
// PL-011 / PL-005: the user starts a plan from the card's empty-state primary
// button; the bar's #auto-menu-btn is hidden in every card mode.
const GENERATE = '#pw-empty-state .pw-cta-generate[data-act="generate"]';
const roundTrip = (lc, slot, recipeId, expectedText) => {
  cy.visit(`/${lc}/`, {
    onBeforeLoad(win) {
      win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots: { [slot]: { recipeId, raw: expectedText } } }));
    },
  });
  cy.get(`#${slot}`, { timeout: 20000 }).should('have.value', expectedText);
  cy.get(`#${slot}`).should('have.attr', 'data-recipe-id', String(recipeId));
  cy.get(`#${slot}`).trigger('input', { force: true }).trigger('change', { force: true });
  cy.window().its('localStorage').invoke('getItem', 'mp:plan').should(raw => {
    expect(JSON.parse(raw).slots[slot].recipeId, `${lc} ${slot} re-saved id`).to.equal(recipeId);
  });
};

describe('Identity survives identical display names (save → restore → save)', () => {
  it('tr: 329 Mercimek Çorbası stays 329 (95 has the same tr name)', () => roundTrip('tr', 'd1l', 329, 'Mercimek Çorbası'));
  it('tr: 95 stays 95', () => roundTrip('tr', 'd1c', 95, 'Mercimek Çorbası'));
  it('ar: 179 شكشوكة stays 179 (44 has the same ar name)', () => roundTrip('ar', 'd2l', 179, 'شكشوكة'));
  it('ar: 44 stays 44', () => roundTrip('ar', 'd2c', 44, 'شكشوكة'));
});

describe('Identity of a recipe whose corpus is not loaded', () => {
  it('budget_007 (budget toggle off) keeps its id and saved text, never re-saved as 231', () => {
    cy.visit('/en/', {
      onBeforeLoad(win) {
        win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots: { d3l: { en: 'Polenta with cheese & sour cream', recipeId: 'budget_007', raw: 'Polenta with cheese & sour cream' } } }));
      },
    });
    cy.get('#d3l', { timeout: 20000 }).should('have.value', 'Polenta with cheese & sour cream');
    cy.get('#d3l').trigger('input', { force: true }).trigger('change', { force: true });
    cy.window().its('localStorage').invoke('getItem', 'mp:plan').should(raw => {
      const s = JSON.parse(raw).slots.d3l;
      expect(s.recipeId).to.equal('budget_007');
      expect(s.en).to.equal('Polenta with cheese & sour cream');
    });
  });
});

describe('Generated menu slots carry their identity', () => {
  it('every slot filled by the generator has data-recipe-id matching its text', () => {
    cy.visit('/ar/');
    cy.get(GENERATE).should('be.visible').click();
    cy.get('#plan-table input, #plan-cards input', { timeout: 20000 }).should($i => expect([...$i].every(i => i.value.trim())).to.equal(true));
    cy.loadPack('ar').then(recipes => {
      const byId = new Map(recipes.map(r => [String(r.id), r]));
      cy.get('#plan-table input, #plan-cards input').each($el => {
        const id = $el.attr('data-recipe-id');
        expect(id, `${$el.attr('id')} has an identity`).to.be.a('string');
        const r = byId.get(id);
        expect(r, `recipe ${id} in pack`).to.exist;
        expect($el.val().trim()).to.equal(String(r.name.ar || r.name.en).trim());
      });
    });
  });
});
