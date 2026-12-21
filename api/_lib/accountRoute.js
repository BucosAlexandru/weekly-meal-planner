// api/_lib/accountRoute.js — NOT a route (Vercel ignores _lib/).
//
// Where a signed-in person lands (spec V3 §10.3, owner-approved prototype
// docs/mockups/v3/prototip-inscriere.html). Pure function: no I/O, fully tested
// in tests/account/account-route.test.mjs.
//
// Tiers (owner, 12.12.2026): Premium = individuals and families (today's
// subscription); Pro = professionals (dietitians, nutritionists, trainers), a
// separate paid tier. Everyone signs in the same way: email + 6-digit code.

export const PREMIUM_STEPS = 5; // 1 who · 2 goals · 3 allergies (hidden until C3) · 4 preferences · 5 payment
export const PRO_STEPS = 5;     // 1 profession · 2 professional data · 3 documents + declaration · 4 practice · 5 access

/**
 * @param {object} a
 * @param {null|{kind:'premium'|'pro', onboarding_step:number, onboarding_done:boolean, for_whom?:string}} a.profile
 * @param {null|{status:string, profession?:string, rejection_reason?:string}} a.pro   professional_profiles row
 * @param {{active:boolean, found:boolean}} a.premium  access of the verified email (tokens; CA-1.4)
 * @param {{active:boolean, found:boolean}} [a.proAccess]  paid Pro access
 * @param {boolean} [a.proEnabled]  the `pro` feature switch
 * @param {null|string[]} [a.proAllows]  V3-P2: client-data categories usable now; null = not applicable
 * @returns {{screen:string, step?:number, reason?:string}}
 */
export function accountRoute({ profile, pro, premium, proAccess = { active: false, found: false }, proEnabled = false, proAllows = null }) {
  // An existing buyer (tokens row) who has no profile yet keeps Premium (CA-1.4):
  // they are asked to finish the short questionnaire, never to pay again.
  if (!profile) return premium?.found ? { screen: 'onboarding', kind: 'premium', step: 1 } : { screen: 'choose' };

  if (profile.kind === 'pro') {
    if (!proEnabled) return { screen: 'choose' };
    const status = pro?.status || 'draft';
    if (status === 'draft') return { screen: 'onboarding', kind: 'pro', step: clampStep(profile.onboarding_step, PRO_STEPS) };
    if (status === 'pending') return { screen: 'pro-pending' };
    if (status === 'rejected') return { screen: 'pro-rejected', reason: pro?.rejection_reason || '' };
    // V3-P2: the profile is confirmed but no occupation is (yet, or any more): nothing to pay for or open
    if (Array.isArray(proAllows) && !proAllows.length) return { screen: 'pro-occupations' };
    // verified: Pro is paid only after verification (nobody pays for a profile we may reject)
    if (!proAccess?.active) return { screen: proAccess?.found ? 'pro-renew' : 'pro-pay' };
    // V3-P2: both open the same page, which follows the capabilities (A4); the name only picks texts
    return { screen: pro?.profession === 'trainer' ? 'dashboard-trainer' : 'dashboard-dietitian' };
  }

  // Premium (individuals and families)
  if (!profile.onboarding_done) {
    const step = clampStep(profile.onboarding_step, PREMIUM_STEPS);
    // the payment step is skipped for people who already paid (CA-1.4)
    if (step >= PREMIUM_STEPS && premium?.active) return dashboardFor(profile);
    return { screen: 'onboarding', kind: 'premium', step };
  }
  if (premium?.active) return dashboardFor(profile);
  if (premium?.found) return { screen: 'renew' };            // expired: data kept, Free still works
  return { screen: 'onboarding', kind: 'premium', step: PREMIUM_STEPS }; // never paid → payment step
}

function dashboardFor(profile) {
  return { screen: profile.for_whom === 'family' ? 'dashboard-household' : 'dashboard-user' };
}

function clampStep(n, max) {
  const v = Number.isInteger(n) ? n : 1;
  return Math.min(Math.max(v, 1), max);
}
