// public/js/pro-client.js — the client's page for working with a dietitian or
// a trainer (/cont/specialist/), plan V3 phase F (F2 consents, F5 the
// published plan and feedback).
//
// The client decides everything here: which categories the professional may
// see (none ticked by default when accepting; each can be withdrawn at any
// time, which deletes at once what the professional wrote under it), whether
// to mark meals, and when to end the collaboration. The access log shows each
// time the professional opened their data. An invitation link carries its
// secret after "#i=": the page moves it out of the address bar at once and
// keeps it in this tab only.
import { ACCOUNT_ENDPOINT, esc, boxSectionHtml, mountAccount } from './account.js';
import { acctLang } from './account-strings.js';
import { wireProfileMenu } from './profile-menu.js';
import { pdT } from './pro-dash-strings.js';
import { occT } from './pro-occupations-strings.js';
import { CATALOG_ENDPOINT, mealPartsHtml, planNoteHtml, nutritionHtml, goalText } from './pro-catalog-view.js';
import { catT } from './pro-catalog-strings.js';
import { weekOf, addWeeks, inviteFromHash, isoDate } from './household-core.js';
import { docT } from './pro-plan-doc-strings.js';
import { recipeImageIndex } from './recipe-image-index.js';
import { recipeName, recipeHref } from './dashboard-core.js';
import { CATEGORIES, trainerView, dayOf, mealOf, dayTotals, weekDays, markable, planDocHref } from './pro-dash-core.js';
import { PRO_ENDPOINT, pdHeader, flash, messageScreen, proCardHtml, practiceLabel, fmtDate, relTime, weekdayNames, nutTextLong, dayUnknownHtml, makeCaller, makeDraw } from './pro-dash.js';

export const PC_INVITE_KEY = 'mp:pc-invite';   // sessionStorage: this tab only
const WEEKS_BACK = 4, WEEKS_AHEAD = 2;

/** Which screen to show (pure; tested). */
export function clientPageState({ status, mine, token, preview }) {
  if (status === 404) return 'notEnabled';
  if (token && preview) return 'invite';
  if (status === 401) return 'signedOut';
  if (status !== 200 || !mine) return 'error';
  return 'ok';
}

const btn = (L, act, key, { cls = 'o', attrs = '', disabled = false, vars } = {}) =>
  `<button type="button" class="d-btn ${cls}" data-pc-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${esc(pdT(L, key, vars))}</button>`;

/** V3-CAT2: what two of the consents also cover while the professional catalogue is on. */
const alsoCovers = (m, c) => { const k = m.account?.features?.catalog === true ? { targets: 'consentNutrients', restrictions: 'consentAllergens' }[c] : null; return k ? ` ${esc(catT(m.L, k))}` : ''; };

function inviteScreen(m) {
  const L = m.L;
  const p = m.preview || { status: 'unknown' };
  if (p.status !== 'ok') {
    const key = { used: 'invite_used', expired: 'invite_expired', limited: 'rate_limited' }[p.status] || 'invite_unknown';
    return `<main id="pc-main" class="d-msg" tabindex="-1"><h1>${esc(pdT(L, 'invEyebrow'))}</h1><p role="alert">${esc(pdT(L, key))}</p>${btn(L, 'drop-invite', 'backPlanner', { cls: 'p' })}</main>`;
  }
  const pro = p.pro || {};
  const signedIn = !!m.account;
  const ticked = m.ui?.grant || [];
  const cats = (p.requested || []).filter(c => CATEGORIES.includes(c));
  const list = `<ul class="pc-cons">${cats.map(c => `<li><label><input type="checkbox" data-pc-grant="${c}"${ticked.includes(c) ? ' checked' : ''}${signedIn ? '' : ' disabled'}><span><b>${esc(pdT(L, `cat_${c}`))}</b></span><p>${esc(pdT(L, `desc_${c}`))}${alsoCovers(m, c)}</p></label></li>`).join('')}</ul>`;
  return `<main id="pc-main" tabindex="-1"><div class="d-wrap pd-wrap"><section class="d-sec pd-sec pc-inv" aria-labelledby="pc-inv-h"><div class="d-sh"><span class="ic" aria-hidden="true">✉️</span><h2 id="pc-inv-h" dir="auto">${esc(pdT(L, 'invTitle', { name: pro.full_name || '' }))}</h2></div><div class="pd-in">`
    + flash(m, 'invite')
    + proCardHtml(L, pro)
    + (trainerView(pro) ? `<p class="pd-note">${esc(pdT(L, 'trainerLimit'))}</p>` : '')
    + `<h3>${esc(pdT(L, 'invAsk'))}</h3>${list}`
    + (signedIn
      ? `<div class="pd-acts">${btn(L, 'accept', 'invAccept', { cls: 'p', disabled: !!m.ui?.busy })}${btn(L, 'drop-invite', 'invDecline')}</div>`
      : `<p>${esc(pdT(L, 'invSignIn'))}</p><p class="d-small">${esc(pdT(L, 'signInClient'))}</p><div class="pd-signin">${boxSectionHtml(L)}</div>`)
    + `</div></section></div></main>`;
}

const has = (x, cat) => (x.consents || []).some(c => c.category === cat);

function consentsBox(m, x) {
  const L = m.L;
  const cats = (x.requested || []).filter(c => CATEGORIES.includes(c));
  return `<div class="pd-box" id="pc-cons-${esc(x.id)}" tabindex="-1"><h3>${esc(pdT(L, 'consentsTitle'))}</h3>${flash(m, `cons-${x.id}`)}<ul class="pc-cons">`
    + cats.map(c => {
      const on = has(x, c);
      // V3-P2: one occupation stopped while another still counts (the full stop has its own banner)
      const off = on && x.pro?.still_verified !== false && Array.isArray(x.pro?.allows) && !x.pro.allows.includes(c);
      return `<li><b>${esc(pdT(L, `cat_${c}`))}: ${esc(pdT(L, on ? 'yes' : 'no'))}</b><p>${esc(pdT(L, `desc_${c}`))}${alsoCovers(m, c)}</p>${off ? `<p class="pc-off">${esc(occT(L, 'catStopped'))}</p>` : ''}`
        + (!on && x.state === 'closed' ? '' : btn(L, 'consent', on ? 'withdraw' : 'give', { cls: on ? 'o danger' : 'o', attrs: ` data-id="${esc(x.id)}" data-cat="${c}" data-on="${on ? 1 : 0}"`, disabled: !!m.ui?.busy })) + `</li>`;
    }).join('')
    + `<li><b>${esc(pdT(L, 'cat_weight'))}: ${esc(pdT(L, 'later'))}</b></li></ul></div>`;
}

function setBox(m, x) {
  const L = m.L;
  const t = x.targets || {};
  const lines = [];
  if (Number.isFinite(t.kcal)) {
    lines.push(trainerView(x.pro) && Number.isFinite(t.rest_kcal)
      ? `${pdT(L, 'trainingDay')}: ${pdT(L, 'targetsShort', { kcal: t.kcal, p: t.protein })} · ${pdT(L, 'restDay')}: ${pdT(L, 'targetsShort', { kcal: t.rest_kcal, p: t.rest_protein })}`
      : pdT(L, 'targetsShort', { kcal: t.kcal, p: t.protein }));
  }
  if ((x.diets || []).length) lines.push(pdT(L, 'dietsLine', { list: x.diets.map(d => pdT(L, `diet_${d}`)).join(', ') }));
  if ((x.training_days || []).length) lines.push(pdT(L, 'trainingDaysLine', { list: x.training_days.map(d => weekdayNames(L, 'long')[d - 1]).join(', ') }));
  const cat = m.catGoals?.[x.id];
  const limits = Object.entries(cat?.goals || {}).map(([k, g]) => goalText(L, k, g));
  if (limits.length) lines.push(`${catT(L, 'clientGoals')} — ${limits.join('; ')}`);
  if (cat?.avoid?.length) lines.push(`${catT(L, 'avoidTitle')}: ${cat.avoid.map(a => catT(L, `a_${a}`)).join(', ')}`);
  if (!lines.length) return '';
  return `<div class="pd-box"><h3>${esc(pdT(L, 'setForYou'))}</h3><ul class="pc-set">${lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></div>`;
}

/** The recipe of a plan meal in the reader's language (by its id), else the label the professional saw. */
export function mealName(meal, corpus, L) {
  const r = (corpus || []).find(rr => String(rr.id) === String(meal.ref));
  return { text: r ? recipeName(r, L) : meal.label, href: r ? recipeHref(r, L) : null };
}

function markForm(m, x, slot, mark) {
  const L = m.L;
  const f = m.ui?.mark;
  if (!f || f.id !== x.id || f.slot !== slot) return '';
  const cooked = f.status === 'cooked';
  const stars = [1, 2, 3, 4, 5].map(n => `<label><input type="radio" name="pc-stars" value="${n}"${(f.stars ?? mark?.stars) === n ? ' checked' : ''} data-pc-keep-r> ${'★'.repeat(n)}<span class="pr-sr">${n}</span></label>`).join('');
  const rec = [[true, 'mYes'], [false, 'mNo']].map(([v, k]) => `<label><input type="radio" name="pc-rec" value="${v}"${(f.recommend ?? mark?.recommend) === v ? ' checked' : ''}> ${esc(pdT(L, k))}</label>`).join('');
  return `<div class="pc-mark" role="group" aria-label="${esc(pdT(L, cooked ? 'mCooked' : 'mSkipped'))}"><b>${esc(pdT(L, cooked ? 'mCooked' : 'mSkipped'))}</b>`
    + (cooked ? `<fieldset><legend>${esc(pdT(L, 'mStars'))}</legend>${stars}</fieldset><fieldset><legend>${esc(pdT(L, 'mRecommend'))}</legend>${rec}</fieldset>` : '')
    + `<label class="pd-f"><span>${esc(pdT(L, 'mNote', { name: proName(L, x) }))}</span><textarea id="pc-note" maxlength="280" dir="auto" data-pc-keep>${esc(mark?.note || '')}</textarea></label><p class="d-small">${esc(occT(L, 'healthHint'))}</p>`
    + `<div class="pd-acts">${btn(L, 'mark-save', 'mSave', { cls: 'p', attrs: ` data-id="${esc(x.id)}" data-slot="${slot}"`, disabled: !!m.ui?.busy })}${btn(L, 'mark-cancel', 'cancel')}</div></div>`;
}

function planBox(m, x) {
  const L = m.L;
  const week = x.week;
  const now = m.now || new Date();
  const thisWeek = weekOf(now);
  const nav = `<div class="pd-weeks" role="group" aria-label="${esc(pdT(L, 'cPlanTitle'))}">`
    + btn(L, 'week', 'prevWeek', { attrs: ` data-week="${addWeeks(week, -1)}"`, disabled: addWeeks(week, -1) < addWeeks(thisWeek, -WEEKS_BACK) })
    + `<span class="pd-wk on" aria-current="date">${esc(fmtDate(week, L, { day: 'numeric', month: 'short' }))} – ${esc(fmtDate(weekDays(week)[6], L, { day: 'numeric', month: 'short' }))}</span>`
    + btn(L, 'week', 'nextWeek', { attrs: ` data-week="${addWeeks(week, 1)}"`, disabled: addWeeks(week, 1) > addWeeks(thisWeek, WEEKS_AHEAD) }) + `</div>`;
  if (!x.plan || !Object.keys(x.plan).length) return `<div class="pd-box pd-plan" id="pc-plan-${esc(x.id)}" tabindex="-1"><h3>${esc(pdT(L, 'cPlanTitle'))}</h3>${nav}<p class="pd-muted">${esc(pdT(L, 'cNoPlan'))}</p></div>`;
  const marks = new Map((x.marks || []).map(k => [k.slot, k]));
  const dts = x.day_types;
  const days = weekDays(week);
  const today = isoDate(now);
  const shares = has(x, 'feedback') || has(x, 'adherence');
  const dayHtml = [1, 2, 3, 4, 5, 6, 7].map(d => {
    const tot = dayTotals(x.plan, d);
    const type = dts ? dts[d - 1] : null;
    const rows = ['l', 'c'].map(c => {
      const slot = `d${d}${c}`;
      const meal = x.plan[slot];
      if (!meal) return `<li class="pd-meal"><span class="pd-ml">${esc(pdT(L, mealOf(slot)))}</span><span class="pd-mn pd-muted">${esc(pdT(L, 'emptySlot'))}</span></li>`;
      const nm = mealName(meal, m.corpus, L);
      const mk = marks.get(slot);
      const can = x.state !== 'closed' && markable(week, slot, now);   // a closed collaboration takes no new marks (removing one still works)
      const done = mk ? `<span class="pc-done">✓ ${esc(pdT(L, mk.status === 'cooked' ? 'mCooked' : 'mSkipped'))}${mk.stars ? ` · ${'★'.repeat(mk.stars)}` : ''}</span>` : '';
      const actions = !can ? '' : mk
        ? btn(L, 'mark-open', 'swap', { attrs: ` data-id="${esc(x.id)}" data-slot="${slot}" data-status="${mk.status}"` }) + btn(L, 'unmark', 'mClear', { attrs: ` data-id="${esc(x.id)}" data-slot="${slot}"`, disabled: !!m.ui?.busy })
        : btn(L, 'mark-open', 'mCooked', { attrs: ` data-id="${esc(x.id)}" data-slot="${slot}" data-status="cooked"` }) + btn(L, 'mark-open', 'mSkipped', { attrs: ` data-id="${esc(x.id)}" data-slot="${slot}" data-status="skipped"` });
      const img = !meal.items && nm.href ? recipeImageIndex[meal.ref] : null;
      return `<li class="pd-meal"><span class="pd-ml">${esc(pdT(L, mealOf(slot)))}</span><span class="pd-mn${img ? ' pc-pic' : ''}" dir="auto">${img ? `<img src="${esc(img)}" alt="" width="72" height="54" loading="lazy" referrerpolicy="no-referrer">` : ''}<span>${nm.href ? `<a href="${esc(nm.href)}">${esc(nm.text)}</a>` : esc(nm.text)} ${done}</span></span>`
        + `<span class="pd-nut">${esc(nutTextLong(L, meal.kcal, meal.protein))}</span><span class="pd-ma">${actions}</span>${mealPartsHtml(L, meal, m.cat?.[x.id], { client: true })}${markForm(m, x, slot, mk)}</li>`;
    }).join('');
    const isToday = days[d - 1] === today;
    return `<li class="pd-day${type === 'T' ? ' tr' : ''}${isToday ? ' pc-today' : ''}"${isToday ? ' aria-current="date"' : ''}><div class="pd-dh">${isToday ? `<span class="pd-tag">${esc(new Intl.RelativeTimeFormat(acctLang(L), { numeric: 'auto' }).format(0, 'day'))}</span>` : ''}<b>${esc(fmtDate(days[d - 1], L, { weekday: 'long', day: 'numeric', month: 'short' }))}</b>`
      + (type ? `<span class="pd-tag${type === 'R' ? ' rest' : ''}">${esc(pdT(L, type === 'T' ? 'dayTraining' : 'dayRest'))}</span>` : '')
      + `</div><ul class="pd-meals">${rows}</ul><p class="pd-tot"><span>${esc(pdT(L, 'dayTotal'))}: ${esc(nutTextLong(L, tot.count && !tot.unknown ? tot.kcal : NaN, tot.count && !tot.unknown ? tot.protein : NaN))}</span>${dayUnknownHtml(L, tot)}</p></li>`;
  }).join('');
  return `<div class="pd-box pd-plan" id="pc-plan-${esc(x.id)}" tabindex="-1"><h3>${esc(pdT(L, 'cPlanTitle'))}</h3>${nav}${flash(m, `plan-${x.id}`)}<p class="pc-doc"><a class="d-btn p" href="${esc(planDocHref(L, { id: x.id, week }))}">📄 ${esc(docT(L, 'open'))}</a></p>`
    + `<ol class="pd-days-list">${dayHtml}</ol>${nutritionHtml(L, x.plan, m.cat?.[x.id], { goals: m.catGoals?.[x.id]?.goals, dayNames: days.map(d => fmtDate(d, L, { weekday: 'short', day: 'numeric' })), id: `pc-nut-${esc(x.id)}` })}${planNoteHtml(L, x.plan, pdT(L, 'estimateNote'))}`
    + (shares ? '' : `<p class="d-small">${esc(pdT(L, 'mShareNote', { name: proName(L, x) }))}</p>`) + `</div>`;
}

function logBox(m, x) {
  const L = m.L;
  const now = (m.now || new Date()).getTime();
  const a = x.access || [];
  return `<div class="pd-box"><h3>${esc(pdT(L, 'logTitle'))}</h3>${a.length
    ? `<ul class="pc-log">${a.map(e => `<li><span>${esc(pdT(L, e.what === 'card' ? 'log_card' : 'log_list'))}</span><time datetime="${esc(e.at)}" title="${esc(fmtDate(e.at, L, { dateStyle: 'medium', timeStyle: 'short' }))}">${esc(relTime(e.at, L, now))}</time></li>`).join('')}</ul>`
    : `<p class="pd-muted">${esc(pdT(L, 'logNone'))}</p>`}</div>`;
}

// D-PRO-9 4A: a collaboration whose professional deleted the account has no card any more
const proGone = x => x.closed_reason === 'pro_deleted' || !x.pro;
const proName = (L, x) => x.pro?.full_name || (proGone(x) ? occT(L, 'proGoneName') : '');

function leaveBox(m, x) {
  const L = m.L;
  const name = proName(L, x);
  const confirm = m.ui?.confirm === `leave-${x.id}`
    ? `<div class="pd-confirm" role="alertdialog" aria-labelledby="pc-leave-q-${esc(x.id)}"><p id="pc-leave-q-${esc(x.id)}">${esc(pdT(L, 'leaveConfirm', { name }))}</p>${btn(L, 'leave', 'endYes', { cls: 'p danger', attrs: ` data-id="${esc(x.id)}" data-sure="1"` })}${btn(L, 'confirm-cancel', 'cancel')}</div>`
    : btn(L, 'leave', 'endAsk', { cls: 'o danger', attrs: ` data-id="${esc(x.id)}"` });
  return `<div class="pd-end">${confirm}</div>`;
}

/** V3-P2 (A13): the professional's verification does not hold now: say what that means. */
// D-PRO-9: the professional's Pro access ended (suspended up to 60 days, then closed)
function suspended(L, p, x) {
  const box = (t, txt) => `<div class="pc-susp" role="status"><b>${esc(t)}</b><p>${esc(txt)}</p></div>`;
  if (x.closed_reason === 'pro_deleted') return box(occT(L, 'proGoneTitle'), occT(L, 'proGoneText', { date: fmtDate(x.closed_at, L) }));
  if (x.state === 'closed') return box(occT(L, 'lapseClosedTitle'), occT(L, 'lapseClosedText', { name: p.full_name || '', date: fmtDate(x.closed_at, L) }));
  if (x.state === 'suspended') return box(occT(L, 'suspTitle'), occT(L, 'lapseSuspText', { name: p.full_name || '', date: fmtDate(x.closes_at, L) }));
  return p.still_verified === false
    ? `<div class="pc-susp" role="status"><b>${esc(occT(L, 'suspTitle'))}</b><p>${esc(occT(L, 'suspText', { name: p.full_name || '' }))}</p></div>` : '';
}

function proSection(m, x) {
  const L = m.L;
  const p = x.pro || {};
  return `<section class="d-sec pd-sec pc-pro" id="pc-pro-${esc(x.id)}" aria-labelledby="pc-pro-h-${esc(x.id)}"><div class="d-sh"><span class="ic" aria-hidden="true">${trainerView(p) ? '🏋️' : '🥗'}</span><h2 id="pc-pro-h-${esc(x.id)}" dir="auto">${esc(proGone(x) ? proName(L, x) : [p.full_name, practiceLabel(L, p)].filter(Boolean).join(' · '))}</h2></div>`
    + suspended(L, p, x)
    + `<div class="pd-card-grid"><div class="pd-card-main">${planBox(m, x)}</div><div class="pd-card-side"><div class="pd-box">${proGone(x) ? `<p class="pd-muted">${esc(occT(L, 'proGoneName'))}</p>` : proCardHtml(L, p)}${trainerView(p) ? `<p class="pd-note">${esc(pdT(L, 'trainerLimit'))}</p>` : ''}</div>`
    + `${consentsBox(m, x)}${setBox(m, x)}${logBox(m, x)}${leaveBox(m, x)}</div></div></section>`;
}

/** The whole page for a model (pure; tested). */
export function renderClient(m) {
  const L = m.L;
  const s = m.state;
  const h = pdHeader(m, 'specialist').replace('href="#pd-main"', 'href="#pc-main"');
  const fix = html => html.replace('id="pd-main"', 'id="pc-main"');
  if (s === 'loading') return h + fix(messageScreen(m, 'titleClient', 'loading'));
  if (s === 'notEnabled') return h + fix(messageScreen(m, 'titleClient', 'notEnabled', `<a class="d-btn p" href="/${L}/">${esc(pdT(L, 'backPlanner'))}</a>`));
  if (s === 'error') return h + fix(messageScreen(m, 'titleClient', m.offline ? 'offlineLoad' : 'loadError', btn(L, 'retry', 'retry', { cls: 'p' })));
  if (s === 'signedOut') return h + `<main id="pc-main" class="d-msg" tabindex="-1"><h1>${esc(pdT(L, 'titleClient'))}</h1><p>${esc(pdT(L, 'signInText'))}</p><div class="pd-signin">${boxSectionHtml(L)}</div></main>`;
  if (s === 'invite') return h + flash(m) + inviteScreen(m);
  const pros = m.mine?.pros || [];
  const intro = `<section class="d-band"><div class="d-band-in"><div><h1>${esc(pdT(L, 'titleClient'))}</h1><p class="d-prof">${esc(occT(L, 'clientLead'))}</p></div></div></section>`;
  return h + `<main id="pc-main" tabindex="-1">${intro}${flash(m)}<div class="d-wrap pd-wrap">`
    + (pros.length ? pros.map(x => proSection(m, x)).join('') : `<section class="d-sec pd-sec"><p class="pd-empty">${esc(pdT(L, 'cEmpty'))}</p></section>`)
    + `</div></main>`;
}

// ── wiring (browser only) ───────────────────────────────────────────────────
export function mountClient({ win = window, doc = document } = {}) {
  const root = doc.getElementById('pc-root');
  if (!root) return null;
  wireProfileMenu({ doc });
  const { call } = makeCaller(win);
  const tabStore = (() => { try { return win.sessionStorage; } catch (_) { return null; } })();
  const qLang = new URLSearchParams(win.location.search).get('lang');
  let L = acctLang(qLang || doc.documentElement.lang || 'en');
  let token = inviteFromHash(win.location.hash);
  if (token) {
    try { tabStore?.setItem(PC_INVITE_KEY, token); } catch (_) { /* private mode */ }
    try { win.history.replaceState(null, '', win.location.pathname + win.location.search); } catch (_) { /* old browser */ }
  } else { try { token = tabStore?.getItem(PC_INVITE_KEY) || null; } catch (_) { token = null; } }
  const dropToken = () => { token = null; try { tabStore?.removeItem(PC_INVITE_KEY); } catch (_) { /* ignore */ } };

  let model = { L, state: 'loading', ui: {} };
  let account = null;
  let corpus = null;
  let week = weekOf(new Date());
  /** V3-CAT1: what the catalogue meals of the shown plans are made of ({ link id: { ref: … } }). */
  async function loadCat(mine) {
    if (account?.features?.catalog !== true) return null;
    const xs = (mine?.pros || []).filter(x => Object.values(x.plan || {}).some(v => v.items));
    const rs = await Promise.all(xs.map(x => call(`${CATALOG_ENDPOINT}?view=plan&id=${encodeURIComponent(x.id)}&week=${x.week}`)));
    return Object.fromEntries(xs.map((x, i) => [x.id, rs[i].status === 200 ? rs[i].body : null]));
  }
  /** V3-CAT2: limits and allergens to avoid, as the professional wrote them. */
  async function loadGoals(mine) {
    if (account?.features?.catalog !== true) return null;
    const xs = mine?.pros || [], rs = await Promise.all(xs.map(x => call(`${CATALOG_ENDPOINT}?view=goals&id=${encodeURIComponent(x.id)}`)));
    return Object.fromEntries(xs.map((x, i) => [x.id, rs[i].status === 200 ? rs[i].body : null]));
  }
  const setDoc = () => { doc.documentElement.lang = L; doc.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr'; doc.title = `${pdT(L, 'titleClient')} · Meal-Planner`; };
  const draw0 = makeDraw({ root, doc, render: renderClient, keepAttr: 'data-pc-keep', actAttr: 'data-pc-act', after: mm => {
    if (mm.state === 'signedOut' || (mm.state === 'invite' && !mm.account && mm.preview?.status === 'ok')) {
      // working with a specialist needs no questionnaire: close the one the box may open right after sign-in
      const acct = mountAccount({ lang: L, doc, win, hooks: { onSignedIn: () => { win.setTimeout(() => { try { acct?.closeDialog?.(); } catch (_) { /* ignore */ } load(); }, 0); } } });
    }
  } });
  const draw = (focus = null) => { setDoc(); draw0(model, focus); };
  const setModel = next => { model = { ...model, ...next, L, account, corpus, now: new Date(), offline: win.navigator.onLine === false }; };
  async function loadCorpus() {
    if (corpus) return;
    try { const pack = await import(`./recipe-packs/${L}.js`); corpus = Array.isArray(pack.recipes) ? pack.recipes.slice() : []; } catch (_) { corpus = null; }
  }

  async function load(focus = '#pc-main') {
    setModel({ state: 'loading', ui: {} }); draw();
    const r = await call(`${PRO_ENDPOINT}?view=mine&week=${week}`);
    account = null;
    if (r.status === 200) {
      const a = await call(ACCOUNT_ENDPOINT);
      account = a.status === 200 ? a.body : null;
      if (!qLang && account?.profile?.lang) L = acctLang(account.profile.lang);
    }
    let preview = null;
    if (token && r.status !== 404) {
      const p = await call(PRO_ENDPOINT, { method: 'POST', body: { action: 'preview', token }, auth: false });
      preview = p.status === 200 ? p.body : { status: p.status === 0 ? 'offline' : p.status === 429 ? 'limited' : 'unknown' };
      // a used, expired or cancelled link is shown once: it must not hide the client's own page on the next visit
      if (p.status === 200 && preview.status !== 'ok') { try { tabStore?.removeItem(PC_INVITE_KEY); } catch (_) { /* ignore */ } }
      if (preview.status === 'offline') { setModel({ state: 'error', ui: {} }); draw('#pc-main'); return; }
    }
    const state = clientPageState({ status: r.status, mine: r.body, token, preview });
    if (state === 'ok') await loadCorpus();
    setModel({ state, mine: r.status === 200 ? r.body : null, cat: state === 'ok' ? await loadCat(r.body) : null, catGoals: state === 'ok' ? await loadGoals(r.body) : null, preview, ui: {} });
    draw(focus);
  }
  async function refresh(focus = null) {
    const r = await call(`${PRO_ENDPOINT}?view=mine&week=${week}`);
    if (r.status === 200) setModel({ mine: r.body, cat: await loadCat(r.body), catGoals: await loadGoals(r.body) });
    else if (r.status === 401) { await load(); return false; }
    draw(focus);
    return true;
  }
  const errKey = r => (r.status === 0 ? 'offlineAct' : r.status === 429 ? 'rate_limited' : r.body?.error && pdT(L, r.body.error) !== r.body.error ? r.body.error : 'genericError');
  async function act(body, { at = null, okKey = null, focus = null } = {}) {
    if (model.ui.busy) return null;
    setModel({ ui: { ...model.ui, busy: true, msg: null } }); draw();
    const r = await call(PRO_ENDPOINT, { method: 'POST', body });
    const ui = { ...model.ui, busy: false, confirm: null, mark: null };
    if (r.status === 200) { ui.msg = okKey ? { kind: 'ok', key: okKey, at } : null; setModel({ ui }); await refresh(focus); }
    else { ui.msg = { kind: 'err', key: errKey(r), at }; setModel({ ui }); if (r.status === 401) { await load(); return r; } if (r.status === 404) await refresh(); draw(focus); }
    return r;
  }

  root.addEventListener('click', async e => {
    const el = e.target.closest?.('[data-pc-act]');
    if (!el || el.disabled) return;
    const a = el.getAttribute('data-pc-act');
    const id = el.getAttribute('data-id');
    const slot = el.getAttribute('data-slot');
    if (a === 'retry') { load(); return; }
    if (a === 'drop-invite') { dropToken(); if (model.state === 'invite' && !model.account) { win.location.href = `/${L}/`; return; } load(); return; }
    if (a === 'accept') {
      const granted = [...root.querySelectorAll('[data-pc-grant]:checked')].map(x => x.getAttribute('data-pc-grant'));
      setModel({ ui: { ...model.ui, busy: true, msg: null } }); draw();
      const r = await call(PRO_ENDPOINT, { method: 'POST', body: { action: 'accept', token, granted } });
      if (r.status === 200) { dropToken(); await load(); setModel({ ui: { msg: { kind: 'ok', key: 'invAccepted' } } }); draw('#pc-main'); return; }
      setModel({ ui: { ...model.ui, busy: false, grant: granted, msg: { kind: 'err', key: errKey(r), at: 'invite' } } }); draw();
      if (r.status === 410 || (r.status === 409 && r.body?.error === 'already_client')) dropToken();
      return;
    }
    if (a === 'consent') {
      const on = el.getAttribute('data-on') === '1';
      await act({ action: 'consent', id, category: el.getAttribute('data-cat'), granted: !on }, { at: `cons-${id}`, okKey: on ? 'withdrawn' : 'granted', focus: `#pc-cons-${id}` });
      return;
    }
    if (a === 'week') { week = el.getAttribute('data-week'); setModel({ ui: {} }); await refresh(`[data-pc-act="week"][data-week]`); return; }
    if (a === 'mark-open') { setModel({ ui: { ...model.ui, mark: { id, slot, status: el.getAttribute('data-status') } } }); draw(`[data-pc-act="mark-save"]`); return; }
    if (a === 'mark-cancel' || a === 'confirm-cancel') { setModel({ ui: { ...model.ui, mark: null, confirm: null } }); draw(); return; }
    if (a === 'mark-save') {
      const f = model.ui.mark;
      const cooked = f.status === 'cooked';
      const stars = cooked ? Number(root.querySelector('input[name="pc-stars"]:checked')?.value || 0) || null : null;
      const recV = cooked ? root.querySelector('input[name="pc-rec"]:checked')?.value : undefined;
      const note = root.querySelector('#pc-note')?.value?.trim() || null;
      await act({ action: 'mark', id, week, slot, status: f.status, stars, recommend: recV === undefined ? null : recV === 'true', note }, { at: `plan-${id}`, okKey: 'marked', focus: `#pc-plan-${id}` });
      return;
    }
    if (a === 'unmark') { await act({ action: 'unmark', id, week, slot }, { at: `plan-${id}`, okKey: 'saved', focus: `#pc-plan-${id}` }); return; }
    if (a === 'leave') {
      if (!el.hasAttribute('data-sure')) { setModel({ ui: { ...model.ui, confirm: `leave-${id}` } }); draw(`[data-pc-act="leave"][data-sure]`); return; }
      await act({ action: 'leave', id }, { okKey: 'left', focus: '#pc-main' });
    }
  });
  root.addEventListener('change', e => {
    if (e.target.matches?.('[data-pd-lang]')) {
      L = acctLang(e.target.value);
      const u = new URL(win.location.href); u.searchParams.set('lang', L); try { win.history.replaceState(null, '', u.pathname + u.search); } catch (_) { /* ignore */ }
      corpus = null;
      loadCorpus().then(() => { setModel({}); draw('[data-pd-lang]'); });
      setModel({}); draw('[data-pd-lang]');
    }
    if (e.target.matches?.('[data-pc-grant]')) setModel({ ui: { ...model.ui, grant: [...root.querySelectorAll('[data-pc-grant]:checked')].map(x => x.getAttribute('data-pc-grant')) } });
  });
  win.addEventListener('online', () => { if (model.state === 'error') load(); });
  load();
  return { reload: load };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('pc-root')) mountClient();
