// public/js/account.js — V3 account box + questionnaires (plan phase C/D,
// spec V3 §10, owner-approved prototype docs/mockups/v3/prototip-inscriere.html).
//
// Loaded ONLY when the homepage #access-card carries data-acct-root, which the
// build writes only when MP_FEATURES contains `accounts` (scripts/generate-content.mjs).
// With the switch off this file is never requested and the homepage is the
// production one, byte for byte.
//
// Flow: email → 6-digit code (POST /api/verify-access, purpose 'account') →
// session (kept in localStorage, like REC-001) → GET /api/account → the box
// shows who you are; the questionnaire / status screens open in a <dialog>
// over the page, so the homepage layout never changes.
// The server decides everything (access, screen, validation); the client only
// mirrors the checks to give early messages. The session token never leaves
// this module (not on window, never logged).
import { ACCT_LANGS, acctLang, acctT } from './account-strings.js';
import { occT, occHas } from './pro-occupations-strings.js';
import { OCC_ENDPOINT, pickerHtml, declareFrom, checkItems, itemsFrom, signupEvidenceHtml, manageHtml, credFrom, checkCred, evidenceOk, noticeLines, occErrorKey } from './pro-occupations.js';
import { profileMenuHtml, menuOpen, wireProfileMenu, pmFocusKey, proMenuT, proDashHref } from './profile-menu.js';

export const ACCT_SESSION_KEY = 'mp:acctSession';
export const VERIFY_ENDPOINT = '/api/verify-access';
export const ACCOUNT_ENDPOINT = '/api/account';
export const PRO_CHECKOUT_ENDPOINT = '/api/pro-checkout';
export const DOCS_ENDPOINT = '/api/pro-documents';
export const DELETE_ENDPOINT = '/api/delete-my-data';
export const RESEND_MS = 60 * 1000;
export const GOALS = ['save', 'balanced', 'quick', 'variety', 'kids'];
export const GOAL_KEY = { save: 'gSave', balanced: 'gBalanced', quick: 'gQuick', variety: 'gVariety', kids: 'gKids' };
export const PROFESSIONS = ['dietitian', 'nutritionist', 'trainer'];
export const CLIENT_COUNTS = ['1-10', '11-30', '31-100', '100+'];
export const CURRENCIES = ['RON', 'EUR', 'USD', 'GBP', 'CHF', 'PLN', 'HUF', 'BGN', 'TRY', 'RUB', 'INR', 'JPY', 'CNY', 'KRW', 'BRL', 'AED'];
export const TIMES = [15, 30, 45, 60, 90];
// Premium shows 4 steps (step 3, allergies, stays hidden until tier C3).
export const PREMIUM_VISIBLE = [1, 2, 4, 5];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LANG_NAMES = { ro: 'Română', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', ru: 'Русский', ar: 'العربية', zh: '中文', ja: '日本語', hi: 'हिन्दी', tr: 'Türkçe', it: 'Italiano', ko: '한국어' };

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** The V3 user dashboard (public/cont/), opened in the page language. */
export const dashboardHref = L => `/cont/?lang=${encodeURIComponent(acctLang(L))}`;

export function formatDate(ms, lang) {
  try { return new Date(ms).toLocaleDateString(acctLang(lang), { day: 'numeric', month: 'long', year: 'numeric' }); } catch (_) { return new Date(ms).toISOString().slice(0, 10); }
}

/** One status line for the signed-in box. */
export function statusLine(account, L) {
  if (!account) return '';
  const pro = account.profile?.kind === 'pro' ? (account.next?.screen || '') : '';
  if (pro === 'pro-pending') return acctT(L, 'proPending');
  if (pro === 'pro-rejected') return acctT(L, 'proRejected');
  if (pro === 'pro-occupations') return occT(L, 'canNone');
  if (pro === 'pro-pay') return acctT(L, 'proPay');
  if (pro === 'pro-renew') return acctT(L, 'proRenewTitle');
  if (pro.startsWith('dashboard-')) return acctT(L, 'proActive');
  const p = account.premium || {};
  if (p.active) return p.until ? acctT(L, 'premiumUntil', { date: formatDate(p.until, L) }) : acctT(L, 'premiumLife');
  if (p.found) return acctT(L, 'premiumExpired');
  return acctT(L, 'free');
}

// ── the box (#access-card) ──────────────────────────────────────────────────
export function renderBox(state, lang, now = Date.now()) {
  const L = acctLang(lang);
  const head = `<div class="access-header pr-head${state.view === 'in' ? ' pr-head--ok' : ''}" id="acct-head">${esc(acctT(L, 'title'))}</div>`;
  let body;
  if (state.view === 'loading') {
    body = `<p class="pr-lead" aria-busy="true">${esc(acctT(L, 'checking'))}</p>`;
  } else if (state.view === 'email') {
    body = `<p class="pr-lead">${esc(acctT(L, 'lead'))}</p>`
      + `<form class="pr-form" data-acct-form="email" novalidate>`
      + `<label class="pr-sr" for="acct-email">${esc(acctT(L, 'emailLabel'))}</label>`
      + `<input id="acct-email" class="access-input pr-input${state.emailInvalid ? ' pr-input--err' : ''}" type="email" name="email" autocomplete="email" inputmode="email" dir="ltr" placeholder="${esc(acctT(L, 'emailLabel'))}" value="${esc(state.email)}"${state.emailInvalid ? ' aria-invalid="true"' : ''}>`
      + `<button type="submit" class="btn btn-verify pr-send"${state.busy ? ' disabled' : ''}>${esc(acctT(L, state.busy ? 'sending' : 'send'))}</button>`
      + `</form>${msgHtml(state, L)}`;
  } else if (state.view === 'code') {
    const left = Math.max(0, state.resendAt - now);
    body = `<p class="pr-lead">${esc(acctT(L, 'sent', { email: '\u0000' })).replace('\u0000', `<b dir="ltr">${esc(state.email)}</b>`)}</p>`
      + `<form class="pr-form pr-form--code" data-acct-form="code" novalidate>`
      + `<label class="pr-sr" for="acct-code">${esc(acctT(L, 'codeLabel'))}</label>`
      + `<input id="acct-code" class="access-input pr-input pr-otp${state.codeInvalid ? ' pr-input--err' : ''}" type="text" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" dir="ltr" placeholder="••••••" value="${esc(state.code)}"${state.codeInvalid ? ' aria-invalid="true"' : ''}>`
      + `<button type="submit" class="btn btn-verify pr-send"${state.busy ? ' disabled' : ''}>${esc(acctT(L, state.busy ? 'checking' : 'confirm'))}</button>`
      + `</form>${msgHtml(state, L)}`
      + `<div class="pr-row"><span class="pr-small" data-acct-timer${left > 0 ? '' : ' hidden'}>${esc(acctT(L, 'resendIn', { t: clock(left) }))}</span>`
      + `<button type="button" class="pr-link" data-acct-act="resend"${left > 0 ? ' hidden' : ''}>${esc(acctT(L, 'resend'))}</button>`
      + `<button type="button" class="pr-link" data-acct-act="other">${esc(acctT(L, 'otherEmail'))}</button></div>`;
  } else {
    const a = state.account || {};
    const name = a.profile?.display_name || (a.pro?.full_name || '');
    const unfinished = a.next?.screen === 'onboarding' || a.next?.screen === 'choose';
    body = `<p class="pr-lead"><b>${esc(name ? acctT(L, 'hello', { name }) : acctT(L, 'helloAnon'))}</b> <span dir="ltr" class="acct-mail">${esc(a.email || '')}</span></p>`
      + `<p class="pr-small acct-status">${esc(statusLine(a, L))}</p>${noticesHtml(a, L)}${msgHtml(state, L)}`
      + `<div class="pr-row acct-actions">`
      + `<button type="button" class="btn btn-verify" data-acct-act="open">${esc(acctT(L, unfinished ? 'continueSignup' : 'openProfile'))}</button>`
      + `<button type="button" class="pr-link" data-acct-act="data">${esc(acctT(L, 'myData'))}</button>`
      + `<button type="button" class="pr-link" data-acct-act="signout">${esc(acctT(L, 'signOut'))}</button>`
      + `<button type="button" class="pr-link" data-acct-act="signout-all">${esc(acctT(L, 'signOutAll'))}</button></div>`;
  }
  return head + `<div class="access-body pr-body">${body}</div>`;
}

const hasOcc = account => !!account?.features?.occupations && account?.profile?.kind === 'pro';
/** V3-P2: what changed about the occupations, with a button to them (in the app; no email is sent). */
function noticesHtml(a, L) {
  const sent = ['pending', 'verified'].includes(a.pro?.status);
  const lines = hasOcc(a) && sent ? noticeLines(L, a.occSummary) : [];
  return (lines.length ? `<ul class="acct-notices">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>` : '')
    + (hasOcc(a) && sent ? `<p class="acct-notices-go"><button type="button" class="pr-link" data-acct-act="occupations">${esc(occT(L, 'manage'))}</button></p>` : '');
}

function msgHtml(state, L) {
  const m = state.msg;
  return `<div class="pr-live" aria-live="polite">${m ? `<p class="pr-msg pr-msg--${m.kind === 'ok' ? 'ok' : 'err'}">${esc(acctT(L, m.key, m.vars || {}))}</p>` : ''}</div>`;
}

function clock(ms) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** The static first paint the build writes into #access-card (state 'email'). */
export function boxSectionHtml(lang) {
  const L = acctLang(lang);
  return `<section class="access-section pro-recovery acct-box no-print" id="access-card" data-acct-root lang="${L}" dir="${L === 'ar' ? 'rtl' : 'ltr'}" aria-labelledby="acct-head">`
    + renderBox({ view: 'email', email: '', busy: false, msg: null }, L) + `</section>`;
}

// ── the dialog (questionnaires and status screens) ─────────────────────────
function stepLabel(L, kind, step) {
  if (kind === 'premium') return acctT(L, 'stepOf', { n: PREMIUM_VISIBLE.indexOf(step) + 1, m: PREMIUM_VISIBLE.length });
  return acctT(L, 'stepOf', { n: step, m: 5 });
}
const field = (id, label, input, hint = '') => `<div class="acct-field"><label for="${id}">${label}</label>${input}${hint}</div>`;
const optList = (values, cur, labelFn) => values.map(v => `<option value="${esc(v)}"${String(cur ?? '') === String(v) ? ' selected' : ''}>${esc(labelFn(v))}</option>`).join('');
function nav(L, { back = true, nextKey = 'next', busy = false } = {}) {
  return `<div class="acct-nav">${back ? `<button type="button" class="pr-link" data-acct-act="back">${esc(acctT(L, 'back'))}</button>` : '<span></span>'}`
    + `<span class="acct-nav-r"><button type="button" class="pr-link" data-acct-act="later">${esc(acctT(L, 'later'))}</button>`
    + `<button type="submit" class="btn btn-verify"${busy ? ' disabled' : ''}>${esc(acctT(L, busy ? 'saving' : nextKey))}</button></span></div>`;
}
// a text of the occupations (V3-P2) or of the account
const tx = (L, key) => (occHas(key) && /^e_|^canNone$/.test(key) ? occT(L, key) : acctT(L, key));
const errLine = (L, d) => (d.error ? `<p class="pr-msg pr-msg--err" role="alert">${esc(tx(L, d.error))}</p>` : '');
const occState = (dlg, L) => ({ busy: dlg.busy, docBusy: dlg.docBusy, uploading: acctT(L, 'docsUploading'), docsHint: occT(L, 'evDocsHint'), docError: dlg.docError ? `<p class="pr-msg pr-msg--err" role="alert">${esc(tx(L, dlg.docError))}</p>` : '', ...(dlg.occUi || {}) });
const occWait = (L, dlg) => (dlg.error ? errLine(L, dlg) + `<button type="button" class="btn btn-verify" data-acct-act="occ-retry">↻</button>` : `<p aria-busy="true">${esc(acctT(L, 'checking'))}</p>`);

export function renderDialog(dlg, account, lang) {
  const L = acctLang(lang);
  // values on screen: what the person just typed (draft, kept through errors)
  // over what the server has saved
  const p = { ...(account?.profile || {}), ...(dlg.draft || {}) };
  const pro = { ...(account?.pro || {}), ...(dlg.draft || {}) };
  const head = (titleKey, leadKey, extra = '') => `<h2 class="acct-title" id="acct-dlg-title" tabindex="-1">${esc(acctT(L, titleKey))}</h2>${leadKey ? `<p class="acct-lead">${esc(acctT(L, leadKey))}</p>` : ''}${extra}`;
  const close = `<button type="button" class="acct-x" data-acct-act="close" aria-label="${esc(acctT(L, 'close'))}">×</button>`;
  let html = '';
  const s = dlg.screen;
  if (s === 'choose') {
    html = head('chooseTitle', 'chooseLead')
      + `<div class="acct-choices"><button type="button" class="acct-choice" data-acct-act="start" data-kind="premium"><b>${esc(acctT(L, 'choosePremium'))}</b><span>${esc(acctT(L, 'choosePremiumD'))}</span></button>`
      + (account?.features?.pro ? `<button type="button" class="acct-choice" data-acct-act="start" data-kind="pro"><b>${esc(acctT(L, 'choosePro'))}</b><span>${esc(account?.features?.occupations ? occT(L, 'chooseProD') : acctT(L, 'chooseProD'))}</span></button>` : '')
      + `</div>${errLine(L, dlg)}`;
  } else if (s === 'onboarding' && dlg.kind === 'premium') {
    const st = dlg.step;
    const top = `<p class="pr-steps">${esc(stepLabel(L, 'premium', st))}</p>`;
    if (st === 1) {
      const fam = p.for_whom === 'family';
      html = top + head('p1Title', 'p1Lead') + `<form data-acct-form="p1" novalidate>`
        + field('acct-name', esc(acctT(L, 'nameLabel')), `<input id="acct-name" name="display_name" class="access-input" maxlength="80" autocomplete="given-name" value="${esc(p.display_name || '')}">`)
        + `<fieldset class="acct-seg"><legend class="pr-sr">${esc(acctT(L, 'p1Title'))}</legend>`
        + `<label><input type="radio" name="for_whom" value="self"${fam ? '' : ' checked'}> ${esc(acctT(L, 'forSelf'))}</label>`
        + `<label><input type="radio" name="for_whom" value="family"${fam ? ' checked' : ''}> ${esc(acctT(L, 'forFamily'))}</label></fieldset>`
        + `<div class="acct-row" data-acct-family${fam ? '' : ' hidden'}>`
        + field('acct-adults', esc(acctT(L, 'adults')), `<input id="acct-adults" name="adults" type="number" min="1" max="12" inputmode="numeric" class="access-input" value="${esc(p.adults ?? 2)}">`)
        + field('acct-children', esc(acctT(L, 'children')), `<input id="acct-children" name="children" type="number" min="0" max="12" inputmode="numeric" class="access-input" value="${esc(p.children ?? 0)}">`)
        + `</div>${errLine(L, dlg)}${nav(L, { back: false, busy: dlg.busy })}</form>`;
    } else if (st === 2) {
      const cur = new Set(p.goals || []);
      html = top + head('p2Title', 'p2Lead') + `<form data-acct-form="p2" novalidate><fieldset class="acct-chips"><legend class="pr-sr">${esc(acctT(L, 'p2Title'))}</legend>`
        + GOALS.map(g => `<label class="acct-chip"><input type="checkbox" name="goals" value="${g}"${cur.has(g) ? ' checked' : ''}> ${esc(acctT(L, GOAL_KEY[g]))}</label>`).join('')
        + `</fieldset>${errLine(L, dlg)}${nav(L, { busy: dlg.busy })}</form>`;
    } else if (st === 4) {
      html = top + head('p4Title', 'p4Lead') + `<form data-acct-form="p4" novalidate>`
        + field('acct-time', esc(acctT(L, 'maxTime')), `<select id="acct-time" name="max_minutes" class="access-input"><option value="">${esc(acctT(L, 'anyTime'))}</option>${optList(TIMES, p.max_minutes, n => acctT(L, 'minutes', { n }))}</select>`)
        + `<div class="acct-row">`
        + field('acct-budget', esc(acctT(L, 'budget')), `<input id="acct-budget" name="weekly_budget" type="number" min="0" max="100000" inputmode="numeric" class="access-input" value="${esc(p.weekly_budget ?? '')}">`)
        + field('acct-cur', esc(acctT(L, 'currency')), `<select id="acct-cur" name="budget_currency" class="access-input">${optList(CURRENCIES, p.budget_currency || (L === 'ro' ? 'RON' : 'EUR'), c => c)}</select>`)
        + `</div>`
        + field('acct-city', esc(acctT(L, 'city')), `<input id="acct-city" name="city" class="access-input" maxlength="80" autocomplete="address-level2" value="${esc(p.city || '')}">`)
        + `${errLine(L, dlg)}${nav(L, { busy: dlg.busy })}</form>`;
    } else {
      html = top + head('p5Title', 'p5Lead')
        + `<div class="acct-nav"><button type="button" class="pr-link" data-acct-act="back">${esc(acctT(L, 'back'))}</button><span class="acct-nav-r">`
        + `<button type="button" class="pr-link" data-acct-act="later">${esc(acctT(L, 'p5Later'))}</button>`
        + `<button type="button" class="btn btn-verify" data-acct-act="pay">${esc(acctT(L, 'p5Pay'))}</button></span></div>`;
    }
  } else if (s === 'onboarding' && dlg.kind === 'pro') {
    const st = dlg.step;
    const top = `<p class="pr-steps">${esc(stepLabel(L, 'pro', st))}</p>`;
    const occ = !!account?.features?.occupations;
    if (st === 1 && occ) {
      html = top + `<h2 class="acct-title" id="acct-dlg-title" tabindex="-1">${esc(occT(L, 'stepTitle'))}</h2><p class="acct-lead">${esc(occT(L, 'stepLead', { n: dlg.occ?.max || 5 }))}</p>`
        + (dlg.occ ? `<form data-acct-form="o1" novalidate>${pickerHtml(L, dlg.occ, dlg.items || itemsFrom(dlg.occ))}${errLine(L, dlg)}${nav(L, { back: false, busy: dlg.busy })}</form>` : occWait(L, dlg));
    } else if (st === 3 && occ) {
      html = top + `<h2 class="acct-title" id="acct-dlg-title" tabindex="-1">${esc(occT(L, 'evTitle'))}</h2>` + (dlg.occ
        ? signupEvidenceHtml(L, dlg.occ, occState(dlg, L)) + docsHtml({ ...dlg, docs: dlg.occ.documents, docError: dlg.occUi?.open ? null : dlg.docError }, L, { add: false })
          + `<h3 class="acct-sub">${esc(acctT(L, 'r3Title'))}</h3><form data-acct-form="r3" novalidate><label class="acct-check"><input type="checkbox" name="declaration" value="1"${pro.declaration_at || pro.declaration ? ' checked' : ''}> ${esc(acctT(L, 'declaration'))}</label>`
          + `${errLine(L, dlg)}${nav(L, { busy: dlg.busy })}</form>` : occWait(L, dlg));
    } else if (st === 1) {
      html = top + head('r1Title', 'r1Lead') + `<form data-acct-form="r1" novalidate><fieldset class="acct-seg acct-seg--col"><legend class="pr-sr">${esc(acctT(L, 'r1Title'))}</legend>`
        + PROFESSIONS.map(v => `<label><input type="radio" name="profession" value="${v}"${pro.profession === v ? ' checked' : ''}> ${esc(acctT(L, v))}</label>`).join('')
        + `</fieldset>${errLine(L, dlg)}${nav(L, { back: false, busy: dlg.busy })}</form>`;
    } else if (st === 2) {
      const diet = pro.profession === 'dietitian';
      html = top + head('r2Title', 'r2Lead') + `<form data-acct-form="r2" novalidate>`
        + field('acct-fn', `${esc(acctT(L, 'fullName'))} *`, `<input id="acct-fn" name="full_name" class="access-input" maxlength="120" autocomplete="name" required value="${esc(pro.full_name || '')}">`)
        + field('acct-reg', `${esc(acctT(L, 'regNo'))}${diet ? ' *' : ''}`, `<input id="acct-reg" name="registration_no" class="access-input" maxlength="60" dir="ltr"${diet ? ' required' : ''} value="${esc(pro.registration_no || '')}">`)
        + field('acct-org', esc(acctT(L, 'organization')), `<input id="acct-org" name="organization" class="access-input" maxlength="160" value="${esc(pro.organization || '')}">`)
        + field('acct-pcity', esc(acctT(L, 'city')), `<input id="acct-pcity" name="city" class="access-input" maxlength="80" value="${esc(pro.city || '')}">`)
        + `${errLine(L, dlg)}${nav(L, { busy: dlg.busy })}</form>`;
    } else if (st === 3) {
      html = top + head('r3Title', 'r3Lead') + docsHtml(dlg, L) + `<form data-acct-form="r3" novalidate>`
        + `<label class="acct-check"><input type="checkbox" name="declaration" value="1"${pro.declaration_at || pro.declaration ? ' checked' : ''}> ${esc(acctT(L, 'declaration'))}</label>`
        + `${errLine(L, dlg)}${nav(L, { busy: dlg.busy })}</form>`;
    } else if (st === 4) {
      html = top + head('r4Title', 'r4Lead') + `<form data-acct-form="r4" novalidate>`
        + field('acct-prac', esc(acctT(L, 'practiceName')), `<input id="acct-prac" name="practice_name" class="access-input" maxlength="120" value="${esc(pro.practice_name || '')}">`)
        + field('acct-plang', esc(acctT(L, 'practiceLang')), `<select id="acct-plang" name="practice_lang" class="access-input">${optList(ACCT_LANGS, pro.practice_lang || L, v => LANG_NAMES[v])}</select>`)
        + field('acct-cc', esc(acctT(L, 'clientCount')), `<select id="acct-cc" name="client_count" class="access-input"><option value="">${esc(acctT(L, 'choose'))}</option>${optList(CLIENT_COUNTS, pro.client_count, v => v)}</select>`)
        + `${errLine(L, dlg)}${nav(L, { busy: dlg.busy })}</form>`;
    } else {
      html = top + head('r5Title', 'r5Lead') + `<form data-acct-form="r5" novalidate>${errLine(L, dlg)}${nav(L, { nextKey: 'submit', busy: dlg.busy })}</form>`;
    }
  } else if (s === 'pro-pending') {
    // the client dashboard exists once the Pro switch is on (plan V3 phase F); until then it "comes later"
    html = head('pendingTitle', hasOcc(account) ? null : 'pendingLead') + (hasOcc(account) ? `<p class="acct-lead">${esc(occT(L, 'pendingLead'))}</p><button type="button" class="pr-link" data-acct-act="occupations">${esc(occT(L, 'manage'))}</button>` : '')
      + (account?.features?.pro ? '' : `<p class="pr-small">${esc(acctT(L, 'proDashSoon'))}</p>`) + closeRow(L);
  } else if (s === 'pro-occupations') {
    html = `<h2 class="acct-title" id="acct-dlg-title" tabindex="-1">${esc(occT(L, 'title'))}</h2>`
      + (dlg.occ ? manageHtml(L, dlg.occ, occState(dlg, L)) : occWait(L, dlg)) + closeRow(L);
  } else if (s === 'pro-rejected') {
    html = `<h2 class="acct-title" id="acct-dlg-title" tabindex="-1">${esc(acctT(L, 'rejectedTitle'))}</h2><p class="acct-lead">${esc(acctT(L, 'rejectedLead', { reason: account?.next?.reason || '—' }))}</p>`
      + `<div class="acct-nav"><span></span><button type="button" class="btn btn-verify" data-acct-act="fix">${esc(acctT(L, 'fix'))}</button></div>`;
  } else if (s === 'pro-pay' || s === 'pro-renew') {
    html = head(s === 'pro-pay' ? 'payTitle' : 'proRenewTitle', 'payLead') + errLine(L, dlg)
      + `<div class="acct-nav"><button type="button" class="pr-link" data-acct-act="close">${esc(acctT(L, 'later'))}</button>`
      + `<button type="button" class="btn btn-verify" data-acct-act="pro-pay"${dlg.busy ? ' disabled' : ''}>${esc(acctT(L, dlg.busy ? 'checking' : 'proPayBtn'))}</button></div>`;
  } else if (s === 'data') {
    // GDPR: download everything (art. 15/20) or delete the account (art. 17),
    // the deletion confirmed with a code sent to the account's own email
    const email = account?.email || '';
    const ok = dlg.notice ? `<p class="pr-msg pr-msg--ok" role="status">${esc(acctT(L, dlg.notice))}</p>` : '';
    html = head('dataTitle', 'dataLead') + ok
      + `<div class="acct-nav acct-nav--start"><button type="button" class="btn btn-verify" data-acct-act="export"${dlg.busy ? ' disabled' : ''}>${esc(acctT(L, 'exportBtn'))}</button></div>`
      + `<section class="acct-danger" aria-labelledby="acct-del-t"><h3 class="acct-sub" id="acct-del-t">${esc(acctT(L, 'deleteTitle'))}</h3><p class="pr-small">${esc(acctT(L, 'deleteLead'))}</p>`
      + (dlg.delStep === 'code'
        ? `<p>${esc(acctT(L, 'deleteCodeLead', { email: '\u0000' })).replace('\u0000', `<b dir="ltr">${esc(email)}</b>`)}</p>`
          + `<form data-acct-form="delete" novalidate><label class="pr-sr" for="acct-del-code">${esc(acctT(L, 'codeLabel'))}</label>`
          + `<input id="acct-del-code" name="code" class="access-input pr-input pr-otp" inputmode="numeric" autocomplete="one-time-code" maxlength="6" dir="ltr" placeholder="••••••">`
          // GDPR-004 decision 9: an active subscription no longer blocks the
          // deletion; it is cancelled in Stripe, but only after this informed,
          // explicit confirmation.
          + (needsCancelAck(account, dlg) ? `<label class="acct-ack"><input type="checkbox" name="cancelAck" value="1"> ${esc(acctT(L, 'deleteCancelAck'))}</label>` : '')
          + `<button type="submit" class="btn btn-danger"${dlg.busy ? ' disabled' : ''}>${esc(acctT(L, dlg.busy ? 'checking' : 'deleteConfirm'))}</button></form>`
        : `<button type="button" class="btn btn-danger-outline" data-acct-act="delete-send"${dlg.busy ? ' disabled' : ''}>${esc(acctT(L, dlg.busy ? 'sending' : 'deleteSend'))}</button>`)
      + errLine(L, dlg) + `</section>` + closeRow(L);
  } else if (s === 'renew') {
    html = head('renewTitle', 'renewLead') + `<div class="acct-nav"><button type="button" class="pr-link" data-acct-act="close">${esc(acctT(L, 'continueFree'))}</button><button type="button" class="btn btn-verify" data-acct-act="renew">${esc(acctT(L, 'renew'))}</button></div>`;
  } else {
    // dashboard-* : "Ce știe aplicația despre tine" (spec §10.3)
    const isPro = s === 'dashboard-dietitian' || s === 'dashboard-trainer';
    const proDash = isPro && !!account?.features?.pro;   // the client dashboard (plan V3 phase F) once the Pro switch is on
    const lines = [];
    if (!isPro) {
      lines.push(p.for_whom === 'family' ? acctT(L, 'aboutFamily', { a: p.adults ?? 0, c: p.children ?? 0 }) : acctT(L, 'aboutSelf'));
      if (p.goals?.length) lines.push(acctT(L, 'aboutGoals', { list: p.goals.map(g => acctT(L, GOAL_KEY[g] || g)).join(', ') }));
      if (p.max_minutes) lines.push(acctT(L, 'aboutTime', { n: p.max_minutes }));
      if (p.weekly_budget != null && p.budget_currency) lines.push(acctT(L, 'aboutBudget', { n: p.weekly_budget, cur: p.budget_currency }));
      if (p.city) lines.push(acctT(L, 'aboutCity', { city: p.city }));
    }
    html = `<h2 class="acct-title" id="acct-dlg-title" tabindex="-1">${esc(p.display_name ? acctT(L, 'hello', { name: p.display_name }) : acctT(L, 'helloAnon'))}</h2>`
      + `<p class="acct-lead">${esc(statusLine(account, L))}</p>`
      + (isPro ? '' : `<h3 class="acct-sub">${esc(acctT(L, 'aboutTitle'))}</h3><ul class="acct-about">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul>`)
      + (isPro && !proDash ? `<p class="pr-small">${esc(acctT(L, 'proDashSoon'))}</p>` : '')
      + `<div class="acct-nav">${isPro ? (hasOcc(account) ? `<button type="button" class="pr-link" data-acct-act="occupations">${esc(occT(L, 'manage'))}</button>` : '<span></span>') : `<button type="button" class="pr-link" data-acct-act="edit">${esc(acctT(L, 'editProfile'))}</button>`}`
      + (isPro && proDash
        ? `<a class="btn btn-verify" href="${esc(proDashHref(acctLang(L)))}">${esc(proMenuT(acctLang(L), 'work'))}</a>`
        : isPro
        ? `<button type="button" class="btn btn-verify" data-acct-act="planner">${esc(acctT(L, 'openPlanner'))}</button>`
        : `<a class="btn btn-verify" href="${esc(dashboardHref(L))}">${esc(acctT(L, 'dashOpen'))}</a>`)
      + `</div>`;
  }
  return close + html;
}
// Pro step 3: the professional's documents (api/pro-documents.js). Names and
// sizes only; files are never shown back here (only the owner opens them).
export function docsHtml(dlg, L, { add = true } = {}) {
  const docs = dlg.docs || [];
  const size = n => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  const items = docs.length
    ? `<ul class="acct-docs">${docs.map(d => `<li><span class="acct-doc-name" dir="auto">${esc(d.name)}</span> <span class="pr-small">${esc(size(d.size))}</span>`
      + `<button type="button" class="pr-link" data-acct-act="doc-remove" data-id="${esc(d.id)}"${dlg.docBusy ? ' disabled' : ''}>${esc(acctT(L, 'docsRemove'))}</button></li>`).join('')}</ul>`
    : `<p class="pr-small">${esc(acctT(L, 'docsEmpty'))}</p>`;
  const full = docs.length >= DOCS_MAX;
  return `<section class="acct-docs-box" aria-labelledby="acct-docs-t"><h3 class="acct-sub" id="acct-docs-t">${esc(acctT(L, 'docsTitle'))}</h3>`
    + (add ? `<p class="pr-small">${esc(acctT(L, 'docsHint'))}</p>` : '') + items
    + (full || !add ? '' : `<label class="btn btn-verify acct-docs-add${dlg.docBusy ? ' is-busy' : ''}">${esc(acctT(L, dlg.docBusy ? 'docsUploading' : 'docsAdd'))}`
      + `<input type="file" class="pr-sr" data-acct-file accept="application/pdf,image/jpeg,image/png,.pdf,.jpg,.jpeg,.png"${dlg.docBusy ? ' disabled' : ''}></label>`)
    + (dlg.docError ? `<p class="pr-msg pr-msg--err" role="alert">${esc(tx(L, dlg.docError))}</p>` : '')
    + `</section>`;
}
export const DOCS_MAX = 5;
export const DOCS_MAX_BYTES = 10 * 1024 * 1024;
export const DOCS_TYPES = ['application/pdf', 'image/jpeg', 'image/png'];
const DOC_ERROR_KEY = { too_big: 'docsTooBig', bad_type: 'docsBadType', bad_size: 'docsBadFile', bad_file: 'docsBadFile', not_uploaded: 'generic', too_many: 'docsTooMany', locked: 'docsLocked', documents_required: 'docsRequired', in_use: 'e_in_use' };

const closeRow = L => `<div class="acct-nav"><span></span><button type="button" class="btn btn-verify" data-acct-act="close">${esc(acctT(L, 'close'))}</button></div>`;

/** Turn a submitted form into the API `answers` (mirrors api/account.js validateStep). */
export function answersFrom(formName, fd) {
  const get = k => { const v = fd.get(k); return v === null ? '' : String(v).trim(); };
  const num = k => (get(k) === '' ? null : Number(get(k)));
  switch (formName) {
    case 'p1': {
      const fw = get('for_whom') || 'self';
      const a = { for_whom: fw, display_name: get('display_name') || null };
      if (fw === 'family') { a.adults = num('adults'); a.children = num('children') ?? 0; }
      return { step: 1, answers: a };
    }
    case 'p2': return { step: 2, answers: { goals: fd.getAll('goals').map(String) } };
    case 'p4': {
      const budget = num('weekly_budget');
      const a = { max_minutes: num('max_minutes'), city: get('city') || null, weekly_budget: budget };
      if (budget !== null) a.budget_currency = get('budget_currency');
      return { step: 4, answers: a };
    }
    case 'r1': return { step: 1, answers: { profession: get('profession') || null } };
    case 'r2': return { step: 2, answers: { full_name: get('full_name') || null, registration_no: get('registration_no') || null, organization: get('organization') || null, city: get('city') || null } };
    case 'r3': return { step: 3, answers: { declaration: fd.get('declaration') === '1' } };
    case 'r4': return { step: 4, answers: { practice_name: get('practice_name') || null, practice_lang: get('practice_lang') || null, client_count: get('client_count') || null } };
    default: return null;
  }
}

/** Client-side checks with the server's rules; returns a string key or null. */
export function checkAnswers(formName, a, ctx = {}) {
  const ans = a.answers;
  const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  if (formName === 'p1' && ans.for_whom === 'family') {
    if (!intIn(ans.adults, 1, 12) || !intIn(ans.children, 0, 12)) return 'required';
    if (ans.adults + ans.children < 2) return 'familyMin';
  }
  if (formName === 'p2' && (ans.goals.length < 1 || ans.goals.length > 2)) return ans.goals.length ? 'max2' : 'required';
  if (formName === 'p4') {
    if (ans.weekly_budget !== null && !intIn(ans.weekly_budget, 0, 100000)) return 'required';
  }
  if (formName === 'r1' && !ans.profession) return 'required';
  if (formName === 'r2') {
    if (!ans.full_name) return 'required';
    if (ctx.profession === 'dietitian' && !ans.registration_no) return 'regRequired';
  }
  if (formName === 'r3' && !ans.declaration) return 'required';
  return null;
}

const API_ERROR_KEY = { registration_required: 'regRequired', declaration_required: 'required', missing_field: 'required', invalid_field: 'required', incomplete: 'required', rate_limited: 'rate', documents_required: 'docsRequired', evidence_required: 'e_evidence_required', occupation_required: 'e_occupation_required' };

// ── controller (no DOM; tested in tests/account/account-ui.test.mjs) ───────
export function createAccount({ lang = 'en', fetch: fetchFn, storage, now = () => Date.now(), ui = {}, hooks = {} } = {}) {
  let L = acctLang(lang);
  const state = { view: 'email', email: '', code: '', busy: false, msg: null, resendAt: 0, account: null, emailInvalid: false, codeInvalid: false };
  let dlg = null; // { screen, kind, step, busy, error, editing }
  const draw = focus => ui.render && ui.render(state, focus);
  const drawDlg = () => {
    if (ui.renderDialog) ui.renderDialog(dlg, state.account);
    // Pro step 3 shows the professional's documents: load the list once per visit
    if (occStep(dlg)) { if (!dlg.occ && !dlg.occLoading) { dlg.occLoading = true; loadOcc().finally(() => { if (dlg) dlg.occLoading = false; }); } return; }
    if (dlg && dlg.screen === 'onboarding' && dlg.kind === 'pro' && dlg.step === 3 && !dlg.docsLoaded) { dlg.docsLoaded = true; loadDocs(); }
  };
  // ── V3-P2: the occupations (api/pro-occupations.js) ──
  const occStep = d => !!d && !!state.account?.features?.occupations && (d.screen === 'pro-occupations' || (d.screen === 'onboarding' && d.kind === 'pro' && (d.step === 1 || d.step === 3)));
  const firstOpen = view => { const o = view.occupations.find(x => ['declared', 'rejected'].includes(x.status) && !evidenceOk(x)); return o ? `cred:${o.id}` : null; };
  async function loadOcc() {
    const r = await account('GET', undefined, false, OCC_ENDPOINT);
    if (!dlg) return;
    if (r.status === 200) { dlg.occ = r.body; dlg.docs = r.body.documents; dlg.occUi = { drafts: {}, open: dlg.screen === 'pro-occupations' ? null : firstOpen(r.body) }; }
    else if (r.status === 401) return endLocal();
    else dlg.error = failMsg(r).key;
    if (ui.renderDialog) ui.renderDialog(dlg, state.account);
  }
  /** One change of the occupations; every answer is the fresh view. */
  async function occAct(body, { at = null, notice = null, open = null, focus = null } = {}) {
    if (!dlg || dlg.busy) return false;
    dlg.busy = true; dlg.error = null; dlg.occUi = { ...dlg.occUi, error: null, errorAt: null, notice: null }; if (ui.renderDialog) ui.renderDialog(dlg, state.account);
    const d0 = dlg;
    const r = await account('POST', body, false, OCC_ENDPOINT);
    // closed (and maybe opened again) meanwhile: the new dialog reads the fresh state itself
    if (dlg !== d0) { if (dlg?.occ && r.status === 200) await loadOcc(); return false; }
    dlg.busy = false;
    if (r.status === 401) { endLocal(); return false; }
    if (r.status === 200) {
      dlg.occ = r.body; dlg.docs = r.body.documents; dlg.focus = focus;
      dlg.occUi = { drafts: { ...dlg.occUi.drafts, ...(body.action === 'cred_add' ? { [body.id]: undefined } : {}) }, open, notice };
      if (ui.renderDialog) ui.renderDialog(dlg, state.account);
      // the box's counters and the next screen follow the change
      if (dlg?.screen === 'pro-occupations') { const a = await account('GET'); if (a.status === 200) { applyAccount(a.body); draw(); } }
      return true;
    }
    const key = occErrorKey(r.body.error) || failMsg(r).key;
    if (key === 'e_status_changed') { const f = await account('GET', undefined, false, OCC_ENDPOINT); if (dlg !== d0) return false; if (f.status === 200) dlg.occ = f.body; dlg.occUi = { ...dlg.occUi, open: null }; }
    dlg.occUi = { ...dlg.occUi, ...(occHas(key) ? { error: key, errorAt: at } : {}) };
    if (!occHas(key)) dlg.error = key;
    if (ui.renderDialog) ui.renderDialog(dlg, state.account);
    return false;
  }
  async function loadDocs() {
    const r = await account('GET', undefined, false, DOCS_ENDPOINT);
    if (!dlg) return;
    if (r.status === 200) dlg.docs = Array.isArray(r.body.documents) ? r.body.documents : [];
    else dlg.docError = r.status === 401 ? 'generic' : failMsg(r).key;
    if (ui.renderDialog) ui.renderDialog(dlg, state.account);
  }

  const readSession = () => { try { const s = JSON.parse(storage?.getItem(ACCT_SESSION_KEY) || 'null'); return s && s.access_token && s.refresh_token ? s : null; } catch (_) { return null; } };
  const writeSession = s => { try { if (s) storage?.setItem(ACCT_SESSION_KEY, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? null })); else storage?.removeItem(ACCT_SESSION_KEY); } catch (_) { /* private mode */ } };

  async function call(url, { method = 'POST', body, token, headers = {} } = {}) {
    const h = { ...headers };
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    try {
      const r = await fetchFn(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
      let data = null; try { data = await r.json(); } catch (_) { data = null; }
      return { status: r.status, body: data || {} };
    } catch (_) { return { status: 0, body: {} }; }
  }
  const failMsg = r => (r.status === 0 ? { key: 'offline' } : r.status === 429 ? { key: 'rate', vars: { min: Math.max(1, Math.ceil((r.body.retryAfterSec || 60) / 60)) } } : r.status === 503 ? { key: 'unavailable' } : { key: 'generic' });

  async function refresh() {
    const s = readSession();
    if (!s) return false;
    const r = await call(VERIFY_ENDPOINT, { body: { step: 'refresh', refresh_token: s.refresh_token } });
    if (r.status === 200 && r.body.session) { writeSession(r.body.session); return true; }
    if (r.status === 401 || r.status === 400) writeSession(null);
    return false;
  }

  async function account(method = 'GET', body, retried = false, url = ACCOUNT_ENDPOINT) {
    const s = readSession();
    if (!s) return { status: 401, body: {} };
    const r = await call(url, { method, body, token: s.access_token });
    if (r.status === 401 && !retried && await refresh()) return account(method, body, true, url);
    return r;
  }

  function applyAccount(acc) {
    state.account = acc;
    state.view = 'in';
    // Premium only: a Pro subscription is a separate one and never opens the
    // planner's Premium (owner 17.12.2026; the server decides the same way).
    const active = !!acc?.premium?.active;
    if (hooks.onAccess) hooks.onAccess({ active, email: acc?.email || null });
  }

  function endLocal(msg = null) {
    const had = !!state.account;
    writeSession(null);
    state.account = null; state.view = 'email'; state.code = ''; state.msg = msg;
    if (dlg) { dlg = null; drawDlg(); }
    if (had && hooks.onSessionEnded) hooks.onSessionEnded();
    draw();
  }

  async function load() {
    const r = await account('GET');
    if (r.status === 200) { applyAccount(r.body); draw(); return true; }
    if (r.status === 401 || r.status === 404) { endLocal(); return false; }
    state.msg = failMsg(r); draw(); return false;
  }

  return {
    state, getLang: () => L,
    setLang(next) { L = acctLang(next); draw(); if (dlg) drawDlg(); },
    getDialog: () => dlg,

    async init() {
      if (!readSession()) { draw(); return; }
      state.view = 'loading'; draw();
      await load();
    },

    async request(emailRaw) {
      const email = String(emailRaw || '').trim().toLowerCase();
      state.email = email; state.msg = null;
      if (!EMAIL_RE.test(email)) { state.emailInvalid = true; state.msg = { key: 'badEmail' }; draw('email'); return; }
      state.emailInvalid = false; state.busy = true; draw();
      const r = await call(VERIFY_ENDPOINT, { body: { step: 'request', email, purpose: 'account', lang: L }, headers: { 'X-MP-Lang': L } });
      state.busy = false;
      if (r.status === 200) { state.view = 'code'; state.code = ''; state.resendAt = now() + RESEND_MS; draw('code'); return; }
      state.msg = r.status === 400 ? { key: 'badEmail' } : failMsg(r); draw('email');
    },

    async confirm(codeRaw) {
      const code = String(codeRaw || '').replace(/\D/g, '');
      state.code = code; state.msg = null;
      if (code.length !== 6) { state.codeInvalid = true; state.msg = { key: 'badCode' }; draw('code'); return; }
      state.codeInvalid = false; state.busy = true; draw();
      const r = await call(VERIFY_ENDPOINT, { body: { step: 'confirm', email: state.email, code } });
      if (r.status === 200 && r.body.session) {
        writeSession(r.body.session);
        const ok = await load();
        state.busy = false;
        if (ok && hooks.onSignedIn) hooks.onSignedIn();
        draw();
        // a person who still has to choose or finish signing up sees the questionnaire at once
        if (ok && ['choose', 'onboarding'].includes(state.account?.next?.screen)) this.openDialog();
        return;
      }
      state.busy = false;
      state.codeInvalid = r.status === 400;
      state.msg = r.status === 400 ? { key: 'badCode' } : failMsg(r); draw('code');
    },

    async resend() { if (now() >= state.resendAt) await this.request(state.email); },
    other() { state.view = 'email'; state.code = ''; state.msg = null; draw('email'); },

    openDialog() {
      const n = state.account?.next || { screen: 'choose' };
      dlg = { screen: n.screen, kind: n.kind, step: n.step, busy: false, error: null, editing: false };
      drawDlg();
    },
    closeDialog() { dlg = null; drawDlg(); },

    async start(kind) {
      if (!dlg) return;
      dlg.busy = true; dlg.error = null; drawDlg();
      const r = await account('POST', { action: 'start', kind, lang: L });
      if (r.status === 200) { applyAccount(r.body); dlg = { ...r.body.next, busy: false, error: null, editing: false }; draw(); drawDlg(); return; }
      if (r.status === 401) return endLocal();
      dlg.busy = false; dlg.error = failMsg(r).key; drawDlg();
    },

    // ── V3-P2: occupations ──
    openOccupations() { dlg = { screen: 'pro-occupations', busy: false, error: null }; drawDlg(); },
    occRetry() { if (dlg) { dlg.error = null; dlg.occ = null; drawDlg(); } },
    occDraft(id, name, value) { if (dlg?.occUi) dlg.occUi.drafts = { ...dlg.occUi.drafts, [id]: { ...(dlg.occUi.drafts?.[id] || {}), [name]: value } }; },
    occOpen(open, focus = null) { if (!dlg) return; dlg.docError = null; dlg.focus = focus; dlg.occUi = { ...dlg.occUi, open, specs: null, error: null, errorAt: null, notice: null }; drawDlg(); },
    occDo: (action, id) => occAct({ action, id }, { at: id, notice: action === 'submit' ? 'sentOk' : 'saved', focus: '#acct-dlg-title' }),
    async saveOccForm(formName, fd, id, code) {
      if (!dlg) return;
      const bad = (key, at) => { dlg.occUi = { ...dlg.occUi, error: key, errorAt: at }; drawDlg(); };
      if (formName === 'cred') {
        const body = credFrom(id, fd);
        const k = checkCred(body); if (k) return bad(k, id);
        await occAct(body, { at: id, notice: 'saved', focus: `#occ-card-${id}` }); return;
      }
      if (formName === 'specs') {
        const [{ specializations, other_sport }] = declareFrom(fd, code);
        dlg.occUi = { ...dlg.occUi, specs: { id, specializations, other_sport } };   // kept through errors
        if (checkItems([{ specializations, other_sport }])) return bad('e_other_sport_required', id);
        const was = dlg.occ.occupations.find(o => o.id === id);
        await occAct({ action: 'update', id, specializations, ...(other_sport ? { other_sport } : {}), ...(was?.status === 'verified' ? { confirm: true } : {}) }, { at: id, notice: 'saved', focus: `#occ-card-${id}` }); return;
      }
      if (formName === 'occ-add') {
        const [occupation, country] = String(fd.get('pick') || '').split('/');
        if (!country) return bad('e_occupation_required', 'add');
        await occAct({ action: 'add', occupation, country }, { at: 'add', notice: 'saved', focus: '#acct-dlg-title' });
      }
    },
    async saveOccupations(fd) {
      const items = declareFrom(fd);
      dlg.items = items;
      const local = checkItems(items, dlg.occ?.max);
      if (local) { dlg.error = local; drawDlg(); return; }
      dlg.busy = true; dlg.error = null; drawDlg();
      let r = await account('POST', { action: 'declare', items }, false, OCC_ENDPOINT);
      if (!dlg) return;
      if (r.status === 200) { dlg.occ = r.body; r = await account('POST', { action: 'save', step: 1, answers: { occupations: true } }); if (!dlg) return; }
      if (r.status === 200) { applyAccount(r.body); draw(); dlg = { ...dlg, step: 2, items: null, busy: false, error: null, draft: null, occUi: { drafts: {}, open: firstOpen(dlg.occ) } }; drawDlg(); return; }
      if (r.status === 401) return endLocal();
      dlg.busy = false; dlg.error = occErrorKey(r.body.error) || failMsg(r).key; drawDlg();
    },

    async save(formName, fd) {
      if (!dlg) return;
      if (formName === 'o1') return this.saveOccupations(fd);
      if (formName === 'r5') return this.submitPro();
      const a = answersFrom(formName, fd);
      if (!a) return;
      // keep what the person typed/ticked on screen through errors and the busy state
      dlg.draft = a.answers;
      const local = checkAnswers(formName, a, { profession: state.account?.pro?.profession })
        || (formName === 'r3' && dlg.occ && dlg.occ.occupations.some(o => o.status === 'declared' && !o.decided && !evidenceOk(o)) ? 'e_evidence_required' : null)
        || (formName === 'r3' && dlg.docsLoaded && !(dlg.docs || []).length ? 'docsRequired' : null);
      if (local) { dlg.error = local; drawDlg(); return; }
      dlg.busy = true; dlg.error = null; drawDlg();
      const r = await account('POST', { action: 'save', ...a });
      if (r.status === 200) {
        applyAccount(r.body); draw();
        const next = r.body.next;
        if (dlg.kind === 'pro') {
          // walk forward one step (also when correcting after a rejection); step 5 = submit
          dlg = { ...dlg, step: a.step + 1, busy: false, error: null, draft: null };
        } else {
          const seq = dlg.editing ? PREMIUM_VISIBLE.filter(s => s < 5) : PREMIUM_VISIBLE;
          const i = seq.indexOf(a.step);
          const following = i >= 0 && i < seq.length - 1 ? seq[i + 1] : null;
          // the server's answer wins when it leaves the questionnaire (e.g. a buyer
          // who already paid lands on the dashboard instead of the payment step)
          dlg = following && (dlg.editing || next.screen === 'onboarding')
            ? { ...dlg, step: following, busy: false, error: null, draft: null }
            : { ...next, busy: false, error: null, editing: false };
        }
        drawDlg(); return;
      }
      if (r.status === 401) return endLocal();
      dlg.busy = false; dlg.error = API_ERROR_KEY[r.body.error] || failMsg(r).key; drawDlg();
    },

    async submitPro() {
      dlg.busy = true; dlg.error = null; drawDlg();
      const r = await account('POST', { action: 'submit_pro' });
      if (r.status === 200) { applyAccount(r.body); dlg = { ...r.body.next, busy: false, error: null }; draw(); drawDlg(); return; }
      if (r.status === 401) return endLocal();
      dlg.busy = false; dlg.error = API_ERROR_KEY[r.body.error] || failMsg(r).key; drawDlg();
    },

    back() {
      if (!dlg || dlg.screen !== 'onboarding') return;
      if (dlg.kind === 'premium') { const i = PREMIUM_VISIBLE.indexOf(dlg.step); if (i > 0) dlg.step = PREMIUM_VISIBLE[i - 1]; }
      else if (dlg.step > 1) dlg.step -= 1;
      dlg.error = null; drawDlg();
    },
    // Pro documents: checked here for an early message, decided by the server
    // (type by real bytes, size, count, own folder) in api/pro-documents.js.
    async uploadDoc(file, occId = null) {
      if (!dlg || !file) return;
      const max = dlg.occ ? Infinity : DOCS_MAX;   // with occupations the server's limit applies
      dlg.docError = null;
      if (!DOCS_TYPES.includes(file.type)) { dlg.docError = 'docsBadType'; drawDlg(); return; }
      if (file.size > DOCS_MAX_BYTES) { dlg.docError = 'docsTooBig'; drawDlg(); return; }
      if (!file.size) { dlg.docError = 'docsBadFile'; drawDlg(); return; }
      if ((dlg.docs || []).length >= max) { dlg.docError = 'docsTooMany'; drawDlg(); return; }
      dlg.docBusy = true; drawDlg();
      const done = (key = null) => { if (!dlg) return; dlg.docBusy = false; dlg.docError = key; drawDlg(); };
      const u = await account('POST', { action: 'upload_url', name: file.name, mime: file.type, size: file.size, ...(occId ? { occupation_id: occId } : {}) }, false, DOCS_ENDPOINT);
      const errOf = r => (occId && r.body.error === 'too_many' ? 'e_docs_full' : DOC_ERROR_KEY[r.body.error] || failMsg(r).key);
      if (u.status !== 200 || typeof u.body.signedUrl !== 'string') return done(errOf(u));
      let put = null;
      try { put = await fetchFn(u.body.signedUrl, { method: 'PUT', headers: { 'content-type': file.type, 'x-upsert': 'false' }, body: file }); } catch (_) { put = null; }
      if (!put || put.status < 200 || put.status >= 300) return done(put ? 'generic' : 'offline');
      const reg = await account('POST', { action: 'register', path: u.body.path, name: file.name, ...(occId ? { occupation_id: occId } : {}) }, false, DOCS_ENDPOINT);
      if (reg.status === 200 && dlg) {
        const before = new Set((dlg.docs || []).map(d => d.id));
        dlg.docs = reg.body.documents || [];
        if (dlg.occ) {
          dlg.occ = { ...dlg.occ, documents: dlg.docs };
          const added = dlg.docs.find(d => !before.has(d.id));
          if (occId && added) { this.occDraft(occId, 'document_id', String(added.id)); dlg.focus = `#occ-document_id-${occId}`; }
        }
        if (dlg.error === 'docsRequired') dlg.error = null; return done(); }
      return done(errOf(reg));
    },
    async removeDoc(id) {
      if (!dlg) return;
      dlg.docBusy = true; dlg.docError = null; drawDlg();
      const r = await account('POST', { action: 'delete', id }, false, DOCS_ENDPOINT);
      if (!dlg) return;
      dlg.docBusy = false;
      if (r.status === 200) { dlg.docs = r.body.documents || []; if (dlg.occ) dlg.occ = { ...dlg.occ, documents: dlg.docs }; }
      else dlg.docError = DOC_ERROR_KEY[r.body.error] || failMsg(r).key;
      drawDlg();
    },

    edit() { dlg = { screen: 'onboarding', kind: 'premium', step: 1, busy: false, error: null, editing: true }; drawDlg(); },
    fix() { dlg = { screen: 'onboarding', kind: 'pro', step: 1, busy: false, error: null, editing: false }; drawDlg(); },

    // Pro subscription: the server decides (verified Pro, price configured, not
    // already active) and answers with the Stripe Checkout URL.
    async proPay() {
      if (!dlg) return;
      dlg.busy = true; dlg.error = null; drawDlg();
      const r = await account('POST', { locale: L }, false, PRO_CHECKOUT_ENDPOINT);
      if (r.status === 200 && typeof r.body.url === 'string' && /^https:\/\/checkout\.stripe\.com\//.test(r.body.url)) {
        if (hooks.onRedirect) hooks.onRedirect(r.body.url);
        return;
      }
      if (r.status === 401) return endLocal();
      // V3-P3D: past the 30-day cap with Stripe still retrying: pay that invoice, never a second subscription
      if (r.status === 409 && r.body.error === 'payment_outstanding') { dlg.busy = false; dlg.error = 'proPayOutstanding'; drawDlg(); return; }
      if (r.status === 409) { dlg = null; drawDlg(); await load(); return; } // already active: show the real state
      dlg.busy = false;
      dlg.error = r.status === 503 && r.body.error === 'pro_price_missing' ? 'proPayClosed' : failMsg(r).key;
      drawDlg();
    },
    notePaid() { state.msg = { key: 'proPaid', kind: 'ok' }; draw(); },

    // ── my data: export + delete (GDPR) ──
    openData() { dlg = { screen: 'data', busy: false, error: null, delStep: null, notice: null }; drawDlg(); },
    async exportData() {
      if (!dlg) return;
      dlg.busy = true; dlg.error = null; dlg.notice = null; drawDlg();
      const r = await account('POST', { action: 'export' });
      if (!dlg) return;
      dlg.busy = false;
      if (r.status === 200 && r.body && r.body.format) {
        const day = new Date(now()).toISOString().slice(0, 10);
        if (hooks.onDownload) hooks.onDownload(JSON.stringify(r.body, null, 2), `meal-planner-data-${day}.json`);
        dlg.notice = 'exportReady';
      } else if (r.status === 401) { return endLocal(); } else dlg.error = failMsg(r).key;
      drawDlg();
    },
    async deleteSend() {
      if (!dlg || !state.account?.email) return;
      dlg.busy = true; dlg.error = null; drawDlg();
      const r = await call(DELETE_ENDPOINT, { body: { step: 'request', email: state.account.email, lang: L }, headers: { 'X-MP-Lang': L } });
      if (!dlg) return;
      dlg.busy = false;
      if (r.status === 200) dlg.delStep = 'code'; else dlg.error = failMsg(r).key;
      drawDlg();
    },
    async deleteConfirm(codeRaw, cancelAck) {
      if (!dlg || !state.account?.email) return;
      const code = String(codeRaw || '').replace(/\D/g, '');
      if (code.length !== 6) { dlg.error = 'badCode'; drawDlg(); return; }
      // The DOM passes the checkbox state (true/false); an active subscription
      // needs it ticked. Without it nothing is sent (the code stays usable).
      if (cancelAck === false && needsCancelAck(state.account, dlg)) { dlg.error = 'deleteNeedAck'; drawDlg(); return; }
      dlg.busy = true; dlg.error = null; drawDlg();
      const body = { step: 'confirm', email: state.account.email, code };
      if (cancelAck === true) body.cancelSubscription = true;
      const r = await call(DELETE_ENDPOINT, { body });
      if (!dlg) return;
      dlg.busy = false;
      if (r.status === 200 && r.body.deleted) return endLocal({ key: 'deleted', kind: 'ok' });
      // 409: the server saw a subscription that may still charge (also Pro, or
      // one our account view shows as ended). The code is used up server-side:
      // show the confirmation and let the user ask for a new code.
      if (r.status === 409) { dlg.needAck = true; dlg.delStep = null; }
      dlg.error = r.status === 409 ? 'deleteActive' : r.body && r.body.subscriptionCanceled ? 'deleteCanceledRetry' : r.status === 400 ? 'badCode' : failMsg(r).key;
      drawDlg();
    },

    signOut() { endLocal(); },
    async signOutAll() {
      const r = await account('POST', { action: 'logout_all' });
      if (r.status === 200 || r.status === 401) return endLocal({ key: 'signedOutAll', kind: 'ok' });
      state.msg = failMsg(r); draw();
    },
  };
}

/** The deletion needs the explicit subscription-cancellation tick: Premium or
 *  Pro access is active, or the server already answered 409 in this dialog. */
function needsCancelAck(account, dlg) {
  return !!(account?.premium?.active || account?.proAccess?.active || dlg?.needAck);
}

// ── DOM wiring ──────────────────────────────────────────────────────────────
export function mountAccount({ lang = 'en', hooks = {}, doc = (typeof document !== 'undefined' ? document : null), win = (typeof window !== 'undefined' ? window : null) } = {}) {
  if (!doc) return null;
  const root = doc.getElementById('access-card');
  if (!root || !root.hasAttribute('data-acct-root')) return null;
  if (!doc.querySelector('link[data-acct-css]')) {
    const link = doc.createElement('link');
    link.rel = 'stylesheet'; link.href = '/css/account.css'; link.setAttribute('data-acct-css', '');
    doc.head.appendChild(link);
  }
  let storage = null;
  try { storage = win && win.localStorage; } catch (_) { storage = null; }
  let dialog = null;
  let timer = null;
  let ctl = null;

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = doc.createElement('dialog');
    dialog.className = 'acct-dialog no-print';
    dialog.setAttribute('aria-labelledby', 'acct-dlg-title');
    doc.body.appendChild(dialog);
    dialog.addEventListener('click', onClick);
    dialog.addEventListener('submit', onSubmit);
    dialog.addEventListener('change', e => {
      if (e.target.name === 'occ') {
        const more = dialog.querySelector(`[data-occ-more="${e.target.value}"]`); if (more) more.hidden = !e.target.checked;
        const c = dialog.querySelector('[data-occ-count]'); if (c) c.textContent = occT(ctl.getLang(), 'chosen', { n: dialog.querySelectorAll('input[name="occ"]:checked, input[data-occ-fixed]').length, m: ctl.getDialog()?.occ?.max || 5 });
      }
      if (e.target.matches('[data-occ-other]')) { const w = doc.getElementById(`${e.target.getAttribute('data-occ-other')}-ow`); if (w) w.hidden = !e.target.checked; }
      if (e.target.name === 'for_whom') { const f = dialog.querySelector('[data-acct-family]'); if (f) f.hidden = e.target.value !== 'family'; }
      if (e.target.matches('[data-acct-file]') && e.target.files && e.target.files[0]) {
        const file = e.target.files[0];
        // keep what the person already typed/ticked in the step-3 form across the re-render
        const decl = dialog.querySelector('form[data-acct-form="r3"] input[name="declaration"]');
        if (decl && ctl.getDialog()) ctl.getDialog().draft = { ...(ctl.getDialog().draft || {}), declaration: decl.checked };
        e.target.value = '';
        ctl.uploadDoc(file, e.target.getAttribute('data-occ'));
      }
    });
    // typed evidence survives every redraw (an upload, an error)
    dialog.addEventListener('input', e => { const f = e.target.closest('form[data-acct-form="cred"]'); if (f && e.target.name) ctl.occDraft(f.getAttribute('data-id'), e.target.name, e.target.value); });
    dialog.addEventListener('cancel', e => { e.preventDefault(); ctl.closeDialog(); });
    return dialog;
  }

  // V3 account menu (owner, 2026-12-15): signed in, the site header gets the
  // same profile button as the dashboard; everything about the account opens
  // from it
  function headerMenu(state, L) {
    const nav = doc.querySelector('.app-nav');
    if (!nav) return;
    let slot = nav.querySelector('[data-pm-slot]');
    const acc = state.view === 'in' ? state.account : null;
    if (!acc) { if (slot) slot.remove(); doc.body?.classList.remove('pm-signed'); return; }
    if (!slot) { slot = doc.createElement('div'); slot.setAttribute('data-pm-slot', ''); slot.className = 'pm-slot no-print'; nav.appendChild(slot); wireProfileMenu({ doc }); }
    const keep = pmFocusKey(doc.activeElement);
    slot.innerHTML = profileMenuHtml({ L, account: acc, name: acc.profile?.display_name || '', status: statusLine(acc, L),
      badge: acc.premium?.active ? '⭐ Premium' : '', open: menuOpen() });
    if (keep) slot.querySelector(keep)?.focus({ preventScroll: true });
    doc.body?.classList.add('pm-signed');
  }

  const ui = {
    render(state, focus) {
      const L = ctl ? ctl.getLang() : acctLang(lang);
      root.setAttribute('lang', L); root.setAttribute('dir', L === 'ar' ? 'rtl' : 'ltr');
      root.innerHTML = renderBox(state, L);
      headerMenu(state, L);
      if (focus) root.querySelector(focus === 'code' ? '#acct-code' : '#acct-email')?.focus();
      if (timer) { clearInterval(timer); timer = null; }
      if (state.view === 'code' && state.resendAt > Date.now()) {
        timer = setInterval(() => {
          const left = state.resendAt - Date.now();
          const t = root.querySelector('[data-acct-timer]'); const b = root.querySelector('[data-acct-act="resend"]');
          if (t) { t.textContent = acctT(ctl.getLang(), 'resendIn', { t: clock(Math.max(0, left)) }); t.hidden = left <= 0; }
          if (b) b.hidden = left > 0;
          if (left <= 0) { clearInterval(timer); timer = null; }
        }, 1000);
      }
    },
    renderDialog(dlg, account) {
      const d = ensureDialog();
      if (!dlg) {
        if (d.open) {
          d.close();
          // the box was re-rendered meanwhile, so the native focus return has no
          // target: put keyboard focus back on the box's main button
          (root.querySelector('[data-acct-act="open"]') || root.querySelector('input,button'))?.focus();
        }
        return;
      }
      const L = ctl.getLang();
      d.setAttribute('lang', L); d.setAttribute('dir', L === 'ar' ? 'rtl' : 'ltr');
      const keepId = dlg.occ && d.contains(doc.activeElement) ? doc.activeElement.id : null;
      const at = d.scrollTop;
      const ticked = dlg.occ && !dlg.draft ? d.querySelector('form[data-acct-form="r3"] input[name="declaration"]') : null;
      if (ticked) dlg.draft = { declaration: ticked.checked };
      d.innerHTML = renderDialog(dlg, account, L);
      if (!d.open) { if (typeof d.showModal === 'function') d.showModal(); else d.setAttribute('open', ''); }
      // the occupations screens are long: go where the action was, never jump to the first field
      if (dlg.focus) { const f = d.querySelector(dlg.focus); dlg.focus = null; if (f) { f.focus(); return; } }
      if (dlg.occ && (dlg.step !== 2 && dlg.step !== 4 && dlg.step !== 5)) {
        d.scrollTop = at;
        const k = keepId && doc.getElementById(keepId);
        const err = d.querySelector('.pr-msg--err');
        if (k && k !== d && !k.disabled) k.focus({ preventScroll: true }); else if (!err) d.querySelector('.acct-title')?.focus({ preventScroll: true });
        if (err) err.scrollIntoView({ block: 'nearest' });
        return;
      }
      (d.querySelector('.pr-msg--err') ? d.querySelector('input,select,button[type=submit]') : d.querySelector('input,select') || d.querySelector('.acct-title'))?.focus?.();
    },
  };

  function onSubmit(e) {
    const form = e.target.closest('form');
    if (!form) return;
    e.preventDefault();
    const name = form.getAttribute('data-acct-form');
    if (name === 'email') return ctl.request(form.elements.email.value);
    if (name === 'code') return ctl.confirm(form.elements.code.value);
    if (name === 'delete') return ctl.deleteConfirm(form.elements.code.value, form.elements.cancelAck ? form.elements.cancelAck.checked : undefined);
    if (['cred', 'specs', 'occ-add'].includes(name)) return ctl.saveOccForm(name, new FormData(form), form.getAttribute('data-id'), form.getAttribute('data-code'));
    return ctl.save(name, new FormData(form));
  }
  function onClick(e) {
    const btn = e.target.closest('[data-acct-act]');
    if (!btn) return;
    const act = btn.getAttribute('data-acct-act');
    const id = btn.getAttribute('data-id');
    const map = {
      resend: () => ctl.resend(), other: () => ctl.other(), open: () => ctl.openDialog(),
      signout: () => ctl.signOut(), 'signout-all': () => ctl.signOutAll(),
      close: () => ctl.closeDialog(), later: () => ctl.closeDialog(), back: () => ctl.back(),
      start: () => ctl.start(btn.getAttribute('data-kind')), edit: () => ctl.edit(), fix: () => ctl.fix(),
      pay: () => { ctl.closeDialog(); hooks.onPay && hooks.onPay(); },
      renew: () => { ctl.closeDialog(); hooks.onRenew && hooks.onRenew(); },
      planner: () => { ctl.closeDialog(); hooks.onPlanner && hooks.onPlanner(); },
      'pro-pay': () => ctl.proPay(),
      'doc-remove': () => ctl.removeDoc(Number(btn.getAttribute('data-id'))),
      occupations: () => ctl.openOccupations(), 'occ-retry': () => ctl.occRetry(), 'occ-cancel': () => ctl.occOpen(null),
      'occ-cred': () => ctl.occOpen(`cred:${id}`, `#occ-document_id-${id}`), 'occ-edit': () => ctl.occOpen(`edit:${id}`), 'occ-remove': () => ctl.occOpen(`remove:${id}`, `#occ-remove-yes-${id}`),
      'occ-open-add': () => ctl.occOpen('add', '#occ-add-sel'), 'occ-submit': () => ctl.occDo('submit', id), 'occ-withdraw': () => ctl.occDo('withdraw', id),
      'occ-remove-yes': () => ctl.occDo('remove', id), 'occ-cred-remove': () => ctl.occDo('cred_remove', id),
      data: () => ctl.openData(), export: () => ctl.exportData(), 'delete-send': () => ctl.deleteSend(),
    };
    if (map[act]) { e.preventDefault(); map[act](); }
  }
  root.addEventListener('submit', onSubmit);
  root.addEventListener('click', onClick);

  ctl = createAccount({ lang, fetch: (u, o) => win.fetch(u, o), storage, ui,
    hooks: {
      onRedirect: url => win.location.assign(url),
      // GDPR export: a local file made in the browser (nothing is uploaded anywhere)
      onDownload: (text, filename) => {
        const url = win.URL.createObjectURL(new win.Blob([text], { type: 'application/json' }));
        const a = doc.createElement('a'); a.href = url; a.download = filename; a.rel = 'noopener';
        doc.body.appendChild(a); a.click(); a.remove();
        win.setTimeout(() => win.URL.revokeObjectURL(url), 1000);
      },
      ...hooks,
    } });
  const params = new URLSearchParams(win.location?.search || '');
  const back = params.get('pro');
  // ?acct=edit: the dashboard's "Edit" link opens the profile questionnaire here
  // ?acct=data / ?acct=signout: the account menu's "My data" and "Sign out" (any page links here)
  const wantsEdit = params.get('acct') === 'edit';
  const wants = wantsEdit ? 'edit' : params.get('acct');
  ctl.init().then(() => {
    if (back === 'success' && ctl.state.view === 'in') ctl.notePaid();
    if (['edit', 'data', 'signout', 'occupations'].includes(wants)) {
      try { const u = new win.URL(win.location.href); u.searchParams.delete('acct'); win.history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (_) { /* old browser */ }
      if (ctl.state.view !== 'in') return;
      if (wants === 'edit') {
        if (String(ctl.state.account?.next?.screen || '').startsWith('dashboard-') && ctl.state.account?.profile?.kind !== 'pro') ctl.edit();
        else ctl.openDialog();
      }
      if (wants === 'occupations') { if (hasOcc(ctl.state.account) && ['pending', 'verified'].includes(ctl.state.account.pro?.status)) ctl.openOccupations(); else ctl.openDialog(); }
      if (wants === 'data') ctl.openData();
      if (wants === 'signout') ctl.signOut();
    }
  });
  return ctl;
}
