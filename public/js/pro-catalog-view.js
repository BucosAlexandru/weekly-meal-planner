// public/js/pro-catalog-view.js — HTML of one catalogue record, shared by the
// catalogue page, the professional's plan and the client's plan (V3-CAT1). Pure.
import { esc } from './account.js';
import { acctLang } from './account-strings.js';
import { catT, catHas } from './pro-catalog-strings.js';
import { NUTRIENTS, FILTER_NUTRIENTS, nameIn, show, unitOf, allergensOf, weekNutrition, goalState } from './pro-catalog-core.js';

export const CATALOG_ENDPOINT = '/api/pro-catalog';
export const catalogHref = (L, { client, week, slot } = {}) => `/cont/pro/catalog/?lang=${L}${client ? `#client=${client}&week=${week}&slot=${slot}` : ''}`;
const iso = s => `\u2066${s}\u2069`;   // figures with Latin units keep their order in Arabic

/** A text in the reader's language, marked with its real language when it is a fallback. */
export function nameHtml(names, L, tag = 'span') {
  const n = nameIn(names, L);
  return `<${tag}${n.fallback ? ` lang="${esc(n.lang)}"` : ''} dir="auto">${esc(n.text)}</${tag}>`;
}
const TONE = { approved: 'ok', rejected: 'bad', withdrawn: 'bad', changes: 'warn', requested: 'warn', unreviewed: 'warn' };
export function tagsHtml(L, x) {
  return `<span class="cat-tags"><span class="cat-tag ${TONE[x.status] || ''}">${esc(catT(L, x.mine && x.status === 'approved' ? 'st_parts' : `st_${x.status}`))}</span>`
    + (x.data_state === 'IMPORTED' ? `<span class="cat-tag warn">${esc(catT(L, 'imported'))}</span>` : '')
    + (x.synthetic ? `<span class="cat-tag test">${esc(catT(L, 'testTag'))}</span>` : '') + (x.own ? `<span class="cat-tag">${esc(catT(L, 'ownTag'))}</span>` : '') + `</span>`;
}
export const qtyText = (L, kind, qty) => { const n = qty.toLocaleString(acctLang(L), { maximumFractionDigits: 2 }); return iso(kind === 'recipe' ? `${n} ${catT(L, 'unitServing')}` : `${n} g`); };
export const whyText = (L, why) => { const k = `why_${why}`; return catT(L, catHas(k) ? k : /energy/.test(why || '') ? 'why_energy_not_confirmed' : /trace/.test(why || '') ? 'why_traces' : /limit|upper/.test(why || '') ? 'why_below_limit' : 'why_missing_input'); };
/** "12,3 g" or "unknown", never an empty cell and never 0 for something unknown. */
export function figure(L, key, f) {
  const loc = acctLang(L), u = unitOf(key);
  if (f && f.v !== null && f.v !== undefined) return iso(`${show(key, f.v, loc)} ${u}`);
  return catT(L, 'unknown');
}
export function allergensHtml(L, items) {
  const a = allergensOf(items), names = l => l.map(x => catT(L, `a_${x}`)).join(', ');
  const line = (k, l) => (l.length ? `<li><b>${esc(catT(L, k))}:</b> ${esc(names(l))}</li>` : '');
  const any = a.contains.length + a.to_confirm.length + a.may_contain.length;
  return `<ul class="cat-plain cat-allergens">${line('contains', a.contains)}${line('toConfirm', a.to_confirm)}${line('mayContain', a.may_contain)}`
    + (any ? '' : `<li>${esc(catT(L, 'noneKnown'))}</li>`) + (a.traces_unknown ? `<li>${esc(catT(L, 'tracesUnknown'))}</li>` : '') + `</ul>`;
}
export function factsTable(L, item) {
  const loc = acctLang(L);
  if (!item.facts) return `<p class="pd-muted">${esc(catT(L, 'valuesHidden'))}</p>`;
  return `<table class="cat-table"><caption class="pr-sr">${esc(catT(L, 'nutrient'))}</caption><thead><tr><th scope="col">${esc(catT(L, 'nutrient'))}</th><th scope="col">${esc(catT(L, item.kind === 'recipe' ? 'perServing' : 'per100'))}</th><th scope="col">${esc(catT(L, 'confidence'))}</th></tr></thead><tbody>`
    + NUTRIENTS.filter(k => item.facts[k]).map(k => {
      const f = item.facts[k], unknown = f.v === null;
      const range = unknown && f.hi !== null && f.hi !== undefined ? ` · ${catT(L, 'between', { a: iso(show(k, f.lo ?? 0, loc)), b: iso(`${show(k, f.hi, loc)} ${unitOf(k)}`) })}` : '';
      return `<tr data-nutrient="${k}"><th scope="row">${esc(catT(L, `n_${k}`))}</th><td>${unknown ? `<b>${esc(catT(L, 'unknown'))}</b><small>${esc(whyText(L, f.why) + range)}</small>` : esc(figure(L, k, f))}${f.pub ? `<small>${esc(catT(L, 'published', { x: iso(`${f.pub} ${unitOf(k)}`) }))}</small>` : ''}</td><td>${esc(catT(L, `conf_${f.conf || 'unknown'}`))}</td></tr>`;
    }).join('') + `</tbody></table>`;
}
export function sourcesHtml(L, item) {
  return `<ul class="cat-plain">${(item.sources || []).map(s => `<li class="cat-src"><span dir="auto">${esc(s.line)}</span><br>${esc(s.id === 'own' ? `${catT(L, `s_${s.type}`)} · ${s.accessed}` : catT(L, 'sourceRecord', { id: s.record ?? '—', v: s.version ?? '' }))}${/^https:\/\//.test(s.url || '') ? ` · <a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.url.replace('https://', ''))}</a>` : ''}</li>`).join('')}</ul>`;
}
export function recipeHtml(L, item, servings = null) {
  if (item.kind !== 'recipe' || !item.ingredients) return '';
  const k = servings === null ? 1 : servings / item.servings, loc = acctLang(L);
  const step = s => nameHtml(s, L);
  const fallback = !item.steps.every(s => s[L]);
  return `<h4>${esc(catT(L, 'ingredients'))} <small>(${esc(catT(L, 'forServings', { n: (servings ?? item.servings).toLocaleString(loc) }))})</small></h4>`
    + `<ul>${item.ingredients.map(i => `<li>${esc(iso(`${(i.grams * k).toLocaleString(loc, { maximumFractionDigits: 1 })} g`))} ${nameHtml(i.names, L)}${i.prep ? `, ${nameHtml(i.prep, L)}` : ''}</li>`).join('')}</ul>`
    + `<h4>${esc(catT(L, 'steps'))}</h4>${fallback ? `<p class="pd-muted">${esc(catT(L, 'notTranslated'))}</p>` : ''}<ol class="cat-steps">${item.steps.map(s => `<li>${step(s)}</li>`).join('')}</ol>`;
}
/** A limit set by the professional: "Salt: 1 – 5 g", "Fibre: at least…". */
export function goalText(L, key, g) {
  const loc = acctLang(L), f = v => show(key, v, loc), u = unitOf(key), has = v => v !== undefined && v !== null;
  const t = [has(g.min) ? `${catT(L, 'goalMin')} ${iso(`${f(g.min)} ${u}`)}` : '', has(g.max) ? `${catT(L, 'goalMax')} ${iso(`${f(g.max)} ${u}`)}` : ''].filter(Boolean).join(' · ');
  return `${catT(L, `n_${key}`)}: ${t}`;
}
/**
 * Seven days × nutrients, the week's sum and the average of the planned days (V3-CAT2).
 * An unknown value is never a smaller number: the cell says "incomplete", what is known,
 * and the list under the table says what is missing. `dayNames`: seven short names.
 */
export function nutritionHtml(L, meals, info, { goals = {}, dayNames, id }) {
  const w = weekNutrition(meals, info, i => nameIn(i.names, L).text), loc = acctLang(L);
  if (!w.planned || !Object.values(info || {}).some(x => x.item?.facts)) return '';
  const num = (k, v) => iso(`${w.est && ['energy_kcal', 'protein_g'].includes(k) ? '≈ ' : ''}${show(k, v, loc)}`);
  const cell = (k, f, d) => {
    if (d && !d.count) return '<td>–</td>';
    const st = d ? goalState(f, goals[k], d.count === 2) : null;
    return `<td>${f.unknown.length ? `<b>${esc(catT(L, 'incomplete'))}</b><small>${esc(catT(L, 'knownPart', { x: num(k, f.lo) }))}</small>` : esc(num(k, f.lo))}${st ? `<span class="cat-goal ${st}">${esc(catT(L, `gl_${st}`))}</span>` : ''}</td>`;
  };
  const row = k => `<tr data-day-nutrient="${k}"><th scope="row">${esc(catT(L, `n_${k}`))}${k === 'energy_kcal' ? '' : ` (${unitOf(k)})`}${goals[k] ? `<small>${esc(goalText(L, k, goals[k]).split(': ').slice(1).join(': '))}</small>` : ''}</th>${w.days.map(d => cell(k, d.n[k], d)).join('')}${cell(k, w.avg[k])}${cell(k, w.sum[k])}</tr>`;
  const missing = FILTER_NUTRIENTS.filter(k => w.sum[k].unknown.length).map(k => `<li><b>${esc(catT(L, `n_${k}`))}</b>: <span dir="auto">${esc(catT(L, 'missingAt', { list: w.sum[k].unknown.join(', ') }))}</span></li>`).join('');
  return `<section class="cat-nutbox" aria-labelledby="${id}-h"><h3 id="${id}-h">${esc(catT(L, 'nutTitle'))}</h3><p class="pd-note">${esc(catT(L, 'nutNote'))}</p><div class="pd-tw" tabindex="0" role="region" aria-labelledby="${id}-h"><table class="cat-table cat-nut"><thead><tr><th scope="col">${esc(catT(L, 'nutrient'))}</th>${dayNames.map(d => `<th scope="col">${esc(d)}</th>`).join('')}<th scope="col">${esc(catT(L, 'weekAvg'))}</th><th scope="col">${esc(catT(L, 'weekSum'))}</th></tr></thead><tbody>${FILTER_NUTRIENTS.map(row).join('')}</tbody></table></div>`
    + (missing ? `<ul class="cat-plain cat-src">${missing}</ul>` : '') + `</section>`;
}
/** The note under a week: the "estimated, unverified" one is only about pilot recipes, never about catalogue meals. */
export function planNoteHtml(L, meals, estimateNote) {
  const xs = Object.values(meals || {}), cat = xs.filter(x => x?.items?.length).length;
  return [...(cat < xs.length || !xs.length ? [estimateNote] : []), ...(cat ? [catT(L, 'planNote')] : [])].map(t => `<p class="pd-note">${esc(t)}</p>`).join('');
}

/** The parts of a catalogue meal inside a plan. `info` = the answer of ?view=plan (null while loading or off). */
export function mealPartsHtml(L, meal, info, { client = false, open = false } = {}) {
  if (!meal?.items || !info) return '';
  const parts = meal.items.map(x => ({ ...x, i: info[x.ref] })).filter(x => x.i);
  if (!parts.length) return '';
  const bad = parts.some(x => x.i.status !== 'approved');   // published only when approved: anything else means the approval was lost since
  const known = parts.filter(x => x.i.item.allergens);
  return (client && bad ? `<p class="cat-off cat-in-plan" role="status">${esc(catT(L, 'clientWithdrawn'))}</p>` : '')
    + `<details class="cat-in-plan"${open ? ' open' : ''}><summary>${esc(catT(L, 'madeOf'))}</summary><div>`
    + parts.map(({ qty, i }) => `<div><b>${nameHtml(i.item.names, L)}</b> · ${esc(qtyText(L, i.item.kind, qty))}${tagsHtml(L, { status: i.status, mine: i.item.mine, synthetic: i.synthetic, data_state: i.item.data_state })}${recipeHtml(L, i.item, i.item.kind === 'recipe' ? qty : null)}${i.item.sources ? sourcesHtml(L, i.item) : ''}</div>`).join('')
    + (known.length ? `<div><h4>${esc(catT(L, 'allergens'))}</h4>${allergensHtml(L, known.map(x => x.i.item))}</div>` : '') + `</div></details>`;
}
