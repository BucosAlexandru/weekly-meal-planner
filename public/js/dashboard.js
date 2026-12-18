// public/js/dashboard.js — V3 user dashboard page (/cont/), plan package D4,
// mockup docs/mockups/v3/dashboard-utilizator.html (approved 10.12.2026).
//
// Who sees what is decided by the server (/api/account with the verified
// session, the same call as the account box): Premium for one person or a
// family → the dashboard; Pro → "comes with the Pro pilot"; free or expired →
// "part of Premium"; questionnaire not finished → back to the account box.
// The week itself comes from THIS browser (planner storage), read-only except
// the private ★ ratings, which use the planner's own store ('mp:ratings').
// Nothing about the plan is sent anywhere by this page; with the `sync`
// switch on, sync.js (V3-D3) keeps that same storage in step with the
// account and this page shows its "Sync" card.
import { ACCT_SESSION_KEY, VERIFY_ENDPOINT, ACCOUNT_ENDPOINT, GOAL_KEY, esc, statusLine } from './account.js';
import { acctT, acctLang, ACCT_LANGS } from './account-strings.js';
import { dashT } from './dashboard-strings.js';
import {
  dayOfWeek, parsePlan, resolveWeek, weekStats, budgetUse, toRate, recentWeeks, weekRecipes, weekDates,
  recipeName, recipeHref, recipeCostRon, money, safeTags, shoppingPairs, withBudgetDefaults, needsBudget, RECIPE_SEG,
  SKIP_KEY, parseSkips, addSkip,
} from './dashboard-core.js';
import { HISTORY_KEY, parseHistory, weekKey } from './plan-history.js';
import { RATINGS_KEY, parseRatings, serializeRatings, setRating, ratingOf } from './ratings.js';
import { HOUSEHOLD_KEY, parseHousehold } from './household.js';
import { PANTRY_KEY, parsePantry } from './pantry.js';
import { TAG_LABELS } from './recipe-labels.js';
import { profileMenuHtml, siteLinksHtml, menuOpen, wireProfileMenu, pmFocusKey, proMenuT, proDashHref } from './profile-menu.js';
import { cardHtml as syncCardHtml, importDoneText, ensureCss as ensureSyncCss } from './sync-ui.js';
import { syncT } from './sync-strings.js';

const LANG_NAMES = { ro: 'Română', en: 'English', es: 'Español', fr: 'Français', de: 'Deutsch', pt: 'Português', ru: 'Русский', ar: 'العربية', zh: '中文', ja: '日本語', hi: 'हिन्दी', tr: 'Türkçe', it: 'Italiano', ko: '한국어' };
const LIST_PREVIEW = 6;
const SYNCED = new Set(['ok', 'offline', 'error']);

/** Which screen the page shows for a server answer (pure; tested). */
export function pageState(status, account) {
  if (status === 404) return 'notEnabled';
  if (status === 401) return 'signedOut';
  if (status !== 200 || !account) return 'error';
  if (account.profile?.kind === 'pro') return 'pro';
  const screen = String(account.next?.screen || '');
  if (screen === 'dashboard-user' || screen === 'dashboard-household') return 'ok';
  if (screen === 'choose' || screen === 'onboarding') return 'finishSignup';
  return 'needPremium';
}

// ── formatting ──────────────────────────────────────────────────────────────
const fmtDate = (d, L, opts) => { try { return d.toLocaleDateString(acctLang(L), opts); } catch (_) { return d.toISOString().slice(0, 10); } };
const fmtNum = (n, L) => { try { return Number(n).toLocaleString(acctLang(L)); } catch (_) { return String(n); } };
export function rangeLabel(from, to, L) {
  const sameMonth = from.getMonth() === to.getMonth();
  return `${fmtDate(from, L, sameMonth ? { day: 'numeric' } : { day: 'numeric', month: 'short' })}–${fmtDate(to, L, { day: 'numeric', month: 'short' })}`;
}
const moneyText = (ron, L) => { const m = money(ron, L); return m.cur === 'RON' ? `${fmtNum(m.amount, L)} RON` : `€${fmtNum(m.amount, L)}`; };
const tagLabel = (tag, L) => (TAG_LABELS[tag] && (TAG_LABELS[tag][L] || TAG_LABELS[tag].en)) || '';

// ── render (pure: model → HTML; tested in Node) ─────────────────────────────
function header(m) {
  const L = m.L;
  const lc = L;
  const name = m.account?.profile?.display_name || '';
  const langOpts = ACCT_LANGS.map(c => `<option value="${c}"${c === L ? ' selected' : ''}>${esc(LANG_NAMES[c])}</option>`).join('');
  // V3 account menu (owner, 2026-12-15): the header stays clean; the dashboard,
  // plan, list, history, household, profile, data and sign-out open from the
  // profile button
  const me = profileMenuHtml({ L, account: m.account, current: 'dashboard', name, status: m.account ? statusLine(m.account, L) : '',
    badge: m.account?.premium?.active ? '⭐ Premium' : '', open: menuOpen() });
  return `<a class="d-skip" href="#dash-main">${esc(dashT(L, 'skip'))}</a>`
    + `<header class="d-hdr"><a class="d-brand" href="/${lc}/">🥗 Meal-Planner<small>.ro</small></a>${siteLinksHtml(L)}`
    + `<span class="d-sp"></span><label class="d-lang"><span class="pr-sr">Language</span><select data-dash-lang>${langOpts}</select></label>${me}</header>`;
}

function message(m, key, action) {
  const L = m.L;
  return `<main id="dash-main" class="d-msg" tabindex="-1"><h1>${esc(dashT(L, 'pageTitle'))}</h1><p role="status">${esc(dashT(L, key))}</p>${action || ''}</main>`;
}

// Where the plan lives. With sync switched on, nothing is said until the sync
// state is known (it used to flash "sync comes in a later stage" first).
function deviceNote(m) {
  const L = m.L;
  if (SYNCED.has(m.sync?.state)) return `<p class="d-device">${esc(syncT(L, 'deviceNoteSync'))}</p>`;
  if (m.account?.features?.sync && (!m.sync || m.sync.state === 'checking')) return '';
  return `<p class="d-device">${esc(dashT(L, 'deviceNote'))}</p>`;
}

function band(m) {
  const L = m.L;
  const p = m.account.profile || {};
  const todayDate = weekDates(m.now)[m.today - 1];
  const dates = weekDates(m.now);
  const eyebrow = `${fmtDate(todayDate, L, { weekday: 'long', day: 'numeric', month: 'long' })} · ${dashT(L, 'weekOf', { range: rangeLabel(dates[0], dates[6], L) })}`;
  const hello = p.display_name ? acctT(L, 'hello', { name: p.display_name }) : acctT(L, 'helloAnon');
  const todays = m.week.filter(w => w.day === m.today && w.text);
  const line = !m.stats.planned ? dashT(L, 'planEmpty')
    : todays.length ? dashT(L, 'todayMeal', { meal: todays[0].text }) : dashT(L, 'todayNothing');
  const parts = [];
  if (p.for_whom === 'family' && (p.adults || p.children)) parts.push(dashT(L, 'pPeople', { n: (p.adults || 0) + (p.children || 0) }));
  if (p.max_minutes) parts.push(dashT(L, 'pMax', { n: p.max_minutes }));
  if (p.weekly_budget != null && p.budget_currency) parts.push(dashT(L, 'pBudget', { n: fmtNum(p.weekly_budget, L), cur: p.budget_currency }));
  return `<section class="d-band" aria-labelledby="d-h1"><div class="d-band-in"><div>`
    + `<p class="d-eyebrow">${esc(eyebrow)}</p><h1 id="d-h1" dir="auto">${esc(hello)} ${esc(line)}</h1>`
    + (parts.length ? `<p class="d-prof">${esc(dashT(L, 'profileLead', { list: parts.join(', ') }))}</p>` : '')
    + `</div><div class="d-acts"><a class="d-btn p" href="/${L}/#planner-heading">📅 ${esc(acctT(L, 'openPlanner'))}</a></div></div>`
    + deviceNote(m) + `</section>`;
}

function kpis(m) {
  const L = m.L;
  const s = m.stats;
  const p = m.account.profile || {};
  const pct = Math.round((s.planned / s.total) * 100);
  const time = s.avgTime != null ? dashT(L, 'min', { n: s.avgTime }) : dashT(L, 'none');
  const timeNote = p.max_minutes ? `<em>${esc(dashT(L, 'kTimeLimit', { n: p.max_minutes }))}</em>` : '';
  const cost = s.planned ? `≈ ${moneyText(s.costRon, L)}` : dashT(L, 'none');
  const b = m.budget;
  const costNote = b ? `<div class="d-meter${b.over ? ' over' : ''}" aria-hidden="true"><i style="width:${b.pct}%"></i></div><em>${esc(dashT(L, 'kCostBudget', { n: fmtNum(b.budget, L), cur: b.cur }))}</em>`
    : s.unpriced && s.planned ? `<em>${esc(dashT(L, 'kCostPartial', { n: s.unpriced }))}</em>` : `<em>${esc(dashT(L, 'kCostEst'))}</em>`;
  return `<section class="d-kpis" aria-label="${esc(dashT(L, 'weekTitle'))}">`
    + `<div class="d-kpi"><b>${esc(fmtNum(s.planned, L))} <small>/ ${esc(fmtNum(s.total, L))}</small></b><span>${esc(dashT(L, 'kPlanned'))}</span><div class="d-meter" aria-hidden="true"><i style="width:${pct}%"></i></div></div>`
    + `<div class="d-kpi"><b>${s.avgTime != null ? '~' : ''}${esc(time)}</b><span>${esc(dashT(L, 'kTime'))}</span>${timeNote}</div>`
    + `<div class="d-kpi"><b>${esc(cost)}</b><span>${esc(dashT(L, 'kCost'))}</span>${costNote}</div>`
    + `<div class="d-kpi"><b>${esc(fmtNum(m.rate.length, L))}</b><span>${esc(dashT(L, 'kRate'))}</span><em>${esc(dashT(L, 'kRateHint'))}</em></div></section>`;
}

function photo(m, r, cls) {
  const src = r && m.images ? m.images[String(r.id)] : null;
  return src ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<span class="${cls} d-ph" aria-hidden="true">🍽️</span>`;
}

function meal(m, w) {
  const L = m.L;
  const r = w.recipe;
  const kind = dashT(L, w.meal === 'lunch' ? 'lunch' : 'dinner');
  if (!w.text) return `<div class="d-meal empty"><span class="d-ph d-meal-img" aria-hidden="true">＋</span><div><p class="d-kind">${esc(kind)}</p><p class="d-name">${esc(dashT(L, 'slotEmpty'))}</p></div></div>`;
  const chips = [];
  if (r?.time) chips.push(`<span class="rm t">⏱️ ${esc(dashT(L, 'min', { n: r.time }))}</span>`);
  if (r?.costRon != null) chips.push(`<span class="rm c">💰 ~${esc(moneyText(recipeCostRon(r, m.household), L))}</span>`);
  for (const t of safeTags(r)) { const lab = tagLabel(t, L); if (lab) chips.push(`<span class="rm g">${esc(lab)}</span>`); }
  const desc = r?.desc ? (r.desc[L] || r.desc.en || '') : '';
  const href = recipeHref(r, L);
  return `<div class="d-meal">${photo(m, r, 'd-meal-img')}<div class="d-meal-b"><p class="d-kind">${esc(kind)}</p><p class="d-name" dir="auto">${esc(w.text)}</p>`
    + (chips.length ? `<div class="d-chips">${chips.join('')}</div>` : '') + (desc ? `<p class="d-desc" dir="auto">${esc(desc)}</p>` : '') + `</div>`
    + (href ? `<a class="d-btn o" href="${esc(href)}">${esc(dashT(L, 'seeRecipe'))}</a>` : '') + `</div>`;
}

function todayCard(m) {
  const L = m.L;
  const meals = m.week.filter(w => w.day === m.today);
  return `<section class="d-sec" aria-labelledby="d-today"><div class="d-sh"><span class="ic" aria-hidden="true">🍽️</span><h2 id="d-today">${esc(dashT(L, 'todayTitle'))}</h2><a href="/${L}/#planner-heading">${esc(dashT(L, 'allPlan'))} <span aria-hidden="true">→</span></a></div>`
    + meals.map(w => meal(m, w)).join('') + `</section>`;
}

function weekCard(m) {
  const L = m.L;
  const dates = weekDates(m.now);
  const days = dates.map((d, i) => {
    const n = i + 1;
    const ws = m.week.filter(w => w.day === n);
    const first = ws.find(w => w.text);
    const cost = ws.reduce((a, w) => a + (w.recipe ? recipeCostRon(w.recipe, m.household) : 0), 0);
    const time = first?.recipe?.time;
    const isToday = n === m.today;
    const label = isToday ? dashT(L, 'today') : fmtDate(d, L, { weekday: 'short' });
    return `<li class="d-day${isToday ? ' today' : ''}"${isToday ? ' aria-current="date"' : ''}><div class="d-dh"><b>${esc(label)}</b>${cost ? `<span>~${esc(moneyText(cost, L))}</span>` : ''}</div>`
      + (first ? photo(m, first.recipe, 'd-day-img') : `<span class="d-day-img d-ph" aria-hidden="true"></span>`)
      + `<p dir="auto">${esc(first ? first.text : dashT(L, 'slotEmpty'))}${time ? `<small>${esc(dashT(L, 'min', { n: time }))}</small>` : ''}</p></li>`;
  }).join('');
  return `<section class="d-sec" aria-labelledby="d-week"><div class="d-sh"><span class="ic" aria-hidden="true">📅</span><h2 id="d-week">${esc(dashT(L, 'weekTitle'))}</h2><a href="/${L}/#planner-heading">${esc(acctT(L, 'openPlanner'))} <span aria-hidden="true">→</span></a></div><ol class="d-week">${days}</ol></section>`;
}

function rateCard(m) {
  const L = m.L;
  const head = `<div class="d-sh"><span class="ic" aria-hidden="true">⭐</span><h2 id="d-rate">${esc(dashT(L, 'rateTitle'))}</h2></div>`;
  const r = m.rate[0];
  let body;
  if (!r) body = `<p class="d-muted">${esc(dashT(L, m.stats.planned && m.today > 1 && m.week.some(w => w.day < m.today && w.recipe) ? 'rateDone' : 'rateNone'))}</p>`;
  else {
    const name = recipeName(r, L);
    const day = m.week.find(w => w.recipe && String(w.recipe.id) === String(r.id));
    const dayName = day ? fmtDate(weekDates(m.now)[day.day - 1], L, { weekday: 'long' }) : '';
    const cur = ratingOf(m.ratings, r.id);
    const stars = [1, 2, 3, 4, 5].map(n => `<button type="button" class="d-star${n <= cur ? ' on' : ''}" data-dash-rate="${esc(String(r.id))}" data-stars="${n}" aria-pressed="${n === cur}" aria-label="${esc(dashT(L, 'rateAria', { name, n }))}">★</button>`).join('');
    body = `<div class="d-rate">${photo(m, r, 'd-rate-img')}<div><p class="d-name" dir="auto">${esc(name)}</p><p class="d-muted">${esc(dashT(L, 'rateFrom', { day: dayName }))}</p>`
      + `<div class="d-stars" role="group" aria-label="${esc(dashT(L, 'rateTitle'))}">${stars}</div>`
      + `<button type="button" class="d-btn o d-skipbtn" data-dash-skip="${esc(String(r.id))}">${esc(dashT(L, 'notCooked'))}</button>`
      + `<p class="d-small">🔒 ${esc(dashT(L, 'ratePrivate'))}</p></div></div>`;
  }
  if (m.rateMsg) body = `<p class="pr-msg pr-msg--ok d-saved" role="status">${esc(m.rateMsg)}</p>` + body;
  return `<section class="d-sec" aria-labelledby="d-rate">${head}<div class="d-sb" data-dash-rate-box>${body}</div></section>`;
}

function historyCard(m) {
  const L = m.L;
  const rows = m.recent.length ? m.recent.map(h => {
    const range = rangeLabel(h.from, h.to, L);
    const meta = [dashT(L, 'histMeals', { n: fmtNum(h.meals, L) }), h.stars != null ? dashT(L, 'histStars', { v: fmtNum(h.stars, L) }) : ''].filter(Boolean).join(' · ');
    return `<li class="d-hist"><div><b>${esc(range)}</b><span>${esc(meta)}</span></div><a class="d-btn o" href="/${L}/?history=${esc(h.week)}" aria-label="${esc(dashT(L, 'reuseAria', { range }))}">${esc(dashT(L, 'reuse'))}</a></li>`;
  }).join('') : '';
  return `<section class="d-sec" id="dash-history" aria-labelledby="d-hist"><div class="d-sh"><span class="ic" aria-hidden="true">🕘</span><h2 id="d-hist">${esc(dashT(L, 'histTitle'))}</h2></div><div class="d-sb">`
    + (rows ? `<ul class="d-list">${rows}</ul>` : `<p class="d-muted">${esc(dashT(L, 'histEmpty'))}</p>`) + `</div></section>`;
}

function listCard(m) {
  const L = m.L;
  const groups = m.list.groups || [];
  const total = groups.reduce((a, g) => a + g.items.length, 0);
  let left = LIST_PREVIEW;
  let shownCount = 0;
  const shown = [];
  for (const g of groups) {
    if (left <= 0) break;
    const items = g.items.slice(0, left);
    left -= items.length;
    shownCount += items.length;
    shown.push(`<p class="d-aisle">${esc(g.label)}</p><ul class="d-items">${items.map(it => `<li><span dir="auto">${esc(it.name)}</span>${it.qty ? `<em dir="auto">${esc(it.qty)}</em>` : ''}</li>`).join('')}</ul>`);
  }
  const more = total - shownCount;
  return `<section class="d-sec" aria-labelledby="d-list"><div class="d-sh"><span class="ic" aria-hidden="true">🛒</span><h2 id="d-list">${esc(dashT(L, 'listTitle'))}</h2><a href="/${L}/#shopping-heading">${esc(dashT(L, 'listAll'))} <span aria-hidden="true">→</span></a></div><div class="d-sb">`
    + (total ? `<p class="d-prog"><b>${esc(dashT(L, 'listItems', { n: fmtNum(total, L), m: fmtNum(m.list.recipes, L) }))}</b></p>${shown.join('')}${more > 0 ? `<p class="d-muted">${esc(dashT(L, 'listMore', { n: fmtNum(more, L) }))}</p>` : ''}`
      : `<p class="d-muted">${esc(dashT(L, 'listEmpty'))}</p>`) + `</div></section>`;
}

function aboutCard(m) {
  const L = m.L;
  const p = m.account.profile || {};
  const lines = [p.for_whom === 'family' ? acctT(L, 'aboutFamily', { a: p.adults ?? 0, c: p.children ?? 0 }) : acctT(L, 'aboutSelf')];
  if (p.goals?.length) lines.push(acctT(L, 'aboutGoals', { list: p.goals.map(g => acctT(L, GOAL_KEY[g] || g)).join(', ') }));
  if (p.max_minutes) lines.push(acctT(L, 'aboutTime', { n: p.max_minutes }));
  if (p.weekly_budget != null && p.budget_currency) lines.push(acctT(L, 'aboutBudget', { n: p.weekly_budget, cur: p.budget_currency }));
  if (p.city) lines.push(acctT(L, 'aboutCity', { city: p.city }));
  const family = m.account.features?.household
    ? `<p class="d-small">${esc(dashT(L, 'hhCardText'))}</p><a class="d-btn o" href="/cont/gospodarie/?lang=${L}">👨‍👩‍👧‍👦 ${esc(dashT(L, 'hhCardBtn'))}</a>`
    : p.for_whom === 'family' ? `<p class="d-small">${esc(dashT(L, 'familySoon'))}</p>` : '';
  return `<section class="d-sec" aria-labelledby="d-about"><div class="d-sh"><span class="ic" aria-hidden="true">👤</span><h2 id="d-about">${esc(acctT(L, 'aboutTitle'))}</h2><a href="/${L}/?acct=edit#access-card">${esc(dashT(L, 'aboutEdit'))}</a></div>`
    + `<div class="d-sb"><ul class="d-about">${lines.map(l => `<li dir="auto">${esc(l)}</li>`).join('')}</ul>${family}</div></section>`;
}

function planCard(m) {
  const L = m.L;
  const pr = m.account.premium || {};
  const manage = pr.active && pr.until ? `<button type="button" class="d-btn g" data-dash-act="manage">${esc(dashT(L, 'manage'))}</button>` : '';
  return `<section class="d-plan"><span aria-hidden="true">⭐</span><div><b>Premium</b><span>${esc(statusLine(m.account, L))}</span></div>${manage}</section>`
    + (m.manageError ? `<p class="pr-msg pr-msg--err" role="alert">${esc(acctT(L, m.manageError))}</p>` : '');
}

/** The whole page for a model (pure; tested). */
export function renderPage(m) {
  const L = m.L;
  if (m.state === 'loading') return header(m) + message(m, 'loading');
  if (m.state === 'signedOut') return header(m) + message(m, 'needSignIn', `<a class="d-btn p" href="/${L}/#access-card">${esc(dashT(L, 'signIn'))}</a>`);
  if (m.state === 'notEnabled') return header(m) + message(m, 'notEnabled', `<a class="d-btn p" href="/${L}/">${esc(dashT(L, 'backHome'))}</a>`);
  if (m.state === 'error') return header(m) + message(m, 'loadError', `<button type="button" class="d-btn p" data-dash-act="retry">${esc(dashT(L, 'retry'))}</button>`);
  if (m.state === 'needPremium') return header(m) + message(m, 'needPremium', `<a class="d-btn p" href="/${L}/#access-card">${esc(dashT(L, 'seePremium'))}</a>`);
  if (m.state === 'finishSignup') return header(m) + message(m, 'finishSignup', `<a class="d-btn p" href="/${L}/#access-card">${esc(acctT(L, 'continueSignup'))}</a>`);
  if (m.state === 'pro') {
    // a Pro's own dashboard is /cont/pro/ once the Pro switch is on (plan V3 phase F)
    if (m.account?.features?.pro) {
      return header(m) + `<main id="dash-main" class="d-msg" tabindex="-1"><h1>${esc(proMenuT(L, 'work'))}</h1><p role="status">${esc(proMenuT(L, 'here'))}</p>`
        + `<a class="d-btn p" href="${esc(proDashHref(L))}">${esc(proMenuT(L, 'work'))}</a></main>`;
    }
    return header(m) + message(m, 'proSoon', `<a class="d-btn p" href="/${L}/">${esc(dashT(L, 'backHome'))}</a>`);
  }
  return header(m) + `<main id="dash-main" tabindex="-1">` + band(m) + `<div class="d-wrap">` + kpis(m)
    + `<div class="d-cols"><div class="d-col">${todayCard(m)}${weekCard(m)}${rateCard(m)}${historyCard(m)}</div>`
    + `<div class="d-col">${listCard(m)}${m.sync ? syncCardHtml(L, m.sync, m.syncUi || {}) : ''}${aboutCard(m)}${planCard(m)}</div></div></div></main>`;
}

/** Everything the page shows, from the account answer and browser storage (pure). */
export function buildModel({ L, account, state, now = new Date(), corpus = [], store = {}, images = null, listGroups = null }) {
  const m = { L, account, state, now, images };
  if (state !== 'ok') return m;
  const slots = parsePlan(store.plan);
  m.household = parseHousehold(store.household);
  m.ratings = parseRatings(store.ratings);
  m.today = dayOfWeek(now);
  m.week = resolveWeek(slots, corpus, L);
  m.stats = weekStats(m.week, m.household);
  m.budget = budgetUse(m.stats, account.profile, L);
  m.rate = toRate(m.week, m.today, m.ratings, parseSkips(store.skips, weekKey(now)));
  m.recent = recentWeeks(parseHistory(store.history), corpus, m.ratings, now);
  m.list = { groups: listGroups || [], recipes: weekRecipes(m.week).length };
  return m;
}

// ── page wiring (browser only) ──────────────────────────────────────────────
export function mountDashboard({ win = window, doc = document } = {}) {
  const root = doc.getElementById('dash-root');
  if (!root) return null;
  wireProfileMenu({ doc });
  const storage = (() => { try { return win.localStorage; } catch (_) { return null; } })();
  const read = k => { try { return storage ? storage.getItem(k) : null; } catch (_) { return null; } };
  const readStore = () => ({ plan: read('mp:plan'), history: read(HISTORY_KEY), ratings: read(RATINGS_KEY), household: read(HOUSEHOLD_KEY), skips: read(SKIP_KEY) });
  const qLang = new URLSearchParams(win.location.search).get('lang');
  let L = acctLang(qLang || doc.documentElement.lang || 'en');
  let model = { L, state: 'loading' };
  let corpus = [];
  let images = null;
  // V3-D3 sync: started once the page shows the dashboard
  let syncCtl = null;
  let syncStatus = null;
  let syncUi = {};
  const withSync = m => { if (m.state === 'ok' && syncStatus) { m.sync = syncStatus; m.syncUi = syncUi; } return m; };

  const setDoc = () => {
    doc.documentElement.lang = L;
    doc.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr';
    doc.title = `${dashT(L, 'pageTitle')} · Meal-Planner`;
  };
  const draw = (focusMain = false) => {
    setDoc();
    withSync(model);
    const keep = doc.activeElement?.getAttribute?.('data-sync-act');
    const pmKey = pmFocusKey(doc.activeElement);
    root.innerHTML = renderPage(model);
    if (pmKey) root.querySelector(pmKey)?.focus({ preventScroll: true });
    else if (focusMain) doc.getElementById('dash-main')?.focus({ preventScroll: true });
    else if (keep) (root.querySelector(`[data-sync-act="${keep}"]`) || root.querySelector('#dash-sync [data-sync-act]') || root.querySelector('#dash-sync'))?.focus?.();
  };

  const readSession = () => { try { const s = JSON.parse(read(ACCT_SESSION_KEY) || 'null'); return s && s.access_token && s.refresh_token ? s : null; } catch (_) { return null; } };
  const writeSession = s => { try { if (s) storage.setItem(ACCT_SESSION_KEY, JSON.stringify({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at ?? null })); else storage.removeItem(ACCT_SESSION_KEY); } catch (_) { /* private mode */ } };
  async function call(url, { method = 'GET', body, token } = {}) {
    const h = {};
    if (body !== undefined) h['Content-Type'] = 'application/json';
    if (token) h.Authorization = `Bearer ${token}`;
    try {
      const r = await win.fetch(url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), credentials: 'same-origin' });
      let data = null; try { data = await r.json(); } catch (_) { data = null; }
      return { status: r.status, body: data || {} };
    } catch (_) { return { status: 0, body: {} }; }
  }
  async function getAccount(retried = false) {
    const s = readSession();
    if (!s) return { status: 401, body: {} };
    const r = await call(ACCOUNT_ENDPOINT, { token: s.access_token });
    if (r.status === 401 && !retried) {
      const f = await call(VERIFY_ENDPOINT, { method: 'POST', body: { step: 'refresh', refresh_token: s.refresh_token } });
      if (f.status === 200 && f.body.session) { writeSession(f.body.session); return getAccount(true); }
      if (f.status === 400 || f.status === 401) writeSession(null);
    }
    return r;
  }

  async function loadCorpus(slots) {
    const pack = await import(`./recipe-packs/${L}.js`);
    corpus = Array.isArray(pack.recipes) ? pack.recipes.slice() : [];
    if (needsBudget(slots)) {
      try { const b = await import('./recipes-budget.js'); corpus = corpus.concat((b.recipes || b.default || []).map(withBudgetDefaults)); } catch (_) { /* budget meals stay as saved text */ }
    }
    try { images = (await import('./recipe-image-index.js')).recipeImageIndex; } catch (_) { images = null; }
  }
  async function listFor(week) {
    const pairs = shoppingPairs(week, L, parseHousehold(read(HOUSEHOLD_KEY)));
    if (!pairs.length) return [];
    try {
      const sl = await import('./shopping-list.js');
      const pantry = parsePantry(read(PANTRY_KEY));
      return sl.buildShoppingFromRawIngredients(pairs, L, pantry && pantry.size ? { pantry } : undefined) || [];
    } catch (_) { return []; }
  }

  async function load() {
    model = { L, state: 'loading' }; draw();
    const r = await getAccount();
    const state = pageState(r.status, r.body);
    if (!qLang && r.status === 200 && r.body.profile?.lang) L = acctLang(r.body.profile.lang);
    if (state !== 'ok') { model = buildModel({ L, account: r.status === 200 ? r.body : null, state }); draw(true); return; }
    const store = readStore();
    try { await loadCorpus(parsePlan(store.plan)); } catch (_) { model = { L, account: r.body, state: 'error' }; draw(true); return; }
    const base = buildModel({ L, account: r.body, state, corpus, store, images });
    const listGroups = await listFor(base.week);
    model = buildModel({ L, account: r.body, state, corpus, store, images, listGroups });
    draw(true);
    startSyncOnce();
  }

  async function startSyncOnce() {
    if (syncCtl) return;
    try {
      const { startSync } = await import('./sync.js');
      if (syncCtl) return;
      ensureSyncCss(doc);
      syncCtl = startSync({ win });
    } catch (_) { /* sync not available: the card simply does not show */ }
  }
  // the planner data changed (another device, an import): show the fresh numbers
  async function refreshFromStore() {
    if (model.state !== 'ok') return;
    const store = readStore();
    try { await loadCorpus(parsePlan(store.plan)); } catch (_) { return; }
    const base = buildModel({ L, account: model.account, state: model.state, corpus, store, images });
    const listGroups = await listFor(base.week);
    model = buildModel({ L, account: model.account, state: model.state, corpus, store, images, listGroups });
    draw();
  }
  win.addEventListener('mp:sync', e => {
    const { status, changed } = e.detail || {};
    if (!status) return;
    syncStatus = status;
    if (status.state === 'off' || status.state === 'signedOut') syncStatus = null;
    if (changed && changed.length) refreshFromStore(); else if (model.state === 'ok') draw();
  });
  async function syncAction(act) {
    if (!syncCtl) return;
    if (act === 'undo') { syncUi = { confirmUndo: true }; draw(); root.querySelector('[data-sync-act="undo-no"]')?.focus(); return; }
    if (act === 'undo-no') { syncUi = {}; draw(); root.querySelector('[data-sync-act="undo"]')?.focus(); return; }
    if (act === 'later') { syncUi = {}; syncCtl.decline(); return; }
    if (act === 'enable') { syncUi = {}; await syncCtl.enable(); return; }
    if (act === 'now') { syncUi = { busy: true }; draw(); await syncCtl.syncNow(); syncUi = {}; draw(); return; }
    if (act === 'import') {
      syncUi = { busy: true }; draw();
      const r = await syncCtl.importNow();
      syncUi = r.ok ? { msg: importDoneText(L, r.counts) } : { error: r.error === 'offline' ? 'offline' : 'failed' };
      draw();
      return;
    }
    if (act === 'undo-yes') {
      syncUi = { busy: true, confirmUndo: true }; draw();
      const r = await syncCtl.undoImport();
      syncUi = r.ok ? { msg: syncT(L, 'undone') } : { error: r.error === 'offline' ? 'offline' : 'failed' };
      draw();
      root.querySelector('#dash-sync [data-sync-act]')?.focus();
    }
  }

  async function manage() {
    model.manageError = null;
    const r = await call('/api/create-portal-session', { method: 'POST', body: { email: model.account?.email, return_url: win.location.href } });
    if (r.status === 200 && typeof r.body.url === 'string' && /^https:\/\//.test(r.body.url)) { win.location.assign(r.body.url); return; }
    model.manageError = r.status === 0 ? 'offline' : 'generic'; draw();
  }

  root.addEventListener('click', e => {
    const star = e.target.closest('[data-dash-rate]');
    if (star) {
      const next = setRating(parseRatings(read(RATINGS_KEY)), star.getAttribute('data-dash-rate'), Number(star.getAttribute('data-stars')));
      try { storage.setItem(RATINGS_KEY, serializeRatings(next)); } catch (_) { /* storage unavailable */ }
      const id = star.getAttribute('data-dash-rate');
      const rated = corpus.find(r => String(r.id) === id);
      const n = ratingOf(next, id);
      model = buildModel({ L, account: model.account, state: model.state, corpus, store: readStore(), images, listGroups: model.list?.groups });
      if (rated && n) model.rateMsg = dashT(L, 'rateSaved', { name: recipeName(rated, L), n });
      draw();
      // keep keyboard focus on the rating box (the rated recipe leaves the queue)
      const box = root.querySelector('[data-dash-rate-box]');
      (box?.querySelector(`[data-dash-rate="${CSS.escape(id)}"][aria-pressed="true"]`) || box?.querySelector('button') || box)?.focus?.();
      return;
    }
    const skip = e.target.closest('[data-dash-skip]');
    if (skip) {
      try { storage.setItem(SKIP_KEY, addSkip(read(SKIP_KEY), weekKey(new Date()), skip.getAttribute('data-dash-skip'))); } catch (_) { /* storage unavailable */ }
      model = buildModel({ L, account: model.account, state: model.state, corpus, store: readStore(), images, listGroups: model.list?.groups });
      draw();
      const box = root.querySelector('[data-dash-rate-box]');
      (box?.querySelector('button') || box)?.focus?.();
      return;
    }
    const sAct = e.target.closest('[data-sync-act]')?.getAttribute('data-sync-act');
    if (sAct) { syncAction(sAct); return; }
    const act = e.target.closest('[data-dash-act]')?.getAttribute('data-dash-act');
    if (act === 'retry') load();
    if (act === 'manage') manage();
  });
  root.addEventListener('change', e => {
    const sel = e.target.closest('[data-dash-lang]');
    if (!sel) return;
    const u = new win.URL(win.location.href);
    u.searchParams.set('lang', acctLang(sel.value));
    win.location.assign(u.pathname + u.search);
  });
  // another tab changed the plan or the ratings: show the fresh numbers
  win.addEventListener('storage', e => { if (model.state === 'ok' && ['mp:plan', HISTORY_KEY, RATINGS_KEY, HOUSEHOLD_KEY, PANTRY_KEY, SKIP_KEY].includes(e.key)) load(); });

  load();
  return { reload: load };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('dash-root')) mountDashboard();
