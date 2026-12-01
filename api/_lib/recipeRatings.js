// api/_lib/recipeRatings.js — NOT a route (Vercel ignores _lib/). RT-001.
//
// Request logic for public recipe ratings, written against injected
// dependencies so it is tested offline and stays inert until the owner adds a
// thin route (api/recipe-ratings.js) at launch — see
// docs/autonomous/reports/staged/RT-001/SPEC.md.
//
// Rules (owner decision 2026-12-01):
//   - only a VERIFIED account may rate (AC-003 identity: Bearer token → email);
//     no token / legacy / refused → 401, never an email from the body
//   - one rating per account and recipe, editable (upsert), stars 1–5 only
//   - the account is stored as an HMAC of the email (same convention as
//     analytics: ANALYTICS_HASH_SALT); no salt configured → 503 (fails closed)
//   - the account can delete its own rating (GDPR erasure)
import crypto from 'node:crypto';
import { validStars, validRecipeId, aggregate, buildRatingsFile } from '../../public/js/recipe-ratings.js';

export function ratingUserKey(email, salt) {
  if (!salt) return null;
  return crypto.createHmac('sha256', salt).update(String(email).trim().toLowerCase()).digest('hex');
}

const json = (status, body) => ({ status, body });

/**
 * @param req   { method, headers, body }
 * @param deps  { identity(req) → {mode, email?}, db: { upsert(row), remove(userKey, recipeId) },
 *                salt: string, now(): string }
 */
export async function handleRating(req, deps) {
  if (!['POST', 'DELETE'].includes(req?.method)) return json(405, { error: 'method' });
  const who = await deps.identity(req);
  if (!who || who.mode !== 'verified' || !who.email) return json(401, { error: 'verified account required' });
  const userKey = ratingUserKey(who.email, deps.salt);
  if (!userKey) return json(503, { error: 'not configured' });
  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const recipeId = body.recipeId;
  if (!validRecipeId(recipeId)) return json(400, { error: 'recipeId' });
  if (req.method === 'DELETE') {
    await deps.db.remove(userKey, String(recipeId));
    return json(200, { ok: true, removed: true });
  }
  if (!validStars(body.stars)) return json(400, { error: 'stars' });
  await deps.db.upsert({ user_key: userKey, recipe_id: String(recipeId), stars: body.stars, updated_at: deps.now() });
  return json(200, { ok: true });
}

/** Nightly job body: all rows → the static ratings file served from the CDN. */
export function ratingsFileFromRows(rows, generatedAt) {
  return buildRatingsFile(aggregate(rows), generatedAt);
}
