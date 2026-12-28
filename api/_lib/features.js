// api/_lib/features.js — NOT a route (Vercel ignores _lib/).
//
// V3 feature switches (plan V3 §2 rule 3: every new feature ships OFF).
// A feature is on only when its name is listed in the MP_FEATURES environment
// variable (comma separated, e.g. "accounts,pro"), which the owner sets per
// Vercel environment (Preview first). Unset/empty → everything new is off and
// the site behaves exactly as today.
//
// Known features:
//   accounts — sign-in with a 6-digit email code for everyone, profile,
//              onboarding questionnaires (plan phases C/D)
//   pro       — the Pro tier for professionals (plan phase F); needs `accounts`
//   occupations — several verified occupations per professional (V3-P2); needs
//              `pro` and the V3-P2 database migration. Off: one profession, as in F2–F5
//   catalog   — the professional catalogue inside Pro (V3-CAT1); needs `pro` and the
//              V3-CAT1 database migration. Off: Pro works exactly as without it
//   household — the shared household (plan phase E, stage 3a); needs `accounts`
//   sync      — the planner's data on every device of an account (plan phase D,
//               package D3); needs `accounts`

export const KNOWN_FEATURES = Object.freeze(['accounts', 'pro', 'occupations', 'catalog', 'household', 'sync']);

/** Parse a MP_FEATURES value into the set of enabled, known features. */
export function parseFeatures(raw) {
  const out = new Set();
  for (const part of String(raw ?? '').split(',')) {
    const name = part.trim().toLowerCase();
    if (KNOWN_FEATURES.includes(name)) out.add(name);
  }
  if (!out.has('accounts')) { out.delete('pro'); out.delete('household'); out.delete('sync'); } // all depend on accounts
  if (!out.has('pro')) { out.delete('occupations'); out.delete('catalog'); }
  return out;
}

/** True when `name` is enabled in this deployment (read on every call: no caching). */
export function featureOn(name, env = process.env) {
  return parseFeatures(env.MP_FEATURES).has(name);
}
