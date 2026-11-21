// public/js/planner-core.js
// Pure planner logic shared by app.js and the tests (moved out of app.js in
// SF-003 so it can be exercised headlessly): the filter chips, the week picker
// and the slot filler.
import { isVegetarianEligible } from './diet-filter.js';

export const FILTER_DEFS = [
  { id: 'all',       labelKey: 'filter.all',  emoji: '🌍',
    test: () => true },
  { id: 'chicken',   labelKey: 'filter.chicken', emoji: '🍗',
    test: r => {
      const ingr = (r.ingredients?.ro || r.ingredients?.en || []).join(' ').toLowerCase();
      return /(pui|piept de pui|carne de pui|chicken|poultry)/.test(ingr);
    }
  },
  { id: 'meat',      labelKey: 'filter.meat', emoji: '🥩',
    test: r => {
      const ingr = (r.ingredients?.ro || r.ingredients?.en || []).join(' ').toLowerCase();
      return /(vit[ăa]|carne de vit|biftec|porc|cotlet|cârnați|miel|beef|pork|steak|lamb|veal)/.test(ingr)
        && !/(pui|piept de pui|chicken)/.test(ingr);
    }
  },
  { id: 'fish',      labelKey: 'filter.fish', emoji: '🐟',
    test: r => {
      const ingr = (r.ingredients?.ro || r.ingredients?.en || []).join(' ').toLowerCase();
      return /(pește|somon|ton\b|creveți|dorad|crap|macrou|tilapia|cod\b|fish|salmon|tuna|shrimp|prawn|trout|sea bass)/.test(ingr);
    }
  },
  { id: 'pasta',     labelKey: 'filter.pasta', emoji: '🍝',
    test: r => {
      const ingr = (r.ingredients?.ro || r.ingredients?.en || []).join(' ').toLowerCase();
      return /(paste|spaghete|penne|fettuccine|tagliatelle|macaroane|lasagna|gnocchi|pasta\b|noodle|orez\b|risotto|rice\b)/.test(ingr);
    }
  },
  { id: 'med',       labelKey: 'filter.med',  emoji: '🫒',
    test: r => ['Italia','Grecia','Franța','Spania','Turcia','Maroc','Portugalia','Croația'].includes(r.origin?.ro) },
  { id: 'asian',     labelKey: 'filter.asian', emoji: '🍜',
    test: r => ['Japonia','Coreea de Sud','China','Vietnam','Thailanda','India','Indonezia'].includes(r.origin?.ro) },
  // Label-based and fail-safe (SF-003): the old negative ingredient regex
  // let 47 meat/fish recipes through; only reviewed labels qualify now.
  { id: 'vegetarian',labelKey: 'filter.veg',   emoji: '🌱',
    test: r => isVegetarianEligible(r.tags)
  },
  { id: 'budget',    labelKey: 'filter.budget', emoji: '💰',
    test: () => false, isBudget: true },
  { id: 'quick',     labelKey: 'filter.quick',  emoji: '⚡',
    test: r => (r.time || 999) <= 30
  },
  { id: 'family',    labelKey: 'filter.family', emoji: '👨‍👩‍👧',
    test: r => r.tags?.includes('family')
  },
];

// ── Smart diversity + feasibility picker for full-week generation ──────────
// Diversity rules: max 2 recipes from same country, max 3 pasta/rice, max 4
// heavy-meat. Feasibility: an optional `maxTimes` array gives a per-slot cook-
// time ceiling (minutes) so very-long recipes stay off weekday slots and are
// reserved for the weekend (see generateRandomMenu). Slots are filled in
// order, so the tighter weekday slots are served from the short pool first.
export function smartPickWeek(pool, count, maxTimes, rand = Math.random) {
  const shuffled = [...pool].sort(() => 0.5 - rand());
  const result = new Array(count).fill(null);
  const used = new Set();
  const countryCounts = Object.create(null);
  let pastaCount = 0;
  let heavyMeatCount = 0;

  const isPasta = r => {
    const ingr = (r.ingredients?.en || r.ingredients?.ro || []).join(' ').toLowerCase();
    return /(pasta\b|spaghetti|penne|fettuccin|tagliatell|noodle|risotto|\brice\b|\borez\b|\bpaste\b)/.test(ingr);
  };
  const isHeavyMeat = r => {
    const ingr = (r.ingredients?.en || r.ingredients?.ro || []).join(' ').toLowerCase();
    return /(beef|pork|lamb|veal|steak|vit[aă]|porc|miel|biftec|cotlet)/.test(ingr);
  };
  // A recipe is too long for slot k only if it has a known time that exceeds
  // that slot's ceiling. Unknown-time recipes are never excluded by time.
  const timeOk = (r, k) => {
    const max = maxTimes ? maxTimes[k] : Infinity;
    return !(max != null && max !== Infinity && r.time && r.time > max);
  };
  const diversityOk = r => {
    const country = r.origin?.en || r.origin?.ro || '';
    if ((countryCounts[country] || 0) >= 2) return false;
    if (isPasta(r) && pastaCount >= 3) return false;
    if (isHeavyMeat(r) && heavyMeatCount >= 4) return false;
    return true;
  };
  const take = r => {
    used.add(r);
    const country = r.origin?.en || r.origin?.ro || '';
    countryCounts[country] = (countryCounts[country] || 0) + 1;
    if (isPasta(r)) pastaCount++;
    if (isHeavyMeat(r)) heavyMeatCount++;
  };

  for (let k = 0; k < count; k++) {
    // Per slot, prefer (time + diversity); then relax diversity but keep the
    // time ceiling; only as a last resort relax time too, then take anything.
    const pick =
      shuffled.find(r => !used.has(r) && timeOk(r, k) && diversityOk(r)) ||
      shuffled.find(r => !used.has(r) && timeOk(r, k)) ||
      shuffled.find(r => !used.has(r));
    if (pick) { result[k] = pick; take(pick); }
  }
  return result;
}

// Write picks into slot inputs. A slot without a pick is CLEARED — never left
// holding the previous plan's recipe (SF-003: under a diet constraint a stale
// slot could keep a non-compliant recipe).
export function fillWeekSlots(slots, picks, textOf) {
  slots.forEach((inp, i) => {
    if (inp) inp.value = picks[i] ? textOf(picks[i]) : '';
  });
}
