// public/js/pro-catalog.js — the professional catalogue (/cont/pro/catalog/),
// V3-CAT1: foods and recipes with the source of every value, a meal builder that
// writes into a client's working plan, and the human review (reviewers, registrars).
// Everything comes from /api/pro-catalog → database functions that check the
// caller; the page decides nothing about rights, approval or totals in a plan.
import { ACCOUNT_ENDPOINT, esc, boxSectionHtml, mountAccount } from './account.js';
import { acctLang } from './account-strings.js';
import { wireProfileMenu } from './profile-menu.js';
import { pdT } from './pro-dash-strings.js';
import { catT, catHas } from './pro-catalog-strings.js';
import { weekOf, addWeeks } from './household-core.js';
import { weekDays, approx } from './pro-dash-core.js';
import { PRO_ENDPOINT, pdHeader, fmtDate, relTime, ltr, makeCaller, makeDraw } from './pro-dash.js';
import { NUTRIENTS, FILTER_NUTRIENTS, STATUSES, DECISION_KINDS, OUTCOMES, ROLE_OF, CHECKS, REVOKE_REASONS, MAX_COMPONENTS, MIN_GRAMS, FORMS, MEASURES, avoidCheck, defaultQty, qtyValid, totals, planFigure, nameIn, show, unitOf, mealLabel } from './pro-catalog-core.js';
import { CATALOG_ENDPOINT, nameHtml, tagsHtml, figure, allergensHtml, factsTable, sourcesHtml, recipeHtml } from './pro-catalog-view.js';
import { CATEGORIES, kitchenOn, recipeRef, kitchenHtml, readOwn, saveHtml, saveBody, saveFrom, emptySave } from './pro-catalog-kitchen.js';

const say = (L, key, vars) => (catHas(key) ? catT(L, key, vars) : pdT(L, key, vars));
const btn = (L, act, key, { cls = 'o', attrs = '', disabled = false, vars } = {}) => `<button type="button" class="d-btn ${cls}" data-cat-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${esc(say(L, key, vars))}</button>`;
const opt = (v, text, sel) => `<option value="${esc(v)}"${String(sel ?? '') === String(v) ? ' selected' : ''}>${esc(text)}</option>`;
const isTeam = me => !!(me?.founder || me?.registrar);
const isReviewer = me => (me?.roles || []).length > 0 || isTeam(me);
// V3-CAT2: products apart from ingredients and the own library, only where the database has them
export const tabsFor = m => ['food', ...(m.me?.kitchen ? ['product'] : []), 'recipe', ...(kitchenOn(m) ? ['kitchen'] : []), ...(isReviewer(m.me) ? ['review'] : []), ...(isTeam(m.me) ? ['team'] : [])];

export function pageState({ status, error }) {
  if (status === 200) return 'ok';
  if (status === 404) return 'notEnabled';
  if (status === 401) return 'signedOut';
  if (status === 403 && ['not_pro', 'pro_not_verified', 'pro_inactive'].includes(error)) return error === 'not_pro' ? 'notPro' : error;
  return 'error';
}
function flash(m, at = null) {
  const g = m.ui?.msg;
  if (!g || (g.at ?? null) !== at) return at ? '' : '<div class="pd-live"></div>';
  const p = `<p class="pr-msg pr-msg--${g.kind}" role="${g.kind === 'ok' ? 'status' : 'alert'}">${esc(say(m.L, g.key, g.vars))}${g.href ? ` <a href="${esc(g.href)}">${esc(catT(m.L, 'openPlan'))}</a>` : ''}${g.undo ? ` ${btn(m.L, g.undo.act, 'undo', { attrs: ` data-id="${esc(g.undo.id)}" data-on="1"` })}` : ''}${(g.notes || []).map(n => `<br>${esc(say(m.L, n))}`).join('')}</p>`;
  return at ? `<div class="pd-msg">${p}</div>` : `<div class="pd-live">${p}</div>`;
}

// ── list and filters ────────────────────────────────────────────────────────
function filterForm(m) {
  const L = m.L, f = m.filter, food = m.tab !== 'recipe', k2 = m.me.kitchen && food;
  return `<form class="pd-box cat-filter" data-cat-form="search" role="search"><label class="pd-f wide"><span>${esc(catT(L, 'search'))}</span><input type="search" id="cat-q" maxlength="100" value="${esc(f.q || '')}" data-cat-keep dir="auto"></label>`
    + (food ? `<label class="pd-f"><span>${esc(catT(L, 'category'))}</span><select id="cat-category" data-cat-keep>${opt('', catT(L, 'all'), f.category)}${CATEGORIES.map(c => opt(c, catT(L, `c_${c}`), f.category)).join('')}</select></label>` : '')
    + (k2 ? `<label class="pd-f"><span>${esc(catT(L, 'form'))}</span><select id="cat-form" data-cat-keep>${opt('', catT(L, 'all'), f.form)}${FORMS.map(x => opt(x, catT(L, `fm_${x}`), f.form)).join('')}</select></label>` : '')
    + `<label class="pd-f"><span>${esc(catT(L, 'status'))}</span><select id="cat-status" data-cat-keep>${opt('', catT(L, 'all'), f.status)}${STATUSES.map(s => opt(s, catT(L, `st_${s}`), f.status)).join('')}</select></label>`
    + (m.me.values ? `<label class="pd-f"><span>${esc(catT(L, 'nutrient'))}</span><select id="cat-nutrient" data-cat-keep>${opt('', '—', f.nutrient)}${FILTER_NUTRIENTS.map(k => opt(k, `${catT(L, `n_${k}`)}${k === 'energy_kcal' ? '' : ` (${unitOf(k)})`}`, f.nutrient)).join('')}</select></label>`
      + `<label class="pd-f"><span class="pr-sr">${esc(`${catT(L, 'op_min')} / ${catT(L, 'op_max')}`)}</span><select id="cat-op" data-cat-keep>${['min', 'max'].map(o => opt(o, catT(L, `op_${o}`), f.op)).join('')}</select></label>`
      + `<label class="pd-f"><span>${esc(`${catT(L, 'amount')} (${catT(L, food ? 'per100' : 'perServing')})`)}</span><input type="text" inputmode="decimal" id="cat-value" maxlength="9" value="${esc(f.value || '')}" data-cat-keep dir="ltr"></label>` : '')
    + (k2 && m.pro ? `<label class="cat-tick"><input type="checkbox" id="cat-mine" data-cat-keep${f.own ? ' checked' : ''}> ${esc(catT(L, 'ownOnly'))}</label>` : '')
    + `<button type="submit" class="d-btn p"${m.ui.busy ? ' disabled' : ''}>${esc(catT(L, 'apply'))}</button></form>`;
}
const maxParts = m => (m.me?.kitchen ? MAX_COMPONENTS : 10), minGrams = m => (m.me?.kitchen ? MIN_GRAMS : 1);
const inBasket = (m, ref) => m.basket.some(x => x.ref === ref);
function addButton(m, x, primary = false) {
  if (!m.pro) return '';
  const L = m.L, blocked = x.data_state === 'IMPORTED' || x.status === 'rejected' || x.status === 'withdrawn';
  return inBasket(m, x.ref) ? `<span class="cat-tag ok">✓ ${esc(catT(L, 'inMeal'))}</span>` : btn(L, 'add', 'toMeal', { cls: primary ? 'p' : 'o', attrs: ` data-ref="${esc(x.ref)}" aria-label="${esc(`${catT(L, 'toMeal')}: ${nameIn(x.names, L).text}`)}"`, disabled: blocked || !!m.ui.busy || m.basket.length >= maxParts(m) });
}
function listHtml(m) {
  const L = m.L, r = m.list;
  if (!r) return `<p class="pd-muted" role="status">${esc(pdT(L, 'loading'))}</p>`;
  const rows = r.items.map(x => `<li data-item="${esc(x.id)}"><div><b>${nameHtml(x.names, L)}</b>`
    + `<p>${esc([x.brand, x.category ? catT(L, `c_${x.category}`) : '', x.form ? catT(L, `fm_${x.form}`) : '', x.facts ? `${figure(L, 'energy_kcal', x.facts.energy_kcal)} · ${catT(L, 'n_protein_g')}: ${figure(L, 'protein_g', x.facts.protein_g)}${m.filter.nutrient && !['energy_kcal', 'protein_g'].includes(m.filter.nutrient) ? ` · ${catT(L, `n_${m.filter.nutrient}`)}: ${figure(L, m.filter.nutrient, x.facts[m.filter.nutrient])}` : ''} ${catT(L, x.kind === 'recipe' ? 'perServing' : 'per100')}` : ''].filter(Boolean).join(' · '))}</p>${tagsHtml(L, x)}</div>`
    + `<div class="cat-acts">${btn(L, 'open', 'details', { attrs: ` data-ref="${esc(x.ref)}" aria-label="${esc(`${catT(L, 'details')}: ${nameIn(x.names, L).text}`)}"` })}${addButton(m, x)}</div></li>`).join('');
  return `<div class="pd-box" id="cat-results" tabindex="-1"><h3 role="status">${esc(catT(L, 'results', { n: r.total }))}</h3>${r.unknown ? `<p class="pd-note">${esc(catT(L, 'hiddenUnknown', { n: r.unknown }))}</p>` : ''}`
    + (r.items.length ? `<ul class="cat-list">${rows}</ul>` : `<p class="pd-muted">${esc(catT(L, 'none'))}</p>`)
    + (r.items.length < r.total ? btn(L, 'more', 'more', { disabled: !!m.ui.busy }) : '') + `</div>`;
}

// ── one record ──────────────────────────────────────────────────────────────
function gatesHtml(L, gates) {
  return `<ul class="cat-plain">${DECISION_KINDS.filter(k => k in gates).map(k => `<li>${gates[k] ? '✓' : '○'} ${esc(catT(L, `g_${k}`))}: <b>${esc(catT(L, gates[k] ? 'done' : 'waiting'))}</b></li>`).join('')}</ul>`;
}
function itemHtml(m, r, { review = false } = {}) {
  const L = m.L, i = r.item, tr = !i.names[L], mine = i.mine === true;
  const tag = { mine, status: r.status, data_state: i.data_state, synthetic: i.synthetic };
  return `<section class="pd-box cat-item" id="cat-item" tabindex="-1" aria-labelledby="cat-item-h"><div class="cat-acts">${btn(L, 'close-item', 'close')}</div><h2 id="cat-item-h">${nameHtml(i.names, L)}</h2>${tagsHtml(L, tag)}${flash(m, 'item')}`
    + `<p class="d-small">${esc([i.brand, i.form ? `${catT(L, 'form')}: ${catT(L, `fm_${i.form}`)}` : '', i.category ? catT(L, `c_${i.category}`) : '', catT(L, 'version', { n: i.version }), ...(i.diets || []).map(d => pdT(L, `diet_${d}`))].filter(Boolean).join(' · '))}</p>`
    + (tr ? `<p class="pd-muted">${esc(catT(L, 'notTranslated'))}</p>` : '') + (i.name_status === 'ai_proposed' ? `<p class="pd-note">${esc(catT(L, 'aiName'))}</p>` : '')
    + (i.data_state === 'IMPORTED' ? `<p class="pd-warn">${esc(catT(L, 'catalog_not_eligible'))}</p>` : r.status !== 'approved' ? `<p class="pd-warn">${esc(catT(L, ['rejected', 'withdrawn'].includes(r.status) ? 'catalog_refused' : 'draftOnly'))}</p>` : '')
    + (review ? '' : `<div class="pd-acts">${addButton(m, { ...tag, ref: r.ref, names: i.names }, true)}</div>`)
    + `<h3>${esc(catT(L, 'nutrient'))}</h3>${factsTable(L, i)}<h3>${esc(catT(L, 'allergens'))}</h3>${allergensHtml(L, [i])}`
    + (i.kind === 'recipe' ? `<div class="cat-in-plan">${i.cooked === false ? `<p class="pd-note">${esc(catT(L, 'notCooked'))}</p>` : ''}${recipeHtml(L, i)}</div>` : '')
    + `<h3>${esc(catT(L, 'source'))}</h3>${sourcesHtml(L, i)}`
    + (review ? `<h3>${esc(catT(L, 'g_text_reading'))}</h3><ul class="cat-plain">${Object.entries(i.names).map(([l, t]) => `<li><b>${esc(l)}</b> <span lang="${esc(l)}" dir="auto">${esc(t)}</span></li>`).join('')}</ul>` : '')
    + (i.notes?.ro?.length ? `<details><summary>${esc(catT(L, 'notes'))}</summary><ul lang="ro">${i.notes.ro.map(n => `<li>${esc(n)}</li>`).join('')}</ul></details>` : '')
    + (i.warnings || []).map(w => `<p class="pd-warn">${esc(catT(L, `wn_${w}`))}</p>`).join('') + (mine ? '' : `<h3>${esc(catT(L, 'approvals'))}</h3>${gatesHtml(L, r.gates)}`) + `${r.approved_at ? `<p>${esc(`${catT(L, 'st_approved')}: ${fmtDate(r.approved_at, L)}`)}</p>` : ''}`
    + (r.reasons || []).filter(x => x.note).map(x => `<p class="pd-warn"><b>${esc(catT(L, `g_${x.kind}`))}</b>: <span dir="auto">${esc(x.note)}</span></p>`).join('')
    + `<p class="pd-note">${esc(catT(L, 'aiNotApproval'))}</p>`
    + (!review && !mine && m.pro && !['approved', 'requested'].includes(r.status) ? `<label class="pd-f wide"><span>${esc(catT(L, 'requestNote'))}</span><textarea id="cat-request-note" maxlength="1000" data-cat-keep dir="auto"></textarea></label>${btn(L, 'request', 'request', { disabled: !!m.ui.busy })}` : '')
    + (review ? reviewPanel(m, r) : '') + `</section>`;
}

// ── the meal ────────────────────────────────────────────────────────────────
function basketHtml(m) {
  const L = m.L, b = m.basket;
  if (!m.pro) return '';
  const head = `<section class="pd-box cat-side" id="cat-meal" tabindex="-1" aria-labelledby="cat-meal-h"><h3 id="cat-meal-h">${esc(catT(L, 'meal'))}</h3>${flash(m, 'meal')}`;
  if (!b.length) return `${head}<p class="pd-muted">${esc(catT(L, 'mealEmpty'))}</p>${kitchenOn(m) ? flash(m, 'save') : ''}</section>`;
  const items = `<ul class="cat-items">${b.map(x => `<li><span>${nameHtml(x.item.names, L)}</span><input type="text" inputmode="decimal" id="cat-qty-${esc(x.ref.replace(/[^a-z0-9]/g, '-'))}" data-cat-qty="${esc(x.ref)}" value="${esc(x.text)}" aria-label="${esc(`${catT(L, 'amount')}: ${nameIn(x.item.names, L).text}`)}"${x.qty === null ? ' aria-invalid="true"' : ''} dir="ltr"><span>${esc(x.item.kind === 'recipe' ? catT(L, 'unitServing') : 'g')}</span>${btn(L, 'drop', 'remove', { attrs: ` data-ref="${esc(x.ref)}" aria-label="${esc(`${pdT(L, 'remove')}: ${nameIn(x.item.names, L).text}`)}"` })}${measuresHtml(m, x)}</li>`).join('')}</ul>`;
  return `${head}${items}<div id="cat-rest">${restHtml(m)}</div></section>`;
}
const measuresHtml = (m, x) => { const ms = (x.item.measures || []).filter(y => MEASURES.includes(y.key)); return ms.length ? `<div class="cat-measures">${ms.map(y => btn(m.L, 'measure', 'addMeasure', { vars: { what: catT(m.L, `ms_${y.key}`), n: y.grams.toLocaleString(acctLang(m.L)) }, attrs: ` data-ref="${esc(x.ref)}" data-grams="${y.grams}"` })).join('')}</div>` : ''; };
const partsName = m => mealLabel(m.basket.map(x => nameIn(x.item.names, m.L).text));
/** Everything under the quantities: redrawn while they are typed, so that no click is lost. */
function restHtml(m) {
  const L = m.L, b = m.basket, loc = acctLang(L);
  const ok = b.every(x => x.qty !== null), cl = m.home?.clients || [], t = m.target, days = weekDays(t.week), thisWeek = weekOf(new Date());
  let sums = '';
  const grams = ok && b.every(x => x.item.kind === 'food') ? b.reduce((n, x) => n + x.qty, 0) : null;
  const avoid = avoidCheck(b.map(x => x.item), m.avoid?.[t.client] || []), names = l => l.map(a => catT(L, `a_${a}`)).join(', ');
  if (ok && m.me.values && b.every(x => x.item.facts)) {
    const s = totals(b.map(x => ({ item: x.item, qty: x.qty }))), label = id => nameIn(b.find(x => x.item.id === id).item.names, L).text;
    const row = k => { const f = s[k], v = !f.unknown.length ? f.lo : k === 'energy_kcal' || k === 'protein_g' ? planFigure(f) : null;
      return `<tr data-total="${k}"><th scope="row">${esc(catT(L, `n_${k}`))}</th><td>${v !== null ? esc(ltr(`${show(k, v, loc)} ${unitOf(k)}`)) : `<b>${esc(catT(L, 'unknown'))}</b><small>${esc(catT(L, 'totalUnknown', { list: f.unknown.map(label).join(', ') }))}${f.hi !== null ? ` ${esc(catT(L, 'between', { a: ltr(show(k, f.lo, loc)), b: ltr(`${show(k, f.hi, loc)} ${unitOf(k)}`) }))}` : ''}</small>`}</td></tr>`; };
    sums = `<h3>${esc(catT(L, 'mealTotal'))}</h3><table class="cat-table"><tbody>${NUTRIENTS.filter(k => k !== 'energy_kj').map(row).join('')}</tbody></table>`;
  } else if (!m.me.values) sums = `<p class="pd-muted">${esc(catT(L, 'valuesHidden'))}</p>`;
  const place = cl.length ? `<div class="cat-pick"><label class="pd-f wide"><span>${esc(catT(L, 'client'))}</span><select id="cat-client" data-cat-target="client">${cl.map(c => opt(c.id, c.label, t.client)).join('')}</select></label>`
    + `<label class="pd-f wide"><span>${esc(catT(L, 'week'))}</span><select id="cat-week" data-cat-target="week">${[...new Set([thisWeek, addWeeks(thisWeek, 1), t.week])].sort().map(w => opt(w, `${fmtDate(w, L, { day: 'numeric', month: 'short' })} – ${fmtDate(weekDays(w)[6], L, { day: 'numeric', month: 'short' })}`, t.week)).join('')}</select></label>`
    + `<label class="pd-f"><span>${esc(catT(L, 'day'))}</span><select id="cat-day" data-cat-target="day">${days.map((d, i) => opt(i + 1, fmtDate(d, L, { weekday: 'long', day: 'numeric' }), t.day)).join('')}</select></label>`
    + `<label class="pd-f"><span>${esc(catT(L, 'slot'))}</span><select id="cat-slot" data-cat-target="slot">${opt('l', pdT(L, 'lunch'), t.slot)}${opt('c', pdT(L, 'dinner'), t.slot)}</select></label>`
    + `<label class="pd-f wide"><span>${esc(catT(L, 'mealName'))}</span><input type="text" id="cat-label" maxlength="120" value="${esc(m.label ?? mealLabel(b.map(x => nameIn(x.item.names, L).text)))}" dir="auto"></label></div>`
    + `<p>${btn(L, 'put', 'put', { cls: 'p', disabled: !ok || !!m.ui.busy || avoid.hit.length > 0 })}</p>` : `<p class="pd-muted">${esc(catT(L, 'noClients'))}</p>`;
  return `${ok ? '' : `<p class="pd-warn" role="alert">${esc(catT(L, 'catalog_quantity'))}</p>`}${b.some(x => x.old) ? `<p class="pd-warn">${esc(catT(L, 'newerExists'))} ${btn(L, 'newer', 'useNewer', { disabled: !!m.ui.busy })}</p>` : ''}${sums}${grams !== null && m.me.kitchen ? `<p class="d-small" data-grams-total>${esc(catT(L, 'gramsTotal', { n: grams.toLocaleString(loc, { maximumFractionDigits: 1 }) }))}</p>` : ''}<h3>${esc(catT(L, 'allergens'))}</h3>${allergensHtml(L, b.map(x => x.item))}`
    + (avoid.hit.length ? `<p class="cat-off" role="alert" data-avoid="hit">${esc(catT(L, 'avoidHit', { list: names(avoid.hit) }))}</p>` : '') + (avoid.maybe.length ? `<p class="pd-warn" data-avoid="maybe">${esc(catT(L, 'avoidMaybe', { list: names(avoid.maybe) }))}</p>` : '')
    + (b.some(x => x.status !== 'approved') ? `<p class="pd-warn">${esc(catT(L, 'draftOnly'))}</p>` : '') + place + saveHtml(m, ok, partsName(m), flash);
}

// ── review ──────────────────────────────────────────────────────────────────
function queueHtml(m) {
  const L = m.L, q = m.queue;
  if (!q) return `<p class="pd-muted" role="status">${esc(pdT(L, 'loading'))}</p>`;
  const roles = m.me.roles.length ? `<p>${esc(catT(L, 'myRoles'))}: <b>${esc(m.me.roles.map(r => catT(L, `r_${r}`)).join(', '))}</b></p>` : '';
  return `<div class="pd-box" id="cat-queue" tabindex="-1"><h3>${esc(catT(L, 'tab_review'))}</h3>${roles}<p class="pd-note">${esc(catT(L, 'aiNotApproval'))}</p>`
    + (q.length ? `<ul class="cat-list">${q.map(x => `<li data-item="${esc(x.id)}"><div><b>${nameHtml(x.names, L)}</b><p>${esc(DECISION_KINDS.filter(k => k in x.gates).map(k => `${x.gates[k] ? '✓' : '○'} ${catT(L, `g_${k}`)}`).join(' · '))}</p>${x.request_note ? `<p dir="auto">„${esc(x.request_note)}”</p>` : ''}${x.requested_at ? `<p>${esc(relTime(x.requested_at, L))}</p>` : ''}${tagsHtml(L, x)}</div>`
      + `<div class="cat-acts">${btn(L, 'review-open', 'details', { attrs: ` data-id="${esc(x.id)}" aria-label="${esc(`${catT(L, 'details')}: ${nameIn(x.names, L).text}`)}"` })}</div></li>`).join('')}</ul>` : `<p class="pd-muted">${esc(catT(L, 'queueEmpty'))}</p>`) + `</div>`;
}
const reasonSelect = (L, id) => `<label class="pd-f"><span class="pr-sr">${esc(catT(L, 'reason'))}</span><select id="${id}">${REVOKE_REASONS.map(r => opt(r, catT(L, `w_${r}`))).join('')}</select></label>`;
function reviewPanel(m, r) {
  const L = m.L, kinds = DECISION_KINDS.filter(k => k in r.gates && m.me.roles.includes(ROLE_OF[k])), kind = kinds.includes(m.ui.kind) ? m.ui.kind : kinds[0];
  const form = kind ? `<h3>${esc(catT(L, 'decision'))}</h3>${flash(m, 'decide')}`
    + (kinds.length > 1 ? `<div class="cat-tabs">${kinds.map(k => `<button type="button" class="pd-wk${k === kind ? ' on' : ''}" data-cat-act="kind" data-kind="${k}" aria-pressed="${k === kind}">${esc(catT(L, `g_${k}`))}</button>`).join('')}</div>` : `<p><b>${esc(catT(L, `g_${kind}`))}</b></p>`)
    + `<fieldset class="cat-checks"><legend class="pr-sr">${esc(catT(L, `g_${kind}`))}</legend>${CHECKS[kind].map(k => `<label><input type="checkbox" id="cat-ck-${k}" data-cat-check="${k}" data-cat-keep><span>${esc(catT(L, `k_${k}`))}</span></label>`).join('')}</fieldset>`
    + (kind === 'kitchen_report' ? `<label class="pd-f wide"><span>${esc(catT(L, 'finalGrams'))}</span><input type="text" id="cat-grams" data-cat-keep dir="ltr"></label>` : '')
    + `<label class="pd-f wide"><span>${esc(catT(L, 'reason'))}</span><textarea id="cat-reason" maxlength="1000" data-cat-keep dir="auto"></textarea></label>`
    + `<div class="pd-acts">${OUTCOMES.map(o => btn(L, 'decide', `o_${o}`, { cls: o === 'approved' ? 'p' : o === 'rejected' ? 'o danger' : 'o', attrs: ` data-kind="${kind}" data-outcome="${o}"`, disabled: !!m.ui.busy })).join('')}</div>` : '';
  const hist = (r.decisions || []).map(d => `<li><span><b>${esc(catT(L, `g_${d.kind}`))}</b> · ${esc(catT(L, `o_${d.outcome}`))} · ${esc(catT(L, 'version', { n: d.version }))} · ${esc(catT(L, d.standing ? 'inForce' : 'notInForce'))}</span><span>${esc([d.who, fmtDate(d.at, L)].filter(Boolean).join(' · '))}</span>${d.note ? `<blockquote dir="auto">${esc(d.note)}</blockquote>` : ''}`
    + (d.standing && (d.mine || isTeam(m.me)) ? `<div class="pd-acts">${reasonSelect(L, `cat-why-${d.seq}`)}${btn(L, 'revoke', 'revoke', { cls: 'o danger', attrs: ` data-seq="${d.seq}"`, disabled: !!m.ui.busy })}</div>` : '') + `</li>`).join('');
  return form + `<h3>${esc(catT(L, 'history'))}</h3>${flash(m, 'history')}${hist ? `<ul class="cat-plain cat-hist">${hist}</ul>` : `<p class="pd-muted">${esc(catT(L, 'nobody'))}</p>`}`
    + `<h3>${esc(catT(L, 'observations'))}</h3>${flash(m, 'note')}${(r.notes || []).length ? `<ul class="cat-plain cat-hist">${r.notes.map(n => `<li><span>${esc(`${catT(L, 'version', { n: n.version })} · ${fmtDate(n.at, L)}`)}</span><blockquote dir="auto">${esc(n.body)}</blockquote></li>`).join('')}</ul>` : ''}`
    + (m.me.roles.length ? `<label class="pd-f wide"><span class="pr-sr">${esc(catT(L, 'observations'))}</span><textarea id="cat-note" maxlength="1000" data-cat-keep dir="auto"></textarea></label>${btn(L, 'note', 'addObservation', { disabled: !!m.ui.busy })}` : '');
}

// ── the review team ─────────────────────────────────────────────────────────
function teamHtml(m) {
  const L = m.L, t = m.team;
  if (!t) return `<p class="pd-muted" role="status">${esc(pdT(L, 'loading'))}</p>`;
  const j = t.journal, f = (id, key, o = '') => `<label class="pd-f"><span>${esc(catT(L, key))}</span><input id="${id}" ${o || 'type="text" maxlength="120"'} data-cat-keep></label>`;
  const vs = t.people.verifiers.filter(v => v.current).map(v => `<li><span><b dir="auto">${esc(v.identity?.full_name || v.email || v.id)}</b> · ${esc(catT(L, `r_${v.role}`))} · ${esc(catT(L, v.active ? 'active' : v.confirmed ? 'inactive' : 'needsSecond'))}</span><span dir="ltr">${esc(v.email || '')}</span><span>${esc([v.languages, `${catT(L, 'f_until')} ${fmtDate(v.valid_until, L)}`, v.identity?.registry_body, v.identity?.registry_number].filter(Boolean).join(' · '))}</span>`
    + (!v.confirmed && !v.by_me ? `<div>${btn(L, 'admin', 'confirm', { attrs: ` data-do="confirm" data-of="${v.seq}"`, disabled: !!m.ui.busy })}</div>` : '')
    + (v.active ? `<div class="pd-acts"><label class="pd-f"><span>${esc(catT(L, 'past'))}</span><select id="cat-past-${v.seq}">${['keep', 'void'].map(x => opt(x, catT(L, `past_${x}`))).join('')}</select></label>${reasonSelect(L, `cat-sus-${v.seq}`)}${btn(L, 'admin', 'suspend', { cls: 'o danger', attrs: ` data-do="suspend" data-id="${esc(v.id)}" data-seq="${v.seq}"`, disabled: !!m.ui.busy })}</div>` : '') + `</li>`).join('');
  return `<div class="cat-col" id="cat-team" tabindex="-1">${flash(m, 'team')}<div class="pd-box"><h3>${esc(catT(L, 'journal'))}</h3><p class="${j.ok ? 'pd-ver' : 'cat-off'}" role="status">${esc(j.ok ? catT(L, 'journalOk', { n: j.entries }) : catT(L, 'journalBroken', { n: j.broken_at }))}</p>`
    + `<div class="pd-tw"><table class="cat-table"><tbody>${j.last.map(e => `<tr><td>${e.seq}</td><td dir="ltr">${esc([e.event, e.kind, e.outcome, e.record].filter(Boolean).join(' · '))}</td><td>${esc(fmtDate(e.at, L, { dateStyle: 'short', timeStyle: 'short' }))}</td><td dir="ltr"><code>${esc(e.hash.slice(0, 12))}</code></td></tr>`).join('')}</tbody></table></div></div>`
    + `<div class="pd-box"><h3>${esc(catT(L, 'verifiers'))}</h3>${vs ? `<ul class="cat-plain cat-hist">${vs}</ul>` : `<p class="pd-muted">${esc(catT(L, 'nobody'))}</p>`}`
    + `<h3>${esc(catT(L, 'registrars'))}</h3>${t.people.registrars.length ? `<ul class="cat-plain">${t.people.registrars.map(r => `<li dir="ltr">${esc(r.email || r.id)}</li>`).join('')}</ul>` : `<p class="pd-muted">${esc(catT(L, 'nobody'))}</p>`}`
    + (m.me.founder ? `<div class="cat-filter">${f('cat-reg-email', 'f_email', 'type="email" maxlength="254" autocomplete="off" dir="ltr"')}${btn(L, 'admin', 'nameRegistrar', { attrs: ' data-do="name_registrar"', disabled: !!m.ui.busy })}</div>` : '') + `</div>`
    + (m.me.registrar ? `<div class="pd-box"><h3>${esc(catT(L, 'enrol'))}</h3><div class="cat-filter">${f('cat-v-email', 'f_email', 'type="email" maxlength="254" autocomplete="off" dir="ltr"')}${f('cat-v-name', 'f_name')}`
      + `<label class="pd-f"><span>${esc(catT(L, 'f_role'))}</span><select id="cat-v-role" data-cat-keep>${['reader', 'tester', 'professional'].map(r => opt(r, catT(L, `r_${r}`))).join('')}</select></label>${f('cat-v-langs', 'f_langs', 'type="text" maxlength="60" dir="ltr"')}`
      + `<label class="pd-f"><span>${esc(catT(L, 'f_method'))}</span><select id="cat-v-method" data-cat-keep>${['id_document_seen', 'qualified_signature', 'registry_and_video_call'].map(r => opt(r, catT(L, `m_${r}`))).join('')}</select></label>${f('cat-v-until', 'f_until', 'type="date"')}`
      + f('cat-v-profession', 'f_profession') + f('cat-v-body', 'f_body') + f('cat-v-number', 'f_number', 'type="text" maxlength="60"')
      + `<label class="pd-f"><span>${esc(catT(L, 'f_identity'))}</span><input type="file" id="cat-v-idfile"></label><label class="pd-f"><span>${esc(catT(L, 'f_registry'))}</span><input type="file" id="cat-v-regfile"></label></div><p class="d-small">${esc(catT(L, 'fileLocal'))}</p>${btn(L, 'admin', 'enrol', { cls: 'p', attrs: ' data-do="register"', disabled: !!m.ui.busy })}</div>` : '') + `</div>`;
}

/** The whole page for a model (pure; tested). */
export function renderCatalog(m) {
  const L = m.L, s = m.state, h = pdHeader(m, 'catalog').replace('href="#pd-main"', 'href="#cat-main"');
  const msg = (t, extra = '') => `${h}<main id="cat-main" class="d-msg" tabindex="-1"><h1>${esc(catT(L, 'title'))}</h1><p role="status">${esc(t)}</p>${extra}</main>`;
  const back = `<a class="d-btn o" href="/cont/pro/?lang=${L}">${esc(catT(L, 'back'))}</a>`;
  if (s === 'loading') return msg(pdT(L, 'loading'));
  if (s === 'notEnabled') return msg(catT(L, 'not_enabled'), back);
  if (s === 'signedOut') return `${h}<main id="cat-main" class="d-msg" tabindex="-1"><h1>${esc(catT(L, 'title'))}</h1><p>${esc(pdT(L, 'signInText'))}</p><div class="pd-signin">${boxSectionHtml(L)}</div></main>`;
  if (s === 'error') return msg(pdT(L, m.offline ? 'offlineLoad' : 'loadError'), btn(L, 'retry', 'retry', { cls: 'p' }));
  if (s !== 'ok') return msg(pdT(L, s), back);
  const tabs = `<nav class="cat-tabs" aria-label="${esc(catT(L, 'title'))}">${tabsFor(m).map(t => `<button type="button" class="pd-wk${t === m.tab ? ' on' : ''}" data-cat-act="tab" data-tab="${t}"${t === m.tab ? ' aria-current="page"' : ''}>${esc(catT(L, `tab_${t}`))}</button>`).join('')}</nav>`;
  const item = m.item ? itemHtml(m, m.item, { review: m.tab === 'review' }) : '';
  const body = m.tab === 'team' ? teamHtml(m) : m.tab === 'review' ? `<div class="cat-col">${item}${queueHtml(m)}</div>`
    : `<div class="cat-grid"><div class="cat-col">${item}${m.tab === 'kitchen' ? kitchenHtml(m, flash) : filterForm(m) + listHtml(m)}</div>${basketHtml(m)}</div>`;
  return `${h}<main id="cat-main" tabindex="-1"><section class="d-band pd-band"><div class="d-band-in"><div><h1>${esc(catT(L, 'title'))}</h1><p class="d-prof">${esc(catT(L, 'lead'))}</p></div><div class="d-acts">${m.pro ? back : ''}</div></div></section>${flash(m)}<div class="d-wrap pd-wrap">${tabs}${body}</div></main>`;
}

// ── wiring (browser only) ───────────────────────────────────────────────────
export const parseQty = s => { const t = String(s ?? '').trim().replace(',', '.'); return /^\d{1,4}(\.\d{1,2})?$/.test(t) ? Number(t) : null; };

export function mountCatalog({ win = window, doc = document } = {}) {
  const root = doc.getElementById('cat-root');
  if (!root) return null;
  wireProfileMenu({ doc });
  const { call } = makeCaller(win);
  const qLang = new URLSearchParams(win.location.search).get('lang');
  let L = acctLang(qLang || doc.documentElement.lang || 'en');
  const hash = new URLSearchParams(win.location.hash.slice(1));
  let m = { L, state: 'loading', tab: 'food', filter: {}, basket: [], ui: {}, me: null, label: null, edit: null, save: emptySave(), dirty: false, avoid: {}, target: { client: null, week: weekOf(new Date()), day: 1, slot: 'l' } };
  const draw0 = makeDraw({ root, doc, render: renderCatalog, keepAttr: 'data-cat-keep', actAttr: 'data-cat-act', after: mm => {
    if (mm.state === 'signedOut') mountAccount({ lang: L, doc, win, hooks: { onSignedIn: () => load() } });
  } });
  const set = (next, focus) => { m = { ...m, ...next, L, offline: win.navigator.onLine === false }; doc.documentElement.lang = L; doc.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr'; doc.title = `${catT(L, 'title')} · Meal-Planner`; draw0(m, focus ?? null); };
  /** Reading twice changes nothing, so a dropped connection gets a second try. */
  const get = async q => { const go = () => call(`${CATALOG_ENDPOINT}?${new URLSearchParams(q)}`), r = await go(); return r.status === 0 && win.navigator.onLine !== false ? go() : r; };
  const errKey = r => (r.status === 0 ? 'offlineAct' : r.status === 429 ? 'rate_limited' : r.body?.error && (catHas(r.body.error) || pdT(L, r.body.error) !== r.body.error) ? r.body.error : 'genericError');
  const msg = (kind, key, at = null, more = {}) => ({ ...m.ui, busy: false, msg: { kind, key, at, ...more } });
  /** 401 or a switched-off catalogue: the whole page changes, not one message. */
  const gone = async r => { if (r.status === 401 || (r.status === 404 && r.body?.error === 'not_enabled')) { await load(); return true; } return false; };

  async function load() {
    set({ state: 'loading' });
    const me = await get({ view: 'me' });
    if (me.status !== 200) { if (me.status !== 0 && me.status !== 401) { const a = await call(ACCOUNT_ENDPOINT); if (a.status === 200) m.account = a.body; } set({ state: pageState({ status: me.status, error: me.body?.error }) }, '#cat-main'); return; }
    const [a, home] = await Promise.all([call(ACCOUNT_ENDPOINT), call(`${PRO_ENDPOINT}?view=home&week=${weekOf(new Date())}`)]);
    if (a.status === 200) { m.account = a.body; if (!qLang && a.body.profile?.lang) L = acctLang(a.body.profile.lang); }
    m.me = me.body; m.pro = home.status === 200; m.home = m.pro ? home.body : null;
    if (m.pro && !m.target.client) m.target.client = home.body.clients?.[0]?.id ?? null;
    if (!tabsFor(m).includes(m.tab)) m.tab = 'food';
    const want = hash.get('tab'); if (tabsFor(m).includes(want)) m.tab = want;
    set({ state: 'ok' }, '#cat-main');
    await Promise.all([showTab(m.tab, null), openFromPlan()]);
    loadAvoid();
  }
  /** Allergens to avoid at the chosen client: said here, enforced by the database. */
  async function loadAvoid() {
    const c = m.target.client;
    if (!kitchenOn(m) || !c || m.avoid[c]) return;
    const r = await get({ view: 'goals', id: c });
    if (r.status !== 200) return;
    m.avoid = { ...m.avoid, [c]: r.body.avoid };
    if (r.body.avoid.length && m.basket.length) set({});   // nothing changes on screen otherwise: do not redraw under someone who is typing
  }
  async function loadKitchen(ui = m.ui, focus = null) {
    const [k, o] = await Promise.all([get({ view: 'kitchen' }), get({ view: 'search', kind: 'food', own: '1' })]);
    if (await gone(k)) return;
    const bad = [k, o].find(r => r.status !== 200);   // what could not be loaded is said, never shown as "nothing saved"
    set({ kitchen: k.status === 200 ? k.body : m.kitchen ?? { entries: [], info: {}, failed: true }, ownList: o.status === 200 ? o.body.items : m.ownList ?? [], ui: bad ? msg('err', bad.status === 0 ? 'offlineLoad' : errKey(bad), 'kitchen') : { ...ui, busy: false } }, focus);
  }
  /** Puts saved parts on the table. Anything unsaved is asked about first. */
  const guard = go => { if (m.dirty && m.basket.length) { pending = go; set({ ui: { ...m.ui, msg: null, replace: true } }, '[data-cat-act="replace-yes"]'); } else go(); };
  let pending = null;
  function lay(e, content, info, { edit = false, focus = '#cat-meal' } = {}) {
    const known = content.items.filter(x => info[x.ref]);
    m.basket = known.map(x => ({ ref: x.ref, qty: x.qty, text: String(x.qty), item: info[x.ref].item, status: info[x.ref].status, old: info[x.ref].old }));
    set({ edit: edit ? { id: e.id, kind: e.kind, version: e.version, name: e.name, lang: content.lang } : null, save: edit ? saveFrom({ ...e, content }) : emptySave(), label: e.name, dirty: false, history: null,
      ui: known.length < content.items.length ? msg('err', 'catalog_unknown', 'meal') : {} }, focus);
    if (edit && e.client && e.client !== m.target.client && (m.home.clients || []).some(c => c.id === e.client)) { m.target = { ...m.target, client: e.client }; set({}); loadAvoid(); }
  }
  /** Coming from a plan: that client, week and meal, with the parts it already has. */
  async function openFromPlan() {
    const client = hash.get('client'), week = hash.get('week'), slot = hash.get('slot');
    if (!m.pro || !client || !/^d[1-7][lc]$/.test(slot || '') || !(m.home.clients || []).some(c => c.id === client)) return;
    m.target = { client, week, day: Number(slot[1]), slot: slot[2] };
    const c = await call(`${PRO_ENDPOINT}?view=client&id=${encodeURIComponent(client)}&week=${encodeURIComponent(week)}`);
    const meal = c.status === 200 ? c.body.meals?.[slot] : null;
    if (meal?.items) {
      for (const x of meal.items) await addRef(x.ref, x.qty, true);
      m.label = meal.label;
    }
    set({}, meal?.items ? '#cat-meal' : null);
  }
  async function showTab(tab, focus = '.cat-tabs [aria-current]') {
    m.tab = tab; m.item = null;
    if (tab === 'review') { set({ queue: null, ui: {} }, focus); const r = await get({ view: 'queue' }); if (await gone(r)) return; set(r.status === 200 ? { queue: r.body } : { queue: [], ui: msg('err', errKey(r)) }); return; }
    if (tab === 'team') { set({ team: null, ui: {} }, focus); await loadTeam(); return; }
    if (tab === 'kitchen') { set({ kitchen: null, own: null, history: null, ui: {} }, focus); await loadKitchen({}); return; }
    m.filter = tab === 'recipe' ? { ...m.filter, category: '' } : m.filter;
    set({ list: null, ui: {} }, focus); await search();
  }
  async function loadTeam(ui = m.ui) {
    const [p, j] = await Promise.all([get({ view: 'people' }), get({ view: 'journal' })]);
    if (await gone(p)) return;
    set(p.status === 200 && j.status === 200 ? { team: { people: p.body, journal: j.body }, ui } : { ui: msg('err', errKey(p.status === 200 ? j : p)) });
  }
  let turn = 0;
  async function search({ more = false, focus = null } = {}) {
    const my = ++turn, f = m.filter, q = { view: 'search', kind: m.tab === 'recipe' ? 'recipe' : 'food' };
    if (m.me.kitchen && m.tab !== 'recipe') { q.group = m.tab === 'product' ? 'product' : 'ingredient'; if (f.own) q.own = '1'; if (f.form) q.form = f.form; }
    for (const k of ['q', 'category', 'status']) if (f[k]) q[k] = f[k];
    if (f.nutrient && f.value) Object.assign(q, { nutrient: f.nutrient, op: f.op || 'min', value: f.value });
    if (more) q.offset = String(m.list.items.length);
    set({ ui: { ...m.ui, busy: true, msg: null } });
    const r = await get(q);
    if (my !== turn) return;   // a newer search was started meanwhile
    if (await gone(r)) return;
    if (r.status !== 200) { set({ list: m.list ?? { items: [], total: 0 }, ui: msg('err', errKey(r)) }); return; }
    set({ list: more ? { ...r.body, items: [...m.list.items, ...r.body.items] } : r.body, ui: { ...m.ui, busy: false } }, focus);
  }
  const split = ref => { const i = ref.lastIndexOf('@v'); return { id: ref.slice(0, i), version: ref.slice(i + 2) }; };
  // what was typed or ticked about one record never carries over to another
  const clearDrafts = () => { clear('cat-request-note', 'cat-reason', 'cat-grams', 'cat-note'); root.querySelectorAll('[data-cat-check]').forEach(c => { c.checked = false; }); };
  async function openItem(ref) {
    const r = await get({ view: 'item', ...split(ref) });
    if (await gone(r)) return;
    set(r.status === 200 ? { item: r.body, ui: {} } : { ui: msg('err', errKey(r)) }, r.status === 200 ? '#cat-item' : null);
  }
  async function openReview(id, ui = {}, focus = '#cat-item') {
    const r = await get({ view: 'review', id });
    if (await gone(r)) return;
    set(r.status === 200 ? { item: r.body, ui: { ...ui, busy: false } } : { item: null, ui: msg('err', errKey(r)) }, focus);
  }
  async function addRef(ref, qty = null, quiet = false) {
    const r = m.item?.ref === ref ? { status: 200, body: m.item } : await get({ view: 'item', ...split(ref) });
    if (await gone(r)) return;
    if (r.status !== 200) { set({ ui: msg('err', errKey(r)) }); return; }
    if (!inBasket(m, ref)) { const q = qty ?? defaultQty(r.body.item.kind); m.basket = [...m.basket, { ref, qty: q, text: String(q), item: r.body.item, status: r.body.status, old: r.body.latest > r.body.item.version }]; if (!quiet) { m.dirty = true; if (!m.edit) m.label = null; } }
    if (!quiet) set({ ui: { ...m.ui, busy: false, msg: null } }, '#cat-meal');
  }
  /** A part has a newer version: the page offers it (the database refuses the old one in a plan). */
  async function markOld() {
    const xs = await Promise.all(m.basket.map(async x => { const r = await get({ view: 'item', id: split(x.ref).id }); return { ...x, old: r.status === 200 ? r.body.ref !== x.ref : x.old }; }));
    set({ basket: xs });
  }
  async function post(body, at, okKey, after) {
    if (m.ui.busy) return;
    set({ ui: { ...m.ui, busy: true, msg: null } });
    const r = await call(CATALOG_ENDPOINT, { method: 'POST', body });
    if (await gone(r)) return;
    if (r.status !== 200) { set({ ui: msg('err', errKey(r), at) }); if (r.body?.error === 'catalog_old_version') await markOld(); return; }
    await after(msg('ok', okKey, at), r.body.result);
  }
  const val = id => doc.getElementById(id)?.value?.trim() || '';
  const clear = (...ids) => ids.forEach(id => { const e = doc.getElementById(id); if (e) { if (e.type === 'checkbox') e.checked = false; else e.value = ''; } });
  const which = () => ({ id: m.item.item.id, version: m.item.item.version, hash: m.item.hash });
  async function fingerprint(id) {
    const f = doc.getElementById(id)?.files?.[0];
    if (!f) return null;
    return [...new Uint8Array(await win.crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function saveOwn() {
    const d = readOwn(val, id => !!doc.getElementById(id)?.checked, m.own.item?.names && !m.own.item.names[L] ? Object.keys(m.own.item.names)[0] : L);
    if (d.error) { set({ ui: msg('err', d.error, 'ownform') }, '#cat-own'); return; }
    await post({ action: 'own_save', id: m.own.id, base: m.own.base, data: d.data }, 'ownform', 'ownSaved', async (ui, r) => {
      m.own = null; m.basket = m.basket.map(x => (split(x.ref).id === r.id && split(x.ref).version !== String(r.version) ? { ...x, old: true } : x));
      await loadKitchen({ ...ui, msg: { ...ui.msg, at: 'own', notes: (r.warnings || []).map(w => `wn_${w}`) } }, '#cat-own');
    });
  }
  root.addEventListener('submit', e => {
    if (e.target.matches?.('[data-cat-form="own"]')) { e.preventDefault(); saveOwn(); return; }
    if (!e.target.matches?.('[data-cat-form="search"]')) return;
    e.preventDefault();
    m.filter = { q: val('cat-q'), category: val('cat-category'), status: val('cat-status'), form: val('cat-form'), own: !!doc.getElementById('cat-mine')?.checked, nutrient: val('cat-nutrient'), op: val('cat-op'), value: val('cat-value') };
    search({ focus: '#cat-results' });
  });
  root.addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'cat-label') m.label = t.value;
    const sk = t.getAttribute?.('data-cat-save');
    if (sk && t.type !== 'checkbox' && t.tagName !== 'SELECT') { m.save = { ...m.save, [sk]: t.value }; if (sk !== 'name') m.dirty = true; }
    if (!t.matches?.('[data-cat-qty]')) return;
    const ref = t.getAttribute('data-cat-qty'), x = m.basket.find(y => y.ref === ref), q = parseQty(t.value);
    if (!x) return;
    const qty = qtyValid(x.item.kind, q, minGrams(m)) ? q : null;
    m.dirty = true;
    m.basket = m.basket.map(y => (y === x ? { ...x, text: t.value, qty } : y));
    t.toggleAttribute('aria-invalid', qty === null);
    if (qty === null) t.setAttribute('aria-invalid', 'true');
    const rest = doc.getElementById('cat-rest');
    if (rest) rest.innerHTML = restHtml(m);
  });
  root.addEventListener('change', e => {
    const t = e.target;
    if (t.matches?.('[data-pd-lang]')) {
      L = acctLang(t.value); m.label = null;
      const u = new URL(win.location.href); u.searchParams.set('lang', L); try { win.history.replaceState(null, '', u.pathname + u.search + u.hash); } catch (_) { /* old browser */ }
      set({}, '[data-pd-lang]'); return;
    }
    if (t.matches?.('[data-cat-target]')) { const k = t.getAttribute('data-cat-target'); m.target = { ...m.target, [k]: k === 'day' ? Number(t.value) : t.value }; set({}); if (k === 'client') loadAvoid(); }
    if (t.matches?.('[data-cat-save]') && (t.type === 'checkbox' || t.tagName === 'SELECT')) { m.save = { ...m.save, [t.getAttribute('data-cat-save')]: t.type === 'checkbox' ? t.checked : t.value }; set({}); }
  });
  root.addEventListener('click', async e => {
    const el = e.target.closest?.('[data-cat-act]');
    if (!el || el.disabled) return;
    const a = el.getAttribute('data-cat-act'), ref = el.getAttribute('data-ref');
    if (a === 'retry') load();
    else if (a === 'tab') showTab(el.getAttribute('data-tab'));
    else if (a === 'more') search({ more: true });
    else if (a === 'open') { clearDrafts(); openItem(ref); }
    else if (a === 'close-item') set({ item: null, ui: {} }, m.tab === 'review' ? '#cat-queue' : '#cat-results');
    else if (a === 'add') addRef(ref);
    else if (a === 'drop') { m.basket = m.basket.filter(x => x.ref !== ref); if (!m.edit) m.label = null; m.dirty = m.basket.length > 0; set({}, '#cat-meal'); }
    else if (a === 'measure') {
      m.basket = m.basket.map(x => { if (x.ref !== ref) return x; const q = Math.round(((x.qty ?? 0) + Number(el.getAttribute('data-grams'))) * 10) / 10; return qtyValid('food', q, minGrams(m)) ? { ...x, qty: q, text: String(q) } : x; });
      m.dirty = true; set({});
    } else if (a === 'newer') {
      const fresh = [];
      for (const x of m.basket) {
        const r = x.old ? await get({ view: 'item', id: split(x.ref).id }) : null;
        if (r && r.status !== 200) { set({ ui: msg('err', errKey(r), 'meal') }); return; }
        const y = r ? { ...x, ref: r.body.ref, item: r.body.item, status: r.body.status, old: false } : x;
        if (!fresh.some(z => z.ref === y.ref)) fresh.push(y);
      }
      set({ basket: fresh, dirty: true, ui: {} }, '#cat-meal');
    } else if (a === 'replace-yes') { const go = pending; pending = null; m.ui = { ...m.ui, replace: false }; m.dirty = false; go?.(); }
    else if (a === 'replace-no') { pending = null; set({ ui: { ...m.ui, replace: false } }); }
    else if (a === 'k-new') guard(() => set({ basket: [], edit: null, save: emptySave(), label: null, dirty: false, ui: {} }, '#cat-meal'));
    else if (a === 'k-save') {
      const b = saveBody(m, { copy: el.hasAttribute('data-copy'), defaultName: m.label ?? partsName(m) });
      if (b.error) { set({ ui: msg('err', b.error, 'save') }, '#cat-save'); return; }
      await post(b.body, 'save', 'savedLib', async (ui, r) => {
        m.edit = { id: r.id, kind: b.body.kind, version: r.version, name: b.body.name, lang: b.body.content.lang }; m.save = { ...m.save, kind: b.body.kind, name: null }; m.label = b.body.name; m.dirty = false;
        if (m.tab === 'kitchen') await loadKitchen(ui, '#cat-save'); else set({ ui }, '#cat-save');
      });
    } else if (/^k-(use|edit|copy|history|version|away)$/.test(a)) {
      const id = el.getAttribute('data-id'), e2 = m.kitchen?.entries.find(x => x.id === id), info = m.kitchen?.info;
      if (a === 'k-away') { const on = !el.hasAttribute('data-on'); await post({ action: 'kitchen_archive', id, on }, 'kitchen', on ? 'putAwayDone' : 'saved', ui => { if (on && m.edit?.id === id) m.edit = null; return loadKitchen({ ...ui, msg: { ...ui.msg, ...(on ? { undo: { act: 'k-away', id } } : {}) } }, '#cat-kitchen'); }); return; }
      if (!e2) return;
      if (a === 'k-use' && e2.kind === 'recipe') {
        const r2 = recipeRef(e2), i = info[r2];
        if (i && !inBasket(m, r2) && m.basket.length < maxParts(m)) m.basket = [...m.basket, { ref: r2, qty: 1, text: '1', item: i.item, status: i.status, old: false }];
        if (!m.edit) m.label = null;
        set({ dirty: true, ui: i ? {} : msg('err', 'catalog_unknown', 'kitchen') }, '#cat-meal');
      } else if (a === 'k-use') guard(() => lay(e2, e2.content, info));
      else if (a === 'k-edit') guard(() => lay(e2, e2.content, info, { edit: true, focus: '#cat-save' }));
      else if (a === 'k-copy') await post({ action: 'kitchen_save', id: null, base: null, kind: e2.kind, name: catT(L, 'copyOf', { name: e2.name }).slice(0, 120), link: null, content: e2.content }, 'kitchen', 'savedLib', ui => loadKitchen(ui, '#cat-kitchen'));
      else if (a === 'k-history') {
        if (m.history?.id === id) { set({ history: null }); return; }
        const r = await get({ view: 'history', id });
        if (await gone(r)) return;
        set(r.status === 200 ? { history: r.body, ui: {} } : { ui: msg('err', errKey(r), 'kitchen') });
      } else if (a === 'k-version') { const v = m.history?.versions.find(x => x.version === Number(el.getAttribute('data-version'))), hi = m.history?.info; if (v) guard(() => { lay({ ...e2, name: v.name }, v.content, hi, { edit: true, focus: '#cat-save' }); m.dirty = true; }); }
    } else if (a === 'own-new') { m.own = null; set({}); set({ own: { id: null, base: null, item: null }, ui: {} }, '#cat-own-name'); }
    else if (a === 'own-close') set({ own: null, ui: {} }, '#cat-own');
    else if (a === 'own-edit') {
      const r = await get({ view: 'item', ...split(ref) });
      if (await gone(r)) return;
      if (r.status !== 200) { set({ ui: msg('err', errKey(r), 'own') }); return; }
      m.own = null; set({}); set({ own: { id: r.body.item.id, base: r.body.item.version, item: r.body.item }, ui: {} }, '#cat-own-name');
    } else if (a === 'own-away') { const id = el.getAttribute('data-id'), on = !el.hasAttribute('data-on'); await post({ action: 'own_archive', id, on }, 'own', on ? 'putAwayDone' : 'saved', ui => loadKitchen({ ...ui, msg: { ...ui.msg, ...(on ? { undo: { act: 'own-away', id } } : {}) } }, '#cat-own')); }
    else if (a === 'put') {
      const t = m.target, slot = `d${t.day}${t.slot}`;
      await post({ action: 'put', id: t.client, week: t.week, slot, label: val('cat-label'), items: m.basket.map(x => ({ ref: x.ref, qty: x.qty })) }, 'meal', 'putDone',
        ui => set({ ui: { ...ui, msg: { ...ui.msg, href: `/cont/pro/?lang=${L}#client=${t.client}&week=${t.week}` } } }, '#cat-meal'));
    } else if (a === 'request') await post({ action: 'request', ...which(), note: val('cat-request-note') || null }, 'item', 'requestSent', async ui => { clear('cat-request-note'); await openItem(m.item.ref); set({ ui }); search(); });
    else if (a === 'review-open') { clearDrafts(); openReview(el.getAttribute('data-id')); }
    else if (a === 'kind') { root.querySelectorAll('[data-cat-check]').forEach(c => { c.checked = false; }); set({ ui: { ...m.ui, kind: el.getAttribute('data-kind'), msg: null } }); }
    else if (a === 'decide') {
      const kind = el.getAttribute('data-kind'), checks = {};
      root.querySelectorAll('[data-cat-check]').forEach(c => { checks[c.getAttribute('data-cat-check')] = c.checked; });
      if (kind === 'kitchen_report' && val('cat-grams')) checks.final_grams = val('cat-grams').split(/[;\s]+/).filter(Boolean).map(x => Number(x.replace(',', '.'))).map(x => (Number.isFinite(x) ? x : 0));
      await post({ action: 'decide', ...which(), kind, outcome: el.getAttribute('data-outcome'), checks, note: val('cat-reason') || null }, 'decide', 'decided',
        async ui => { clear('cat-reason', 'cat-grams', ...CHECKS[kind].map(k => `cat-ck-${k}`)); await openReview(m.item.item.id, ui); await refreshQueue(); });
    } else if (a === 'revoke') await post({ action: 'revoke', seq: Number(el.getAttribute('data-seq')), reason: val(`cat-why-${el.getAttribute('data-seq')}`) }, 'history', 'decided', async ui => { await openReview(m.item.item.id, ui); await refreshQueue(); });
    else if (a === 'note') await post({ action: 'note', ...which(), body: val('cat-note') }, 'note', 'saved', async ui => { clear('cat-note'); await openReview(m.item.item.id, ui, '#cat-note'); });
    else if (a === 'admin') {
      const what = el.getAttribute('data-do'), seq = el.getAttribute('data-seq');
      const data = what === 'confirm' ? { of: Number(el.getAttribute('data-of')) } : what === 'name_registrar' ? { email: val('cat-reg-email') }
        : what === 'suspend' ? { id: el.getAttribute('data-id'), past: val(`cat-past-${seq}`), reason: val(`cat-sus-${seq}`) }
          : { email: val('cat-v-email'), full_name: val('cat-v-name'), role: val('cat-v-role'), languages: val('cat-v-role') === 'reader' ? val('cat-v-langs').replace(/\s+/g, '') : null, method: val('cat-v-method'), valid_until: val('cat-v-until'),
            profession: val('cat-v-profession') || null, registry_body: val('cat-v-body') || null, registry_number: val('cat-v-number') || null, identity_hash: await fingerprint('cat-v-idfile'), registry_hash: await fingerprint('cat-v-regfile') };
      await post({ action: 'admin', do: what, data }, 'team', 'saved', async ui => { if (what === 'register') clear('cat-v-email', 'cat-v-name', 'cat-v-langs', 'cat-v-profession', 'cat-v-body', 'cat-v-number'); if (what === 'name_registrar') clear('cat-reg-email'); await loadTeam(ui); });
    }
  });
  async function refreshQueue() { const r = await get({ view: 'queue' }); if (r.status === 200) set({ queue: r.body }); }
  win.addEventListener('online', () => { if (m.state === 'error') load(); });
  load();
  return { reload: load };
}

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('cat-root')) mountCatalog();
