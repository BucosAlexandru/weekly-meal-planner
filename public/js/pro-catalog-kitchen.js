// public/js/pro-catalog-kitchen.js — V3-CAT2: the professional's own library in the
// catalogue page: saved meals, templates and recipes, own ingredients and products.
// Pure HTML from a model, plus the two readers of the forms. Rights, values and
// versions are checked by the database (docs/autonomous/reports/staged/V3-CAT2).
import { esc } from './account.js';
import { acctLang } from './account-strings.js';
import { pdT } from './pro-dash-strings.js';
import { catT, catHas } from './pro-catalog-strings.js';
import { fmtDate } from './pro-dash.js';
import { NUTRIENTS, GROUPS, FORMS, ALLERGENS, SOURCE_TYPES, MEASURES, KITCHEN_KINDS, totals, planFigure, nameIn, show, unitOf } from './pro-catalog-core.js';
import { nameHtml, tagsHtml, qtyText } from './pro-catalog-view.js';

export const CATEGORIES = ['vegetables', 'fruits', 'legumes', 'cereals_grains', 'nuts_seeds', 'fats_oils', 'dairy', 'eggs', 'fish_seafood', 'poultry', 'red_meat', 'plant_protein', 'plant_dairy_alternative', 'herbs_spices', 'water_salt', 'canned_ready', 'bread_bakery'];
const word = (L, key, vars) => (catHas(key) ? catT(L, key, vars) : pdT(L, key, vars));
const btn = (L, act, key, { cls = 'o', attrs = '', disabled = false, vars } = {}) => `<button type="button" class="d-btn ${cls}" data-cat-act="${act}"${attrs}${disabled ? ' disabled' : ''}>${esc(word(L, key, vars))}</button>`;
const opt = (v, text, sel) => `<option value="${esc(v)}"${String(sel ?? '') === String(v) ? ' selected' : ''}>${esc(text)}</option>`;
export const kitchenOn = m => m.me?.kitchen === true && !!m.pro;
export const recipeRef = e => `mine-${e.id}@v${e.version}`;

/** The confirmation before an unsaved meal is replaced; `next` is what continues. */
export const replaceHtml = m => (m.ui?.replace ? `<div class="pd-confirm" role="alertdialog" aria-labelledby="cat-replace-q"><p id="cat-replace-q">${esc(catT(m.L, 'replaceAsk'))}</p>${btn(m.L, 'replace-yes', 'replaceYes', { cls: 'p' })}${btn(m.L, 'replace-no', 'cancel')}</div>` : '');

/** "≈"-free figures of a saved entry: energy and protein, or "unknown". */
function entryFigures(L, e, info) {
  const parts = e.content.items.map(x => ({ item: info[x.ref]?.item, qty: x.qty }));
  if (!parts.every(p => p.item?.facts)) return '';
  const t = totals(parts), by = e.kind === 'recipe' ? e.content.servings : 1, loc = acctLang(L);
  const f = k => { const v = planFigure({ lo: t[k].lo / by, hi: t[k].hi === null ? null : t[k].hi / by }); return v === null ? catT(L, 'unknown') : `\u2066${show(k, v, loc)} ${unitOf(k)}\u2069`; };
  return `${catT(L, 'n_energy_kcal')}: ${f('energy_kcal')} · ${catT(L, 'n_protein_g')}: ${f('protein_g')}${e.kind === 'recipe' ? ` ${catT(L, 'perServing')}` : ''}`;
}
const partsLine = (L, items, info) => items.map(x => { const i = info[x.ref]?.item; return i ? `${nameHtml(i.names, L)} ${esc(qtyText(L, i.kind, x.qty))}` : esc(catT(L, 'unknown')); }).join(' + ');

function entryHtml(m, e) {
  const L = m.L, info = m.kitchen.info, at = ` data-id="${esc(e.id)}"`, named = key => `${at} aria-label="${esc(`${word(L, key)}: ${e.name}`)}"`;
  const client = e.client ? (m.home?.clients || []).find(c => c.id === e.client) : null;
  const h = m.history?.id === e.id ? m.history : null;
  return `<li class="cat-entry" data-entry="${esc(e.id)}"><div><b dir="auto">${esc(e.name)}</b><p>${partsLine(L, e.content.items, info)}</p><p>${esc(entryFigures(L, e, info))}</p>`
    + `<span class="cat-tags"><span class="cat-tag">${esc(catT(L, `kind_${e.kind}`))}</span><span class="cat-tag">${esc(catT(L, 'version', { n: e.version }))}</span>${client ? `<span class="cat-tag" dir="auto">${esc(catT(L, 'madeFor', { name: client.label }))}</span>` : ''}${e.content.items.some(x => info[x.ref]?.old) ? `<span class="cat-tag warn">${esc(catT(L, 'newerExists'))}</span>` : ''}${e.content.items.some(x => info[x.ref]?.synthetic) ? `<span class="cat-tag test">${esc(catT(L, 'testTag'))}</span>` : ''}</span></div>`
    + `<div class="cat-acts">${btn(L, 'k-use', 'useIt', { cls: 'p', attrs: named('useIt'), disabled: !!m.ui.busy })}${btn(L, 'k-edit', 'editIt', { attrs: named('editIt'), disabled: !!m.ui.busy })}${btn(L, 'k-copy', 'duplicate', { attrs: named('duplicate'), disabled: !!m.ui.busy })}${btn(L, 'k-history', 'versions', { attrs: `${named('versions')} aria-expanded="${!!h}"`, disabled: !!m.ui.busy })}${btn(L, 'k-away', 'putAway', { attrs: named('putAway'), disabled: !!m.ui.busy })}</div>`
    + (h ? `<ul class="cat-plain cat-hist cat-wide">${h.versions.map(v => `<li data-version="${v.version}"><span><b>${esc(catT(L, 'version', { n: v.version }))}</b> · ${esc(fmtDate(v.at, L, { dateStyle: 'medium', timeStyle: 'short' }))} · <span dir="auto">${esc(v.name)}</span></span><span>${partsLine(L, v.content.items, h.info)}</span>${v.version === e.version ? '' : `<div>${btn(L, 'k-version', 'useIt', { attrs: `${at} data-version="${v.version}"`, disabled: !!m.ui.busy })}</div>`}</li>`).join('')}</ul>` : '') + `</li>`;
}
export function kitchenHtml(m, flash) {
  const L = m.L, k = m.kitchen;
  if (!k) return `<p class="pd-muted" role="status">${esc(pdT(L, 'loading'))}</p>`;
  const groups = KITCHEN_KINDS.map(kind => { const es = k.entries.filter(e => e.kind === kind); return es.length ? `<h3>${esc(catT(L, `kind_${kind}`))} (${es.length})</h3><ul class="cat-list">${es.map(e => entryHtml(m, e)).join('')}</ul>` : ''; }).join('');
  const own = (m.ownList || []).map(x => { const at = ` data-ref="${esc(x.ref)}"`, n = nameIn(x.names, L).text, named = key => `${at} aria-label="${esc(`${word(L, key)}: ${n}`)}"`;
    return `<li data-item="${esc(x.id)}"><div><b>${nameHtml(x.names, L)}</b><p>${esc([catT(L, `grp_${x.group}`), x.brand, catT(L, `c_${x.category}`), catT(L, `fm_${x.form}`), catT(L, 'version', { n: x.version })].filter(Boolean).join(' · '))}</p>${tagsHtml(L, x)}</div>`
      + `<div class="cat-acts">${btn(L, 'add', 'toMeal', { cls: 'p', attrs: named('toMeal'), disabled: !!m.ui.busy || ['rejected', 'withdrawn'].includes(x.status) || m.basket.some(b => b.ref === x.ref) })}${btn(L, 'open', 'details', { attrs: named('details') })}${btn(L, 'own-edit', 'editIt', { attrs: named('editIt'), disabled: !!m.ui.busy })}${btn(L, 'own-away', 'putAway', { attrs: `${named('putAway')} data-id="${esc(x.id)}"`, disabled: !!m.ui.busy })}</div></li>`; }).join('');
  return `<div class="pd-box" id="cat-kitchen" tabindex="-1"><h2>${esc(catT(L, 'tab_kitchen'))}</h2><p class="pd-muted">${esc(catT(L, 'kitchenLead'))}</p>${flash(m, 'kitchen')}${replaceHtml(m)}${groups || (k.failed ? '' : `<p>${esc(catT(L, 'kitchenEmpty'))}</p>`)}</div>`
    + `<div class="pd-box" id="cat-own" tabindex="-1"><h2>${esc(catT(L, 'ownTitle'))}</h2>${flash(m, 'own')}<p class="pd-note">${esc(catT(L, 'ownRule'))}</p>${m.own ? ownForm(m, flash) : `<p>${btn(L, 'own-new', 'ownNew', { cls: 'p' })}</p>`}${own ? `<ul class="cat-list">${own}</ul>` : ''}</div>`;
}

// ── own ingredient or product ───────────────────────────────────────────────
function ownForm(m, flash) {
  const L = m.L, i = m.own.item || {}, src = i.sources?.[0] || {}, ms = i.measures?.[0], f = (id, key, val = '', o = 'type="text" maxlength="120" dir="auto"', wide = false) => `<label class="pd-f${wide ? ' wide' : ''}"><span>${esc(word(L, key))}</span><input id="cat-own-${id}" value="${esc(val ?? '')}" ${o} data-cat-keep></label>`;
  const sel = (id, key, list, cur, label) => `<label class="pd-f"><span>${esc(catT(L, key))}</span><select id="cat-own-${id}" data-cat-keep>${list.map(x => opt(x, label(x), cur)).join('')}</select></label>`;
  const num = 'type="text" inputmode="decimal" maxlength="9" dir="ltr"', dot = v => (v === null || v === undefined ? '' : String(v));
  const state = a => ['contains', 'to_confirm', 'may_contain'].find(k => i.allergens?.[k]?.includes(a)) || '';
  return `<form class="cat-own" data-cat-form="own" novalidate><h3>${esc(m.own.id ? catT(L, 'editing', { name: nameIn(i.names, L).text, n: i.version }) : catT(L, 'ownNew'))}</h3>${flash(m, 'ownform')}<div class="cat-filter">`
    + f('name', 'nameField', nameIn(i.names, L).text, undefined, true) + sel('group', 'f_group', GROUPS, i.group, x => catT(L, `grp_${x}`)) + f('brand', 'f_brand', i.brand, 'type="text" maxlength="80" dir="auto"')
    + sel('category', 'category', CATEGORIES, i.category, x => catT(L, `c_${x}`)) + sel('form', 'form', FORMS, i.form, x => catT(L, `fm_${x}`)) + `</div>`
    + `<fieldset><legend>${esc(catT(L, 'per100'))}</legend><p class="pd-note">${esc(catT(L, 'per100hint'))}</p><div class="cat-filter">${NUTRIENTS.map(k => f(k, `n_${k}`, dot(i.facts?.[k]?.v), num).replace('</span>', k.startsWith('energy') ? '</span>' : ` (${unitOf(k)})</span>`)).join('')}</div></fieldset>`
    + `<fieldset><legend>${esc(catT(L, 'source'))}</legend><div class="cat-filter">${sel('srctype', 'f_source_type', SOURCE_TYPES, src.type, x => catT(L, `s_${x}`))}${f('srcdate', 'f_source_date', src.accessed, `type="date" max="${new Date().toISOString().slice(0, 10)}"`)}${f('srctext', 'f_source_text', src.line, 'type="text" maxlength="300" dir="auto"', true)}${f('srcurl', 'f_source_url', src.url, 'type="url" maxlength="300" dir="ltr"', true)}</div></fieldset>`
    + `<fieldset><legend>${esc(catT(L, 'allergens'))}</legend><div class="cat-filter">${ALLERGENS.map(a => `<label class="pd-f"><span>${esc(catT(L, `a_${a}`))}</span><select id="cat-own-al-${a}" data-cat-keep>${[['', 'al_none'], ['contains', 'contains'], ['to_confirm', 'toConfirm'], ['may_contain', 'mayContain']].map(([v, k]) => opt(v, catT(L, k), state(a))).join('')}</select></label>`).join('')}</div></fieldset>`
    + `<div class="cat-checks">${['vegetarian', 'vegan'].map(d => `<label><input type="checkbox" id="cat-own-${d}" data-cat-keep${(i.diets || []).includes(d) ? ' checked' : ''}><span>${esc(pdT(L, `diet_${d}`))}</span></label>`).join('')}</div>`
    + `<div class="cat-filter">${sel('mkey', 'f_measure', ['', ...MEASURES], ms?.key, x => (x ? catT(L, `ms_${x}`) : '—'))}${f('mgrams', 'f_measure_grams', dot(ms?.grams), num)}</div>`
    + `<div class="pd-acts"><button type="submit" class="d-btn p"${m.ui.busy ? ' disabled' : ''}>${esc(catT(L, 'ownSave'))}</button>${btn(L, 'own-close', 'cancel')}</div></form>`;
}
/** "12,5" → 12.5; empty → null (unknown, never zero); anything else → NaN. */
export const parseValue = s => { const t = String(s ?? '').trim().replace(',', '.'); return t === '' ? null : /^\d{1,5}(\.\d{1,3})?$/.test(t) ? Number(t) : NaN; };
/** The form as the API wants it, or { error }. `val(id)` reads a field, `on(id)` a tick. */
export function readOwn(val, on, L) {
  const facts = Object.fromEntries(NUTRIENTS.map(k => [k, parseValue(val(`cat-own-${k}`))]));
  if (Object.values(facts).some(Number.isNaN)) return { error: 'own_values' };
  const name = val('cat-own-name'), key = val('cat-own-mkey'), grams = parseValue(val('cat-own-mgrams')), pick = s => ALLERGENS.filter(a => val(`cat-own-al-${a}`) === s);
  if (name.length < 2) return { error: 'missing_field' };
  if (key && !(grams >= 0.1 && grams <= 2000)) return { error: 'catalog_quantity' };
  const vegan = on('cat-own-vegan');
  return { data: { name, lang: L, group: val('cat-own-group'), brand: val('cat-own-brand') || null, category: val('cat-own-category'), form: val('cat-own-form'), facts,
    allergens: { contains: pick('contains'), to_confirm: pick('to_confirm'), may_contain: pick('may_contain') }, diets: [...(vegan || on('cat-own-vegetarian') ? ['vegetarian'] : []), ...(vegan ? ['vegan'] : [])],
    measure: key ? { key, grams } : null, source: { type: val('cat-own-srctype'), text: val('cat-own-srctext'), date: val('cat-own-srcdate'), url: val('cat-own-srcurl') || null } } };
}

// ── saving the meal that is being built ─────────────────────────────────────
export function saveHtml(m, ok, defaultName, flash) {
  if (!kitchenOn(m)) return '';
  const L = m.L, s = m.save, e = m.edit, hasRecipe = m.basket.some(x => x.item.kind === 'recipe'), kind = e?.kind ?? s.kind, bad = !ok || !!m.ui.busy || (kind === 'recipe' && hasRecipe);
  const client = (m.home?.clients || []).find(c => c.id === m.target.client);
  return `<div class="cat-save" id="cat-save" tabindex="-1"><h3>${esc(catT(L, 'saveTitle'))}</h3>${flash(m, 'save')}${e ? `<p class="pd-note" dir="auto">${esc(catT(L, 'editing', { name: e.name, n: e.version }))}</p>` : ''}<div class="cat-pick">`
    + (e ? '' : `<label class="pd-f wide"><span>${esc(catT(L, 'saveKind'))}</span><select id="cat-save-kind" data-cat-save="kind">${KITCHEN_KINDS.map(k => opt(k, catT(L, `kind_${k}`), kind)).join('')}</select></label>`)
    + `<label class="pd-f wide"><span>${esc(catT(L, 'nameField'))}</span><input type="text" id="cat-save-name" data-cat-save="name" maxlength="120" value="${esc(s.name ?? e?.name ?? defaultName)}" dir="auto"></label>`
    + (kind === 'recipe' ? `<label class="pd-f wide"><span>${esc(catT(L, 'servings'))}</span><input type="text" inputmode="numeric" id="cat-save-servings" data-cat-save="servings" maxlength="2" value="${esc(s.servings)}" dir="ltr"></label><label class="pd-f wide"><span>${esc(catT(L, 'stepsHint'))}</span><textarea id="cat-save-steps" data-cat-save="steps" rows="4" maxlength="8000" dir="auto">${esc(s.steps)}</textarea></label>` : '')
    + `<label class="pd-f wide"><span>${esc(catT(L, 'ownNote'))}</span><input type="text" id="cat-save-note" data-cat-save="note" maxlength="600" value="${esc(s.note)}" dir="auto"></label></div>`
    + (kind === 'meal' && client ? `<div class="cat-checks"><label><input type="checkbox" id="cat-save-only" data-cat-save="only"${s.only ? ' checked' : ''}><span dir="auto">${esc(`${catT(L, 'onlyClient')}: ${client.label}`)}</span></label></div>` : '')
    + (kind === 'recipe' ? `<p class="${hasRecipe ? 'pd-warn' : 'pd-note'}">${esc(catT(L, hasRecipe ? 'recipeFoodsOnly' : 'rawWeights'))}</p>` : '')
    + `<div class="pd-acts">${btn(L, 'k-save', e ? 'saveVersion' : 'saveLib', { cls: 'p', disabled: bad })}${e ? btn(L, 'k-save', 'saveCopy', { attrs: ' data-copy="1"', disabled: bad }) : ''}${btn(L, 'k-new', 'newMeal')}</div>${replaceHtml(m)}</div>`;
}
export const emptySave = () => ({ kind: 'meal', name: null, servings: '1', steps: '', note: '', only: false });
export const saveFrom = e => ({ kind: e.kind, name: null, servings: String(e.content.servings ?? 1), steps: (e.content.steps || []).join('\n'), note: e.content.note || '', only: !!e.client });
/** What kitchen_save gets for the meal on screen. */
export function saveBody(m, { copy = false, defaultName }) {
  const s = m.save, e = m.edit, kind = e?.kind ?? s.kind, name = String(s.name ?? e?.name ?? defaultName).trim();
  if (!name) return { error: 'missing_field' };
  const content = { items: m.basket.map(x => ({ ref: x.ref, qty: x.qty })), lang: e?.lang ?? m.L };
  if (kind === 'recipe') {
    if (!/^\d{1,2}$/.test(s.servings.trim()) || Number(s.servings) < 1 || Number(s.servings) > 50) return { error: 'kitchen_servings' };
    content.servings = Number(s.servings); content.steps = s.steps.split('\n').map(x => x.trim()).filter(Boolean);
  }
  if (s.note.trim()) content.note = s.note.trim();
  return { body: { action: 'kitchen_save', id: e && !copy ? e.id : null, base: e && !copy ? e.version : null, kind, name: copy && name === e?.name ? catT(m.L, 'copyOf', { name }).slice(0, 120) : name, link: kind === 'meal' && s.only ? m.target.client : null, content } };
}
