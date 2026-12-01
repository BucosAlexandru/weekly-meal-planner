// HH-002 (owner decisions D3 + 2026-11-30): household size only — a 1..8
// people multiplier, no member profiles (per-person restrictions would be
// health data, GDPR art. 9). Free for everyone (owner, 2026-11-30).
// Default = "as in the recipe" (null): nothing changes for anyone who never
// touches the control (owner, 2026-11-30). Once a size is chosen, every
// recipe is scaled from ITS OWN servings to that many people.
// Pure and DOM-free so it is testable in Node; stored in this browser only.

export const HOUSEHOLD_KEY = 'mp:household';
export const HOUSEHOLD_MIN = 1;
export const HOUSEHOLD_MAX = 8;
export const HOUSEHOLD_START = 4;      // first "+" from "as in the recipe"
export const DEFAULT_SERVINGS = 4;     // a recipe with no usable servings value

// Storage text → 1..8, or null ("as in the recipe") for anything else.
export function parseHousehold(text) {
  if (text == null) return null;
  const s = String(text).trim();
  if (!/^\d+$/.test(s)) return null;
  const n = Number(s);
  return n >= HOUSEHOLD_MIN && n <= HOUSEHOLD_MAX ? n : null;
}

// One step of the − / + control. From "as in the recipe" only "+" acts and
// selects HOUSEHOLD_START; at the limits the value stays (button disabled).
export function stepHousehold(current, dir) {
  const cur = parseHousehold(current);
  if (cur == null) return dir > 0 ? HOUSEHOLD_START : null;
  const next = cur + (dir > 0 ? 1 : -1);
  return Math.min(HOUSEHOLD_MAX, Math.max(HOUSEHOLD_MIN, next));
}

export const canStep = (current, dir) => {
  const cur = parseHousehold(current);
  if (cur == null) return dir > 0;
  return dir > 0 ? cur < HOUSEHOLD_MAX : cur > HOUSEHOLD_MIN;
};

// Quantity multiplier for one recipe: people / that recipe's servings.
// 1 (unchanged) while no household size is chosen.
export function recipeFactor(persons, servings) {
  const p = parseHousehold(persons);
  if (p == null) return 1;
  const s = Number(servings);
  return p / (Number.isFinite(s) && s > 0 ? s : DEFAULT_SERVINGS);
}

// A recipe cost (RON, as stored for the recipe's own servings) for the
// chosen household; unchanged while none is chosen.
export function scaledCost(costRon, persons, servings) {
  if (!Number.isFinite(costRon) || costRon <= 0) return 0;
  const f = recipeFactor(persons, servings);
  return f === 1 ? costRon : Math.round(costRon * f);
}
