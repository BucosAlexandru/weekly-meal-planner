// Saved plan identity (PL-006): a stored plan restores the SAME recipe, by id
// first, even when its English name is another recipe's localized name
// ("Mercimek Çorbası" 329 vs "Lentil Soup" 95, whose Turkish name is
// "Mercimek çorbası"). Also: no unverified "Vegan" chip in the planner.
const slot = id => `#${id}`;

describe('Saved plan restore uses stable identity', () => {
  it('a legacy name-only slot "Mercimek Çorbası" restores as Mercimek Çorbası, not Lentil Soup', () => {
    cy.visit('/en/', {
      onBeforeLoad(win) {
        win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots: { d1l: { en: 'Mercimek Çorbası', raw: 'Mercimek Çorbası' } } }));
      },
    });
    cy.get(slot('d1l'), { timeout: 20000 }).should('have.value', 'Mercimek Çorbası');
    cy.assertNoAppErrors();
  });

  it('a slot with recipeId restores that recipe even if the stored name points elsewhere', () => {
    cy.visit('/en/', {
      onBeforeLoad(win) {
        win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots: { d2c: { en: 'Lentil Soup', recipeId: 329, raw: 'x' } } }));
      },
    });
    cy.get(slot('d2c'), { timeout: 20000 }).should('have.value', 'Mercimek Çorbası');
  });

  it('an edited slot is re-saved with its recipeId', () => {
    cy.visit('/en/', {
      onBeforeLoad(win) {
        win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots: { d1l: { en: 'Mercimek Çorbası', raw: 'Mercimek Çorbası' } } }));
      },
    });
    cy.get(slot('d1l'), { timeout: 20000 }).should('have.value', 'Mercimek Çorbası');
    // any edit-triggered save writes recipeId: force a recalculation by re-typing the same value
    cy.get(slot('d1l')).invoke('val', 'Mercimek Çorbası').trigger('input', { force: true }).trigger('change', { force: true });
    cy.window().its('localStorage').invoke('getItem', 'mp:plan').should(raw => {
      const data = JSON.parse(raw);
      expect(data.slots.d1l.recipeId, 'stored recipeId').to.equal(329);
      expect(data.slots.d1l.en).to.equal('Mercimek Çorbası');
    });
  });
});

describe('Unverified vegan label is not shown in the planner', () => {
  it('a vegan-tagged recipe (Gazpacho, id 4) shows no "Vegan" chip', () => {
    cy.visit('/en/', {
      onBeforeLoad(win) {
        win.localStorage.setItem('mp:plan', JSON.stringify({ v: 1, savedAt: Date.now(), slots: { d1l: { en: 'Gazpacho', recipeId: 4, raw: 'Gazpacho' } } }));
      },
    });
    cy.get(slot('d1l'), { timeout: 20000 }).should('have.value', 'Gazpacho');
    cy.get('body').then($b => {
      const chips = [...$b.find('.rmeta-tag')].map(e => e.textContent.trim());
      expect(chips.join(' | '), 'tag chips on the page').not.to.match(/vegan/i);
    });
    cy.get('body').should('not.contain.text', '🌿 Vegan');
  });
});
