// public/js/pro-plan-doc.js — the finished weekly menu (/cont/plan/): what the client
// receives from the professional, on screen and as PDF through the browser's print
// (works in all 14 languages, Arabic included). Opened by the client (published plan)
// or by the professional (?as=pro: their working plan, marked as a draft while the
// client does not have it). Reads only; the server decides who may open what.
// The steps come from the public recipe page of each meal (its JSON-LD).
import { ACCOUNT_ENDPOINT, esc } from './account.js';
import { acctLang } from './account-strings.js';
import { docT } from './pro-plan-doc-strings.js';
import { pdT } from './pro-dash-strings.js';
import { catT } from './pro-catalog-strings.js';
import { CATALOG_ENDPOINT, mealPartsHtml, nutritionHtml, goalText, nameHtml, qtyText } from './pro-catalog-view.js';
import { weekOf, isMondayIso } from './household-core.js';
import { recipeName, recipeHref } from './dashboard-core.js';
import { SLOTS, mealOf, dayTotals, weekDays, trainerView } from './pro-dash-core.js';
import { PRO_ENDPOINT, practiceLabel, planStatus, fmtDate, weekdayNames, nutTextLong, targetsText, dayUnknownHtml, makeCaller } from './pro-dash.js';
import { buildShoppingFromRawIngredients } from './shopping-list.js';

/** Ingredients and steps from the HTML of a public recipe page, or null. */
export function recipeFromPage(html) {
  for (const [, json] of String(html || '').matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      const all = [].concat(JSON.parse(json)).flatMap(x => x['@graph'] || [x]);
      const r = all.find(x => x['@type'] === 'Recipe');
      const steps = [].concat(r?.recipeInstructions || []).map(s => (typeof s === 'string' ? s : s?.text)).filter(Boolean);
      if (steps.length) return { steps };
    } catch (_) { /* another block */ }
  }
  return null;
}
const recipeOf = (m, meal) => (meal?.items ? null : (m.corpus || []).find(r => String(r.id) === String(meal?.ref)) || null);
const linesOf = (r, L) => r?.ingredients?.[L] || r?.ingredients?.en || r?.ingredients?.ro || [];

/** "2 large" → "2": the list keeps the size of a piece in English, in every language. */
const plainQty = i => (typeof i === 'string' ? i : { ...i, qty: String(i.qty || '').replace(/\s*\b(extra-large|large|medium|small|big|whole)\b/g, '').trim() });
/** Shopping list for ONE person: one serving of each recipe, plus the grams of the composed meals. */
export function shoppingFor(m) {
  const L = m.L, pairs = [], own = new Map();
  for (const slot of SLOTS) {
    const meal = m.meals?.[slot], r = recipeOf(m, meal);
    if (r) {
      const loc = linesOf(r, L), en = r.ingredients?.en || loc, aligned = loc.length === en.length;
      en.forEach((x, i) => pairs.push({ en: x, loc: aligned ? loc[i] : x, factor: 1 / (r.servings || 4) }));
    }
    for (const { ref, qty } of meal?.items || []) {
      const it = m.cat?.[ref]?.item;
      if (!it) continue;
      const add = (key, names, grams) => { const o = own.get(key) || { names, grams: 0 }; o.grams += grams; own.set(key, o); };
      if (it.kind === 'recipe' && it.ingredients) for (const i of it.ingredients) add(i.ref, i.names, (i.grams * qty) / it.servings);
      else if (it.kind !== 'recipe') add(ref.replace(/@v\d+$/, ''), it.names, qty);
    }
  }
  return { groups: pairs.length ? buildShoppingFromRawIngredients(pairs, L).map(g => ({ ...g, items: g.items.map(plainQty) })) : [], own: [...own.values()] };
}

function letterhead(m) {
  const L = m.L, p = m.pro || {};
  const place = [p.practice_name, p.organization, p.city].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join(' · ');
  return `<header class="doc-head"><div><p class="doc-by">${esc(docT(L, 'madeBy'))}</p><p class="doc-pro" dir="auto">${esc(p.full_name || '')}</p>`
    + [practiceLabel(L, p), place, p.registration_no ? `${pdT(L, 'pfReg')}: ${p.registration_no}` : ''].filter(Boolean).map(t => `<p dir="auto">${esc(t)}</p>`).join('')
    + (p.still_verified && p.verified_at ? `<p class="doc-ver">✓ ${esc(pdT(L, 'verifiedLine', { date: fmtDate(p.verified_at, L), n: p.documents ?? 0 }))}</p>` : '')
    + `</div><p class="doc-brand" dir="ltr">🥗 Meal-Planner<small>.ro</small></p></header>`;
}
function setLines(m) {
  const L = m.L, t = m.targets || {}, out = [];
  if (Number.isFinite(t.kcal)) out.push([pdT(L, 'targetsTitle'), trainerView(m.pro) && Number.isFinite(t.rest_kcal)
    ? `${pdT(L, 'trainingDay')}: ${targetsText(L, t.kcal, t.protein)} · ${pdT(L, 'restDay')}: ${targetsText(L, t.rest_kcal, t.rest_protein)}`
    : targetsText(L, t.kcal, t.protein)]);
  if (m.diets?.length) out.push([pdT(L, 'dietsTitle'), m.diets.map(d => pdT(L, `diet_${d}`)).join(', ')]);
  if (m.goals?.avoid?.length) out.push([catT(L, 'avoidTitle'), m.goals.avoid.map(a => catT(L, `a_${a}`)).join(', ')]);
  const limits = Object.entries(m.goals?.goals || {}).map(([k, g]) => goalText(L, k, g));
  if (limits.length) out.push([catT(L, 'clientGoals'), limits.join('; ')]);
  if (m.training_days?.length) out.push([pdT(L, 'trainingTitle'), m.training_days.map(d => weekdayNames(L, 'long')[d - 1]).join(', ')]);
  return out.length ? `<dl class="doc-set">${out.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>` : '';
}
const mealTitle = (m, meal) => { const r = recipeOf(m, meal); return r ? recipeName(r, m.L) : meal.label; };
const minutes = (L, n) => { try { return new Intl.NumberFormat(acctLang(L), { style: 'unit', unit: 'minute', unitDisplay: 'short' }).format(n); } catch (_) { return `${n} min`; } };

function weekTable(m, days) {
  const L = m.L;
  const cell = meal => (meal ? `<td><b dir="auto">${esc(mealTitle(m, meal))}</b><small>${esc(nutTextLong(L, meal.kcal, meal.protein))}</small></td>` : '<td>–</td>');
  return `<table class="doc-week"><thead><tr><td></td><th scope="col">${esc(pdT(L, 'lunch'))}</th><th scope="col">${esc(pdT(L, 'dinner'))}</th><th scope="col">${esc(pdT(L, 'dayTotal'))}</th></tr></thead><tbody>${[1, 2, 3, 4, 5, 6, 7].map(d => {
    const t = dayTotals(m.meals, d), dt = m.day_types?.[d - 1];
    return `<tr><th scope="row">${esc(fmtDate(days[d - 1], L, { weekday: 'long' }))}<small>${esc(fmtDate(days[d - 1], L, { day: 'numeric', month: 'short' }))}${dt ? ` · ${esc(pdT(L, dt === 'T' ? 'dayTraining' : 'dayRest'))}` : ''}</small></th>${cell(m.meals[`d${d}l`])}${cell(m.meals[`d${d}c`])}<td class="doc-tot">${t.unknown ? dayUnknownHtml(L, t) : esc(t.count ? nutTextLong(L, t.kcal, t.protein) : '–')}</td></tr>`;
  }).join('')}</tbody></table>`;
}
function mealCard(m, slot) {
  const L = m.L, meal = m.meals[slot];
  if (!meal) return '';
  const r = recipeOf(m, meal), page = m.pages?.[meal.ref], href = r && recipeHref(r, L);
  const meta = [nutTextLong(L, meal.kcal, meal.protein), r?.time ? minutes(L, r.time) : ''].filter(Boolean).join(' · ');
  const body = r
    ? `<p class="doc-portion">${esc(docT(L, 'portion', { n: r.servings || 4 }))}</p><div class="doc-recipe"><div><h5>${esc(catT(L, 'ingredients'))}</h5><ul>${linesOf(r, L).map(x => `<li><span dir="auto">${esc(x)}</span></li>`).join('')}</ul></div>`
      + `<div><h5>${esc(catT(L, 'steps'))}</h5>${page ? `<ol>${page.steps.map(s => `<li><span dir="auto">${esc(s)}</span></li>`).join('')}</ol>` : `<p>${esc(docT(L, 'noRecipe'))}</p>`}</div></div>`
    : mealPartsHtml(L, meal, m.cat, { client: true, open: true });
  return `<article class="doc-meal"><div class="doc-mh"><span class="doc-kind ${slot[2] === 'l' ? 'l' : 'c'}">${esc(pdT(L, mealOf(slot)))}</span><h4 dir="auto">${href ? `<a href="${esc(href)}">${esc(mealTitle(m, meal))}</a>` : esc(mealTitle(m, meal))}</h4><span class="doc-meta">${esc(meta)}</span></div>${body}</article>`;
}
function shopping(m) {
  const L = m.L, { groups, own } = shoppingFor(m);
  if (!groups.length && !own.length) return '';
  const li = (name, qty) => `<li><i aria-hidden="true"></i><span dir="auto">${name}</span>${qty ? `<b dir="ltr">${esc(qty)}</b>` : ''}</li>`;
  return `<section class="doc-shop"><h2>${esc(docT(L, 'shop'))}</h2><p class="doc-note">${esc(docT(L, 'shopNote'))}</p><div class="doc-cols">`
    + groups.map(g => `<div class="doc-group"><h3>${esc(g.label || g.category)}</h3><ul>${g.items.map(i => (typeof i === 'string' ? li(esc(i)) : li(esc(i.name), i.qty))).join('')}</ul></div>`).join('')
    + (own.length ? `<div class="doc-group"><h3>${esc(docT(L, 'shopOwn'))}</h3><ul>${own.map(o => li(nameHtml(o.names, L), qtyText(L, 'food', o.grams))).join('')}</ul></div>` : '') + `</div></section>`;
}

/** The whole page for a model (pure; tested). */
export function renderDoc(m) {
  const L = m.L;
  const bar = `<nav class="doc-bar"><a class="d-btn o" href="${esc(m.back || '/cont/specialist/')}">${esc(docT(L, 'back'))}</a>`
    + (m.state === 'ok' ? `<button type="button" class="d-btn p" data-doc-print>${esc(docT(L, 'save'))}</button><p>${esc(docT(L, 'saveHint'))}</p>` : '') + `</nav>`;
  if (m.state !== 'ok') return `${bar}<main class="d-msg"><p role="status">${esc(m.state === 'empty' ? docT(L, 'empty') : pdT(L, { loading: 'loading', signedOut: 'signInClient', offline: 'offlineLoad' }[m.state] || 'loadError'))}</p></main>`;
  const days = weekDays(m.week), name = m.pro?.full_name || '';
  const nut = nutritionHtml(L, m.meals, m.cat, { goals: m.goals?.goals, dayNames: days.map(d => fmtDate(d, L, { weekday: 'short' })), id: 'doc-nut' });
  return `${bar}<main class="doc-sheet">${m.draft ? `<p class="doc-draft" role="status">${esc(docT(L, 'draft'))}</p>` : ''}${letterhead(m)}`
    + `<div class="doc-title"><h1>${esc(docT(L, 'title'))}</h1><p>${m.client ? `<b dir="auto">${esc(docT(L, 'forName', { name: m.client }))}</b> · ` : ''}${esc(fmtDate(days[0], L, { day: 'numeric', month: 'long' }))} – ${esc(fmtDate(days[6], L))}</p></div>`
    + `${setLines(m)}<section><h2>${esc(docT(L, 'week'))}</h2>${weekTable(m, days)}</section>`
    + `<section class="doc-how"><h2>${esc(docT(L, 'how'))}</h2><ol>${['how1', 'how2', 'how3'].map(k => `<li>${esc(docT(L, k))}</li>`).join('')}</ol></section>`
    + `<section class="doc-days"><h2>${esc(docT(L, 'days'))}</h2>${[1, 2, 3, 4, 5, 6, 7].filter(d => m.meals[`d${d}l`] || m.meals[`d${d}c`]).map(d => `<section class="doc-day"><h3>${esc(fmtDate(days[d - 1], L, { weekday: 'long', day: 'numeric', month: 'long' }))}</h3>${mealCard(m, `d${d}l`)}${mealCard(m, `d${d}c`)}</section>`).join('')}</section>`
    + shopping(m) + nut
    + `<footer class="doc-foot"><p>${esc(docT(L, 'closing', { name }))}</p>${Object.values(m.meals).some(x => !x.items) ? `<p>${esc(docT(L, 'estimate'))}</p>` : ''}${Object.values(m.meals).some(x => x.items) ? `<p>${esc(catT(L, 'planNote'))}</p>` : ''}</footer></main>`;
}

// ── browser only ────────────────────────────────────────────────────────────
export async function mountDoc({ win = window, doc = document } = {}) {
  const root = doc.getElementById('doc-root');
  if (!root) return;
  const q = new URLSearchParams(win.location.search), L = acctLang(q.get('lang') || 'ro'), id = q.get('id') || '', asPro = q.get('as') === 'pro';
  const week = isMondayIso(q.get('week')) ? q.get('week') : weekOf(new Date());
  const { call } = makeCaller(win);
  const base = { L, week, back: `${asPro ? '/cont/pro/' : '/cont/specialist/'}?lang=${L}` };
  const draw = m => {
    doc.documentElement.lang = L; doc.documentElement.dir = L === 'ar' ? 'rtl' : 'ltr';
    doc.title = m.state === 'ok' ? [docT(L, 'title'), m.client, week].filter(Boolean).join(' - ') : 'Meal-Planner';   // also the name of the PDF file
    root.innerHTML = renderDoc(m); root.dataset.ready = m.state;
    root.querySelector('[data-doc-print]')?.addEventListener('click', () => win.print());
  };
  draw({ ...base, state: 'loading' });
  const stop = r => draw({ ...base, state: r.status === 0 ? 'offline' : r.status === 401 ? 'signedOut' : 'error' });
  const [r, a, home] = await Promise.all([call(`${PRO_ENDPOINT}?${asPro ? `view=client&id=${encodeURIComponent(id)}` : 'view=mine'}&week=${week}`), call(ACCOUNT_ENDPOINT), asPro ? call(`${PRO_ENDPOINT}?view=home&week=${week}`) : null]);
  if (r.status !== 200) return stop(r);
  if (home && home.status !== 200) return stop(home);
  const x = asPro ? r.body : (r.body.pros || []).find(y => y.id === id);
  if (!x) return stop({ status: 404 });
  const meals = (asPro ? x.meals : x.plan) || {};
  const m = { ...base, state: 'ok', meals, pro: asPro ? home.body.pro : x.pro, client: asPro ? x.label : a.body?.profile?.display_name || '', targets: x.targets, diets: x.diets, training_days: x.training_days, day_types: x.day_types, draft: asPro && planStatus(x) !== 'published' };
  if (!Object.keys(meals).length) return draw({ ...base, state: 'empty' });
  const catOn = a.body?.features?.catalog === true, enc = encodeURIComponent(id);
  const [pack, cat, goals] = await Promise.all([
    import(`./recipe-packs/${L}.js`).catch(() => null),
    catOn && Object.values(meals).some(v => v.items) ? call(`${CATALOG_ENDPOINT}?view=plan&id=${enc}&week=${week}`) : null,
    catOn ? call(`${CATALOG_ENDPOINT}?view=goals&id=${enc}`) : null,
  ]);
  if (!pack || (cat && cat.status !== 200)) return stop({ status: cat?.status || 0 });   // never a menu with silently missing parts
  Object.assign(m, { corpus: pack.recipes, cat: cat?.body || null, goals: goals?.status === 200 ? goals.body : null, pages: {} });
  await Promise.all(Object.values(meals).map(async meal => {
    const r2 = recipeOf(m, meal), href = r2 && recipeHref(r2, L);
    if (!href) return;
    try { const p = await win.fetch(href); if (p.ok) m.pages[meal.ref] = recipeFromPage(await p.text()); } catch (_) { /* said in the document */ }
  }));
  draw(m);
}
if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('doc-root')) mountDoc();
