// public/js/pro-dash.js — the professional's page (/cont/pro/), plan V3
// phase F (F2 invitations and consents · F3 dietitian dashboard · F4 trainer
// dashboard · F5 publishing), from the approved mockups
// docs/mockups/v3/dashboard-dietolog.html and dashboard-antrenor.html (10.12.2026).
//
// Everything comes from /api/pro-clients → database functions that check the
// caller and apply the client's consents (docs/autonomous/reports/staged/V3-F3).
// The page never sees a category the client did not share: the server leaves
// it out. Every nutrition value is printed through approx() ("≈", decision Q4).
// Deliberate differences from the mockups (no breakfast/snacks, no notes, no
// weight/progress, no dietitian collaboration) are listed in
// docs/ai/INTEGRARE_V3_2026-12-12.md, section F2–F5.
import { ACCT_SESSION_KEY, VERIFY_ENDPOINT, ACCOUNT_ENDPOINT, esc, boxSectionHtml, mountAccount } from './account.js';
import { acctLang, acctT, ACCT_LANGS } from './account-strings.js';
import { profileMenuHtml, siteLinksHtml, menuOpen, wireProfileMenu, pmFocusKey } from './profile-menu.js';
import { pdT } from './pro-dash-strings.js';
import { docT } from './pro-plan-doc-strings.js';
import { occT, occHas } from './pro-occupations-strings.js';
import { verifiedOccsHtml, allowsHtml, occTitles, noticeLines, shownOccs } from './pro-occupations.js';
import { catT, catHas } from './pro-catalog-strings.js';
import { CATALOG_ENDPOINT, catalogHref, mealPartsHtml, planNoteHtml, nutritionHtml } from './pro-catalog-view.js';
import { GOAL_NUTRIENTS, ALLERGENS, unitOf } from './pro-catalog-core.js';
import { weekOf, addWeeks, isMondayIso } from './household-core.js';
import { recipeName } from './dashboard-core.js';
import {
  CATEGORIES, TARGET_LIMITS, DIETS, SLOTS, trainerView, allowsCat, requestDefault, proInviteLink, dayOf, mealOf,
  dayTotals, deviation, approx, signedPct, targetFor, dayTypesFrom, meanDeviation, generatePlan, swapChoices,
  adherencePct, homeStats, weekDays, mealFromRecipe, planDocHref,
} from './pro-dash-core.js';

export const PRO_ENDPOINT = '/api/pro-clients';
const LANG_NAMES = { ro: 'Română', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', ru: 'Русский', ar: 'العربية', zh: '中文', ja: '日本語', hi: 'हिन्दी', tr: 'Türkçe', it: 'Italiano', ko: '한국어' };
const PRO_ERRORS = ['not_pro', 'pro_not_verified', 'pro_inactive'];

// ── small helpers (shared with the client page) ─────────────────────────────
export const loc = L => acctLang(L);
export const fmtDate = (iso, L, o = { day: 'numeric', month: 'long', year: 'numeric' }) => {
  if (!iso) return '';
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00`) : new Date(iso);
  try { return d.toLocaleDateString(loc(L), o); } catch (_) { return String(iso).slice(0, 10); }
};
/** "2 days ago" in the page language (Intl, no strings). */
export function relTime(iso, L, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const s = Math.round((t - now) / 1000);
  const abs = Math.abs(s);
  try {
    const rtf = new Intl.RelativeTimeFormat(loc(L), { numeric: 'auto' });
    if (abs < 45) return rtf.format(0, 'second');
    if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour');
    return rtf.format(Math.round(s / 86400), 'day');
  } catch (_) { return new Date(t).toISOString().slice(0, 16).replace('T', ' '); }
}
/** Narrow weekday names Monday…Sunday in the page language. */
export function weekdayNames(L, style = 'narrow') {
  return [0, 1, 2, 3, 4, 5, 6].map(i => { try { return new Date(2024, 0, 1 + i).toLocaleDateString(loc(L), { weekday: style }); } catch (_) { return 'MTWTFSS'[i]; } });
}
export const firstName = n => String(n || '').trim().split(/\s+/)[0] || '';
/** kcal and protein of one meal or one day, always as estimates. */
// Values with Latin units are one left-to-right unit (Unicode isolate, LRI…PDI):
// in Arabic "≈ 650 kcal · ≈ 55 g" and "≈ −25%" keep their order; no effect elsewhere.
export const ltr = s => `\u2066${s}\u2069`;
export const nutText = (L, kcal, protein) => ltr(`${approx(kcal, loc(L))} kcal · ${approx(protein, loc(L))} g`);
/** The same with the word for protein, for the client (who may not know what "g" stands for). */
export const nutTextLong = (L, kcal, protein) => (Number.isFinite(kcal) && Number.isFinite(protein) ? targetsText(L, approx(kcal, loc(L)), approx(protein, loc(L))) : nutText(L, kcal, protein));
/** "780 kcal · 55 g protein"; in Arabic each half keeps its own direction, else the numbers change places. */
export const targetsText = (L, kcal, p) => { const s = pdT(L, 'targetsShort', { kcal, p }); return acctLang(L) === 'ar' ? s.split(' · ').map(x => `\u2068${x}\u2069`).join(' · ') : s; };
/** A message of the page, or one about the occupations (V3-P2, keys 'e_…'). */
const msgT = (L, key, vars) => (/^e_/.test(key) && occHas(key) ? occT(L, key, vars) : isCatKey(key) ? catT(L, key, vars) : pdT(L, key, vars));
/** V3-CAT1: messages about catalogue meals. */
const isCatKey = key => /^(catalog|synthetic)_/.test(key || '') && catHas(key);
const catalogOn = m => m.account?.features?.catalog === true;
/** What the person practises: the verified occupations, else the single profession. */
export const practiceLabel = (L, p) => occTitles(L, p) || (Array.isArray(p?.occupations) && p.still_verified === false ? '' : professionLabel(L, p?.profession));
/** The profession's name, the same words as the Pro sign-up (account strings). */
export const professionLabel = (L, p) => (['dietitian', 'nutritionist', 'trainer'].includes(p) ? acctT(L, p) : '');

// ── the model ───────────────────────────────────────────────────────────────
/** Which screen to show for the server's answer (pure; tested). */
export function proPageState({ status, error, home }) {
  if (status === 404 && (!error || error === 'not_enabled')) return 'notEnabled';
  if (status === 401) return 'signedOut';
  if (status === 403 && PRO_ERRORS.includes(error)) return error === 'not_pro' ? 'notPro' : error;
  if (status === 200 && home && home.pro) return 'ok';
  return 'error';
}

/** Status of one week's plan for the professional (pure). */
export function planStatus(card) {
  const hasDraft = card.meals && Object.keys(card.meals).length > 0;
  if (!card.published_at) return hasDraft ? 'draft' : 'none';
  return card.plan?.changed ? 'changed' : 'published';
}

const has = (c, cat) => Array.isArray(c?.consents) && c.consents.includes(cat);
const asked = (c, cat) => Array.isArray(c?.requested) && c.requested.includes(cat);

// ── render (pure: model → HTML; tested in Node) ─────────────────────────────
const btn = (L, act, key, { cls = 'o', attrs = '', disabled = false, vars } = {}) =>
  `<button type="button" class="d-btn ${cls}" data-pd-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${esc(pdT(L, key, vars))}</button>`;

function header(m, current) {
  const L = m.L;
  const langOpts = ACCT_LANGS.map(c => `<option value="${c}"${c === L ? ' selected' : ''}>${esc(LANG_NAMES[c])}</option>`).join('');
  const name = m.home?.pro?.full_name || m.account?.profile?.display_name || '';
  const me = profileMenuHtml({ L, account: m.account, current, name, badge: m.account?.proAccess?.active ? 'Pro' : '', open: menuOpen() });
  return `<a class="d-skip" href="#pd-main">${esc(pdT(L, 'skip'))}</a>`
    + `<header class="d-hdr"><a class="d-brand" href="/${L}/">🥗 Meal-Planner<small>.ro</small></a>${siteLinksHtml(L)}`
    + `<span class="d-sp"></span><label class="d-lang"><span class="pr-sr">${esc(pdT(L, 'langLabel'))}</span><select data-pd-lang>${langOpts}</select></label>${me}</header>`;
}
export const pdHeader = header;

/** The message of the last action, where the person is (`at` = the section it came from). */
export function flash(m, at = null) {
  const msg = m.ui?.msg;
  if (!msg) return at ? '' : '<div class="pd-live"></div>';
  if (at ? msg.at !== at : msg.at) return at ? '' : '<div class="pd-live"></div>';
  const p = `<p class="pr-msg pr-msg--${msg.kind === 'ok' ? 'ok' : 'err'}" role="${msg.kind === 'ok' ? 'status' : 'alert'}">${esc(msgT(m.L, msg.key, msg.vars))}</p>`;
  return at ? `<div class="pd-msg">${p}</div>` : `<div class="pd-live">${p}</div>`;
}

export function messageScreen(m, titleKey, key, action = '') {
  return `<main id="pd-main" class="d-msg" tabindex="-1"><h1>${esc(pdT(m.L, titleKey))}</h1><p role="status">${esc(pdT(m.L, key))}</p>${action}</main>`;
}

function hero(m, st) {
  const L = m.L;
  const p = m.home.pro;
  const trainer = trainerView(p);
  const line = st.review.length ? pdT(L, 'heroReview', { n: st.review.length }) : pdT(L, 'heroCalm');
  const tl = trainer && st.withTraining ? ` ${pdT(L, 'heroTraining', { n: st.trainingToday, m: st.withTraining })}` : '';
  return `<section class="d-band pd-band"><div class="d-band-in"><div><p class="d-eyebrow">${esc(practiceLabel(L, p) || pdT(L, 'titlePro'))}</p>`
    + `<h1>${esc(pdT(L, 'hello', { name: firstName(p.full_name) }))}</h1><p class="d-prof">${esc(line + tl)}</p></div>`
    + `<div class="d-acts"><a class="d-btn p" href="#pd-invite" data-pd-act="goto" data-to="pd-invite-email">＋ ${esc(pdT(L, trainer ? 'inviteAthlete' : 'inviteClient'))}</a>`
    + `<a class="d-btn o" href="#pd-clients" data-pd-act="goto" data-to="pd-clients">${esc(pdT(L, 'newPlan'))}</a>`
    + (catalogOn(m) ? `<a class="d-btn o" href="${catalogHref(L)}">${esc(catT(L, 'title'))}</a>` : '') + `</div></div></section>`;
}

function tiles(m, st) {
  const L = m.L;
  const trainer = trainerView(m.home.pro);
  const t = (label, value, sub = '') => `<div class="d-kpi"><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<em>${esc(sub)}</em>` : ''}</div>`;
  const pct = st.cookedPct === null ? pdT(L, 'statNoData') : `${st.cookedPct}%`;
  return `<div class="d-kpis pd-kpis">`
    + t(pdT(L, trainer ? 'statAthletes' : 'statClients'), String(st.active), pdT(L, 'statPending', { n: st.pending }))
    + t(pdT(L, 'statReview'), String(st.review.length), st.review.slice(0, 3).join(', '))
    + (trainer && st.withTraining ? t(pdT(L, 'statTraining'), `${st.trainingToday} / ${st.withTraining}`) : t(pdT(L, 'statFeedback'), String(st.feedbackNew)))
    + t(pdT(L, trainer ? 'statAdherence' : 'statCooked'), pct, st.cookedPct === null ? '' : pdT(L, 'statSharing', { n: st.sharing }))
    + `</div>`;
}

function followUps(m, st) {
  const L = m.L;
  if (!st.followUp.length) return '';
  const byId = new Map((m.home.clients || []).map(c => [c.id, c]));
  const li = st.followUp.map(f => {
    const c = byId.get(f.id);
    const txt = f.days === null ? pdT(L, 'followNever', { name: f.label }) : pdT(L, 'followSeen', { name: f.label, when: relTime(c?.seen_at, L, m.now?.getTime?.() ?? Date.now()) });
    return `<li><span>${esc(txt)}</span>${btn(L, 'open', 'openCard', { attrs: ` data-id="${esc(f.id)}"` })}</li>`;
  }).join('');
  return `<section class="pd-alert" aria-labelledby="pd-follow-h"><h2 id="pd-follow-h"><span aria-hidden="true">⏰</span> ${esc(pdT(L, 'statFollow'))}</h2><ul>${li}</ul></section>`;
}

function strip(m, days) {
  const names = weekdayNames(m.L);
  return `<span class="pd-strip" role="img" aria-label="${esc(pdT(m.L, 'trainingDaysLine', { list: (days || []).map(d => weekdayNames(m.L, 'short')[d - 1]).join(', ') || '—' }))}">`
    + names.map((n, i) => `<i${(days || []).includes(i + 1) ? ' class="on"' : ''}>${esc(n)}</i>`).join('') + `</span>`;
}

function clientsTable(m) {
  const L = m.L;
  const trainer = trainerView(m.home.pro);
  const days = trainer && allowsCat(m.home.pro, 'training_days');
  const cs = m.home.clients || [];
  const head = `<div class="d-sh"><span class="ic" aria-hidden="true">👥</span><h2 id="pd-clients-h">${esc(pdT(L, trainer ? 'athletesTitle' : 'clientsTitle'))}</h2></div>`;
  if (!cs.length) return `<section class="d-sec pd-sec" id="pd-clients" tabindex="-1" aria-labelledby="pd-clients-h">${head}<p class="pd-empty">${esc(pdT(L, 'noClients'))}</p></section>`;
  const status = c => {
    const p = c.plan;
    if (!p || (!p.has_draft && !p.published_at)) return pdT(L, 'planNone');
    if (!p.published_at) return pdT(L, 'planDraft');
    return p.changed ? pdT(L, 'planChanged') : pdT(L, 'planPublished');
  };
  const targets = c => {
    if (!allowsCat(m.home.pro, 'targets')) return has(c, 'restrictions') && (c.diets || []).length ? esc(c.diets.map(d => pdT(L, `diet_${d}`)).join(', ')) : '<span class="pd-muted">—</span>';
    if (!has(c, 'targets')) return `<span class="pd-muted">${esc(pdT(L, 'notShared'))}</span>`;
    const t = c.targets || {};
    const main = Number.isFinite(t.kcal) ? pdT(L, 'targetsShort', { kcal: t.kcal, p: t.protein }) : pdT(L, 'noTargets');
    const diets = has(c, 'restrictions') && (c.diets || []).length ? ` · ${(c.diets || []).map(d => pdT(L, `diet_${d}`)).join(', ')}` : '';
    return esc(main + diets);
  };
  const adh = c => {
    if (!has(c, 'adherence')) return `<span class="pd-muted">${esc(pdT(L, 'notShared'))}</span>`;
    const p = adherencePct(c.adherence?.[0]);
    return p === null ? `<span class="pd-muted">${esc(pdT(L, 'adhNoPlan'))}</span>` : `<b>${p}%</b>`;
  };
  const rows = cs.map(c => `<tr${m.card?.id === c.id ? ' class="on"' : ''}><th scope="row" dir="auto">${esc(c.label)}</th><td>${targets(c)}</td><td>${esc(status(c))}</td>`
    + (days ? `<td>${has(c, 'training_days') ? strip(m, c.training_days) : `<span class="pd-muted">${esc(pdT(L, 'notShared'))}</span>`}</td>` : '')
    + `<td>${adh(c)}</td><td>${btn(L, m.card?.id === c.id ? 'close' : 'open', m.card?.id === c.id ? 'closeCard' : 'openCard', { attrs: ` data-id="${esc(c.id)}" aria-expanded="${m.card?.id === c.id}"` })}</td></tr>`).join('');
  return `<section class="d-sec pd-sec" id="pd-clients" tabindex="-1" aria-labelledby="pd-clients-h">${head}<div class="pd-tw"><table class="pd-table"><thead><tr>`
    + `<th scope="col">${esc(pdT(L, 'colName'))}</th><th scope="col">${esc(pdT(L, 'colTargets'))}</th><th scope="col">${esc(pdT(L, 'colPlan'))}</th>`
    + (days ? `<th scope="col">${esc(pdT(L, 'colTraining'))}</th>` : '')
    + `<th scope="col">${esc(pdT(L, 'colAdherence'))}</th><th scope="col"><span class="pr-sr">${esc(pdT(L, 'openCard'))}</span></th></tr></thead><tbody>${rows}</tbody></table></div></section>`;
}

// ── one client's card ───────────────────────────────────────────────────────
function sharedPanel(m, c) {
  const L = m.L;
  const row = cat => {
    const v = asked(c, cat) ? (has(c, cat) ? 'yes' : 'no') : 'notAsked';
    return `<li class="pd-${v}"><span>${esc(pdT(L, `cat_${cat}`))}</span><b>${esc(pdT(L, v))}</b></li>`;
  };
  return `<div class="pd-box"><h3>${esc(pdT(L, 'sharedTitle', { name: c.label }))}</h3><ul class="pd-share">${CATEGORIES.filter(x => allowsCat(m.home.pro, x)).map(row).join('')}`
    + `<li class="pd-later"><span>${esc(pdT(L, 'cat_weight'))}</span><b>${esc(pdT(L, 'later'))}</b></li></ul>`
    + `<p class="d-small">${esc(pdT(L, 'sharedNote', { name: c.label }))}</p></div>`;
}

const num = (id, label, value, [min, max], disabled) =>
  `<label class="pd-f"><span>${esc(label)}</span><input type="number" inputmode="numeric" id="${id}" min="${min}" max="${max}" step="1" value="${Number.isFinite(value) ? value : ''}"${disabled ? ' disabled' : ''} data-pd-keep></label>`;

function targetsForm(m, c) {
  const L = m.L;
  if (!allowsCat(m.home.pro, 'targets')) return `<div class="pd-box" id="pd-box-targets" tabindex="-1"><h3>${esc(pdT(L, 'targetsTitle'))}</h3><p class="pd-muted">${esc(occT(L, 'generalNote'))}</p></div>`;
  const ok = has(c, 'targets');
  const t = c.targets || {};
  const trainer = trainerView(m.home.pro);
  const k = TARGET_LIMITS.kcal, p = TARGET_LIMITS.protein;
  const body = ok
    ? `<div class="pd-row">${trainer ? `<span class="pd-tag">${esc(pdT(L, 'trainingDay'))}</span>` : ''}${num('pd-kcal', pdT(L, 'kcal'), t.kcal, k)}${num('pd-prot', pdT(L, 'protein'), t.protein, p)}</div>`
      + (trainer ? `<div class="pd-row"><span class="pd-tag rest">${esc(pdT(L, 'restDay'))}</span>${num('pd-rkcal', pdT(L, 'kcal'), t.rest_kcal, k)}${num('pd-rprot', pdT(L, 'protein'), t.rest_protein, p)}</div>` : '')
      + btn(L, 'targets', 'saveTargets', { cls: 'p', disabled: !!m.ui?.busy })
    : `<p class="pd-muted">${esc(pdT(L, 'needConsent', { name: c.label }))}</p>`;
  return `<div class="pd-box" id="pd-box-targets" tabindex="-1"><h3>${esc(pdT(L, 'targetsTitle'))}</h3>${flash(m, 'targets')}${body}</div>`;
}

function dietsForm(m, c) {
  const L = m.L;
  if (!asked(c, 'restrictions') || !allowsCat(m.home.pro, 'restrictions')) return '';
  const ok = has(c, 'restrictions');
  const body = ok
    ? `<fieldset class="pd-checks"><legend class="pr-sr">${esc(pdT(L, 'dietsTitle'))}</legend>${DIETS.map(d => `<label><input type="checkbox" data-pd-diet="${d}"${(c.diets || []).includes(d) ? ' checked' : ''}> ${esc(pdT(L, `diet_${d}`))}</label>`).join('')}</fieldset>`
      + `<p class="d-small">${esc(pdT(L, 'dietsStrict'))}</p>${btn(L, 'diets', 'saveDiets', { disabled: !!m.ui?.busy })}`
    : `<p class="pd-muted">${esc(pdT(L, 'needConsent', { name: c.label }))}</p>`;
  return `<div class="pd-box" id="pd-box-diets" tabindex="-1"><h3>${esc(pdT(L, 'dietsTitle'))}</h3>${flash(m, 'diets')}${body}</div>`;
}

function trainingForm(m, c) {
  const L = m.L;
  if (!asked(c, 'training_days') || !allowsCat(m.home.pro, 'training_days')) return '';
  const ok = has(c, 'training_days');
  const names = weekdayNames(L, 'long');
  const body = ok
    ? `<fieldset class="pd-checks pd-days"><legend class="pr-sr">${esc(pdT(L, 'trainingTitle'))}</legend>${names.map((n, i) => `<label><input type="checkbox" data-pd-day="${i + 1}"${(c.training_days || []).includes(i + 1) ? ' checked' : ''}> ${esc(n)}</label>`).join('')}</fieldset>${btn(L, 'training', 'saveTraining', { disabled: !!m.ui?.busy })}`
    : `<p class="pd-muted">${esc(pdT(L, 'needConsent', { name: c.label }))}</p>`;
  return `<div class="pd-box" id="pd-box-training" tabindex="-1"><h3>${esc(pdT(L, 'trainingTitle'))}</h3>${flash(m, 'training')}${body}</div>`;
}

// V3-CAT2: limits and allergens for one client, set by the professional. The page compares
// and signals; it recommends nothing. m.goals is null when the catalogue has no kitchen.
function goalsForm(m, c) {
  const L = m.L;
  if (!m.goals || !allowsCat(m.home.pro, 'targets')) return '';
  const g = m.goals.goals, inp = (k, e) => `<input type="text" inputmode="decimal" maxlength="8" id="pd-goal-${e}-${k}" value="${g[k]?.[e] ?? ''}" aria-label="${esc(`${catT(L, `n_${k}`)} (${unitOf(k)}): ${catT(L, e === 'min' ? 'goalMin' : 'goalMax')}`)}" dir="ltr" data-pd-keep>`;
  const body = has(c, 'targets')
    ? `<p class="pd-note">${esc(catT(L, 'goalsNote'))}</p><table class="cat-table cat-goals"><thead><tr><th scope="col">${esc(catT(L, 'nutrient'))}</th><th scope="col">${esc(catT(L, 'goalMin'))}</th><th scope="col">${esc(catT(L, 'goalMax'))}</th></tr></thead><tbody>${GOAL_NUTRIENTS.map(k => `<tr><th scope="row">${esc(catT(L, `n_${k}`))} (${unitOf(k)})</th><td>${inp(k, 'min')}</td><td>${inp(k, 'max')}</td></tr>`).join('')}</tbody></table><button type="button" class="d-btn p" data-pd-act="goals"${m.ui?.busy ? ' disabled' : ''}>${esc(catT(L, 'saveGoals'))}</button>`
    : `<p class="pd-muted">${esc(pdT(L, 'needConsent', { name: c.label }))}</p>`;
  return `<div class="pd-box" id="pd-box-goals" tabindex="-1"><h3>${esc(catT(L, 'goalsTitle'))}</h3>${flash(m, 'goals')}${body}</div>`;
}
function avoidForm(m, c) {
  const L = m.L;
  if (!m.goals || !asked(c, 'restrictions') || !allowsCat(m.home.pro, 'restrictions')) return '';
  const body = has(c, 'restrictions')
    ? `<p class="pd-note">${esc(catT(L, 'avoidNote'))}</p><fieldset class="pd-checks"><legend class="pr-sr">${esc(catT(L, 'avoidTitle'))}</legend>${ALLERGENS.map(a => `<label><input type="checkbox" data-pd-avoid="${a}"${m.goals.avoid.includes(a) ? ' checked' : ''}> ${esc(catT(L, `a_${a}`))}</label>`).join('')}</fieldset><button type="button" class="d-btn o" data-pd-act="avoid"${m.ui?.busy ? ' disabled' : ''}>${esc(catT(L, 'avoidSave'))}</button>`
    : `<p class="pd-muted">${esc(pdT(L, 'needConsent', { name: c.label }))}</p>`;
  return `<div class="pd-box" id="pd-box-avoid" tabindex="-1"><h3>${esc(catT(L, 'avoidTitle'))}</h3>${flash(m, 'avoid')}${body}</div>`;
}

/** The day types the plan uses (only when the client shares training days). */
export const cardDayTypes = c => (has(c, 'training_days') ? dayTypesFrom(c.training_days) : null);

function mealRow(m, c, slot, dayTypes) {
  const L = m.L;
  const meal = c.meals?.[slot];
  const label = pdT(L, mealOf(slot));
  const busy = !!m.ui?.busy;
  let choices = '';
  if (m.ui?.swap === slot) {
    const opts = swapChoices(m.corpus || [], { targets: c.targets, diets: c.diets || [], dayTypes }, c.meals, slot, 5);
    choices = `<div class="pd-swap" role="group" aria-label="${esc(pdT(L, 'swapTitle'))}"><p>${esc(pdT(L, 'swapTitle'))}</p>`
      + (opts.length ? `<ul>${opts.map(r => { const x = mealFromRecipe(r, rr => recipeName(rr, L)); return `<li><button type="button" class="pd-pick" data-pd-act="pick" data-slot="${slot}" data-ref="${esc(x.ref)}"><span dir="auto">${esc(x.label)}</span><small>${esc(nutText(L, x.kcal, x.protein))}</small></button></li>`; }).join('')}</ul>` : `<p class="pd-muted">${esc(pdT(L, 'swapNone'))}</p>`)
      + btn(L, 'swap-cancel', 'cancel', { attrs: ` data-slot="${slot}"` }) + `</div>`;
  }
  const actions = meal
    ? btn(L, 'swap', 'swap', { attrs: ` data-slot="${slot}" aria-label="${esc(`${pdT(L, 'swap')}: ${label}`)}"`, disabled: busy || !m.corpus }) + btn(L, 'remove', 'remove', { attrs: ` data-slot="${slot}" aria-label="${esc(`${pdT(L, 'remove')}: ${label}`)}"`, disabled: busy })
    : btn(L, 'swap', 'add', { attrs: ` data-slot="${slot}" aria-label="${esc(`${pdT(L, 'add')}: ${label}`)}"`, disabled: busy || !m.corpus });
  const fromCat = catalogOn(m) ? `<a class="d-btn o" href="${esc(catalogHref(L, { client: c.id, week: c.week, slot }))}" aria-label="${esc(`${catT(L, meal?.items ? 'editMeal' : 'fromCatalog')}: ${label}`)}">${esc(catT(L, meal?.items ? 'editMeal' : 'fromCatalog'))}</a>` : '';
  return `<li class="pd-meal"><span class="pd-ml">${esc(label)}</span>`
    + (meal ? `<span class="pd-mn" dir="auto">${esc(meal.label)}</span><span class="pd-nut">${esc(nutText(L, meal.kcal, meal.protein))}</span>` : `<span class="pd-mn pd-muted">${esc(pdT(L, 'emptySlot'))}</span><span class="pd-nut"></span>`)
    + `<span class="pd-ma">${actions}${fromCat}</span>${choices}${mealPartsHtml(L, meal, m.cat)}</li>`;
}

/** V3-CAT1: a day with an unknown value has no exact total; say so instead of showing a smaller one. */
export const dayUnknownHtml = (L, tot) => (tot.unknown ? `<span class="pd-warn" data-incomplete>${esc(catT(L, 'dayUnknown', { n: tot.unknown }))}</span>` : '');

function planBox(m, c) {
  const L = m.L;
  const dayTypes = cardDayTypes(c);
  const st = planStatus(c);
  const days = weekDays(c.week);
  const thisWeek = weekOf(m.now || new Date());
  const statusLine = {
    none: pdT(L, 'statusNone'),
    draft: pdT(L, 'statusDraft', { name: c.label }),
    published: pdT(L, 'statusPublished', { name: c.label, when: relTime(c.published_at, L, (m.now || new Date()).getTime()) }),
    changed: pdT(L, 'statusChanged', { name: c.label, when: relTime(c.published_at, L, (m.now || new Date()).getTime()) }),
  }[st];
  const weekNav = `<div class="pd-weeks" role="group" aria-label="${esc(pdT(L, 'planTitle'))}">`
    + [[thisWeek, 'weekThis'], [addWeeks(thisWeek, 1), 'weekNext']].map(([w, k]) => `<button type="button" class="pd-wk${c.week === w ? ' on' : ''}" data-pd-act="week" data-week="${w}" aria-pressed="${c.week === w}">${esc(pdT(L, k))}<small>${esc(fmtDate(w, L, { day: 'numeric', month: 'short' }))}</small></button>`).join('') + `</div>`;
  const noTargets = !Number.isFinite(c.targets?.kcal);
  const free = !allowsCat(m.home.pro, 'targets');   // tier "general": a plan without targets
  const canGen = (free || (has(c, 'targets') && !noTargets)) && !!m.corpus;
  const genBtn = m.ui?.confirm === 'regen'
    ? `<div class="pd-confirm" role="alertdialog" aria-labelledby="pd-regen-q"><p id="pd-regen-q">${esc(pdT(L, 'regenerateAsk'))}</p>${btn(L, 'generate', 'regenerateYes', { cls: 'p', attrs: ' data-sure="1"' })}${btn(L, 'confirm-cancel', 'cancel')}</div>`
    : free ? `<button type="button" class="d-btn p" data-pd-act="generate"${!canGen || m.ui?.busy ? ' disabled' : ''}>${esc(occT(L, 'planFree'))}</button>`
    : btn(L, 'generate', 'generate', { cls: 'p', disabled: !canGen || !!m.ui?.busy });
  const dayHtml = [1, 2, 3, 4, 5, 6, 7].map(d => {
    const tot = dayTotals(c.meals, d);
    const type = dayTypes ? dayTypes[d - 1] : null;
    const tg = targetFor(c.targets, type || 'T');
    const dev = tot.count && !tot.unknown && tg ? deviation(tot.kcal, tg.kcal) : null;
    return `<li class="pd-day${type === 'T' ? ' tr' : ''}"><div class="pd-dh"><b>${esc(fmtDate(days[d - 1], L, { weekday: 'long', day: 'numeric', month: 'short' }))}</b>`
      + (type ? `<span class="pd-tag${type === 'R' ? ' rest' : ''}">${esc(pdT(L, type === 'T' ? 'dayTraining' : 'dayRest'))}</span>` : '')
      + `</div><ul class="pd-meals">${['l', 'c'].map(x => mealRow(m, c, `d${d}${x}`, dayTypes)).join('')}</ul>`
      + `<p class="pd-tot"><span>${esc(pdT(L, 'dayTotal'))}: ${esc(nutText(L, tot.count && !tot.unknown ? tot.kcal : NaN, tot.count && !tot.unknown ? tot.protein : NaN))}</span>${dayUnknownHtml(L, tot)}`
      + (tg ? `<span>${esc(pdT(L, 'target'))}: ${esc(ltr(`${tg.kcal} kcal · ${tg.protein} g`))}</span><span class="pd-dev${dev !== null && Math.abs(dev) > 10 ? ' off' : ''}">${esc(ltr(signedPct(dev)))}</span>` : '')
      + `</p></li>`;
  }).join('');
  const filled = Object.keys(c.meals || {}).length;
  const avg = filled ? (() => {
    let k = 0, p = 0, n = 0;
    for (let d = 1; d <= 7; d++) { const t = dayTotals(c.meals, d); if (t.count && !t.unknown) { k += t.kcal; p += t.protein; n++; } }
    return n ? { kcal: k / n, protein: p / n } : null;
  })() : null;
  const mdev = filled ? meanDeviation(c.meals, c.targets, dayTypes) : null;
  const gen = m.ui?.gen && m.ui.gen.id === c.id ? m.ui.gen : null;
  return `<div class="pd-box pd-plan" id="pd-box-plan" tabindex="-1"><h3>${esc(pdT(L, 'planTitle'))}</h3>${weekNav}`
    + `<p class="pd-status pd-st-${st}" role="status">${esc(statusLine)}</p>${flash(m, 'plan')}`
    + `<div class="pd-gen">${genBtn}${free ? `<p class="pd-muted">${esc(occT(L, 'planFreeNote'))}</p>` : !has(c, 'targets') ? `<p class="pd-muted">${esc(pdT(L, 'needConsent', { name: c.label }))}</p>` : noTargets ? `<p class="pd-muted">${esc(pdT(L, 'needTargets'))}</p>` : ''}</div>`
    + (gen && gen.empty ? `<p class="pd-warn" role="status">${esc(pdT(L, 'shortage', { n: gen.pool, m: gen.empty }))}</p>` : '')
    + (avg ? `<p class="pd-avg"><span>${esc(pdT(L, 'avgPlan'))}: ${esc(nutText(L, avg.kcal, avg.protein))}</span>${mdev !== null ? `<span>${esc(pdT(L, 'avgDev'))}: ${esc(ltr(signedPct(mdev)))}</span>` : ''}</p>` : '')
    + `<ol class="pd-days-list">${dayHtml}</ol>`
    + (m.goals ? nutritionHtml(L, c.meals, m.cat, { goals: m.goals.goals, dayNames: days.map(d => fmtDate(d, L, { weekday: 'short', day: 'numeric' })), id: 'pd-nut' }) : '')
    + `${planNoteHtml(L, c.meals, pdT(L, 'estimateNote'))}`
    + `<div class="pd-pub">${btn(L, 'publish', 'publish', { cls: 'p', vars: { name: c.label }, disabled: !filled || st === 'published' || !!m.ui?.busy })}${filled ? `<a class="d-btn o" href="${esc(planDocHref(L, { id: c.id, week: c.week, pro: true }))}">📄 ${esc(docT(L, 'openPro'))}</a>` : ''}<p class="d-small">${esc(pdT(L, 'noPublishNote', { name: c.label }))}</p></div></div>`;
}

function adherenceBox(m, c) {
  const L = m.L;
  if (!asked(c, 'adherence')) return '';
  if (!has(c, 'adherence')) return `<div class="pd-box"><h3>${esc(pdT(L, 'adhTitle'))}</h3><p class="pd-muted">${esc(pdT(L, 'needConsent', { name: c.label }))}</p></div>`;
  const ws = c.weeks || [];
  const thisWeek = weekOf(m.now || new Date());
  const bars = ws.map(w => {
    const pct = adherencePct(w);
    const running = w.week >= thisWeek;
    return `<li><span>${esc(fmtDate(w.week, L, { day: 'numeric', month: 'short' }))}${running ? ` · ${esc(pdT(L, 'adhRunning'))}` : ''}</span>`
      + (pct === null ? `<b class="pd-muted">${esc(pdT(L, 'adhNoPlan'))}</b>` : `<b>${pct}%</b><span class="d-meter" aria-hidden="true"><i style="width:${Math.min(100, pct)}%"></i></span><small>${w.cooked} / ${w.planned}</small>`)
      + `</li>`;
  }).join('');
  return `<div class="pd-box"><h3>${esc(pdT(L, 'adhTitle'))}</h3><p class="d-small">${esc(pdT(L, 'adhSub'))}</p><ul class="pd-adh">${bars}</ul></div>`;
}

function feedbackBox(m, c) {
  const L = m.L;
  if (!asked(c, 'feedback')) return '';
  if (!has(c, 'feedback')) return `<div class="pd-box"><h3>${esc(pdT(L, 'fbTitle'))}</h3><p class="pd-muted">${esc(pdT(L, 'needConsent', { name: c.label }))}</p></div>`;
  const fb = c.feedback || [];
  const now = (m.now || new Date()).getTime();
  const items = fb.map(f => `<li><div class="pd-fbh"><b dir="auto">${esc(f.label || '')}</b><small>${esc(fmtDate(weekDays(f.week)[dayOf(f.slot) - 1], L, { weekday: 'short', day: 'numeric', month: 'short' }))} · ${esc(pdT(L, mealOf(f.slot)))} · ${esc(relTime(f.marked_at, L, now))}</small></div>`
    + `<p>${esc(pdT(L, f.status === 'cooked' ? 'fbCooked' : 'fbSkipped'))}${f.stars ? ` · <span class="d-stars" aria-label="${esc(pdT(L, 'fbStars', { n: f.stars }))}">${'★'.repeat(f.stars)}${'☆'.repeat(5 - f.stars)}</span>` : ''}${f.recommend === true ? ` · ${esc(pdT(L, 'fbRecYes'))}` : f.recommend === false ? ` · ${esc(pdT(L, 'fbRecNo'))}` : ''}</p>`
    + (f.note ? `<blockquote dir="auto">${esc(f.note)}</blockquote>` : '') + `</li>`).join('');
  return `<div class="pd-box"><h3>${esc(pdT(L, 'fbTitle'))}</h3>${fb.length ? `<ul class="pd-fb">${items}</ul>` : `<p class="pd-muted">${esc(pdT(L, 'fbNone'))}</p>`}</div>`;
}

function manageBox(m, c) {
  const L = m.L;
  const confirm = m.ui?.confirm === 'end'
    ? `<div class="pd-confirm" role="alertdialog" aria-labelledby="pd-end-q"><p id="pd-end-q">${esc(pdT(L, 'endConfirm', { name: c.label }))}</p>${btn(L, 'end', 'endYes', { cls: 'p danger', attrs: ' data-sure="1"' })}${btn(L, 'confirm-cancel', 'cancel')}</div>`
    : btn(L, 'end', 'endAsk', { cls: 'o danger' });
  return `<div class="pd-box" id="pd-box-manage" tabindex="-1">${flash(m, 'manage')}<label class="pd-f wide"><span>${esc(pdT(L, 'renameLabel'))}</span><input type="text" id="pd-rename" maxlength="60" value="${esc(c.label)}" data-pd-keep dir="auto"></label><p class="d-small">${esc(occT(L, 'healthHint'))}</p>`
    + `${btn(L, 'rename', 'rename', { disabled: !!m.ui?.busy })}<div class="pd-end">${confirm}</div></div>`;
}

/** The five steps of working with one client: what is done and what comes next (pure). */
export function clientSteps(c, pro) {
  const free = !allowsCat(pro, 'targets'), filled = Object.keys(c.meals || {}).length, st = planStatus(c);
  const done = [true, free || !has(c, 'targets') || Number.isFinite(c.targets?.kcal), filled > 0, st === 'published', false];
  return { done, now: done.indexOf(false) };
}
const guideList = (L, s = null) => `<ol class="pd-guide">${[1, 2, 3, 4, 5].map((n, i) => {
  const state = !s ? '' : s.done[i] ? 'done' : i === s.now ? 'now' : '';
  return `<li${state ? ` class="${state}"` : ''}${state === 'now' ? ' aria-current="step"' : ''}><b>${esc(docT(L, `g${n}`))}</b>${state ? ` <span class="pd-tag">${esc(docT(L, state === 'done' ? 'stDone' : 'stNow'))}</span>` : ''}<p>${esc(docT(L, `g${n}d`))}</p></li>`;
}).join('')}</ol>`;
/** The short guide on the professional's page: open until the first client, then one click away. */
const guideBox = m => `<details class="d-sec pd-sec pd-guidebox"${(m.home.clients || []).length ? '' : ' open'}><summary>${esc(docT(m.L, 'guide'))}</summary><div class="pd-in">${guideList(m.L)}</div></details>`;

function cardHtml(m) {
  const c = m.card;
  if (!c) return '';
  const L = m.L;
  return `<section class="d-sec pd-card" id="pd-card" tabindex="-1" aria-labelledby="pd-card-h"><div class="d-sh"><span class="ic" aria-hidden="true">📋</span><h2 id="pd-card-h" dir="auto">${esc(c.label)}</h2>`
    + `${btn(L, 'close', 'closeCard', { attrs: ` data-id="${esc(c.id)}"` })}</div>${guideList(L, clientSteps(c, m.home.pro))}<div class="pd-card-grid"><div class="pd-card-main">${planBox(m, c)}</div>`
    + `<div class="pd-card-side">${sharedPanel(m, c)}${targetsForm(m, c)}${goalsForm(m, c)}${dietsForm(m, c)}${avoidForm(m, c)}${trainingForm(m, c)}${adherenceBox(m, c)}${feedbackBox(m, c)}${manageBox(m, c)}</div></div></section>`;
}

// ── invitations and the profile ─────────────────────────────────────────────
function inviteBox(m) {
  const L = m.L;
  const pro = m.home.pro;
  const trainer = trainerView(pro);
  const def = requestDefault(pro);
  const open = CATEGORIES.filter(x => allowsCat(pro, x));
  const ask = m.ui?.ask || def;
  const done = m.ui?.invited;
  let body;
  if (done) {
    const subject = pdT(L, 'mailSubject', { pro: pro.full_name });
    const mail = `mailto:${encodeURIComponent(done.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`${pdT(L, 'mailBody')}\n\n${done.link}`)}`;
    body = `<p role="status">${esc(pdT(L, 'inviteReady', { name: done.label }))}</p><input type="text" class="pd-link" id="pd-link" readonly value="${esc(done.link)}" aria-label="${esc(pdT(L, 'copy'))}" dir="ltr">`
      + `<div class="pd-acts">${btn(L, 'copy', 'copy', { cls: 'p' })}<a class="d-btn o" href="${esc(mail)}">${esc(pdT(L, 'mailIt'))}</a>${btn(L, 'invite-again', 'inviteAnother')}</div>`;
  } else {
    body = `<p class="d-small">${esc(pdT(L, 'inviteLead'))}</p>`
      + `<label class="pd-f wide"><span>${esc(pdT(L, 'emailLabel'))}</span><input type="email" id="pd-invite-email" autocomplete="off" maxlength="254" dir="ltr" data-pd-keep></label>`
      + `<label class="pd-f wide"><span>${esc(pdT(L, 'labelLabel'))}</span><input type="text" id="pd-invite-label" maxlength="60" dir="auto" data-pd-keep></label><p class="d-small">${esc(occT(L, 'healthHint'))}</p>`
      + `<fieldset class="pd-checks"><legend>${esc(pdT(L, 'askLabel'))}</legend>${open.map(cat => `<label><input type="checkbox" data-pd-ask="${cat}"${ask.includes(cat) ? ' checked' : ''}> ${esc(pdT(L, `cat_${cat}`))}</label>`).join('')}</fieldset>`
      + (open.includes('targets') ? '' : `<p class="d-small">${esc(occT(L, 'generalNote'))}</p>`)
      + btn(L, 'invite', 'inviteSend', { cls: 'p', disabled: !!m.ui?.busy });
  }
  const invites = m.home.invites || [];
  const pending = invites.length
    ? `<ul class="pd-pending">${invites.map(i => `<li><div><b dir="auto">${esc(i.label)}</b><small dir="ltr">${esc(i.email)}</small><small>${i.expired ? `<span class="pd-tag rest">${esc(pdT(L, 'expiredTag'))}</span>` : esc(pdT(L, 'expiresOn', { date: fmtDate(i.expires_at, L) }))}</small></div>`
      + `<span>${btn(L, 'resend', 'resend', { attrs: ` data-id="${esc(i.id)}"` })}${btn(L, 'revoke', 'cancelInvite', { attrs: ` data-id="${esc(i.id)}"` })}</span></li>`).join('')}</ul>`
    : `<p class="pd-muted">${esc(pdT(L, 'pendingNone'))}</p>`;
  return `<section class="d-sec pd-sec" id="pd-invite" tabindex="-1" aria-labelledby="pd-invite-h"><div class="d-sh"><span class="ic" aria-hidden="true">✉️</span><h2 id="pd-invite-h">${esc(pdT(L, trainer ? 'inviteAthlete' : 'inviteClient'))}</h2></div>`
    + `<div class="pd-in">${flash(m, 'invite')}${body}<h3>${esc(pdT(L, 'pendingTitle'))}</h3>${pending}</div></section>`;
}

/** The professional as their clients see them (Q8: exactly what was checked, and when). */
export function proCardHtml(L, p, { reverifyBy = null, own = false } = {}) {
  const occs = (shownOccs(p) || []).length > 0;   // V3-P2: each verified occupation and what they allow together
  const rows = [['pfName', p.full_name], ['pfProfession', occs || (Array.isArray(p.occupations) && p.still_verified === false) ? '' : professionLabel(L, p.profession)], ['pfPractice', p.practice_name && p.city ? `${p.practice_name}, ${p.city}` : p.practice_name || p.city], ['pfOrg', p.organization], ['pfReg', p.registration_no]]
    .filter(([, v]) => v).map(([k, v]) => `<div><dt>${esc(pdT(L, k))}</dt><dd dir="auto">${esc(v)}</dd></div>`).join('');
  const ver = p.still_verified && p.verified_at
    ? `<p class="pd-ver">✓ ${esc(pdT(L, 'verifiedLine', { date: fmtDate(p.verified_at, L), n: p.documents ?? 0 }))}${own && reverifyBy ? ` ${esc(pdT(L, 'reverifyLine', { date: fmtDate(reverifyBy, L) }))}` : ''}</p>`
    : `<p class="pd-warn">${esc(pdT(L, own ? 'notVerifiedNow' : 'stillNot'))}</p>`;
  return `<dl class="pd-dl">${rows}</dl>${ver}` + (occs ? verifiedOccsHtml(L, p) : '')
    + (occs && Array.isArray(p.allows) ? allowsHtml(L, p.allows, { title: own ? 'canTitle' : 'cardCan', note: own }) : '');
}

function profileBox(m) {
  const L = m.L;
  const p = m.home.pro;
  return `<section class="d-sec pd-sec" aria-labelledby="pd-prof-h"><div class="d-sh"><span class="ic" aria-hidden="true">🪪</span><h2 id="pd-prof-h">${esc(pdT(L, 'profileTitle'))}</h2></div><div class="pd-in">`
    + proCardHtml(L, p, { reverifyBy: p.reverify_by, own: true })
    + `<p class="d-small">${esc(pdT(L, 'profileNote'))}</p><p class="d-small">${esc(pdT(L, 'pilotNote'))}</p>`
    + (trainerView(p) ? `<p class="pd-note">${esc(pdT(L, 'trainerLimit'))}</p>` : '')
    + (m.account?.features?.occupations ? `<a class="d-btn o" href="/${L}/?acct=occupations#access-card">${esc(occT(L, 'manage'))}</a>` : '') + `</div></section>`;
}

/** V3-P2: what changed about the occupations (suspended, refused, expiring…), at the top of the page. */
function occNotice(m) {
  const lines = noticeLines(m.L, m.account?.occSummary);
  return lines.length ? `<section class="pd-alert pd-occ-alert"><ul>${lines.map(l => `<li><span>${esc(l)}</span></li>`).join('')}</ul><a class="d-btn o" href="/${m.L}/?acct=occupations#access-card">${esc(occT(m.L, 'manage'))}</a></section>` : '';
}

/** D-PRO-9: the professional's Pro access ended. What happens to the
 *  collaborations, from GET ?view=lapse (counts and dates only, no client data). */
export function lapseScreen(m) {
  const L = m.L, lp = m.lapse;
  const lines = [occT(L, 'lapseProLead')];
  if (lp.suspended > 0 && lp.closes_at) lines.push(occT(L, 'lapseProSusp', { n: lp.suspended, date: fmtDate(lp.closes_at, L) }));
  if (lp.closed > 0) lines.push(occT(L, 'lapseProClosed', { n: lp.closed }));
  return `<main id="pd-main" class="d-msg" tabindex="-1"><h1>${esc(pdT(L, 'titlePro'))}</h1>`
    + lines.map((t, i) => `<p${i ? '' : ' role="status"'}>${esc(t)}</p>`).join('')
    + `<a class="d-btn p" href="/${L}/?acct=edit#access-card">${esc(pdT(L, 'openAccount'))}</a></main>`;
}

/** The whole page for a model (pure; tested). */
export function renderPro(m) {
  const L = m.L;
  const s = m.state;
  const h = header(m, 'dashboard');
  if (s === 'loading') return h + messageScreen(m, 'titlePro', 'loading');
  if (s === 'notEnabled') return h + messageScreen(m, 'titlePro', 'notEnabled', `<a class="d-btn p" href="/${L}/">${esc(pdT(L, 'backPlanner'))}</a>`);
  if (s === 'error') return h + messageScreen(m, 'titlePro', m.offline ? 'offlineLoad' : 'loadError', btn(L, 'retry', 'retry', { cls: 'p' }));
  if (s === 'signedOut') return h + `<main id="pd-main" class="d-msg" tabindex="-1"><h1>${esc(pdT(L, 'signInPro'))}</h1><p>${esc(pdT(L, 'signInText'))}</p><div class="pd-signin">${boxSectionHtml(L)}</div></main>`;
  if (s === 'notPro') return h + messageScreen(m, 'titlePro', 'notPro', `<a class="d-btn p" href="/cont/specialist/?lang=${L}">${esc(pdT(L, 'titleClient'))}</a>`);
  if (s === 'pro_not_verified' && m.account?.features?.occupations) return h + messageScreen(m, 'titlePro', s, `${occNotice(m).replace(/<a [\s\S]*<\/a>/, '')}<a class="d-btn p" href="/${L}/?acct=occupations#access-card">${esc(occT(L, 'manage'))}</a>`);
  if (s === 'pro_inactive' && m.lapse) return h + lapseScreen(m);
  if (s === 'pro_not_verified' || s === 'pro_inactive') return h + messageScreen(m, 'titlePro', s, `<a class="d-btn p" href="/${L}/?acct=edit#access-card">${esc(pdT(L, 'openAccount'))}</a>`);
  const st = homeStats(m.home, m.now || new Date());
  return h + `<main id="pd-main" tabindex="-1">` + hero(m, st) + flash(m) + `<div class="d-wrap pd-wrap">` + occNotice(m) + (m.home.closed > 0 ? `<p class="pd-note" role="status">${esc(occT(L, 'lapseProClosed', { n: m.home.closed }))}</p>` : '') + tiles(m, st) + guideBox(m) + followUps(m, st)
    + clientsTable(m) + cardHtml(m)
    + `<div class="d-cols pd-cols"><div class="d-col">${inviteBox(m)}</div><div class="d-col">${profileBox(m)}</div></div>`
    + `</div></main>`;
}

// ── wiring (browser only) ───────────────────────────────────────────────────
/** Session + fetch with one refresh on 401 (same as the household page). */
export function makeCaller(win) {
  const storage = (() => { try { return win.localStorage; } catch (_) { return null; } })();
  const readSession = () => { try { const s = JSON.parse(storage?.getItem(ACCT_SESSION_KEY) || 'null'); return s && s.access_token && s.refresh_token ? s : null; } catch (_) { return null; } };
  const writeSession = s => { try { if (s) storage.setItem(ACCT_SESSION_KEY, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? null })); else storage.removeItem(ACCT_SESSION_KEY); } catch (_) { /* private mode */ } };
  async function call(url, { method = 'GET', body, auth = true } = {}) {
    const send = async () => {
      const h = {};
      if (body !== undefined) h['Content-Type'] = 'application/json';
      const s = auth ? readSession() : null;
      if (s) h.Authorization = `Bearer ${s.access_token}`;
      if (auth && !s) return { status: 401, body: {} };
      try {
        const r = await win.fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
        let data = null; try { data = await r.json(); } catch (_) { data = null; }
        return { status: r.status, body: data || {} };
      } catch (_) { return { status: 0, body: {} }; }
    };
    let r = await send();
    if (r.status === 401 && auth && readSession()) {
      const s = readSession();
      const f = await call(VERIFY_ENDPOINT, { method: 'POST', body: { step: 'refresh', refresh_token: s.refresh_token }, auth: false });
      if (f.status === 200 && f.body.session) { writeSession(f.body.session); r = await send(); }
      else if (f.status === 400 || f.status === 401) writeSession(null);
    }
    return r;
  }
  return { call, storage };
}

/** Redraw a root without losing focus, typed text or selection. */
export function makeDraw({ root, doc, render, keepAttr, actAttr, after }) {
  return (model, focus = null) => {
    const kept = {};
    root.querySelectorAll(`[${keepAttr}]`).forEach(el => { if (el.id) kept[el.id] = el.type === 'checkbox' ? el.checked : el.value; });
    const checks = {};
    root.querySelectorAll('input[type=checkbox]').forEach(el => { const k = [...el.attributes].filter(a => a.name.startsWith('data-pd-') || a.name.startsWith('data-pc-')).map(a => `[${a.name}="${a.value}"]`).join(''); if (k) checks[k] = el.checked; });
    const active = doc.activeElement && root.contains(doc.activeElement) ? doc.activeElement : null;
    let activeKey = null;
    if (active) {
      activeKey = active.id ? `#${CSS.escape(active.id)}` : pmFocusKey(active);
      if (!activeKey && active.hasAttribute(actAttr)) {
        activeKey = `[${actAttr}="${active.getAttribute(actAttr)}"]` + ['data-id', 'data-slot', 'data-ref', 'data-week', 'data-cat', 'data-tab', 'data-version', 'data-copy'].filter(a => active.hasAttribute(a)).map(a => `[${a}="${CSS.escape(active.getAttribute(a))}"]`).join('');
      }
    }
    root.innerHTML = render(model);
    for (const [id, val] of Object.entries(kept)) { const el = doc.getElementById(id); if (el && el.hasAttribute(keepAttr)) { if (el.type === 'checkbox') el.checked = val; else el.value = val; } }
    if (!model.ui?.resetChecks) for (const [k, v] of Object.entries(checks)) { const el = root.querySelector(`input${k}`); if (el) el.checked = v; }
    if (focus) (root.querySelector(focus) || doc.getElementById(focus.replace(/^#/, '')))?.focus?.({ preventScroll: false });
    else if (activeKey) root.querySelector(activeKey)?.focus?.({ preventScroll: true });
    if (after) after(model);
  };
}

export function mountPro({ win = window, doc = document } = {}) {
  const root = doc.getElementById('pd-root');
  if (!root) return null;
  wireProfileMenu({ doc });
  const { call } = makeCaller(win);
  const qLang = new URLSearchParams(win.location.search).get('lang');
  let L = acctLang(qLang || doc.documentElement.lang || 'en');
  let model = { L, state: 'loading', ui: {} };
  let corpus = null;
  let account = null;

  const setDoc = () => {
    doc.documentElement.lang = L;
    doc.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr';
    doc.title = `${pdT(L, 'titlePro')} · Meal-Planner`;
  };
  const draw0 = makeDraw({ root, doc, render: renderPro, keepAttr: 'data-pd-keep', actAttr: 'data-pd-act', after: mm => {
    if (mm.state === 'signedOut') mountAccount({ lang: L, doc, win, hooks: { onSignedIn: () => load() } });
  } });
  const draw = (focus = null) => { setDoc(); draw0(model, focus); if (model.ui?.resetChecks) model.ui = { ...model.ui, resetChecks: false }; };
  const setModel = next => { model = { ...model, ...next, L, account, corpus, now: new Date(), offline: win.navigator.onLine === false }; };
  const thisWeek = () => weekOf(new Date());

  async function loadCorpus() {
    if (corpus) return;
    try { const pack = await import(`./recipe-packs/${L}.js`); corpus = Array.isArray(pack.recipes) ? pack.recipes.slice() : []; } catch (_) { corpus = null; }
  }

  async function load(focus = '#pd-main') {
    setModel({ state: 'loading', ui: {} }); draw();
    const r = await call(`${PRO_ENDPOINT}?view=home&week=${thisWeek()}`);
    if (r.status !== 404 && r.status !== 0) {
      const a = await call(ACCOUNT_ENDPOINT);
      account = a.status === 200 ? a.body : null;
      if (!qLang && account?.profile?.lang) L = acctLang(account.profile.lang);
    }
    const state = proPageState({ status: r.status, error: r.body?.error, home: r.body });
    let lapse = null;
    if (state === 'pro_inactive') { const lp = await call(`${PRO_ENDPOINT}?view=lapse`); lapse = lp.status === 200 ? lp.body : null; }
    setModel({ state, lapse, home: state === 'ok' ? r.body : null, card: null, ui: {} });
    draw(focus);
    if (state === 'ok') openFromHash();
    if (state === 'ok') loadCorpus().then(() => { setModel({}); draw(); });
  }
  /** Back from the catalogue (#client=…&week=…): that client's card, once. */
  function openFromHash() {
    const h = new URLSearchParams(win.location.hash.slice(1)), id = h.get('client'), week = h.get('week');
    if (!id || !(model.home?.clients || []).some(c => c.id === id)) return;
    try { win.history.replaceState(null, '', win.location.pathname + win.location.search); } catch (_) { /* old browser */ }
    openCard(id, isMondayIso(week) ? week : thisWeek(), '#pd-box-plan');
  }
  async function reloadHome() {
    const r = await call(`${PRO_ENDPOINT}?view=home&week=${thisWeek()}`);
    if (r.status === 200) setModel({ home: r.body });
    else if (r.status === 401 || r.status === 403) { await load(); return false; }
    return true;
  }
  async function openCard(id, week = thisWeek(), focus = '#pd-card') {
    const [r, cat, goals] = await Promise.all([call(`${PRO_ENDPOINT}?view=client&id=${encodeURIComponent(id)}&week=${week}`),
      catalogOn({ account }) ? call(`${CATALOG_ENDPOINT}?view=plan&id=${encodeURIComponent(id)}&week=${week}`) : null,
      catalogOn({ account }) ? call(`${CATALOG_ENDPOINT}?view=goals&id=${encodeURIComponent(id)}`) : null]);
    if (r.status === 200) { setModel({ card: r.body, cat: cat?.status === 200 ? cat.body : null, goals: goals?.status === 200 ? goals.body : null }); draw(focus); return; }
    if (r.status === 401 || r.status === 403) { await load(); return; }
    setModel({ card: null, ui: { ...model.ui, msg: { kind: 'err', key: errKey(r) } } }); draw();
  }

  const errKey = r => (r.body?.error === 'category_not_allowed' ? 'e_category_not_allowed' : r.status === 0 ? 'offlineAct' : r.status === 429 ? 'rate_limited' : isCatKey(r.body?.error) ? r.body.error : r.body?.error && pdT(L, r.body.error) !== r.body.error ? r.body.error : 'genericError');
  async function act(body, { url = PRO_ENDPOINT, at = null, okKey = null, okVars, after, focus = null, refreshCard = true } = {}) {
    if (model.ui.busy) return null;
    setModel({ ui: { ...model.ui, busy: true, msg: null } }); draw();
    const r = await call(url, { method: 'POST', body });
    const ui = { ...model.ui, busy: false, confirm: null, swap: null };
    if (r.status === 200) {
      ui.msg = okKey ? { kind: 'ok', key: okKey, vars: okVars, at } : null;
      if (after) after(r.body, ui);
      setModel({ ui });
      if (!(await reloadHome())) return r;
      if (refreshCard && model.card) { await openCard(model.card.id, model.card.week, focus); return r; }
    } else {
      ui.msg = { kind: 'err', key: errKey(r), at };
      setModel({ ui });
      if (r.status === 401) { await load(); return r; }
      if (r.status === 404 && model.card) { setModel({ card: null }); await reloadHome(); }
    }
    draw(focus);
    return r;
  }
  const intOrNull = id => { const v = root.querySelector(`#${id}`)?.value?.trim(); return v === '' || v === undefined ? null : Number(v); };
  const savePlan = (meals, okKey = 'saved') => {
    const c = model.card;
    const dt = cardDayTypes(c);
    return act({ action: 'save_plan', id: c.id, week: c.week, meals, day_types: dt }, { at: 'plan', okKey, focus: '#pd-box-plan' });
  };

  root.addEventListener('click', async e => {
    const el = e.target.closest?.('[data-pd-act]');
    if (!el || el.disabled) return;
    const a = el.getAttribute('data-pd-act');
    const id = el.getAttribute('data-id');
    const c = model.card;
    if (a === 'goto') { e.preventDefault(); const t = doc.getElementById(el.getAttribute('data-to')); t?.scrollIntoView?.({ behavior: 'smooth', block: 'start' }); t?.focus?.({ preventScroll: true }); return; }
    if (a === 'retry') { load(); return; }
    if (a === 'open') { await openCard(id); return; }
    if (a === 'close') { setModel({ card: null, ui: {} }); draw('#pd-clients'); return; }
    if (a === 'week') { await openCard(c.id, el.getAttribute('data-week'), '#pd-box-plan'); return; }
    if (a === 'confirm-cancel') { setModel({ ui: { ...model.ui, confirm: null } }); draw(); return; }
    if (a === 'swap-cancel') { setModel({ ui: { ...model.ui, swap: null } }); draw(`[data-pd-act="swap"][data-slot="${el.getAttribute('data-slot')}"]`); return; }
    if (a === 'swap') { setModel({ ui: { ...model.ui, swap: el.getAttribute('data-slot') } }); draw(`.pd-swap .pd-pick, .pd-swap [data-pd-act="swap-cancel"]`); return; }
    if (a === 'pick') {
      const r = (corpus || []).find(x => String(x.id) === el.getAttribute('data-ref'));
      if (!r) return;
      await savePlan({ ...c.meals, [el.getAttribute('data-slot')]: mealFromRecipe(r, rr => recipeName(rr, L)) });
      return;
    }
    if (a === 'remove') { const meals = { ...c.meals }; delete meals[el.getAttribute('data-slot')]; await savePlan(meals); return; }
    if (a === 'generate') {
      if (Object.keys(c.meals || {}).length && !el.hasAttribute('data-sure')) { setModel({ ui: { ...model.ui, confirm: 'regen' } }); draw('[data-pd-act="generate"][data-sure]'); return; }
      const g = generatePlan(corpus || [], { targets: c.targets, diets: c.diets || [], dayTypes: cardDayTypes(c), free: !allowsCat(model.home.pro, 'targets'), week: c.week }, rr => recipeName(rr, L));
      if (g.noTargets) { setModel({ ui: { ...model.ui, msg: { kind: 'err', key: 'needTargets', at: 'plan' } } }); draw(); return; }
      setModel({ ui: { ...model.ui, gen: { id: c.id, pool: g.pool, empty: g.empty } } });
      await savePlan(g.meals);
      return;
    }
    if (a === 'publish') { await act({ action: 'publish', id: c.id, week: c.week }, { at: 'plan', okKey: 'published', focus: '#pd-box-plan' }); return; }
    if (a === 'targets') {
      const body = { action: 'targets', id: c.id, kcal: intOrNull('pd-kcal'), protein: intOrNull('pd-prot') };
      if (trainerView(model.home.pro)) { body.rest_kcal = intOrNull('pd-rkcal'); body.rest_protein = intOrNull('pd-rprot'); }
      if (body.kcal === null || body.protein === null) { setModel({ ui: { ...model.ui, msg: { kind: 'err', key: 'missing_field', at: 'targets' } } }); draw('#pd-kcal'); return; }
      await act(body, { at: 'targets', okKey: 'saved', focus: '#pd-box-targets' });
      return;
    }
    if (a === 'diets') { await act({ action: 'diets', id: c.id, diets: [...root.querySelectorAll('[data-pd-diet]:checked')].map(x => x.getAttribute('data-pd-diet')) }, { at: 'diets', okKey: 'saved', focus: '#pd-box-diets' }); return; }
    if (a === 'goals' || a === 'avoid') {
      const read = id => { const t = (root.querySelector(`#${id}`)?.value || '').trim().replace(',', '.'); return t === '' ? null : /^\d{1,5}(\.\d{1,2})?$/.test(t) ? Number(t) : NaN; };
      let { goals, avoid } = model.goals;
      if (a === 'goals') {
        goals = Object.fromEntries(GOAL_NUTRIENTS.map(k => [k, { min: read(`pd-goal-min-${k}`), max: read(`pd-goal-max-${k}`) }]).filter(([, g]) => g.min !== null || g.max !== null));
        if (Object.values(goals).some(g => Number.isNaN(g.min) || Number.isNaN(g.max))) { setModel({ ui: { ...model.ui, msg: { kind: 'err', key: 'goals_range', at: 'goals' } } }); draw('#pd-box-goals'); return; }
      } else avoid = [...root.querySelectorAll('[data-pd-avoid]:checked')].map(x => x.getAttribute('data-pd-avoid'));
      await act({ action: 'goals_set', id: c.id, goals, avoid }, { url: CATALOG_ENDPOINT, at: a, okKey: 'saved', focus: `#pd-box-${a}` });
      return;
    }
    if (a === 'training') { await act({ action: 'training', id: c.id, days: [...root.querySelectorAll('[data-pd-day]:checked')].map(x => Number(x.getAttribute('data-pd-day'))) }, { at: 'training', okKey: 'saved', focus: '#pd-box-training' }); return; }
    if (a === 'rename') { await act({ action: 'rename', id: c.id, label: root.querySelector('#pd-rename')?.value?.trim() || '' }, { at: 'manage', okKey: 'saved', focus: '#pd-box-manage' }); return; }
    if (a === 'end') {
      if (!el.hasAttribute('data-sure')) { setModel({ ui: { ...model.ui, confirm: 'end' } }); draw('[data-pd-act="end"][data-sure]'); return; }
      await act({ action: 'end', id: c.id }, { okKey: 'ended', refreshCard: false, after: () => setModel({ card: null }), focus: '#pd-clients' });
      return;
    }
    if (a === 'invite' || a === 'resend') {
      let email, label, requested;
      if (a === 'resend') {
        const i = (model.home.invites || []).find(x => x.id === id);
        if (!i) return;
        ({ email, label, requested } = i);
        requested = requested.filter(x => allowsCat(model.home.pro, x));   // the tier may have changed since
        if (!requested.length) requested = requestDefault(model.home.pro);
      } else {
        email = root.querySelector('#pd-invite-email')?.value?.trim() || '';
        label = root.querySelector('#pd-invite-label')?.value?.trim() || '';
        requested = [...root.querySelectorAll('[data-pd-ask]:checked')].map(x => x.getAttribute('data-pd-ask'));
        if (!email || !label || !requested.length) { setModel({ ui: { ...model.ui, msg: { kind: 'err', key: 'missing_field', at: 'invite' } } }); draw(!email ? '#pd-invite-email' : !label ? '#pd-invite-label' : null); return; }
      }
      await act({ action: 'invite', email, label, requested }, { at: 'invite', refreshCard: false, focus: '#pd-link',
        after: (res, ui) => { ui.invited = { email, label, link: proInviteLink(win.location.origin, res.token, L) }; } });
      return;
    }
    if (a === 'invite-again') { setModel({ ui: { ...model.ui, invited: null, msg: null, resetChecks: true } }); draw('#pd-invite-email'); return; }
    if (a === 'revoke') { await act({ action: 'revoke', id }, { at: 'invite', okKey: 'inviteCancelled', refreshCard: false }); return; }
    if (a === 'copy') {
      const input = root.querySelector('#pd-link');
      let ok = false;
      try { if (win.navigator.clipboard?.writeText) { await win.navigator.clipboard.writeText(input.value); ok = true; } } catch (_) { ok = false; }
      setModel({ ui: { ...model.ui, msg: { kind: ok ? 'ok' : 'err', key: ok ? 'copied' : 'copyManual', at: 'invite' } } });
      draw('#pd-link');
      if (!ok) root.querySelector('#pd-link')?.select?.();
    }
  });
  root.addEventListener('change', e => {
    if (e.target.matches?.('[data-pd-lang]')) {
      L = acctLang(e.target.value);
      const u = new URL(win.location.href); u.searchParams.set('lang', L); try { win.history.replaceState(null, '', u.pathname + u.search); } catch (_) { /* ignore */ }
      corpus = null;
      setModel({}); draw('[data-pd-lang]');
      loadCorpus().then(() => { setModel({}); draw(); });
    }
  });
  win.addEventListener('online', () => { if (model.state === 'error') load(); });
  load();
  return { reload: load };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('pd-root')) mountPro();
