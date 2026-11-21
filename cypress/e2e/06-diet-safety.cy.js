// Diet safety (SF-001/SF-003): recipes confirmed by the independent review to
// contain meat/fish/meat stock must NOT carry a vegetarian/vegan label in the
// planner data, and the vegetarian SEO plan must only list labelled recipes.
// Expected: V1 (production) FAILS — the fixes live only on the V2 branch.
const MUST_NOT_BE_VEG = {
  611: 'Mahshi — tr method adds "et suyu" (meat stock)',
  506: 'Gudeg — served with chicken and beef-skin sambal',
};

describe('Diet labels (V2: SF-003)', () => {
  beforeEach(() => cy.visit('/en/'));

  it('known meat dishes are not labelled vegetarian/vegan', () => {
    cy.loadPack('en').then(recipes => {
      const bad = recipes
        .filter(r => MUST_NOT_BE_VEG[r.id] && (r.tags || []).some(t => t === 'vegetarian' || t === 'vegan'))
        .map(r => `${r.id} ${MUST_NOT_BE_VEG[r.id]}: tags=${(r.tags || []).join(',')}`);
      expect(bad).to.deep.equal([]);
    });
  });

  it('vegetarian plan page lists only labelled recipes', () => {
    cy.loadPack('en').then(recipes => {
      const veg = new Set(recipes.filter(r => (r.tags || []).some(t => t === 'vegetarian' || t === 'vegan')).map(r => r.name?.en));
      cy.request('/en/weekly-meal-plan/vegetarian/').then(({ body }) => {
        const doc = new DOMParser().parseFromString(body, 'text/html');
        const names = [...new Set([...doc.querySelectorAll('a[href*="/en/recipes/"]')].map(a => a.textContent.trim()).filter(n => recipes.some(r => r.name?.en === n)))];
        expect(names.length, 'recipes linked from the plan').to.be.at.least(7);
        expect(names.filter(n => !veg.has(n)), 'non-vegetarian recipes in the vegetarian plan').to.deep.equal([]);
      });
    });
  });
});
