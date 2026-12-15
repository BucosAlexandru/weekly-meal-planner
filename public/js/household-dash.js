// public/js/household-dash.js — V3 household page (/cont/gospodarie/), plan
// phase E (E1 invitations · E2 portions and "who cooks" · E3 shared list ·
// E4 Saturday vote), from the approved mockup
// docs/mockups/v3/dashboard-gospodarie.html (10.12.2026).
//
// Everything shared lives on the server (/api/household → database functions
// that check the caller; see docs/autonomous/reports/staged/V3-E1). The page
// keeps nothing private of its own: it asks again every few seconds whether
// anything changed (one number) and redraws when it did. An invitation link
// carries its secret after "#i=" (never sent in an address to any server); the
// page moves it out of the address bar at once and keeps it in this tab only.
import { ACCT_SESSION_KEY, VERIFY_ENDPOINT, ACCOUNT_ENDPOINT, esc, boxSectionHtml, mountAccount } from './account.js';
import { acctLang, ACCT_LANGS } from './account-strings.js';
import { profileMenuHtml, siteLinksHtml, menuOpen, wireProfileMenu, pmFocusKey } from './profile-menu.js';
import { hhT } from './household-strings.js';
import {
  weekOf, voteWeekFor, portionsFor, portionFactor, slotMap, planPayload, standings, listGroups, inviteFromHash, inviteLink,
  SLOT_IDS, VOTE_SLOT, MAX_CHILDREN, POLL_MS, POLL_CANDIDATES,
} from './household-core.js';
import { parsePlan, recipeName, recipeHref, money, dayOfWeek, needsBudget, withBudgetDefaults } from './dashboard-core.js';
import { findRecipeByStoredRef } from './recipe-lookup.js';
import { isMainMealCandidate } from './meal-category.js';
import { normalizeLayout, moveSection, dropSection, toggleFold, canMove, readLayout, saveLayout, LAYOUT_KEY, DEFAULT_LAYOUT } from './household-layout.js';

export const HH_ENDPOINT = '/api/household';
export const INVITE_KEY = 'mp:hh-invite';   // sessionStorage: this tab only
const LANG_NAMES = { ro: 'Română', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', ru: 'Русский', ar: 'العربية', zh: '中文', ja: '日本語', hi: 'हिन्दी', tr: 'Türkçe', it: 'Italiano', ko: '한국어' };

// ── small formatting helpers ────────────────────────────────────────────────
const loc = L => acctLang(L);
const fmtDate = (d, L, o) => { try { return new Date(d).toLocaleDateString(loc(L), o); } catch (_) { return new Date(d).toISOString().slice(0, 10); } };
const fmtNum = (n, L) => { try { return Number(n).toLocaleString(loc(L)); } catch (_) { return String(n); } };
const initials = name => String(name || '').trim().split(/\s+/).slice(0, 2).map(w => [...w][0] || '').join('').toUpperCase() || '?';
const moneyText = (ron, L) => { const m = money(ron, L); return m.cur === 'RON' ? `${fmtNum(m.amount, L)} RON` : `€${fmtNum(m.amount, L)}`; };
/** "2 min ago", "yesterday"… in the page language (Intl, no strings). */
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
/** "Friday, 20:00" in the page language. */
export function whenText(iso, L) {
  try { return new Date(iso).toLocaleString(loc(L), { weekday: 'long', hour: '2-digit', minute: '2-digit' }); } catch (_) { return String(iso); }
}

// ── the model ───────────────────────────────────────────────────────────────
/** Which screen to show (pure; tested). */
export function hhPageState({ status, hh, account, token, preview }) {
  if (status === 404) return 'notEnabled';
  if (status === 401) return token ? 'invite' : 'signedOut';
  if (status !== 200 || !hh) return 'error';
  if (token && preview) return 'invite';
  if (!hh.household) return account?.premium?.active ? 'create' : 'needPremium';
  return 'ok';
}

/** Resolve the server's household state for the page (pure; tested). */
export function buildHh({ L, hh, corpus = [], now = new Date() }) {
  const h = hh.household;
  const members = hh.members || [];
  const byId = new Map(members.map(m => [m.user_id, m]));
  const slots = slotMap(hh.slots);
  const meals = SLOT_IDS.map(id => {
    const s = slots[id];
    const recipe = s.recipe_ref ? findRecipeByStoredRef({ recipeId: s.recipe_ref }, corpus, { strictId: true }) : null;
    const text = recipe ? recipeName(recipe, L) : (s.label || '');
    const portions = portionsFor(members, s.absent, h.children);
    const cost = recipe && recipe.costRon != null ? recipe.costRon * portionFactor(portions.total, recipe.servings) : null;
    return { id, day: Number(id[1]), meal: id[2] === 'l' ? 'lunch' : 'dinner', slot: s, recipe, text, portions, cost,
      cook: s.cook_id ? byId.get(s.cook_id) || null : null, away: (s.absent || []).map(u => byId.get(u)).filter(Boolean) };
  });
  const planned = meals.filter(x => x.text);
  const priced = planned.filter(x => x.cost != null);
  const list = hh.list || [];
  const lastChecked = list.filter(x => x.checked && x.checked_at).sort((a, b) => Date.parse(b.checked_at) - Date.parse(a.checked_at))[0] || null;
  const vw = voteWeekFor(now);
  const poll = (hh.polls || []).find(p => p.week === vw) || null;
  return {
    h, members, byId, me: byId.get(h.me) || null, isAdmin: h.my_role === 'admin', active: !!h.active,
    meals, today: dayOfWeek(now), planned: planned.length,
    costRon: priced.reduce((a, x) => a + x.cost, 0), unpriced: planned.length - priced.length,
    list, listDone: list.filter(x => x.checked).length, lastChecked,
    voteWeek: vw, poll, invites: hh.invites || [],
  };
}

// ── render (pure: model → HTML; tested in Node) ─────────────────────────────
const btn = (L, act, key, { cls = 'o', attrs = '', disabled = false, vars } = {}) =>
  `<button type="button" class="d-btn ${cls}" data-hh-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${esc(hhT(L, key, vars))}</button>`;

function header(m) {
  const L = m.L;
  const langOpts = ACCT_LANGS.map(c => `<option value="${c}"${c === L ? ' selected' : ''}>${esc(LANG_NAMES[c])}</option>`).join('');
  const hv = m.state === 'ok' ? m.hhv : null;   // household facts only on the household screen
  const meName = hv?.me?.display_name || m.account?.profile?.display_name || '';
  // V3 account menu (owner, 2026-12-15): one profile button; the household's
  // own sections are on the page itself
  const me = profileMenuHtml({ L, account: m.account, current: 'household', name: meName,
    status: hv?.active ? hhT(L, 'premiumFamily') : '', badge: m.account?.premium?.active ? '⭐ Premium' : '', open: menuOpen() });
  return `<a class="d-skip" href="#hh-main">${esc(hhT(L, 'skip'))}</a>`
    + `<header class="d-hdr"><a class="d-brand" href="/${L}/">🥗 Meal-Planner<small>.ro</small></a>${siteLinksHtml(L)}`
    + `<span class="d-sp"></span><label class="d-lang"><span class="pr-sr">${esc(hhT(L, 'langLabel'))}</span><select data-hh-lang>${langOpts}</select></label>${me}</header>`;
}

const SECTIONS = ['hh-today', 'hh-plan', 'hh-vote', 'hh-list', 'hh-members', 'hh-invite'];
/** The message of the last action: inside the section it came from (so it is seen where the person is), else at the top. */
function flash(m, at = null) {
  const msg = m.ui?.msg;
  const here = msg && (at ? msg.at === at : !SECTIONS.includes(msg.at));
  const p = here ? `<p class="pr-msg pr-msg--${msg.kind === 'ok' ? 'ok' : 'err'}" role="${msg.kind === 'ok' ? 'status' : 'alert'}">${esc(hhT(m.L, msg.key, msg.vars))}</p>` : '';
  return at ? (p ? `<div class="hh-msg">${p}</div>` : '') : `<div class="hh-live">${p}</div>`;
}

// ── sections the person can arrange (owner, 2026-12-15) ─────────────────────
// Every section: its title is a button that folds it to the title; in
// "arrange" mode the title row also gets up / down / other-column buttons and
// the section can be dragged with a mouse. Arrangement: household-layout.js.
const lay = m => m.layout || DEFAULT_LAYOUT;
const folded = (m, id) => lay(m).folded.includes(id);
function secOpen(m, id, cls = '', focusable = true) {
  const arrange = !!m.ui?.arrange;
  return `<section class="d-sec${cls ? ` ${cls}` : ''}${folded(m, id) ? ' hh-folded' : ''}" id="${id}" aria-labelledby="${id}-h"${focusable ? ' tabindex="-1"' : ''} data-hh-sec="${id}"${arrange ? ' draggable="true"' : ''}>`;
}
function secHead(m, id, icon, title, extra = '') {
  const L = m.L;
  const isFolded = folded(m, id);
  const fold = `<h2 id="${id}-h"><button type="button" class="hh-fold" data-hh-act="fold" data-sec="${id}" aria-expanded="${!isFolded}" aria-controls="${id}" title="${esc(hhT(L, isFolded ? 'layUnfold' : 'layFold', { name: title }))}"><span>${esc(title)}</span><span class="hh-chev" aria-hidden="true"></span></button></h2>`;
  let tools = '';
  if (m.ui?.arrange) {
    const present = m.present || [];
    const b = (act, key, sym, dir) => {
      const off = dir && !canMove(lay(m), id, dir, present);
      return `<button type="button" class="hh-lay" data-hh-act="${act}" data-sec="${id}" aria-label="${esc(hhT(L, key, { name: title }))}" title="${esc(hhT(L, key, { name: title }))}"${off ? ' aria-disabled="true"' : ''}>${sym}</button>`;
    };
    tools = `<span class="hh-laytools"><span class="hh-grip" aria-hidden="true" title="${esc(hhT(L, 'layDrag', { name: title }))}">⠿</span>`
      + b('lay-up', 'layUp', '↑', 'up') + b('lay-down', 'layDown', '↓', 'down') + b('lay-other', 'layOther', '⇄', null) + `</span>`;
  }
  return `<div class="d-sh"><span class="ic" aria-hidden="true">${icon}</span>${fold}${isFolded || m.ui?.arrange ? '' : extra}${tools}</div>`;
}
function layoutBar(m) {
  const L = m.L;
  const on = !!m.ui?.arrange;
  return `<div class="hh-laybar${on ? ' on' : ''}"><button type="button" class="d-btn ${on ? 'p' : 'o'} hh-arrange" data-hh-act="arrange" aria-pressed="${on}">${on ? '✓ ' : '⇅ '}${esc(hhT(L, on ? 'layDone' : 'layArrange'))}</button>`
    + (on ? `<p class="d-small hh-layhint">${esc(hhT(L, 'layHint'))}</p>${btn(L, 'lay-reset', 'layReset')}` : '')
    + `<p class="pr-sr" role="status" id="hh-lay-live">${m.ui?.layMsg ? esc(hhT(L, m.ui.layMsg.key, m.ui.layMsg.vars)) : ''}</p></div>`;
}

function message(m, key, action = '', extra = '') {
  return `<main id="hh-main" class="d-msg" tabindex="-1"><h1>${esc(hhT(m.L, 'pageTitle'))}</h1><p role="status">${esc(hhT(m.L, key))}</p>${action}${extra}</main>`;
}

function signInBox(m) {
  // the account box (same sign-in as the homepage: email + 6-digit code)
  return `<div class="hh-signin">${boxSectionHtml(m.L)}</div>`;
}

function inviteScreen(m) {
  const L = m.L;
  const p = m.preview || { status: 'unknown' };
  const signedIn = !!m.account;
  const title = p.status === 'ok' && p.household_name
    ? (p.inviter ? hhT(L, 'inviteTitle', { inviter: p.inviter, name: p.household_name }) : hhT(L, 'inviteTitleNoInviter', { name: p.household_name }))
    : hhT(L, 'inviteTitleGeneric');
  let body;
  if (p.status !== 'ok') {
    const key = p.status === 'limited' ? 'rate_limited' : `invite_${['expired', 'used', 'revoked'].includes(p.status) ? p.status : 'unknown'}`;
    body = `<p class="pr-msg pr-msg--err" role="alert">${esc(hhT(L, key))}</p>`
      + `<div class="hh-row">${btn(L, 'invite-dismiss', 'continueBtn', { cls: 'p' })}</div>`;
  } else if (!signedIn) {
    body = `<p>${esc(hhT(L, 'inviteText'))}</p>${p.for_email ? `<p class="d-small">✉️ ${esc(hhT(L, 'inviteForEmail'))}</p>` : ''}`
      + `<p class="d-small"><b>${esc(hhT(L, 'inviteSignIn'))}</b></p>${signInBox(m)}`;
  } else {
    const name = m.ui?.joinName ?? (m.account?.profile?.display_name || '');
    const err = m.ui?.joinError ? `<p class="pr-msg pr-msg--err" role="alert">${esc(hhT(L, m.ui.joinError))}</p>` : '';
    body = `<p>${esc(hhT(L, 'inviteText'))}</p>${err}`
      + `<form class="hh-form" data-hh-form="accept"><label for="hh-join-name">${esc(hhT(L, 'yourName'))}</label>`
      + `<input id="hh-join-name" name="display_name" data-hh-keep maxlength="40" required autocomplete="nickname" value="${esc(name)}" dir="auto">`
      + `<div class="hh-row"><button type="submit" class="d-btn p"${m.ui?.busy ? ' disabled' : ''}>${esc(hhT(L, m.ui?.busy ? 'working' : 'acceptBtn'))}</button>${btn(L, 'invite-dismiss', 'declineBtn')}</div></form>`
      + `<p class="d-small">🔒 ${esc(hhT(L, 'privacyNote'))}</p>`;
  }
  return `<main id="hh-main" class="d-msg hh-invite" tabindex="-1"><p class="d-eyebrow">✉️ ${esc(hhT(L, 'inviteEyebrow'))}</p><h1 dir="auto">${esc(title)}</h1>${body}</main>`;
}

function createScreen(m) {
  const L = m.L;
  const d = m.ui?.draft || {};
  return `<main id="hh-main" class="d-msg hh-create" tabindex="-1"><h1>${esc(hhT(L, 'createTitle'))}</h1><p>${esc(hhT(L, 'createText'))}</p>`
    + `<form class="hh-form" data-hh-form="create">`
    + `<label for="hh-name">${esc(hhT(L, 'hhName'))}</label><input id="hh-name" name="name" data-hh-keep maxlength="60" required value="${esc(d.name ?? hhT(L, 'hhNameDefault'))}" dir="auto">`
    + `<label for="hh-myname">${esc(hhT(L, 'yourName'))}</label><input id="hh-myname" name="display_name" data-hh-keep maxlength="40" required autocomplete="nickname" value="${esc(d.display_name ?? (m.account?.profile?.display_name || ''))}" dir="auto">`
    + `<label for="hh-kids">${esc(hhT(L, 'childrenLabel'))}</label><input id="hh-kids" name="children" data-hh-keep type="number" inputmode="numeric" min="0" max="${MAX_CHILDREN}" value="${esc(String(d.children ?? (m.account?.profile?.children ?? 0)))}">`
    + `<p class="d-small">${esc(hhT(L, 'childrenHint'))}</p>`
    + `<button type="submit" class="d-btn p"${m.ui?.busy ? ' disabled' : ''}>${esc(hhT(L, m.ui?.busy ? 'working' : 'createBtn'))}</button></form>`
    + `<p class="d-small">🔜 ${esc(hhT(L, 'later3b'))}</p></main>`;
}

function band(m) {
  const L = m.L;
  const v = m.hhv;
  const dinner = v.meals.find(x => x.day === v.today && x.meal === 'dinner');
  const dateTxt = fmtDate(m.now, L, { weekday: 'long', day: 'numeric', month: 'long' });
  const hello = hhT(L, 'hello', { name: v.me?.display_name || '' });
  const line = !dinner?.text ? hhT(L, 'noDinner') : !dinner.cook ? hhT(L, 'nobodyCooks') : dinner.cook.user_id === v.h.me ? hhT(L, 'youCookToday') : hhT(L, 'cooksToday', { cook: dinner.cook.display_name });
  const people = hhT(L, 'atTable', { a: fmtNum(v.members.length, L), c: fmtNum(v.h.children, L) });
  return `<section class="d-band" aria-labelledby="hh-h1"><div class="d-band-in"><div>`
    + `<p class="d-eyebrow" dir="auto">${esc(v.h.name)} · ${esc(dateTxt)}</p><h1 id="hh-h1" dir="auto">${esc(hello)} ${esc(line)}</h1>`
    + `<p class="d-prof">${esc(people)}</p></div><div class="d-acts">`
    + (v.isAdmin ? `<a class="d-btn p" href="#hh-invite" data-hh-act="invite-open">👋 ${esc(hhT(L, 'inviteMember'))}</a>` : '')
    + `<a class="d-btn o" href="/${L}/#planner-heading">📅 ${esc(hhT(L, 'openPlanner'))}</a></div></div>`
    + (!v.active ? `<p class="pr-msg pr-msg--err hh-ro" role="status">${esc(hhT(L, 'readOnly'))}</p>` : '')
    + (m.offline ? `<p class="pr-msg pr-msg--err hh-ro" role="status">${esc(hhT(L, 'offline'))}</p>` : '')
    + `</section>`;
}

function kpis(m) {
  const L = m.L;
  const v = m.hhv;
  const dinner = v.meals.find(x => x.day === v.today && x.meal === 'dinner');
  const away = dinner ? dinner.away.map(a => a.display_name) : [];
  const total = v.list.length;
  const pct = total ? Math.round((v.listDone / total) * 100) : 0;
  const last = v.lastChecked ? hhT(L, 'kListLast', { name: v.byId.get(v.lastChecked.checked_by)?.display_name || hhT(L, 'someone'), when: relTime(v.lastChecked.checked_at, L, m.now.getTime()) }) : hhT(L, 'kListLive');
  const poll = v.poll;
  const votes = poll ? Number(poll.voters) || 0 : 0;
  const voteNote = !poll ? hhT(L, 'kNoVote') : poll.closed_at ? hhT(L, 'kVoteClosed') : hhT(L, 'kVoteCloses', { when: whenText(poll.closes_at, L) });
  const cost = v.planned ? `≈ ${moneyText(v.costRon, L)}` : '—';
  return `<section class="d-kpis" aria-label="${esc(hhT(L, 'kpisLabel'))}">`
    + `<div class="d-kpi"><b>${esc(dinner?.text ? fmtNum(dinner.portions.total, L) : '—')}</b><span>${esc(hhT(L, 'kPortions'))}</span><em dir="auto">${esc(!dinner?.text ? hhT(L, 'noDinnerShort') : away.length ? hhT(L, 'kAway', { names: away.join(', ') }) : hhT(L, 'kAllHere'))}</em></div>`
    + `<div class="d-kpi"><b>${esc(cost)}</b><span>${esc(hhT(L, 'kCost'))}</span><em>${esc(v.unpriced && v.planned ? hhT(L, 'kCostPartial', { n: fmtNum(v.unpriced, L) }) : hhT(L, 'kCostEst'))}</em></div>`
    + `<div class="d-kpi"><b>${esc(fmtNum(v.listDone, L))} <small>/ ${esc(fmtNum(total, L))}</small></b><span>${esc(hhT(L, 'kList'))}</span><div class="d-meter" aria-hidden="true"><i style="width:${pct}%"></i></div><em dir="auto">${esc(last)}</em></div>`
    + `<div class="d-kpi"><b>${esc(fmtNum(votes, L))}</b><span>${esc(hhT(L, 'kVotes'))}</span><em>${esc(voteNote)}</em></div></section>`;
}

function photo(m, r, cls) {
  const src = r && m.images ? m.images[String(r.id)] : null;
  return src ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="${cls} d-ph" aria-hidden="true">🍽️</span>`;
}
const av = (mem, me) => `<span class="hh-av${mem.user_id === me ? ' me' : ''}" aria-hidden="true">${esc(initials(mem.display_name))}</span>`;

function mealRow(m, x) {
  const L = m.L;
  const v = m.hhv;
  const kind = hhT(L, x.meal);
  const can = v.active && !m.offline;
  const meId = v.h.me;
  if (!x.text) return `<div class="d-meal empty"><span class="d-ph d-meal-img" aria-hidden="true">＋</span><div><p class="d-kind">${esc(kind)}</p><p class="d-name">${esc(hhT(L, 'emptyMeal'))}</p></div></div>`;
  const r = x.recipe;
  const chips = [];
  if (r?.time) chips.push(`<span class="rm t">⏱️ ${esc(hhT(L, 'min', { n: fmtNum(r.time, L) }))}</span>`);
  if (x.cost != null) chips.push(`<span class="rm c">💰 ~${esc(moneyText(x.cost, L))}</span>`);
  chips.push(`<span class="rm n">${esc(hhT(L, 'portions', { n: fmtNum(x.portions.total, L) }))}</span>`);
  // who is at the table: one toggle per adult (yourself always; everyone if admin)
  const toggles = v.members.map(mem => {
    const here = !x.away.some(a => a.user_id === mem.user_id);
    const mine = mem.user_id === meId;
    const allowed = can && (mine || v.isAdmin);
    // the name is constant ("Ana at the table"); aria-pressed says yes / no; the tooltip says what a press does
    const label = hhT(L, 'presentToggle', { name: mem.display_name });
    const tip = hhT(L, here ? 'presentAria' : 'awayAria', { name: mem.display_name });
    return `<button type="button" class="hh-pres${here ? ' on' : ''}" data-hh-act="present" data-slot="${x.id}" data-user="${esc(mem.user_id)}" data-present="${here ? 'false' : 'true'}" aria-pressed="${here}" aria-label="${esc(label)}" title="${esc(tip)}"${allowed ? '' : ' disabled'}>${esc(initials(mem.display_name))}</button>`;
  }).join('');
  const kids = v.h.children ? `<span class="hh-kids">${esc(hhT(L, 'kidsShort', { n: fmtNum(v.h.children, L) }))}</span>` : '';
  let cook;
  if (v.isAdmin && can) {
    const opts = [`<option value="">${esc(hhT(L, 'nobody'))}</option>`].concat(v.members.map(mem => `<option value="${esc(mem.user_id)}"${x.cook?.user_id === mem.user_id ? ' selected' : ''}>${esc(mem.display_name)}</option>`)).join('');
    cook = `<label class="hh-cooksel"><span>${esc(hhT(L, 'cookLabel'))}</span><select data-hh-cook="${x.id}">${opts}</select></label>`;
  } else {
    const who = x.cook ? (x.cook.user_id === meId ? hhT(L, 'youCook') : x.cook.display_name) : hhT(L, 'nobody');
    cook = `<span class="hh-cook">${esc(hhT(L, 'cooks', { name: who }))}</span>`
      + (can && !x.cook ? btn(L, 'cook', 'iCook', { attrs: ` data-slot="${x.id}" data-user="${esc(meId)}"` }) : '')
      + (can && x.cook?.user_id === meId ? btn(L, 'cook', 'notCook', { attrs: ` data-slot="${x.id}" data-user=""` }) : '');
  }
  const href = recipeHref(r, L);
  return `<div class="d-meal hh-meal">${photo(m, r, 'd-meal-img')}<div class="d-meal-b"><p class="d-kind">${esc(kind)}</p><p class="d-name" dir="auto">${esc(x.text)}</p>`
    + `<div class="d-chips">${chips.join('')}</div>`
    + `<div class="hh-table" role="group" aria-label="${esc(hhT(L, 'presence'))}"><span class="hh-lbl">${esc(hhT(L, 'presence'))}</span>${toggles}${kids}</div>`
    + `<div class="hh-cookrow">${cook}</div>`
    + (x.away.length ? `<p class="d-small">${esc(hhT(L, 'recalc'))}</p>` : '')
    + `</div>${href ? `<a class="d-btn o" href="${esc(href)}">${esc(hhT(L, 'viewRecipe'))}</a>` : ''}</div>`;
}

function todayCard(m) {
  const L = m.L;
  const v = m.hhv;
  return `${secOpen(m, 'hh-today', '', false)}${secHead(m, 'hh-today', '🍽️', hhT(L, 'today'), `<a href="#hh-plan">${esc(hhT(L, 'allPlan'))} <span aria-hidden="true">→</span></a>`)}${flash(m, 'hh-today')}`
    + v.meals.filter(x => x.day === v.today).map(x => mealRow(m, x)).join('') + `</section>`;
}

function planCard(m) {
  const L = m.L;
  const v = m.hhv;
  const can = v.active && !m.offline;
  const monday = new Date(`${m.week}T12:00:00`);
  const days = Array.from({ length: 7 }, (_, i) => {
    const n = i + 1;
    const d = new Date(monday); d.setDate(monday.getDate() + i);
    const isToday = n === v.today;
    const rows = v.meals.filter(x => x.day === n).map(x => {
      const cook = x.cook ? `<span class="hh-av sm${x.cook.user_id === v.h.me ? ' me' : ''}" title="${esc(hhT(L, 'cooks', { name: x.cook.display_name }))}" aria-label="${esc(hhT(L, 'cooks', { name: x.cook.display_name }))}">${esc(initials(x.cook.display_name))}</span>` : '';
      const vote = x.id === VOTE_SLOT && v.poll && !v.poll.closed_at && v.voteWeek === m.week ? `<small>${esc(hhT(L, 'byVote'))}</small>` : '';
      return `<li class="hh-pl"><span class="d-kind">${esc(hhT(L, x.meal))}</span><span class="hh-pl-n" dir="auto">${esc(x.text || '—')}${x.text ? `<small>${esc(hhT(L, 'portions', { n: fmtNum(x.portions.total, L) }))}${x.recipe?.time ? ` · ${esc(hhT(L, 'min', { n: fmtNum(x.recipe.time, L) }))}` : ''}</small>` : ''}${vote}</span>${cook}</li>`;
    }).join('');
    return `<li class="hh-day${isToday ? ' today' : ''}"${isToday ? ' aria-current="date"' : ''}><div class="d-dh"><b>${esc(isToday ? hhT(L, 'today') : fmtDate(d, L, { weekday: 'short', day: 'numeric' }))}</b></div><ul class="hh-pls">${rows}</ul></li>`;
  }).join('');
  const confirm = m.ui?.confirm?.kind === 'use-plan'
    ? `<div class="hh-confirm" role="group" aria-labelledby="hh-cf-plan" tabindex="-1" data-hh-confirm><p id="hh-cf-plan">${esc(hhT(L, 'useMyPlanConfirm'))}</p><div class="hh-row">${btn(L, 'use-plan-yes', 'useMyPlanYes', { cls: 'p', disabled: m.ui?.busy })}${btn(L, 'confirm-no', 'cancel')}</div></div>` : '';
  const tools = can ? `<div class="hh-tools">${btn(L, 'use-plan', 'useMyPlan', { disabled: !m.localPlanCount })}${!m.localPlanCount ? `<p class="d-small">${esc(hhT(L, 'noLocalPlan'))}</p>` : ''}</div>${confirm}` : '';
  return `${secOpen(m, 'hh-plan')}${secHead(m, 'hh-plan', '📅', hhT(L, 'planTitle'), `<a href="/${L}/#planner-heading">${esc(hhT(L, 'openPlanner'))} <span aria-hidden="true">→</span></a>`)}`
    + flash(m, 'hh-plan') + (v.planned ? `<ol class="hh-week" id="hh-week" data-hh-scroll>${days}</ol>` : `<div class="d-sb"><p class="d-muted">${esc(hhT(L, 'planEmpty'))}</p></div>`)
    + `<div class="d-sb hh-sb2">${tools}</div></section>`;
}

function voteCard(m) {
  const L = m.L;
  const v = m.hhv;
  const can = v.active && !m.offline;
  const p = v.poll;
  const head = secHead(m, 'hh-vote', '🗳️', hhT(L, 'voteTitle'));
  let body;
  if (p && !p.closed_at) {
    const rows = standings(p).map(c => {
      const r = findRecipeByStoredRef({ recipeId: c.ref }, m.corpus || [], { strictId: true });
      const name = r ? recipeName(r, L) : c.label;
      const mine = p.mine === c.ref;
      return `<li class="hh-cand${mine ? ' mine' : ''}"><span class="hh-cand-n" dir="auto"><b>${esc(name)}</b><small>${esc(hhT(L, 'votesN', { n: fmtNum(c.votes, L) }))}${r?.time ? ` · ${esc(hhT(L, 'min', { n: fmtNum(r.time, L) }))}` : ''}</small></span>`
        + (mine ? `<span class="hh-voted">${esc(hhT(L, 'voted'))}</span>` : btn(L, 'vote', 'voteBtn', { attrs: ` data-ref="${esc(c.ref)}" aria-label="${esc(hhT(L, 'voteAria', { name }))}"`, disabled: !can || m.ui?.busy }))
        + `</li>`;
    }).join('');
    body = `<p class="d-muted">${esc(hhT(L, 'voteHow'))} ${esc(hhT(L, 'voteCloses', { when: whenText(p.closes_at, L) }))}</p><ul class="d-list hh-cands">${rows}</ul>`
      + (v.isAdmin && can ? `<div class="hh-row">${btn(L, 'poll-close', 'voteClose', { disabled: m.ui?.busy })}</div>` : '');
  } else if (p && p.closed_at) {
    const i = p.winner ? p.candidates.indexOf(p.winner) : -1;
    const r = p.winner ? findRecipeByStoredRef({ recipeId: p.winner }, m.corpus || [], { strictId: true }) : null;
    const name = r ? recipeName(r, L) : (i >= 0 ? p.labels[i] : '');
    // owner, 2026-12-15: "a câștigat Sisig, ce este?" — say what the vote was,
    // show the winning dish (photo, where it is from, one line about it, the
    // recipe) and how everyone voted, not just a name
    const sat = new Date(`${p.week}T12:00:00`); sat.setDate(sat.getDate() + 5);
    const lead = `<p class="d-muted">${esc(hhT(L, 'voteDone', { date: fmtDate(sat, L, { day: 'numeric', month: 'long' }) }))}</p>`;
    if (!p.winner) {
      body = lead + `<p class="d-muted" dir="auto">${esc(hhT(L, 'voteNoWinner'))}</p>`;
    } else {
      const pick = (o) => (o && (o[L] || o.en || o.ro)) || '';
      const place = pick(r?.origin);
      let about = pick(r?.originText).trim();
      // the recipe pack keeps only the start of the text: end on a whole word, then …
      if (about && !/[.!?。！？।]$/.test(about)) { const cut = about.lastIndexOf(' '); about = (cut > 40 ? about.slice(0, cut) : about).replace(/[,;:\s]+$/, '') + '…'; }
      const href = r ? recipeHref(r, L) : '';
      const st = standings(p);
      const top = Math.max(1, ...st.map(c => c.votes));
      const res = st.map(c => {
        const cr = findRecipeByStoredRef({ recipeId: c.ref }, m.corpus || [], { strictId: true });
        const cn = cr ? recipeName(cr, L) : c.label;
        const won = c.ref === p.winner;
        return `<li class="hh-res${won ? ' won' : ''}"><span class="hh-res-n" dir="auto">${won ? '🏆 ' : ''}${esc(cn)}</span><span class="hh-res-v">${esc(hhT(L, 'votesN', { n: fmtNum(c.votes, L) }))}</span><span class="hh-bar" aria-hidden="true"><i style="width:${Math.round((c.votes / top) * 100)}%"></i></span></li>`;
      }).join('');
      body = lead + `<p class="d-muted" dir="auto">${esc(hhT(L, 'voteWinner', { name }))}</p>`
        + `<div class="hh-win">${photo(m, r, 'hh-win-img')}<div class="hh-win-b"><p class="hh-win-badge">${esc(hhT(L, 'voteWinnerBadge'))}</p><p class="hh-win-n" dir="auto">${esc(name)}</p>`
        + `<p class="d-chips">${place ? `<span class="rm">🌍 ${esc(hhT(L, 'voteFrom', { place }))}</span>` : ''}${r?.time ? `<span class="rm t">⏱️ ${esc(hhT(L, 'min', { n: fmtNum(r.time, L) }))}</span>` : ''}</p>`
        + (about ? `<p class="hh-win-about" dir="auto">${esc(about)}</p>` : '')
        + (href ? `<a class="d-btn o" href="${esc(href)}">${esc(hhT(L, 'viewRecipe'))}</a>` : '') + `</div></div>`
        + `<p class="hh-res-h">${esc(hhT(L, 'voteResults'))}</p><ul class="d-list hh-results">${res}</ul>`;
    }
  } else {
    const sug = m.ui?.suggest;
    if (sug && sug.length) {
      const rows = sug.map((r, i) => `<li class="hh-cand"><span class="hh-cand-n" dir="auto"><b>${esc(recipeName(r, L))}</b>${r.time ? `<small>${esc(hhT(L, 'min', { n: fmtNum(r.time, L) }))}</small>` : ''}</span>${btn(L, 'suggest-one', 'voteOther', { attrs: ` data-i="${i}"` })}</li>`).join('');
      body = `<p class="d-muted">${esc(hhT(L, 'voteSuggestLead'))}</p><ul class="d-list hh-cands">${rows}</ul><div class="hh-row">${btn(L, 'poll-start', 'voteStart', { cls: 'p', disabled: !can || m.ui?.busy })}${btn(L, 'suggest-cancel', 'cancel')}</div>`;
    } else {
      body = `<p class="d-muted">${esc(hhT(L, 'voteNone'))}</p>${can ? `<div class="hh-row">${btn(L, 'suggest', 'voteSuggest', { cls: 'p', disabled: !(m.corpus && m.corpus.length) })}</div>` : ''}`;
    }
  }
  return `${secOpen(m, 'hh-vote')}${head}<div class="d-sb">${flash(m, 'hh-vote')}${body}</div></section>`;
}

function listCard(m) {
  const L = m.L;
  const v = m.hhv;
  const can = v.active && !m.offline;
  const groups = listGroups(v.list);
  const aisle = a => (!a ? hhT(L, 'otherAisle') : a.startsWith('cat:') ? (m.aisleName?.(a.slice(4)) || hhT(L, 'otherAisle')) : a);
  const rows = groups.map(g => `<p class="d-aisle" dir="auto">${esc(aisle(g.aisle))}</p><ul class="d-items hh-items">${g.rows.map(it => {
    const who = it.checked ? v.byId.get(it.checked_by)?.display_name || hhT(L, 'someone') : '';
    const aria = hhT(L, it.checked ? 'uncheckAria' : 'checkAria', { name: it.label });
    return `<li class="${it.checked ? 'done' : ''}"><button type="button" class="hh-check" data-hh-act="check" data-id="${it.id}" data-checked="${it.checked ? 'false' : 'true'}" aria-pressed="${it.checked}" aria-label="${esc(aria)}"${can ? '' : ' disabled'}>${it.checked ? '✓' : ''}</button>`
      + `<span class="hh-it" dir="auto">${esc(it.label)}${it.checked ? `<small>${esc(hhT(L, 'checkedBy', { name: who, when: relTime(it.checked_at, L, m.now.getTime()) }))}</small>` : ''}</span>`
      + (it.qty ? `<em dir="auto">${esc(it.qty)}</em>` : '')
      + (can ? `<button type="button" class="hh-x" data-hh-act="remove-item" data-id="${it.id}" aria-label="${esc(hhT(L, 'removeItem', { name: it.label }))}">×</button>` : '')
      + `</li>`;
  }).join('')}</ul>`).join('');
  const add = can ? `<form class="hh-add" data-hh-form="add"><label class="pr-sr" for="hh-add-label">${esc(hhT(L, 'addItem'))}</label><input id="hh-add-label" name="label" data-hh-keep maxlength="80" required placeholder="${esc(hhT(L, 'addItem'))}" dir="auto">`
    + `<label class="pr-sr" for="hh-add-qty">${esc(hhT(L, 'addQty'))}</label><input id="hh-add-qty" name="qty" data-hh-keep maxlength="40" placeholder="${esc(hhT(L, 'addQty'))}" dir="auto">`
    + `<button type="submit" class="d-btn p"${m.ui?.busy ? ' disabled' : ''}>➕ ${esc(hhT(L, 'addBtn'))}</button></form>` : '';
  const tools = `<div class="hh-row hh-listtools">${can ? btn(L, 'from-plan', 'fromPlan', { disabled: !v.planned || m.ui?.busy }) : ''}${can && v.listDone ? btn(L, 'clear-checked', 'clearChecked', { disabled: m.ui?.busy }) : ''}${v.list.length ? btn(L, 'print', 'printList') : ''}</div>`;
  return `${secOpen(m, 'hh-list', 'hh-listsec')}${secHead(m, 'hh-list', '🛒', hhT(L, 'listTitle'))}<div class="d-sb">${flash(m, 'hh-list')}`
    // the list scrolls inside its own box (owner, 2026-12-15: it must end somewhere, not run on forever)
    + (v.list.length ? `<p class="d-prog"><b>${esc(hhT(L, 'listProgress', { done: fmtNum(v.listDone, L), total: fmtNum(v.list.length, L) }))}</b></p>${add}<div class="hh-scroll" id="hh-list-scroll" data-hh-scroll tabindex="0" role="region" aria-label="${esc(hhT(L, 'listItems'))}">${rows}</div>` : `<p class="d-muted">${esc(hhT(L, 'listEmpty'))}</p>${add}`)
    + tools + `<p class="d-small">🔄 ${esc(hhT(L, 'live'))}</p></div></section>`;
}

function inviteCard(m) {
  const L = m.L;
  const v = m.hhv;
  if (!v.isAdmin) return '';
  const can = v.active && !m.offline;
  const made = m.ui?.invite;
  let body;
  if (made) {
    const link = inviteLink(m.origin, made.token, L);
    const subject = hhT(L, 'mailSubject', { name: v.h.name });
    const mailBody = hhT(L, 'mailBody', { link });
    const mailto = `mailto:${made.email ? encodeURIComponent(made.email) : ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(mailBody)}`;
    body = `<p class="pr-msg pr-msg--ok" role="status">${esc(hhT(L, made.email ? 'inviteReadyEmail' : 'inviteReadyLink', { email: made.email || '' }))}</p>`
      + `<label for="hh-link">${esc(hhT(L, 'inviteLinkLabel'))}</label><input id="hh-link" class="hh-link" readonly value="${esc(link)}" data-hh-select>`
      + `<div class="hh-row">${btn(L, 'copy-link', 'copyLink', { cls: 'p' })}<a class="d-btn o" href="${esc(mailto)}">✉️ ${esc(hhT(L, 'sendEmail'))}</a>${m.canShare ? btn(L, 'share-link', 'share') : ''}${btn(L, 'invite-new', 'inviteAnother')}</div>`
      + `<p class="d-small">${esc(hhT(L, 'inviteOnce'))}</p>`;
  } else {
    body = can ? `<form class="hh-form" data-hh-form="invite"><label for="hh-inv-email">${esc(hhT(L, 'inviteEmail'))}</label>`
      + `<input id="hh-inv-email" name="email" type="email" data-hh-keep maxlength="254" autocomplete="off" inputmode="email" dir="ltr">`
      + `<p class="d-small">${esc(hhT(L, 'inviteHint'))}</p><button type="submit" class="d-btn p"${m.ui?.busy ? ' disabled' : ''}>${esc(hhT(L, m.ui?.busy ? 'working' : 'createInvite'))}</button></form>`
      : `<p class="d-muted">${esc(hhT(L, 'readOnlyShort'))}</p>`;
  }
  return `${secOpen(m, 'hh-invite')}${secHead(m, 'hh-invite', '👋', hhT(L, 'inviteMember'))}<div class="d-sb">${flash(m, 'hh-invite')}${body}</div></section>`;
}

function membersCard(m) {
  const L = m.L;
  const v = m.hhv;
  const meId = v.h.me;
  const cf = m.ui?.confirm;
  const rows = v.members.map(mem => {
    const mine = mem.user_id === meId;
    const tools = v.isAdmin && !mine ? `<span class="hh-mtools">${btn(L, 'role', mem.role === 'admin' ? 'makeMember' : 'makeAdmin', { attrs: ` data-user="${esc(mem.user_id)}" data-role="${mem.role === 'admin' ? 'member' : 'admin'}" aria-label="${esc(hhT(L, mem.role === 'admin' ? 'makeMemberAria' : 'makeAdminAria', { name: mem.display_name }))}"`, disabled: m.offline || m.ui?.busy })}${btn(L, 'remove-ask', 'removeMember', { attrs: ` data-user="${esc(mem.user_id)}" aria-label="${esc(hhT(L, 'removeMemberAria', { name: mem.display_name }))}"`, disabled: m.offline || m.ui?.busy })}</span>` : '';
    const confirm = cf?.kind === 'remove' && cf.user === mem.user_id
      ? `<div class="hh-confirm" role="group" aria-labelledby="hh-cf-rm" tabindex="-1" data-hh-confirm><p id="hh-cf-rm" dir="auto">${esc(hhT(L, 'removeConfirm', { name: mem.display_name }))}</p><div class="hh-row">${btn(L, 'remove-yes', 'removeYes', { cls: 'p', attrs: ` data-user="${esc(mem.user_id)}"`, disabled: m.ui?.busy })}${btn(L, 'confirm-no', 'cancel')}</div></div>` : '';
    return `<li class="hh-mem">${av(mem, meId)}<span class="hh-mem-t"><b dir="auto">${esc(mem.display_name)}${mine ? ` ${esc(hhT(L, 'you'))}` : ''}</b><small>${esc(hhT(L, 'ownAccount'))}</small></span><span class="hh-role${mem.role === 'admin' ? ' admin' : ''}">${esc(hhT(L, mem.role === 'admin' ? 'roleAdmin' : 'roleMember'))}</span>${tools}${confirm}</li>`;
  }).join('');
  const invites = v.isAdmin ? v.invites.map(i => `<li class="hh-mem pending"><span class="hh-av" aria-hidden="true">✉️</span><span class="hh-mem-t"><b dir="ltr">${esc(i.email || hhT(L, 'inviteLinkOnly'))}</b><small>${esc(hhT(L, 'expiresOn', { date: fmtDate(i.expires_at, L, { day: 'numeric', month: 'long' }) }))}</small></span><span class="hh-role">${esc(hhT(L, 'pending'))}</span>${btn(L, 'revoke', 'cancelInvite', { attrs: ` data-id="${esc(i.id)}" aria-label="${esc(hhT(L, 'cancelInviteAria', { who: i.email || hhT(L, 'inviteLinkOnly') }))}"`, disabled: m.offline || m.ui?.busy })}</li>`).join('') : '';
  const kids = `<li class="hh-mem"><span class="hh-av kid" aria-hidden="true">${esc(fmtNum(v.h.children, L))}</span><span class="hh-mem-t"><b>${esc(hhT(L, 'childrenRow', { n: fmtNum(v.h.children, L) }))}</b><small>${esc(hhT(L, 'childrenRowNote'))}</small></span>`
    + (v.isAdmin && v.active && !m.offline ? `<span class="hh-mtools">${btn(L, 'kids', 'minus', { attrs: ` data-d="-1" aria-label="${esc(hhT(L, 'kidsLess'))}"`, disabled: v.h.children <= 0 || m.ui?.busy })}${btn(L, 'kids', 'plus', { attrs: ` data-d="1" aria-label="${esc(hhT(L, 'kidsMore'))}"`, disabled: v.h.children >= MAX_CHILDREN || m.ui?.busy })}</span>` : '') + `</li>`;
  const onlyOne = v.members.length === 1;
  const leaveConfirm = cf?.kind === 'leave'
    ? `<div class="hh-confirm" role="group" aria-labelledby="hh-cf-lv" tabindex="-1" data-hh-confirm><p id="hh-cf-lv">${esc(hhT(L, onlyOne ? 'leaveLastConfirm' : 'leaveConfirm'))}</p><div class="hh-row">${btn(L, 'leave-yes', 'leaveYes', { cls: 'p', disabled: m.ui?.busy })}${btn(L, 'confirm-no', 'cancel')}</div></div>` : '';
  const rename = cf?.kind === 'rename'
    ? `<form class="hh-form hh-rename" data-hh-form="rename"><label for="hh-rn">${esc(hhT(L, 'yourName'))}</label><input id="hh-rn" name="display_name" data-hh-keep maxlength="40" required value="${esc(v.me?.display_name || '')}" dir="auto"><div class="hh-row"><button type="submit" class="d-btn p"${m.ui?.busy ? ' disabled' : ''}>${esc(hhT(L, 'save'))}</button>${btn(L, 'confirm-no', 'cancel')}</div></form>` : '';
  const hhName = cf?.kind === 'hh-name'
    ? `<form class="hh-form hh-rename" data-hh-form="hh-name"><label for="hh-nm">${esc(hhT(L, 'hhName'))}</label><input id="hh-nm" name="name" data-hh-keep maxlength="60" required value="${esc(v.h.name)}" dir="auto"><div class="hh-row"><button type="submit" class="d-btn p"${m.ui?.busy ? ' disabled' : ''}>${esc(hhT(L, 'save'))}</button>${btn(L, 'confirm-no', 'cancel')}</div></form>` : '';
  return `${secOpen(m, 'hh-members')}${secHead(m, 'hh-members', '👨‍👩‍👧‍👦', hhT(L, 'membersTitle'))}<div class="d-sb">${flash(m, 'hh-members')}`
    + `<ul class="d-list hh-mems">${rows}${invites}${kids}</ul>`
    + `<p class="d-small">🔜 ${esc(hhT(L, 'later3b'))}</p><p class="d-small">🔒 ${esc(hhT(L, 'privacyNote'))}</p>`
    + `<div class="hh-row hh-memtools">${btn(L, 'rename-open', 'renameMe', { disabled: m.offline })}${v.isAdmin && v.active ? btn(L, 'hhname-open', 'renameHh', { disabled: m.offline }) : ''}${btn(L, 'leave-ask', 'leave', { disabled: m.offline || m.ui?.busy })}</div>`
    + rename + hhName + leaveConfirm + `</div></section>`;
}

function statusCard(m) {
  const L = m.L;
  const v = m.hhv;
  return `<section class="d-plan"><span aria-hidden="true">⭐</span><div><b>${esc(hhT(L, 'premiumFamily'))}</b><span>${esc(hhT(L, v.active ? 'premiumActive' : 'premiumInactive'))}</span></div></section>`;
}

/** The whole page for a model (pure; tested). */
export function renderHousehold(m) {
  const L = m.L;
  const s = m.state;
  if (s === 'loading') return header(m) + message(m, 'loading');
  if (s === 'notEnabled') return header(m) + message(m, 'notEnabled', `<a class="d-btn p" href="/${L}/">${esc(hhT(L, 'backPlanner'))}</a>`);
  if (s === 'error') return header(m) + message(m, m.offline ? 'offlineLoad' : 'loadError', btn(L, 'retry', 'retry', { cls: 'p' }));
  if (s === 'signedOut') return header(m) + `<main id="hh-main" class="d-msg" tabindex="-1"><h1>${esc(hhT(L, 'signInTitle'))}</h1><p>${esc(hhT(L, 'signInText'))}</p>${signInBox(m)}</main>`;
  if (s === 'invite') return header(m) + flash(m) + inviteScreen(m);
  if (s === 'create') return header(m) + flash(m) + createScreen(m);
  if (s === 'needPremium') return header(m) + message(m, 'needPremium', `<a class="d-btn p" href="/${L}/#access-card">${esc(hhT(L, 'seePremium'))}</a>`, `<p class="d-small">${esc(hhT(L, 'gotInvite'))}</p>`);
  const cards = { 'hh-today': todayCard, 'hh-plan': planCard, 'hh-vote': voteCard, 'hh-list': listCard, 'hh-members': membersCard, 'hh-invite': inviteCard };
  const l = normalizeLayout(m.layout);
  const present = Object.keys(cards).filter(id => id !== 'hh-invite' || m.hhv.isAdmin);
  const mm = { ...m, layout: l, present };
  const col = c => l[c].filter(id => present.includes(id)).map(id => cards[id](mm)).join('');
  return header(m) + `<main id="hh-main" tabindex="-1">` + band(m) + flash(m) + `<div class="d-wrap">` + kpis(m) + layoutBar(mm)
    + `<div class="d-cols${m.ui?.arrange ? ' hh-arranging' : ''}"><div class="d-col" data-hh-col="a">${col('a')}</div>`
    + `<div class="d-col" data-hh-col="b">${col('b')}${statusCard(m)}</div></div></div></main>`;
}

// ── picking vote candidates (main meals only, distinct, with a photo first) ──
export function pickCandidates(corpus, n = POLL_CANDIDATES, rnd = Math.random, exclude = []) {
  const ex = new Set(exclude.map(String));
  const pool = (corpus || []).filter(r => r && typeof r.id === 'number' && !ex.has(String(r.id)) && isMainMealCandidate(r));
  const out = [];
  const taken = new Set();
  while (out.length < n && taken.size < pool.length) {
    const r = pool[Math.floor(rnd() * pool.length)];
    if (taken.has(r.id)) continue;
    taken.add(r.id);
    out.push(r);
  }
  return out;
}

// ── the live page ───────────────────────────────────────────────────────────
export function mountHousehold({ win = window, doc = document } = {}) {
  const root = doc.getElementById('hh-root');
  if (!root) return null;
  wireProfileMenu({ doc });
  const storage = (() => { try { return win.localStorage; } catch (_) { return null; } })();
  const tabStore = (() => { try { return win.sessionStorage; } catch (_) { return null; } })();
  const read = k => { try { return storage ? storage.getItem(k) : null; } catch (_) { return null; } };
  const qLang = new URLSearchParams(win.location.search).get('lang');
  let L = acctLang(qLang || doc.documentElement.lang || 'en');

  // the invitation secret: out of the address bar at once, kept for this tab only
  let token = null;
  const takeToken = () => {
    const t = inviteFromHash(win.location.hash);
    if (!t) return false;
    token = t;
    try { tabStore && tabStore.setItem(INVITE_KEY, t); } catch (_) { /* private mode */ }
    try { win.history.replaceState(null, '', win.location.pathname + win.location.search); } catch (_) { /* old browser */ }
    return true;
  };
  if (!takeToken()) { try { token = tabStore ? tabStore.getItem(INVITE_KEY) : null; } catch (_) { token = null; } }
  const dropToken = () => { token = null; try { tabStore && tabStore.removeItem(INVITE_KEY); } catch (_) { /* ignore */ } };

  let layout = readLayout(storage);
  let model = { L, state: 'loading', ui: {}, layout };
  let corpus = [];
  let images = null;
  let account = null;
  let pollTimer = null;
  let polling = false;
  let acct = null;
  let at = null;
  let slowUntil = 0;    // after a 429 the poll waits instead of hammering the limit        // section of the control the person used last (for its message)

  const setDoc = () => {
    doc.documentElement.lang = L;
    doc.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr';
    doc.title = `${hhT(L, 'pageTitle')} · Meal-Planner`;
  };
  // redraw without losing what the person is typing (polling redraws too)
  const draw = (focus = null) => {
    setDoc();
    const kept = {};
    root.querySelectorAll('[data-hh-keep]').forEach(el => { if (el.id) kept[el.id] = el.value; });
    const active = doc.activeElement && root.contains(doc.activeElement) ? doc.activeElement : null;
    const activeKey = active ? (active.id ? `#${active.id}` : activeSelector(active)) : null;
    const sel = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
    // boxes that scroll on their own (the list, the week) keep their place when the page redraws
    const scrolls = {};
    root.querySelectorAll('[data-hh-scroll]').forEach(el => { if (el.id) scrolls[el.id] = [el.scrollTop, el.scrollLeft]; });
    root.innerHTML = renderHousehold(model);
    for (const [id, [top, left]] of Object.entries(scrolls)) { const el = doc.getElementById(id); if (el) { el.scrollTop = top; el.scrollLeft = left; } }
    for (const [id, val] of Object.entries(kept)) { const el = doc.getElementById(id); if (el && el.hasAttribute('data-hh-keep')) el.value = val; }
    if (focus) { (root.querySelector(focus) || doc.getElementById('hh-main'))?.focus?.({ preventScroll: focus === '#hh-main' }); }
    else if (activeKey) {
      const el = root.querySelector(activeKey);
      if (el) { el.focus({ preventScroll: true }); if (sel && typeof el.setSelectionRange === 'function') try { el.setSelectionRange(sel[0], sel[1]); } catch (_) { /* not a text field */ } }
    }
    if (model.state === 'signedOut' || (model.state === 'invite' && !model.account)) mountBox();
  };
  function activeSelector(el) {
    const pm = pmFocusKey(el);
    if (pm) return pm;
    if (el.hasAttribute('data-hh-cook')) return `select[data-hh-cook="${CSS.escape(el.getAttribute('data-hh-cook'))}"]`;
    if (el.hasAttribute('data-hh-lang')) return 'select[data-hh-lang]';
    const act = el.getAttribute('data-hh-act');
    if (!act) return null;
    const keys = ['data-slot', 'data-user', 'data-id', 'data-ref', 'data-i', 'data-d', 'data-sec'].filter(a => el.hasAttribute(a)).map(a => `[${a}="${CSS.escape(el.getAttribute(a))}"]`).join('');
    return `[data-hh-act="${act}"]${keys}`;
  }
  function mountBox() {
    acct = mountAccount({ lang: L, doc, win, hooks: {
      // joining a household needs no questionnaire: close the one the box may open right after sign-in
      onSignedIn: () => { win.setTimeout(() => { try { acct?.closeDialog?.(); } catch (_) { /* ignore */ } }, 0); load(); },
    } });
  }

  const readSession = () => { try { const s = JSON.parse(read(ACCT_SESSION_KEY) || 'null'); return s && s.access_token && s.refresh_token ? s : null; } catch (_) { return null; } };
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

  // the week on screen (actions must target what the person sees); a new week is picked up by the poll
  const week = () => model.week || weekOf(new Date());
  const localPlanCount = () => Object.keys(parsePlan(read('mp:plan'))).length;

  let aisleName = null;
  async function loadAisles(list) {
    if (aisleName || !(list || []).some(x => typeof x.aisle === 'string' && x.aisle.startsWith('cat:'))) return;
    try { const sl = await import('./shopping-list.js'); aisleName = id => sl.shoppingCategoryLabel(id, L); } catch (_) { aisleName = null; }
  }
  async function loadCorpus(refs) {
    if (corpus.length) return;
    try {
      const pack = await import(`./recipe-packs/${L}.js`);
      corpus = Array.isArray(pack.recipes) ? pack.recipes.slice() : [];
      if (needsBudget(Object.fromEntries(refs.map((r, i) => [i, { recipeId: r }])))) {
        try { const b = await import('./recipes-budget.js'); corpus = corpus.concat((b.recipes || b.default || []).map(withBudgetDefaults)); } catch (_) { /* labels stay */ }
      }
    } catch (_) { corpus = []; }
    try { images = (await import('./recipe-image-index.js')).recipeImageIndex; } catch (_) { images = null; }
  }

  function setModel(next) {
    model = { ...model, ...next, L, now: new Date(), origin: win.location.origin, offline: win.navigator.onLine === false,
      canShare: typeof win.navigator.share === 'function', localPlanCount: localPlanCount(), corpus, images, aisleName, layout };
    model.week = model.hh?.week || weekOf(model.now);
    // the household view exists only on the household screen (never carried over to another one)
    model.hhv = model.state === 'ok' && model.hh?.household ? buildHh({ L, hh: model.hh, corpus, now: model.now }) : null;
  }

  async function load() {
    stopPolling();
    setModel({ state: 'loading', ui: {} }); draw();
    const r = await call(`${HH_ENDPOINT}?week=${weekOf(new Date())}`);
    if (r.status === 200) {
      const a = await call(ACCOUNT_ENDPOINT);
      account = a.status === 200 ? a.body : null;
      if (!qLang && account?.profile?.lang) L = acctLang(account.profile.lang);
    } else account = null;
    let preview = null;
    if (token && r.status !== 404) {
      const p = await call(HH_ENDPOINT, { method: 'POST', body: { action: 'preview', token }, auth: false });
      preview = p.status === 200 ? p.body : { status: p.status === 0 ? 'offline' : p.status === 429 ? 'limited' : 'unknown' };
      if (preview.status === 'offline') { setModel({ state: 'error', ui: {} }); draw('#hh-main'); return; }
    }
    const state = hhPageState({ status: r.status === 0 ? 0 : r.status, hh: r.body, account, token, preview });
    // already in a household: show this invitation now, but do not keep forcing it on later visits
    if (state === 'invite' && r.body?.household) { try { tabStore && tabStore.removeItem(INVITE_KEY); } catch (_) { /* ignore */ } }
    if (state === 'ok') { await loadCorpus((r.body.slots || []).map(s => s.recipe_ref).filter(Boolean)); await loadAisles(r.body.list); }
    setModel({ state, account, hh: r.status === 200 ? r.body : null, preview, ui: {} });
    draw('#hh-main');
    if (state === 'ok') startPolling();
  }

  // ── polling: one number every few seconds while visible and online ───────
  function startPolling() {
    stopPolling();
    pollTimer = win.setInterval(tick, POLL_MS);
  }
  function stopPolling() { if (pollTimer) { win.clearInterval(pollTimer); pollTimer = null; } }
  async function tick() {
    if (polling || model.state !== 'ok' || doc.hidden || win.navigator.onLine === false || model.ui?.busy) return;
    if (Date.now() < slowUntil) return;
    polling = true;
    try {
      if (model.week && weekOf(new Date()) !== model.week) { await load(); return; }   // Monday came while the page was open
      const r = await call(`${HH_ENDPOINT}?rev=1`);
      if (r.status === 401 || r.status === 404) { await load(); return; }
      if (r.status === 429) { slowUntil = Date.now() + 60e3; return; }   // too many tabs: pause a minute, then go on
      if (r.status !== 200) return;
      if (r.body.rev === null) { await load(); return; }        // removed from the household meanwhile
      if (r.body.rev !== model.hh?.household?.rev) await refresh();
    } finally { polling = false; }
  }
  async function refresh() {
    const r = await call(`${HH_ENDPOINT}?week=${week()}`);
    if (r.status !== 200) return;
    if (!r.body.household) { await load(); return; }
    await loadCorpus((r.body.slots || []).map(s => s.recipe_ref).filter(Boolean));
    await loadAisles(r.body.list);
    setModel({ hh: r.body }); draw();
  }

  // ── actions ───────────────────────────────────────────────────────────────
  async function act(body, { okKey = null, okVars, after, focus } = {}) {
    if (model.ui.busy) return null;
    setModel({ ui: { ...model.ui, busy: true, msg: null } }); draw();
    const r = await call(HH_ENDPOINT, { method: 'POST', body: { ...body, view_week: week() } });
    const ui = { ...model.ui, busy: false };
    if (r.status === 200) {
      ui.msg = okKey ? { kind: 'ok', key: okKey, vars: okVars, at } : null;
      if (after) after(r.body, ui);
      if (r.body.state) {
        if (!r.body.state.household) { await load(); return r; }
        await loadAisles(r.body.state.list);
        setModel({ hh: r.body.state, ui });
      } else setModel({ ui });
    } else {
      ui.msg = { kind: 'err', key: errKey(r), at };
      setModel({ ui });
      if (r.status === 401) { await load(); return r; }
      if (r.status === 404 && r.body.error === 'no_household') { await load(); return r; }
    }
    draw(focus || null);
    return r;
  }
  const errKey = r => (r.status === 0 ? 'offlineAct' : r.status === 429 ? 'rate_limited' : r.body?.error && hhT(L, r.body.error) !== r.body.error ? r.body.error : 'genericError');

  async function listFromPlan() {
    const v = model.hhv;
    const pairs = [];
    for (const x of v.meals) {
      const rec = x.recipe;
      if (!rec || !x.portions.total) continue;
      const en = rec.ingredients?.en || rec.ingredients?.ro || [];
      const lo = rec.ingredients?.[L] || en;
      const factor = portionFactor(x.portions.total, rec.servings);
      en.forEach((line, i) => pairs.push({ en: line, loc: lo[i] != null ? lo[i] : line, factor }));
    }
    let groups = [];
    try { const sl = await import('./shopping-list.js'); groups = sl.buildShoppingFromRawIngredients(pairs, L) || []; } catch (_) { groups = []; }
    const items = [];
    for (const g of groups) for (const it of g.items || []) {
      const label = String(it.name || '').trim().replace(/[<>]/g, '').slice(0, 80);
      // the aisle is kept as its category id, so every member reads it in their own language
      const aisleKey = g.id && /^[a-z]{2,30}$/.test(g.id) ? `cat:${g.id}` : String(g.label || '').replace(/[<>]/g, '').slice(0, 40);
      if (label) items.push({ label, qty: String(it.qty || '').replace(/[<>]/g, '').slice(0, 40) || null, aisle: aisleKey || null });
    }
    if (!items.length) { setModel({ ui: { ...model.ui, msg: { kind: 'err', key: 'fromPlanEmpty', at } } }); draw(); return; }
    await act({ action: 'list_from_plan', items: items.slice(0, 200) }, { okKey: 'fromPlanDone', okVars: { n: fmtNum(Math.min(items.length, 200), L) } });
  }

  // ── the person's arrangement of the page (this device only) ──
  const presentIds = () => [...root.querySelectorAll('[data-hh-sec]')].map(s => s.getAttribute('data-hh-sec'));
  const titleOf = id => root.querySelector(`#${CSS.escape(id)}-h`)?.textContent.trim() || id;
  function setLayout(next, focus = null, msg = null, moved = null) {
    layout = normalizeLayout(next);
    saveLayout(storage, layout);
    setModel({ ui: { ...model.ui, layMsg: msg } });
    draw(focus);
    if (moved) root.querySelector(`#${CSS.escape(moved)}`)?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }
  // another tab of this browser rearranged the page: follow it
  win.addEventListener('storage', e => { if (e.key === LAYOUT_KEY) { layout = readLayout(storage); if (model.state === 'ok') { setModel({}); draw(); } } });

  // dragging with a mouse (arrange mode); keyboard and touch use the arrow buttons
  let dragId = null;
  const clearDrop = () => root.querySelectorAll('.hh-drop-before, .hh-drop-after, .hh-drop-end').forEach(x => x.classList.remove('hh-drop-before', 'hh-drop-after', 'hh-drop-end'));
  const dropTarget = e => {
    const colEl = e.target.closest?.('[data-hh-col]');
    if (!colEl) return null;
    const col = colEl.getAttribute('data-hh-col');
    const secs = [...colEl.querySelectorAll(':scope > [data-hh-sec]')].filter(s => s.getAttribute('data-hh-sec') !== dragId);
    const next = secs.find(s => { const r = s.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    return { col, colEl, before: next ? next.getAttribute('data-hh-sec') : null, beforeEl: next || null, last: secs[secs.length - 1] || null };
  };
  root.addEventListener('dragstart', e => {
    const sec = e.target.closest?.('[data-hh-sec]');
    if (!sec || !model.ui.arrange) return;
    dragId = sec.getAttribute('data-hh-sec');
    sec.classList.add('hh-dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); } catch (_) { /* old browser */ }
  });
  root.addEventListener('dragover', e => {
    if (!dragId) return;
    const tgt = dropTarget(e);
    if (!tgt) return;
    e.preventDefault();
    clearDrop();
    if (tgt.beforeEl) tgt.beforeEl.classList.add('hh-drop-before');
    else if (tgt.last) tgt.last.classList.add('hh-drop-after');
    else tgt.colEl.classList.add('hh-drop-end');
  });
  root.addEventListener('drop', e => {
    if (!dragId) return;
    const tgt = dropTarget(e);
    e.preventDefault();
    const id = dragId;
    dragId = null;
    clearDrop();
    if (tgt) setLayout(dropSection(layout, id, tgt.col, tgt.before), null, { key: 'layMoved', vars: { name: titleOf(id) } });
  });
  root.addEventListener('dragend', () => { dragId = null; clearDrop(); root.querySelectorAll('.hh-dragging').forEach(x => x.classList.remove('hh-dragging')); });

  root.addEventListener('click', async e => {
    const el = e.target.closest('[data-hh-act]');
    if (!el || el.disabled) return;
    at = el.closest('.d-sec')?.id || null;
    const a = el.getAttribute('data-hh-act');
    const d = k => el.getAttribute(k);
    const W = week();
    switch (a) {
      case 'retry': return load();
      case 'arrange': setModel({ ui: { ...model.ui, arrange: !model.ui.arrange, layMsg: null } }); return draw('[data-hh-act="arrange"]');
      case 'fold': return setLayout(toggleFold(layout, d('data-sec')), `[data-hh-act="fold"][data-sec="${CSS.escape(d('data-sec'))}"]`);
      case 'lay-up': case 'lay-down': case 'lay-other': {
        if (el.getAttribute('aria-disabled') === 'true') return undefined;
        const id = d('data-sec');
        const dir = a === 'lay-up' ? 'up' : a === 'lay-down' ? 'down' : 'other';
        return setLayout(moveSection(layout, id, dir, presentIds()), `[data-hh-act="${a}"][data-sec="${CSS.escape(id)}"]`, { key: 'layMoved', vars: { name: titleOf(id) } }, id);
      }
      case 'lay-reset': return setLayout(DEFAULT_LAYOUT, '[data-hh-act="arrange"]', { key: 'layResetDone' });
      case 'invite-dismiss': dropToken(); return load();
      case 'invite-open': e.preventDefault(); doc.getElementById('hh-invite')?.focus(); doc.getElementById('hh-invite')?.scrollIntoView({ block: 'start' }); doc.getElementById('hh-inv-email')?.focus(); return undefined;
      case 'present': return act({ action: 'set_present', week: W, slot: d('data-slot'), user_id: d('data-user'), present: d('data-present') === 'true' });
      case 'cook': return act({ action: 'set_cook', week: W, slot: d('data-slot'), user_id: d('data-user') || null });
      case 'check': return act({ action: 'list_check', id: Number(d('data-id')), checked: d('data-checked') === 'true' });
      case 'remove-item': return act({ action: 'list_remove', id: Number(d('data-id')) }, { focus: '#hh-add-label' });
      case 'clear-checked': return act({ action: 'list_clear' }, { okKey: 'cleared', focus: '#hh-list' });
      case 'from-plan': return listFromPlan();
      case 'print': doc.body.classList.add('hh-print-list'); win.print(); win.setTimeout(() => doc.body.classList.remove('hh-print-list'), 500); return undefined;
      case 'use-plan': setModel({ ui: { ...model.ui, confirm: { kind: 'use-plan' }, msg: null } }); return draw('[data-hh-confirm]');
      case 'use-plan-yes': {
        const slots = parsePlan(read('mp:plan'));
        const payload = planPayload(slots, s => { const r = findRecipeByStoredRef(s, corpus, { strictId: s.recipeId != null }); return r ? recipeName(r, L) : (s.raw || s.en || ''); });
        return act({ action: 'set_plan', week: W, slots: payload }, { okKey: 'planShared', after: (_, ui) => { ui.confirm = null; }, focus: '#hh-plan' });
      }
      case 'confirm-no': {
        // focus goes back to the control that opened the question
        const c = model.ui.confirm || {};
        setModel({ ui: { ...model.ui, confirm: null } });
        const back = { 'use-plan': '[data-hh-act="use-plan"]', leave: '[data-hh-act="leave-ask"]', rename: '[data-hh-act="rename-open"]', 'hh-name': '[data-hh-act="hhname-open"]' }[c.kind]
          || (c.kind === 'remove' ? `[data-hh-act="remove-ask"][data-user="${CSS.escape(c.user)}"]` : '#hh-members');
        return draw(back);
      }
      case 'suggest': { setModel({ ui: { ...model.ui, suggest: pickCandidates(corpus) } }); return draw('[data-hh-act="poll-start"]'); }
      case 'suggest-one': {
        const i = Number(d('data-i'));
        const cur = model.ui.suggest || [];
        const [r] = pickCandidates(corpus, 1, Math.random, cur.map(x => x.id));
        if (r) { const next = cur.slice(); next[i] = r; setModel({ ui: { ...model.ui, suggest: next } }); }
        return draw(`[data-hh-act="suggest-one"][data-i="${i}"]`);
      }
      case 'suggest-cancel': setModel({ ui: { ...model.ui, suggest: null } }); return draw('[data-hh-act="suggest"]');
      case 'poll-start': {
        const c = (model.ui.suggest || []).map(r => ({ ref: String(r.id), label: recipeName(r, L).slice(0, 120) }));
        return act({ action: 'poll_start', week: model.hhv.voteWeek, candidates: c }, { okKey: 'voteStarted', after: (_, ui) => { ui.suggest = null; }, focus: '#hh-vote' });
      }
      case 'vote': return act({ action: 'vote', week: model.hhv.voteWeek, choice: d('data-ref') }, { okKey: 'voteSaved', focus: '#hh-vote' });
      case 'poll-close': return act({ action: 'poll_close', week: model.hhv.voteWeek }, { focus: '#hh-vote' });
      case 'role': return act({ action: 'set_role', user_id: d('data-user'), role: d('data-role') }, { okKey: 'saved' });
      case 'remove-ask': setModel({ ui: { ...model.ui, confirm: { kind: 'remove', user: d('data-user') }, msg: null } }); return draw('[data-hh-confirm]');
      case 'remove-yes': return act({ action: 'remove', user_id: d('data-user') }, { okKey: 'removed', after: (_, ui) => { ui.confirm = null; }, focus: '#hh-members' });
      case 'leave-ask': setModel({ ui: { ...model.ui, confirm: { kind: 'leave' }, msg: null } }); return draw('[data-hh-confirm]');
      case 'leave-yes': { const r = await act({ action: 'leave' }); if (r?.status === 200) return load(); return undefined; }
      case 'rename-open': setModel({ ui: { ...model.ui, confirm: { kind: 'rename' } } }); return draw('#hh-rn');
      case 'hhname-open': setModel({ ui: { ...model.ui, confirm: { kind: 'hh-name' } } }); return draw('#hh-nm');
      case 'kids': return act({ action: 'update', children: Math.max(0, Math.min(MAX_CHILDREN, model.hhv.h.children + Number(d('data-d')))) });
      case 'revoke': return act({ action: 'revoke', id: d('data-id') }, { okKey: 'inviteCancelled', focus: '#hh-members' });
      case 'copy-link': {
        const input = doc.getElementById('hh-link');
        let ok = false;
        try { await win.navigator.clipboard.writeText(input.value); ok = true; } catch (_) { ok = false; }
        if (!ok) { input.focus(); input.select(); }
        setModel({ ui: { ...model.ui, msg: { kind: ok ? 'ok' : 'err', key: ok ? 'copied' : 'copyManual', at } } }); return draw(ok ? '[data-hh-act="copy-link"]' : '#hh-link');
      }
      case 'share-link': {
        const v = model.hhv;
        try { await win.navigator.share({ title: hhT(L, 'mailSubject', { name: v.h.name }), text: hhT(L, 'shareText'), url: inviteLink(model.origin, model.ui.invite.token, L) }); } catch (_) { /* cancelled */ }
        return undefined;
      }
      case 'invite-new': setModel({ ui: { ...model.ui, invite: null, msg: null } }); return draw('#hh-inv-email');
      default: return undefined;
    }
  });

  root.addEventListener('submit', async e => {
    const form = e.target.closest('form[data-hh-form]');
    if (!form) return;
    e.preventDefault();
    at = form.closest('.d-sec')?.id || null;
    const name = form.getAttribute('data-hh-form');
    const f = form.elements;
    if (name === 'accept') {
      const display = f.display_name.value.trim();
      if (!display) { f.display_name.focus(); return; }
      setModel({ ui: { ...model.ui, busy: true, joinName: display, joinError: null } }); draw();
      const r = await call(HH_ENDPOINT, { method: 'POST', body: { action: 'accept', token, display_name: display } });
      if (r.status === 200 || (r.status === 409 && r.body.error === 'already_member')) { dropToken(); return load(); }
      if (r.status === 401) return load();
      setModel({ ui: { ...model.ui, busy: false, joinError: errKey(r) } }); return draw('#hh-join-name');
    }
    if (name === 'create') {
      const kids = Number(f.children.value || 0);
      const draft = { name: f.name.value, display_name: f.display_name.value, children: f.children.value };
      setModel({ ui: { ...model.ui, draft } });
      if (!Number.isInteger(kids) || kids < 0 || kids > MAX_CHILDREN) { setModel({ ui: { ...model.ui, msg: { kind: 'err', key: 'invalid_field' } } }); return draw('#hh-kids'); }
      const r = await act({ action: 'create', name: f.name.value, display_name: f.display_name.value, children: kids });
      if (r?.status === 200) return load();
      return undefined;
    }
    if (name === 'add') {
      const label = f.label.value.trim();
      if (!label) { f.label.focus(); return; }
      const r = await act({ action: 'list_add', label, qty: f.qty.value.trim() || null }, { focus: '#hh-add-label' });
      if (r?.status === 200) { const a = doc.getElementById('hh-add-label'); const q = doc.getElementById('hh-add-qty'); if (a) a.value = ''; if (q) q.value = ''; }
      return;
    }
    if (name === 'invite') {
      const email = f.email.value.trim();
      await act({ action: 'invite', email: email || null }, { after: (b, ui) => { ui.invite = { token: b.token, email: email.toLowerCase() || null }; }, focus: '#hh-link' });
      return;
    }
    if (name === 'rename') { await act({ action: 'rename_me', display_name: f.display_name.value }, { okKey: 'saved', after: (_, ui) => { ui.confirm = null; }, focus: '#hh-members' }); return; }
    if (name === 'hh-name') { await act({ action: 'update', name: f.name.value }, { okKey: 'saved', after: (_, ui) => { ui.confirm = null; }, focus: '#hh-members' }); }
  });

  root.addEventListener('change', e => {
    const lang = e.target.closest('[data-hh-lang]');
    if (lang) {
      const u = new win.URL(win.location.href);
      u.searchParams.set('lang', acctLang(lang.value));
      win.location.assign(u.pathname + u.search);
      return;
    }
    const cook = e.target.closest('[data-hh-cook]');
    if (cook) at = cook.closest('.d-sec')?.id || null;
    if (cook) act({ action: 'set_cook', week: week(), slot: cook.getAttribute('data-hh-cook'), user_id: cook.value || null });
  });
  root.addEventListener('focusin', e => { if (e.target.matches('[data-hh-select]')) e.target.select(); });

  // an invitation link opened in this same tab while the page is already open
  // changes only the part after "#": no reload happens, so take it here too
  win.addEventListener('hashchange', () => { if (takeToken()) load(); });
  // back online / tab visible again: catch up at once
  win.addEventListener('online', () => { if (model.state === 'ok') { setModel({}); draw(); tick(); } else if (model.state === 'error') load(); });
  win.addEventListener('offline', () => { if (model.state === 'ok') { setModel({}); draw(); } });
  doc.addEventListener('visibilitychange', () => { if (!doc.hidden) tick(); });
  // the planner changed in another tab: "use my plan" becomes available
  win.addEventListener('storage', e => { if (e.key === 'mp:plan' && model.state === 'ok') { setModel({}); draw(); } });

  load();
  return { reload: load, tick };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('hh-root')) mountHousehold();
